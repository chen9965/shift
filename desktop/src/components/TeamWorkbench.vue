<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onDeactivated, onMounted, reactive, ref, watch } from 'vue';
import {
  ArrowUpRight,
  ChevronDown,
  Plus,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Square,
  TriangleAlert,
  X,
} from '@lucide/vue';
import ModelPickerMenu from './ModelPickerMenu.vue';
import TeamAssignments from './TeamAssignments.vue';
import TeamTaskGraph from './TeamTaskGraph.vue';
import SwarmBoard from './SwarmBoard.vue';
import EmployeePortrait from './EmployeePortrait.vue';
import ResultDocument from './ResultDocument.vue';
import type { PreviewTarget } from '@/utils/preview';
import ProviderGlyph from './ProviderGlyph.vue';
import { requestApi, shiftApi, type TeamFileOverlap } from '@/services/api';
import type {
  ApprovalPolicy,
  Assignment,
  Connection,
  ConnectionCatalogState,
  JobStatus,
  ModelSelection,
  SessionMode,
  Skill,
  TeamAttempt,
  TeamRun,
  TeamEmployee,
  TeamStatus,
  TeamTask,
  Worker,
} from '@/types/protocol';
import { createUuid, formatApprovalPreview, getPathBasename } from '@/utils/format';

const props = defineProps<{
  connections: Connection[];
  skills: Skill[];
  employees: TeamEmployee[];
  preferredEmployees:string[];
  catalogs: Record<string, ConnectionCatalogState | undefined>;
  parentSessionId: string | null;
  readOnly: boolean;
  active: boolean;
  composing:boolean;
  goalText:string;
  currentSession?:string|null;
  changed: number;
  returnView?: {runId:string;task:string|null;panel:'board'|'members'|'team'|'results'|'dependencies'}|null;
  selectedRunId?: string | null;
  createNonce?: number;
  initialWorkspace?: string | null;
  initialMode?: SessionMode;
  approvalPolicy?: ApprovalPolicy;
  selection?: ModelSelection | null;
}>();

const emit = defineEmits<{
  catalog: [id: string, refresh?: boolean];
  settings: [];
  configure: [];
  selectModel: [];
  created: [run:TeamRun];
  session: [id:string, view?:{runId:string;task:string|null;panel:'board'|'members'|'team'|'results'|'dependencies'}];
  preview: [target: PreviewTarget];
  employeesChanged: [];
  prefer:[id:string];
  changes: [id: string];
  'update:selectedRunId': [id: string | null];
  toast: [message: string, tone: 'neutral' | 'done' | 'fail'];
}>();

const names: Record<TeamStatus | JobStatus, string> = {
  planning: '规划中',
  review: '待确认分工',
  queued: '等待执行',
  running: '执行中',
  paused: '已暂停',
  failed: '需要处理',
  interrupted: '已中断',
  completed: '已完成',
  cancelled: '已停止',
};

const screen = ref<'new' | 'run'>('new');
let disposed = false;
onDeactivated(()=>closePicker());
const run = ref<TeamRun | null>(null);

// Goal editor state
const goal=computed(()=>props.goalText);
const custom = ref(false);
const preset = ref<'default' | 'arena'>('default');
const autoChoice = computed(() => props.selection ?? null);
const planned = ref(false);
const singleSplitOptIn = ref(false);
const planner = ref<ModelSelection | null>(null);
const workers = ref<Worker[]>([]);
const workerOptionsOpen = reactive<Record<string, boolean>>({});
const manual = ref<Assignment[]>([]);
const editing = ref<Assignment[] | null>(null);
const workspace = computed(() => props.initialWorkspace ?? null);
const mode = computed(() => props.initialMode ?? 'ask');
const directTaskId = ref(createUuid());
const approvingTaskKey = ref('');

// Run inspection state
const selectedTaskId = ref<string | null>(null);
const panelChoice = ref<'board'|'members'|'team'|'results'|'dependencies'|null>(null);
const taskDetailOriginTab = ref<'board'|'members'|'dependencies'>('members');
const panel = computed(() => panelChoice.value ?? 'board');
function openTaskDetail(taskId: string, origin: 'board' | 'members' | 'dependencies') {
  selectedTaskId.value = taskId;
  taskDetailOriginTab.value = origin;
  panelChoice.value = 'team';
}
const latestOutputs = computed(() => {
  const delivered = (run.value?.tasks ?? []).filter(t => t.attempts.some(a => a.status === 'completed'));
  const consumed = new Set(delivered.flatMap(t => t.dependsOn));
  return delivered.map(t => ({ task: t, attempt: t.attempts.findLast(a => a.status === 'completed')!, final: !consumed.has(t.id) }));
});
const pendingEmployee = ref<TeamEmployee | null>(null);
const editingEmployee = ref<string | null>(null);
const employeeName = ref('');
async function changeEmployee(e: TeamEmployee, action: 'rename' | 'remove') {
  if (busy.value) return;
  busy.value=true;
  try {
    await requestApi('/api/employees',{method:'POST',body:JSON.stringify({action,employeeId:e.id,...(action === 'rename' ? {name:employeeName.value.trim()} : {})})});
    if (action === 'remove') {
      const seat=workers.value.find(w => w.employeeId===e.id);
      if (seat) removeSeat(seat.id);
    } else for (const w of workers.value) if (w.employeeId === e.id) w.name=employeeName.value.trim();
    editingEmployee.value=null;
    emit('employeesChanged');
  } catch (e) { error.value=e instanceof Error ? e.message : String(e); }
  finally {busy.value=false;}
}
const addWorkerButton = ref<HTMLButtonElement | null>(null);
function assignMember(e: TeamEmployee, button: HTMLElement) {
  if (!e.skillId || workers.value.some(w => w.employeeId === e.id)) return;
  const selection = autoChoice.value?.model ? autoChoice.value : workers.value[0] ?? planner.value;
  if (selection?.model) {
    workers.value.push({id:createUuid(),employeeId:e.id,name:e.name,skillId:e.skillId,connectionId:selection.connectionId,model:selection.model});
    if (workers.value.length === 2 && !singleSplitOptIn.value && !manual.value.length) {
      planner.value ??= {connectionId:selection.connectionId,model:selection.model};
      planned.value = true;
    }
  } else {
    anchor.value=button;
    picker.value='@add-worker';
    pendingEmployee.value=e;
  }
}
async function includeEmployee(e: TeamEmployee): Promise<boolean> {
  if (!custom.value) return false;
  emit('configure');
  await nextTick();
  if (addWorkerButton.value) assignMember(e, addWorkerButton.value);
  return true;
}
const inspectedAttemptIdx = reactive<Record<string, number>>({});


