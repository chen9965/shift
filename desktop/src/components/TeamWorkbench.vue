<script setup lang="ts">
import { computed, nextTick, onActivated, onDeactivated, onMounted, reactive, ref, watch } from 'vue';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  CircleAlert,
  Clock3,
  FileText,
  FolderOpen,
  GitBranch,
  List,
  Plus,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Square,
  X,
} from '@lucide/vue';
import ModelPickerMenu from './ModelPickerMenu.vue';
import TeamAssignments from './TeamAssignments.vue';
import TeamTaskGraph from './TeamTaskGraph.vue';
import TeamRoster from './TeamRoster.vue';
import EmployeePortrait from './EmployeePortrait.vue';
import ResultDocument from './ResultDocument.vue';
import type { PreviewTarget } from '@/utils/preview';
import ProviderGlyph from './ProviderGlyph.vue';
import { requestApi, shiftApi } from '@/services/api';
import type {
  Assignment,
  Connection,
  ConnectionCatalogState,
  JobStatus,
  ModelSelection,
  SessionMode,
  Skill,
  TeamAttempt,
  TeamAttemptArtifact,
  TeamRun,
  TeamEmployee,
  TeamStatus,
  TeamSummary,
  TeamTask,
  Worker,
} from '@/types/protocol';
import { createUuid, formatByteSize, getPathBasename } from '@/utils/format';

const props = defineProps<{
  connections: Connection[];
  skills: Skill[];
  employees: TeamEmployee[];
  catalogs: Record<string, ConnectionCatalogState | undefined>;
  active: boolean;
  changed: number;
  selectedRunId?: string | null;
  createNonce?: number;
  initialGoal?: string;
  initialWorkspace?: string | null;
  initialMode?: SessionMode;
  selection?: ModelSelection | null;
}>();

