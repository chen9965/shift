<script setup lang="ts">
import { Graph, layout } from '@dagrejs/dagre';
import {
  Handle,
  MarkerType,
  Panel,
  Position,
  VueFlow,
  useVueFlow,
  type Edge,
  type Node,
  type NodeMouseEvent,
} from '@vue-flow/core';
import '@vue-flow/core/dist/style.css';
import {
  Check,
  CircleAlert,
  Clock3,
  FileText,
  Maximize2,
  ShieldAlert,
  ZoomIn,
  ZoomOut,
} from '@lucide/vue';
import { computed, nextTick, watch } from 'vue';
import ProviderGlyph from '@/components/ProviderGlyph.vue';
import type {
  Connection,
  JobStatus,
  TeamAttentionState,
  TeamTask,
  Worker,
} from '@/types/protocol';

defineOptions({
  name: 'TeamTaskGraph',
});

interface TaskGraphNodeData {
  task: TeamTask;
  index: number;
  workerName: string;
  workerModel: string;
  connectionKind: string;
  connectionLabel: string;
  statusLabel: string;
  waitingDeps: boolean;
  attention: TeamAttentionState | null;
  artifactCount: number;
}

const props = defineProps<{
  runId: string;
  tasks: TeamTask[];
  workers: Worker[];
  connections: Connection[];
  attention?: Record<string, TeamAttentionState>;
  selectedTaskId: string | null;
}>();

const emit = defineEmits<{
  select: [taskId: string];
}>();

const NODE_WIDTH = 252;
const NODE_HEIGHT = 110;

const JOB_LABELS: Record<JobStatus, string> = {
  queued: '等待执行',
  running: '执行中',
  completed: '已完成',
  cancelled: '已停止',
  failed: '需要处理',
  interrupted: '已中断',
};

const flowId = 'shift-team-task-graph';
const { fitView, zoomIn, zoomOut } = useVueFlow(flowId);

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function transitionDuration(): number {
  return prefersReducedMotion() ? 0 : 180;
}

const workerMap = computed(() => {
  const map = new Map<string, { worker: Worker; index: number }>();
  props.workers.forEach((w, idx) => {
    map.set(w.id, { worker: w, index: idx });
  });
  return map;
});

const connectionMap = computed(() => {
  const map = new Map<string, Connection>();
  for (const c of props.connections) {
    map.set(c.id, c);
  }
  return map;
});

const taskById = computed(() => {
  const map = new Map<string, TeamTask>();
  for (const t of props.tasks) {
    map.set(t.id, t);
  }
  return map;
});

const layoutPositions = computed(() => {
  const positions = new Map<string, { x: number; y: number }>();
  if (props.tasks.length === 0) {
    return positions;
  }

  const g = new Graph();
  g.setGraph({
    rankdir: 'LR',
    ranksep: 68,
    nodesep: 28,
    marginx: 24,
    marginy: 24,
  });
  g.setDefaultEdgeLabel(() => ({}));

  const validIds = new Set<string>();
  for (const t of props.tasks) {
    validIds.add(t.id);
    g.setNode(t.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  }

  for (const t of props.tasks) {
    for (const depId of t.dependsOn) {
      if (depId !== t.id && validIds.has(depId)) {
        g.setEdge(depId, t.id);
      }
    }
  }

  layout(g);

  for (const t of props.tasks) {
    const pos = g.node(t.id);
    if (pos) {
      positions.set(t.id, {
        x: Math.round(pos.x - NODE_WIDTH / 2),
        y: Math.round(pos.y - NODE_HEIGHT / 2),
      });
    } else {
      positions.set(t.id, { x: 24, y: 24 });
    }
  }

  return positions;
});

const flowNodes = computed<Node<TaskGraphNodeData>[]>(() =>
  props.tasks.map((task, idx) => {
    const pos = layoutPositions.value.get(task.id) ?? { x: idx * 280, y: 24 };
    const workerEntry = workerMap.value.get(task.workerId);
    const workerName = workerEntry
      ? workerEntry.worker.name || `执行席位 ${workerEntry.index + 1}`
      : '未指派';
    const workerModel = workerEntry?.worker.model ?? '';
    const conn = workerEntry ? connectionMap.value.get(workerEntry.worker.connectionId) : undefined;
    const waitingDeps =
      task.status === 'queued' &&
      task.dependsOn.some((depId) => taskById.value.get(depId)?.status !== 'completed');
    const statusLabel = waitingDeps ? '等待前置任务' : JOB_LABELS[task.status];
    const latestAttempt = task.attempts.at(-1);
    const artifactCount = latestAttempt?.artifacts?.length ?? 0;
    const attn = props.attention?.[task.id] ?? null;

    return {
      id: task.id,
      type: 'task',
      position: pos,
      selectable: true,
      draggable: false,
      data: {
        task,
        index: idx + 1,
        workerName,
        workerModel,
        connectionKind: conn?.kind ?? '',
        connectionLabel: conn?.label ?? '',
        statusLabel,
        waitingDeps,
        attention: attn,
        artifactCount,
      },
    };
  }),
);

const flowEdges = computed<Edge[]>(() => {
  const edges: Edge[] = [];
  const reduced = prefersReducedMotion();
  for (const task of props.tasks) {
    for (const depId of task.dependsOn) {
      const sourceTask = taskById.value.get(depId);
      if (!sourceTask || depId === task.id) {
        continue;
      }
      const isLive = task.status === 'running';
      const isDone = sourceTask.status === 'completed' && task.status === 'completed';
      const color = isLive
        ? 'var(--run)'
        : isDone
          ? 'var(--done)'
          : 'var(--line-strong)';

      edges.push({
        id: `${depId}->${task.id}`,
        source: depId,
        target: task.id,
        type: 'smoothstep',
        animated: isLive && !reduced,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 14,
          height: 14,
          color,
        },
        style: {
          stroke: color,
          strokeWidth: isLive ? 2 : 1.5,
        },
      });
    }
  }
  return edges;
});

