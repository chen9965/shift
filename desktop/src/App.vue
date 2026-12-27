<script setup lang="ts">
import { ArrowDown, ArrowLeft, ArrowUp, ArrowUpRight, Check, ChevronDown, Circle, CircleDot, FileDiff, FileInput, Folder, FolderOpen, Globe, Layers, ListChecks, MessageSquare, Moon, Network, PanelRightClose, PanelRightOpen, ShieldAlert, ShieldCheck, SlidersHorizontal, PanelLeftClose, PanelLeftOpen, PanelsTopLeft, Settings, Plus, Square, Store, Sun, Trash2, X } from '@lucide/vue';
import InlineArtifact from '@/components/InlineArtifact.vue';
import AgentPortrait from '@/components/AgentPortrait.vue';

import ProviderGlyph from '@/components/ProviderGlyph.vue';
import shiftMark from '../build/icon.svg';
import { useI18n } from '@/i18n';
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
import AnchoredPopover from '@/components/AnchoredPopover.vue';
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
  ApprovalPolicy,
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
  ResolveApprovalOptions,
  SessionGoal,
  SessionMode,
  SessionStatus,
  SessionSnapshot,
  ShiftEvent,
  Skill,
  TeamPreset,
  TeamSummary,
  TeamNotice,
  TeamEmployee,
  TimelineEntry,
} from '@/types/protocol';
import { currentReview, deliveryFiles, deliveryRows, presentTimeline, recordedChecks, reportDetail, type ReviewState } from '@/utils/teamReports';
import { getDiffStatusBadge, parseUnifiedPatch, type ParsedDiffRow } from '@/utils/diff';
import {
  createUuid,
  formatApprovalPreview,
  formatClockTime,
  formatCompactPath,
  formatDurationMs,
  formatRateDisplay,
  formatRateTooltip,
  formatRelativeTime,
  formatRuleShortLabel,
  formatTokenCount,
  formatToolDisplayName,
  formatUsageSourceLabel,
  getApprovalPolicyLabel,
  getConnectionBillingLabel,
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
type PopupMenuKind = 'connection' | 'plus' | 'approval' | null;

// ── Reactive Application State ──────────────────────────────────────────────

const theme = ref<'light' | 'dark'>('light');
const sidebarCollapsed = ref(false);
const COMPACT_MEDIA_QUERY = '(max-width: 760px)';
const isCompactViewport = ref(false);
const compactSidebarOpen = ref(false);
const sidebarRef = ref<HTMLElement | null>(null);
const sidebarCloseBtnRef = ref<HTMLButtonElement | null>(null);
const sidebarToggleBtnRef = ref<HTMLButtonElement | null>(null);
const mainColumnRef = ref<HTMLElement | null>(null);
let compactMediaQuery: MediaQueryList | null = null;
let previousFocusEl: HTMLElement | null = null;

const isSidebarVisible = computed(() =>
  isCompactViewport.value ? compactSidebarOpen.value : !sidebarCollapsed.value,
);
const isCompactDrawerOpen = computed(
  () => isCompactViewport.value && compactSidebarOpen.value,
);

function syncMainColumnInert(inert: boolean): void {
  const el = mainColumnRef.value as (HTMLElement & { inert?: boolean }) | null;
  if (!el) return;
  if ('inert' in el) {
    el.inert = inert;
  }
  if (inert) {
    el.setAttribute('aria-hidden', 'true');
  } else {
    el.removeAttribute('aria-hidden');
  }
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',');
  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) =>
      !el.hasAttribute('disabled') &&
      el.getAttribute('aria-hidden') !== 'true' &&
      el.getClientRects().length > 0,
  );
}

function trapCompactSidebarFocus(e: KeyboardEvent): void {
  const container = sidebarRef.value;
  if (!container) return;
  const focusables = getFocusableElements(container);
  if (focusables.length === 0) {
    e.preventDefault();
    container.focus();
    return;
  }
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = document.activeElement as HTMLElement | null;
  if (!active || !container.contains(active)) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
    return;
  }
  if (e.shiftKey && (active === first || active === container)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

function openCompactSidebar(): void {
  if (!isCompactViewport.value || compactSidebarOpen.value) return;
  previousFocusEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  activePopup.value = null;
  compactSidebarOpen.value = true;
  syncMainColumnInert(true);
  void nextTick(() => {
    if (!isCompactDrawerOpen.value) return;
    if (sidebarCloseBtnRef.value?.isConnected) {
      sidebarCloseBtnRef.value.focus();
    } else {
      sidebarRef.value?.focus();
    }
  });
}

function closeCompactSidebar(restoreFocus = true): void {
  if (!compactSidebarOpen.value) return;
  compactSidebarOpen.value = false;
  syncMainColumnInert(false);
  const fallbackTarget = previousFocusEl;
  previousFocusEl = null;
  if (!restoreFocus) return;
  void nextTick(() => {
    if (isCompactDrawerOpen.value) return;
    const active = document.activeElement;
    if (active && active !== document.body && active !== document.documentElement) {
      return;
    }
    if (fallbackTarget?.isConnected) {
      fallbackTarget.focus();
    } else if (sidebarToggleBtnRef.value?.isConnected) {
      sidebarToggleBtnRef.value.focus();
    }
  });
}

function openSidebar(): void {
  if (isCompactViewport.value) {
    openCompactSidebar();
  } else {
    sidebarCollapsed.value = false;
  }
}

function closeSidebar(): void {
  if (isCompactViewport.value) {
    closeCompactSidebar(true);
  } else {
    sidebarCollapsed.value = true;
  }
}

function toggleSidebar(): void {
  if (isCompactViewport.value) {
    if (compactSidebarOpen.value) closeCompactSidebar(true);
    else openCompactSidebar();
  } else {
    sidebarCollapsed.value = !sidebarCollapsed.value;
  }
}

function handleCompactMediaChange(event: MediaQueryListEvent): void {
  isCompactViewport.value = event.matches;
  if (compactSidebarOpen.value) {
    closeCompactSidebar(false);
  } else {
    syncMainColumnInert(false);
  }
}
const stageMode = ref<MainStageMode>('conversation');
const teamPane = ref<'tasks'|'graph'>('tasks');
const liveReviews = reactive(new Map<string,ReviewState>());
function recordReview(id:string, state:ReviewState) {
  liveReviews.set(id, state);
}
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
const confirmingDeleteSessionId = ref<string | null>(null);
const deletingSessionId = ref<string | null>(null);
let deleteConfirmTimer: ReturnType<typeof setTimeout> | null = null;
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
const denyReasonOpen = reactive<Record<string, boolean>>({});
const denyReasonDrafts = reactive<Record<string, string>>({});
const copiedCodeKey = ref<string | null>(null);


// Composer & New Draft State
const draftText = ref('');
const draftIntent = ref<MessageIntent>('normal');
const draftGoalCompletion = ref('');

watch(draftIntent, (next) => {
  if (next !== 'goal') {
    draftGoalCompletion.value = '';
  }
});
const selections = reactive<Record<string,ModelSelection|null|undefined>>({});
const catalogs = reactive<Record<string,ConnectionCatalogState|undefined>>({});
const initialBrowseId = ref('');
const draftMode = ref<SessionMode>('ask');
const draftSkillId = ref<string | null>(null);
const parallelSkillId = ref<string | null>(null);
const defaultWorkspace = ref<string | null>(null);
const draftWorkspacePath = ref<string | null>(null);
const pendingSubmission = ref<(SendMessageInput & ModelSelection) | null>(null);
const sendError = ref<string | null>(null);
const isSending = ref(false);
const adoptingRun=ref(false);
const isCancelling = ref(false);
const activePopup = ref<PopupMenuKind>(null);
const defaultModel = ref<ModelSelection | null>(null);
const parallelIntent=ref(false);
const preferredEmployees=ref<string[]>([]);
const { locale, t, toggleLocale, setLocale } = useI18n();

const activeMember = ref<SessionSnapshot['teamMember']>();
const teamEditor=ref<{usesPreferred:boolean;skillScope:string;workerLabel:string;create:()=>Promise<void>;createWithPreset:(preset:'default'|TeamPreset,overrideGoal?:string)=>Promise<boolean>;setPresetMode:(preset:'default'|TeamPreset)=>void;includeEmployee:(employee:TeamEmployee)=>Promise<boolean>}|null>(null);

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
const manualReviewConfirmed = ref(false);
let diffRequest = 0;
watch(activeSessionId, () => {
  liveReviews.clear();
  ++diffRequest;
  diffData.value = null;
  diffLoading.value = settingReviewBase.value = manualReviewConfirmed.value = false;
  diffError.value = null;
  reviewBaseInput.value = '';
}, { flush:'sync' });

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
const approvalPolicy = ref<ApprovalPolicy>('ask');
const settingsPage = ref<'execution'|'connections'>('execution');
function saveExecutionMode(mode:'normal'|'plan') {
  executionMode.value = mode;
  if (mode === 'plan' && draftMode.value === 'isolated') {
    draftMode.value = 'ask';
  }
  viewStateSync.scheduleWrite('execution-mode', mode, 0);
}
function toggleExecutionMode() {
  if(effectiveMode.value==='plan'){
    pushToast(t('本会话为只读。请新建会话后选择执行。','This session is read-only. Start a new chat to run tasks.'),'neutral');
    return;
  }
  const next = executionMode.value === 'plan' ? 'normal' : 'plan';
  saveExecutionMode(next);
  pushToast(
    next === 'plan' ? '已切换为只读规划模式（Shift+Tab 可切回执行）' : '已切换为执行模式',
    'neutral',
  );
}
function saveDefaultApprovalPolicy(policy: ApprovalPolicy) {
  approvalPolicy.value = policy;
  viewStateSync.scheduleWrite('approval-policy', policy, 0);
  pushToast(t('默认审批策略 ', 'Default approval policy · ') + getApprovalPolicyLabel(policy), 'done');
}
async function saveApprovalPolicy(policy: ApprovalPolicy, silent = false) {
  approvalPolicy.value = policy;
  viewStateSync.scheduleWrite('approval-policy', policy, 0);
  if (activeSession.value && !isExternalSession.value) {
    try {
      const updated = await shiftApi.setSessionApprovalPolicy(activeSession.value.id, policy);
      upsertSessionLocal(updated);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '更新会话审批策略失败', 'fail');
      return;
    }
  }
  if (!silent) {
    pushToast(t('审批策略 ', 'Approval policy · ') + getApprovalPolicyLabel(policy), 'done');
  }
}
const showConnectionsModal = ref(false);
const showMarket=ref(false);
function openMarket(){ activePopup.value=null; showMarket.value=true; }
function closeMarket(){
  showMarket.value=false;
  void nextTick(()=>composerTextareaRef.value?.focus());
}
async function workWithEmployee(id:string) {
  if (isExternalSession.value) startNewDraft();
  await refreshStateAndActivityQuietly();
  showMarket.value=false;
  await startParallelFromComposer();
  if (!parallelIntent.value) return;
  await loadTeamWorkbench();
  await nextTick();
  const employee=employees.value.find(e=>e.id===id);
  if (!employee?.skillId) {pushToast('这项常用代理技能已停用或移除','fail');return;}
  sendError.value=null;
  if (!teamEditor.value) {pushToast(t('未能打开分工，请重试','Could not open team setup. Try again.'),'fail');return;}
  if (await teamEditor.value.includeEmployee(employee)) return;
  if (!preferredEmployees.value.includes(id)) preferredEmployees.value.push(id);
}
function selectDraftSkill(id: string | null) {
  if (isContinuingSession.value && parallelIntent.value) parallelSkillId.value=id;
  else if (!isContinuingSession.value) draftSkillId.value=id;
  sendError.value=null;
}
function clearDraftSkill(){ selectDraftSkill(null); }
async function assignEmployee(id:string) {
  const origin=activeSessionId.value, generation=blankGeneration.value;
  await refreshStateAndActivityQuietly();
  if (activeSessionId.value!==origin || generation!==blankGeneration.value || !showMarket.value) return;
  if(!skills.value.some(s=>s.id===id)){pushToast('这项技能已停用或移除','fail');return;}
  showMarket.value=false;
  if (parallelIntent.value) {
    selectDraftSkill(id);
    closeMarket();
  } else if (isContinuingSession.value) {
    const carry=draftText.value, model=selectedModel.value, workspacePath=effectiveWorkspacePath.value;
    const mode=effectiveMode.value, intent=draftIntent.value, completion=draftGoalCompletion.value;
    startNewDraft({skillId:id,workspacePath,carry});
    if(model) chooseModel(model,false);
    draftMode.value=mode;
    draftIntent.value=intent;
    draftGoalCompletion.value=completion;
  } else { draftSkillId.value=id; closeMarket(); }
}

// Toast Host
const toasts = ref<ToastItem[]>([]);

// DOM Refs
const composerTextareaRef = ref<HTMLTextAreaElement | null>(null);
const transcriptScrollRef = ref<HTMLElement | null>(null);
const connectionTriggerRef = ref<HTMLButtonElement | null>(null);
const plusTriggerRef = ref<HTMLButtonElement | null>(null);
const approvalTriggerRef = ref<HTMLButtonElement | null>(null);
const approvalMenuRef = ref<HTMLElement | null>(null);
const stickToBottom = ref(true);
const unreadBelow = ref(false);

