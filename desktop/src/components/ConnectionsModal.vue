<script setup lang="ts">
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  KeyRound,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from '@lucide/vue';
import { computed, nextTick, reactive, ref, watch } from 'vue';
import ConnectionQuota from '@/components/ConnectionQuota.vue';
import ProviderGlyph from '@/components/ProviderGlyph.vue';
import { requestApi, shiftApi } from '@/services/api';
import { useI18n } from '@/i18n';

const { t } = useI18n();
import type {
  ApiConnectionKind,
  ApprovalPolicy,
  ConnectCatalogEntry as CatalogEntry,
  ConnectProviderResult,
  Connection,
  ConnectionCatalogState,
  ConnectionGroup,
  ConnectionProviderGuide,
  ModelSelection,
  OfficialRunnerKind,
  PermissionRule,
  PermissionRuleEffect,
  PermissionRuleScope,
} from '@/types/protocol';
import {
  formatRelativeTime,
  getConnectionCatalogMeta,
  getConnectionInferenceTone,
  getConnectionBillingLabel,
  getConnectionKindLabel,
  getConnectionSetupMeta,
  isApiConnectionKind,
  isBuiltinNativeConnection,
  isRoutingGroupKind,
} from '@/utils/format';

defineOptions({
  name: 'ConnectionsModal',
});

const props = defineProps<{
  open: boolean;
  page:'execution'|'connections';
  executionMode:'normal'|'plan';
  approvalPolicy: ApprovalPolicy;
  workspacePath?: string | null;
  connections: Connection[];
  selectedModel: ModelSelection | null;
  catalogs: Record<string, ConnectionCatalogState | undefined>;
}>();

const emit = defineEmits<{
  close: [];
  page:[page:'execution'|'connections'];
  executionMode:[mode:'normal'|'plan'];
  approvalPolicy:[policy: ApprovalPolicy];
  'select-connection': [connectionId: string];
  'browse-catalog': [connectionId: string];
  'retry-catalog': [connectionId: string];
  'connection-saved': [connection: Connection];
  'connection-deleted': [connectionId: string];
  'provider-connected': [result: ConnectProviderResult];
  'groups-changed': [];
  toast: [message: string, tone: 'neutral' | 'done' | 'fail'];
}>();

type FormTab = 'api' | 'runner' | 'group';

const formSectionRef = ref<HTMLElement | null>(null);
const addGatewayRef = ref<HTMLButtonElement | null>(null);
const modalBody = ref<HTMLElement | null>(null);
const visibleCount = ref(8);
let returnElement: HTMLElement | null = null;
let returnScrollTop = 0;
const catalogSearchInputRef = ref<HTMLInputElement | null>(null);

// ── Primary Searchable Provider Catalog State (GET /api/connect/catalog) ──

type ConnectCatalogEntry = CatalogEntry & { canStoreSecrets?: boolean; suggestedEnvName?: string };
const catalogEntries = ref<ConnectCatalogEntry[]>([]);
const canStoreSecrets = computed(() => catalogEntries.value.some(entry => entry.canStoreSecrets === true));
const providerEnvDrafts = reactive<Record<string, string>>({});
function validEnvName(value: string): boolean {
  return /^[A-Z_][A-Z0-9_]{0,127}$/i.test(value) && !/^(?:sk_|oc_sk_|wbk_|ghp_|github_pat_)/i.test(value);
}
const catalogLoading = ref(false);
const catalogError = ref<string | null>(null);
const catalogQuery = ref('');
const catalogFilter = ref<'all' | 'native' | 'api' | 'configured'>('all');

const expandedKeyProviderId = ref<string | null>(null);
const keyRevealProviderId = ref<string | null>(null);
const apiKeyVisible = ref(false);
const connectingProviderId = ref<string | null>(null);
const providerKeyDrafts = reactive<Record<string, string>>({});
const providerConnectErrors = reactive<Record<string, string | null>>({});

// Progressive Disclosure Panels (collapsed by default)
const manageExistingOpen = ref(false);
const advancedOpen = ref(false);
const customGatewayMoreOpen = ref(false);

// ── Advanced Manual / Edit Connection & Routing Group State ───────────────

const connFormTab = ref<FormTab>('api');
const connSubmitting = ref(false);
const connFormError = ref<string | null>(null);

// Connection Edit State (never stores keys in localStorage)
const editingConnectionId = ref<string | null>(null);
const editingConnectionLabel = ref('');
const editingHasStoredKey = ref(false);
const editingHadEnvName = ref(false);
const editingOriginalBaseUrl = ref('');
const editingClearCredential = ref(false);
const loadingEditId = ref<string | null>(null);

// Magpie Discovery State (strictly user-initiated)
const discoveringMagpie = ref(false);
const magpieNotice = ref<string | null>(null);

const runnerForm = reactive<{
  kind: OfficialRunnerKind | '';
  label: string;
  model: string;
  profileDir: string;
}>({
  kind: '',
  label: '',
  model: '',
  profileDir: '',
});

const apiForm = reactive<{
  kind: ApiConnectionKind;
  label: string;
  baseUrl: string;
  model: string;
  authMode: 'apiKey' | 'envName';
  apiKey: string;
  envName: string;
}>({
  kind: 'openai-compatible',
  label: '',
  baseUrl: '',
  model: '',
  authMode: 'envName',
  apiKey: '',
  envName: '',
});

// Routing Group Add / Edit State
const editingGroupId = ref<string | null>(null);
const editingGroupLabel = ref('');
const groupSubmitting = ref(false);
const groupFormError = ref<string | null>(null);
const groupForm = reactive<{
  label: string;
  model: string;
  connectionIds: string[];
}>({
  label: '',
  model: '',
  connectionIds: [],
});

const providers = ref<ConnectionProviderGuide[]>([]);
const providersLoading = ref(false);
const providersLoaded = ref(false);
const providersError = ref<string | null>(null);
const copiedDocId = ref<string | null>(null);

const connectionGroups = ref<ConnectionGroup[]>([]);
const groupsError = ref<string | null>(null);

// Connection / Group Delete Confirmation State
const confirmingDeleteTarget = ref<{ kind: 'connection' | 'group'; id: string } | null>(null);
const deletingTargetId = ref<string | null>(null);
const deleteErrors = reactive<Record<string, string | null>>({});

// ── Computed Collections ──────────────────────────────────────────────────

const POPULAR_PROVIDER_ORDER = [
  'claude',
  'codex',
  'antigravity',
  'opencode',
  'magpie',
  'ollama-local',
  'lmstudio-local',
  'api:aimlapi',
  'api:deepseek',
  'api:opencode-go',
  'api:openai',
  'api:anthropic',
  'api:google',
  'api:openrouter',
  'api:moonshotai',
  'api:minimax',
  'api:zai',
  'api:alibaba',
  'api:siliconflow',
  'api:xai',
  'api:groq',
];

function catalogRank(entry: ConnectCatalogEntry): number {
  const popularIdx = POPULAR_PROVIDER_ORDER.indexOf(entry.id);
  const isNative = entry.installed !== undefined;
  if (isNative && entry.installed) return 10 + (popularIdx >= 0 ? popularIdx : 9);
  if (entry.configured) return 40 + (popularIdx >= 0 ? popularIdx : 50);
  if (entry.envDetected) return 100 + (popularIdx >= 0 ? popularIdx : 50);
  if (isNative && !entry.installed) return 1100 + (popularIdx >= 0 ? popularIdx : 9);
  if (popularIdx >= 0) return 220 + popularIdx;
  return 1000;
}

function isNativeOrLocalEntry(entry: ConnectCatalogEntry): boolean {
  return entry.installed !== undefined || entry.id === 'magpie' || entry.id.endsWith('-local');
}

const matchingCatalog = computed(() => {
  const q = catalogQuery.value.trim().toLowerCase();
  return !q ? catalogEntries.value : catalogEntries.value.filter(entry =>
    [entry.label, entry.id, entry.kind, getConnectionKindLabel(entry.kind), entry.baseUrl]
      .some(value => value?.toLowerCase().includes(q)),
  );
});

const catalogFilterCounts = computed(() => {
  const list = matchingCatalog.value;
  let native = 0;
  let api = 0;
  let configured = 0;
  for (const entry of list) {
    if (isNativeOrLocalEntry(entry)) native++;
    else api++;
    if (entry.configured) configured++;
  }
  return { all: list.length, native, api, configured };
});

const filteredCatalog = computed(() => {
  const f = catalogFilter.value;
  const scoped = matchingCatalog.value.filter((entry) => {
    if (f === 'native') return isNativeOrLocalEntry(entry);
    if (f === 'api') return !isNativeOrLocalEntry(entry);
    if (f === 'configured') return Boolean(entry.configured);
    return true;
  });
  return scoped.sort((a, b) => catalogRank(a) - catalogRank(b));
});

const visibleCatalog = computed(() => filteredCatalog.value.slice(0, visibleCount.value));
const hasMoreProviders = computed(() => visibleCount.value < filteredCatalog.value.length);
watch([catalogQuery, catalogFilter], () => {
  visibleCount.value = catalogQuery.value.trim() || catalogFilter.value !== 'all' ? 24 : 8;
  expandedKeyProviderId.value = null;
  keyRevealProviderId.value = null;
  const list = modalBody.value?.querySelector('.connect-catalog-list');
  if (list) list.scrollTop = 0;
});
function showMoreProviders() {
  const firstNew = visibleCount.value;
  visibleCount.value += 32;
  void nextTick(() => {
    const rows = modalBody.value?.querySelectorAll<HTMLButtonElement>('.connect-row-main');
    rows?.item(firstNew)?.focus();
  });
}

const apiConnections = computed(() =>
  props.connections.filter((c) => isApiConnectionKind(c.kind)),
);

const routingGroupConnections = computed(() =>
  props.connections.filter((c) => isRoutingGroupKind(c.kind)),
);

const cliConnections = computed(() =>
  props.connections.filter(
    (c) =>
      !isApiConnectionKind(c.kind) &&
      !isRoutingGroupKind(c.kind) &&
      c.kind !== 'external' &&
      (!isBuiltinNativeConnection(c) || c.available || Boolean(c.readiness?.lastSuccessAt)),
  ),
);

const totalExistingCount = computed(
  () => apiConnections.value.length + routingGroupConnections.value.length + cliConnections.value.length,
);

const derivedGatewayLabel = computed(() => deriveLabelFromUrl(apiForm.baseUrl));

const groupById = computed(() => {
  const map = new Map<string, ConnectionGroup>();
  for (const g of connectionGroups.value) {
    map.set(g.id, g);
  }
  return map;
});

const connectionById = computed(() => {
  const map = new Map<string, Connection>();
  for (const c of props.connections) {
    map.set(c.id, c);
  }
  return map;
});

const canOpenExternal = computed(() => typeof window !== 'undefined');

const baseUrlChangedWithCredential = computed(() => {
  if (!editingConnectionId.value || connFormTab.value !== 'api') {
    return false;
  }
  if (!editingHasStoredKey.value && !editingHadEnvName.value) {
    return false;
  }
  return apiForm.baseUrl.trim() !== editingOriginalBaseUrl.value.trim();
});

const canDiscoverMagpie = computed(
  () => !editingConnectionId.value || apiForm.kind === 'openai-compatible',
);

// Only suggest common model IDs among known successfully discovered catalogs
const commonDiscoveredGroupModels = computed<string[]>(() => {
  const selectedIds = groupForm.connectionIds.filter((id) =>
    apiConnections.value.some((c) => c.id === id),
  );
  if (selectedIds.length < 2) {
    return [];
  }

  const discoveredModelLists: string[][] = [];
  for (const cid of selectedIds) {
    const conn = connectionById.value.get(cid);
    const entry = props.catalogs[cid];
    if (
      entry?.status === 'ready' &&
      entry.data &&
      entry.data.models.length > 0 &&
      entry.data.source !== 'manual' &&
      conn?.readiness?.catalog !== 'failed' &&
      conn?.readiness?.catalog !== 'manual'
    ) {
      const ids = entry.data.models
        .map((m) => (typeof m.id === 'string' ? m.id.trim() : ''))
        .filter(Boolean);
      if (ids.length > 0) {
        discoveredModelLists.push(ids);
      }
    }
  }

  if (discoveredModelLists.length < 2) {
    return [];
  }

  const [first, ...rest] = discoveredModelLists;
  const restSets = rest.map((list) => new Set(list));
  const seen = new Set<string>();
  const common: string[] = [];
  for (const id of first) {
    if (seen.has(id)) {
      continue;
    }
    if (restSets.every((s) => s.has(id))) {
      seen.add(id);
      common.push(id);
    }
  }
  return common.slice(0, 16);
});

const hasUndiscoveredGroupMembers = computed(() =>
  groupForm.connectionIds.some((cid) => {
    const entry = props.catalogs[cid];
    return !entry || entry.status === 'idle' || entry.status === 'error';
  }),
);

// ── Helpers ───────────────────────────────────────────────────────────────

function deriveLabelFromUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return '';
  }
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withScheme);
    return parsed.port ? `${parsed.hostname}:${parsed.port}` : parsed.hostname;
  } catch {
    return trimmed.replace(/^https?:\/\//i, '').split('/')[0] || trimmed;
  }
}

function isSafeHttpUrl(raw: string): boolean {
  return /^https?:\/\/\S+$/i.test(raw.trim());
}

function canEditConnection(c: Connection): boolean {
  if (isBuiltinNativeConnection(c) || isRoutingGroupKind(c.kind) || c.kind === 'external') {
    return false;
  }
  return true;
}

function getEffectiveCatalogMeta(c: Connection) {
  const live = props.catalogs[c.id];
  if (live?.status === 'loading') {
    return { label: t('正在获取目录…', 'Loading models…'), tone: 'run' as const };
  }
  if (live?.status === 'error') {
    return { label: t('目录获取失败', 'Catalog unavailable'), tone: 'fail' as const };
  }
  if (live?.status === 'ready' && live.data) {
    const count = live.data.models.length;
    if (count > 0) {
      return { label: t(`已发现 ${count} 个模型`, `${count} ${count === 1 ? 'model' : 'models'} found`), tone: 'run' as const };
    }
    if (live.data.allowCustomModel) {
      return { label: t('手动填写模型 ID', 'Enter model ID'), tone: 'neutral' as const };
    }
  }
  return getConnectionCatalogMeta(c.readiness?.catalog);
}