const topologySignature = computed(() => {
  const parts = props.tasks.map((t) => `${t.id}:${t.dependsOn.join(',')}`);
  return `${props.runId}|${parts.join(';')}`;
});

function handleFitView(): void {
  void fitView({
    padding: 0.2,
    maxZoom: 1.15,
    duration: transitionDuration(),
  });
}

function handleZoomIn(): void {
  void zoomIn({ duration: transitionDuration() });
}

function handleZoomOut(): void {
  void zoomOut({ duration: transitionDuration() });
}

function handleNodeClick(ev: NodeMouseEvent): void {
  if (ev.node?.id) {
    emit('select', ev.node.id);
  }
}

function buildNodeAriaLabel(data: TaskGraphNodeData): string {
  const parts = [`任务 ${data.index}`, data.statusLabel, data.workerName];
  if (data.workerModel) {
    parts.push(data.workerModel);
  }
  if (data.attention?.approval) {
    parts.push('等待审批');
  } else if (data.attention?.tool) {
    parts.push(`正在调用 ${data.attention.tool}`);
  }
  parts.push(data.task.instruction.slice(0, 80));
  return parts.join('，');
}

watch(topologySignature, () => {
  void nextTick(() => {
    handleFitView();
  });
});
</script>

<template>
  <div class="tf-graph-shell" role="region" aria-label="任务依赖图">
    <VueFlow
      :id="flowId"
      class="tf-vueflow"
      :nodes="flowNodes"
      :edges="flowEdges"
      :nodes-draggable="false"
      :nodes-connectable="false"
      :elements-selectable="true"
      :min-zoom="0.35"
      :max-zoom="1.8"
      :fit-view-on-init="true"
      @pane-ready="handleFitView"
      @node-click="handleNodeClick"
    >
      <template #node-task="{ data }">
        <Handle type="target" :position="Position.Left" class="tf-handle" />
        <button
          type="button"
          class="tf-node"
          :class="{
            'tf-node--selected': selectedTaskId === data.task.id,
            'tf-node--attention': Boolean(data.attention?.approval),
          }"
          :data-status="data.task.status"
          :aria-pressed="selectedTaskId === data.task.id"
          :aria-label="buildNodeAriaLabel(data)"
          @click.stop="emit('select', data.task.id)"
        >
          <div v-if="data.attention?.approval" class="tf-callout tf-callout--wait">
            <ShieldAlert :size="12" aria-hidden="true" />
            <span>等待审批</span>
          </div>
          <div v-else-if="data.attention?.tool" class="tf-callout tf-callout--run mono">
            {{ data.attention.tool }}
          </div>

          <div class="tf-node-top">
            <span class="tf-node-state" :data-status="data.task.status">
              <Check v-if="data.task.status === 'completed'" :size="13" aria-hidden="true" />
              <CircleAlert
                v-else-if="['failed', 'interrupted', 'cancelled'].includes(data.task.status)"
                :size="13"
                aria-hidden="true"
              />
              <span
                v-else-if="data.task.status === 'running'"
                class="vital-dot vital-dot--live"
              ></span>
              <Clock3 v-else :size="13" aria-hidden="true" />
            </span>

            <span class="tf-node-idx mono">#{{ data.index }}</span>
            <span class="tf-node-status">{{ data.statusLabel }}</span>

            <span
              v-if="data.task.attempts.length > 1"
              class="tf-node-attempts mono"
              :title="`共 ${data.task.attempts.length} 次执行记录`"
            >
              ×{{ data.task.attempts.length }}
            </span>
          </div>

          <div class="tf-node-title">{{ data.task.instruction }}</div>

          <div class="tf-node-foot">
            <ProviderGlyph
              v-if="data.connectionKind"
              :kind="data.connectionKind"
              :size="13"
            />
            <span class="tf-node-owner">{{ data.workerName }}</span>
            <span v-if="data.workerModel" class="tf-node-model mono">{{ data.workerModel }}</span>
            <span
              v-if="data.artifactCount > 0"
              class="tf-node-artifacts mono"
              :title="`${data.artifactCount} 个产物`"
            >
              <FileText :size="11" aria-hidden="true" />
              {{ data.artifactCount }}
            </span>
          </div>
        </button>
        <Handle type="source" :position="Position.Right" class="tf-handle" />
      </template>

      <Panel position="top-right" class="tf-controls">
        <button
          type="button"
          class="tf-ctrl-btn interactive"
          title="放大"
          aria-label="放大依赖图"
          @click="handleZoomIn"
        >
          <ZoomIn :size="15" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="tf-ctrl-btn interactive"
          title="缩小"
          aria-label="缩小依赖图"
          @click="handleZoomOut"
        >
          <ZoomOut :size="15" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="tf-ctrl-btn interactive"
          title="适应视图"
          aria-label="适应依赖图视图"
          @click="handleFitView"
        >
          <Maximize2 :size="15" aria-hidden="true" />
        </button>
      </Panel>
    </VueFlow>
  </div>
