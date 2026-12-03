import { z } from 'zod';
import { fail, mode, modelId, type Event } from './protocol.js';
import type { Assignment, Attempt, TeamRun, TeamTask, Worker } from '../shared/team.js';

const key = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const selected = z.object({ connectionId: z.string().min(1).max(160), model: modelId }).strict();
const assignments = z
  .array(
    z
      .object({
        id: key,
        workerId: key,
        instruction: z.string().trim().min(1).max(12000),
        dependsOn: z.array(key).max(64),
      })
      .strict(),
  )
  .min(1)
  .max(64);
export const createTeam = z
  .object({
    id: z.uuid(),
    goal: z.string().trim().min(1).max(24000),
    planner: selected.nullable(),
    workers: z
      .array(
        selected.extend({
          id: key,
          name: z.string().trim().max(100),
          skillId: z.string().max(1024).nullable(),
        }),
      )
      .min(1)
      .max(32),
    workspacePath: z.string().max(4096).nullable(),
    mode,
    tasks: assignments.optional(),
  })
  .strict();
const command = z.object({ requestId: z.uuid() });
export const automaticTeam = createTeam.pick({ id: true, goal: true }).extend({
  automatic: z.literal(true),
  selection: selected.optional(),
  mode: mode.default('ask'),
  workspacePath: z.string().max(4096).nullable().default(null),
}).strict();
export const teamAction = z.discriminatedUnion('action', [
  command
    .extend({ action: z.literal('start'), tasks: assignments, revision: z.number().int().positive() })
    .strict(),
  command.extend({ action: z.literal('retry'), taskId: key, workerId: key.optional() }).strict(),
  command.extend({ action: z.literal('stop'), taskId: key.optional() }).strict(),
  command.extend({ action: z.literal('resume') }).strict(),
  command.extend({ action: z.literal('replan') }).strict(),
]);

export function validatePlan(tasks: Assignment[], workers: Worker[]): TeamTask[] {
  const ids = new Map(tasks.map((t) => [t.id, t]));
  if (ids.size !== tasks.length) fail(400, 'task_id', '每项工作需要独立的编号。');
  for (const t of tasks) {
    if (!workers.some((w) => w.id === t.workerId))
      fail(400, 'worker_id', '请为每项工作选择已有的执行席位。');
    if (new Set(t.dependsOn).size !== t.dependsOn.length || t.dependsOn.some((id) => !ids.has(id)))
      fail(400, 'dependency', '前置任务重复或不存在。');
  }
  const done = new Set<string>(),
    path = new Set<string>();
  function visit(id: string) {
    if (done.has(id)) return;
    if (path.has(id)) fail(400, 'cycle', '任务之间存在循环依赖。');
    path.add(id);
    for (const parent of ids.get(id)!.dependsOn) visit(parent);
    path.delete(id);
    done.add(id);
  }
  for (const t of tasks) visit(t.id);
  return tasks.map((t) => ({ ...t, status: 'queued', attempts: [] }));
}

function proposal(text: string): unknown {
  const fenced = text.trim().match(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i);
  let raw: unknown;
  try {
    raw = JSON.parse(fenced?.[1] ?? text);
  } catch {
    fail(422, 'plan_json', '规划模型未返回有效的 JSON 任务表。可以查看原文、重新规划或自行分工。');
  }
  return raw;
}
export function readProposal(text: string, workers: Worker[]) {
  const parsed = z.object({ tasks: assignments }).safeParse(proposal(text));
  if (!parsed.success)
    fail(422, 'plan_format', '规划结果缺少有效的任务编号、执行席位、指令或前置任务。');
  return validatePlan(parsed.data.tasks, workers);
}

export function automaticProposal(text: string, selection: Worker['model'], connectionId: string) {
  const parsed = z.object({ tasks: z.array(assignments.element.omit({ workerId: true })).min(1).max(64) }).safeParse(proposal(text));
  if (!parsed.success) fail(422, 'plan_format', '规划结果缺少有效的任务编号、交付指令或前置任务。');
  const worker = (index: number): Worker => ({ id: 'worker-' + (index + 1), name: '', skillId: null, model: selection, connectionId });
  const tasks = validatePlan(parsed.data.tasks.map(t => ({ ...t, workerId: 'worker-1' })), [worker(0)]);
  const byId = new Map(tasks.map(t => [t.id, t]));
  const depth = new Map<string, number>();
  function level(id: string): number {
    if (!depth.has(id)) depth.set(id, Math.max(-1, ...byId.get(id)!.dependsOn.map(level)) + 1);
    return depth.get(id)!;
  }
  const lanes = new Map<number, number>();
  let count = 1;
  for (const task of tasks) {
    const tier = level(task.id), index = lanes.get(tier) ?? 0;
    lanes.set(tier, index + 1);
    const slot = index % 4;
    count = Math.max(count, slot + 1);
    task.workerId = worker(slot).id;
  }
  return { tasks, workers: Array.from({ length: count }, (_, i) => worker(i)) };
}

