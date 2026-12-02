<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
   reactive,
  ref,
  watch,
} from 'vue';
import InlineMarkdown from '@/components/InlineMarkdown.vue';
import { ensureBootstrapped, ShiftApiError, shiftApi } from '@/services/api';
import { viewStateSync } from '@/services/viewState';
import { SessionEventStream, type WsConnectionState } from '@/services/ws';
import type {
  ActivityNode,
  ActivitySnapshot,
  AggregatedUsage,
  Connection,
  OfficialRunnerKind,
  PersistedGlobalView,
  PlanItem,
  Session,
  SessionDiff,
  SessionMode,
  SessionStatus,
  ShiftEvent,
  Skill,
  TimelineEntry,
} from '@/types/protocol';
import { getDiffStatusBadge, parseUnifiedPatch, type ParsedDiffRow } from '@/utils/diff';
import {
  createUuid,
  formatClockTime,
  formatCompactPath,
  formatDurationMs,
  formatRateDisplay,
  formatRateTooltip,
  formatRelativeTime,
  formatTokenCount,
  formatUsageSourceLabel,
  getConnectionKindLabel,
  getModeMeta,
  getPathBasename,
  getSessionStatusMeta,
} from '@/utils/format';
import { parseMarkdownBlocks, type MarkdownNode } from '@/utils/markdown';

// ── Spatial Graph Presentation Models ──────────────────────────────────────

interface PositionedNode {
  node: ActivityNode;
  x: number;
  y: number;
  depth: number;
}

interface WorkspaceZoneBox {
  key: string;
  label: string;
  sublabel: string;
  x: number;
  y: number;
  width: number;
  height: number;
  activeCount: number;
  totalCount: number;
}

interface DrawnEdge {
  id: string;
  pathD: string;
  midX: number;
  midY: number;
  label: string;
  rawKind: string;
  badgeWidth: number;
  live: boolean;
}

interface ToastItem {
  id: string;
  message: string;
  tone: 'neutral' | 'done' | 'fail';
}

type MainStageMode = 'conversation' | 'team';
type InspectorTab = 'diff' | 'plan';
type PopupMenuKind = 'connection' | 'mode' | 'skill' | null;

// ── Reactive Application State ──────────────────────────────────────────────

const theme = ref<'light' | 'dark'>('dark');
const sidebarCollapsed = ref(false);
const stageMode = ref<MainStageMode>('conversation');

const initialLoading = ref(true);
const loadError = ref<string | null>(null);

const sessions = ref<Session[]>([]);
const connections = ref<Connection[]>([]);
const skills = ref<Skill[]>([]);

const activeSessionId = ref<string | null>(null);
const loadingSessionId = ref<string | null>(null);
const wsState = ref<WsConnectionState>('closed');

// Per-session reduced event state
const timelineEntries = ref<TimelineEntry[]>([]);
const planItems = ref<PlanItem[]>([]);
const sessionUsage = ref<AggregatedUsage>({
  inputTokens: null,
  outputTokens: null,
  latestTokensPerSecond: null,
  source: null,
  updatedAt: null,
});
const sessionUsageById = reactive<Record<string, AggregatedUsage>>({});
const expandedTools = reactive<Record<string, boolean>>({});
const submittingApprovals = reactive<Record<string, boolean>>({});
const copiedCodeKey = ref<string | null>(null);
const revealingArtifactSeq = ref<number | null>(null);

// Composer & New Draft State
const draftText = ref('');
const draftConnectionId = ref<string>('');
const draftMode = ref<SessionMode>('ask');
const draftSkillId = ref<string | null>(null);
const draftWorkspacePath = ref<string | null>(null);
const pendingSubmission = ref<{
  text: string;
  requestId: string;
  interrupt?: boolean;
} | null>(null);
const sendError = ref<string | null>(null);
const isSending = ref(false);
const isCancelling = ref(false);
const activePopup = ref<PopupMenuKind>(null);
const skillFilter = ref('');

// Inspector (Diff / Plan)
const inspectorOpen = ref(false);
const inspectorTab = ref<InspectorTab>('diff');
const diffData = ref<SessionDiff | null>(null);
const diffLoading = ref(false);
const diffError = ref<string | null>(null);
const selectedDiffFile = ref<string | null>(null);
const applyingDiff = ref(false);
const reviewingFile = ref<string | null>(null);
const reviewBaseInput = ref('');
const settingReviewBase = ref(false);

// Team / Activity View State
const activity = ref<ActivitySnapshot>({
  revision: 0,
  nodes: [],
  edges: [],
  sessionCount: 0,
});
const selectedActorNodeId = ref<string | null>(null);
const peekEvents = ref<TimelineEntry[]>([]);
const peekLoading = ref(false);

// Connections Modal State
const showConnectionsModal = ref(false);
const connFormTab = ref<'runner' | 'api'>('runner');
const connSubmitting = ref(false);
const connFormError = ref<string | null>(null);
const runnerForm = reactive<{
  kind: OfficialRunnerKind;
  label: string;
  model: string;
}>({
  kind: 'codex',
  label: 'Codex 本地代理',
  model: '',
});
const apiForm = reactive({
  label: '',
  baseUrl: '',
  model: '',
  authMode: 'apiKey' as 'apiKey' | 'envName',
  apiKey: '',
  envName: 'OPENAI_API_KEY',
});

// Toast Host
const toasts = ref<ToastItem[]>([]);

// DOM Refs
const composerTextareaRef = ref<HTMLTextAreaElement | null>(null);
const transcriptScrollRef = ref<HTMLElement | null>(null);
const connectionTriggerRef = ref<HTMLButtonElement | null>(null);
const modeTriggerRef = ref<HTMLButtonElement | null>(null);
const skillTriggerRef = ref<HTMLButtonElement | null>(null);
const stickToBottom = ref(true);
const unreadBelow = ref(false);

// Stream & Reducer Internals
let activeStream: SessionEventStream | null = null;
let activityPollTimer: ReturnType<typeof setInterval> | null = null;
let seenSeqs = new Set<number>();
let highestSeq = 0;
let openDeltaEntryKey: string | null = null;
let toolEntryIndexById = new Map<string, number>();
let approvalEntryIndexById = new Map<string, number>();
let unsubscribeActivateSession: (() => void) | null = null;

// Cross-port SQLite View-State Persistence & Recovery Guards
let isRestoringState = true;
let isHydratingDraft = false;
let isHydratingScroll = false;
let isProgrammaticStageSwitch = false;
let currentDraftKey = 'draft:new';
let draftLoadSeq = 0;

// ── Computed State ──────────────────────────────────────────────────────────

const sortedSessions = computed(() =>
  [...sessions.value].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)),
);

const activeSession = computed<Session | null>(() => {
  if (!activeSessionId.value) {
    return null;
  }
  return sessions.value.find((s) => s.id === activeSessionId.value) ?? null;
});

const isExternalSession = computed(() => activeSession.value?.connectionId === 'external');

const isContinuingSession = computed(() =>
  Boolean(activeSession.value && stageMode.value === 'conversation'),
);

const effectiveConnection = computed<Connection | null>(() => {
  const targetId = isContinuingSession.value
    ? activeSession.value!.connectionId
    : draftConnectionId.value;
  if (!targetId || targetId === 'external') {
    return null;
  }
  return connections.value.find((c) => c.id === targetId) ?? null;
});

const effectiveMode = computed<SessionMode>(() =>
  isContinuingSession.value ? activeSession.value!.mode : draftMode.value,
);

const effectiveWorkspacePath = computed<string | null>(() =>
  isContinuingSession.value ? activeSession.value!.workspacePath : draftWorkspacePath.value,
);

const effectiveSkill = computed<Skill | null>(() => {
  const id = isContinuingSession.value ? activeSession.value!.skillId : draftSkillId.value;
  if (!id) {
    return null;
  }
  return skills.value.find((s) => s.id === id) ?? null;
});

const filteredSkills = computed(() => {
  const q = skillFilter.value.trim().toLowerCase();
  if (!q) {
    return skills.value;
  }
  return skills.value.filter(
    (s) =>
      s.name.toLowerCase().includes(q) ||
      s.author.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q),
  );
});

const isSessionBusy = computed(() => {
  const st = activeSession.value?.status;
  return st === 'running' || st === 'awaiting_approval';
});

const pendingApprovals = computed(() =>
  timelineEntries.value.filter(
    (item): item is Extract<TimelineEntry, { type: 'approval' }> =>
      item.type === 'approval' && item.decision === null,
  ),
);

const planSummary = computed(() => {
  const total = planItems.value.length;
  if (total === 0) {
    return null;
  }
  const completed = planItems.value.filter((i) => i.status === 'completed').length;
  const inProgress = planItems.value.find((i) => i.status === 'in_progress')?.text ?? null;
  return { completed, total, inProgress };
});

const parsedDiffRows = computed<ParsedDiffRow[]>(() => {
  if (!diffData.value?.patch) {
    return [];
  }
  const all = parseUnifiedPatch(diffData.value.patch);
  if (!selectedDiffFile.value) {
    return all;
  }
  const matchedEntry = diffData.value.files.find((f) => f.path === selectedDiffFile.value);
  return all.filter(
    (row) =>
      row.filePath === selectedDiffFile.value ||
      Boolean(matchedEntry?.from && row.filePath === matchedEntry.from),
  );
});

const reviewedPathsSet = computed<Set<string>>(() => {
  const base = diffData.value?.baseline ?? null;
  const set = new Set<string>();
  if (!base) {
    return set;
  }
  for (const item of timelineEntries.value) {
    if (item.type === 'review' && item.baseline === base) {
      set.add(item.path);
    }
  }
  return set;
});

const runningAgentCount = computed(() => {
  const fromActivity = activity.value.nodes.filter(
    (n) => n.status === 'running' || n.status === 'awaiting_approval',
  ).length;
  if (fromActivity > 0) {
    return fromActivity;
  }
  return sessions.value.filter((s) => s.status === 'running' || s.status === 'awaiting_approval')
    .length;
});

// ── Spatial Team Graph Layout (GET /api/activity) ───────────────────────────

const effectiveActivityNodes = computed<ActivityNode[]>(() => {
  if (activity.value.nodes.length > 0) {
    return [...activity.value.nodes].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }
  // Fallback strictly from real persisted sessions if activity nodes haven't populated yet
  return sortedSessions.value.map((s) => {
    const conn = connections.value.find((c) => c.id === s.connectionId);
    return {
      id: s.id,
      sessionId: s.id,
      title: s.title || '未命名任务',
      provider: conn ? conn.kind : s.connectionId,
      model: conn?.model ?? null,
      status: s.status,
      tool: null,
      plan: null,
      tokensPerSecond: null,
      workspacePath: s.workspacePath,
      skillId: s.skillId,
      updatedAt: s.updatedAt,
    };
  });
});

const teamGraph = computed(() => {
  const nodes = effectiveActivityNodes.value;
  const rawEdges = activity.value.edges;

  // Strictly identify actors by unique node.id so child nodes sharing sessionId never collide
  const validNodeIds = new Set<string>();
  for (const n of nodes) {
    validNodeIds.add(n.id);
  }

  const parentMap = new Map<string, string[]>();
  const connectedIds = new Set<string>();
  for (const e of rawEdges) {
    if (validNodeIds.has(e.from) && validNodeIds.has(e.to) && e.from !== e.to) {
      const list = parentMap.get(e.to) ?? [];
      list.push(e.from);
      parentMap.set(e.to, list);
      connectedIds.add(e.from);
      connectedIds.add(e.to);
    }
  }

  const depthMemo = new Map<string, number>();
  const visiting = new Set<string>();
  const getDepth = (id: string): number => {
    if (depthMemo.has(id)) {
      return depthMemo.get(id)!;
    }
    if (visiting.has(id)) {
      return 0;
    }
    visiting.add(id);
    const parents = parentMap.get(id) ?? [];
    let d = 0;
    for (const p of parents) {
      d = Math.max(d, getDepth(p) + 1);
    }
    visiting.delete(id);
    depthMemo.set(id, Math.min(d, 4));
    return depthMemo.get(id)!;
  };

  // Group stations by workspace directory (or unattached context)
  const groups = new Map<string, ActivityNode[]>();
  for (const n of nodes) {
    const key = n.workspacePath ? n.workspacePath : '__unattached__';
    const arr = groups.get(key);
    if (arr) {
      arr.push(n);
    } else {
      groups.set(key, [n]);
    }
  }

  const CARD_W = 264;
  const CARD_H = 112;
  const COL_GAP = 92;
  const DESK_GAP_X = 24;
  const ROW_GAP = 20;
  const ZONE_PAD_X = 20;
  const ZONE_PAD_TOP = 46;
  const ZONE_PAD_BOTTOM = 20;
  const ZONE_GAP_Y = 24;

  const zones: WorkspaceZoneBox[] = [];
  const positionedNodes: PositionedNode[] = [];
  const posById = new Map<string, { x: number; y: number; status: SessionStatus }>();

  let cursorY = 28;
  let maxRight = 720;

  for (const [key, group] of groups.entries()) {
    const zoneX = 32;
    const zoneY = cursorY;

    const connectedGroup = group.filter((n) => connectedIds.has(n.id));
    const independentGroup = group.filter((n) => !connectedIds.has(n.id));

    let innerWidth = CARD_W;
    let innerHeight = 0;
    let sectionOffsetY = zoneY + ZONE_PAD_TOP;

    if (connectedGroup.length > 0) {
      // Arrange connected parent->child / handoff actors left-to-right by DAG depth
      const byDepth = new Map<number, ActivityNode[]>();
      let maxD = 0;
      let maxRows = 1;
      for (const n of connectedGroup) {
        const d = getDepth(n.id);
        maxD = Math.max(maxD, d);
        const col = byDepth.get(d) ?? [];
        col.push(n);
        byDepth.set(d, col);
      }
      for (const colNodes of byDepth.values()) {
        maxRows = Math.max(maxRows, colNodes.length);
      }

      const dagHeight = maxRows * CARD_H + (maxRows - 1) * ROW_GAP;
      for (const [d, colNodes] of byDepth.entries()) {
        const colHeight = colNodes.length * CARD_H + (colNodes.length - 1) * ROW_GAP;
        const centerOffsetY = Math.round((dagHeight - colHeight) / 2);
        for (let r = 0; r < colNodes.length; r++) {
          const item = colNodes[r];
          const x = zoneX + ZONE_PAD_X + d * (CARD_W + COL_GAP);
          const y = sectionOffsetY + centerOffsetY + r * (CARD_H + ROW_GAP);
          positionedNodes.push({ node: item, x, y, depth: d });
          posById.set(item.id, { x, y, status: item.status });
        }
      }

      innerWidth = Math.max(innerWidth, (maxD + 1) * CARD_W + maxD * COL_GAP);
      innerHeight += dagHeight;
      sectionOffsetY += dagHeight;
    }

    if (independentGroup.length > 0) {
      // Nodes without dispatch evidence remain independent in a clean desk grid
      if (connectedGroup.length > 0) {
        innerHeight += ROW_GAP + 8;
        sectionOffsetY += ROW_GAP + 8;
      }
      const cols = independentGroup.length === 1 ? 1 : independentGroup.length <= 4 ? 2 : 3;
      const rows = Math.ceil(independentGroup.length / cols);
      for (let idx = 0; idx < independentGroup.length; idx++) {
        const item = independentGroup[idx];
        const c = idx % cols;
        const r = Math.floor(idx / cols);
        const x = zoneX + ZONE_PAD_X + c * (CARD_W + DESK_GAP_X);
        const y = sectionOffsetY + r * (CARD_H + ROW_GAP);
        positionedNodes.push({ node: item, x, y, depth: 0 });
        posById.set(item.id, { x, y, status: item.status });
      }
      innerWidth = Math.max(innerWidth, cols * CARD_W + (cols - 1) * DESK_GAP_X);
      innerHeight += rows * CARD_H + (rows - 1) * ROW_GAP;
    }

    innerHeight = Math.max(CARD_H, innerHeight);
    const zoneWidth = innerWidth + ZONE_PAD_X * 2;
    const zoneHeight = ZONE_PAD_TOP + innerHeight + ZONE_PAD_BOTTOM;
    const activeCount = group.filter(
      (g) => g.status === 'running' || g.status === 'awaiting_approval',
    ).length;

    zones.push({
      key,
      label: key === '__unattached__' ? '独立会话区' : getPathBasename(key),
      sublabel: key === '__unattached__' ? '未绑定本地目录' : formatCompactPath(key, 44),
      x: zoneX,
      y: zoneY,
      width: zoneWidth,
      height: zoneHeight,
      activeCount,
      totalCount: group.length,
    });

    maxRight = Math.max(maxRight, zoneX + zoneWidth + 40);
    cursorY = zoneY + zoneHeight + ZONE_GAP_Y;
  }

  // Draw SVG connectors ONLY for real edges keyed by unique node.id
  const edges: DrawnEdge[] = [];
  for (let i = 0; i < rawEdges.length; i++) {
    const edge = rawEdges[i];
    if (edge.from === edge.to) {
      continue;
    }
    const fromPos = posById.get(edge.from);
    const toPos = posById.get(edge.to);
    if (!fromPos || !toPos || (fromPos.x === toPos.x && fromPos.y === toPos.y)) {
      continue;
    }

    let startX: number;
    let startY: number;
    let endX: number;
    let endY: number;
    let d: string;

    if (toPos.x > fromPos.x) {
      startX = fromPos.x + CARD_W;
      startY = fromPos.y + CARD_H / 2;
      endX = toPos.x;
      endY = toPos.y + CARD_H / 2;
      const ctrl = Math.max(28, (endX - startX) * 0.5);
      d = `M ${startX} ${startY} C ${startX + ctrl} ${startY}, ${endX - ctrl} ${endY}, ${endX} ${endY}`;
    } else {
      startX = fromPos.x + CARD_W / 2;
      startY = fromPos.y + CARD_H;
      endX = toPos.x + CARD_W / 2;
      endY = toPos.y;
      const midY = (startY + endY) / 2;
      d = `M ${startX} ${startY} C ${startX} ${midY}, ${endX} ${midY}, ${endX} ${endY}`;
    }

    const label = formatEdgeKind(edge.kind);
    const badgeWidth = Math.max(66, label.length * 13 + 18);
    const isLive = toPos.status === 'running' || toPos.status === 'awaiting_approval';
    edges.push({
      id: `edge-${i}-${edge.from}-${edge.to}`,
      pathD: d,
      midX: (startX + endX) / 2,
      midY: (startY + endY) / 2,
      label,
      rawKind: edge.kind,
      badgeWidth,
      live: isLive,
    });
  }

  return {
    zones,
    nodes: positionedNodes,
    edges,
    canvasWidth: maxRight,
    canvasHeight: Math.max(460, cursorY + 24),
  };
});

const selectedActor = computed<ActivityNode | null>(() => {
  if (!selectedActorNodeId.value) {
    return null;
  }
  return effectiveActivityNodes.value.find((n) => n.id === selectedActorNodeId.value) ?? null;
});

const selectedActorRelations = computed(() => {
  const actor = selectedActor.value;
  if (!actor) {
    return [];
  }
  const byId = new Map<string, ActivityNode>();
  for (const n of effectiveActivityNodes.value) {
    byId.set(n.id, n);
  }
  return activity.value.edges
    .filter((e) => (e.from === actor.id || e.to === actor.id) && e.from !== e.to)
    .map((e, idx) => {
      const outgoing = e.from === actor.id;
      const peer = byId.get(outgoing ? e.to : e.from);
      return {
        key: `${idx}-${e.from}-${e.to}-${e.kind}`,
        directionLabel: outgoing ? '发往' : '来自',
        peerTitle: peer?.title || (outgoing ? e.to : e.from),
        label: formatEdgeKind(e.kind),
        rawKind: e.kind,
      };
    });
});

// ── Helpers & Event Reduction ───────────────────────────────────────────────

function formatEdgeKind(kind: string): string {
  switch (kind) {
    case 'spawnAgent':
    case 'spawn_agent':
    case 'spawn':
    case 'subagent':
    case 'fork':
      return '派发子代理';
    case 'wait':
    case 'waitAgent':
    case 'wait_agent':
    case 'await':
    case 'join':
      return '等待结果';
    case 'handoff':
    case 'hand_off':
    case 'transfer':
    case 'sendMessage':
    case 'send_message':
      return '任务交接';
    case 'delegate':
    case 'assign':
      return '委派任务';
    case 'resume':
    case 'continue':
    case 'revive':
      return '唤醒续接';
    case 'review':
      return '交叉复核';
    case 'workspace':
    case 'shared_workspace':
      return '同目录协作';
    default:
      return kind;
  }
}

function resolveSkillById(skillId: string | null | undefined): Skill | null {
  if (!skillId) {
    return null;
  }
  return skills.value.find((s) => s.id === skillId) ?? null;
}

function getNodeRateSource(node: ActivityNode): string | null {
  return (
    node.rateSource ??
    node.usageSource ??
    node.source ??
    sessionUsageById[node.sessionId]?.source ??
    null
  );
}

function pushToast(message: string, tone: ToastItem['tone'] = 'neutral'): void {
  const clean = message.replace(/。+$/, '').trim();
  if (!clean) {
    return;
  }
  const id = createUuid();
  toasts.value.push({ id, message: clean, tone });
  setTimeout(() => {
    toasts.value = toasts.value.filter((t) => t.id !== id);
  }, 3600);
}

