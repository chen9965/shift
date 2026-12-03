<script setup lang="ts">
import { computed } from 'vue';
import { Asterisk, Cable, Orbit, SquareTerminal } from '@lucide/vue';
const props = withDefaults(defineProps<{ kind: string; size?: number }>(), { size: 18 });
const glyph = computed(() => {
  switch (props.kind.toLowerCase()) {
    case 'codex': return SquareTerminal;
    case 'claude':
    case 'claude code': return Asterisk;
    case 'antigravity':
    case 'google antigravity': return Orbit;
    default: return Cable;
  }
});
</script>

<template><component :is="glyph" :size="size" aria-hidden="true" /></template>
