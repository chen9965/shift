<script setup lang="ts">
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Folder,
  FolderOpen,
  Plus,
  RefreshCw,
  Search,
  X,
} from '@lucide/vue';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import {
  marketApi,
  type Collection,
  type Detail,
  type Employee,
  type Hit,
  type Source,
  type UpdateCheck,
  type WorkRecord,
} from '@/services/market';
import type { TeamEmployee } from '@/types/protocol';
import { requestApi } from '@/services/api';
import { getSessionStatusMeta } from '@/utils/format';

const props = defineProps<{ employees: TeamEmployee[] }>();
const hiring = ref(false);
function hired(detail: Detail) { return props.employees.some(e => e.repository === detail.repository && e.skillName === detail.name); }
async function hire(detail: Detail) {
  if (hiring.value || hired(detail)) return;
  hiring.value=true;
  mutationError.value='';
  try { await requestApi('/api/employees',{method:'POST',body:JSON.stringify({action:'hire',skillId:detail.id})}); emit('changed'); }
  catch(e) { mutationError.value=e instanceof Error ? e.message : String(e); }
  finally { hiring.value=false; }
}
const emit = defineEmits<{ close: []; assign: [id: string]; session: [id: string]; changed: [] }>();

type Tab = 'discover' | 'installed';
type Page =
  | { kind: 'home' }
  | { kind: 'collection'; collection: Collection }
  | { kind: 'detail'; detail: Detail }
  | { kind: 'record'; record: WorkRecord };

interface HistoryEntry {
  page: Page;
  scroll: number;
  trigger: HTMLElement | null;
}

const dialog = ref<HTMLDialogElement | null>(null);
const scroller = ref<HTMLElement | null>(null);
const backButton = ref<HTMLButtonElement | null>(null);
const searchInput = ref<HTMLInputElement | null>(null);
const repoInput = ref<HTMLInputElement | null>(null);
const addRepoButton = ref<HTMLButtonElement | null>(null);
const discoverTabBtn = ref<HTMLButtonElement | null>(null);
const installedTabBtn = ref<HTMLButtonElement | null>(null);

const tab = ref<Tab>('discover');
const page = shallowRef<Page>({ kind: 'home' });
const history: HistoryEntry[] = [];
const tabScroll: Record<Tab, number> = { discover: 0, installed: 0 };

const discoverSkills = ref<Hit[]>([]);
const discoverPage = ref(0);
const discoverHasNext = ref(false);
const discoverObserved = ref<number | null>(null);
const discoverSource = ref('');
const discoverLoading = ref(false);
const discoverLoadingMore = ref(false);
const discoverLoaded = ref(false);
const discoverError = ref('');

const employees = ref<Employee[]>([]);
const installedLoading = ref(false);
const installedLoaded = ref(false);
const installedError = ref('');

const local = ref<Source[]>([]);
const localError = ref('');

const query = ref('');
const searchTerm = ref('');
const hits = ref<Hit[]>([]);
const searchObserved = ref<number | null>(null);
const searchSource = ref('');
const searchLoading = ref(false);
const searchError = ref('');

const addRepoOpen = ref(false);
const repoText = ref('');

const navLoading = ref(false);
const navError = ref('');
let navRedo: (() => Promise<void>) | null = null;

const mutatingId = ref<string | null>(null);
const mutationError = ref('');
const checkingUpdate = ref(false);
const updating = ref(false);
const updateCheck = shallowRef<UpdateCheck | null>(null);
const updateError = ref('');
const copied = ref(false);
let copyTimer: ReturnType<typeof setTimeout> | null = null;

let discoverGen = 0;
let installedGen = 0;
let searchGen = 0;
let navGen = 0;
let updateGen = 0;

const numberFmt = new Intl.NumberFormat('zh-CN');
const GITHUB_REPO_RE = /^(?:https?:\/\/github\.com\/)?[\w.-]+\/[\w.-]+\/?$/i;

function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : '无法完成请求';
}

function normalizeRepo(repo: string) {
  return repo
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '')
    .toLowerCase();
}

function skillKey(repository: string, name: string) {
  return `${normalizeRepo(repository)}::${name.toLowerCase()}`;
}

function shortRevision(value: string | null | undefined) {
  if (!value) return '';
  return value.length > 12 ? value.slice(0, 12) : value;
}

function formatObserved(ts: number | null) {
  return ts ? `数据更新于 ${new Date(ts).toLocaleString()}` : '';
}

const installedByKey = computed(() => {
  const map = new Map<string, Employee>();
  for (const emp of employees.value) {
    if (emp.state === 'enabled' || emp.state === 'disabled') {
      map.set(skillKey(emp.repository, emp.name), emp);
    }
  }
  return map;
});

function findInstalled(repository: string, name: string): Employee | undefined {
  return installedByKey.value.get(skillKey(repository, name));
}

const enabledCount = computed(
  () => employees.value.filter((e) => e.state === 'enabled').length,
);
const disabledCount = computed(
  () => employees.value.filter((e) => e.state === 'disabled').length,
);

const isBusy = computed(
  () =>
    navLoading.value ||
    (page.value.kind === 'detail' && (checkingUpdate.value || updating.value)) ||
    (page.value.kind === 'home' &&
      tab.value === 'discover' &&
      (discoverLoading.value || discoverLoadingMore.value || searchLoading.value)) ||
    (page.value.kind === 'home' && tab.value === 'installed' && installedLoading.value),
);

const headerTitle = computed(() => {
  if (page.value.kind === 'detail') return page.value.detail.name;
  if (page.value.kind === 'record') return '工作记录';
  if (page.value.kind === 'collection') {
    return page.value.collection.label || page.value.collection.repository;
  }
  return '技能市场';
});

function captureTrigger(event?: Event): HTMLElement | null {
  if (event?.currentTarget instanceof HTMLElement) return event.currentTarget;
  if (document.activeElement instanceof HTMLElement) return document.activeElement;
  return null;
}

function clearCopyState() {
  copied.value = false;
  if (copyTimer) {
    clearTimeout(copyTimer);
    copyTimer = null;
  }
}

function resetUpdateState() {
  updateGen++;
  checkingUpdate.value = false;
  updating.value = false;
  updateCheck.value = null;
  updateError.value = '';
}

function visit(next: Page, trigger: HTMLElement | null) {
  history.push({
    page: page.value,
    scroll: scroller.value?.scrollTop || 0,
    trigger,
  });
  page.value = next;
  mutationError.value = '';
  navError.value = '';
  navRedo = null;
  clearCopyState();
  resetUpdateState();
  nextTick(() => {
    if (scroller.value) scroller.value.scrollTop = 0;
    backButton.value?.focus({ preventScroll: true });
  });
}