function applyTheme(next: 'light' | 'dark', persist = true): void {
  theme.value = next;
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('dark', next === 'dark');
  }
  try {
    localStorage.setItem('shift-desktop-theme', next);
  } catch {
    // Ignore storage error
  }
  void window.shiftDesktop?.setTheme(next);
  if (persist && !isRestoringState) {
    persistGlobalView(true);
  }
}

function toggleTheme(): void {
  applyTheme(theme.value === 'dark' ? 'light' : 'dark', true);
}

function persistGlobalView(immediate = false): void {
  if (isRestoringState) {
    return;
  }
  const payload: PersistedGlobalView = {
    activeSessionId: activeSessionId.value,
    stageMode: stageMode.value,
    theme: theme.value,
    sidebarCollapsed: sidebarCollapsed.value,
  };
  viewStateSync.scheduleWrite('view', payload, immediate ? 0 : 120);
}

function getDraftKeyFor(mode: MainStageMode, sessionId: string | null): string | null {
  if (mode === 'conversation' && sessionId) {
    const sess = sessions.value.find((s) => s.id === sessionId);
    if (sess?.connectionId === 'external') {
      return null;
    }
    return `draft:${sessionId}`;
  }
  return 'draft:new';
}

function captureAndFlushScrollPosition(sessionId: string | null): void {
  if (!sessionId || isRestoringState || isHydratingScroll) {
    return;
  }
  const el = transcriptScrollRef.value;
  if (stageMode.value === 'conversation' && el) {
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const pinned = distanceFromBottom <= 64;
    const pos = pinned ? null : Math.max(0, Math.round(el.scrollTop));
    viewStateSync.scheduleWrite(`position:${sessionId}`, pos, 0);
  } else {
    void viewStateSync.flushKey(`position:${sessionId}`);
  }
}

async function switchDraftContext(
  nextMode: MainStageMode,
  nextSessionId: string | null,
): Promise<void> {
  if (!isRestoringState && !isHydratingDraft && currentDraftKey) {
    viewStateSync.scheduleWrite(
      currentDraftKey,
      draftText.value.length > 0 ? draftText.value : null,
      0,
    );
  }

  const nextKey = getDraftKeyFor(nextMode, nextSessionId);
  if (!isRestoringState && nextKey === currentDraftKey && nextKey !== null) {
    return;
  }

  const seq = ++draftLoadSeq;
  if (nextKey === null) {
    currentDraftKey = '';
    isHydratingDraft = true;
    draftText.value = '';
    isHydratingDraft = false;
    void nextTick(() => resizeComposerTextarea());
    return;
  }

  currentDraftKey = nextKey;
  const cached = viewStateSync.peekCached<string>(nextKey);
  if (cached !== undefined) {
    isHydratingDraft = true;
    draftText.value = typeof cached === 'string' ? cached : '';
    isHydratingDraft = false;
    void nextTick(() => resizeComposerTextarea());
  } else {
    isHydratingDraft = true;
    draftText.value = '';
    isHydratingDraft = false;
  }

  try {
    const remoteDraft = await viewStateSync.read<string>(nextKey);
    if (seq !== draftLoadSeq || currentDraftKey !== nextKey) {
      return;
    }
    if (!viewStateSync.hasDirty(nextKey)) {
      isHydratingDraft = true;
      draftText.value = typeof remoteDraft === 'string' ? remoteDraft : '';
      isHydratingDraft = false;
      await nextTick();
      resizeComposerTextarea();
    }
  } catch {
    // Retain local draft on read failure
  }
}

function flushAllPersistedStateNow(): void {
  if (isRestoringState) {
    return;
  }
  if (!isHydratingDraft && currentDraftKey) {
    viewStateSync.scheduleWrite(
      currentDraftKey,
      draftText.value.length > 0 ? draftText.value : null,
      0,
    );
  }
  if (!isHydratingScroll && activeSessionId.value && stageMode.value === 'conversation') {
    captureAndFlushScrollPosition(activeSessionId.value);
  }
  persistGlobalView(true);
  void viewStateSync.flushAll();
}

function resetTimelineAccumulator(): void {
  seenSeqs = new Set<number>();
  highestSeq = 0;
  openDeltaEntryKey = null;
  toolEntryIndexById = new Map<string, number>();
  approvalEntryIndexById = new Map<string, number>();
  timelineEntries.value = [];
  planItems.value = [];
  sessionUsage.value = {
    inputTokens: null,
    outputTokens: null,
    latestTokensPerSecond: null,
    source: null,
    updatedAt: null,
  };
}

function reduceEventsIntoState(
  events: ShiftEvent[],
  targetEntries: TimelineEntry[],
  isLiveBatch: boolean,
): void {
  const sorted = [...events].sort((a, b) => a.seq - b.seq);

  for (const ev of sorted) {
    if (seenSeqs.has(ev.seq)) {
      continue;
    }
    seenSeqs.add(ev.seq);
    if (ev.seq > highestSeq) {
      highestSeq = ev.seq;
    }

    switch (ev.kind) {
      case 'user.message': {
        openDeltaEntryKey = null;
        targetEntries.push({
          key: `ev-${ev.seq}`,
          type: 'user',
          seq: ev.seq,
          turnId: ev.turnId,
          at: ev.at,
          text: ev.data?.text ?? '',
        });
        break;
      }

      case 'assistant.delta': {
        const chunk = ev.data?.text ?? '';
        if (!chunk) {
          break;
        }
        if (openDeltaEntryKey) {
          const existingIdx = targetEntries.findIndex((item) => item.key === openDeltaEntryKey);
          if (existingIdx !== -1 && targetEntries[existingIdx].type === 'assistant') {
            const prev = targetEntries[existingIdx] as Extract<TimelineEntry, { type: 'assistant' }>;
            targetEntries[existingIdx] = {
              ...prev,
              text: prev.text + chunk,
              at: ev.at,
            };
            break;
          }
        }
        const key = `stream-${ev.seq}`;
        openDeltaEntryKey = key;
        targetEntries.push({
          key,
          type: 'assistant',
          seq: ev.seq,
          turnId: ev.turnId,
          at: ev.at,
          text: chunk,
          streaming: true,
          interrupted: false,
        });
        break;
      }

      case 'assistant.message': {
        const canonicalText = ev.data?.text ?? '';
        if (openDeltaEntryKey) {
          const existingIdx = targetEntries.findIndex((item) => item.key === openDeltaEntryKey);
          openDeltaEntryKey = null;
          if (existingIdx !== -1) {
            targetEntries[existingIdx] = {
              key: `ev-${ev.seq}`,
              type: 'assistant',
              seq: ev.seq,
              turnId: ev.turnId,
              at: ev.at,
              text: canonicalText,
              streaming: false,
              interrupted: false,
            };
            break;
          }
        }
        targetEntries.push({
          key: `ev-${ev.seq}`,
          type: 'assistant',
          seq: ev.seq,
          turnId: ev.turnId,
          at: ev.at,
          text: canonicalText,
          streaming: false,
          interrupted: false,
        });
        break;
      }

      case 'tool.start': {
        openDeltaEntryKey = null;
        const toolId = ev.data?.id || `tool-${ev.seq}`;
        const idx = targetEntries.length;
        toolEntryIndexById.set(toolId, idx);
        targetEntries.push({
          key: `tool-${toolId}-${ev.seq}`,
          type: 'tool',
          seq: ev.seq,
          resultSeq: null,
          turnId: ev.turnId,
          at: ev.at,
          completedAt: null,
          toolCallId: toolId,
          name: ev.data?.name || 'tool',
          detail: ev.data?.detail ?? null,
          output: null,
          ok: null,
        });
        break;
      }

      case 'tool.result': {
        const toolId = ev.data?.id || `tool-${ev.seq}`;
        const existingIdx = toolEntryIndexById.get(toolId);
        if (existingIdx !== undefined && targetEntries[existingIdx]?.type === 'tool') {
          const prev = targetEntries[existingIdx] as Extract<TimelineEntry, { type: 'tool' }>;
          targetEntries[existingIdx] = {
            ...prev,
            resultSeq: ev.seq,
            completedAt: ev.at,
            name: ev.data?.name || prev.name,
            output: ev.data?.output ?? '',
            ok: Boolean(ev.data?.ok),
          };
          if (ev.data?.ok === false) {
            expandedTools[prev.key] = true;
          }
        } else {
          const key = `tool-res-${toolId}-${ev.seq}`;
          targetEntries.push({
            key,
            type: 'tool',
            seq: ev.seq,
            resultSeq: ev.seq,
            turnId: ev.turnId,
            at: ev.at,
            completedAt: ev.at,
            toolCallId: toolId,
            name: ev.data?.name || 'tool',
            detail: null,
            output: ev.data?.output ?? '',
            ok: Boolean(ev.data?.ok),
          });
          if (ev.data?.ok === false) {
            expandedTools[key] = true;
          }
        }
        break;
      }

      case 'approval.request': {
        openDeltaEntryKey = null;
        const approvalId = ev.data?.id || `appr-${ev.seq}`;
        const idx = targetEntries.length;
        approvalEntryIndexById.set(approvalId, idx);
        targetEntries.push({
          key: `appr-${approvalId}-${ev.seq}`,
          type: 'approval',
          seq: ev.seq,
          turnId: ev.turnId,
          at: ev.at,
          resolvedAt: null,
          approvalId,
          name: ev.data?.name || '操作审批',
          detail: ev.data?.detail || '',
          decision: null,
        });
        updateSessionStatusLocal(ev.sessionId, 'awaiting_approval', ev.at);
        if (isLiveBatch) {
          void window.shiftDesktop?.notifyAttention({
            sessionId: ev.sessionId,
            title: 'Shift 等待操作审批',
            body: `${ev.data?.name || '工具'}: ${ev.data?.detail || ''}`,
          });
        }
        break;
      }

      case 'approval.resolved': {
        const approvalId = ev.data?.id;
        const existingIdx = approvalId ? approvalEntryIndexById.get(approvalId) : undefined;
        if (existingIdx !== undefined && targetEntries[existingIdx]?.type === 'approval') {
          const prev = targetEntries[existingIdx] as Extract<TimelineEntry, { type: 'approval' }>;
          targetEntries[existingIdx] = {
            ...prev,
            resolvedAt: ev.at,
            decision: Boolean(ev.data?.allow),
          };
        }
        break;
      }

      case 'plan.updated': {
        if (Array.isArray(ev.data?.items)) {
          planItems.value = ev.data.items.map((item) => ({
            text: String(item.text ?? ''),
            status: item.status,
          }));
        }
        break;
      }

      case 'usage': {
        const u = ev.data;
        if (u) {
          const prev = sessionUsage.value;
          const nextIn =
            typeof u.inputTokens === 'number' && Number.isFinite(u.inputTokens)
              ? u.inputTokens
              : prev.inputTokens;
          const nextOut =
            typeof u.outputTokens === 'number' && Number.isFinite(u.outputTokens)
              ? u.outputTokens
              : prev.outputTokens;
          const nextRate =
            typeof u.tokensPerSecond === 'number' && Number.isFinite(u.tokensPerSecond)
              ? u.tokensPerSecond
              : prev.latestTokensPerSecond;
          sessionUsage.value = {
            inputTokens: nextIn,
            outputTokens: nextOut,
            latestTokensPerSecond: nextRate,
            source: u.source ?? prev.source,
            updatedAt: ev.at,
          };
          sessionUsageById[ev.sessionId] = { ...sessionUsage.value };
        }
        break;
      }

      case 'status': {
        const nextStatus = ev.data?.status;
        if (nextStatus) {
          updateSessionStatusLocal(ev.sessionId, nextStatus, ev.at);
          if (
            openDeltaEntryKey &&
            (nextStatus === 'cancelled' ||
              nextStatus === 'failed' ||
              nextStatus === 'interrupted' ||
              nextStatus === 'completed' ||
              nextStatus === 'idle')
          ) {
            const idx = targetEntries.findIndex((item) => item.key === openDeltaEntryKey);
            openDeltaEntryKey = null;
            if (idx !== -1 && targetEntries[idx].type === 'assistant') {
              const prev = targetEntries[idx] as Extract<TimelineEntry, { type: 'assistant' }>;
              targetEntries[idx] = {
                ...prev,
                streaming: false,
                interrupted: nextStatus !== 'completed' && nextStatus !== 'idle',
              };
            }
          }
          if (ev.data?.message && ev.data.message.trim()) {
            targetEntries.push({
              key: `status-${ev.seq}`,
              type: 'status',
              seq: ev.seq,
              turnId: ev.turnId,
              at: ev.at,
              status: nextStatus,
              message: ev.data.message.trim(),
            });
          }
          if (isLiveBatch && (nextStatus === 'completed' || nextStatus === 'failed')) {
            if (inspectorOpen.value && inspectorTab.value === 'diff' && effectiveWorkspacePath.value) {
              void loadSessionDiff();
            }
            void refreshStateAndActivityQuietly();
          }
        }
        break;
      }

      case 'review': {
        targetEntries.push({
          key: `rev-${ev.seq}`,
          type: 'review',
          seq: ev.seq,
          turnId: ev.turnId,
          at: ev.at,
          path: ev.data?.path ?? '',
          baseline: ev.data?.baseline ?? '',
        });
        break;
      }
    }
  }
}

function reducePeekSnapshot(events: ShiftEvent[]): TimelineEntry[] {
  const out: TimelineEntry[] = [];
  const sorted = [...events].sort((a, b) => a.seq - b.seq);
  let openIdx = -1;
  const tools = new Map<string, number>();

  for (const ev of sorted) {
    if (ev.kind === 'user.message') {
      openIdx = -1;
      out.push({
        key: `p-${ev.seq}`,
        type: 'user',
        seq: ev.seq,
        turnId: ev.turnId,
        at: ev.at,
        text: ev.data?.text ?? '',
      });
    } else if (ev.kind === 'assistant.delta') {
      const t = ev.data?.text ?? '';
      if (!t) continue;
      if (openIdx !== -1 && out[openIdx]?.type === 'assistant') {
        const prev = out[openIdx] as Extract<TimelineEntry, { type: 'assistant' }>;
        out[openIdx] = { ...prev, text: prev.text + t };
      } else {
        openIdx = out.length;
        out.push({
          key: `p-${ev.seq}`,
          type: 'assistant',
          seq: ev.seq,
          turnId: ev.turnId,
          at: ev.at,
          text: t,
          streaming: true,
          interrupted: false,
        });
      }
    } else if (ev.kind === 'assistant.message') {
      const entry: TimelineEntry = {
        key: `p-${ev.seq}`,
        type: 'assistant',
        seq: ev.seq,
        turnId: ev.turnId,
        at: ev.at,
        text: ev.data?.text ?? '',
        streaming: false,
        interrupted: false,
      };
      if (openIdx !== -1) {
        out[openIdx] = entry;
        openIdx = -1;
      } else {
        out.push(entry);
      }
    } else if (ev.kind === 'tool.start') {
      openIdx = -1;
      const id = ev.data?.id || `t-${ev.seq}`;
      tools.set(id, out.length);
      out.push({
        key: `p-${ev.seq}`,
        type: 'tool',
        seq: ev.seq,
        resultSeq: null,
        turnId: ev.turnId,
        at: ev.at,
        completedAt: null,
        toolCallId: id,
        name: ev.data?.name || 'tool',
        detail: ev.data?.detail ?? null,
        output: null,
        ok: null,
      });
    } else if (ev.kind === 'tool.result') {
      const id = ev.data?.id || '';
      const idx = tools.get(id);
      if (idx !== undefined && out[idx]?.type === 'tool') {
        const prev = out[idx] as Extract<TimelineEntry, { type: 'tool' }>;
        out[idx] = {
          ...prev,
          resultSeq: ev.seq,
          completedAt: ev.at,
          output: ev.data?.output ?? '',
          ok: Boolean(ev.data?.ok),
        };
      }
    } else if (ev.kind === 'status' && ev.data?.message) {
      out.push({
        key: `p-${ev.seq}`,
        type: 'status',
        seq: ev.seq,
        turnId: ev.turnId,
        at: ev.at,
        status: ev.data.status,
        message: ev.data.message,
      });
    }
  }
  return out.slice(-10);
}

function updateSessionStatusLocal(sessionId: string, status: SessionStatus, updatedAt?: number): void {
  const idx = sessions.value.findIndex((s) => s.id === sessionId);
  if (idx !== -1) {
    sessions.value[idx] = {
      ...sessions.value[idx],
      status,
      updatedAt: updatedAt ?? Date.now(),
    };
  }
}

function upsertSessionLocal(next: Session): void {
  const idx = sessions.value.findIndex((s) => s.id === next.id);
  if (idx !== -1) {
    sessions.value[idx] = next;
  } else {
    sessions.value.unshift(next);
  }
}

// ── Network & Stream Lifecycle ──────────────────────────────────────────────

async function fetchActivity(): Promise<void> {
  try {
    await ensureBootstrapped();
    const snap = await shiftApi.getActivity();
    if (snap && Array.isArray(snap.nodes)) {
      activity.value = {
        revision: Number(snap.revision ?? 0),
        nodes: snap.nodes,
        edges: Array.isArray(snap.edges) ? snap.edges : [],
        sessionCount: Number(snap.sessionCount ?? snap.nodes.length),
      };
    }
  } catch {
    // Non-fatal; activity refreshes on next tick
  }
}

async function refreshStateAndActivityQuietly(): Promise<void> {
  try {
    const [stateSnap] = await Promise.all([shiftApi.getState(), fetchActivity()]);
    sessions.value = stateSnap.sessions ?? [];
    connections.value = stateSnap.connections ?? [];
    skills.value = stateSnap.skills ?? [];
    ensureDefaultConnectionSelected();
  } catch {
    // Keep existing UI state intact on transient refresh failure
  }
}

function ensureDefaultConnectionSelected(): void {
  if (
    draftConnectionId.value &&
    connections.value.some((c) => c.id === draftConnectionId.value)
  ) {
    return;
  }
  const availableFirst = connections.value.find((c) => c.available);
  const firstAny = connections.value[0];
  draftConnectionId.value = availableFirst?.id ?? firstAny?.id ?? '';
}

async function initializeWorkbench(): Promise<void> {
  initialLoading.value = true;
  loadError.value = null;
  isRestoringState = true;
  try {
    // Exchange #bootstrap=<token> first before issuing any GET requests
    await ensureBootstrapped();

    const [stateSnap, , savedView] = await Promise.all([
      shiftApi.getState(),
      fetchActivity(),
      viewStateSync.read<PersistedGlobalView>('view').catch(() => null),
    ]);

    sessions.value = stateSnap.sessions ?? [];
    connections.value = stateSnap.connections ?? [];
    skills.value = stateSnap.skills ?? [];
    ensureDefaultConnectionSelected();

    if (savedView) {
      if (savedView.theme === 'light' || savedView.theme === 'dark') {
        applyTheme(savedView.theme, false);
      }
      sidebarCollapsed.value = Boolean(savedView.sidebarCollapsed);
      const restoredMode: MainStageMode =
        savedView.stageMode === 'team' ? 'team' : 'conversation';
      isProgrammaticStageSwitch = true;
      stageMode.value = restoredMode;
      isProgrammaticStageSwitch = false;

      const matchedSession = savedView.activeSessionId
        ? (sessions.value.find((s) => s.id === savedView.activeSessionId) ?? null)
        : null;

      if (matchedSession && restoredMode === 'conversation') {
        await selectSession(matchedSession.id, {
          preserveStageMode: true,
          fromRestore: true,
        });
      } else {
        activeSessionId.value = matchedSession ? matchedSession.id : null;
        await switchDraftContext(restoredMode, activeSessionId.value);
      }
    } else {
      await switchDraftContext(stageMode.value, null);
    }
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : '无法加载工作台初始状态';
  } finally {
    isRestoringState = false;
    initialLoading.value = false;
    void nextTick(() => {
      resizeComposerTextarea();
      composerTextareaRef.value?.focus();
    });
  }
}

function disconnectActiveStream(): void {
  if (activeStream) {
    activeStream.dispose();
    activeStream = null;
  }
  wsState.value = 'closed';
}

