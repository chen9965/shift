<script setup lang="ts">
import { ArrowDown, ArrowLeft, ArrowUp, ArrowUpRight, Check, ChevronDown, Circle, CircleDot, FileDiff, FileInput, Folder, FolderOpen, Layers, ListChecks, MessageSquare, Moon, Network, PanelRightClose, PanelRightOpen, SlidersHorizontal, PanelLeftClose, PanelLeftOpen, PanelsTopLeft, Settings, Plus, Square, Store, Sun, X } from '@lucide/vue';
import InlineArtifact from '@/components/InlineArtifact.vue';
import AgentPortrait from '@/components/AgentPortrait.vue';
import ProviderGlyph from '@/components/ProviderGlyph.vue';
import shiftMark from '../build/icon.svg';
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue';
import ConnectionsModal from '@/components/ConnectionsModal.vue';
import FileReferences from '@/components/FileReferences.vue';
import InlineMarkdown from '@/components/InlineMarkdown.vue';
import ComposerPlusMenu from '@/components/ComposerPlusMenu.vue';
import ModelPickerMenu from '@/components/ModelPickerMenu.vue';
import SessionGoalBar from '@/components/SessionGoalBar.vue';
import '@/styles/team.css';
import { ensureBootstrapped, requestApi, ShiftApiError, shiftApi } from '@/services/api';
import { viewStateSync } from '@/services/viewState';
import { SessionEventStream, type WsConnectionState } from '@/services/ws';
import type {
  ActivityNode,
  ActivityNodeStatus,
  ActivitySnapshot,
  AggregatedUsage,
  Connection,
  ConnectionCatalogState,
  ConnectProviderResult,
  GoalAction,
  MessageIntent,
  ModelSelection,
  PersistedGlobalView,
  PlanItem,
  RouteAttemptRecord,
  SendMessageInput,
  Session,
  SessionDiff,
  SessionGoal,
  SessionMode,
  SessionStatus,
  SessionSnapshot,
  ShiftEvent,
  Skill,
  TeamSummary,
  TeamNotice,
  TeamEmployee,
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
  getGoalStatusMeta,
  getIntentMeta,
  getModeMeta,
  getPathBasename,
  getSessionStatusMeta,
  isLiveActivityStatus,
} from '@/utils/format';
import { isVisualFile, previewKind, type PreviewTarget } from '@/utils/preview';
import { parseMarkdownBlocks, type MarkdownNode } from '@/utils/markdown';

const ArtifactPreview = defineAsyncComponent(() => import('@/components/ArtifactPreview.vue'));
const TeamThread = defineAsyncComponent(() => import('@/components/TeamThread.vue'));
const previewTarget = ref<PreviewTarget | null>(null);
const teamRevisions = reactive<Record<string, number>>({});
const teamReconnect = ref(0);
const loadTeamWorkbench = () => import('@/components/TeamWorkbench.vue');
const TeamWorkbench = defineAsyncComponent(loadTeamWorkbench);
const SkillMarket = defineAsyncComponent(() => import('@/components/SkillMarket.vue'));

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
  sessionId?: string;
}

type MainStageMode = 'conversation' | 'team';
type InspectorTab = 'diff' | 'plan';
type PopupMenuKind = 'connection' | 'plus' | null;

// ── Reactive Application State ──────────────────────────────────────────────

const theme = ref<'light' | 'dark'>('dark');
const sidebarCollapsed = ref(false);
const stageMode = ref<MainStageMode>('conversation');
const teamPane = ref<'tasks'|'graph'>('tasks');
const teamChanged = ref(0);
const activeTeamRunId = ref<string | null>(null);
const teamCreateNonce = ref(0);

const initialLoading = ref(true);
const loadError = ref<string | null>(null);

const sessions = ref<Session[]>([]);
const connections = ref<Connection[]>([]);
const skills = ref<Skill[]>([]);
const employees = ref<TeamEmployee[]>([]);
const blankGeneration=ref(0);
const teams = ref<TeamSummary[]>([]);

const activeSessionId = ref<string | null>(null);
const loadingSessionId = ref<string | null>(null);
const wsState = ref<WsConnectionState>('closed');

// Per-session reduced event state
const timelineEntries = ref<TimelineEntry[]>([]);
const planItems = ref<PlanItem[]>([]);
const activeGoal = ref<SessionGoal | null>(null);
const goalActing = ref(false);
const sessionUsage = ref<AggregatedUsage>({
  inputTokens: null,
  outputTokens: null,
  latestTokensPerSecond: null,
  source: null,
  updatedAt: null,
});
const expandedTools = reactive<Record<string, boolean>>({});
const expandedRoutes = reactive<Record<string, boolean>>({});
const submittingApprovals = reactive<Record<string, boolean>>({});
const copiedCodeKey = ref<string | null>(null);


// Composer & New Draft State
const draftText = ref('');
const draftIntent = ref<MessageIntent>('normal');
const selections = reactive<Record<string,ModelSelection|null|undefined>>({});
const catalogs = reactive<Record<string,ConnectionCatalogState|undefined>>({});
const initialBrowseId = ref('');
const draftMode = ref<SessionMode>('ask');
const draftSkillId = ref<string | null>(null);
const draftWorkspacePath = ref<string | null>(null);
const pendingSubmission = ref<(SendMessageInput & ModelSelection) | null>(null);
const sendError = ref<string | null>(null);
const isSending = ref(false);
const isCancelling = ref(false);
const activePopup = ref<PopupMenuKind>(null);
const defaultModel = ref<ModelSelection | null>(null);
const parallelIntent=ref(false);
const preferredEmployees=ref<string[]>([]);
const activeMember = ref<SessionSnapshot['teamMember']>();
const teamEditor=ref<{create:()=>Promise<void>;includeEmployee:(employee:TeamEmployee)=>Promise<boolean>}|null>(null);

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
const executionMode = ref<'normal'|'plan'>('normal');
const settingsPage = ref<'execution'|'connections'>('connections');
function saveExecutionMode(mode:'normal'|'plan') { executionMode.value=mode; viewStateSync.scheduleWrite('execution-mode',mode,0); }
const showConnectionsModal = ref(false);
const showMarket=ref(false);
function openMarket(){ activePopup.value=null;showMarket.value=true; }
async function workWithEmployee(id:string) {
  if (isExternalSession.value) startNewDraft();
  showMarket.value=false;
  await startParallelFromComposer();
  if (!parallelIntent.value) return;
  await loadTeamWorkbench();
  await nextTick();
  const employee=employees.value.find(e=>e.id===id);
  if (!employee?.skillId) {pushToast('这项员工技能已停用或移除','fail');return;}
  if (await teamEditor.value?.includeEmployee(employee)) return;
  if (!preferredEmployees.value.includes(id)) preferredEmployees.value.push(id);
}
async function assignEmployee(id:string) {
  await refreshStateAndActivityQuietly();
  if(!skills.value.some(s=>s.id===id)){pushToast('这项技能已停用或移除','fail');return;}
  showMarket.value=false;
  if (isContinuingSession.value || stageMode.value === 'team') startNewDraft({ skillId: id });
  else { draftSkillId.value=id; nextTick(()=>composerTextareaRef.value?.focus()); }
}

// Toast Host
const toasts = ref<ToastItem[]>([]);

// DOM Refs
const composerTextareaRef = ref<HTMLTextAreaElement | null>(null);
const transcriptScrollRef = ref<HTMLElement | null>(null);
const connectionTriggerRef = ref<HTMLButtonElement | null>(null);
const plusTriggerRef = ref<HTMLButtonElement | null>(null);
const stickToBottom = ref(true);
const unreadBelow = ref(false);

// Stream & Reducer Internals
let activeStream: SessionEventStream | null = null;
let overviewStream: SessionEventStream | null = null;
let overviewNeedsState = false;
let overviewTimer: ReturnType<typeof setTimeout> | null = null;
let seenSeqs = new Set<number>();
let highestSeq = 0;
let openDeltaEntryKey: string | null = null;
let toolEntryIndexById = new Map<string, number>();
let approvalEntryIndexById = new Map<string, number>();
let routeEntryIndexByTurn = new Map<string, number>();
let unsubscribeConnections: (() => void) | undefined;
let unsubscribeActivateSession: (() => void) | null = null;

// Cross-port SQLite View-State Persistence & Recovery Guards
let isRestoringState = true;
let isHydratingDraft = false;
let isHydratingScroll = false;
let currentDraftKey = 'draft:new';
let draftLoadSeq = 0;

// ── Computed State ──────────────────────────────────────────────────────────

const sortedSessions = computed(() =>
  [...sessions.value].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)),
);

const individualSessions = computed(() =>
  sortedSessions.value.filter((s) => !s.teamId),
);

const activeSession = computed<Session | null>(() => {
  if (!activeSessionId.value) {
    return null;
  }
  return sessions.value.find((s) => s.id === activeSessionId.value) ?? null;
});

const ownerId = computed(() => activeSession.value?.teamId
  ? teams.value.find(t => t.id === activeSession.value?.teamId)?.parentSessionId ?? null
  : activeSessionId.value);
const sortedTeams = computed(() => teams.value.filter(t => ownerId.value && t.parentSessionId === ownerId.value)
  .sort((a,b) => b.updatedAt - a.updatedAt));
const scopeSessions = computed(() => {
  const runs = new Set(sortedTeams.value.map(t => t.id));
  return new Set(sessions.value.filter(s => s.id === ownerId.value || (s.teamId && runs.has(s.teamId))).map(s => s.id));
});
const teamReturnView=ref<{runId:string;task:string|null;panel:'board'|'members'|'team'|'results'|'dependencies'}|null>(null);
const chosenRuns=new Map<string|null,string|null>();
function selectRun(id:string|null) {chosenRuns.set(ownerId.value,id);activeTeamRunId.value=id;}
const childOrigin = ref<{runId: string; fromTeam: boolean} | null>(null);
const isExternalSession = computed(() => activeSession.value?.connectionId === 'external');

const isContinuingSession = computed(() =>
  Boolean(activeSession.value),
);

const isCenteredComposer = computed(
  () => !activeSession.value,
);

