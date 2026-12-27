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
import PixelOffice from './PixelOffice.vue';
import VerdictCard from './VerdictCard.vue';
import EmployeePortrait from './EmployeePortrait.vue';
import ResultDocument from './ResultDocument.vue';
import ExecutionReceipt from './ExecutionReceipt.vue';
import type { PreviewTarget } from '@/utils/preview';
import ProviderGlyph from './ProviderGlyph.vue';
import { requestApi, shiftApi, ShiftApiError, type TeamFileOverlap } from '@/services/api';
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
  TeamPreset,
  TeamRun,
  TeamEmployee,
  TeamStatus,
  TeamTask,
  Worker,
} from '@/types/protocol';
import { parseVerdictFromRun } from '../../../src/shared/verdict';
import { createUuid, formatApprovalPreview, getPathBasename } from '@/utils/format';
import { getPresetBadge, useI18n } from '@/i18n';

export type TeamPanelTab = 'office' | 'verdict' | 'board' | 'members' | 'team' | 'results' | 'dependencies';

const { t } = useI18n();

const props = defineProps<{
  connections: Connection[];
  skills: Skill[];
  employees: TeamEmployee[];
  preferredEmployees:string[];
  taskSkillId?: string | null;
  catalogs: Record<string, ConnectionCatalogState | undefined>;
  parentSessionId: string | null;
  readOnly: boolean;
  active: boolean;
  composing:boolean;
  goalText:string;
  currentSession?:string|null;
  changed: number;
  returnView?: {runId:string;task:string|null;panel:TeamPanelTab}|null;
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
  changeModel:[model:ModelSelection];
  created: [run:TeamRun];
  session: [id:string, view?:{runId:string;task:string|null;panel:TeamPanelTab}];
  preview: [target: PreviewTarget];
  employeesChanged: [];
  prefer:[id:string];
  changes: [id: string];
  'update:selectedRunId': [id: string | null];
  toast: [message: string, tone: 'neutral' | 'done' | 'fail'];
}>();

const names = computed<Record<TeamStatus | JobStatus, string>>(() => ({
  planning: t('规划中', 'Planning'),
  review: t('待确认分工', 'Review plan'),
  queued: t('等待执行', 'Queued'),
  running: t('执行中', 'Running'),
  paused: t('已暂停', 'Paused'),
  failed: t('需要处理', 'Needs attention'),
  interrupted: t('已中断', 'Interrupted'),
  completed: t('已完成', 'Completed'),
  cancelled: t('已停止', 'Stopped'),
}));

const screen = ref<'new' | 'run'>('new');
let disposed = false;
onDeactivated(()=>closePicker());
const run = ref<TeamRun | null>(null);
const isArena = computed(()=>['arena','arena-fast','arena-adaptive'].includes(run.value?.preset ?? ''));
const pausedArena = computed(()=>run.value?.status==='paused' && isArena.value);
const interrupted = computed(() => !isArena.value && run.value && ['paused','running','failed'].includes(run.value.status)
  ? run.value.tasks.filter(task => task.status === 'interrupted') : []);
const canResume = computed(()=>{
  if(run.value?.status!=='paused') return false;
  const tasks=run.value.tasks;
  if(!pausedArena.value) return !interrupted.value.length && tasks.some(t=>t.status==='queued');
  return tasks.some(t=>['interrupted','queued'].includes(t.status)) &&
    tasks.every(t=>['interrupted','queued','completed'].includes(t.status));
});