async function selectSession(
  sessionId: string | null,
  options?: { preserveStageMode?: boolean; fromRestore?: boolean },
): Promise<void> {
  activePopup.value = null;

  const targetMode: MainStageMode = options?.preserveStageMode
    ? stageMode.value
    : 'conversation';

  if (
    sessionId !== null &&
    activeSessionId.value === sessionId &&
    stageMode.value === targetMode &&
    activeStream &&
    !options?.fromRestore
  ) {
    return;
  }

  sendError.value = null;
  pendingSubmission.value = null;

  const prevSessionId = activeSessionId.value;
  if (prevSessionId && prevSessionId !== sessionId && stageMode.value === 'conversation') {
    captureAndFlushScrollPosition(prevSessionId);
  }

  if (sessionId === null) {
    disconnectActiveStream();
    activeSessionId.value = null;
    isProgrammaticStageSwitch = true;
    stageMode.value = targetMode;
    isProgrammaticStageSwitch = false;
    resetTimelineAccumulator();
    diffData.value = null;
    selectedDiffFile.value = null;
    await switchDraftContext(targetMode, null);
    persistGlobalView(true);
    if (!options?.fromRestore) {
      void nextTick(() => composerTextareaRef.value?.focus());
    }
    return;
  }

  isHydratingScroll = true;
  disconnectActiveStream();
  activeSessionId.value = sessionId;
  isProgrammaticStageSwitch = true;
  stageMode.value = targetMode;
  isProgrammaticStageSwitch = false;
  loadingSessionId.value = sessionId;
  resetTimelineAccumulator();
  diffData.value = null;
  selectedDiffFile.value = null;
  stickToBottom.value = true;
  unreadBelow.value = false;
  persistGlobalView(true);

  try {
    const [snap, savedPosition] = await Promise.all([
      shiftApi.getSession(sessionId),
      viewStateSync.read<number>(`position:${sessionId}`).catch(() => null),
      switchDraftContext(targetMode, sessionId),
    ]);

    if (activeSessionId.value !== sessionId) {
      return;
    }
    upsertSessionLocal(snap.session);
    if (snap.session.connectionId === 'external' && currentDraftKey !== '') {
      await switchDraftContext(targetMode, sessionId);
    }

    reduceEventsIntoState(snap.events ?? [], timelineEntries.value, false);
    if (loadingSessionId.value === sessionId) {
      loadingSessionId.value = null;
    }

    await nextTick();
    await new Promise<void>((resolve) => {
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(() => resolve());
      } else {
        resolve();
      }
    });

    if (activeSessionId.value !== sessionId) {
      return;
    }

    const scrollEl = transcriptScrollRef.value;
    if (
      scrollEl &&
      typeof savedPosition === 'number' &&
      Number.isFinite(savedPosition) &&
      savedPosition >= 0
    ) {
      scrollEl.scrollTop = savedPosition;
      const dist = scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight;
      stickToBottom.value = dist <= 64;
    } else {
      scrollToBottom(true, false);
    }
    isHydratingScroll = false;

    // Subscribe both native and external sessions to SessionEventStream (after = highestSeq)
    activeStream = new SessionEventStream({
      sessionId,
      getLastSeq: () => highestSeq,
      onStateChange: (st) => {
        wsState.value = st;
      },
      onEvents: (batch) => {
        if (activeSessionId.value !== sessionId) {
          return;
        }
        const wasPinned = stickToBottom.value;
        reduceEventsIntoState(batch, timelineEntries.value, true);
        if (wasPinned) {
          void nextTick(() => scrollToBottom(false, false));
        } else {
          unreadBelow.value = true;
        }
      },
    });

    if (inspectorOpen.value && inspectorTab.value === 'diff' && snap.session.workspacePath) {
      void loadSessionDiff();
    }
  } catch (err) {
    isHydratingScroll = false;
    const msg = err instanceof Error ? err.message : '加载会话详情失败';
    pushToast(msg, 'fail');
  } finally {
    if (loadingSessionId.value === sessionId) {
      loadingSessionId.value = null;
    }
  }
}

function startNewDraft(options?: { workspacePath?: string | null; skillId?: string | null }): void {
  if (activeSessionId.value && stageMode.value === 'conversation') {
    captureAndFlushScrollPosition(activeSessionId.value);
  }
  disconnectActiveStream();
  activeSessionId.value = null;
  resetTimelineAccumulator();
  diffData.value = null;
  selectedDiffFile.value = null;
  sendError.value = null;
  pendingSubmission.value = null;
  if (options && 'workspacePath' in options) {
    draftWorkspacePath.value = options.workspacePath ?? null;
  }
  if (options && 'skillId' in options) {
    draftSkillId.value = options.skillId ?? null;
  }
  isProgrammaticStageSwitch = true;
  stageMode.value = 'conversation';
  isProgrammaticStageSwitch = false;
  persistGlobalView(true);
  void switchDraftContext('conversation', null).then(() => {
    composerTextareaRef.value?.focus();
    resizeComposerTextarea();
  });
}

// ── User Actions (Composer, Pickers, Approvals, Diff, Connections, Import) ──

async function handlePickOrAttachWorkspace(): Promise<void> {
  activePopup.value = null;
  try {
    const res = await shiftApi.pickWorkspace();
    if (!res.path) {
      return;
    }
    if (isContinuingSession.value && activeSession.value) {
      const updated = await shiftApi.attachWorkspace(activeSession.value.id, res.path);
      upsertSessionLocal(updated);
      pushToast(`已关联目录 ${getPathBasename(res.path)}`, 'done');
      if (isExternalSession.value) {
        inspectorTab.value = 'diff';
        inspectorOpen.value = true;
        void loadSessionDiff();
      } else if (inspectorOpen.value && inspectorTab.value === 'diff') {
        void loadSessionDiff();
      }
    } else {
      draftWorkspacePath.value = res.path;
      pushToast(`已选择目录 ${getPathBasename(res.path)}`, 'done');
    }
  } catch (err) {
    pushToast(err instanceof Error ? err.message : '选择目录失败', 'fail');
  }
}

function clearDraftWorkspace(): void {
  if (!isContinuingSession.value) {
    draftWorkspacePath.value = null;
  }
}

async function submitMessage(isRetry = false, forceInterrupt = false): Promise<void> {
  if (isSending.value || (isContinuingSession.value && isExternalSession.value)) {
    return;
  }

  const shouldInterrupt = Boolean(
    forceInterrupt || (isContinuingSession.value && isSessionBusy.value),
  );

  const submission =
    isRetry && pendingSubmission.value
      ? pendingSubmission.value
      : {
          text: draftText.value.trim(),
          requestId: createUuid(),
          ...(shouldInterrupt ? { interrupt: true } : {}),
        };

  if (!submission.text) {
    return;
  }

  if (!isContinuingSession.value && !draftConnectionId.value) {
    showConnectionsModal.value = true;
    pushToast('请先选择或添加一个模型连接', 'fail');
    return;
  }

  isSending.value = true;
  sendError.value = null;
  pendingSubmission.value = submission;
  const originDraftKey = currentDraftKey;

  try {
    let targetSession = isContinuingSession.value ? activeSession.value : null;

    if (!targetSession) {
      disconnectActiveStream();
      const created = await shiftApi.createSession({
        connectionId: draftConnectionId.value,
        workspacePath: draftWorkspacePath.value ?? undefined,
        skillId: draftSkillId.value ?? undefined,
        mode: draftMode.value,
      });
      upsertSessionLocal(created);
      activeSessionId.value = created.id;
      if (stageMode.value === 'conversation') {
        currentDraftKey = `draft:${created.id}`;
      }
      persistGlobalView(true);
      resetTimelineAccumulator();
      targetSession = created;

      activeStream = new SessionEventStream({
        sessionId: created.id,
        getLastSeq: () => highestSeq,
        onStateChange: (st) => {
          wsState.value = st;
        },
        onEvents: (batch) => {
          if (activeSessionId.value !== created.id) {
            return;
          }
          const wasPinned = stickToBottom.value;
          reduceEventsIntoState(batch, timelineEntries.value, true);
          if (wasPinned) {
            void nextTick(() => scrollToBottom(false, false));
          } else {
            unreadBelow.value = true;
          }
        },
      });
    }

    await shiftApi.sendMessage(
      targetSession.id,
      submission.text,
      submission.requestId,
      submission.interrupt,
    );

    // Clear draft only after server accepted the message, and clear persisted draft keys
    isHydratingDraft = true;
    if (!isRetry) {
      draftText.value = '';
    } else if (draftText.value.trim() === submission.text) {
      draftText.value = '';
    }
    isHydratingDraft = false;

    if (originDraftKey) {
      viewStateSync.scheduleWrite(originDraftKey, null, 0);
    }
    if (currentDraftKey && currentDraftKey !== originDraftKey) {
      viewStateSync.scheduleWrite(
        currentDraftKey,
        draftText.value.length > 0 ? draftText.value : null,
        0,
      );
    }
    viewStateSync.scheduleWrite(`position:${targetSession.id}`, null, 0);

    pendingSubmission.value = null;
    updateSessionStatusLocal(targetSession.id, 'running', Date.now());
    stickToBottom.value = true;

    if (stageMode.value === 'team') {
      await fetchActivity();
      const spawned = effectiveActivityNodes.value.find((n) => n.sessionId === targetSession!.id);
      selectedActorNodeId.value = spawned ? spawned.id : null;
      if (spawned) {
        void loadActorPeek(targetSession.id);
      }
    } else {
      void nextTick(() => {
        resizeComposerTextarea();
        scrollToBottom(true, false);
      });
    }
  } catch (err) {
    // Preserve user input on send failure; if session was already created, migrate draft to it
    const preservedText = draftText.value || submission.text;
    if (currentDraftKey && currentDraftKey !== originDraftKey) {
      if (originDraftKey === 'draft:new') {
        viewStateSync.scheduleWrite('draft:new', null, 0);
      }
      viewStateSync.scheduleWrite(currentDraftKey, preservedText, 0);
    } else if (currentDraftKey) {
      viewStateSync.scheduleWrite(currentDraftKey, preservedText, 0);
    }

    const message =
      err instanceof ShiftApiError
        ? err.message
        : err instanceof Error
          ? err.message
          : '发送失败，请重试';
    sendError.value = message;
  } finally {
    isSending.value = false;
  }
}

async function handleCancelSession(): Promise<void> {
  if (!activeSession.value || isCancelling.value) {
    return;
  }
  isCancelling.value = true;
  try {
    await shiftApi.cancelSession(activeSession.value.id);
  } catch (err) {
    pushToast(err instanceof Error ? err.message : '取消任务失败', 'fail');
  } finally {
    isCancelling.value = false;
  }
}

async function handleApprovalDecision(approvalId: string, allow: boolean): Promise<void> {
  if (!activeSession.value || submittingApprovals[approvalId]) {
    return;
  }
  submittingApprovals[approvalId] = true;
  try {
    await shiftApi.resolveApproval(activeSession.value.id, approvalId, allow);
    const idx = timelineEntries.value.findIndex(
      (e) => e.type === 'approval' && e.approvalId === approvalId,
    );
    if (idx !== -1 && timelineEntries.value[idx].type === 'approval') {
      const prev = timelineEntries.value[idx] as Extract<TimelineEntry, { type: 'approval' }>;
      timelineEntries.value[idx] = {
        ...prev,
        decision: allow,
        resolvedAt: Date.now(),
      };
    }
  } catch (err) {
    pushToast(err instanceof Error ? err.message : '提交审批结果失败', 'fail');
  } finally {
    submittingApprovals[approvalId] = false;
  }
}

async function loadSessionDiff(): Promise<void> {
  if (!activeSession.value) {
    return;
  }
  diffLoading.value = true;
  diffError.value = null;
  try {
    const d = await shiftApi.getSessionDiff(activeSession.value.id);
    diffData.value = d;
    reviewBaseInput.value = d.comparisonRef ?? '';
    if (selectedDiffFile.value && !d.files.some((f) => f.path === selectedDiffFile.value)) {
      selectedDiffFile.value = null;
    }
  } catch (err) {
    diffError.value = err instanceof Error ? err.message : '读取工作区变更失败';
  } finally {
    diffLoading.value = false;
  }
}

async function handleSetReviewBase(refValue: string | null): Promise<void> {
  if (!activeSession.value || settingReviewBase.value) {
    return;
  }
  const clean = typeof refValue === 'string' && refValue.trim().length > 0 ? refValue.trim() : null;
  settingReviewBase.value = true;
  diffError.value = null;
  try {
    const d = await shiftApi.setReviewBase(activeSession.value.id, clean);
    diffData.value = d;
    reviewBaseInput.value = d.comparisonRef ?? '';
    if (selectedDiffFile.value && !d.files.some((f) => f.path === selectedDiffFile.value)) {
      selectedDiffFile.value = null;
    }
    pushToast(clean ? `已将比较基线设为 ${clean}` : '已恢复默认随当前 HEAD 比较', 'done');
  } catch (err) {
    pushToast(err instanceof Error ? err.message : '设置比较基线失败', 'fail');
  } finally {
    settingReviewBase.value = false;
  }
}

function openInspector(tab: InspectorTab): void {
  if (inspectorOpen.value && inspectorTab.value === tab) {
    inspectorOpen.value = false;
    return;
  }
  inspectorTab.value = tab;
  inspectorOpen.value = true;
  if (tab === 'diff' && activeSession.value) {
    void loadSessionDiff();
  }
}

async function handleApplyIsolatedDiff(): Promise<void> {
  if (
    !activeSession.value ||
    activeSession.value.mode !== 'isolated' ||
    !diffData.value?.baseline ||
    applyingDiff.value
  ) {
    return;
  }
  applyingDiff.value = true;
  try {
    const res = await shiftApi.applySessionDiff(activeSession.value.id, diffData.value.baseline);
    if (res.applied) {
      pushToast('已将隔离工作树改动应用到主工作区', 'done');
      void loadSessionDiff();
    } else {
      pushToast('未能应用改动，请检查工作区是否有冲突', 'fail');
    }
  } catch (err) {
    pushToast(err instanceof Error ? err.message : '应用补丁失败', 'fail');
  } finally {
    applyingDiff.value = false;
  }
}

async function handleReviewDiffFile(filePath: string): Promise<void> {
  if (!activeSession.value || !diffData.value?.baseline || reviewingFile.value) {
    return;
  }
  reviewingFile.value = filePath;
  try {
    const ev = await shiftApi.reviewFile(
      activeSession.value.id,
      filePath,
      diffData.value.baseline,
    );
    reduceEventsIntoState([ev], timelineEntries.value, true);
    pushToast(`已标为已审 ${getPathBasename(filePath)}`, 'done');
  } catch (err) {
    pushToast(err instanceof Error ? err.message : '标记已审失败', 'fail');
  } finally {
    reviewingFile.value = null;
  }
}

async function handleRevealArtifact(resultSeq: number): Promise<void> {
  if (!activeSession.value || isExternalSession.value || revealingArtifactSeq.value !== null) {
    return;
  }
  revealingArtifactSeq.value = resultSeq;
  try {
    const artifact = await shiftApi.getArtifact(activeSession.value.id, resultSeq);
    if (!artifact?.path) {
      pushToast('未找到该工具回执对应的产物路径', 'fail');
      return;
    }
    if (!window.shiftDesktop?.revealInFolder) {
      pushToast('当前环境不支持调用系统资源管理器定位文件', 'fail');
      return;
    }
    const ok = await window.shiftDesktop.revealInFolder(artifact.path);
    if (!ok) {
      pushToast(
        `无法在文件夹中显示：${artifact.relativePath || artifact.path}（文件可能已被移动或删除）`,
        'fail',
      );
      return;
    }
    if (artifact.matchesReceipt === false) {
      pushToast(
        `已定位 ${artifact.relativePath || getPathBasename(artifact.path)}（内容在生成后已有更新）`,
        'neutral',
      );
    }
  } catch (err) {
    pushToast(err instanceof Error ? err.message : '查询产物路径失败', 'fail');
  } finally {
    revealingArtifactSeq.value = null;
  }
}

async function handleImportTranscript(): Promise<void> {
  activePopup.value = null;
  try {
    const imported = await shiftApi.importTranscript();
    if (!imported) {
      return;
    }
    upsertSessionLocal(imported);
    pushToast(`已导入会话记录 ${imported.title || ''}`, 'done');
    await selectSession(imported.id);
    void fetchActivity();
  } catch (err) {
    pushToast(err instanceof Error ? err.message : '导入会话记录失败', 'fail');
  }
}

function handleRunnerKindChange(kind: OfficialRunnerKind): void {
  runnerForm.kind = kind;
  if (
    !runnerForm.label ||
    runnerForm.label.endsWith('本地代理')
  ) {
    const names: Record<OfficialRunnerKind, string> = {
      codex: 'Codex 本地代理',
      claude: 'Claude 本地代理',
      antigravity: 'Antigravity 本地代理',
    };
    runnerForm.label = names[kind];
  }
}

async function submitNewConnection(): Promise<void> {
  if (connSubmitting.value) {
    return;
  }
  connFormError.value = null;
  connSubmitting.value = true;

  try {
    let created: Connection;
    if (connFormTab.value === 'runner') {
      if (!runnerForm.label.trim()) {
        connFormError.value = '请填写连接显示名称';
        connSubmitting.value = false;
        return;
      }
      created = await shiftApi.createConnection({
        kind: runnerForm.kind,
        label: runnerForm.label.trim(),
        model: runnerForm.model.trim() || undefined,
      });
    } else {
      if (!apiForm.label.trim() || !apiForm.baseUrl.trim() || !apiForm.model.trim()) {
        connFormError.value = '请填写完整的名称、Base URL 与模型标识';
        connSubmitting.value = false;
        return;
      }
      created = await shiftApi.createConnection({
        kind: 'openai-compatible',
        label: apiForm.label.trim(),
        baseUrl: apiForm.baseUrl.trim(),
        model: apiForm.model.trim(),
        ...(apiForm.authMode === 'apiKey' && apiForm.apiKey.trim()
          ? { apiKey: apiForm.apiKey.trim() }
          : {}),
        ...(apiForm.authMode === 'envName' && apiForm.envName.trim()
          ? { envName: apiForm.envName.trim() }
          : {}),
      });
    }

    const existingIdx = connections.value.findIndex((c) => c.id === created.id);
    if (existingIdx !== -1) {
      connections.value[existingIdx] = created;
    } else {
      connections.value.push(created);
    }
    draftConnectionId.value = created.id;
    apiForm.apiKey = '';
    pushToast(`已添加连接 ${created.label}`, 'done');
  } catch (err) {
    connFormError.value = err instanceof Error ? err.message : '保存连接失败';
  } finally {
    connSubmitting.value = false;
  }
}

// ── Team Canvas Actor Inspection ────────────────────────────────────────────

async function loadActorPeek(sessionId: string): Promise<void> {
  peekLoading.value = true;
  try {
    const snap = await shiftApi.getSession(sessionId);
    const events = snap.events ?? [];
    for (const ev of events) {
      if (ev.kind === 'usage' && ev.data) {
        const prev = sessionUsageById[sessionId];
        sessionUsageById[sessionId] = {
          inputTokens:
            typeof ev.data.inputTokens === 'number'
              ? ev.data.inputTokens
              : (prev?.inputTokens ?? null),
          outputTokens:
            typeof ev.data.outputTokens === 'number'
              ? ev.data.outputTokens
              : (prev?.outputTokens ?? null),
          latestTokensPerSecond:
            typeof ev.data.tokensPerSecond === 'number'
              ? ev.data.tokensPerSecond
              : (prev?.latestTokensPerSecond ?? null),
          source: ev.data.source ?? prev?.source ?? null,
          updatedAt: ev.at,
        };
      }
    }
    if (
      selectedActor.value &&
      selectedActor.value.sessionId === sessionId
    ) {
      peekEvents.value = reducePeekSnapshot(events);
    }
  } catch {
    peekEvents.value = [];
  } finally {
    peekLoading.value = false;
  }
}

function handleClickActorNode(node: ActivityNode): void {
  if (selectedActorNodeId.value === node.id) {
    void selectSession(node.sessionId);
    return;
  }
  selectedActorNodeId.value = node.id;
  peekEvents.value = [];
  void loadActorPeek(node.sessionId);
}

// ── UI Scroll, Copy, Resize & Keyboard Shortcuts ────────────────────────────

function handleTranscriptScroll(): void {
  const el = transcriptScrollRef.value;
  if (!el) {
    return;
  }
  const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
  stickToBottom.value = distanceFromBottom <= 64;
  if (stickToBottom.value) {
    unreadBelow.value = false;
  }
  if (!isRestoringState && !isHydratingScroll && activeSessionId.value && stageMode.value === 'conversation') {
    const pos = stickToBottom.value ? null : Math.max(0, Math.round(el.scrollTop));
    viewStateSync.scheduleWrite(`position:${activeSessionId.value}`, pos, 220);
  }
}

function scrollToBottom(instant = false, persistPosition = true): void {
  const el = transcriptScrollRef.value;
  if (!el) {
    return;
  }
  el.scrollTo({
    top: el.scrollHeight,
    behavior: instant ? 'auto' : 'smooth',
  });
  stickToBottom.value = true;
  unreadBelow.value = false;
  if (persistPosition && !isRestoringState && !isHydratingScroll && activeSessionId.value) {
    viewStateSync.scheduleWrite(`position:${activeSessionId.value}`, null, 0);
  }
}

function handleComposerBlur(): void {
  if (!isRestoringState && !isHydratingDraft && currentDraftKey) {
    viewStateSync.scheduleWrite(
      currentDraftKey,
      draftText.value.length > 0 ? draftText.value : null,
      0,
    );
  }
}

function resizeComposerTextarea(): void {
  const el = composerTextareaRef.value;
  if (!el) {
    return;
  }
  el.style.height = 'auto';
  const nextHeight = Math.min(200, Math.max(44, el.scrollHeight));
  el.style.height = `${nextHeight}px`;
}

function handleComposerKeydown(e: KeyboardEvent): void {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    const shouldInterrupt = Boolean(isContinuingSession.value && isSessionBusy.value);
    void submitMessage(false, shouldInterrupt);
  }
}

async function copyCodeSnippet(code: string, key: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(code);
    copiedCodeKey.value = key;
    setTimeout(() => {
      if (copiedCodeKey.value === key) {
        copiedCodeKey.value = null;
      }
    }, 1600);
  } catch {
    pushToast('复制代码失败', 'fail');
  }
}

function revealWorkspaceInExplorer(pathStr: string | null): void {
  if (!pathStr) {
    return;
  }
  void window.shiftDesktop?.revealInFolder(pathStr);
}

