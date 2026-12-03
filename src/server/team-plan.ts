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
        title: z.string().trim().min(1).max(100).optional(),
        access: z.enum(['read', 'write']).optional(),
        instruction: z.string().trim().min(1).max(12000),
        dependsOn: z.array(key).max(64),
      })
      .strict(),
  )
  .min(1)
  .max(64);
export const parallelWork = z.object({ tasks: z.array(assignments.element.omit({ workerId: true }).extend({
  employeeId: z.uuid().optional(),
})).min(1).max(64), finalArtifactTaskId: key.optional(), singleTaskReason: z.string().trim().min(1).max(500).optional() }).strict();
export const createTeam = z
  .object({
    id: z.uuid(),
    goal: z.string().trim().min(1).max(120000),
    parentSessionId: z.uuid().optional(),
    readOnly: z.boolean().optional(),
    planner: selected.nullable(),
    workers: z
      .array(
        selected.extend({
          id: key,
          name: z.string().trim().max(100),
          skillId: z.string().max(1024).nullable(),
          employeeId: z.uuid().optional(),
        }),
      )
      .min(1)
      .max(64),
    workspacePath: z.string().max(4096).nullable(),
    mode,
    tasks: assignments.optional(),
  })
  .strict();
const command = z.object({ requestId: z.uuid() });
export const automaticTeam = createTeam.pick({ id: true, goal: true, readOnly:true }).extend({
  automatic: z.literal(true),
  preferredEmployeeIds:z.array(z.uuid()).max(64).optional(),
  selection: selected.optional(),
  parentSessionId: z.uuid().optional(),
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
  command.extend({ action: z.literal('direct') }).strict(),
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

// Longest unfinished dependency chain first when ready branches compete for a seat.
export function readyByDependencyDepth(tasks: TeamTask[]): TeamTask[] {
  const completed = new Set(tasks.filter(task => task.status === 'completed').map(task => task.id));
  const queued = tasks.filter(task => task.status === 'queued');
  const ready = queued.filter(task => task.dependsOn.every(id => completed.has(id)));
  if (ready.length < 2) return ready;
  const successors = new Map<string, string[]>();
  for (const task of queued) {
    for (const parent of task.dependsOn) {
      const children = successors.get(parent);
      if (children) children.push(task.id);
      else successors.set(parent, [task.id]);
    }
  }
  const depths = new Map<string,number>();
  function depth(id: string): number {
    const known = depths.get(id);
    if (known !== undefined) return known;
    let longest = 0;
    for (const child of successors.get(id) ?? []) longest = Math.max(longest, 1 + depth(child));
    depths.set(id, longest);
    return longest;
  }
  return ready.sort((a,b) => depth(b.id) - depth(a.id));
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

export function automaticProposal(text: string, model: string, connectionId: string, employees: Worker[] = [], requireParallel = true, coordinatorModel?: string, existing?: Pick<TeamRun, 'tasks' | 'workers'>) {
  const parsed = parallelWork.safeParse(proposal(text));
  if (!parsed.success) fail(422, 'plan_format', '无法读取分工。打开规划会话可查看原文。');
  const workers = new Map<string, Worker>((existing?.workers ?? []).map(worker => [worker.id, worker]));
  const prior = existing?.tasks ?? [];
  if (prior.length + parsed.data.tasks.length > 64) fail(400,'task_limit','每个并行任务最多支持 64 项分工。');
  const singleTaskReason = requireParallel && parsed.data.tasks.length === 1 ? parsed.data.singleTaskReason : undefined;
  const workerModel = singleTaskReason && coordinatorModel ? coordinatorModel : model;
  const items = parsed.data.tasks.map(({ employeeId, ...task }, index) => {
    const employee = employeeId ? employees.find(w => w.employeeId === employeeId) : undefined;
    if (employeeId && !employee) fail(422, 'unknown_employee', '分工引用了当前团队中不可用的员工。');
    const worker = employee ?? { id: task.id, name: '', skillId: null, model: workerModel, connectionId };
    const workerId = employee ? 'e-' + employee.employeeId : 't-' + (prior.length + index + 1);
    workers.set(workerId, { ...worker, id: workerId });
    return { ...task, workerId };
  });
  const roster = [...workers.values()];
  const tasks = validatePlan([...prior,...items], roster).slice(prior.length);
  if (requireParallel && !singleTaskReason && new Set(tasks.filter(t => !t.dependsOn.length).map(t => t.workerId)).size < 2)
    fail(422, 'serial_plan', '规划只给出一条执行路径。可重新规划，或回到对话直接执行。');
  const combined = [...prior,...tasks];
  const predecessors = new Set(combined.flatMap(t => t.dependsOn));
  const leaves = combined.filter(t => !predecessors.has(t.id));
  const final = parsed.data.finalArtifactTaskId;
  return { tasks, workers:roster, ...(singleTaskReason ? { singleTaskReason } : {}), ...(final && leaves.length === 1 && leaves[0]!.id === final ? { finalArtifactTaskId:final } : {}) };
}

export function plannerPrompt(
  run: TeamRun,
  skills: { id: string; name: string; description: string }[],
  employees: Worker[] = [],
) {
  const preserveSubject = '分工时保留用户所指的对象和要求。席位、技能和作者名说明工作方法。';
  if (run.automatic) return [
    preserveSubject,
    '用户明确选择并行。优先找出可以从现在开始、各自产出有用结果的独立工作。若必须围绕同一状态逐步推进，且拆开没有收益，只提交一项完整任务，在顶层填写 singleTaskReason 说明具体依赖。只在确实要消费另一项产物时才声明依赖。控制总体工作量；避免重复解答和例行的总结调用。需要共同交付一个文件时明确唯一写入者。说明每项工作的范围、切入点、交付物与可核对的完成条件。',
    '可以调用 delegate_tasks 时一次派出任务。工具会等待并返回真实交付。收到结果后，如果发现新的独立工作，可再次调用 delegate_tasks 创建子会话；新任务使用新的 id，可引用已有任务的 id 作为直接依赖。如果你还有独立工作要做，可以设置 background=true，在需要交付时调用 collect_results。根据真实结果回答用户。当一项任务负责整合所有分支并写出用户要的最终文件，而且没有待复核事项时，可在顶层指定 finalArtifactTaskId。其余情况由你读回交付后作判断。没有派工工具时返回 JSON 对象。tasks 为数组。每项包含 id（唯一的字母数字编号）、title（工作简称）、instruction（职责与交付）、access（只读分析为 read，需要修改文件为 write）、dependsOn（直接依赖编号）。按目标语言命名。没有合适的已聘员工时由新的子代理承担。',
    ...(run.preferredEmployeeIds?.length ? ['用户为这次工作选定了优先员工。按他们的技能安排相应工作，其他独立工作仍可新建子会话。所选 employeeId：' + run.preferredEmployeeIds.join(', ')] : []),
    ...(employees.length ? ['可用员工，可用 employeeId 指派。其余任务省略 employeeId。\n' + JSON.stringify(employees.map(w => ({ employeeId: w.employeeId, name: w.name, skill: skills.find(s => s.id === w.skillId)?.description.slice(0, 400) })))] : []),
    run.goal,
  ].join('\n\n');
  const available = run.workers.map(({ id, name, model, skillId }) => {
    const s = skills.find((s) => s.id === skillId);
    return { id, name, model, ...(s ? { skill: s.name, expertise: s.description.slice(0, 800) } : {}) };
  });
  return [
    preserveSubject,
    '将目标分解为可交付的工作，按所列席位分派。只有确实用到上游成果才建立依赖。仅返回 JSON 对象。',
    'tasks 数组每项包含 id（唯一英文或数字编号）、workerId（使用已有席位的 id）、instruction（交付要求）、dependsOn（直接前置任务 id 数组）。',
    '可用席位\n' + JSON.stringify(available),
    '目标\n' + run.goal,
  ].join('\n\n');
}

export function workerPrompt(
  run: TeamRun, task: TeamTask,
  files: { taskId: string; seq: number; path: string; bytes: number; preview?: string }[] = [],
  supportsReferences = false,
) {
  let paged = false;
  function excerpt(text: string, limit: number, reference: string) {
    if (text.length <= limit) return text;
    paged = true;
    const tail = Math.floor(limit / 4);
    return text.slice(0, limit - tail) + '\n[…]\n' + text.slice(-tail) +
      '\n' + reference + '共 ' + text.length + ' 字符，可用 read_task_input 按 offset 读取原文。';
  }
  const sections = ['工作任务\n' + task.instruction];
  if (!task.instruction.includes(run.goal)) {
    const goal = supportsReferences ? excerpt(run.goal, 2400, '原请求（省略 taskId）') : run.goal;
    sections.push('用户在原会话中提出的目标\n' + goal);
  }
  if (run.conversationModel) sections.push('原会话的模型身份。原请求中指向该模型的称呼沿用此对象。\n' + JSON.stringify(run.conversationModel));
  if (task.dependsOn.length) {
    const limit = Math.min(supportsReferences ? 1600 : 10000, Math.floor((supportsReferences ? 6000 : 28000) / task.dependsOn.length));
    const inputs = task.dependsOn.map(id => {
      const parent = run.tasks.find(t => t.id === id)!;
      const text = parent.attempts.at(-1)!.result;
      const output = supportsReferences ? excerpt(text, limit, '上游任务 ' + id + ' ')
        : text.length > limit ? text.slice(0, limit) + '\n[节选，完整记录在上游会话]' : text;
      return { id, task:parent.instruction.slice(0,360), output };
    });
    sections.push('直接前置任务的交付记录\n' + JSON.stringify(inputs));
    if (files.length) sections.push((supportsReferences ? '前置任务写入的文件，可用 read_handoff 按 seq 读取对应版本。' : '前置任务写入的文件与可用节选。') + '\n' + JSON.stringify(files));
  }
  return { text:sections.join('\n\n'), paged };
}

export function captureReceipt(attempt: Attempt, events: Event[]) {
  const reported = events.filter(e => e.kind === 'model' && typeof e.data.model === 'string' && e.data.model.trim()).at(-1);
  if (reported) attempt.reportedModel=String(reported.data.model).slice(0,256);
  const final = events
    .filter((e) => e.kind === 'assistant.message' && typeof e.data.text === 'string')
    .at(-1);
  const result = String(final?.data.text ?? '').trim();
  if (typeof final?.data.deliverySessionId === 'string') attempt.deliverySessionId = final.data.deliverySessionId;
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
  attempt.result = result || [...new Set(outputs)].join('\n');
  const data = events
    .filter(
      (e) =>
        e.kind === 'usage' &&
        (typeof e.data.inputTokens === 'number' || typeof e.data.outputTokens === 'number'),
    )
    .at(-1)?.data;
  if (typeof data?.reportedUsd === 'number' && Number.isFinite(data.reportedUsd) && data.reportedUsd >= 0) attempt.reportedUsd=data.reportedUsd;
  if (data)
    attempt.usage = {
      inputTokens: typeof data.inputTokens === 'number' ? data.inputTokens : null,
      outputTokens: typeof data.outputTokens === 'number' ? data.outputTokens : null,
      source: String(data.source ?? ''),
    };
}
