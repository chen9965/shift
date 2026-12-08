<script setup lang="ts">
import { computed } from 'vue';
import EmployeePortrait from './EmployeePortrait.vue';

const props = withDefaults(defineProps<{
  slot: number;
  employeeId?: string;
  state?: 'idle' | 'working' | 'waiting' | 'settled';
  size?: number;
}>(), { state:'idle', size:36 });
const style = computed(() => ({
  '--unit': props.size + 'px',
  '--row': props.slot % 16,
  '--tint': (Math.floor(props.slot / 16) * 49) % 360 + 'deg',
}));
</script>

<template>
  <span class="agent-portrait" :data-state="state" :style="style" aria-hidden="true">
    <EmployeePortrait v-if="employeeId" :identity="employeeId" :active="state === 'working'" />
    <span v-else class="sprite" />
  </span>
</template>

<style scoped>
.agent-portrait {width:var(--unit);height:var(--unit);flex:none;display:inline-grid;place-items:center}
.sprite {width:100%;height:100%;image-rendering:pixelated;background-image:url('../assets/agent-sprites.png');background-size:calc(var(--unit) * 6) calc(var(--unit) * 16);background-repeat:no-repeat;background-position:0 calc(-1 * var(--row) * var(--unit));filter:hue-rotate(var(--tint))}
.agent-portrait :deep(.employee-portrait),.agent-portrait :deep(img) {width:var(--unit);height:var(--unit)}
@media(prefers-reduced-motion:no-preference) {
  [data-state=idle] .sprite {animation:agent-blink 4.8s step-end infinite}
  [data-state=working] .sprite {animation:agent-work 760ms steps(4,end) infinite}
  @keyframes agent-blink {0%,96%,100%{background-position-x:0}97%{background-position-x:calc(-1 * var(--unit))}}
  @keyframes agent-work {from{background-position-x:calc(-2 * var(--unit))}to{background-position-x:calc(-6 * var(--unit))}}
}
</style>