watch(
  () => activePopup.value === 'approval',
  (isOpen) => {
    if (!isOpen) return;
    void nextTick(() => {
      const items = approvalMenuRef.value
        ? Array.from(approvalMenuRef.value.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'))
        : [];
      const active = items.find((el) => el.getAttribute('aria-checked') === 'true') ?? items[0];
      active?.focus({ preventScroll: true });
    });
  },
);

function handleApprovalMenuKeydown(e: KeyboardEvent): void {
  const items = approvalMenuRef.value
    ? Array.from(approvalMenuRef.value.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'))
    : [];
  if (items.length === 0) return;
  const idx = items.indexOf(document.activeElement as HTMLButtonElement);
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    items[(idx + 1) % items.length]?.focus({ preventScroll: true });
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    items[(idx - 1 + items.length) % items.length]?.focus({ preventScroll: true });
  } else if (e.key === 'Home') {
    e.preventDefault();
    items[0]?.focus({ preventScroll: true });
  } else if (e.key === 'End') {
    e.preventDefault();
    items[items.length - 1]?.focus({ preventScroll: true });
  }
}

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
const teamReturnView=ref<{runId:string;task:string|null;panel:'office'|'verdict'|'board'|'members'|'team'|'results'|'dependencies'}|null>(null);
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
  if(explicit && connections.value.some(c=>c.id===explicit.connectionId && c.available)) return explicit;
  const current=isContinuingSession.value ? activeSession.value : null;
  const candidate=current ? {connectionId:current.connectionId,model:current.model} : defaultModel.value;
  return candidate && connections.value.some(c=>c.id===candidate.connectionId && c.available) ? candidate : null;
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
  if(!choice?.model) return t('选择模型', 'Select model');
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
  if (!connections.value.some(c=>c.available)) {
    activePopup.value=null;
    settingsPage.value='connections';
    showConnectionsModal.value=true;
    return;
  }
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
  activePopup.value=null;
  if(restoreFocus) nextTick(()=>composerTextareaRef.value?.focus());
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

const planningOnly=computed(()=>effectiveMode.value==='plan' || executionMode.value==='plan');
function continueInRunMode(){
  if(isSending.value || adoptingRun.value) return;
  const model=selectedModel.value;
  const skillId=effectiveSkill.value?.id;
  const carry=draftText.value;
  startNewDraft({workspacePath:effectiveWorkspacePath.value,skillId,carry});
  saveExecutionMode('normal');
  if(model) chooseModel(model,false);
}
const effectiveApprovalPolicy = computed<ApprovalPolicy>(() =>
  isContinuingSession.value
    ? (activeSession.value!.approvalPolicy ?? approvalPolicy.value)
    : approvalPolicy.value,
);

const effectiveWorkspacePath = computed<string | null>(() =>
  isContinuingSession.value ? activeSession.value!.workspacePath : draftWorkspacePath.value,
);

const selectedSkillId = computed(() => isContinuingSession.value
  ? parallelIntent.value ? parallelSkillId.value : activeSession.value!.skillId
  : draftSkillId.value);
const effectiveSkill = computed<Skill | null>(() => skills.value.find(s => s.id === selectedSkillId.value) ?? null);
const parallelSkillLabel = computed(() => parallelIntent.value && selectedSkillId.value
  ? teamEditor.value?.skillScope || t('本次分工','This run') : '');
watch(employees,list=>{
  preferredEmployees.value=preferredEmployees.value.filter(id=>list.some(e=>e.id===id && e.skillId));
});

const isSessionBusy = computed(() => {
  const st = activeSession.value?.status;
  return st === 'running' || st === 'awaiting_approval';
});

watch(isSessionBusy, (busy) => {
  if (!busy && isCancelling.value) {
    isCancelling.value = false;
    if (cancelReleaseTimer) {
      clearTimeout(cancelReleaseTimer);
      cancelReleaseTimer = null;
    }
  }
});

const slashSelectedIndex = ref(0);
const slashCommands = computed(() => [
  { name: '/plan', desc: t('切换只读规划 / 执行模式 (Shift+Tab)', 'Toggle read-only Plan / Run mode (Shift+Tab)') },
  { name: '/goal', desc: t('切换持续目标模式，自动推进至完成', 'Toggle autonomous Goal mode') },
  { name: '/swarm', desc: t('切换并行多代理协作 / 梦之队办公室', 'Switch to Parallel Dream Team / Pixel Office') },
  { name: '/diff', desc: t('打开当前工作区文件变更检查器', 'Open workspace Diff inspector') },
  { name: '/new', desc: t('开启新会话（保留当前关联目录）', 'Start a new session (keep workspace)') },
] as const);

const slashMenuItems = computed(() => {
  if (isExternalSession.value || activePopup.value) return [];
  const raw = draftText.value;
  if (!raw.startsWith('/') || raw.includes('\n') || raw.includes(' ')) return [];
  const q = raw.toLowerCase();
  return slashCommands.value.filter((c) => c.name.startsWith(q));
});

watch(slashMenuItems, (items) => {
  if (slashSelectedIndex.value >= items.length) {
    slashSelectedIndex.value = 0;
  }
});

function runSlashCommand(name: string): void {
  draftText.value = '';
  slashSelectedIndex.value = 0;
  if (name === '/plan') {
    toggleExecutionMode();
  } else if (name === '/goal') {
    if(effectiveMode.value==='plan') {toggleExecutionMode();return;}
    if (executionMode.value === 'plan') saveExecutionMode('normal');
    setIntent('goal');
  } else if (name === '/swarm') {
    void startParallelFromComposer();
  } else if (name === '/diff') {
    if (activeSession.value?.workspacePath) {
      openInspector('diff');
    } else {
      pushToast('请先关联工作目录再查看变更', 'neutral');
    }
  } else if (name === '/new') {
    startNewDraft();
  }
  void nextTick(() => {
    composerTextareaRef.value?.focus();
    resizeComposerTextarea();
  });
}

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
const busyParents=computed(()=>new Set(teams.value.filter(t=>t.status==='planning'||t.status==='running').map(t=>t.parentSessionId)));
function sessionIndicator(session:Session) {
  return busyParents.value.has(session.id) && session.status!=='awaiting_approval'
    ? {tone:'run',label:t('并行处理中','Team running')} : getSessionStatusMeta(session.status);
}
const firstUserEntry=computed(()=>timelineEntries.value.find(e=>e.type==='user')?.key);
const showTeamPane = computed(() => stageMode.value === 'team' && (parallelIntent.value || hasParallelWork.value));
const visibleTeamPane = computed(()=>showTeamPane.value && !showMarket.value);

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

function closeOpenDeltaEntry(entries: TimelineEntry[]): void {
  if (!openDeltaEntryKey) {
    return;
  }
  const idx = entries.findIndex((item) => item.key === openDeltaEntryKey);
  openDeltaEntryKey = null;
  if (idx !== -1 && entries[idx].type === 'assistant') {
    const prev = entries[idx] as Extract<TimelineEntry, { type: 'assistant' }>;
    if (prev.streaming) {
      entries[idx] = {
        ...prev,
        streaming: false,
      };
    }
  }
}

function findTrailingEphemeralAssistantIdx(
  entries: TimelineEntry[],
  turnId: string | null,
): number {
  if (!turnId) {
    return -1;
  }
  for (let i = entries.length - 1; i >= 0; i--) {
    const item = entries[i];
    if (item.type === 'user') {
      break;
    }
    if (item.turnId && item.turnId !== turnId) {
      break;
    }
    if (item.type === 'assistant') {
      return item.seq < 0 && item.turnId === turnId ? i : -1;
    }
  }
  return -1;
}

function reduceEventsIntoState(
  events: ShiftEvent[],
  targetEntries: TimelineEntry[],
  isLiveBatch: boolean,
): void {
  const ordered = isLiveBatch
    ? events
    : [...events].sort((a, b) => {
        const aNeg = a.seq < 0;
        const bNeg = b.seq < 0;
        if (aNeg && bNeg) return 0;
        if (aNeg) return 1;
        if (bNeg) return -1;
        return a.seq - b.seq;
      });

  for (const ev of ordered) {
    if (typeof ev.seq === 'number' && Number.isFinite(ev.seq) && ev.seq >= 0) {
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
        if (!ev.data?.teamRunId) closeOpenDeltaEntry(targetEntries);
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
        const isSnapshot = Boolean((ev.data as { snapshot?: boolean } | undefined)?.snapshot);
        const isPersistedSnapshot = ev.seq > 0 && isSnapshot;

        if (openDeltaEntryKey) {
          const existingIdx = targetEntries.findIndex((item) => item.key === openDeltaEntryKey);
          if (existingIdx !== -1 && targetEntries[existingIdx].type === 'assistant') {
            const prev = targetEntries[existingIdx] as Extract<TimelineEntry, { type: 'assistant' }>;
            const sameTurn = !prev.turnId || !ev.turnId || prev.turnId === ev.turnId;
            if (sameTurn) {
              if (isPersistedSnapshot) {
                const persistedKey = `stream-${ev.seq}`;
                targetEntries[existingIdx] = {
                  ...prev,
                  key: persistedKey,
                  seq: ev.seq,
                  turnId: ev.turnId ?? prev.turnId,
                  text: chunk,
                  at: ev.at,
                };
                openDeltaEntryKey = persistedKey;
              } else {
                targetEntries[existingIdx] = {
                  ...prev,
                  text: prev.text + chunk,
                  at: ev.at,
                };
              }
              break;
            }
            targetEntries[existingIdx] = {
              ...prev,
              streaming: false,
            };
          }
          openDeltaEntryKey = null;
        }

        if (isPersistedSnapshot && ev.turnId) {
          const matchedIdx = findTrailingEphemeralAssistantIdx(targetEntries, ev.turnId);
          if (matchedIdx !== -1) {
            const prev = targetEntries[matchedIdx] as Extract<TimelineEntry, { type: 'assistant' }>;
            const persistedKey = `stream-${ev.seq}`;
            const hasTrailingEntry = targetEntries
              .slice(matchedIdx + 1)
              .some((entry) => entry.type !== 'status');
            const isTailOpen = !hasTrailingEntry && prev.streaming;
            targetEntries[matchedIdx] = {
              ...prev,
              key: persistedKey,
              seq: ev.seq,
              text: chunk,
              at: ev.at,
              streaming: isTailOpen,
            };
            if (isTailOpen) {
              openDeltaEntryKey = persistedKey;
            }
            break;
          }
        }

        const key =
          ev.seq >= 0
            ? `stream-${ev.seq}`
            : `stream-${ev.turnId || 'live'}-${ev.at}-${targetEntries.length}`;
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
        if (!ev.data?.teamRunId) {
          if (openDeltaEntryKey) {
            const existingIdx = targetEntries.findIndex((item) => item.key === openDeltaEntryKey);
            openDeltaEntryKey = null;
            if (existingIdx !== -1 && targetEntries[existingIdx].type === 'assistant') {
              const prev = targetEntries[existingIdx] as Extract<TimelineEntry, { type: 'assistant' }>;
              const sameTurn = !prev.turnId || !ev.turnId || prev.turnId === ev.turnId;
              if (sameTurn) {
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
              targetEntries[existingIdx] = {
                ...prev,
                streaming: false,
              };
            }
          }
          const matchedIdx = findTrailingEphemeralAssistantIdx(targetEntries, ev.turnId);
          if (matchedIdx !== -1) {
            targetEntries[matchedIdx] = {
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
          teamRunId: typeof ev.data?.teamRunId === 'string' ? ev.data.teamRunId : undefined,
          streaming: false,
          interrupted: false,
        });
        break;
      }

      case 'tool.start': {
        closeOpenDeltaEntry(targetEntries);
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
        closeOpenDeltaEntry(targetEntries);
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
          risk: ev.data?.risk,
          riskReason: ev.data?.riskReason,
          suggestedRule: ev.data?.suggestedRule ?? null,
          decision: null,
        });
        updateSessionStatusLocal(ev.sessionId, 'awaiting_approval', ev.at);
        if (isLiveBatch) {
          const preview = formatApprovalPreview(ev.data?.detail || '');
          void window.shiftDesktop?.notifyAttention({
            sessionId: ev.sessionId,
            title: ev.data?.risk === 'dangerous' ? 'Shift 高危操作待确认' : 'Shift 等待操作审批',
            body: `${ev.data?.name || '工具'}: ${preview.title || preview.body}`,
          });
        }
        break;
      }

      case 'approval.auto': {
        // Recorded in the event log for auditability without cluttering the chat stream.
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
            decisionReason: typeof ev.data?.reason === 'string' ? ev.data.reason : prev.decisionReason,
            rememberedRule: typeof ev.data?.rememberRule === 'string' ? ev.data.rememberRule : prev.rememberedRule,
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
            if (effectiveWorkspacePath.value) {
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
  const sorted = [...events].sort((a, b) => {
    const aNeg = a.seq < 0;
    const bNeg = b.seq < 0;
    if (aNeg && bNeg) return 0;
    if (aNeg) return 1;
    if (bNeg) return -1;
    return a.seq - b.seq;
  });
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
      const isPersistedSnapshot =
        ev.seq > 0 && Boolean((ev.data as { snapshot?: boolean } | undefined)?.snapshot);
      if (openIdx !== -1 && out[openIdx]?.type === 'assistant') {
        const prev = out[openIdx] as Extract<TimelineEntry, { type: 'assistant' }>;
        if (!prev.turnId || !ev.turnId || prev.turnId === ev.turnId) {
          out[openIdx] = isPersistedSnapshot
            ? {
                ...prev,
                key: `p-${ev.seq}`,
                seq: ev.seq,
                turnId: ev.turnId ?? prev.turnId,
                at: ev.at,
                text: t,
              }
            : { ...prev, text: prev.text + t, at: ev.at };
          continue;
        }
        openIdx = -1;
      }
      openIdx = out.length;
      out.push({
        key:
          ev.seq >= 0
            ? `p-${ev.seq}`
            : `p-${ev.turnId || 'live'}-${ev.at}-${out.length}`,
        type: 'assistant',
        seq: ev.seq,
        turnId: ev.turnId,
        at: ev.at,
        text: t,
        streaming: true,
        interrupted: false,
      });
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
async function openTeamChanges(id: string | undefined, runId?: string | null) {
  if (!id) return;
  const run = runId ?? sessions.value.find(s => s.id === id)?.teamId;
  childOrigin.value = run ? {runId:run, fromTeam:stageMode.value === 'team'} : null;
  await selectSession(id);
  if (activeSessionId.value !== id || activeSession.value?.id !== id) return;
  inspectorTab.value='diff';
  inspectorOpen.value=true;
  await loadSessionDiff();
}
function returnFromChild() {
  const run = teams.value.find(t => t.id === activeSession.value?.teamId);
  if (run?.parentSessionId && childOrigin.value?.runId === run.id && !childOrigin.value.fromTeam) void selectSession(run.parentSessionId);
  else void openTeamGoalFromSidebar(activeSession.value?.teamId);
}
function enterParallel() {
  if (!hasParallelWork.value || parallelIntent.value) return;
  showMarket.value=false;
  inspectorOpen.value = false;
  const preferred = activeSession.value?.teamId ?? chosenRuns.get(ownerId.value);
  const run = sortedTeams.value.find(team => team.id === preferred) ?? sortedTeams.value[0];
  selectRun(run?.id ?? null);
  teamPane.value = run ? 'tasks' : 'graph';
  stageMode.value = 'team';
}
function configureParallel() {
  if (!parallelIntent.value) return;
  if (selectedModel.value) void loadCatalog(selectedModel.value.connectionId);
  showMarket.value=false;
  inspectorOpen.value = false;
  teamPane.value = 'tasks';
  stageMode.value = 'team';
}
function restoreOwnerDraft() {
  const key=getDraftKeyFor('conversation',activeSessionId.value);
  if (activeSessionId.value && key && key!==currentDraftKey) void switchDraftContext('conversation',activeSessionId.value);
}
function cancelParallel(focusComposer = true) {
  if (isSending.value || !parallelIntent.value) return;
  sendError.value=null;
  parallelIntent.value = false;
  preferredEmployees.value=[];
  restoreOwnerDraft();
  stageMode.value = 'conversation';
  if (focusComposer) nextTick(() => composerTextareaRef.value?.focus());
}
function handleToggleLocale(): void {
  const next = toggleLocale();
  viewStateSync.scheduleWrite('locale', next, 0);
  pushToast(next === 'en' ? 'Switched UI language to English' : '界面语言已切换为简体中文', 'done');
}
async function adoptRun(run: {id:string;goal:string; parentSessionId?:string|null; preset?:TeamPreset}) {
  const origin = activeSessionId.value;
  const generation = blankGeneration.value;
  adoptingRun.value=true;
  try {
  await refreshStateAndActivityQuietly();
  if (activeSessionId.value !== origin || blankGeneration.value !== generation || !run.parentSessionId) return;
  if (draftText.value.trim()===run.goal) {
    draftText.value='';
    if(currentDraftKey) viewStateSync.scheduleWrite(currentDraftKey,null,0);
  }
  parallelIntent.value=false;
  preferredEmployees.value=[];
  restoreOwnerDraft();

  const openStudio = Boolean(run.preset);
  stageMode.value = openStudio ? 'team' : 'conversation';
  if (!origin) await selectSession(run.parentSessionId,{preserveStageMode:true});
  if (activeSessionId.value === run.parentSessionId) {
    selectRun(run.id);
    teamPane.value='tasks';
    if (openStudio) {
      inspectorOpen.value = false;
      stageMode.value = 'team';
    }
  }
  } finally { adoptingRun.value=false; }
}

function closePlus(restoreFocus: boolean) {
  activePopup.value = null;
  if (restoreFocus) nextTick(() => plusTriggerRef.value?.focus());
}
function clearDraftGoalOptions(): void {
  draftGoalCompletion.value = '';
}
function resetDraftIntent(): void {
  draftIntent.value = 'normal';
  clearDraftGoalOptions();
}
function setIntent(intent: Exclude<MessageIntent, 'normal'>) {
  draftIntent.value = draftIntent.value === intent ? 'normal' : intent;
  if (draftIntent.value !== 'goal') {
    clearDraftGoalOptions();
  }
  closePlus(false);
  nextTick(() => composerTextareaRef.value?.focus());
}
async function startParallelFromComposer(focusComposer = true) {
  if (isSending.value || isExternalSession.value || parallelIntent.value) return;
  showMarket.value=false;
  const parent=ownerId.value;
  closePlus(false);
  // Keep editing the source draft until submission or cancellation. The parent
  // can have an unrelated unsent message, even when entered via /swarm.
  const origin=activeSessionId.value;
  if (origin && parent && parent!==origin) {
    await selectSession(parent,{parallelOrigin:origin});
    if(activeSessionId.value!==parent || currentDraftKey!=='draft:'+origin)return;
  }
  parallelSkillId.value=isContinuingSession.value ? activeSession.value!.skillId : null;
  parallelIntent.value=true;
  teamPane.value='tasks';
  stageMode.value='conversation';
  activeTeamRunId.value=null;
  teamCreateNonce.value++;
  await loadTeamWorkbench();
  if (focusComposer) nextTick(() => composerTextareaRef.value?.focus());
}
// Let callers awaiting a user action see a read started after that action.
// At most one snapshot is in flight and one follow-up is shared by a burst.
let readingState: Promise<void> | null = null;
let nextState: Promise<void> | null = null;
function refreshStateAndActivityQuietly(): Promise<void> {
  if (!readingState) {
    readingState = readWorkbenchState().finally(() => { readingState = null; });
    return readingState;
  }
  return nextState ??= readingState.then(() => {
    nextState = null;
    return refreshStateAndActivityQuietly();
  });
}
async function readWorkbenchState(): Promise<void> {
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

    const [stateSnap, , savedView, savedMode, savedApprovalPolicy, savedLocale] = await Promise.all([
      shiftApi.getState(),
      fetchActivity(),
      viewStateSync.read<PersistedGlobalView>('view').catch(() => null),
      viewStateSync.read<'normal'|'plan'>('execution-mode'),
      viewStateSync.read<ApprovalPolicy>('approval-policy').catch(() => null),
      viewStateSync.read<'zh-CN'|'en'>('locale').catch(() => null),
    ]);
    if (savedLocale === 'en' || savedLocale === 'zh-CN') {
      setLocale(savedLocale);
    }

    sessions.value = stateSnap.sessions ?? [];
    connections.value = stateSnap.connections ?? [];
    skills.value = stateSnap.skills ?? [];
    employees.value = stateSnap.employees ?? [];
    defaultModel.value = stateSnap.selection ?? null;
    if (typeof stateSnap.defaultWorkspace === 'string' && stateSnap.defaultWorkspace) {
      defaultWorkspace.value = stateSnap.defaultWorkspace;
    }
    if (Array.isArray(stateSnap.teams)) {
      teams.value = stateSnap.teams;
    }

    executionMode.value = savedMode ?? 'normal';
    approvalPolicy.value = savedApprovalPolicy ?? 'ask';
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
        if (!draftWorkspacePath.value && defaultWorkspace.value) {
          draftWorkspacePath.value = defaultWorkspace.value;
        }
        await switchDraftContext('conversation', null);
      }
    } else {
      if (!draftWorkspacePath.value && defaultWorkspace.value) {
        draftWorkspacePath.value = defaultWorkspace.value;
      }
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
  options?: { preserveStageMode?: boolean; fromRestore?: boolean; parallelOrigin?:string },
): Promise<void> {
  activePopup.value = null;
  showMarket.value=false;
  cancelDeleteSession();
  if (sessionId !== activeSessionId.value) {
    preferredEmployees.value = [];
    parallelIntent.value = false;
    previewTarget.value = null;
    selectedActorNodeId.value = null;
    inspectorOpen.value = false;
    resetDraftIntent();
  }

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
      switchDraftContext(targetMode, options?.parallelOrigin ?? sessionId),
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

function startNewDraft(options?: { workspacePath?: string | null; skillId?: string | null; carry?:string }): void {
  const inheritedWorkspace =
    options && 'workspacePath' in options
      ? (options.workspacePath ?? null)
      : (activeSession.value?.workspacePath ?? draftWorkspacePath.value ?? defaultWorkspace.value ?? null);
  showMarket.value=false;
  const wasBlankDraft = activeSessionId.value === null;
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
  draftWorkspacePath.value = inheritedWorkspace;
  draftSkillId.value = options?.skillId ?? null;
  draftMode.value = 'ask';
  if (activeSessionId.value) {
    captureAndFlushScrollPosition(activeSessionId.value);
  }
  disconnectActiveStream();
  activeSessionId.value = null;
  activeGoal.value = null;
  resetDraftIntent();
  resetTimelineAccumulator();
  diffData.value = null;
  selectedDiffFile.value = null;
  sendError.value = null;
  pendingSubmission.value = null;
  if (wasBlankDraft && currentDraftKey==='draft:new' && draftText.value) {
    draftText.value = '';
    viewStateSync.scheduleWrite('draft:new', null, 0);
  }
  stageMode.value = 'conversation';
  persistGlobalView(true);
  const generation=blankGeneration.value;
  // A skill applied to an existing draft keeps that draft's storage key.
  // Never concatenate it with a saved, unrelated new-conversation draft.
  const load = options?.carry!==undefined && currentDraftKey ? Promise.resolve() : switchDraftContext('conversation', null);
  void load.then(() => {
    if(activeSessionId.value || generation!==blankGeneration.value) return;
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
  if (adoptingRun.value || isSending.value || (isContinuingSession.value && isExternalSession.value)) {
    return;
  }

  const slash = /^\s*\/swarm(?:\s+|$)/i.exec(draftText.value);
  if(!isRetry && slash && !parallelIntent.value){
    const key=currentDraftKey;
    const requested=draftText.value.slice(slash[0].length);
    draftText.value=requested;
    await startParallelFromComposer();
    if(!requested.trim() || !parallelIntent.value || currentDraftKey!==key || draftText.value!==requested)return;
  }
  const shouldInterrupt = Boolean(
    forceInterrupt || (isContinuingSession.value && isSessionBusy.value),
  );

  if(!draftText.value.trim() && !(isRetry && pendingSubmission.value)) return;
  if(parallelIntent.value){
    if (!teamEditor.value) { await loadTeamWorkbench(); await nextTick(); }
    if (!teamEditor.value || !parallelIntent.value) return;
    isSending.value=true;
    try {
      await teamEditor.value.create();
    } finally {isSending.value=false;}
    return;
  }
  const choice=isRetry && pendingSubmission.value ? pendingSubmission.value : selectedModel.value;
  if(!choice?.model || !connections.value.some(c=>c.id===choice.connectionId && c.available)) {
    openModelPicker();
    return;
  }
  const isGoalIntent = !planningOnly.value && draftIntent.value === 'goal';
  const goalCompletion = isGoalIntent ? draftGoalCompletion.value.trim() : '';
  const submission: SendMessageInput & ModelSelection =
    isRetry && pendingSubmission.value
      ? pendingSubmission.value
      : {
          text: draftText.value.trim(),
          requestId: createUuid(),
          connectionId: choice.connectionId,
          model: choice.model,
          approvalPolicy: effectiveApprovalPolicy.value,
          ...(shouldInterrupt ? { interrupt: true } : {}),
          ...(planningOnly.value ? {intent:'plan' as const} : draftIntent.value !== 'normal' ? { intent: draftIntent.value } : {}),
          ...(isGoalIntent && goalCompletion.length > 0 ? { completion: goalCompletion } : {}),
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
        approvalPolicy: effectiveApprovalPolicy.value,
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
      resetDraftIntent();
      void fetchSessionGoal(targetSession.id);
    }
    updateSessionStatusLocal(targetSession.id, 'running', Date.now());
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

let cancelReleaseTimer: ReturnType<typeof setTimeout> | null = null;

async function handleCancelSession(): Promise<void> {
  if (!activeSession.value || isCancelling.value) {
    return;
  }
  isCancelling.value = true;
  if (cancelReleaseTimer) {
    clearTimeout(cancelReleaseTimer);
    cancelReleaseTimer = null;
  }
  try {
    await shiftApi.cancelSession(activeSession.value.id);
    cancelReleaseTimer = setTimeout(() => {
      isCancelling.value = false;
      cancelReleaseTimer = null;
    }, 6000);
  } catch (err) {
    isCancelling.value = false;
    pushToast(err instanceof Error ? err.message : '取消任务失败', 'fail');
  }
}

async function handleApprovalDecision(
  approvalId: string,
  allow: boolean,
  options?: ApprovalPolicy | ResolveApprovalOptions,
): Promise<void> {
  if (!activeSession.value || submittingApprovals[approvalId]) {
    return;
  }
  const opts: ResolveApprovalOptions =
    typeof options === 'string' ? { rememberPolicy: options } : (options ?? {});
  const reasonText = !allow ? (opts.reason ?? denyReasonDrafts[approvalId] ?? '').trim() : '';
  const payload: ResolveApprovalOptions = {
    ...opts,
    ...(!allow && reasonText ? { reason: reasonText } : {}),
  };

  submittingApprovals[approvalId] = true;
  try {
    await shiftApi.resolveApproval(activeSession.value.id, approvalId, allow, payload);
    delete denyReasonOpen[approvalId];
    delete denyReasonDrafts[approvalId];
    const idx = timelineEntries.value.findIndex(
      (e) => e.type === 'approval' && e.approvalId === approvalId,
    );
    if (idx !== -1 && timelineEntries.value[idx].type === 'approval') {
      const prev = timelineEntries.value[idx] as Extract<TimelineEntry, { type: 'approval' }>;
      timelineEntries.value[idx] = {
        ...prev,
        decision: allow,
        resolvedAt: Date.now(),
        ...(payload.rememberRule ? { rememberedRule: payload.rememberRule } : {}),
        ...(reasonText ? { decisionReason: reasonText } : {}),
      };
    }
    if (allow && payload.rememberPolicy) {
      approvalPolicy.value = payload.rememberPolicy;
      viewStateSync.scheduleWrite('approval-policy', payload.rememberPolicy, 0);
      upsertSessionLocal({ ...activeSession.value, approvalPolicy: payload.rememberPolicy });
      pushToast(`已允许，并开启本会话「${getApprovalPolicyLabel(payload.rememberPolicy)}」`, 'done');
    } else if (allow && payload.rememberRule) {
      pushToast(`已允许，并记住规则：${formatRuleShortLabel(payload.rememberRule)}`, 'done');
    }
  } catch (err) {
    pushToast(err instanceof Error ? err.message : '提交审批结果失败', 'fail');
  } finally {
    submittingApprovals[approvalId] = false;
  }
}

async function loadSessionDiff(): Promise<void> {
  return readDiff();
}

async function handleSetReviewBase(refValue: string | null): Promise<void> {
  return readDiff(refValue?.trim() || null);
}

async function readDiff(newBase?: string | null): Promise<void> {
  const id = activeSession.value?.id;
  if (!id || settingReviewBase.value) return;
  const request = ++diffRequest;
  diffLoading.value = true;
  settingReviewBase.value = newBase !== undefined;
  manualReviewConfirmed.value = false;
  diffError.value = null;
  try {
    const d = newBase === undefined ? await shiftApi.getSessionDiff(id) : await shiftApi.setReviewBase(id, newBase);
    if (diffRequest !== request || activeSessionId.value !== id) return;
    diffData.value = d;
    reviewBaseInput.value = d.comparisonRef ?? '';
    if (selectedDiffFile.value && !d.files.some(f => f.path === selectedDiffFile.value)) selectedDiffFile.value = null;
    if (newBase !== undefined) pushToast(newBase ? `已将比较基线设为 ${newBase}` : '已恢复默认随当前 HEAD 比较', 'done');
  } catch (err) {
    if (diffRequest !== request) return;
    diffError.value = err instanceof Error ? err.message : '读取工作区变更失败';
  } finally {
    if (diffRequest === request) diffLoading.value = settingReviewBase.value = false;
  }
}

function openInspector(tab: InspectorTab): void {
  showMarket.value=false;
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

const canApplyDiff = computed(() => {
  const d = diffData.value;
  return activeSession.value?.mode === 'isolated' && !isExternalSession.value &&
    d?.application === 'unapplied' && !d.applyBlocked && !!d.baseline && d.files.length > 0;
});

async function handleApplyIsolatedDiff(): Promise<void> {
  const id = activeSession.value?.id;
  const d = diffData.value;
  if (!id || !d?.baseline || !canApplyDiff.value || isSessionBusy.value || applyingDiff.value ||
      diffLoading.value || diffError.value || (d.manualReview && !manualReviewConfirmed.value)) return;
  applyingDiff.value = true;
  try {
    const res = await shiftApi.applySessionDiff(id, d.baseline, {
      manualReview: !!d.manualReview && manualReviewConfirmed.value,
      reapply: !!d.canReapply,
    });
    if (activeSessionId.value === id) {
      if (res.applied) pushToast('改动已应用到原工作区并暂存', 'done');
      else pushToast('未能应用改动，请检查工作区是否有冲突', 'fail');
    }
  } catch (err) {
    if (activeSessionId.value === id) pushToast(err instanceof Error ? err.message : '应用补丁失败', 'fail');
  } finally {
    applyingDiff.value = false;
    if (activeSessionId.value === id) void loadSessionDiff();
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

function noticeLabel(notice:Pick<TeamNotice,'phase'|'directReason'>) {
  if (notice.directReason) return t('主模型已回答', 'Answered by main model');
  return {approval:'子任务等待审批',review:'分工等待确认',paused:'并行任务已暂停',completed:'并行任务已完成',failed:'并行任务需要处理',cancelled:'并行任务已停止'}[notice.phase];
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
const timelineView = computed(() => presentTimeline(timelineEntries.value, sortedTeams.value, resolvedTeamApprovals.value));
const reportedRuns = computed(() => timelineView.value.reported);
const arenaIds = computed(() => new Set(sortedTeams.value.filter(run => run.preset === 'arena' || run.preset === 'arena-fast' || run.preset === 'arena-adaptive').map(run => run.id)));
// A trip to the child diff must not collapse the comparison just opened.
const comparisonView = reactive(new Map<string,{seq:number;open:boolean}>());
function comparisonOpen(notice: TeamNotice, seq: number) {
  if (!arenaIds.value.has(notice.runId)) return undefined;
  const saved = comparisonView.get(notice.runId);
  return saved?.seq === seq ? saved.open : notice.phase === 'failed';
}
function rememberComparison(event: Event, id: string, seq: number) {
  if (event.currentTarget instanceof HTMLDetailsElement && event.currentTarget.isConnected)
    comparisonView.set(id, {seq,open:event.currentTarget.open});
}
function reportReview(notice: TeamNotice) {
  return currentReview(notice, liveReviews.get(notice.runId));
}
function reportSummary(notice: TeamNotice) {
  return reportDetail(notice, arenaIds.value.has(notice.runId), liveReviews.get(notice.runId), {
    checking:t('正在核对原工作区…','Checking the original workspace…'),
    unavailable:t('尚未确认原工作区的状态。','The current workspace state is unconfirmed.'),
  });
}
const checkLabels = computed(() => ({
  passed:t('通过', 'Passed'), failed:t('失败', 'Failed'),
  stale:t('旧版本', 'Earlier version'), unconfirmed:t('未核实', 'Unconfirmed'),
}));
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

function canDeleteSession(sess: Session): boolean {
  if (sess.status === 'running' || sess.status === 'awaiting_approval') {
    return false;
  }
  return !teams.value.some(
    (t) => t.parentSessionId === sess.id && (t.status === 'planning' || t.status === 'running'),
  );
}

function cancelDeleteSession(): void {
  confirmingDeleteSessionId.value = null;
  if (deleteConfirmTimer) {
    clearTimeout(deleteConfirmTimer);
    deleteConfirmTimer = null;
  }
}

function requestDeleteSession(sessionId: string): void {
  if (deletingSessionId.value) {
    return;
  }
  cancelDeleteSession();
  confirmingDeleteSessionId.value = sessionId;
  deleteConfirmTimer = setTimeout(() => {
    deleteConfirmTimer = null;
    if (confirmingDeleteSessionId.value === sessionId && deletingSessionId.value !== sessionId) {
      confirmingDeleteSessionId.value = null;
    }
  }, 5500);
}

async function confirmDeleteSession(sess: Session): Promise<void> {
  if (!canDeleteSession(sess) || deletingSessionId.value) {
    return;
  }
  deletingSessionId.value = sess.id;
  if (deleteConfirmTimer) {
    clearTimeout(deleteConfirmTimer);
    deleteConfirmTimer = null;
  }
  try {
    await shiftApi.deleteSession(sess.id);
    const wasViewingDeleted = activeSessionId.value === sess.id || ownerId.value === sess.id;
    confirmingDeleteSessionId.value = null;
    sessions.value = sessions.value.filter((item) => item.id !== sess.id);
    delete selections[`selection:${sess.id}`];
    delete readNotices[sess.id];
    chosenRuns.delete(sess.id);
    if (selectedActor.value?.sessionId === sess.id) {
      selectedActorNodeId.value = null;
    }
    if (wasViewingDeleted) {
      disconnectActiveStream();
      activeSessionId.value = null;
      if (currentDraftKey === `draft:${sess.id}`) {
        currentDraftKey = '';
        isHydratingDraft = true;
        draftText.value = '';
        isHydratingDraft = false;
      }
      startNewDraft();
    }
    void refreshStateAndActivityQuietly();
    pushToast(`已删除会话 ${sess.title || '未命名任务'}`, 'done');
  } catch (err) {
    confirmingDeleteSessionId.value = null;
    pushToast(err instanceof Error ? err.message : '删除会话失败', 'fail');
  } finally {
    deletingSessionId.value = null;
  }
}

function handleConnectionSaved(saved: Connection): void {
  const existingIdx = connections.value.findIndex((c) => c.id === saved.id);
  if (existingIdx !== -1) {
    connections.value[existingIdx] = saved;
  } else {
    connections.value.push(saved);
  }
  if (saved.available) {
    void loadCatalog(saved.id, true);
    if (existingIdx === -1 && !isExternalSession.value) handleSelectConnectionFromModal(saved.id);
  }
  void refreshStateAndActivityQuietly();
}

function handleConnectionDeleted(deletedId: string): void {
  connections.value = connections.value.filter((c) => c.id !== deletedId);
  delete catalogs[deletedId];
  if (defaultModel.value?.connectionId === deletedId) {
    defaultModel.value = null;
  }
  for (const key of Object.keys(selections)) {
    if (selections[key]?.connectionId === deletedId) {
      selections[key] = null;
    }
  }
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
  if (!e.isComposing && slashMenuItems.value.length > 0) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      slashSelectedIndex.value = (slashSelectedIndex.value + 1) % slashMenuItems.value.length;
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      slashSelectedIndex.value =
        (slashSelectedIndex.value - 1 + slashMenuItems.value.length) % slashMenuItems.value.length;
      return;
    }
    if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
      const chosen = slashMenuItems.value[slashSelectedIndex.value] ?? slashMenuItems.value[0];
      if (chosen) {
        e.preventDefault();
        runSlashCommand(chosen.name);
        return;
      }
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      draftText.value = '';
      return;
    }
  }
  if (!e.isComposing && e.key==='Tab' && /^\s*\/swarm\s*$/i.test(draftText.value)) {
    e.preventDefault();draftText.value='';void startParallelFromComposer();return;
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    const shouldInterrupt = Boolean(isContinuingSession.value && isSessionBusy.value);
    void submitMessage(false, shouldInterrupt);
  }
}

function clearGoalValidationError(): void {
  if (sendError.value && !pendingSubmission.value) {
    sendError.value = null;
  }
}

function handleGoalParamKeydown(e: KeyboardEvent): void {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    if (draftText.value.trim()) {
      const shouldInterrupt = Boolean(isContinuingSession.value && isSessionBusy.value);
      void submitMessage(false, shouldInterrupt);
    } else {
      composerTextareaRef.value?.focus();
    }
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
  } else if (closed === 'approval') {
    approvalTriggerRef.value?.focus();
  }
}

function handleGlobalKeydown(e: KeyboardEvent): void {
  if (showMarket.value) { if(e.key==='Escape'){ e.preventDefault(); closeMarket(); } return; }

  const mod = e.ctrlKey || e.metaKey;

  if (e.key === 'Escape') {
    if (confirmingDeleteSessionId.value) {
      e.preventDefault();
      cancelDeleteSession();
      return;
    }
    if (isCompactDrawerOpen.value && !showConnectionsModal.value && !previewTarget.value) {
      e.preventDefault();
      closeCompactSidebar(true);
      return;
    }
    if (activePopup.value) {
      e.preventDefault();
      closeActivePopupAndRestoreFocus();
      return;
    }
    if (previewTarget.value) {
      e.preventDefault();
      previewTarget.value = null;
      return;
    }
    if (showConnectionsModal.value) {
      e.preventDefault();
      showConnectionsModal.value = false;
      return;
    }
    if (selectedActorNodeId.value && stageMode.value === 'team') {
      e.preventDefault();
      selectedActorNodeId.value = null;
      return;
    }
    if (inspectorOpen.value) {
      e.preventDefault();
      inspectorOpen.value = false;
      return;
    }
    if (showTeamPane.value) {
      e.preventDefault();
      stageMode.value = 'conversation';
      return;
    }
    if (isContinuingSession.value && isSessionBusy.value && !isExternalSession.value && !isCancelling.value) {
      e.preventDefault();
      void handleCancelSession();
      pushToast('已发送中断请求（Esc）', 'neutral');
      return;
    }
    return;
  }

  if (isCompactDrawerOpen.value && !showConnectionsModal.value && !previewTarget.value) {
    if (e.key === 'Tab' && !mod && !e.altKey) {
      trapCompactSidebarFocus(e);
      return;
    }
    if (mod && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      closeCompactSidebar(true);
    }
    return;
  }

  if (mod && e.key === ',') {
    e.preventDefault();
    if (showConnectionsModal.value) {
      showConnectionsModal.value = false;
    } else {
      activePopup.value = null;
      showConnectionsModal.value = true;
    }
    return;
  }

  // Guard all remaining workbench shortcuts while a modal or preview overlay is active
  if (showConnectionsModal.value || previewTarget.value) {
    return;
  }

  if (e.shiftKey && e.key === 'Tab' && !mod && !e.altKey && !e.isComposing) {
    const target = e.target as HTMLElement | null;
    const isOtherInput =
      !!target &&
      target !== composerTextareaRef.value &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
    if (!isOtherInput && !activePopup.value && !isExternalSession.value) {
      e.preventDefault();
      toggleExecutionMode();
      return;
    }
  }

  if (mod && e.key === '/') {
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

  if (mod && e.shiftKey && e.key.toLowerCase() === 'a') {
    const target = e.target as HTMLElement | null;
    const isOtherEditable =
      !!target &&
      target !== composerTextareaRef.value &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
    if (!isOtherEditable && !isExternalSession.value) {
      e.preventDefault();
      togglePopup('approval');
    }
    return;
  }

  if (mod && e.key.toLowerCase() === 'n') {
    e.preventDefault();
    startNewDraft();
  } else if (mod && e.key.toLowerCase() === 'b') {
    e.preventDefault();
    toggleSidebar();
  } else if (mod && e.shiftKey && e.key.toLowerCase() === 'm') {
    e.preventDefault();
    if (showTeamPane.value) stageMode.value = 'conversation';
    else if (parallelIntent.value) configureParallel();
    else enterParallel();
  }
}

function handleFocus(): void {
  void markReportsRead();
  if (activeSession.value?.mode === 'isolated' && inspectorOpen.value && inspectorTab.value === 'diff' &&
      !diffLoading.value && !applyingDiff.value) void loadSessionDiff();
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
  window.addEventListener('focus', handleFocus);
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

watch([showMarket, showConnectionsModal, previewTarget], ([market, settings, preview]) => {
  if ((market || settings || preview) && compactSidebarOpen.value) {
    closeCompactSidebar(false);
  }
});

onMounted(() => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
  compactMediaQuery = window.matchMedia(COMPACT_MEDIA_QUERY);
  isCompactViewport.value = compactMediaQuery.matches;
  if (typeof compactMediaQuery.addEventListener === 'function') {
    compactMediaQuery.addEventListener('change', handleCompactMediaChange);
  } else if (typeof compactMediaQuery.addListener === 'function') {
    compactMediaQuery.addListener(handleCompactMediaChange);
  }
});

onBeforeUnmount(() => {
  if (compactMediaQuery) {
    if (typeof compactMediaQuery.removeEventListener === 'function') {
      compactMediaQuery.removeEventListener('change', handleCompactMediaChange);
    } else if (typeof compactMediaQuery.removeListener === 'function') {
      compactMediaQuery.removeListener(handleCompactMediaChange);
    }
    compactMediaQuery = null;
  }
  syncMainColumnInert(false);
  previousFocusEl = null;
  flushAllPersistedStateNow();
  disconnectActiveStream();
  overviewStream?.dispose();
  if (overviewTimer) clearTimeout(overviewTimer);
  if (deleteConfirmTimer) {
    clearTimeout(deleteConfirmTimer);
    deleteConfirmTimer = null;
  }
  unsubscribeConnections?.();
  if (unsubscribeActivateSession) {
    unsubscribeActivateSession();
    unsubscribeActivateSession = null;
  }
  window.removeEventListener('keydown', handleGlobalKeydown);
  window.removeEventListener('blur', flushAllPersistedStateNow);
  window.removeEventListener('focus',handleFocus);
  window.removeEventListener('pagehide', flushAllPersistedStateNow);
  document.removeEventListener('visibilitychange', handleVisibilityChange);
});
</script>

<template>
  <div class="workbench-shell" :data-sidebar-collapsed="isCompactViewport ? !compactSidebarOpen : sidebarCollapsed">
    <!-- ── Left Navigation & Sessions Rail ────────────────────────────── -->
    <div
      v-if="isCompactDrawerOpen"
      class="sidebar-scrim"
      aria-hidden="true"
      @click="closeCompactSidebar(true)"
    />
    <aside
      v-if="isSidebarVisible"
      ref="sidebarRef"
      class="sidebar-rail"
      :class="{ 'sidebar-rail--compact-open': isCompactDrawerOpen }"
      :aria-label="t('工作台导航与历史会话', 'Workspace navigation and history')"
      :role="isCompactDrawerOpen ? 'dialog' : undefined"
      :aria-modal="isCompactDrawerOpen ? 'true' : undefined"
      :tabindex="isCompactDrawerOpen ? -1 : undefined"
    >
      <div class="sidebar-top drag-region">
        <div class="brand-lockup no-drag">
          <img class="brand-mark" :src="shiftMark" width="26" height="26" alt="" />
          <span class="brand-name">Shift</span>
        </div>

        <button
          ref="sidebarCloseBtnRef"
          type="button"
          class="icon-btn interactive no-drag"
          :title="t('收起侧栏 (Ctrl+B)', 'Collapse sidebar (Ctrl+B)')"
          :aria-label="t('收起侧栏', 'Collapse sidebar')"
          :aria-expanded="isSidebarVisible"
          @click="closeSidebar"
        >
          <PanelLeftClose :size="18" aria-hidden="true" />
        </button>
      </div>

      <div class="sidebar-new-wrap">
        <button
          type="button"
          class="new-session-btn interactive"
          :class="{ 'new-session-btn--current': activeSessionId === null }"
          @click="closeCompactSidebar(true); startNewDraft()"
        >
          <Plus :size="18" aria-hidden="true" />
          <span>{{ t('新建会话', 'New Session') }}</span>
          <kbd class="kbd-hint">Ctrl+N</kbd>
        </button>
      </div>

      <!-- Persisted Individual Sessions List in Conversation Mode -->
      <div class="sessions-scroll" role="list" :aria-label="t('会话列表', 'Sessions')">
        <div v-if="initialLoading" class="sidebar-skeleton-list" aria-busy="true">
          <div class="skeleton-row"></div>
          <div class="skeleton-row"></div>
          <div class="skeleton-row"></div>
        </div>

        <div v-else-if="individualSessions.length === 0" class="sidebar-empty">
          {{ t('暂无会话', 'No sessions yet') }}
        </div>

        <div
          v-for="sess in individualSessions"
          :key="sess.id"
          role="listitem"
          class="session-item"
          :class="{
            'session-item--active': ownerId === sess.id,
            'session-item--deletable': canDeleteSession(sess),
            'session-item--confirming': confirmingDeleteSessionId === sess.id,
          }"
        >
          <button
            type="button"
            class="session-row interactive"
            :class="{
              'session-row--active': ownerId === sess.id,
            }"
            @click="closeCompactSidebar(true); selectSession(sess.id)"
          >
            <span
              class="session-dot"
              :data-tone="sessionIndicator(sess).tone"
              :class="{
                'vital-dot--live': sess.status === 'running' || busyParents.has(sess.id),
              }"
              :title="sessionIndicator(sess).label"
            ></span>
            <span class="session-row-body">
              <span class="session-row-title">{{ sess.title || '未命名任务' }}</span>
              <span class="session-row-meta">
                <span v-if="sidebarReports.get(sess.id)?.unreadPhase" class="session-unread">{{ noticeLabel({ phase:sidebarReports.get(sess.id)!.unreadPhase!, directReason:sidebarReports.get(sess.id)?.directReason }) }} · 未读</span>
                <span v-else-if="sess.connectionId === 'external'" class="meta-tag">导入记录</span>
                <span v-else-if="sess.workspacePath" class="meta-folder">
                  {{ getPathBasename(sess.workspacePath) }}
                </span>
                <span v-if="sess.mode !== 'ask'" class="meta-tag">{{ getModeMeta(sess.mode).shortLabel }}</span>
                <span class="meta-time">{{ formatRelativeTime(sess.updatedAt) }}</span>
              </span>
            </span>
          </button>

          <template v-if="canDeleteSession(sess)">
            <div
              v-if="confirmingDeleteSessionId === sess.id"
              class="session-confirm-strip"
              role="group"
              :aria-label="`确认删除 ${sess.title || '未命名任务'}`"
            >
              <button
                type="button"
                class="session-confirm-btn session-confirm-btn--danger interactive"
                :disabled="deletingSessionId === sess.id"
                @click.stop="confirmDeleteSession(sess)"
              >
                {{ deletingSessionId === sess.id ? '删除中' : '确认删除' }}
              </button>
              <button
                type="button"
                class="session-confirm-btn interactive"
                :disabled="deletingSessionId === sess.id"
                :aria-label="t('取消删除', 'Cancel deletion')"
                @click.stop="cancelDeleteSession"
              >
                <X :size="12" aria-hidden="true" />
              </button>
            </div>
            <button
              v-else
              type="button"
              class="session-delete-trigger interactive"
              :disabled="deletingSessionId !== null"
              :title="t('删除会话', 'Delete session')"
              :aria-label="`删除会话 ${sess.title || '未命名任务'}`"
              @click.stop="requestDeleteSession(sess.id)"
            >
              <Trash2 :size="13" aria-hidden="true" />
            </button>
          </template>
        </div>
      </div>

      <!-- Sidebar Footer Actions -->
      <div class="sidebar-footer">
        <button type="button" class="footer-action interactive" :title="t('技能市场', 'Skill Market')" :aria-label="t('技能市场', 'Skill Market')" @click="closeCompactSidebar(false); openMarket()">
          <Store :size="18" aria-hidden="true" /><span>{{ t('技能市场', 'Skills') }}</span>
        </button>
        <button
          type="button"
          class="footer-action interactive"
          :title="t('设置', 'Settings')"
          @click="closeCompactSidebar(false); settingsPage='execution'; showConnectionsModal = true"
        >
          <Settings :size="18" aria-hidden="true" />
          <span>{{ t('设置', 'Settings') }}</span>
        </button>

        <button
          type="button"
          class="footer-action interactive"
          :title="t('导入本地 Codex / Claude JSONL 会话记录', 'Import local Codex / Claude JSONL transcript')"
          @click="closeCompactSidebar(false); handleImportTranscript()"
        >
          <FileInput :size="18" aria-hidden="true" />
          <span>{{ t('导入', 'Import') }}</span>
        </button>

        <button
          type="button"
          class="icon-btn interactive"
          :title="theme === 'dark' ? t('切换为浅色外观', 'Switch to light theme') : t('切换为深色外观', 'Switch to dark theme')"
          :aria-label="theme === 'dark' ? t('切换为浅色外观', 'Switch to light theme') : t('切换为深色外观', 'Switch to dark theme')"
          @click="toggleTheme"
        >
          <Sun v-if="theme === 'dark'" :size="18" aria-hidden="true" />
          <Moon v-else :size="18" aria-hidden="true" />
        </button>
      </div>
    </aside>

    <!-- ── Main Workspace Column ──────────────────────────────────────── -->
    <div ref="mainColumnRef" class="main-column">
      <!-- Top Window Header (aligned with Windows caption overlay clearance) -->
      <header
        class="topbar drag-region"
        :class="{ 'topbar--minimal': isCenteredComposer }"
      >
        <div class="topbar-left no-drag">
          <button
            v-if="!isSidebarVisible"
            ref="sidebarToggleBtnRef"
            type="button"
            class="icon-btn interactive"
            :title="t('展开侧栏 (Ctrl+B)', 'Expand sidebar (Ctrl+B)')"
            :aria-label="t('展开侧栏', 'Expand sidebar')"
            :aria-expanded="isSidebarVisible"
            @click="openSidebar"
          >
            <PanelLeftOpen :size="18" aria-hidden="true" />
          </button>

          <template v-if="activeSession">
            <button
              v-if="activeSession.teamId"
              type="button"
              class="btn btn-ghost interactive topbar-team-back"
              :title="t('返回上一级', 'Back')"
              :aria-label="childOrigin && !childOrigin.fromTeam ? t('返回主对话', 'Back to Chat') : t('返回像素办公室', 'Back to Studio')"
              @click="returnFromChild"
            >
              <ArrowLeft :size="15" aria-hidden="true" />
              <span>{{ childOrigin && !childOrigin.fromTeam ? t('返回主对话', 'Back to Chat') : t('返回像素办公室', 'Back to Studio') }}</span>
            </button>

            <AgentPortrait v-if="activeMember && activeSession.teamId" :slot="activeMember.slot" :employee-id="activeMember.employeeId" :size="32" :state="pendingApprovals.length ? 'waiting' : activeSession.status === 'running' ? 'working' : 'settled'" />
            <h1 class="topbar-title">
              {{ activeSession.title || '未命名任务' }}
            </h1>

            <span
              v-if="sessionIndicator(activeSession).label"
              class="status-pill"
              :data-tone="sessionIndicator(activeSession).tone"
            >
              <span
                v-if="activeSession.status === 'running' || busyParents.has(activeSession.id)"
                class="vital-dot vital-dot--live"
              ></span>
              {{ sessionIndicator(activeSession).label }}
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
                :aria-label="`在资源管理器中查看: ${effectiveWorkspacePath}`"
                @click="revealWorkspaceInExplorer(effectiveWorkspacePath)"
              >
                <FolderOpen :size="17" aria-hidden="true" />
                <span>{{ getPathBasename(effectiveWorkspacePath) }}</span>
              </button>
              <button
                type="button"
                class="workspace-chip-switch interactive"
                :title="t('更换目录', 'Change folder')"
                :aria-label="t('更换目录', 'Change folder')"
                @click="handlePickOrAttachWorkspace"
              >
                {{ t('更换', 'Switch') }}
              </button>
            </div>
            <button
              v-else
              type="button"
              class="btn btn-ghost interactive"
              :title="t('选择目录', 'Select folder')"
              :aria-label="t('选择目录', 'Select folder')"
              @click="handlePickOrAttachWorkspace"
            >
              <FolderOpen :size="18" aria-hidden="true" />
              <span>{{ t('选择目录', 'Folder') }}</span>
            </button>

            <!-- Plan & Usage Inspector Button -->
            <button
              v-if="planSummary || sessionUsage.updatedAt || activeGoal || latestRouteEntry"
              type="button"
              class="btn btn-ghost interactive"
              :class="{ 'topbar-toggle--active': inspectorOpen && inspectorTab === 'plan' }"
              :title="t('进度', 'Plan') + (planSummary ? ' ' + planSummary.completed + '/' + planSummary.total : '')"
              :aria-label="t('进度', 'Plan') + (planSummary ? ' ' + planSummary.completed + '/' + planSummary.total : '')"
              @click="openInspector('plan')"
            >
              <ListChecks :size="18" aria-hidden="true" />
              <span>
                {{ t('进度', 'Plan') }}{{ planSummary ? ` ${planSummary.completed}/${planSummary.total}` : '' }}
              </span>
            </button>

            <!-- Diff / Git Inspector Button -->
            <button
              v-if="activeSession.workspacePath"
              type="button"
              class="btn btn-ghost interactive"
              :class="{ 'topbar-toggle--active': inspectorOpen && inspectorTab === 'diff' }"
              :title="t('变更', 'Diff') + (diffData?.files?.length ? ' · ' + diffData.files.length : '')"
              :aria-label="t('变更', 'Diff') + (diffData?.files?.length ? ' · ' + diffData.files.length : '')"
              @click="openInspector('diff')"
            >
              <FileDiff :size="18" aria-hidden="true" />
              <span>{{ t('变更', 'Diff') }}{{ diffData?.files?.length ? ` · ${diffData.files.length}` : '' }}</span>
            </button>
          </template>

          <button
            type="button"
            class="locale-toggle-btn interactive"
            :title="t('切换为英文界面', 'Switch UI to Chinese')"
            :aria-label="t('切换界面语言', 'Switch UI language')"
            @click="handleToggleLocale"
          >
            <Globe :size="14" aria-hidden="true" />
            <span class="mono">{{ locale === 'en' ? '中文' : 'EN' }}</span>
          </button>

          <button v-if="hasParallelWork && !parallelIntent" type="button" class="icon-btn interactive" aria-controls="swarm-pane" :title="visibleTeamPane ? t('收起像素办公室', 'Close Pixel Office') : t('打开像素办公室', 'Open Pixel Office')" :aria-label="t('像素办公室', 'Pixel Office')" :aria-expanded="visibleTeamPane" @click="visibleTeamPane ? stageMode='conversation' : enterParallel()">
            <component :is="visibleTeamPane ? PanelRightClose : PanelRightOpen" :size="18" aria-hidden="true" />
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
            <button
              v-if="!initialLoading && !connections.some((c) => c.available)"
              type="button"
              class="empty-hero-cta"
              @click="settingsPage = 'connections'; showConnectionsModal = true"
            >
              <span>{{ t('尚未连接模型', 'No model connected') }}</span>
              <span class="empty-hero-cta-action">{{ t('去连接 →', 'Connect →') }}</span>
            </button>

          </div>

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
                <template v-for="entry in timelineView.visible" :key="entry.key">
                  <!-- User Message -->
                  <template v-if="entry.type === 'user'">
                    <article class="msg-user">
                      <details v-if="activeSession.teamId && firstUserEntry===entry.key" class="delegation-context">
                        <summary>{{ activeSession.title || t('分配的任务','Assigned task') }}</summary>
                        <div class="msg-user-bubble">{{entry.text}}</div>
                      </details>
                      <div v-else class="msg-user-bubble">{{ entry.text }}</div>
                    </article>
                    <TeamThread v-if="entry.teamRunId" :parent-session-id="ownerId" @delivery="recordReview" :id="entry.teamRunId" :reported="reportedRuns.has(entry.teamRunId)" :revision="(teamRevisions[entry.teamRunId] || 0) + teamReconnect"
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
                            <div class="md-code-actions">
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

                  <section v-else-if="entry.type==='team-notice' && !entry.notice.directReason" class="team-report" aria-label="并行工作汇报">
                    <header><b>{{ noticeLabel(entry.notice) }}</b><small v-if="entry.notice.total">{{ entry.notice.done }}/{{ entry.notice.total }} 项已交付</small>
                      <button v-if="entry.notice.childSessionId" type="button" class="notice-jump" @click="visitChild(entry.notice.childSessionId,entry.notice.runId)">{{ entry.notice.phase==='approval' ? '查看并审批' : '查看子会话' }} <ArrowUpRight :size="13"/></button>
                      <button v-if="entry.notice.phase==='review'||entry.notice.phase==='paused'||entry.notice.phase==='failed'" class="notice-jump" type="button" @click="openTeamGoalFromSidebar(entry.notice.runId)">查看分工</button>
                      <button v-if="entry.notice.phase==='completed' && reportReview(entry.notice)?.deliverySessionId" type="button" class="notice-jump"
                        @click="openTeamChanges(reportReview(entry.notice)?.deliverySessionId,entry.notice.runId)"><FileDiff :size="14"/>查看选中改动</button>
                    </header>
                    <p v-if="reportSummary(entry.notice)">{{ reportSummary(entry.notice) }}</p>
                    <component v-if="entry.notice.deliveries?.length" :is="arenaIds.has(entry.notice.runId) ? 'details' : 'div'" class="team-outputs"
                      :open="comparisonOpen(entry.notice,entry.seq)" @toggle.self="rememberComparison($event,entry.notice.runId,entry.seq)">
                      <summary v-if="arenaIds.has(entry.notice.runId)">{{ t('比较候选','Compare candidates') }} · {{ entry.notice.deliveries.length }}</summary>
                      <p v-if="recordedChecks(entry.notice,reportReview(entry.notice))?.length" class="command-key">{{ t('终审记录中，相同编号代表相同测试命令。','At review time, matching labels identify the same test command.') }}</p>
                      <div v-for="out in deliveryRows(entry.notice,reportReview(entry.notice))" :key="out.sessionId" class="team-report-result">
                        <div class="candidate-line">
                          <button class="notice-jump" type="button" @click="visitChild(out.sessionId,entry.notice.runId)">{{out.title}} <ArrowUpRight :size="13"/></button>
                          <template v-if="out.checks">
                            <small v-if="!out.checks.length">{{ t('没有测试记录','No test results') }}</small>
                            <small v-for="[label,state] in out.checks" :key="label" class="candidate-check" :data-result="state">{{ label }} {{ checkLabels[state] }}</small>
                            <button class="notice-jump" type="button" :aria-label="out.title + ' · ' + t('查看差异','View diff')" @click="openTeamChanges(out.sessionId,entry.notice.runId)"><FileDiff :size="14" />{{ t('查看差异','View diff') }}</button>
                          </template>
                        </div>
                        <p><span class="candidate-source">{{ t('模型自述','Model report') }} · </span>{{out.text}}</p>
                      </div>
                    </component>
                    <div v-if="entry.notice.files?.length" class="team-report-files">
                      <template v-for="f in deliveryFiles(entry.notice,reportReview(entry.notice),t('候选','Candidate'))" :key="f.sessionId+':'+f.seq">
                        <InlineArtifact v-if="isVisualFile(f.path)" :target="f" @expand="openDelivery" />
                        <button v-else type="button" class="notice-jump" @click="openDelivery(f)"><FileInput :size="14" /> {{f.displayName}}</button>
                      </template>
                    </div>
                  </section>

                  <!-- Tool Execution Row -->
                  <TeamThread v-else-if="entry.type==='tool' && entry.name==='delegate_tasks' && entry.teamRunId"
                    :id="entry.teamRunId" :parent-session-id="ownerId" :reported="reportedRuns.has(entry.teamRunId)"
                    :revision="(teamRevisions[entry.teamRunId] || 0) + teamReconnect" @open="openTeamGoalFromSidebar"
                    @session="id=>visitChild(id,entry.teamRunId)" @delivery="recordReview" @preview="openDelivery" />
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
                        <span class="tool-name" :title="entry.name">{{ formatToolDisplayName(entry.name) }}</span>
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
                    :data-risk="(entry.risk || formatApprovalPreview(entry.detail).risk) === 'dangerous' ? 'dangerous' : 'normal'"
                  >
                    <div class="approval-head">
                      <span
                        class="status-pill"
                        :data-tone="
                          entry.decision === null
                            ? (entry.risk || formatApprovalPreview(entry.detail).risk) === 'dangerous'
                              ? 'fail'
                              : 'wait'
                            : entry.decision
                              ? 'done'
                              : 'neutral'
                        "
                      >
                        {{
                          entry.decision === null
                            ? (entry.risk || formatApprovalPreview(entry.detail).risk) === 'dangerous'
                              ? '高危确认'
                              : '需要审批'
                            : entry.decision
                              ? '已允许'
                              : '已拒绝'
                        }}
                      </span>
                      <span class="approval-name mono">{{ entry.name }}</span>
                      <span class="approval-time">{{ formatClockTime(entry.at) }}</span>
                    </div>
                    <div
                      v-if="(entry.risk || formatApprovalPreview(entry.detail).risk) === 'dangerous'"
                      class="approval-risk-banner"
                      role="alert"
                    >
                      <ShieldAlert :size="14" aria-hidden="true" />
                      <span>高危护栏拦截：{{ entry.riskReason || formatApprovalPreview(entry.detail).riskReason || '该操作可能造成不可逆修改或越权访问，必须手动确认。' }}</span>
                    </div>
                    <div v-if="formatApprovalPreview(entry.detail).title" class="approval-preview-title mono">
                      {{ formatApprovalPreview(entry.detail).title }}
                    </div>
                    <pre v-if="formatApprovalPreview(entry.detail).body" class="approval-detail">{{ formatApprovalPreview(entry.detail).body }}</pre>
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
                        允许本次
                      </button>
                      <button
                        v-if="(entry.risk || formatApprovalPreview(entry.detail).risk) !== 'dangerous' && (entry.suggestedRule || formatApprovalPreview(entry.detail).suggestedRule)"
                        type="button"
                        class="btn btn-secondary interactive"
                        :title="`持久化保存规则：${entry.suggestedRule || formatApprovalPreview(entry.detail).suggestedRule}`"
                        :disabled="submittingApprovals[entry.approvalId]"
                        @click="handleApprovalDecision(entry.approvalId, true, { rememberRule: (entry.suggestedRule || formatApprovalPreview(entry.detail).suggestedRule)!, rememberScope: effectiveWorkspacePath ? 'workspace' : 'global' })"
                      >
                        始终允许 {{ formatRuleShortLabel((entry.suggestedRule || formatApprovalPreview(entry.detail).suggestedRule)!) }}
                      </button>
                      <button
                        v-else-if="(entry.risk || formatApprovalPreview(entry.detail).risk) !== 'dangerous' && effectiveApprovalPolicy === 'ask' && /write|edit|file/i.test(entry.name)"
                        type="button"
                        class="btn btn-secondary interactive"
                        :disabled="submittingApprovals[entry.approvalId]"
                        @click="handleApprovalDecision(entry.approvalId, true, 'auto-edit')"
                      >
                        本会话自动编辑
                      </button>
                      <button
                        type="button"
                        class="btn btn-danger interactive"
                        :disabled="submittingApprovals[entry.approvalId]"
                        @click="handleApprovalDecision(entry.approvalId, false)"
                      >
                        拒绝
                      </button>
                      <button
                        type="button"
                        class="btn btn-ghost interactive approval-feedback-toggle"
                        :disabled="submittingApprovals[entry.approvalId]"
                        @click="denyReasonOpen[entry.approvalId] = !denyReasonOpen[entry.approvalId]"
                      >
                        {{ denyReasonOpen[entry.approvalId] ? '收起说明' : '拒绝并说明' }}
                      </button>
                    </div>
                    <form
                      v-if="entry.decision === null && !isExternalSession && denyReasonOpen[entry.approvalId]"
                      class="approval-deny-row"
                      @submit.prevent="handleApprovalDecision(entry.approvalId, false)"
                    >
                      <input
                        v-model="denyReasonDrafts[entry.approvalId]"
                        type="text"
                        class="approval-deny-input"
                        placeholder="告诉模型拒绝原因或改用方案（如：请使用 node --test，不要安装新依赖）"
                        autocomplete="off"
                      />
                      <button
                        type="submit"
                        class="btn btn-danger interactive"
                        :disabled="submittingApprovals[entry.approvalId]"
                      >
                        发送拒绝
                      </button>
                    </form>
                    <div
                      v-if="entry.decision !== null && (entry.rememberedRule || entry.decisionReason)"
                      class="approval-meta-note"
                    >
                      <span v-if="entry.rememberedRule" class="mono">已记住规则：{{ entry.rememberedRule }}</span>
                      <span v-if="entry.decisionReason">说明：{{ entry.decisionReason }}</span>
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
        <footer key="persistent-composer-dock" class="composer-dock" :aria-label="t('输入区', 'Composer')">
          <div class="composer-frame">
            <div v-if="isCenteredComposer || parallelIntent" class="composer-mode-row">
              <fieldset v-if="isCenteredComposer" class="composer-modes" :aria-label="t('工作模式', 'Work mode')" :disabled="isSending" :data-parallel="parallelIntent">
                <label><input type="radio" name="work-mode" :checked="!parallelIntent" @change="cancelParallel(false)" /><MessageSquare :size="15" aria-hidden="true" />{{ t('对话', 'Chat') }}</label>
                <label><input type="radio" name="work-mode" :checked="parallelIntent" @change="startParallelFromComposer(false)" /><Network :size="15" aria-hidden="true" />{{ t('并行', 'Parallel') }}</label>
              </fieldset>
              <span v-else class="parallel-token"><Network :size="14" />{{ t('并行', 'Parallel') }}<button type="button" :aria-label="t('取消并行任务草稿', 'Cancel parallel draft')" :disabled="isSending" @click="cancelParallel()"><X :size="12" /></button></span>
              <Transition name="mode-action"><button v-if="parallelIntent" type="button" class="mode-config" aria-controls="swarm-pane" :aria-expanded="visibleTeamPane" @click="visibleTeamPane ? stageMode='conversation' : configureParallel()"><SlidersHorizontal :size="14" />{{ t('配置分工', 'Team Setup') }}<span v-if="teamEditor?.workerLabel" class="worker-choice" :title="teamEditor.workerLabel">· {{teamEditor.workerLabel}}</span><span v-if="teamEditor?.usesPreferred && preferredEmployees.length"> · {{preferredEmployees.length}} {{ t('个常用代理', 'hired') }}</span></button></Transition>
            </div>
            <div v-if="!isExternalSession && (effectiveWorkspacePath || selectedSkillId || (!parallelIntent && draftIntent !== 'normal') || effectiveMode === 'isolated' || planningOnly)"
              class="composer-context-bar" :aria-label="t('当前任务选项', 'Current task options')">
              <button v-if="effectiveMode==='plan'" type="button" class="context-trigger interactive" @click="continueInRunMode">{{ t('在新会话中执行','Run in a new chat') }}</button>
              <button v-else-if="executionMode==='plan'" type="button" class="context-trigger interactive" :title="t('点击切回执行模式（Shift+Tab）', 'Return to run mode (Shift+Tab)')" @click="toggleExecutionMode()">
                {{ t('只读规划', 'Plan') }} <X :size="13" :aria-label="t('退出只读规划', 'Exit read-only plan')" />
              </button>
              <button v-if="!parallelIntent && draftIntent !== 'normal'" type="button" class="context-trigger interactive" @click="resetDraftIntent()">
                {{ getIntentMeta(draftIntent).label }} <X :size="13" :aria-label="t('移除', 'Remove')" />
              </button>
              <button v-if="effectiveWorkspacePath" type="button" class="context-trigger interactive" :title="`更换目录：${effectiveWorkspacePath}`"
                @click="handlePickOrAttachWorkspace()">
                <FolderOpen :size="15" />{{ getPathBasename(effectiveWorkspacePath) }}
                <span v-if="!isContinuingSession" class="context-chip-x" role="button" tabindex="0" :title="t('取消关联目录', 'Detach folder')" :aria-label="t('取消关联目录', 'Detach folder')" @click.stop="clearDraftWorkspace()" @keydown.enter.stop.prevent="clearDraftWorkspace()">
                  <X :size="12" aria-hidden="true" />
                </span>
              </button>
              <button v-if="effectiveMode === 'isolated'" type="button" class="context-trigger interactive" :disabled="isContinuingSession" :title="isContinuingSession ? '已开始的会话无法更改隔离工作树模式' : '点击关闭隔离工作树'" @click="draftMode='ask'">
                {{ getModeMeta(effectiveMode).label }} <X v-if="!isContinuingSession" :size="13" :aria-label="t('移除', 'Remove')" />
              </button>
              <button v-if="selectedSkillId" type="button" class="context-trigger interactive" :disabled="isContinuingSession && !parallelIntent"
                :title="isContinuingSession && !parallelIntent ? t('新会话或下一次并行可更换技能','Start a new chat or parallel task to change the skill') : t('移除本次技能','Remove skill from this task')" @click="clearDraftSkill">
                {{ effectiveSkill?.name || t('技能不可用','Skill unavailable') }}<span v-if="parallelSkillLabel"> · {{ parallelSkillLabel }}</span>
                <X v-if="!isContinuingSession || parallelIntent" :size="13" :aria-label="t('移除技能','Remove skill')" />
              </button>
            </div>

            <!-- Isolated Worktree Pending Changes Banner -->
            <div
              v-if="canApplyDiff && diffData && !isSessionBusy && !diffLoading && !diffError && !(inspectorOpen && inspectorTab === 'diff')"
              class="isolated-diff-banner"
              role="status"
            >
              <div class="isolated-diff-banner-info">
                <FileDiff :size="15" aria-hidden="true" />
                <span>隔离工作树有 <b>{{ diffData.files.length }}</b> 个文件待审阅</span>
              </div>
              <div class="isolated-diff-banner-actions">
                <button type="button" class="btn btn-ghost interactive" @click="openInspector('diff')">
                  查看差异
                </button>
              </div>
            </div>

            <!-- Docked Pending Approval Strip -->
            <div
              v-if="pendingApprovals.length > 0 && !isExternalSession"
              class="docked-approval-strip"
              :data-risk="(pendingApprovals[0].risk || formatApprovalPreview(pendingApprovals[0].detail).risk) === 'dangerous' ? 'dangerous' : 'normal'"
            >
              <div class="docked-approval-info">
                <span
                  class="status-pill"
                  :data-tone="(pendingApprovals[0].risk || formatApprovalPreview(pendingApprovals[0].detail).risk) === 'dangerous' ? 'fail' : 'wait'"
                >
                  {{
                    (pendingApprovals[0].risk || formatApprovalPreview(pendingApprovals[0].detail).risk) === 'dangerous'
                      ? `高危确认 (${pendingApprovals.length})`
                      : `待审批 (${pendingApprovals.length})`
                  }}
                </span>
                <span class="mono docked-approval-cmd">
                  {{ formatToolDisplayName(pendingApprovals[0].name) }}: {{ formatApprovalPreview(pendingApprovals[0].detail).title || pendingApprovals[0].detail }}
                </span>
              </div>
              <div class="docked-approval-btns">
                <button
                  type="button"
                  class="btn btn-approve interactive"
                  :disabled="submittingApprovals[pendingApprovals[0].approvalId]"
                  @click="handleApprovalDecision(pendingApprovals[0].approvalId, true)"
                >
                  允许本次
                </button>
                <button
                  v-if="(pendingApprovals[0].risk || formatApprovalPreview(pendingApprovals[0].detail).risk) !== 'dangerous' && (pendingApprovals[0].suggestedRule || formatApprovalPreview(pendingApprovals[0].detail).suggestedRule)"
                  type="button"
                  class="btn btn-secondary interactive"
                  :title="`持久化保存规则：${pendingApprovals[0].suggestedRule || formatApprovalPreview(pendingApprovals[0].detail).suggestedRule}`"
                  :disabled="submittingApprovals[pendingApprovals[0].approvalId]"
                  @click="handleApprovalDecision(pendingApprovals[0].approvalId, true, { rememberRule: (pendingApprovals[0].suggestedRule || formatApprovalPreview(pendingApprovals[0].detail).suggestedRule)!, rememberScope: effectiveWorkspacePath ? 'workspace' : 'global' })"
                >
                  始终允许 {{ formatRuleShortLabel((pendingApprovals[0].suggestedRule || formatApprovalPreview(pendingApprovals[0].detail).suggestedRule)!) }}
                </button>
                <button
                  v-else-if="(pendingApprovals[0].risk || formatApprovalPreview(pendingApprovals[0].detail).risk) !== 'dangerous' && effectiveApprovalPolicy === 'ask' && /write|edit|file/i.test(pendingApprovals[0].name)"
                  type="button"
                  class="btn btn-secondary interactive"
                  :disabled="submittingApprovals[pendingApprovals[0].approvalId]"
                  @click="handleApprovalDecision(pendingApprovals[0].approvalId, true, 'auto-edit')"
                >
                  本会话自动编辑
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
                  新建会话
                </button>
              </div>
            </div>

            <!-- Live Tactile Composer Card -->
            <div v-else class="tactile-composer" style="position: relative">
              <!-- Inline Slash Command Menu -->
              <div
                v-if="slashMenuItems.length > 0"
                class="slash-command-menu"
                role="listbox"
                :aria-label="t('快捷指令', 'Commands')"
              >
                <button
                  v-for="(cmd, idx) in slashMenuItems"
                  :key="cmd.name"
                  type="button"
                  role="option"
                  class="slash-command-item interactive"
                  :class="{ 'slash-command-item--active': idx === slashSelectedIndex }"
                  :aria-selected="idx === slashSelectedIndex"
                  @pointerenter="slashSelectedIndex = idx"
                  @mousedown.prevent="runSlashCommand(cmd.name)"
                >
                  <span class="slash-command-cmd">{{ cmd.name }}</span>
                  <span class="slash-command-desc">{{ cmd.desc }}</span>
                </button>
              </div>

              <textarea
                ref="composerTextareaRef"
                v-model="draftText"
                class="composer-textarea"
                rows="2"
                :placeholder="
                  !parallelIntent && isContinuingSession && isSessionBusy
                    ? t('运行中 — 输入补充指令并按 Enter 将中断当前步骤并调整，或按 Esc 停止…', 'Running — type follow-up & press Enter to steer, or Esc to stop…')
                    : parallelIntent
                      ? t('描述希望团队完成的任务…', 'What should the team work on?')
                      : effectiveMode==='plan' ? t('只读会话，输入问题或请求分析…','Read-only chat. Ask for an analysis…')
                      : executionMode === 'plan'
                        ? t('只读规划模式 — 描述需求以制定方案（按 Shift+Tab 切回执行）…', 'Plan mode (read-only) — describe your task to plan (Shift+Tab to run)…')
                        : draftIntent === 'goal'
                          ? t('描述持续目标与完成标准…', 'Describe your autonomous goal and completion criteria…')
                          : t('输入任务，按 / 查看指令…', 'Enter a task or type / for commands…')
                "
                :aria-label="parallelIntent ? t('并行任务', 'Parallel task') : draftIntent === 'goal' ? t('目标内容', 'Goal') : t('任务输入', 'Task input')"
                @input="resizeComposerTextarea"
                @blur="handleComposerBlur"
                @keydown="handleComposerKeydown"
              ></textarea>

              <!-- Contextual Goal Parameters (shown ONLY when intent === 'goal') -->
              <div
                v-if="!isExternalSession && !parallelIntent && !planningOnly && draftIntent === 'goal'"
                class="composer-goal-row"
                role="group"
                :aria-label="t('持续目标参数', 'Goal options')"
              >
                <label class="composer-goal-field composer-goal-field--wide">
                  <span class="composer-goal-label">{{ t('完成条件', 'Completion criteria') }}</span>
                  <input
                    v-model="draftGoalCompletion"
                    type="text"
                    maxlength="500"
                    class="composer-goal-input"
                    :placeholder="t('可选：达成什么结果后停止', 'Optional completion criteria')"
                    :aria-label="t('目标完成条件', 'Goal completion criteria')"
                    @input="clearGoalValidationError"
                    @keydown="handleGoalParamKeydown"
                  />
                </label>
              </div>
              <div class="composer-controls">
                <div class="composer-controls-left" v-if="!isExternalSession">
                  <button ref="plusTriggerRef" type="button" class="context-trigger interactive composer-plus-trigger" :aria-label="t('添加工具或任务选项', 'Add tools or task options')"
                    aria-haspopup="menu" :aria-expanded="activePopup==='plus'" @click="togglePopup('plus')">
                    <Plus :size="19" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="context-trigger interactive mode-toggle-chip"
                    :data-mode="planningOnly ? 'plan' : 'normal'"
                    :aria-pressed="planningOnly"
                    :disabled="effectiveMode==='plan'"
                    :title="effectiveMode==='plan' ? t('此会话仅限只读','Read-only session') : t('切换执行 / 只读规划模式 (Shift+Tab)','Toggle plan mode (Shift+Tab)')"
                    @click="toggleExecutionMode()"
                  >
                    <ListChecks :size="14" aria-hidden="true" />
                    <span>{{ planningOnly ? t('只读规划', 'Plan') : t('执行', 'Run') }}</span>
                  </button>
                  <div class="popup-anchor">
                    <button
                      ref="approvalTriggerRef"
                      type="button"
                      class="context-trigger interactive approval-policy-chip"
                      :data-policy="effectiveApprovalPolicy"
                      aria-haspopup="menu"
                      :aria-expanded="activePopup === 'approval'"
                      :title="t('切换审批策略 (Ctrl+Shift+A)', 'Change approval policy (Ctrl+Shift+A)')"
                      :aria-label="t('选择审批策略', 'Choose approval policy')"
                      @click="togglePopup('approval')"
                    >
                      <ShieldCheck :size="14" aria-hidden="true" />
                      <span>{{ getApprovalPolicyLabel(effectiveApprovalPolicy) }}</span>
                      <ChevronDown :size="12" aria-hidden="true" />
                    </button>
                    <AnchoredPopover
                      :open="activePopup === 'approval'"
                      :anchor-el="approvalTriggerRef"
                      align="start"
                      :preferred-side="isCenteredComposer ? 'bottom' : 'top'"
                      :width="276"
                      :preferred-max-height="260"
                      role="menu"
                      :aria-label="t('审批策略选项', 'Approval options')"
                      @close="(restoreFocus) => { activePopup = null; if (restoreFocus) nextTick(() => approvalTriggerRef?.focus()); }"
                    >
                      <div
                        ref="approvalMenuRef"
                        class="approval-popover-body"
                        @keydown="handleApprovalMenuKeydown"
                      >
                        <button
                          type="button"
                          role="menuitemradio"
                          class="approval-popover-item interactive"
                          :aria-checked="effectiveApprovalPolicy === 'ask'"
                          :class="{ 'approval-popover-item--active': effectiveApprovalPolicy === 'ask' }"
                          @click="saveApprovalPolicy('ask'); closeActivePopupAndRestoreFocus()"
                        >
                          <div class="approval-popover-row">
                            <span class="approval-popover-title">{{ t('更改前询问', 'Ask before changes') }}</span>
                            <Check v-if="effectiveApprovalPolicy === 'ask'" :size="14" class="approval-popover-check" aria-hidden="true" />
                          </div>
                          <span class="approval-popover-desc">{{ t('只读命令自动放行，写入与变更命令确认', 'Auto-allow read-only commands; ask before edits & writes') }}</span>
                        </button>
                        <button
                          type="button"
                          role="menuitemradio"
                          class="approval-popover-item interactive"
                          :aria-checked="effectiveApprovalPolicy === 'auto-edit'"
                          :class="{ 'approval-popover-item--active': effectiveApprovalPolicy === 'auto-edit' }"
                          @click="saveApprovalPolicy('auto-edit'); closeActivePopupAndRestoreFocus()"
                        >
                          <div class="approval-popover-row">
                            <span class="approval-popover-title">{{ t('自动编辑', 'Auto-edit') }}</span>
                            <span class="approval-popover-badge">{{ t('推荐', 'Recommended') }}</span>
                            <Check v-if="effectiveApprovalPolicy === 'auto-edit'" :size="14" class="approval-popover-check" aria-hidden="true" />
                          </div>
                          <span class="approval-popover-desc">{{ t('自动批准工作区改写与测试 / 构建', 'Auto-approve workspace edits and test/build commands') }}</span>
                        </button>
                        <button
                          type="button"
                          role="menuitemradio"
                          class="approval-popover-item interactive"
                          :aria-checked="effectiveApprovalPolicy === 'auto'"
                          :class="{ 'approval-popover-item--active': effectiveApprovalPolicy === 'auto' }"
                          @click="saveApprovalPolicy('auto'); closeActivePopupAndRestoreFocus()"
                        >
                          <div class="approval-popover-row">
                            <span class="approval-popover-title">{{ t('全自动', 'Full Auto') }}</span>
                            <Check v-if="effectiveApprovalPolicy === 'auto'" :size="14" class="approval-popover-check" aria-hidden="true" />
                          </div>
                          <span class="approval-popover-desc">{{ t('放行常规操作，高危指令与敏感文件仍拦截', 'Allow routine ops; hard-block dangerous commands & secrets') }}</span>
                        </button>
                      </div>
                    </AnchoredPopover>
                  </div>
                  <ComposerPlusMenu :open="activePopup==='plus'" :anchor-el="plusTriggerRef" :is-continuing-session="isContinuingSession" :can-start-parallel="isContinuingSession && !parallelIntent" :parallel="parallelIntent"
                    :planning="planningOnly" :intent="draftIntent" :mode="effectiveMode" :workspace-path="effectiveWorkspacePath" :skills="skills" :selected-skill-id="effectiveSkill?.id ?? null"
                    @close="closePlus" @toggle-intent="setIntent" @pick-workspace="handlePickOrAttachWorkspace" @open-files="openSessionFiles" @start-parallel="startParallelFromComposer"
                    @toggle-isolated="draftMode=draftMode==='isolated'?'ask':'isolated'; closePlus(true)"
                    @select-skill="id=>{ selectDraftSkill(id); closePlus(true) }" @open-market="openMarket" />
                </div>

                <!-- Right Controls: Model/Connection Selector + Send / Steer / Stop -->
                <div class="composer-controls-right">
                  <div class="popup-anchor">
                    <button ref="connectionTriggerRef" type="button" class="ctrl-chip ctrl-chip--plain interactive"
                      :disabled="isContinuingSession && isExternalSession" aria-haspopup="dialog"
                      :aria-expanded="activePopup === 'connection'" :title="effectiveConnection ? effectiveConnection.label + ' · ' + (selectedModel?.model || t('选择模型', 'Select model')) : t('选择模型 (Ctrl+/)', 'Select model (Ctrl+/)')"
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

                  <template v-if="!parallelIntent && isSessionBusy && isContinuingSession">
                    <button
                      type="button"
                      class="btn btn-danger interactive composer-submit-btn"
                      :disabled="isCancelling"
                      :aria-label="t('停止', 'Stop')"
                      @click="handleCancelSession"
                    >
                      <Square fill="currentColor" :size="13" aria-hidden="true" />
                      <span>{{ isCancelling ? '停止中' : '停止' }}</span>
                    </button>

                    <button
                      type="button"
                      class="btn btn-primary interactive composer-submit-btn"
                      :disabled="isSending || !draftText.trim()"
                      :aria-label="t('调整任务', 'Steer task')"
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
                    :aria-label="t('发送', 'Send')"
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
        <aside v-show="showTeamPane && !showMarket" id="swarm-pane" class="swarm-pane" :aria-label="t('像素办公室与并行面板', 'Pixel Office & Parallel Studio')">
          <header class="swarm-pane-head"><b>{{ parallelIntent ? t('并行设置', 'Team Setup') : t('像素办公室 · 并行工作室', 'Pixel Office · Studio') }}</b>
            <select v-if="!parallelIntent && sortedTeams.length>1" :aria-label="t('本会话的并行任务', 'Team runs in session')" :value="activeTeamRunId ?? ''" @change="parallelIntent=false;openTeamGoalFromSidebar(($event.target as HTMLSelectElement).value)"><option disabled value="">{{ t('选择分工', 'Select run') }}</option><option v-for="tItem in sortedTeams" :key="tItem.id" :value="tItem.id">{{ tItem.goal }}</option></select>
            <button class="icon-btn interactive" :aria-label="t('关闭并行面板', 'Close parallel panel')" @click="stageMode='conversation'"><X :size="16" /></button></header>
          <div v-if="showTeamPane && !parallelIntent && sortedTeams.length && hasNativeAgents" class="team-view-switch" :aria-label="t('并行视图', 'Parallel view')">
            <button :aria-pressed="teamPane==='tasks'" @click="teamPane='tasks'">团队任务</button>
            <button :aria-pressed="teamPane==='graph'" @click="teamPane='graph';fetchActivity()">原生子代理</button>
          </div>

            <KeepAlive :key="ownerId ?? blankGeneration" :max="1"><TeamWorkbench
              ref="teamEditor" v-if="parallelIntent || (showTeamPane && teamPane==='tasks' && activeTeamRunId)"
              v-show="teamPane === 'tasks'"
              :active="parallelIntent || (teamPane==='tasks' && stageMode==='team')" :composing="parallelIntent" :goal-text="draftText" @configure="configureParallel" @select-model="openModelPicker()"
              :key="ownerId ?? 'new'"
              :current-session="activeSessionId" :return-view="teamReturnView" :parent-session-id="ownerId" :read-only="planningOnly" @created="adoptRun"
              :changed="(activeTeamRunId ? teamRevisions[activeTeamRunId] || 0 : 0) + teamReconnect"
              :connections="connections"
              :skills="skills"
              :catalogs="catalogs"
              :selected-run-id="activeTeamRunId"
              :create-nonce="teamCreateNonce" :task-skill-id="parallelIntent ? selectedSkillId : null"
              @change-model="model=>chooseModel(model,false)"
              :employees="employees" :preferred-employees="preferredEmployees" @prefer="id=>{preferredEmployees=preferredEmployees.includes(id)?preferredEmployees.filter(e=>e!==id):[...preferredEmployees,id]}" @employees-changed="refreshStateAndActivityQuietly" @changes="id => openTeamChanges(id,activeTeamRunId)" @preview="openDelivery"
              :initial-mode="activeSession?.mode ?? draftMode"  :initial-workspace="effectiveWorkspacePath" :approval-policy="effectiveApprovalPolicy" :selection="selectedModel"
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
          v-if="inspectorOpen && activeSession" v-show="!showMarket"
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
                {{ t('文件变更', 'Changes') }}
              </button>
              <button
                type="button"
                role="tab"
                :aria-selected="inspectorTab === 'plan'"
                class="insp-tab interactive"
                :class="{ 'insp-tab--active': inspectorTab === 'plan' }"
                @click="inspectorTab = 'plan'"
              >
                {{ t('进度与用量', 'Plan & Usage') }}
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
                <button v-if="canApplyDiff && diffData" type="button" class="btn btn-primary interactive"
                  :disabled="applyingDiff || isSessionBusy || diffLoading || !!diffError || (diffData.manualReview && !manualReviewConfirmed)"
                  @click="handleApplyIsolatedDiff">
                  {{ applyingDiff ? '应用中…' : diffData.canReapply ? '重新应用' : '应用改动' }}
                </button>
              </div>
            </div>
            <div v-if="diffData && !diffLoading && !diffError && activeSession.mode === 'isolated' && diffData.files.length"
              class="delivery-status" role="status">
              <span v-if="diffData.application === 'applied'"><Check :size="14"/> 已应用到原工作区并暂存</span>
              <span v-else-if="diffData.applyBlocked">{{ diffData.applyBlocked }}</span>
              <span v-else-if="diffData.application !== 'unapplied'">无法确认原工作区是否仍有这些改动。请检查原分支和暂存区后刷新。</span>
              <template v-else>
                <span v-if="diffData.canReapply">原工作区已撤销这份改动。重新应用会再次暂存。</span>
                <label v-if="diffData.manualReview"><input type="checkbox" v-model="manualReviewConfirmed" />
                  此版本没有有效的验收记录，我已核对差异
                </label>
              </template>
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
                placeholder="分支名或提交 SHA（如 main、HEAD~1）"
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
                    :disabled="reviewingFile === file.path || reviewedPathsSet.has(file.path)"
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
                    <span class="diff-sign" aria-hidden="true">{{ row.kind === 'add' ? '+' : row.kind === 'del' ? '-' : ' ' }}</span>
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
              <h3 class="insp-sec-title">用量统计</h3>
              <dl class="usage-grid">
                <div v-if="effectiveConnection" class="usage-row">
                  <dt>连接与计费</dt>
                  <dd>
                    {{ effectiveConnection.label }}
                    <template v-if="effectiveConnection.billing">
                      · {{ getConnectionBillingLabel(effectiveConnection.billing) }}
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
                  <dt>数据来源</dt>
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
        <KeepAlive>
          <SkillMarket v-if="showMarket" :parallel="parallelIntent" :employees="employees"
            :has-active-session="isContinuingSession" @close="closeMarket" @assign="assignEmployee" @staff="workWithEmployee"
            @session="id=>{showMarket=false;selectSession(id)}" @changed="refreshStateAndActivityQuietly" />
        </KeepAlive>
      </div>
    </div>

    <Teleport to="body">
      <ArtifactPreview v-if="previewTarget" :target="previewTarget" @close="previewTarget=null" @preview="openDelivery" />
    </Teleport>
    <ConnectionsModal
      :open="showConnectionsModal" :page="settingsPage" :execution-mode="executionMode" :approval-policy="approvalPolicy" :workspace-path="effectiveWorkspacePath" @page="p=>settingsPage=p" @execution-mode="saveExecutionMode" @approval-policy="saveDefaultApprovalPolicy"
      :connections="connections"
      :selected-model="selectedModel"
      :catalogs="catalogs"
      @close="showConnectionsModal = false"
      @select-connection="handleSelectConnectionFromModal"
      @browse-catalog="loadCatalog"
      @retry-catalog="handleRetryCatalog"
      @connection-saved="handleConnectionSaved"
      @connection-deleted="handleConnectionDeleted"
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

.sidebar-scrim {
  position: fixed;
  inset: 0;
  z-index: 55;
  background: rgba(0, 0, 0, 0.45);
  animation: sidebar-scrim-in 160ms ease;
}

.sidebar-rail.sidebar-rail--compact-open {
  position: fixed;
  top: 0;
  left: 0;
  bottom: 0;
  height: auto;
  width: min(296px, calc(100vw - 48px));
  max-width: 100vw;
  z-index: 60;
  box-shadow: var(--shadow-float);
  overscroll-behavior: contain;
  outline: none;
  animation: sidebar-drawer-in 180ms cubic-bezier(0.2, 0, 0, 1);
}

@keyframes sidebar-scrim-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes sidebar-drawer-in {
  from {
    transform: translateX(-16px);
    opacity: 0.96;
  }
  to {
    transform: translateX(0);
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sidebar-scrim,
  .sidebar-rail.sidebar-rail--compact-open {
    animation: none;
    transition: none;
  }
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

.session-item {
  position: relative;
  display: flex;
  align-items: stretch;
  border-radius: var(--radius-md);
}

.session-item--active {
  background: var(--surface-2);
}

.session-row {
  width: 100%;
  min-width: 0;
  padding: 8px 10px;
  border-radius: var(--radius-md);
  display: flex;
  align-items: flex-start;
  gap: 9px;
  text-align: left;
  color: var(--ink);
}

.session-item--deletable:hover .session-row,
.session-item--deletable:focus-within .session-row {
  padding-right: 34px;
}

.session-item--confirming .session-row {
  padding-right: 106px;
}

.session-row--active {
  background: transparent;
}

.session-delete-trigger {
  position: absolute;
  top: 50%;
  right: 6px;
  transform: translateY(-50%);
  width: 24px;
  height: 24px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  color: var(--muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  pointer-events: none;
  transition:
    opacity var(--dur-1) var(--ease-out),
    color var(--dur-1) var(--ease-out),
    border-color var(--dur-1) var(--ease-out);
}

.session-item:hover .session-delete-trigger,
.session-item:focus-within .session-delete-trigger {
  opacity: 1;
  pointer-events: auto;
}

.session-delete-trigger:not(:disabled):hover {
  color: var(--fail);
  border-color: var(--line-strong);
}

.session-confirm-strip {
  position: absolute;
  top: 50%;
  right: 5px;
  transform: translateY(-50%);
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--line-strong);
  background: var(--bg-subtle);
}

.session-confirm-btn {
  height: 22px;
  padding: 0 6px;
  border-radius: var(--radius-xs);
  font-size: 11.5px;
  font-weight: 500;
  color: var(--muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  white-space: nowrap;
}

.session-confirm-btn:not(:disabled):hover {
  color: var(--ink);
}

.session-confirm-btn--danger {
  background: var(--fail-soft);
  color: var(--fail);
}

.session-confirm-btn--danger:not(:disabled):hover {
  color: var(--fail);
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
  padding: 10px 12px 14px;
  border-top: 0;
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
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  min-height: 32px;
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

.empty-hero-cta {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  border-radius: var(--radius-md);
  border: 0;
  background: transparent;
  color: var(--faint);
  font-size: 12.5px;
  line-height: 1.3;
  max-width: 100%;
  flex-wrap: wrap;
  justify-content: center;
  transition: color var(--dur-1) var(--ease-out), background-color var(--dur-1) var(--ease-out);
}

.empty-hero-cta:hover {
  background: var(--surface-hover);
  color: var(--ink);
}

.empty-hero-cta-action {
  color: var(--ink);
  font-weight: 500;
  white-space: nowrap;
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

.delegation-context { max-width: min(100%, 46rem); overflow-wrap: anywhere; }
.delegation-context summary { cursor: pointer; color: var(--ink); padding: 8px; }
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

.md-code-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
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

.approval-card[data-risk='dangerous'] {
  border-color: var(--fail);
}

.approval-risk-banner {
  margin-top: 8px;
  padding: 6px 9px;
  border-radius: var(--radius-sm);
  background: var(--fail-soft);
  color: var(--fail);
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 500;
}

.approval-preview-title {
  margin-top: 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink);
  word-break: break-word;
}

.notice-approve {
  color: var(--done, #16a34a) !important;
  border-color: color-mix(in srgb, var(--done, #16a34a) 45%, var(--line)) !important;
}

.notice-deny {
  color: var(--fail) !important;
  border-color: color-mix(in srgb, var(--fail) 45%, var(--line)) !important;
}

.approval-policy-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 0 9px;
  height: 30px;
  font-size: 12px;
  border-radius: var(--radius-md);
  transition:
    color var(--dur-1) var(--ease-out),
    background-color var(--dur-1) var(--ease-out),
    border-color var(--dur-1) var(--ease-out);
}

.approval-policy-chip[data-policy='auto-edit'] {
  color: var(--accent, #0369a1);
}

.approval-policy-chip[data-policy='auto'] {
  color: var(--done, #0f6e4a);
}

.mode-toggle-chip {
  gap: 5px;
  font-size: 12px;
  font-weight: 500;
  padding: 0 9px;
}

.mode-toggle-chip[data-mode='plan'] {
  color: var(--accent);
  background: var(--accent-soft);
}

.context-chip-x {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-left: 2px;
  padding: 2px;
  border-radius: 999px;
  color: var(--faint);
  transition: color var(--dur-1) var(--ease-out), background-color var(--dur-1) var(--ease-out);
}

.context-chip-x:hover {
  color: var(--ink);
  background: var(--bg-subtle);
}

.isolated-diff-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  font-size: 12.5px;
  color: var(--ink);
}

.isolated-diff-banner-info {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.isolated-diff-banner-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.slash-command-menu {
  position: absolute;
  left: 0;
  right: 0;
  bottom: calc(100% + 6px);
  z-index: 88;
  padding: 5px;
  border-radius: var(--radius-lg);
  background: var(--surface);
  border: 1px solid var(--line);
  box-shadow: var(--shadow-float);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.slash-command-item {
  width: 100%;
  padding: 7px 10px;
  border-radius: var(--radius-md);
  display: flex;
  align-items: center;
  gap: 10px;
  text-align: left;
  font-size: 12.5px;
  color: var(--ink);
}

.slash-command-item--active,
.slash-command-item:hover {
  background: var(--bg-subtle);
}

.slash-command-cmd {
  font-family: var(--font-mono);
  font-weight: 600;
  color: var(--accent);
  min-width: 64px;
}

.slash-command-desc {
  color: var(--muted);
  font-size: 12px;
}

.approval-popover-body {
  padding: 5px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.approval-popover-item {
  width: 100%;
  padding: 8px 10px;
  border-radius: var(--radius-md);
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  text-align: left;
  transition: background-color var(--dur-1) var(--ease-out);
}

.approval-popover-item--active {
  background: var(--bg-subtle);
}

.approval-popover-row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 6px;
}

.approval-popover-title {
  font-size: 13px;
  font-weight: 550;
  color: var(--ink);
}

.approval-popover-badge {
  font-size: 10.5px;
  font-weight: 500;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--done-soft);
  color: var(--done);
}

.approval-popover-check {
  margin-left: auto;
  color: var(--ink);
}

.approval-popover-desc {
  font-size: 11.5px;
  line-height: 1.4;
  color: var(--muted);
}

.docked-approval-strip[data-risk='dangerous'] {
  border-color: var(--fail);
  background: var(--fail-soft);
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
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.approval-feedback-toggle {
  font-size: 12px;
  color: var(--muted);
}

.approval-deny-row {
  margin-top: 8px;
  display: flex;
  align-items: center;
  gap: 8px;
}

.approval-deny-input {
  flex: 1 1 0;
  min-width: 0;
  height: 32px;
  padding: 0 10px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--ink);
  font-size: 12px;
}

.approval-deny-input:focus {
  outline: none;
  border-color: var(--fail);
}

.approval-meta-note {
  margin-top: 8px;
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  font-size: 11.5px;
  color: var(--muted);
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
  flex-wrap: wrap;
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
  margin-left: auto;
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

.diff-sign {
  width: 14px;
  flex-shrink: 0;
  user-select: none;
  text-align: center;
  font-weight: 600;
  opacity: 0.85;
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

.mode-config { min-width: 0; }
.worker-choice { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 18ch; }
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
  width: 120px;
  flex-shrink: 0;
}

.composer-goal-label {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--muted);
}

.composer-goal-input {
  width: 100%;
  height: 30px;
  padding: 0 9px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  color: var(--ink);
  font-size: 12.5px;
  transition: border-color var(--dur-1) var(--ease-out);
}

.composer-goal-input::placeholder {
  color: var(--faint);
}

.composer-goal-input:hover {
  border-color: var(--line-strong);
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

/* ── Locale Toggle & Dream Team Starters (v0.3.0) ───────────────────────── */

.locale-toggle-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  color: var(--muted);
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color var(--dur-1) var(--ease-out), color var(--dur-1) var(--ease-out), background-color var(--dur-1) var(--ease-out);
}

.locale-toggle-btn:hover {
  color: var(--ink);
  border-color: var(--line-strong);
  background: var(--surface-hover);
}

.empty-hero {
  width: 100%;
  max-width: 820px;
}

@media (prefers-reduced-motion: reduce) {
  .spatial-edge--live {
    animation: none;
  }

  .composer-goal-input,
  .session-delete-trigger {
    transition: none;
  }
}
</style>
