<script setup lang="ts">
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Folder,
  FolderOpen,
  GitBranch,
  Network,
  Search,
  Sparkles,
  Store,
  Target,
  X,
} from '@lucide/vue';
import { computed, nextTick, ref, watch } from 'vue';
import AnchoredPopover from '@/components/AnchoredPopover.vue';
import type { MessageIntent, SessionMode, Skill } from '@/types/protocol';
import { bi as t } from '@/i18n';
import { getPathBasename } from '@/utils/format';

defineOptions({
  name: 'ComposerPlusMenu',
});

const props = defineProps<{
  open: boolean;
  anchorEl: HTMLElement | null;
  isContinuingSession: boolean;
  canStartParallel: boolean;
  parallel: boolean;
  planning:boolean;
  intent: MessageIntent;
  mode: SessionMode;
  workspacePath: string | null;
  skills: Skill[];
  selectedSkillId: string | null;
}>();

const emit = defineEmits<{
  close: [restoreFocus: boolean];
  'toggle-intent': [intent: Exclude<MessageIntent, 'normal'>];
  'start-parallel': [];
  'pick-workspace': [];
  'open-files': [];
  'toggle-isolated': [];
  'select-skill': [skillId: string | null];
  'open-market': [];
}>();

const view = ref<'root' | 'skills'>('root');
const skillQuery = ref('');
const rootMenuRef = ref<HTMLElement | null>(null);
const skillSearchRef = ref<HTMLInputElement | null>(null);
const skillListRef = ref<HTMLElement | null>(null);
const activeSkillIdx = ref(0);

const selectedSkill = computed<Skill | null>(() => {
  if (!props.selectedSkillId) {
    return null;
  }
  return props.skills.find((s) => s.id === props.selectedSkillId) ?? null;
});

const showGitIsolation = computed(
  () => !props.isContinuingSession && Boolean(props.workspacePath),
);

const canPickDirectly = computed(() => props.parallel || !props.isContinuingSession);

const filteredSkills = computed(() => {
  const q = skillQuery.value.trim().toLowerCase();
  if (!q) {
    return props.skills;
  }
  return props.skills.filter(
    (s) =>
      s.name.toLowerCase().includes(q) ||
      s.author.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q),
  );
});

function getRootMenuItems(): HTMLButtonElement[] {
  if (!rootMenuRef.value) {
    return [];
  }
  return Array.from(
    rootMenuRef.value.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'),
  );
}

function focusFirstRootItem(): void {
  void nextTick(() => {
    const items = getRootMenuItems();
    items[0]?.focus({ preventScroll: true });
  });
}

function openSkillsView(): void {
  view.value = 'skills';
  skillQuery.value = '';
  const selectedIdx = props.selectedSkillId
    ? filteredSkills.value.findIndex((s) => s.id === props.selectedSkillId)
    : -1;
  activeSkillIdx.value = selectedIdx >= 0 ? selectedIdx : 0;
  void nextTick(() => {
    skillSearchRef.value?.focus({ preventScroll: true });
  });
}

function backToRootView(): void {
  view.value = 'root';
  skillQuery.value = '';
  void nextTick(() => {
    const skillBtn = rootMenuRef.value?.querySelector<HTMLButtonElement>('[data-menu-item="skills"]');
    if (skillBtn) {
      skillBtn.focus({ preventScroll: true });
    } else {
      focusFirstRootItem();
    }
  });
}

function handleRootKeydown(e: KeyboardEvent): void {
  if (e.isComposing) {
    return;
  }
  const items = getRootMenuItems();
  if (items.length === 0) {
    return;
  }
  const currentIdx = items.findIndex((el) => el === document.activeElement);

  if (e.key === 'ArrowDown') {
    e.preventDefault();
    const nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % items.length;
    items[nextIdx]?.focus({ preventScroll: true });
    return;
  }
  if (e.key === 'ArrowUp') {
    e.preventDefault();
    const prevIdx = currentIdx <= 0 ? items.length - 1 : currentIdx - 1;
    items[prevIdx]?.focus({ preventScroll: true });
    return;
  }
  if (e.key === 'Home') {
    e.preventDefault();
    items[0]?.focus({ preventScroll: true });
    return;
  }
  if (e.key === 'End') {
    e.preventDefault();
    items[items.length - 1]?.focus({ preventScroll: true });
    return;
  }
  if (e.key === 'ArrowRight') {
    const activeEl = document.activeElement as HTMLElement | null;
    if (activeEl?.dataset.menuItem === 'skills') {
      e.preventDefault();
      openSkillsView();
    }
  }
}

