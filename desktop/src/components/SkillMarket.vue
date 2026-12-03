<script setup lang="ts">
import { ChevronLeft, FolderOpen, Search, X } from '@lucide/vue';
import { nextTick, onMounted, ref, shallowRef } from 'vue';
import {
  marketApi,
  type Source,
  type Collection,
  type Detail,
  type Employee,
  type Hit,
  type WorkRecord,
} from '@/services/market';
import { getSessionStatusMeta } from '@/utils/format';

const emit = defineEmits<{ close: []; assign: [id: string]; session: [id: string]; changed: [] }>();
type Page =
  | { kind: 'home' }
  | { kind: 'collection'; collection: Collection }
  | { kind: 'detail'; detail: Detail }
  | { kind: 'record'; record: WorkRecord };
const dialog = ref<HTMLDialogElement | null>(null),
  scroller = ref<HTMLElement | null>(null);
const tab = ref<'installed' | 'discover'>('installed'),
  page = shallowRef<Page>({ kind: 'home' });
const history: { page: Page; scroll: number }[] = [];
const employees = ref<Employee[]>([]),
  local = ref<Source[]>([]),
  sources = ref<Source[]>([]),
  hits = ref<Hit[]>([]);
const query = ref(''),
  searchTerm = ref(''),
  cursor = ref(0),
  hasNext = ref(false),
  observed = ref<number | null>(null);
const busy = ref(false),
  mutating = ref(false),
  error = ref(''),
  copied = ref(false);
let generation = 0,
  redo: (() => Promise<void>) | null = null;
const number = new Intl.NumberFormat('zh-CN');
function message(e: unknown) {
  return e instanceof Error ? e.message : '无法完成请求';
}
function backdrop(e: MouseEvent) {
  const el = dialog.value;
  if (!el || e.target !== el) return;
  const b = el.getBoundingClientRect();
  if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
    emit('close');
}
async function action<T>(request: () => Promise<T>, accept: (data: T) => void) {
  const token = ++generation;
  busy.value = true;
  error.value = '';
  redo = () => action(request, accept);
  try {
    const value = await request();
    if (token === generation) {
      accept(value);
      redo = null;
    }
  } catch (e) {
    if (token === generation) error.value = message(e);
  } finally {
    if (token === generation) busy.value = false;
  }
}
function visit(next: Page) {
  history.push({ page: page.value, scroll: scroller.value?.scrollTop || 0 });
  page.value = next;
  copied.value = false;
  nextTick(() => {
    if (scroller.value) scroller.value.scrollTop = 0;
  });
}
function back() {
  const previous = history.pop();
  if (!previous) {
    emit('close');
    return;
  }
  generation++;
  busy.value = false;
  error.value = '';
  redo = null;
  page.value = previous.page;
  copied.value = false;
  nextTick(() => {
    if (scroller.value) scroller.value.scrollTop = previous.scroll;
  });
}
function listInstalled() {
  return action(
    () => marketApi.installed(),
    (v) => {
      employees.value = v;
    },
  );
}
function browse(pageNumber = 1) {
  searchTerm.value = '';
  return action(
    () => marketApi.sources(pageNumber),
    (v) => {
      cursor.value = pageNumber;
      hasNext.value = v.hasNext;
      observed.value = v.observedAt;
      sources.value = pageNumber === 1 ? v.sources : [...sources.value, ...v.sources];
    },
  );
}
function chooseTab(next: 'installed' | 'discover') {
  if (tab.value === next && page.value.kind === 'home') return;
  generation++;
  tab.value = next;
  history.length = 0;
  page.value = { kind: 'home' };
  error.value = '';
  busy.value = false;
  redo = null;
  if (next === 'installed') void listInstalled();
  else if (searchTerm.value) void search();
  else if (!sources.value.length) void browse();
}
function openCollection(repo: string) {
  return action(
    () => marketApi.collection(repo),
    (v) => visit({ kind: 'collection', collection: v }),
  );
}
function openDetail(repo: string, name: string, revision?: string | null) {
  return action(
    () => marketApi.detail(repo, name, revision),
    (v) => visit({ kind: 'detail', detail: v }),
  );
}
function openReport(id: string) {
  return action(
    () => marketApi.report(id),
    (v) => visit({ kind: 'record', record: v }),
  );
}
function search() {
  const text = query.value.trim();
  if (!text) return browse();
  if (/^(?:https:\/\/github\.com\/)?[\w.-]+\/[\w.-]+\/?$/i.test(text)) return openCollection(text);
  searchTerm.value = text;
  hits.value = [];
  return action(
    () => marketApi.search(text),
    (v) => {
      hits.value = v.skills;
      observed.value = v.observedAt;
    },
  );
}
async function pick() {
  await action(
    () => marketApi.pick(),
    (v) => {
      if (v) {
        if (!local.value.some((s) => s.repository === v.repository)) local.value.push(v);
        visit({ kind: 'collection', collection: v });
      }
    },
  );
}
async function change(d: Detail, state: 'install' | 'enabled' | 'disabled' | 'removed') {
  if (mutating.value) return;
  mutating.value = true;
  error.value = '';
  redo = null;
  try {
    const updated =
      state === 'install' ? await marketApi.install(d) : await marketApi.state(d.id, state);
    if (page.value.kind === 'detail' && page.value.detail.id === d.id)
      page.value = { kind: 'detail', detail: { ...d, state: updated.state } };
    emit('changed');
    employees.value = await marketApi.installed();
  } catch (e) {
    error.value = message(e);
  } finally {
    mutating.value = false;
  }
}
async function copySource(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    copied.value = true;
  } catch (e) {
    error.value = message(e);
  }
}
onMounted(() => {
  dialog.value?.showModal();
  void listInstalled();
  void marketApi
    .localSources()
    .then((v) => {
      local.value = v;
    })
    .catch((e) => {
      error.value = message(e);
    });
});
</script>