function togglePopup(kind: Exclude<PopupMenuKind, null>): void {
  activePopup.value = activePopup.value === kind ? null : kind;
}

function renderMarkdownCached(text: string): MarkdownNode[] {
  return parseMarkdownBlocks(text);
}

function closeActivePopupAndRestoreFocus(): void {
  const closed = activePopup.value;
  activePopup.value = null;
  if (closed === 'connection') {
    connectionTriggerRef.value?.focus();
  } else if (closed === 'mode') {
    modeTriggerRef.value?.focus();
  } else if (closed === 'skill') {
    skillTriggerRef.value?.focus();
  }
}

function handleGlobalKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    if (activePopup.value) {
      e.preventDefault();
      closeActivePopupAndRestoreFocus();
      return;
    }
    if (showConnectionsModal.value) {
      showConnectionsModal.value = false;
      return;
    }
    if (selectedActorNodeId.value && stageMode.value === 'team') {
      selectedActorNodeId.value = null;
      return;
    }
  }

  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key === '/') {
    if (!(activeSession.value && stageMode.value === 'conversation')) {
      e.preventDefault();
      if (activePopup.value === 'connection') {
        closeActivePopupAndRestoreFocus();
      } else {
        activePopup.value = 'connection';
      }
    }
    return;
  }

  if (mod && e.key.toLowerCase() === 'n') {
    e.preventDefault();
    startNewDraft();
  } else if (mod && e.key.toLowerCase() === 'b') {
    e.preventDefault();
    sidebarCollapsed.value = !sidebarCollapsed.value;
  } else if (mod && e.shiftKey && e.key.toLowerCase() === 'm') {
    e.preventDefault();
    stageMode.value = stageMode.value === 'team' ? 'conversation' : 'team';
  }
}

function handleGlobalPointerDown(e: MouseEvent): void {
  if (!activePopup.value) {
    return;
  }
  const target = e.target as HTMLElement | null;
  if (target && !target.closest('.popup-anchor')) {
    activePopup.value = null;
  }
}

function handleVisibilityChange(): void {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    flushAllPersistedStateNow();
  }
}

watch(draftText, (val) => {
  if (isRestoringState || isHydratingDraft || !currentDraftKey) {
    return;
  }
  viewStateSync.scheduleWrite(currentDraftKey, val.length > 0 ? val : null, 180);
});

watch(sidebarCollapsed, () => {
  if (!isRestoringState) {
    persistGlobalView(true);
  }
});

watch(stageMode, (mode, prevMode) => {
  if (mode === 'team') {
    void fetchActivity();
  }
  if (isRestoringState || isProgrammaticStageSwitch || mode === prevMode) {
    return;
  }
  if (prevMode === 'conversation' && activeSessionId.value) {
    captureAndFlushScrollPosition(activeSessionId.value);
  }
  persistGlobalView(true);
  if (
    mode === 'conversation' &&
    activeSessionId.value &&
    timelineEntries.value.length === 0 &&
    loadingSessionId.value !== activeSessionId.value
  ) {
    void selectSession(activeSessionId.value, {
      preserveStageMode: true,
      fromRestore: true,
    });
  } else {
    void switchDraftContext(mode, activeSessionId.value);
  }
});

// ── Lifecycle ───────────────────────────────────────────────────────────────

onMounted(() => {
  let savedTheme: 'light' | 'dark' | null = null;
  try {
    const raw = localStorage.getItem('shift-desktop-theme');
    if (raw === 'light' || raw === 'dark') {
      savedTheme = raw;
    }
  } catch {
    savedTheme = null;
  }
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  applyTheme(savedTheme ?? (prefersDark ? 'dark' : 'light'), false);

  window.addEventListener('keydown', handleGlobalKeydown);
  window.addEventListener('pointerdown', handleGlobalPointerDown);
  window.addEventListener('blur', flushAllPersistedStateNow);
  window.addEventListener('pagehide', flushAllPersistedStateNow);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  if (window.shiftDesktop?.onActivateSession) {
    unsubscribeActivateSession = window.shiftDesktop.onActivateSession((sid) => {
      void selectSession(sid);
    });
  }

  void initializeWorkbench();

  activityPollTimer = setInterval(() => {
    if (stageMode.value === 'team' || runningAgentCount.value > 0) {
      void fetchActivity();
    }
  }, 2600);
});

onBeforeUnmount(() => {
  flushAllPersistedStateNow();
  disconnectActiveStream();
  if (activityPollTimer) {
    clearInterval(activityPollTimer);
    activityPollTimer = null;
  }
  if (unsubscribeActivateSession) {
    unsubscribeActivateSession();
    unsubscribeActivateSession = null;
  }
  window.removeEventListener('keydown', handleGlobalKeydown);
  window.removeEventListener('pointerdown', handleGlobalPointerDown);
  window.removeEventListener('blur', flushAllPersistedStateNow);
  window.removeEventListener('pagehide', flushAllPersistedStateNow);
  document.removeEventListener('visibilitychange', handleVisibilityChange);
});
</script>