// Goal editor state
const goal=computed(()=>props.goalText);
const custom = ref(false);
const preset = ref<'default' | TeamPreset>('default');
function hasConnection(id?: string): boolean {
  return props.connections.some(c => c.available && (!id || c.id === id));
}
const autoChoice = computed(() => props.selection && hasConnection(props.selection.connectionId) ? props.selection : null);
const executor = ref<ModelSelection | null>(null);
const workerLabel = computed(() => !custom.value && executor.value?.model ? executor.value.model : '');
const selectedSkillName = computed(() => props.skills.find(s => s.id === props.taskSkillId)?.name);
const isArenaMode = computed(() => !custom.value && ['arena', 'arena-fast', 'arena-adaptive'].includes(preset.value));
const workerUnavailable = computed(() => !!executor.value && !hasConnection(executor.value.connectionId));
const cheaperExecutor = computed(() => {
  const choice = autoChoice.value;
  if (!choice?.model || executor.value || custom.value) return null;
  const catalog = props.catalogs[choice.connectionId];
  if (catalog?.status !== 'ready' || catalog.data?.connectionId !== choice.connectionId) return null;
  const options = catalog.data.models;
  const rate = options.find(m => m.id === choice.model)?.multiplier;
  if (rate == null || !(rate > 0)) return null;
  const candidate = options.filter(m => m.toolCall === true && m.multiplier != null && m.multiplier >= 0 && m.multiplier < rate)
    .sort((a,b) => a.multiplier! - b.multiplier!)[0];
  return candidate ? { connectionId:choice.connectionId, id:candidate.id, rate:candidate.multiplier, mainRate:rate } : null;
});
function useSuggestedWorker() {
  const suggested = cheaperExecutor.value;
  if (suggested) executor.value = {connectionId:suggested.connectionId, model:suggested.id};
}
const templateOptions = computed(() => [
  { id: 'roast-code', name: t('代码评审', 'Code review') },
  { id: 'yc-pitch', name: t('创业想法评审', 'Pitch review') },
  { id: 'content-studio', name: t('内容策划', 'Content planning') },
] as const);
const templateSelection = computed(() => !custom.value && templateOptions.value.some(v => v.id === preset.value) ? preset.value : '');
function changeTemplate(event: Event): void {
  const option = templateOptions.value.find(v => v.id === (event.target as HTMLSelectElement).value);
  setPresetMode(option?.id ?? 'default');
}
const planned = ref(false);
const singleSplitOptIn = ref(false);
const planner = ref<ModelSelection | null>(null);
const workers = ref<Worker[]>([]);
const usesPreferred = computed(()=>!custom.value && preset.value==='default');
const skillScope = computed(() => {
  if (isArenaMode.value) return t('候选方案', 'Candidates');
  if (templateSelection.value) return t('汇总', 'Synthesis');
  if (!custom.value) return t('本次分工', 'This run');
  if (workers.value.some(w => w.skillId === props.taskSkillId)) return t('已分配', 'Assigned');
  if (workers.value.length && workers.value.every(w => w.skillId)) return planned.value ? t('规划', 'Planning') : t('未分配', 'Unassigned');
  return t('默认技能', 'Default skill');
});
watch(()=>props.employees,list=>{
  for (const w of [...workers.value]) {
    if(!w.employeeId) continue;
    const employee=list.find(e=>e.id===w.employeeId && e.skillId && e.skillId===w.skillId);
    if(!employee) { removeSeat(w.id); error.value=t('常用代理已失效，请检查分工。','A saved agent became unavailable. Check the assignments.'); }
    else w.name=employee.name;
  }
});
const workerOptionsOpen = reactive<Record<string, boolean>>({});
const manual = ref<Assignment[]>([]);
const editing = ref<Assignment[] | null>(null);
const workspace = computed(() => props.initialWorkspace ?? null);
const mode = computed(() => props.initialMode ?? 'ask');
const directTaskId = ref(createUuid());
const approvingTaskKey = ref('');