const busy = ref(false);
const error = ref('');
const retryWorker = ref<Record<string, string>>({});
const picker = ref('');
const anchor = ref<HTMLElement | null>(null);
const editRevision = ref(0);

const activeChoice = computed<ModelSelection | null>(() => {
  if (picker.value === '@planner') {
    return planner.value;
  }
  if (picker.value === '@add-worker') {
    return null;
  }
  const found = workers.value.find((w) => w.id === picker.value);
  return found ? { connectionId: found.connectionId, model: found.model } : null;
});

const isSingleDirectMode = computed(
  () => workers.value.length === 1 && !singleSplitOptIn.value && !planned.value,
);

const showCollaborationSwitch = computed(
  () => workers.value.length >= 2 || (workers.value.length === 1 && singleSplitOptIn.value),
);

const complete = computed(() => {
  if (!goal.value.trim()) {
    return false;
  }
  if (!custom.value) return true;
  if (workers.value.length === 0 || !workers.value.every((w) => w.connectionId && w.model)) {
    return false;
  }
  if (mode.value === 'isolated' && !workspace.value) {
    return false;
  }
  if (isSingleDirectMode.value) {
    return true;
  }
  return planned.value ? Boolean(planner.value?.connectionId && planner.value?.model) : validTasks(manual.value);
});

const progress = computed(
  () => run.value?.tasks.filter((t) => t.status === 'completed').length ?? 0,
);
const planAttempt = computed(() => run.value?.planning.at(-1));
const canEdit = computed(
  () =>
    Boolean(run.value?.planner) &&
    !run.value!.tasks.some((t) => t.attempts.length) &&
    ['failed', 'review', 'paused', 'cancelled'].includes(run.value!.status) &&
    run.value!.planning.every((a) => a.status !== 'running'),
);

const selectedTask = computed<TeamTask | null>(() => {
  const currentRun = run.value;
  if (!currentRun || currentRun.tasks.length === 0) {
    return null;
  }
  if (selectedTaskId.value) {
    const matched = currentRun.tasks.find((t) => t.id === selectedTaskId.value);
    if (matched) {
      return matched;
    }
  }
  return currentRun.tasks[0] ?? null;
});

const selectedTaskIndex = computed(() => {
  if (!run.value || !selectedTask.value) {
    return -1;
  }
  return run.value.tasks.findIndex((t) => t.id === selectedTask.value!.id);
});

const selectedTaskAttention = computed(() => {
  if (!run.value || !selectedTask.value) {
    return null;
  }
  return run.value.attention?.[selectedTask.value.id] ?? null;
});

const selectedTaskAttempt = computed<TeamAttempt | null>(() => {
  const task = selectedTask.value;
  if (!task || task.attempts.length === 0) {
    return null;
  }
  const idx = inspectedAttemptIdx[task.id];
  if (typeof idx === 'number' && idx >= 0 && idx < task.attempts.length) {
    return task.attempts[idx];
  }
  return task.attempts[task.attempts.length - 1] ?? null;
});

const selectedTaskAttemptIndex = computed(() => {
  const task = selectedTask.value;
  if (!task || task.attempts.length === 0) {
    return -1;
  }
  const idx = inspectedAttemptIdx[task.id];
  if (typeof idx === 'number' && idx >= 0 && idx < task.attempts.length) {
    return idx;
  }
  return task.attempts.length - 1;
});

const direct = (id: string) => props.connections.find((c) => c.id === id);

function validTasks(items: Assignment[]): boolean {
  return items.length > 0 && items.every((t) => Boolean(t.workerId && t.instruction.trim()));
}

function seatName(w: Pick<Worker, 'name'>, i: number): string {
  return w.name || ('model' in w && typeof w.model==='string' ? w.model : `执行席位 ${i + 1}`);
}

function skillNameById(skillId: string | null): string {
  if (!skillId) {
    return '';
  }
  return props.skills.find((s) => s.id === skillId)?.name || skillId;
}

function status(t: TeamTask): string {
  if (
    t.status === 'queued' &&
    t.dependsOn.some((id) => run.value?.tasks.find((p) => p.id === id)?.status !== 'completed')
  ) {
    return '等待前置任务';
  }
  return names[t.status];
}

function pickDefaultTaskId(targetRun: TeamRun | null): string | null {
  if (!targetRun || targetRun.tasks.length === 0) {
    return null;
  }
  const approvalTask = targetRun.tasks.find((t) => targetRun.attention?.[t.id]?.approval);
  if (approvalTask) {
    return approvalTask.id;
  }
  const failedTask = targetRun.tasks.find((t) =>
    ['failed', 'interrupted'].includes(t.status),
  );
  if (failedTask) {
    return failedTask.id;
  }
  const runningTask = targetRun.tasks.find((t) => t.status === 'running');
  if (runningTask) {
    return runningTask.id;
  }
  return targetRun.tasks[0]?.id ?? null;
}

function viewSession(id:string) {
  emit('session',id,run.value ? {runId:run.value.id,task:selectedTaskId.value,panel:panel.value} : undefined);
}

function syncSelectedTask(nextRun: TeamRun | null, isRunChanged: boolean): void {
  if (isRunChanged) {
    const back = props.returnView;
    if (back && nextRun?.id === back.runId) {
      panelChoice.value=back.panel;
      if(nextRun.tasks.some(t=>t.id===back.task)) {selectedTaskId.value=back.task;return;}
    } else panelChoice.value=null;
  }
  if (!nextRun || nextRun.tasks.length === 0) {
    selectedTaskId.value = null;
    return;
  }
  if (!isRunChanged && selectedTaskId.value && nextRun.tasks.some((t) => t.id === selectedTaskId.value)) {
    return;
  }
  selectedTaskId.value = pickDefaultTaskId(nextRun);
}

function removeSeat(id: string): void {
  workers.value = workers.value.filter((w) => w.id !== id);
  delete workerOptionsOpen[id];
  for (const t of manual.value) {
    if (t.workerId === id) {
      t.workerId = '';
    }
  }
  if (workers.value.length <= 1) {
    if (manual.value.length === 0) {
      singleSplitOptIn.value = false;
      planned.value = false;
    }
  }
}

function openPicker(id: string, e: MouseEvent): void {
  pendingEmployee.value=null;
  anchor.value = e.currentTarget as HTMLElement;
  picker.value = id;
}

function closePicker(focus = false): void {
  picker.value = '';
  if (focus) {
    void nextTick(() => anchor.value?.focus());
  }
}

