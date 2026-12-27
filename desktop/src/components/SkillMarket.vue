<script setup lang="ts">
import { Check, ChevronLeft, ChevronRight, Copy, Download, FolderOpen, Plus, RefreshCw, Search, X } from '@lucide/vue';
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef } from 'vue';
import { marketApi, type Collection, type Detail, type Employee, type Hit, type MarketRanking,
  type Source, type UpdateCheck, type WorkRecord } from '@/services/market';
import type { TeamEmployee } from '@/types/protocol';
import { useI18n } from '@/i18n';
import { getSessionStatusMeta } from '@/utils/format';

const { t, locale } = useI18n();
const props = defineProps<{ employees: TeamEmployee[]; hasActiveSession?: boolean; parallel?: boolean }>();
const emit = defineEmits<{ close: []; assign: [id: string]; staff: [id: string]; session: [id: string]; changed: [] }>();

type Tab = 'discover' | 'installed';
type Page = { kind: 'home' } | { kind: 'collection'; collection: Collection }
  | { kind: 'detail'; detail: Detail } | { kind: 'record'; record: WorkRecord };
const page = shallowRef<Page>({kind: 'home'});
const history: { page: Page; scroll: number; anchor: string | null }[] = [];
const tab = ref<Tab>('discover');
const scroll = ref<HTMLElement>();
const searchInput = ref<HTMLInputElement>();
const backButton = ref<HTMLButtonElement>();
const sourceButton = ref<HTMLButtonElement>();
const repoInput = ref<HTMLInputElement>();
const tabScroll = {discover: 0, installed: 0};
const addOpen = ref(false);
const repo = ref('');
const desktop = Boolean(window.shiftDesktop);
const local = ref<Source[]>([]);
const installed = ref<Employee[]>([]);
const installedQuery = ref('');
const stateFilter = ref<'all' | 'enabled' | 'disabled'>('all');
const installedSort = ref<'recent' | 'name'>('recent');
const query = ref('');
const term = ref('');
const hits = ref<Hit[]>([]);
const searchSort = ref<'relevance' | 'installs' | 'name'>('relevance');
const ranking = ref<MarketRanking>('all-time');
const ranked = ref<Hit[]>([]);
const observed = ref(0);
const searchObserved = ref(0);
const hasNext = ref(false);
let lastPage = 0, retryPage = 1;
const loading = ref(false);
const loadingMore = ref(false);
const loadingInstalled = ref(false);
const feedError = ref('');
const searchError = ref('');
const installedError = ref('');
const localError = ref('');
const navError = ref('');
const navLoading = ref(false);
let retryNav: (() => void) | undefined;
const saving = ref(false);
const actionError = ref('');
const removing = ref(false);
const update = ref<UpdateCheck>();
const copied = ref(false);
let copyTimer: ReturnType<typeof setTimeout> | undefined;
let feedRequest = 0, installedRequest = 0, navigation = 0, searchRequest = 0;
let active = false;
let restore = 0;
const searching = ref(false);
const keyOf = (repo: string, name: string) => JSON.stringify([repo.toLowerCase(), name]);
const errorText = (e: unknown) => e instanceof Error ? e.message : t('操作失败', 'Action failed');
const short = (id: string | null) => id?.slice(0, 12) || '—';
const formatCount = (n: number) => n.toLocaleString(locale.value);
const stateText = (state: Employee['state']) => state === 'enabled' ? t('已启用', 'Enabled') : t('已停用', 'Disabled');
const inLibrary = computed(() => new Map(installed.value.map(e => [keyOf(e.repository, e.name), e])));
const lookup = (h: Hit) => inLibrary.value.get(keyOf(h.repository, h.name));
const detail = computed(() => page.value.kind === 'detail' ? page.value.detail : null);
const isInstalled = computed(() => ['enabled', 'disabled'].includes(detail.value?.state ?? ''));
const staff = computed(() => props.employees.find(e => e.repository === detail.value?.repository &&
  e.skillName === detail.value?.name && !!e.skillId));
const applyLabel = computed(() => props.parallel ? t('安装并用于本次并行', 'Install for this run')
  : props.hasActiveSession ? t('安装并带草稿到新会话', 'Install for a new chat with this draft') : t('安装并用于草稿', 'Install and use in draft'));
