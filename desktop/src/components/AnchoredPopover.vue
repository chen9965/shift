<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';

defineOptions({
  name: 'AnchoredPopover',
});

const props = withDefaults(
  defineProps<{
    open: boolean;
    anchorEl: HTMLElement | null;
    align?: 'start' | 'end';
    preferredSide?: 'top' | 'bottom';
    width?: number;
    preferredMaxHeight?: number;
    role?: string;
    ariaLabel?: string;
  }>(),
  {
    align: 'start',
    preferredSide: 'top',
    width: 280,
    preferredMaxHeight: 360,
    role: 'dialog',
    ariaLabel: undefined,
  },
);

const emit = defineEmits<{
  close: [restoreFocus: boolean];
}>();

const EDGE_MARGIN = 12;
const TOP_CLEARANCE = 50;
const ANCHOR_OFFSET = 8;

const panelRef = ref<HTMLElement | null>(null);
const placementSide = ref<'top' | 'bottom'>('top');
const posLeft = ref(12);
const posOffsetY = ref(12);
const effectiveWidth = ref(280);
const maxPanelHeight = ref(340);
const originXPx = ref(24);

let lockedSide: 'top' | 'bottom' | null = null;

function computePosition(chooseSideFresh: boolean): void {
  if (typeof window === 'undefined' || !props.anchorEl) {
    return;
  }
  const rect = props.anchorEl.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const spaceAbove = rect.top - TOP_CLEARANCE - ANCHOR_OFFSET;
  const spaceBelow = vh - rect.bottom - EDGE_MARGIN - ANCHOR_OFFSET;

  if (chooseSideFresh || lockedSide === null) {
    if (props.preferredSide === 'bottom') {
      lockedSide = spaceBelow >= 200 || spaceBelow >= spaceAbove ? 'bottom' : 'top';
    } else if (spaceAbove >= 220 || spaceAbove >= spaceBelow) {
      lockedSide = 'top';
    } else {
      lockedSide = 'bottom';
    }
  } else if (lockedSide === 'top' && spaceAbove < 130 && spaceBelow >= 200) {
    lockedSide = 'bottom';
  } else if (lockedSide === 'bottom' && spaceBelow < 130 && spaceAbove >= 200) {
    lockedSide = 'top';
  }

  const side = lockedSide;
  placementSide.value = side;

  const availVertical = side === 'top' ? spaceAbove : spaceBelow;
  maxPanelHeight.value = Math.max(148, Math.min(props.preferredMaxHeight, Math.floor(availVertical)));

  const clampedWidth = Math.max(180, Math.min(props.width, vw - EDGE_MARGIN * 2));
  effectiveWidth.value = clampedWidth;

  const rawLeft = props.align === 'end' ? rect.right - clampedWidth : rect.left;
  const left = Math.max(EDGE_MARGIN, Math.min(vw - clampedWidth - EDGE_MARGIN, Math.round(rawLeft)));
  posLeft.value = left;

  const anchorCenterX = (rect.left + rect.right) / 2;
  originXPx.value = Math.max(12, Math.min(clampedWidth - 12, Math.round(anchorCenterX - left)));

  if (side === 'top') {
    posOffsetY.value = Math.max(EDGE_MARGIN, Math.round(vh - rect.top + ANCHOR_OFFSET));
  } else {
    posOffsetY.value = Math.max(TOP_CLEARANCE, Math.round(rect.bottom + ANCHOR_OFFSET));
  }
}

const panelStyle = computed(() => {
  const base: Record<string, string> = {
    width: `${effectiveWidth.value}px`,
    left: `${posLeft.value}px`,
    '--popup-max-h': `${maxPanelHeight.value}px`,
    '--popup-origin-x': `${originXPx.value}px`,
  };
  if (placementSide.value === 'top') {
    base.bottom = `${posOffsetY.value}px`;
  } else {
    base.top = `${posOffsetY.value}px`;
  }
  return base;
});