function getEffectiveError(c: Connection): string | null {
  const liveErr = props.catalogs[c.id]?.error;
  if (liveErr) {
    return liveErr;
  }
  return c.readiness?.lastError ?? null;
}

function getMemberLabels(groupConnId: string): string[] {
  const group = groupById.value.get(groupConnId);
  if (!group) {
    return [];
  }
  return group.connectionIds.map((id) => connectionById.value.get(id)?.label || id);
}

function focusForm(): void {
  void nextTick(() => {
    if (modalBody.value) modalBody.value.scrollTop = 0;
    formSectionRef.value?.querySelector<HTMLElement>('form input:not(:disabled), form select:not(:disabled)')?.focus({preventScroll:true});
  });
}
function openCustomGateway(): void {
  if (advancedOpen.value) return;
  cancelEditConnection();
  cancelEditGroup();
  connFormTab.value = 'api';
  advancedOpen.value = true;
}
function returnToCatalog(): void {
  if (connSubmitting.value || groupSubmitting.value) return;
  advancedOpen.value = false;
  cancelEditConnection();
  cancelEditGroup();
  apiKeyVisible.value = false;
  void nextTick(() => {
    if (modalBody.value) modalBody.value.scrollTop = returnScrollTop;
    (returnElement?.isConnected ? returnElement : addGatewayRef.value)?.focus({preventScroll:true});
    returnElement = null;
  });
}

// ── Primary Catalog Actions ───────────────────────────────────────────────

async function loadConnectCatalog(): Promise<void> {
  if (catalogLoading.value) {
    return;
  }
  catalogLoading.value = true;
  catalogError.value = null;
  try {
    const list = await shiftApi.getConnectCatalog();
    catalogEntries.value = Array.isArray(list) ? list : [];
  } catch (err) {
    catalogError.value = err instanceof Error ? err.message : '读取可连接服务商目录失败';
  } finally {
    catalogLoading.value = false;
  }
}

function handleCatalogRowClick(entry: ConnectCatalogEntry): void {
  if (connectingProviderId.value) {
    return;
  }
  if (!entry.requiresKey) {
    // Existing local authenticated client, discovered Magpie, or env key: single click
    void submitProviderConnect(entry);
    return;
  }
  // Wait for explicit confirmation before sending credentials.
  if (expandedKeyProviderId.value === entry.id) {
    expandedKeyProviderId.value = null;
    return;
  }
  keyRevealProviderId.value = null;
  if (!canStoreSecrets.value) providerEnvDrafts[entry.id] ??= entry.suggestedEnvName ?? '';
  expandedKeyProviderId.value = entry.id;
  void nextTick(() => {
    const input = document.getElementById(`connect-key-${entry.id}`) as HTMLInputElement | null;
    input?.focus();
  });
}

async function submitProviderConnect(entry: ConnectCatalogEntry): Promise<void> {
  if (connectingProviderId.value) {
    return;
  }
  providerConnectErrors[entry.id] = null;

  const useVariable = entry.requiresKey && !canStoreSecrets.value;
  const envName = useVariable ? providerEnvDrafts[entry.id]?.trim() ?? '' : '';
  const apiKey = entry.requiresKey && canStoreSecrets.value ? providerKeyDrafts[entry.id]?.trim() : undefined;
  if (useVariable && (!entry.baseUrl || !validEnvName(envName))) {
    providerConnectErrors[entry.id] = t('请只填写环境变量名，切勿粘贴密钥。', 'Enter only the variable name. Never paste a key here.');
    return;
  }
  if (entry.requiresKey && !useVariable && !apiKey) {
    providerConnectErrors[entry.id] = t('请输入 API Key', 'Enter your API key');
    return;
  }

  connectingProviderId.value = entry.id;
  try {
    const result = useVariable
      ? await requestApi<ConnectProviderResult>('/api/connect', {
          method: 'POST',
          body: JSON.stringify({ kind: entry.kind, baseUrl: entry.baseUrl, label: entry.label, envName }),
        })
      : await shiftApi.connectProvider({ providerId: entry.id, ...(apiKey ? { apiKey } : {}) });
    delete providerEnvDrafts[entry.id];
    delete providerKeyDrafts[entry.id];
    providerConnectErrors[entry.id] = null;
    if (expandedKeyProviderId.value === entry.id) {
      expandedKeyProviderId.value = null;
    }
    void loadConnectCatalog();
    emit('provider-connected', result);
  } catch (err) {
    // Preserve typed key draft and show error cleanly
    providerConnectErrors[entry.id] =
      err instanceof Error ? err.message : `连接 ${entry.label} 失败`;
  } finally {
    connectingProviderId.value = null;
  }
}

// ── Advanced / Manual Form Helpers ────────────────────────────────────────

function resetApiForm(): void {
  apiForm.kind = 'openai-compatible';
  apiForm.label = '';
  apiForm.baseUrl = '';
  apiForm.model = '';
  apiForm.authMode = canStoreSecrets.value ? 'apiKey' : 'envName';
  apiForm.apiKey = '';
  apiForm.envName = '';
  customGatewayMoreOpen.value = false;
}

function resetRunnerForm(): void {
  runnerForm.kind = '';
  runnerForm.label = '';
  runnerForm.model = '';
  runnerForm.profileDir = '';
}

function cancelEditConnection(): void {
  editingConnectionId.value = null;
  editingConnectionLabel.value = '';
  editingHasStoredKey.value = false;
  editingHadEnvName.value = false;
  editingOriginalBaseUrl.value = '';
  editingClearCredential.value = false;
  connFormError.value = null;
  magpieNotice.value = null;
  resetApiForm();
  resetRunnerForm();
}

function cancelEditGroup(): void {
  editingGroupId.value = null;
  editingGroupLabel.value = '';
  groupFormError.value = null;
  groupForm.label = '';
  groupForm.model = '';
  groupForm.connectionIds = [];
}

function selectFormTab(tab: FormTab): void {
  if (connFormTab.value === tab) {
    return;
  }
  if (editingConnectionId.value) {
    cancelEditConnection();
  }
  if (editingGroupId.value && tab !== 'group') {
    cancelEditGroup();
  }
  connFormTab.value = tab;
}

async function startEditConnection(conn: Connection): Promise<void> {
  if (!canEditConnection(conn) || loadingEditId.value) {
    return;
  }
  loadingEditId.value = conn.id;
  connFormError.value = null;
  magpieNotice.value = null;
  try {
    const cfg = await shiftApi.getConnectionConfig(conn.id);
    if (editingGroupId.value) {
      cancelEditGroup();
    }
    editingConnectionId.value = cfg.id;
    editingConnectionLabel.value = cfg.label || conn.label;
    editingHasStoredKey.value = Boolean(cfg.hasStoredKey);
    editingHadEnvName.value = Boolean(cfg.envName);
    editingOriginalBaseUrl.value = cfg.baseUrl ?? '';
    editingClearCredential.value = false;
    advancedOpen.value = true;

    if (isApiConnectionKind(cfg.kind)) {
      connFormTab.value = 'api';
      apiForm.kind = cfg.kind;
      apiForm.label = cfg.label;
      apiForm.baseUrl = cfg.baseUrl ?? '';
      apiForm.model = cfg.model ?? '';
      apiForm.authMode = cfg.envName || !canStoreSecrets.value ? 'envName' : 'apiKey';
      apiForm.apiKey = '';
      apiForm.envName = cfg.envName ?? '';
      customGatewayMoreOpen.value = true;
    } else {
      connFormTab.value = 'runner';
      runnerForm.kind = cfg.kind as OfficialRunnerKind;
      runnerForm.label = cfg.label;
      runnerForm.model = cfg.model ?? '';
      runnerForm.profileDir =
        cfg.kind === 'codex' || cfg.kind === 'claude' ? (cfg.profileDir ?? '') : '';
    }
  } catch (err) {
    emit('toast', err instanceof Error ? err.message : '读取连接配置失败', 'fail');
  } finally {
    loadingEditId.value = null;
  }
}

function startEditGroup(groupConnId: string): void {
  const group = groupById.value.get(groupConnId);
  if (!group) {
    return;
  }
  if (editingConnectionId.value) {
    cancelEditConnection();
  }
  advancedOpen.value = true;
  connFormTab.value = 'group';
  editingGroupId.value = group.id;
  editingGroupLabel.value = group.label;
  groupFormError.value = null;
  groupForm.label = group.label;
  groupForm.model = group.model;
  groupForm.connectionIds = [...group.connectionIds];
  for (const cid of group.connectionIds) {
    emit('browse-catalog', cid);
  }
}

async function handleDiscoverMagpie(): Promise<void> {
  if (discoveringMagpie.value || !canDiscoverMagpie.value) {
    return;
  }
  discoveringMagpie.value = true;
  connFormError.value = null;
  magpieNotice.value = null;
  try {
    const result = await shiftApi.discoverMagpie();
    apiForm.kind = 'openai-compatible';
    apiForm.baseUrl = result.baseUrl;
    magpieNotice.value = result.version
      ? `已发现本机 Magpie (${result.version})，已填入 OpenAI 兼容协议与地址。`
      : '已发现本机 Magpie，已填入 OpenAI 兼容协议与地址。';
  } catch (err) {
    // Preserve all existing draft values when discovery fails
    connFormError.value = err instanceof Error ? err.message : '未发现本机 Magpie 服务';
  } finally {
    discoveringMagpie.value = false;
  }
}

async function loadProviders(): Promise<void> {
  if (providersLoading.value) {
    return;
  }
  providersLoading.value = true;
  providersError.value = null;
  try {
    const list = await shiftApi.getConnectionProviders();
    providers.value = Array.isArray(list) ? list : [];
    providersLoaded.value = true;
  } catch (err) {
    providersError.value = err instanceof Error ? err.message : '读取参考文档列表失败';
  } finally {
    providersLoading.value = false;
  }
}

async function loadGroups(): Promise<void> {
  groupsError.value = null;
  try {
    const list = await shiftApi.getConnectionGroups();
    connectionGroups.value = Array.isArray(list) ? list : [];
  } catch (err) {
    groupsError.value = err instanceof Error ? err.message : '读取路由分组失败';
  }
}

async function openProviderDocs(guide: ConnectionProviderGuide): Promise<void> {
  if (!isSafeHttpUrl(guide.docs)) {
    return;
  }
  if (window.shiftDesktop?.openExternal) {
    try {
      const ok = await window.shiftDesktop.openExternal(guide.docs);
      if (!ok) {
        emit('toast', '未能打开外部文档地址', 'fail');
      }
    } catch (err) {
      emit('toast', err instanceof Error ? err.message : '打开外部文档失败', 'fail');
    }
    return;
  }
  window.open(guide.docs, '_blank', 'noopener,noreferrer');
}

async function copyProviderDocs(guide: ConnectionProviderGuide): Promise<void> {
  try {
    await navigator.clipboard.writeText(guide.docs);
    copiedDocId.value = guide.id;
    setTimeout(() => {
      if (copiedDocId.value === guide.id) {
        copiedDocId.value = null;
      }
    }, 1600);
  } catch {
    emit('toast', '复制文档地址失败', 'fail');
  }
}

function applyGuideProtocol(kind: string): void {
  if (!editingConnectionId.value && isApiConnectionKind(kind)) {
    apiForm.kind = kind;
  }
}

async function pickAccountProfile(): Promise<void> {
  try {
    const result = await requestApi<{ path: string | null }>('/api/connections/pick-profile', {
      method: 'POST',
      body: '{}',
    });
    if (result.path) {
      runnerForm.profileDir = result.path;
    }
  } catch (e) {
    connFormError.value = e instanceof Error ? e.message : '无法选择账户目录';
  }
}

function handleRunnerKindChange(kind: OfficialRunnerKind): void {
  if (editingConnectionId.value) {
    return;
  }
  const names: Record<OfficialRunnerKind, string> = {
    codex: 'Codex',
    claude: 'Claude',
    antigravity: 'Antigravity',
    opencode: 'OpenCode',
  };
  const prevDefault = runnerForm.kind ? names[runnerForm.kind] : '';
  runnerForm.profileDir = '';
  runnerForm.kind = kind;
  if (!runnerForm.label.trim() || runnerForm.label === prevDefault) {
    runnerForm.label = names[kind];
  }
}

function toggleGroupMember(connectionId: string): void {
  const idx = groupForm.connectionIds.indexOf(connectionId);
  if (idx === -1) {
    groupForm.connectionIds.push(connectionId);
    emit('browse-catalog', connectionId);
  } else {
    groupForm.connectionIds.splice(idx, 1);
  }
}

function moveGroupMember(index: number, delta: -1 | 1): void {
  const target = index + delta;
  if (index < 0 || target < 0 || target >= groupForm.connectionIds.length) {
    return;
  }
  const next = [...groupForm.connectionIds];
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved);
  groupForm.connectionIds = next;
}

function removeGroupMember(connectionId: string): void {
  groupForm.connectionIds = groupForm.connectionIds.filter((id) => id !== connectionId);
}

function refreshSelectedGroupCatalogs(): void {
  for (const cid of groupForm.connectionIds) {
    emit('retry-catalog', cid);
  }
}

function handleCredentialInput(): void {
  if (editingClearCredential.value) {
    editingClearCredential.value = false;
  }
}

