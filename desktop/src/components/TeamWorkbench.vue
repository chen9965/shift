<script setup lang="ts">
import { computed, nextTick, onActivated, onDeactivated, onMounted, ref, watch } from 'vue';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  CircleAlert,
  Clock3,
  FolderOpen,
  GitBranch,
  List,
  Plus,
  RotateCcw,
  Square,
  Users,
  X,
} from '@lucide/vue';
import ModelPickerMenu from './ModelPickerMenu.vue';
import TeamAssignments from './TeamAssignments.vue';
import ProviderGlyph from './ProviderGlyph.vue';
import { requestApi, shiftApi } from '@/services/api';
import type {
  Connection,
  ConnectionCatalogState,
  ModelSelection,
  SessionMode,
  Skill,
} from '@/types/protocol';
import type { Assignment, TeamRun, TeamSummary, TeamTask, Worker } from '../../../src/shared/team';

const props = defineProps<{
  connections: Connection[];
  skills: Skill[];
  catalogs: Record<string, ConnectionCatalogState | undefined>;
  active: boolean;
  changed: number;
}>();
const emit = defineEmits<{
  catalog: [id: string, refresh?: boolean];
  settings: [];
  session: [id: string];
}>();
const names = {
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
const summaries = ref<TeamSummary[]>([]),
  run = ref<TeamRun | null>(null);
const goal = ref(''),
  planned = ref(false),
  planner = ref<ModelSelection | null>(null);
const workers = ref<Worker[]>([]),
  manual = ref<Assignment[]>([]),
  editing = ref<Assignment[] | null>(null);
const workspace = ref<string | null>(null),
  mode = ref<SessionMode>('ask');
const busy = ref(false),
  error = ref(''),
  retryWorker = ref<Record<string, string>>({});
const picker = ref(''),
  anchor = ref<HTMLElement | null>(null),
  editRevision = ref(0);
const activeChoice = computed(() =>
  picker.value === '@planner' ? planner.value : workers.value.find((w) => w.id === picker.value),
);
const complete = computed(
  () =>
    !!goal.value.trim() &&
    workers.value.length > 0 &&
    workers.value.every((w) => w.connectionId && w.model) &&
    (planned.value ? !!planner.value?.model : validTasks(manual.value)) &&
    (mode.value !== 'isolated' || !!workspace.value),
);
const progress = computed(() => run.value?.tasks.filter((t) => t.status === 'completed').length ?? 0);
const planAttempt = computed(() => run.value?.planning.at(-1));
const canEdit = computed(
  () =>
    run.value?.planner &&
    !run.value.tasks.some((t) => t.attempts.length) &&
    ['failed', 'review', 'paused', 'cancelled'].includes(run.value.status) &&
    run.value.planning.every((a) => a.status !== 'running'),
);
const direct = (id: string) => props.connections.find((c) => c.id === id);
function validTasks(items: Assignment[]) {
  return items.length > 0 && items.every((t) => t.workerId && t.instruction.trim());
}
function seatName(w: Pick<Worker, 'name'>, i: number) {
  return w.name || '执行席位 ' + (i + 1);
}
function owner(id: string) {
  const i = run.value?.workers.findIndex((w) => w.id === id) ?? -1;
  return i < 0 ? '' : seatName(run.value!.workers[i], i);
}
function status(t: TeamTask) {
  if (
    t.status === 'queued' &&
    t.dependsOn.some((id) => run.value?.tasks.find((p) => p.id === id)?.status !== 'completed')
  )
    return '等待前置任务';
  return names[t.status];
}
function addSeat() {
  workers.value.push({ id: crypto.randomUUID(), name: '', connectionId: '', model: '', skillId: null });
}
function removeSeat(id: string) {
  workers.value = workers.value.filter((w) => w.id !== id);
  for (const t of manual.value) if (t.workerId === id) t.workerId = '';
}
function openPicker(id: string, e: MouseEvent) {
  anchor.value = e.currentTarget as HTMLElement;
  picker.value = id;
}
function closePicker(focus = false) {
  picker.value = '';
  if (focus) void nextTick(() => anchor.value?.focus());
}
function choose(s: ModelSelection) {
  if (!s.model) return;
  if (picker.value === '@planner') planner.value = s;
  else {
    const w = workers.value.find((w) => w.id === picker.value);
    if (w) Object.assign(w, s);
  }
  closePicker(true);
}
function beginNew() {
  screen.value = 'new';
  editing.value = null;
  error.value = '';
}
async function pickFolder() {
  try {
    const { path } = await shiftApi.pickWorkspace();
    if (path) workspace.value = path;
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  }
}
let selection = 0;
function applyRun(next: TeamRun) {
  if (run.value?.id === next.id && run.value.revision > next.revision) return;
  run.value = next;
}
async function openRun(id: string) {
  const version = ++selection;
  try {
    const next = await requestApi<TeamRun>('/api/teams/' + id);
    if (version !== selection) return;
    run.value = next;
    screen.value = 'run';
    editing.value = null;
    error.value = '';
  } catch (e) {
    if (version === selection) error.value = e instanceof Error ? e.message : String(e);
  }
}
let refreshing = false,
  dirty = false;
async function refresh() {
  if (!props.active) return;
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
        selected ? requestApi<TeamRun>('/api/teams/' + selected) : null,
      ]);
      summaries.value = list;
      if (detail && screen.value === 'run' && run.value?.id === selected) applyRun(detail);
    } while (dirty && props.active);
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    refreshing = false;
  }
}
onMounted(async () => {
  await refresh();
  if (summaries.value.length && screen.value === 'new' && !goal.value && !workers.value.length)
    screen.value = 'list';
});
watch(
  () => [props.changed, props.active],
  () => void refresh(),
);
onDeactivated(() => closePicker());
onActivated(() => {
  if (run.value) void refresh();
});
const requests = new Map<string, string>();
function requestFor(payload: unknown) {
  const key = JSON.stringify(payload);
  let id = requests.get(key);
  if (!id) {
    id = crypto.randomUUID();
    requests.set(key, id);
  }
  return id;
}
async function mutate(url: string, body: object) {
  if (busy.value) return false;
  busy.value = true;
  error.value = '';
  try {
    const next = await requestApi<TeamRun>(url, { method: 'POST', body: JSON.stringify(body) });
    selection++;
    applyRun(next);
    screen.value = 'run';
    editing.value = null;
    requests.clear();
    void refresh();
    return true;
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
    return false;
  } finally {
    busy.value = false;
  }
}
async function create() {
  if (!complete.value) return;
  const data = {
    goal: goal.value.trim(),
    planner: planned.value ? planner.value : null,
    workers: workers.value,
    mode: mode.value,
    workspacePath: workspace.value,
    ...(planned.value ? {} : { tasks: manual.value }),
  };
  if (await mutate('/api/teams', { ...data, id: requestFor(data) })) {
    goal.value = '';
    workers.value = [];
    planned.value = false;
    planner.value = null;
    manual.value = [];
    mode.value = 'ask';
    workspace.value = null;
  }
}
function act(action: string, data: object = {}) {
  if (!run.value) return;
  const cmd = { action, ...data };
  return mutate('/api/teams/' + run.value.id, { ...cmd, requestId: requestFor([run.value.id, cmd]) });
}
function edit() {
  if (!run.value) return;
  editing.value = run.value.tasks.map(({ id, workerId, instruction, dependsOn }) => ({
    id,
    workerId,
    instruction,
    dependsOn: [...dependsOn],
  }));
  editRevision.value = run.value.revision;
}
function start() {
  if (!run.value) return;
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
</script>

<template>
  <section class="team-workbench" aria-label="团队任务">
    <div class="tw-inner">
      <div class="tw-heading">
        <div>
          <button
            v-if="screen === 'run'"
            class="tw-icon"
            aria-label="返回团队记录"
            @click="screen = 'list'"
          >
            <ArrowLeft :size="18" />
          </button>
          <h2>{{ screen === 'new' ? '组建团队' : screen === 'list' ? '团队记录' : '任务进度' }}</h2>
        </div>
        <button v-if="screen === 'new' && summaries.length" class="tw-link" @click="screen = 'list'">
          <List :size="16" />团队记录
        </button>
        <button v-else-if="screen !== 'new'" class="tw-link" @click="beginNew">
          <Plus :size="16" />新建团队
        </button>
      </div>

      <p v-if="error" class="tw-error" role="alert">{{ error }}</p>

      <form v-if="screen === 'new'" @submit.prevent="create">
        <label class="tw-label" for="team-goal">目标</label>
        <textarea id="team-goal" v-model="goal" rows="2" maxlength="24000" class="tw-goal" />
        <section class="tw-block">
          <header>
            <h3>分工方式</h3>
            <div class="tw-switch">
              <button type="button" :aria-pressed="!planned" @click="planned = false">手动分工</button
              ><button type="button" :aria-pressed="planned" @click="planned = true">模型规划</button>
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
              <ProviderGlyph v-if="planner" :kind="direct(planner.connectionId)?.kind || ''" />
              <span
                >{{ planner?.model || '选择模型'
                }}<small v-if="planner">{{ direct(planner.connectionId)?.label }}</small></span
              ><ChevronDown :size="14" />
            </button>
          </div>
        </section>

        <section class="tw-block">
          <header>
            <h3>执行席位</h3>
            <button type="button" class="tw-link" @click="addSeat"><Plus :size="15" />添加席位</button>
          </header>
          <div v-for="(w, i) in workers" :key="w.id" class="tw-worker">
            <div class="tw-row">
              <Users :size="16" /><input
                v-model="w.name"
                class="tw-name"
                :placeholder="'执行席位 ' + (i + 1)"
                :aria-label="'席位 ' + (i + 1) + ' 名称'"
                maxlength="100"
              />
              <button
                type="button"
                class="tw-choice"
                :aria-label="'选择席位 ' + (i + 1) + ' 模型'"
                @click="openPicker(w.id, $event)"
              >
                <ProviderGlyph v-if="w.model" :kind="direct(w.connectionId)?.kind || ''" /><span
                  >{{ w.model || '选择模型'
                  }}<small v-if="w.model">{{ direct(w.connectionId)?.label }}</small></span
                ><ChevronDown :size="14" />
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
            <label v-if="skills.length" class="tw-skill"
              >技能
              <select v-model="w.skillId" :aria-label="'席位 ' + (i + 1) + ' 技能'">
                <option :value="null">无</option>
                <option v-for="s in skills" :value="s.id" :key="s.id">{{ s.name }}</option>
              </select>
            </label>
          </div>
        </section>
        <TeamAssignments v-if="!planned" v-model="manual" :workers="workers" />
        <div class="tw-actions">
          <button type="button" class="tw-link tw-folder" @click="pickFolder">
            <FolderOpen :size="16" />{{ workspace || '选择文件夹' }}</button
          ><button
            v-if="workspace"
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
          <select v-model="mode" aria-label="工作方式">
            <option value="ask">交互执行</option>
            <option value="plan">只读</option>
            <option v-if="workspace" value="isolated">Git 隔离</option>
          </select>
          <button type="submit" class="tw-primary" :disabled="busy || !complete">
            {{ planned ? '生成分工' : '开始执行' }}
          </button>
        </div>
        <small v-if="workspace && workers.length > 1" class="tw-note">{{
          mode === 'ask'
            ? '同一目录中的写入任务依次执行。'
            : mode === 'isolated'
              ? '每项工作使用独立工作树，变更可在各自的会话里审阅和应用。'
              : '各席位可以同时读取工作目录。'
        }}</small>
      </form>

      <div v-else-if="screen === 'list'" class="tw-history">
        <button v-for="r in summaries" :key="r.id" type="button" @click="openRun(r.id)">
          <span>{{ r.goal }}</span
          ><small>{{ names[r.status] }} · {{ r.done }}/{{ r.total }}</small
          ><ArrowUpRight :size="16" />
        </button>
        <p v-if="!summaries.length" class="tw-note">暂无团队记录</p>
      </div>

      <div v-else-if="run">
        <h3 class="tw-run-goal">{{ run.goal }}</h3>
        <div class="tw-progress" role="status">
          <span :data-status="run.status" class="tw-dot"></span>{{ names[run.status]
          }}<span v-if="run.tasks.length"> · {{ progress }}/{{ run.tasks.length }} 项完成</span>
          <button
            v-if="['running', 'planning', 'paused'].includes(run.status)"
            class="tw-link"
            :disabled="busy"
            @click="act('stop')"
          >
            <Square :size="13" />停止团队
          </button>
        </div>
        <div v-if="run.planner" class="tw-plan-line">
          <GitBranch :size="16" /><span
            >总规划 · <b>{{ run.planner.model }}</b> ·
            {{ direct(run.planner.connectionId)?.label }}</span
          >
          <button
            v-if="planAttempt?.turnId"
            class="tw-icon"
            aria-label="打开规划会话"
            @click="emit('session', planAttempt.sessionId)"
          >
            <ArrowUpRight :size="15" />
          </button>
        </div>
        <p v-if="planAttempt?.error" class="tw-error">{{ planAttempt.error }}</p>
        <TeamAssignments v-if="editing" v-model="editing" :workers="run.workers" />
        <ol v-else class="tw-jobs">
          <li v-for="(t, i) in run.tasks" :key="t.id" :data-task-status="t.status">
            <span class="tw-job-state" :data-status="t.status"
              ><Check v-if="t.status === 'completed'" :size="16" /><CircleAlert
                v-else-if="['failed', 'interrupted', 'cancelled'].includes(t.status)"
                :size="16" /><Clock3 v-else :size="16"
            /></span>
            <div class="tw-job-body">
              <h4>{{ t.instruction }}</h4>
              <div class="tw-meta">
                {{ owner(t.workerId) }} ·
                <b>{{ run.workers.find((w) => w.id === t.workerId)?.model }}</b> · {{ status(t) }}
              </div>
              <small v-if="t.dependsOn.length" class="tw-note"
                >前置任务
                {{
                  t.dependsOn.map((id) => run!.tasks.findIndex((d) => d.id === id) + 1).join('、')
                }}</small
              >
              <details v-if="t.attempts.length" class="tw-receipts">
                <summary>
                  执行记录<span v-if="t.attempts.length > 1"> · {{ t.attempts.length }}</span>
                </summary>
                <div v-for="a in t.attempts" :key="a.sessionId" class="tw-receipt">
                  <div>
                    {{ direct(a.connectionId)?.label }} · <b>{{ a.model }}</b> · {{ names[a.status]
                    }}<span v-if="a.endedAt !== null">
                      · {{ ((a.endedAt - a.startedAt) / 1000).toFixed(1) }} 秒</span
                    >
                  </div>
                  <small v-if="a.usage" :title="a.usage.source"
                    >最近一次用量回报 · 输入 {{ a.usage.inputTokens ?? '—' }} / 输出
                    {{ a.usage.outputTokens ?? '—' }} token</small
                  >
                  <p v-if="a.error" class="tw-error">{{ a.error }}</p>
                  <pre v-if="a.result">{{ a.result }}</pre>
                  <button v-if="a.turnId" class="tw-link" @click="emit('session', a.sessionId)">
                    打开会话<ArrowUpRight :size="14" />
                  </button>
                </div>
              </details>
              <div v-if="['failed', 'interrupted', 'cancelled'].includes(t.status)" class="tw-retry">
                <select v-model="retryWorker[t.id]" :aria-label="'任务 ' + (i + 1) + ' 改派席位'">
                  <option :value="undefined">原执行席位</option>
                  <option v-for="(w, j) in run.workers" :key="w.id" :value="w.id">
                    {{ seatName(w, j) }} · {{ w.model }}
                  </option>
                </select>
                <button
                  class="tw-link"
                  :disabled="busy"
                  @click="act('retry', { taskId: t.id, workerId: retryWorker[t.id] })"
                >
                  <RotateCcw :size="14" />重试
                </button>
              </div>
            </div>
            <button
              v-if="run.status === 'running' && ['running', 'queued'].includes(t.status)"
              class="tw-icon"
              :aria-label="'停止任务 ' + (i + 1)"
              :disabled="busy"
              @click="act('stop', { taskId: t.id })"
            >
              <Square :size="13" />
            </button>
          </li>
        </ol>
        <div class="tw-actions" v-if="canEdit">
          <button v-if="!editing" class="tw-link" :disabled="busy" @click="edit">编辑分工</button
          ><button v-else class="tw-link" @click="editing = null">取消编辑</button>
          <button class="tw-link" :disabled="busy" @click="act('replan')">
            <RotateCcw :size="14" />重新规划
          </button>
          <button
            v-if="editing || run.status === 'review'"
            class="tw-primary"
            :disabled="busy || !validTasks(editing ?? run.tasks)"
            @click="start"
          >
            确认并执行
          </button>
        </div>
        <button
          v-if="run.status === 'paused' && run.tasks.some((t) => t.status === 'queued')"
          class="tw-primary"
          :disabled="busy"
          @click="act('resume')"
        >
          继续调度
        </button>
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
