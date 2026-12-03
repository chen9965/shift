<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { ArrowUpRight, FileText } from '@lucide/vue';
import AgentPortrait from './AgentPortrait.vue';
import InlineArtifact from './InlineArtifact.vue';
import { isVisualFile } from '@/utils/preview';
import { requestApi } from '@/services/api';
import type { TeamRun } from '@/types/protocol';
import type { PreviewTarget } from '@/utils/preview';
import { getTeamStatusMeta } from '@/utils/format';
const props = defineProps<{ id: string; revision: number; reported?:boolean }>();
const emit = defineEmits<{ open: [id: string]; session: [id: string]; preview: [target: PreviewTarget] }>();
const run = ref<TeamRun | null>(null);
const error = ref('');
let timer: ReturnType<typeof setTimeout> | undefined;
let controller: AbortController | null = null;
let fetching = false, pending = false, disposed = false;
async function refresh() {
  if (disposed) return;
  if (fetching) { pending=true; return; }
  const id = props.id;
  controller = new AbortController();
  fetching = true;
  try {
    const value = await requestApi<TeamRun>('/api/teams/' + encodeURIComponent(id), {signal:controller.signal});
    if (!disposed && value.id === props.id) { run.value=value; error.value=''; }
  } catch (e) {
    if (!controller.signal.aborted && !disposed) error.value=e instanceof Error ? e.message : String(e);
  } finally {
    fetching=false;
    if (pending && !disposed) {pending=false; queueRefresh();}
  }
}
function queueRefresh() {
  clearTimeout(timer);
  timer=setTimeout(refresh,110);
}
watch(() => props.id, () => { run.value=null; void refresh(); }, {immediate:true});
watch(() => props.revision, queueRefresh);
onBeforeUnmount(() => { disposed=true; clearTimeout(timer); controller?.abort(); });
const statusText = {queued:'等待执行',running:'执行中',completed:'已交付',cancelled:'已停止',failed:'失败',interrupted:'中断'};
const children = computed(() => {
  const group=run.value;
  if (!group) return [];
  const roster=new Map(group.workers.map((worker,i)=>[worker.id,{worker,slot:i+1}]));
  return group.tasks.map(task=>({task,seat:roster.get(task.workerId),attempt:task.attempts.at(-1),approval:group.attention?.[task.id]?.approval}));
});
const files = computed(() => (run.value?.tasks ?? []).flatMap(t => {
  const a=t.attempts.at(-1);
  return (a?.artifacts ?? []).map(f => ({sessionId:a!.sessionId,seq:f.seq,path:f.path}));
}));
</script>
<template>
  <section class="team-thread" aria-label="并行工作">
    <header><button type="button" class="thread-heading" @click="emit('open',id)"><b>{{ run ? getTeamStatusMeta(run.status).label : '正在连接团队' }}</b><small v-if="children.length">{{children.filter(c=>c.task.status==='completed').length}}/{{children.length}} 项已交付</small><ArrowUpRight :size="14" aria-label="打开看板"/></button></header>
    <p v-if="run?.singleTaskReason" class="thread-reason">{{ run.singleTaskReason }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <button v-if="run?.planning.at(-1)?.turnId && run.status==='planning'" class="child-link" @click="emit('session',run.planning.at(-1)!.sessionId)"><AgentPortrait :slot="0" :size="26" state="working"/>规划模型正在分工<ArrowUpRight :size="13"/></button>
    <div v-if="children.length" class="child-sessions">
      <button v-for="c in children" :key="c.task.id" type="button" class="child-link" :disabled="!c.attempt?.turnId" @click="c.attempt && emit('session',c.attempt.sessionId)">
        <AgentPortrait v-if="c.seat" :slot="c.seat.slot" :employee-id="c.seat.worker.employeeId" :size="26" :state="c.approval ? 'waiting' : c.task.status==='running' ? 'working' : 'settled'"/>
        <span>{{ c.task.title || c.seat?.worker.name || c.task.instruction }}</span><small>{{c.approval ? '等待批准' : statusText[c.task.status]}}</small>
      </button>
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
.team-thread {align-self:stretch;border-inline-start:2px solid var(--line);padding:3px 0 3px 14px;margin:8px 0 16px}
.thread-heading,.thread-files button {font:inherit;cursor:pointer;background:none;border:0;color:var(--ink);display:inline-flex;align-items:center;gap:8px;padding:5px 3px}
.thread-reason {color:var(--muted);font-size:12px;margin:4px 0 8px}
.thread-heading b {font-size:14px;font-weight:550}.thread-heading span,.thread-heading svg {font-size:12px;color:var(--muted)}
.thread-files {display:flex;flex-wrap:wrap;gap:6px}.thread-files button {border:1px solid var(--line);border-radius:7px;padding:5px 9px;font-size:12px;overflow-wrap:anywhere}
.child-sessions{display:flex;flex-wrap:wrap;gap:3px 10px}.child-link{display:inline-flex;align-items:center;gap:5px;max-width:100%;min-width:0;padding:3px 5px;background:none;border:0;border-radius:6px;color:var(--ink);font:inherit;font-size:12px;text-align:start;cursor:pointer}.child-link:not(:disabled):hover{background:var(--surface-hover)}.child-link:disabled{cursor:default}.child-link span:not(.agent-portrait){overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.child-link small,.thread-heading small{color:var(--muted);flex:none}
</style>