async function submitConnectionForm(): Promise<void> {
  if (connSubmitting.value) {
    return;
  }
  connFormError.value = null;
  connSubmitting.value = true;

  try {
    let saved: Connection;
    const isEditing = Boolean(editingConnectionId.value);

    if (connFormTab.value === 'runner') {
      if (!runnerForm.label.trim() || !runnerForm.kind) {
        connFormError.value = '请选择运行器并填写连接名称';
        connSubmitting.value = false;
        return;
      }
      const allowProfile = runnerForm.kind === 'codex' || runnerForm.kind === 'claude';
      const payload = {
        kind: runnerForm.kind,
        label: runnerForm.label.trim(),
        model: runnerForm.model.trim() || undefined,
        profileDir: allowProfile && runnerForm.profileDir.trim() ? runnerForm.profileDir.trim() : undefined,
      };
      saved = isEditing
        ? await shiftApi.updateConnectionConfig(editingConnectionId.value!, payload)
        : await shiftApi.createConnection(payload);
    } else {
      const cleanBaseUrl = apiForm.baseUrl.trim();
      const resolvedLabel = apiForm.label.trim() || deriveLabelFromUrl(cleanBaseUrl);
      if (!apiForm.kind || !cleanBaseUrl || !resolvedLabel) {
        connFormError.value = '请填写有效的 API 根地址';
        connSubmitting.value = false;
        return;
      }
      const hasNewApiKey = canStoreSecrets.value && apiForm.authMode === 'apiKey' && apiForm.apiKey.trim().length > 0;
      const hasNewEnvName = apiForm.authMode === 'envName' && apiForm.envName.trim().length > 0;
      const clearCred = isEditing && editingClearCredential.value;
      if (!clearCred && hasNewEnvName && !validEnvName(apiForm.envName.trim())) {
        connFormError.value = t('请只填写环境变量名，切勿粘贴密钥。', 'Enter only the variable name. Never paste a key here.');
        connSubmitting.value = false;
        return;
      }

      if (
        isEditing &&
        baseUrlChangedWithCredential.value &&
        !clearCred &&
        !hasNewApiKey &&
        !hasNewEnvName
      ) {
        connFormError.value = '更改 API 根地址时，请重新填写凭据或勾选“清除已保存的凭据”';
        connSubmitting.value = false;
        return;
      }

      const payload = {
        kind: apiForm.kind,
        label: resolvedLabel,
        baseUrl: cleanBaseUrl,
        ...(apiForm.model.trim() ? { model: apiForm.model.trim() } : {}),
        ...(clearCred
          ? { clearCredential: true }
          : {
              ...(hasNewApiKey ? { apiKey: apiForm.apiKey.trim() } : {}),
              ...(hasNewEnvName ? { envName: apiForm.envName.trim() } : {}),
            }),
      };

      if (!isEditing) {
        const result = await requestApi<ConnectProviderResult>('/api/connect?new=1', {
          method:'POST', body:JSON.stringify(payload),
        });
        resetApiForm();
        emit('provider-connected', result);
        return;
      }
      saved = await shiftApi.updateConnectionConfig(editingConnectionId.value!, payload);
    }

    if (isEditing) {
      cancelEditConnection();
    } else {
      magpieNotice.value = null;
      if (connFormTab.value === 'runner') {
        resetRunnerForm();
      } else {
        resetApiForm();
      }
    }

    void loadConnectCatalog();
    emit('connection-saved', saved);
    if (!saved.available) {
      connFormError.value = t('连接已保存，暂时不可用。请检查客户端安装状态或确认环境变量已设置，并重启 Shift 服务。', 'Saved, but the connection is unavailable. Check the client or environment variable and restart the Shift service.');
      return;
    }
    advancedOpen.value = false;
    manageExistingOpen.value = true;
    emit(
      'toast',
      isEditing
        ? `已更新连接 ${saved.label}`
        : `已保存连接 ${saved.label}，可获取目录或选择模型`,
      'done',
    );
  } catch (err) {
    connFormError.value = err instanceof Error ? err.message : '保存连接失败';
  } finally {
    connSubmitting.value = false;
  }
}

async function submitGroupForm(): Promise<void> {
  if (groupSubmitting.value) {
    return;
  }
  groupFormError.value = null;

  const validMembers = groupForm.connectionIds.filter((id) =>
    apiConnections.value.some((c) => c.id === id),
  );
  if (!groupForm.label.trim() || !groupForm.model.trim()) {
    groupFormError.value = '请填写分组名称与固定模型 ID';
    return;
  }
  if (validMembers.length < 2) {
    groupFormError.value = '请至少选择 2 个不同的兼容 API 端点';
    return;
  }

  groupSubmitting.value = true;
  const targetGroupId = editingGroupId.value;
  try {
    const payload = {
      label: groupForm.label.trim(),
      model: groupForm.model.trim(),
      connectionIds: validMembers,
    };
    const saved = targetGroupId
      ? await shiftApi.updateConnectionGroup(targetGroupId, payload)
      : await shiftApi.createConnectionGroup(payload);

    cancelEditGroup();
    advancedOpen.value = false;
    manageExistingOpen.value = true;
    await loadGroups();
    emit('groups-changed');
    emit(
      'toast',
      targetGroupId ? `已更新路由分组 ${saved.label}` : `已创建路由分组 ${saved.label}`,
      'done',
    );
  } catch (err) {
    groupFormError.value =
      err instanceof Error
        ? err.message
        : targetGroupId
          ? '更新路由分组失败'
          : '创建路由分组失败';
  } finally {
    groupSubmitting.value = false;
  }
}

function canDeleteConnection(c: Connection): boolean {
  if (isBuiltinNativeConnection(c) || isRoutingGroupKind(c.kind) || c.kind === 'external') {
    return false;
  }
  return true;
}

function clearDeleteState(): void {
  confirmingDeleteTarget.value = null;
  for (const key of Object.keys(deleteErrors)) {
    delete deleteErrors[key];
  }
}

function requestDelete(kind: 'connection' | 'group', id: string): void {
  if (deletingTargetId.value) {
    return;
  }
  deleteErrors[id] = null;
  confirmingDeleteTarget.value = { kind, id };
}

async function executeDeleteConnection(conn: Connection): Promise<void> {
  if (!canDeleteConnection(conn) || deletingTargetId.value) {
    return;
  }
  deletingTargetId.value = conn.id;
  deleteErrors[conn.id] = null;
  try {
    await shiftApi.deleteConnection(conn.id);
    confirmingDeleteTarget.value = null;
    delete deleteErrors[conn.id];
    if (editingConnectionId.value === conn.id) {
      cancelEditConnection();
    }
    groupForm.connectionIds = groupForm.connectionIds.filter((id) => id !== conn.id);
    void loadConnectCatalog();
    await loadGroups();
    emit('connection-deleted', conn.id);
    emit('toast', `已删除连接 ${conn.label}`, 'done');
  } catch (err) {
    confirmingDeleteTarget.value = null;
    const message = err instanceof Error ? err.message : '删除连接失败';
    deleteErrors[conn.id] = message;
    emit('toast', message, 'fail');
  } finally {
    deletingTargetId.value = null;
  }
}

async function executeDeleteGroup(groupConn: Connection): Promise<void> {
  if (!isRoutingGroupKind(groupConn.kind) || deletingTargetId.value) {
    return;
  }
  deletingTargetId.value = groupConn.id;
  deleteErrors[groupConn.id] = null;
  try {
    await shiftApi.deleteConnectionGroup(groupConn.id);
    confirmingDeleteTarget.value = null;
    delete deleteErrors[groupConn.id];
    if (editingGroupId.value === groupConn.id) {
      cancelEditGroup();
    }
    await loadGroups();
    emit('connection-deleted', groupConn.id);
    emit('toast', `已删除路由分组 ${groupConn.label}`, 'done');
  } catch (err) {
    confirmingDeleteTarget.value = null;
    const message = err instanceof Error ? err.message : '删除路由分组失败';
    deleteErrors[groupConn.id] = message;
    emit('toast', message, 'fail');
  } finally {
    deletingTargetId.value = null;
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) {
      clearDeleteState();
    }
  },
);

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) {
      keyRevealProviderId.value = null;
      apiKeyVisible.value = false;
      expandedKeyProviderId.value = null;
      cancelEditConnection();
      cancelEditGroup();
      advancedOpen.value = false;
      returnElement = null;
      visibleCount.value = 8;
      catalogQuery.value = '';
      catalogFilter.value = 'all';
      for (const drafts of [providerKeyDrafts, providerEnvDrafts, providerConnectErrors]) {
        for (const key of Object.keys(drafts)) delete drafts[key];
      }
    }
  },
);

watch(canStoreSecrets, (available) => {
  if (!available) {
    apiForm.apiKey = '';
    apiKeyVisible.value = false;
    apiForm.authMode = 'envName';
  } else if (!apiForm.envName && !editingHadEnvName.value) {
    apiForm.authMode = 'apiKey';
  }
});

// ── Persistent Permission Rules (Deny > Ask > Allow) ─────────────────────

const permissionRules = ref<PermissionRule[]>([]);
const permissionRulesLoading = ref(false);
const permissionRuleSubmitting = ref(false);
const permissionRuleError = ref<string | null>(null);
const newRuleEffect = ref<PermissionRuleEffect>('allow');
const newRuleScope = ref<PermissionRuleScope>('workspace');
const newRulePattern = ref('');

function effectLabel(effect: PermissionRuleEffect): string {
  if (effect === 'deny') return t('拦截', 'Block');
  if (effect === 'ask') return t('询问', 'Ask');
  return t('允许', 'Allow');
}

function effectTone(effect: PermissionRuleEffect): 'fail' | 'wait' | 'done' {
  if (effect === 'deny') return 'fail';
  if (effect === 'ask') return 'wait';
  return 'done';
}

async function loadPermissionRules(): Promise<void> {
  permissionRulesLoading.value = true;
  permissionRuleError.value = null;
  try {
    permissionRules.value = await shiftApi.listPermissionRules(props.workspacePath ?? null);
  } catch (err) {
    permissionRuleError.value = err instanceof Error ? err.message : '加载权限规则失败';
  } finally {
    permissionRulesLoading.value = false;
  }
}

async function handleAddPermissionRule(): Promise<void> {
  const pattern = newRulePattern.value.trim();
  if (!pattern || permissionRuleSubmitting.value) return;
  permissionRuleSubmitting.value = true;
  permissionRuleError.value = null;
  try {
    const scope: PermissionRuleScope =
      newRuleScope.value === 'workspace' && props.workspacePath ? 'workspace' : 'global';
    await shiftApi.addPermissionRule({
      effect: newRuleEffect.value,
      pattern,
      scope,
      workspacePath: scope === 'workspace' ? props.workspacePath : null,
    });
    newRulePattern.value = '';
    await loadPermissionRules();
    emit('toast', `已添加${effectLabel(newRuleEffect.value)}规则`, 'done');
  } catch (err) {
    const message = err instanceof Error ? err.message : '添加规则失败';
    permissionRuleError.value = message;
    emit('toast', message, 'fail');
  } finally {
    permissionRuleSubmitting.value = false;
  }
}

async function handleDeletePermissionRule(rule: PermissionRule): Promise<void> {
  try {
    await shiftApi.deletePermissionRule(rule.id);
    permissionRules.value = permissionRules.value.filter((r) => r.id !== rule.id);
    emit('toast', '已移除权限规则', 'neutral');
  } catch (err) {
    emit('toast', err instanceof Error ? err.message : '移除规则失败', 'fail');
  }
}

watch(
  () => props.open && props.page === 'execution',
  (isExecOpen) => {
    if (!isExecOpen) return;
    newRuleScope.value = props.workspacePath ? 'workspace' : 'global';
    void loadPermissionRules();
  },
  { immediate: true },
);

function findConfiguredConnectionForEntry(entry: ConnectCatalogEntry): Connection | null {
  return (
    props.connections.find(
      (c) =>
        c.id === entry.id ||
        c.id === entry.id.replace(/^api:/, '') ||
        c.label.toLowerCase() === entry.label.toLowerCase(),
    ) ?? null
  );
}