function scrollActiveSkillIntoView(): void {
  void nextTick(() => {
    const el = skillListRef.value?.querySelector<HTMLElement>(
      `[data-skill-idx="${activeSkillIdx.value}"]`,
    );
    el?.scrollIntoView({ block: 'nearest' });
  });
}

function handleSkillsKeydown(e: KeyboardEvent): void {
  if (e.isComposing) {
    return;
  }
  const list = filteredSkills.value;
  if (e.key === 'ArrowLeft') {
    const target = e.target as HTMLElement | null;
    if (target !== skillSearchRef.value || skillQuery.value.length === 0) {
      e.preventDefault();
      backToRootView();
      return;
    }
  }
  if (e.key === 'ArrowDown' && list.length > 0) {
    e.preventDefault();
    activeSkillIdx.value = (activeSkillIdx.value + 1) % list.length;
    scrollActiveSkillIntoView();
    return;
  }
  if (e.key === 'ArrowUp' && list.length > 0) {
    e.preventDefault();
    activeSkillIdx.value = activeSkillIdx.value <= 0 ? list.length - 1 : activeSkillIdx.value - 1;
    scrollActiveSkillIntoView();
    return;
  }
  if (e.key === 'Enter' && list.length > 0 && e.target === skillSearchRef.value) {
    const chosen = list[activeSkillIdx.value];
    if (chosen) {
      e.preventDefault();
      emit('select-skill', chosen.id);
    }
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      view.value = 'root';
      skillQuery.value = '';
      focusFirstRootItem();
    }
  },
);

watch(
  () => filteredSkills.value.length,
  (len) => {
    if (len === 0) {
      activeSkillIdx.value = -1;
    } else if (activeSkillIdx.value < 0 || activeSkillIdx.value >= len) {
      activeSkillIdx.value = 0;
    }
  },
);
</script>

