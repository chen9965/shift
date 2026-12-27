<script setup lang="ts">
import { Check, RefreshCw, Search, X } from '@lucide/vue';
import ProviderGlyph from '@/components/ProviderGlyph.vue';
import { bi as t } from '@/i18n';
import { computed, nextTick, ref, useId, watch } from 'vue';
import AnchoredPopover from '@/components/AnchoredPopover.vue';
import type {
  Connection,
  ConnectionCatalogState,
  ModelSelection,
} from '@/types/protocol';
import {
  canConnectionUseCustomModel,
  getConnectionCatalogMeta,
  getConnectionBillingLabel,
  getConnectionKindLabel,
  getConnectionSetupMeta,
  isApiConnectionKind,
  isRoutingGroupKind,
  isValidCustomModelId,
  normalizeModelId,
} from '@/utils/format';

defineOptions({
  name: 'ModelPickerMenu',
});

interface MenuModelRow {
  key: string;
  connectionId: string;
  id: string;
  label: string;
  subId: string | null;
  badge: string | null;
  isCustomCommit: boolean;
}

const props = defineProps<{
  open: boolean;
  anchorEl: HTMLElement | null;
  connections: Connection[];
  selectedConnectionId: string;
  initialBrowseId?: string;
  selectedModel: string | null;
  catalogByConnectionId: Record<string, ConnectionCatalogState | undefined>;
}>();

const emit = defineEmits<{
  close: [restoreFocus: boolean];
  'browse-connection': [connectionId: string];
  'retry-catalog': [connectionId: string];
  select: [selection: ModelSelection, restoreFocus: boolean];
  'open-settings': [];
}>();

const modelListId = useId();
const browsedConnectionId = ref('');
const filterQuery = ref('');
const activeIndex = ref(0);

const menuBodyRef = ref<HTMLElement | null>(null);
const filterInputRef = ref<HTMLInputElement | null>(null);
const listScrollRef = ref<HTMLElement | null>(null);
const sourceTabRefs = ref<Record<string, HTMLButtonElement | null>>({});

const availableConnections = computed(() => props.connections.filter((connection) => connection.available));
const browsedConnection = computed<Connection | null>(() => {
  if (!browsedConnectionId.value) {
    return availableConnections.value[0] ?? null;
  }
  return (
    availableConnections.value.find((c) => c.id === browsedConnectionId.value) ??
    availableConnections.value[0] ??
    null
  );
});

const browsedCatalogState = computed<ConnectionCatalogState>(() => {
  const conn = browsedConnection.value;
  if (!conn) {
    return { status: 'idle', data: null, error: null };
  }
  return (
    props.catalogByConnectionId[conn.id] ?? {
      status: 'idle',
      data: null,
      error: null,
    }
  );
});

const browsedCatalog = computed(() => {
  const conn = browsedConnection.value;
  const entry = browsedCatalogState.value;
  if (!conn || !entry.data || entry.data.connectionId !== conn.id) {
    return null;
  }
  return entry.data;
});

const canCustomModel = computed(() =>
  canConnectionUseCustomModel(browsedConnection.value, browsedCatalog.value),
);

