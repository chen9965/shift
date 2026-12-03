<script setup lang="ts">
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FolderOpen,
  Layers,
  Pencil,
  RefreshCw,
  Search,
  X,
} from '@lucide/vue';
import { computed, nextTick, reactive, ref, watch } from 'vue';
import ConnectionQuota from '@/components/ConnectionQuota.vue';
import ProviderGlyph from '@/components/ProviderGlyph.vue';
import { requestApi, shiftApi } from '@/services/api';
import type {
  ApiConnectionKind,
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
  connections: Connection[];
  selectedModel: ModelSelection | null;
  catalogs: Record<string, ConnectionCatalogState | undefined>;
}>();

const emit = defineEmits<{
  close: [];
  'select-connection': [connectionId: string];
  'browse-catalog': [connectionId: string];
  'retry-catalog': [connectionId: string];
  'connection-saved': [connection: Connection];
  'groups-changed': [];
  toast: [message: string, tone: 'neutral' | 'done' | 'fail'];
}>();

type FormTab = 'api' | 'runner' | 'group';

const formSectionRef = ref<HTMLElement | null>(null);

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
  kind: ApiConnectionKind | '';
  label: string;
  baseUrl: string;
  model: string;
  authMode: 'apiKey' | 'envName';
  apiKey: string;
  envName: string;
}>({
  kind: '',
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
  () =>
    !editingConnectionId.value ||
    apiForm.kind === 'openai-compatible',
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

function resetApiForm(): void {
  apiForm.kind = '';
  apiForm.label = '';
  apiForm.baseUrl = '';
  apiForm.model = '';
  apiForm.authMode = 'apiKey';
  apiForm.apiKey = '';
  apiForm.envName = '';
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

    if (isApiConnectionKind(cfg.kind)) {
      connFormTab.value = 'api';
      apiForm.kind = cfg.kind;
      apiForm.label = cfg.label;
      apiForm.baseUrl = cfg.baseUrl ?? '';
      apiForm.model = cfg.model ?? '';
      apiForm.authMode = cfg.envName ? 'envName' : 'apiKey';
      apiForm.apiKey = '';
      apiForm.envName = cfg.envName ?? '';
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
      ? `已发现本机 Magpie (${result.version})，已填入 OpenAI 兼容协议与地址；请按需填写名称、凭据与模型后保存。`
      : '已发现本机 Magpie，已填入 OpenAI 兼容协议与地址；请按需填写名称、凭据与模型后保存。';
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
      if (!apiForm.kind || !apiForm.label.trim() || !apiForm.baseUrl.trim()) {
        connFormError.value = '请选择协议，并填写名称与 API 根地址';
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
        label: apiForm.label.trim(),
        baseUrl: apiForm.baseUrl.trim(),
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
  () => props.open,
  (isOpen) => {
    if (!isOpen) {
      return;
    }
    if (!providersLoaded.value && !providersLoading.value) {
      void loadProviders();
    }
    void loadGroups();
  },
);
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
            <h2 id="conn-modal-title" class="modal-title">模型与代理连接</h2>
            <button
              type="button"
              class="icon-btn interactive"
              aria-label="关闭连接管理"
              @click="emit('close')"
            >
              <X :size="18" aria-hidden="true" />
            </button>
          </div>

          <div class="modal-body">
            <!-- API Connections -->
            <div class="conn-section-label">API 连接</div>
            <div v-if="apiConnections.length === 0" class="conn-empty">
              尚未保存 API 连接，可在下方填写自己的服务地址与凭据
            </div>
            <div v-else class="conn-list">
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
                    <span v-else class="conn-chip" data-tone="neutral">尚未验证调用</span>
                  </div>

                  <div class="conn-card-detail">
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
                    <RefreshCw :size="14" aria-hidden="true" />
                    <span>{{ catalogs[c.id]?.status === 'loading' ? '获取中' : '刷新目录' }}</span>
                  </button>
                  <button
                    type="button"
                    class="btn btn-secondary interactive"
                    @click="emit('select-connection', c.id)"
                  >
                    选择模型
                  </button>
                </div>
              </div>
            </div>

            <!-- Opt-in Routing Groups -->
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
                    <div class="conn-status-row">
                      <span
                        class="conn-chip"
                        :data-tone="getConnectionSetupMeta(c.readiness?.setup, c.available, false).tone"
                      >
                        {{ getConnectionSetupMeta(c.readiness?.setup, c.available, false).label }}
                      </span>
                      <span
                        v-if="c.readiness?.lastSuccessAt"
                        class="conn-chip"
                        data-tone="done"
                      >
                        已验证调用 · {{ formatRelativeTime(c.readiness.lastSuccessAt) }}
                      </span>
                      <span v-else class="conn-chip" data-tone="neutral">尚未验证调用</span>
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
                      class="btn btn-secondary interactive"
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

            <!-- Local CLI Detection -->
            <template v-if="cliConnections.length > 0">
              <div class="conn-section-label">本机 CLI 检测</div>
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
                      <span v-else class="conn-chip" data-tone="neutral">尚未验证调用</span>
                    </div>

                    <div class="conn-card-detail">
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
                      <RefreshCw :size="14" aria-hidden="true" />
                      <span>{{ catalogs[c.id]?.status === 'loading' ? '获取中' : '刷新目录' }}</span>
                    </button>
                    <button
                      type="button"
                      class="btn btn-secondary interactive"
                      @click="emit('select-connection', c.id)"
                    >
                      选择模型
                    </button>
                  </div>
                </div>
              </div>
            </template>

            <!-- Add / Edit Connection or Routing Group -->
            <div ref="formSectionRef" class="conn-add-block">
              <div class="conn-tabs conn-tabs--three" role="tablist">
                <button
                  type="button"
                  role="tab"
                  :aria-selected="connFormTab === 'api'"
                  class="seg-btn interactive"
                  :class="{ 'seg-btn--active': connFormTab === 'api' }"
                  @click="selectFormTab('api')"
                >
                  {{ editingConnectionId && connFormTab === 'api' ? '编辑 API 连接' : '添加 API 连接' }}
                </button>
                <button
                  type="button"
                  role="tab"
                  :aria-selected="connFormTab === 'runner'"
                  class="seg-btn interactive"
                  :class="{ 'seg-btn--active': connFormTab === 'runner' }"
                  @click="selectFormTab('runner')"
                >
                  {{ editingConnectionId && connFormTab === 'runner' ? '编辑本机 CLI 配置' : '本机 CLI 账户' }}
                </button>
                <button
                  type="button"
                  role="tab"
                  :aria-selected="connFormTab === 'group'"
                  class="seg-btn interactive"
                  :class="{ 'seg-btn--active': connFormTab === 'group' }"
                  @click="selectFormTab('group')"
                >
                  {{ editingGroupId ? '编辑路由分组' : '创建路由分组' }}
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

              <!-- Tab 1: API Connection -->
              <form v-if="connFormTab === 'api'" class="conn-form" @submit.prevent="submitConnectionForm">
                <div class="api-protocol-row">
                  <div class="api-protocol-col">
                    <label for="api-protocol" class="field-label">协议类型</label>
                    <select
                      id="api-protocol"
                      v-model="apiForm.kind"
                      class="field-select"
                      :disabled="Boolean(editingConnectionId)"
                    >
                      <option value="" disabled>选择 API 协议</option>
                      <option value="openai-compatible">OpenAI 兼容 (Chat Completions)</option>
                      <option value="openai-responses">OpenAI Responses</option>
                      <option value="anthropic-messages">Anthropic Messages</option>
                      <option value="google-generative">Google Generative</option>
                    </select>
                  </div>
                  <button
                    v-if="canDiscoverMagpie"
                    type="button"
                    class="btn btn-secondary interactive magpie-discover-btn"
                    :disabled="discoveringMagpie"
                    @click="handleDiscoverMagpie"
                  >
                    <Search :size="14" aria-hidden="true" />
                    <span>{{ discoveringMagpie ? '查找中…' : '查找本机 Magpie' }}</span>
                  </button>
                </div>

                <div v-if="magpieNotice" class="conn-info-notice" role="status">
                  {{ magpieNotice }}
                </div>

                <div class="form-row-grid">
                  <div>
                    <label class="field-label" for="api-label">名称</label>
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
                <p class="field-hint conn-hint-tight">
                  模型 ID 可留空；保存后可通过模型选择器自动拉取目录或手动输入真实模型 ID。
                </p>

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
                  <p class="field-hint">填写所选服务商的 API 根地址（包含版本路径），支持局域网私有 HTTP。</p>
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
                  <div v-if="apiForm.authMode === 'apiKey'">
                    <label class="field-label" for="api-key">
                      {{ editingConnectionId && editingHasStoredKey ? '新 API Key（留空保留原凭据）' : 'API Key' }}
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
                            <span>{{ copiedDocId === guide.id ? '已复制' : '复制地址' }}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </details>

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
                  按需将 2 个及以上相同服务商计费口径的兼容 API 端点组合为单模型路由分组，按列表顺序在 429 限流时依次切换，不会写入外部配置文件。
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
                    <span class="field-label">选择成员端点（仅限 API 端点，至少 2 个）</span>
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
                    <span class="field-label">429 故障转移顺序（按顺序依次尝试）</span>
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
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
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
  max-width: 660px;
  max-height: 88vh;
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
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.conn-card-main {
  order: -1;
  flex: 1 1 220px;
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
  margin-top: 6px;
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.conn-chip {
  padding: 1px 6px;
  border-radius: var(--radius-xs);
  font-size: 11px;
  line-height: 1.45;
  background: var(--surface-2);
  color: var(--muted);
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
  margin-top: 5px;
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
  gap: 6px;
  flex-shrink: 0;
  flex-wrap: wrap;
}

.conn-mini-btn {
  height: 28px;
  padding: 0 8px;
  font-size: 12px;
}

.conn-add-block {
  margin-top: 6px;
  padding-top: 14px;
  border-top: 1px solid var(--line);
}

.conn-tabs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
  padding: 3px;
  border-radius: var(--radius-md);
  background: var(--surface-2);
  margin-bottom: 12px;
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
  margin-bottom: 12px;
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
  gap: 12px;
}

.api-protocol-row {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  flex-wrap: wrap;
}

.api-protocol-col {
  flex: 1 1 220px;
  min-width: 0;
}

.magpie-discover-btn {
  height: 36px;
  flex-shrink: 0;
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
  margin: 0;
}

.form-row-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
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
  background: var(--bg);
  padding: 8px 10px;
}

.provider-guides-summary {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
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
  gap: 8px;
  max-height: 180px;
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
  font-size: 12.5px;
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