function back() {
  const previous = history.pop();
  if (!previous) {
    emit('close');
    return;
  }
  navGen++;
  navLoading.value = false;
  navError.value = '';
  navRedo = null;
  mutationError.value = '';
  clearCopyState();
  resetUpdateState();
  page.value = previous.page;
  nextTick(() => {
    if (scroller.value) scroller.value.scrollTop = previous.scroll;
    requestAnimationFrame(() => {
      if (scroller.value && page.value === previous.page) {
        scroller.value.scrollTop = previous.scroll;
      }
    });
    if (previous.trigger?.isConnected) {
      previous.trigger.focus({ preventScroll: true });
    } else if (previous.page.kind === 'home' && tab.value === 'discover') {
      searchInput.value?.focus({ preventScroll: true });
    }
  });
}

function onCancel() {
  if (page.value.kind === 'home' && addRepoOpen.value) {
    closeAddRepo();
    return;
  }
  back();
}

function backdrop(e: MouseEvent) {
  const el = dialog.value;
  if (!el || e.target !== el) return;
  const b = el.getBoundingClientRect();
  if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) {
    emit('close');
  }
}

function onDialogKeydown(e: KeyboardEvent) {
  if (
    e.key === '/' &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    page.value.kind === 'home' &&
    tab.value === 'discover'
  ) {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    e.preventDefault();
    searchInput.value?.focus();
  }
}

async function loadDiscover(pageNumber = 1) {
  const token = ++discoverGen;
  if (pageNumber === 1) {
    discoverLoading.value = true;
  } else {
    discoverLoadingMore.value = true;
  }
  discoverError.value = '';
  try {
    const data = await marketApi.discover(pageNumber);
    if (token !== discoverGen) return;
    discoverPage.value = data.page;
    discoverHasNext.value = data.hasNext;
    discoverObserved.value = data.observedAt;
    discoverSource.value = data.source;
    discoverLoaded.value = true;
    if (pageNumber === 1) {
      discoverSkills.value = data.skills;
    } else {
      const seen = new Set(discoverSkills.value.map((s) => skillKey(s.repository, s.name)));
      const next = data.skills.filter((s) => !seen.has(skillKey(s.repository, s.name)));
      discoverSkills.value = [...discoverSkills.value, ...next];
    }
  } catch (e) {
    if (token === discoverGen) discoverError.value = errorMessage(e);
  } finally {
    if (token === discoverGen) {
      discoverLoading.value = false;
      discoverLoadingMore.value = false;
    }
  }
}

async function loadInstalled() {
  const token = ++installedGen;
  installedLoading.value = true;
  installedError.value = '';
  try {
    const list = await marketApi.installed();
    if (token !== installedGen) return;
    employees.value = list;
    installedLoaded.value = true;
  } catch (e) {
    if (token === installedGen) installedError.value = errorMessage(e);
  } finally {
    if (token === installedGen) installedLoading.value = false;
  }
}

async function loadLocalSources() {
  localError.value = '';
  try {
    local.value = await marketApi.localSources();
  } catch (e) {
    localError.value = errorMessage(e);
  }
}

async function navigate<T>(
  request: () => Promise<T>,
  accept: (data: T) => Page | null,
  trigger: HTMLElement | null,
) {
  const token = ++navGen;
  navLoading.value = true;
  navError.value = '';
  navRedo = () => navigate(request, accept, trigger);
  try {
    const data = await request();
    if (token !== navGen) return;
    navRedo = null;
    const next = accept(data);
    if (next) visit(next, trigger);
  } catch (e) {
    if (token === navGen) navError.value = errorMessage(e);
  } finally {
    if (token === navGen) navLoading.value = false;
  }
}

function chooseTab(next: Tab) {
  if (tab.value === next && page.value.kind === 'home') return;
  if (page.value.kind === 'home') {
    tabScroll[tab.value] = scroller.value?.scrollTop || 0;
  }
  navGen++;
  navLoading.value = false;
  navError.value = '';
  navRedo = null;
  mutationError.value = '';
  tab.value = next;
  history.length = 0;
  page.value = { kind: 'home' };
  clearCopyState();
  resetUpdateState();
  if (next === 'installed') {
    void loadInstalled();
  } else if (!discoverSkills.value.length && !discoverLoading.value && !searchTerm.value) {
    void loadDiscover(1);
  }
  nextTick(() => {
    if (scroller.value) scroller.value.scrollTop = tabScroll[next] || 0;
  });
}

function onTabKeydown(e: KeyboardEvent) {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') {
    return;
  }
  e.preventDefault();
  const next: Tab =
    e.key === 'Home'
      ? 'discover'
      : e.key === 'End'
        ? 'installed'
        : tab.value === 'discover'
          ? 'installed'
          : 'discover';
  chooseTab(next);
  nextTick(() => {
    (next === 'discover' ? discoverTabBtn.value : installedTabBtn.value)?.focus();
  });
}

async function runSearch(term?: string) {
  const text = (term ?? query.value).trim();
  if (!text) {
    clearSearch();
    return;
  }
  if (GITHUB_REPO_RE.test(text)) {
    await openCollection(text);
    return;
  }
  const token = ++searchGen;
  searchTerm.value = text;
  searchLoading.value = true;
  searchError.value = '';
  hits.value = [];
  navError.value = '';
  try {
    const data = await marketApi.search(text);
    if (token !== searchGen) return;
    hits.value = data.skills;
    searchObserved.value = data.observedAt;
    searchSource.value = data.source || '';
  } catch (e) {
    if (token === searchGen) searchError.value = errorMessage(e);
  } finally {
    if (token === searchGen) searchLoading.value = false;
  }
}

function clearSearch() {
  searchGen++;
  query.value = '';
  searchTerm.value = '';
  hits.value = [];
  searchError.value = '';
  searchLoading.value = false;
  if (!discoverSkills.value.length && !discoverLoading.value) {
    void loadDiscover(1);
  }
  nextTick(() => searchInput.value?.focus({ preventScroll: true }));
}

function onSearchEscape(e: KeyboardEvent) {
  if (query.value || searchTerm.value) {
    e.preventDefault();
    e.stopPropagation();
    clearSearch();
  }
}

function toggleAddRepo() {
  if (addRepoOpen.value) {
    closeAddRepo();
    return;
  }
  addRepoOpen.value = true;
  navError.value = '';
  nextTick(() => repoInput.value?.focus());
}

function closeAddRepo() {
  addRepoOpen.value = false;
  repoText.value = '';
  nextTick(() => addRepoButton.value?.focus({ preventScroll: true }));
}

async function submitAddRepo() {
  const value = repoText.value.trim();
  if (!value) return;
  const trigger = addRepoButton.value;
  addRepoOpen.value = false;
  repoText.value = '';
  await openCollection(value, undefined, trigger);
}

