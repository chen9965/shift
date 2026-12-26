import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readFile, readdir, realpath, rename, rm, link } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { z } from 'zod';
import { fail, planItems, reason, type Data, type StoredSession } from './protocol.js';
import { testRunner, testTree, testOutputPassed } from './team-arena.js';
import { withMutation } from './workspace-access.js';
import {
  assessCommandRisk,
  formatWriteApprovalDetail,
  isSensitiveWorkspacePath,
  scrubCommandEnv,
  suggestCommandRule,
  type CommandRisk,
} from './approval-policy.js';

import { parallelWork } from './team-plan.js';

const shortPath = z.string().min(1).max(2048);
const delegation = parallelWork.extend({ background: z.boolean().optional() });
const resultQuery = z.object({
  runId: z.uuid(), taskId: z.string().min(1).max(64).optional(),
  seq: z.number().int().positive().optional(), offset: z.number().int().nonnegative().optional(),
}).strict();
export type TeamResultQuery = z.infer<typeof resultQuery>;
const specs = {
  model_info: {
    description: 'Read this execution’s requested model identifier and the identifier reported by its service so far. Use when the user asks about the executing model. A gateway alias may be all the service discloses.',
    schema: z.object({}).strict(),
  },
  list_employees: {
    description:'List hired employees available for delegation, their skill and employeeId. Use when assigning work to a named employee or seeking someone with relevant expertise.',
    schema:z.object({}).strict(),
  },
  delegate_tasks: {
    description: 'Delegate a scoped assignment or run independent assignments in concurrent child sessions. Include their context, title, instruction, access and genuine dependencies. In ordinary conversations this returns their actual results for your next step. Use background:true only if you have independent work to do before calling collect_results. Simple requests need no delegation.',
    schema: delegation,
  },
  collect_results: {
    description: 'Collect work belonging to this conversation. With runId, wait for all assignments and return receipts. With taskId, wait for just that task and read its output in pages. With taskId and a file receipt seq, read that version of the file. Use nextOffset for subsequent pages. Waiting is event-driven.',
    schema: resultQuery,
  },
  find_skills: {
    description: 'Find enabled, locally installed skills by name, author or description. Returns identifiers for use_skill.',
    schema: z.object({ query: z.string().max(300).default('') }),
  },
  use_skill: {
    description: 'Load an installed skill by its identifier. With path, read one of its bundled text resources.',
    schema: z.object({ id: z.string().max(160), path: shortPath.optional() }),
  },
  read_task_input: {
    description: 'Read a page of the original user brief, or the recorded output of one direct predecessor using its taskId. Use this when your assignment contains an excerpt and you need the omitted details.',
    schema: z.object({ taskId:z.string().max(64).optional(), offset:z.number().int().nonnegative().default(0) }).strict(),
  },
  read_handoff: {
    description: 'Read a verified file written by a direct dependency in this team run. Use the receipt seq from the assignment and nextOffset to read further.',
    schema: z.object({ seq: z.number().int().positive(), offset: z.number().int().nonnegative().default(0) }),
  },
  read_skill_resource: {
    description: 'Read a bundled UTF-8 reference from the skill assigned to this session. Use its relative resource path.',
    schema: z.object({path: shortPath}),
  },
  list_files: {
    description: 'List a directory relative to the selected workspace.',
    schema: z.object({ path: z.string().default('.') }),
  },
  read_file: {
    description: 'Read a UTF-8 file and its full SHA-256. If truncated, pass nextOffset as offset and sha256 as expectedHash to continue. Read every page before replacing the file.',
    schema: z.object({
      path: shortPath,
      offset: z.number().int().nonnegative().optional(),
      expectedHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
    }),
  },
  search_text: {
    description: 'Search workspace text for a literal string.',
    schema: z.object({ query: z.string().min(1).max(500) }),
  },
  write_file: {
    description:
      'Create a UTF-8 file or replace a previously read file. Set expectedHash to null for a new file, or the exact SHA-256 from read_file.',
    schema: z.object({
      path: shortPath,
      content: z.string().max(250000),
      expectedHash: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .nullable(),
    }),
  },
  run_command: {
    description:
      'Read workspace files and list directories directly. Other executables require approval for their exact arguments.',
    schema: z.object({
      program: z.string().min(1).max(1024),
      args: z.array(z.string().max(8192)).max(100),
    }),
  },
  set_plan: {
    description: 'Report concrete task items and update their individual status as work proceeds.',
    schema: z.object({ items: planItems }),
  },
};
export const toolSpecs = Object.entries(specs).map(([name, s]) => ({
  type: 'function',
  function: {
    name,
    description: s.description,
    parameters: z.toJSONSchema(s.schema, { target: 'draft-7' }),
  },
}));
export interface ApprovalMeta {
  action: 'read' | 'write_file' | 'run_command' | 'other';
  risk?: CommandRisk;
  riskReason?: string;
  commandText?: string;
  filePath?: string;
  suggestedRule?: string | null;
}
export type ApprovalOutcome = boolean | { allow: boolean; reason?: string };
export function normalizeApprovalOutcome(outcome: ApprovalOutcome): { allow: boolean; reason?: string } {
  if (typeof outcome === 'boolean') return { allow: outcome };
  return { allow: Boolean(outcome?.allow), reason: outcome?.reason };
}
export interface Context {
  session: StoredSession;
  turnId: string;
  signal: AbortSignal;
  pendingTools: Set<Promise<string>>;
  allowVerifyCommands?: boolean;
  hasFailover?: () => boolean;
  responseStarted?: () => void;
  readSkillResource?: (path: string) => Promise<string>;
  findSkills?: (query: string) => unknown;
  useSkill?: (id: string, path?: string) => Promise<string>;
  modelIdentity?: () => { requestedModel: string | null; reportedModel: string | null };
  listEmployees?: () => {employeeId:string; name:string; skill:string}[];
  delegateTasks?: (work: z.infer<typeof delegation>, started: (runId: string) => void) => Promise<unknown>;
  collectResults?: (query: TeamResultQuery) => Promise<unknown>;
  fileDelivery?: () => { text:string; deliverySessionId:string } | undefined;
  readTaskInput?: (taskId: string | undefined, offset: number) => unknown;
  readHandoff?: (seq: number, offset: number) => Promise<unknown>;
  emit(kind: string, data: Data): void;
  approve(name: string, detail: string, meta?: ApprovalMeta): Promise<ApprovalOutcome>;
}
export function toolsFor(ctx: Context) {
  return toolSpecs.filter(
    (t) => t.function.name === 'model_info' ? !!ctx.modelIdentity :
      t.function.name === 'list_employees' ? !!ctx.listEmployees :
      t.function.name === 'delegate_tasks' ? !!ctx.delegateTasks :
      t.function.name === 'collect_results' ? !!ctx.collectResults :
      t.function.name === 'read_task_input' ? !!ctx.readTaskInput :
      t.function.name === 'read_handoff' ? !!ctx.readHandoff :
      t.function.name === 'find_skills' ? !!ctx.findSkills :
      t.function.name === 'use_skill' ? !!ctx.useSkill :
      t.function.name === 'read_skill_resource' ? !!ctx.readSkillResource :
      t.function.name === 'set_plan' ||
      (ctx.session.executionPath &&
        (ctx.session.mode !== 'plan' ||
          t.function.name === 'list_files' ||
          t.function.name === 'read_file' ||
          t.function.name === 'search_text' ||
          (ctx.allowVerifyCommands && t.function.name === 'run_command'))),
  );
}
const hidden = new Set(['.git', '.shift', '.shift-worktrees', 'node_modules']);
const digest = (s: Buffer) => createHash('sha256').update(s).digest('hex');
function protectedPart(part: string) {
  return hidden.has(part.toLowerCase());
}
function partsOf(input: string) {
  if (input === '.' || input === '') return [];
  const parts = input.split(/[\\/]/);
  if (
    path.isAbsolute(input) ||
    parts.some(
      (p) =>
        !p ||
        p === '.' ||
        p === '..' ||
        protectedPart(p) ||
        /[<>:"|?*\x00-\x1f]/.test(p) ||
        /[. ]$/.test(p) ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p),
    )
  )
    fail(400, 'invalid_path', '请选择工作目录内的普通相对路径。');
  return parts;
}
async function checked(root: string, parts: string[], allowMissing = false) {
  let target = await realpath(root);
  if (path.relative(root, target) !== '') throw new Error('工作目录指向已发生变化，请重新选择。');
  for (const part of parts) {
    target = path.join(target, part);
    try {
      if ((await lstat(target)).isSymbolicLink())
        throw new Error('不能通过符号链接或目录联接访问工作区。');
    } catch (err) {
      if (!(allowMissing && (err as NodeJS.ErrnoException).code === 'ENOENT')) throw err;
    }
  }
  return target;
}
async function readBytes(target: string) {
  const entry = await lstat(target);
  if (!entry.isFile() || entry.size > 2 * 1024 * 1024)
    throw new Error('仅支持读取 2 MiB 以内的普通文件。');
  return readFile(target);
}
function decode(bytes: Buffer) {
  if (bytes.includes(0)) throw new Error('此文件是二进制文件。');
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}
export async function workspaceFile(root:string, reference:string) {
  if (!reference || /^(?:[\\/]{2}|[a-z][a-z0-9+.-]*:(?![\\/]))/i.test(reference)) throw new Error('文件路径无效。');
  const relative = path.relative(root,path.resolve(root,reference));
  const target = await checked(root,partsOf(relative));
  const info = await lstat(target);
  if (!info.isFile()) throw new Error('文件已移动或不是普通文件。');
  return { target, size:info.size, path:relative };
}