function choose(s: ModelSelection): void {
  if (!s.model) {
    return;
  }
  if (picker.value === '@planner') {
    planner.value = s;
  } else if (picker.value === '@add-worker') {
    const employee = pendingEmployee.value;
    pendingEmployee.value=null;
    workers.value.push({
      id: createUuid(),
      name: employee?.name ?? '',
      connectionId: s.connectionId,
      model: s.model,
      skillId: employee?.skillId ?? null,
      ...(employee ? { employeeId:employee.id } : {}),
    });
  } else {
    const w = workers.value.find((item) => item.id === picker.value);
    if (w) {
      w.connectionId = s.connectionId;
      w.model = s.model;
    }
  }
  closePicker(true);
}

function beginNew(): void {
  selection++;
  overlapReqSeq++;
  overlaps.value = [];
  run.value=null;
  screen.value = 'new';
  editing.value = null;
  error.value = '';
  emit('update:selectedRunId', null);
}

let selection = 0;
let overlapReqSeq = 0;
const overlaps = ref<TeamFileOverlap[]>([]);

const sessionMemberMap = computed(() => {
  const map = new Map<string, { label: string; taskTitle: string }>();
  const currentRun = run.value;
  if (!currentRun) {
    return map;
  }
  for (const task of currentRun.tasks) {
    const workerIdx = currentRun.workers.findIndex((w) => w.id === task.workerId);
    const worker = workerIdx >= 0 ? currentRun.workers[workerIdx] : undefined;
    const workerLabel = worker ? seatName(worker, workerIdx) : task.title || '成员';
    const taskTitle = task.title || task.instruction;
    for (const attempt of task.attempts) {
      if (attempt.sessionId) {
        map.set(attempt.sessionId, { label: workerLabel, taskTitle });
      }
    }
  }
  return map;
});

function overlapMemberLabel(sessionId: string, siblingSessionIds: string[]): string {
  const info = sessionMemberMap.value.get(sessionId);
  if (!info) {
    return sessionId.slice(0, 8);
  }
  const hasDuplicateLabel = siblingSessionIds.some(
    (otherId) =>
      otherId !== sessionId && sessionMemberMap.value.get(otherId)?.label === info.label,
  );
  if (hasDuplicateLabel && info.taskTitle && info.taskTitle !== info.label) {
    const shortTitle =
      info.taskTitle.length > 16 ? `${info.taskTitle.slice(0, 16)}…` : info.taskTitle;
    return `${info.label} · ${shortTitle}`;
  }
  return info.label;
}

function overlapMemberTooltip(sessionId: string): string {
  const info = sessionMemberMap.value.get(sessionId);
  if (!info) {
    return '打开对应子会话检查差异';
  }
  return `打开 ${info.label}（${info.taskTitle}）检查差异`;
}

function inspectOverlapSession(sessionId: string): void {
  emit('changes', sessionId);
}

const shouldCheckOverlaps = computed(() => {
  const currentRun = run.value;
  if (screen.value !== 'run' || !currentRun || !currentRun.workspacePath) {
    return false;
  }
  const hasPerTaskWorktrees =
    Boolean(currentRun.isolatedWrites) ||
    (currentRun.mode === 'isolated' &&
      (!currentRun.executionPath || currentRun.executionPath === currentRun.workspacePath));
  if (!hasPerTaskWorktrees) {
    return false;
  }
  const isolatedSessions = new Set<string>();
  for (const task of currentRun.tasks) {
    if (task.access === 'read') {
      continue;
    }
    const latest = task.attempts.at(-1);
    if (!latest?.sessionId) {
      continue;
    }
    isolatedSessions.add(latest.sessionId);
  }
  return isolatedSessions.size >= 2;
});

const overlapTriggerKey = computed(() => {
  if (!shouldCheckOverlaps.value || !run.value) {
    return '';
  }
  const taskSig = run.value.tasks
    .map((t) => {
      const latest = t.attempts.at(-1);
      return latest ? `${t.id}:${latest.sessionId}:${latest.status}` : t.id;
    })
    .join('|');
  return `${run.value.id}:${run.value.revision}:${taskSig}`;
});

async function refreshOverlaps(teamId: string): Promise<void> {
  const reqId = ++overlapReqSeq;
  try {
    const result = await shiftApi.getTeamOverlaps(teamId);
    if (disposed || reqId !== overlapReqSeq || run.value?.id !== teamId) {
      return;
    }
    overlaps.value = Array.isArray(result?.overlaps)
      ? result.overlaps.filter(
          (item) => Boolean(item?.path) && Array.isArray(item.sessionIds) && item.sessionIds.length > 1,
        )
      : [];
  } catch {
    if (reqId === overlapReqSeq) {
      overlaps.value = [];
    }
  }
}

function applyRun(next: TeamRun): void {
  const isRunChanged = run.value?.id !== next.id;
  if (!isRunChanged && run.value && run.value.revision > next.revision) {
    return;
  }
  if (isRunChanged) {
    overlapReqSeq++;
    overlaps.value = [];
  }
  run.value = next;
  syncSelectedTask(next, isRunChanged);
}

async function openRun(id: string): Promise<void> {
  const version = ++selection;
  try {
    const next = await requestApi<TeamRun>('/api/teams/' + encodeURIComponent(id));
    if (disposed || version !== selection || next.parentSessionId !== props.parentSessionId) {
      return;
    }
    const isRunChanged = run.value?.id !== next.id;
    if (isRunChanged) {
      overlapReqSeq++;
      overlaps.value = [];
    }
    run.value = next;
    syncSelectedTask(next, isRunChanged);
    screen.value = 'run';
    editing.value = null;
    error.value = '';
    emit('update:selectedRunId', next.id);
  } catch (e) {
    if (version === selection) {
      error.value = e instanceof Error ? e.message : String(e);
    }
  }
}

let refreshing = false;
let dirty = false;

async function refresh(): Promise<void> {
  if (!props.active || (props.composing && !props.selectedRunId)) {
    return;
  }
  if (refreshing) {
    dirty = true;
    return;
  }
  refreshing = true;
  try {
    do {
      dirty = false;
      const selected = screen.value === 'run' ? run.value?.id : null;
      if (!selected) return;
      const detail = await requestApi<TeamRun>('/api/teams/' + encodeURIComponent(selected));
      if (disposed) return;
      if (screen.value === 'run' && run.value?.id === selected) {
        applyRun(detail);
      }
    } while (dirty && props.active);
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    refreshing = false;
  }
}

onMounted(async () => {
  if (props.selectedRunId) {
    await openRun(props.selectedRunId);
  }
});

watch(
  () => [props.changed, props.active],
  () => {
    void refresh();
  },
);

watch(
  () => [overlapTriggerKey.value, props.active] as const,
  ([key, isActive]) => {
    if (!key) {
      overlapReqSeq++;
      overlaps.value = [];
      return;
    }
    if (isActive && run.value) {
      void refreshOverlaps(run.value.id);
    }
  },
  { immediate: true },
);