function buildRowsForConnection(conn: Connection, includeSourceBadge = false): MenuModelRow[] {
  const entry = props.catalogByConnectionId[conn.id];
  const catalog = entry?.data && entry.data.connectionId === conn.id ? entry.data : null;
  const seen = new Set<string>();
  const rows: MenuModelRow[] = [];

  const configuredModel = normalizeModelId(conn.model);
  const reportedDefault = normalizeModelId(catalog?.defaultModel);
  const committedForThisSource =
    props.selectedConnectionId === conn.id ? normalizeModelId(props.selectedModel) : null;

  if (catalog?.models?.length) {
    for (const m of catalog.models) {
      const id = normalizeModelId(m.id);
      if (!id || seen.has(id)) {
        continue;
      }
      seen.add(id);
      const label = typeof m.label === 'string' && m.label.trim() ? m.label.trim() : id;
      const badge = includeSourceBadge
        ? conn.label
        : id === configuredModel
          ? t('已配置', 'Configured')
          : id === reportedDefault
            ? t('默认', 'Default')
            : null;
      rows.push({
        key: `${conn.id}::${id}`,
        connectionId: conn.id,
        id,
        label,
        subId: label.toLowerCase() !== id.toLowerCase() ? id : null,
        badge,
        isCustomCommit: false,
      });
    }
  }

  // Native clients can withdraw models. Do not offer a stale saved ID as a selectable row.
  if (catalog && !catalog.allowCustomModel) return rows;

  if (reportedDefault && !seen.has(reportedDefault)) {
    seen.add(reportedDefault);
    rows.unshift({
      key: `${conn.id}::${reportedDefault}`,
      connectionId: conn.id,
      id: reportedDefault,
      label: reportedDefault,
      subId: null,
      badge: includeSourceBadge ? conn.label : t('默认', 'Default'),
      isCustomCommit: false,
    });
  }

  if (configuredModel && !seen.has(configuredModel)) {
    seen.add(configuredModel);
    rows.unshift({
      key: `${conn.id}::${configuredModel}`,
      connectionId: conn.id,
      id: configuredModel,
      label: configuredModel,
      subId: null,
      badge: includeSourceBadge ? conn.label : t('已配置', 'Configured'),
      isCustomCommit: false,
    });
  }

  if (committedForThisSource && !seen.has(committedForThisSource)) {
    seen.add(committedForThisSource);
    rows.unshift({
      key: `${conn.id}::${committedForThisSource}`,
      connectionId: conn.id,
      id: committedForThisSource,
      label: committedForThisSource,
      subId: null,
      badge: includeSourceBadge ? conn.label : null,
      isCustomCommit: false,
    });
  }

  return rows;
}

const baseModelRows = computed<MenuModelRow[]>(() => {
  const conn = browsedConnection.value;
  if (!conn) {
    return [];
  }
  return buildRowsForConnection(conn, false);
});

const showSearchOrCustomBar = computed(() => Boolean(browsedConnection.value));

const visibleRows = computed<MenuModelRow[]>(() => {
  const conn = browsedConnection.value;
  if (!conn) {
    return [];
  }
  const rawQuery = filterQuery.value.trim();
  const lowerQuery = rawQuery.toLowerCase();

  let filtered: MenuModelRow[];
  if (rawQuery) {
    const primaryHits = baseModelRows.value.filter(
      (r) =>
        r.label.toLowerCase().includes(lowerQuery) ||
        r.id.toLowerCase().includes(lowerQuery) ||
        conn.label.toLowerCase().includes(lowerQuery),
    );
    const otherHits: MenuModelRow[] = [];
    for (const other of availableConnections.value) {
      if (other.id === conn.id) continue;
      for (const r of buildRowsForConnection(other, true)) {
        if (
          r.label.toLowerCase().includes(lowerQuery) ||
          r.id.toLowerCase().includes(lowerQuery) ||
          other.label.toLowerCase().includes(lowerQuery)
        ) {
          otherHits.push(r);
        }
      }
    }
    filtered = [...primaryHits, ...otherHits];
  } else {
    filtered = baseModelRows.value;
  }

  if (canCustomModel.value && isValidCustomModelId(rawQuery)) {
    const cleanId = normalizeModelId(rawQuery)!;
    const exactExists = filtered.some((r) => r.connectionId === conn.id && r.id === cleanId);
    if (!exactExists) {
      return [
        ...filtered,
        {
          key: `${conn.id}::custom::${cleanId}`,
          connectionId: conn.id,
          id: cleanId,
          label: cleanId,
          subId: null,
          badge: t('使用 ID', 'Use ID'),
          isCustomCommit: true,
        },
      ];
    }
  }

  return filtered;
});

const inputAriaLabel = computed(() => {
  if (canCustomModel.value) {
    return t('搜索全部模型或输入模型 ID', 'Search models or enter a model ID');
  }
  return t('搜索全部模型…', 'Search all models…');
});