<template>
  <dialog
    ref="dialog"
    class="skill-market"
    aria-labelledby="market-title"
    @cancel.prevent="back"
    @keydown.esc.stop
    @click="backdrop"
  >
    <header class="market-head">
      <button
        v-if="page.kind !== 'home'"
        type="button"
        aria-label="返回"
        class="market-icon"
        @click="back"
      >
        <ChevronLeft :size="19" aria-hidden="true" />
      </button>
      <h2 id="market-title">
        {{
          page.kind === 'detail'
            ? page.detail.name
            : page.kind === 'record'
              ? '工作记录'
              : page.kind === 'collection'
                ? page.collection.label || page.collection.repository
                : '技能市场'
        }}
      </h2>
      <button
        type="button"
        aria-label="关闭技能市场"
        class="market-icon close"
        @click="emit('close')"
      >
        <X :size="18" aria-hidden="true" />
      </button>
    </header>
    <nav v-if="page.kind === 'home'" aria-label="市场视图" class="market-tabs">
      <button
        :aria-current="tab === 'installed' ? 'page' : undefined"
        @click="chooseTab('installed')"
      >
        已安装
      </button>
      <button
        :aria-current="tab === 'discover' ? 'page' : undefined"
        @click="chooseTab('discover')"
      >
        发现
      </button>
    </nav>
    <div ref="scroller" class="market-scroll" :aria-busy="busy">
      <template v-if="page.kind === 'home' && tab === 'installed'">
        <div class="market-row" v-for="e in employees" :key="e.id">
          <button class="market-entry" @click="openDetail(e.repository, e.name, e.version)">
            <strong>{{ e.name }}</strong
            ><small>{{ e.description }}</small>
          </button>
          <span class="market-fact">{{ e.state === 'disabled' ? '已停用' : '已启用' }}</span>
          <button class="market-link" @click="openReport(e.id)">工作记录</button>
        </div>
        <p v-if="!employees.length && !busy && !error" class="market-empty">尚未安装技能</p>
      </template>
      <template v-if="page.kind === 'home' && tab === 'discover'">
        <form class="market-search" @submit.prevent="search">
          <Search :size="18" aria-hidden="true" />
          <input
            v-model="query"
            aria-label="搜索技能、作者或 GitHub 仓库"
            placeholder="搜索技能、作者或 GitHub 仓库"
            autocomplete="off"
          />
          <button type="submit" class="market-link">搜索</button>
        </form>
        <div class="market-tools">
          <button class="market-link" @click="pick">
            <FolderOpen :size="18" aria-hidden="true" />本地目录
          </button>
          <button
            v-if="searchTerm"
            class="market-link"
            @click="
              query = '';
              browse();
            "
          >
            清除搜索
          </button>
        </div>
        <template v-if="searchTerm">
          <small class="market-fact" v-if="hits.length">skills.sh · 安装次数</small>
          <button
            class="market-row market-select"
            v-for="h in hits"
            :key="h.repository + '@' + h.name"
            @click="openDetail(h.repository, h.name)"
          >
            <span
              ><strong>{{ h.name }}</strong
              ><small>{{ h.repository }}</small></span
            ><span v-if="h.installs !== null" class="market-fact">{{
              number.format(h.installs)
            }}</span>
          </button>
          <p v-if="!hits.length && !busy && !error" class="market-empty">没有找到相关技能</p>
        </template>
        <template v-else>
          <button
            v-for="s in local"
            :key="s.repository"
            class="market-row market-select"
            @click="openCollection(s.repository)"
          >
            <span
              ><strong>{{ s.label }}</strong
              ><small>{{ s.source }}</small></span
            >
          </button>
          <small
            v-if="sources.length"
            class="market-fact"
            :title="observed ? new Date(observed).toLocaleString() : ''"
            >GitHub · 仓库 Star</small
          >
          <button
            v-for="s in sources"
            :key="s.repository"
            class="market-row market-select"
            @click="openCollection(s.repository)"
          >
            <span
              ><strong>{{ s.repository }}</strong
              ><small>{{ s.description }}</small></span
            ><span v-if="s.stars !== undefined" class="market-fact">{{
              number.format(s.stars)
            }}</span>
          </button>
          <button v-if="hasNext" class="market-link" :disabled="busy" @click="browse(cursor + 1)">
            加载更多
          </button>
        </template>
      </template>
      <template v-if="page.kind === 'collection'">
        <button
          v-for="s in page.collection.skills"
          :key="s.name"
          class="market-row market-select"
          :disabled="s.ambiguous"
          @click="openDetail(page.collection.repository, s.name, page.collection.revision)"
        >
          <span
            ><strong>{{ s.name }}</strong
            ><small>{{ s.description }}</small></span
          >
        </button>
        <p v-if="!page.collection.skills.length" class="market-empty">此目录没有可识别的技能</p>
      </template>
      <template v-if="page.kind === 'detail'">
        <p class="market-description">{{ page.detail.description }}</p>
        <dl class="market-meta">
          <template v-if="page.detail.author"
            ><dt>{{ page.detail.authorSource === 'repository-owner' ? '仓库维护者' : '作者' }}</dt>
            <dd>{{ page.detail.author }}</dd></template
          >
          <dt>版本</dt>
          <dd class="version" :title="page.detail.revision">
            {{ page.detail.revision.slice(0, 12) }}
          </dd>
          <dt>许可</dt>
          <dd>{{ page.detail.license || '来源未注明' }}</dd>
          <dt>来源</dt>
          <dd>
            <code>{{ page.detail.source }}</code>
            <button class="market-link" @click="copySource(page.detail.source)">
              {{ copied ? '已复制' : '复制' }}
            </button>
          </dd>
        </dl>
        <div class="market-actions">
          <button
            v-if="page.detail.state === 'available' || page.detail.state === 'removed'"
            class="market-primary"
            :disabled="mutating"
            @click="change(page.detail, 'install')"
          >
            安装
          </button>
          <template v-else>
            <button
              v-if="page.detail.state === 'enabled'"
              class="market-primary"
              @click="emit('assign', page.detail.id)"
            >
              派任务
            </button>
            <button
              class="market-secondary"
              :disabled="mutating"
              @click="change(page.detail, page.detail.state === 'enabled' ? 'disabled' : 'enabled')"
            >
              {{ page.detail.state === 'enabled' ? '停用' : '启用' }}
            </button>
            <button class="market-link" @click="openReport(page.detail.id)">工作记录</button>
            <button
              class="market-link"
              :disabled="mutating"
              @click="change(page.detail, 'removed')"
            >
              移除
            </button>
          </template>
        </div>
        <details class="market-disclosure">
          <summary>使用说明</summary>
          <pre>{{ page.detail.instructions }}</pre>
        </details>
        <details v-if="page.detail.resources.length" class="market-disclosure">
          <summary>包含的文件</summary>
          <div v-for="item in page.detail.resources" :key="item.name">
            <code>{{ item.name }}{{ item.directory ? '/' : '' }}</code>
          </div>
        </details>
      </template>
      <template v-if="page.kind === 'record'">
        <p class="market-description">{{ page.record.employee.name }}</p>
        <p v-if="page.record.taskCount" class="market-fact">
          {{ page.record.taskCount }} 个任务 · {{ page.record.completed }} 个已完成 ·
          {{ page.record.acceptedPatches }} 次采纳补丁
        </p>
        <p v-else class="market-empty">尚无派出的任务</p>
        <button
          class="market-row market-select"
          v-for="s in page.record.tasks"
          :key="s.id"
          @click="emit('session', s.id)"
        >
          <strong>{{ s.title }}</strong
          ><small>{{ getSessionStatusMeta(s.status).label }}</small>
        </button>
      </template>
      <p v-if="busy" role="status" class="market-fact">正在读取…</p>
      <div v-if="error" role="alert" class="market-error">
        {{ error }} <button v-if="redo" class="market-link" @click="redo?.()">重试</button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.skill-market {
  background: var(--surface, var(--bg));
  color: var(--ink);
  border: 1px solid var(--line);
  border-radius: 20px;
  width: min(680px, calc(100vw - 48px));
  max-height: min(710px, 86vh);
  padding: 0;
  box-shadow: 0 24px 80px #0004;
  overflow: hidden;
}
.skill-market[open] {
  display: flex;
  flex-direction: column;
}
.skill-market::backdrop {
  background: #10141955;
}
.market-head,
.market-tabs,
.market-row,
.market-tools,
.market-actions,
.market-search,
.market-link,
.market-icon {
  display: flex;
  align-items: center;
}
.market-head {
  gap: 10px;
  padding: 20px 24px 12px;
}
.market-head h2 {
  font-size: 20px;
  font-weight: 560;
  letter-spacing: -0.035em;
  margin: 0;
  overflow-wrap: anywhere;
}
.market-icon,
.market-tabs button,
.market-link,
.market-entry,
.market-select,
.market-primary,
.market-secondary {
  font: inherit;
  color: inherit;
  border: 0;
  background: transparent;
  cursor: pointer;
}
.market-icon {
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  font-size: 23px;
}
.close {
  margin-left: auto;
}
.market-tabs {
  gap: 20px;
  padding: 0 24px;
  border-bottom: 1px solid var(--line);
}
.market-tabs button {
  padding: 10px 2px;
  color: var(--muted);
  border-bottom: 2px solid transparent;
}
.market-tabs [aria-current] {
  color: var(--ink);
  border-bottom-color: currentColor;
}
.market-scroll {
  overflow: auto;
  padding: 14px 24px 24px;
  min-height: 130px;
  overscroll-behavior: contain;
}
.market-row {
  width: 100%;
  justify-content: space-between;
  gap: 14px;
  padding: 12px 4px;
  border-bottom: 1px solid var(--line);
  text-align: left;
}
.market-row strong,
.market-entry strong {
  display: block;
  font-weight: 540;
}
.market-row small,
.market-entry small {
  display: block;
  color: var(--muted);
  font-size: 12px;
  margin-top: 3px;
  line-height: 1.45;
}
.market-entry {
  padding: 0;
  text-align: left;
  flex: 1;
  min-width: 0;
}
.market-link {
  gap: 5px;
  color: var(--muted);
  font-size: 12px;
  white-space: nowrap;
  padding: 6px 7px;
  border-radius: 6px;
}
.market-fact,
.market-empty {
  color: var(--muted);
  font-size: 12px;
}
.market-empty {
  margin: 24px 0;
  font-size: 14px;
}
.market-fact {
  font-variant-numeric: tabular-nums;
}
.market-search {
  gap: 8px;
  padding: 4px 8px 4px 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
}
.market-search input {
  background: transparent;
  border: 0;
  padding: 7px 0;
  outline: none;
  color: inherit;
  flex: 1;
  min-width: 0;
}
.market-search:focus-within {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.market-tools,
.market-actions {
  gap: 8px;
  margin: 9px 0 14px;
}
.market-description {
  line-height: 1.6;
  margin: 1px 0 16px;
}
.market-meta {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 6px 16px;
  font-size: 13px;
}
.market-meta dt {
  color: var(--muted);
}
.market-meta dd {
  margin: 0;
  overflow-wrap: anywhere;
}
.market-meta .market-link {
  display: inline-flex;
}
.market-primary,
.market-secondary {
  padding: 7px 15px;
  border-radius: 20px;
}
.market-primary {
  color: var(--bg);
  background: var(--ink);
}
.market-secondary {
  border: 1px solid var(--line);
}
.market-disclosure {
  padding: 10px 0;
  border-top: 1px solid var(--line);
  font-size: 13px;
}
.market-disclosure summary {
  cursor: pointer;
}
.market-disclosure pre {
  font: inherit;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.market-error {
  color: var(--fail, var(--ink));
  margin: 10px 0;
}
.market-select:hover,
.market-icon:hover,
.market-link:hover {
  background: var(--hover, var(--line));
}
.skill-market button:focus-visible,
.market-disclosure summary:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.skill-market button:disabled {
  opacity: 0.55;
  cursor: default;
}
</style>
