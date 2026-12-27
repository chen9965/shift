<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { ArrowUpRight, FileText, Square } from '@lucide/vue';
import AgentPortrait from './AgentPortrait.vue';
import InlineArtifact from './InlineArtifact.vue';
import ExecutionReceipt from './ExecutionReceipt.vue';
import { isVisualFile } from '@/utils/preview';
import { requestApi } from '@/services/api';
import type { TeamRun } from '@/types/protocol';
import type { ReviewState } from '@/utils/teamReports';
import type { PreviewTarget } from '@/utils/preview';
import { createUuid, getTeamStatusMeta } from '@/utils/format';
import { getPresetBadge, useI18n } from '@/i18n';
const { t } = useI18n();
const props = defineProps<{ id: string; parentSessionId: string | null; revision: number; reported?:boolean }>();
const emit = defineEmits<{
  open: [id: string]; session: [id: string]; preview: [target: PreviewTarget];
  delivery: [id: string, snapshot: ReviewState];
}>();
const run = ref<TeamRun | null>(null);
const error = ref('');
const stopError = ref('');
const stopping = ref(false);
const canStop = computed(() => !!props.parentSessionId && run.value?.parentSessionId === props.parentSessionId &&
  run.value.id === props.id && ['running','planning','paused'].includes(run.value.status));
const active = computed(() => run.value?.status === 'running' || run.value?.status === 'planning');
let timer: ReturnType<typeof setTimeout> | undefined;
let controller: AbortController;
let fetching = false, pending = false;
let stopRequestId = '';

function accept(value: TeamRun, publishReview = true) {
  if (value.id !== props.id || value.parentSessionId !== props.parentSessionId ||
      (run.value && value.revision < run.value.revision)) return;
  run.value = value;
  error.value = '';
  if (!canStop.value) { stopError.value = ''; stopRequestId = ''; }
  if (publishReview) emit('delivery', value.id, {state:'ready', phase:value.status, review:value.arenaReview});
}

async function refresh() {
  const {signal} = controller;
  if (signal.aborted || !props.parentSessionId) return;
  if (fetching) { pending=true; return; }
  fetching = true;
  const revision = props.revision;
  emit('delivery', props.id, {state:'checking'});
  try {
    const value = await requestApi<TeamRun>('/api/teams/' + encodeURIComponent(props.id), {signal});
    // Keep displaying progress during a long stream. Publish current checkout
    // state only when no newer update arrived during this read.
    if (!signal.aborted) accept(value, revision === props.revision);
  } catch (e) {
    if (!signal.aborted && revision === props.revision) {
      error.value=e instanceof Error ? e.message : String(e);
      emit('delivery', props.id, {state:'unavailable'});
    }
  } finally {
    if (!signal.aborted) {
      fetching=false;
      if (pending) {pending=false; queueRefresh();}
    }
  }
}
function queueRefresh() {
  if (timer === undefined) timer=setTimeout(() => { timer=undefined; void refresh(); },110);
}
async function stopTeam() {
  if (!canStop.value || stopping.value) return;
  const {signal} = controller;
  stopping.value = true;
  stopError.value = '';
  stopRequestId ||= createUuid();
  try {
    const value = await requestApi<TeamRun>('/api/teams/' + encodeURIComponent(props.id), {
      method:'POST', signal, body:JSON.stringify({action:'stop', requestId:stopRequestId}),
    });
    if (!signal.aborted) accept(value);
  } catch (e) {
    if (!signal.aborted && canStop.value) stopError.value=e instanceof Error ? e.message : String(e);
  } finally {
    if (!signal.aborted) { stopping.value=false; queueRefresh(); }
  }
}
watch([() => props.id, () => props.parentSessionId], () => {
  controller?.abort();
  controller = new AbortController();
  clearTimeout(timer);
  timer=undefined;
  fetching=pending=stopping.value=false;
  stopRequestId=error.value=stopError.value='';
  run.value=null;
  void refresh();
}, {immediate:true});
watch(() => props.revision, () => {
  emit('delivery', props.id, {state:'checking'});
  queueRefresh();
});
onBeforeUnmount(() => { clearTimeout(timer); controller.abort(); });
const statusText = computed(() => ({
  queued: t('等待执行', 'Queued'),
  running: t('执行中', 'Running'),
  completed: t('已交付', 'Done'),
  cancelled: t('已停止', 'Stopped'),
  failed: t('失败', 'Failed'),
  interrupted: t('中断', 'Interrupted'),
}));
const presetBadge = computed(() => getPresetBadge(run.value?.preset));
const children = computed(() => {
  const group=run.value;
  if (!group) return [];
  const roster=new Map(group.workers.map((worker,i)=>[worker.id,{worker,slot:i+1}]));
  return group.tasks.map(task=>({task,seat:roster.get(task.workerId),attempt:task.attempts.at(-1),approval:group.attention?.[task.id]?.approval}));
});
const delivered = computed(() => children.value.filter(c=>c.task.status==='completed').length);
const running = computed(() => children.value.filter(c=>c.task.status==='running' && !c.approval).length);
const waiting = computed(() => children.value.filter(c=>c.approval).length);
const files = computed(() => (run.value?.tasks ?? []).flatMap(t => {
  const a=t.attempts.at(-1);
  return (a?.artifacts ?? []).map(f => ({sessionId:a!.sessionId,seq:f.seq,path:f.path}));
}));
</script>
<template>
  <section class="team-thread" :aria-label="t('并行工作', 'Parallel work')">
    <header>
      <button type="button" class="thread-heading" @click="emit('open',id)">
        <b>{{ run?.directReason ? t('主模型已回答','Answered by main model') : reported && !canStop ? t('分工与交付','Assignments and results') : run ? getTeamStatusMeta(run.status).label : t('正在连接团队', 'Connecting team') }}</b>
        <span v-if="presetBadge" class="thread-preset">{{ presetBadge.short }}</span>
        <small v-if="children.length && (active || !reported || run?.status==='completed')">{{ delivered }}/{{ children.length }} {{ t('项已交付', 'delivered') }}</small>
        <small v-if="active && running">{{ running }} {{ t('项执行中','running') }}</small>
        <small v-if="active && waiting" class="thread-wait">{{ waiting }} {{ t('项待批准','awaiting approval') }}</small>
        <ArrowUpRight :size="14" :aria-label="run?.directReason ? t('查看回答详情','View answer details') : t('查看分工详情', 'View run details')"/>
      </button>
      <button v-if="canStop" type="button" class="child-link thread-stop" :disabled="stopping" @click="stopTeam">
        <Square :size="12" />{{ stopping ? t('正在停止','Stopping') : t('停止团队','Stop team') }}
      </button>
    </header>
    <progress v-if="active && children.length" :max="children.length" :value="delivered" :aria-label="t('已交付任务','Delivered tasks')" />
    <ExecutionReceipt v-if="run" :run="run" />
    <p v-if="run?.singleTaskReason" class="thread-reason">{{ run.singleTaskReason }}</p>
    <p v-if="stopError || error" role="alert">{{ stopError || error }}</p>
    <button v-if="run?.planning.at(-1)?.turnId && run.status==='planning'" class="child-link" @click="emit('session',run.planning.at(-1)!.sessionId)"><AgentPortrait :slot="0" :size="26" state="working"/>{{ t('规划模型正在分工', 'Planner splitting work') }}<ArrowUpRight :size="13"/></button>
    <div v-if="children.length" class="child-sessions">
      <button v-for="c in children" :key="c.task.id" type="button" class="child-link" :disabled="!c.attempt?.turnId" @click="c.attempt && emit('session',c.attempt.sessionId)">
        <AgentPortrait v-if="c.seat" :slot="c.seat.slot" :employee-id="c.seat.worker.employeeId || c.seat.worker.avatarSeed" :size="26" :state="c.approval ? 'waiting' : c.task.status==='running' ? 'working' : 'settled'"/>
        <span>{{ c.task.title || c.seat?.worker.name || c.task.instruction }}</span><small>{{c.approval ? t('等待批准', 'Needs approval') : statusText[c.task.status]}}</small>
      </button>
    </div>
    <div v-if="reported && run?.automatic && !run.preset && children.length && !run.hasSynthesis && run.status!=='completed'" class="thread-outputs">
      <template v-for="c in children" :key="c.task.id">
        <details v-if="c.task.status==='completed' && c.attempt?.result" :open="children.length <= 3 && c.attempt.result.length < 500">
          <summary>{{ c.task.title || c.seat?.worker.name || c.task.instruction }}</summary>
          <p>{{ c.attempt.result }}</p>
        </details>
      </template>
    </div>
    <template v-if="!reported && files.length && run && ['completed','failed','cancelled'].includes(run.status)">
      <template v-for="f in files" :key="f.sessionId+':'+f.seq">
        <InlineArtifact v-if="isVisualFile(f.path)" :target="f" @expand="t=>emit('preview',t)"/>
        <button v-else class="child-link" @click="emit('preview',f)"><FileText :size="14"/>{{f.path}}</button>
      </template>
    </template>
  </section>
