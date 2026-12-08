<script setup lang="ts">
import { Plus, X } from '@lucide/vue';
import type { Assignment } from '../../../src/shared/team';
const tasks = defineModel<Assignment[]>({ required: true });
const props = defineProps<{ workers: { id: string; name: string }[] }>();
function add() {
  tasks.value.push({
    id: crypto.randomUUID(),
    instruction: '',
    workerId: props.workers.length === 1 ? props.workers[0].id : '',
    dependsOn: [],
  });
}
function remove(id: string) {
  tasks.value = tasks.value
    .filter((t) => t.id !== id)
    .map((t) => ({ ...t, dependsOn: t.dependsOn.filter((d) => d !== id) }));
}
function dependsOn(task: Assignment, id: string, seen = new Set<string>()): boolean {
  if (seen.has(task.id)) return false;
  seen.add(task.id);
  return task.dependsOn.some(
    (d) => d === id || tasks.value.some((t) => t.id === d && dependsOn(t, id, seen)),
  );
}
</script>
<template>
  <section class="tw-block">
    <header>
      <h3>任务分工</h3>
      <button type="button" class="tw-link" @click="add"><Plus :size="15" />添加任务</button>
    </header>
    <article v-for="(t, i) in tasks" :key="t.id" class="tw-assignment">
      <div class="tw-row">
        <label :for="'instruction-' + t.id">任务 {{ i + 1 }}</label>
        <select v-model="t.workerId" :aria-label="'任务 ' + (i + 1) + ' 执行席位'">
          <option value="" disabled>选择执行席位</option>
          <option v-for="(w, n) in workers" :key="w.id" :value="w.id">
            {{ w.name || '执行席位 ' + (n + 1) }}
          </option>
        </select>
        <button type="button" class="tw-icon" :aria-label="'移除任务 ' + (i + 1)" @click="remove(t.id)">
          <X :size="15" />
        </button>
      </div>
      <textarea
        :id="'instruction-' + t.id"
        v-model="t.instruction"
        rows="2"
        maxlength="12000"
        placeholder="输入该子任务的具体要求与预期交付…"
        :aria-label="'任务 ' + (i + 1) + ' 指令'"
      />
      <details v-if="tasks.length > 1" class="tw-deps">
        <summary>
          前置任务<span v-if="t.dependsOn.length"> · {{ t.dependsOn.length }}</span>
        </summary>
        <template v-for="(d, j) in tasks" :key="d.id">
          <label v-if="d.id !== t.id"
            ><input
              v-model="t.dependsOn"
              type="checkbox"
              :value="d.id"
              :disabled="dependsOn(d, t.id)"
            />任务 {{ j + 1 }}<span v-if="d.instruction"> · {{ d.instruction }}</span></label
          >
        </template>
      </details>
    </article>
  </section>
</template>