function openCollection(repo: string, event?: Event, fallbackTrigger?: HTMLElement | null) {
  const trigger = fallbackTrigger ?? captureTrigger(event);
  return navigate(
    () => marketApi.collection(repo),
    (collection) => ({ kind: 'collection', collection }),
    trigger,
  );
}

function openDetail(repo: string, name: string, revision?: string | null, event?: Event) {
  const trigger = captureTrigger(event);
  return navigate(
    () => marketApi.detail(repo, name, revision),
    (detail) => ({ kind: 'detail', detail }),
    trigger,
  );
}

function openInstalledDetail(id: string, event?: Event) {
  const trigger = captureTrigger(event);
  return navigate(
    () => marketApi.installedDetail(id),
    (detail) => ({ kind: 'detail', detail }),
    trigger,
  );
}

function openReport(id: string, event?: Event) {
  const trigger = captureTrigger(event);
  return navigate(
    () => marketApi.report(id),
    (record) => ({ kind: 'record', record }),
    trigger,
  );
}

function pickLocal(event?: Event) {
  const trigger = captureTrigger(event);
  return navigate(
    () => marketApi.pick(),
    (collection) => {
      if (!collection) return null;
      if (!local.value.some((s) => s.repository === collection.repository)) {
        local.value = [...local.value, collection];
      }
      return { kind: 'collection', collection };
    },
    trigger,
  );
}

async function mutateSkill(
  target: { id: string; detail?: Detail },
  nextState: 'install' | 'enabled' | 'disabled' | 'removed',
) {
  if (mutatingId.value || updating.value) return;
  mutatingId.value = target.id || '__install__';
  mutationError.value = '';
  try {
    let updated: Employee;
    if (nextState === 'install') {
      if (!target.detail) return;
      updated = await marketApi.install(target.detail);
    } else {
      updated = await marketApi.state(target.id, nextState);
    }
    if (
      page.value.kind === 'detail' &&
      (page.value.detail.id === target.id ||
        (target.detail &&
          page.value.detail.repository === target.detail.repository &&
          page.value.detail.name === target.detail.name))
    ) {
      page.value = {
        kind: 'detail',
        detail: {
          ...page.value.detail,
          id: updated.id,
          state: updated.state,
          repository: updated.repository,
          origin: updated.origin,
          license: updated.license ?? page.value.detail.license,
        },
      };
      if (nextState === 'removed' || nextState === 'install') {
        resetUpdateState();
      }
    }
    emit('changed');
    await loadInstalled();
  } catch (e) {
    mutationError.value = errorMessage(e);
  } finally {
    mutatingId.value = null;
  }
}

async function checkUpdate(detail: Detail) {
  if (checkingUpdate.value || updating.value || mutatingId.value) return;
  const token = ++updateGen;
  const targetId = detail.id;
  checkingUpdate.value = true;
  updateError.value = '';
  updateCheck.value = null;
  try {
    const res = await marketApi.update(targetId);
    if (
      token !== updateGen ||
      page.value.kind !== 'detail' ||
      page.value.detail.id !== targetId ||
      (page.value.detail.state !== 'enabled' && page.value.detail.state !== 'disabled')
    ) {
      return;
    }
    updateCheck.value = res;
  } catch (e) {
    if (
      token === updateGen &&
      page.value.kind === 'detail' &&
      page.value.detail.id === targetId
    ) {
      updateError.value = errorMessage(e);
    }
  } finally {
    if (token === updateGen) checkingUpdate.value = false;
  }
}

async function applyUpdate(currentDetail: Detail, targetDetail: Detail) {
  if (updating.value || checkingUpdate.value || mutatingId.value) return;
  const token = ++updateGen;
  const priorId = currentDetail.id;
  const wasDisabled = currentDetail.state === 'disabled';
  updating.value = true;
  updateError.value = '';
  mutationError.value = '';
  try {
    const installed = await marketApi.install(targetDetail, priorId);
    let stateError: unknown = null;
    if (wasDisabled && installed.state !== 'disabled') {
      try {
        await marketApi.state(installed.id, 'disabled');
      } catch (e) {
        stateError = e;
      }
    }
    emit('changed');
    const [detailResult] = await Promise.allSettled([
      marketApi.installedDetail(installed.id),
      loadInstalled(),
    ]);
    if (
      token !== updateGen ||
      page.value.kind !== 'detail' ||
      page.value.detail.id !== priorId
    ) {
      return;
    }
    if (detailResult.status === 'fulfilled') {
      page.value = { kind: 'detail', detail: detailResult.value };
      updateCheck.value = null;
      if (stateError) updateError.value = errorMessage(stateError);
    } else {
      updateCheck.value = null;
      updateError.value = errorMessage(detailResult.reason);
    }
  } catch (e) {
    if (
      token === updateGen &&
      page.value.kind === 'detail' &&
      page.value.detail.id === priorId
    ) {
      updateError.value = errorMessage(e);
    }
  } finally {
    if (token === updateGen) updating.value = false;
  }
}

async function copySource(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    copied.value = true;
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      copied.value = false;
      copyTimer = null;
    }, 2000);
  } catch (e) {
    mutationError.value = errorMessage(e);
  }
}

onMounted(() => {
  dialog.value?.showModal();
  void loadDiscover(1);
  void loadInstalled();
  void loadLocalSources();
  nextTick(() => {
    searchInput.value?.focus({ preventScroll: true });
  });
});

onBeforeUnmount(() => {
  if (copyTimer) clearTimeout(copyTimer);
});
</script>