<template>
  <AnchoredPopover
    :open="open"
    :anchor-el="anchorEl"
    align="start"
    :width="292"
    :preferred-max-height="396"
    role="menu"
    :aria-label="t('添加模式与上下文', 'Task options')"
    @close="(restoreFocus) => emit('close', restoreFocus)"
  >
    <!-- Root Menu -->
    <div
      v-if="view === 'root'"
      ref="rootMenuRef"
      class="plus-menu"
      @keydown="handleRootKeydown"
    >
      <button
        v-if="!planning && !parallel" type="button" role="menuitem" class="plus-item interactive"
        :class="{ 'plus-item--active': intent === 'goal' }"
        @click="emit('toggle-intent', 'goal')"
      >
        <Target :size="15" class="plus-item-icon" aria-hidden="true" />
        <span class="plus-item-body">
          <span class="plus-item-title">{{ t('持续目标', 'Goal') }}</span>
          <span class="plus-item-sub">{{ t('持续推进直至完成或手动停止', 'Continue until completed or stopped') }}</span>
        </span>
        <Check v-if="intent === 'goal'" :size="15" class="plus-item-check" aria-hidden="true" />
      </button>

      <button
        type="button"
        role="menuitem"
        class="plus-item interactive"
        v-if="canStartParallel" @click="emit('start-parallel')"
      >
        <Network :size="15" class="plus-item-icon" aria-hidden="true" />
        <span class="plus-item-body">
          <span class="plus-item-title">{{ t('并行工作 / Shift Arena', 'Parallel / Shift Arena') }}</span>
          <span class="plus-item-sub">{{ t('自动拆解任务或启动多路对抗验证', 'Split work or compare candidates') }}</span>
        </span>
        <ChevronRight :size="14" class="plus-item-arrow" aria-hidden="true" />
      </button>

      <div v-if="(!planning && !parallel) || canStartParallel" class="plus-divider" role="separator"></div>

      <button
        type="button"
        role="menuitem"
        class="plus-item interactive"
        @click="emit('pick-workspace')"
      >
        <FolderOpen :size="15" class="plus-item-icon" aria-hidden="true" />
        <span class="plus-item-body">
          <span class="plus-item-title">{{ workspacePath ? t('更换目录', 'Change folder') : t('关联目录', 'Attach folder') }}</span>
          <span v-if="workspacePath" class="plus-item-sub mono">
            {{ getPathBasename(workspacePath) }}
          </span>
        </span>
      </button>

      <button v-if="isContinuingSession && !workspacePath" type="button" role="menuitem"
        class="plus-item interactive" @click="emit('open-files')">
        <Folder :size="15" class="plus-item-icon" aria-hidden="true" />
        <span class="plus-item-title">{{ t('打开会话文件夹', 'Open session folder') }}</span>
      </button>

      <button
        v-if="showGitIsolation"
        type="button"
        role="menuitem"
        class="plus-item interactive"
        :class="{ 'plus-item--active': mode === 'isolated' && !planning }"
        :disabled="planning"
        :title="planning ? t('只读规划模式下不修改文件，无需启用隔离工作树', 'Read-only planning does not require a worktree') : undefined"
        @click="emit('toggle-isolated')"
      >
        <GitBranch :size="15" class="plus-item-icon" aria-hidden="true" />
        <span class="plus-item-body">
          <span class="plus-item-title">{{ t('Git 隔离工作树', 'Git worktree') }}</span>
          <span class="plus-item-sub">{{ planning ? t('只读规划模式下无需隔离工作树', 'Not needed for read-only planning') : t('在独立工作树中修改，审阅后再应用', 'Edit in isolation and review before applying') }}</span>
        </span>
        <Check v-if="mode === 'isolated' && !planning" :size="15" class="plus-item-check" aria-hidden="true" />
      </button>

        <button
          v-if="canPickDirectly && skills.length > 0"
          type="button"
          role="menuitem"
          data-menu-item="skills"
          class="plus-item interactive"
          :class="{ 'plus-item--active': Boolean(selectedSkill) }"
          @click="openSkillsView"
        >
          <Sparkles :size="15" class="plus-item-icon" aria-hidden="true" />
          <span class="plus-item-body">
            <span class="plus-item-title">{{ t('专家与技能', 'Agents and skills') }}</span>
            <span v-if="selectedSkill" class="plus-item-sub">{{ selectedSkill.name }}</span>
          </span>
          <ChevronRight :size="14" class="plus-item-arrow" aria-hidden="true" />
        </button>

        <button
          v-else
          type="button"
          role="menuitem"
          class="plus-item interactive"
          @click="emit('open-market')"
        >
          <Store :size="15" class="plus-item-icon" aria-hidden="true" />
          <span class="plus-item-body">
            <span class="plus-item-title">{{ t('技能市场…', 'Skill Market…') }}</span>
          </span>
          <ChevronRight :size="14" class="plus-item-arrow" aria-hidden="true" />
        </button>
    </div>

    <!-- Skills Sub-View -->
    <div v-else class="plus-skills-view" @keydown="handleSkillsKeydown">
      <div class="plus-sub-head">
        <button
          type="button"
          class="icon-btn interactive plus-back-btn"
          :aria-label="t('返回上一级菜单', 'Back to task options')"
          @click="backToRootView"
        >
          <ArrowLeft :size="15" aria-hidden="true" />
        </button>
        <span class="plus-sub-title">{{ t('专家与技能', 'Agents and skills') }}</span>
      </div>

      <div class="plus-search-row">
        <Search :size="15" class="plus-search-icon" aria-hidden="true" />
        <input
          ref="skillSearchRef"
          v-model="skillQuery"
          type="text"
          class="plus-search-input"
          :placeholder="t('筛选技能…', 'Filter skills…')"
          :aria-label="t('筛选技能', 'Filter skills')"
          autocomplete="off"
          spellcheck="false"
        />
        <button
          v-if="skillQuery.length > 0"
          type="button"
          class="icon-btn interactive plus-clear-btn"
          :aria-label="t('清空筛选', 'Clear filter')"
          @click="
            skillQuery = '';
            skillSearchRef?.focus();
          "
        >
          <X :size="13" aria-hidden="true" />
        </button>
      </div>

      <div ref="skillListRef" class="plus-skill-list" role="listbox" :aria-label="t('技能列表', 'Skills')">
        <button
          v-if="selectedSkillId"
          type="button"
          class="plus-item interactive"
          @click="emit('select-skill', null)"
        >
          <span class="plus-item-body">
            <span class="plus-item-title">{{ t('不使用技能', 'No skill') }}</span>
          </span>
        </button>

        <button
          v-for="(sk, idx) in filteredSkills"
          :key="sk.id"
          type="button"
          role="option"
          :data-skill-idx="idx"
          :aria-selected="selectedSkillId === sk.id"
          class="plus-item interactive"
          :class="{
            'plus-item--active': selectedSkillId === sk.id,
            'plus-item--focused': activeSkillIdx === idx,
          }"
          @pointerenter="activeSkillIdx = idx"
          @click="emit('select-skill', sk.id)"
        >
          <span class="plus-item-body">
            <span class="plus-item-title">
              {{ sk.name }}
              <span v-if="sk.author" class="plus-skill-author">· {{ sk.author }}</span>
            </span>
            <span v-if="sk.description" class="plus-item-sub">{{ sk.description }}</span>
          </span>
          <Check v-if="selectedSkillId === sk.id" :size="15" class="plus-item-check" aria-hidden="true" />
        </button>

        <div v-if="filteredSkills.length === 0" class="plus-empty">{{ t('无匹配技能', 'No matching skills') }}</div>
      </div>

      <div class="plus-sub-footer">
        <button type="button" class="plus-market-btn interactive" @click="emit('open-market')">
          <Store :size="14" aria-hidden="true" />
          <span>{{ t('技能市场…', 'Skill Market…') }}</span>
        </button>
      </div>
    </div>
  </AnchoredPopover>
