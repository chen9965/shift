import { z } from 'zod';
import { approvalPolicy, fail, mode, modelId, type Event } from './protocol.js';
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
    approvalPolicy: approvalPolicy.optional(),
    tasks: assignments.optional(),
  })
  .strict();
const command = z.object({ requestId: z.uuid() });
export const automaticTeam = createTeam.pick({ id: true, goal: true, readOnly:true }).extend({
  automatic: z.literal(true),
  preset: z.enum(['arena']).optional(),
  preferredEmployeeIds:z.array(z.uuid()).max(64).optional(),
  selection: selected.optional(),
  parentSessionId: z.uuid().optional(),
  mode: mode.default('ask'),
  approvalPolicy: approvalPolicy.optional(),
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

function parseJson(candidate: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(candidate) };
  } catch {
    return { ok: false };
  }
}

function balancedObjectEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function proposal(text: string): unknown {
  const direct = parseJson(text.trim());
  if (direct.ok) return direct.value;

  let fallback: { value: unknown } | null = null;
  const isPlanObject = (value: unknown) =>
    !!value && typeof value === 'object' && !Array.isArray(value) && 'tasks' in value;

  const jsonFences: string[] = [];
  const otherFences: string[] = [];
  for (const match of text.matchAll(/\x60{3}[ \t]*([a-zA-Z0-9_-]*)[ \t]*\r?\n?([\s\S]*?)\r?\n?\x60{3}/g)) {
    const lang = (match[1] ?? '').toLowerCase();
    const body = match[2] ?? '';
    if (lang === 'json') jsonFences.push(body);
    else if (!lang) otherFences.push(body);
  }
  for (const block of [...jsonFences, ...otherFences]) {
    const parsed = parseJson(block.trim());
    if (!parsed.ok) continue;
    if (isPlanObject(parsed.value)) return parsed.value;
    fallback ??= { value: parsed.value };
  }

  let idx = text.indexOf('{');
  let attempts = 0;
  while (idx !== -1 && attempts < 64) {
    attempts++;
    const end = balancedObjectEnd(text, idx);
    if (end !== -1) {
      const parsed = parseJson(text.slice(idx, end + 1));
      if (parsed.ok) {
        if (isPlanObject(parsed.value)) return parsed.value;
        fallback ??= { value: parsed.value };
        idx = text.indexOf('{', end + 1);
      } else {
        idx = text.indexOf('{', idx + 1);
      }
    } else {
      idx = text.indexOf('{', idx + 1);
    }
  }

  if (fallback) return fallback.value;
  fail(422, 'plan_json', '规划模型未返回有效的 JSON 任务表。可以查看原文、重新规划或自行分工。');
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

/**
 * Built-in Shift Arena v4 multi-agent DAG preset (12 workers, 4 waves, 3 isolated candidate branches + differential test matrix):
 *  Wave 1 (3 parallel read-only scouts): scout_code || scout_tests || scout_edge
 *  Wave 2 (4 parallel builders): candidate_a (surgical) || candidate_b (spec-first) || candidate_c (edge-case specialist) || spec_tester (blind read-only)
 *  Wave 3 (4 parallel auditors): verifier_a || verifier_b || verifier_c || diff_tester (differential discriminating test matrix across A/B/C divergences)
 *  Wave 4 (cross-audit judge & synthesis): judge_synthesis (uses A/B/C diffs + blind spec + differential test matrix, fuses rival edge-case fixes, runs full tests)
 */
export function buildShiftArenaPlan(
  goal: string,
  selection: { connectionId: string; model: string },
  readOnly = false,
): { workers: Worker[]; tasks: TeamTask[]; finalArtifactTaskId: string } {
  const seat = (id: string, name: string): Worker => ({
    id,
    name,
    skillId: null,
    connectionId: selection.connectionId,
    model: selection.model,
  });

  const workers: Worker[] = [
    seat('scout_code', 'Codebase & Interface Scout'),
    seat('scout_tests', 'Test & Checklist Scout'),
    seat('scout_edge', 'Edge-Case & Regression Scout'),
    seat('candidate_a', 'Candidate A (Surgical)'),
    seat('candidate_b', 'Candidate B (Spec-First)'),
    seat('candidate_c', 'Candidate C (Edge-Case Specialist)'),
    seat('spec_tester', 'Blind Spec-Test Author'),
    seat('verifier_a', 'Adversarial Verifier A'),
    seat('verifier_b', 'Adversarial Verifier B'),
    seat('verifier_c', 'Adversarial Verifier C'),
    seat('diff_tester', 'Differential Discriminating Test Author'),
    seat('judge_synthesis', 'Cross-Audit Patch Judge & Synthesizer'),
  ];

  const writeAccess: 'read' | 'write' = readOnly ? 'read' : 'write';
  const assignments: Assignment[] = [
    {
      id: 'scout_code',
      workerId: 'scout_code',
      title: '源码与接口侦察',
      access: 'read',
      dependsOn: [],
      instruction:
        '只读侦察目标仓库：定位与需求相关的源码文件、符号定义、现有模式、调用链和需要新增或修改的精确文件路径，输出带行号引用的架构地图。不要修改任何文件。',
    },
    {
      id: 'scout_tests',
      workerId: 'scout_tests',
      title: '测试命令与验收清单侦察',
      access: 'read',
      dependsOn: [],
      instruction:
        '只读侦察测试基础设施：找出并实测一条可在本机快速运行的关联单测命令，整理同类测试模板与 fixture 规范，并将用户目标逐条拆解为带编号的需求验收清单 [R1..Rn]。不要修改任何文件。',
    },
    {
      id: 'scout_edge',
      workerId: 'scout_edge',
      title: '边界条件与回归排雷侦察',
      access: 'read',
      dependsOn: [],
      instruction:
        '只读排雷：排查现有调用方、导出接口、向后兼容风险（PASS_TO_PASS），列出需求中所有易错边界（空值、默认值、损坏输入、权限/缺失目录、精确报错文案、排序、去重、超时、平台差异）。不要修改任何文件。',
    },
    {
      id: 'candidate_a',
      workerId: 'candidate_a',
      title: '候选实现 A（极简外科派）',
      access: writeAccess,
      dependsOn: ['scout_code', 'scout_tests', 'scout_edge'],
      instruction:
        '基于三位侦察员的交付，采用最小改动、严格贴合原仓库风格的方式完整实现所有需求，补齐覆盖 [R1..Rn] 的单测并跑通回归测试，确保 git status 无临时探针文件，输出清晰 diff 与测试实证。',
    },
    {
      id: 'candidate_b',
      workerId: 'candidate_b',
      title: '候选实现 B（洁净室规格架构派）',
      access: writeAccess,
      dependsOn: ['scout_tests'],
      instruction:
        '洁净室反群体思维席位：刻意不接收源码侦察的架构预设，仅凭原始需求规格、接口契约与测试命令从第一性原理独立探查代码库并完成实现，避免三路同时继承同一侦察偏差；编写严格单测并跑通回归测试，确保 git status 干净。',
    },
    {
      id: 'candidate_c',
      workerId: 'candidate_c',
      title: '候选实现 C（边界防御专家派）',
      access: writeAccess,
      dependsOn: ['scout_code', 'scout_tests', 'scout_edge'],
      instruction:
        '独立于候选 A/B，以排雷报告与负面边界为核心切入点，重点守住异常/损坏输入、空值/零值、目录缺失、权限校验、精确错误文案与旧调用方兼容性，补齐针对性边界测试并跑满全绿，确保 git status 干净。',
    },
    {
      id: 'spec_tester',
      workerId: 'spec_tester',
      title: '盲写对抗规格测试',
      access: 'read',
      dependsOn: ['scout_code', 'scout_tests', 'scout_edge'],
      instruction:
        '不依赖任何候选实现代码，仅根据原始需求规格与接口契约设计可执行对抗测试用例与验收断言脚本（同时覆盖正向需求 [R1..Rn] 与负面/损坏/权限边界条件），供独立审查阶段交叉验证三位候选。',
    },
    {
      id: 'verifier_a',
      workerId: 'verifier_a',
      title: '新鲜上下文对抗审计 A',
      access: 'read',
      dependsOn: ['candidate_a', 'spec_tester', 'scout_tests'],
      instruction:
        '作为独立审查官先核查 git status 是否存在未清理的探针/临时文件或无关依赖改动，再逐条核对候选 A 的改动与盲测规格用例，必须真实执行受影响模块测试至全绿，指出任何遗漏需求、边界缺陷或回归风险，以 VERDICT: PASS 或 VERDICT: REVISE 明确结论。',
    },
    {
      id: 'verifier_b',
      workerId: 'verifier_b',
      title: '新鲜上下文对抗审计 B',
      access: 'read',
      dependsOn: ['candidate_b', 'spec_tester', 'scout_tests'],
      instruction:
        '作为独立审查官先核查 git status 是否存在未清理的探针/临时文件或无关依赖改动，再逐条核对候选 B 的改动与盲测规格用例，必须真实执行受影响模块测试至全绿，指出任何遗漏需求、边界缺陷或回归风险，以 VERDICT: PASS 或 VERDICT: REVISE 明确结论。',
    },
    {
      id: 'verifier_c',
      workerId: 'verifier_c',
      title: '新鲜上下文对抗审计 C',
      access: 'read',
      dependsOn: ['candidate_c', 'spec_tester', 'scout_tests'],
      instruction:
        '作为独立审查官先核查 git status 是否存在未清理的探针/临时文件或无关依赖改动，再逐条核对候选 C 的改动与盲测规格用例，必须真实执行受影响模块测试至全绿，指出任何遗漏需求、边界缺陷或回归风险，以 VERDICT: PASS 或 VERDICT: REVISE 明确结论。',
    },
    {
      id: 'diff_tester',
      workerId: 'diff_tester',
      title: '三路分歧判别测试矩阵',
      access: 'read',
      dependsOn: ['candidate_a', 'candidate_b', 'candidate_c', 'scout_tests'],
      instruction:
        '横向对比候选 A、B、C 的完整改动，定位三者在异常输入、默认值、权限、缺失路径、精确报错文案与兼容性上的每一处行为分歧；依据原始规格判定真实正确行为，编写只读判别测试矩阵对三路方案逐一实证并输出分歧实测报告。',
    },
    {
      id: 'judge_synthesis',
      workerId: 'judge_synthesis',
      title: '三路交叉裁判与融合终态合入',
      access: writeAccess,
      dependsOn: ['verifier_a', 'verifier_b', 'verifier_c', 'diff_tester', 'candidate_a', 'candidate_b', 'candidate_c'],
      instruction:
        '客观对比候选 A、B、C 三路的审计结论、三路分歧判别测试矩阵、git status 与完整 diff，选出最干净完整、回归风险最低的胜出方案（明确写出 WINNER: A / B / C 及 POLISH_NEEDED: YES / NO）；吸收另外两路在负面边界、错误文案或兼容性上的优势补齐全部残余缺口，跑满全套相关测试确认全绿后给出最终交付摘要。\n\n原始目标：\n' +
        goal.slice(0, 4000),
    },
  ];

  const tasks = validatePlan(assignments, workers);
  return { workers, tasks, finalArtifactTaskId: 'judge_synthesis' };
}