const useLabel = computed(() => props.parallel ? t('用于本次并行','Use for this run') : props.hasActiveSession
  ? t('带草稿到新会话使用', 'Use in a new chat with this draft') : t('用于当前草稿', 'Use in this draft'));
const collator = computed(() => new Intl.Collator(locale.value, { numeric: true, sensitivity: 'base' }));
const visibleInstalled = computed(() => {
  const words = installedQuery.value.trim().toLowerCase().split(/\s+/);
  const filtered = installed.value.filter(e => (stateFilter.value === 'all' || stateFilter.value === e.state) &&
    words.every(word => [e.name, e.repository, e.description, e.author].join(' ').toLowerCase().includes(word)));
  // Server order is installedAt DESC, name. Never reorder the source array.
  return installedSort.value === 'name' ? filtered.sort((a,b) => collator.value.compare(a.name, b.name)) : filtered;
});
const visibleHits = computed(() => {
  // Only the lifetime chart is an absolute install count. Preserve the
  // source's ranking for time-windowed feeds and ties.
  if (!term.value) return ranking.value === 'all-time'
    ? [...ranked.value].sort((a,b) => (b.installs ?? -1) - (a.installs ?? -1))
    : ranked.value;
  if (searchSort.value === 'installs') return [...hits.value].sort((a,b) => (b.installs ?? -1) - (a.installs ?? -1));
  if (searchSort.value === 'name') return [...hits.value].sort((a,b) => collator.value.compare(a.name,b.name));
  return hits.value;
});
const feedBusy = computed(() => term.value ? searching.value : loading.value);
const feedProblem = computed(() => term.value ? searchError.value : feedError.value);
const dateLabel = computed(() => {
  const ts = term.value ? searchObserved.value : observed.value;
  return ts ? new Date(ts).toLocaleString(locale.value) : '';
});