// Run inspection state
const selectedTaskId = ref<string | null>(null);
const panelChoice = ref<TeamPanelTab | null>(null);
const taskDetailOriginTab = ref<'office' | 'board' | 'members' | 'dependencies'>('office');
const verdict = computed(() => (run.value ? parseVerdictFromRun(run.value) : null));
const runPresetBadge = computed(() => getPresetBadge(run.value?.preset));
const panel = computed<TeamPanelTab>(() =>
  panelChoice.value ?? (run.value?.status === 'completed' ? (verdict.value ? 'verdict' : 'results') : 'office'),
);
function openTaskDetail(taskId: string, origin: 'office' | 'board' | 'members' | 'dependencies') {
  selectedTaskId.value = taskId;
  taskDetailOriginTab.value = origin;
  panelChoice.value = 'team';
}
const latestOutputs = computed(() => {
  const delivered = (run.value?.tasks ?? []).filter(t => t.status === 'completed' && t.attempts.at(-1)?.status === 'completed');
  const consumed = new Set(delivered.flatMap(t => t.dependsOn));
  return delivered.map(t => ({ task: t, attempt: t.attempts.at(-1)!, final: !consumed.has(t.id) }));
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
  if (!hasConnection()) {
    emit('settings');
    return;
  }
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
  if (usesPreferred.value) return false;
  if (!custom.value) {
    emit('configure');
    emit('toast',t('当前分工有固定成员。请切换到自动或自定义分工后再加入代理。','This team has fixed roles. Choose Auto or Custom to add an agent.'),'neutral');
    return true;
  }
  emit('configure');
  await nextTick();
  if (addWorkerButton.value) assignMember(e, addWorkerButton.value);
  return true;
}
const inspectedAttemptIdx = reactive<Record<string, number>>({});


const busy = ref(false);
const error = ref('');
const retryWorker = ref<Record<string, string>>(Object.create(null));
const picker = ref('');
const anchor = ref<HTMLElement | null>(null);
const editRevision = ref(0);

const activeChoice = computed<ModelSelection | null>(() => {
  if (picker.value === '@executor') return executor.value ?? autoChoice.value;
  if (picker.value === '@main') return autoChoice.value;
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

function status(tTask: TeamTask): string {
  if (
    tTask.status === 'queued' &&
    tTask.dependsOn.some((id) => run.value?.tasks.find((p) => p.id === id)?.status !== 'completed')
  ) {
    return t('等待前置任务', 'Waiting on upstream');
  }
  return names.value[tTask.status];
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
  if (!hasConnection()) {
    emit('settings');
    return;
  }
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
  if (picker.value === '@executor') {
    executor.value = {connectionId:s.connectionId, model:s.model};
  } else if (picker.value === '@main') {
    emit('changeModel',s);
  } else if (picker.value === '@planner') {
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
    retryWorker.value = Object.create(null);
    for (const key of Object.keys(inspectedAttemptIdx)) delete inspectedAttemptIdx[key];
  }
  run.value = next;
  syncSelectedTask(next, isRunChanged);
}

async function openRun(id: string): Promise<void> {
  const version = ++selection;
  const changed = props.changed;
  try {
    const next = await requestApi<TeamRun>('/api/teams/' + encodeURIComponent(id));
    if (disposed || version !== selection || next.id !== id || next.parentSessionId !== props.parentSessionId) {
      return;
    }
    applyRun(next);
    screen.value = 'run';
    editing.value = null;
    error.value = '';
    emit('update:selectedRunId', next.id);
    if (props.changed !== changed) void refresh();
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
  const version = selection;
  const selected = screen.value === 'run' ? run.value?.id : null;
  try {
    if (!selected || selected !== props.selectedRunId) return;
    const detail = await requestApi<TeamRun>('/api/teams/' + encodeURIComponent(selected));
    if (!disposed && version === selection && selected === props.selectedRunId &&
        detail.id === selected && detail.parentSessionId === props.parentSessionId) applyRun(detail);
  } catch (e) {
    if (!disposed && version === selection) error.value = e instanceof Error ? e.message : String(e);
  } finally {
    refreshing = false;
    if (dirty && !disposed) { dirty = false; void refresh(); }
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
    } else {
      selection++;
      if (nextId) void refresh();
    }
  },
);

watch(
  () => props.createNonce,
  (nonce, prev) => {
    if (typeof nonce === 'number' && nonce > 0 && nonce !== prev) {
      beginNew();
      executor.value=null;
      workers.value=[]; planner.value=null; manual.value=[]; planned.value=false; singleSplitOptIn.value=false;
      custom.value = false;
      preset.value='default';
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
  const version = selection;
  try {
    const next = await requestApi<TeamRun>(url, { method: 'POST', body: JSON.stringify(body) });
    if (disposed || !props.active || version !== selection ||
        (url !== '/api/teams' && (next.id !== props.selectedRunId || next.parentSessionId !== props.parentSessionId))) return false;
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
    if (disposed || version !== selection) return false;
    if (url === '/api/teams') emit('configure');
    error.value = e instanceof ShiftApiError && e.code === 'arena_isolation_required'
      ? t('并行修改需要没有待提交改动的 Git 项目。请退出已有的隔离工作区，或改用只读规划、自动分工。',
          'Arena edits need a clean Git project outside an existing isolated workspace. Choose Plan Only or Auto instead.')
      : e instanceof Error ? e.message : String(e);
    return false;
  } finally {
    busy.value = false;
  }
}

function verifyDraft(useCustom: boolean): boolean {
  if (!useCustom && workerUnavailable.value) {
    error.value = t('执行模型的连接已不可用，请重新选择或改为跟随主模型。', 'The worker connection is unavailable. Choose a model or follow the main model.');
  } else if (props.taskSkillId && !selectedSkillName.value) {
    error.value = t('这项技能已不可用，请移除或重新选择。', 'The selected skill is unavailable. Remove it or select another.');
  } else if (useCustom && props.taskSkillId && workers.value.length && !planned.value &&
      workers.value.every(w => w.skillId && w.skillId !== props.taskSkillId)) {
    error.value = t('所有成员都已指定其他技能。请给一位成员使用本次技能，或移除它。', 'Every agent has a different skill. Assign this skill to one of them or remove it.');
  } else return true;
  emit('configure');
  return false;
}
async function create(): Promise<void> {
  if (!verifyDraft(custom.value)) return;
  if (!hasConnection()) {
    emit('settings');
    return;
  }
  if (custom.value && (workers.value.some(w => !hasConnection(w.connectionId)) ||
      (planned.value && planner.value && !hasConnection(planner.value.connectionId)))) {
    emit('configure');
    error.value = t('有成员的连接不可用，请重新选择模型。', 'A team connection is unavailable. Choose another model.');
    return;
  }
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
    ...(props.taskSkillId ? {taskSkillId:props.taskSkillId} : {}),
    ...(props.parentSessionId ? { parentSessionId: props.parentSessionId } : {}),
    ...(props.readOnly ? { readOnly: true } : {}),
    approvalPolicy: props.approvalPolicy ?? 'ask',
  };
  const data = !custom.value ? {
    ...context,
    goal: cleanGoal,
    automatic: true,
    ...(preset.value !== 'default' ? { preset: preset.value } : {}),
    ...(usesPreferred.value && props.preferredEmployees.length ? { preferredEmployeeIds: props.preferredEmployees } : {}),
    selection: autoChoice.value,
    ...(executor.value ? {workerSelection:executor.value} : {}),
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
    executor.value = null;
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
    emit('toast', `团队审批策略已切换为「${policy === 'auto' ? '全自动' : policy === 'auto-edit' ? '自动编辑' : '更改前询问'}」`, 'done');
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

async function createWithPreset(targetPreset: 'default' | TeamPreset, overrideGoal?: string): Promise<boolean> {
  const cleanGoal = (overrideGoal ?? goal.value).trim();
  if (!cleanGoal) {
    emit('toast', t('请先输入目标或想法', 'Enter a goal or idea first'), 'neutral');
    return false;
  }
  if (!hasConnection()) {
    emit('settings');
    return false;
  }
  if (!verifyDraft(false)) return false;
  const choice = autoChoice.value;
  if (!choice?.model) {
    emit('selectModel');
    return false;
  }
  const data = {
    ...(props.parentSessionId ? { parentSessionId: props.parentSessionId } : {}),
    ...(props.readOnly ? { readOnly: true } : {}),
    approvalPolicy: props.approvalPolicy ?? 'ask',
    goal: cleanGoal,
    automatic: true as const,
    ...(targetPreset !== 'default' ? { preset: targetPreset } : {}),
    ...(targetPreset==='default' && props.preferredEmployees.length ? { preferredEmployeeIds: props.preferredEmployees } : {}),
    selection: choice,
    ...(props.taskSkillId ? {taskSkillId:props.taskSkillId} : {}),
    ...(executor.value ? {workerSelection:executor.value} : {}),
    mode: mode.value,
    workspacePath: workspace.value,
  };
  const ok = await mutate('/api/teams', { ...data, id: requestFor(data) });
  if (ok) {
    executor.value = null;
    custom.value = false;
    preset.value = 'default';
    panelChoice.value = null;
  }
  return ok;
}

function setPresetMode(targetPreset: 'default' | TeamPreset): void {
  custom.value = false;
  preset.value = targetPreset;
}

async function launchShipFromVerdict(payload: { prompt: string; preset: 'arena' | 'default' }): Promise<void> {
  if (await createWithPreset(payload.preset, payload.prompt)) {
    emit('toast', props.readOnly
      ? t('已启动只读规划，文件不会更改。', 'Read-only planning started. Files will stay unchanged.')
      : t('已启动并行任务', 'Parallel task started'), 'done');
  }
}

defineExpose({ create, createWithPreset, setPresetMode, includeEmployee, usesPreferred, skillScope, workerLabel });
</script>

<template>
  <section class="team-workbench" :aria-label="t('团队目标', 'Team goal')">
    <div class="tw-inner" :class="{ 'tw-inner--wide': screen === 'run' && !editing }">
      <p v-if="error" class="tw-error" role="alert">{{ error }}</p>

      <!-- ── 1. Compact First-Use Goal Editor ──────────────────────────── -->
      <p v-if="selectedRunId && run?.id !== selectedRunId && !error" class="tw-note" role="status">正在读取分工…</p>
      <form v-else-if="screen === 'new' && !selectedRunId && composing" class="tw-editor" @submit.prevent="create">
        <fieldset class="tw-mode-picker">
          <legend>{{ t('分工方式', 'Collaboration') }}</legend>
          <div class="tw-mode-options">
            <label>
              <input type="radio" name="assignment-mode" :checked="!custom && preset === 'default'" @change="setPresetMode('default')" />
              <span>{{ t('自动分工', 'Auto') }}<small>{{ t('按目标拆分任务', 'Split work by goal') }}</small></span>
            </label>
            <label>
              <input type="radio" name="assignment-mode" :checked="custom" @change="custom = true" />
              <span>{{ t('自定义分工', 'Custom') }}<small>{{ t('指定成员、模型与职责', 'Pick models and roles') }}</small></span>
            </label>
            <label>
              <input type="radio" name="assignment-mode" :checked="!custom && preset === 'arena-fast'" @change="setPresetMode('arena-fast')" />
              <span>Arena Fast<small>{{ t('对照 2 个候选方案', 'Compare 2 candidates') }}</small></span>
            </label>
            <label>
              <input type="radio" name="assignment-mode" :checked="!custom && preset === 'arena'" @change="setPresetMode('arena')" />
              <span>Arena<small>{{ t('对照 3 个候选方案并交叉检查', 'Cross-check 3 candidates') }}</small></span>
            </label>
            <label class="tw-adaptive">
              <input type="radio" name="assignment-mode" :checked="!custom && preset === 'arena-adaptive'" @change="setPresetMode('arena-adaptive')" />
              <span>Arena Adaptive<small>{{ readOnly ? t('独立分析两种思路', 'Compare two approaches') : t('两份改动独立保存，发现问题再派人修复', 'Keep both patches and add a repair when needed') }}</small></span>
            </label>
          </div>
          <label class="tw-template-picker">
            <span>{{ t('或用任务模板', 'Or use a template') }}</span>
            <select :value="templateSelection" @change="changeTemplate">
              <option value="">{{ t('不使用模板', 'No template') }}</option>
              <option v-for="option in templateOptions" :key="option.id" :value="option.id">{{ option.name }}</option>
            </select>
          </label>
        </fieldset>
        <div v-if="!custom" class="tw-routing">
          <div class="tw-model-line">
            <label for="tw-main-model">{{ usesPreferred ? t('主模型', 'Main') : t('终审模型', 'Final reviewer') }}</label>
            <button id="tw-main-model" type="button" class="tw-model-button" aria-haspopup="dialog" :aria-expanded="picker==='@main'"
              :title="autoChoice?.model || undefined" @click="openPicker('@main',$event)">
              <ProviderGlyph v-if="autoChoice" :kind="direct(autoChoice.connectionId)?.kind || ''" :size="15"/>
              <span>{{ autoChoice?.model || t('选择模型','Choose model') }}<small v-if="autoChoice">{{ direct(autoChoice.connectionId)?.label }}</small></span>
              <ChevronDown :size="14"/>
            </button>
          </div>
          <div class="tw-model-line">
            <label for="tw-worker-model">{{ t('执行模型','Workers') }}</label>
            <button id="tw-worker-model" type="button" class="tw-model-button" aria-haspopup="dialog" :aria-expanded="picker==='@executor'"
              :title="executor?.model || undefined" :class="{unavailable:workerUnavailable}" @click="openPicker('@executor',$event)">
              <ProviderGlyph v-if="executor" :kind="direct(executor.connectionId)?.kind || ''" :size="15"/>
              <span>{{ executor?.model || t('跟随主模型','Follow main') }}<small v-if="executor">{{ workerUnavailable ? t('连接不可用','Unavailable') : direct(executor.connectionId)?.label }}</small></span>
              <ChevronDown :size="14"/>
            </button>
            <button v-if="executor" type="button" class="tw-link tw-follow" :title="t('跟随主模型','Follow main')" :aria-label="t('跟随主模型','Follow main')" @click="executor=null;error=''"><RotateCcw :size="14"/></button>
          </div>
          <button v-if="cheaperExecutor" type="button" class="tw-link tw-rate" @click="useSuggestedWorker">
            {{ t('执行可选', 'Use for workers') }} {{ cheaperExecutor.id }} · {{ t('服务商倍率', 'Provider rate') }} ×{{ cheaperExecutor.rate }} / ×{{ cheaperExecutor.mainRate }}
          </button>
          <p v-if="executor" class="tw-note">
            {{ usesPreferred ? t('主模型分工并汇总，子任务使用执行模型。', 'The main model delegates and synthesizes. Workers run the subtasks.')
              : t('主模型负责终审，其余步骤使用执行模型。','The main model reviews the result. All other roles use the worker model.') }}
          </p>
        </div>
        <p v-if="taskSkillId && selectedSkillName" class="tw-note">
          {{ selectedSkillName }} · {{ isArenaMode ? t('仅用于候选，盲测和终审独立执行。','Candidates only. Tests and final review stay independent.')
            : templateSelection ? t('用于汇总，保留各成员的专属技能。','Used for synthesis. Specialists keep their own skills.')
            : t('用于规划和未单独指定技能的成员。','Used by the planner and agents without a dedicated skill.') }}
        </p>
        <p v-if="readOnly" class="tw-note">{{ t('只读规划已开启。成员只会分析和提出建议，不会改动文件。', 'Plan Only is on. Agents can analyze and suggest changes without editing files.') }}</p>
        <p v-else-if="isArenaMode" class="tw-note">
          {{ t('并行修改需要干净的 Git 项目。候选改动独立保存，完成后可查看检查结果再决定是否应用。', 'Arena edits need a clean Git project. Review checks and isolated changes before applying them.') }}
        </p>
        <p v-if="templateSelection" class="tw-note">
          {{ templateSelection === 'roast-code'
            ? t('从产品、架构和测试三个角度只读评审项目。', 'Review product, architecture and test coverage without editing files.')
            : templateSelection === 'yc-pitch'
              ? t('分别评估需求、增长和定价，找出值得验证的假设。', 'Review demand, growth and pricing to identify assumptions worth testing.')
              : t('从开场、标题和观众反馈三个角度打磨选题。', 'Refine your topic through opening hooks, titles and audience feedback.') }}
        </p>
        <details v-if="employees.length && (custom || usesPreferred)" class="my-employees"><summary>常用代理 · {{ employees.length }}</summary>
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
            <h3>{{ t('执行模型', 'Worker models') }}</h3>
            <button
              type="button"
              ref="addWorkerButton" class="tw-link tw-add-worker"
              @click="openPicker('@add-worker', $event)"
            >
              <Plus :size="15" />{{ hasConnection() ? t('添加执行模型', 'Add worker model') : t('连接模型', 'Connect a model') }}
            </button>
          </header>

          <p v-if="workers.length === 0" class="tw-note">
            {{ hasConnection()
              ? t('一个模型可独立完成任务。多个模型可手动分工，也可交给规划模型拆解。', 'One model can work alone. For multiple models, assign tasks yourself or use a planner.')
              : t('先连接一个可用的模型，同一模型也可以分配给多个成员。', 'Connect a model first. Several team members can use the same model.') }}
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
        <section v-if="run.arenaReview && run.arenaReview.status!=='read-only'" class="tw-review" role="status">
          <span>{{ run.arenaReview.summary }}</span>
          <button v-if="run.arenaReview.deliverySessionId" type="button" class="tw-link"
            @click="emit('changes', run.arenaReview.deliverySessionId)">
            {{ t('查看选中改动', 'Review selected changes') }}
          </button>
        </section>

        <div class="tw-progress" role="status">
          <span :data-status="run.status" class="tw-dot"></span>
          <span>{{ names[run.status] }}</span>
          <span v-if="run.tasks.length"> · {{ progress }}/{{ run.tasks.length }} {{ t('项完成', 'done') }}</span>
          <span v-if="runPresetBadge" class="tw-arena-badge" :data-tone="runPresetBadge.tone">{{ runPresetBadge.label }}</span>
          <span v-if="run.workspacePath" class="tw-run-ws mono" :title="run.workspacePath">
            · {{ getPathBasename(run.workspacePath) }}
          </span>
          <label v-if="['planning','running','paused','review'].includes(run.status)" class="tw-policy-select">
            <span class="sr-only">{{ t('团队审批策略', 'Team approval policy') }}</span>
            <select
              :value="run.approvalPolicy ?? 'ask'"
              :disabled="busy"
              :aria-label="t('团队审批策略', 'Team approval policy')"
              @change="changeTeamApprovalPolicy(($event.target as HTMLSelectElement).value as ApprovalPolicy)"
            >
              <option value="ask">{{ t('更改前询问', 'Ask before changes') }}</option>
              <option value="auto-edit">{{ t('自动编辑', 'Auto-edit') }}</option>
              <option value="auto">{{ t('全自动（高危确认）', 'Full Auto (guardrails)') }}</option>
            </select>
          </label>
          <button
            v-if="['running', 'planning', 'paused'].includes(run.status)"
            type="button"
            class="tw-link"
            :disabled="busy"
            @click="act('stop')"
          >
            <Square :size="13" />{{ t('停止团队', 'Stop team') }}
          </button>
        </div>

        <div v-if="interrupted.length" class="tw-actions">
          <small>{{ interrupted.length }} {{ t('项任务中断，请核对执行记录后逐项重试。','interrupted. Check each attempt before retrying.') }}</small>
          <button v-if="panel !== 'team' || selectedTask?.status !== 'interrupted'" type="button" class="tw-link"
            @click="openTaskDetail(interrupted[0].id, 'office')">
            {{ t('查看中断任务','Review interrupted task') }}<ArrowUpRight :size="13" />
          </button>
        </div>
        <p v-if="run.isolatedWrites" class="tw-note">写入任务各自在独立工作树执行。可在员工会话中预览并应用改动。</p>
        <div v-if="run.planner" class="tw-plan-line">
          <span>
            {{ run.directReason ? t('主模型','Main model') : t('总规划','Coordinator') }} · <b>{{ run.planner.model }}</b>
            <template v-if="direct(run.planner.connectionId)?.label">
              · {{ direct(run.planner.connectionId)?.label }}
            </template>
          </span>
          <button
            v-if="planAttempt?.turnId && !run.directReason"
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
          <nav class="run-tabs" :aria-label="t('并行工作视图', 'Parallel work views')">
            <button type="button" :aria-pressed="panel==='office'" @click="panelChoice='office'">{{ t('像素办公室', 'Pixel Office') }}</button>
            <button v-if="verdict" type="button" :aria-pressed="panel==='verdict'" @click="panelChoice='verdict'">{{ t('裁决卡', 'Verdict') }}</button>
            <button type="button" :aria-pressed="panel==='board'" @click="panelChoice='board'">{{ t('看板', 'Board') }}</button>
            <button type="button" :aria-pressed="panel==='members'||panel==='team'" @click="panelChoice='members'">{{ t('成员', 'Members') }} <small>{{run.workers.length+(run.planner?1:0)}}</small></button>
            <button type="button" :aria-pressed="panel==='results'" @click="panelChoice='results'">{{ t('交付物', 'Results') }}</button>
            <button v-if="run.tasks.some(t=>t.dependsOn.length)" type="button" :aria-pressed="panel==='dependencies'" @click="panelChoice='dependencies'">{{ t('依赖关系', 'DAG') }}</button>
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
          <div v-if="panel==='office'" class="tw-office-stack">
            <PixelOffice
              :run="run"
              :verdict="verdict"
              :current-session="currentSession"
              @task="id => openTaskDetail(id, 'office')"
              @session="viewSession"
              @open-verdict="panelChoice = 'verdict'"
            />
            <VerdictCard
              v-if="verdict"
              :run="run"
              :verdict="verdict"
              :busy="busy"
              @ship="launchShipFromVerdict"
              @toast="(msg, tone) => emit('toast', msg, tone)"
            />
          </div>
          <div v-else-if="panel==='verdict' && verdict" class="tw-office-stack">
            <VerdictCard
              :run="run"
              :verdict="verdict"
              :busy="busy"
              @ship="launchShipFromVerdict"
              @toast="(msg, tone) => emit('toast', msg, tone)"
            />
            <section v-if="verdict.cleanMarkdown" class="team-delivery">
              <header><h4>{{ t('完整评审报告', 'Full Review Report') }}</h4></header>
              <ResultDocument :text="verdict.cleanMarkdown" @preview="target => emit('preview', target)" />
            </section>
          </div>
          <SwarmBoard :key="panel" v-else-if="panel==='board'||panel==='members'" :run="run" :members="panel==='members'" :current-session="currentSession" @session="viewSession" @task="id=>openTaskDetail(id, panel==='members' ? 'members' : 'board')" @preview="t=>emit('preview',t)"/>
          <template v-else-if="panel==='results'">

            <section v-if="run.hasSynthesis && planAttempt && !planAttempt.deliverySessionId" class="team-delivery">
              <header><h4>{{ t('主模型结论', 'Main answer') }}</h4></header>
              <ResultDocument :text="planAttempt.result" :session-id="planAttempt.sessionId" :turn-id="planAttempt.turnId" @preview="target => emit('preview',target)" />
            </section>
            <p v-if="!latestOutputs.length && !run.hasSynthesis" class="tw-note">{{ t('还没有已完成的子任务。', 'No completed assignments yet.') }}</p>
            <section v-for="out in latestOutputs.filter(o => o.final || o.attempt.artifacts?.length)" :key="out.task.id" class="team-delivery">
              <header><h4>{{ out.task.title || out.task.instruction }}</h4>
                <button v-if="run.workspacePath && !run.arenaReview && out.task.access !== 'read'" type="button" class="tw-link" @click="emit('changes',out.attempt.sessionId)">工作区改动</button>
                <button type="button" class="tw-link" @click="viewSession(out.attempt.sessionId)">查看过程<ArrowUpRight :size="13" /></button></header>
              <ResultDocument :text="out.final ? out.attempt.result : ''" :session-id="out.attempt.sessionId" :turn-id="out.attempt.turnId" @preview="target=>emit('preview',target)" />
            </section>
            <ExecutionReceipt :run="run" />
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
            {{
              taskDetailOriginTab === 'office'
                ? t('返回像素办公室', 'Back to Pixel Office')
                : taskDetailOriginTab === 'board'
                  ? t('返回看板', 'Back to Board')
                  : taskDetailOriginTab === 'dependencies'
                    ? t('返回依赖关系', 'Back to DAG')
                    : t('返回成员', 'Back to Members')
            }}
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

        <section v-else-if="run.directReason && planAttempt" class="tw-direct">
          <ExecutionReceipt :run="run" />
          <ResultDocument :text="planAttempt.result" :session-id="planAttempt.sessionId" :turn-id="planAttempt.turnId" @preview="target => emit('preview',target)" />
        </section>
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
          v-if="canResume"
          class="tw-actions"
        >
          <small v-if="pausedArena">{{t('保留已完成的结果。中断的分支会从头执行，继续使用模型额度。','Keeps finished results. Interrupted steps restart and consume model quota.')}}</small>
          <button type="button" class="tw-primary" :disabled="busy" @click="act('resume')">
            {{ pausedArena ? t('继续未完成的分工','Resume unfinished tasks') : t('继续调度','Resume') }}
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
.tw-routing { display: grid; gap: 7px; border-top: 1px solid var(--line); padding-top: 12px; }
.tw-model-line { display: flex; gap: 8px; align-items: center; min-width: 0; }
.tw-model-line label { min-width: 5.5em; font-size: 13px; color: var(--muted); }
.tw-model-button {
  display: flex; flex: 1; align-items: center; gap: 8px; min-width: 0; padding: 7px 10px;
  border-radius: var(--radius-md); background: var(--bg-subtle); color: var(--ink);
  transition: background-color var(--dur-1) var(--ease-out); font-size: 13px; text-align: left;
}
.tw-model-button:hover, .tw-model-button[aria-expanded=true] { background: var(--surface-2); }
.tw-model-button span { flex: 1; min-width: 0; }
.tw-model-button small, .tw-model-button span { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tw-model-button small { font-size: 11px; color: var(--muted); }
.tw-model-button.unavailable small { color: var(--fail); }
.tw-model-line .tw-follow { padding: 8px; }
.tw-routing .tw-rate { text-align: left; font-size: 12px; overflow-wrap: anywhere; }
.tw-mode-picker {
  margin: 0;
  padding: 0;
  border: none;
  min-width: 0;
}
.tw-mode-picker legend { font-size: 13px; font-weight: 600; padding: 0 0 8px; }
.tw-mode-options {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, max(146px, 50% - 4px)), 1fr));
  gap: 8px;
}
.tw-mode-options label, .tw-review {
  display: flex;
  align-items: center;
  gap: 8px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  padding: 10px;
  min-width: 0;
  color: var(--ink);
  font-size: 13px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.tw-mode-options label { cursor: pointer; }
.tw-mode-options .tw-adaptive { grid-column: 1 / -1; }
.tw-mode-options label:hover { background: var(--bg-subtle); }
.tw-mode-options label:has(:checked) {
  background: color-mix(in srgb, var(--accent) 8%, transparent);
  border-color: var(--accent);
}
.tw-mode-options input { flex: none; margin: 0; accent-color: var(--accent); }
.tw-mode-options small { display: block; font-size: 12px; color: var(--muted); }
.tw-template-picker, .tw-review { flex-wrap: wrap; justify-content: space-between; }
.tw-template-picker { margin-top: 10px; display: flex; align-items: center; gap: 8px; font-size: 13px; }
.tw-template-picker select {
  color: var(--ink);
  background: var(--bg-subtle);
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  padding: 6px;
  font: inherit;
  max-width: 100%;
}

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

.tw-office-stack {
  display: flex;
  flex-direction: column;
  gap: 14px;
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

.tw-arena-badge[data-tone='amber'] {
  background: rgba(245, 158, 11, 0.16);
  color: #f59e0b;
}

.tw-arena-badge[data-tone='emerald'] {
  background: rgba(52, 211, 153, 0.16);
  color: #10b981;
}

.tw-arena-badge[data-tone='sky'] {
  background: rgba(56, 189, 248, 0.16);
  color: #38bdf8;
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