watch(
  () => props.selectedRunId,
  (nextId) => {
    if (nextId && (screen.value !== 'run' || run.value?.id !== nextId)) {
      void openRun(nextId);
    }
  },
);

watch(
  () => props.createNonce,
  (nonce, prev) => {
    if (typeof nonce === 'number' && nonce > 0 && nonce !== prev) {
      beginNew();
      workers.value=[]; planner.value=null; manual.value=[]; planned.value=false; singleSplitOptIn.value=false;
      custom.value = false;
    }
  },
);

onBeforeUnmount(() => { disposed = true; selection++; overlapReqSeq++; closePicker(); });

const requests = new Map<string, string>();

function requestFor(payload: unknown): string {
  const key = JSON.stringify(payload);
  let id = requests.get(key);
  if (!id) {
    id = createUuid();
    requests.set(key, id);
  }
  return id;
}

async function mutate(url: string, body: object): Promise<boolean> {
  if (busy.value) {
    return false;
  }
  busy.value = true;
  error.value = '';
  try {
    const next = await requestApi<TeamRun>(url, { method: 'POST', body: JSON.stringify(body) });
    if (disposed || !props.active) return false;
    selection++;
    applyRun(next);
    if (url === '/api/teams') emit('created',next);
    screen.value = 'run';
    editing.value = null;
    requests.clear();
    emit('update:selectedRunId', next.id);
    void refresh();
    return true;
  } catch (e) {
    emit('configure');error.value = e instanceof Error ? e.message : String(e);
    return false;
  } finally {
    busy.value = false;
  }
}

async function create(): Promise<void> {
  if (!complete.value) {
    emit('configure');error.value='请补全所选模型的分工。';return;
  }
  const cleanGoal = goal.value.trim();
  if (!custom.value && !autoChoice.value?.model) {
    emit('selectModel');
    return;
  }
  const useDirectSingle = isSingleDirectMode.value;
  const tasksPayload: Assignment[] | undefined = useDirectSingle
    ? [
        {
          id: directTaskId.value,
          workerId: workers.value[0].id,
          instruction: cleanGoal,
          dependsOn: [],
        },
      ]
    : planned.value
      ? undefined
      : manual.value;

  const context = {
    ...(props.parentSessionId ? { parentSessionId: props.parentSessionId } : {}),
    ...(props.readOnly ? { readOnly: true } : {}),
    approvalPolicy: props.approvalPolicy ?? 'ask',
  };
  const data = !custom.value ? {
    ...context,
    goal: cleanGoal,
    automatic: true,
    ...(preset.value === 'arena' ? { preset: 'arena' as const } : {}),
    ...(props.preferredEmployees.length ? { preferredEmployeeIds: props.preferredEmployees } : {}),
    selection: autoChoice.value,
    mode: mode.value,
    workspacePath: workspace.value,
  } : {
    goal: cleanGoal,
    ...context,
    planner: !useDirectSingle && planned.value ? planner.value : null,
    workers: workers.value,
    mode: mode.value,
    workspacePath: workspace.value,
    ...(tasksPayload ? { tasks: tasksPayload } : {}),
  };

  if (await mutate('/api/teams', { ...data, id: requestFor(data) })) {
    custom.value = false;
    preset.value = 'default';
    workers.value = [];
    planned.value = false;
    singleSplitOptIn.value = false;
    planner.value = null;
    manual.value = [];
    directTaskId.value = createUuid();
    for (const key of Object.keys(workerOptionsOpen)) {
      delete workerOptionsOpen[key];
    }
  }
}

async function changeTeamApprovalPolicy(policy: ApprovalPolicy): Promise<void> {
  if (!run.value || busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const updated = await shiftApi.setTeamApprovalPolicy(run.value.id, policy);
    if (!disposed && run.value?.id === updated.id) applyRun(updated);
    emit('toast', `团队审批策略已切换为「${policy === 'auto' ? '全自动' : policy === 'auto-edit' ? '自动编辑' : '逐项确认'}」`, 'done');
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    busy.value = false;
  }
}

async function resolveTaskApproval(allow: boolean, rememberPolicy?: ApprovalPolicy): Promise<void> {
  const pa = selectedTaskAttention.value?.pendingApproval;
  if (!pa || approvingTaskKey.value) return;
  approvingTaskKey.value = pa.id;
  error.value = '';
  try {
    await shiftApi.resolveApproval(pa.sessionId, pa.id, allow, rememberPolicy);
    emit('toast', allow ? (rememberPolicy ? '已允许，并开启该子任务自动编辑' : '已允许该子任务执行') : '已拒绝该子任务操作', allow ? 'done' : 'neutral');
    await refresh();
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    approvingTaskKey.value = '';
  }
}

function act(action: string, data: object = {}): Promise<boolean> | undefined {
  if (!run.value) {
    return;
  }
  const cmd = { action, ...data };
  return mutate('/api/teams/' + encodeURIComponent(run.value.id), {
    ...cmd,
    requestId: requestFor([run.value.id, cmd]),
  });
}

function edit(): void {
  if (!run.value) {
    return;
  }
  editing.value = run.value.tasks.map(({ id, workerId, instruction, dependsOn }) => ({
    id,
    workerId,
    instruction,
    dependsOn: [...dependsOn],
  }));
  editRevision.value = run.value.revision;
}

function start(): Promise<boolean> | undefined {
  if (!run.value) {
    return;
  }
  const items = editing.value ?? run.value.tasks;
  return act('start', {
    revision: editing.value ? editRevision.value : run.value.revision,
    tasks: items.map(({ id, workerId, instruction, dependsOn }) => ({
      id,
      workerId,
      instruction,
      dependsOn,
    })),
  });
}

defineExpose({create,includeEmployee});
</script>