<template>
  <dialog
    ref="dialog"
    class="skill-market"
    aria-labelledby="market-title"
    aria-modal="true"
    @cancel.prevent="onCancel"
    @keydown.esc.stop
    @keydown="onDialogKeydown"
    @click="backdrop"
  >
    <header class="market-head">
      <button
        v-if="page.kind !== 'home'"
        ref="backButton"
        type="button"
        aria-label="返回"
        class="market-icon"
        @click="back"
      >
        <ChevronLeft :size="18" aria-hidden="true" />
      </button>
      <div class="market-title-group">
        <h2 id="market-title">{{ headerTitle }}</h2>
        <span v-if="page.kind === 'detail'" class="market-sub">
          {{ page.detail.repository }}
        </span>
        <span v-else-if="page.kind === 'collection' && page.collection.label" class="market-sub">
          {{ page.collection.repository }}
        </span>
      </div>
      <button
        type="button"
        aria-label="关闭技能市场"
        class="market-icon close"
        @click="emit('close')"
      >
        <X :size="18" aria-hidden="true" />
      </button>
    </header>

    <div
      v-if="page.kind === 'home'"
      role="tablist"
      aria-label="市场视图"
      class="market-tabs"
    >
      <button
        id="market-tab-discover"
        ref="discoverTabBtn"
        type="button"
        role="tab"
        :aria-selected="tab === 'discover'"
        aria-controls="market-panel-discover"
        :tabindex="tab === 'discover' ? 0 : -1"
        class="market-tab"
        @click="chooseTab('discover')"
        @keydown="onTabKeydown"
      >
        发现
      </button>
      <button
        id="market-tab-installed"
        ref="installedTabBtn"
        type="button"
        role="tab"
        :aria-selected="tab === 'installed'"
        aria-controls="market-panel-installed"
        :tabindex="tab === 'installed' ? 0 : -1"
        class="market-tab"
        @click="chooseTab('installed')"
        @keydown="onTabKeydown"
      >
        <span>已安装</span>
        <span v-if="installedLoaded && employees.length" class="market-tab-count">
          {{ employees.length }}
        </span>
      </button>
    </div>

    <div
      ref="scroller"
      class="market-scroll"
      :aria-busy="isBusy"
    >
      <!-- Discover Tab -->
      <section
        v-if="page.kind === 'home' && tab === 'discover'"
        id="market-panel-discover"
        role="tabpanel"
        aria-labelledby="market-tab-discover"
        class="market-view"
      >
        <form class="market-search" role="search" @submit.prevent="runSearch()">
          <Search :size="16" class="market-search-icon" aria-hidden="true" />
          <input
            ref="searchInput"
            v-model="query"
            type="search"
            aria-label="搜索技能或输入 GitHub 仓库"
            placeholder="搜索技能或输入 GitHub 仓库"
            autocomplete="off"
            @keydown.esc="onSearchEscape"
          />
          <button
            v-if="query || searchTerm"
            type="button"
            class="market-clear"
            aria-label="清除搜索"
            @click="clearSearch"
          >
            <X :size="14" aria-hidden="true" />
          </button>
          <button type="submit" class="market-search-submit" :disabled="searchLoading">
            搜索
          </button>
        </form>

        <div class="market-bar">
          <div class="market-bar-meta">
            <template v-if="searchTerm">
              <span class="market-section-label">
                “{{ searchTerm }}” 的搜索结果
              </span>
              <span
                v-if="!searchLoading && !searchError"
                class="market-fact"
                :title="formatObserved(searchObserved)"
              >
                {{ hits.length }} 项<template v-if="searchSource"> · {{ searchSource }}</template>
              </span>
            </template>
            <template v-else>
              <span class="market-section-label">发现</span>
              <span
                v-if="discoverSource"
                class="market-fact"
                :title="formatObserved(discoverObserved)"
              >
                {{ discoverSource }}
              </span>
            </template>
          </div>
          <div class="market-bar-actions">
            <button
              ref="addRepoButton"
              type="button"
              class="market-ghost"
              :aria-expanded="addRepoOpen"
              @click="toggleAddRepo"
            >
              <Plus :size="14" aria-hidden="true" />
              <span>GitHub 仓库</span>
            </button>
            <button
              type="button"
              class="market-ghost"
              :disabled="navLoading"
              @click="pickLocal($event)"
            >
              <FolderOpen :size="14" aria-hidden="true" />
              <span>本地目录</span>
            </button>
          </div>
        </div>

        <form
          v-if="addRepoOpen"
          class="market-inline-form"
          @submit.prevent="submitAddRepo"
          @keydown.esc.stop.prevent="closeAddRepo"
        >
          <input
            ref="repoInput"
            v-model="repoText"
            type="text"
            aria-label="GitHub 仓库路径或链接"
            placeholder="输入 owner/repo 或 GitHub 仓库链接"
            autocomplete="off"
          />
          <button
            type="submit"
            class="market-secondary compact"
            :disabled="!repoText.trim() || navLoading"
          >
            打开
          </button>
          <button type="button" class="market-ghost" @click="closeAddRepo">取消</button>
        </form>

        <div v-if="navError" role="alert" class="market-alert">
          <span>{{ navError }}</span>
          <button v-if="navRedo" type="button" class="market-retry" @click="navRedo?.()">
            <RefreshCw :size="13" aria-hidden="true" />重试
          </button>
        </div>

        <!-- Local Collections Strip (compact when browsing online) -->
        <div
          v-if="!searchTerm && local.length && (!discoverError || discoverSkills.length)"
          class="market-local-strip"
          aria-label="本地集合"
        >
          <span class="market-local-label">本地集合</span>
          <div class="market-local-chips">
            <button
              v-for="s in local"
              :key="s.repository"
              type="button"
              class="market-chip"
              :title="s.source"
              @click="openCollection(s.repository, $event)"
            >
              <Folder :size="13" aria-hidden="true" />
              <span>{{ s.label || s.repository }}</span>
              <ChevronRight :size="13" aria-hidden="true" />
            </button>
          </div>
        </div>

        <!-- Search Results View -->
        <template v-if="searchTerm">
          <p v-if="searchLoading" role="status" aria-live="polite" class="market-status">
            正在搜索…
          </p>

          <div v-else-if="searchError" role="alert" class="market-alert">
            <span>{{ searchError }}</span>
            <button type="button" class="market-retry" @click="runSearch(searchTerm)">
              <RefreshCw :size="13" aria-hidden="true" />重试
            </button>
          </div>

          <div v-else-if="hits.length" class="market-grid">
            <button
              v-for="h in hits"
              :key="h.repository + '@' + h.name"
              type="button"
              class="market-card"
              :disabled="navLoading"
              @click="openDetail(h.repository, h.name, undefined, $event)"
            >
              <div class="market-card-top">
                <strong class="market-card-name">{{ h.name }}</strong>
                <span
                  v-if="findInstalled(h.repository, h.name)"
                  class="market-pill"
                  :class="findInstalled(h.repository, h.name)?.state"
                >
                  {{ findInstalled(h.repository, h.name)?.state === 'disabled' ? '已停用' : '已启用' }}
                </span>
              </div>
              <div class="market-card-foot">
                <span class="market-card-repo">{{ h.repository }}</span>
                <span v-if="h.installs !== null" class="market-installs" title="安装次数">
                  <Download :size="12" aria-hidden="true" />
                  {{ numberFmt.format(h.installs) }}
                </span>
              </div>
            </button>
          </div>

          <div v-else class="market-empty-box">
            <p class="market-empty">没有找到与“{{ searchTerm }}”相关的技能</p>
            <button type="button" class="market-secondary compact" @click="clearSearch">
              返回发现
            </button>
          </div>
        </template>

        <!-- Primary Discover Ranked Feed -->
        <template v-else>
          <p
            v-if="discoverLoading && !discoverSkills.length"
            role="status"
            aria-live="polite"
            class="market-status"
          >
            正在加载技能目录…
          </p>

          <template v-else-if="discoverError && !discoverSkills.length">
            <div role="alert" class="market-alert">
              <span>{{ discoverError }}</span>
              <button type="button" class="market-retry" @click="loadDiscover(1)">
                <RefreshCw :size="13" aria-hidden="true" />重试
              </button>
            </div>

            <!-- Local fallback on external failure (no misleading empty) -->
            <div v-if="local.length" class="market-fallback-group">
              <h3 class="market-group-title">本地集合</h3>
              <div class="market-list">
                <button
                  v-for="s in local"
                  :key="s.repository"
                  type="button"
                  class="market-row market-select"
                  :disabled="navLoading"
                  @click="openCollection(s.repository, $event)"
                >
                  <span class="market-row-main">
                    <strong class="market-row-title">
                      <Folder :size="15" aria-hidden="true" />
                      {{ s.label || s.repository }}
                    </strong>
                    <small>{{ s.source }}</small>
                  </span>
                  <ChevronRight :size="16" class="market-chevron" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div v-if="employees.length" class="market-fallback-group">
              <h3 class="market-group-title">本地已安装</h3>
              <div class="market-list">
                <div v-for="e in employees" :key="e.id" class="market-row">
                  <button
                    type="button"
                    class="market-entry"
                    :disabled="navLoading"
                    @click="openInstalledDetail(e.id, $event)"
                  >
                    <span class="market-entry-head">
                      <strong>{{ e.name }}</strong>
                      <span class="market-pill" :class="e.state">
                        {{ e.state === 'disabled' ? '已停用' : '已启用' }}
                      </span>
                    </span>
                    <small v-if="e.description">{{ e.description }}</small>
                    <small class="market-meta-inline">
                      {{ e.origin === 'local' ? '本地' : e.origin === 'registry' ? '发布站点' : 'GitHub' }} · {{ e.repository }}
                      <template v-if="e.version"> · {{ shortRevision(e.version) }}</template>
                    </small>
                  </button>
                  <button
                    v-if="e.state === 'enabled'"
                    type="button"
                    class="market-secondary compact"
                    @click="emit('assign', e.id)"
                  >
                    使用
                  </button>
                </div>
              </div>
            </div>

            <div v-if="!local.length && !employees.length" class="market-fallback-note">
              <p class="market-fact">外部目录暂时不可用，可重试连接或打开本地目录浏览技能。</p>
              <button
                type="button"
                class="market-secondary compact"
                :disabled="navLoading"
                @click="pickLocal($event)"
              >
                <FolderOpen :size="14" aria-hidden="true" />
                <span>打开本地目录</span>
              </button>
            </div>
          </template>

          <template v-else-if="discoverSkills.length">
            <div class="market-grid">
              <button
                v-for="(h, idx) in discoverSkills"
                :key="h.repository + '@' + h.name"
                type="button"
                class="market-card"
                :disabled="navLoading"
                @click="openDetail(h.repository, h.name, undefined, $event)"
              >
                <div class="market-card-top">
                  <span class="market-rank" aria-hidden="true">{{ idx + 1 }}</span>
                  <strong class="market-card-name">{{ h.name }}</strong>
                  <span
                    v-if="findInstalled(h.repository, h.name)"
                    class="market-pill"
                    :class="findInstalled(h.repository, h.name)?.state"
                  >
                    {{ findInstalled(h.repository, h.name)?.state === 'disabled' ? '已停用' : '已启用' }}
                  </span>
                </div>
                <div class="market-card-foot">
                  <span class="market-card-repo">{{ h.repository }}</span>
                  <span v-if="h.installs !== null" class="market-installs" title="安装次数">
                    <Download :size="12" aria-hidden="true" />
                    {{ numberFmt.format(h.installs) }}
                  </span>
                </div>
              </button>
            </div>

            <div v-if="discoverError" role="alert" class="market-alert">
              <span>{{ discoverError }}</span>
              <button
                type="button"
                class="market-retry"
                @click="loadDiscover(discoverPage + 1)"
              >
                <RefreshCw :size="13" aria-hidden="true" />重试
              </button>
            </div>

            <div v-if="discoverHasNext" class="market-more">
              <button
                type="button"
                class="market-secondary"
                :disabled="discoverLoadingMore"
                @click="loadDiscover(discoverPage + 1)"
              >
                {{ discoverLoadingMore ? '正在加载…' : '加载更多' }}
              </button>
            </div>
          </template>

          <p
            v-else-if="discoverLoaded"
            class="market-empty"
          >
            当前目录暂无技能
          </p>
        </template>

        <p v-if="localError && !discoverError" role="alert" class="market-fact">
          {{ localError }}
        </p>
      </section>

      <!-- Installed Tab -->
      <section
        v-if="page.kind === 'home' && tab === 'installed'"
        id="market-panel-installed"
        role="tabpanel"
        aria-labelledby="market-tab-installed"
        class="market-view"
      >
        <div v-if="mutationError" role="alert" class="market-alert">
          <span>{{ mutationError }}</span>
        </div>

        <div v-if="navError" role="alert" class="market-alert">
          <span>{{ navError }}</span>
          <button v-if="navRedo" type="button" class="market-retry" @click="navRedo?.()">
            <RefreshCw :size="13" aria-hidden="true" />重试
          </button>
        </div>

        <p
          v-if="installedLoading && !employees.length"
          role="status"
          aria-live="polite"
          class="market-status"
        >
          正在读取已安装技能…
        </p>

        <div v-else-if="installedError && !employees.length" role="alert" class="market-alert">
          <span>{{ installedError }}</span>
          <button type="button" class="market-retry" @click="loadInstalled()">
            <RefreshCw :size="13" aria-hidden="true" />重试
          </button>
        </div>

        <template v-else-if="employees.length">
          <div class="market-summary">
            <span class="market-fact">
              共 {{ employees.length }} 项 · {{ enabledCount }} 项已启用<template
                v-if="disabledCount"
              >
                · {{ disabledCount }} 项已停用</template
              >
            </span>
          </div>

          <div class="market-list">
            <div v-for="e in employees" :key="e.id" class="market-installed-card">
              <button
                type="button"
                class="market-entry"
                :disabled="navLoading"
                @click="openInstalledDetail(e.id, $event)"
              >
                <span class="market-entry-head">
                  <strong>{{ e.name }}</strong>
                  <span class="market-pill" :class="e.state">
                    {{ e.state === 'disabled' ? '已停用' : '已启用' }}
                  </span>
                </span>
                <small v-if="e.description" class="market-entry-desc">{{ e.description }}</small>
                <small class="market-meta-inline">
                  <span>{{ e.origin === 'local' ? '本地' : e.origin === 'registry' ? '发布站点' : 'GitHub' }}</span>
                  <span aria-hidden="true">·</span>
                  <span>{{ e.repository }}</span>
                  <template v-if="e.version">
                    <span aria-hidden="true">·</span>
                    <span class="mono" :title="e.version">{{ shortRevision(e.version) }}</span>
                  </template>
                  <template v-if="e.license">
                    <span aria-hidden="true">·</span>
                    <span>{{ e.license }}</span>
                  </template>
                </small>
              </button>

              <div class="market-item-actions">
                <button
                  v-if="e.state === 'enabled'"
                  type="button"
                  class="market-primary compact"
                  :disabled="Boolean(mutatingId)"
                  @click="emit('assign', e.id)"
                >
                  使用
                </button>
                <button
                  type="button"
                  class="market-secondary compact"
                  :disabled="Boolean(mutatingId)"
                  @click="mutateSkill({ id: e.id }, e.state === 'enabled' ? 'disabled' : 'enabled')"
                >
                  {{ e.state === 'enabled' ? '停用' : '启用' }}
                </button>
                <button
                  type="button"
                  class="market-ghost danger"
                  :disabled="Boolean(mutatingId)"
                  @click="mutateSkill({ id: e.id }, 'removed')"
                >
                  卸载
                </button>
              </div>
            </div>
          </div>
        </template>

        <div v-else-if="installedLoaded" class="market-empty-box">
          <p class="market-empty">尚未安装技能</p>
          <button type="button" class="market-secondary compact" @click="chooseTab('discover')">
            前往发现
          </button>
        </div>
      </section>

      <!-- Collection Page -->
      <section v-if="page.kind === 'collection'" class="market-view">
        <div class="market-collection-meta">
          <span class="market-fact">{{ page.collection.source }}</span>
          <span
            v-if="page.collection.revision"
            class="market-fact mono"
            :title="page.collection.revision"
          >
            版本 {{ shortRevision(page.collection.revision) }}
          </span>
          <span class="market-fact">{{ page.collection.skills.length }} 个技能</span>
        </div>

        <div v-if="navError" role="alert" class="market-alert">
          <span>{{ navError }}</span>
          <button v-if="navRedo" type="button" class="market-retry" @click="navRedo?.()">
            <RefreshCw :size="13" aria-hidden="true" />重试
          </button>
        </div>

        <div v-if="page.collection.skills.length" class="market-list">
          <button
            v-for="s in page.collection.skills"
            :key="s.name"
            type="button"
            class="market-row market-select"
            :disabled="s.ambiguous || navLoading"
            @click="
              openDetail(page.collection.repository, s.name, page.collection.revision, $event)
            "
          >
            <span class="market-row-main">
              <span class="market-entry-head">
                <strong>{{ s.name }}</strong>
                <span
                  v-if="findInstalled(page.collection.repository, s.name)"
                  class="market-pill"
                  :class="findInstalled(page.collection.repository, s.name)?.state"
                >
                  {{
                    findInstalled(page.collection.repository, s.name)?.state === 'disabled'
                      ? '已停用'
                      : '已启用'
                  }}
                </span>
                <span v-else-if="s.ambiguous" class="market-pill muted">存在重名冲突</span>
              </span>
              <small v-if="s.description">{{ s.description }}</small>
            </span>
            <ChevronRight
              v-if="!s.ambiguous"
              :size="16"
              class="market-chevron"
              aria-hidden="true"
            />
          </button>
        </div>
        <p v-else class="market-empty">此来源中没有可识别的技能</p>
      </section>

      <!-- Detail Page -->
      <section v-if="page.kind === 'detail'" class="market-view">
        <div class="market-detail-badges">
          <span
            v-if="page.detail.state === 'enabled' || page.detail.state === 'disabled'"
            class="market-pill"
            :class="page.detail.state"
          >
            {{ page.detail.state === 'disabled' ? '已停用' : '已启用' }}
          </span>
          <span class="market-pill muted">
            {{ page.detail.origin === 'local' ? '本地目录' : page.detail.origin === 'registry' ? '发布站点' : 'GitHub' }}
          </span>
          <span
            v-if="page.detail.revision"
            class="market-fact mono"
            :title="page.detail.revision"
          >
            {{ shortRevision(page.detail.revision) }}
          </span>
        </div>

        <p v-if="page.detail.description" class="market-description">
          {{ page.detail.description }}
        </p>

        <div class="market-actions">
          <button
            v-if="page.detail.state === 'available' || page.detail.state === 'removed'"
            type="button"
            class="market-primary"
            :disabled="Boolean(mutatingId)"
            @click="mutateSkill({ id: page.detail.id, detail: page.detail }, 'install')"
          >
            {{ mutatingId ? '安装中…' : '安装' }}
          </button>
          <template v-else>
            <button
              v-if="page.detail.state === 'enabled'"
              type="button"
              class="market-primary"
              :disabled="Boolean(mutatingId) || updating"
              @click="emit('assign', page.detail.id)"
            >
              使用
            </button>
            <button
              v-else
              type="button"
              class="market-primary"
              :disabled="Boolean(mutatingId) || updating"
              @click="mutateSkill({ id: page.detail.id }, 'enabled')"
            >
              {{ mutatingId ? '处理中…' : '启用' }}
            </button>
            <button v-if="page.detail.state==='enabled'" type="button" class="market-secondary" :disabled="hiring || hired(page.detail)" @click="hire(page.detail)">{{ hired(page.detail) ? '已聘用' : hiring ? '聘用中…' : '聘为员工' }}</button>
            <button
              v-if="page.detail.state === 'enabled'"
              type="button"
              class="market-secondary"
              :disabled="Boolean(mutatingId) || updating"
              @click="mutateSkill({ id: page.detail.id }, 'disabled')"
            >
              停用
            </button>
            <button
              type="button"
              class="market-secondary"
              :disabled="checkingUpdate || updating || Boolean(mutatingId)"
              @click="checkUpdate(page.detail)"
            >
              {{ checkingUpdate ? '检查中…' : '检查更新' }}
            </button>
            <button
              type="button"
              class="market-ghost danger"
              :disabled="Boolean(mutatingId) || updating"
              @click="mutateSkill({ id: page.detail.id }, 'removed')"
            >
              卸载
            </button>
            <button
              type="button"
              class="market-ghost push-right"
              :disabled="navLoading || updating"
              @click="openReport(page.detail.id, $event)"
            >
              工作记录
            </button>
          </template>
        </div>

        <p
          v-if="updateCheck && updateCheck.current === updateCheck.latest"
          role="status"
          aria-live="polite"
          class="market-update-status"
        >
          <Check :size="14" aria-hidden="true" />
          <span>已是最新版本</span>
        </p>

        <div
          v-else-if="updateCheck"
          role="status"
          aria-live="polite"
          class="market-update-banner"
        >
          <span class="market-update-info">
            <span>发现新版本</span>
            <span class="market-fact">
              版本
              <code class="mono" :title="updateCheck.latest">{{
                shortRevision(updateCheck.latest)
              }}</code>
            </span>
          </span>
          <button
            v-if="updateCheck.detail"
            type="button"
            class="market-primary compact"
            :disabled="updating || Boolean(mutatingId)"
            @click="applyUpdate(page.detail, updateCheck.detail)"
          >
            {{ updating ? '更新中…' : '更新' }}
          </button>
        </div>

        <div v-if="updateError" role="alert" class="market-alert">
          <span>{{ updateError }}</span>
          <button
            type="button"
            class="market-retry"
            :disabled="checkingUpdate || updating || Boolean(mutatingId)"
            @click="
              updateCheck?.detail
                ? applyUpdate(page.detail, updateCheck.detail)
                : checkUpdate(page.detail)
            "
          >
            <RefreshCw :size="13" aria-hidden="true" />重试
          </button>
        </div>

        <div v-if="mutationError" role="alert" class="market-alert">
          <span>{{ mutationError }}</span>
        </div>
        <div v-if="navError" role="alert" class="market-alert">
          <span>{{ navError }}</span>
          <button v-if="navRedo" type="button" class="market-retry" @click="navRedo?.()">
            <RefreshCw :size="13" aria-hidden="true" />重试
          </button>
        </div>

        <dl class="market-meta">
          <template v-if="page.detail.author">
            <dt>{{ page.detail.authorSource === 'repository-owner' ? '仓库维护者' : '作者' }}</dt>
            <dd>{{ page.detail.author }}</dd>
          </template>
          <dt>版本</dt>
          <dd class="mono" :title="page.detail.revision">
            {{ shortRevision(page.detail.revision) || '—' }}
          </dd>
          <dt>许可</dt>
          <dd>{{ page.detail.license || '来源未注明' }}</dd>
          <dt>来源</dt>
          <dd class="market-source-cell">
            <code class="mono">{{ page.detail.source }}</code>
            <button
              type="button"
              class="market-ghost compact"
              @click="copySource(page.detail.source)"
            >
              <Check v-if="copied" :size="13" aria-hidden="true" />
              <Copy v-else :size="13" aria-hidden="true" />
              <span>{{ copied ? '已复制' : '复制' }}</span>
            </button>
          </dd>
        </dl>

        <details v-if="page.detail.instructions" class="market-disclosure" open>
          <summary>使用说明</summary>
          <pre>{{ page.detail.instructions }}</pre>
        </details>

        <details v-if="page.detail.resources.length" class="market-disclosure">
          <summary>包含的文件 ({{ page.detail.resources.length }})</summary>
          <ul class="market-files">
            <li v-for="item in page.detail.resources" :key="item.name">
              <code class="mono">{{ item.name }}{{ item.directory ? '/' : '' }}</code>
            </li>
          </ul>
        </details>
      </section>

      <!-- Work Record Page (secondary) -->
      <section v-if="page.kind === 'record'" class="market-view">
        <p class="market-description">{{ page.record.employee.name }}</p>
        <p v-if="page.record.taskCount" class="market-fact market-record-stats">
          {{ page.record.taskCount }} 个任务 · {{ page.record.completed }} 个已完成<template
            v-if="page.record.failed"
          >
            · {{ page.record.failed }} 个失败</template
          >
          · {{ page.record.acceptedPatches }} 次采纳补丁
        </p>
        <p v-else class="market-empty">暂无工作记录</p>

        <div v-if="page.record.tasks.length" class="market-list">
          <button
            v-for="s in page.record.tasks"
            :key="s.id"
            type="button"
            class="market-row market-select"
            @click="emit('session', s.id)"
          >
            <span class="market-row-main">
              <strong>{{ s.title }}</strong>
              <small>{{ getSessionStatusMeta(s.status).label }}</small>
            </span>
            <ChevronRight :size="16" class="market-chevron" aria-hidden="true" />
          </button>
        </div>
      </section>

      <p
        v-if="navLoading"
        role="status"
        aria-live="polite"
        class="market-status"
      >
        正在读取…
      </p>
    </div>
  </dialog>