const emit = defineEmits<{
  catalog: [id: string, refresh?: boolean];
  settings: [];
  session: [id: string];
  preview: [target: PreviewTarget];
  employeesChanged: [];
  changes: [id: string];
  'update:selectedRunId': [id: string | null];
  'teams-loaded': [summaries: TeamSummary[]];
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

const screen = ref<'new' | 'list' | 'run'>('new');
const summaries = ref<TeamSummary[]>([]);
const run = ref<TeamRun | null>(null);

// Goal editor state
const goal = ref(props.initialGoal ?? '');
const custom = ref(false);
const autoOverride = ref<ModelSelection | null>(null);
const autoChoice = computed(() => autoOverride.value ?? props.selection ?? null);
const autoModelButton = ref<HTMLButtonElement | null>(null);
const planned = ref(false);
const singleSplitOptIn = ref(false);
const planner = ref<ModelSelection | null>(null);
const workers = ref<Worker[]>([]);
const workerOptionsOpen = reactive<Record<string, boolean>>({});
const manual = ref<Assignment[]>([]);
const editing = ref<Assignment[] | null>(null);
const workspace = ref<string | null>(props.initialWorkspace ?? null);
const mode = ref<SessionMode>(props.initialMode ?? 'ask');
const directTaskId = ref(createUuid());

// Run inspection state
const selectedTaskId = ref<string | null>(null);
const panelChoice = ref<'team' | 'results' | null>(null);
const panel = computed(() => panelChoice.value ?? (run.value?.status === 'completed' ? 'results' : 'team'));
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
function assignMember(e: TeamEmployee, event: MouseEvent) {
  if (!e.skillId || workers.value.some(w => w.employeeId === e.id)) return;
  custom.value=true;
  if (autoChoice.value?.model) {
    workers.value.push({ id:createUuid(),employeeId:e.id,name:e.name,skillId:e.skillId,connectionId:autoChoice.value.connectionId,model:autoChoice.value.model });
    if (workers.value.length > 1 && autoChoice.value) {planner.value ??= autoChoice.value; planned.value=true;}
  } else {openPicker('@add-worker',event); pendingEmployee.value=e;}
}
function showOutput(sessionId: string, file: TeamAttemptArtifact) {
  emit('preview',{sessionId,seq:file.seq,path:file.path});
}

const inspectedAttemptIdx = reactive<Record<string, number>>({});
const revealingArtifactKey = ref<string | null>(null);

const busy = ref(false);
const error = ref('');
const retryWorker = ref<Record<string, string>>({});
const picker = ref('');
const anchor = ref<HTMLElement | null>(null);
const editRevision = ref(0);

const activeChoice = computed<ModelSelection | null>(() => {
  if (picker.value === '@automatic') return autoChoice.value;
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

function owner(id: string): string {
  const i = run.value?.workers.findIndex((w) => w.id === id) ?? -1;
  return i < 0 ? '' : seatName(run.value!.workers[i], i);
}

function workerModelFor(id: string): string {
  return run.value?.workers.find((w) => w.id === id)?.model ?? '';
}

function workerConnLabelFor(id: string): string {
  const w = run.value?.workers.find((item) => item.id === id);
  return w ? direct(w.connectionId)?.label ?? '' : '';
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

function syncSelectedTask(nextRun: TeamRun | null, isRunChanged: boolean): void {
  if (isRunChanged) panelChoice.value=null;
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
  if (picker.value === '@automatic') {
    autoOverride.value = s;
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
  screen.value = 'new';
  editing.value = null;
  error.value = '';
  emit('update:selectedRunId', null);
}

function openListScreen(): void {
  screen.value = 'list';
  editing.value = null;
  emit('update:selectedRunId', null);
}

async function pickFolder(): Promise<void> {
  try {
    const { path } = await shiftApi.pickWorkspace();
    if (path) {
      workspace.value = path;
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  }
}

let selection = 0;

function applyRun(next: TeamRun): void {
  const isRunChanged = run.value?.id !== next.id;
  if (!isRunChanged && run.value && run.value.revision > next.revision) {
    return;
  }
  run.value = next;
  syncSelectedTask(next, isRunChanged);
}

async function openRun(id: string): Promise<void> {
  const version = ++selection;
  try {
    const next = await requestApi<TeamRun>('/api/teams/' + encodeURIComponent(id));
    if (version !== selection) {
      return;
    }
    const isRunChanged = run.value?.id !== next.id;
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
  if (!props.active) {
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
      const [list, detail] = await Promise.all([
        requestApi<TeamSummary[]>('/api/teams'),
        selected ? requestApi<TeamRun>('/api/teams/' + encodeURIComponent(selected)) : null,
      ]);
      summaries.value = list;
      emit('teams-loaded', list);
      if (detail && screen.value === 'run' && run.value?.id === selected) {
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
  await refresh();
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
      goal.value = props.initialGoal ?? '';
      workspace.value = props.initialWorkspace ?? null;
      mode.value = props.initialMode ?? 'ask';
      custom.value = false;
      autoOverride.value = null;
    }
  },
);

onDeactivated(() => closePicker());
onActivated(() => {
  if (props.selectedRunId && (screen.value !== 'run' || run.value?.id !== props.selectedRunId)) {
    void openRun(props.selectedRunId);
  } else {
    void refresh();
  }
});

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
    selection++;
    applyRun(next);
    screen.value = 'run';
    editing.value = null;
    requests.clear();
    emit('update:selectedRunId', next.id);
    void refresh();
    return true;
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
    return false;
  } finally {
    busy.value = false;
  }
}

async function create(): Promise<void> {
  if (!complete.value) {
    return;
  }
  const cleanGoal = goal.value.trim();
  if (!custom.value && !autoChoice.value?.model) {
    anchor.value = autoModelButton.value;
    picker.value = '@automatic';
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

  const data = !custom.value ? {
    goal: cleanGoal, automatic: true, selection: autoChoice.value, mode: mode.value, workspacePath: workspace.value,
  } : {
    goal: cleanGoal,
    planner: !useDirectSingle && planned.value ? planner.value : null,
    workers: workers.value,
    mode: mode.value,
    workspacePath: workspace.value,
    ...(tasksPayload ? { tasks: tasksPayload } : {}),
  };

  if (await mutate('/api/teams', { ...data, id: requestFor(data) })) {
    goal.value = '';
    custom.value = false;
    autoOverride.value = null;
    workers.value = [];
    planned.value = false;
    singleSplitOptIn.value = false;
    planner.value = null;
    manual.value = [];
    mode.value = 'ask';
    workspace.value = null;
    directTaskId.value = createUuid();
    for (const key of Object.keys(workerOptionsOpen)) {
      delete workerOptionsOpen[key];
    }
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

async function revealAttemptArtifact(attempt: TeamAttempt, artifact: TeamAttemptArtifact): Promise<void> {
  const key = `${attempt.sessionId}:${artifact.seq}`;
  if (revealingArtifactKey.value) {
    return;
  }
  revealingArtifactKey.value = key;
  try {
    const loc = await shiftApi.getArtifact(attempt.sessionId, artifact.seq);
    if (!loc?.path) {
      emit('toast', '未找到该产物的本地文件路径', 'fail');
      return;
    }
    if (!window.shiftDesktop?.revealInFolder) {
      emit('toast', '当前环境不支持调用系统资源管理器定位文件', 'fail');
      return;
    }
    const ok = await window.shiftDesktop.revealInFolder(loc.path);
    if (!ok) {
      emit(
        'toast',
        `无法在文件夹中显示：${loc.relativePath || loc.path}（文件可能已被移动或删除）`,
        'fail',
      );
      return;
    }
    if (loc.matchesReceipt === false) {
      emit(
        'toast',
        `已定位 ${loc.relativePath || getPathBasename(loc.path)}（内容在生成后已有更新）`,
        'neutral',
      );
    }
  } catch (e) {
    emit('toast', e instanceof Error ? e.message : '打开产物失败', 'fail');
  } finally {
    revealingArtifactKey.value = null;
  }
}
</script>

<template>
  <section class="team-workbench" aria-label="团队目标">
    <div class="tw-inner" :class="{ 'tw-inner--wide': screen === 'run' && !editing }">
      <div class="tw-heading">
        <div>
          <button
            v-if="screen === 'run'"
            type="button"
            class="tw-icon"
            aria-label="返回团队记录"
            @click="openListScreen"
          >
            <ArrowLeft :size="18" />
          </button>
          <h2>{{ screen === 'new' ? '新建目标' : screen === 'list' ? '团队目标' : '并行工作' }}</h2>
        </div>
        <button
          v-if="screen === 'new' && summaries.length"
          type="button"
          class="tw-link"
          @click="openListScreen"
        >
          <List :size="16" />团队记录 ({{ summaries.length }})
        </button>
        <button v-else-if="screen !== 'new'" type="button" class="tw-link" @click="beginNew">
          <Plus :size="16" />新建目标
        </button>
      </div>

      <p v-if="error" class="tw-error" role="alert">{{ error }}</p>

      <!-- ── 1. Compact First-Use Goal Editor ──────────────────────────── -->
      <form v-if="screen === 'new'" class="tw-editor" @submit.prevent="create">
        <details v-if="employees.length" class="my-employees"><summary>我的员工 · {{ employees.length }}</summary>
          <div v-for="e in employees" :key="e.id" class="staff-row"><EmployeePortrait :identity="e.id" />
            <template v-if="editingEmployee===e.id"><input v-model="employeeName" aria-label="员工名称" maxlength="100" @keydown.enter.prevent="changeEmployee(e,'rename')" />
              <button type="button" class="tw-link" :disabled="busy || !employeeName.trim()" @click="changeEmployee(e,'rename')">保存</button>
              <button type="button" class="tw-link" @click="editingEmployee=null">取消</button></template>
            <template v-else><span><b>{{ e.name }}</b><small>{{ e.skillName }} · {{ e.skillId ? '可派工' : '技能已停用或移除' }}</small></span>
              <button type="button" class="tw-link" :disabled="!e.skillId || workers.some(w=>w.employeeId===e.id)" @click="assignMember(e,$event)">{{ workers.some(w=>w.employeeId===e.id) ? '已加入' : '加入本次工作' }}</button>
              <button type="button" class="tw-link" @click="editingEmployee=e.id;employeeName=e.name">改名</button>
              <button type="button" class="tw-link" :disabled="busy" @click="changeEmployee(e,'remove')">移出团队</button></template>
          </div></details>
        <div class="tw-goal-box">
          <label class="tw-label" for="team-goal">目标</label>
          <textarea
            id="team-goal"
            v-model="goal"
            rows="3"
            maxlength="24000"
            class="tw-goal"
            placeholder=""
          />
        </div>

        <button type="button" class="tw-link" aria-controls="team-custom" :aria-expanded="custom" @click="custom = !custom">
          <SlidersHorizontal :size="15" />自定义分工
        </button>
        <div id="team-custom" v-if="custom" class="tw-custom">
        <section class="tw-block">
          <header>
            <h3>执行模型</h3>
            <button
              type="button"
              class="tw-link tw-add-worker"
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
        <div class="tw-actions">
          <button v-if="!custom" ref="autoModelButton" type="button" class="tw-link" @click="openPicker('@automatic', $event)">
            {{ autoChoice?.model || '选择模型' }} <ChevronDown :size="14" />
          </button>
          <button v-if="custom" type="button" class="tw-link tw-folder" @click="pickFolder">
            <FolderOpen :size="16" />{{ workspace || '选择文件夹' }}
          </button>
          <button
            v-if="custom && workspace"
            type="button"
            class="tw-icon"
            aria-label="移除文件夹"
            @click="
              workspace = null;
              mode = 'ask';
            "
          >
            <X :size="14" />
          </button>
          <select v-if="custom" v-model="mode" aria-label="工作方式">
            <option value="ask">交互执行</option>
            <option value="plan">只读</option>
            <option v-if="workspace" value="isolated">Git 隔离</option>
          </select>
          <button type="submit" class="tw-primary" :disabled="busy || !complete">
            {{ custom && !isSingleDirectMode && planned ? '生成分工' : '开始' }}
          </button>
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

      <!-- ── 2. Team Goals History List ────────────────────────────────── -->
      <div v-else-if="screen === 'list'" class="tw-history">
        <button v-for="r in summaries" :key="r.id" type="button" @click="openRun(r.id)">
          <span class="tw-history-goal">{{ r.goal }}</span>
          <small>{{ names[r.status] }} · {{ r.done }}/{{ r.total }}</small>
          <ArrowUpRight :size="16" />
        </button>
        <p v-if="!summaries.length" class="tw-note">暂无团队目标记录</p>
      </div>

      <!-- ── 3. Per-Run Interactive DAG + Task Detail View ─────────────── -->
      <div v-else-if="run" class="tw-run-view">
        <button v-if="run.parentSessionId" type="button" class="tw-link" @click="emit('session', run.parentSessionId)"><ArrowLeft :size="14" />返回主对话</button>
        <h3 class="tw-run-goal">{{ run.goal }}</h3>

        <div class="tw-progress" role="status">
          <span :data-status="run.status" class="tw-dot"></span>
          <span>{{ names[run.status] }}</span>
          <span v-if="run.tasks.length"> · {{ progress }}/{{ run.tasks.length }} 项完成</span>
          <span v-if="run.workspacePath" class="tw-run-ws mono" :title="run.workspacePath">
            · {{ getPathBasename(run.workspacePath) }}
          </span>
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
          <GitBranch :size="15" />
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
            @click="planAttempt && emit('session', planAttempt.sessionId)"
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
            <button type="button" :aria-pressed="panel==='team'" @click="panelChoice='team'">员工</button>
            <button type="button" :aria-pressed="panel==='results'" @click="panelChoice='results'">交付物</button>
          </nav>
          <template v-if="panel==='results'">
            <details v-if="run.execution?.total" class="execution-receipt"><summary>执行记录</summary>
              <p>同时处于执行状态的子代理最多 {{ run.execution.peak }} 个</p>
              <p v-if="run.execution.reported">已上报用量 · 输入 {{ run.execution.input?.toLocaleString() ?? '—' }} / 输出 {{ run.execution.output?.toLocaleString() ?? '—' }} token · {{ run.execution.reported }}/{{ run.execution.total }} 次执行有记录</p>
              <p v-if="run.execution.priced">服务方报告费用 · USD {{ run.execution.usd.toLocaleString(undefined,{maximumFractionDigits:6}) }} · {{ run.execution.priced }}/{{ run.execution.total }} 次执行有记录</p>
            </details>
            <p v-if="!latestOutputs.length" class="tw-note">员工交付后，结果会出现在这里。</p>
            <section v-for="out in latestOutputs.filter(o => o.final || o.attempt.artifacts?.length)" :key="out.task.id" class="team-delivery">
              <header><h4>{{ out.task.title || out.attempt.reportedModel || owner(out.task.workerId) || out.task.instruction }}</h4>
                <button v-if="run.workspacePath" type="button" class="tw-link" @click="emit('changes',out.attempt.sessionId)">工作区改动</button>
                <button type="button" class="tw-link" @click="emit('session',out.attempt.sessionId)">查看过程<ArrowUpRight :size="13" /></button></header>
              <ResultDocument v-if="out.final && out.attempt.result" :text="out.attempt.result" @preview="target=>emit('preview',target)" />
              <button v-for="f in out.attempt.artifacts" :key="f.seq" type="button" class="output-file" @click="showOutput(out.attempt.sessionId,f)"><FileText :size="16" /><span>{{ f.path }}</span><small>预览</small></button>
            </section>
          </template>
          <template v-else>
          <TeamRoster :run="run" :selected="selectedTask?.id" @select="id => selectedTaskId=id" />
          <details class="team-dependencies"><summary>依赖关系</summary>
          <TeamTaskGraph
            :run-id="run.id"
            :tasks="run.tasks"
            :workers="run.workers"
            :connections="connections"
            :attention="run.attention"
            :selected-task-id="selectedTask?.id ?? null"
            @select="(id) => (selectedTaskId = id)"
          /></details>

          <article
            v-if="selectedTask"
            class="tw-detail-card"
            :aria-label="`任务 ${selectedTaskIndex + 1} 详情`"
          >
            <header class="tw-detail-head">
              <div class="tw-detail-title-group">
                <span class="tw-job-state" :data-status="selectedTask.status">
                  <Check v-if="selectedTask.status === 'completed'" :size="15" />
                  <CircleAlert
                    v-else-if="['failed', 'interrupted', 'cancelled'].includes(selectedTask.status)"
                    :size="15"
                  />
                  <Clock3 v-else :size="15" />
                </span>
                <div class="tw-detail-title-wrap">
                  <div class="tw-detail-kicker">
                    <span class="mono">#{{ selectedTaskIndex + 1 }}</span>
                    <span>{{ status(selectedTask) }}</span>
                    <span>· {{ owner(selectedTask.workerId) }}</span>
                    <b v-if="workerModelFor(selectedTask.workerId)">
                      · {{ workerModelFor(selectedTask.workerId) }}
                    </b>
                    <span v-if="workerConnLabelFor(selectedTask.workerId)">
                      ({{ workerConnLabelFor(selectedTask.workerId) }})
                    </span>
                  </div>
                  <h4>{{ selectedTask.instruction }}</h4>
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
              role="status"
            >
              <ShieldAlert :size="15" aria-hidden="true" />
              <span>该任务正在等待操作审批</span>
              <button
                v-if="selectedTaskAttempt"
                type="button"
                class="tw-link"
                @click="emit('session', selectedTaskAttempt.sessionId)"
              >
                打开会话处理<ArrowUpRight :size="14" />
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
                    @click="emit('session', selectedTaskAttempt.sessionId)"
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

                <ResultDocument v-if="selectedTaskAttempt.result" :text="selectedTaskAttempt.result" @preview="target => emit('preview',target)" />

                <div
                  v-if="selectedTaskAttempt.artifacts && selectedTaskAttempt.artifacts.length > 0"
                  class="tw-artifacts"
                >
                  <div class="tw-artifacts-title">
                    产物 ({{ selectedTaskAttempt.artifacts.length }})
                  </div>
                  <div
                    v-for="art in selectedTaskAttempt.artifacts"
                    :key="`${selectedTaskAttempt.sessionId}-${art.seq}-${art.path}`"
                    class="tw-artifact-row"
                  >
                    <FileText :size="14" aria-hidden="true" />
                    <button type="button" class="tw-link tw-artifact-path" :title="art.path" @click="showOutput(selectedTaskAttempt.sessionId,art)"><b>{{ art.path }}</b> · 预览</button>
                    <span class="tw-artifact-meta mono">
                      {{ formatByteSize(art.bytes) }}
                      <template v-if="art.sha256"> · {{ art.sha256.slice(0, 8) }}</template>
                    </span>
                    <button
                      type="button"
                      class="tw-link"
                      :disabled="revealingArtifactKey === `${selectedTaskAttempt.sessionId}:${art.seq}`"
                      @click="revealAttemptArtifact(selectedTaskAttempt, art)"
                    >
                      {{
                        revealingArtifactKey === `${selectedTaskAttempt.sessionId}:${art.seq}`
                          ? '定位中…'
                          : '在文件夹中显示'
                      }}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </article>
          </template>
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