</template>

<style scoped>
.plus-menu {
  padding: 5px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  overflow-y: auto;
}

.plus-item {
  width: 100%;
  padding: 7px 9px;
  border-radius: var(--radius-md);
  display: flex;
  align-items: flex-start;
  gap: 9px;
  text-align: left;
  color: var(--ink);
  transition: background-color var(--dur-1) var(--ease-out);
}

.plus-item:hover,
.plus-item--focused {
  background: var(--surface-2);
}

.plus-item--active {
  background: color-mix(in srgb, var(--accent-soft) 55%, transparent);
}

.plus-item-icon {
  margin-top: 2px;
  color: var(--muted);
  flex-shrink: 0;
}

.plus-item--active .plus-item-icon,
.plus-item-check {
  color: var(--accent);
}

.plus-item-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.plus-item-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--ink);
  line-height: 1.35;
}

.plus-item-sub {
  font-size: 11.5px;
  color: var(--muted);
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.plus-item-check,
.plus-item-arrow {
  margin-top: 2px;
  flex-shrink: 0;
}

.plus-item-arrow {
  color: var(--faint);
}

.plus-divider {
  height: 1px;
  margin: 4px 6px;
  background: var(--line);
}

.plus-skills-view {
  display: flex;
  flex-direction: column;
  min-height: 0;
  max-height: inherit;
}

.plus-sub-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--line);
  flex-shrink: 0;
}

.plus-back-btn {
  width: 24px;
  height: 24px;
}

.plus-sub-title {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ink);
}

.plus-search-row {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 34px;
  padding: 0 10px;
  border-bottom: 1px solid var(--line);
  flex-shrink: 0;
}

.plus-search-icon {
  color: var(--faint);
  flex-shrink: 0;
}

.plus-search-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  outline: none;
  box-shadow: none;
  background: transparent;
  color: var(--ink);
  font-size: 12.5px;
  padding: 0;
}

.plus-search-input:focus-visible {
  box-shadow: none;
}

.plus-clear-btn {
  width: 22px;
  height: 22px;
}

.plus-skill-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 5px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.plus-skill-author {
  font-weight: 400;
  font-size: 11.5px;
  color: var(--faint);
}

.plus-empty {
  padding: 14px 10px;
  font-size: 12px;
  color: var(--faint);
  text-align: center;
}

.plus-sub-footer {
  padding: 5px;
  border-top: 1px solid var(--line);
  flex-shrink: 0;
}

.plus-market-btn {
  width: 100%;
  height: 30px;
  padding: 0 9px;
  border-radius: var(--radius-md);
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--accent);
}

.mono {
  font-family: var(--font-mono);
}

@media (prefers-reduced-motion: reduce) {
  .plus-item {
    transition-duration: 1ms;
  }
}
</style>
