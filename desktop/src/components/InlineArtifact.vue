<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { Maximize2 } from '@lucide/vue';
import ArtifactFrame from './ArtifactFrame.vue';
import { readPreview, type PreviewContent, type PreviewTarget } from '@/utils/preview';

const props=defineProps<{target:PreviewTarget}>();
const emit=defineEmits<{expand:[target:PreviewTarget]}>();
const host=ref<HTMLElement|null>(null), visible=ref(false), content=ref<PreviewContent|null>(null), error=ref('');
const key=computed(()=> 'text' in props.target ? props.target.text : JSON.stringify(props.target));
const inViewport=ref(false), appVisible=ref(!document.hidden);
const onVisibility=()=>{appVisible.value=!document.hidden;};
const title=computed(()=> 'title' in props.target ? props.target.title : ('seq' in props.target && props.target.displayName) || props.target.path || '交付物');
let observer:IntersectionObserver | undefined;
onMounted(()=>{
  document.addEventListener('visibilitychange',onVisibility);
  observer=new IntersectionObserver(entries=>{
    inViewport.value=entries.some(entry=>entry.isIntersecting);
    if (inViewport.value) visible.value=true;
  },{rootMargin:'160px'});
  observer.observe(host.value!);
});
onBeforeUnmount(()=>{observer?.disconnect();document.removeEventListener('visibilitychange',onVisibility);});
watch([visible,key], async ([show],_,onCleanup)=>{
  if (!show) return;
  const abort=new AbortController(); onCleanup(()=>abort.abort());
  content.value=null;error.value='';
  try {const result=await readPreview(props.target,abort.signal);if(!abort.signal.aborted) content.value=result;}
  catch(e){if(!abort.signal.aborted) error.value=e instanceof Error ? e.message : '读取失败';}
});
</script>
<template>
  <figure ref="host" class="inline-artifact">
    <figcaption><span>{{title}}</span><button type="button" :aria-label="'放大预览 '+title" @click="emit('expand',target)"><Maximize2 :size="14"/></button></figcaption>
    <p v-if="error" role="status">{{error}}</p>
    <img v-else-if="content?.image" :src="content.image" :alt="title" />
    <ArtifactFrame v-else-if="content && inViewport && appVisible" :html="content.text" :title="title" />
    <div v-else-if="content" class="preview-space" aria-hidden="true"></div>
    <p v-else role="status">正在载入预览…</p>
  </figure>
</template>
<style scoped>
.inline-artifact{margin:10px 0;overflow:hidden;border:1px solid var(--line-strong);border-radius:12px;background:var(--surface);min-width:0}
figcaption{display:flex;align-items:center;justify-content:space-between;padding:6px 10px;border-bottom:1px solid var(--line);gap:8px;font-size:12px;color:var(--muted)}
figcaption span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
button{display:grid;place-items:center;color:inherit;background:none;border:0;border-radius:5px;width:26px;height:26px;cursor:pointer}button:hover{background:var(--surface-hover)}
.inline-artifact :deep(.artifact-frame),img,.preview-space{display:block;width:100%;height:clamp(180px,35vh,360px);object-fit:contain}
p{padding:8px 12px;font-size:12px;color:var(--muted)}
</style>