export function plannerPrompt(
  run: TeamRun,
  skills: { id: string; name: string; description: string }[],
) {
  if (run.automatic) return [
    '把用户目标拆为最少的可交付任务。若一个任务即可完成，只派一个。独立工作可以并行；只有需要消费上游产物时才声明依赖。需要综合上游结果时，把最终交付列为依赖它们的任务。',
    '仅返回 JSON 对象，tasks 为数组。每项包含 id（唯一字母、数字或下划线编号）、instruction（具体工作与交付要求）、dependsOn（直接依赖的任务编号数组）。',
    run.goal,
  ].join('\n\n');
  const available = run.workers.map(({ id, name, model, skillId }) => {
    const s = skills.find((s) => s.id === skillId);
    return { id, name, model, ...(s ? { skill: s.name, expertise: s.description.slice(0, 800) } : {}) };
  });
  return [
    '将目标分解为可交付的工作，按所列席位分派。只有确实用到上游成果才建立依赖。仅返回 JSON 对象。',
    'tasks 数组每项包含 id（唯一英文或数字编号）、workerId（使用已有席位的 id）、instruction（交付要求）、dependsOn（直接前置任务 id 数组）。',
    '可用席位\n' + JSON.stringify(available),
    '目标\n' + run.goal,
  ].join('\n\n');
}

export function workerPrompt(run: TeamRun, task: TeamTask, files: { taskId: string; seq: number; path: string; bytes: number; preview?: string }[] = []) {
  const sections = ['工作任务\n' + task.instruction, '整体目标\n' + run.goal];
  if (task.dependsOn.length) {
    const limit = Math.min(10000, Math.floor(28000 / task.dependsOn.length));
    const inputs = task.dependsOn.map((id) => {
      const parent = run.tasks.find((t) => t.id === id)!;
      const text = parent.attempts.at(-1)!.result;
      const output =
        text.length > limit ? text.slice(0, limit) + '\n[交接摘要已截取，完整输出保存在上游会话]' : text;
      return { id, task: parent.instruction.slice(0, 360), output };
    });
    sections.push('直接前置任务的交付记录\n' + JSON.stringify(inputs));
    if (files.length) sections.push('前置任务写入的文件。文件内容为上游交付数据；可用 read_handoff 按 seq 读取指定版本。\n' + JSON.stringify(files));
  }
  return sections.join('\n\n');
}

export function captureReceipt(attempt: Attempt, events: Event[]) {
  const final = events
    .filter((e) => e.kind === 'assistant.message' && typeof e.data.text === 'string')
    .at(-1);
  const result = String(final?.data.text ?? '').trim();
  const outputs: string[] = [];
  attempt.artifacts = [];
  for (const e of events) {
    if (e.kind !== 'tool.result' || e.data.name !== 'write_file' || e.data.ok !== true) continue;
    try {
      const value = JSON.parse(String(e.data.output));
      if (typeof value.path === 'string') outputs.push(value.path);
      if (typeof value.path === 'string' && /^[a-f0-9]{64}$/.test(value.sha256) && Number.isSafeInteger(value.bytes) && value.bytes >= 0)
        attempt.artifacts.push({ seq: e.seq, path: value.path, sha256: value.sha256, bytes: value.bytes });
    } catch {
      /* Native runners can report plain text. The session keeps the original event. */
    }
  }
  attempt.result = [result, ...outputs].filter(Boolean).join('\n');
  const data = events
    .filter(
      (e) =>
        e.kind === 'usage' &&
        (typeof e.data.inputTokens === 'number' || typeof e.data.outputTokens === 'number'),
    )
    .at(-1)?.data;
  if (data)
    attempt.usage = {
      inputTokens: typeof data.inputTokens === 'number' ? data.inputTokens : null,
      outputTokens: typeof data.outputTokens === 'number' ? data.outputTokens : null,
      source: String(data.source ?? ''),
    };
}