function handleModalKeydown(e: KeyboardEvent): void {
  if (e.key === 'Tab') {
    const dialog = e.currentTarget as HTMLElement;
    const items = [...dialog.querySelectorAll<HTMLElement>('input:not(:disabled),select:not(:disabled),button:not(:disabled),a[href],summary,textarea:not(:disabled)')]
      .filter(el => el.tabIndex >= 0 && el.getClientRects().length);
    const first = items[0], last = items.at(-1);
    if (first && last && document.activeElement === (e.shiftKey ? first : last)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
    return;
  }
  if (e.key !== 'Escape' || e.isComposing) return;
  if (advancedOpen.value) {
    e.preventDefault();
    e.stopPropagation();
    returnToCatalog();
    return;
  }
  if (expandedKeyProviderId.value) {
    e.preventDefault();
    e.stopPropagation();
    const id = expandedKeyProviderId.value;
    expandedKeyProviderId.value = null;
    keyRevealProviderId.value = null;
    providerConnectErrors[id] = null;
    document.getElementById('provider-' + id)?.focus();
    return;
  }
  if (confirmingDeleteTarget.value) {
    e.preventDefault();
    e.stopPropagation();
    confirmingDeleteTarget.value = null;
  }
}

watch(
  () => props.open && props.page==='connections',
  (isOpen) => {
    if (!isOpen) {
      return;
    }
    keyRevealProviderId.value = null;
    apiKeyVisible.value = false;
    clearDeleteState();
    manageExistingOpen.value = false;
    void loadConnectCatalog();
    void loadGroups();
    if (advancedOpen.value && !providersLoaded.value && !providersLoading.value) {
      void loadProviders();
    }
    void nextTick(() => {
      catalogSearchInputRef.value?.focus({ preventScroll: true });
    });
  },
);

watch(advancedOpen, (isOpen) => {
  if (isOpen) {
    returnElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    returnScrollTop = modalBody.value?.scrollTop ?? 0;
    keyRevealProviderId.value = null;
    apiKeyVisible.value = false;
    expandedKeyProviderId.value = null;
    focusForm();
  }
  if (isOpen && !providersLoaded.value && !providersLoading.value) {
    void loadProviders();
  }
});
</script>

<template>
  <Teleport to="body">
    <Transition name="modal-fade">
      <div
        v-if="open"
        class="modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="conn-modal-title"
        @click.self="emit('close')"
        @keydown="handleModalKeydown"
      >
        <div class="modal-card connections-modal">
          <div class="modal-head">
            <div class="conn-heading">
              <button v-if="advancedOpen" type="button" class="icon-btn interactive" :disabled="connSubmitting || groupSubmitting"
                :aria-label="t('返回模型与连接', 'Back to connections')" @click="returnToCatalog">
                <ArrowLeft :size="18" aria-hidden="true" />
              </button>
              <h2 id="conn-modal-title" class="modal-title">
                {{ advancedOpen
                  ? editingConnectionId ? t('编辑连接', 'Edit connection') + ' · ' + editingConnectionLabel
                    : editingGroupId ? t('编辑账户组', 'Edit account group') + ' · ' + editingGroupLabel
                    : t('添加连接', 'Add connection')
                  : page === 'connections' && !selectedModel ? t('连接模型', 'Connect a model') : t('设置', 'Settings') }}
              </h2>
            </div>
            <button
              type="button"
              class="icon-btn interactive"
              :aria-label="t('关闭设置', 'Close settings')"
              @click="emit('close')"
            >
              <X :size="18" aria-hidden="true" />
            </button>
          </div>

          <nav v-if="!advancedOpen" class="settings-tabs" :aria-label="t('设置分类', 'Settings sections')">
            <button type="button" :aria-pressed="page==='execution'" @click="emit('page','execution')">{{ t('执行与审批', 'Execution & Safety') }}</button>
            <button type="button" :aria-pressed="page==='connections'" @click="emit('page','connections')">{{ t('模型与连接', 'Models & Connections') }}</button>
          </nav>
          <Transition name="pane-fade" mode="out-in">
          <div v-if="page==='execution'" key="execution" class="modal-body execution-settings">
            <div class="exec-row">
              <div class="exec-row-copy">
                <label for="execution-mode" class="exec-heading">{{ t('执行模式', 'Execution Mode') }}</label>
                <p class="exec-sub">{{ t('在输入栏可随时按', 'Press') }} <code class="exec-code">Shift+Tab</code> {{ t('快速切换执行与只读规划。', 'in the composer to toggle Run vs. Read-Only Plan.') }}</p>
              </div>
              <select id="execution-mode" class="exec-select" :value="executionMode" @change="emit('executionMode',($event.target as HTMLSelectElement).value as 'normal'|'plan')">
                <option value="normal">{{ t('执行任务', 'Run Tasks') }}</option><option value="plan">{{ t('只读规划', 'Plan Only') }}</option>
              </select>
            </div>

            <div class="exec-policy-section">
              <div class="exec-policy-head">
                <span class="exec-heading">{{ t('默认审批策略', 'Default Approval Policy') }}</span>
                <span class="exec-shortcut mono">Ctrl+Shift+A</span>
              </div>
              <div class="exec-policy-cards" role="radiogroup" :aria-label="t('审批策略', 'Approval Policy')">
                <button
                  type="button"
                  role="radio"
                  class="exec-policy-card interactive"
                  :aria-checked="approvalPolicy === 'ask'"
                  :class="{ 'exec-policy-card--active': approvalPolicy === 'ask' }"
                  @click="emit('approvalPolicy', 'ask')"
                >
                  <div class="exec-policy-card-top">
                    <span class="exec-policy-name">{{ t('更改前询问', 'Ask before changes') }}</span>
                    <Check v-if="approvalPolicy === 'ask'" :size="14" class="exec-policy-check" aria-hidden="true" />
                  </div>
                  <span class="exec-policy-desc">{{ t('常用只读操作自动执行。修改文件或执行其他命令前先询问。', 'Allow common read-only actions. Ask before edits and other commands.') }}</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  class="exec-policy-card interactive"
                  :aria-checked="approvalPolicy === 'auto-edit'"
                  :class="{ 'exec-policy-card--active': approvalPolicy === 'auto-edit' }"
                  @click="emit('approvalPolicy', 'auto-edit')"
                >
                  <div class="exec-policy-card-top">
                    <span class="exec-policy-name">{{ t('自动编辑', 'Auto-Edit') }}</span>
                    <span class="conn-chip" data-tone="done">{{ t('推荐', 'Recommended') }}</span>
                    <Check v-if="approvalPolicy === 'auto-edit'" :size="14" class="exec-policy-check" aria-hidden="true" />
                  </div>
                  <span class="exec-policy-desc">{{ t('可修改项目文件、运行常用测试和构建。执行其他命令前询问。', 'Allow project edits and common tests and builds. Ask before other commands.') }}</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  class="exec-policy-card interactive"
                  :aria-checked="approvalPolicy === 'auto'"
                  :class="{ 'exec-policy-card--active': approvalPolicy === 'auto' }"
                  @click="emit('approvalPolicy', 'auto')"
                >
                  <div class="exec-policy-card-top">
                    <span class="exec-policy-name">{{ t('全自动', 'Full Auto') }}</span>
                    <ShieldCheck :size="13" class="exec-policy-shield" aria-hidden="true" />
                    <Check v-if="approvalPolicy === 'auto'" :size="14" class="exec-policy-check" aria-hidden="true" />
                  </div>
                  <span class="exec-policy-desc">{{ t('自动修改文件并运行常规命令。仅在信任项目时使用。', 'Allow edits and routine commands. Use only for projects you trust.') }}</span>
                </button>
              </div>
              <div class="exec-guardrail-box">
                <ShieldAlert :size="14" class="exec-guardrail-icon" aria-hidden="true" />
                <p class="exec-guardrail-copy">
                  {{ executionMode === 'plan'
                    ? t('当前为只读规划。审批设置在切回执行任务后生效。', 'Plan Only is active. Approval settings apply when you return to Run Tasks.')
                    : t('高风险操作仍受保护。已保存的权限规则优先于默认设置。', 'High-risk actions remain protected. Saved rules take priority over these defaults.') }}
                </p>
              </div>
            </div>

            <details class="exec-rules-disclosure">
              <summary>
                {{ t('高级权限规则', 'Advanced permission rules') }}
                <span v-if="permissionRules.length"> · {{ permissionRules.length }}</span>
              </summary>
              <div class="exec-rules-section">
                <div class="exec-policy-head">
                  <span class="exec-shortcut">{{ t('优先执行拦截规则，再处理询问和允许。', 'Block rules take priority, followed by Ask and Allow.') }}</span>
                </div>
                <p class="exec-sub">
                  {{ t('可按命令前缀或文件路径设置规则。审批时选择「始终允许」的规则也会显示在这里。', 'Match a command prefix or a file path. Rules saved with Always Allow appear here too.') }}
                </p>

                <form class="exec-rule-form" @submit.prevent="handleAddPermissionRule">
                  <select
                    v-model="newRuleEffect"
                    class="exec-select exec-rule-effect"
                    aria-label="规则动作"
                  >
                    <option value="allow">{{ effectLabel('allow') }}</option>
                    <option value="ask">{{ effectLabel('ask') }}</option>
                    <option value="deny">{{ effectLabel('deny') }}</option>
                  </select>
                  <input
                    v-model="newRulePattern"
                    type="text"
                    class="exec-rule-input mono"
                    placeholder="run_command(npm run dev *)"
                    aria-label="权限规则表达式"
                    autocomplete="off"
                    spellcheck="false"
                  />
                  <select
                    v-if="workspacePath"
                    v-model="newRuleScope"
                    class="exec-select exec-rule-scope"
                    aria-label="作用范围"
                  >
                    <option value="workspace">{{ t('当前项目', 'Project') }}</option>
                    <option value="global">{{ t('全局', 'Global') }}</option>
                  </select>
                  <span v-else class="exec-sub">{{ t('全局', 'Global') }}</span>
                  <button
                    type="submit"
                    class="btn btn-secondary interactive exec-rule-add-btn"
                    :disabled="permissionRuleSubmitting || !newRulePattern.trim()"
                  >
                    <Plus :size="13" aria-hidden="true" />
                    <span>{{ t('添加', 'Add') }}</span>
                  </button>
                </form>

                <div v-if="permissionRuleError" class="conn-card-error" role="alert">
                  {{ permissionRuleError }}
                </div>

                <div v-if="permissionRulesLoading && permissionRules.length === 0" class="exec-rules-empty">
                  {{ t('正在读取权限规则…', 'Loading rules…') }}
                </div>
                <div v-else-if="permissionRules.length === 0" class="exec-rules-empty">
                  {{ t('暂无自定义规则。', 'No saved rules.') }}
                </div>
                <div v-else class="exec-rules-list" role="list" aria-label="已配置的权限规则">
                  <div
                    v-for="rule in permissionRules"
                    :key="rule.id"
                    role="listitem"
                    class="exec-rule-row"
                  >
                    <span class="conn-chip" :data-tone="effectTone(rule.effect)">
                      {{ effectLabel(rule.effect) }}
                    </span>
                    <span class="exec-rule-pattern mono">{{ rule.pattern }}</span>
                    <span class="exec-rule-scope-tag">
                      {{ rule.scope === 'workspace' ? t('项目', 'Project') : t('全局', 'Global') }}
                    </span>
                    <button
                      type="button"
                      class="icon-btn interactive exec-rule-del"
                      :aria-label="t('删除规则 ', 'Delete rule ') + rule.pattern"
                      title="移除规则"
                      @click="handleDeletePermissionRule(rule)"
                    >
                      <Trash2 :size="13" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            </details>
          </div>
          <div v-else key="connections" ref="modalBody" class="modal-body">
            <!-- ── 1. Primary Compact Searchable Provider Picker ──────── -->
            <section v-show="!advancedOpen" class="connect-picker" :aria-label="t('快速连接服务商', 'Connect a provider')">
              <div class="catalog-actions">
              <div class="connect-search-bar">
                <Search :size="15" class="connect-search-icon" aria-hidden="true" />
                <input
                  ref="catalogSearchInputRef"
                  v-model="catalogQuery"
                  type="text"
                  class="connect-search-input"
                  :placeholder="t('搜索服务商、客户端或本地模型', 'Search providers, clients or local models')"
                  :aria-label="t('搜索服务商或本机客户端', 'Search providers and local clients')"
                  autocomplete="off"
                  spellcheck="false"
                />
                <button
                  v-if="catalogQuery.length > 0"
                  type="button"
                  class="icon-btn interactive connect-search-clear"
                  :aria-label="t('清空搜索', 'Clear search')"
                  @click="
                    catalogQuery = '';
                    catalogSearchInputRef?.focus();
                  "
                >
                  <X :size="14" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  class="icon-btn interactive connect-search-clear"
                  :disabled="catalogLoading"
                  :title="t('刷新可连接列表', 'Refresh available providers')"
                  :aria-label="t('刷新可连接列表', 'Refresh available providers')"
                  @click="loadConnectCatalog"
                >
                  <RefreshCw :size="14" aria-hidden="true" />
                </button>
              </div>

              <button ref="addGatewayRef" type="button" class="btn btn-secondary interactive add-gateway"
                :disabled="!!connectingProviderId" @click="openCustomGateway">
                <Plus :size="15" aria-hidden="true" />{{ t('自定义连接', 'Custom connection') }}
              </button>
              </div>
              <div v-if="catalogEntries.length > 0" class="connect-filter-bar" role="tablist" :aria-label="t('连接类型筛选', 'Filter connections')">
                <button
                  type="button"
                  role="tab"
                  class="connect-filter-pill interactive"
                  :aria-selected="catalogFilter === 'all'"
                  :class="{ 'connect-filter-pill--active': catalogFilter === 'all' }"
                  @click="catalogFilter = 'all'"
                >
                  {{ t('全部', 'All') }} <span class="mono">{{ catalogFilterCounts.all }}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  class="connect-filter-pill interactive"
                  :aria-selected="catalogFilter === 'native'"
                  :class="{ 'connect-filter-pill--active': catalogFilter === 'native' }"
                  @click="catalogFilter = 'native'"
                >
                  {{ t('本机订阅 / 本地', 'Clients & local') }} <span class="mono">{{ catalogFilterCounts.native }}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  class="connect-filter-pill interactive"
                  :aria-selected="catalogFilter === 'api'"
                  :class="{ 'connect-filter-pill--active': catalogFilter === 'api' }"
                  @click="catalogFilter = 'api'"
                >
                  {{ t('API 服务商', 'API') }} <span class="mono">{{ catalogFilterCounts.api }}</span>
                </button>
                <button
                  v-if="catalogFilterCounts.configured > 0 || catalogFilter === 'configured'"
                  type="button"
                  role="tab"
                  class="connect-filter-pill interactive"
                  :aria-selected="catalogFilter === 'configured'"
                  :class="{ 'connect-filter-pill--active': catalogFilter === 'configured' }"
                  @click="catalogFilter = 'configured'"
                >
                  {{ t('已配置', 'Configured') }} <span class="mono">{{ catalogFilterCounts.configured }}</span>
                </button>
              </div>

              <div v-if="catalogError" class="conn-card-error connect-catalog-err" role="alert">
                <span>{{ catalogError }}</span>
                <button
                  type="button"
                  class="btn btn-ghost interactive conn-mini-btn"
                  @click="loadConnectCatalog"
                >
                  {{ t('重试', 'Retry') }}
                </button>
              </div>

              <div v-else-if="catalogLoading && catalogEntries.length === 0" class="conn-empty connect-list-pad">
                {{ t('正在检测本机客户端与服务商…', 'Checking local clients and providers…') }}
              </div>

              <div v-else-if="filteredCatalog.length === 0" class="conn-empty connect-list-pad">
                {{ catalogQuery.trim() ? t('没有匹配的服务商。', 'No matching providers.') : t('当前分类下暂无条目。', 'No services in this category.') }}
                <button v-if="catalogFilter !== 'all' && catalogFilterCounts.all" type="button" class="btn btn-ghost interactive conn-mini-btn" @click="catalogFilter = 'all'">
                  {{ t('查看全部匹配项', 'Show all matches') }}
                </button>
                <button v-else type="button" class="btn btn-ghost interactive conn-mini-btn" @click="openCustomGateway">
                  {{ t('添加自定义服务', 'Add a custom provider') }}
                </button>
              </div>

              <div v-else class="connect-catalog-list" role="list" :aria-label="t('服务商列表', 'Providers')">
                <div
                  v-for="entry in visibleCatalog"
                  :key="entry.id"
                  role="listitem"
                  class="connect-item"
                  :class="{
                    'connect-item--expanded': expandedKeyProviderId === entry.id,
                    'connect-item--configured': entry.configured,
                  }"
                >
                  <div class="connect-row">
                    <button
                      type="button"
                      :id="'provider-' + entry.id"
                      class="connect-row-main interactive"
                      :disabled="connectingProviderId !== null || entry.installed === false"
                      :aria-expanded="entry.requiresKey ? expandedKeyProviderId === entry.id : undefined"
                      @click="handleCatalogRowClick(entry)"
                    >
                      <ProviderGlyph :kind="entry.kind" :size="16" />
                      <span class="connect-row-label">{{ entry.label }}</span>
                      <span
                        v-if="getConnectionKindLabel(entry.kind) !== entry.label"
                        class="meta-tag"
                      >{{ getConnectionKindLabel(entry.kind) }}</span>
                      <span v-if="entry.installed === false" class="conn-chip" data-tone="fail">
                        {{ t('未安装客户端', 'Client not installed') }}
                      </span>
                      <span v-else-if="entry.configured" class="conn-chip" data-tone="done">
                        <Check :size="11" aria-hidden="true" />
                        <span>{{ entry.installed ? t('已检测客户端', 'Client detected') : t('已配置', 'Configured') }}</span>
                        <template v-if="entry.modelCount > 0">
                          · {{ entry.modelCount }}
                        </template>
                      </span>
                      <span
                        v-else-if="entry.envDetected"
                        class="conn-chip"
                        data-tone="run"
                      >
                        {{ t('已检测环境变量', 'Variable detected') }}
                      </span>
                      <span
                        v-else-if="!entry.requiresKey"
                        class="conn-chip"
                        data-tone="run"
                      >
                        {{ t('本地服务', 'Local service') }}
                      </span>
                      <span class="connect-key-hint">
                        <KeyRound v-if="entry.requiresKey" :size="12" aria-hidden="true" />
                        <span v-if="connectingProviderId === entry.id">{{ t('连接中…', 'Connecting…') }}</span>
                        <span v-else-if="entry.requiresKey">{{ expandedKeyProviderId === entry.id ? t('收起', 'Collapse') : canStoreSecrets ? t('填写密钥', 'Enter key') : t('设置变量', 'Set variable') }}</span>
                        <span v-else-if="entry.installed !== false">{{ entry.configured ? t('使用', 'Use') : t('连接', 'Connect') }}</span>
                        <ChevronRight v-if="entry.installed !== false" :size="14" aria-hidden="true" />
                      </span>
                    </button>
                    <button v-if="entry.requiresKey && entry.configured && findConfiguredConnectionForEntry(entry)"
                      type="button" class="btn btn-secondary interactive conn-mini-btn"
                      :aria-label="t('使用', 'Use') + ' ' + entry.label" :disabled="!!connectingProviderId"
                      @click="emit('select-connection', findConfiguredConnectionForEntry(entry)!.id)">
                      {{ t('使用', 'Use') }}
                    </button>
                  </div>

                  <p v-if="entry.requiresKey && expandedKeyProviderId === entry.id && !canStoreSecrets" class="connect-env-note">
                    {{ t('此服务无法保存密钥。请在运行 Shift 的电脑上设置环境变量，重启 Shift 后在下方填写变量名。密钥将用于访问', 'Set an environment variable on the computer running Shift, restart Shift, then enter its name below. Your key will be used for') }}
                    <code>{{ entry.baseUrl }}</code>
                  </p>
                  <form
                    v-if="entry.requiresKey && expandedKeyProviderId === entry.id"
                    class="connect-key-form"
                    @submit.prevent="submitProviderConnect(entry)"
                  >
                    <input
                      v-if="!canStoreSecrets"
                      :id="`connect-key-${entry.id}`"
                      v-model="providerEnvDrafts[entry.id]"
                      type="text"
                      autocomplete="off"
                      spellcheck="false"
                      class="field-input mono connect-key-input"
                      :placeholder="t('环境变量名，勿粘贴密钥', 'Variable name only')"
                      :aria-label="entry.label + t(' 环境变量名', ' variable name')"
                      :disabled="connectingProviderId === entry.id"
                    />
                    <div v-else class="key-input-wrap">
                      <input
                        :id="`connect-key-${entry.id}`"
                        v-model="providerKeyDrafts[entry.id]"
                        :type="keyRevealProviderId === entry.id ? 'text' : 'password'"
                        autocomplete="off"
                        class="field-input mono connect-key-input"
                        :placeholder="t('粘贴 API Key（将通过系统凭据库加密保存）', 'Paste API key for encrypted storage')"
                        :aria-label="`${entry.label} API Key`"
                        :disabled="connectingProviderId === entry.id"
                      />
                      <button
                        type="button"
                        class="icon-btn interactive key-reveal-btn"
                        :aria-label="keyRevealProviderId === entry.id ? t('隐藏密钥', 'Hide key') : t('显示密钥', 'Show key')"
                        :title="keyRevealProviderId === entry.id ? t('隐藏密钥', 'Hide key') : t('显示密钥', 'Show key')"
                        @click="keyRevealProviderId = keyRevealProviderId === entry.id ? null : entry.id"
                      >
                        <EyeOff v-if="keyRevealProviderId === entry.id" :size="14" aria-hidden="true" />
                        <Eye v-else :size="14" aria-hidden="true" />
                      </button>
                    </div>
                    <button
                      type="submit"
                      class="btn btn-primary interactive conn-mini-btn"
                      :disabled="connectingProviderId !== null"
                    >
                      {{ connectingProviderId === entry.id ? t('连接中…', 'Connecting…') : t('连接', 'Connect') }}
                    </button>
                    <button
                      type="button"
                      class="btn btn-ghost interactive conn-mini-btn"
                      :disabled="connectingProviderId === entry.id"
                      @click="expandedKeyProviderId = null; keyRevealProviderId = null; providerConnectErrors[entry.id] = null"
                    >
                      {{ t('取消', 'Cancel') }}
                    </button>
                  </form>

                  <div
                    v-if="providerConnectErrors[entry.id]"
                    class="conn-card-error connect-row-err"
                    role="alert"
                  >
                    {{ providerConnectErrors[entry.id] }}
                  </div>
                </div>
                <div v-if="hasMoreProviders" role="listitem">
                  <button type="button" class="btn btn-ghost interactive provider-more" @click="showMoreProviders">
                    {{ t('显示更多服务商', 'More providers') }} · {{ visibleCatalog.length }} / {{ filteredCatalog.length }}
                  </button>
                </div>
              </div>
            </section>

            <!-- ── 2. Collapsed Existing Connections Management ───────── -->
            <section v-show="!advancedOpen" v-if="totalExistingCount > 0" class="conn-disclosure">
              <button
                type="button"
                class="conn-disclosure-trigger interactive"
                :aria-expanded="manageExistingOpen"
                @click="manageExistingOpen = !manageExistingOpen"
              >
                <ChevronDown
                  v-if="manageExistingOpen"
                  :size="15"
                  aria-hidden="true"
                />
                <ChevronRight v-else :size="15" aria-hidden="true" />
                <span>{{ t('管理已有连接', 'Manage connections') }}</span>
                <span class="conn-disclosure-count mono">{{ totalExistingCount }}</span>
              </button>

              <div v-if="manageExistingOpen" class="conn-disclosure-body">
                <!-- API Connections -->
                <template v-if="apiConnections.length > 0">
                  <div class="conn-section-label">{{ t('API 连接', 'API connections') }}</div>
                  <div class="conn-list">
                    <div
                      v-for="c in apiConnections"
                      :key="c.id"
                      class="conn-card"
                      :class="{
                        'conn-card--selected': selectedModel?.connectionId === c.id,
                        'conn-card--editing': editingConnectionId === c.id,
                      }"
                    >
                      <ConnectionQuota :connection-id="c.id" />
                      <div class="conn-card-main">
                        <div class="conn-card-top">
                          <span
                            class="conn-readiness-dot"
                            :data-tone="getConnectionInferenceTone(c.readiness, c.available)"
                            :title="
                              c.readiness?.lastSuccessAt
                                ? '已有成功调用记录'
                                : '尚未完成实际模型调用'
                            "
                          ></span>
                          <ProviderGlyph :kind="c.kind" :size="15" />
                          <span class="conn-card-label">{{ c.label }}</span>
                          <span class="meta-tag">{{ getConnectionKindLabel(c.kind) }}</span>
                          <span v-if="c.billing" class="meta-tag">{{ getConnectionBillingLabel(c.billing) }}</span>
                        </div>

                        <div class="conn-status-row">
                          <span
                            class="conn-chip"
                            :data-tone="getConnectionSetupMeta(c.readiness?.setup, c.available, false).tone"
                          >
                            {{ getConnectionSetupMeta(c.readiness?.setup, c.available, false).label }}
                          </span>
                          <span class="conn-chip" :data-tone="getEffectiveCatalogMeta(c).tone">
                            {{ getEffectiveCatalogMeta(c).label }}
                          </span>
                          <span
                            v-if="c.readiness?.lastSuccessAt"
                            class="conn-chip"
                            data-tone="done"
                          >
                            已验证调用
                            <template v-if="c.readiness.lastSuccessModel">
                              · {{ c.readiness.lastSuccessModel }}
                            </template>
                            · {{ formatRelativeTime(c.readiness.lastSuccessAt) }}
                          </span>
                        </div>

                        <div v-if="c.model || c.detail" class="conn-card-detail">
                          <span v-if="c.model" class="mono">{{ t('默认模型', 'Default model') }} · {{ c.model }}</span>
                          <span v-if="c.detail">{{ c.detail }}</span>
                        </div>

                        <div v-if="deleteErrors[c.id]" class="conn-card-error" role="alert">
                          {{ deleteErrors[c.id] }}
                        </div>
                        <div v-else-if="getEffectiveError(c)" class="conn-card-error" role="status">
                          {{ getEffectiveError(c) }}
                        </div>
                      </div>

                      <div class="conn-card-actions">
                        <template v-if="canDeleteConnection(c) && confirmingDeleteTarget?.kind === 'connection' && confirmingDeleteTarget.id === c.id">
                          <button
                            type="button"
                            class="btn btn-danger interactive conn-mini-btn"
                            :disabled="deletingTargetId === c.id"
                            @click="executeDeleteConnection(c)"
                          >
                            {{ deletingTargetId === c.id ? '删除中…' : '确认删除' }}
                          </button>
                          <button
                            type="button"
                            class="btn btn-ghost interactive conn-mini-btn"
                            :disabled="deletingTargetId === c.id"
                            @click="confirmingDeleteTarget = null"
                          >
                            {{ t('取消', 'Cancel') }}
                          </button>
                        </template>
                        <template v-else>
                          <button
                            v-if="canEditConnection(c)"
                            type="button"
                            class="btn btn-ghost interactive conn-mini-btn"
                            :disabled="loadingEditId === c.id || deletingTargetId !== null"
                            title="编辑此连接配置"
                            @click="startEditConnection(c)"
                          >
                            <Pencil :size="13" aria-hidden="true" />
                            <span>{{ loadingEditId === c.id ? '读取中' : '编辑' }}</span>
                          </button>
                          <button
                            type="button"
                            class="btn btn-ghost interactive conn-mini-btn"
                            :disabled="catalogs[c.id]?.status === 'loading' || deletingTargetId !== null"
                            title="重新获取此连接的模型列表"
                            @click="emit('retry-catalog', c.id)"
                          >
                            <RefreshCw :size="13" aria-hidden="true" />
                            <span>{{ catalogs[c.id]?.status === 'loading' ? '获取中' : '刷新' }}</span>
                          </button>
                          <button
                            v-if="canDeleteConnection(c)"
                            type="button"
                            class="btn btn-ghost interactive conn-mini-btn conn-delete-btn"
                            :disabled="deletingTargetId !== null"
                            title="删除此连接"
                            :aria-label="`删除连接 ${c.label}`"
                            @click="requestDelete('connection', c.id)"
                          >
                            <Trash2 :size="13" aria-hidden="true" />
                            <span>{{ t('删除', 'Delete') }}</span>
                          </button>
                          <button
                            type="button"
                            class="btn btn-secondary interactive conn-mini-btn"
                            :disabled="deletingTargetId !== null"
                            @click="emit('select-connection', c.id)"
                          >
                            {{ t('选择模型', 'Select model') }}
                          </button>
                        </template>
                      </div>
                    </div>
                  </div>
                </template>

                <!-- Routing Groups -->
                <template v-if="routingGroupConnections.length > 0">
                  <div class="conn-section-label">路由分组</div>
                  <div class="conn-list">
                    <div
                      v-for="c in routingGroupConnections"
                      :key="c.id"
                      class="conn-card"
                      :class="{
                        'conn-card--selected': selectedModel?.connectionId === c.id,
                        'conn-card--editing': editingGroupId === c.id,
                      }"
                    >
                      <div class="conn-card-main">
                        <div class="conn-card-top">
                          <span
                            class="conn-readiness-dot"
                            :data-tone="getConnectionInferenceTone(c.readiness, c.available)"
                          ></span>
                          <Layers :size="15" aria-hidden="true" />
                          <span class="conn-card-label">{{ c.label }}</span>
                          <span class="meta-tag">路由分组</span>
                          <span v-if="c.billing" class="meta-tag">{{ getConnectionBillingLabel(c.billing) }}</span>
                        </div>
                        <div class="conn-card-detail">
                          <span v-if="c.model" class="mono">固定模型: {{ c.model }}</span>
                          <span v-if="getMemberLabels(c.id).length > 0">
                            429 顺序: {{ getMemberLabels(c.id).map((lbl, idx) => `${idx + 1}. ${lbl}`).join(' → ') }}
                          </span>
                          <span v-else-if="c.detail">{{ c.detail }}</span>
                        </div>
                        <div v-if="deleteErrors[c.id]" class="conn-card-error" role="alert">
                          {{ deleteErrors[c.id] }}
                        </div>
                        <div v-else-if="getEffectiveError(c)" class="conn-card-error" role="status">
                          {{ getEffectiveError(c) }}
                        </div>
                      </div>
                      <div class="conn-card-actions">
                        <template v-if="confirmingDeleteTarget?.kind === 'group' && confirmingDeleteTarget.id === c.id">
                          <button
                            type="button"
                            class="btn btn-danger interactive conn-mini-btn"
                            :disabled="deletingTargetId === c.id"
                            @click="executeDeleteGroup(c)"
                          >
                            {{ deletingTargetId === c.id ? '删除中…' : '确认删除' }}
                          </button>
                          <button
                            type="button"
                            class="btn btn-ghost interactive conn-mini-btn"
                            :disabled="deletingTargetId === c.id"
                            @click="confirmingDeleteTarget = null"
                          >
                            {{ t('取消', 'Cancel') }}
                          </button>
                        </template>
                        <template v-else>
                          <button
                            v-if="groupById.has(c.id)"
                            type="button"
                            class="btn btn-ghost interactive conn-mini-btn"
                            :disabled="deletingTargetId !== null"
                            title="编辑分组与故障转移顺序"
                            @click="startEditGroup(c.id)"
                          >
                            <Pencil :size="13" aria-hidden="true" />
                            <span>编辑</span>
                          </button>
                          <button
                            type="button"
                            class="btn btn-ghost interactive conn-mini-btn conn-delete-btn"
                            :disabled="deletingTargetId !== null"
                            title="删除此路由分组"
                            :aria-label="`删除路由分组 ${c.label}`"
                            @click="requestDelete('group', c.id)"
                          >
                            <Trash2 :size="13" aria-hidden="true" />
                            <span>{{ t('删除', 'Delete') }}</span>
                          </button>
                          <button
                            type="button"
                            class="btn btn-secondary interactive conn-mini-btn"
                            :disabled="deletingTargetId !== null"
                            @click="emit('select-connection', c.id)"
                          >
                            {{ t('选择模型', 'Select model') }}
                          </button>
                        </template>
                      </div>
                    </div>
                  </div>
                </template>

                <div v-if="groupsError" class="conn-card-error" role="status">
                  {{ groupsError }}
                </div>

                <!-- Local CLI Connections -->
                <template v-if="cliConnections.length > 0">
                  <div class="conn-section-label">本机 CLI</div>
                  <div class="conn-list">
                    <div
                      v-for="c in cliConnections"
                      :key="c.id"
                      class="conn-card"
                      :class="{
                        'conn-card--selected': selectedModel?.connectionId === c.id,
                        'conn-card--editing': editingConnectionId === c.id,
                      }"
                    >
                      <ConnectionQuota :connection-id="c.id" />
                      <div class="conn-card-main">
                        <div class="conn-card-top">
                          <span
                            class="conn-readiness-dot"
                            :data-tone="getConnectionInferenceTone(c.readiness, c.available)"
                          ></span>
                          <ProviderGlyph :kind="c.kind" :size="15" />
                          <span class="conn-card-label">{{ c.label }}</span>
                          <span class="meta-tag">{{ getConnectionKindLabel(c.kind) }}</span>
                          <span v-if="c.billing" class="meta-tag">{{ getConnectionBillingLabel(c.billing) }}</span>
                        </div>

                        <div class="conn-status-row">
                          <span
                            class="conn-chip"
                            :data-tone="getConnectionSetupMeta(c.readiness?.setup, c.available, true).tone"
                          >
                            {{ getConnectionSetupMeta(c.readiness?.setup, c.available, true).label }}
                          </span>
                          <span class="conn-chip" :data-tone="getEffectiveCatalogMeta(c).tone">
                            {{ getEffectiveCatalogMeta(c).label }}
                          </span>
                        </div>

                        <div v-if="c.model || c.detail" class="conn-card-detail">
                          <span v-if="c.model" class="mono">{{ c.model }}</span>
                          <span v-if="c.detail">{{ c.detail }}</span>
                        </div>

                        <div v-if="deleteErrors[c.id]" class="conn-card-error" role="alert">
                          {{ deleteErrors[c.id] }}
                        </div>
                        <div v-else-if="getEffectiveError(c)" class="conn-card-error" role="status">
                          {{ getEffectiveError(c) }}
                        </div>
                      </div>
                      <div class="conn-card-actions">
                        <template v-if="canDeleteConnection(c) && confirmingDeleteTarget?.kind === 'connection' && confirmingDeleteTarget.id === c.id">
                          <button
                            type="button"
                            class="btn btn-danger interactive conn-mini-btn"
                            :disabled="deletingTargetId === c.id"
                            @click="executeDeleteConnection(c)"
                          >
                            {{ deletingTargetId === c.id ? '删除中…' : '确认删除' }}
                          </button>
                          <button
                            type="button"
                            class="btn btn-ghost interactive conn-mini-btn"
                            :disabled="deletingTargetId === c.id"
                            @click="confirmingDeleteTarget = null"
                          >
                            {{ t('取消', 'Cancel') }}
                          </button>
                        </template>
                        <template v-else>
                          <button
                            v-if="canEditConnection(c)"
                            type="button"
                            class="btn btn-ghost interactive conn-mini-btn"
                            :disabled="loadingEditId === c.id || deletingTargetId !== null"
                            title="编辑此配置"
                            @click="startEditConnection(c)"
                          >
                            <Pencil :size="13" aria-hidden="true" />
                            <span>{{ loadingEditId === c.id ? '读取中' : '编辑' }}</span>
                          </button>
                          <button
                            type="button"
                            class="btn btn-ghost interactive conn-mini-btn"
                            :disabled="catalogs[c.id]?.status === 'loading' || deletingTargetId !== null"
                            title="重新获取模型列表"
                            @click="emit('retry-catalog', c.id)"
                          >
                            <RefreshCw :size="13" aria-hidden="true" />
                            <span>{{ catalogs[c.id]?.status === 'loading' ? '获取中' : '刷新' }}</span>
                          </button>
                          <button
                            v-if="canDeleteConnection(c)"
                            type="button"
                            class="btn btn-ghost interactive conn-mini-btn conn-delete-btn"
                            :disabled="deletingTargetId !== null"
                            title="删除此连接"
                            :aria-label="`删除连接 ${c.label}`"
                            @click="requestDelete('connection', c.id)"
                          >
                            <Trash2 :size="13" aria-hidden="true" />
                            <span>{{ t('删除', 'Delete') }}</span>
                          </button>
                          <button
                            type="button"
                            class="btn btn-secondary interactive conn-mini-btn"
                            :disabled="deletingTargetId !== null"
                            @click="emit('select-connection', c.id)"
                          >
                            {{ t('选择模型', 'Select model') }}
                          </button>
                        </template>
                      </div>
                    </div>
                  </div>
                </template>
              </div>
            </section>

            <section v-if="advancedOpen" ref="formSectionRef" class="conn-detail">
              <div class="conn-disclosure-body">
                <div class="conn-tabs conn-tabs--three" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    :aria-selected="connFormTab === 'api'"
                    class="seg-btn interactive"
                    :class="{ 'seg-btn--active': connFormTab === 'api' }"
                    @click="selectFormTab('api')"
                  >
                    {{ editingConnectionId && connFormTab === 'api' ? t('编辑 API 连接', 'Edit API') : t('自定义兼容网关', 'Custom gateway') }}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    :aria-selected="connFormTab === 'runner'"
                    class="seg-btn interactive"
                    :class="{ 'seg-btn--active': connFormTab === 'runner' }"
                    @click="selectFormTab('runner')"
                  >
                    {{ editingConnectionId && connFormTab === 'runner' ? t('编辑本机 CLI', 'Edit local CLI') : t('本机 CLI 账户', 'Local CLI account') }}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    :aria-selected="connFormTab === 'group'"
                    class="seg-btn interactive"
                    :class="{ 'seg-btn--active': connFormTab === 'group' }"
                    @click="selectFormTab('group')"
                  >
                    {{ editingGroupId ? t('编辑路由分组', 'Edit group') : t('路由分组', 'Routing group') }}
                  </button>
                </div>

                <!-- Active Edit Mode Notice -->
                <div v-if="editingConnectionId" class="conn-edit-banner">
                  <span>{{ t('编辑连接', 'Editing') }} <strong>{{ editingConnectionLabel }}</strong> {{ t('（协议已锁定）', '(protocol locked)') }}</span>
                  <button
                    type="button"
                    class="btn btn-ghost interactive conn-mini-btn"
                    @click="returnToCatalog"
                  >
                    {{ t('取消编辑', 'Cancel editing') }}
                  </button>
                </div>
                <div v-else-if="editingGroupId && connFormTab === 'group'" class="conn-edit-banner">
                  <span>{{ t('编辑路由分组', 'Editing group') }} <strong>{{ editingGroupLabel }}</strong></span>
                  <button
                    type="button"
                    class="btn btn-ghost interactive conn-mini-btn"
                    @click="returnToCatalog"
                  >
                    {{ t('取消编辑', 'Cancel editing') }}
                  </button>
                </div>

                <!-- Tab 1: Custom Compatible Gateway / Manual API Connection -->
                <form v-if="connFormTab === 'api'" class="conn-form" @submit.prevent="submitConnectionForm">
                  <div>
                    <label class="field-label" for="api-base">{{ t('API 根地址', 'Base URL') }}</label>
                    <input
                      id="api-base"
                      v-model="apiForm.baseUrl"
                      type="text"
                      inputmode="url"
                      autocomplete="off"
                      spellcheck="false"
                      class="field-input mono"
                      placeholder="https://api.example.com/v1"
                    />
                    <p v-if="!apiForm.label.trim() && derivedGatewayLabel" class="field-hint conn-hint-tight">
                      {{ t('自动名称', 'Automatic name') }} · {{ derivedGatewayLabel }}
                    </p>
                  </div>

                  <!-- Credential Preservation / Clear Controls When Editing -->
                  <div
                    v-if="editingConnectionId && (editingHasStoredKey || editingHadEnvName)"
                    class="cred-edit-box"
                  >
                    <div class="cred-edit-status">
                      <span>
                        {{
                          editingHasStoredKey
                            ? t('已保存 API Key（留空将保留原凭据）', 'A saved key will be kept if left blank')
                            : t('已配置环境变量凭据（未修改将保留原凭据）', 'The saved environment variable will be kept unless changed')
                        }}
                      </span>
                      <label class="cred-clear-check">
                        <input
                          v-model="editingClearCredential"
                          type="checkbox"
                          @change="
                            if (editingClearCredential) {
                              apiForm.apiKey = '';
                              apiForm.envName = '';
                            }
                          "
                        />
                        <span>{{ t('清除已保存的凭据', 'Clear saved credentials') }}</span>
                      </label>
                    </div>
                    <p v-if="baseUrlChangedWithCredential" class="cred-warn-hint">
                      {{ t('已修改 API 根地址：请填写新凭据，或勾选上方“清除已保存的凭据”。', 'The endpoint changed. Enter new credentials or clear the saved credentials.') }}
                    </p>
                  </div>

                  <div class="form-row-grid">
                    <div v-if="canStoreSecrets && apiForm.authMode === 'apiKey'">
                      <label class="field-label" for="api-key">
                        {{ editingConnectionId && editingHasStoredKey ? t('新 API Key（留空保留）', 'New API key (blank to keep)') : t('API Key（可选）', 'API key (optional)') }}
                      </label>
                      <div class="key-input-wrap">
                        <input
                          id="api-key"
                          v-model="apiForm.apiKey"
                          :type="apiKeyVisible ? 'text' : 'password'"
                          autocomplete="off"
                          class="field-input mono"
                          :disabled="Boolean(editingConnectionId && editingClearCredential)"
                          placeholder="sk-..."
                          @input="handleCredentialInput"
                        />
                        <button
                          type="button"
                          class="icon-btn interactive key-reveal-btn"
                          :disabled="Boolean(editingConnectionId && editingClearCredential)"
                          :aria-label="apiKeyVisible ? t('隐藏密钥', 'Hide key') : t('显示密钥', 'Show key')"
                          :title="apiKeyVisible ? t('隐藏密钥', 'Hide key') : t('显示密钥', 'Show key')"
                          @click="apiKeyVisible = !apiKeyVisible"
                        >
                          <EyeOff v-if="apiKeyVisible" :size="14" aria-hidden="true" />
                          <Eye v-else :size="14" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    <div v-else>
                      <label class="field-label" for="api-env">{{ t('环境变量名', 'Environment variable name') }}</label>
                      <input
                        id="api-env"
                        v-model="apiForm.envName"
                        :aria-describedby="!canStoreSecrets ? 'api-env-note' : undefined"
                        autocomplete="off"
                        spellcheck="false"
                        type="text"
                        class="field-input mono"
                        :disabled="Boolean(editingConnectionId && editingClearCredential)"
                        :placeholder="t('只填变量名，勿粘贴密钥', 'Variable name only')"
                        @input="handleCredentialInput"
                      />
                    </div>

                    <div>
                      <label for="api-protocol" class="field-label">{{ t('协议类型', 'Protocol') }}</label>
                      <select
                        id="api-protocol"
                        v-model="apiForm.kind"
                        class="field-select"
                        :disabled="Boolean(editingConnectionId)"
                      >
                        <option value="openai-compatible">{{ t('OpenAI 兼容', 'OpenAI compatible') }}</option>
                        <option value="openai-responses">OpenAI Responses</option>
                        <option value="anthropic-messages">Anthropic Messages</option>
                        <option value="google-generative">Google Generative</option>
                      </select>
                    </div>
                  </div>

                  <p v-if="!canStoreSecrets" id="api-env-note" class="exec-sub">
                    {{ t('设置环境变量后请重启 Shift 服务。无需密钥的本地服务可留空。', 'Restart Shift after setting the variable. Leave blank for local services without authentication.') }}
                  </p>
                  <div class="gateway-more-bar">
                    <button
                      type="button"
                      class="btn btn-ghost interactive conn-mini-btn"
                      :aria-expanded="customGatewayMoreOpen"
                      @click="customGatewayMoreOpen = !customGatewayMoreOpen"
                    >
                      <ChevronDown v-if="customGatewayMoreOpen" :size="14" aria-hidden="true" />
                      <ChevronRight v-else :size="14" aria-hidden="true" />
                      <span>{{ canStoreSecrets ? t('名称、凭据与更多选项', 'Name, credentials and more') : t('名称与更多选项', 'Name and more') }}</span>
                    </button>
                    <button
                      v-if="canDiscoverMagpie"
                      type="button"
                      class="btn btn-ghost interactive conn-mini-btn"
                      :disabled="discoveringMagpie"
                      @click="handleDiscoverMagpie"
                    >
                      <Search :size="13" aria-hidden="true" />
                      <span>{{ discoveringMagpie ? t('查找中…', 'Looking…') : t('查找本机 Magpie', 'Find local Magpie') }}</span>
                    </button>
                  </div>

                  <div v-if="magpieNotice" class="conn-info-notice" role="status">
                    {{ magpieNotice }}
                  </div>

                  <div v-if="customGatewayMoreOpen" class="gateway-more-panel">
                    <div class="form-row-grid">
                      <div>
                        <label class="field-label" for="api-label">{{ t('名称（可选）', 'Name (optional)') }}</label>
                        <input
                          id="api-label"
                          v-model="apiForm.label"
                          type="text"
                          class="field-input"
                          :placeholder="t('例如：我的自建网关', 'Optional display name')"
                        />
                      </div>
                      <div>
                        <label class="field-label" for="api-model">{{ t('默认模型 ID（可选）', 'Default model ID (optional)') }}</label>
                        <input
                          id="api-model"
                          v-model="apiForm.model"
                          type="text"
                          class="field-input mono"
                          :placeholder="t('例如：deepseek-chat', 'Model ID from your provider')"
                        />
                      </div>
                    </div>

                    <div v-if="canStoreSecrets">
                      <label class="field-label" for="api-auth-mode">{{ t('凭据方式', 'Authentication') }}</label>
                      <select
                        id="api-auth-mode"
                        v-model="apiForm.authMode"
                        class="field-select"
                        :disabled="Boolean(editingConnectionId && editingClearCredential)"
                      >
                        <option value="apiKey">API Key</option>
                        <option value="envName">{{ t('环境变量', 'Environment variable') }}</option>
                      </select>
                    </div>

                    <!-- Optional Reference Guides from GET /api/connections/providers -->
                    <details class="provider-guides">
                      <summary class="provider-guides-summary">
                        <BookOpen :size="14" aria-hidden="true" />
                        <span>{{ t('协议参考文档', 'Protocol reference') }}</span>
                        <span v-if="providers.length" class="provider-guides-count">
                          {{ providers.length }}
                        </span>
                      </summary>
                      <div class="provider-guides-body">
                        <div v-if="providersLoading" class="conn-empty">{{ t('正在读取参考列表…', 'Loading references…') }}</div>
                        <div v-else-if="providersError" class="provider-guides-err">
                          <span>{{ providersError }}</span>
                          <button
                            type="button"
                            class="btn btn-ghost interactive conn-mini-btn"
                            @click="loadProviders"
                          >
                            {{ t('重试', 'Retry') }}
                          </button>
                        </div>
                        <div v-else-if="providers.length === 0" class="conn-empty">{{ t('暂无参考文档条目', 'No documentation available') }}</div>
                        <div v-else class="provider-guide-list">
                          <div v-for="guide in providers" :key="guide.id" class="provider-guide-row">
                            <div class="provider-guide-info">
                              <div class="provider-guide-title">
                                <span>{{ guide.label }}</span>
                                <span class="meta-tag">{{ getConnectionKindLabel(guide.kind) }}</span>
                              </div>
                              <div v-if="guide.docs" class="provider-guide-doc mono">{{ guide.docs }}</div>
                            </div>
                            <div class="provider-guide-actions">
                              <button
                                v-if="!editingConnectionId && isApiConnectionKind(guide.kind)"
                                type="button"
                                class="btn btn-ghost interactive conn-mini-btn"
                                @click="applyGuideProtocol(guide.kind)"
                              >
                                {{ t('选用协议', 'Use protocol') }}
                              </button>
                              <button
                                v-if="guide.docs && canOpenExternal && isSafeHttpUrl(guide.docs)"
                                type="button"
                                class="btn btn-ghost interactive conn-mini-btn"
                                @click="openProviderDocs(guide)"
                              >
                                <ExternalLink :size="13" aria-hidden="true" />
                                <span>文档</span>
                              </button>
                              <button
                                v-else-if="guide.docs"
                                type="button"
                                class="btn btn-ghost interactive conn-mini-btn"
                                @click="copyProviderDocs(guide)"
                              >
                                <Copy :size="13" aria-hidden="true" />
                                <span>{{ copiedDocId === guide.id ? '已复制' : '复制' }}</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    </details>
                  </div>

                  <div v-if="connFormError" class="conn-error" role="alert">{{ connFormError }}</div>

                  <div class="conn-submit-row">
                    <button
                      v-if="editingConnectionId"
                      type="button"
                      class="btn btn-secondary interactive"
                      @click="returnToCatalog"
                    >
                      {{ t('取消', 'Cancel') }}
                    </button>
                    <button
                      type="submit"
                      class="btn btn-primary interactive"
                      :disabled="connSubmitting"
                    >
                      {{ connSubmitting ? t('连接中…', 'Connecting…') : editingConnectionId ? t('保存修改', 'Save changes') : t('连接并使用', 'Connect and use') }}
                    </button>
                  </div>
                </form>

                <!-- Tab 2: Official Local CLI Runner -->
                <form
                  v-else-if="connFormTab === 'runner'"
                  class="conn-form"
                  @submit.prevent="submitConnectionForm"
                >
                  <div class="form-row-grid">
                    <div>
                      <label class="field-label" for="runner-kind">CLI 类型</label>
                      <select
                        id="runner-kind"
                        :value="runnerForm.kind"
                        class="field-select"
                        :disabled="Boolean(editingConnectionId)"
                        @change="
                          handleRunnerKindChange(
                            ($event.target as HTMLSelectElement).value as OfficialRunnerKind,
                          )
                        "
                      >
                        <option value="" disabled>选择运行器</option>
                        <option value="codex">Codex</option>
                        <option value="claude">Claude Code</option>
                        <option value="antigravity">Google Antigravity</option>
                        <option value="opencode">OpenCode</option>
                      </select>
                    </div>
                    <div>
                      <label class="field-label" for="runner-label">名称</label>
                      <input
                        id="runner-label"
                        v-model="runnerForm.label"
                        type="text"
                        class="field-input"
                        placeholder="例如：本机 Codex / 工作账号"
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
                      placeholder="留空则使用客户端默认模型"
                    />
                  </div>
                  <div v-if="runnerForm.kind === 'codex' || runnerForm.kind === 'claude'" class="profile-pick-row">
                    <button
                      type="button"
                      class="btn btn-secondary interactive"
                      @click="pickAccountProfile"
                    >
                      <FolderOpen :size="15" aria-hidden="true" />
                      <span>选择账户配置目录</span>
                    </button>
                    <span v-if="runnerForm.profileDir" class="profile-dir-path mono">
                      {{ runnerForm.profileDir }}
                    </span>
                    <button
                      v-if="runnerForm.profileDir"
                      type="button"
                      class="icon-btn interactive"
                      aria-label="清除账户配置目录"
                      title="清除账户配置目录"
                      @click="runnerForm.profileDir = ''"
                    >
                      <X :size="14" aria-hidden="true" />
                    </button>
                  </div>
                  <p v-else-if="runnerForm.kind === 'opencode'" class="field-hint conn-hint-tight">
                    OpenCode 自动复用其本机登录与服务商配置，无需指定配置目录。
                  </p>
                  <p v-else-if="runnerForm.kind === 'antigravity'" class="field-hint conn-hint-tight">
                    Google Antigravity 使用本机客户端会话，无需配置目录。
                  </p>

                  <div v-if="connFormError" class="conn-error" role="alert">{{ connFormError }}</div>

                  <div class="conn-submit-row">
                    <button
                      v-if="editingConnectionId"
                      type="button"
                      class="btn btn-secondary interactive"
                      @click="returnToCatalog"
                    >
                      {{ t('取消', 'Cancel') }}
                    </button>
                    <button
                      type="submit"
                      class="btn btn-primary interactive"
                      :disabled="connSubmitting"
                    >
                      {{ connSubmitting ? '保存中…' : editingConnectionId ? '保存修改' : '保存连接' }}
                    </button>
                  </div>
                </form>

                <!-- Tab 3: Opt-in Routing Group (Create & Edit with Failover Order) -->
                <form v-else class="conn-form" @submit.prevent="submitGroupForm">
                  <p class="field-hint conn-hint-tight">
                    将 2 个及以上兼容 API 端点组合为单模型路由分组，在限流或异常时按顺序自动回退切换。
                  </p>

                  <div v-if="apiConnections.length < 2" class="conn-empty">
                    至少需要保存 2 个 API 连接后才能创建路由分组。
                  </div>

                  <template v-else>
                    <div class="form-row-grid">
                      <div>
                        <label class="field-label" for="group-label">分组名称</label>
                        <input
                          id="group-label"
                          v-model="groupForm.label"
                          type="text"
                          class="field-input"
                          placeholder="例如：DeepSeek 限流回退池"
                        />
                      </div>
                      <div>
                        <label class="field-label" for="group-model">固定模型 ID</label>
                        <input
                          id="group-model"
                          v-model="groupForm.model"
                          type="text"
                          class="field-input mono"
                          :placeholder="t('例如：deepseek-chat', 'Model ID from your provider')"
                        />
                      </div>
                    </div>

                    <div
                      v-if="commonDiscoveredGroupModels.length > 0 || (groupForm.connectionIds.length >= 2 && hasUndiscoveredGroupMembers)"
                      class="group-model-picks"
                    >
                      <template v-if="commonDiscoveredGroupModels.length > 0">
                        <span class="field-hint">已发现目录的共同模型：</span>
                        <button
                          v-for="mid in commonDiscoveredGroupModels"
                          :key="mid"
                          type="button"
                          class="group-model-chip mono interactive"
                          :class="{ 'group-model-chip--active': groupForm.model.trim() === mid }"
                          @click="groupForm.model = mid"
                        >
                          {{ mid }}
                        </button>
                      </template>
                      <button
                        v-if="groupForm.connectionIds.length >= 2 && hasUndiscoveredGroupMembers"
                        type="button"
                        class="btn btn-ghost interactive conn-mini-btn"
                        @click="refreshSelectedGroupCatalogs"
                      >
                        <RefreshCw :size="13" aria-hidden="true" />
                        <span>拉取所选端点目录</span>
                      </button>
                    </div>

                    <div>
                      <span class="field-label">选择成员端点（至少 2 个）</span>
                      <div class="group-member-list">
                        <label
                          v-for="c in apiConnections"
                          :key="c.id"
                          class="group-member-item"
                          :class="{ 'group-member-item--checked': groupForm.connectionIds.includes(c.id) }"
                        >
                          <input
                            type="checkbox"
                            :checked="groupForm.connectionIds.includes(c.id)"
                            @change="toggleGroupMember(c.id)"
                          />
                          <span class="group-member-main">
                            <span class="group-member-title">{{ c.label }}</span>
                            <span class="group-member-meta">
                              {{ getConnectionKindLabel(c.kind) }}
                              <template v-if="c.billing"> · {{ getConnectionBillingLabel(c.billing) }}</template>
                              <template v-if="c.detail"> · {{ c.detail }}</template>
                            </span>
                          </span>
                        </label>
                      </div>
                    </div>

                    <!-- Explicit Reorderable 429 Failover Order -->
                    <div v-if="groupForm.connectionIds.length > 0" class="group-order-section">
                      <span class="field-label">429 故障转移顺序</span>
                      <ol class="group-order-list">
                        <li
                          v-for="(cid, idx) in groupForm.connectionIds"
                          :key="cid"
                          class="group-order-row"
                        >
                          <span class="group-order-idx mono">#{{ idx + 1 }}</span>
                          <span class="group-order-name">
                            {{ connectionById.get(cid)?.label || cid }}
                          </span>
                          <span v-if="connectionById.get(cid)" class="group-order-kind">
                            {{ getConnectionKindLabel(connectionById.get(cid)!.kind) }}
                          </span>
                          <div class="group-order-controls">
                            <button
                              type="button"
                              class="icon-btn interactive group-order-btn"
                              :disabled="idx === 0"
                              :aria-label="`将 ${connectionById.get(cid)?.label || cid} 上移`"
                              title="上移"
                              @click="moveGroupMember(idx, -1)"
                            >
                              <ChevronUp :size="15" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              class="icon-btn interactive group-order-btn"
                              :disabled="idx === groupForm.connectionIds.length - 1"
                              :aria-label="`将 ${connectionById.get(cid)?.label || cid} 下移`"
                              title="下移"
                              @click="moveGroupMember(idx, 1)"
                            >
                              <ChevronDown :size="15" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              class="icon-btn interactive group-order-btn"
                              :aria-label="`移除 ${connectionById.get(cid)?.label || cid}`"
                              title="移除"
                              @click="removeGroupMember(cid)"
                            >
                              <X :size="14" aria-hidden="true" />
                            </button>
                          </div>
                        </li>
                      </ol>
                    </div>

                    <div v-if="groupFormError" class="conn-error" role="alert">{{ groupFormError }}</div>

                    <div class="conn-submit-row">
                      <button
                        v-if="editingGroupId"
                        type="button"
                        class="btn btn-secondary interactive"
                        @click="returnToCatalog"
                      >
                        {{ t('取消', 'Cancel') }}
                      </button>
                      <button
                        type="submit"
                        class="btn btn-primary interactive"
                        :disabled="groupSubmitting || groupForm.connectionIds.length < 2"
                      >
                        {{
                          groupSubmitting
                            ? '保存中…'
                            : editingGroupId
                              ? '保存分组修改'
                              : '创建路由分组'
                        }}
                      </button>
                    </div>
                  </template>
                </form>
              </div>
            </section>
          </div>
          </Transition>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.settings-tabs {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin: 0 20px 6px;
  padding: 3px;
  border-radius: 10px;
  background: var(--surface-2);
  width: fit-content;
}
.settings-tabs button {
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  color: var(--muted);
  background: transparent;
  border: 0;
  border-radius: 7px;
  padding: 5px 13px;
  cursor: pointer;
  transition:
    color var(--dur-1) var(--ease-out),
    background-color var(--dur-2) var(--ease-out),
    box-shadow var(--dur-2) var(--ease-out);
}
.settings-tabs button:hover {
  color: var(--ink);
}
.settings-tabs button[aria-pressed=true] {
  color: var(--ink);
  background: var(--surface);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
}
.execution-settings {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.exec-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 13px 15px;
  border: 0;
  border-radius: var(--radius-lg);
  background: var(--bg-subtle);
}