<template>
  <section class="team-workbench" aria-label="团队目标">
    <div class="tw-inner" :class="{ 'tw-inner--wide': screen === 'run' && !editing }">
      <p v-if="error" class="tw-error" role="alert">{{ error }}</p>

      <!-- ── 1. Compact First-Use Goal Editor ──────────────────────────── -->
      <p v-if="selectedRunId && run?.id !== selectedRunId && !error" class="tw-note" role="status">正在读取分工…</p>
      <form v-else-if="screen === 'new' && !selectedRunId && composing" class="tw-editor" @submit.prevent="create">
        <fieldset class="assignment-mode">
          <legend>分工方式</legend>
          <label><input type="radio" name="assignment-mode" :checked="!custom && preset === 'default'" @change="custom = false; preset = 'default'" />自动分工</label>
          <label><input type="radio" name="assignment-mode" :checked="!custom && preset === 'arena'" @change="custom = false; preset = 'arena'" />Shift Arena 对抗</label>
          <label><input type="radio" name="assignment-mode" :checked="custom" @change="custom = true" />自定义分工</label>
        </fieldset>
        <p v-if="!custom && preset === 'arena'" class="tw-note">
          Shift Arena 对抗编排：独立工作树多路并行实现 → 规格测试与差分对测挑刺 → 终审择优合并（自动继承当前「{{ props.approvalPolicy === 'auto' ? '全自动' : props.approvalPolicy === 'auto-edit' ? '自动编辑' : '逐项确认' }}」审批护栏）。
        </p>
        <details v-if="employees.length" class="my-employees"><summary>常用代理 · {{ employees.length }}</summary>
          <div v-for="e in employees" :key="e.id" class="staff-row"><EmployeePortrait :identity="e.id" />
            <template v-if="editingEmployee===e.id"><input v-model="employeeName" aria-label="代理名称" maxlength="100" @keydown.enter.prevent="changeEmployee(e,'rename')" />
              <button type="button" class="tw-link" :disabled="busy || !employeeName.trim()" @click="changeEmployee(e,'rename')">保存</button>
              <button type="button" class="tw-link" @click="editingEmployee=null">取消</button></template>
            <template v-else><span><b>{{ e.name }}</b><small>{{ e.skillName }} · {{ e.skillId ? '可用' : '技能已停用或移除' }}</small></span>
              <button v-if="!custom" type="button" class="tw-link" :disabled="!e.skillId" :aria-pressed="preferredEmployees.includes(e.id)" @click="emit('prefer',e.id)">{{preferredEmployees.includes(e.id) ? '已优先选用' : '优先选用'}}</button>
              <button v-else type="button" class="tw-link" :disabled="!e.skillId || workers.some(w=>w.employeeId===e.id)" @click="assignMember(e,$event.currentTarget as HTMLElement)">{{ workers.some(w=>w.employeeId===e.id) ? '已加入' : '加入本次工作' }}</button>
              <button type="button" class="tw-link" @click="editingEmployee=e.id;employeeName=e.name">改名</button>
              <button type="button" class="tw-link" :disabled="busy" @click="changeEmployee(e,'remove')">移除</button></template>
          </div></details>
        <div id="team-custom" v-if="custom" class="tw-custom">
        <section class="tw-block">
          <header>
            <h3>执行模型</h3>
            <button
              type="button"
              ref="addWorkerButton" class="tw-link tw-add-worker"
              @click="openPicker('@add-worker', $event)"
            >
              <Plus :size="15" />添加执行模型
            </button>
          </header>

          <p v-if="workers.length === 0" class="tw-note">
            从你的已配置模型中选择 1 个即可直接执行该目标；选择多个时可手动分工或使用规划模型拆解。
          </p>

          <div v-for="(w, i) in workers" :key="w.id" class="tw-worker">
            <div class="tw-row">
              <button
                type="button"
                class="tw-choice tw-choice--grow"
                :aria-label="'切换执行模型 ' + (i + 1)"
                @click="openPicker(w.id, $event)"
              >
                <ProviderGlyph :kind="direct(w.connectionId)?.kind || ''" :size="15" />
                <span class="tw-choice-text">
                  <span class="tw-choice-model mono">{{ w.model || '选择模型' }}</span>
                  <small>
                    {{ direct(w.connectionId)?.label || '未选择来源' }}
                    <template v-if="w.name"> · {{ w.name }}</template>
                    <template v-if="w.skillId"> · {{ skillNameById(w.skillId) }}</template>
                  </small>
                </span>
                <ChevronDown :size="14" />
              </button>

              <button
                type="button"
                class="tw-icon"
                :class="{ 'tw-icon--active': Boolean(workerOptionsOpen[w.id] || w.name || w.skillId) }"
                :aria-expanded="Boolean(workerOptionsOpen[w.id])"
                :aria-label="'席位 ' + (i + 1) + ' 名称与技能'"
                title="名称与技能（可选）"
                @click="workerOptionsOpen[w.id] = !workerOptionsOpen[w.id]"
              >
                <SlidersHorizontal :size="15" />
              </button>

              <button
                type="button"
                class="tw-icon"
                :aria-label="'移除席位 ' + (i + 1)"
                @click="removeSeat(w.id)"
              >
                <X :size="15" />
              </button>
            </div>

            <div v-if="workerOptionsOpen[w.id]" class="tw-worker-advanced">
              <label class="tw-adv-field">
                <span>席位名称</span>
                <input
                  v-model="w.name"
                  class="tw-name"
                  :placeholder="'执行席位 ' + (i + 1)"
                  :aria-label="'席位 ' + (i + 1) + ' 名称'"
                  maxlength="100"
                />
              </label>
              <label v-if="skills.length" class="tw-adv-field">
                <span>技能</span>
                <select v-model="w.skillId" :disabled="!!w.employeeId" :aria-label="'席位 ' + (i + 1) + ' 技能'">
                  <option :value="null">无</option>
                  <option v-for="s in skills" :key="s.id" :value="s.id">{{ s.name }}</option>
                </select>
              </label>
            </div>
          </div>

          <div v-if="workers.length === 1 && !singleSplitOptIn" class="tw-direct-hint">
            <span class="tw-note">单执行模型将直接围绕上方目标启动执行，无需额外拆分表单。</span>
            <button
              type="button"
              class="tw-link"
              @click="singleSplitOptIn = true"
            >
              拆分子任务或指定规划器
            </button>
          </div>
        </section>

        <!-- Collaboration mode only shown for 2+ workers or explicit opt-in -->
        <section v-if="showCollaborationSwitch" class="tw-block">
          <header>
            <h3>分工方式</h3>
            <div class="tw-switch">
              <button
                type="button"
                :aria-pressed="!planned"
                @click="planned = false"
              >
                手动分工
              </button>
              <button
                type="button"
                :aria-pressed="planned"
                @click="planned = true"
              >
                模型规划
              </button>
            </div>
          </header>

          <div v-if="planned" class="tw-seat">
            <span>总规划模型</span>
            <button
              type="button"
              class="tw-choice"
              aria-label="选择总规划模型"
              @click="openPicker('@planner', $event)"
            >
              <ProviderGlyph v-if="planner" :kind="direct(planner.connectionId)?.kind || ''" :size="15" />
              <span class="tw-choice-text">
                <span class="tw-choice-model mono">{{ planner?.model || '选择模型' }}</span>
                <small v-if="planner">{{ direct(planner.connectionId)?.label }}</small>
              </span>
              <ChevronDown :size="14" />
            </button>
          </div>

          <button
            v-if="workers.length === 1"
            type="button"
            class="tw-link tw-revert-direct"
            @click="
              singleSplitOptIn = false;
              planned = false;
            "
          >
            改回单目标直接执行
          </button>
        </section>

        <TeamAssignments
          v-if="showCollaborationSwitch && !planned"
          v-model="manual"
          :workers="workers"
        />

        </div>
        <small v-if="custom && workspace && workers.length > 1" class="tw-note">
          {{
            mode === 'ask'
              ? '原生客户端共用目录写入时会排队；独立工作树可同时写入。'
              : mode === 'isolated'
                ? '每项工作使用独立工作树，变更可在各自的会话里审阅和应用。'
                : '各席位可以同时读取工作目录。'
          }}
        </small>
      </form>

      <!-- ── 3. Per-Run Interactive DAG + Task Detail View ─────────────── -->
      <div v-else-if="run && run.id === selectedRunId" class="tw-run-view">
        <h3 class="tw-run-goal">{{ run.goal }}</h3>

        <div class="tw-progress" role="status">
          <span :data-status="run.status" class="tw-dot"></span>
          <span>{{ names[run.status] }}</span>
          <span v-if="run.tasks.length"> · {{ progress }}/{{ run.tasks.length }} 项完成</span>
          <span v-if="run.preset === 'arena'" class="tw-arena-badge">Shift Arena</span>
          <span v-if="run.workspacePath" class="tw-run-ws mono" :title="run.workspacePath">
            · {{ getPathBasename(run.workspacePath) }}
          </span>
          <label class="tw-policy-select">
            <span class="sr-only">团队审批策略</span>
            <select
              :value="run.approvalPolicy ?? 'ask'"
              :disabled="busy"
              aria-label="团队审批策略"
              @change="changeTeamApprovalPolicy(($event.target as HTMLSelectElement).value as ApprovalPolicy)"
            >
              <option value="ask">逐项确认</option>
              <option value="auto-edit">自动编辑</option>
              <option value="auto">全自动（高危确认）</option>
            </select>
          </label>
          <button
            v-if="['running', 'planning', 'paused'].includes(run.status)"
            type="button"
            class="tw-link"
            :disabled="busy"
            @click="act('stop')"
          >
            <Square :size="13" />停止团队
          </button>
        </div>

        <p v-if="run.isolatedWrites" class="tw-note">写入任务各自在独立工作树执行。可在员工会话中预览并应用改动。</p>
        <div v-if="run.planner" class="tw-plan-line">
          <span>
            总规划 · <b>{{ run.planner.model }}</b>
            <template v-if="direct(run.planner.connectionId)?.label">
              · {{ direct(run.planner.connectionId)?.label }}
            </template>
          </span>
          <button
            v-if="planAttempt?.turnId"
            type="button"
            class="tw-link"
            aria-label="打开规划会话"
            @click="planAttempt && viewSession(planAttempt.sessionId)"
          >
            规划会话<ArrowUpRight :size="14" />
          </button>
        </div>

        <p v-if="planAttempt?.error" class="tw-error" role="alert">{{ planAttempt.error }}</p>

        <!-- Preserved Review / Manual Editing Flow -->
        <TeamAssignments v-if="editing" v-model="editing" :workers="run.workers" />

        <!-- Interactive Task Dependency Graph + Selected Task Inspector -->
        <template v-else-if="run.tasks.length > 0">
          <nav class="run-tabs" aria-label="并行工作视图">
            <button type="button" :aria-pressed="panel==='board'" @click="panelChoice='board'">看板</button>
            <button type="button" :aria-pressed="panel==='members'||panel==='team'" @click="panelChoice='members'">成员 <small>{{run.workers.length+(run.planner?1:0)}}</small></button>
            <button type="button" :aria-pressed="panel==='results'" @click="panelChoice='results'">交付物</button>
            <button v-if="run.tasks.some(t=>t.dependsOn.length)" type="button" :aria-pressed="panel==='dependencies'" @click="panelChoice='dependencies'">依赖关系</button>
          </nav>
          <section
            v-if="overlaps.length > 0 && (panel === 'board' || panel === 'results')"
            class="tw-overlap-banner"
            role="status"
            aria-label="跨分支文件重叠提示"
          >
            <div class="tw-overlap-head">
              <TriangleAlert :size="14" class="tw-overlap-icon" aria-hidden="true" />
              <span class="tw-overlap-title">检测到 {{ overlaps.length }} 处跨分支文件重叠</span>
              <span class="tw-overlap-hint">采纳前建议点击成员核对差异</span>
            </div>
            <ul class="tw-overlap-list">
              <li v-for="item in overlaps" :key="item.path" class="tw-overlap-item">
                <code class="tw-overlap-path mono" :title="item.path">{{ item.path }}</code>
                <span class="tw-overlap-members">
                  <button
                    v-for="sid in item.sessionIds"
                    :key="sid"
                    type="button"
                    class="tw-overlap-member interactive"
                    :title="overlapMemberTooltip(sid)"
                    @click="inspectOverlapSession(sid)"
                  >
                    <span>{{ overlapMemberLabel(sid, item.sessionIds) }}</span>
                    <ArrowUpRight :size="12" aria-hidden="true" />
                  </button>
                </span>
              </li>
            </ul>
          </section>
          <SwarmBoard :key="panel" v-if="panel==='board'||panel==='members'" :run="run" :members="panel==='members'" :current-session="currentSession" @session="viewSession" @task="id=>openTaskDetail(id, panel==='members' ? 'members' : 'board')" @preview="t=>emit('preview',t)"/>
          <template v-else-if="panel==='results'">

            <p v-if="!latestOutputs.length" class="tw-note">还没有已完成的子任务。</p>
            <section v-for="out in latestOutputs.filter(o => o.final || o.attempt.artifacts?.length)" :key="out.task.id" class="team-delivery">
              <header><h4>{{ out.task.title || out.task.instruction }}</h4>
                <button v-if="run.workspacePath" type="button" class="tw-link" @click="emit('changes',out.attempt.sessionId)">工作区改动</button>
                <button type="button" class="tw-link" @click="viewSession(out.attempt.sessionId)">查看过程<ArrowUpRight :size="13" /></button></header>
              <ResultDocument :text="out.final ? out.attempt.result : ''" :session-id="out.attempt.sessionId" :turn-id="out.attempt.turnId" @preview="target=>emit('preview',target)" />
            </section>
            <details v-if="run.execution?.total" class="execution-receipt"><summary>执行记录</summary>
              <p>同时处于执行状态的子代理最多 {{ run.execution.peak }} 个</p>
              <p v-if="run.execution.reported">已上报用量 · 输入 {{ run.execution.input?.toLocaleString() ?? '—' }} / 输出 {{ run.execution.output?.toLocaleString() ?? '—' }} token · {{ run.execution.reported }}/{{ run.execution.total }} 次执行有记录</p>
              <p v-if="run.execution.priced">服务方报告费用 · USD {{ run.execution.usd.toLocaleString(undefined,{maximumFractionDigits:6}) }} · {{ run.execution.priced }}/{{ run.execution.total }} 次执行有记录</p>
            </details>
          </template>
          <template v-else-if="panel==='dependencies'">
          <TeamTaskGraph
            :run-id="run.id"
            :tasks="run.tasks"
            :workers="run.workers"
            :connections="connections"
            :attention="run.attention"
            :selected-task-id="selectedTask?.id ?? null"
            @select="id => openTaskDetail(id, 'dependencies')"
          />
          </template>
          <div v-else class="board-task-details">
          <button type="button" class="tw-link" @click="panelChoice=taskDetailOriginTab">
            {{ taskDetailOriginTab === 'board' ? '返回看板' : taskDetailOriginTab === 'dependencies' ? '返回依赖关系' : '返回成员' }}
          </button>


          <article
            v-if="selectedTask"
            class="tw-detail-card"
            :aria-label="`任务 ${selectedTaskIndex + 1} 详情`"
          >
            <header class="tw-detail-head">
              <div class="tw-detail-title-group">
                <div class="tw-detail-title-wrap">
                  <h4>{{ selectedTask.title || selectedTask.instruction }}</h4>
                  <details v-if="selectedTask.title && selectedTask.title!==selectedTask.instruction" class="assignment-brief"><summary>任务说明</summary><p>{{ selectedTask.instruction }}</p></details>
                </div>
              </div>

              <div class="tw-detail-head-actions">
                <button
                  v-if="run.status === 'running' && ['running', 'queued'].includes(selectedTask.status)"
                  type="button"
                  class="tw-link tw-danger-link"
                  :disabled="busy"
                  @click="act('stop', { taskId: selectedTask.id })"
                >
                  <Square :size="13" />停止任务
                </button>
              </div>
            </header>

            <!-- Live Attention Banner (Approval or Active Tool) -->
            <div
              v-if="selectedTaskAttention?.approval"
              class="tw-attention-bar tw-attention-bar--wait"
              :class="{ 'tw-attention-bar--danger': selectedTaskAttention.pendingApproval?.risk === 'dangerous' }"
              role="status"
            >
              <ShieldAlert :size="15" aria-hidden="true" />
              <div class="tw-attention-copy">
                <span>
                  {{
                    selectedTaskAttention.pendingApproval?.risk === 'dangerous'
                      ? '高危操作待确认'
                      : '该任务正在等待操作审批'
                  }}
                  <template v-if="selectedTaskAttention.pendingApproval">
                    · <b class="mono">{{ selectedTaskAttention.pendingApproval.name }}</b>
                    {{ formatApprovalPreview(selectedTaskAttention.pendingApproval.detail).title || '' }}
                  </template>
                </span>
                <small v-if="selectedTaskAttention.pendingApproval?.riskReason" class="tw-attention-risk">
                  {{ selectedTaskAttention.pendingApproval.riskReason }}
                </small>
              </div>
              <div v-if="selectedTaskAttention.pendingApproval" class="tw-attention-actions">
                <button
                  type="button"
                  class="tw-approve-btn"
                  :disabled="Boolean(approvingTaskKey)"
                  @click="resolveTaskApproval(true)"
                >
                  允许本次
                </button>
                <button
                  v-if="selectedTaskAttention.pendingApproval.risk !== 'dangerous' && /write|edit|file/i.test(selectedTaskAttention.pendingApproval.name)"
                  type="button"
                  class="tw-link"
                  :disabled="Boolean(approvingTaskKey)"
                  @click="resolveTaskApproval(true, 'auto-edit')"
                >
                  本子任务自动编辑
                </button>
                <button
                  type="button"
                  class="tw-deny-btn"
                  :disabled="Boolean(approvingTaskKey)"
                  @click="resolveTaskApproval(false)"
                >
                  拒绝
                </button>
              </div>
              <button
                v-if="selectedTaskAttempt"
                type="button"
                class="tw-link"
                @click="viewSession(selectedTaskAttempt.sessionId)"
              >
                打开会话<ArrowUpRight :size="14" />
              </button>
            </div>
            <div
              v-else-if="selectedTaskAttention?.tool"
              class="tw-attention-bar tw-attention-bar--run"
              role="status"
            >
              <span class="vital-dot vital-dot--live"></span>
              <span>正在执行工具：<b class="mono">{{ selectedTaskAttention.tool }}</b></span>
            </div>

            <!-- Upstream Dependencies -->
            <div v-if="selectedTask.dependsOn.length" class="tw-detail-deps">
              <span class="tw-note">前置任务：</span>
              <button
                v-for="depId in selectedTask.dependsOn"
                :key="depId"
                type="button"
                class="tw-dep-chip"
                @click="selectedTaskId = depId"
              >
                #{{ run.tasks.findIndex((d) => d.id === depId) + 1 }}
              </button>
            </div>

            <!-- Retry / Reassign Controls -->
            <div
              v-if="['failed', 'interrupted', 'cancelled'].includes(selectedTask.status)"
              class="tw-retry"
            >
              <select
                v-model="retryWorker[selectedTask.id]"
                :aria-label="'任务 ' + (selectedTaskIndex + 1) + ' 改派席位'"
              >
                <option :value="undefined">原执行席位</option>
                <option v-for="(w, j) in run.workers" :key="w.id" :value="w.id">
                  {{ seatName(w, j) }} · {{ w.model }}
                </option>
              </select>
              <button
                type="button"
                class="tw-link tw-retry-btn"
                :disabled="busy"
                @click="act('retry', { taskId: selectedTask.id, workerId: retryWorker[selectedTask.id] })"
              >
                <RotateCcw :size="14" />重试任务
              </button>
            </div>

            <!-- Attempts & Logs / Artifacts -->
            <div class="tw-attempt-section">
              <div class="tw-attempt-head">
                <span class="tw-attempt-label">
                  执行记录
                  <template v-if="selectedTask.attempts.length > 0">
                    ({{ selectedTask.attempts.length }})
                  </template>
                </span>
                <div
                  v-if="selectedTask.attempts.length > 1"
                  class="tw-attempt-tabs"
                  role="tablist"
                  aria-label="选择执行记录"
                >
                  <button
                    v-for="(a, idx) in selectedTask.attempts"
                    :key="a.sessionId + '-' + idx"
                    type="button"
                    role="tab"
                    :aria-selected="selectedTaskAttemptIndex === idx"
                    class="tw-attempt-tab"
                    :class="{ 'tw-attempt-tab--active': selectedTaskAttemptIndex === idx }"
                    @click="inspectedAttemptIdx[selectedTask.id] = idx"
                  >
                    第 {{ idx + 1 }} 次 · {{ names[a.status] }}
                  </button>
                </div>
              </div>

              <p v-if="!selectedTaskAttempt" class="tw-note">
                {{ status(selectedTask) === '等待前置任务' ? '等待前置任务完成后自动开始。' : '尚未产生执行记录。' }}
              </p>

              <div v-else class="tw-attempt-body">
                <div class="tw-attempt-meta">
                  <span>{{ direct(selectedTaskAttempt.connectionId)?.label || selectedTaskAttempt.connectionId }}</span>
                  <span>· <b>{{ selectedTaskAttempt.reportedModel || selectedTaskAttempt.model }}</b></span>
                  <span v-if="selectedTaskAttempt.reportedModel && selectedTaskAttempt.reportedModel !== selectedTaskAttempt.model">请求标识 {{ selectedTaskAttempt.model }}</span>
                  <span>· {{ names[selectedTaskAttempt.status] }}</span>
                  <span v-if="selectedTaskAttempt.endedAt !== null">
                    · {{ ((selectedTaskAttempt.endedAt - selectedTaskAttempt.startedAt) / 1000).toFixed(1) }} 秒
                  </span>
                  <button
                    v-if="selectedTaskAttempt.turnId || selectedTaskAttempt.sessionId"
                    type="button"
                    class="tw-link tw-open-session"
                    @click="viewSession(selectedTaskAttempt.sessionId)"
                  >
                    打开会话<ArrowUpRight :size="14" />
                  </button>
                </div>

                <small
                  v-if="selectedTaskAttempt.usage"
                  class="tw-note"
                  :title="selectedTaskAttempt.usage.source"
                >
                  最近一次用量回报 · 输入 {{ selectedTaskAttempt.usage.inputTokens ?? '—' }} / 输出
                  {{ selectedTaskAttempt.usage.outputTokens ?? '—' }} token
                </small>

                <p v-if="selectedTaskAttempt.error" class="tw-error" role="alert">
                  {{ selectedTaskAttempt.error }}
                </p>

                <ResultDocument :text="selectedTaskAttempt.result" :session-id="selectedTaskAttempt.sessionId" :turn-id="selectedTaskAttempt.turnId" @preview="target => emit('preview',target)" />

              </div>
            </div>
          </article>
          </div>
        </template>

        <p v-else class="tw-note">
          {{ run.status === 'planning' ? '正在由规划模型拆解子任务…' : '尚未派出工作。' }}
        </p>

        <!-- Preserved Review / Edit / Replan / Start / Resume Actions -->
        <div v-if="canEdit" class="tw-actions">
          <button v-if="run.automatic && run.status==='failed' && !run.tasks.length" type="button" class="tw-link" :disabled="busy" @click="act('direct')">直接执行这个目标</button>
          <button v-if="!editing && run.workers.length && !run.automatic" type="button" class="tw-link" :disabled="busy" @click="edit">
            编辑分工
          </button>
          <button v-if="editing" type="button" class="tw-link" @click="editing = null">取消编辑</button>
          <button type="button" class="tw-link" :disabled="busy" @click="act('replan')">
            <RotateCcw :size="14" />重新规划
          </button>
          <button
            v-if="editing || run.status === 'review'"
            type="button"
            class="tw-primary"
            :disabled="busy || !validTasks(editing ?? run.tasks)"
            @click="start"
          >
            确认并执行
          </button>
        </div>

        <div
          v-if="run.status === 'paused' && run.tasks.some((t) => t.status === 'queued')"
          class="tw-actions"
        >
          <button type="button" class="tw-primary" :disabled="busy" @click="act('resume')">
            继续调度
          </button>
        </div>
      </div>
    </div>

    <ModelPickerMenu
      :open="!!picker && active"
      :anchor-el="anchor"
      :connections="connections"
      :initial-browse-id="activeChoice?.connectionId || ''"
      :selected-connection-id="activeChoice?.connectionId || ''"
      :selected-model="activeChoice?.model ?? null"
      :catalog-by-connection-id="catalogs"
      @browse-connection="(id) => emit('catalog', id)"
      @retry-catalog="(id) => emit('catalog', id, true)"
      @select="choose"
      @close="closePicker"
      @open-settings="
        closePicker();
        emit('settings');
      "
    />
  </section>