<template>
  <div class="workbench-shell" :data-sidebar-collapsed="sidebarCollapsed">
    <!-- ── Left Navigation & Sessions Rail ────────────────────────────── -->
    <aside
      v-if="!sidebarCollapsed"
      class="sidebar-rail"
      aria-label="工作台导航与历史会话"
    >
      <div class="sidebar-top drag-region">
        <div class="brand-lockup no-drag">
          <svg
            class="brand-mark"
            width="18"
            height="18"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
          >
            <rect x="2" y="2" width="16" height="16" rx="4.5" stroke="currentColor" stroke-width="1.6" />
            <path
              d="M7 7.2H13M7 7.2L6.2 10H13.8L13 12.8H7"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span class="brand-name">Shift</span>
        </div>

        <button
          type="button"
          class="icon-btn interactive no-drag"
          title="收起侧栏 (Ctrl+B)"
          aria-label="收起侧栏"
          :aria-expanded="!sidebarCollapsed"
          @click="sidebarCollapsed = true"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <rect x="2" y="2.5" width="12" height="11" rx="2" stroke="currentColor" stroke-width="1.35" />
            <rect x="2.6" y="3.1" width="3.4" height="9.8" rx="1" fill="currentColor" opacity="0.28" />
            <line x1="6" y1="2.5" x2="6" y2="13.5" stroke="currentColor" stroke-width="1.35" />
          </svg>
        </button>
      </div>

      <!-- Mode Switcher: Conversation vs Spatial Team -->
      <div class="sidebar-switcher" role="tablist" aria-label="主视图切换">
        <button
          type="button"
          role="tab"
          :aria-selected="stageMode === 'conversation'"
          class="seg-btn interactive"
          :class="{ 'seg-btn--active': stageMode === 'conversation' }"
          @click="stageMode = 'conversation'"
        >
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M3 3.5H13C13.55 3.5 14 3.95 14 4.5V10.5C14 11.05 13.55 11.5 13 11.5H6L3 13.8V4.5C3 3.95 3.45 3.5 3 3.5Z"
              stroke="currentColor"
              stroke-width="1.35"
              stroke-linejoin="round"
            />
          </svg>
          <span>对话</span>
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="stageMode === 'team'"
          class="seg-btn interactive"
          :class="{ 'seg-btn--active': stageMode === 'team' }"
          @click="stageMode = 'team'"
        >
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="4" cy="8" r="2" stroke="currentColor" stroke-width="1.35" />
            <circle cx="12" cy="4.5" r="2" stroke="currentColor" stroke-width="1.35" />
            <circle cx="12" cy="11.5" r="2" stroke="currentColor" stroke-width="1.35" />
            <path d="M5.8 7.2L10.2 5.3M5.8 8.8L10.2 10.7" stroke="currentColor" stroke-width="1.3" />
          </svg>
          <span>并行工作</span>
          <span v-if="runningAgentCount > 0" class="seg-live-count">{{ runningAgentCount }}</span>
        </button>
      </div>

      <div class="sidebar-new-wrap">
        <button
          type="button"
          class="new-session-btn interactive"
          :class="{ 'new-session-btn--current': activeSessionId === null && stageMode === 'conversation' }"
          @click="startNewDraft()"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M8 3.2V12.8M3.2 8H12.8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
          </svg>
          <span>新建任务</span>
          <kbd class="kbd-hint">Ctrl+N</kbd>
        </button>
      </div>

      <!-- Persisted Sessions List -->
      <div class="sessions-scroll" role="list" aria-label="会话列表">
        <div v-if="initialLoading" class="sidebar-skeleton-list" aria-busy="true">
          <div class="skeleton-row"></div>
          <div class="skeleton-row"></div>
          <div class="skeleton-row"></div>
        </div>

        <div v-else-if="sortedSessions.length === 0" class="sidebar-empty">
          暂无历史会话，直接在右侧输入目标即可开始
        </div>

        <button
          v-for="sess in sortedSessions"
          :key="sess.id"
          type="button"
          role="listitem"
          class="session-row interactive"
          :class="{
            'session-row--active': activeSessionId === sess.id && stageMode === 'conversation',
          }"
          @click="selectSession(sess.id)"
        >
          <span
            class="session-dot"
            :data-tone="getSessionStatusMeta(sess.status).tone"
            :class="{
              'vital-dot--live': sess.status === 'running',
            }"
            :title="getSessionStatusMeta(sess.status).label"
          ></span>
          <span class="session-row-body">
            <span class="session-row-title">{{ sess.title || '未命名任务' }}</span>
            <span class="session-row-meta">
              <span v-if="sess.connectionId === 'external'" class="meta-tag">导入记录</span>
              <span v-else-if="sess.workspacePath" class="meta-folder">
                {{ getPathBasename(sess.workspacePath) }}
              </span>
              <span v-if="sess.mode !== 'ask'" class="meta-tag">{{ getModeMeta(sess.mode).shortLabel }}</span>
              <span class="meta-time">{{ formatRelativeTime(sess.updatedAt) }}</span>
            </span>
          </span>
        </button>
      </div>

      <!-- Sidebar Footer Actions -->
      <div class="sidebar-footer">
        <button
          type="button"
          class="footer-action interactive"
          title="配置模型连接 (Codex / Claude / Antigravity / API)"
          @click="showConnectionsModal = true"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M5.5 6.5V4.2M10.5 6.5V4.2M3.5 6.5H12.5V8.5C12.5 10.7 10.7 12.5 8.5 12.5H7.5C5.3 12.5 3.5 10.7 3.5 8.5V6.5ZM8 12.5V14.5"
              stroke="currentColor"
              stroke-width="1.35"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span>连接 ({{ connections.length }})</span>
        </button>

        <button
          type="button"
          class="footer-action interactive"
          title="导入本地 Codex / Claude JSONL 会话记录"
          @click="handleImportTranscript"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M8 2.8V10.2M8 10.2L5.3 7.5M8 10.2L10.7 7.5M3 12.8H13"
              stroke="currentColor"
              stroke-width="1.35"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span>导入</span>
        </button>

        <button
          type="button"
          class="icon-btn interactive"
          :title="theme === 'dark' ? '切换为浅色外观' : '切换为深色外观'"
          :aria-label="theme === 'dark' ? '切换为浅色外观' : '切换为深色外观'"
          @click="toggleTheme"
        >
          <svg v-if="theme === 'dark'" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="8" cy="8" r="3.1" stroke="currentColor" stroke-width="1.35" />
            <path
              d="M8 1.8V3.1M8 12.9V14.2M1.8 8H3.1M12.9 8H14.2M3.6 3.6L4.5 4.5M11.5 11.5L12.4 12.4M12.4 3.6L11.5 4.5M4.5 11.5L3.6 12.4"
              stroke="currentColor"
              stroke-width="1.35"
              stroke-linecap="round"
            />
          </svg>
          <svg v-else width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M12.8 9.8C11.9 10.2 10.9 10.4 9.8 10.2C7.4 9.8 5.8 7.6 6.1 5.2C6.2 4.2 6.7 3.3 7.4 2.7C4.8 3 2.9 5.3 3.1 8C3.3 10.7 5.6 12.8 8.3 12.8C10.3 12.8 12 11.6 12.8 9.8Z"
              stroke="currentColor"
              stroke-width="1.35"
              stroke-linejoin="round"
            />
          </svg>
        </button>
      </div>
    </aside>

    <!-- ── Main Workspace Column ──────────────────────────────────────── -->
    <div class="main-column">
      <!-- Top Window Header (aligned with Windows caption overlay clearance) -->
      <header class="topbar drag-region">
        <div class="topbar-left no-drag">
          <button
            v-if="sidebarCollapsed"
            type="button"
            class="icon-btn interactive"
            title="展开侧栏 (Ctrl+B)"
            aria-label="展开侧栏"
            :aria-expanded="!sidebarCollapsed"
            @click="sidebarCollapsed = false"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <rect x="2" y="2.5" width="12" height="11" rx="2" stroke="currentColor" stroke-width="1.35" />
              <line x1="6" y1="2.5" x2="6" y2="13.5" stroke="currentColor" stroke-width="1.35" />
            </svg>
          </button>

          <button
            v-if="sidebarCollapsed"
            type="button"
            class="btn btn-ghost interactive"
            @click="stageMode = stageMode === 'team' ? 'conversation' : 'team'"
          >
            {{ stageMode === 'team' ? '返回对话' : '并行工作' }}
          </button>

          <template v-if="stageMode === 'team'">
            <h1 class="topbar-title">并行工作拓扑</h1>
            <span class="status-pill" :data-tone="runningAgentCount > 0 ? 'run' : 'neutral'">
              <span
                class="vital-dot"
                :class="{ 'vital-dot--live': runningAgentCount > 0 }"
              ></span>
              {{
                runningAgentCount > 0
                  ? `${runningAgentCount} 个代理运行中`
                  : `${effectiveActivityNodes.length} 个已记录任务`
              }}
            </span>
          </template>

          <template v-else>
            <h1 class="topbar-title">
              {{ activeSession ? activeSession.title || '未命名任务' : '新任务' }}
            </h1>

            <span
              v-if="activeSession"
              class="status-pill"
              :data-tone="getSessionStatusMeta(activeSession.status).tone"
            >
              <span
                v-if="activeSession.status === 'running'"
                class="vital-dot vital-dot--live"
              ></span>
              {{ getSessionStatusMeta(activeSession.status).label }}
            </span>

            <span v-if="isExternalSession" class="readonly-badge">外部记录 · 只读</span>

            <span
              v-if="wsState === 'reconnecting' && activeSession"
              class="reconnect-indicator"
            >
              实时流重连中…
            </span>
          </template>
        </div>

        <div class="topbar-right no-drag">
          <!-- Supplied Live Telemetry (never fabricated; marks estimated rate + source) -->
          <div
            v-if="
              stageMode === 'conversation' &&
              (formatRateDisplay(sessionUsage.latestTokensPerSecond, sessionUsage.source) ||
                formatTokenCount(sessionUsage.outputTokens))
            "
            class="telemetry-strip"
            :title="formatRateTooltip(sessionUsage.source)"
          >
            <span
              v-if="formatRateDisplay(sessionUsage.latestTokensPerSecond, sessionUsage.source)"
              class="telemetry-rate"
            >
              {{ formatRateDisplay(sessionUsage.latestTokensPerSecond, sessionUsage.source) }}
            </span>
            <span v-if="formatTokenCount(sessionUsage.outputTokens)" class="telemetry-tokens">
              <template v-if="formatTokenCount(sessionUsage.inputTokens)">
                入 {{ formatTokenCount(sessionUsage.inputTokens) }} ·
              </template>
              出 {{ formatTokenCount(sessionUsage.outputTokens) }}
            </span>
          </div>

          <!-- Workspace Directory Pill (also allowed on external sessions to inspect diffs) -->
          <template v-if="stageMode === 'conversation'">
            <div v-if="effectiveWorkspacePath" class="workspace-chip">
              <button
                type="button"
                class="workspace-chip-open interactive"
                :title="`在资源管理器中查看: ${effectiveWorkspacePath}`"
                @click="revealWorkspaceInExplorer(effectiveWorkspacePath)"
              >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path
                    d="M2.2 4.5C2.2 3.95 2.65 3.5 3.2 3.5H6.3L7.6 5H12.8C13.35 5 13.8 5.45 13.8 6V11.8C13.8 12.35 13.35 12.8 12.8 12.8H3.2C2.65 12.8 2.2 12.35 2.2 11.8V4.5Z"
                    stroke="currentColor"
                    stroke-width="1.3"
                    stroke-linejoin="round"
                  />
                </svg>
                <span>{{ getPathBasename(effectiveWorkspacePath) }}</span>
              </button>
              <button
                type="button"
                class="workspace-chip-switch interactive"
                title="更换关联目录"
                aria-label="更换关联目录"
                @click="handlePickOrAttachWorkspace"
              >
                更换
              </button>
            </div>
            <button
              v-else
              type="button"
              class="btn btn-ghost interactive"
              title="关联本地文件夹或 Git 仓库（可选）"
              @click="handlePickOrAttachWorkspace"
            >
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M2.2 4.5C2.2 3.95 2.65 3.5 3.2 3.5H6.3L7.6 5H12.8C13.35 5 13.8 5.45 13.8 6V11.8C13.8 12.35 13.35 12.8 12.8 12.8H3.2C2.65 12.8 2.2 12.35 2.2 11.8V4.5Z"
                  stroke="currentColor"
                  stroke-width="1.3"
                  stroke-linejoin="round"
                />
              </svg>
              <span>关联目录</span>
            </button>

            <!-- Plan & Usage Inspector Button -->
            <button
              v-if="activeSession && (planSummary || sessionUsage.updatedAt)"
              type="button"
              class="btn btn-ghost interactive"
              :class="{ 'topbar-toggle--active': inspectorOpen && inspectorTab === 'plan' }"
              @click="openInspector('plan')"
            >
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M3 4.5H13M3 8H13M3 11.5H9.5"
                  stroke="currentColor"
                  stroke-width="1.35"
                  stroke-linecap="round"
                />
              </svg>
              <span>
                进度{{ planSummary ? ` ${planSummary.completed}/${planSummary.total}` : '' }}
              </span>
            </button>

            <!-- Diff / Git Inspector Button -->
            <button
              v-if="activeSession && activeSession.workspacePath"
              type="button"
              class="btn btn-ghost interactive"
              :class="{ 'topbar-toggle--active': inspectorOpen && inspectorTab === 'diff' }"
              @click="openInspector('diff')"
            >
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M5 3.5V12.5M5 5.5H9.5C10.6 5.5 11.5 6.4 11.5 7.5V12.5"
                  stroke="currentColor"
                  stroke-width="1.35"
                  stroke-linecap="round"
                />
                <circle cx="5" cy="3.5" r="1.4" stroke="currentColor" stroke-width="1.3" />
                <circle cx="11.5" cy="12.5" r="1.4" stroke="currentColor" stroke-width="1.3" />
              </svg>
              <span>变更</span>
            </button>
          </template>

          <button
            v-if="stageMode === 'team'"
            type="button"
            class="btn btn-ghost interactive"
            title="立即刷新拓扑快照"
            @click="fetchActivity"
          >
            刷新
          </button>

          <!-- Clearance spacer for Windows native caption controls -->
          <div class="win-controls-spacer" aria-hidden="true"></div>
        </div>
      </header>

      <!-- Load Failure Banner -->
      <div v-if="loadError" class="surface-error-banner" role="alert">
        <span>{{ loadError }}</span>
        <button type="button" class="btn btn-secondary interactive" @click="initializeWorkbench">
          重试连接
        </button>
      </div>

      <!-- ── Stage Body: Spatial Team View OR Conversation View ───────── -->
      <div class="stage-body">
        <!-- ============================================================ -->
        <!-- 1. SPATIAL LIVE TEAM / PARALLEL ACTIVITY CANVAS              -->
        <!-- ============================================================ -->
        <section
          v-if="stageMode === 'team'"
          class="team-stage"
          aria-label="代理团队与并行任务拓扑"
        >
          <div class="team-canvas-scroll">
            <div v-if="effectiveActivityNodes.length === 0" class="team-empty-state">
              <div class="team-empty-glyph" aria-hidden="true">
                <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
                  <circle cx="9" cy="18" r="4" stroke="currentColor" stroke-width="1.6" />
                  <circle cx="27" cy="10" r="4" stroke="currentColor" stroke-width="1.6" />
                  <circle cx="27" cy="26" r="4" stroke="currentColor" stroke-width="1.6" />
                  <path
                    d="M12.8 16.3L23.2 11.7M12.8 19.7L23.2 24.3"
                    stroke="currentColor"
                    stroke-width="1.5"
                    stroke-dasharray="3 3"
                  />
                </svg>
              </div>
              <h2 class="empty-heading">尚无运行或已记录的代理任务</h2>
              <p class="empty-sub">
                在下方输入框直接交代第一个目标，或导入已有的本地 Codex / Claude 会话记录，真实代理与目录协作关系将实时呈现在此画布
              </p>
            </div>

            <div
              v-else
              class="spatial-board"
              :style="{
                width: `${teamGraph.canvasWidth}px`,
                height: `${teamGraph.canvasHeight}px`,
              }"
            >
              <!-- Workspace Studio Zones -->
              <div
                v-for="zone in teamGraph.zones"
                :key="zone.key"
                class="workspace-zone-frame"
                :class="{ 'workspace-zone-frame--live': zone.activeCount > 0 }"
                :style="{
                  transform: `translate3d(${zone.x}px, ${zone.y}px, 0)`,
                  width: `${zone.width}px`,
                  height: `${zone.height}px`,
                }"
              >
                <div class="zone-header">
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path
                      v-if="zone.key !== '__unattached__'"
                      d="M2.2 4.5C2.2 3.95 2.65 3.5 3.2 3.5H6.3L7.6 5H12.8C13.35 5 13.8 5.45 13.8 6V11.8C13.8 12.35 13.35 12.8 12.8 12.8H3.2C2.65 12.8 2.2 12.35 2.2 11.8V4.5Z"
                      stroke="currentColor"
                      stroke-width="1.35"
                    />
                    <rect
                      v-else
                      x="2.5"
                      y="3"
                      width="11"
                      height="10"
                      rx="2.5"
                      stroke="currentColor"
                      stroke-width="1.35"
                    />
                  </svg>
                  <span class="zone-title">{{ zone.label }}</span>
                  <span class="zone-path mono">{{ zone.sublabel }}</span>
                  <span class="zone-count tabular">{{ zone.totalCount }} 席</span>
                </div>
              </div>

              <!-- Directed Handoff / Parent-Child Edges (drawn ONLY when reported by runner) -->
              <svg
                v-if="teamGraph.edges.length > 0"
                class="spatial-svg"
                :width="teamGraph.canvasWidth"
                :height="teamGraph.canvasHeight"
                :viewBox="`0 0 ${teamGraph.canvasWidth} ${teamGraph.canvasHeight}`"
                aria-hidden="true"
              >
                <defs>
                  <marker
                    id="shift-arrow"
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="currentColor" />
                  </marker>
                </defs>
                <g
                  v-for="edge in teamGraph.edges"
                  :key="edge.id"
                  :class="edge.live ? 'edge-group--live' : 'edge-group--idle'"
                >
                  <path
                    :d="edge.pathD"
                    fill="none"
                    marker-end="url(#shift-arrow)"
                    class="spatial-edge"
                    :class="{ 'spatial-edge--live': edge.live }"
                  />
                  <g
                    v-if="edge.label"
                    class="edge-badge-group"
                    :transform="`translate(${edge.midX}, ${edge.midY})`"
                  >
                    <title>{{ edge.label }} ({{ edge.rawKind }})</title>
                    <rect
                      :x="-edge.badgeWidth / 2"
                      y="-10"
                      :width="edge.badgeWidth"
                      height="20"
                      rx="6"
                      class="edge-badge-bg"
                    />
                    <text text-anchor="middle" dy="4" class="edge-badge-text">
                      {{ edge.label }}
                    </text>
                  </g>
                </g>
              </svg>

              <!-- Clickable Live Agent Actor Stations -->
              <button
                v-for="item in teamGraph.nodes"
                :key="item.node.id"
                type="button"
                class="actor-station interactive"
                :class="{
                  'actor-station--selected': selectedActorNodeId === item.node.id,
                  'actor-station--live':
                    item.node.status === 'running' || item.node.status === 'awaiting_approval',
                }"
                :data-tone="getSessionStatusMeta(item.node.status).tone"
                :style="{
                  transform: `translate3d(${item.x}px, ${item.y}px, 0)`,
                }"
                :aria-label="`查看代理任务 ${item.node.title}`"
                @click="handleClickActorNode(item.node)"
                @dblclick="selectSession(item.node.sessionId)"
              >
                <!-- Live Callout Bubble for Active Tool or Pending Approval -->
                <div
                  v-if="item.node.status === 'awaiting_approval'"
                  class="actor-callout actor-callout--wait"
                >
                  等待审批确认
                </div>
                <div v-else-if="item.node.tool" class="actor-callout actor-callout--run mono">
                  {{ item.node.tool }}
                </div>

                <div class="actor-top">
                  <span class="actor-glyph" :data-provider="item.node.provider" aria-hidden="true">
                    <!-- Codex: Terminal prompt mark -->
                    <svg
                      v-if="item.node.provider === 'codex'"
                      width="15"
                      height="15"
                      viewBox="0 0 16 16"
                      fill="none"
                    >
                      <rect x="2" y="2.5" width="12" height="11" rx="2.5" stroke="currentColor" stroke-width="1.35" />
                      <path d="M5 6L7.4 8L5 10M8.6 10H11" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" />
                    </svg>
                    <!-- Claude: Geometric spark diamond -->
                    <svg
                      v-else-if="item.node.provider === 'claude'"
                      width="15"
                      height="15"
                      viewBox="0 0 16 16"
                      fill="none"
                    >
                      <path d="M8 2.2L9.7 6.3L13.8 8L9.7 9.7L8 13.8L6.3 9.7L2.2 8L6.3 6.3L8 2.2Z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" />
                    </svg>
                    <!-- Antigravity: Orbital horizon ring -->
                    <svg
                      v-else-if="item.node.provider === 'antigravity'"
                      width="15"
                      height="15"
                      viewBox="0 0 16 16"
                      fill="none"
                    >
                      <circle cx="8" cy="8" r="4.5" stroke="currentColor" stroke-width="1.35" />
                      <path d="M2 8.5C4.2 6.6 11.8 6.6 14 8.5" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" />
                    </svg>
                    <!-- Default / API / External -->
                    <svg v-else width="15" height="15" viewBox="0 0 16 16" fill="none">
                      <circle cx="5" cy="8" r="2" stroke="currentColor" stroke-width="1.35" />
                      <circle cx="11.5" cy="5" r="1.8" stroke="currentColor" stroke-width="1.35" />
                      <circle cx="11.5" cy="11" r="1.8" stroke="currentColor" stroke-width="1.35" />
                      <path d="M6.8 7.2L9.8 5.8M6.8 8.8L9.8 10.2" stroke="currentColor" stroke-width="1.3" />
                    </svg>
                  </span>
                  <span class="actor-provider">
                    {{ getConnectionKindLabel(item.node.provider) }}
                  </span>
                  <span
                    class="status-pill actor-status"
                    :data-tone="getSessionStatusMeta(item.node.status).tone"
                  >
                    <span
                      v-if="item.node.status === 'running'"
                      class="vital-dot vital-dot--live"
                    ></span>
                    {{ getSessionStatusMeta(item.node.status).label }}
                  </span>
                </div>

                <div class="actor-title">{{ item.node.title || '未命名任务' }}</div>

                <div v-if="item.node.skillId" class="actor-role-row">
                  <span
                    class="actor-role-badge"
                    :title="resolveSkillById(item.node.skillId)?.description || item.node.skillId"
                  >
                    {{ resolveSkillById(item.node.skillId)?.name || item.node.skillId }}
                  </span>
                </div>

                <div class="actor-telemetry tabular">
                  <span v-if="item.node.model" class="actor-model">{{ item.node.model }}</span>
                  <span
                    v-if="
                      formatRateDisplay(
                        item.node.tokensPerSecond,
                        getNodeRateSource(item.node),
                      )
                    "
                    class="actor-rate"
                    :title="formatRateTooltip(getNodeRateSource(item.node))"
                  >
                    {{
                      formatRateDisplay(
                        item.node.tokensPerSecond,
                        getNodeRateSource(item.node),
                      )
                    }}
                  </span>
                  <span class="actor-updated">
                    {{ formatRelativeTime(item.node.updatedAt) }}
                  </span>
                </div>

                <div v-if="item.node.plan && item.node.plan.total > 0" class="actor-plan tabular">
                  <div class="actor-plan-track">
                    <div
                      class="actor-plan-fill"
                      :style="{
                        width: `${Math.min(
                          100,
                          Math.round((item.node.plan.completed / item.node.plan.total) * 100),
                        )}%`,
                      }"
                    ></div>
                  </div>
                  <span class="actor-plan-label">
                    {{ item.node.plan.completed }}/{{ item.node.plan.total }}
                  </span>
                </div>
              </button>
            </div>
          </div>

          <!-- Observed Work Side Peek Drawer when clicking an Actor -->
          <aside
            v-if="selectedActor"
            class="actor-peek-drawer"
            aria-label="所选代理任务实况观察"
          >
            <div class="peek-header">
              <div class="peek-header-titles">
                <div class="peek-title">{{ selectedActor.title || '未命名任务' }}</div>
                <div class="peek-sub">
                  {{ getConnectionKindLabel(selectedActor.provider) }}
                  <template v-if="selectedActor.model"> · {{ selectedActor.model }}</template>
                </div>
              </div>
              <button
                type="button"
                class="icon-btn interactive"
                aria-label="关闭任务预览"
                @click="selectedActorNodeId = null"
              >
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path
                    d="M4 4L12 12M12 4L4 12"
                    stroke="currentColor"
                    stroke-width="1.4"
                    stroke-linecap="round"
                  />
                </svg>
              </button>
            </div>

            <div class="peek-meta-bar">
              <span
                class="status-pill"
                :data-tone="getSessionStatusMeta(selectedActor.status).tone"
              >
                {{ getSessionStatusMeta(selectedActor.status).label }}
              </span>
              <span
                v-if="selectedActor.skillId"
                class="actor-role-badge"
                :title="resolveSkillById(selectedActor.skillId)?.description || selectedActor.skillId"
              >
                {{ resolveSkillById(selectedActor.skillId)?.name || selectedActor.skillId }}
              </span>
              <span v-if="selectedActor.workspacePath" class="peek-folder">
                {{ getPathBasename(selectedActor.workspacePath) }}
              </span>
              <span
                v-if="
                  formatRateDisplay(
                    selectedActor.tokensPerSecond,
                    getNodeRateSource(selectedActor),
                  )
                "
                class="peek-rate"
                :title="formatRateTooltip(getNodeRateSource(selectedActor))"
              >
                {{
                  formatRateDisplay(
                    selectedActor.tokensPerSecond,
                    getNodeRateSource(selectedActor),
                  )
                }}
              </span>
            </div>

            <div v-if="selectedActorRelations.length > 0" class="peek-relations">
              <div
                v-for="rel in selectedActorRelations"
                :key="rel.key"
                class="peek-rel-row"
              >
                <span class="peek-rel-kind">{{ rel.label }}</span>
                <span class="mono peek-rel-raw">({{ rel.rawKind }})</span>
                <span class="peek-rel-target">{{ rel.directionLabel }} {{ rel.peerTitle }}</span>
              </div>
            </div>

            <div class="peek-feed">
              <div v-if="peekLoading" class="peek-empty">正在读取实况记录…</div>
              <div v-else-if="peekEvents.length === 0" class="peek-empty">暂无事件记录</div>
              <div
                v-for="ev in peekEvents"
                :key="ev.key"
                class="peek-event-item"
                :data-type="ev.type"
              >
                <template v-if="ev.type === 'user'">
                  <div class="peek-ev-role">委托</div>
                  <div class="peek-ev-text">{{ ev.text }}</div>
                </template>
                <template v-else-if="ev.type === 'assistant'">
                  <div class="peek-ev-role">代理</div>
                  <div class="peek-ev-text">{{ ev.text }}</div>
                </template>
                <template v-else-if="ev.type === 'tool'">
                  <div class="peek-ev-tool">
                    <span class="mono">{{ ev.name }}</span>
                    <span v-if="ev.ok === true" class="tool-ok-tag">完成</span>
                    <span v-else-if="ev.ok === false" class="tool-fail-tag">失败</span>
                    <span v-else class="tool-run-tag">执行中</span>
                  </div>
                </template>
                <template v-else-if="ev.type === 'status'">
                  <div class="peek-ev-status">{{ ev.message }}</div>
                </template>
              </div>
            </div>

            <div class="peek-footer">
              <button
                type="button"
                class="btn btn-primary interactive peek-open-btn"
                @click="selectSession(selectedActor.sessionId)"
              >
                进入完整对话工作台
              </button>
            </div>
          </aside>
        </section>

        <!-- ============================================================ -->
        <!-- 2. CONVERSATION TRANSCRIPT STAGE                             -->
        <!-- ============================================================ -->
        <section
          v-else
          class="conversation-stage"
          aria-label="对话与任务执行流"
        >
          <div
            ref="transcriptScrollRef"
            class="transcript-scroll"
            @scroll.passive="handleTranscriptScroll"
          >
            <div class="transcript-column">
              <!-- Draft Welcome (Zero Repo Required, Zero Marketing Slop) -->
              <div v-if="!activeSession" class="draft-stage-intro">
                <h2 class="draft-heading">直接交代目标，无需先选仓库</h2>
                <p class="draft-sub">
                  可从零验证想法、关联任意本地文件夹生成产物，或在已有 Git 项目中审阅补丁与差异
                </p>

                <div class="draft-quick-strip">
                  <button
                    type="button"
                    class="context-pill interactive"
                    @click="handlePickOrAttachWorkspace"
                  >
                    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <path
                        d="M2.2 4.5C2.2 3.95 2.65 3.5 3.2 3.5H6.3L7.6 5H12.8C13.35 5 13.8 5.45 13.8 6V11.8C13.8 12.35 13.35 12.8 12.8 12.8H3.2C2.65 12.8 2.2 12.35 2.2 11.8V4.5Z"
                        stroke="currentColor"
                        stroke-width="1.3"
                      />
                    </svg>
                    <span>
                      {{
                        draftWorkspacePath
                          ? `已关联: ${getPathBasename(draftWorkspacePath)}`
                          : '关联本地目录（可选）'
                      }}
                    </span>
                  </button>

                  <button
                    type="button"
                    class="context-pill interactive"
                    @click="showConnectionsModal = true"
                  >
                    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <circle cx="8" cy="8" r="5.2" stroke="currentColor" stroke-width="1.3" />
                      <path d="M8 5.2V8L10 9.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" />
                    </svg>
                    <span>
                      {{
                        effectiveConnection
                          ? `模型: ${effectiveConnection.label}`
                          : '配置本地代理或 API 连接'
                      }}
                    </span>
                  </button>

                  <button
                    type="button"
                    class="context-pill interactive"
                    @click="handleImportTranscript"
                  >
                    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <path
                        d="M8 2.8V10.2M8 10.2L5.3 7.5M8 10.2L10.7 7.5M3 12.8H13"
                        stroke="currentColor"
                        stroke-width="1.3"
                        stroke-linecap="round"
                      />
                    </svg>
                    <span>导入 Codex / Claude 记录</span>
                  </button>
                </div>
              </div>

              <!-- Loading Existing Session -->
              <div
                v-else-if="loadingSessionId === activeSession.id && timelineEntries.length === 0"
                class="session-loading"
              >
                正在读取会话事件流…
              </div>

              <!-- Live Plan Compact Banner (if plan exists) -->
              <div
                v-if="activeSession && planSummary"
                class="inline-plan-bar"
                role="status"
              >
                <div class="inline-plan-left">
                  <span class="inline-plan-count">
                    计划 {{ planSummary.completed }}/{{ planSummary.total }}
                  </span>
                  <span v-if="planSummary.inProgress" class="inline-plan-active">
                    当前: {{ planSummary.inProgress }}
                  </span>
                </div>
                <button
                  type="button"
                  class="btn btn-ghost interactive inline-plan-more"
                  @click="openInspector('plan')"
                >
                  展开清单
                </button>
              </div>

              <!-- Chronological Event Timeline -->
              <div v-if="activeSession" class="timeline-list">
                <template v-for="entry in timelineEntries" :key="entry.key">
                  <!-- User Message -->
                  <article v-if="entry.type === 'user'" class="msg-user">
                    <div class="msg-user-bubble">{{ entry.text }}</div>
                  </article>

                  <!-- Assistant Message (Structured Safe Markdown) -->
                  <article v-else-if="entry.type === 'assistant'" class="msg-assistant">
                    <div class="md-prose">
                      <template
                        v-for="(block, bIdx) in renderMarkdownCached(entry.text)"
                        :key="bIdx"
                      >
                        <component
                          :is="`h${block.level + 1}`"
                          v-if="block.type === 'heading'"
                          class="md-heading"
                          :data-level="block.level"
                        >
                          <InlineMarkdown :spans="block.spans" />
                        </component>

                        <p v-else-if="block.type === 'paragraph'" class="md-p">
                          <InlineMarkdown :spans="block.spans" />
                        </p>

                        <div v-else-if="block.type === 'code'" class="md-code-card">
                          <div class="md-code-bar">
                            <span class="md-code-lang">{{ block.language || 'code' }}</span>
                            <button
                              type="button"
                              class="md-copy-btn interactive"
                              @click="copyCodeSnippet(block.code, `${entry.key}-${bIdx}`)"
                            >
                              {{ copiedCodeKey === `${entry.key}-${bIdx}` ? '已复制' : '复制' }}
                            </button>
                          </div>
                          <pre class="md-pre"><code>{{ block.code }}</code></pre>
                        </div>

                        <blockquote v-else-if="block.type === 'blockquote'" class="md-quote">
                          <p v-for="(qLine, qIdx) in block.lines" :key="qIdx" class="md-p">
                            <InlineMarkdown :spans="qLine" />
                          </p>
                        </blockquote>

                        <component
                          :is="block.ordered ? 'ol' : 'ul'"
                          v-else-if="block.type === 'list'"
                          :start="block.ordered ? block.start : undefined"
                          class="md-list"
                        >
                          <li v-for="(li, lIdx) in block.items" :key="lIdx">
                            <InlineMarkdown :spans="li" />
                          </li>
                        </component>

                        <div v-else-if="block.type === 'table'" class="md-table-wrap">
                          <table class="md-table">
                            <thead>
                              <tr>
                                <th v-for="(th, hIdx) in block.headers" :key="hIdx">
                                  <InlineMarkdown :spans="th" />
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              <tr v-for="(row, rIdx) in block.rows" :key="rIdx">
                                <td v-for="(cell, cIdx) in row" :key="cIdx">
                                  <InlineMarkdown :spans="cell" />
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>

                        <hr v-else-if="block.type === 'hr'" class="md-hr" />
                      </template>
                    </div>

                    <div v-if="entry.streaming" class="stream-vital" aria-label="正在生成回复">
                      <span class="vital-dot vital-dot--live"></span>
                      <span>正在生成</span>
                    </div>
                    <div v-else-if="entry.interrupted" class="interrupted-tag">
                      生成在完成前中断，已保留已接收内容
                    </div>
                  </article>

                  <!-- Tool Execution Row -->
                  <div v-else-if="entry.type === 'tool'" class="tool-trace-card">
                    <div class="tool-trace-row">
                      <button
                        type="button"
                        class="tool-trace-head interactive"
                        :aria-expanded="Boolean(expandedTools[entry.key])"
                        @click="expandedTools[entry.key] = !expandedTools[entry.key]"
                      >
                        <span
                          class="tool-state-dot"
                          :data-state="
                            entry.ok === null ? 'run' : entry.ok ? 'done' : 'fail'
                          "
                          :class="{ 'vital-dot--live': entry.ok === null }"
                        ></span>
                        <span class="tool-name mono">{{ entry.name }}</span>
                        <span v-if="entry.detail" class="tool-detail mono">{{ entry.detail }}</span>
                        <span class="tool-spacer"></span>
                        <span
                          v-if="
                            entry.completedAt &&
                            formatDurationMs(entry.completedAt - entry.at)
                          "
                          class="tool-dur"
                        >
                          {{ formatDurationMs(entry.completedAt - entry.at) }}
                        </span>
                        <span class="tool-status-text">
                          {{
                            entry.ok === null
                              ? '运行中'
                              : entry.ok
                                ? '成功'
                                : '失败'
                          }}
                        </span>
                        <svg
                          class="tool-chevron"
                          :class="{ 'tool-chevron--open': expandedTools[entry.key] }"
                          width="14"
                          height="14"
                          viewBox="0 0 16 16"
                          fill="none"
                          aria-hidden="true"
                        >
                          <path
                            d="M5 6.5L8 9.5L11 6.5"
                            stroke="currentColor"
                            stroke-width="1.35"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                          />
                        </svg>
                      </button>

                      <button
                        v-if="
                          !isExternalSession &&
                          entry.name === 'write_file' &&
                          entry.ok === true &&
                          entry.resultSeq !== null
                        "
                        type="button"
                        class="tool-reveal-btn interactive"
                        :disabled="revealingArtifactSeq === entry.resultSeq"
                        @click="handleRevealArtifact(entry.resultSeq)"
                      >
                        {{ revealingArtifactSeq === entry.resultSeq ? '定位中…' : '在文件夹中显示' }}
                      </button>
                    </div>
                    <div v-if="expandedTools[entry.key]" class="tool-trace-body">
                      <div v-if="entry.detail" class="tool-kv">
                        <span class="tool-k">调用参数</span>
                        <pre class="tool-pre">{{ entry.detail }}</pre>
                      </div>
                      <div v-if="entry.output !== null" class="tool-kv">
                        <span class="tool-k">输出结果</span>
                        <pre class="tool-pre">{{ entry.output || '(无标准输出)' }}</pre>
                      </div>
                    </div>
                  </div>

                  <!-- Approval Request Card -->
                  <div
                    v-else-if="entry.type === 'approval'"
                    class="approval-card"
                    :data-pending="entry.decision === null"
                  >
                    <div class="approval-head">
                      <span class="status-pill" :data-tone="entry.decision === null ? 'wait' : entry.decision ? 'done' : 'neutral'">
                        {{
                          entry.decision === null
                            ? '需要审批'
                            : entry.decision
                              ? '已允许'
                              : '已拒绝'
                        }}
                      </span>
                      <span class="approval-name mono">{{ entry.name }}</span>
                      <span class="approval-time">{{ formatClockTime(entry.at) }}</span>
                    </div>
                    <pre v-if="entry.detail" class="approval-detail">{{ entry.detail }}</pre>
                    <div
                      v-if="entry.decision === null && !isExternalSession"
                      class="approval-actions"
                    >
                      <button
                        type="button"
                        class="btn btn-approve interactive"
                        :disabled="submittingApprovals[entry.approvalId]"
                        @click="handleApprovalDecision(entry.approvalId, true)"
                      >
                        允许执行
                      </button>
                      <button
                        type="button"
                        class="btn btn-danger interactive"
                        :disabled="submittingApprovals[entry.approvalId]"
                        @click="handleApprovalDecision(entry.approvalId, false)"
                      >
                        拒绝
                      </button>
                    </div>
                  </div>

                  <!-- Status / Error / Interruption Event -->
                  <div
                    v-else-if="entry.type === 'status'"
                    class="status-notice"
                    :data-tone="getSessionStatusMeta(entry.status).tone"
                  >
                    <span class="status-notice-label">
                      {{ getSessionStatusMeta(entry.status).label }}
                    </span>
                    <span class="status-notice-msg">{{ entry.message }}</span>
                  </div>

                  <!-- Git File Review Event -->
                  <div v-else-if="entry.type === 'review'" class="review-event-row">
                    <span>已标为已审:</span>
                    <code class="md-inline-code">{{ entry.path }}</code>
                    <span class="review-base">基线 {{ entry.baseline.slice(0, 8) }}</span>
                  </div>
                </template>
              </div>
            </div>
          </div>

          <!-- Jump to Latest Floating Pill -->
          <button
            v-if="unreadBelow"
            type="button"
            class="jump-bottom-pill interactive"
            @click="scrollToBottom(false)"
          >
            回到底部查看最新进展 ↓
          </button>
        </section>

        <!-- ============================================================ -->
        <!-- 3. RIGHT CONTEXTUAL INSPECTOR (Diff / Review / Apply / Plan) -->
        <!-- ============================================================ -->
        <aside
          v-if="inspectorOpen && stageMode === 'conversation' && activeSession"
          class="inspector-drawer"
          aria-label="任务检查器"
        >
          <div class="inspector-header">
            <div class="inspector-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                :aria-selected="inspectorTab === 'diff'"
                class="insp-tab interactive"
                :class="{ 'insp-tab--active': inspectorTab === 'diff' }"
                @click="
                  inspectorTab = 'diff';
                  loadSessionDiff();
                "
              >
                文件变更
              </button>
              <button
                type="button"
                role="tab"
                :aria-selected="inspectorTab === 'plan'"
                class="insp-tab interactive"
                :class="{ 'insp-tab--active': inspectorTab === 'plan' }"
                @click="inspectorTab = 'plan'"
              >
                进度与用量
              </button>
            </div>

            <button
              type="button"
              class="icon-btn interactive"
              aria-label="关闭检查器"
              @click="inspectorOpen = false"
            >
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M4 4L12 12M12 4L4 12"
                  stroke="currentColor"
                  stroke-width="1.4"
                  stroke-linecap="round"
                />
              </svg>
            </button>
          </div>

          <!-- Inspector Tab: Diff & Isolated Apply / Git Review -->
          <div v-if="inspectorTab === 'diff'" class="inspector-body">
            <div class="diff-toolbar">
              <div class="diff-meta">
                <span v-if="diffData?.isGit" class="status-pill" data-tone="run">Git 仓库</span>
                <span v-else-if="diffData" class="status-pill" data-tone="neutral">普通目录</span>
                <span
                  v-if="diffData?.isGit"
                  class="mono diff-base"
                  :title="
                    diffData.comparisonRef
                      ? `已锁定比较提交: ${diffData.comparisonRef}`
                      : `随当前 HEAD 比较${diffData.baseline ? ` (${diffData.baseline})` : ''}`
                  "
                >
                  {{
                    diffData.comparisonRef
                      ? `基线 ${diffData.comparisonRef.slice(0, 8)}`
                      : diffData.baseline
                        ? `HEAD (${diffData.baseline.slice(0, 7)})`
                        : '随当前 HEAD'
                  }}
                </span>
              </div>
              <div class="diff-toolbar-actions">
                <button
                  type="button"
                  class="btn btn-ghost interactive"
                  :disabled="diffLoading"
                  @click="loadSessionDiff"
                >
                  刷新
                </button>
                <button
                  v-if="
                    activeSession.mode === 'isolated' &&
                    diffData?.baseline &&
                    diffData.files.length > 0 &&
                    !isExternalSession
                  "
                  type="button"
                  class="btn btn-primary interactive"
                  :disabled="applyingDiff"
                  @click="handleApplyIsolatedDiff"
                >
                  {{ applyingDiff ? '应用中…' : '应用改动' }}
                </button>
              </div>
            </div>

            <!-- Custom Comparison Baseline Bar (for ask / plan / external sessions on Git repos) -->
            <form
              v-if="diffData?.isGit && activeSession.mode !== 'isolated'"
              class="diff-base-bar"
              @submit.prevent="handleSetReviewBase(reviewBaseInput)"
            >
              <input
                v-model="reviewBaseInput"
                type="text"
                class="field-input diff-base-input mono"
                placeholder="指定比较基线 (如 HEAD~1 或 commit)，留空随 HEAD"
                aria-label="指定 Git 比较基线"
              />
              <button
                type="submit"
                class="btn btn-secondary interactive diff-base-btn"
                :disabled="settingReviewBase || !reviewBaseInput.trim()"
              >
                设定基线
              </button>
              <button
                v-if="diffData.comparisonRef !== null"
                type="button"
                class="btn btn-ghost interactive diff-base-btn"
                :disabled="settingReviewBase"
                @click="handleSetReviewBase(null)"
              >
                恢复默认
              </button>
            </form>

            <div v-if="diffLoading && !diffData" class="insp-empty">正在读取工作区差异…</div>
            <div v-else-if="diffError" class="insp-error">{{ diffError }}</div>
            <div
              v-else-if="diffData && diffData.files.length === 0 && !diffData.patch"
              class="insp-empty"
            >
              当前工作目录尚无未提交或新建的文件变更
            </div>

            <template v-else-if="diffData">
              <div class="diff-file-list" role="list">
                <button
                  v-if="selectedDiffFile"
                  type="button"
                  class="diff-file-filter-reset interactive"
                  @click="selectedDiffFile = null"
                >
                  显示全部 ({{ diffData.files.length }} 个文件)
                </button>
                <div
                  v-for="file in diffData.files"
                  :key="file.path"
                  role="listitem"
                  class="diff-file-row"
                  :class="{ 'diff-file-row--selected': selectedDiffFile === file.path }"
                >
                  <button
                    type="button"
                    class="diff-file-select interactive"
                    @click="
                      selectedDiffFile = selectedDiffFile === file.path ? null : file.path
                    "
                  >
                    <span class="diff-status-code" :data-tone="getDiffStatusBadge(file.status).tone">
                      {{ getDiffStatusBadge(file.status).code }}
                    </span>
                    <span
                      class="diff-file-path mono"
                      :title="
                        file.from && file.from !== file.path
                          ? `${file.from} -> ${file.path}`
                          : file.path
                      "
                    >
                      <template v-if="file.from && file.from !== file.path">
                        {{ file.from }} → {{ file.path }}
                      </template>
                      <template v-else>{{ file.path }}</template>
                    </span>
                  </button>

                  <button
                    v-if="diffData.isGit && diffData.baseline"
                    type="button"
                    class="diff-review-btn interactive"
                    :class="{ 'diff-review-btn--done': reviewedPathsSet.has(file.path) }"
                    :disabled="reviewingFile === file.path"
                    :title="
                      reviewedPathsSet.has(file.path)
                        ? '当前基线下已标为已审'
                        : '将此文件在当前基线下标为已审'
                    "
                    @click="handleReviewDiffFile(file.path)"
                  >
                    {{
                      reviewingFile === file.path
                        ? '…'
                        : reviewedPathsSet.has(file.path)
                          ? '已审'
                          : '标为已审'
                    }}
                  </button>
                </div>
              </div>

              <div v-if="diffData.truncated" class="diff-truncated-note">
                补丁体积较大，仅展示前段内容
              </div>

              <div v-if="parsedDiffRows.length > 0" class="diff-patch-scroll mono">
                <div
                  v-for="row in parsedDiffRows"
                  :key="row.id"
                  class="diff-line"
                  :data-kind="row.kind"
                >
                  <template v-if="row.kind === 'file-header'">
                    <span class="diff-fh-label">{{ row.content }}</span>
                  </template>
                  <template v-else-if="row.kind === 'hunk'">
                    <span class="diff-hunk-label">{{ row.content }}</span>
                  </template>
                  <template v-else>
                    <span class="diff-ln">{{ row.oldLine ?? '' }}</span>
                    <span class="diff-ln">{{ row.newLine ?? '' }}</span>
                    <span class="diff-code">{{ row.content }}</span>
                  </template>
                </div>
              </div>
            </template>
          </div>

          <!-- Inspector Tab: Plan & Supplied Usage -->
          <div v-else class="inspector-body inspector-plan-body">
            <div class="insp-section">
              <h3 class="insp-sec-title">任务步骤</h3>
              <div v-if="planItems.length === 0" class="insp-empty">
                当前会话暂未发布步骤清单
              </div>
              <ul v-else class="plan-checklist">
                <li
                  v-for="(item, idx) in planItems"
                  :key="idx"
                  class="plan-item"
                  :data-status="item.status"
                >
                  <span class="plan-indicator" aria-hidden="true">
                    <template v-if="item.status === 'completed'">✓</template>
                    <template v-else-if="item.status === 'in_progress'">●</template>
                    <template v-else>○</template>
                  </span>
                  <span class="plan-text">{{ item.text }}</span>
                </li>
              </ul>
            </div>

            <div class="insp-section">
              <h3 class="insp-sec-title">真实观测指标</h3>
              <dl class="usage-grid">
                <div v-if="effectiveConnection" class="usage-row">
                  <dt>连接与计费</dt>
                  <dd>
                    {{ effectiveConnection.label }}
                    <template v-if="effectiveConnection.billing">
                      · {{ effectiveConnection.billing }}
                    </template>
                  </dd>
                </div>
                <div v-if="effectiveConnection?.model" class="usage-row">
                  <dt>模型</dt>
                  <dd class="mono">{{ effectiveConnection.model }}</dd>
                </div>
                <div
                  v-if="formatRateDisplay(sessionUsage.latestTokensPerSecond, sessionUsage.source)"
                  class="usage-row"
                >
                  <dt>输出速度</dt>
                  <dd class="mono" :title="formatRateTooltip(sessionUsage.source)">
                    {{ formatRateDisplay(sessionUsage.latestTokensPerSecond, sessionUsage.source) }}
                  </dd>
                </div>
                <div v-if="formatTokenCount(sessionUsage.inputTokens)" class="usage-row">
                  <dt>输入 Token</dt>
                  <dd class="mono">{{ formatTokenCount(sessionUsage.inputTokens) }}</dd>
                </div>
                <div v-if="formatTokenCount(sessionUsage.outputTokens)" class="usage-row">
                  <dt>输出 Token</dt>
                  <dd class="mono">{{ formatTokenCount(sessionUsage.outputTokens) }}</dd>
                </div>
                <div v-if="sessionUsage.source" class="usage-row">
                  <dt>指标来源</dt>
                  <dd>{{ formatUsageSourceLabel(sessionUsage.source) }}</dd>
                </div>
              </dl>
              <p
                v-if="
                  !formatRateDisplay(sessionUsage.latestTokensPerSecond, sessionUsage.source) &&
                  !formatTokenCount(sessionUsage.inputTokens) &&
                  !formatTokenCount(sessionUsage.outputTokens)
                "
                class="insp-empty"
              >
                当前连接尚未上报速度或 Token 用量
              </p>
            </div>
          </div>
        </aside>
      </div>

      <!-- ── Always-Available Tactile Floating Composer ─────────────────── -->
      <footer class="composer-dock" aria-label="任务输入台">
        <div class="composer-frame">
          <!-- Docked Pending Approval Strip (if scrolled away or in Team mode) -->
          <div
            v-if="pendingApprovals.length > 0 && stageMode === 'conversation' && !isExternalSession"
            class="docked-approval-strip"
          >
            <div class="docked-approval-info">
              <span class="status-pill" data-tone="wait">待审批 ({{ pendingApprovals.length }})</span>
              <span class="mono docked-approval-cmd">
                {{ pendingApprovals[0].name }}: {{ pendingApprovals[0].detail }}
              </span>
            </div>
            <div class="docked-approval-btns">
              <button
                type="button"
                class="btn btn-approve interactive"
                :disabled="submittingApprovals[pendingApprovals[0].approvalId]"
                @click="handleApprovalDecision(pendingApprovals[0].approvalId, true)"
              >
                允许
              </button>
              <button
                type="button"
                class="btn btn-danger interactive"
                :disabled="submittingApprovals[pendingApprovals[0].approvalId]"
                @click="handleApprovalDecision(pendingApprovals[0].approvalId, false)"
              >
                拒绝
              </button>
            </div>
          </div>

          <!-- Send Failure Inline Retry Strip (preserves exact requestId) -->
          <div v-if="sendError" class="composer-error-strip" role="alert">
            <span>{{ sendError }}</span>
            <button
              v-if="pendingSubmission"
              type="button"
              class="btn btn-secondary interactive"
              :disabled="isSending"
              @click="submitMessage(true)"
            >
              重试发送
            </button>
          </div>

          <!-- Read-only External Session Bar (supports native folder attach for diff review) -->
          <div v-if="isExternalSession && stageMode === 'conversation'" class="external-composer-bar">
            <span>此会话为外部导入的原始记录（只读），可关联本地目录审阅差异与复核</span>
            <div class="external-bar-actions">
              <button
                v-if="!effectiveWorkspacePath"
                type="button"
                class="btn btn-secondary interactive"
                @click="handlePickOrAttachWorkspace"
              >
                关联目录查看差异
              </button>
              <button
                v-else
                type="button"
                class="btn btn-secondary interactive"
                @click="openInspector('diff')"
              >
                查看目录差异
              </button>
              <button type="button" class="btn btn-primary interactive" @click="startNewDraft()">
                新建可执行任务
              </button>
            </div>
          </div>

          <!-- Live Tactile Composer Card -->
          <div v-else class="tactile-composer">
            <textarea
              ref="composerTextareaRef"
              v-model="draftText"
              class="composer-textarea"
              rows="1"
              :placeholder="
                stageMode === 'team'
                  ? '委派新并行代理任务（Enter 发送，Shift+Enter 换行）…'
                  : isSessionBusy && isContinuingSession
                    ? '输入新指示并按 Enter 调整当前任务（保留已有产物继续），或点击停止…'
                    : activeSession
                      ? '继续追问、补充约束或调整方向（Enter 发送，Shift+Enter 换行）…'
                      : '描述你要完成的目标，可随时关联本地文件夹或 Git 仓库…'
              "
              aria-label="输入任务目标或追问内容"
              @input="resizeComposerTextarea"
              @blur="handleComposerBlur"
              @keydown="handleComposerKeydown"
            ></textarea>

            <div class="composer-controls">
              <div class="composer-controls-left">
                <!-- 1. Connection Selector (Anchored 150ms Popup, Ctrl+/) -->
                <div class="popup-anchor">
                  <button
                    ref="connectionTriggerRef"
                    type="button"
                    class="ctrl-chip interactive"
                    :disabled="Boolean(activeSession && stageMode === 'conversation')"
                    :title="
                      activeSession && stageMode === 'conversation'
                        ? '当前会话已绑定模型连接'
                        : '选择模型连接 (Ctrl+/)'
                    "
                    aria-haspopup="listbox"
                    :aria-expanded="activePopup === 'connection'"
                    @click="
                      !(activeSession && stageMode === 'conversation') &&
                        togglePopup('connection')
                    "
                  >
                    <span
                      class="conn-avail-dot"
                      :data-ok="effectiveConnection?.available ?? false"
                    ></span>
                    <span>
                      {{
                        effectiveConnection
                          ? effectiveConnection.label
                          : '添加模型连接'
                      }}
                    </span>
                    <svg
                      v-if="!(activeSession && stageMode === 'conversation')"
                      width="12"
                      height="12"
                      viewBox="0 0 16 16"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M4.5 6.5L8 10L11.5 6.5"
                        stroke="currentColor"
                        stroke-width="1.4"
                        stroke-linecap="round"
                      />
                    </svg>
                  </button>

                  <Transition name="anchored-popup">
                    <div
                      v-if="activePopup === 'connection'"
                      class="anchored-menu"
                      role="listbox"
                      aria-label="可用模型连接"
                    >
                      <div v-if="connections.length === 0" class="menu-empty">
                        尚未配置本地或 API 模型连接
                      </div>
                      <button
                        v-for="conn in connections"
                        :key="conn.id"
                        type="button"
                        role="option"
                        :aria-selected="draftConnectionId === conn.id"
                        class="menu-option interactive"
                        :class="{ 'menu-option--selected': draftConnectionId === conn.id }"
                        @click="
                          draftConnectionId = conn.id;
                          activePopup = null;
                        "
                      >
                        <span class="conn-avail-dot" :data-ok="conn.available"></span>
                        <span class="menu-opt-body">
                          <span class="menu-opt-title">{{ conn.label }}</span>
                          <span class="menu-opt-sub">
                            {{ getConnectionKindLabel(conn.kind) }}
                            <template v-if="conn.model"> · {{ conn.model }}</template>
                            <template v-if="!conn.available"> · 未就绪</template>
                          </span>
                        </span>
                      </button>
                      <div class="menu-divider"></div>
                      <button
                        type="button"
                        class="menu-action interactive"
                        @click="
                          activePopup = null;
                          showConnectionsModal = true;
                        "
                      >
                        + 管理或添加连接…
                      </button>
                    </div>
                  </Transition>
                </div>

                <!-- 2. Execution Mode Selector (ask / plan / isolated) -->
                <div class="popup-anchor">
                  <button
                    ref="modeTriggerRef"
                    type="button"
                    class="ctrl-chip interactive"
                    :disabled="Boolean(activeSession && stageMode === 'conversation')"
                    :title="getModeMeta(effectiveMode).description"
                    aria-haspopup="listbox"
                    :aria-expanded="activePopup === 'mode'"
                    @click="
                      !(activeSession && stageMode === 'conversation') && togglePopup('mode')
                    "
                  >
                    <span>{{ getModeMeta(effectiveMode).label }}</span>
                    <svg
                      v-if="!(activeSession && stageMode === 'conversation')"
                      width="12"
                      height="12"
                      viewBox="0 0 16 16"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M4.5 6.5L8 10L11.5 6.5"
                        stroke="currentColor"
                        stroke-width="1.4"
                        stroke-linecap="round"
                      />
                    </svg>
                  </button>

                  <Transition name="anchored-popup">
                    <div
                      v-if="activePopup === 'mode'"
                      class="anchored-menu"
                      role="listbox"
                      aria-label="会话执行模式"
                    >
                      <button
                        v-for="m in (['ask', 'plan', 'isolated'] as SessionMode[])"
                        :key="m"
                        type="button"
                        role="option"
                        :aria-selected="draftMode === m"
                        class="menu-option interactive"
                        :class="{ 'menu-option--selected': draftMode === m }"
                        @click="
                          draftMode = m;
                          activePopup = null;
                        "
                      >
                        <span class="menu-opt-body">
                          <span class="menu-opt-title">{{ getModeMeta(m).label }}</span>
                          <span class="menu-opt-sub">{{ getModeMeta(m).description }}</span>
                        </span>
                      </button>
                    </div>
                  </Transition>
                </div>

                <!-- 3. Skill Selector -->
                <div v-if="skills.length > 0 || effectiveSkill" class="popup-anchor">
                  <button
                    ref="skillTriggerRef"
                    type="button"
                    class="ctrl-chip interactive"
                    :class="{ 'ctrl-chip--accent': Boolean(effectiveSkill) }"
                    :disabled="Boolean(activeSession && stageMode === 'conversation')"
                    aria-haspopup="listbox"
                    :aria-expanded="activePopup === 'skill'"
                    @click="
                      !(activeSession && stageMode === 'conversation') && togglePopup('skill')
                    "
                  >
                    <span>{{ effectiveSkill ? `技能: ${effectiveSkill.name}` : '选用技能' }}</span>
                  </button>

                  <Transition name="anchored-popup">
                    <div
                      v-if="activePopup === 'skill'"
                      class="anchored-menu anchored-menu--wide"
                      role="listbox"
                      aria-label="专家技能列表"
                    >
                      <div class="menu-search-box">
                        <input
                          v-model="skillFilter"
                          type="text"
                          class="field-input menu-search-input"
                          placeholder="搜索技能或作者…"
                          aria-label="搜索技能"
                        />
                      </div>
                      <button
                        v-if="draftSkillId"
                        type="button"
                        class="menu-option interactive"
                        @click="
                          draftSkillId = null;
                          activePopup = null;
                        "
                      >
                        <span class="menu-opt-title">不使用预设技能</span>
                      </button>
                      <button
                        v-for="sk in filteredSkills"
                        :key="sk.id"
                        type="button"
                        role="option"
                        :aria-selected="draftSkillId === sk.id"
                        class="menu-option interactive"
                        :class="{ 'menu-option--selected': draftSkillId === sk.id }"
                        @click="
                          draftSkillId = sk.id;
                          activePopup = null;
                        "
                      >
                        <span class="menu-opt-body">
                          <span class="menu-opt-title">
                            {{ sk.name }}
                            <span v-if="sk.author" class="skill-author">· {{ sk.author }}</span>
                          </span>
                          <span class="menu-opt-sub">{{ sk.description }}</span>
                        </span>
                      </button>
                    </div>
                  </Transition>
                </div>

                <!-- 4. Folder Attach / Clear in Composer -->
                <div class="folder-inline-group">
                  <button
                    type="button"
                    class="ctrl-chip interactive"
                    :title="effectiveWorkspacePath || '关联或新建本地工作文件夹'"
                    @click="handlePickOrAttachWorkspace"
                  >
                    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <path
                        d="M2.2 4.5C2.2 3.95 2.65 3.5 3.2 3.5H6.3L7.6 5H12.8C13.35 5 13.8 5.45 13.8 6V11.8C13.8 12.35 13.35 12.8 12.8 12.8H3.2C2.65 12.8 2.2 12.35 2.2 11.8V4.5Z"
                        stroke="currentColor"
                        stroke-width="1.35"
                      />
                    </svg>
                    <span>
                      {{
                        effectiveWorkspacePath
                          ? getPathBasename(effectiveWorkspacePath)
                          : '目录'
                      }}
                    </span>
                  </button>
                  <button
                    v-if="!isContinuingSession && draftWorkspacePath"
                    type="button"
                    class="ctrl-chip-clear interactive"
                    title="移除所选目录"
                    aria-label="移除所选目录"
                    @click="clearDraftWorkspace"
                  >
                    ×
                  </button>
                </div>
              </div>

              <!-- Right Actions: Stop vs Steer ("调整任务") when busy, or Send -->
              <div class="composer-controls-right">
                <template v-if="isSessionBusy && isContinuingSession">
                  <button
                    type="button"
                    class="btn btn-danger interactive composer-submit-btn"
                    :disabled="isCancelling"
                    aria-label="停止当前运行中的任务"
                    @click="handleCancelSession"
                  >
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                      <rect x="2" y="2" width="8" height="8" rx="1.5" fill="currentColor" />
                    </svg>
                    <span>{{ isCancelling ? '停止中' : '停止' }}</span>
                  </button>

                  <button
                    type="button"
                    class="btn btn-primary interactive composer-submit-btn"
                    :disabled="isSending || !draftText.trim()"
                    title="保留现有产物、中断当前轮次并按新指示继续 (Enter)"
                    aria-label="调整当前运行中的任务"
                    @click="submitMessage(false, true)"
                  >
                    <span>{{ isSending ? '提交中' : '调整任务' }}</span>
                  </button>
                </template>

                <button
                  v-else
                  type="button"
                  class="btn btn-primary interactive composer-submit-btn"
                  :disabled="isSending || !draftText.trim()"
                  aria-label="发送任务指令"
                  @click="submitMessage(false, false)"
                >
                  <span>{{ isSending ? '发送中' : '发送' }}</span>
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path
                      d="M8 12.8V3.5M8 3.5L4.3 7.2M8 3.5L11.7 7.2"
                      stroke="currentColor"
                      stroke-width="1.6"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </div>
      </footer>
    </div>

    <!-- ── Connections Management Modal (Teleport to body) ────────────── -->
    <Teleport to="body">
      <Transition name="modal-fade">
        <div
          v-if="showConnectionsModal"
          class="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="conn-modal-title"
          @click.self="showConnectionsModal = false"
        >
          <div class="modal-card connections-modal">
            <div class="modal-head">
              <h2 id="conn-modal-title" class="modal-title">模型与代理连接</h2>
              <button
                type="button"
                class="icon-btn interactive"
                aria-label="关闭连接管理"
                @click="showConnectionsModal = false"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path
                    d="M4 4L12 12M12 4L4 12"
                    stroke="currentColor"
                    stroke-width="1.4"
                    stroke-linecap="round"
                  />
                </svg>
              </button>
            </div>

            <div class="modal-body">
              <!-- Discovered & Configured Connections -->
              <div class="conn-section-label">已配置连接</div>
              <div v-if="connections.length === 0" class="conn-empty">
                当前尚无连接，请在下方添加本地官方代理或兼容 API
              </div>
              <div v-else class="conn-list">
                <div
                  v-for="c in connections"
                  :key="c.id"
                  class="conn-card"
                  :class="{ 'conn-card--selected': draftConnectionId === c.id }"
                >
                  <div class="conn-card-main">
                    <div class="conn-card-top">
                      <span class="conn-avail-dot" :data-ok="c.available"></span>
                      <span class="conn-card-label">{{ c.label }}</span>
                      <span class="meta-tag">{{ getConnectionKindLabel(c.kind) }}</span>
                      <span v-if="c.billing" class="meta-tag">{{ c.billing }}</span>
                    </div>
                    <div class="conn-card-detail">
                      <span v-if="c.model" class="mono">{{ c.model }}</span>
                      <span v-if="c.detail">{{ c.detail }}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    class="btn btn-secondary interactive"
                    @click="
                      draftConnectionId = c.id;
                      showConnectionsModal = false;
                    "
                  >
                    选用
                  </button>
                </div>
              </div>

              <!-- Add New Connection Form -->
              <div class="conn-add-block">
                <div class="conn-tabs" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    :aria-selected="connFormTab === 'runner'"
                    class="seg-btn interactive"
                    :class="{ 'seg-btn--active': connFormTab === 'runner' }"
                    @click="connFormTab = 'runner'"
                  >
                    本地官方代理 (Codex / Claude / Antigravity)
                  </button>
                  <button
                    type="button"
                    role="tab"
                    :aria-selected="connFormTab === 'api'"
                    class="seg-btn interactive"
                    :class="{ 'seg-btn--active': connFormTab === 'api' }"
                    @click="connFormTab = 'api'"
                  >
                    OpenAI 兼容 API
                  </button>
                </div>

                <form class="conn-form" @submit.prevent="submitNewConnection">
                  <template v-if="connFormTab === 'runner'">
                    <div class="form-row-grid">
                      <div>
                        <label class="field-label" for="runner-kind">代理类型</label>
                        <select
                          id="runner-kind"
                          :value="runnerForm.kind"
                          class="field-select"
                          @change="
                            handleRunnerKindChange(
                              ($event.target as HTMLSelectElement).value as OfficialRunnerKind,
                            )
                          "
                        >
                          <option value="codex">Codex (本地 CLI)</option>
                          <option value="claude">Claude Code (本地 CLI)</option>
                          <option value="antigravity">Google Antigravity (本地)</option>
                        </select>
                      </div>
                      <div>
                        <label class="field-label" for="runner-label">显示名称</label>
                        <input
                          id="runner-label"
                          v-model="runnerForm.label"
                          type="text"
                          class="field-input"
                          placeholder="例如：Codex 主力"
                        />
                      </div>
                    </div>
                    <div>
                      <label class="field-label" for="runner-model">指定模型（可选）</label>
                      <input
                        id="runner-model"
                        v-model="runnerForm.model"
                        type="text"
                        class="field-input mono"
                        placeholder="留空则沿用本地代理默认模型"
                      />
                      <div class="field-hint">
                        自动探测本机已安装命令；登录态与配额提示在实际执行时由代理原样返回
                      </div>
                    </div>
                  </template>

                  <template v-else>
                    <div class="form-row-grid">
                      <div>
                        <label class="field-label" for="api-label">连接名称</label>
                        <input
                          id="api-label"
                          v-model="apiForm.label"
                          type="text"
                          class="field-input"
                          placeholder="例如：DeepSeek API"
                        />
                      </div>
                      <div>
                        <label class="field-label" for="api-model">模型名称</label>
                        <input
                          id="api-model"
                          v-model="apiForm.model"
                          type="text"
                          class="field-input mono"
                          placeholder="例如：deepseek-chat"
                        />
                      </div>
                    </div>

                    <div>
                      <label class="field-label" for="api-base">接口地址 (Base URL)</label>
                      <input
                        id="api-base"
                        v-model="apiForm.baseUrl"
                        type="url"
                        class="field-input mono"
                        placeholder="https://api.openai.com/v1"
                      />
                    </div>

                    <div class="form-row-grid">
                      <div>
                        <label class="field-label" for="api-auth-mode">凭据方式</label>
                        <select
                          id="api-auth-mode"
                          v-model="apiForm.authMode"
                          class="field-select"
                        >
                          <option value="apiKey">直接输入密钥 (系统加密存储)</option>
                          <option value="envName">读取本机环境变量</option>
                        </select>
                      </div>
                      <div v-if="apiForm.authMode === 'apiKey'">
                        <label class="field-label" for="api-key">API Key</label>
                        <input
                          id="api-key"
                          v-model="apiForm.apiKey"
                          type="password"
                          autocomplete="off"
                          class="field-input mono"
                          placeholder="sk-..."
                        />
                      </div>
                      <div v-else>
                        <label class="field-label" for="api-env">环境变量名</label>
                        <input
                          id="api-env"
                          v-model="apiForm.envName"
                          type="text"
                          class="field-input mono"
                          placeholder="OPENAI_API_KEY"
                        />
                      </div>
                    </div>
                  </template>

                  <div v-if="connFormError" class="conn-error">{{ connFormError }}</div>

                  <div class="conn-submit-row">
                    <button
                      type="submit"
                      class="btn btn-primary interactive"
                      :disabled="connSubmitting"
                    >
                      {{ connSubmitting ? '保存中…' : '保存连接' }}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        </div>
      </Transition>

      <!-- App-Wide Surviving Toast Host -->
      <div class="toast-host" aria-live="polite">
        <TransitionGroup name="toast-anim">
          <div
            v-for="t in toasts"
            :key="t.id"
            class="toast-item"
            :data-tone="t.tone"
          >
            {{ t.message }}
          </div>
        </TransitionGroup>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.workbench-shell {
  display: flex;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  background: var(--bg);
  color: var(--ink);
}

