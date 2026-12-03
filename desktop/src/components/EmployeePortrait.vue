<script setup lang="ts">
import { computed } from 'vue';
import { createAvatar } from '@dicebear/core';
import * as pixelArt from '@dicebear/pixel-art';

const props = defineProps<{ identity: string; active?: boolean }>();
const portrait = computed(() => createAvatar(pixelArt, { seed: props.identity, size: 64 }).toDataUri());
</script>

<template><span class="employee-portrait" :class="{ working: active }"><img :src="portrait" alt="" /></span></template>

<style scoped>
.employee-portrait {width:44px;height:48px;display:grid;place-items:end center;border-radius:12px;background:var(--bg-subtle);overflow:hidden;flex-shrink:0}
img {display:block;width:42px;height:42px;image-rendering:pixelated;transform-origin:center bottom}
.working img {animation:employee-working 1.35s ease-in-out infinite}
@keyframes employee-working {0%,100% {transform:translateY(0)} 42% {transform:translateY(-2px) rotate(-2deg)}}
@media(prefers-reduced-motion:reduce){.working img {animation:none}}
</style>