</template>

<style scoped>
.skill-market {
  background: var(--surface, var(--bg));
  color: var(--ink);
  border: 1px solid var(--line);
  border-radius: 18px;
  width: min(760px, calc(100vw - 40px));
  height: min(680px, 86vh);
  padding: 0;
  box-shadow: 0 24px 80px #0004;
  overflow: hidden;
  animation: market-enter 160ms cubic-bezier(0.2, 0, 0, 1);
}
.skill-market[open] {
  display: flex;
  flex-direction: column;
}
.skill-market::backdrop {
  background: #10141955;
  animation: market-fade 150ms ease-out;
}
@keyframes market-enter {
  from {
    opacity: 0;
    transform: translateY(6px) scale(0.99);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}
@keyframes market-fade {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

.market-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 18px 22px 12px;
  flex-shrink: 0;
}
.market-title-group {
  min-width: 0;
  flex: 1;
}
.market-head h2 {
  font-size: 18px;
  font-weight: 600;
  letter-spacing: -0.025em;
  margin: 0;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
.market-sub {
  display: block;
  font-size: 12px;
  color: var(--muted);
  margin-top: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.market-icon,
.market-tab,
.market-ghost,
.market-retry,
.market-clear,
.market-search-submit,
.market-chip,
.market-card,
.market-entry,
.market-select,
.market-primary,
.market-secondary {
  font: inherit;
  color: inherit;
  border: 0;
  background: transparent;
  cursor: pointer;
  transition:
    background-color 140ms ease,
    border-color 140ms ease,
    color 140ms ease,
    opacity 140ms ease;
}

.market-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  flex-shrink: 0;
  color: var(--muted);
}
.market-icon:hover {
  color: var(--ink);
  background: var(--hover, var(--line));
}
.close {
  margin-left: auto;
}

.market-tabs {
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 0 22px;
  border-bottom: 1px solid var(--line);
  flex-shrink: 0;
}
.market-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 10px 2px;
  font-size: 14px;
  font-weight: 500;
  color: var(--muted);
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
}
.market-tab:hover {
  color: var(--ink);
}
.market-tab[aria-selected='true'] {
  color: var(--ink);
  border-bottom-color: var(--ink);
}
.market-tab-count {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--muted);
  background: var(--hover, var(--line));
  padding: 1px 7px;
  border-radius: 999px;
  line-height: 1.5;
}