.mono {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.tabular {
  font-variant-numeric: tabular-nums;
}

/* ── Left Sidebar Rail ──────────────────────────────────────────────────── */

.sidebar-rail {
  width: var(--sidebar-w);
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-subtle);
  border-right: 1px solid var(--line);
  height: 100%;
}

.sidebar-top {
  height: 44px;
  padding: 0 10px 0 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
}

.brand-lockup {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--ink);
}

.brand-mark {
  color: var(--ink);
}

.brand-name {
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.01em;
}

.sidebar-switcher {
  display: grid;
  grid-template-columns: minmax(74px, 0.76fr) minmax(0, 1.24fr);
  gap: 2px;
  margin: 4px 10px 8px;
  padding: 3px;
  border-radius: var(--radius-md);
  background: var(--surface-2);
}

.sidebar-switcher .seg-btn {
  padding: 0 6px;
  gap: 5px;
  white-space: nowrap;
}

.sidebar-switcher .seg-btn svg {
  flex-shrink: 0;
}

.seg-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 28px;
  padding: 0 8px;
  border-radius: var(--radius-sm);
  font-size: 13px;
  font-weight: 500;
  color: var(--muted);
  transition:
    color var(--dur-1) var(--ease-out),
    background-color var(--dur-1) var(--ease-out);
}