const isInitialCatalogLoading = computed(
  () => browsedCatalogState.value.status === 'loading' && !browsedCatalog.value,
);

function getSourceTooltip(conn: Connection): string {
  const isCli = !isApiConnectionKind(conn.kind) && !isRoutingGroupKind(conn.kind);
  const setup = getConnectionSetupMeta(conn.readiness?.setup, conn.available, isCli).label;
  const parts = [conn.label, getConnectionKindLabel(conn.kind)];
  if (conn.billing) {
    parts.push(getConnectionBillingLabel(conn.billing).replace(/^API · /, ''));
  }
  parts.push(setup);
  if (conn.readiness?.lastSuccessAt) {
    parts.push(t('已验证调用', 'Verified request'));
  }
  return parts.join(' · ');
}

const footerReadinessText = computed(() => {
  const conn = browsedConnection.value;
  if (!conn) {
    return '';
  }
  const isCli = !isApiConnectionKind(conn.kind) && !isRoutingGroupKind(conn.kind);
  const setupLabel = getConnectionSetupMeta(conn.readiness?.setup, conn.available, isCli).label;
  const parts: string[] = [];
  if (conn.readiness?.lastSuccessAt) {
    parts.push(t('已验证调用', 'Verified request'));
  } else {
    parts.push(setupLabel);
  }
  if (conn.readiness?.catalog && !isRoutingGroupKind(conn.kind)) {
    const catLabel = getConnectionCatalogMeta(conn.readiness.catalog).label;
    if (conn.readiness.catalog === 'failed' || conn.readiness.catalog === 'manual') {
      parts.push(catLabel);
    }
  }
  return parts.join(' · ');
});

function setSourceTabRef(id: string, el: unknown): void {
  sourceTabRefs.value[id] = el instanceof HTMLButtonElement ? el : null;
}

function isRowCommitted(row: MenuModelRow): boolean {
  if (row.isCustomCommit) {
    return false;
  }
  return (
    row.connectionId === props.selectedConnectionId &&
    normalizeModelId(props.selectedModel) === row.id
  );
}

function syncActiveIndexToSelection(): void {
  const rows = visibleRows.value;
  if (rows.length === 0) {
    activeIndex.value = -1;
    return;
  }
  const committedIdx = rows.findIndex((r) => isRowCommitted(r));
  activeIndex.value = committedIdx !== -1 ? committedIdx : 0;
}

