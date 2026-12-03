<script setup lang="ts">
import { ChevronDown, Pause, Play, Square, Target } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import type { GoalAction, SessionGoal } from '@/types/protocol';
import { getGoalStatusMeta } from '@/utils/format';

defineOptions({
  name: 'SessionGoalBar',
});

const props = defineProps<{
  goal: SessionGoal;
  busy: boolean;
  acting: boolean;
  readonly: boolean;
}>();

const emit = defineEmits<{
  action: [action: GoalAction];
}>();

const expanded = ref(false);

const statusMeta = computed(() => getGoalStatusMeta(props.goal.status));

const turnsLabel = computed(() => {
  if (props.goal.maxTurns !== null && props.goal.maxTurns > 0) {
    return `${props.goal.turns}/${props.goal.maxTurns} 轮`;
  }
  return `第 ${props.goal.turns} 轮`;
});

const hasDetails = computed(
  () =>
    Boolean(props.goal.completion?.trim()) ||
    Boolean(props.goal.summary?.trim()) ||
    (Array.isArray(props.goal.evidence) && props.goal.evidence.length > 0) ||
    props.goal.objective.length > 72,
);

const canPause = computed(() => !props.readonly && props.goal.status === 'active');
const canResume = computed(
  () => !props.readonly && (props.goal.status === 'paused' || props.goal.status === 'blocked'),
);
const canStop = computed(
  () =>
    !props.readonly &&
    (props.goal.status === 'active' ||
      props.goal.status === 'paused' ||
      props.goal.status === 'blocked'),
);

watch(
  () => props.goal.objective,
  () => {
    expanded.value = false;
  },
);
</script>

<template>
  <section class="goal-banner" :data-status="goal.status" aria-label="当前会话目标">
    <div class="goal-banner-head">
      <div class="goal-banner-main">
        <span class="status-pill" :data-tone="statusMeta.tone">
          <span
            v-if="goal.status === 'active'"
            class="vital-dot"
            :class="{ 'vital-dot--live': busy }"
          ></span>
          <Target v-else :size="12" aria-hidden="true" />
          <span>{{ statusMeta.label }}</span>
        </span>
        <span class="goal-turns mono">{{ turnsLabel }}</span>
        <span class="goal-objective" :title="goal.objective">{{ goal.objective }}</span>
      </div>

      <div class="goal-banner-actions">
        <button
          v-if="canPause"
          type="button"
          class="btn btn-secondary interactive goal-action-btn"
          :disabled="acting"
          @click="emit('action', 'pause')"
        >
          <Pause :size="13" aria-hidden="true" />
          <span>暂停</span>
        </button>

        <button
          v-if="canResume"
          type="button"
          class="btn btn-primary interactive goal-action-btn"
          :disabled="acting"
          @click="emit('action', 'resume')"
        >
          <Play :size="13" aria-hidden="true" />
          <span>继续</span>
        </button>

        <button
          v-if="canStop"
          type="button"
          class="btn btn-danger interactive goal-action-btn"
          :disabled="acting"
          @click="emit('action', 'stop')"
        >
          <Square :size="12" aria-hidden="true" />
          <span>停止目标</span>
        </button>

        <button
          v-if="hasDetails"
          type="button"
          class="btn btn-ghost interactive goal-action-btn"
          :aria-expanded="expanded"
          @click="expanded = !expanded"
        >
          <span>{{ expanded ? '收起' : '详情' }}</span>
          <ChevronDown
            :size="14"
            class="goal-chevron"
            :class="{ 'goal-chevron--open': expanded }"
            aria-hidden="true"
          />
        </button>
      </div>
    </div>

    <div v-if="!expanded && goal.summary" class="goal-summary-line">
      {{ goal.summary }}
    </div>

    <div v-if="expanded" class="goal-details">
      <div class="goal-detail-block">
        <span class="goal-detail-label">目标</span>
        <p class="goal-detail-text">{{ goal.objective }}</p>
      </div>
      <div v-if="goal.completion" class="goal-detail-block">
        <span class="goal-detail-label">完成条件</span>
        <p class="goal-detail-text">{{ goal.completion }}</p>
      </div>
      <div v-if="goal.summary" class="goal-detail-block">
        <span class="goal-detail-label">当前总结</span>
        <p class="goal-detail-text">{{ goal.summary }}</p>
      </div>
      <div v-if="goal.evidence.length > 0" class="goal-detail-block">
        <span class="goal-detail-label">验证依据 ({{ goal.evidence.length }})</span>
        <ul class="goal-evidence-list">
          <li v-for="(item, idx) in goal.evidence" :key="idx">{{ item }}</li>
        </ul>
      </div>
    </div>
  </section>
</template>

<style scoped>
.mono {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.goal-banner {
  border-radius: var(--radius-lg);
  border: 1px solid var(--line);
  background: var(--surface);
  padding: 10px 12px;
  margin-bottom: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  transition: border-color var(--dur-1) var(--ease-out);
}

.goal-banner[data-status='active'] {
  border-color: color-mix(in srgb, var(--run) 38%, var(--line));
}

.goal-banner[data-status='blocked'] {
  border-color: color-mix(in srgb, var(--block) 45%, var(--line));
}

.goal-banner[data-status='paused'] {
  border-color: color-mix(in srgb, var(--wait) 42%, var(--line));
}

.goal-banner[data-status='completed'] {
  border-color: color-mix(in srgb, var(--done) 40%, var(--line));
}

.goal-banner-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.goal-banner-main {
  min-width: 0;
  flex: 1 1 240px;
  display: flex;
  align-items: center;
  gap: 8px;
}

.goal-turns {
  font-size: 11.5px;
  color: var(--muted);
  white-space: nowrap;
  flex-shrink: 0;
}

.goal-objective {
  font-size: 13px;
  font-weight: 500;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.goal-banner-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.goal-action-btn {
  height: 26px;
  padding: 0 9px;
  font-size: 12px;
}

.goal-chevron {
  transition: transform var(--dur-1) var(--ease-out);
}

.goal-chevron--open {
  transform: rotate(180deg);
}

.goal-summary-line {
  font-size: 12.5px;
  color: var(--muted);
  line-height: 1.5;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.goal-details {
  padding-top: 8px;
  border-top: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.goal-detail-block {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.goal-detail-label {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--faint);
}

.goal-detail-text {
  margin: 0;
  font-size: 12.5px;
  color: var(--ink);
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.goal-evidence-list {
  margin: 0;
  padding-left: 18px;
  font-size: 12px;
  color: var(--muted);
  line-height: 1.55;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.goal-evidence-list li {
  overflow-wrap: anywhere;
}
</style>