function resetPage() {
  navigation++;
  navLoading.value = false;
  navError.value = actionError.value = '';
  retryNav = undefined;
  removing.value = copied.value = false;
  update.value = undefined;
}
function setScroll(top = 0) {
  if (scroll.value) scroll.value.scrollTop = top;
}
async function navigate(fetchPage: () => Promise<Page | null>) {
  if (saving.value) return;
  resetPage();
  const seq = navigation;
  const anchor = document.activeElement?.closest('[data-entry]')?.getAttribute('data-entry') ?? null;
  navLoading.value = true;
  try {
    const next = await fetchPage();
    if (!next || seq !== navigation || !active) return;
    history.push({page: page.value, scroll: scroll.value?.scrollTop ?? 0, anchor});
    page.value = next;
    await nextTick();
    setScroll();
    backButton.value?.focus({preventScroll:true});
  } catch (e) {
    if (seq === navigation) {
      navError.value = errorText(e);
      retryNav = () => navigate(fetchPage);
    }
  } finally {
    if (seq === navigation) navLoading.value = false;
  }
}
function back() {
  if (saving.value) return;
  const previous = history.pop();
  if (!previous) return emit('close');
  resetPage();
  page.value = previous.page;
  nextTick(() => {
    setScroll(previous.scroll);
    const anchor = Array.from(scroll.value?.querySelectorAll<HTMLElement>('[data-entry]') ?? [])
      .find(el => el.getAttribute('data-entry') === previous.anchor);
    (anchor ?? searchInput.value ?? backButton.value)?.focus({preventScroll:true});
  });
}
function escape(e: KeyboardEvent) {
  if (e.isComposing) return;
  if (removing.value) { removing.value = false; return; }
  if (page.value.kind !== 'home') return back();
  if (addOpen.value) { addOpen.value = false; sourceButton.value?.focus(); return; }
  if (e.target === searchInput.value && (tab.value === 'installed' ? installedQuery.value : query.value || term.value)) {
    clearQuery(); return;
  }
  emit('close');
}
function chooseTab(target: Tab) {
  if (target === tab.value) return;
  tabScroll[tab.value] = scroll.value?.scrollTop ?? 0;
  resetPage();
  tab.value = target;
  addOpen.value = false;
  nextTick(() => setScroll(tabScroll[target]));
}
async function loadFeed(pageNumber = 1, refresh = false) {
  retryPage = pageNumber;
  const seq = ++feedRequest;
  loading.value = pageNumber === 1;
  loadingMore.value = !loading.value;
  feedError.value = '';
  try {
    const data = await marketApi.discover(pageNumber, ranking.value, refresh);
    if (seq !== feedRequest) return;
    if (data.ranking !== ranking.value || data.page !== pageNumber)
      throw new Error(t('榜单版本不匹配，请重新连接 Shift。','Mismatched ranking. Reconnect to Shift.'));
    const unique = new Map<string,Hit>();
    if (pageNumber > 1) for (const h of ranked.value) unique.set(keyOf(h.repository,h.name),h);
    for (const h of data.skills) unique.set(keyOf(h.repository,h.name),h);
    ranked.value = [...unique.values()];
    lastPage = data.page;
    hasNext.value = data.hasNext;
    observed.value = data.observedAt;
  } catch (e) {
    if (seq === feedRequest) feedError.value = errorText(e);
  } finally {
    if (seq === feedRequest) loading.value = loadingMore.value = false;
  }
}
function changeRanking() {
  resetPage();
  ranked.value = [];
  observed.value = lastPage = 0;
  hasNext.value = false;
  setScroll();
  void loadFeed();
}
async function loadInstalled() {
  const seq = ++installedRequest;
  loadingInstalled.value = true;
  installedError.value = '';
  try {
    const data = await marketApi.installed();
    if (seq === installedRequest) installed.value = data;
  } catch (e) {
    if (seq === installedRequest) installedError.value = errorText(e);
  } finally {
    if (seq === installedRequest) loadingInstalled.value = false;
  }
}
async function sources() {
  localError.value = '';
  try { local.value = await marketApi.localSources(); }
  catch(e) { localError.value = errorText(e); }
}
function toggleSources() {
  addOpen.value = !addOpen.value;
  if (addOpen.value) {
    void sources();
    nextTick(() => repoInput.value?.focus());
  }
}
function openSource(repository?: string) {
  void navigate(async () => {
    const collection = repository ? await marketApi.collection(repository) : await marketApi.pick();
    if (!collection) return null;
    if (!repository) void sources();
    return {kind:'collection',collection};
  });
}
function openDetail(repo: string, name: string, revision?: string | null) {
  const entry = inLibrary.value.get(keyOf(repo, name));
  void navigate(async () => ({
    kind:'detail',
    detail: entry ? await marketApi.installedDetail(entry.id) : await marketApi.detail(repo, name, revision),
  }));
}
function clearQuery() {
  resetPage();
  if (tab.value === 'installed') installedQuery.value = '';
  else {
    searchRequest++;
    searching.value = false;
    query.value = term.value = searchError.value = '';
    hits.value = [];
  }
  setScroll();
  searchInput.value?.focus();
}
async function search() {
  const text = query.value.trim();
  if (!text) return clearQuery();
  if (/^(?:https:\/\/github\.com\/)?[\w.-]+\/[\w.-]+\/?$/i.test(text)) return openSource(text);
  resetPage();
  const seq = ++searchRequest;
  term.value = text;
  hits.value = [];
  searchError.value = '';
  searchObserved.value = 0;
  searching.value = true;
  setScroll();
  try {
    const result = await marketApi.search(text);
    if (seq !== searchRequest) return;
    hits.value = result.skills;
    searchObserved.value = result.observedAt;
  } catch (e) {
    if (seq === searchRequest) searchError.value = errorText(e);
  } finally {
    if (seq === searchRequest) searching.value = false;
  }
}
async function change(action: 'apply' | 'install' | 'hire' | 'enabled' | 'disabled' | 'removed' | 'check' | 'update') {
  const selected = detail.value;
  if (!selected || saving.value) return;
  const started = navigation;
  saving.value = true;
  actionError.value = '';
  removing.value = false;
  try {
    if (action === 'check') {
      update.value = await marketApi.update(selected.id);
      return;
    }
    let result: Employee;
    if (action === 'update') {
      if (!update.value?.detail) return;
      result = await marketApi.install(update.value.detail, selected.id);
    } else if (action === 'apply' || action === 'install' || action === 'hire') {
      result = await marketApi.install(selected, undefined, action === 'hire');
    } else {
      result = await marketApi.state(selected.id, action);
    }
    // Preserve the exact pinned version being shown. A disabled skill stays disabled on update.
    const base = action === 'update' && update.value?.detail ? update.value.detail : selected;
    page.value = {kind:'detail', detail:{...base, ...result, revision:result.version}};
    update.value = undefined;
    if (action === 'apply' && active && navigation === started && result.state === 'enabled') {
      emit('assign', result.id);
    } else emit('changed');
    await loadInstalled();
  } catch (e) { actionError.value = errorText(e); }
  finally { saving.value = false; }
}
function openReport() {
  const item = detail.value;
  if (item) void navigate(async () => ({kind:'record',record:await marketApi.report(item.id)}));
}
async function copySource(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    copied.value = true;
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => copied.value = false, 1800);
  } catch (e) { actionError.value = errorText(e); }
}
function activate() {
  if (active) return;
  active = true;
  void loadInstalled();
  nextTick(() => {
    setScroll(restore);
    (searchInput.value ?? backButton.value)?.focus({preventScroll:true});
  });
}
onMounted(() => { activate(); void loadFeed(); });
onActivated(activate);
onDeactivated(() => {
  active = false;
  restore = scroll.value?.scrollTop ?? 0;
  navigation++;
  navLoading.value = removing.value = false;
});
onBeforeUnmount(() => { active = false; clearTimeout(copyTimer); });
</script>