function scrollActiveOptionIntoView(): void {
  void nextTick(() => {
    const container = listScrollRef.value;
    if (!container || activeIndex.value < 0) {
      return;
    }
    const activeEl = container.querySelector<HTMLElement>(
      `[data-opt-idx="${activeIndex.value}"]`,
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  });
}

function focusPrimaryControl(): void {
  void nextTick(() => {
    if (showSearchOrCustomBar.value && filterInputRef.value) {
      filterInputRef.value.focus({ preventScroll: true });
    } else {
      menuBodyRef.value?.focus({ preventScroll: true });
    }
    scrollActiveOptionIntoView();
  });
}

function switchBrowsedSource(connId: string, focusTab = false): void {
  if (!connId) {
    return;
  }
  browsedConnectionId.value = connId;
  filterQuery.value = '';
  emit('browse-connection', connId);
  void nextTick(() => {
    syncActiveIndexToSelection();
    if (focusTab) {
      sourceTabRefs.value[connId]?.focus({ preventScroll: true });
    } else {
      focusPrimaryControl();
    }
  });
}

function cycleSourceByOffset(delta: number, focusTab = false): void {
  const list = availableConnections.value;
  if (list.length <= 1) {
    return;
  }
  const curIdx = list.findIndex((c) => c.id === browsedConnection.value?.id);
  const nextIdx = ((curIdx === -1 ? 0 : curIdx) + delta + list.length) % list.length;
  switchBrowsedSource(list[nextIdx].id, focusTab);
}

function commitRow(row: MenuModelRow, restoreFocus: boolean): void {
  const connId = row.connectionId || browsedConnection.value?.id;
  if (!connId) {
    return;
  }
  emit('select', { connectionId: connId, model: row.id }, restoreFocus);
}

function commitCustomQuery(restoreFocus: boolean): void {
  const conn = browsedConnection.value;
  if (!conn || !canCustomModel.value) {
    return;
  }
  const cleanId = normalizeModelId(filterQuery.value);
  if (!cleanId) {
    return;
  }
  emit('select', { connectionId: conn.id, model: cleanId }, restoreFocus);
}

function handleMenuKeydown(e: KeyboardEvent): void {
  if (e.isComposing) {
    return;
  }

  if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    e.preventDefault();
    cycleSourceByOffset(e.key === 'ArrowRight' ? 1 : -1, false);
    return;
  }

  const rows = visibleRows.value;
  if (e.key === 'ArrowDown') {
    if (rows.length > 0) {
      e.preventDefault();
      activeIndex.value = activeIndex.value < 0 ? 0 : (activeIndex.value + 1) % rows.length;
      scrollActiveOptionIntoView();
    }
    return;
  }

  if (e.key === 'ArrowUp') {
    if (rows.length > 0) {
      e.preventDefault();
      activeIndex.value =
        activeIndex.value <= 0 ? rows.length - 1 : activeIndex.value - 1;
      scrollActiveOptionIntoView();
    }
    return;
  }

  if (e.key === 'Enter') {
    const target = e.target as HTMLElement | null;
    if (
      target instanceof HTMLButtonElement &&
      !target.hasAttribute('data-opt-idx')
    ) {
      return;
    }
    if (rows.length > 0 && activeIndex.value >= 0 && rows[activeIndex.value]) {
      e.preventDefault();
      commitRow(rows[activeIndex.value], true);
      return;
    }
    if (canCustomModel.value && isValidCustomModelId(filterQuery.value)) {
      e.preventDefault();
      commitCustomQuery(true);
    }
  }
}

function handleSourceTabKeydown(e: KeyboardEvent): void {
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault();
    e.stopPropagation();
    cycleSourceByOffset(e.key === 'ArrowRight' ? 1 : -1, true);
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    e.stopPropagation();
    focusPrimaryControl();
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) {
      filterQuery.value = '';
      return;
    }
    const preferred=props.initialBrowseId || props.selectedConnectionId;
    const initialConnId =
      preferred && availableConnections.value.some((c) => c.id === preferred)
        ? preferred
        : (availableConnections.value[0]?.id ?? '');
    browsedConnectionId.value = initialConnId;
    filterQuery.value = '';
    if (initialConnId) {
      emit('browse-connection', initialConnId);
    }
    syncActiveIndexToSelection();
    focusPrimaryControl();
  },
);

watch(
  () => browsedConnection.value?.id,
  (id) => {
    if (!props.open || id === browsedConnectionId.value) return;
    browsedConnectionId.value = id ?? '';
    filterQuery.value = '';
    if (id) emit('browse-connection', id);
  },
);

watch(
  () => [visibleRows.value, filterQuery.value],
  () => {
    if (!props.open) {
      return;
    }
    const rows = visibleRows.value;
    if (rows.length === 0) {
      activeIndex.value = -1;
    } else if (filterQuery.value.trim().length > 0) {
      activeIndex.value = 0;
    } else {
      syncActiveIndexToSelection();
    }
    scrollActiveOptionIntoView();
  },
);
</script>