</template>

<style scoped>
.mono {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.tf-graph-shell {
  position: relative;
  width: 100%;
  height: 312px;
  min-height: 240px;
  border-radius: var(--radius-lg);
  border: 1px solid var(--line);
  background-color: var(--bg-subtle);
  background-image: radial-gradient(var(--line-strong) 1px, transparent 1px);
  background-size: 18px 18px;
  overflow: hidden;
}

.tf-vueflow {
  width: 100%;
  height: 100%;
}

.tf-handle {
  width: 6px;
  height: 6px;
  border: 1px solid var(--line-strong);
  background: var(--surface);
  opacity: 0.7;
  pointer-events: none;
}

.tf-node {
  position: relative;
  width: 252px;
  min-height: 104px;
  padding: 10px 12px;
  border-radius: var(--radius-lg);
  border: 1px solid var(--line-strong);
  background: var(--surface);
  color: var(--ink);
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 7px;
  cursor: pointer;
  box-shadow: var(--shift-shadow-card);
  transition:
    border-color var(--dur-1) var(--ease-out),
    box-shadow var(--dur-1) var(--ease-out),
    transform var(--dur-1) var(--ease-out);
}

.tf-node:hover {
  border-color: var(--key);
}

.tf-node[data-status='running'] {
  border-color: var(--run);
}

.tf-node[data-status='completed'] {
  border-color: color-mix(in srgb, var(--done) 55%, var(--line-strong));
}

.tf-node[data-status='failed'],
.tf-node[data-status='interrupted'] {
  border-color: color-mix(in srgb, var(--fail) 60%, var(--line-strong));
}

.tf-node--attention {
  border-color: var(--wait);
}

.tf-node--selected {
  border-color: var(--key);
  box-shadow: var(--ring);
}

.tf-callout {
  position: absolute;
  top: -11px;
  right: 10px;
  max-width: 150px;
  height: 20px;
  padding: 0 7px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--line-strong);
  background: var(--surface);
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tf-callout--wait {
  color: var(--wait);
  border-color: var(--wait);
}

.tf-callout--run {
  color: var(--run);
  border-color: var(--run);
}

.tf-node-top {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.tf-node-state {
  width: 20px;
  height: 20px;
  border-radius: var(--radius-pill);
  background: var(--surface-2);
  color: var(--muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.tf-node-state[data-status='completed'] {
  background: var(--done-soft);
  color: var(--done);
}

.tf-node-state[data-status='running'] {
  background: var(--run-soft);
  color: var(--run);
}

.tf-node-state[data-status='failed'],
.tf-node-state[data-status='interrupted'] {
  background: var(--fail-soft);
  color: var(--fail);
}

.tf-node-idx {
  font-size: 11px;
  color: var(--faint);
  flex-shrink: 0;
}

.tf-node-status {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tf-node-attempts {
  margin-left: auto;
  padding: 0 5px;
  height: 18px;
  line-height: 18px;
  border-radius: var(--radius-xs);
  background: var(--surface-2);
  color: var(--muted);
  font-size: 11px;
  flex-shrink: 0;
}

.tf-node-title {
  font-size: 13px;
  font-weight: 500;
  line-height: 1.42;
  color: var(--ink);
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow-wrap: anywhere;
}

.tf-node-foot {
  margin-top: auto;
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: var(--muted);
  min-width: 0;
}

.tf-node-owner {
  flex-shrink: 0;
  max-width: 82px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tf-node-model {
  font-size: 11px;
  color: var(--faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  min-width: 0;
}

.tf-node-artifacts {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 11px;
  color: var(--muted);
  flex-shrink: 0;
}

.tf-controls {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: var(--shift-shadow-btn);
}

.tf-ctrl-btn {
  width: 28px;
  height: 28px;
  border-radius: var(--radius-sm);
  color: var(--muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.tf-ctrl-btn:hover {
  color: var(--ink);
  background: var(--surface-2);
}

@media (prefers-reduced-motion: reduce) {
  .tf-node {
    transition: none;
  }
}
</style>