</template>
<style scoped>
.thread-outputs { margin: 6px 0; font-size: 13px; }
.thread-outputs summary { cursor: pointer; color: var(--muted); padding: 4px 0; }
.thread-outputs p { white-space: pre-wrap; overflow-wrap: anywhere; margin: 3px 0 9px; }
.team-thread {align-self:stretch;border-inline-start:2px solid var(--line);padding:3px 0 3px 14px;margin:8px 0 16px}
.team-thread header {display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px}
.thread-heading {flex-wrap:wrap;min-width:0}
.team-thread .thread-stop {color:var(--muted);margin-inline-start:auto;min-height:26px}
.team-thread .thread-stop:not(:disabled):hover,.team-thread [role=alert] {color:var(--fail)}
.thread-heading small.thread-wait {color:var(--wait)}
.team-thread progress {display:block;width:100%;height:3px;accent-color:var(--run);margin:4px 0 7px}
.thread-heading,.thread-files button {font:inherit;cursor:pointer;background:none;border:0;color:var(--ink);display:inline-flex;align-items:center;gap:8px;padding:5px 3px}
.thread-reason {color:var(--muted);font-size:12px;margin:4px 0 8px}
.thread-heading b {font-size:14px;font-weight:550}.thread-heading span,.thread-heading svg {font-size:12px;color:var(--muted)}
.thread-preset {padding:1px 7px;border-radius:999px;font-size:11px;font-weight:600;background:rgba(56,189,248,0.14);color:#38bdf8!important;border:1px solid rgba(56,189,248,0.3)}
.thread-files {display:flex;flex-wrap:wrap;gap:6px}.thread-files button {border:1px solid var(--line);border-radius:7px;padding:5px 9px;font-size:12px;overflow-wrap:anywhere}
.child-sessions{display:flex;flex-wrap:wrap;gap:3px 10px}.child-link{display:inline-flex;align-items:center;gap:5px;max-width:100%;min-width:0;padding:3px 5px;background:none;border:0;border-radius:6px;color:var(--ink);font:inherit;font-size:12px;text-align:start;cursor:pointer}.child-link:not(:disabled):hover{background:var(--surface-hover)}.child-link:disabled{cursor:default}.child-link span:not(.agent-portrait){overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.child-link small,.thread-heading small{color:var(--muted);flex:none}
</style>