.market-scroll {
  flex: 1;
  overflow: auto;
  padding: 16px 22px 24px;
  overscroll-behavior: contain;
}
.market-view {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.market-search {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 6px 4px 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--bg);
}
.market-search-icon {
  color: var(--muted);
  flex-shrink: 0;
}
.market-search input {
  background: transparent;
  border: 0;
  padding: 7px 0;
  outline: none;
  color: inherit;
  font: inherit;
  font-size: 14px;
  flex: 1;
  min-width: 0;
}
.market-search input::-webkit-search-cancel-button {
  display: none;
}
.market-search:focus-within {
  border-color: var(--accent, var(--ink));
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent, var(--ink)) 22%, transparent);
}
.market-clear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  color: var(--muted);
}
.market-clear:hover {
  color: var(--ink);
  background: var(--hover, var(--line));
}
.market-search-submit {
  font-size: 13px;
  font-weight: 500;
  padding: 6px 12px;
  border-radius: 8px;
  color: var(--ink);
  background: var(--hover, var(--line));
}
.market-search-submit:hover {
  background: var(--line);
}

.market-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.market-bar-meta,
.market-bar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.market-section-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
}

.market-inline-form {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--bg);
}
.market-inline-form input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 13px;
  outline: none;
}

.market-local-strip {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.market-local-label {
  font-size: 12px;
  color: var(--muted);
  white-space: nowrap;
}
.market-local-chips {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.market-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  font-size: 12px;
  color: var(--ink);
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--bg);
}
.market-chip:hover {
  background: var(--hover, var(--line));
}