.exec-row-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.exec-heading {
  font-size: 13.5px;
  font-weight: 550;
  letter-spacing: -0.01em;
  color: var(--ink);
}

.exec-sub {
  margin: 0;
  font-size: 12px;
  color: var(--muted);
  line-height: 1.45;
}

.exec-select {
  height: 32px;
  padding: 0 10px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-md);
  background: var(--surface);
  color: var(--ink);
  font: inherit;
  font-size: 12.5px;
  flex-shrink: 0;
  transition: border-color var(--dur-1) var(--ease-out);
}

.exec-policy-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.exec-policy-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.exec-shortcut {
  font-size: 11px;
  color: var(--faint);
  padding: 2px 7px;
  border-radius: var(--radius-xs);
  background: var(--surface-2);
}

.exec-policy-cards {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

@media (max-width: 560px) {
  .exec-policy-cards {
    grid-template-columns: 1fr;
  }
}

.exec-policy-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  padding: 12px 13px;
  border-radius: var(--radius-lg);
  border: 1px solid transparent;
  background: var(--bg-subtle);
  color: var(--ink);
  text-align: left;
  transition:
    border-color var(--dur-1) var(--ease-out),
    background-color var(--dur-2) var(--ease-out),
    transform var(--dur-1) var(--ease-out);
}