.seg-btn--active {
  background: var(--surface);
  color: var(--ink);
  border: 1px solid var(--line);
}

.seg-live-count {
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: var(--radius-pill);
  background: var(--run-soft);
  color: var(--run);
  font-size: 11px;
  font-weight: 600;
  line-height: 16px;
  text-align: center;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}

.sidebar-new-wrap {
  padding: 0 10px 8px;
}

.new-session-btn {
  width: 100%;
  height: 34px;
  padding: 0 10px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 500;
}

.new-session-btn--current {
  border-color: var(--accent);
}

.kbd-hint {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--faint);
}

.sessions-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 4px 8px 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.sidebar-skeleton-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 6px 4px;
}

.skeleton-row {
  height: 44px;
  border-radius: var(--radius-md);
  background: var(--surface-2);
  opacity: 0.65;
}

.sidebar-empty {
  padding: 20px 12px;
  font-size: 12px;
  color: var(--faint);
  line-height: 1.6;
}

.session-row {
  width: 100%;
  padding: 8px 10px;
  border-radius: var(--radius-md);
  display: flex;
  align-items: flex-start;
  gap: 9px;
  text-align: left;
  color: var(--ink);
}

.session-row--active {
  background: var(--surface-2);
}

.session-dot {
  width: 7px;
  height: 7px;
  margin-top: 6px;
  border-radius: var(--radius-pill);
  flex-shrink: 0;
  background: var(--faint);
}

.session-dot[data-tone='run'] {
  background: var(--run);
}
.session-dot[data-tone='wait'] {
  background: var(--wait);
}
.session-dot[data-tone='done'] {
  background: var(--done);
}
.session-dot[data-tone='fail'] {
  background: var(--fail);
}
.session-dot[data-tone='block'] {
  background: var(--block);
}

.session-row-body {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.session-row-title {
  font-size: 13px;
  font-weight: 400;
  line-height: 1.35;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.session-row--active .session-row-title {
  font-weight: 500;
}

.session-row-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--faint);
  min-width: 0;
}

.meta-folder {
  max-width: 96px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.meta-tag {
  padding: 1px 5px;
  border-radius: var(--radius-xs);
  background: var(--surface-2);
  color: var(--muted);
  font-size: 11px;
  white-space: nowrap;
}

.meta-time {
  margin-left: auto;
  flex-shrink: 0;
  font-size: 11px;
}

.sidebar-footer {
  padding: 8px 10px;
  border-top: 1px solid var(--line);
  display: flex;
  align-items: center;
  gap: 4px;
}

.footer-action {
  flex: 1;
  height: 30px;
  padding: 0 8px;
  border-radius: var(--radius-sm);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 500;
  color: var(--muted);
}

.footer-action:hover {
  color: var(--ink);
}

/* ── Main Header Bar ────────────────────────────────────────────────────── */

.main-column {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--bg);
}

.topbar {
  height: 44px;
  padding: 0 12px 0 16px;
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-shrink: 0;
}

.topbar-left {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 10px;
}

.topbar-title {
  margin: 0;
  font-size: 14px;
  font-weight: 500;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 380px;
}

.readonly-badge {
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--line);
  font-size: 12px;
  color: var(--muted);
  white-space: nowrap;
}

.reconnect-indicator {
  font-size: 12px;
  color: var(--wait);
  white-space: nowrap;
}

.topbar-right {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.telemetry-strip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 26px;
  padding: 0 10px;
  border-radius: var(--radius-pill);
  background: var(--surface);
  border: 1px solid var(--line);
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--muted);
}

.telemetry-rate {
  color: var(--run);
  font-weight: 500;
}

.workspace-chip {
  display: inline-flex;
  align-items: center;
  height: 28px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--surface);
  overflow: hidden;
}

.workspace-chip-open {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 100%;
  padding: 0 9px;
  font-size: 12px;
  color: var(--ink);
  max-width: 180px;
}

.workspace-chip-open span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.workspace-chip-switch {
  height: 100%;
  padding: 0 8px;
  border-left: 1px solid var(--line);
  font-size: 12px;
  color: var(--muted);
}

.topbar-toggle--active {
  background: var(--surface-2);
  color: var(--ink);
}

.win-controls-spacer {
  width: var(--win-controls-w);
  flex-shrink: 0;
}

.surface-error-banner {
  padding: 8px 16px;
  background: var(--fail-soft);
  color: var(--fail);
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 13px;
}

.stage-body {
  flex: 1;
  min-height: 0;
  display: flex;
  position: relative;
  overflow: hidden;
}

/* ── Spatial Team / Parallel Activity Stage ─────────────────────────────── */

.team-stage {
  flex: 1;
  min-width: 0;
  display: flex;
  position: relative;
  overflow: hidden;
  background-color: var(--bg);
  background-image: radial-gradient(var(--line-strong) 1px, transparent 1px);
  background-size: 20px 20px;
}

.team-canvas-scroll {
  flex: 1;
  overflow: auto;
  position: relative;
}

.team-empty-state {
  max-width: 440px;
  margin: 12vh auto 0;
  padding: 28px 24px;
  border-radius: var(--radius-xl);
  background: var(--surface);
  border: 1px solid var(--line);
  text-align: center;
}

.team-empty-glyph {
  color: var(--muted);
  margin-bottom: 12px;
}

.empty-heading {
  margin: 0 0 8px;
  font-size: 16px;
  font-weight: 500;
  color: var(--ink);
}

.empty-sub {
  margin: 0;
  font-size: 13px;
  line-height: 1.65;
  color: var(--muted);
}

.spatial-board {
  position: relative;
  min-width: 100%;
}

.spatial-svg {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 2;
}

.edge-group--idle {
  color: var(--line-strong);
}

.edge-group--live {
  color: var(--run);
}

.spatial-edge {
  stroke: currentColor;
  stroke-width: 1.5;
}

@keyframes shift-edge-flow {
  from {
    stroke-dashoffset: 18;
  }
  to {
    stroke-dashoffset: 0;
  }
}

.spatial-edge--live {
  stroke-width: 1.8;
  stroke-dasharray: 5 4;
  animation: shift-edge-flow 0.9s linear infinite;
}

.edge-badge-group {
  pointer-events: auto;
}

.edge-badge-bg {
  fill: var(--surface);
  stroke: var(--line);
  stroke-width: 1;
}

.edge-badge-text {
  fill: var(--muted);
  font-size: 11px;
}

.workspace-zone-frame {
  position: absolute;
  top: 0;
  left: 0;
  border-radius: var(--radius-xl);
  background: color-mix(in srgb, var(--surface) 72%, var(--bg));
  border: 1px solid var(--line);
  z-index: 1;
}

.workspace-zone-frame--live {
  border-color: var(--line-strong);
}

.zone-header {
  height: 38px;
  padding: 0 14px;
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--muted);
}

.zone-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--ink);
}