<template>
  <aside id="skill-market" class="skill-market" :aria-label="t('技能市场','Skills')" @keydown.esc.stop="escape">
    <header>
      <template v-if="page.kind === 'home'">
        <nav :aria-label="t('技能分区','Skill views')">
          <button :aria-pressed="tab === 'discover'" @click="chooseTab('discover')">{{ t('发现','Discover') }}</button>
          <button :aria-pressed="tab === 'installed'" @click="chooseTab('installed')">{{ t('已安装','Installed') }}
            <span v-if="installed.length">{{ formatCount(installed.length) }}</span>
          </button>
        </nav>
        <button v-if="tab==='discover'" ref="sourceButton" class="icon" :aria-expanded="addOpen"
          :aria-label="t('添加技能来源','Add skill source')" :title="t('添加技能来源','Add skill source')" @click="toggleSources">
          <Plus :size="18" />
        </button>
      </template>
      <template v-else>
        <button class="icon" ref="backButton" :disabled="saving" :aria-label="t('返回','Back')" @click="back">
          <ChevronLeft :size="18"/>
        </button>
        <strong>{{ page.kind==='record' ? t('工作记录','Activity') : page.kind==='detail' ? page.detail.name :
          page.collection.label || page.collection.repository }}</strong>
      </template>
      <button class="icon" :aria-label="t('关闭技能市场','Close skills')" :title="t('关闭技能市场','Close skills')" @click="emit('close')">
        <X :size="17"/>
      </button>
    </header>

    <div v-if="page.kind==='home'" class="controls">
      <template v-if="tab==='discover'">
        <form v-if="addOpen" class="sources" @submit.prevent="openSource(repo.trim())">
          <div class="bar">
            <input ref="repoInput" v-model="repo" :placeholder="t('GitHub 仓库地址或 owner/repo','GitHub URL or owner/repo')"
              :aria-label="t('GitHub 仓库','GitHub repository')" />
            <button class="action" :disabled="!repo.trim() || navLoading">{{ t('打开','Open') }}</button>
          </div>
          <button v-if="desktop" type="button" :disabled="navLoading" @click="openSource()"><FolderOpen :size="15"/>{{ t('选择本地目录','Choose local folder') }}</button>
          <button v-for="source in local" :key="source.repository" type="button" :disabled="navLoading"
            :title="source.source" @click="openSource(source.repository)">{{ source.label || source.repository }}</button>
          <small v-if="localError" role="alert">{{localError}}</small>
        </form>
        <form class="search" role="search" @submit.prevent="search">
          <Search :size="16"/>
          <input v-model="query" ref="searchInput" maxlength="200" :placeholder="t('搜索技能或粘贴 GitHub 链接','Search or paste a GitHub URL')"
            :aria-label="t('搜索技能','Search skills')" />
          <button v-if="query || term" type="button" class="icon" :aria-label="t('清除搜索','Clear search')" @click="clearQuery"><X :size="14"/></button>
          <button type="submit" class="link" :disabled="!query.trim() || searching">{{ t('搜索','Search') }}</button>
        </form>
        <div class="bar filters">
          <span v-if="term" class="truncate" :title="term">“{{ term }}” · {{ hits.length }} {{ t('项','results') }}</span>
          <span v-else :title="dateLabel">skills.sh</span>
          <select v-if="term" v-model="searchSort" :aria-label="t('搜索结果排序','Sort search results')" @change="setScroll()">
            <option value="relevance">{{t('相关性','Relevance')}}</option>
            <option value="installs">{{t('安装量','Installs')}}</option>
            <option value="name">{{t('名称','Name')}}</option>
          </select>
          <template v-else>
            <select v-model="ranking" :aria-label="t('技能榜单','Skill ranking')" @change="changeRanking">
              <option value="all-time">{{ t('累计安装','Total installs') }}</option>
              <option value="trending">{{ t('24 小时趋势','Trending · 24h') }}</option>
              <option value="hot">{{ t('近期热榜','Hot') }}</option>
            </select>
            <button class="icon" :disabled="loading || loadingMore" :title="t('刷新榜单','Refresh ranking')"
              :aria-label="t('刷新榜单','Refresh ranking')" @click="setScroll();loadFeed(1,true)"><RefreshCw :size="14"/></button>
          </template>
        </div>
      </template>
      <template v-else>
        <div class="search">
          <Search :size="16"/>
          <input v-model="installedQuery" ref="searchInput" :aria-label="t('搜索已安装技能','Search installed skills')"
            :placeholder="t('按名称、用途或来源搜索','Search by name, purpose or source')" @input="setScroll()" />
          <button v-if="installedQuery" class="icon" :aria-label="t('清除搜索','Clear search')" @click="clearQuery"><X :size="14"/></button>
        </div>
        <div class="bar filters">
          <select v-model="stateFilter" :aria-label="t('技能状态','Skill status')" @change="setScroll()">
            <option value="all">{{ t('全部','All') }}</option>
            <option value="enabled">{{ t('已启用','Enabled') }}</option>
            <option value="disabled">{{ t('已停用','Disabled') }}</option>
          </select>
          <select v-model="installedSort" :aria-label="t('已安装技能排序','Sort installed skills')" @change="setScroll()">
            <option value="recent">{{ t('最近安装','Recently installed') }}</option>
            <option value="name">{{ t('名称','Name') }}</option>
          </select>
        </div>
      </template>
    </div>

    <div v-if="navLoading" class="progress" role="status">{{ t('读取中…','Loading…') }}</div>
    <div v-if="navError" class="alert" role="alert">{{ navError }} <button class="link" @click="retryNav?.()">{{ t('重试','Retry') }}</button></div>
    <div v-if="installedError" class="alert" role="alert">{{ installedError }} <button class="link" @click="loadInstalled">{{ t('重试','Retry') }}</button></div>

    <div class="scroller" ref="scroll">
      <section v-if="page.kind==='home' && tab==='discover'" :aria-busy="feedBusy || loadingMore">
        <p v-if="feedBusy" class="empty" role="status">{{ t('读取中…','Loading…') }}</p>
        <p v-else-if="!visibleHits.length && !feedProblem" class="empty">
          {{ term ? t('没有匹配的技能','No matching skills') : t('暂无榜单数据','No ranking available') }}
        </p>
        <button v-for="(hit, index) in visibleHits" :key="keyOf(hit.repository,hit.name)" class="entry"
          :data-entry="keyOf(hit.repository,hit.name)" :disabled="navLoading" @click="openDetail(hit.repository,hit.name)">
          <span v-if="!term" class="rank">{{ index+1 }}</span>
          <span class="copy">
            <strong>{{ hit.name }}</strong>
            <small>{{ hit.repository }}</small>
            <span v-if="hit.description || lookup(hit)?.description" class="blurb">{{ hit.description || lookup(hit)?.description }}</span>
          </span>
          <span class="metric">
            <span v-if="lookup(hit)" class="status">{{ stateText(lookup(hit)!.state) }}</span>
            <small v-if="hit.installs !== null" :title="t('skills.sh 安装量','skills.sh installs')">
              <Download :size="12"/> {{ formatCount(hit.installs) }}
            </small>
            <small v-if="!term && ranking==='hot' && hit.change != null" :title="t('较昨日变化','Change from yesterday')">
              {{ hit.change > 0 ? '+' : '' }}{{ formatCount(hit.change) }}
            </small>
          </span>
        </button>
        <div v-if="feedProblem" role="alert" class="alert">
          {{ feedProblem }}
          <button class="link" @click="term ? search() : loadFeed(retryPage,true)">{{ t('重试','Retry') }}</button>
          <button class="link" @click="chooseTab('installed')">{{ t('查看已安装','View installed') }}</button>
        </div>
        <button v-else-if="!term && hasNext" class="more" :disabled="loadingMore || loading" @click="loadFeed(lastPage+1)">
          {{ loadingMore ? t('读取中…','Loading…') : t('加载更多','Load more') }}
        </button>
      </section>
      <section v-else-if="page.kind==='home'" :aria-busy="loadingInstalled">
        <p v-if="!visibleInstalled.length && !installedError" class="empty">
          {{ loadingInstalled ? t('读取中…','Loading…') : installed.length ? t('没有匹配的技能','No matching skills') : t('还没有安装技能','No installed skills') }}
          <button v-if="!loadingInstalled && !installed.length" class="link" @click="chooseTab('discover')">{{t('发现技能','Discover skills')}}</button>
        </p>
        <button v-for="item in visibleInstalled" :key="item.id" class="entry" :data-entry="item.id"
          :disabled="navLoading" @click="openDetail(item.repository,item.name)">
          <span class="copy">
            <strong>{{ item.name }}</strong>
            <small>{{ item.origin==='local' ? t('本地','Local') : item.repository }} · {{ short(item.version) }}</small>
            <span v-if="item.description" class="blurb">{{ item.description }}</span>
          </span>
          <span class="status">{{stateText(item.state)}}</span>
          <ChevronRight :size="15"/>
        </button>
      </section>
      <section v-else-if="page.kind==='collection'" class="inner">
        <small>{{ page.collection.source }} <template v-if="page.collection.revision">· {{ short(page.collection.revision) }}</template></small>
        <p v-if="!page.collection.skills.length" class="empty">{{ t('此来源中没有可识别的技能','No skills found in this source') }}</p>
        <button v-for="skill in page.collection.skills" :key="skill.name" :data-entry="skill.name" class="entry"
          :disabled="navLoading || skill.ambiguous" @click="openDetail(page.collection.repository,skill.name,page.collection.revision)">
          <span class="copy">
            <strong>{{skill.name}}</strong>
            <span class="blurb">{{skill.description}}</span>
            <small v-if="skill.ambiguous">{{t('该来源包含同名技能，无法确定目录','Duplicate skill name in this source')}}</small>
            <small v-else-if="inLibrary.has(keyOf(page.collection.repository,skill.name))">{{t('已安装','Installed')}}</small>
          </span>
          <ChevronRight :size="15"/>
        </button>
      </section>
      <section v-else-if="detail" class="inner">
        <div class="bar">
          <small class="truncate">{{ detail.origin==='local' ? t('本地目录','Local folder') : detail.repository }}</small>
          <span v-if="isInstalled" class="status">{{stateText(detail.state)}}</span>
        </div>
        <p v-if="detail.description">{{detail.description}}</p>
        <dl>
          <template v-if="detail.author">
            <dt>{{ detail.authorSource==='repository-owner' ? t('仓库所有者','Owner') : t('作者','Author') }}</dt>
            <dd>{{detail.author}}</dd>
          </template>
          <dt>{{t('版本','Version')}}</dt><dd :title="detail.revision">{{short(detail.revision)}}</dd>
          <dt>{{t('许可','License')}}</dt><dd>{{detail.license || t('未注明','Unspecified')}}</dd>
          <dt>{{t('来源','Source')}}</dt>
          <dd class="bar">
            <span>{{detail.source}}</span>
            <button class="icon" :title="t('复制来源','Copy source')" :aria-label="t('复制来源','Copy source')" @click="copySource(detail.source)">
              <Check v-if="copied" :size="15"/><Copy v-else :size="15"/>
            </button>
          </dd>
        </dl>
        <small v-if="!isInstalled">{{ t('将安装到本机 Shift。使用前请检查来源、说明及附带文件。','Installs in Shift on this device. Review the source, instructions and bundled files before use.') }}</small>
        <div class="actions">
          <template v-if="!isInstalled">
            <button class="primary" :disabled="saving" @click="change('apply')">{{ applyLabel }}</button>
            <button class="action" :disabled="saving" @click="change('install')">{{ t('仅安装','Install only') }}</button>
            <button class="link" :disabled="saving" @click="change('hire')">{{ t('安装并设为团队常用','Install and save to team') }}</button>
          </template>
          <template v-else>
            <button v-if="detail.state==='disabled'" class="primary" :disabled="saving" @click="change('enabled')">{{ t('启用','Enable') }}</button>
            <template v-else>
              <button class="primary" :disabled="saving" @click="emit('assign', detail.id)">{{ useLabel }}</button>
              <button v-if="staff" class="action" :disabled="saving" @click="emit('staff',staff.id)">
                {{ parallel ? t('以常用代理加入','Add as saved agent') : t('加入并行任务','Add to parallel task') }}
              </button>
              <button v-else class="action" :disabled="saving" @click="change('hire')">{{ t('设为团队常用','Save to team') }}</button>
            </template>
          </template>
        </div>
        <details v-if="isInstalled" :key="detail.id" class="skill-management">
          <summary>{{ t('管理技能','Manage skill') }}</summary>
          <div class="actions">
            <button class="link" :disabled="saving" @click="change('check')">{{ t('检查更新','Check for updates') }}</button>
            <button class="link" :disabled="saving || navLoading" @click="openReport">{{ t('工作记录','Activity') }}</button>
            <button v-if="detail.state==='enabled'" class="link" :disabled="saving" @click="change('disabled')">{{ t('停用','Disable') }}</button>
            <button class="link danger" :disabled="saving" @click="removing=!removing">{{t('移除','Remove')}}</button>
          </div>
        </details>
        <div v-if="removing" class="notice">
          <p>{{ t('从技能库移除？历史会话引用的版本仍会保留。','Remove from your library? Versions referenced by older chats will be kept.') }}</p>
          <button class="action danger" :disabled="saving" @click="change('removed')">{{ t('确认移除','Remove skill') }}</button>
          <button class="link" @click="removing=false">{{ t('取消','Cancel') }}</button>
        </div>
        <div v-if="saving" role="status">{{ t('处理中…','Working…') }}</div>
        <p v-if="actionError" class="alert" role="alert">{{ actionError }}</p>
        <div v-if="update" class="notice" role="status">
          <template v-if="update.detail">
            <div>{{short(update.current)}} → {{short(update.latest)}}</div>
            <details><summary>{{t('查看新版说明','Review new instructions')}}</summary>
              <p>{{update.detail.description}}</p>
              <pre>{{update.detail.instructions}}</pre>
            </details>
            <button class="action" :disabled="saving" @click="change('update')">{{ t('更新','Update') }}</button>
          </template>
          <template v-else>{{t('已是最新版本','Up to date')}}</template>
        </div>
        <details v-if="detail.instructions" open>
          <summary>{{ t('使用说明','Instructions') }}</summary>
          <pre>{{ detail.instructions }}</pre>
        </details>
        <details v-if="detail.resources.length">
          <summary>{{t('附带文件','Files')}} · {{detail.resources.length}}</summary>
          <div v-for="file in detail.resources" :key="file.name">{{file.name}}{{file.directory?'/':''}}</div>
        </details>
      </section>
      <section v-else-if="page.kind==='record'" class="inner">
        <strong>{{page.record.employee.name}}</strong>
        <p v-if="page.record.taskCount">
          {{t('任务','Tasks')}} {{page.record.taskCount}} · {{t('已完成','Completed')}} {{page.record.completed}} ·
          {{t('失败','Failed')}} {{page.record.failed}} · {{t('已采纳补丁','Accepted patches')}} {{page.record.acceptedPatches}}
        </p>
        <p v-else class="empty">{{t('暂无工作记录','No activity yet')}}</p>
        <button v-for="task in page.record.tasks" :key="task.id" class="entry" @click="emit('session',task.id)">
          <span class="copy"><strong>{{task.title}}</strong><small>{{getSessionStatusMeta(task.status).label}}</small></span>
          <ChevronRight :size="15"/>
        </button>
      </section>
    </div>
  </aside>