<template>
  <AnchoredPopover
    :open="open"
    :anchor-el="anchorEl"
    align="end"
    :width="408"
    :preferred-max-height="442"
    role="dialog"
    :aria-label="t('选择模型与来源', 'Choose model and account')"
    @close="(restoreFocus) => emit('close', restoreFocus)"
  >
    <div
      ref="menuBodyRef"
      class="model-menu"
      tabindex="-1"
      @keydown="handleMenuKeydown"
    >
      <!-- Empty Connections State -->
      <div v-if="availableConnections.length === 0" class="model-menu-empty">
        <span>{{ t('当前没有可用模型。请先在连接设置中添加服务。', 'Connect a provider to choose a model.') }}</span>
      </div>

      <template v-else>
        <!-- Quiet Source / Account Switcher -->
        <div
          class="source-strip"
          role="tablist"
          :aria-label="t('模型来源账户', 'Model accounts')"
          @keydown="handleSourceTabKeydown"
        >
          <button
            v-for="conn in availableConnections"
            :key="conn.id"
            :ref="(el) => setSourceTabRef(conn.id, el)"
            type="button"
            role="tab"
            :aria-selected="browsedConnection?.id === conn.id"
            :tabindex="browsedConnection?.id === conn.id ? 0 : -1"
            class="source-pill interactive"
            :class="{
              'source-pill--active': browsedConnection?.id === conn.id,
              'source-pill--offline':
                !conn.available ||
                conn.readiness?.setup === 'client_missing' ||
                conn.readiness?.setup === 'missing_credential',
            }"
            :title="getSourceTooltip(conn)"
            @click="switchBrowsedSource(conn.id, false)"
          >
            <!-- Provider Glyph (14px consistent stroke) -->
            <ProviderGlyph :kind="conn.kind" :size="16" />
            <span class="source-pill-label">{{ conn.label }}</span>
            <span
              v-if="selectedConnectionId === conn.id && selectedModel"
              class="source-committed-dot"
              aria-hidden="true"
            ></span>
          </button>
        </div>

        <!-- Search / Custom Model ID Input (zero placeholder examples) -->
        <div v-if="showSearchOrCustomBar" class="model-search-row">
          <Search class="model-search-icon" :size="17" aria-hidden="true" />
          <input
            ref="filterInputRef"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded="true"
            :aria-controls="modelListId"
            :aria-activedescendant="!isInitialCatalogLoading && visibleRows[activeIndex] ? modelListId + '-' + activeIndex : undefined"
            v-model="filterQuery"
            type="text"
            class="model-search-input"
            :class="{ 'model-search-input--mono': canCustomModel && baseModelRows.length === 0 }"
            :placeholder="inputAriaLabel"
            autocomplete="off"
            spellcheck="false"
            :aria-label="inputAriaLabel"
          />
          <button
            v-if="filterQuery.trim().length > 0 && canCustomModel && isValidCustomModelId(filterQuery)"
            type="button"
            class="model-custom-apply interactive"
            @click="commitCustomQuery(false)"
          >
            {{ t('使用', 'Use') }}
          </button>
          <button
            v-else-if="filterQuery.length > 0"
            type="button"
            class="model-search-clear interactive"
            :aria-label="t('清空输入', 'Clear search')"
            @click="
              filterQuery = '';
              focusPrimaryControl();
            "
          >
            <X :size="15" aria-hidden="true" />
          </button>
        </div>

        <!-- Surface-owned Catalog or Last Inference Error Notice with Retry -->
        <div
          v-if="
            browsedConnection &&
            (browsedCatalogState.status === 'error' || browsedConnection.readiness?.lastError)
          "
          class="model-catalog-error"
          role="status"
        >
          <span
            class="model-catalog-error-text"
            :title="browsedCatalogState.error || browsedConnection.readiness?.lastError || t('目录暂不可用', 'Catalog unavailable')"
          >
            {{ browsedCatalogState.error || browsedConnection.readiness?.lastError || t('目录暂不可用', 'Catalog unavailable') }}
            <template v-if="canCustomModel"> · {{ t('可在上方输入模型 ID', 'Enter a model ID above') }}</template>
          </span>
          <button
            v-if="!isRoutingGroupKind(browsedConnection.kind)"
            type="button"
            class="model-retry-btn interactive"
            :disabled="browsedCatalogState.status === 'loading'"
            @click="emit('retry-catalog', browsedConnection.id)"
          >
            {{ t('重试', 'Retry') }}
          </button>
        </div>

        <!-- Scrollable Model Listbox -->
        <div
          ref="listScrollRef"
          :id="modelListId"
          class="model-list-scroll"
          role="listbox"
          :aria-label="[browsedConnection?.label, t('模型列表', 'Models')].filter(Boolean).join(' ')"
        >
          <!-- Loading Skeletons -->
          <div v-if="isInitialCatalogLoading" class="model-skeleton-wrap" aria-busy="true">
            <div class="model-skeleton-row"></div>
            <div class="model-skeleton-row"></div>
            <div class="model-skeleton-row"></div>
          </div>

          <template v-else-if="visibleRows.length > 0">
            <button
              v-for="(row, idx) in visibleRows"
              :key="row.key"
              type="button"
              role="option"
              tabindex="-1"
              :id="modelListId + '-' + idx"
              :data-opt-idx="idx"
              :aria-selected="isRowCommitted(row)"
              class="model-option"
              :class="{
                'model-option--active': activeIndex === idx,
                'model-option--committed': isRowCommitted(row),
              }"
              @pointermove="activeIndex = idx"
              @mousedown.prevent
              @click="commitRow(row, false)"
            >
              <span class="model-opt-check" aria-hidden="true">
                <Check v-if="isRowCommitted(row)" :size="16" aria-hidden="true" />
              </span>

              <span class="model-opt-main">
                <span
                  class="model-opt-label"
                  :class="{ mono: row.isCustomCommit || row.label === row.id }"
                >
                  {{ row.label }}
                </span>
                <span v-if="row.subId" class="model-opt-id mono">{{ row.subId }}</span>
              </span>

              <span v-if="row.badge" class="model-opt-badge">{{ row.badge }}</span>
            </button>
          </template>

          <div v-else class="model-list-empty">
            <template v-if="filterQuery.trim().length > 0">
              {{ t('无匹配模型', 'No matching models') }}
            </template>
            <template v-else-if="canCustomModel">
              {{ browsedCatalog?.detail || t('请在上方输入真实模型 ID', 'Enter the model ID above') }}
            </template>
            <template v-else>
              <span>{{ t('暂无可用模型选项', 'No models available') }}</span>
              <button
                v-if="browsedConnection && browsedCatalogState.status !== 'error'"
                type="button"
                class="model-retry-btn interactive"
                @click="emit('retry-catalog', browsedConnection.id)"
              >
                {{ t('重新获取', 'Reload') }}
              </button>
            </template>
          </div>
        </div>
      </template>

      <!-- Quiet Footer: Honest Readiness + Manual Catalog Refresh + Connection Settings -->
      <div class="model-menu-footer">
        <span
          v-if="browsedConnection"
          class="model-footer-meta"
          :title="getSourceTooltip(browsedConnection)"
        >
          {{ footerReadinessText }}
        </span>
        <div class="model-footer-actions">
          <button
            v-if="browsedConnection && !isRoutingGroupKind(browsedConnection.kind)"
            type="button"
            class="model-settings-btn interactive"
            :disabled="browsedCatalogState.status === 'loading'"
            :title="t('重新拉取该连接的模型目录', 'Refresh this account’s models')"
            @click="emit('retry-catalog', browsedConnection.id)"
          >
            <RefreshCw :size="13" aria-hidden="true" />
            <span>{{ browsedCatalogState.status === 'loading' ? t('获取中', 'Loading') : t('刷新目录', 'Refresh') }}</span>
          </button>
          <button
            type="button"
            class="model-settings-btn interactive"
            @click="emit('open-settings')"
          >
            {{ t('连接设置…', 'Connections…') }}
          </button>
        </div>
      </div>
    </div>
  </AnchoredPopover>
