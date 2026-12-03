<script setup lang="ts">
import { computed } from 'vue';
import { Asterisk, Cable, Layers, Orbit, SquareTerminal, Terminal } from '@lucide/vue';
const props = withDefaults(defineProps<{ kind: string; size?: number }>(), { size: 18 });
const glyph = computed(() => {
  switch (props.kind.toLowerCase()) {
    case 'codex': return SquareTerminal;
    case 'opencode': return Terminal;
    case 'claude':
    case 'claude code':
    case 'anthropic-messages': return Asterisk;
    case 'antigravity':
    case 'google antigravity':
    case 'google-generative': return Orbit;
    case 'routing-group': return Layers;
    default: return Cable;
  }
});
</script>

<template><component :is="glyph" :size="size" aria-hidden="true" /></template>