.market-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
@media (max-width: 600px) {
  .market-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

.market-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 10px;
  padding: 13px 14px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--bg);
  text-align: left;
  min-width: 0;
}
.market-card:hover {
  border-color: color-mix(in srgb, var(--ink) 28%, var(--line));
  background: var(--hover, var(--surface, var(--bg)));
}
.market-card-top {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.market-rank {
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--muted);
  min-width: 18px;
  flex-shrink: 0;
}
.market-card-name {
  font-size: 14px;
  font-weight: 560;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.market-card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}
.market-card-repo {
  font-size: 12px;
  color: var(--muted);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.market-installs {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex-shrink: 0;
}

.market-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 500;
  padding: 2px 8px;
  border-radius: 999px;
  white-space: nowrap;
  flex-shrink: 0;
  border: 1px solid var(--line);
  color: var(--muted);
}
.market-pill.enabled {
  color: var(--ink);
  border-color: color-mix(in srgb, var(--accent, var(--ink)) 40%, var(--line));
  background: color-mix(in srgb, var(--accent, var(--ink)) 12%, transparent);
}
.market-pill.enabled::before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent, var(--ink));
}
.market-pill.disabled {
  color: var(--muted);
  background: var(--hover, transparent);
}
.market-pill.muted {
  color: var(--muted);
  background: transparent;
}

