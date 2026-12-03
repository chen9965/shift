<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Search } from '@lucide/vue';
import type { TeamRun, TeamTask, TeamAttempt } from '@/types/protocol';
import type { PreviewTarget } from '@/utils/preview';
import ResultDocument from './ResultDocument.vue';
import EmployeePortrait from './EmployeePortrait.vue';

const props = defineProps<{ run: TeamRun; members: boolean; currentSession?: string | null }>();
const emit = defineEmits<{
  session: [id: string];
  task: [id: string];
  preview: [target: PreviewTarget];
}>();
const query = ref(''),
  expanded = ref<string | null>(null);
watch(
  () => [props.run.id, props.members],
  () => {
    query.value = '';
    expanded.value = null;
  },
);
const states = {
  running: '执行中',
  completed: '已完成',
  queued: '等待执行',
  failed: '失败',
  interrupted: '已中断',
  cancelled: '已停止',
};
const people = computed(() =>
  props.run.workers.map((worker) => {
    const tasks = props.run.tasks.filter((t) => t.workerId === worker.id);
    const task =
      tasks.find((t) => t.status === 'running') ?? tasks.findLast((t) => t.attempts.length) ?? tasks[0];
    const attempt = task?.attempts.at(-1);
    return {
      worker,
      task,
      attempt,
      label: worker.name || task?.title || worker.model,
      model: attempt?.reportedModel || worker.model,
    };
  }),
);
const matches = (...words: (string | undefined)[]) =>
  words.some((word) => word?.toLocaleLowerCase().includes(query.value.trim().toLocaleLowerCase()));
const shownPeople = computed(() =>
  people.value.filter((p) => matches(p.label, p.model, ...(p.task ? [p.task.instruction] : []))),
);
interface Post {
  key: string;
  at: number;
  author: string;
  to: string;
  body: string;
  task: TeamTask;
  attempt: TeamAttempt;
  report: boolean;
  employee?: string;
}
const posts = computed(() => {
  const list: Post[] = [];
  for (const task of props.run.tasks) {
    const person = people.value.find((p) => p.worker.id === task.workerId);
    const worker = person?.worker.name || task.title || person?.model || task.id;
    for (const attempt of task.attempts) {
      list.push({
        key: attempt.sessionId + '-start',
        at: attempt.startedAt,
        author: props.run.planner ? '规划模型' : '任务分配',
        to: worker,
        body: task.instruction,
        task,
        attempt,
        report: false,
      });
      if (attempt.endedAt)
        list.push({
          key: attempt.sessionId + '-end',
          at: attempt.endedAt,
          author: worker,
          to: '',
          body: attempt.error || attempt.result || states[attempt.status],
          task,
          attempt,
          report: true,
          employee: person?.worker.employeeId,
        });
    }
  }
  return list
    .sort((a, b) => a.at - b.at || Number(a.report) - Number(b.report))
    .map((p, i) => ({ ...p, index: i + 1 }))
    .filter((p) => matches(p.author, p.to, p.body));
});
function time(at: number) {
  return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(at);
}
</script>
<template>
  <div class="board-stream">
    <label class="board-search"
      ><Search :size="15" aria-hidden="true" /><input
        v-model="query"
        type="search"
        :aria-label="members ? '搜索成员' : '搜索看板'"
        :placeholder="members ? '搜索成员' : '搜索看板'"
    /></label>
    <template v-if="members">
      <button
        v-if="run.planner && matches('规划模型', run.planner.model)"
        type="button"
        class="board-member"
        :disabled="!run.planning.at(-1)?.turnId"
        @click="emit('session', run.planning.at(-1)!.sessionId)"
      >
        <span class="board-avatar" aria-hidden="true">规</span
        ><span
          ><b>规划模型</b><small>{{ run.planner.model }}</small></span
        >
      </button>
      <button
        v-for="p in shownPeople"
        :key="p.worker.id"
        type="button"
        class="board-member"
        :aria-current="currentSession === p.attempt?.sessionId"
        :disabled="!p.task && !p.attempt"
        @click="
          p.attempt?.turnId ? emit('session', p.attempt.sessionId) : p.task && emit('task', p.task.id)
        "
      >
        <EmployeePortrait
          v-if="p.worker.employeeId"
          :identity="p.worker.employeeId"
          :active="p.task?.status === 'running'"
        />
        <span v-else class="board-avatar" aria-hidden="true">{{ p.label.slice(0, 1) }}</span
        ><span
          ><b>{{ p.label }}</b
          ><small>{{ p.model }}</small></span
        >
        <small v-if="p.task" class="member-status">{{ states[p.task.status] }}</small>
      </button>
      <p
        v-if="query && !shownPeople.length && !(run.planner && matches('规划模型', run.planner.model))"
        class="tw-note"
      >
        没有匹配的成员
      </p>
    </template>
    <template v-else>
      <article v-for="p in posts" :key="p.key" class="board-post">
        <EmployeePortrait v-if="p.employee" :identity="p.employee" /><span
          v-else
          class="board-avatar"
          aria-hidden="true"
          >{{ p.author.slice(0, 1) }}</span
        >
        <div class="board-post-main">
          <button
            type="button"
            class="post-toggle"
            :aria-expanded="expanded === p.key"
            @click="expanded = expanded === p.key ? null : p.key"
          >
            <span class="post-meta"
              ><b>{{ p.author }}</b
              ><span v-if="p.to">→ {{ p.to }}</span
              ><time :datetime="new Date(p.at).toISOString()"
                >#{{ p.index }} · {{ time(p.at) }}</time
              ></span
            >
            <span v-if="expanded !== p.key" class="post-snippet">{{ p.body }}</span>
          </button>
          <template v-if="expanded === p.key"
            ><ResultDocument
              :text="p.body"
              :session-id="p.report ? p.attempt.sessionId : undefined"
              :turn-id="p.report ? p.attempt.turnId : null"
              @preview="(t) => emit('preview', t)"
            />
            <button type="button" class="tw-link" @click="emit('task', p.task.id)">
              任务详情
            </button></template
          >
        </div>
      </article>
      <p v-if="!posts.length" class="tw-note">{{ query ? '没有匹配的记录' : '等待任务分配' }}</p>
    </template>
  </div>