.zone-path {
  font-size: 11.5px;
  color: var(--faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.zone-count {
  margin-left: auto;
  font-size: 11.5px;
  color: var(--faint);
  flex-shrink: 0;
}

.actor-station {
  position: absolute;
  top: 0;
  left: 0;
  width: 264px;
  min-height: 108px;
  padding: 11px 13px;
  border-radius: var(--radius-lg);
  background: var(--surface);
  border: 1px solid var(--line-strong);
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 6px;
  z-index: 3;
  transition: border-color var(--dur-1) var(--ease-out);
}

.actor-callout {
  position: absolute;
  top: -11px;
  right: 10px;
  max-width: 168px;
  height: 20px;
  padding: 0 8px;
  border-radius: var(--radius-pill);
  font-size: 11px;
  font-weight: 500;
  line-height: 18px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  border: 1px solid var(--line-strong);
  background: var(--surface);
}

.actor-callout--run {
  color: var(--run);
  border-color: var(--run);
}

.actor-callout--wait {
  color: var(--wait);
  border-color: var(--wait);
}

.actor-station--live {
  border-color: var(--run);
}

.actor-station--selected {
  border-color: var(--key);
  box-shadow: var(--ring);
}

.actor-top {
  display: flex;
  align-items: center;
  gap: 6px;
}

.actor-glyph {
  width: 22px;
  height: 22px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  color: var(--ink);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.actor-provider {
  font-size: 12px;
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.actor-status {
  margin-left: auto;
}

.actor-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.actor-role-row {
  display: flex;
  align-items: center;
}

.actor-role-badge {
  display: inline-flex;
  align-items: center;
  max-width: 196px;
  height: 20px;
  padding: 0 7px;
  border-radius: var(--radius-xs);
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 11px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.actor-telemetry {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 11px;
  color: var(--faint);
}

.actor-model {
  font-family: var(--font-mono);
  max-width: 110px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.session-row {
  content-visibility: auto;
  contain-intrinsic-size: auto 56px;
}

.actor-rate {
  margin-left: auto;
  font-family: var(--font-mono);
  color: var(--done);
}

.actor-updated {
  margin-left: auto;
}

.actor-plan {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 2px;
}

.actor-plan-track {
  flex: 1;
  height: 4px;
  border-radius: var(--radius-pill);
  background: var(--surface-2);
  overflow: hidden;
}

.actor-plan-fill {
  height: 100%;
  background: var(--accent);
}

.actor-plan-label {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--muted);
}

/* Actor Peek Drawer */
.actor-peek-drawer {
  width: 340px;
  flex-shrink: 0;
  border-left: 1px solid var(--line);
  background: var(--surface);
  display: flex;
  flex-direction: column;
  height: 100%;
}

.peek-header {
  padding: 12px 14px;
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.peek-title {
  font-size: 14px;
  font-weight: 500;
  color: var(--ink);
}

.peek-sub {
  margin-top: 2px;
  font-size: 12px;
  color: var(--muted);
}

.peek-meta-bar {
  padding: 8px 14px;
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--muted);
}

.peek-rate {
  font-family: var(--font-mono);
  color: var(--run);
}

.peek-relations {
  padding: 7px 14px;
  border-bottom: 1px solid var(--line);
  background: var(--bg);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.peek-rel-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  min-width: 0;
}

.peek-rel-kind {
  color: var(--accent);
  font-weight: 500;
  flex-shrink: 0;
}

.peek-rel-raw {
  color: var(--faint);
  font-size: 11px;
  flex-shrink: 0;
}

.peek-rel-target {
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.peek-feed {
  flex: 1;
  overflow-y: auto;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.peek-empty {
  font-size: 13px;
  color: var(--faint);
}

.peek-event-item {
  padding: 8px 10px;
  border-radius: var(--radius-md);
  background: var(--bg);
  border: 1px solid var(--line);
  font-size: 12px;
}

.peek-ev-role {
  font-size: 11px;
  font-weight: 500;
  color: var(--faint);
  margin-bottom: 3px;
}

.peek-ev-text {
  color: var(--ink);
  display: -webkit-box;
  -webkit-line-clamp: 4;
  -webkit-box-orient: vertical;
  overflow: hidden;
  white-space: pre-wrap;
  line-height: 1.5;
}

.peek-ev-tool {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.tool-ok-tag {
  color: var(--done);
}
.tool-fail-tag {
  color: var(--fail);
}
.tool-run-tag {
  color: var(--run);
}

.peek-ev-status {
  color: var(--fail);
}

.peek-footer {
  padding: 12px 14px;
  border-top: 1px solid var(--line);
}

.peek-open-btn {
  width: 100%;
}

/* ── Conversation Transcript Stage ──────────────────────────────────────── */

.conversation-stage {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  position: relative;
}

.transcript-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 24px 20px 16px;
}

.transcript-column {
  max-width: 780px;
  margin: 0 auto;
  width: 100%;
}

.draft-stage-intro {
  margin: 14vh auto 24px;
  max-width: 620px;
}

.draft-heading {
  margin: 0 0 8px;
  font-size: 20px;
  font-weight: 500;
  line-height: 1.35;
  color: var(--ink);
}

.draft-sub {
  margin: 0 0 20px;
  font-size: 14px;
  line-height: 1.65;
  color: var(--muted);
}

.draft-quick-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.context-pill {
  height: 32px;
  padding: 0 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--muted);
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
}

.context-pill:hover {
  color: var(--ink);
  border-color: var(--line-strong);
}

.session-loading {
  padding: 36px 0;
  text-align: center;
  font-size: 13px;
  color: var(--faint);
}

.inline-plan-bar {
  margin-bottom: 16px;
  padding: 8px 12px;
  border-radius: var(--radius-md);
  background: var(--surface);
  border: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 13px;
}

.inline-plan-left {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 10px;
}

.inline-plan-count {
  font-weight: 500;
  color: var(--accent);
  white-space: nowrap;
}

.inline-plan-active {
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.inline-plan-more {
  height: 26px;
  padding: 0 8px;
}

.timeline-list {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding-bottom: 16px;
}

.msg-user {
  display: flex;
  justify-content: flex-end;
}

.msg-user-bubble {
  max-width: 82%;
  padding: 10px 14px;
  border-radius: var(--radius-lg);
  background: var(--surface-2);
  color: var(--ink);
  font-size: 14px;
  line-height: 1.65;
  white-space: pre-wrap;
  word-break: break-word;
}

.msg-assistant {
  color: var(--ink);
  font-size: 14px;
  line-height: 1.7;
}

.md-prose > *:first-child {
  margin-top: 0;
}
.md-prose > *:last-child {
  margin-bottom: 0;
}

.md-heading {
  margin: 16px 0 8px;
  font-weight: 600;
  line-height: 1.35;
  color: var(--ink);
}
.md-heading[data-level='1'],
.md-heading[data-level='2'] {
  font-size: 16px;
}
.md-heading[data-level='3'],
.md-heading[data-level='4'] {
  font-size: 14px;
}

.md-p {
  margin: 0 0 10px;
  white-space: pre-wrap;
  word-break: break-word;
}

.md-inline-code {
  padding: 1px 5px;
  border-radius: var(--radius-xs);
  background: var(--code-bg);
  border: 1px solid var(--line);
  font-family: var(--font-mono);
  font-size: 12.5px;
}

.md-link {
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.md-code-card {
  margin: 10px 0;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--code-bg);
  overflow: hidden;
}

.md-code-bar {
  height: 30px;
  padding: 0 10px 0 12px;
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  color: var(--faint);
}

.md-code-lang {
  font-family: var(--font-mono);
}

.md-copy-btn {
  padding: 2px 8px;
  border-radius: var(--radius-xs);
  font-size: 12px;
  color: var(--muted);
}

.md-pre {
  margin: 0;
  padding: 12px;
  overflow-x: auto;
  font-family: var(--font-mono);
  font-size: 12.5px;
  line-height: 1.55;
}

.md-quote {
  margin: 10px 0;
  padding: 4px 0 4px 12px;
  border-left: 2px solid var(--line-strong);
  color: var(--muted);
}

.md-list {
  margin: 0 0 10px;
  padding-left: 20px;
}

.md-list li {
  margin-bottom: 4px;
}

.md-table-wrap {
  margin: 10px 0;
  overflow-x: auto;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
}

.md-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.md-table th,
.md-table td {
  padding: 7px 10px;
  border-bottom: 1px solid var(--line);
  text-align: left;
}

.md-table th {
  background: var(--surface);
  font-weight: 500;
}

.md-hr {
  border: 0;
  border-top: 1px solid var(--line);
  margin: 14px 0;
}

.stream-vital {
  margin-top: 6px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--run);
}

.interrupted-tag {
  margin-top: 6px;
  font-size: 12px;
  color: var(--block);
}

/* Tool Trace Card */
.tool-trace-card {
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--surface);
  overflow: hidden;
}

.tool-trace-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-right: 6px;
}

.tool-trace-head {
  flex: 1;
  min-width: 0;
  min-height: 34px;
  padding: 6px 10px;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  text-align: left;
}

.tool-state-dot {
  width: 7px;
  height: 7px;
  border-radius: var(--radius-pill);
  flex-shrink: 0;
}

.tool-state-dot[data-state='run'] {
  background: var(--run);
}
.tool-state-dot[data-state='done'] {
  background: var(--done);
}
.tool-state-dot[data-state='fail'] {
  background: var(--fail);
}

.tool-name {
  font-weight: 500;
  color: var(--ink);
  flex-shrink: 0;
}

.tool-detail {
  color: var(--faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 380px;
}

.tool-spacer {
  flex: 1;
}

.tool-dur {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--faint);
}

.tool-reveal-btn {
  height: 22px;
  padding: 0 8px;
  border-radius: var(--radius-xs);
  border: 1px solid var(--line-strong);
  background: var(--bg);
  color: var(--ink);
  font-size: 11.5px;
  font-weight: 500;
  flex-shrink: 0;
}

.tool-reveal-btn:not(:disabled):hover {
  border-color: var(--accent);
  color: var(--accent);
}

.tool-status-text {
  font-size: 12px;
  color: var(--muted);
}

.tool-chevron {
  color: var(--faint);
  transition: transform var(--dur-1) var(--ease-out);
}

.tool-chevron--open {
  transform: rotate(180deg);
}

.tool-trace-body {
  padding: 10px 12px;
  border-top: 1px solid var(--line);
  background: var(--code-bg);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.tool-k {
  display: block;
  font-size: 11px;
  color: var(--faint);
  margin-bottom: 4px;
}

.tool-pre {
  margin: 0;
  max-height: 240px;
  overflow: auto;
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-all;
}

/* Approval Card */
.approval-card {
  padding: 12px 14px;
  border-radius: var(--radius-lg);
  border: 1px solid var(--line);
  background: var(--surface);
}

.approval-card[data-pending='true'] {
  border-color: var(--wait);
}

.approval-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.approval-name {
  font-size: 13px;
  font-weight: 500;
}

.approval-time {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--faint);
}

.approval-detail {
  margin: 8px 0 0;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  background: var(--code-bg);
  border: 1px solid var(--line);
  font-family: var(--font-mono);
  font-size: 12px;
  overflow-x: auto;
  white-space: pre-wrap;
}

.approval-actions {
  margin-top: 10px;
  display: flex;
  gap: 8px;
}

/* Status Notice & Review Row */
.status-notice {
  padding: 9px 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--surface);
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 13px;
}

.status-notice[data-tone='fail'] {
  background: var(--fail-soft);
  color: var(--fail);
  border-color: transparent;
}

.status-notice[data-tone='block'] {
  background: var(--block-soft);
  color: var(--block);
  border-color: transparent;
}

.status-notice-label {
  font-weight: 500;
  flex-shrink: 0;
}

.status-notice-msg {
  word-break: break-word;
}

.review-event-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--muted);
}

.review-base {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--faint);
}

.jump-bottom-pill {
  position: absolute;
  bottom: 12px;
  left: 50%;
  transform: translateX(-50%);
  height: 30px;
  padding: 0 14px;
  border-radius: var(--radius-pill);
  background: var(--surface);
  border: 1px solid var(--line-strong);
  box-shadow: var(--shadow-float);
  font-size: 12px;
  font-weight: 500;
  color: var(--ink);
}

/* ── Right Contextual Inspector Drawer ──────────────────────────────────── */

.inspector-drawer {
  width: var(--inspector-w);
  flex-shrink: 0;
  border-left: 1px solid var(--line);
  background: var(--surface);
  display: flex;
  flex-direction: column;
  height: 100%;
}

.inspector-header {
  height: 42px;
  padding: 0 10px 0 12px;
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.inspector-tabs {
  display: flex;
  gap: 4px;
}

.insp-tab {
  height: 28px;
  padding: 0 10px;
  border-radius: var(--radius-sm);
  font-size: 13px;
  font-weight: 500;
  color: var(--muted);
}

.insp-tab--active {
  background: var(--surface-2);
  color: var(--ink);
}

.inspector-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.diff-toolbar {
  padding: 8px 12px;
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.diff-meta {
  display: flex;
  align-items: center;
  gap: 8px;
}

.diff-base {
  font-size: 12px;
  color: var(--faint);
}

.diff-toolbar-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.diff-base-bar {
  padding: 6px 10px;
  border-bottom: 1px solid var(--line);
  background: var(--bg);
  display: flex;
  align-items: center;
  gap: 6px;
}

.diff-base-input {
  height: 28px;
  padding: 0 8px;
  font-size: 12px;
  flex: 1;
  min-width: 0;
}

.diff-base-btn {
  height: 28px;
  padding: 0 9px;
  font-size: 12px;
}

.insp-empty {
  padding: 20px 14px;
  font-size: 13px;
  color: var(--faint);
}

.insp-error {
  padding: 14px;
  font-size: 13px;
  color: var(--fail);
}

.diff-file-list {
  max-height: 196px;
  overflow-y: auto;
  border-bottom: 1px solid var(--line);
  padding: 4px 6px;
}

.diff-file-filter-reset {
  width: 100%;
  padding: 4px 8px;
  text-align: left;
  font-size: 12px;
  color: var(--accent);
}

.diff-file-row {
  display: flex;
  align-items: center;
  gap: 4px;
  border-radius: var(--radius-sm);
}

.diff-file-row--selected {
  background: var(--surface-2);
}

.diff-file-select {
  flex: 1;
  min-width: 0;
  padding: 5px 8px;
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: left;
}

.diff-status-code {
  width: 16px;
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  text-align: center;
  flex-shrink: 0;
}
.diff-status-code[data-tone='add'] {
  color: var(--done);
}
.diff-status-code[data-tone='del'] {
  color: var(--fail);
}
.diff-status-code[data-tone='mod'] {
  color: var(--run);
}

.diff-file-path {
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.diff-review-btn {
  padding: 3px 8px;
  margin-right: 4px;
  border-radius: var(--radius-xs);
  border: 1px solid var(--line);
  font-size: 11px;
  color: var(--muted);
  flex-shrink: 0;
}

.diff-review-btn--done {
  border-color: var(--done);
  color: var(--done);
  background: var(--done-soft);
}

.diff-truncated-note {
  padding: 5px 12px;
  background: var(--wait-soft);
  color: var(--wait);
  font-size: 12px;
}

.diff-patch-scroll {
  flex: 1;
  overflow: auto;
  background: var(--code-bg);
  font-size: 12px;
  line-height: 1.5;
}

.diff-line {
  display: flex;
  min-width: max-content;
  padding: 0 10px;
}

.diff-line[data-kind='file-header'] {
  padding: 6px 10px;
  background: var(--surface-2);
  color: var(--ink);
  font-weight: 500;
  border-top: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
}

.diff-line[data-kind='hunk'] {
  padding: 3px 10px;
  color: var(--accent);
  background: var(--accent-soft);
}

.diff-line[data-kind='add'] {
  background: var(--diff-add-bg);
  color: var(--diff-add-ink);
}

.diff-line[data-kind='del'] {
  background: var(--diff-del-bg);
  color: var(--diff-del-ink);
}

.diff-ln {
  width: 36px;
  flex-shrink: 0;
  color: var(--faint);
  user-select: none;
  text-align: right;
  padding-right: 8px;
}

.diff-code {
  white-space: pre;
}

.inspector-plan-body {
  overflow-y: auto;
  padding: 14px;
  gap: 20px;
}

.insp-sec-title {
  margin: 0 0 10px;
  font-size: 13px;
  font-weight: 500;
  color: var(--muted);
}

.plan-checklist {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.plan-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 13px;
  line-height: 1.5;
}

.plan-item[data-status='completed'] {
  color: var(--muted);
}
.plan-item[data-status='completed'] .plan-indicator {
  color: var(--done);
}
.plan-item[data-status='in_progress'] .plan-indicator {
  color: var(--run);
}
.plan-item[data-status='pending'] .plan-indicator {
  color: var(--faint);
}

.usage-grid {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.usage-row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  font-size: 13px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--line);
}

.usage-row dt {
  color: var(--muted);
}
.usage-row dd {
  margin: 0;
  color: var(--ink);
  text-align: right;
}

/* ── Tactile Floating Composer & Anchored 150ms Popups ──────────────────── */

@keyframes shift-composer-enter {
  from {
    opacity: 0;
    transform: translateY(10px) scale(0.95);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

.composer-dock {
  flex-shrink: 0;
  padding: 8px 20px 16px;
  background: var(--bg);
}

.composer-frame {
  max-width: 780px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.docked-approval-strip,
.composer-error-strip,
.external-composer-bar {
  padding: 8px 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--surface);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 13px;
}

.docked-approval-strip {
  border-color: var(--wait);
}

.docked-approval-info {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
}

.docked-approval-cmd {
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.docked-approval-btns {
  display: flex;
  gap: 6px;
  flex-shrink: 0;
}

.composer-error-strip {
  background: var(--fail-soft);
  color: var(--fail);
  border-color: transparent;
}

.tactile-composer {
  transform-origin: bottom center;
  border-radius: var(--radius-xl);
  background: var(--surface);
  border: 1px solid var(--line-strong);
  box-shadow:
    0 0 0 4px var(--bg),
    inset 0 1px 0 rgba(255, 255, 255, 0.08),
    0 12px 30px -10px rgba(8, 13, 20, 0.24),
    0 2px 6px -2px rgba(8, 13, 20, 0.12);
  padding: 10px 12px 10px 14px;
  animation: shift-composer-enter 240ms var(--ease-composer) both;
  transition: border-color var(--dur-1) var(--ease-out);
}

.tactile-composer:focus-within {
  border-color: var(--key);
}

.composer-textarea {
  width: 100%;
  min-height: 44px;
  max-height: 200px;
  border: 0;
  outline: none;
  box-shadow: none;
  resize: none;
  background: transparent;
  color: var(--ink);
  font-size: 14px;
  line-height: 1.55;
  padding: 0;
}

.composer-textarea::placeholder {
  color: var(--faint);
}

.composer-controls {
  margin-top: 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.composer-controls-left {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.popup-anchor {
  position: relative;
}

.ctrl-chip {
  height: 28px;
  padding: 0 9px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--muted);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 500;
}

.ctrl-chip:not(:disabled):hover {
  color: var(--ink);
  border-color: var(--line-strong);
}

.ctrl-chip--accent {
  color: var(--accent);
  border-color: var(--accent);
}

.folder-inline-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.ctrl-chip-clear {
  width: 24px;
  height: 28px;
  border-radius: var(--radius-sm);
  color: var(--faint);
  font-size: 14px;
}

.conn-avail-dot {
  width: 6px;
  height: 6px;
  border-radius: var(--radius-pill);
  background: var(--faint);
  flex-shrink: 0;
}

.conn-avail-dot[data-ok='true'] {
  background: var(--done);
}

/* Anchored 150ms Open / 120ms Close Popup Menu (Antigravity spec) */
.anchored-menu {
  position: absolute;
  bottom: calc(100% + 8px);
  left: 0;
  width: 268px;
  max-height: 300px;
  overflow-y: auto;
  padding: 5px;
  border-radius: var(--radius-lg);
  background: var(--surface);
  background: color-mix(in srgb, var(--surface) 88%, transparent);
  backdrop-filter: blur(20px) saturate(1.6);
  border: 1px solid var(--line-strong);
  box-shadow: var(--shadow-float);
  transform-origin: bottom left;
  z-index: 40;
}

.anchored-menu--wide {
  width: 320px;
}

.anchored-popup-enter-active {
  transition:
    opacity 150ms var(--ease-menu),
    transform 150ms var(--ease-menu);
}

.anchored-popup-leave-active {
  transition:
    opacity 120ms var(--ease-menu),
    transform 120ms var(--ease-menu);
}

.anchored-popup-enter-from,
.anchored-popup-leave-to {
  opacity: 0;
  transform: translateY(8px) scale(0.95);
}

.menu-search-box {
  padding: 4px 4px 6px;
}

.menu-search-input {
  height: 30px;
  font-size: 12px;
}

.menu-empty {
  padding: 10px;
  font-size: 12px;
  color: var(--faint);
}

.menu-option {
  width: 100%;
  padding: 7px 9px;
  border-radius: var(--radius-sm);
  display: flex;
  align-items: flex-start;
  gap: 8px;
  text-align: left;
}

.menu-option--selected {
  background: var(--surface-2);
}

.menu-opt-body {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.menu-opt-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--ink);
}

.skill-author {
  font-weight: 400;
  font-size: 12px;
  color: var(--faint);
}

.menu-opt-sub {
  font-size: 11.5px;
  color: var(--muted);
  line-height: 1.4;
}

.menu-divider {
  height: 1px;
  margin: 4px 0;
  background: var(--line);
}

.menu-action {
  width: 100%;
  padding: 7px 9px;
  border-radius: var(--radius-sm);
  text-align: left;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--accent);
}

.composer-submit-btn {
  height: 30px;
  padding: 0 13px;
  border-radius: var(--radius-md);
}

.composer-controls-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.external-bar-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

/* ── Connections Modal & App Toast Host ─────────────────────────────────── */

.modal-backdrop {
  position: fixed;
  inset: 0;
  background: var(--backdrop);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  z-index: 100;
}

.connections-modal {
  width: 100%;
  max-width: 580px;
  max-height: 86vh;
  border-radius: var(--radius-xl);
  background: var(--surface);
  border: 1px solid var(--line-strong);
  box-shadow: var(--shadow-float);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.modal-head {
  padding: 14px 18px;
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.modal-title {
  margin: 0;
  font-size: 16px;
  font-weight: 500;
}

.modal-body {
  padding: 16px 18px 20px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.conn-section-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--muted);
}

.conn-empty {
  font-size: 13px;
  color: var(--faint);
}

.conn-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.conn-card {
  padding: 10px 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.conn-card--selected {
  border-color: var(--accent);
}

.conn-card-top {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.conn-card-label {
  font-size: 13px;
  font-weight: 500;
}

.conn-card-detail {
  margin-top: 3px;
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--faint);
}

.conn-add-block {
  margin-top: 6px;
  padding-top: 14px;
  border-top: 1px solid var(--line);
}

.conn-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  padding: 3px;
  border-radius: var(--radius-md);
  background: var(--surface-2);
  margin-bottom: 14px;
}

.conn-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.form-row-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.conn-error {
  font-size: 12.5px;
  color: var(--fail);
}

.conn-submit-row {
  display: flex;
  justify-content: flex-end;
}

.toast-host {
  position: fixed;
  bottom: 20px;
  right: 20px;
  z-index: 140;
  display: flex;
  flex-direction: column;
  gap: 8px;
  pointer-events: none;
}

.toast-item {
  padding: 9px 14px;
  border-radius: var(--radius-md);
  background: var(--surface);
  border: 1px solid var(--line-strong);
  box-shadow: var(--shadow-float);
  font-size: 13px;
  color: var(--ink);
}

.toast-item[data-tone='done'] {
  border-color: var(--done);
}
.toast-item[data-tone='fail'] {
  border-color: var(--fail);
  color: var(--fail);
}

.toast-anim-enter-active {
  transition:
    opacity 150ms var(--ease-out),
    transform 150ms var(--ease-out);
}
.toast-anim-leave-active {
  transition:
    opacity 120ms var(--ease-out),
    transform 120ms var(--ease-out);
}
.toast-anim-enter-from,
.toast-anim-leave-to {
  opacity: 0;
  transform: translateY(6px) scale(0.97);
}

@media (max-width: 960px) {
  .inspector-drawer {
    position: absolute;
    right: 0;
    top: 0;
    bottom: 0;
    z-index: 30;
    box-shadow: var(--shadow-float);
  }
  .actor-peek-drawer {
    position: absolute;
    right: 0;
    top: 0;
    bottom: 0;
    z-index: 30;
    box-shadow: var(--shadow-float);
  }
}

@media (prefers-reduced-motion: reduce) {
  .tactile-composer {
    animation: none;
  }
  .spatial-edge--live {
    animation: none;
  }
}
</style>