.market-list {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--line);
  border-radius: 12px;
  overflow: hidden;
  background: var(--bg);
}
.market-row,
.market-installed-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--line);
  text-align: left;
}
.market-row:last-child,
.market-installed-card:last-child {
  border-bottom: 0;
}
.market-select:hover {
  background: var(--hover, var(--line));
}
.market-row-main,
.market-entry {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
  min-width: 0;
  text-align: left;
  padding: 0;
}
.market-entry:hover strong {
  text-decoration: underline;
  text-underline-offset: 3px;
}
.market-row-title,
.market-entry-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  min-width: 0;
}
.market-row strong,
.market-entry strong {
  font-size: 14px;
  font-weight: 560;
}
.market-row small,
.market-entry small {
  color: var(--muted);
  font-size: 12px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.market-entry-desc {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.market-meta-inline {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.market-chevron {
  color: var(--muted);
  flex-shrink: 0;
}

.market-item-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
@media (max-width: 600px) {
  .market-installed-card {
    flex-direction: column;
    align-items: stretch;
  }
  .market-item-actions {
    justify-content: flex-end;
  }
}

.market-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.market-collection-meta {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.market-detail-badges {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.market-description {
  font-size: 14px;
  line-height: 1.6;
  margin: 0;
}
.market-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.market-update-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: 12px;
  color: var(--muted);
}
.market-update-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--accent, var(--ink)) 35%, var(--line));
  border-radius: 10px;
  background: color-mix(in srgb, var(--accent, var(--ink)) 6%, var(--bg));
  font-size: 13px;
}
.market-update-info {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.push-right {
  margin-left: auto;
}

.market-primary,
.market-secondary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 500;
  padding: 7px 16px;
  border-radius: 999px;
  white-space: nowrap;
}
.market-primary {
  color: var(--bg);
  background: var(--ink);
}
.market-primary:hover {
  opacity: 0.9;
}
.market-secondary {
  border: 1px solid var(--line);
  background: var(--bg);
}
.market-secondary:hover {
  background: var(--hover, var(--line));
}
.compact {
  padding: 5px 12px;
  font-size: 12px;
}

.market-ghost,
.market-retry {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--muted);
  padding: 5px 9px;
  border-radius: 8px;
  white-space: nowrap;
}
.market-ghost:hover,
.market-retry:hover {
  color: var(--ink);
  background: var(--hover, var(--line));
}
.market-ghost.danger:hover {
  color: var(--fail, var(--ink));
}

.market-meta {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 8px 16px;
  font-size: 13px;
  margin: 0;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--bg);
}
.market-meta dt {
  color: var(--muted);
}
.market-meta dd {
  margin: 0;
  overflow-wrap: anywhere;
}
.market-source-cell {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
}

.market-disclosure {
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--bg);
  padding: 10px 14px;
  font-size: 13px;
}
.market-disclosure summary {
  cursor: pointer;
  font-weight: 500;
}
.market-disclosure pre {
  font: inherit;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  margin: 10px 0 2px;
}
.market-files {
  list-style: none;
  padding: 0;
  margin: 10px 0 2px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.market-more {
  display: flex;
  justify-content: center;
  padding-top: 4px;
}
.market-fallback-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.market-group-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--muted);
  margin: 0;
}
.market-fallback-note {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--bg);
}
.market-fallback-note p {
  margin: 0;
}

.market-fact,
.market-status,
.market-empty {
  color: var(--muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.market-status {
  margin: 6px 0;
}
.market-record-stats {
  margin: 0;
}
.market-empty-box {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  padding: 20px 4px;
}
.market-empty {
  margin: 0;
  font-size: 14px;
}
.market-alert {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--fail, var(--ink)) 35%, var(--line));
  border-radius: 10px;
  color: var(--fail, var(--ink));
  font-size: 13px;
}

.skill-market button:focus-visible,
.market-disclosure summary:focus-visible {
  outline: 2px solid var(--accent, var(--ink));
  outline-offset: 2px;
}
.skill-market button:disabled {
  opacity: 0.5;
  cursor: default;
}

@media (prefers-reduced-motion: reduce) {
  .skill-market,
  .skill-market::backdrop,
  .skill-market * {
    animation: none !important;
    transition: none !important;
    scroll-behavior: auto !important;
  }
}
</style>