.exec-policy-card:hover {
  border-color: var(--line-strong);
}

.exec-policy-card:active {
  transform: scale(0.99);
}

.exec-policy-card--active {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent-soft) 55%, var(--surface));
}

.exec-policy-card-top {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 6px;
}

.exec-policy-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
}

.exec-policy-check {
  margin-left: auto;
  color: var(--accent);
  flex-shrink: 0;
}

.exec-policy-shield {
  color: var(--done);
  flex-shrink: 0;
}

.exec-policy-desc {
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--muted);
}

.exec-guardrail-box {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 11px 13px;
  border-radius: var(--radius-lg);
  border: 0;
  background: color-mix(in srgb, var(--wait-soft) 50%, var(--bg-subtle));
}

.exec-guardrail-icon {
  color: var(--wait);
  flex-shrink: 0;
  margin-top: 2px;
}

.exec-guardrail-copy {
  margin: 0;
  font-size: 12px;
  line-height: 1.58;
  color: var(--muted);
}

.exec-code {
  font-family: var(--font-mono);
  font-size: 11px;
  padding: 1px 5px;
  border-radius: var(--radius-xs);
  background: var(--surface-2);
  color: var(--ink);
  white-space: nowrap;
}

.exec-rules-disclosure summary {
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  color: var(--ink);
  padding: 10px 0;
}
.exec-rules-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 4px;
}

