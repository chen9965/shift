<script setup lang="ts">
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  ExternalLink,
  FolderOpen,
  KeyRound,
  Layers,
  Pencil,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from '@lucide/vue';
import { computed, nextTick, reactive, ref, watch } from 'vue';
import ConnectionQuota from '@/components/ConnectionQuota.vue';
import ProviderGlyph from '@/components/ProviderGlyph.vue';
import { requestApi, shiftApi } from '@/services/api';
import type {
  ApiConnectionKind,
  ConnectCatalogEntry,
  ConnectProviderResult,
  Connection,
  ConnectionCatalogState,
  ConnectionGroup,
  ConnectionProviderGuide,
  ModelSelection,
  OfficialRunnerKind,
} from '@/types/protocol';
import {
  formatRelativeTime,
  getConnectionCatalogMeta,
  getConnectionInferenceTone,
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
  connections: Connection[];
  selectedModel: ModelSelection | null;
  catalogs: Record<string, ConnectionCatalogState | undefined>;
}>();

const emit = defineEmits<{
  close: [];
  page:[page:'execution'|'connections'];
  executionMode:[mode:'normal'|'plan'];
  'select-connection': [connectionId: string];
  'browse-catalog': [connectionId: string];
  'retry-catalog': [connectionId: string];
  'connection-saved': [connection: Connection];
  'provider-connected': [result: ConnectProviderResult];
  'groups-changed': [];
  toast: [message: string, tone: 'neutral' | 'done' | 'fail'];
}>();

type FormTab = 'api' | 'runner' | 'group';

const formSectionRef = ref<HTMLElement | null>(null);
const catalogSearchInputRef = ref<HTMLInputElement | null>(null);

// ── Primary Searchable Provider Catalog State (GET /api/connect/catalog) ──

const catalogEntries = ref<ConnectCatalogEntry[]>([]);
const catalogLoading = ref(false);
const catalogError = ref<string | null>(null);
const catalogQuery = ref('');

const expandedKeyProviderId = ref<string | null>(null);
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
  authMode: 'apiKey',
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

// ── Computed Collections ──────────────────────────────────────────────────

const filteredCatalog = computed(() => {
  const q = catalogQuery.value.trim().toLowerCase();
  if (!q) {
    return catalogEntries.value;
  }
  return catalogEntries.value.filter(
    (entry) =>
      entry.label.toLowerCase().includes(q) ||
      entry.id.toLowerCase().includes(q) ||
      String(entry.kind).toLowerCase().includes(q) ||
      getConnectionKindLabel(entry.kind).toLowerCase().includes(q),
  );
});

const apiConnections = computed(() =>
  props.connections.filter((c) => isApiConnectionKind(c.kind)),
);

const routingGroupConnections = computed(() =>
  props.connections.filter((c) => isRoutingGroupKind(c.kind)),
);