const selectionKey = computed(()=>isContinuingSession.value ? 'selection:'+activeSession.value!.id : 'selection:new');
const selectedModel = computed<ModelSelection|null>(() => {
  if(isContinuingSession.value && isExternalSession.value) return null;
  const explicit=selections[selectionKey.value];
  if(explicit) return explicit;
  const current=isContinuingSession.value ? activeSession.value : null;
  return current ? {connectionId:current.connectionId,model:current.model} : defaultModel.value;
});
const effectiveConnection = computed<Connection | null>(() => {
  const targetId = selectedModel.value?.connectionId;
  if (!targetId || targetId === 'external') {
    return null;
  }
  return connections.value.find((c) => c.id === targetId) ?? null;
});
const selectedModelLabel = computed(()=>{
  const choice=selectedModel.value;
  if(!choice?.model) return '选择模型';
  return catalogs[choice.connectionId]?.data?.models.find(m=>m.id===choice.model)?.label || choice.model;
});
async function loadCatalog(id:string, refresh=false) {
  if(!id || catalogs[id]?.status==='loading' || (!refresh && catalogs[id]?.status==='ready')) return;
  catalogs[id]={status:'loading',data:catalogs[id]?.data??null,error:null};
  try {
    catalogs[id]={status:'ready',data:await shiftApi.getConnectionModels(id),error:null};
    if (refresh) {
      void refreshStateAndActivityQuietly();
    }
  }
  catch(e){
    catalogs[id]={status:'error',data:catalogs[id]?.data??null,error:e instanceof Error?e.message:'无法读取模型目录'};
    if (refresh) {
      void refreshStateAndActivityQuietly();
    }
  }
}
function openModelPicker(browseId='') {
  if(isContinuingSession.value && isExternalSession.value) return;
  initialBrowseId.value=browseId;
  activePopup.value='connection';
}
function closeModelPicker(restoreFocus:boolean) {
  activePopup.value=null;
  if(restoreFocus) nextTick(()=>connectionTriggerRef.value?.focus());
}
function chooseModel(selection:ModelSelection,restoreFocus:boolean) {
  const key=selectionKey.value;
  selections[key]={...selection};
  viewStateSync.scheduleWrite(key,{...selection},0);
  closeModelPicker(restoreFocus);
}
watch(selectionKey,async key=>{
  if(isContinuingSession.value && isExternalSession.value) return;
  if(selections[key]===undefined) {
    try {
      const value=await viewStateSync.read<ModelSelection>(key);
      if(selections[key]===undefined) selections[key]=value;
    } catch { /* The session's saved, actual binding remains usable offline. */ }
  }
  const chosen=selections[key];
  if(chosen && selectionKey.value===key) void loadCatalog(chosen.connectionId);
},{immediate:true});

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