</template>

<style scoped>
.skill-market {
  flex: 0 0 clamp(340px, 39%, 540px);
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border-inline-start: 1px solid var(--line);
  color: var(--ink);
  background: var(--surface);
  font-size: 13px;
  line-height: 1.5;
  overflow: hidden;
}
header, nav, .bar, button, .search, .actions, .metric small {
  display: flex;
  align-items: center;
  gap: 7px;
}
header {
  min-height: 42px;
  padding: 0 12px;
  border-bottom: 1px solid var(--line);
  font-size: 14px;
}
header strong, .truncate {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
header strong, nav {flex: 1}
nav {gap: 2px}
nav button {height: 30px; padding-inline: 10px; color:var(--muted)}
nav button[aria-pressed=true], .action {background: var(--surface-2); color: var(--ink)}
nav span, .rank, .metric {font-variant-numeric: tabular-nums}
button, select, input {
  font: inherit;
  color: inherit;
  min-width: 0;
}
button, select {
  cursor: pointer;
  background: transparent;
  border: 0;
  border-radius: var(--radius-md);
  transition: color .14s ease, background-color .14s ease;
}
button:disabled {opacity:.56;cursor:default}
button:focus-visible, summary:focus-visible, select:focus-visible {outline:2px solid var(--accent);outline-offset:-2px}
button :deep(svg), .search > svg {flex-shrink:0}
.icon {width: 29px; height: 29px; flex: none; justify-content: center; color:var(--muted)}
.controls {padding: 12px 14px 5px; border-bottom: 1px solid var(--line)}
.search, .sources input {
  background:var(--bg-subtle);
  border:1px solid var(--line);
  border-radius: 12px;
  height: 38px;
  padding: 0 9px;
}
.search:focus-within, .sources input:focus {border-color:var(--accent)}
.search input, .sources input {outline:0; flex:1}
.search input {border:0; padding:0; background:transparent}
.sources {display:flex; flex-direction:column; gap:6px; max-height:25vh; overflow:auto; padding-bottom:12px}
.sources button {padding: 6px; overflow-wrap:anywhere; text-align:start}
.bar {justify-content:space-between}
.filters {min-height:38px; color:var(--muted);font-size:12px}
.filters > span {margin-inline-end:auto}
select {color: var(--ink);padding:5px 4px;max-width:60%;text-overflow:ellipsis}
option {background:var(--surface);color:var(--ink)}
.scroller {flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable;padding:6px 8px 16px}
.entry {
  width:100%; text-align:start; gap:11px; padding:11px 9px; border-radius:12px; color:var(--muted);
}
.copy {flex:1; min-width:0; display:grid; gap:2px}
.copy strong {font-weight:550; color:var(--ink); overflow-wrap:anywhere}
small, .rank, .blurb, .status {font-size:12px; color:var(--muted); overflow-wrap:anywhere}
.rank {width:3ch; text-align:end; align-self:flex-start; color:var(--faint)}
.blurb {display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden}
.metric {display:grid; gap:4px; justify-items:end}
.status {color:var(--accent)}
.more {margin:12px auto; padding:9px 15px; color:var(--accent)}
.empty {margin:24px 0;text-align:center;color:var(--muted)}
.empty button {margin:8px auto}
.inner {padding:8px; overflow-wrap:anywhere}
.inner p {margin: 9px 0;line-height:1.6}
dl {display:grid;grid-template-columns:auto minmax(0,1fr);gap:7px 15px;margin:14px 0; font-size:12px}
dt {color:var(--muted)}
dd {margin:0}
details {margin-top:12px; padding-top:10px;border-top:1px solid var(--line)}
summary {cursor:pointer;font-weight:550;margin-bottom:9px}
pre {white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.65;font: 12px/1.65 var(--mono, monospace); color:var(--muted);margin:0}
.actions {flex-wrap:wrap; margin:10px 0}
.primary,.action {justify-content:center; padding:8px 12px; font-weight:500}
.primary {color:var(--on-primary);background:var(--primary)}
.link {color:var(--accent);padding:4px; font-weight:500}
.danger {color:var(--fail)}
.progress,.alert,.notice {padding:10px 14px; font-size:12px; overflow-wrap:anywhere; background:var(--bg-subtle)}
.alert {color:var(--fail)}
.alert button,.notice button {display:inline-flex}
@media(hover:hover) {
  button:not(:disabled,.primary):hover,select:hover {background:var(--surface-hover)}
  .primary:hover {opacity:.87}
}
@media(max-width:860px) {
  .skill-market {position:absolute;inset:0 0 0 auto;width:min(96%,470px);z-index:9;box-shadow:-10px 0 28px #1018281a}
}
@media(prefers-reduced-motion:no-preference) {
  .skill-market {animation:market-in 200ms cubic-bezier(.2,0,0,1)}
  @keyframes market-in {from {opacity:0;transform:translateX(12px)}}
}
</style>