</template>

<style scoped>
.model-menu {
  display: flex;
  flex-direction: column;
  min-height: 0;
  max-height: inherit;
  outline: none;
}

.model-menu-empty {
  padding: 18px 14px;
  font-size: 13px;
  color: var(--faint);
  text-align: center;
}

.source-strip {
  display: flex;
  flex-wrap: wrap;
  max-height: 88px;
  align-items: center;
  gap: 4px;
  padding: 6px 6px 5px;
  border-bottom: 1px solid var(--line);
  overflow-y: auto;
  flex-shrink: 0;
}

.source-pill {
  height: 28px;
  padding: 0 9px;
  border-radius: var(--radius-md);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 500;
  color: var(--muted);
  white-space: nowrap;
  flex-shrink: 0;
  border: 1px solid transparent;
  transition:
    color var(--dur-1) var(--ease-out),
    background-color var(--dur-1) var(--ease-out),
    border-color var(--dur-1) var(--ease-out);
}

.source-pill--active {
  background: var(--surface-2);
  color: var(--ink);
  border-color: var(--line);
}

.source-pill--offline {
  opacity: 0.74;
}

.source-icon {
  flex-shrink: 0;
}

.source-pill-label {
  max-width: 112px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.source-committed-dot {
  width: 5px;
  height: 5px;
  border-radius: var(--radius-pill);
  background: var(--accent);
  flex-shrink: 0;
}

.model-search-row {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 34px;
  padding: 0 10px;
  border-bottom: 1px solid var(--line);
  flex-shrink: 0;
}

.model-search-icon {
  color: var(--faint);
  flex-shrink: 0;
}

.model-search-input {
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

.model-search-input:focus-visible {
  box-shadow: none;
}

.model-search-input--mono,
.mono {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.model-custom-apply {
  height: 22px;
  padding: 0 8px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  border: 1px solid var(--line);
  color: var(--ink);
  font-size: 12px;
  font-weight: 500;
  flex-shrink: 0;
}

.model-search-clear {
  width: 22px;
  height: 22px;
  border-radius: var(--radius-sm);
  color: var(--faint);
  font-size: 14px;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.model-catalog-error {
  padding: 6px 10px;
  border-bottom: 1px solid var(--line);
  background: var(--fail-soft);
  color: var(--fail);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  flex-shrink: 0;
}

.model-catalog-error-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.model-retry-btn {
  height: 22px;
  padding: 0 8px;
  border-radius: var(--radius-sm);
  border: 1px solid currentColor;
  font-size: 12px;
  font-weight: 500;
  color: inherit;
  flex-shrink: 0;
}

.model-list-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 5px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  scrollbar-width: thin;
}

.model-skeleton-wrap {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 4px;
}

.model-skeleton-row {
  height: 30px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  opacity: 0.65;
}

.model-option {
  width: 100%;
  min-height: 32px;
  padding: 7px 10px;
  border-radius: var(--radius-md);
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: left;
  color: var(--muted);
  flex: 0 0 auto;
  transition:
    background-color var(--dur-1) var(--ease-out),
    color var(--dur-1) var(--ease-out);
}

.model-option--active {
  background: var(--surface-2);
  color: var(--ink);
}

.model-option--committed {
  color: var(--ink);
}

.model-option--committed .model-opt-label {
  font-weight: 500;
}

.model-opt-check {
  width: 14px;
  height: 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--accent);
  flex-shrink: 0;
}

.model-opt-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.model-opt-label {
  font-size: 14px;
  font-weight: 400;
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.model-opt-id {
  font-size: 11.5px;
  color: var(--faint);
  line-height: 1.25;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.model-opt-badge {
  padding: 1px 6px;
  border-radius: var(--radius-xs);
  background: var(--bg);
  border: 1px solid var(--line);
  color: var(--muted);
  font-size: 12px;
  line-height: 1.35;
  white-space: nowrap;
  flex-shrink: 0;
}

.model-list-empty {
  padding: 14px 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  color: var(--faint);
}

.model-menu-footer {
  padding: 5px 8px 5px 10px;
  border-top: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-shrink: 0;
}

.model-footer-meta {
  font-size: 12px;
  color: var(--faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.model-footer-actions {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.model-settings-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 8px;
  border-radius: var(--radius-sm);
  font-size: 12px;
  font-weight: 500;
  color: var(--muted);
  white-space: nowrap;
  transition: color var(--dur-1) var(--ease-out);
}

@media (hover: hover) and (pointer: fine) {
  .model-settings-btn:hover {
    color: var(--ink);
  }
}
</style>