</template>
<style scoped>
.board-search {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--muted);
  background: var(--bg-subtle);
  border-radius: 8px;
  padding: 0 10px;
  margin: 12px 0;
}
.board-search input {
  height: 32px;
  width: 100%;
  background: transparent;
  border: 0;
  color: var(--ink);
  font: inherit;
  outline-offset: 2px;
}
.board-post,
.board-member {
  display: flex;
  align-items: start;
  gap: 10px;
  padding: 12px 0;
  min-width: 0;
}
.board-member,
.post-toggle {
  width: 100%;
  text-align: left;
  font: inherit;
  color: inherit;
  background: none;
  border: 0;
  cursor: pointer;
}
.board-member {
  align-items: center;
  padding-inline: 4px;
  border-radius: 8px;
}
.board-member:hover,
.board-member[aria-current='true'] {
  background: var(--bg-subtle);
}
.board-member small {
  display: block;
  color: var(--muted);
  font-size: 12px;
}
.member-status {
  margin-left: auto;
}
.board-avatar {
  display: grid;
  place-items: center;
  flex: 0 0 26px;
  height: 26px;
  border-radius: 7px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 12px;
}
.board-post-main {
  min-width: 0;
  flex: 1;
}
.post-toggle {
  padding: 0;
}
.post-meta {
  display: flex;
  align-items: baseline;
  gap: 6px;
  flex-wrap: wrap;
}
.post-meta span,
.post-meta time {
  color: var(--muted);
  font-size: 12px;
}
.post-meta time {
  margin-left: auto;
  font-variant-numeric: tabular-nums;
}
.post-snippet {
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
  margin-top: 4px;
  line-height: 1.6;
  white-space: pre-line;
  overflow-wrap: anywhere;
  color: var(--muted);
}
.board-stream :deep(.employee-portrait) {
  width: 26px;
  height: 28px;
}
</style>
