<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { ArrowUpRight, FileText } from '@lucide/vue';
import TeamRoster from './TeamRoster.vue';
import { requestApi } from '@/services/api';
import type { TeamRun } from '@/types/protocol';
import type { PreviewTarget } from '@/utils/preview';
import { getTeamStatusMeta } from '@/utils/format';
const props = defineProps<{ id: string; revision: number }>();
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
const files = computed(() => (run.value?.tasks ?? []).flatMap(t => {
  const a=t.attempts.at(-1);
  return (a?.artifacts ?? []).map(f => ({sessionId:a!.sessionId,seq:f.seq,path:f.path}));
}));
function selectChild(id: string) {
  const a=run.value?.tasks.find(t => t.id === id)?.attempts.at(-1);
  if (a?.turnId) emit('session',a.sessionId);
  else emit('open',props.id);
}
</script>
<template>
  <section class="team-thread" aria-label="并行工作">
    <button type="button" class="thread-heading" @click="emit('open',id)"><b>{{ run?.tasks.length === 1 ? '子代理' : '并行工作' }}</b><span>{{ run ? getTeamStatusMeta(run.status).label : '查看分工' }}</span><ArrowUpRight :size="14" /></button>
    <p v-if="run?.singleTaskReason" class="thread-reason">{{ run.singleTaskReason }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <TeamRoster v-if="run?.tasks.length" :run="run" @select="selectChild" />
    <div v-if="files.length" class="thread-files"><button v-for="f in files" :key="f.sessionId+':'+f.seq" type="button" @click="emit('preview',f)"><FileText :size="14" />{{ f.path }}</button></div>
  </section>
</template>
<style scoped>
.team-thread {align-self:stretch;border-inline-start:2px solid var(--line);padding:3px 0 3px 14px;margin:8px 0 16px}
.thread-heading,.thread-files button {font:inherit;cursor:pointer;background:none;border:0;color:var(--ink);display:inline-flex;align-items:center;gap:8px;padding:5px 3px}
.thread-reason {color:var(--muted);font-size:12px;margin:4px 0 8px}
.thread-heading b {font-size:14px;font-weight:550}.thread-heading span,.thread-heading svg {font-size:12px;color:var(--muted)}
.thread-files {display:flex;flex-wrap:wrap;gap:6px}.thread-files button {border:1px solid var(--line);border-radius:7px;padding:5px 9px;font-size:12px;overflow-wrap:anywhere}
</style>