const cliConnections = computed(() =>
  props.connections.filter(
    (c) => !isApiConnectionKind(c.kind) && !isRoutingGroupKind(c.kind) && c.kind !== 'external',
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

const canOpenExternal = computed(
  () => typeof window !== 'undefined' && typeof window.shiftDesktop?.openExternal === 'function',
);

const baseUrlChangedWithCredential = computed(() => {
  if (!editingConnectionId.value || connFormTab.value !== 'api') {
    return false;
  }
  if (!editingHasStoredKey.value) {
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
    return { label: '正在获取目录…', tone: 'run' as const };
  }
  if (live?.status === 'error') {
    return { label: '目录获取失败', tone: 'fail' as const };
  }
  if (live?.status === 'ready' && live.data) {
    const count = live.data.models.length;
    if (count > 0) {
      return { label: `已发现 ${count} 个模型`, tone: 'run' as const };
    }
    if (live.data.allowCustomModel) {
      return { label: '手动填写模型 ID', tone: 'neutral' as const };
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

function scrollFormIntoView(): void {
  void nextTick(() => {
    formSectionRef.value?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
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
  // Key provider: ONLY show masked key prompt; never send credentials until user clicks connect
  if (expandedKeyProviderId.value === entry.id) {
    expandedKeyProviderId.value = null;
    return;
  }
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

  let apiKey: string | undefined;
  if (entry.requiresKey) {
    const rawKey = (providerKeyDrafts[entry.id] ?? '').trim();
    if (!rawKey) {
      providerConnectErrors[entry.id] = '请输入 API Key';
      return;
    }
    apiKey = rawKey;
  }

  connectingProviderId.value = entry.id;
  try {
    const result = await shiftApi.connectProvider({
      providerId: entry.id,
      ...(apiKey ? { apiKey } : {}),
    });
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
  apiForm.authMode = 'apiKey';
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
      apiForm.authMode = cfg.envName ? 'envName' : 'apiKey';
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
    scrollFormIntoView();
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
  scrollFormIntoView();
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
  }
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
      const hasNewApiKey = apiForm.authMode === 'apiKey' && apiForm.apiKey.trim().length > 0;
      const hasNewEnvName = apiForm.authMode === 'envName' && apiForm.envName.trim().length > 0;
      const clearCred = isEditing && editingClearCredential.value;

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

      saved = isEditing
        ? await shiftApi.updateConnectionConfig(editingConnectionId.value!, payload)
        : await shiftApi.createConnection(payload);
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

watch(
  () => props.open && props.page==='connections',
  (isOpen) => {
    if (!isOpen) {
      return;
    }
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
      >
        <div class="modal-card connections-modal">
          <div class="modal-head">
            <h2 id="conn-modal-title" class="modal-title">设置</h2>
            <button
              type="button"
              class="icon-btn interactive"
              aria-label="关闭设置"
              @click="emit('close')"
            >
              <X :size="18" aria-hidden="true" />
            </button>
          </div>

          <nav class="settings-tabs" aria-label="设置分类">
            <button type="button" :aria-pressed="page==='execution'" @click="emit('page','execution')">执行</button>
            <button type="button" :aria-pressed="page==='connections'" @click="emit('page','connections')">模型与连接</button>
          </nav>
          <div v-if="page==='execution'" class="modal-body execution-settings">
            <label for="execution-mode">执行模式</label>
            <select id="execution-mode" :value="executionMode" @change="emit('executionMode',($event.target as HTMLSelectElement).value as 'normal'|'plan')">
              <option value="normal">执行任务</option><option value="plan">只读规划</option>
            </select>
            <p>应用到下一次提交的对话或并行任务。</p>
          </div>
          <div v-else class="modal-body">
            <!-- ── 1. Primary Compact Searchable Provider Picker ──────── -->
            <section class="connect-picker" aria-label="快速连接服务商">
              <div class="connect-search-bar">
                <Search :size="15" class="connect-search-icon" aria-hidden="true" />
                <input
                  ref="catalogSearchInputRef"
                  v-model="catalogQuery"
                  type="text"
                  class="connect-search-input"
                  placeholder="搜索服务商或本机客户端"
                  aria-label="搜索服务商或本机客户端"
                  autocomplete="off"
                  spellcheck="false"
                />
                <button
                  v-if="catalogQuery.length > 0"
                  type="button"
                  class="icon-btn interactive connect-search-clear"
                  aria-label="清空搜索"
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
                  title="刷新可连接列表"
                  aria-label="刷新可连接列表"
                  @click="loadConnectCatalog"
                >
                  <RefreshCw :size="14" aria-hidden="true" />
                </button>
              </div>

              <div v-if="catalogError" class="conn-card-error connect-catalog-err" role="alert">
                <span>{{ catalogError }}</span>
                <button
                  type="button"
                  class="btn btn-ghost interactive conn-mini-btn"
                  @click="loadConnectCatalog"
                >
                  重试
                </button>
              </div>

              <div v-else-if="catalogLoading && catalogEntries.length === 0" class="conn-empty connect-list-pad">
                正在检测本机客户端与服务商…
              </div>

              <div v-else-if="filteredCatalog.length === 0" class="conn-empty connect-list-pad">
                {{ catalogQuery.trim() ? '无匹配的服务商，可在下方展开“自定义网关与高级配置”手动接入' : '暂无可连接条目' }}
              </div>

              <div v-else class="connect-catalog-list" role="list" aria-label="服务商列表">
                <div
                  v-for="entry in filteredCatalog"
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
                      class="connect-row-main interactive"
                      :disabled="connectingProviderId !== null"
                      :aria-expanded="entry.requiresKey ? expandedKeyProviderId === entry.id : undefined"
                      @click="handleCatalogRowClick(entry)"
                    >
                      <ProviderGlyph :kind="entry.kind" :size="16" />
                      <span class="connect-row-label">{{ entry.label }}</span>
                      <span class="meta-tag">{{ getConnectionKindLabel(entry.kind) }}</span>
                      <span v-if="entry.configured" class="conn-chip" data-tone="done">
                        <Check :size="11" aria-hidden="true" />
                        <span>已配置</span>
                        <template v-if="entry.modelCount > 0">
                          · {{ entry.modelCount }}
                        </template>
                      </span>
                      <span
                        v-else-if="!entry.requiresKey"
                        class="conn-chip"
                        data-tone="run"
                      >
                        可直接连接
                      </span>
                      <span v-else class="connect-key-hint">
                        <KeyRound :size="12" aria-hidden="true" />
                        <span>API Key</span>
                      </span>
                    </button>

                    <button
                      v-if="!entry.requiresKey"
                      type="button"
                      class="btn interactive conn-mini-btn"
                      :class="entry.configured ? 'btn-secondary' : 'btn-primary'"
                      :disabled="connectingProviderId !== null"
                      @click="submitProviderConnect(entry)"
                    >
                      {{
                        connectingProviderId === entry.id
                          ? '连接中…'
                          : entry.configured
                            ? '使用'
                            : '连接'
                      }}
                    </button>
                    <button
                      v-else
                      type="button"
                      class="btn btn-secondary interactive conn-mini-btn"
                      :disabled="connectingProviderId !== null"
                      :aria-expanded="expandedKeyProviderId === entry.id"
                      @click="handleCatalogRowClick(entry)"
                    >
                      {{ expandedKeyProviderId === entry.id ? '收起' : entry.configured ? '更新密钥' : '填写密钥' }}
                    </button>
                  </div>

                  <!-- Inline Masked Key Prompt (NEVER sends until user selects Connect) -->
                  <form
                    v-if="entry.requiresKey && expandedKeyProviderId === entry.id"
                    class="connect-key-form"
                    @submit.prevent="submitProviderConnect(entry)"
                  >
                    <input
                      :id="`connect-key-${entry.id}`"
                      v-model="providerKeyDrafts[entry.id]"
                      type="password"
                      autocomplete="off"
                      class="field-input mono connect-key-input"
                      placeholder=""
                      :aria-label="`${entry.label} API Key`"
                      :disabled="connectingProviderId === entry.id"
                    />
                    <button
                      type="submit"
                      class="btn btn-primary interactive conn-mini-btn"
                      :disabled="connectingProviderId !== null"
                    >
                      {{ connectingProviderId === entry.id ? '连接中…' : '连接' }}
                    </button>
                    <button
                      type="button"
                      class="btn btn-ghost interactive conn-mini-btn"
                      :disabled="connectingProviderId === entry.id"
                      @click="expandedKeyProviderId = null"
                    >
                      取消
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
              </div>
            </section>

            <!-- ── 2. Collapsed Existing Connections Management ───────── -->
            <section v-if="totalExistingCount > 0" class="conn-disclosure">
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
                <span>管理已有连接</span>
                <span class="conn-disclosure-count mono">{{ totalExistingCount }}</span>
              </button>

              <div v-if="manageExistingOpen" class="conn-disclosure-body">
                <!-- API Connections -->
                <template v-if="apiConnections.length > 0">
                  <div class="conn-section-label">API 连接</div>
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
                          <span v-if="c.billing" class="meta-tag">{{ c.billing }}</span>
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
                          <span v-if="c.model" class="mono">默认模型: {{ c.model }}</span>
                          <span v-if="c.detail">{{ c.detail }}</span>
                        </div>

                        <div v-if="getEffectiveError(c)" class="conn-card-error" role="status">
                          {{ getEffectiveError(c) }}
                        </div>
                      </div>

                      <div class="conn-card-actions">
                        <button
                          v-if="canEditConnection(c)"
                          type="button"
                          class="btn btn-ghost interactive conn-mini-btn"
                          :disabled="loadingEditId === c.id"
                          title="编辑此连接配置"
                          @click="startEditConnection(c)"
                        >
                          <Pencil :size="13" aria-hidden="true" />
                          <span>{{ loadingEditId === c.id ? '读取中' : '编辑' }}</span>
                        </button>
                        <button
                          type="button"
                          class="btn btn-ghost interactive conn-mini-btn"
                          :disabled="catalogs[c.id]?.status === 'loading'"
                          title="重新获取此连接的模型列表"
                          @click="emit('retry-catalog', c.id)"
                        >
                          <RefreshCw :size="13" aria-hidden="true" />
                          <span>{{ catalogs[c.id]?.status === 'loading' ? '获取中' : '刷新' }}</span>
                        </button>
                        <button
                          type="button"
                          class="btn btn-secondary interactive conn-mini-btn"
                          @click="emit('select-connection', c.id)"
                        >
                          选择模型
                        </button>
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
                          <span v-if="c.billing" class="meta-tag">{{ c.billing }}</span>
                        </div>
                        <div class="conn-card-detail">
                          <span v-if="c.model" class="mono">固定模型: {{ c.model }}</span>
                          <span v-if="getMemberLabels(c.id).length > 0">
                            429 顺序: {{ getMemberLabels(c.id).map((lbl, idx) => `${idx + 1}. ${lbl}`).join(' → ') }}
                          </span>
                          <span v-else-if="c.detail">{{ c.detail }}</span>
                        </div>
                        <div v-if="getEffectiveError(c)" class="conn-card-error" role="status">
                          {{ getEffectiveError(c) }}
                        </div>
                      </div>
                      <div class="conn-card-actions">
                        <button
                          v-if="groupById.has(c.id)"
                          type="button"
                          class="btn btn-ghost interactive conn-mini-btn"
                          title="编辑分组与故障转移顺序"
                          @click="startEditGroup(c.id)"
                        >
                          <Pencil :size="13" aria-hidden="true" />
                          <span>编辑</span>
                        </button>
                        <button
                          type="button"
                          class="btn btn-secondary interactive conn-mini-btn"
                          @click="emit('select-connection', c.id)"
                        >
                          选择模型
                        </button>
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
                          <span v-if="c.billing" class="meta-tag">{{ c.billing }}</span>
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

                        <div v-if="getEffectiveError(c)" class="conn-card-error" role="status">
                          {{ getEffectiveError(c) }}
                        </div>
                      </div>
                      <div class="conn-card-actions">
                        <button
                          v-if="canEditConnection(c)"
                          type="button"
                          class="btn btn-ghost interactive conn-mini-btn"
                          :disabled="loadingEditId === c.id"
                          title="编辑此配置"
                          @click="startEditConnection(c)"
                        >
                          <Pencil :size="13" aria-hidden="true" />
                          <span>{{ loadingEditId === c.id ? '读取中' : '编辑' }}</span>
                        </button>
                        <button
                          type="button"
                          class="btn btn-ghost interactive conn-mini-btn"
                          :disabled="catalogs[c.id]?.status === 'loading'"
                          title="重新获取模型列表"
                          @click="emit('retry-catalog', c.id)"
                        >
                          <RefreshCw :size="13" aria-hidden="true" />
                          <span>{{ catalogs[c.id]?.status === 'loading' ? '获取中' : '刷新' }}</span>
                        </button>
                        <button
                          type="button"
                          class="btn btn-secondary interactive conn-mini-btn"
                          @click="emit('select-connection', c.id)"
                        >
                          选择模型
                        </button>
                      </div>
                    </div>
                  </div>
                </template>
              </div>
            </section>

            <!-- ── 3. Collapsed Custom Gateway & Advanced Connections ─── -->
            <section ref="formSectionRef" class="conn-disclosure">
              <button
                type="button"
                class="conn-disclosure-trigger interactive"
                :aria-expanded="advancedOpen"
                @click="advancedOpen = !advancedOpen"
              >
                <ChevronDown v-if="advancedOpen" :size="15" aria-hidden="true" />
                <ChevronRight v-else :size="15" aria-hidden="true" />
                <SlidersHorizontal :size="14" aria-hidden="true" />
                <span>
                  {{
                    editingConnectionId
                      ? `编辑连接：${editingConnectionLabel}`
                      : editingGroupId
                        ? `编辑路由分组：${editingGroupLabel}`
                        : '自定义网关与高级配置'
                  }}
                </span>
              </button>

              <div v-if="advancedOpen" class="conn-disclosure-body">
                <div class="conn-tabs conn-tabs--three" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    :aria-selected="connFormTab === 'api'"
                    class="seg-btn interactive"
                    :class="{ 'seg-btn--active': connFormTab === 'api' }"
                    @click="selectFormTab('api')"
                  >
                    {{ editingConnectionId && connFormTab === 'api' ? '编辑 API 连接' : '自定义兼容网关' }}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    :aria-selected="connFormTab === 'runner'"
                    class="seg-btn interactive"
                    :class="{ 'seg-btn--active': connFormTab === 'runner' }"
                    @click="selectFormTab('runner')"
                  >
                    {{ editingConnectionId && connFormTab === 'runner' ? '编辑本机 CLI' : '本机 CLI 账户' }}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    :aria-selected="connFormTab === 'group'"
                    class="seg-btn interactive"
                    :class="{ 'seg-btn--active': connFormTab === 'group' }"
                    @click="selectFormTab('group')"
                  >
                    {{ editingGroupId ? '编辑路由分组' : '路由分组' }}
                  </button>
                </div>

                <!-- Active Edit Mode Notice -->
                <div v-if="editingConnectionId" class="conn-edit-banner">
                  <span>正在编辑连接：<strong>{{ editingConnectionLabel }}</strong>（协议类型已锁定）</span>
                  <button
                    type="button"
                    class="btn btn-ghost interactive conn-mini-btn"
                    @click="cancelEditConnection"
                  >
                    取消编辑
                  </button>
                </div>
                <div v-else-if="editingGroupId && connFormTab === 'group'" class="conn-edit-banner">
                  <span>正在编辑路由分组：<strong>{{ editingGroupLabel }}</strong></span>
                  <button
                    type="button"
                    class="btn btn-ghost interactive conn-mini-btn"
                    @click="cancelEditGroup"
                  >
                    取消编辑
                  </button>
                </div>

                <!-- Tab 1: Custom Compatible Gateway / Manual API Connection -->
                <form v-if="connFormTab === 'api'" class="conn-form" @submit.prevent="submitConnectionForm">
                  <div>
                    <label class="field-label" for="api-base">API 根地址</label>
                    <input
                      id="api-base"
                      v-model="apiForm.baseUrl"
                      type="text"
                      inputmode="url"
                      autocomplete="off"
                      spellcheck="false"
                      class="field-input mono"
                      placeholder=""
                    />
                    <p v-if="!apiForm.label.trim() && derivedGatewayLabel" class="field-hint conn-hint-tight">
                      将自动命名为：{{ derivedGatewayLabel }}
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
                            ? '已保存 API Key（留空将保留原凭据）'
                            : '已配置环境变量凭据（未修改将保留原凭据）'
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
                        <span>清除已保存的凭据</span>
                      </label>
                    </div>
                    <p v-if="baseUrlChangedWithCredential" class="cred-warn-hint">
                      已修改 API 根地址：请填写新凭据，或勾选上方“清除已保存的凭据”。
                    </p>
                  </div>

                  <div class="form-row-grid">
                    <div v-if="apiForm.authMode === 'apiKey'">
                      <label class="field-label" for="api-key">
                        {{ editingConnectionId && editingHasStoredKey ? '新 API Key（留空保留）' : 'API Key（可选）' }}
                      </label>
                      <input
                        id="api-key"
                        v-model="apiForm.apiKey"
                        type="password"
                        autocomplete="off"
                        class="field-input mono"
                        :disabled="Boolean(editingConnectionId && editingClearCredential)"
                        placeholder=""
                        @input="handleCredentialInput"
                      />
                    </div>
                    <div v-else>
                      <label class="field-label" for="api-env">环境变量名</label>
                      <input
                        id="api-env"
                        v-model="apiForm.envName"
                        type="text"
                        class="field-input mono"
                        :disabled="Boolean(editingConnectionId && editingClearCredential)"
                        placeholder=""
                        @input="handleCredentialInput"
                      />
                    </div>

                    <div>
                      <label for="api-protocol" class="field-label">协议类型</label>
                      <select
                        id="api-protocol"
                        v-model="apiForm.kind"
                        class="field-select"
                        :disabled="Boolean(editingConnectionId)"
                      >
                        <option value="openai-compatible">OpenAI 兼容</option>
                        <option value="openai-responses">OpenAI Responses</option>
                        <option value="anthropic-messages">Anthropic Messages</option>
                        <option value="google-generative">Google Generative</option>
                      </select>
                    </div>
                  </div>

                  <div class="gateway-more-bar">
                    <button
                      type="button"
                      class="btn btn-ghost interactive conn-mini-btn"
                      :aria-expanded="customGatewayMoreOpen"
                      @click="customGatewayMoreOpen = !customGatewayMoreOpen"
                    >
                      <ChevronDown v-if="customGatewayMoreOpen" :size="14" aria-hidden="true" />
                      <ChevronRight v-else :size="14" aria-hidden="true" />
                      <span>名称、环境变量与更多选项</span>
                    </button>
                    <button
                      v-if="canDiscoverMagpie"
                      type="button"
                      class="btn btn-ghost interactive conn-mini-btn"
                      :disabled="discoveringMagpie"
                      @click="handleDiscoverMagpie"
                    >
                      <Search :size="13" aria-hidden="true" />
                      <span>{{ discoveringMagpie ? '查找中…' : '查找本机 Magpie' }}</span>
                    </button>
                  </div>

                  <div v-if="magpieNotice" class="conn-info-notice" role="status">
                    {{ magpieNotice }}
                  </div>

                  <div v-if="customGatewayMoreOpen" class="gateway-more-panel">
                    <div class="form-row-grid">
                      <div>
                        <label class="field-label" for="api-label">名称（可选）</label>
                        <input
                          id="api-label"
                          v-model="apiForm.label"
                          type="text"
                          class="field-input"
                          placeholder=""
                        />
                      </div>
                      <div>
                        <label class="field-label" for="api-model">默认模型 ID（可选）</label>
                        <input
                          id="api-model"
                          v-model="apiForm.model"
                          type="text"
                          class="field-input mono"
                          placeholder=""
                        />
                      </div>
                    </div>

                    <div>
                      <label class="field-label" for="api-auth-mode">凭据方式</label>
                      <select
                        id="api-auth-mode"
                        v-model="apiForm.authMode"
                        class="field-select"
                        :disabled="Boolean(editingConnectionId && editingClearCredential)"
                      >
                        <option value="apiKey">API Key</option>
                        <option value="envName">环境变量</option>
                      </select>
                    </div>

                    <!-- Optional Reference Guides from GET /api/connections/providers -->
                    <details class="provider-guides">
                      <summary class="provider-guides-summary">
                        <BookOpen :size="14" aria-hidden="true" />
                        <span>协议参考文档</span>
                        <span v-if="providers.length" class="provider-guides-count">
                          {{ providers.length }}
                        </span>
                      </summary>
                      <div class="provider-guides-body">
                        <div v-if="providersLoading" class="conn-empty">正在读取参考列表…</div>
                        <div v-else-if="providersError" class="provider-guides-err">
                          <span>{{ providersError }}</span>
                          <button
                            type="button"
                            class="btn btn-ghost interactive conn-mini-btn"
                            @click="loadProviders"
                          >
                            重试
                          </button>
                        </div>
                        <div v-else-if="providers.length === 0" class="conn-empty">暂无参考文档条目</div>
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
                                选用协议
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
                      @click="cancelEditConnection"
                    >
                      取消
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
                        placeholder=""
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
                      placeholder=""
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
                    OpenCode 使用其自身的 ACP 与服务商登录配置，无需配置目录。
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
                      @click="cancelEditConnection"
                    >
                      取消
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
                    将 2 个及以上兼容 API 端点组合为单模型路由分组，在 429 限流时按顺序依次切换。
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
                          placeholder=""
                        />
                      </div>
                      <div>
                        <label class="field-label" for="group-model">固定模型 ID</label>
                        <input
                          id="group-model"
                          v-model="groupForm.model"
                          type="text"
                          class="field-input mono"
                          placeholder=""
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
                              <template v-if="c.billing"> · {{ c.billing }}</template>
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
                        @click="cancelEditGroup"
                      >
                        取消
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
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.settings-tabs {display:flex;gap:16px;padding:0 24px;border-bottom:1px solid var(--line)}
.settings-tabs button {font:inherit;color:var(--muted);background:none;border:0;border-bottom:2px solid transparent;padding:10px 0;cursor:pointer}
.settings-tabs button[aria-pressed=true] {color:var(--ink);border-color:currentColor}
.execution-settings {display:grid;grid-template-columns:1fr auto;gap:12px;align-content:start}
.execution-settings p {grid-column:1/-1;color:var(--muted);margin:0}

.mono {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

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
  max-width: 600px;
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
  padding: 13px 16px;
  border-bottom: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.modal-title {
  margin: 0;
  font-size: 15.5px;
  font-weight: 500;
}

.modal-body {
  padding: 14px 16px 18px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

/* ── Compact Searchable Provider Picker ─────────────────────────────────── */

.connect-picker {
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--bg);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.connect-search-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 38px;
  padding: 0 8px 0 11px;
  border-bottom: 1px solid var(--line);
  background: var(--surface);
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

.connect-catalog-err {
  margin: 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.connect-list-pad {
  padding: 14px 12px;
}

.connect-catalog-list {
  max-height: 296px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}

.connect-item {
  border-bottom: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
}

.connect-item:last-child {
  border-bottom: 0;
}

.connect-item--expanded {
  background: color-mix(in srgb, var(--surface-2) 48%, var(--bg));
}

.connect-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 8px 4px 4px;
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

.connect-key-form {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px 10px 32px;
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

@media (max-width: 640px) {
  .form-row-grid {
    grid-template-columns: 1fr;
  }
}
</style>