function handleWindowPointerDown(e: PointerEvent): void {
  if (!props.open) {
    return;
  }
  const target = e.target as Node | null;
  if (!target) {
    return;
  }
  if (panelRef.value?.contains(target) || props.anchorEl?.contains(target)) {
    return;
  }
  emit('close', false);
}

function handleWindowKeydown(e: KeyboardEvent): void {
  if (!props.open) {
    return;
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    emit('close', true);
  }
}

function handleViewportChange(): void {
  if (props.open) {
    computePosition(false);
  }
}

function attachListeners(): void {
  if (typeof window === 'undefined') {
    return;
  }
  window.addEventListener('pointerdown', handleWindowPointerDown, true);
  window.addEventListener('keydown', handleWindowKeydown, true);
  window.addEventListener('resize', handleViewportChange, { passive: true });
  window.addEventListener('scroll', handleViewportChange, true);
}

function detachListeners(): void {
  if (typeof window === 'undefined') {
    return;
  }
  window.removeEventListener('pointerdown', handleWindowPointerDown, true);
  window.removeEventListener('keydown', handleWindowKeydown, true);
  window.removeEventListener('resize', handleViewportChange);
  window.removeEventListener('scroll', handleViewportChange, true);
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      lockedSide = null;
      computePosition(true);
      attachListeners();
      void nextTick(() => computePosition(false));
    } else {
      lockedSide = null;
      detachListeners();
    }
  },
  { immediate: true },
);

watch(
  () => props.anchorEl,
  () => {
    if (props.open) {
      computePosition(false);
    }
  },
);

onBeforeUnmount(() => {
  detachListeners();
});

defineExpose({
  panelRef,
  reposition: () => computePosition(false),
});
</script>

<template>
  <Teleport to="body">
    <Transition name="agy-popover">
      <div
        v-if="open"
        ref="panelRef"
        class="agy-popover-surface no-drag"
        :data-side="placementSide"
        :role="role"
        :aria-label="ariaLabel"
        :style="panelStyle"
      >
        <slot :max-height="maxPanelHeight" :side="placementSide" />
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.agy-popover-surface {
  position: fixed;
  max-height: var(--popup-max-h, 340px);
  display: flex;
  flex-direction: column;
  border-radius: var(--radius-lg);
  background: var(--surface);
  background: color-mix(in srgb, var(--surface) 86%, transparent);
  backdrop-filter: blur(20px) saturate(1.6);
  -webkit-backdrop-filter: blur(20px) saturate(1.6);
  border: 1px solid var(--line-strong);
  box-shadow: var(--shadow-float);
  color: var(--ink);
  z-index: 90;
  overflow: hidden;
}

.agy-popover-surface[data-side='top'] {
  transform-origin: var(--popup-origin-x, 50%) 100%;
}

.agy-popover-surface[data-side='bottom'] {
  transform-origin: var(--popup-origin-x, 50%) 0%;
}

/* Antigravity exact menu physics: 150ms enter / 120ms leave, 8px directional offset, single-axis 0.95 */
.agy-popover-enter-active {
  transition:
    opacity 150ms var(--ease-menu),
    transform 150ms var(--ease-menu);
}

.agy-popover-leave-active {
  transition:
    opacity 120ms var(--ease-menu),
    transform 120ms var(--ease-menu);
}

.agy-popover-enter-from[data-side='top'],
.agy-popover-leave-to[data-side='top'] {
  opacity: 0;
  transform: translateY(8px) scaleY(0.95);
}

.agy-popover-enter-from[data-side='bottom'],
.agy-popover-leave-to[data-side='bottom'] {
  opacity: 0;
  transform: translateY(-8px) scaleY(0.95);
}

@media (prefers-reduced-motion: reduce) {
  .agy-popover-enter-active,
  .agy-popover-leave-active {
    transition: opacity 1ms linear;
  }

  .agy-popover-enter-from[data-side='top'],
  .agy-popover-leave-to[data-side='top'],
  .agy-popover-enter-from[data-side='bottom'],
  .agy-popover-leave-to[data-side='bottom'] {
    transform: none;
  }
}
</style>