.exec-rule-form {
  display: flex;
  align-items: center;
  gap: 6px;
}

.exec-rule-effect {
  flex-shrink: 0;
  min-width: 72px;
}

.exec-rule-scope {
  flex-shrink: 0;
  min-width: 86px;
}

.exec-rule-input {
  flex: 1 1 0;
  min-width: 0;
  height: 32px;
  padding: 0 10px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  font-size: 12px;
  transition: border-color var(--dur-1) var(--ease-out);
}

.exec-rule-input:focus {
  outline: none;
  border-color: var(--accent);
}

.exec-rule-input::placeholder {
  color: var(--faint);
}

.exec-rule-add-btn {
  flex-shrink: 0;
  height: 32px;
  padding: 0 11px;
  gap: 4px;
  font-size: 12px;
}

.exec-rules-empty {
  padding: 10px 12px;
  border-radius: var(--radius-md);
  background: var(--bg-subtle);
  font-size: 12px;
  line-height: 1.55;
  color: var(--muted);
}

.exec-rules-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.exec-rule-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: var(--radius-md);
  background: var(--bg-subtle);
}

.exec-rule-pattern {
  flex: 1 1 0;
  min-width: 0;
  font-size: 12px;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.exec-rule-scope-tag {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--faint);
}

.exec-rule-del {
  flex-shrink: 0;
  width: 24px;
  height: 24px;
  color: var(--faint);
}

