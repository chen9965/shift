<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import AnchoredPopover from '@/components/AnchoredPopover.vue';
import type {
  Connection,
  ConnectionCatalogState,
  ModelSelection,
} from '@/types/protocol';
import {
  canConnectionUseCustomModel,
  getConnectionKindLabel,
  isValidCustomModelId,
  normalizeModelId,
} from '@/utils/format';

defineOptions({
  name: 'ModelPickerMenu',
});

interface MenuModelRow {
  key: string;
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

const browsedConnectionId = ref('');
const filterQuery = ref('');
const activeIndex = ref(0);

const menuBodyRef = ref<HTMLElement | null>(null);
const filterInputRef = ref<HTMLInputElement | null>(null);
const listScrollRef = ref<HTMLElement | null>(null);
const sourceTabRefs = ref<Record<string, HTMLButtonElement | null>>({});

const browsedConnection = computed<Connection | null>(() => {
  if (!browsedConnectionId.value) {
    return props.connections[0] ?? null;
  }
  return (
    props.connections.find((c) => c.id === browsedConnectionId.value) ??
    props.connections[0] ??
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

const baseModelRows = computed<MenuModelRow[]>(() => {
  const conn = browsedConnection.value;
  if (!conn) {
    return [];
  }
  const catalog = browsedCatalog.value;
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
      const badge =
        id === configuredModel ? '已配置' : id === reportedDefault ? '默认' : null;
      rows.push({
        key: `${conn.id}::${id}`,
        id,
        label,
        subId: label.toLowerCase() !== id.toLowerCase() ? id : null,
        badge,
        isCustomCommit: false,
      });
    }
  }

  if (reportedDefault && !seen.has(reportedDefault)) {
    seen.add(reportedDefault);
    rows.unshift({
      key: `${conn.id}::${reportedDefault}`,
      id: reportedDefault,
      label: reportedDefault,
      subId: null,
      badge: '默认',
      isCustomCommit: false,
    });
  }

  if (configuredModel && !seen.has(configuredModel)) {
    seen.add(configuredModel);
    rows.unshift({
      key: `${conn.id}::${configuredModel}`,
      id: configuredModel,
      label: configuredModel,
      subId: null,
      badge: '已配置',
      isCustomCommit: false,
    });
  }

  if (committedForThisSource && !seen.has(committedForThisSource)) {
    seen.add(committedForThisSource);
    rows.unshift({
      key: `${conn.id}::${committedForThisSource}`,
      id: committedForThisSource,
      label: committedForThisSource,
      subId: null,
      badge: null,
      isCustomCommit: false,
    });
  }

  return rows;
});

const showSearchOrCustomBar = computed(
  () =>
    Boolean(browsedConnection.value) &&
    (canCustomModel.value ||
      baseModelRows.value.length > 5 ||
      filterQuery.value.trim().length > 0),
);

const visibleRows = computed<MenuModelRow[]>(() => {
  const conn = browsedConnection.value;
  if (!conn) {
    return [];
  }
  const rawQuery = filterQuery.value.trim();
  const lowerQuery = rawQuery.toLowerCase();

  const filtered = rawQuery
    ? baseModelRows.value.filter(
        (r) =>
          r.label.toLowerCase().includes(lowerQuery) ||
          r.id.toLowerCase().includes(lowerQuery),
      )
    : baseModelRows.value;

  if (canCustomModel.value && isValidCustomModelId(rawQuery)) {
    const cleanId = normalizeModelId(rawQuery)!;
    const exactExists = filtered.some((r) => r.id === cleanId);
    if (!exactExists) {
      return [
        ...filtered,
        {
          key: `${conn.id}::custom::${cleanId}`,
          id: cleanId,
          label: cleanId,
          subId: null,
          badge: '使用 ID',
          isCustomCommit: true,
        },
      ];
    }
  }

  return filtered;
});

const inputAriaLabel = computed(() => {
  if (canCustomModel.value) {
    return baseModelRows.value.length > 0 ? '搜索模型或输入真实模型 ID' : '输入真实模型 ID';
  }
  return '搜索模型';
});

const isInitialCatalogLoading = computed(
  () => browsedCatalogState.value.status === 'loading' && !browsedCatalog.value,
);

function setSourceTabRef(id: string, el: unknown): void {
  sourceTabRefs.value[id] = el instanceof HTMLButtonElement ? el : null;
}

function isRowCommitted(row: MenuModelRow): boolean {
  if (row.isCustomCommit || !browsedConnection.value) {
    return false;
  }
  return (
    browsedConnection.value.id === props.selectedConnectionId &&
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
  const list = props.connections;
  if (list.length <= 1) {
    return;
  }
  const curIdx = list.findIndex((c) => c.id === browsedConnection.value?.id);
  const nextIdx = ((curIdx === -1 ? 0 : curIdx) + delta + list.length) % list.length;
  switchBrowsedSource(list[nextIdx].id, focusTab);
}

function commitRow(row: MenuModelRow, restoreFocus: boolean): void {
  const conn = browsedConnection.value;
  if (!conn) {
    return;
  }
  emit('select', { connectionId: conn.id, model: row.id }, restoreFocus);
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
      preferred && props.connections.some((c) => c.id === preferred)
        ? preferred
        : (props.connections[0]?.id ?? '');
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
  () => [visibleRows.value.length, filterQuery.value],
  () => {
    if (!props.open) {
      return;
    }
    const rows = visibleRows.value;
    if (rows.length === 0) {
      activeIndex.value = -1;
    } else if (filterQuery.value.trim().length > 0) {
      activeIndex.value = 0;
    } else if (activeIndex.value < 0 || activeIndex.value >= rows.length) {
      syncActiveIndexToSelection();
    }
  },
);
</script>

<template>
  <AnchoredPopover
    :open="open"
    :anchor-el="anchorEl"
    align="end"
    :width="324"
    :preferred-max-height="396"
    role="dialog"
    aria-label="选择模型与来源"
    @close="(restoreFocus) => emit('close', restoreFocus)"
  >
    <div
      ref="menuBodyRef"
      class="model-menu"
      tabindex="-1"
      @keydown="handleMenuKeydown"
    >
      <!-- Empty Connections State -->
      <div v-if="connections.length === 0" class="model-menu-empty">
        <span>尚未配置模型来源</span>
      </div>

      <template v-else>
        <!-- Quiet Source / Account Switcher -->
        <div
          class="source-strip"
          role="tablist"
          aria-label="模型来源账户"
          @keydown="handleSourceTabKeydown"
        >
          <button
            v-for="conn in connections"
            :key="conn.id"
            :ref="(el) => setSourceTabRef(conn.id, el)"
            type="button"
            role="tab"
            :aria-selected="browsedConnection?.id === conn.id"
            class="source-pill interactive"
            :class="{
              'source-pill--active': browsedConnection?.id === conn.id,
              'source-pill--offline': !conn.available,
            }"
            :title="`${conn.label} · ${getConnectionKindLabel(conn.kind)}${conn.available ? '' : ' (未就绪)'}`"
            @click="switchBrowsedSource(conn.id, false)"
          >
            <!-- Provider Glyph (14px consistent stroke) -->
            <svg
              v-if="conn.kind === 'codex'"
              class="source-icon"
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <rect x="2" y="2.5" width="12" height="11" rx="2.5" stroke="currentColor" stroke-width="1.4" />
              <path
                d="M5 6L7.3 8L5 10M8.5 10H11"
                stroke="currentColor"
                stroke-width="1.4"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <svg
              v-else-if="conn.kind === 'claude'"
              class="source-icon"
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M8 2.3L9.65 6.35L13.7 8L9.65 9.65L8 13.7L6.35 9.65L2.3 8L6.35 6.35L8 2.3Z"
                stroke="currentColor"
                stroke-width="1.4"
                stroke-linejoin="round"
              />
            </svg>
            <svg
              v-else-if="conn.kind === 'antigravity'"
              class="source-icon"
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <circle cx="8" cy="8" r="4.6" stroke="currentColor" stroke-width="1.4" />
              <path
                d="M2.2 8.5C4.3 6.7 11.7 6.7 13.8 8.5"
                stroke="currentColor"
                stroke-width="1.4"
                stroke-linecap="round"
              />
            </svg>
            <svg
              v-else
              class="source-icon"
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <circle cx="5" cy="8" r="2" stroke="currentColor" stroke-width="1.4" />
              <circle cx="11.5" cy="5" r="1.8" stroke="currentColor" stroke-width="1.4" />
              <circle cx="11.5" cy="11" r="1.8" stroke="currentColor" stroke-width="1.4" />
              <path d="M6.8 7.2L9.8 5.8M6.8 8.8L9.8 10.2" stroke="currentColor" stroke-width="1.35" />
            </svg>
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
          <svg
            class="model-search-icon"
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="7.2" cy="7.2" r="4.5" stroke="currentColor" stroke-width="1.4" />
            <path d="M10.6 10.6L13.5 13.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
          </svg>
          <input
            ref="filterInputRef"
            v-model="filterQuery"
            type="text"
            class="model-search-input"
            :class="{ 'model-search-input--mono': canCustomModel && baseModelRows.length === 0 }"
            placeholder=""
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
            使用
          </button>
          <button
            v-else-if="filterQuery.length > 0"
            type="button"
            class="model-search-clear interactive"
            aria-label="清空输入"
            @click="
              filterQuery = '';
              focusPrimaryControl();
            "
          >
            ×
          </button>
        </div>

        <!-- Surface-owned Catalog Error Notice with Retry -->
        <div
          v-if="browsedCatalogState.status === 'error' && browsedConnection"
          class="model-catalog-error"
          role="status"
        >
          <span class="model-catalog-error-text">
            {{ browsedCatalogState.error || '目录暂不可用' }}
            <template v-if="canCustomModel"> · 可上方输入模型 ID</template>
          </span>
          <button
            type="button"
            class="model-retry-btn interactive"
            @click="emit('retry-catalog', browsedConnection.id)"
          >
            重试
          </button>
        </div>

        <!-- Scrollable Model Listbox -->
        <div
          ref="listScrollRef"
          class="model-list-scroll"
          role="listbox"
          :aria-label="browsedConnection ? `${browsedConnection.label} 模型列表` : '模型列表'"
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
              :data-opt-idx="idx"
              :aria-selected="isRowCommitted(row)"
              class="model-option"
              :class="{
                'model-option--active': activeIndex === idx,
                'model-option--committed': isRowCommitted(row),
              }"
              @pointerenter="activeIndex = idx"
              @click="commitRow(row, false)"
            >
              <span class="model-opt-check" aria-hidden="true">
                <svg
                  v-if="isRowCommitted(row)"
                  width="14"
                  height="14"
                  viewBox="0 0 16 16"
                  fill="none"
                >
                  <path
                    d="M3.5 8.3L6.5 11.3L12.6 4.8"
                    stroke="currentColor"
                    stroke-width="1.5"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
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
              无匹配模型
            </template>
            <template v-else-if="canCustomModel">
              请在上方输入真实模型 ID
            </template>
            <template v-else>
              <span>暂无可用模型选项</span>
              <button
                v-if="browsedConnection && browsedCatalogState.status !== 'error'"
                type="button"
                class="model-retry-btn interactive"
                @click="emit('retry-catalog', browsedConnection.id)"
              >
                重新获取
              </button>
            </template>
          </div>
        </div>
      </template>

      <!-- Quiet Footer: Connection & Billing Settings remain in Original Modal -->
      <div class="model-menu-footer">
        <span v-if="browsedConnection" class="model-footer-meta">
          {{ getConnectionKindLabel(browsedConnection.kind) }}
          <template v-if="!browsedConnection.available"> · 未就绪</template>
        </span>
        <button
          type="button"
          class="model-settings-btn interactive"
          @click="emit('open-settings')"
        >
          连接设置…
        </button>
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
  align-items: center;
  gap: 4px;
  padding: 6px 6px 5px;
  border-bottom: 1px solid var(--line);
  overflow-x: auto;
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
  padding: 4px;
  display: flex;
  flex-direction: column;
  gap: 1px;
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
  padding: 6px 8px;
  border-radius: var(--radius-md);
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: left;
  color: var(--muted);
  content-visibility: auto;
  contain-intrinsic-size: auto 32px;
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
  font-size: 13px;
  font-weight: 400;
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.model-opt-id {
  font-size: 12px;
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

.model-settings-btn {
  margin-left: auto;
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