const latestRouteEntry = computed<Extract<TimelineEntry, { type: 'route' }> | null>(() => {
  for (let i = timelineEntries.value.length - 1; i >= 0; i--) {
    const item = timelineEntries.value[i];
    if (item.type === 'route') {
      return item;
    }
  }
  return null;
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

const effectiveActivityNodes = computed(() => activity.value.nodes.filter(n => scopeSessions.value.has(n.sessionId))
  .sort((a,b) => b.updatedAt - a.updatedAt));
const hasNativeAgents = computed(() => effectiveActivityNodes.value.some(node => node.id !== node.sessionId));
const hasParallelWork = computed(() => !isExternalSession.value && (sortedTeams.value.length > 0 || hasNativeAgents.value));
const showTeamPane = computed(() => stageMode.value === 'team' && (parallelIntent.value || hasParallelWork.value));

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
  const posById = new Map<string, { x: number; y: number; status: ActivityNodeStatus }>();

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
    const activeCount = group.filter((g) => isLiveActivityStatus(g.status)).length;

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
    const isLive = isLiveActivityStatus(toPos.status);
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
    .filter((e) => byId.has(e.from) && byId.has(e.to) && (e.from === actor.id || e.to === actor.id) && e.from !== e.to)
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
  return typeof node.speedSource === 'string' && node.speedSource.trim().length > 0
    ? node.speedSource.trim()
    : null;
}

function pushToast(message: string, tone: ToastItem['tone'] = 'neutral', sessionId?:string): void {
  const clean = message.replace(/。+$/, '').trim();
  if (!clean) {
    return;
  }
  const id = createUuid();
  toasts.value.push({ id, message: clean, tone, sessionId });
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

function getDraftKeyFor(_mode: MainStageMode, sessionId: string | null): string | null {
  if (sessionId) {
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
  if (el) {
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
  if (!isHydratingScroll && activeSessionId.value) {
    captureAndFlushScrollPosition(activeSessionId.value);
  }
  persistGlobalView(true);
  void viewStateSync.flushAll();
}

function resolveConnectionLabel(connectionId: string | null | undefined): string {
  if (!connectionId) {
    return '';
  }
  return connections.value.find((c) => c.id === connectionId)?.label || connectionId;
}

function getRouteAttemptOutcome(attempt: RouteAttemptRecord): {
  label: string;
  tone: 'run' | 'wait' | 'done' | 'fail';
} {
  if (attempt.completed === true) {
    return { label: '完成', tone: 'done' };
  }
  if (attempt.retry) {
    return { label: '切换重试', tone: 'wait' };
  }
  if (attempt.error || attempt.completed === false) {
    return { label: '失败', tone: 'fail' };
  }
  return { label: '尝试中', tone: 'run' };
}

function getRouteEntrySummary(entry: Extract<TimelineEntry, { type: 'route' }>): {
  tone: 'run' | 'wait' | 'done' | 'fail';
  statusLabel: string;
  chain: string;
  modelText: string;
} {
  const attempts = entry.attempts;
  const last = attempts[attempts.length - 1];
  const chain = attempts.map((a) => resolveConnectionLabel(a.connectionId)).join(' → ');
  const modelText = last
    ? last.actualModel && last.actualModel !== last.model
      ? `${last.model} → ${last.actualModel}`
      : last.actualModel || last.model
    : '';
  if (!last) {
    return { tone: 'run', statusLabel: '尝试中', chain, modelText };
  }
  const outcome = getRouteAttemptOutcome(last);
  return {
    tone: outcome.tone,
    statusLabel: outcome.label,
    chain,
    modelText,
  };
}

function resetTimelineAccumulator(): void {
  activeMember.value = undefined;
  resolvedTeamApprovals.value.clear();
  seenSeqs = new Set<number>();
  highestSeq = 0;
  openDeltaEntryKey = null;
  toolEntryIndexById = new Map<string, number>();
  approvalEntryIndexById = new Map<string, number>();
  routeEntryIndexByTurn = new Map<string, number>();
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
    if (ev.seq >= 0) {
      if (seenSeqs.has(ev.seq)) {
        continue;
      }
      seenSeqs.add(ev.seq);
      if (ev.seq > highestSeq) {
        highestSeq = ev.seq;
      }
    }

    switch (ev.kind) {
      case 'user.message': {
        if (!ev.data?.teamRunId) openDeltaEntryKey = null;
        targetEntries.push({
          key: `ev-${ev.seq}`,
          type: 'user',
          teamRunId: typeof ev.data?.teamRunId === 'string' ? ev.data.teamRunId : undefined,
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
        if (openDeltaEntryKey && !ev.data?.teamRunId) {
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

      case 'team.approval.resolved': {
        resolvedTeamApprovals.value.add(ev.data.approvalId);
        break;
      }
      case 'team.notice': {
        targetEntries.push({key:'team-notice-'+ev.seq,type:'team-notice',seq:ev.seq,turnId:ev.turnId,at:ev.at,notice:ev.data});
        break;
      }
      case 'team.started': {
        const idx = toolEntryIndexById.get(ev.data.id);
        if (idx !== undefined) {
          const entry = targetEntries[idx];
          if (entry?.type === 'tool') targetEntries[idx] = { ...entry, teamRunId:ev.data.runId };
        }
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

      case 'goal.changed': {
        if (isLiveBatch && activeSessionId.value) {
          const targetId = ev.sessionId || activeSessionId.value;
          if (targetId === activeSessionId.value) {
            void fetchSessionGoal(targetId);
          }
        }
        break;
      }

      case 'route.attempt': {
        const groupId = ev.data?.groupId || '';
        const connectionId = ev.data?.connectionId || '';
        const model = ev.data?.model || '';
        const index = typeof ev.data?.index === 'number' ? ev.data.index : 0;
        const record: RouteAttemptRecord = {
          seq: ev.seq,
          groupId,
          connectionId,
          model,
          actualModel: null,
          index,
          completed: null,
          retry: false,
          error: null,
          at: ev.at,
          completedAt: null,
        };

        const routeKey = ev.turnId ? `${ev.turnId}::${groupId}` : null;
        let existingIdx = routeKey ? routeEntryIndexByTurn.get(routeKey) : undefined;
        if (existingIdx === undefined && !ev.turnId && targetEntries.length > 0) {
          const lastIdx = targetEntries.length - 1;
          const lastEntry = targetEntries[lastIdx];
          if (lastEntry?.type === 'route' && lastEntry.groupId === groupId) {
            existingIdx = lastIdx;
          }
        }

        if (existingIdx !== undefined && targetEntries[existingIdx]?.type === 'route') {
          const prev = targetEntries[existingIdx] as Extract<TimelineEntry, { type: 'route' }>;
          targetEntries[existingIdx] = {
            ...prev,
            attempts: [...prev.attempts, record],
          };
          if (prev.attempts.length + 1 > 1) {
            expandedRoutes[prev.key] = true;
          }
        } else {
          const key = `route-${ev.seq}`;
          const nextIdx = targetEntries.length;
          if (routeKey) {
            routeEntryIndexByTurn.set(routeKey, nextIdx);
          }
          targetEntries.push({
            key,
            type: 'route',
            seq: ev.seq,
            turnId: ev.turnId,
            at: ev.at,
            groupId,
            attempts: [record],
          });
        }
        break;
      }

      case 'route.result': {
        const connectionId = ev.data?.connectionId || '';
        const model = ev.data?.model || '';
        const actualModel =
          typeof ev.data?.actualModel === 'string' && ev.data.actualModel.trim()
            ? ev.data.actualModel.trim()
            : null;
        const completed = typeof ev.data?.completed === 'boolean' ? ev.data.completed : null;
        const retry = Boolean(ev.data?.retry);
        const errMsg =
          typeof ev.data?.error === 'string' && ev.data.error.trim()
            ? ev.data.error.trim()
            : null;

        let routeIdx = -1;
        for (let i = targetEntries.length - 1; i >= 0; i--) {
          const item = targetEntries[i];
          if (item.type !== 'route') {
            continue;
          }
          if (ev.turnId && item.turnId && item.turnId !== ev.turnId) {
            continue;
          }
          routeIdx = i;
          break;
        }

        if (routeIdx !== -1 && targetEntries[routeIdx]?.type === 'route') {
          const prev = targetEntries[routeIdx] as Extract<TimelineEntry, { type: 'route' }>;
          const attempts = [...prev.attempts];
          let matchIdx = -1;
          for (let j = attempts.length - 1; j >= 0; j--) {
            if (
              attempts[j].connectionId === connectionId &&
              attempts[j].completed === null &&
              !attempts[j].retry &&
              attempts[j].error === null
            ) {
              matchIdx = j;
              break;
            }
          }
          if (matchIdx === -1) {
            for (let j = attempts.length - 1; j >= 0; j--) {
              if (attempts[j].connectionId === connectionId) {
                matchIdx = j;
                break;
              }
            }
          }

          if (matchIdx !== -1) {
            attempts[matchIdx] = {
              ...attempts[matchIdx],
              model: model || attempts[matchIdx].model,
              actualModel: actualModel ?? attempts[matchIdx].actualModel,
              completed,
              retry,
              error: errMsg,
              completedAt: ev.at,
            };
          } else {
            attempts.push({
              seq: ev.seq,
              groupId: prev.groupId,
              connectionId,
              model,
              actualModel,
              index: attempts.length,
              completed,
              retry,
              error: errMsg,
              at: ev.at,
              completedAt: ev.at,
            });
          }

          targetEntries[routeIdx] = {
            ...prev,
            attempts,
          };
          if (retry || errMsg || attempts.length > 1) {
            expandedRoutes[prev.key] = true;
          }
        } else {
          const key = `route-res-${ev.seq}`;
          targetEntries.push({
            key,
            type: 'route',
            seq: ev.seq,
            turnId: ev.turnId,
            at: ev.at,
            groupId: '',
            attempts: [
              {
                seq: ev.seq,
                groupId: '',
                connectionId,
                model,
                actualModel,
                index: 0,
                completed,
                retry,
                error: errMsg,
                at: ev.at,
                completedAt: ev.at,
              },
            ],
          });
          if (retry || errMsg) {
            expandedRoutes[key] = true;
          }
        }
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
        teamRunId: typeof ev.data?.teamRunId === 'string' ? ev.data.teamRunId : undefined,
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
    if (snap && Array.isArray(snap.nodes) && snap.revision >= activity.value.revision) {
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

async function fetchSessionGoal(sessionId: string): Promise<void> {
  try {
    const goalData = await shiftApi.getSessionGoal(sessionId);
    if (activeSessionId.value === sessionId) {
      activeGoal.value = goalData;
    }
  } catch {
    // Non-fatal; keep existing goal state until next refresh
  }
}

async function handleGoalAction(action: GoalAction): Promise<void> {
  if (!activeSession.value || isExternalSession.value || goalActing.value) {
    return;
  }
  goalActing.value = true;
  try {
    const updated = await shiftApi.actOnSessionGoal(
      activeSession.value.id,
      action,
      createUuid(),
    );
    activeGoal.value = updated;
    if (updated === null) {
      void fetchSessionGoal(activeSession.value.id);
    }
  } catch (err) {
    pushToast(err instanceof Error ? err.message : '操作目标状态失败', 'fail');
  } finally {
    goalActing.value = false;
  }
}

async function openTeamGoalFromSidebar(teamId: string | null | undefined) {
  if (!teamId) return;
  const origin=activeSessionId.value;
  const team = teams.value.find(t => t.id === teamId) ?? await requestApi<TeamSummary>('/api/teams/' + encodeURIComponent(teamId));
  if (origin !== activeSessionId.value || !team.parentSessionId) return;
  if (activeSessionId.value !== team.parentSessionId) await selectSession(team.parentSessionId);
  if (activeSessionId.value !== team.parentSessionId) return;
  parallelIntent.value = false;
  selectRun(teamId);
  teamPane.value = 'tasks';
  stageMode.value = 'team';
}
function visitChild(id:string, runId?:string) {
  const run = runId ?? sessions.value.find(s => s.id === id)?.teamId ?? activeTeamRunId.value;
  childOrigin.value = run ? {runId:run, fromTeam:stageMode.value === 'team'} : null;
  void selectSession(id,{preserveStageMode:stageMode.value==='team'});
}
function returnFromChild() {
  const run = teams.value.find(t => t.id === activeSession.value?.teamId);
  if (run?.parentSessionId && childOrigin.value?.runId === run.id && !childOrigin.value.fromTeam) void selectSession(run.parentSessionId);
  else void openTeamGoalFromSidebar(activeSession.value?.teamId);
}
function enterParallel() {
  if (!hasParallelWork.value || parallelIntent.value) return;
  inspectorOpen.value = false;
  const preferred = activeSession.value?.teamId ?? chosenRuns.get(ownerId.value);
  const run = sortedTeams.value.find(team => team.id === preferred) ?? sortedTeams.value[0];
  selectRun(run?.id ?? null);
  teamPane.value = run ? 'tasks' : 'graph';
  stageMode.value = 'team';
}
function configureParallel() {
  if (!parallelIntent.value) return;
  inspectorOpen.value = false;
  teamPane.value = 'tasks';
  stageMode.value = 'team';
}
function cancelParallel(focusComposer = true) {
  if (isSending.value || !parallelIntent.value) return;
  parallelIntent.value = false;
  stageMode.value = 'conversation';
  if (focusComposer) nextTick(() => composerTextareaRef.value?.focus());
}
async function adoptRun(run: {id:string;goal:string; parentSessionId?:string|null}) {
  const origin = activeSessionId.value;
  const generation = blankGeneration.value;
  await refreshStateAndActivityQuietly();
  if (activeSessionId.value !== origin || blankGeneration.value !== generation || !run.parentSessionId) return;
  if (draftText.value.trim()===run.goal) {
    draftText.value='';
    viewStateSync.scheduleWrite('draft:'+(origin ?? 'new'),null,0);
  }
  parallelIntent.value=false;
  stageMode.value='conversation';
  if (!origin) await selectSession(run.parentSessionId,{preserveStageMode:true});
  if (activeSessionId.value === run.parentSessionId) {
    selectRun(run.id);
    teamPane.value='tasks';
  }
}

function closePlus(restoreFocus: boolean) {
  activePopup.value = null;
  if (restoreFocus) nextTick(() => plusTriggerRef.value?.focus());
}
function setIntent(intent: Exclude<MessageIntent, 'normal'>) {
  draftIntent.value = draftIntent.value === intent ? 'normal' : intent;
  closePlus(false);
  nextTick(() => composerTextareaRef.value?.focus());
}
async function startParallelFromComposer(focusComposer = true) {
  if (isSending.value || isExternalSession.value || parallelIntent.value) return;
  const parent=ownerId.value;
  closePlus(false);
  if (parent && parent!==activeSessionId.value) {await selectSession(parent);if(activeSessionId.value!==parent)return;}
  parallelIntent.value=true;
  teamPane.value='tasks';
  stageMode.value='conversation';
  activeTeamRunId.value=null;
  if (activeSessionId.value) teamCreateNonce.value++;
  await loadTeamWorkbench();
  if (focusComposer) nextTick(() => composerTextareaRef.value?.focus());
}
async function refreshStateAndActivityQuietly(): Promise<void> {
  try {
    const [stateSnap] = await Promise.all([shiftApi.getState(), fetchActivity()]);
    sessions.value = stateSnap.sessions ?? [];
    connections.value = stateSnap.connections ?? [];
    skills.value = stateSnap.skills ?? [];
    employees.value = stateSnap.employees ?? [];
    defaultModel.value = stateSnap.selection ?? null;
    if (Array.isArray(stateSnap.teams)) {
      teams.value = stateSnap.teams;
    }
  } catch {
    // Keep existing UI state intact on transient refresh failure
  }
}

async function initializeWorkbench(): Promise<void> {
  initialLoading.value = true;
  loadError.value = null;
  isRestoringState = true;
  try {
    // Exchange #bootstrap=<token> first before issuing any GET requests
    await ensureBootstrapped();

    const [stateSnap, , savedView, savedMode] = await Promise.all([
      shiftApi.getState(),
      fetchActivity(),
      viewStateSync.read<PersistedGlobalView>('view').catch(() => null),
      viewStateSync.read<'normal'|'plan'>('execution-mode'),
    ]);

    sessions.value = stateSnap.sessions ?? [];
    connections.value = stateSnap.connections ?? [];
    skills.value = stateSnap.skills ?? [];
    employees.value = stateSnap.employees ?? [];
    defaultModel.value = stateSnap.selection ?? null;
    if (Array.isArray(stateSnap.teams)) {
      teams.value = stateSnap.teams;
    }

    executionMode.value = savedMode ?? 'normal';
    if (savedView) {
      if (savedView.theme === 'light' || savedView.theme === 'dark') {
        applyTheme(savedView.theme, false);
      }
      sidebarCollapsed.value = Boolean(savedView.sidebarCollapsed);
      const restoredMode: MainStageMode =
        savedView.stageMode === 'team' ? 'team' : 'conversation';
      stageMode.value = 'conversation';

      const matchedSession = savedView.activeSessionId
        ? (sessions.value.find((s) => s.id === savedView.activeSessionId) ?? null)
        : null;

      if (matchedSession) {
        await selectSession(matchedSession.id, {
          preserveStageMode: true,
          fromRestore: true,
        });
        if (restoredMode === 'team') enterParallel();
      } else {
        activeSessionId.value = null;
        await switchDraftContext('conversation', null);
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
  if(sessionId!==activeSessionId.value) {preferredEmployees.value=[];parallelIntent.value=false;previewTarget.value=null; selectedActorNodeId.value=null; inspectorOpen.value=false;}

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
  if (prevSessionId && prevSessionId !== sessionId) {
    captureAndFlushScrollPosition(prevSessionId);
  }

  if (sessionId === null) {
    disconnectActiveStream();
    activeSessionId.value = null;
    activeGoal.value = null;
    stageMode.value = targetMode;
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
  activeGoal.value = null;
  stageMode.value = targetMode;
  loadingSessionId.value = sessionId;
  resetTimelineAccumulator();
  diffData.value = null;
  selectedDiffFile.value = null;
  stickToBottom.value = true;
  unreadBelow.value = false;
  persistGlobalView(true);

  try {
    const [snap, savedPosition, goalSnap] = await Promise.all([
      shiftApi.getSession(sessionId),
      viewStateSync.read<number>(`position:${sessionId}`).catch(() => null),
      shiftApi.getSessionGoal(sessionId).catch(() => null),
      switchDraftContext(targetMode, sessionId),
    ]);

    if (activeSessionId.value !== sessionId) {
      return;
    }
    activeGoal.value = goalSnap;
    activeMember.value = snap.teamMember;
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
  activeTeamRunId.value = null;
  childOrigin.value = null;
  teamReturnView.value=null;
  blankGeneration.value++;
  preferredEmployees.value=[];
  chosenRuns.delete(null);
  teamPane.value = 'tasks';
  previewTarget.value = null;
  selectedActorNodeId.value = null;
  parallelIntent.value=false;
  teamCreateNonce.value++;
  draftWorkspacePath.value = options?.workspacePath ?? null;
  draftSkillId.value = options?.skillId ?? null;
  draftMode.value = 'ask';
  if (activeSessionId.value) {
    captureAndFlushScrollPosition(activeSessionId.value);
  }
  disconnectActiveStream();
  activeSessionId.value = null;
  activeGoal.value = null;
  draftIntent.value = 'normal';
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
  stageMode.value = 'conversation';
  persistGlobalView(true);
  void switchDraftContext('conversation', null).then(() => {
    composerTextareaRef.value?.focus();
    resizeComposerTextarea();
  });
}

// ── User Actions (Composer, Pickers, Approvals, Diff, Connections, Import) ──

async function openSessionFiles(): Promise<void> {
  closePlus(true);
  const id = activeSession.value?.id;
  if (!id) return;
  try {
    const { path } = await requestApi<{path:string}>('/api/sessions/' + encodeURIComponent(id) + '/files-directory');
    if (!await window.shiftDesktop?.revealInFolder(path)) pushToast('无法打开会话文件夹。', 'fail');
  } catch (error) {
    pushToast(error instanceof Error ? error.message : '无法打开会话文件夹。', 'fail');
  }
}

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
    if (draftMode.value === 'isolated') draftMode.value = 'ask';
  }
}

async function submitMessage(isRetry = false, forceInterrupt = false): Promise<void> {
  if (isSending.value || (isContinuingSession.value && isExternalSession.value)) {
    return;
  }

  const slash = /^\s*\/swarm(?:\s+|$)/i.exec(draftText.value);
  if(!isRetry && slash && !parallelIntent.value){
    draftText.value=draftText.value.slice(slash[0].length);
    await startParallelFromComposer();
    if(!draftText.value.trim())return;
  }
  const shouldInterrupt = Boolean(
    forceInterrupt || (isContinuingSession.value && isSessionBusy.value),
  );

  if(!draftText.value.trim() && !(isRetry && pendingSubmission.value)) return;
  if(parallelIntent.value){
    if (!teamEditor.value) { await loadTeamWorkbench(); await nextTick(); }
    if (!teamEditor.value || !parallelIntent.value) return;
    isSending.value=true;
    try { await teamEditor.value.create(); } finally {isSending.value=false;}
    return;
  }
  const choice=isRetry && pendingSubmission.value ? pendingSubmission.value : selectedModel.value;
  if(!choice?.model || !connections.value.some(c=>c.id===choice.connectionId)) {
    openModelPicker();
    return;
  }
  const submission: SendMessageInput & ModelSelection =
    isRetry && pendingSubmission.value
      ? pendingSubmission.value
      : {
          text: draftText.value.trim(),
          requestId: createUuid(),
          connectionId: choice.connectionId,
          model: choice.model,
          ...(shouldInterrupt ? { interrupt: true } : {}),
          ...(executionMode.value === 'plan' ? {intent:'plan' as const} : draftIntent.value !== 'normal' ? { intent: draftIntent.value } : {}),
        };

  if (!submission.text) {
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
        connectionId: submission.connectionId,
        model: submission.model,
        workspacePath: draftWorkspacePath.value ?? undefined,
        skillId: draftSkillId.value ?? undefined,
        mode: draftMode.value,
      });
      upsertSessionLocal(created);
      activeSessionId.value = created.id;
      {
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

    await shiftApi.sendMessage(targetSession.id,submission);
    upsertSessionLocal({...targetSession,connectionId:submission.connectionId,model:submission.model});

    // Clear draft only after server accepted the message, and clear persisted draft keys
    isHydratingDraft = true;
    const ownsDraft = currentDraftKey === originDraftKey || currentDraftKey === `draft:${targetSession.id}`;
    if (ownsDraft && draftText.value.trim() === submission.text) {
      draftText.value = '';
    }
    isHydratingDraft = false;

    if (originDraftKey && ownsDraft && currentDraftKey !== originDraftKey) {
      viewStateSync.scheduleWrite(originDraftKey, null, 0);
    }
    if (currentDraftKey && ownsDraft) {
      viewStateSync.scheduleWrite(
        currentDraftKey,
        draftText.value.length > 0 ? draftText.value : null,
        0,
      );
    }
    viewStateSync.scheduleWrite(`position:${targetSession.id}`, null, 0);

    pendingSubmission.value = null;
    if (submission.intent === 'goal') {
      draftIntent.value = 'normal';
      void fetchSessionGoal(targetSession.id);
    }
    else updateSessionStatusLocal(targetSession.id, 'running', Date.now());
    stickToBottom.value = true;

    void nextTick(() => {
      resizeComposerTextarea();
      scrollToBottom(true, false);
    });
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
  stageMode.value='conversation';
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

function noticeLabel(notice:Pick<TeamNotice,'phase'>) {
  return {approval:'子任务等待批准',review:'分工等待确认',paused:'并行任务已暂停',completed:'并行任务已完成',failed:'并行任务需要处理',cancelled:'并行任务已停止'}[notice.phase];
}
const resolvedTeamApprovals = ref(new Set<string>());
const readNotices = reactive<Record<string,number>>({});
const readingNotices = new Set<string>();
const lastReport = computed(() => timelineEntries.value.findLast(entry=>entry.type==='team-notice')?.seq ?? 0);
const sidebarReports = computed(() => {
  const badges = new Map<string,TeamSummary>();
  for (const run of teams.value) {
    const owner=run.parentSessionId;
    if (owner && run.unreadPhase && run.unreadSeq && run.unreadSeq>(readNotices[owner] ?? 0) && run.unreadSeq>(badges.get(owner)?.unreadSeq ?? 0)) badges.set(owner,run);
  }
  return badges;
});
async function markReportsRead() {
  const id=activeSessionId.value, seq=lastReport.value;
  if (!id || seq <= (readNotices[id] ?? 0) || !stickToBottom.value || !document.hasFocus() || readingNotices.has(id)) return;
  readingNotices.add(id);
  let saved=false;
  try {
    await requestApi('/api/sessions/'+encodeURIComponent(id)+'/team-read',{method:'POST',body:JSON.stringify({seq})});
    readNotices[id]=seq; saved=true;
  } catch { /* The report remains unread until the view reconnects or regains focus. */ }
  finally { readingNotices.delete(id); }
  if(saved && activeSessionId.value===id && lastReport.value>seq) void markReportsRead();
}
watch([lastReport,stickToBottom,wsState],()=>void markReportsRead(),{flush:'post'});
const reportedRuns = computed(() => new Set(timelineEntries.value.flatMap(entry=>entry.type==='team-notice' && ['completed','failed','cancelled'].includes(entry.notice.phase) ? [entry.notice.runId] : [])));
function delegatedRun(output: string | null): string {
  try { const id=JSON.parse(output || '{}').runId; return typeof id==='string' ? id : ''; } catch { return ''; }
}
function openDelivery(target:PreviewTarget) {
  previewTarget.value=target;
}
function receiptPath(output:string|null) {
  try { const path=JSON.parse(output ?? '').path;return typeof path==='string' ? path : ''; } catch {return '';}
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

function handleConnectionSaved(saved: Connection): void {
  const existingIdx = connections.value.findIndex((c) => c.id === saved.id);
  if (existingIdx !== -1) {
    connections.value[existingIdx] = saved;
  } else {
    connections.value.push(saved);
  }
  void loadCatalog(saved.id, true);
  void refreshStateAndActivityQuietly();
}

function receiveConnection(result: ConnectProviderResult) {
  showConnectionsModal.value = false;
  const match = connections.value.findIndex(c => c.id === result.connection.id);
  if (match < 0) connections.value.push(result.connection);
  else connections.value[match] = result.connection;
  if (result.selection) {
    defaultModel.value = result.selection;
    selections['selection:new'] = result.selection;
    if (!isContinuingSession.value) chooseModel(result.selection, false);
  } else openModelPicker(result.connection.id);
  void refreshStateAndActivityQuietly();
}

function handleSelectConnectionFromModal(connectionId: string): void {
  showConnectionsModal.value = false;
  if (!isExternalSession.value) {
    openModelPicker(connectionId);
  }
}

function handleRetryCatalog(connectionId: string): void {
  void loadCatalog(connectionId, true);
}

// ── Team Canvas Actor Inspection ────────────────────────────────────────────

async function loadActorPeek(sessionId: string): Promise<void> {
  peekLoading.value = true;
  try {
    const snap = await shiftApi.getSession(sessionId);
    const events = snap.events ?? [];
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
  if (!isRestoringState && !isHydratingScroll && activeSessionId.value) {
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
  const nextHeight = Math.min(200, Math.max(52, el.scrollHeight));
  el.style.height = `${nextHeight}px`;
}

function handleComposerKeydown(e: KeyboardEvent): void {
  if (!e.isComposing && e.key==='Tab' && /^\s*\/swarm\s*$/i.test(draftText.value)) {
    e.preventDefault();draftText.value='';void startParallelFromComposer();return;
  }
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
  } else if (closed === 'plus') {
    plusTriggerRef.value?.focus();
  }
}

function handleGlobalKeydown(e: KeyboardEvent): void {
  if(showMarket.value) return;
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
    if (stageMode.value === 'team') {stageMode.value='conversation';return;}
    if (!(isContinuingSession.value && isExternalSession.value)) {
      e.preventDefault();
      if (activePopup.value === 'connection') {
        closeActivePopupAndRestoreFocus();
      } else {
        openModelPicker();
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
    if (showTeamPane.value) stageMode.value = 'conversation';
    else if (parallelIntent.value) configureParallel();
    else enterParallel();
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

watch(stageMode,mode=>{
  if(mode==='team') {inspectorOpen.value=false;void fetchActivity();}
  if(!isRestoringState) persistGlobalView(true);
});

// ── Lifecycle ───────────────────────────────────────────────────────────────

onMounted(() => {
  applyTheme(document.documentElement.classList.contains('dark') ? 'dark' : 'light', false);

  window.addEventListener('keydown', handleGlobalKeydown);
  window.addEventListener('blur', flushAllPersistedStateNow);
  window.addEventListener('focus', markReportsRead);
  window.addEventListener('pagehide', flushAllPersistedStateNow);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  if (window.shiftDesktop?.onActivateSession) {
    unsubscribeActivateSession = window.shiftDesktop.onActivateSession((sid) => {
      void selectSession(sid);
    });
  }

  unsubscribeConnections = window.shiftDesktop?.onConnectionsChanged?.(async () => {
    await refreshStateAndActivityQuietly();
    if (!viewStateSync.hasDirty("selection:new")) selections["selection:new"] = defaultModel.value;
  });
  void initializeWorkbench();

  overviewStream = new SessionEventStream({
    scope:'activity', getLastSeq:()=>activity.value.revision,
    onActivity:(event)=>{
      if (event.kind==='team.notice') {
        const info=event.data;
        const summary=teams.value.find(run=>run.id===info.runId);
        if (summary) {summary.unreadSeq=event.seq;summary.unreadPhase=info.phase;}
        const destination=info.phase==='approval' && info.childSessionId ? info.childSessionId : event.sessionId;
        if (activeSessionId.value!==destination || !stickToBottom.value) {
          pushToast(noticeLabel(info)+' · '+info.goal,info.phase==='failed'?'fail':'neutral',destination);
        }
        if (!(info.phase==='approval' && activeSessionId.value===info.childSessionId)) {
          void window.shiftDesktop?.notifyAttention({sessionId:destination,title:noticeLabel(info),body:info.goal});
        }
        return;
      }
      const teamEvent=event.kind==='team.changed' || event.kind==='activity.snapshot';
      if(teamEvent) teamChanged.value++;
      if(event.kind==='activity.snapshot') teamReconnect.value++;
      if(event.kind==='team.changed' && event.teamId) teamRevisions[event.teamId]=(teamRevisions[event.teamId] ?? 0)+1;
      if (teamEvent) overviewNeedsState = true;
      if(overviewTimer) return;
      overviewTimer=setTimeout(()=>{
        overviewTimer=null;
        if (overviewNeedsState) {
          overviewNeedsState = false;
          void refreshStateAndActivityQuietly();
        } else if (activeSessionId.value) void fetchActivity();
      },120);
    },
  });
});

onBeforeUnmount(() => {
  flushAllPersistedStateNow();
  disconnectActiveStream();
  overviewStream?.dispose();
  if (overviewTimer) clearTimeout(overviewTimer);
  unsubscribeConnections?.();
  if (unsubscribeActivateSession) {
    unsubscribeActivateSession();
    unsubscribeActivateSession = null;
  }
  window.removeEventListener('keydown', handleGlobalKeydown);
  window.removeEventListener('blur', flushAllPersistedStateNow);
  window.removeEventListener('focus',markReportsRead);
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
          <img class="brand-mark" :src="shiftMark" width="26" height="26" alt="" />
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
          <PanelLeftClose :size="18" aria-hidden="true" />
        </button>
      </div>

      <div class="sidebar-new-wrap">
        <button
          type="button"
          class="new-session-btn interactive"
          :class="{ 'new-session-btn--current': activeSessionId === null }"
          @click="startNewDraft()"
        >
          <Plus :size="18" aria-hidden="true" />
          <span>新建会话</span>
          <kbd class="kbd-hint">Ctrl+N</kbd>
        </button>
      </div>

      <!-- Persisted Individual Sessions List in Conversation Mode -->
      <div class="sessions-scroll" role="list" aria-label="会话列表">
        <div v-if="initialLoading" class="sidebar-skeleton-list" aria-busy="true">
          <div class="skeleton-row"></div>
          <div class="skeleton-row"></div>
          <div class="skeleton-row"></div>
        </div>

        <div v-else-if="individualSessions.length === 0" class="sidebar-empty">
          暂无会话
        </div>

        <button
          v-for="sess in individualSessions"
          :key="sess.id"
          type="button"
          role="listitem"
          class="session-row interactive"
          :class="{
            'session-row--active': ownerId === sess.id,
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
              <span v-if="sidebarReports.get(sess.id)?.unreadPhase" class="session-unread">{{ noticeLabel({ phase:sidebarReports.get(sess.id)!.unreadPhase! }) }} · 未读</span>
              <span v-else-if="sess.connectionId === 'external'" class="meta-tag">导入记录</span>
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
        <button type="button" class="footer-action interactive" title="技能市场" aria-label="技能市场" @click="openMarket">
          <Store :size="18" aria-hidden="true" /><span>技能市场</span>
        </button>
        <button
          type="button"
          class="footer-action interactive"
          title="设置"
          @click="settingsPage='execution';showConnectionsModal = true"
        >
          <Settings :size="18" aria-hidden="true" />
          <span>设置</span>
        </button>

        <button
          type="button"
          class="footer-action interactive"
          title="导入本地 Codex / Claude JSONL 会话记录"
          @click="handleImportTranscript"
        >
          <FileInput :size="18" aria-hidden="true" />
          <span>导入</span>
        </button>

        <button
          type="button"
          class="icon-btn interactive"
          :title="theme === 'dark' ? '切换为浅色外观' : '切换为深色外观'"
          :aria-label="theme === 'dark' ? '切换为浅色外观' : '切换为深色外观'"
          @click="toggleTheme"
        >
          <Sun v-if="theme === 'dark'" :size="18" aria-hidden="true" />
          <Moon v-else :size="18" aria-hidden="true" />
        </button>
      </div>
    </aside>

    <!-- ── Main Workspace Column ──────────────────────────────────────── -->
    <div class="main-column">
      <!-- Top Window Header (aligned with Windows caption overlay clearance) -->
      <header
        class="topbar drag-region"
        :class="{ 'topbar--minimal': isCenteredComposer }"
      >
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
            <PanelLeftOpen :size="18" aria-hidden="true" />
          </button>

          <template v-if="activeSession">
            <button
              v-if="activeSession.teamId"
              type="button"
              class="btn btn-ghost interactive topbar-team-back"
              title="返回上一级"
              @click="returnFromChild"
            >
              <ArrowLeft :size="15" aria-hidden="true" />
              <span>{{ childOrigin && !childOrigin.fromTeam ? '返回主对话' : '返回分工' }}</span>
            </button>

            <AgentPortrait v-if="activeMember && activeSession.teamId" :slot="activeMember.slot" :employee-id="activeMember.employeeId" :size="32" :state="pendingApprovals.length ? 'waiting' : activeSession.status === 'running' ? 'working' : 'settled'" />
            <h1 class="topbar-title">
              {{ activeSession.title || '未命名任务' }}
            </h1>

            <span
              v-if="getSessionStatusMeta(activeSession.status).label"
              class="status-pill"
              :data-tone="getSessionStatusMeta(activeSession.status).tone"
            >
              <span
                v-if="activeSession.status === 'running'"
                class="vital-dot vital-dot--live"
              ></span>
              {{ getSessionStatusMeta(activeSession.status).label }}
            </span>

            <span v-if="isExternalSession" class="readonly-badge">只读</span>

            <span
              v-if="wsState === 'reconnecting'"
              class="reconnect-indicator"
            >
              重连中…
            </span>
          </template>
        </div>

        <div class="topbar-right no-drag">
          <!-- Supplied Live Telemetry (never fabricated; marks estimated rate + source) -->
          <div
            v-if="
              activeSession &&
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

          <!-- Workspace Directory Pill in active session header -->
          <template v-if="activeSession">
            <div v-if="effectiveWorkspacePath" class="workspace-chip">
              <button
                type="button"
                class="workspace-chip-open interactive"
                :title="`在资源管理器中查看: ${effectiveWorkspacePath}`"
                @click="revealWorkspaceInExplorer(effectiveWorkspacePath)"
              >
                <FolderOpen :size="17" aria-hidden="true" />
                <span>{{ getPathBasename(effectiveWorkspacePath) }}</span>
              </button>
              <button
                type="button"
                class="workspace-chip-switch interactive"
                title="更换目录"
                aria-label="更换目录"
                @click="handlePickOrAttachWorkspace"
              >
                更换
              </button>
            </div>
            <button
              v-else
              type="button"
              class="btn btn-ghost interactive"
              title="选择目录"
              @click="handlePickOrAttachWorkspace"
            >
              <FolderOpen :size="18" aria-hidden="true" />
              <span>选择目录</span>
            </button>

            <!-- Plan & Usage Inspector Button -->
            <button
              v-if="planSummary || sessionUsage.updatedAt || activeGoal || latestRouteEntry"
              type="button"
              class="btn btn-ghost interactive"
              :class="{ 'topbar-toggle--active': inspectorOpen && inspectorTab === 'plan' }"
              @click="openInspector('plan')"
            >
              <ListChecks :size="18" aria-hidden="true" />
              <span>
                进度{{ planSummary ? ` ${planSummary.completed}/${planSummary.total}` : '' }}
              </span>
            </button>

            <!-- Diff / Git Inspector Button -->
            <button
              v-if="activeSession.workspacePath"
              type="button"
              class="btn btn-ghost interactive"
              :class="{ 'topbar-toggle--active': inspectorOpen && inspectorTab === 'diff' }"
              @click="openInspector('diff')"
            >
              <FileDiff :size="18" aria-hidden="true" />
              <span>变更</span>
            </button>
          </template>

          <button v-if="hasParallelWork && !parallelIntent" type="button" class="icon-btn interactive" aria-controls="swarm-pane" :title="showTeamPane ? '收起并行看板' : '查看并行看板'" aria-label="并行看板" :aria-expanded="showTeamPane" @click="showTeamPane ? stageMode='conversation' : enterParallel()">
            <component :is="showTeamPane ? PanelRightClose : PanelRightOpen" :size="18" aria-hidden="true" />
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

      <!-- ── Stage Body: Center Column (with Persistent Composer) + Inspector ─ -->
      <div class="stage-body">
        <div
          class="center-stage-col"
          :class="{ 'center-stage-col--empty': isCenteredComposer }"
        >
          <!-- ============================================================ -->
          <!-- 1. SPATIAL LIVE TEAM / PARALLEL ACTIVITY CANVAS              -->
          <!-- ============================================================ -->
          <!-- ============================================================ -->
          <!-- 2A. NEW SESSION BRAND MARK ABOVE CENTERED COMPOSER           -->
          <!-- ============================================================ -->
          <div v-if="isCenteredComposer" class="empty-hero">
            <div class="empty-hero-brand">
              <img class="empty-hero-mark" :src="shiftMark" width="38" height="38" alt="" />
              <span class="empty-hero-name">Shift</span>
            </div>
          </div>

          <!-- ============================================================ -->
          <!-- 2B. CONVERSATION TRANSCRIPT STAGE                            -->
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
                <!-- Loading Existing Session -->
                <div
                  v-if="
                    activeSession &&
                    loadingSessionId === activeSession.id &&
                    timelineEntries.length === 0
                  "
                  class="session-loading"
                >
                  正在读取会话…
                </div>

              <!-- Active Session Goal Contextual Banner -->
              <SessionGoalBar
                v-if="activeSession && activeGoal"
                :goal="activeGoal"
                :busy="isSessionBusy"
                :acting="goalActing"
                :readonly="isExternalSession"
                @action="handleGoalAction"
              />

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
                  <template v-if="entry.type === 'user'">
                    <article class="msg-user"><div class="msg-user-bubble">{{ entry.text }}</div></article>
                    <TeamThread v-if="entry.teamRunId" :id="entry.teamRunId" :reported="reportedRuns.has(entry.teamRunId)" :revision="(teamRevisions[entry.teamRunId] || 0) + teamReconnect"
                      @open="openTeamGoalFromSidebar" @session="id => visitChild(id,entry.teamRunId)" @preview="openDelivery" />
                  </template>

                  <!-- Assistant Message (Structured Safe Markdown) -->
                  <article v-else-if="entry.type === 'assistant'" class="msg-assistant">
                    <div class="md-prose"><FileReferences :session-id="activeSession.id" :turn-id="entry.turnId" :seq="entry.seq" :text="entry.text" :enabled="!entry.streaming && !isExternalSession" @preview="openDelivery">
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

                        <InlineArtifact v-else-if="block.type==='code' && block.closed && !entry.streaming && previewKind(block.language)==='visual'" :target="{title:block.language.toUpperCase(),text:block.code,language:block.language}" @expand="openDelivery" />
                        <div v-else-if="block.type === 'code'" class="md-code-card">
                          <div class="md-code-bar">
                            <span class="md-code-lang">{{ block.language || 'code' }}</span>
                            <button v-if="block.closed && previewKind(block.language) !== 'source'" type="button" class="md-copy-btn interactive"
                              @click="previewTarget={ title:block.language.toUpperCase(), language:block.language, text:block.code }">预览</button>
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
                    </FileReferences></div>

                    <div v-if="entry.streaming" class="stream-vital" aria-label="正在生成回复">
                      <span class="vital-dot vital-dot--live"></span>
                      <span>正在生成</span>
                    </div>
                    <div v-else-if="entry.interrupted" class="interrupted-tag">
                      生成在完成前中断，已保留已接收内容
                    </div>
                  </article>

                  <section v-else-if="entry.type==='team-notice'" class="team-report" aria-label="并行工作汇报">
                    <header><b>{{ entry.notice.approvalId && resolvedTeamApprovals.has(entry.notice.approvalId) ? '子任务审批已处理' : noticeLabel(entry.notice) }}</b><small v-if="entry.notice.total">{{ entry.notice.done }}/{{ entry.notice.total }} 项已交付</small>
                      <button v-if="entry.notice.childSessionId" type="button" class="notice-jump" @click="visitChild(entry.notice.childSessionId,entry.notice.runId)">{{ entry.notice.phase==='approval' && !resolvedTeamApprovals.has(entry.notice.approvalId || '') ? '处理审批' : '查看子会话' }}</button>
                      <button v-if="entry.notice.phase==='review'||entry.notice.phase==='paused'||entry.notice.phase==='failed'" class="notice-jump" type="button" @click="openTeamGoalFromSidebar(entry.notice.runId)">查看分工</button>
                    </header>
                    <p v-if="entry.notice.detail">{{entry.notice.detail}}</p>
                    <div v-for="out in entry.notice.deliveries" :key="out.sessionId" class="team-report-result"><button class="notice-jump" type="button" @click="visitChild(out.sessionId,entry.notice.runId)">{{out.title}} <ArrowUpRight :size="13"/></button><p>{{out.text}}</p></div>
                    <template v-for="f in entry.notice.files" :key="f.sessionId+':'+f.seq">
                      <InlineArtifact v-if="isVisualFile(f.path)" :target="f" @expand="openDelivery" />
                      <button v-else type="button" class="notice-jump" @click="openDelivery(f)"><FileInput :size="14" /> {{f.path}}</button>
                    </template>
                  </section>

                  <!-- Tool Execution Row -->
                  <TeamThread v-else-if="entry.type==='tool' && entry.name==='delegate_tasks' && (entry.teamRunId || (entry.ok && delegatedRun(entry.output)))"
                    :id="entry.teamRunId || delegatedRun(entry.output)" :reported="reportedRuns.has(entry.teamRunId || delegatedRun(entry.output))" :revision="(teamRevisions[entry.teamRunId || delegatedRun(entry.output)] || 0) + teamReconnect" @open="openTeamGoalFromSidebar"
                    @session="id=>visitChild(id)" @preview="openDelivery" />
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
                        <ChevronDown class="tool-chevron" :class="{ 'tool-chevron--open': expandedTools[entry.key] }" :size="16" aria-hidden="true" />
                      </button>

                      <button v-if="activeSession && !isExternalSession && entry.name==='write_file' && entry.ok && entry.resultSeq && receiptPath(entry.output) && !isVisualFile(receiptPath(entry.output))" type="button"
                        class="receipt-link" @click="openDelivery({sessionId:activeSession.id,seq:entry.resultSeq,path:receiptPath(entry.output)})">{{ receiptPath(entry.output) }}</button>
                    </div>
                      <InlineArtifact v-if="activeSession && !isExternalSession && entry.name==='write_file' && entry.ok && entry.resultSeq && isVisualFile(receiptPath(entry.output))" :target="{sessionId:activeSession.id,seq:entry.resultSeq,path:receiptPath(entry.output)}" @expand="openDelivery" />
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

                  <!-- Grouped Request Route Attempt / Failover Trace -->
                  <div v-else-if="entry.type === 'route'" class="route-trace-card">
                    <button
                      type="button"
                      class="route-trace-head interactive"
                      :aria-expanded="Boolean(expandedRoutes[entry.key])"
                      @click="expandedRoutes[entry.key] = !expandedRoutes[entry.key]"
                    >
                      <Layers :size="14" class="route-trace-icon" aria-hidden="true" />
                      <span class="route-trace-group">
                        {{ entry.groupId ? resolveConnectionLabel(entry.groupId) : '路由分组' }}
                      </span>
                      <span class="route-trace-chain" :title="getRouteEntrySummary(entry).chain">
                        {{ getRouteEntrySummary(entry).chain }}
                      </span>
                      <span
                        v-if="getRouteEntrySummary(entry).modelText"
                        class="route-trace-model mono"
                      >
                        {{ getRouteEntrySummary(entry).modelText }}
                      </span>
                      <span class="tool-spacer"></span>
                      <span
                        class="status-pill route-trace-pill"
                        :data-tone="getRouteEntrySummary(entry).tone"
                      >
                        {{ getRouteEntrySummary(entry).statusLabel }}
                      </span>
                      <ChevronDown
                        class="tool-chevron"
                        :class="{ 'tool-chevron--open': expandedRoutes[entry.key] }"
                        :size="15"
                        aria-hidden="true"
                      />
                    </button>

                    <div v-if="expandedRoutes[entry.key]" class="route-trace-body">
                      <ol class="route-attempt-list">
                        <li
                          v-for="(att, idx) in entry.attempts"
                          :key="`${entry.key}-${att.seq}-${idx}`"
                          class="route-attempt-item"
                        >
                          <div class="route-attempt-top">
                            <span class="route-attempt-idx mono">#{{ att.index + 1 }}</span>
                            <span class="route-attempt-conn">
                              {{ resolveConnectionLabel(att.connectionId) }}
                            </span>
                            <span class="route-attempt-model mono">
                              {{ att.model }}
                              <template v-if="att.actualModel && att.actualModel !== att.model">
                                → {{ att.actualModel }}
                              </template>
                            </span>
                            <span
                              v-if="att.completedAt && formatDurationMs(att.completedAt - att.at)"
                              class="route-attempt-dur mono"
                            >
                              {{ formatDurationMs(att.completedAt - att.at) }}
                            </span>
                            <span
                              class="status-pill route-trace-pill"
                              :data-tone="getRouteAttemptOutcome(att).tone"
                            >
                              {{ getRouteAttemptOutcome(att).label }}
                            </span>
                          </div>
                          <div v-if="att.error" class="route-attempt-err">{{ att.error }}</div>
                        </li>
                      </ol>
                    </div>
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
            回到底部查看最新进展 <ArrowDown :size="14" aria-hidden="true" />
          </button>
        </section>

        <!-- ── Persistent Composer Stack (Centered on New Session, Bottom-Docked After) ── -->
        <footer key="persistent-composer-dock" class="composer-dock" aria-label="输入区">
          <div class="composer-frame">
            <div v-if="isCenteredComposer || parallelIntent" class="composer-mode-row">
              <fieldset v-if="isCenteredComposer" class="composer-modes" aria-label="工作模式" :disabled="isSending" :data-parallel="parallelIntent">
                <label><input type="radio" name="work-mode" :checked="!parallelIntent" @change="cancelParallel(false)" /><MessageSquare :size="15" aria-hidden="true" />对话</label>
                <label><input type="radio" name="work-mode" :checked="parallelIntent" @change="startParallelFromComposer(false)" /><Network :size="15" aria-hidden="true" />并行</label>
              </fieldset>
              <span v-else class="parallel-token"><Network :size="14" />并行<button type="button" aria-label="取消并行任务草稿" :disabled="isSending" @click="cancelParallel()"><X :size="12" /></button></span>
              <Transition name="mode-action"><button v-if="parallelIntent" type="button" class="mode-config" aria-controls="swarm-pane" :aria-expanded="showTeamPane" @click="showTeamPane ? stageMode='conversation' : configureParallel()"><SlidersHorizontal :size="14" />配置分工<span v-if="preferredEmployees.length"> · {{preferredEmployees.length}} 位员工</span></button></Transition>
            </div>
            <div v-if="!isExternalSession && (effectiveWorkspacePath || (!parallelIntent && (effectiveSkill || draftIntent !== 'normal')) || effectiveMode === 'isolated' || executionMode === 'plan')"
              class="composer-context-bar" aria-label="当前任务选项">
              <span v-if="executionMode==='plan'" class="context-trigger">只读规划</span>
              <button v-if="!parallelIntent && draftIntent !== 'normal'" type="button" class="context-trigger interactive" @click="draftIntent='normal'">
                {{ getIntentMeta(draftIntent).label }} <X :size="13" aria-label="移除" />
              </button>
              <button v-if="effectiveWorkspacePath" type="button" class="context-trigger interactive" :title="effectiveWorkspacePath"
                @click="isContinuingSession ? handlePickOrAttachWorkspace() : clearDraftWorkspace()">
                <FolderOpen :size="15" />{{ getPathBasename(effectiveWorkspacePath) }}<X v-if="!isContinuingSession" :size="13" aria-label="移除目录" />
              </button>
              <button v-if="effectiveMode === 'isolated'" type="button" class="context-trigger interactive" :disabled="isContinuingSession" @click="draftMode='ask'">
                {{ getModeMeta(effectiveMode).label }} <X v-if="!isContinuingSession" :size="13" aria-label="移除" />
              </button>
              <button v-if="effectiveSkill && !parallelIntent" type="button" class="context-trigger interactive" :disabled="isContinuingSession" @click="draftSkillId=null">
                {{ effectiveSkill.name }} <X v-if="!isContinuingSession" :size="13" aria-label="移除技能" />
              </button>
            </div>

            <!-- Docked Pending Approval Strip -->
            <div
              v-if="pendingApprovals.length > 0 && !isExternalSession"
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

            <!-- Read-only External Session Bar -->
            <div v-if="isExternalSession" class="external-composer-bar">
              <span>外部导入记录（只读）</span>
              <div class="external-bar-actions">
                <button
                  v-if="!effectiveWorkspacePath"
                  type="button"
                  class="btn btn-secondary interactive"
                  @click="handlePickOrAttachWorkspace"
                >
                  关联目录
                </button>
                <button
                  v-else
                  type="button"
                  class="btn btn-secondary interactive"
                  @click="openInspector('diff')"
                >
                  查看差异
                </button>
                <button type="button" class="btn btn-primary interactive" @click="startNewDraft()">
                  新建任务
                </button>
              </div>
            </div>

            <!-- Live Tactile Composer Card -->
            <div v-else class="tactile-composer">
              <textarea
                ref="composerTextareaRef"
                v-model="draftText"
                class="composer-textarea"
                rows="2"
                :placeholder="parallelIntent ? '交给团队的任务' : ''"
                :aria-label="parallelIntent ? '并行任务' : draftIntent === 'goal' ? '目标内容' : '任务输入'"
                @input="resizeComposerTextarea"
                @blur="handleComposerBlur"
                @keydown="handleComposerKeydown"
              ></textarea>

              <!-- Contextual Goal Parameters (shown ONLY when intent === 'goal') -->
              <div class="composer-controls">
                <div class="composer-controls-left" v-if="!isExternalSession">
                  <button ref="plusTriggerRef" type="button" class="context-trigger interactive composer-plus-trigger" aria-label="添加工具或任务选项"
                    aria-haspopup="menu" :aria-expanded="activePopup==='plus'" @click="togglePopup('plus')">
                    <Plus :size="19" aria-hidden="true" />
                  </button>
                  <ComposerPlusMenu :open="activePopup==='plus'" :anchor-el="plusTriggerRef" :is-continuing-session="isContinuingSession" :can-start-parallel="isContinuingSession && !parallelIntent" :parallel="parallelIntent"
                    :planning="executionMode==='plan' || effectiveMode==='plan'" :intent="draftIntent" :mode="effectiveMode" :workspace-path="effectiveWorkspacePath" :skills="skills" :selected-skill-id="effectiveSkill?.id ?? null"
                    @close="closePlus" @toggle-intent="setIntent" @pick-workspace="handlePickOrAttachWorkspace" @open-files="openSessionFiles" @start-parallel="startParallelFromComposer"
                    @toggle-isolated="draftMode=draftMode==='isolated'?'ask':'isolated'; closePlus(true)"
                    @select-skill="id=>{ draftSkillId=id; closePlus(true) }" @open-market="openMarket" />
                </div>

                <!-- Right Controls: Model/Connection Selector + Send / Steer / Stop -->
                <div class="composer-controls-right">
                  <div class="popup-anchor">
                    <button ref="connectionTriggerRef" type="button" class="ctrl-chip ctrl-chip--plain interactive"
                      :disabled="isContinuingSession && isExternalSession" aria-haspopup="dialog"
                      :aria-expanded="activePopup === 'connection'" :title="effectiveConnection ? effectiveConnection.label + ' · ' + (selectedModel?.model || '选择模型') : '选择模型 (Ctrl+/)'"
                      @click="activePopup === 'connection' ? closeModelPicker(true) : openModelPicker()">
                      <span class="model-chip-text">
                        <span v-if="effectiveConnection && selectedModel?.model" class="model-chip-account">
                          {{ effectiveConnection.label }} ·
                        </span>
                        <span>{{ selectedModelLabel }}</span>
                      </span>
                      <ChevronDown :size="15" aria-hidden="true" />
                    </button>
                    <ModelPickerMenu :open="activePopup === 'connection'" :anchor-el="connectionTriggerRef"
                      :connections="connections" :initial-browse-id="initialBrowseId"
                      :selected-connection-id="selectedModel?.connectionId || ''" :selected-model="selectedModel?.model ?? null"
                      :catalog-by-connection-id="catalogs" @browse-connection="loadCatalog" @retry-catalog="id => loadCatalog(id,true)"
                      @select="chooseModel" @close="closeModelPicker" @open-settings="activePopup=null; settingsPage='connections'; showConnectionsModal=true" />
                  </div>

                  <template v-if="isSessionBusy && isContinuingSession">
                    <button
                      type="button"
                      class="btn btn-danger interactive composer-submit-btn"
                      :disabled="isCancelling"
                      aria-label="停止"
                      @click="handleCancelSession"
                    >
                      <Square fill="currentColor" :size="13" aria-hidden="true" />
                      <span>{{ isCancelling ? '停止中' : '停止' }}</span>
                    </button>

                    <button
                      type="button"
                      class="btn btn-primary interactive composer-submit-btn"
                      :disabled="isSending || !draftText.trim()"
                      aria-label="调整任务"
                      @click="submitMessage(false, true)"
                    >
                      <span>{{ isSending ? '提交中' : '调整任务' }}</span>
                    </button>
                  </template>

                  <button
                    v-else
                    type="button"
                    class="composer-send-circle interactive"
                    :disabled="isSending || !draftText.trim()"
                    aria-label="发送"
                    @click="submitMessage(false, false)"
                  >
                    <ArrowUp :size="22" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </footer>
      </div>

        <!-- ============================================================ -->
        <!-- 3. RIGHT CONTEXTUAL INSPECTOR (Diff / Review / Apply / Plan) -->
        <!-- ============================================================ -->
        <Transition name="swarm-panel">
        <aside v-show="showTeamPane" id="swarm-pane" class="swarm-pane" aria-label="并行面板">
          <header class="swarm-pane-head"><b>{{ parallelIntent ? '分工设置' : '并行看板' }}</b>
            <select v-if="!parallelIntent && sortedTeams.length>1" aria-label="本会话的并行任务" :value="activeTeamRunId ?? ''" @change="parallelIntent=false;openTeamGoalFromSidebar(($event.target as HTMLSelectElement).value)"><option disabled value="">选择分工</option><option v-for="t in sortedTeams" :key="t.id" :value="t.id">{{ t.goal }}</option></select>
            <button class="icon-btn interactive" aria-label="关闭并行面板" @click="stageMode='conversation'"><X :size="16" /></button></header>
          <div v-if="showTeamPane && !parallelIntent && sortedTeams.length && hasNativeAgents" class="team-view-switch" aria-label="并行视图">
            <button :aria-pressed="teamPane==='tasks'" @click="teamPane='tasks'">团队任务</button>
            <button :aria-pressed="teamPane==='graph'" @click="teamPane='graph';fetchActivity()">原生子代理</button>
          </div>

            <KeepAlive :key="ownerId ?? blankGeneration" :max="1"><TeamWorkbench
              ref="teamEditor" v-if="parallelIntent || (showTeamPane && teamPane==='tasks' && activeTeamRunId)"
              v-show="teamPane === 'tasks'"
              :active="parallelIntent || (teamPane==='tasks' && stageMode==='team')" :composing="parallelIntent" :goal-text="draftText" @configure="configureParallel" @select-model="openModelPicker()"
              :key="ownerId ?? 'new'"
              :current-session="activeSessionId" :return-view="teamReturnView" :parent-session-id="ownerId" :read-only="executionMode==='plan'" @created="adoptRun"
              :changed="teamChanged"
              :connections="connections"
              :skills="skills"
              :catalogs="catalogs"
              :selected-run-id="activeTeamRunId"
              :create-nonce="teamCreateNonce"
              :employees="employees" :preferred-employees="preferredEmployees" @prefer="id=>{preferredEmployees=preferredEmployees.includes(id)?preferredEmployees.filter(e=>e!==id):[...preferredEmployees,id]}" @employees-changed="refreshStateAndActivityQuietly" @changes="async id => { await selectSession(id); if (activeSessionId===id) openInspector('diff'); }" @preview="openDelivery"
              :initial-mode="activeSession?.mode ?? draftMode"  :initial-workspace="effectiveWorkspacePath" :selection="selectedModel ?? defaultModel"
              @catalog="loadCatalog"
              @settings="settingsPage='connections';showConnectionsModal=true"
              @session="(id,view) => { if(view) teamReturnView=view; if(id===ownerId) selectSession(id); else visitChild(id) }"
              @update:selected-run-id="selectRun"
              @toast="pushToast"
            /></KeepAlive>
          <section
            v-if="showTeamPane && teamPane==='graph' && hasNativeAgents"
            class="team-stage"
            :class="{ 'team-stage--empty': effectiveActivityNodes.length === 0 }"
            aria-label="并行工作"
          >
            <div class="team-canvas-scroll">
              <div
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
                  <Folder v-if="zone.key !== '__unattached__'" :size="17" aria-hidden="true" />
                  <PanelsTopLeft v-else :size="17" aria-hidden="true" />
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
                  'actor-station--live': isLiveActivityStatus(item.node.status),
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
                    <ProviderGlyph :kind="item.node.providerKind || item.node.provider" :size="17" />
                    </span>
                  <span class="actor-provider">
                    {{ getConnectionKindLabel(item.node.provider) }}
                  </span>
                  <span
                    v-if="getSessionStatusMeta(item.node.status).label"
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
                <X :size="18" aria-hidden="true" />
              </button>
            </div>

            <div class="peek-meta-bar">
              <span
                v-if="getSessionStatusMeta(selectedActor.status).label"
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

        </aside>
        </Transition>
        <aside
          v-if="inspectorOpen && activeSession"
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
              <X :size="18" aria-hidden="true" />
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
                placeholder=""
                aria-label="比较基线引用"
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

            <div v-if="diffLoading && !diffData" class="insp-empty">正在读取变更…</div>
            <div v-else-if="diffError" class="insp-error">{{ diffError }}</div>
            <div
              v-else-if="diffData && diffData.files.length === 0 && !diffData.patch"
              class="insp-empty"
            >
              无文件变更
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

                  <button v-if="activeSession && diffData.baseline && !file.status.startsWith('D')" type="button" class="diff-review-btn interactive"
                    :aria-label="'预览 ' + file.path" @click="previewTarget={sessionId:activeSession.id, path:file.path, baseline:diffData.baseline}">预览</button>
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
            <div v-if="activeGoal" class="insp-section">
              <h3 class="insp-sec-title">当前目标</h3>
              <div class="insp-goal-box">
                <div class="insp-goal-meta">
                  <span class="status-pill" :data-tone="getGoalStatusMeta(activeGoal.status).tone">
                    {{ getGoalStatusMeta(activeGoal.status).label }}
                  </span>
                  <span class="mono">
                    {{
                      `第 ${activeGoal.turns} 轮`
                    }}
                  </span>
                </div>
                <p class="insp-goal-text">{{ activeGoal.objective }}</p>
                <p v-if="activeGoal.completion" class="insp-goal-sub">
                  完成条件：{{ activeGoal.completion }}
                </p>
                <p v-if="activeGoal.summary" class="insp-goal-sub">{{ activeGoal.summary }}</p>
                <ul v-if="activeGoal.evidence.length > 0" class="insp-goal-evidence">
                  <li v-for="(ev, idx) in activeGoal.evidence" :key="idx">{{ ev }}</li>
                </ul>
              </div>
            </div>

            <div v-if="latestRouteEntry" class="insp-section">
              <h3 class="insp-sec-title">最近分组路由记录</h3>
              <div class="insp-goal-box">
                <div class="insp-goal-meta">
                  <span>
                    {{
                      latestRouteEntry.groupId
                        ? resolveConnectionLabel(latestRouteEntry.groupId)
                        : '路由分组'
                    }}
                  </span>
                  <span
                    class="status-pill"
                    :data-tone="getRouteEntrySummary(latestRouteEntry).tone"
                  >
                    {{ getRouteEntrySummary(latestRouteEntry).statusLabel }}
                  </span>
                </div>
                <ol class="route-attempt-list">
                  <li
                    v-for="(att, idx) in latestRouteEntry.attempts"
                    :key="`insp-route-${att.seq}-${idx}`"
                    class="route-attempt-item"
                  >
                    <div class="route-attempt-top">
                      <span class="route-attempt-idx mono">#{{ att.index + 1 }}</span>
                      <span class="route-attempt-conn">
                        {{ resolveConnectionLabel(att.connectionId) }}
                      </span>
                      <span class="route-attempt-model mono">
                        {{ att.actualModel || att.model }}
                      </span>
                      <span
                        class="status-pill route-trace-pill"
                        :data-tone="getRouteAttemptOutcome(att).tone"
                      >
                        {{ getRouteAttemptOutcome(att).label }}
                      </span>
                    </div>
                    <div v-if="att.error" class="route-attempt-err">{{ att.error }}</div>
                  </li>
                </ol>
              </div>
            </div>

            <div class="insp-section">
              <h3 class="insp-sec-title">任务步骤</h3>
              <div v-if="planItems.length === 0" class="insp-empty">
                暂无步骤清单
              </div>
              <ul v-else class="plan-checklist">
                <li
                  v-for="(item, idx) in planItems"
                  :key="idx"
                  class="plan-item"
                  :data-status="item.status"
                >
                  <span class="plan-indicator" aria-hidden="true">
                    <Check v-if="item.status === 'completed'" :size="15" aria-hidden="true" />
                    <CircleDot v-else-if="item.status === 'in_progress'" :size="14" aria-hidden="true" />
                    <Circle v-else :size="14" aria-hidden="true" />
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
                <div v-if="selectedModel?.model" class="usage-row">
                  <dt>模型</dt>
                  <dd class="mono">{{ selectedModel.model }}</dd>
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
                未上报速率或用量
              </p>
            </div>
          </div>
        </aside>
      </div>
    </div>

    <Teleport to="body">
      <ArtifactPreview v-if="previewTarget" :target="previewTarget" @close="previewTarget=null" @preview="openDelivery" />
      <SkillMarket v-if="showMarket" :employees="employees" @close="showMarket=false" @assign="assignEmployee" @staff="workWithEmployee"
        @session="id=>{showMarket=false;selectSession(id)}" @changed="refreshStateAndActivityQuietly" />
    </Teleport>
    <ConnectionsModal
      :open="showConnectionsModal" :page="settingsPage" :execution-mode="executionMode" @page="p=>settingsPage=p" @execution-mode="saveExecutionMode"
      :connections="connections"
      :selected-model="selectedModel"
      :catalogs="catalogs"
      @close="showConnectionsModal = false"
      @select-connection="handleSelectConnectionFromModal"
      @browse-catalog="loadCatalog"
      @retry-catalog="handleRetryCatalog"
      @connection-saved="handleConnectionSaved"
      @provider-connected="receiveConnection"
      @groups-changed="refreshStateAndActivityQuietly"
      @toast="pushToast"
    />

    <!-- App-Wide Surviving Toast Host -->
    <Teleport to="body">
      <div class="toast-host" aria-live="polite">
        <TransitionGroup name="toast-anim">
          <div
            v-for="t in toasts"
            :key="t.id"
            class="toast-item"
            :data-tone="t.tone"
          >
            {{ t.message }} <button v-if="t.sessionId" type="button" class="notice-jump" @click="selectSession(t.sessionId);toasts=toasts.filter(item=>item.id!==t.id)">查看</button>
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
  font-size: 17px;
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
  display: grid;
  grid-template-columns: minmax(0, 1fr) 36px;
  align-items: center;
  flex-shrink: 0;
  gap: 2px 6px;
  padding: 9px 12px 12px;
  border-top: 1px solid var(--line);
}
.sidebar-footer .footer-action { grid-column: 1 / -1; }
.sidebar-footer .footer-action:nth-last-child(2) { grid-column: 1; }
.sidebar-footer .icon-btn { justify-self: end; }

.footer-action {
  min-width: 0;
  height: 35px;
  white-space: nowrap;
  padding: 0 10px;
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

.topbar--minimal {
  border-bottom-color: transparent;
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

.center-stage-col {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.center-stage-col--empty {
  justify-content: center;
  align-items: center;
  padding: 0 24px 44px;
  overflow-y: auto;
}

.center-stage-col--empty .composer-dock {
  width: 100%;
  max-width: 708px;
  padding: 0;
}

/* ── Spatial Team / Parallel Activity Stage ─────────────────────────────── */

.team-stage {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  position: relative;
  overflow: hidden;
  background-color: var(--bg);
  background-image: radial-gradient(var(--line-strong) 1px, transparent 1px);
  background-size: 20px 20px;
}

.team-stage--empty {
  background-image: none;
}

.team-canvas-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  position: relative;
}

.team-empty-state {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  min-height: 240px;
  font-size: 13px;
  color: var(--faint);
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

.empty-hero {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 32px;
  margin-bottom: 26px;
  flex-shrink: 0;
  user-select: none;
}

.empty-hero-brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  color: var(--ink);
}

.empty-hero-mark {
  color: var(--ink);
  flex-shrink: 0;
}

.empty-hero-name {
  font-size: 30px;
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1;
}

.conversation-stage {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  position: relative;
  overflow: hidden;
}

.transcript-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 24px 24px 16px;
}

.transcript-column {
  max-width: 708px;
  margin: 0 auto;
  width: 100%;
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

/* ── Tactile Persistent Composer & Anchored 150ms Popups ────────────────── */

.composer-dock {
  flex-shrink: 0;
  padding: 6px 24px 16px;
  background: var(--bg);
}

.composer-frame {
  max-width: 708px;
  width: 100%;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.composer-context-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  padding: 0 2px;
}

.context-trigger {
  height: 28px;
  padding: 0 8px;
  border-radius: var(--radius-md);
  color: var(--muted);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 500;
  transition:
    color var(--dur-1) var(--ease-out),
    background-color var(--dur-1) var(--ease-out);
}

.context-trigger:not(:disabled):hover {
  color: var(--ink);
  background: var(--surface-2);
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
  border-radius: var(--radius-xl);
  background: var(--surface);
  border: 1px solid var(--line);
  box-shadow:
    0 8px 28px -8px rgba(11, 18, 25, 0.08),
    0 2px 6px -2px rgba(11, 18, 25, 0.04);
  padding: 12px 14px 12px 16px;
  transition:
    border-color var(--dur-1) var(--ease-out),
    box-shadow var(--dur-1) var(--ease-out);
}

:global(.dark) .tactile-composer {
  border-color: var(--line-strong);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.04),
    0 12px 30px -10px rgba(2, 6, 12, 0.42),
    0 2px 6px -2px rgba(2, 6, 12, 0.24);
}

.tactile-composer:hover {
  border-color: var(--line-strong);
}

.tactile-composer:focus-within {
  border-color: var(--key);
}

.composer-textarea {
  width: 100%;
  min-height: 52px;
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
  min-height: 32px;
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

.ctrl-chip--plain {
  border-color: transparent;
  background: transparent;
}

.ctrl-chip--plain:not(:disabled):hover {
  border-color: transparent;
  background: var(--surface-2);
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

.anchored-menu--right {
  left: auto;
  right: 0;
  transform-origin: bottom right;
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

.composer-send-circle {
  width: 32px;
  height: 32px;
  border-radius: var(--radius-pill);
  background: var(--primary);
  color: var(--on-primary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  transition:
    transform var(--dur-1) var(--ease-out),
    opacity var(--dur-1) var(--ease-out);
}

.composer-send-circle:not(:disabled):active {
  transform: scale(0.95);
}

.composer-send-circle:disabled {
  opacity: 0.36;
}

.composer-controls-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.topbar-team-back {
  height: 26px;
  padding: 0 8px;
  font-size: 12px;
  flex-shrink: 0;
}

.intent-switch {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--bg-subtle);
}

.intent-btn {
  height: 24px;
  padding: 0 8px;
  border-radius: var(--radius-sm);
  font-size: 12px;
  font-weight: 500;
  color: var(--muted);
  transition:
    color var(--dur-1) var(--ease-out),
    background-color var(--dur-1) var(--ease-out);
}

.intent-btn--active {
  background: var(--surface);
  color: var(--ink);
  box-shadow: var(--shift-shadow-btn);
}

.composer-goal-row {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--line);
  display: flex;
  align-items: flex-end;
  gap: 10px;
  flex-wrap: wrap;
}

.composer-goal-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.composer-goal-field--wide {
  flex: 1 1 240px;
  min-width: 0;
}

.composer-goal-field--turns {
  width: 156px;
  flex-shrink: 0;
}

.composer-goal-label {
  font-size: 11.5px;
  color: var(--muted);
}

.composer-goal-input {
  width: 100%;
  height: 30px;
  padding: 0 9px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--ink);
  font-size: 12.5px;
}

.composer-goal-input:focus {
  border-color: var(--key);
}

.model-chip-text {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.model-chip-account {
  color: var(--faint);
  font-size: 11.5px;
  flex-shrink: 0;
}

.insp-goal-box {
  padding: 10px 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--bg);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.insp-goal-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  color: var(--muted);
}

.insp-goal-text {
  margin: 0;
  font-size: 13px;
  font-weight: 500;
  color: var(--ink);
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.insp-goal-sub {
  margin: 0;
  font-size: 12px;
  color: var(--muted);
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.insp-goal-evidence {
  margin: 0;
  padding-left: 18px;
  font-size: 12px;
  color: var(--muted);
  line-height: 1.5;
}

.route-trace-card {
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--surface);
  overflow: hidden;
}

.route-trace-head {
  width: 100%;
  min-height: 32px;
  padding: 6px 10px;
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  color: var(--muted);
  text-align: left;
}

.route-trace-icon {
  color: var(--muted);
  flex-shrink: 0;
}

.route-trace-group {
  font-weight: 500;
  color: var(--ink);
  flex-shrink: 0;
}

.route-trace-chain {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.route-trace-model {
  font-size: 11.5px;
  color: var(--faint);
  white-space: nowrap;
  flex-shrink: 0;
}

.route-trace-pill {
  height: 19px;
  padding: 0 7px;
  font-size: 11px;
}

.route-trace-body {
  padding: 8px 10px 9px;
  border-top: 1px solid var(--line);
  background: var(--bg);
}

.route-attempt-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.route-attempt-item {
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 12px;
}

.route-attempt-top {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.route-attempt-idx {
  font-size: 11px;
  color: var(--faint);
}

.route-attempt-conn {
  font-weight: 500;
  color: var(--ink);
}

.route-attempt-model {
  font-size: 11.5px;
  color: var(--muted);
}

.route-attempt-dur {
  font-size: 11px;
  color: var(--faint);
  margin-left: auto;
}

.route-attempt-err {
  padding-left: 22px;
  font-size: 11.5px;
  color: var(--fail);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.external-bar-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

/* ── App Toast Host ─────────────────────────────────────────────────────── */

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
  .spatial-edge--live {
    animation: none;
  }
}
</style>