</template>

<style scoped>
.tw-overlap-banner {
  margin-bottom: 12px;
  padding: 9px 11px;
  border-radius: var(--radius-md);
  border: 1px solid color-mix(in srgb, var(--wait) 34%, var(--line));
  background: var(--wait-soft);
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.tw-overlap-head {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--wait);
}

.tw-overlap-icon {
  flex-shrink: 0;
}

.tw-overlap-title {
  font-weight: 600;
}

.tw-overlap-hint {
  margin-left: auto;
  color: var(--muted);
  font-size: 11.5px;
}

.tw-overlap-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.tw-overlap-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding-top: 5px;
  border-top: 1px solid color-mix(in srgb, var(--wait) 18%, var(--line));
}

.tw-overlap-path {
  font-size: 12px;
  color: var(--ink);
  overflow-wrap: anywhere;
  min-width: 0;
}

.tw-overlap-members {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.tw-overlap-member {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 24px;
  padding: 0 7px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  color: var(--ink);
  font-size: 11.5px;
  font-weight: 500;
  transition: border-color var(--dur-1) var(--ease-out);
}

.tw-overlap-member:hover {
  border-color: var(--line-strong);
}

.tw-arena-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  background: color-mix(in srgb, var(--accent, #2563eb) 14%, transparent);
  color: var(--accent, #2563eb);
}

.tw-policy-select {
  display: inline-flex;
  align-items: center;
}

.tw-policy-select select {
  height: 24px;
  padding: 0 7px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  color: var(--ink);
  font-size: 11.5px;
}

.tw-attention-bar--danger {
  border-color: var(--fail) !important;
  background: var(--fail-soft) !important;
  color: var(--fail) !important;
}

.tw-attention-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.tw-attention-risk {
  font-size: 11.5px;
  color: var(--fail);
}

.tw-attention-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.tw-approve-btn,
.tw-deny-btn {
  height: 26px;
  padding: 0 10px;
  border-radius: var(--radius-sm);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  border: 1px solid transparent;
}

.tw-approve-btn {
  background: var(--accent, #2563eb);
  color: #fff;
}

.tw-deny-btn {
  background: transparent;
  border-color: var(--fail);
  color: var(--fail);
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
}

@media (prefers-reduced-motion: reduce) {
  .tw-overlap-member {
    transition: none;
  }
}
</style>
