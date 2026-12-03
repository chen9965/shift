<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from 'vue';
const props = defineProps<{ html:string; title:string }>();
const frame = ref<HTMLIFrameElement|null>(null);
const rendered = ref(false);
const missingResource=ref(false);
function receive(event:MessageEvent) {
  if (event.source !== frame.value?.contentWindow || event.origin !== 'null') return;
  if (event.data==='shift:preview-resource-blocked') {missingResource.value=true;return;}
  if (event.data!=='shift:preview-ready' || rendered.value) return;
  rendered.value = true;
  frame.value.contentWindow?.postMessage({html:props.html}, '*');
}
const version = ref(0);
watch(() => props.html, () => {rendered.value=false; missingResource.value=false; version.value++;});
onMounted(() => window.addEventListener('message',receive));
onBeforeUnmount(() => window.removeEventListener('message',receive));
</script>
<template><div class="artifact-frame"><iframe :key="version" ref="frame" :title="title" sandbox="allow-scripts" referrerpolicy="no-referrer" src="/preview/frame" /><small v-if="missingResource" role="status">此页面引用了预览中无法加载的资源。</small></div></template>
<style scoped>.artifact-frame{position:relative;display:flex;flex:1;min-height:0;width:100%;height:100%}.artifact-frame small{position:absolute;inset:auto 8px 8px;background:var(--surface);color:var(--muted);border:1px solid var(--line);border-radius:5px;padding:4px 7px;font-size:12px}iframe{display:block;width:100%;height:100%;min-height:0;border:0;background:white}</style>