async function workspaceReadCommand(root:string, program:string, args:string[]) {
  let verb = program.toLowerCase();
  let words = args;
  if (/^(?:pwsh|powershell)(?:\.exe)?$/.test(verb)) {
    const flags = args.slice(0,-2);
    if (!flags.every(f => /^-(?:noprofile|noninteractive|nologo)$/i.test(f)) || args.at(-2)?.toLowerCase() !== '-command') return null;
    const match = /^([a-z-]+)(?:\s+(-LiteralPath))?(?:\s+(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^\s"']+)))?$/i.exec(args.at(-1) ?? '');
    if (!match || /[&;|$<>*\x60()\r\n]/.test(args.at(-1)!)) return null;
    verb = match[1]!.toLowerCase();
    words = [match[2],match[3] ?? match[4] ?? match[5]].filter((v):v is string => !!v);
  }
  const pwd = ['pwd','get-location'].includes(verb);
  const list = ['ls','dir','get-childitem'].includes(verb);
  const read = ['cat','type','get-content'].includes(verb);
  if (!(pwd || list || read)) return null;
  if (words[0]?.toLowerCase() === '-literalpath') words=words.slice(1);
  if (words.length > 1 || (pwd && words.length) || (read && !words.length) || words[0]?.startsWith('-')) return null;
  const relative = words[0] ?? '.';
  if (/[&;|$<>*\x60()]/.test(relative)) return null;
  const target = await checked(root,partsOf(relative.replace(/^\.[\\/]/,'')));
  let stdout = root;
  let truncated = false;
  if (list) {
    const entries = (await readdir(target,{withFileTypes:true})).filter(x=>!protectedPart(x.name) && !x.isSymbolicLink());
    stdout = entries.slice(0,500).map(x=> x.name + (x.isDirectory() ? '/' : '')).join('\n');
    truncated = entries.length > 500;
  }
  if (read) {
    const content = decode(await readBytes(target));
    stdout = content.slice(0,100000);
    truncated = content.length > stdout.length;
  }
  return {cwd:root,program,args,stdout,stderr:'',exitCode:0,timedOut:false,truncated};
}

async function currentHash(target: string) {
  try {
    return digest(await readBytes(target));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}
export async function locateWrittenFile(root: string, relativePath: string, hash: string, bytes: number) {
  try {
    const target = await checked(root, partsOf(relativePath));
    const info = await lstat(target);
    if (!info.isFile()) fail(409, 'artifact_moved', '交付位置已不再是普通文件。');
    const matchesReceipt = info.size === bytes && digest(await readBytes(target)) === hash;
    return { path: target, relativePath, matchesReceipt };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') fail(404, 'artifact_missing', '交付文件已被移动或移除。');
    throw e;
  }
}
async function search(root: string, query: string, signal: AbortSignal) {
  const matches: { path: string; line: number; text: string }[] = [];
  let examined = 0;
  const dirs = [''];
  while (dirs.length && examined < 2000 && matches.length < 80) {
    const dir = dirs.shift()!;
    const absolute = await checked(root, dir ? partsOf(dir) : []);
    for (const entry of await readdir(absolute, { withFileTypes: true })) {
      signal.throwIfAborted();
      if (protectedPart(entry.name) || entry.isSymbolicLink()) continue;
      const relative = path.posix.join(dir, entry.name);
      if (entry.isDirectory()) {
        dirs.push(relative);
        continue;
      }
      if (!entry.isFile()) continue;
      examined++;
      const file = await checked(root, partsOf(relative));
      if ((await lstat(file)).size > 512000) continue;
      const bytes = await readFile(file);
      if (bytes.includes(0)) continue;
      const lines = bytes.toString('utf8').split(/\r?\n/);
      for (let i = 0; i < lines.length && matches.length < 80; i++)
        if (lines[i]!.includes(query))
          matches.push({ path: relative, line: i + 1, text: lines[i]!.slice(0, 500) });
      if (examined >= 2000 || matches.length >= 80) break;
    }
  }
  return { matches, examined, limited: examined >= 2000 || matches.length >= 80 };
}
export function stopChild(child: ReturnType<typeof spawn>) {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
  if (process.platform === 'win32') {
    const killer = spawn(
      path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'),
      ['/PID', String(child.pid), '/T', '/F'],
      { windowsHide: true, stdio: 'ignore' },
    );
    killer.on('error', () => child.kill());
  } else {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      child.kill('SIGKILL');
    }
  }
}
async function command(cwd: string, program: string, args: string[], signal: AbortSignal) {
  signal.throwIfAborted();
  const child = spawn(program, args, {
    cwd,
    env: scrubCommandEnv(process.env),
    shell: false,
    windowsHide: true,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let timedOut = false;
  const collect = (stream: NodeJS.ReadableStream) => {
    const result = { text: '', truncated: false };
    // Decode across chunks and measure the same units we slice. A false truncation
    // flag would disqualify a complete test run from Arena evidence.
    stream.setEncoding('utf8').on('data', (chunk: string) => {
      if (result.truncated) return;
      let remaining = 32000 - result.text.length;
      if (chunk.length > remaining) {
        result.truncated = true;
        if (remaining && /[\uDC00-\uDFFF]/.test(chunk[remaining]!)) remaining--;
      }
      result.text += chunk.slice(0, remaining);
    });
    return result;
  };
  const stdout = collect(child.stdout);
  const stderr = collect(child.stderr);
  const stop = () => {
    stopChild(child);
    if (process.platform !== 'win32' && child.pid && (child.exitCode !== null || child.signalCode !== null)) {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {}
    }
  };
  signal.addEventListener('abort', stop, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    stop();
  }, 120000);
  try {
    const code = await new Promise<number | null>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    signal.throwIfAborted();
    return { cwd, program, args, stdout: stdout.text, stderr: stderr.text, exitCode: code, timedOut,
      truncated: stdout.truncated || stderr.truncated };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
}
export async function runTool(
  ctx: Context,
  name: string,
  input: unknown,
  callId = randomUUID() as string,
) {
  ctx.signal.throwIfAborted();
  const emit = (kind: string, data: Data) => ctx.emit(kind, { id: callId, name, ...data });
  let testEvidence: Data | undefined;
  emit('tool.start', {
    detail: typeof input === 'object' && input ? String((input as Data).path ?? '') : '',
  });
  try {
    let result: unknown;
    const root = ctx.session.executionPath;
    if (name === 'model_info' && ctx.modelIdentity) {
      specs.model_info.schema.parse(input);
      result=ctx.modelIdentity();
    } else if (name === 'list_employees' && ctx.listEmployees) {
      specs.list_employees.schema.parse(input);
      result=ctx.listEmployees();
    } else if (name === 'delegate_tasks') {
      if (!ctx.delegateTasks) throw new Error('当前会话没有派工权限。');
      result = await ctx.delegateTasks(delegation.parse(input), runId => emit('team.started', { runId }));
    } else if (name === 'collect_results') {
      if (!ctx.collectResults) throw new Error('当前会话没有可读取的团队交付。');
      const query = resultQuery.parse(input);
      if (!query.taskId && (query.seq !== undefined || query.offset !== undefined)) throw new Error('请指定要读取的任务。');
      result = await ctx.collectResults(query);
    } else if (name === 'find_skills' && ctx.findSkills) {
      result = ctx.findSkills(specs.find_skills.schema.parse(input).query);
    } else if (name === 'use_skill' && ctx.useSkill) {
      const args = specs.use_skill.schema.parse(input);
      result = await ctx.useSkill(args.id, args.path);
    } else if (name === 'read_task_input') {
      if (!ctx.readTaskInput) throw new Error('当前会话没有这份任务资料。');
      const { taskId, offset } = specs.read_task_input.schema.parse(input);
      result = ctx.readTaskInput(taskId, offset);
    } else if (name === 'read_handoff') {
      if (!ctx.readHandoff) throw new Error('此任务没有已授权的上游文件。');
      const { seq, offset } = specs.read_handoff.schema.parse(input);
      result = await ctx.readHandoff(seq, offset);
    } else if (name === 'read_skill_resource') {
      if (!ctx.readSkillResource) throw new Error('此会话未绑定技能资源。');
      const {path} = specs.read_skill_resource.schema.parse(input);
      result = { path, text: await ctx.readSkillResource(path) };
    } else if (name === 'set_plan') {
      const { items } = specs.set_plan.schema.parse(input);
      ctx.emit('plan.updated', { items });
      result = { updated: items.length };
    } else {
      if (!root) throw new Error('尚未选择工作目录。可先交谈，或选择目录后继续。');
      switch (name) {
        case 'list_files': {
          const dir = await checked(root, partsOf(specs.list_files.schema.parse(input).path));
          const all = (await readdir(dir, { withFileTypes: true })).filter(
            (x) => !protectedPart(x.name) && !x.isSymbolicLink(),
          );
          result = {
            entries: all.slice(0, 500).map((x) => ({ name: x.name, directory: x.isDirectory() })),
            truncated: all.length > 500,
          };
          break;
        }
        case 'read_file': {
          const { path: p, offset = 0, expectedHash } = specs.read_file.schema.parse(input);
          const bytes = await readBytes(await checked(root, partsOf(p)));
          const sha256 = digest(bytes);
          if (expectedHash && sha256 !== expectedHash) throw new Error('文件内容已经改变，请从头重新读取。');
          const text = decode(bytes);
          // Offsets use UTF-16 code units. Keep both halves of a surrogate pair on the same page.
          const splitsPair = (at: number) => /[\uDC00-\uDFFF]/.test(text[at] ?? '');
          if (offset > text.length || splitsPair(offset)) throw new Error('读取位置无效，请使用上页返回的 nextOffset。');
          let end = Math.min(offset + 100000, text.length);
          if (splitsPair(end)) end--;
          result = {
            path: p,
            sha256,
            text: text.slice(offset, end),
            truncated: end < text.length,
            nextOffset: end < text.length ? end : null,
          };
          break;
        }
        case 'search_text':
          result = await search(root, specs.search_text.schema.parse(input).query, ctx.signal);
          break;
        case 'write_file': {
          if (ctx.session.mode === 'plan') throw new Error('计划模式只读。');
          const { path: p, content, expectedHash } = specs.write_file.schema.parse(input);
          const parts = partsOf(p);
          if (!parts.length) throw new Error('需要一个文件名。');
          const target = await checked(root, parts, true);
          let previousText: string | null = null;
          if (expectedHash !== null) {
            try {
              const prevBytes = await readBytes(target);
              if (digest(prevBytes) !== expectedHash)
                throw new Error('文件内容已经改变，请重新读取。');
              previousText = decode(prevBytes);
            } catch (e) {
              if ((e as NodeJS.ErrnoException).code === 'ENOENT')
                throw new Error('文件内容已经改变，请重新读取。');
              throw e;
            }
          } else if ((await currentHash(target)) !== null) {
            throw new Error('文件内容已经改变，请重新读取。');
          }
          const sensitiveWrite = isSensitiveWorkspacePath(p);
          const writeRisk = sensitiveWrite ? 'dangerous' : 'write';
          const writeRiskReason = sensitiveWrite ? '涉及敏感凭据或环境配置文件，需手动确认' : undefined;
          const detail = formatWriteApprovalDetail(root, p, expectedHash, content, previousText, {
            risk: writeRisk,
            riskReason: writeRiskReason,
          });
          const writeOutcome = normalizeApprovalOutcome(
            await ctx.approve(name, detail, {
              action: 'write_file',
              risk: writeRisk,
              riskReason: writeRiskReason,
              filePath: p,
            }),
          );
          if (!writeOutcome.allow) {
            throw new Error(writeOutcome.reason ? `用户拒绝写入：${writeOutcome.reason}` : '用户拒绝写入。');
          }
          ctx.signal.throwIfAborted();
          await withMutation(target, ctx.signal, async () => {
            await checked(root, parts, true);
            await mkdir(path.dirname(target), { recursive: true });
            const parent = await checked(root, parts.slice(0, -1));
            const temp = path.join(parent, '.shift-write-' + randomUUID());
            const h = await open(temp, 'wx', expectedHash ? (await lstat(target)).mode : 0o600);
            try {
              try {
                await h.writeFile(content, 'utf8');
                await h.sync();
              } finally {
                await h.close();
              }
              await checked(root, parts, true);
              if ((await currentHash(target)) !== expectedHash)
                throw new Error('审批期间文件已改变，原文件已保留。');
              ctx.signal.throwIfAborted();
              if (expectedHash === null) await link(temp, target);
              else await rename(temp, target);
            } finally {
              await rm(temp, { force: true });
            }
          });
          result = { path: p, sha256: digest(Buffer.from(content)), bytes: Buffer.byteLength(content) };
          break;
        }
        case 'run_command': {
          if (ctx.session.mode === 'plan' && !ctx.allowVerifyCommands) throw new Error('计划模式不执行命令。');
          const { program, args } = specs.run_command.schema.parse(input);
          const read = await workspaceReadCommand(root, program, args);
          if (read) { result = read; break; }
          const assessment = assessCommandRisk(program, args, root);
          if (ctx.session.mode === 'plan' && assessment.risk !== 'read' && assessment.risk !== 'safe-dev') {
            throw new Error('只读验证模式仅允许只读与测试验证命令，已拦截：' + (assessment.reason || program));
          }
          const commandText = [program, ...args].join(' ').trim();
          const suggestedRule = suggestCommandRule(program, args, assessment.risk);
          const cmdDetail = JSON.stringify({
            kind: 'run_command',
            cwd: root,
            program,
            args,
            risk: assessment.risk,
            ...(assessment.reason ? { riskReason: assessment.reason } : {}),
            ...(suggestedRule ? { suggestedRule } : {}),
          });
          const cmdOutcome = normalizeApprovalOutcome(
            await ctx.approve(name, cmdDetail, {
              action: 'run_command',
              risk: assessment.risk,
              riskReason: assessment.reason,
              commandText,
              suggestedRule,
            }),
          );
          if (!cmdOutcome.allow) {
            throw new Error(cmdOutcome.reason ? `用户拒绝执行命令：${cmdOutcome.reason}` : '用户拒绝执行命令。');
          }
          result = await withMutation(root, ctx.signal, async () => {
            const record = !!ctx.session.teamId && (ctx.session.mode === 'isolated' || ctx.allowVerifyCommands) &&
              testRunner(program, args);
            if (record) testEvidence = { testId: createHash('sha256').update(JSON.stringify([program,args])).digest('hex') };
            const before = record ? await testTree(root) : null;
            const output = await command(root, program, args, ctx.signal);
            if (testEvidence) {
              const after = before && await testTree(root);
              testEvidence.checkedTree = before && before === after ? before : null;
              testEvidence.testsPassed = output.exitCode === 0 && !output.timedOut && !output.truncated &&
                testOutputPassed(output.stdout + '\n' + output.stderr);
            }
            return output;
          });
          break;
        }
        default:
          throw new Error('未知工具 ' + name);
      }
    }
    const output = JSON.stringify(result);
    emit('tool.result', {
      ...testEvidence,
      output,
      ok: name !== 'run_command' || (result as { exitCode: number | null }).exitCode === 0,
    });
    return output;
  } catch (e) {
    const output = reason(e);
    if (!ctx.signal.aborted) emit('tool.result', { ...testEvidence, ok: false, output });
    ctx.signal.throwIfAborted();
    return JSON.stringify({ error: output });
  }
}
