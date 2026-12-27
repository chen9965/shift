import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { access, mkdir, mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import WebSocket from 'ws';
import { startShift } from '../../dist/server/index.js';
import {
  createMockPoolConfig,
  DEFAULT_CONCURRENCY,
  DEFAULT_TIMEOUT_SEC,
  loadPoolConfig,
  probePoolEndpoint,
  redactSecrets,
  registerPoolWithShift,
  sanitizePoolForDisk,
} from './pool.mjs';
import { ARM_ORDER, generateReport, scoreDirectory } from './report.mjs';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');

const ARM_ALIASES = {
  A: 'A_direct',
  A_direct: 'A_direct',
  B: 'B_fixed_serial',
  B_fixed_serial: 'B_fixed_serial',
  C: 'C_fixed_parallel',
  C_fixed_parallel: 'C_fixed_parallel',
  D_small: 'D_free_small',
  D_free_small: 'D_free_small',
  D_strong: 'D_free_strong',
  D_free_strong: 'D_free_strong',
};

const BLOCKED_PROGRAMS = new Set([
  'sudo',
  'su',
  'doas',
  'curl',
  'wget',
  'ssh',
  'scp',
  'sftp',
  'nc',
  'ncat',
  'netcat',
  'socat',
  'chmod',
  'chown',
  'mount',
  'umount',
  'dd',
  'mkfs',
  'shutdown',
  'reboot',
]);

async function loadTasksModule() {
  return import('./tasks.mjs');
}

function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

function formatJson(obj) {
  return JSON.stringify(obj, null, 2) + '\n';
}

async function fileExists(p) {
  try {
    await access(p);
    return true;
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
}

async function readJson(p) {
  return JSON.parse(await readFile(p, 'utf8'));
}

async function writeExclusiveJson(p, value) {
  await writeFile(p, formatJson(value), { flag: 'wx', encoding: 'utf8' });
}

async function writeAtomicJson(p, value) {
  const tmp = `${p}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
  await writeFile(tmp, formatJson(value), { flag: 'wx', encoding: 'utf8' });
  await rename(tmp, p);
}

function createMulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededShuffle(items, seed) {
  const arr = [...items];
  const rand = createMulberry32(seed);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export async function computeCodeHash() {
  const files = ['tasks.mjs', 'pool.mjs', 'runner.mjs', 'report.mjs'];
  const contents = await Promise.all(
    files.map(async (f) => {
      const raw = await readFile(path.join(__dirname, f), 'utf8');
      return `${f}\0${raw.replace(/\r\n/g, '\n')}`;
    }),
  );
  const pkgRaw = await readFile(path.join(REPO_ROOT, 'package.json'), 'utf8');
  contents.push(`package.json\0${pkgRaw.replace(/\r\n/g, '\n')}`);
  return sha256(contents.join('\0\0'));
}

async function readShiftVersion() {
  try {
    const pkg = await readJson(path.join(REPO_ROOT, 'package.json'));
    return String(pkg.version || '0.1.9');
  } catch {
    return '0.1.9';
  }
}

export function normalizeArms(rawArms) {
  if (!rawArms || !rawArms.length) return [...ARM_ORDER];
  const list = Array.isArray(rawArms) ? rawArms : String(rawArms).split(',');
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const trimmed = String(item).trim();
    if (!trimmed) continue;
    const canonical = ARM_ALIASES[trimmed];
    if (!canonical) {
      throw new Error(
        `未知实验组: ${trimmed}（支持 A/A_direct, B/B_fixed_serial, C/C_fixed_parallel, D_small/D_free_small, D_strong/D_free_strong）`,
      );
    }
    if (!seen.has(canonical)) {
      seen.add(canonical);
      out.push(canonical);
    }
  }
  if (!out.length) throw new Error('至少需要指定 1 个实验组。');
  return out;
}

function createEphemeralSecrets() {
  const key = randomBytes(32);
  return {
    encrypt(text) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const enc = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      return Buffer.concat([iv, tag, enc]);
    },
    decrypt(bytes) {
      const buf = Buffer.from(bytes);
      const iv = buf.subarray(0, 12);
      const tag = buf.subarray(12, 28);
      const enc = buf.subarray(28);
      const decipher = createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
    },
  };
}

function isPathInside(candidate, root) {
  const rel = path.relative(path.resolve(root), path.resolve(candidate));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function isApprovalSafe(name, detailText, allowedRoots) {
  let detail = null;
  try {
    detail = JSON.parse(String(detailText || '{}'));
  } catch {
    return false;
  }
  const cwd = typeof detail?.cwd === 'string' ? detail.cwd : null;
  if (!cwd || !allowedRoots.some((root) => isPathInside(cwd, root))) {
    return false;
  }
  if (name === 'write_file') {
    return typeof detail.path === 'string' && detail.path.length > 0 && !path.isAbsolute(detail.path);
  }
  if (name === 'run_command') {
    const program = path.basename(String(detail.program || '')).toLowerCase();
    if (!program || BLOCKED_PROGRAMS.has(program)) return false;
    const args = Array.isArray(detail.args) ? detail.args.map(String) : [];
    if (program === 'rm' && args.some((a) => a === '/' || a.startsWith('/'))) return false;
    return true;
  }
  return false;
}

/**
 * Self-contained Shift local HTTP/WS client backed by real startShift().
 */
export async function createEvalShiftClient({ dataDir }) {
  let nextPickedDir = null;
  const openSockets = new Set();

  const instance = await startShift({
    dataDir,
    selectDirectory: async () => {
      const picked = nextPickedDir;
      nextPickedDir = null;
      return picked;
    },
    secrets: createEphemeralSecrets(),
  });

  const origin = instance.origin;
  const hash = new URL(instance.launchUrl).hash;
  const match = /^#bootstrap=(.+)$/.exec(hash);
  if (!match) {
    await instance.close();
    throw new Error('Shift launchUrl 缺少 #bootstrap token');
  }
  const bootRes = await fetch(`${origin}/api/bootstrap`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: match[1] }),
  });
  if (!bootRes.ok) {
    await instance.close();
    throw new Error(`Shift bootstrap 失败 (HTTP ${bootRes.status})`);
  }
  const setCookie = bootRes.headers.get('set-cookie');
  if (!setCookie) {
    await instance.close();
    throw new Error('Shift bootstrap 未返回 Set-Cookie');
  }
  const cookie = setCookie.split(';')[0];

  async function request(method, pathname, body) {
    const res = await fetch(`${origin}${pathname}`, {
      method,
      headers: {
        Cookie: cookie,
        ...(method === 'POST' ? { Origin: origin, 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      // non-JSON
    }
    return { status: res.status, ok: res.ok, text, json, data: json?.data, error: json?.error };
  }

  async function getJson(pathname) {
    const res = await request('GET', pathname);
    if (!res.ok) throw new Error(`GET ${pathname} failed (${res.status}): ${res.text}`);
    return res.data;
  }

  async function postJson(pathname, body = {}) {
    const res = await request('POST', pathname, body);
    if (!res.ok) throw new Error(`POST ${pathname} failed (${res.status}): ${res.text}`);
    return res.data;
  }

  function subscribeWs(wsPath, onMessage) {
    const wsUrl = origin.replace(/^http:/, 'ws:') + wsPath;
    const ws = new WebSocket(wsUrl, { headers: { Origin: origin, Cookie: cookie } });
    openSockets.add(ws);
    const ready = new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });
    ws.on('message', (raw) => {
      try {
        onMessage(JSON.parse(String(raw)));
      } catch {
        // ignore malformed frame
      }
    });
    ws.on('close', () => openSockets.delete(ws));
    return {
      ws,
      ready,
      async close() {
        openSockets.delete(ws);
        if (ws.readyState === WebSocket.CLOSED) return;
        await new Promise((resolve) => {
          ws.once('close', resolve);
          ws.terminate();
        });
      },
    };
  }

  async function grantWorkspace(dirPath) {
    nextPickedDir = dirPath;
    const res = await postJson('/api/workspaces/pick', {});
    return res.path;
  }

  async function approve(sessionId, approvalId, allow = true) {
    return postJson(`/api/sessions/${sessionId}/approvals/${approvalId}`, { allow });
  }

  async function close() {
    for (const sock of [...openSockets]) {
      try {
        sock.terminate();
      } catch {
        // ignore
      }
    }
    openSockets.clear();
    await instance.close();
  }

  return {
    origin,
    getJson,
    postJson,
    request,
    subscribeWs,
    grantWorkspace,
    approve,
    close,
  };
}

// ---------- Built-in Controllable Mock OpenAI SSE Server ----------

function sleep(ms, signal) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error('aborted'));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason ?? new Error('aborted'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function messageText(msg) {
  if (!msg) return '';
  if (typeof msg.content === 'string') return msg.content;
  if (Array.isArray(msg.content)) {
    return msg.content
      .map((p) => (typeof p === 'string' ? p : typeof p?.text === 'string' ? p.text : ''))
      .join('');
  }
  return '';
}

function parseHandoffFiles(promptText) {
  const marker = '前置任务写入的文件';
  const idx = promptText.indexOf(marker);
  if (idx === -1) return [];
  const nl = promptText.indexOf('\n', idx);
  if (nl === -1) return [];
  const rest = promptText.slice(nl + 1).trim();
  const end = rest.indexOf('\n\n');
  const raw = end >= 0 ? rest.slice(0, end) : rest;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Partition task.referenceFiles across write steps in task.frozenPlan so every file
 * has exactly one writer, respecting dependency ancestry (producers before consumers).
 */
function assignReferenceFilesToPlan(task) {
  const plan = task.frozenPlan ?? [];
  const byId = new Map(plan.map((s) => [s.id, s]));
  const writeSteps = plan.filter((s) => s.access !== 'read');
  const targetSteps = writeSteps.length ? writeSteps : plan.slice(-1);

  const ancMemo = new Map();
  function ancestors(id) {
    if (ancMemo.has(id)) return ancMemo.get(id);
    const set = new Set();
    ancMemo.set(id, set);
    const step = byId.get(id);
    if (step) {
      for (const dep of step.dependsOn ?? []) {
        set.add(dep);
        for (const a of ancestors(dep)) set.add(a);
      }
    }
    return set;
  }

  function stepDepth(id) {
    const step = byId.get(id);
    if (!step || !(step.dependsOn ?? []).length) return 0;
    return 1 + Math.max(...step.dependsOn.map(stepDepth));
  }

  const refPaths = Object.keys(task.referenceFiles ?? {});
  const owned = new Map(plan.map((s) => [s.id, []]));

  const mentionCount = new Map();
  for (const s of targetSteps) {
    const hay = `${s.title ?? ''} ${s.instruction ?? ''}`;
    let c = 0;
    for (const f of refPaths) {
      if (hay.includes(f) || hay.includes(path.posix.basename(f))) c++;
    }
    mentionCount.set(s.id, c);
  }

  const deepestWrite = [...targetSteps].sort((a, b) => stepDepth(b.id) - stepDepth(a.id))[0];

  for (const filePath of refPaths) {
    const base = path.posix.basename(filePath);
    let candidates = targetSteps.filter((s) => {
      const hay = `${s.title ?? ''} ${s.instruction ?? ''}`;
      return hay.includes(filePath) || hay.includes(base);
    });
    if (candidates.length > 1) {
      // If both an ancestor write step and a descendant write step mention the file,
      // the ancestor produces it and the descendant consumes it via handoff.
      const filtered = candidates.filter(
        (c) => !candidates.some((other) => other.id !== c.id && ancestors(c.id).has(other.id)),
      );
      if (filtered.length > 0) candidates = filtered;
    }
    let winner;
    if (candidates.length === 1) {
      winner = candidates[0];
    } else if (candidates.length > 1) {
      winner = [...candidates].sort(
        (a, b) =>
          (mentionCount.get(a.id) ?? 99) - (mentionCount.get(b.id) ?? 99) ||
          stepDepth(a.id) - stepDepth(b.id),
      )[0];
    } else {
      winner = deepestWrite;
    }
    if (winner) {
      owned.get(winner.id).push(filePath);
    }
  }

  return owned;
}

function pickReadTargetsForStep(task, step) {
  const starterPaths = Object.keys(task.starterFiles ?? {});
  if (!starterPaths.length) return [];
  const hay = `${step.title ?? ''} ${step.instruction ?? ''}`;
  const matched = starterPaths.filter((p) => hay.includes(p) || hay.includes(path.posix.basename(p)));
  return (matched.length ? matched : starterPaths).slice(0, 2);
}

function estimateTokens(text) {
  return Math.max(12, Math.ceil(String(text || '').length / 3.5));
}

function writeSse(res, payload) {
  if (res.writableEnded || res.destroyed) return;
  res.write(`data: ${typeof payload === 'string' ? payload : JSON.stringify(payload)}\n\n`);
}

/**
 * Controllable local OpenAI-compatible SSE Mock Server tailored to an evaluation task.
 * Exercises real multi-step Shift tools (read_file, read_handoff, write_file, delegate_tasks)
 * and deterministic per-branch delays so parallel overlap & speedup are genuinely measured.
 */
export async function createEvalMockServer(task, options = {}) {
  const branchDelayMs = options.branchDelayMs ?? 360;
  const writeStepDelayMs = options.writeStepDelayMs ?? 60;
  const directDelayMs = options.directDelayMs ?? 240;
  const planningSmallDelayMs = options.planningSmallDelayMs ?? 120;
  const planningStrongDelayMs = options.planningStrongDelayMs ?? 150;
  const workerModel = options.workerModel ?? 'mock-deepseek-chat';
  const plannerSmallModel = options.plannerSmallModel ?? workerModel;
  const plannerStrongModel = options.plannerStrongModel ?? 'mock-deepseek-reasoner';
  const simulateCostUsd = Boolean(options.simulateCostUsd);
  const failFirstKeyWith429 = Boolean(options.failFirstKeyWith429);
  const primaryKeyAuth = options.primaryKeyAuth ?? 'Bearer mock-pool-key-1';

  const ownedByStep = assignReferenceFilesToPlan(task);
  const modelsList = [...new Set([workerModel, plannerSmallModel, plannerStrongModel].filter(Boolean))].map(
    (id) => ({ id, object: 'model', created: 1700000000, owned_by: 'mock-eval' }),
  );
  const requests = [];
  let seq = 0;
  let failed429Count = 0;

  function makeUsage(promptText, completionText, model) {
    const prompt_tokens = estimateTokens(promptText);
    const completion_tokens = estimateTokens(completionText);
    const usage = { prompt_tokens, completion_tokens, total_tokens: prompt_tokens + completion_tokens };
    if (simulateCostUsd) {
      const rate = model === plannerStrongModel ? 0.000002 : 0.0000005;
      usage.cost_usd = Number(((prompt_tokens + completion_tokens) * rate).toFixed(6));
    }
    return usage;
  }

  async function respondSse(res, signal, { model, text = '', toolCalls = [], usage }) {
    const chunkId = `chatcmpl-mock-${randomUUID().slice(0, 12)}`;
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    });
    res.flushHeaders?.();

    if (text) {
      const mid = Math.ceil(text.length / 2);
      writeSse(res, {
        id: chunkId,
        object: 'chat.completion.chunk',
        model,
        choices: [{ index: 0, delta: { content: text.slice(0, mid) }, finish_reason: null }],
      });
      if (text.length > mid && !signal.aborted) {
        await sleep(15, signal);
        writeSse(res, {
          id: chunkId,
          object: 'chat.completion.chunk',
          model,
          choices: [{ index: 0, delta: { content: text.slice(mid) }, finish_reason: null }],
        });
      }
    }

    for (let i = 0; i < toolCalls.length; i++) {
      const tc = toolCalls[i];
      writeSse(res, {
        id: chunkId,
        object: 'chat.completion.chunk',
        model,
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [
                {
                  index: i,
                  id: tc.id || `call_${seq}_${i}`,
                  type: 'function',
                  function: {
                    name: tc.name,
                    arguments:
                      typeof tc.arguments === 'string'
                        ? tc.arguments
                        : JSON.stringify(tc.arguments ?? {}),
                  },
                },
              ],
            },
            finish_reason: null,
          },
        ],
      });
    }

    writeSse(res, {
      id: chunkId,
      object: 'chat.completion.chunk',
      model,
      choices: [{ index: 0, delta: {}, finish_reason: toolCalls.length ? 'tool_calls' : 'stop' }],
    });

    if (usage) {
      writeSse(res, {
        id: chunkId,
        object: 'chat.completion.chunk',
        model,
        choices: [],
        usage,
      });
    }

    writeSse(res, '[DONE]');
    res.end();
  }

  function extractPriorHashes(messages) {
    const hashes = new Map();
    const written = new Set();
    const callById = new Map();
    for (const m of messages) {
      if (m.role === 'assistant' && Array.isArray(m.tool_calls)) {
        for (const tc of m.tool_calls) {
          callById.set(tc.id, { name: tc.function?.name, rawArgs: tc.function?.arguments });
        }
      } else if (m.role === 'tool') {
        const call = callById.get(m.tool_call_id);
        let parsed = null;
        try {
          parsed = JSON.parse(messageText(m));
        } catch {
          // ignore
        }
        if (call?.name === 'read_file') {
          let targetPath = parsed?.path;
          if (!targetPath) {
            try {
              targetPath = JSON.parse(call.rawArgs || '{}').path;
            } catch {
              // ignore
            }
          }
          if (targetPath) {
            hashes.set(targetPath, typeof parsed?.sha256 === 'string' ? parsed.sha256 : null);
          }
        } else if (call?.name === 'write_file' && parsed && !parsed.error && parsed.path) {
          written.add(parsed.path);
          if (typeof parsed.sha256 === 'string') hashes.set(parsed.path, parsed.sha256);
        }
      }
    }
    return { hashes, written };
  }

  function buildWorkerTurn(targetFiles, promptText, messages, handoffs, { isReadOnly = false, stepLabel = '' }) {
    const toolResultCount = messages.filter((m) => m.role === 'tool').length;
    const { hashes, written } = extractPriorHashes(messages);

    if (isReadOnly) {
      if (toolResultCount === 0) {
        const readCalls = targetFiles.map((p, idx) => ({
          id: `call_ro_${seq}_${idx}`,
          name: 'read_file',
          arguments: { path: p },
        }));
        return {
          delayMs: branchDelayMs,
          toolCalls: readCalls,
          text: '',
        };
      }
      return {
        delayMs: writeStepDelayMs,
        toolCalls: [],
        text: `[MOCK DRY-RUN] 已完成只读排查 (${stepLabel || task.id})，检查文件：${targetFiles.join(', ')}。`,
      };
    }

    const remainingToWrite = targetFiles.filter((p) => !written.has(p));
    const starterSet = new Set(Object.keys(task.starterFiles ?? {}));
    if (toolResultCount === 0) {
      const calls = [];
      for (let i = 0; i < handoffs.length; i++) {
        calls.push({
          id: `call_handoff_${seq}_${i}`,
          name: 'read_handoff',
          arguments: { seq: handoffs[i].seq, offset: 0 },
        });
      }
      for (let i = 0; i < remainingToWrite.length; i++) {
        if (starterSet.has(remainingToWrite[i])) {
          calls.push({
            id: `call_read_${seq}_${i}`,
            name: 'read_file',
            arguments: { path: remainingToWrite[i] },
          });
        }
      }
      if (calls.length > 0) {
        return { delayMs: branchDelayMs, toolCalls: calls, text: '' };
      }
    }

    if (remainingToWrite.length > 0) {
      const writeCalls = remainingToWrite.map((p, idx) => ({
        id: `call_write_${seq}_${idx}`,
        name: 'write_file',
        arguments: {
          path: p,
          content: task.referenceFiles[p],
          expectedHash: hashes.get(p) ?? null,
        },
      }));
      return {
        delayMs: toolResultCount === 0 ? branchDelayMs : writeStepDelayMs,
        toolCalls: writeCalls,
        text: '',
      };
    }

    return {
      delayMs: 30,
      toolCalls: [],
      text: `[MOCK DRY-RUN] 已完成交付 (${stepLabel || task.id})：${targetFiles.join(', ')}。`,
    };
  }

  const server = createServer(async (req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = u.pathname;
    const auth = req.headers.authorization || '';

    if (req.method === 'GET' && (pathname === '/models' || pathname === '/v1/models')) {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ object: 'list', data: modelsList }));
      return;
    }

    if (req.method === 'POST' && (pathname === '/chat/completions' || pathname === '/v1/chat/completions')) {
      const ac = new AbortController();
      let done = false;
      res.on('close', () => {
        if (!done && !ac.signal.aborted) ac.abort(new Error('client_disconnected'));
      });

      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const model = typeof body.model === 'string' ? body.model : workerModel;
      const messages = Array.isArray(body.messages) ? body.messages : [];
      const tools = Array.isArray(body.tools) ? body.tools : [];
      const toolNames = new Set(tools.map((t) => t.function?.name).filter(Boolean));
      const userMsgs = messages.filter((m) => m.role === 'user');
      const firstUserText = messageText(userMsgs[0]);
      const allText = messages.map(messageText).join('\n');

      const rec = { id: ++seq, model, auth, startedAt: Date.now(), status: null, kind: 'unknown' };
      requests.push(rec);

      // Optional 429 failover trigger on the very first primary-key call.
      if (failFirstKeyWith429 && failed429Count === 0 && auth === primaryKeyAuth) {
        failed429Count++;
        rec.status = 429;
        rec.kind = 'simulated-429';
        res.writeHead(429, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: { message: 'Simulated rate limit on primary pool key' } }));
        done = true;
        return;
      }

      try {
        const isWorkerPrompt = firstUserText.startsWith('工作任务\n');
        const isAutomaticPlanner = !isWorkerPrompt && firstUserText.includes('用户明确选择并行');
        const isHeterogeneousPlanner =
          !isWorkerPrompt && firstUserText.includes('将目标分解为可交付的工作');

        if (isAutomaticPlanner) {
          rec.kind = 'planner-automatic';
          const toolResultCount = messages.filter((m) => m.role === 'tool').length;
          const planDelay = model === plannerStrongModel ? planningStrongDelayMs : planningSmallDelayMs;
          await sleep(planDelay, ac.signal);

          if (toolResultCount === 0 && toolNames.has('delegate_tasks')) {
            const rootCount = task.frozenPlan.filter((s) => !(s.dependsOn ?? []).length).length;
            let delegateArgs;
            if (rootCount < 2) {
              delegateArgs = {
                background: false,
                singleTaskReason: '任务改动集中在单一模块且步骤强耦合，单分支直接完成更高效。',
                tasks: [
                  {
                    id: 'direct_all',
                    title: task.title,
                    access: 'write',
                    instruction: `COLLAPSED_ALL_FILES: ${task.prompt}`,
                    dependsOn: [],
                  },
                ],
              };
            } else {
              delegateArgs = {
                background: false,
                tasks: task.frozenPlan.map((s) => ({
                  id: s.id,
                  title: s.title,
                  access: s.access ?? 'write',
                  instruction: s.instruction,
                  dependsOn: [...(s.dependsOn ?? [])],
                })),
              };
            }
            const tc = [{ id: `call_delegate_${seq}`, name: 'delegate_tasks', arguments: delegateArgs }];
            rec.status = 200;
            await respondSse(res, ac.signal, {
              model,
              toolCalls: tc,
              usage: makeUsage(allText, JSON.stringify(delegateArgs), model),
            });
            done = true;
            return;
          }

          const summaryText = `[MOCK DRY-RUN] 规划协调完成（${model}），全部子任务已交付。`;
          rec.status = 200;
          await respondSse(res, ac.signal, {
            model,
            text: summaryText,
            usage: makeUsage(allText, summaryText, model),
          });
          done = true;
          return;
        }

        if (isHeterogeneousPlanner) {
          rec.kind = 'planner-heterogeneous';
          const planDelay = model === plannerStrongModel ? planningStrongDelayMs : planningSmallDelayMs;
          await sleep(planDelay, ac.signal);
          const seatIds = ['w1', 'w2', 'w3', 'w4'];
          const planPayload = {
            tasks: task.frozenPlan.map((s, idx) => ({
              id: s.id,
              workerId: seatIds[idx % seatIds.length],
              title: s.title,
              access: s.access ?? 'write',
              instruction: s.instruction,
              dependsOn: [...(s.dependsOn ?? [])],
            })),
          };
          const jsonText = JSON.stringify(planPayload, null, 2);
          rec.status = 200;
          await respondSse(res, ac.signal, {
            model,
            text: jsonText,
            usage: makeUsage(allText, jsonText, model),
          });
          done = true;
          return;
        }

        if (isWorkerPrompt) {
          rec.kind = 'worker';
          const matchedStep = task.frozenPlan.find((s) => firstUserText.startsWith(`工作任务\n${s.instruction}`));
          const handoffs = parseHandoffFiles(firstUserText);
          let turn;
          if (matchedStep) {
            if (matchedStep.access === 'read') {
              const readTargets = pickReadTargetsForStep(task, matchedStep);
              turn = buildWorkerTurn(readTargets, firstUserText, messages, [], {
                isReadOnly: true,
                stepLabel: matchedStep.id,
              });
            } else {
              const stepFiles = ownedByStep.get(matchedStep.id) ?? [];
              turn = buildWorkerTurn(stepFiles, firstUserText, messages, handoffs, {
                isReadOnly: false,
                stepLabel: matchedStep.id,
              });
            }
          } else {
            // Collapsed single-task worker (e.g. direct-small under automatic: true)
            const allRefFiles = Object.keys(task.referenceFiles ?? {});
            turn = buildWorkerTurn(allRefFiles, firstUserText, messages, handoffs, {
              isReadOnly: false,
              stepLabel: 'direct_all',
            });
          }
          await sleep(turn.delayMs, ac.signal);
          const completionPayload = turn.text || JSON.stringify(turn.toolCalls);
          rec.status = 200;
          await respondSse(res, ac.signal, {
            model,
            text: turn.text,
            toolCalls: turn.toolCalls,
            usage: makeUsage(allText, completionPayload, model),
          });
          done = true;
          return;
        }

        // Direct single-session mode (Arm A_direct)
        rec.kind = 'direct';
        const allRefFiles = Object.keys(task.referenceFiles ?? {});
        const starterSet = new Set(Object.keys(task.starterFiles ?? {}));
        const toolResultCount = messages.filter((m) => m.role === 'tool').length;
        const { hashes, written } = extractPriorHashes(messages);
        const remaining = allRefFiles.filter((p) => !written.has(p));
        const existingToRead = remaining.filter((p) => starterSet.has(p));

        let turn;
        if (toolResultCount === 0 && existingToRead.length > 0) {
          turn = {
            delayMs: directDelayMs,
            toolCalls: existingToRead.map((p, idx) => ({
              id: `call_dread_${seq}_${idx}`,
              name: 'read_file',
              arguments: { path: p },
            })),
            text: '',
          };
        } else if (remaining.length > 0) {
          turn = {
            delayMs:
              toolResultCount === 0 ? directDelayMs : writeStepDelayMs + 35 * remaining.length,
            toolCalls: remaining.map((p, idx) => ({
              id: `call_dwrite_${seq}_${idx}`,
              name: 'write_file',
              arguments: {
                path: p,
                content: task.referenceFiles[p],
                expectedHash: hashes.get(p) ?? null,
              },
            })),
            text: '',
          };
        } else {
          turn = {
            delayMs: 30,
            toolCalls: [],
            text: `[MOCK DRY-RUN] 直接会话已完成修改：${allRefFiles.join(', ')}。`,
          };
        }

        await sleep(turn.delayMs, ac.signal);
        const completionPayload = turn.text || JSON.stringify(turn.toolCalls);
        rec.status = 200;
        await respondSse(res, ac.signal, {
          model,
          text: turn.text,
          toolCalls: turn.toolCalls,
          usage: makeUsage(allText, completionPayload, model),
        });
        done = true;
      } catch (err) {
        if (ac.signal.aborted) {
          if (!res.destroyed) res.destroy();
          return;
        }
        if (!res.headersSent) {
          rec.status = 500;
          res.writeHead(500, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: { message: err instanceof Error ? err.message : String(err) } }));
        } else if (!res.destroyed) {
          res.end();
        }
      }
      return;
    }

    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { message: `Not found: ${req.method} ${pathname}` } }));
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });

  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/v1`;

  return {
    baseUrl,
    port,
    requests,
    async close() {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

// ---------- Shift Event & Metric Extraction ----------

function extractSessionEventStats(events, turnId = null) {
  const scoped = turnId ? events.filter((e) => e.turnId === turnId) : events;
  const approvalStart = new Map();
  let approvalWaitMs = 0;
  let approvalCount = 0;
  let toolCalls = 0;
  let handoffReads = 0;
  let writeConflicts = 0;
  let routeAttempts = 0;
  let routeFailovers = 0;
  let reportedModel = null;
  const artifacts = [];
  const runningIntervals = [];
  let runStart = null;

  for (const e of scoped) {
    if (e.kind === 'model' && typeof e.data?.model === 'string' && e.data.model.trim()) {
      reportedModel = e.data.model.trim();
    } else if (e.kind === 'approval.request' && e.data?.id) {
      approvalCount++;
      approvalStart.set(String(e.data.id), Number(e.at));
    } else if (e.kind === 'approval.resolved' && e.data?.id) {
      const start = approvalStart.get(String(e.data.id));
      if (start !== undefined && Number(e.at) >= start) {
        approvalWaitMs += Number(e.at) - start;
      }
    } else if (e.kind === 'tool.start') {
      toolCalls++;
      if (e.data?.name === 'read_handoff') handoffReads++;
    } else if (e.kind === 'tool.result') {
      if (e.data?.name === 'write_file' && e.data?.ok === true) {
        try {
          const parsed = JSON.parse(String(e.data.output));
          if (typeof parsed.path === 'string' && typeof parsed.sha256 === 'string') {
            artifacts.push({ path: parsed.path, sha256: parsed.sha256, bytes: parsed.bytes ?? 0 });
          }
        } catch {
          // ignore
        }
      } else if (e.data?.name === 'write_file' && e.data?.ok === false) {
        const out = String(e.data.output || '');
        if (/已改变|重新读取|conflict|changed/i.test(out)) writeConflicts++;
      }
    } else if (e.kind === 'route.attempt') {
      routeAttempts++;
    } else if (e.kind === 'route.result' && e.data?.retry === true) {
      routeFailovers++;
    } else if (e.kind === 'status') {
      const at = Number(e.at);
      if (e.data?.status === 'running') {
        if (runStart === null) runStart = at;
      } else if (runStart !== null) {
        if (at > runStart) runningIntervals.push([runStart, at]);
        runStart = null;
      }
    }
  }

  const lastUsage = scoped
    .filter(
      (e) =>
        e.kind === 'usage' &&
        (typeof e.data?.inputTokens === 'number' || typeof e.data?.outputTokens === 'number'),
    )
    .at(-1)?.data;

  const usage = lastUsage
    ? {
        inputTokens: typeof lastUsage.inputTokens === 'number' ? lastUsage.inputTokens : null,
        outputTokens: typeof lastUsage.outputTokens === 'number' ? lastUsage.outputTokens : null,
        reportedUsd:
          typeof lastUsage.reportedUsd === 'number' && Number.isFinite(lastUsage.reportedUsd)
            ? lastUsage.reportedUsd
            : null,
      }
    : null;

  return {
    reportedModel,
    approvalCount,
    approvalWaitMs,
    toolCalls,
    handoffReads,
    writeConflicts,
    routeAttempts,
    routeFailovers,
    artifacts,
    runningIntervals,
    usage,
  };
}

function computePeakOverlap(intervals) {
  const edges = [];
  for (const [start, end] of intervals) {
    if (typeof start === 'number' && typeof end === 'number' && end > start) {
      edges.push({ at: start, change: 1 }, { at: end, change: -1 });
    }
  }
  edges.sort((a, b) => a.at - b.at || a.change - b.change);
  let active = 0;
  let peak = 0;
  for (const e of edges) {
    active += e.change;
    if (active > peak) peak = active;
  }
  return peak;
}

function computeCriticalPathMs(tasksList) {
  const byId = new Map(tasksList.map((t) => [t.id, t]));
  const dur = (t) => {
    const a = t.attempts?.at(-1);
    if (!a || typeof a.startedAt !== 'number' || typeof a.endedAt !== 'number') return 0;
    return Math.max(0, a.endedAt - a.startedAt);
  };
  const memo = new Map();
  const longest = (id) => {
    if (memo.has(id)) return memo.get(id);
    const t = byId.get(id);
    if (!t) return 0;
    const deps = t.dependsOn ?? [];
    const before = deps.length ? Math.max(...deps.map(longest)) : 0;
    const val = before + dur(t);
    memo.set(id, val);
    return val;
  };
  if (!tasksList.length) return 0;
  return Math.max(...tasksList.map((t) => longest(t.id)));
}

// Porcelain's two status columns may start with a space. Preserve every byte
// of the filename, including leading spaces and Git's normally quoted paths.
// Report both affected paths for a rename, and actual files in new directories.
export async function changedFileReceipt(repoDir) {
  try {
    const { stdout } = await execFileAsync('git',
      ['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all'],
      { cwd: repoDir, encoding: 'utf8' });
    return { changedFiles: stdout.split('\0').filter(Boolean).map(record => record.slice(3)) };
  } catch {
    // Never describe a failed inspection as a clean worktree, or discard a
    // billable run's existing verification, usage and artifact receipts.
    return { changedFiles: null, changedFilesError: 'git_status_unavailable' };
  }
}

async function listPresentExpectedFiles(repoDir, expectedFiles) {
  const present = [];
  for (const rel of expectedFiles ?? []) {
    try {
      const info = await stat(path.join(repoDir, rel));
      if (info.isFile()) present.push(rel);
    } catch {
      // missing
    }
  }
  return present;
}

// ---------- Core Assignment Execution ----------

async function runSingleAssignment({
  assignment,
  task,
  protocol,
  poolConfig,
  folder,
  startOffset,
  mockOptions = {},
}) {
  const runsDir = path.join(folder, 'runs');
  await mkdir(runsDir, { recursive: true });
  const receiptPath = path.join(runsDir, `${assignment.blindId}.receipt.json`);
  const startedPath = path.join(runsDir, `${assignment.blindId}.started.json`);

  if (await fileExists(receiptPath)) {
    return { skipped: true, reason: 'already-completed', receiptPath };
  }
  if (await fileExists(startedPath)) {
    throw new Error(
      `检测到未终结的运行标记 ${startedPath}（无对应 .receipt.json）。为防止重复计费，已阻止重发；请人工核查后处理。`,
    );
  }

  const isMock = protocol.mode === 'mock-dry-run';
  const tempRoot = await realpath(await mkdtemp(path.join(os.tmpdir(), `shift-eval-${assignment.taskId}-`)));
  const dataDir = path.join(tempRoot, 'data');
  const repoDir = path.join(tempRoot, 'repo');
  await mkdir(dataDir, { recursive: true });

  const { materializeTask } = await loadTasksModule();
  const materialized = await materializeTask(task, repoDir);
  const startedAtIso = new Date().toISOString();

  // Write .started.json exclusively BEFORE any model API call (anti-double-billing lock).
  await writeExclusiveJson(startedPath, {
    schema: 1,
    blindId: assignment.blindId,
    taskId: task.id,
    category: task.category,
    arm: assignment.arm,
    rep: assignment.rep,
    mode: protocol.mode,
    startedAt: startedAtIso,
    baseCommit: materialized.baseCommit,
    taskHash: materialized.taskHash,
  });

  let mockServer = null;
  let client = null;
  let wsSub = null;
  let wallStart = Date.now();
  const timeoutMs = (protocol.timeoutSec ?? task.timeoutSec ?? DEFAULT_TIMEOUT_SEC) * 1000;

  let executionSummary = {
    status: 'error',
    error: null,
    teamId: null,
    sessionId: null,
    teamApiMode: null,
    routingMode: null,
    poolAccountCount: 0,
    plannerRequestedModel: null,
    plannerReportedModel: null,
    workerRequestedModel: null,
    workerReportedModels: [],
    plannedTaskCount: 0,
    completedTaskCount: 0,
    failedTaskCount: 0,
    plannedDag: null,
  };
  let timingSummary = {
    wallMs: 0,
    planningMs: 0,
    executionMs: 0,
    summaryMs: 0,
    approvalWaitMs: 0,
    criticalPathMs: 0,
    maxOverlapPeak: 0,
    overlapProven: false,
    workerIntervals: [],
  };
  let usageSummary = {
    inputTokens: null,
    outputTokens: null,
    reportedUsd: null,
    partialReportedUsd: null,
    reportedAttempts: 0,
    pricedAttempts: 0,
    totalAttempts: 0,
    usageComplete: false,
    costComplete: false,
    planningInputTokens: 0,
    planningOutputTokens: 0,
    planningReportedUsd: null,
    workerInputTokens: 0,
    workerOutputTokens: 0,
    workerReportedUsd: null,
    failedAttemptTokens: 0,
    failedAttemptUsd: 0,
  };
  let reliabilitySummary = {
    failures: 0,
    retries: 0,
    routeAttempts: 0,
    routeFailovers: 0,
    writeConflicts: 0,
    approvalCount: 0,
    toolCalls: 0,
    handoffReads: 0,
    timeout: false,
  };
  let deliveryArtifacts = [];

  try {
    let activePool = poolConfig;
    if (isMock) {
      mockServer = await createEvalMockServer(task, {
        workerModel: poolConfig.workerModel,
        plannerSmallModel: poolConfig.plannerSmallModel,
        plannerStrongModel: poolConfig.plannerStrongModel,
        ...mockOptions,
      });
      activePool = createMockPoolConfig(mockServer.baseUrl, {
        workerModel: poolConfig.workerModel,
        plannerSmallModel: poolConfig.plannerSmallModel,
        plannerStrongModel: poolConfig.plannerStrongModel,
        accountCount: Math.max(1, poolConfig.accounts?.length || 2),
        timeoutSec: protocol.timeoutSec ?? poolConfig.timeoutSec,
      });
    }

    client = await createEvalShiftClient({ dataDir });
    const grantedRepoDir = await client.grantWorkspace(repoDir);
    const canonicalDataDir = await realpath(dataDir);
    const allowedRoots = [grantedRepoDir, canonicalDataDir];
    const registered = await registerPoolWithShift(client, activePool, { startOffset });

    executionSummary.routingMode = registered.routingMode;
    executionSummary.poolAccountCount = registered.accountCount;
    executionSummary.workerRequestedModel = registered.worker.selection.model;

    const approvedIds = new Set();
    async function resolveSessionApprovals(sessionId) {
      let detail;
      try {
        detail = await client.getJson(`/api/sessions/${sessionId}`);
      } catch {
        return;
      }
      const resolved = new Set(
        detail.events.filter((e) => e.kind === 'approval.resolved').map((e) => String(e.data?.id)),
      );
      for (const e of detail.events) {
        if (e.kind !== 'approval.request') continue;
        const appId = String(e.data?.id || '');
        if (!appId || resolved.has(appId) || approvedIds.has(appId)) continue;
        approvedIds.add(appId);
        const allow = isApprovalSafe(e.data?.name, e.data?.detail, allowedRoots);
        try {
          await client.approve(sessionId, appId, allow);
        } catch {
          // already resolved or cancelled
        }
      }
    }

    if (assignment.arm === 'A_direct') {
      executionSummary.teamApiMode = 'direct';
      const session = await client.postJson('/api/sessions', {
        connectionId: registered.worker.selection.connectionId,
        model: registered.worker.selection.model,
        workspacePath: grantedRepoDir,
        mode: 'ask',
      });
      executionSummary.sessionId = session.id;

      wsSub = client.subscribeWs(`/ws?sessionId=${encodeURIComponent(session.id)}&after=0`, (ev) => {
        if (ev.kind === 'approval.request' && ev.data?.id) {
          const appId = String(ev.data.id);
          if (approvedIds.has(appId)) return;
          approvedIds.add(appId);
          const allow = isApprovalSafe(ev.data.name, ev.data.detail, allowedRoots);
          void client.approve(session.id, appId, allow).catch(() => {});
        }
      });
      await wsSub.ready;

      wallStart = Date.now();
      const sent = await client.postJson(`/api/sessions/${session.id}/messages`, {
        text: task.prompt,
        requestId: randomUUID(),
      });

      const deadline = Date.now() + timeoutMs;
      const terminalSet = new Set(['completed', 'failed', 'cancelled', 'interrupted']);
      let detail = null;
      while (Date.now() < deadline) {
        detail = await client.getJson(`/api/sessions/${session.id}`);
        if (detail.session.status === 'awaiting_approval') {
          await resolveSessionApprovals(session.id);
        }
        if (terminalSet.has(detail.session.status)) break;
        await sleep(25);
      }

      if (!detail || !terminalSet.has(detail.session.status)) {
        reliabilitySummary.timeout = true;
        try {
          await client.postJson(`/api/sessions/${session.id}/cancel`, {});
          await sleep(300);
          detail = await client.getJson(`/api/sessions/${session.id}`);
        } catch {
          // ignore
        }
      }

      const wallMs = Date.now() - wallStart;
      const stats = extractSessionEventStats(detail?.events ?? [], sent.turnId);
      const status = reliabilitySummary.timeout ? 'timeout' : detail?.session?.status ?? 'failed';
      const statusEv = (detail?.events ?? [])
        .filter((e) => e.turnId === sent.turnId && e.kind === 'status')
        .at(-1);

      executionSummary.status = status;
      executionSummary.error =
        status !== 'completed'
          ? redactSecrets(String(statusEv?.data?.message || (reliabilitySummary.timeout ? 'timeout' : 'failed')), activePool)
          : null;
      executionSummary.workerReportedModels = stats.reportedModel ? [stats.reportedModel] : [];
      executionSummary.plannedTaskCount = 1;
      executionSummary.completedTaskCount = status === 'completed' ? 1 : 0;
      executionSummary.failedTaskCount = status === 'completed' ? 0 : 1;

      timingSummary = {
        wallMs,
        planningMs: 0,
        executionMs: wallMs,
        summaryMs: 0,
        approvalWaitMs: stats.approvalWaitMs,
        criticalPathMs: wallMs,
        maxOverlapPeak: stats.runningIntervals.length > 0 ? 1 : 0,
        overlapProven: false,
        workerIntervals: stats.runningIntervals.length
          ? [
              {
                taskId: 'direct',
                workerId: 'direct',
                startMs: Math.max(0, stats.runningIntervals[0][0] - wallStart),
                endMs: Math.max(0, stats.runningIntervals.at(-1)[1] - wallStart),
                status,
              },
            ]
          : [],
      };

      const hasUsage = stats.usage !== null;
      const hasUsd = stats.usage?.reportedUsd !== null && stats.usage?.reportedUsd !== undefined;
      usageSummary = {
        inputTokens: stats.usage?.inputTokens ?? null,
        outputTokens: stats.usage?.outputTokens ?? null,
        reportedUsd: hasUsd ? stats.usage.reportedUsd : null,
        partialReportedUsd: null,
        reportedAttempts: hasUsage ? 1 : 0,
        pricedAttempts: hasUsd ? 1 : 0,
        totalAttempts: 1,
        usageComplete: hasUsage,
        costComplete: hasUsd,
        planningInputTokens: 0,
        planningOutputTokens: 0,
        planningReportedUsd: null,
        workerInputTokens: stats.usage?.inputTokens ?? 0,
        workerOutputTokens: stats.usage?.outputTokens ?? 0,
        workerReportedUsd: hasUsd ? stats.usage.reportedUsd : null,
        failedAttemptTokens:
          status !== 'completed' && hasUsage
            ? (stats.usage.inputTokens ?? 0) + (stats.usage.outputTokens ?? 0)
            : 0,
        failedAttemptUsd: status !== 'completed' && hasUsd ? stats.usage.reportedUsd : 0,
      };

      reliabilitySummary = {
        failures: status === 'completed' ? 0 : 1,
        retries: 0,
        routeAttempts: stats.routeAttempts,
        routeFailovers: stats.routeFailovers,
        writeConflicts: stats.writeConflicts,
        approvalCount: stats.approvalCount,
        toolCalls: stats.toolCalls,
        handoffReads: stats.handoffReads,
        timeout: reliabilitySummary.timeout,
      };
      deliveryArtifacts = stats.artifacts.map((a) => ({ taskId: 'direct', ...a }));
    } else {
      // Team-based arms: B_fixed_serial, C_fixed_parallel, D_free_small, D_free_strong
      const parent = await client.postJson('/api/sessions', {
        connectionId: registered.worker.selection.connectionId,
        model: registered.worker.selection.model,
        workspacePath: grantedRepoDir,
        mode: 'ask',
      });
      executionSummary.sessionId = parent.id;

      wsSub = client.subscribeWs('/ws?scope=activity', (ev) => {
        if (ev.kind === 'team.notice' && ev.data?.phase === 'approval') {
          const { childSessionId } = ev.data;
          if (childSessionId) void resolveSessionApprovals(childSessionId);
        }
      });
      await wsSub.ready;

      const teamId = randomUUID();
      executionSummary.teamId = teamId;
      let createPayload;

      if (assignment.arm === 'B_fixed_serial') {
        executionSummary.teamApiMode = 'fixed-serial';
        createPayload = {
          id: teamId,
          goal: task.prompt,
          parentSessionId: parent.id,
          planner: null,
          workers: [
            {
              id: 'w1',
              name: 'Serial Seat',
              skillId: null,
              connectionId: registered.worker.selection.connectionId,
              model: registered.worker.selection.model,
            },
          ],
          workspacePath: grantedRepoDir,
          mode: 'ask',
          tasks: task.frozenPlan.map((step) => ({
            id: step.id,
            workerId: 'w1',
            title: step.title,
            access: step.access ?? 'write',
            instruction: step.instruction,
            dependsOn: [...(step.dependsOn ?? [])],
          })),
        };
      } else if (assignment.arm === 'C_fixed_parallel') {
        executionSummary.teamApiMode = 'fixed-parallel';
        createPayload = {
          id: teamId,
          goal: task.prompt,
          parentSessionId: parent.id,
          planner: null,
          workers: task.frozenPlan.map((step, i) => ({
            id: `w${i + 1}`,
            name: (step.title || `Seat ${i + 1}`).slice(0, 100),
            skillId: null,
            connectionId: registered.worker.selection.connectionId,
            model: registered.worker.selection.model,
          })),
          workspacePath: grantedRepoDir,
          mode: 'ask',
          tasks: task.frozenPlan.map((step, i) => ({
            id: step.id,
            workerId: `w${i + 1}`,
            title: step.title,
            access: step.access ?? 'write',
            instruction: step.instruction,
            dependsOn: [...(step.dependsOn ?? [])],
          })),
        };
      } else if (assignment.arm === 'D_free_small' || assignment.arm === 'D_free_strong') {
        const isStrong = assignment.arm === 'D_free_strong';
        const plannerReg = isStrong ? registered.plannerStrong : registered.plannerSmall;
        if (!plannerReg) {
          throw new Error(`实验组 ${assignment.arm} 缺少对应的规划模型连接。`);
        }
        executionSummary.plannerRequestedModel = plannerReg.selection.model;

        const sameAsWorker =
          plannerReg.selection.connectionId === registered.worker.selection.connectionId &&
          plannerReg.selection.model === registered.worker.selection.model;
        const hasStrongInProtocol = (protocol.arms ?? []).includes('D_free_strong');
        const dMode = protocol.dMode ?? 'auto';
        const useAutomatic =
          !isStrong &&
          sameAsWorker &&
          (dMode === 'automatic' || (dMode === 'auto' && !hasStrongInProtocol));

        if (useAutomatic) {
          executionSummary.teamApiMode = 'automatic';
          createPayload = {
            id: teamId,
            automatic: true,
            goal: task.prompt,
            parentSessionId: parent.id,
            selection: plannerReg.selection,
            workspacePath: grantedRepoDir,
            mode: 'ask',
          };
        } else {
          executionSummary.teamApiMode = 'heterogeneous-planner';
          createPayload = {
            id: teamId,
            goal: task.prompt,
            parentSessionId: parent.id,
            planner: plannerReg.selection,
            workers: [1, 2, 3, 4].map((n) => ({
              id: `w${n}`,
              name: `Worker ${n}`,
              skillId: null,
              connectionId: registered.worker.selection.connectionId,
              model: registered.worker.selection.model,
            })),
            workspacePath: grantedRepoDir,
            mode: 'ask',
          };
        }
      } else {
        throw new Error(`不支持的实验组: ${assignment.arm}`);
      }

      wallStart = Date.now();
      await client.postJson('/api/teams', createPayload);

      const deadline = Date.now() + timeoutMs;
      const terminalTeamStatuses = new Set(['completed', 'failed', 'cancelled', 'paused']);
      let team = null;
      while (Date.now() < deadline) {
        team = await client.getJson(`/api/teams/${teamId}`);
        // Belt-and-suspenders approval check for any child session awaiting approval.
        for (const t of team.tasks ?? []) {
          const live = t.attempts?.at(-1);
          if (live && (team.attention?.[t.id]?.approval || live.status === 'running')) {
            if (team.attention?.[t.id]?.approval) {
              await resolveSessionApprovals(live.sessionId);
            }
          }
        }
        if (terminalTeamStatuses.has(team.status)) break;
        await sleep(25);
      }

      if (!team || !terminalTeamStatuses.has(team.status)) {
        reliabilitySummary.timeout = true;
        try {
          await client.postJson(`/api/teams/${teamId}`, { action: 'stop', requestId: randomUUID() });
          await sleep(400);
          team = await client.getJson(`/api/teams/${teamId}`);
        } catch {
          // ignore
        }
      }

      const wallMs = Date.now() - wallStart;
      const planningAttempts = team?.planning ?? [];
      const workerAttempts = (team?.tasks ?? []).flatMap((t) =>
        (t.attempts ?? []).map((a) => ({ task: t, attempt: a })),
      );

      // Fetch full session event streams for every planning & worker attempt.
      const allWorkerRunningIntervals = [];
      const workerIntervalRows = [];
      const workerReportedModels = new Set();
      let plannerReportedModel = null;

      let totalApprovalWaitMs = 0;
      let totalApprovalCount = 0;
      let totalToolCalls = 0;
      let totalHandoffReads = 0;
      let totalWriteConflicts = 0;
      let totalRouteAttempts = 0;
      let totalRouteFailovers = 0;

      let planIn = 0;
      let planOut = 0;
      let planUsd = 0;
      let planPriced = 0;
      let workIn = 0;
      let workOut = 0;
      let workUsd = 0;
      let workPriced = 0;
      let reportedAttempts = 0;
      let pricedAttempts = 0;
      let failedAttemptTokens = 0;
      let failedAttemptUsd = 0;
      let attemptFailures = 0;

      for (const a of planningAttempts) {
        let events = [];
        try {
          const d = await client.getJson(`/api/sessions/${a.sessionId}`);
          events = d.events ?? [];
        } catch {
          // ignore
        }
        const st = extractSessionEventStats(events, a.turnId);
        if (a.reportedModel || st.reportedModel) plannerReportedModel = a.reportedModel || st.reportedModel;
        totalApprovalWaitMs += st.approvalWaitMs;
        totalApprovalCount += st.approvalCount;
        totalToolCalls += st.toolCalls;
        totalHandoffReads += st.handoffReads;
        totalWriteConflicts += st.writeConflicts;
        totalRouteAttempts += st.routeAttempts;
        totalRouteFailovers += st.routeFailovers;

        const u = a.usage ?? st.usage;
        const usd = typeof a.reportedUsd === 'number' ? a.reportedUsd : st.usage?.reportedUsd ?? null;
        if (u && (u.inputTokens !== null || u.outputTokens !== null)) {
          reportedAttempts++;
          planIn += u.inputTokens ?? 0;
          planOut += u.outputTokens ?? 0;
          if (a.status !== 'completed') {
            failedAttemptTokens += (u.inputTokens ?? 0) + (u.outputTokens ?? 0);
          }
        }
        if (typeof usd === 'number' && Number.isFinite(usd)) {
          pricedAttempts++;
          planPriced++;
          planUsd += usd;
          if (a.status !== 'completed') failedAttemptUsd += usd;
        }
        if (a.status !== 'completed') attemptFailures++;
      }

      for (const { task: teamTask, attempt: a } of workerAttempts) {
        let events = [];
        try {
          const d = await client.getJson(`/api/sessions/${a.sessionId}`);
          events = d.events ?? [];
        } catch {
          // ignore
        }
        const st = extractSessionEventStats(events, a.turnId);
        const repModel = a.reportedModel || st.reportedModel;
        if (repModel) workerReportedModels.add(repModel);
        totalApprovalWaitMs += st.approvalWaitMs;
        totalApprovalCount += st.approvalCount;
        totalToolCalls += st.toolCalls;
        totalHandoffReads += st.handoffReads;
        totalWriteConflicts += st.writeConflicts;
        totalRouteAttempts += st.routeAttempts;
        totalRouteFailovers += st.routeFailovers;

        for (const iv of st.runningIntervals) allWorkerRunningIntervals.push(iv);
        if (typeof a.startedAt === 'number' && typeof a.endedAt === 'number') {
          workerIntervalRows.push({
            taskId: teamTask.id,
            workerId: teamTask.workerId,
            startMs: Math.max(0, a.startedAt - wallStart),
            endMs: Math.max(0, a.endedAt - wallStart),
            status: a.status,
          });
        }

        for (const art of a.artifacts ?? st.artifacts) {
          deliveryArtifacts.push({
            taskId: teamTask.id,
            path: art.path,
            sha256: art.sha256,
            bytes: art.bytes,
          });
        }

        const u = a.usage ?? st.usage;
        const usd = typeof a.reportedUsd === 'number' ? a.reportedUsd : st.usage?.reportedUsd ?? null;
        if (u && (u.inputTokens !== null || u.outputTokens !== null)) {
          reportedAttempts++;
          workIn += u.inputTokens ?? 0;
          workOut += u.outputTokens ?? 0;
          if (a.status !== 'completed') {
            failedAttemptTokens += (u.inputTokens ?? 0) + (u.outputTokens ?? 0);
          }
        }
        if (typeof usd === 'number' && Number.isFinite(usd)) {
          pricedAttempts++;
          workPriced++;
          workUsd += usd;
          if (a.status !== 'completed') failedAttemptUsd += usd;
        }
        if (a.status !== 'completed') attemptFailures++;
      }

      const workerStarts = workerAttempts
        .map((w) => w.attempt.startedAt)
        .filter((v) => typeof v === 'number');
      const workerEnds = workerAttempts
        .map((w) => w.attempt.endedAt)
        .filter((v) => typeof v === 'number');
      const planStarts = planningAttempts
        .map((a) => a.startedAt)
        .filter((v) => typeof v === 'number');
      const planEnds = planningAttempts
        .map((a) => a.endedAt)
        .filter((v) => typeof v === 'number');

      let planningMs = 0;
      let summaryMs = 0;
      if (planningAttempts.length > 0 && planStarts.length > 0) {
        if (team?.automatic && workerStarts.length > 0) {
          planningMs = Math.max(0, Math.min(...workerStarts) - Math.min(...planStarts));
          if (planEnds.length > 0 && workerEnds.length > 0) {
            summaryMs = Math.max(0, Math.max(...planEnds) - Math.max(...workerEnds));
          }
        } else {
          planningMs = planningAttempts.reduce(
            (sum, a) =>
              sum +
              (typeof a.startedAt === 'number' && typeof a.endedAt === 'number'
                ? Math.max(0, a.endedAt - a.startedAt)
                : 0),
            0,
          );
        }
      }

      const executionMs =
        workerStarts.length && workerEnds.length
          ? Math.max(0, Math.max(...workerEnds) - Math.min(...workerStarts))
          : 0;

      const computedPeak = computePeakOverlap(allWorkerRunningIntervals);
      const shiftPeak = team?.execution?.peak ?? 0;
      const maxOverlapPeak = Math.max(shiftPeak, computedPeak);
      const totalAttempts = planningAttempts.length + workerAttempts.length;
      const usageComplete = totalAttempts > 0 && reportedAttempts === totalAttempts;
      const costComplete = totalAttempts > 0 && pricedAttempts === totalAttempts;
      const totalUsd = planUsd + workUsd;

      const teamTasks = team?.tasks ?? [];
      const completedTasks = teamTasks.filter((t) => t.status === 'completed').length;
      const failedTasks = teamTasks.filter((t) => t.status !== 'completed').length;
      const retries =
        teamTasks.reduce((acc, t) => acc + Math.max(0, (t.attempts?.length ?? 0) - 1), 0) +
        Math.max(0, planningAttempts.length - 1);

      const finalStatus = reliabilitySummary.timeout ? 'timeout' : team?.status ?? 'failed';
      const firstErr =
        planningAttempts.find((a) => a.error)?.error ||
        workerAttempts.find((w) => w.attempt.error)?.attempt.error ||
        null;

      executionSummary.status = finalStatus;
      executionSummary.error = firstErr ? redactSecrets(String(firstErr), activePool) : null;
      executionSummary.plannerReportedModel = plannerReportedModel;
      executionSummary.workerReportedModels = [...workerReportedModels];
      executionSummary.plannedTaskCount = teamTasks.length;
      executionSummary.completedTaskCount = completedTasks;
      executionSummary.failedTaskCount = failedTasks;
      executionSummary.plannedDag = teamTasks.map((t) => ({
        id: t.id,
        workerId: t.workerId,
        title: t.title ?? null,
        access: t.access ?? 'write',
        dependsOn: t.dependsOn ?? [],
        status: t.status,
      }));

      timingSummary = {
        wallMs,
        planningMs,
        executionMs,
        summaryMs,
        approvalWaitMs: totalApprovalWaitMs,
        criticalPathMs: computeCriticalPathMs(teamTasks),
        maxOverlapPeak,
        overlapProven: maxOverlapPeak >= 2,
        workerIntervals: workerIntervalRows,
      };

      usageSummary = {
        inputTokens: reportedAttempts > 0 ? planIn + workIn : null,
        outputTokens: reportedAttempts > 0 ? planOut + workOut : null,
        reportedUsd: costComplete ? Number(totalUsd.toFixed(6)) : null,
        partialReportedUsd: !costComplete && pricedAttempts > 0 ? Number(totalUsd.toFixed(6)) : null,
        reportedAttempts,
        pricedAttempts,
        totalAttempts,
        usageComplete,
        costComplete,
        planningInputTokens: planIn,
        planningOutputTokens: planOut,
        planningReportedUsd:
          planningAttempts.length > 0 && planPriced === planningAttempts.length
            ? Number(planUsd.toFixed(6))
            : null,
        workerInputTokens: workIn,
        workerOutputTokens: workOut,
        workerReportedUsd:
          workerAttempts.length > 0 && workPriced === workerAttempts.length
            ? Number(workUsd.toFixed(6))
            : null,
        failedAttemptTokens,
        failedAttemptUsd: Number(failedAttemptUsd.toFixed(6)),
      };

      reliabilitySummary = {
        failures: attemptFailures + (finalStatus !== 'completed' && attemptFailures === 0 ? 1 : 0),
        retries,
        routeAttempts: totalRouteAttempts,
        routeFailovers: totalRouteFailovers,
        writeConflicts: totalWriteConflicts,
        approvalCount: totalApprovalCount,
        toolCalls: totalToolCalls,
        handoffReads: totalHandoffReads,
        timeout: reliabilitySummary.timeout,
      };
    }
  } catch (err) {
    executionSummary.status = 'error';
    executionSummary.error = redactSecrets(err instanceof Error ? err.message : String(err), poolConfig);
    reliabilitySummary.failures += 1;
    timingSummary.wallMs = Date.now() - wallStart;
  } finally {
    if (wsSub) await wsSub.close().catch(() => {});
    if (client) await client.close().catch(() => {});
    if (mockServer) await mockServer.close().catch(() => {});
  }

  // Run hidden deterministic verification on repoDir after Shift closes.
  let verification;
  try {
    const rawVerify = await task.verify(repoDir);
    verification = {
      accepted: Boolean(rawVerify?.accepted),
      passed: Number(rawVerify?.passed ?? 0),
      total: Number(rawVerify?.total ?? 0),
      checks: Array.isArray(rawVerify?.checks) ? rawVerify.checks : [],
    };
  } catch (err) {
    verification = {
      accepted: false,
      passed: 0,
      total: 0,
      checks: [
        {
          name: 'verify-exception',
          ok: false,
          detail: err instanceof Error ? err.message : String(err),
        },
      ],
    };
  }

  const [presentExpectedFiles, changes] = await Promise.all([
    listPresentExpectedFiles(repoDir, task.expectedDeliveryFiles),
    changedFileReceipt(repoDir),
  ]);

  // Deduplicate artifacts by (taskId, path), keeping latest write receipt.
  const artMap = new Map();
  for (const a of deliveryArtifacts) {
    artMap.set(`${a.taskId}::${a.path}`, a);
  }

  const receipt = {
    schema: 1,
    mode: protocol.mode,
    blindId: assignment.blindId,
    taskId: task.id,
    category: task.category,
    arm: assignment.arm,
    rep: assignment.rep,
    startedAt: startedAtIso,
    finishedAt: new Date().toISOString(),
    shiftVersion: protocol.shiftVersion,
    baseCommit: materialized.baseCommit,
    taskHash: materialized.taskHash,
    execution: executionSummary,
    timing: timingSummary,
    usage: usageSummary,
    reliability: reliabilitySummary,
    delivery: {
      expectedFiles: task.expectedDeliveryFiles ?? [],
      presentExpectedFiles,
      ...changes,
      artifacts: [...artMap.values()],
    },
    verification,
  };

  await writeAtomicJson(receiptPath, receipt);
  await rm(tempRoot, { recursive: true, force: true });
  return { skipped: false, receiptPath, receipt };
}

// ---------- Public Subcommand APIs ----------

export async function runBaseline({ taskIds = null, quiet = false } = {}) {
  const { tasks, materializeTask } = await loadTasksModule();
  const selected = taskIds
    ? tasks.filter((t) => taskIds.includes(t.id))
    : tasks;
  if (!selected.length) throw new Error('未匹配到任何评测题目。');

  const results = [];
  for (const task of selected) {
    const tmp = await realpath(await mkdtemp(path.join(os.tmpdir(), `shift-baseline-${task.id}-`)));
    const starterDir = path.join(tmp, 'starter');
    const refDir = path.join(tmp, 'reference');
    try {
      await materializeTask(task, starterDir);
      const starterRes = await task.verify(starterDir);
      if (starterRes.accepted) {
        throw new Error(
          `Baseline 校验失败：题目 ${task.id} 在初始 starterFiles 上已经通过 (${starterRes.passed}/${starterRes.total})！`,
        );
      }

      await materializeTask(task, refDir);
      for (const [relPath, content] of Object.entries(task.referenceFiles ?? {})) {
        const abs = path.join(refDir, relPath);
        await mkdir(path.dirname(abs), { recursive: true });
        await writeFile(abs, content, 'utf8');
      }
      const refRes = await task.verify(refDir);
      if (!refRes.accepted || refRes.passed !== refRes.total || refRes.total <= 0) {
        const failed = (refRes.checks ?? [])
          .filter((c) => !c.ok)
          .map((c) => `${c.name}: ${c.detail ?? 'failed'}`)
          .join('; ');
        throw new Error(
          `Baseline 校验失败：题目 ${task.id} 应用 referenceFiles 后未 100% 通过 (${refRes.passed}/${refRes.total}): ${failed}`,
        );
      }
      results.push({
        id: task.id,
        category: task.category,
        starter: { accepted: starterRes.accepted, passed: starterRes.passed, total: starterRes.total },
        reference: { accepted: refRes.accepted, passed: refRes.passed, total: refRes.total },
      });
      if (!quiet) {
        console.log(
          `[OK] ${task.id.padEnd(26)} (${task.category.padEnd(20)}) starter=${starterRes.passed}/${starterRes.total} (FAIL) -> reference=${refRes.passed}/${refRes.total} (PASS)`,
        );
      }
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  }

  const totalChecks = results.reduce((acc, r) => acc + r.reference.total, 0);
  if (!quiet) {
    console.log(
      `\nBaseline 校验全部通过：${results.length}/${selected.length} 题初始失败且参考实现 100% 通过（总计 ${totalChecks} 项隐藏验收检查）。`,
    );
  }
  return { ok: true, count: results.length, totalChecks, results };
}

export async function freezeStudy(
  folder,
  {
    reps = 1,
    arms = null,
    taskIds = null,
    poolPath = null,
    mode = 'live',
    seed = null,
    concurrency = null,
    timeoutSec = null,
    dMode = 'auto',
    quiet = false,
  } = {},
) {
  const dir = path.resolve(folder);
  const protocolPath = path.join(dir, 'protocol.json');
  if (await fileExists(protocolPath)) {
    throw new Error(`协议文件已存在，拒绝覆盖：${protocolPath}`);
  }

  const { tasks, taskSha256 } = await loadTasksModule();
  const selectedTasks = taskIds
    ? taskIds.map((id) => {
        const found = tasks.find((t) => t.id === id);
        if (!found) throw new Error(`未知题目 ID: ${id}`);
        return found;
      })
    : tasks;
  if (!selectedTasks.length) throw new Error('至少需要冻结 1 道题。');
  if (!Number.isSafeInteger(reps) || reps < 1 || reps > 20) {
    throw new Error(`reps 必须为 1..20 的整数，收到: ${reps}`);
  }
  if (!['auto', 'automatic', 'heterogeneous'].includes(dMode)) {
    throw new Error(`--d-mode 仅支持 auto | automatic | heterogeneous，收到: ${dMode}`);
  }

  const canonicalMode = mode === 'mock' || mode === 'mock-dry-run' ? 'mock-dry-run' : 'live-pool';

  let poolConfig;
  if (poolPath || process.env.SHIFT_POOL_CONFIG) {
    poolConfig = await loadPoolConfig({ poolPath, requireKeys: false });
    if (canonicalMode === 'mock-dry-run') {
      poolConfig = { ...poolConfig, isMock: true, source: 'mock-with-pool-profile' };
    }
  } else if (canonicalMode === 'mock-dry-run') {
    poolConfig = createMockPoolConfig('http://127.0.0.1:0/v1', {
      concurrency: concurrency ?? DEFAULT_CONCURRENCY,
      timeoutSec: timeoutSec ?? 60,
    });
  } else {
    poolConfig = await loadPoolConfig({ requireKeys: false });
  }

  const requestedArms = normalizeArms(arms);
  const skippedArms = [];
  const activeArms = [];
  for (const arm of requestedArms) {
    if (arm === 'D_free_strong' && !poolConfig.plannerStrongModel) {
      skippedArms.push({
        arm: 'D_free_strong',
        reason: '未配置独立强规划模型 (plannerStrongModel)，自动跳过 D_free_strong。',
      });
      continue;
    }
    activeArms.push(arm);
  }
  if (!activeArms.length) throw new Error('过滤后没有可执行的实验组。');

  const resolvedSeed =
    seed !== null && seed !== undefined
      ? Number(seed) >>> 0
      : randomBytes(4).readUInt32BE(0);

  const rawAssignments = [];
  for (let rep = 1; rep <= reps; rep++) {
    for (const task of selectedTasks) {
      for (const arm of activeArms) {
        rawAssignments.push({
          blindId: randomUUID(),
          taskId: task.id,
          category: task.category,
          arm,
          rep,
        });
      }
    }
  }
  const assignments = seededShuffle(rawAssignments, resolvedSeed);

  const protocol = {
    schema: 1,
    preregisteredAt: new Date().toISOString(),
    mode: canonicalMode,
    shiftVersion: await readShiftVersion(),
    codeHash: await computeCodeHash(),
    seed: resolvedSeed,
    reps,
    dMode,
    concurrency: concurrency ?? poolConfig.concurrency ?? DEFAULT_CONCURRENCY,
    timeoutSec: timeoutSec ?? poolConfig.timeoutSec ?? DEFAULT_TIMEOUT_SEC,
    arms: activeArms,
    skippedArms,
    pool: sanitizePoolForDisk(poolConfig),
    taskHashes: selectedTasks.map((t) => ({
      id: t.id,
      category: t.category,
      title: t.title,
      sha256: taskSha256(t),
      timeoutSec: t.timeoutSec,
      frozenPlanTaskCount: t.frozenPlan.length,
      expectedDeliveryFiles: t.expectedDeliveryFiles,
    })),
    assignments,
  };

  await mkdir(path.join(dir, 'runs'), { recursive: true });
  await writeExclusiveJson(protocolPath, protocol);

  if (!quiet) {
    console.log(
      `已冻结 ${assignments.length} 条评测任务到 ${protocolPath} (mode=${canonicalMode}, tasks=${selectedTasks.length}, arms=${activeArms.join(',')}, reps=${reps})`,
    );
    if (skippedArms.length) {
      for (const s of skippedArms) console.log(`  [跳过] ${s.arm}: ${s.reason}`);
    }
  }
  return protocol;
}

export async function runStudy(
  folder,
  {
    mock = false,
    poolPath = null,
    concurrency = null,
    timeoutSec = null,
    mockOptions = {},
    quiet = false,
  } = {},
) {
  const dir = path.resolve(folder);
  const protocolPath = path.join(dir, 'protocol.json');
  const protocol = await readJson(protocolPath);

  const currentCodeHash = await computeCodeHash();
  if (protocol.codeHash !== currentCodeHash) {
    throw new Error(
      `评测代码哈希已变更 (protocol=${protocol.codeHash.slice(0, 12)}, current=${currentCodeHash.slice(0, 12)})，请使用冻结时的同一代码或重新 freeze。`,
    );
  }

  const isProtocolMock = protocol.mode === 'mock-dry-run';
  if (mock && !isProtocolMock) {
    throw new Error('该目录冻结为 live-pool 模式，严禁传入 --mock 混入模拟回执！');
  }
  if (!mock && isProtocolMock) {
    // Allow resuming a mock-frozen study cleanly while keeping mode strictly mock-dry-run.
  }

  let poolConfig;
  if (isProtocolMock) {
    poolConfig = createMockPoolConfig('http://127.0.0.1:0/v1', {
      workerModel: protocol.pool?.workerModel ?? 'mock-deepseek-chat',
      plannerSmallModel: protocol.pool?.plannerSmallModel ?? protocol.pool?.workerModel ?? 'mock-deepseek-chat',
      plannerStrongModel: protocol.pool?.plannerStrongModel ?? null,
      accountCount: Math.max(1, protocol.pool?.accountCount || 2),
      concurrency: concurrency ?? protocol.concurrency ?? DEFAULT_CONCURRENCY,
      timeoutSec: timeoutSec ?? protocol.timeoutSec ?? 60,
    });
  } else {
    poolConfig = await loadPoolConfig({ poolPath, requireKeys: true });
    await probePoolEndpoint(poolConfig);
  }

  const effectiveConcurrency = Math.max(
    1,
    Number(concurrency ?? protocol.concurrency ?? poolConfig.concurrency ?? DEFAULT_CONCURRENCY),
  );
  const effectiveProtocol = timeoutSec ? { ...protocol, timeoutSec } : protocol;

  const { tasks } = await loadTasksModule();
  const taskMap = new Map(tasks.map((t) => [t.id, t]));

  const queue = effectiveProtocol.assignments.map((assignment, idx) => ({ assignment, idx }));
  const completed = [];
  const skipped = [];
  let cursor = 0;

  async function workerLoop() {
    while (true) {
      const myIdx = cursor++;
      if (myIdx >= queue.length) return;
      const { assignment, idx } = queue[myIdx];
      const task = taskMap.get(assignment.taskId);
      if (!task) throw new Error(`找不到冻结的题目: ${assignment.taskId}`);
      const res = await runSingleAssignment({
        assignment,
        task,
        protocol: effectiveProtocol,
        poolConfig,
        folder: dir,
        startOffset: idx,
        mockOptions,
      });
      if (res.skipped) {
        skipped.push(assignment.blindId);
      } else {
        completed.push(res.receipt);
        if (!quiet) {
          const r = res.receipt;
          console.log(
            `[${r.mode}] ${r.taskId.padEnd(24)} ${r.arm.padEnd(17)} r${r.rep} -> ${r.verification.accepted ? 'PASS' : 'FAIL'} (${r.verification.passed}/${r.verification.total}) wall=${r.timing.wallMs}ms peak=${r.timing.maxOverlapPeak}x`,
          );
        }
      }
    }
  }

  const workers = Array.from(
    { length: Math.min(effectiveConcurrency, Math.max(1, queue.length)) },
    () => workerLoop(),
  );
  await Promise.all(workers);

  const summary = await scoreDirectory(dir);
  return {
    completedCount: completed.length,
    skippedCount: skipped.length,
    summary,
  };
}

// ---------- CLI Entrypoint ----------

function parseCliArgs(argv) {
  const [command, ...rest] = argv;
  const positional = [];
  const flags = {};
  for (let i = 0; i < rest.length; i++) {
    const token = rest[i];
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        flags[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const key = token.slice(2);
        const next = rest[i + 1];
        if (next === undefined || next.startsWith('--')) {
          flags[key] = true;
        } else {
          flags[key] = next;
          i++;
        }
      }
    } else {
      positional.push(token);
    }
  }
  return { command, positional, flags };
}

function splitCsv(val) {
  if (!val || val === true) return null;
  const list = String(val)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length ? list : null;
}

async function main() {
  const { command, positional, flags } = parseCliArgs(process.argv.slice(2));
  if (!command || command === '--help' || command === 'help') {
    console.log(
      [
        '用法: node experiments/parallel-eval/runner.mjs <command> [options]',
        '',
        '子命令:',
        '  baseline [--tasks id1,id2]',
        '  freeze <dir> [--reps 1] [--arms A,B,C,D_small,D_strong] [--tasks id1,id2] [--pool <file>] [--mode live|mock] [--seed <int>] [--d-mode auto|automatic|heterogeneous]',
        '  run <dir> [--mock] [--pool <file>] [--concurrency 2] [--timeout <sec>]',
        '  score <dir>',
        '  report <dir> [--export-video-json <path>]',
      ].join('\n'),
    );
    return;
  }

  if (command === 'baseline') {
    await runBaseline({ taskIds: splitCsv(flags.tasks) });
    return;
  }

  const dir = positional[0];
  if (!dir) throw new Error(`子命令 ${command} 需要指定目录 <dir>。`);

  if (command === 'freeze') {
    await freezeStudy(dir, {
      reps: flags.reps !== undefined ? Number(flags.reps) : 1,
      arms: splitCsv(flags.arms),
      taskIds: splitCsv(flags.tasks),
      poolPath: typeof flags.pool === 'string' ? flags.pool : null,
      mode: typeof flags.mode === 'string' ? flags.mode : 'live',
      seed: flags.seed !== undefined ? Number(flags.seed) : null,
      concurrency: flags.concurrency !== undefined ? Number(flags.concurrency) : null,
      timeoutSec: flags.timeout !== undefined ? Number(flags.timeout) : null,
      dMode: typeof flags['d-mode'] === 'string' ? flags['d-mode'] : 'auto',
    });
    return;
  }

  if (command === 'run') {
    const out = await runStudy(dir, {
      mock: Boolean(flags.mock),
      poolPath: typeof flags.pool === 'string' ? flags.pool : null,
      concurrency: flags.concurrency !== undefined ? Number(flags.concurrency) : null,
      timeoutSec: flags.timeout !== undefined ? Number(flags.timeout) : null,
    });
    console.log(
      `\n运行完成：新完成 ${out.completedCount} 条，断点跳过 ${out.skippedCount} 条，汇总状态 ${out.summary.status} (${out.summary.completedAssignments}/${out.summary.plannedAssignments})。`,
    );
    return;
  }

  if (command === 'score') {
    const summary = await scoreDirectory(dir);
    console.log(formatJson({ mode: summary.mode, status: summary.status, arms: summary.arms, paired: summary.paired }));
    return;
  }

  if (command === 'report') {
    const out = await generateReport(dir, {
      exportVideoJson: typeof flags['export-video-json'] === 'string' ? flags['export-video-json'] : null,
    });
    console.log(
      formatJson({
        mode: out.summary.mode,
        status: out.summary.status,
        summaryPath: out.summaryPath,
        reportMdPath: out.reportMdPath,
        svgPath: out.svgPath,
        pngPath: out.pngPath,
        videoJsonPath: out.videoJsonPath,
      }),
    );
    return;
  }

  throw new Error(`未知子命令: ${command}`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
