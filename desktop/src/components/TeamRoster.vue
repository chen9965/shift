<script setup lang="ts">
import { computed } from 'vue';
import AgentPortrait from './AgentPortrait.vue';
import type { TeamRun, TeamTask } from '@/types/protocol';
const props = defineProps<{ run: TeamRun; selected?: string | null }>();
const emit = defineEmits<{ select: [id: string] }>();
const team = computed(() => new Map(props.run.workers.map((worker, i) => [worker.id, { ...worker, slot:i+1 }])));
const states = { queued: '等待执行', running: '执行中', failed: '执行失败', interrupted: '已中断', cancelled: '已停止', completed: '已交付' };
function activity(task: TeamTask) {
  const info = props.run.attention?.[task.id];
  if (info?.approval) return '等待你批准';
  if (info?.tool) return info.tool;
  if (task.status === 'queued' && task.dependsOn.some(id => props.run.tasks.find(t => t.id === id)?.status !== 'completed'))
    return props.run.status === 'failed' ? '前置任务未交付' : '等待前置交付';
  return states[task.status];
}
</script>

<template>
  <div class="team-roster" aria-label="参与工作的子代理">
    <button v-for="t in run.tasks" :key="t.id" type="button" :aria-pressed="selected === t.id" :title="t.instruction" @click="emit('select', t.id)">
      <AgentPortrait v-if="team.has(t.workerId)" :slot="team.get(t.workerId)!.slot" :employee-id="team.get(t.workerId)?.employeeId" :size="40"
        :state="run.attention?.[t.id]?.approval ? 'waiting' : t.status === 'running' ? 'working' : t.status === 'queued' ? 'idle' : 'settled'" />
      <span class="member-body"><strong>{{ team.get(t.workerId)?.employeeId ? team.get(t.workerId)?.name : (t.attempts.at(-1)?.reportedModel || team.get(t.workerId)?.model) }}</strong>
        <span class="assignment">{{ t.title || t.instruction }}</span>
        <small><i :data-live="t.status === 'running' && !run.attention?.[t.id]?.approval" />{{ activity(t) }}</small></span>
    </button>
  </div>
</template>

<style scoped>
.team-roster {display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 14px}
.team-roster button {font:inherit;text-align:start;display:flex;align-items:center;gap:9px;min-height:56px;max-width:230px;min-width:132px;color:var(--ink);border:1px solid transparent;border-radius:13px;background:transparent;padding:4px 10px 4px 4px;cursor:pointer;transition:background 140ms ease,border-color 140ms ease}
.team-roster button:hover,.team-roster button:focus-visible {background:var(--bg-subtle)}
.team-roster button[aria-pressed=true] {background:var(--accent-soft);border-color:var(--line)}
.member-body {min-width:0;display:grid;gap:3px}
strong,small {overflow:hidden;text-overflow:ellipsis;white-space:nowrap} strong {font-size:13px;font-weight:550} small {font-size:11px;color:var(--muted);display:flex;align-items:center;gap:4px}
i[data-live=true] {width:5px;height:5px;flex-shrink:0;border-radius:50%;background:var(--accent)}
@media(prefers-reduced-motion:reduce){.team-roster button{transition:none}}
</style>