.exec-rule-del:hover {
  color: var(--fail);
}

.mono {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.modal-backdrop {
  position: fixed;
  inset: 0;
  background: var(--backdrop);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  z-index: 100;
}

.connections-modal {
  width: 100%;
  max-width: 600px;
  max-height: 86vh;
  border-radius: var(--radius-xl);
  background: var(--surface);
  border: 1px solid var(--line);
  box-shadow: var(--shadow-float);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.conn-heading, .catalog-actions { display: flex; align-items: center; gap: 8px; min-width: 0; }
.conn-heading .modal-title { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.catalog-actions .connect-search-bar { min-width: 0; flex: 1; }
.add-gateway { white-space: nowrap; flex-shrink: 0; }
.conn-disclosure, .conn-detail, .connect-picker { flex-shrink: 0; }
.conn-detail .conn-disclosure-body { padding: 0; border-top: none; }
.provider-more { align-self: center; flex-shrink: 0; font-size: 12px; }

.modal-head {
  padding: 18px 20px 10px;
  border-bottom: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.modal-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  letter-spacing: -0.015em;
}

.modal-body {
  padding: 10px 20px 20px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

/* ── Compact Searchable Provider Picker ─────────────────────────────────── */

.connect-picker {
  border: 0;
  border-radius: var(--radius-lg);
  background: transparent;
  overflow: visible;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.connect-search-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 38px;
  padding: 0 8px 0 12px;
  border: 0;
  border-radius: 10px;
  background: var(--bg-subtle);
  transition: background-color var(--dur-1) var(--ease-out);
}

.connect-search-bar:focus-within {
  background: var(--surface-2);
}

.connect-search-icon {
  color: var(--faint);
  flex-shrink: 0;
}

.connect-search-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  outline: none;
  box-shadow: none;
  background: transparent;
  color: var(--ink);
  font-size: 13px;
  padding: 0;
}

.connect-search-input:focus-visible {
  box-shadow: none;
}

.connect-search-clear {
  width: 24px;
  height: 24px;
}

.connect-filter-bar {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 2px;
  border-bottom: 0;
  background: transparent;
  flex-wrap: wrap;
}

.connect-filter-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  transition:
    color var(--dur-1) var(--ease-out),
    background-color var(--dur-1) var(--ease-out);
}

.connect-filter-pill:hover {
  color: var(--ink);
  background: var(--surface-2);
}

.connect-filter-pill--active {
  color: var(--ink);
  background: var(--surface-2);
  font-weight: 600;
}

.connect-catalog-err {
  margin: 4px 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.connect-list-pad {
  padding: 14px 12px;
}

.connect-catalog-list {
  max-height: min(38vh, 320px);
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.connect-item {
  flex: none;
  border-bottom: 0;
  border-radius: var(--radius-md);
  transition: background-color var(--dur-1) var(--ease-out);
}

.connect-item:last-child {
  border-bottom: 0;
}

.connect-item--expanded {
  background: var(--bg-subtle);
}

.connect-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 2px 4px 2px 2px;
}

.connect-row-main {
  flex: 1;
  min-width: 0;
  min-height: 34px;
  padding: 4px 8px;
  border-radius: var(--radius-md);
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: left;
  color: var(--ink);
}

.connect-row-main:hover:not(:disabled),
.connect-row-main:focus-visible { background: var(--surface-2); }
.connect-row-label {
  font-size: 13px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.connect-key-hint {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11.5px;
  color: var(--faint);
  white-space: nowrap;
  flex-shrink: 0;
}

.connect-env-note {
  margin: 0;
  padding: 2px 12px 6px 32px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--muted);
  overflow-wrap: anywhere;
}
.connect-env-note code { color: var(--ink); }
.connect-key-form {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px 10px 32px;
}

.key-input-wrap {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
}

.key-input-wrap .field-input {
  width: 100%;
  padding-right: 32px;
}

.key-reveal-btn {
  position: absolute;
  right: 4px;
  width: 24px;
  height: 24px;
  color: var(--muted);
}

.key-reveal-btn:hover {
  color: var(--ink);
}

.connect-key-input {
  flex: 1;
  min-width: 0;
  height: 30px;
  font-size: 12.5px;
}

.connect-row-err {
  margin: 0 10px 8px 32px;
}

/* ── Collapsed Disclosure Panels ────────────────────────────────────────── */

.conn-disclosure {
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--bg);
  overflow: hidden;
}

.conn-disclosure-trigger {
  width: 100%;
  height: 38px;
  padding: 0 12px;
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
  font-weight: 500;
  color: var(--muted);
  text-align: left;
}

.conn-disclosure-trigger:hover {
  color: var(--ink);
}

.conn-disclosure-count {
  margin-left: auto;
  font-size: 11.5px;
  color: var(--faint);
}

.conn-disclosure-body {
  padding: 12px;
  border-top: 1px solid var(--line);
  background: var(--surface);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.gateway-more-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.gateway-more-panel {
  padding: 10px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--bg);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

/* ── Existing Connection Cards & Forms ──────────────────────────────────── */

.conn-section-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--muted);
}

.conn-empty {
  font-size: 12.5px;
  color: var(--faint);
}

.conn-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.conn-card {
  padding: 9px 11px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--bg);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.conn-card-main {
  order: -1;
  flex: 1 1 200px;
  min-width: 0;
}

.conn-card--selected {
  border-color: var(--accent);
}

.conn-card--editing {
  border-color: var(--key);
  background: color-mix(in srgb, var(--accent-soft) 35%, var(--bg));
}

.conn-card-top {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.conn-card-label {
  font-size: 13px;
  font-weight: 500;
}

.conn-readiness-dot {
  width: 7px;
  height: 7px;
  border-radius: var(--radius-pill);
  background: var(--faint);
  flex-shrink: 0;
}

.conn-readiness-dot[data-tone='done'] {
  background: var(--done);
}

.conn-readiness-dot[data-tone='wait'] {
  background: var(--wait);
}

.conn-readiness-dot[data-tone='fail'] {
  background: var(--fail);
}

.conn-readiness-dot[data-tone='neutral'] {
  background: transparent;
  border: 1.5px solid var(--muted);
}

.meta-tag {
  padding: 1px 6px;
  border-radius: var(--radius-xs);
  background: var(--surface-2);
  color: var(--muted);
  font-size: 11px;
  white-space: nowrap;
}

.conn-status-row {
  margin-top: 5px;
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.conn-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 6px;
  border-radius: var(--radius-xs);
  font-size: 11px;
  line-height: 1.45;
  background: var(--surface-2);
  color: var(--muted);
  white-space: nowrap;
}

.conn-chip[data-tone='done'] {
  background: var(--done-soft);
  color: var(--done);
}

.conn-chip[data-tone='run'] {
  background: var(--run-soft);
  color: var(--run);
}

.conn-chip[data-tone='wait'] {
  background: var(--wait-soft);
  color: var(--wait);
}

.conn-chip[data-tone='fail'] {
  background: var(--fail-soft);
  color: var(--fail);
}

.conn-card-detail {
  margin-top: 4px;
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--faint);
  overflow-wrap: anywhere;
}

.conn-card-error {
  margin-top: 6px;
  padding: 6px 8px;
  border-radius: var(--radius-sm);
  background: var(--fail-soft);
  color: var(--fail);
  font-size: 12px;
  line-height: 1.45;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.conn-card-actions {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
  flex-wrap: wrap;
}

.conn-mini-btn {
  height: 28px;
  padding: 0 9px;
  font-size: 12px;
}

.conn-tabs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
  padding: 3px;
  border-radius: var(--radius-md);
  background: var(--surface-2);
}

.seg-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 28px;
  padding: 0 8px;
  border-radius: var(--radius-sm);
  font-size: 12.5px;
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

.conn-edit-banner {
  padding: 8px 10px;
  border-radius: var(--radius-md);
  border: 1px solid color-mix(in srgb, var(--key) 45%, var(--line));
  background: var(--accent-soft);
  color: var(--ink);
  font-size: 12.5px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.conn-form {
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.conn-info-notice {
  padding: 8px 10px;
  border-radius: var(--radius-md);
  background: var(--run-soft);
  color: var(--run);
  font-size: 12px;
  line-height: 1.5;
}

.cred-edit-box {
  padding: 9px 11px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--bg);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.cred-edit-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--muted);
}

.cred-clear-check {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--ink);
  cursor: pointer;
}

.cred-warn-hint {
  margin: 0;
  font-size: 12px;
  color: var(--wait);
}

.conn-hint-tight {
  margin: 4px 0 0;
}

.form-row-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.profile-pick-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.profile-dir-path {
  font-size: 12px;
  color: var(--muted);
  overflow-wrap: anywhere;
}

.provider-guides {
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
  padding: 7px 9px;
}

.provider-guides-summary {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 500;
  color: var(--muted);
  cursor: pointer;
  user-select: none;
}

.provider-guides-count {
  margin-left: auto;
  font-size: 11px;
  color: var(--faint);
}

.provider-guides-body {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--line);
}

.provider-guides-err {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  color: var(--fail);
}

.provider-guide-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
  max-height: 160px;
  overflow-y: auto;
}

.provider-guide-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--line);
}

.provider-guide-row:last-child {
  padding-bottom: 0;
  border-bottom: 0;
}

.provider-guide-info {
  min-width: 0;
  flex: 1;
}

.provider-guide-title {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 12px;
  font-weight: 500;
  color: var(--ink);
}

.provider-guide-doc {
  margin-top: 2px;
  font-size: 11px;
  color: var(--faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.provider-guide-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.group-model-picks {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.group-model-chip {
  height: 24px;
  padding: 0 8px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--muted);
  font-size: 11.5px;
}

.group-model-chip--active {
  border-color: var(--accent);
  color: var(--accent);
  background: var(--accent-soft);
}

.group-member-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.group-member-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--bg);
  cursor: pointer;
}

.group-member-item--checked {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent-soft) 45%, var(--bg));
}

.group-member-item input {
  margin-top: 3px;
}

.group-member-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.group-member-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--ink);
}

.group-member-meta {
  font-size: 11.5px;
  color: var(--faint);
  overflow-wrap: anywhere;
}

.group-order-section {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.group-order-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.group-order-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px 6px 10px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--bg);
  font-size: 12.5px;
}

.group-order-idx {
  font-size: 11.5px;
  color: var(--accent);
  font-weight: 500;
  flex-shrink: 0;
}

.group-order-name {
  font-weight: 500;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.group-order-kind {
  font-size: 11.5px;
  color: var(--faint);
  white-space: nowrap;
  flex-shrink: 0;
}

.group-order-controls {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.group-order-btn {
  width: 24px;
  height: 24px;
}

.conn-error {
  font-size: 12.5px;
  color: var(--fail);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.conn-submit-row {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.conn-delete-btn:not(:disabled):hover {
  color: var(--fail);
}

@media (max-width: 640px) {
  .form-row-grid {
    grid-template-columns: 1fr;
  }
}
</style>
