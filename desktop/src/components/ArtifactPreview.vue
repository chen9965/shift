<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { FileText, X } from '@lucide/vue';
import ArtifactFrame from './ArtifactFrame.vue';
import { requestApi } from '@/services/api';
import { readPreview, previewKind, type PreviewTarget } from '@/utils/preview';
import ResultDocument from './ResultDocument.vue';

const props = defineProps<{ target: PreviewTarget }>();
const emit = defineEmits<{ close: []; preview: [target: PreviewTarget] }>();
const dialog = ref<HTMLDialogElement | null>(null);
const content = ref<{ title: string; text: string; language: string; image?: string } | null>(null);
const error = ref('');
const source = ref(false);
const kind = computed(() => previewKind(content.value?.language ?? ''));
watch(() => props.target, async (target, _, onCleanup) => {
  const abort = new AbortController();
  onCleanup(() => abort.abort());
  source.value = false;
  error.value = '';
  content.value = null;
  try {
    const result = await readPreview(target, abort.signal);
    if (abort.signal.aborted) return;
    source.value = 'line' in target && !!target.line;
    content.value = result;
  } catch (e) { if (!abort.signal.aborted) error.value = e instanceof Error ? e.message : String(e); }
}, { immediate: true });
const lineNode=ref<HTMLElement|null>(null);
watch(lineNode, el=>el?.scrollIntoView({block:'center'}),{flush:'post'});
const formatted = computed(() => {
  const text = content.value?.text ?? '';
  if (!source.value && kind.value === 'json') {
    try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; }
  }
  return text;
});
const nativeError=ref('');
async function openInBrowser() {
  const target=props.target;
  if ('text' in target || !target.path || !/\.html?$/i.test(target.path)) return;
  const base='/api/sessions/'+encodeURIComponent(target.sessionId);
  try {
    if ('seq' in target) await requestApi(base+'/artifacts/'+target.seq+'/open',{method:'POST',body:'{}'});
    else if ('turnId' in target) await requestApi(base+'/file-references/open',{method:'POST',body:JSON.stringify({path:target.path,turnId:target.turnId,seq:target.anchor})});
  } catch(e){nativeError.value=e instanceof Error?e.message:'无法打开文件';}
}
const closing = ref(false);
async function dismiss() {
  if (closing.value || !dialog.value?.open) return;
  closing.value = true;
  await nextTick();
  await Promise.allSettled(dialog.value?.getAnimations().map(motion => motion.finished) ?? []);
  dialog.value?.close();
}
onMounted(() => { void nextTick(() => dialog.value?.showModal()); });
</script>

<template>
  <dialog ref="dialog" class="artifact-preview" :class="{ closing }" @cancel.prevent="dismiss" aria-labelledby="artifact-preview-title" @close="emit('close')" @click="e => { if (e.target === dialog) dismiss() }">
    <div class="preview-shell"><header><FileText :size="16" aria-hidden="true" /><h2 id="artifact-preview-title">{{ content?.title || ('path' in target && target.path) || '预览' }}</h2>
      <div v-if="content && !content.image && kind !== 'source'" class="preview-tabs" aria-label="显示方式">
        <button type="button" :aria-pressed="!source" @click="source=false">预览</button><button type="button" :aria-pressed="source" @click="source=true">源码</button>
      </div><button v-if="('seq' in target || 'anchor' in target) && target.path && /\.html?$/i.test(target.path)" type="button" @click="openInBrowser">在浏览器中打开</button><button type="button" class="preview-close" aria-label="关闭预览" autofocus @click="dismiss"><X :size="18" /></button>
    </header>
    <p v-if="nativeError" class="preview-note" role="alert">{{nativeError}}</p>
    <p v-if="error" class="preview-note" role="alert">{{ error }}</p>
    <p v-else-if="!content" class="preview-note" role="status">正在读取交付物…</p>
    <div v-else-if="content.image" class="preview-image"><img :src="content.image" :alt="content.title" /></div>
    <ArtifactFrame v-else-if="!source && kind === 'visual'" :title="content.title" :html="content.text" />
    <div v-else-if="!source && kind === 'markdown'" class="preview-paper"><ResultDocument :text="content.text" @preview="target => emit('preview',target)" /></div>
    <pre v-else-if="'line' in target && target.line" class="preview-source" tabindex="0"><template v-for="(row,i) in formatted.split('\n')" :key="i"><mark v-if="i+1===target.line" :ref="el=>{lineNode=el as HTMLElement}">{{ row }}</mark><template v-else>{{ row }}</template>{{ '\n' }}</template></pre>
    <pre v-else class="preview-source" tabindex="0">{{ formatted }}</pre></div>
  </dialog>
</template>

<style scoped>
.artifact-preview {width:min(960px,calc(100vw - 40px));height:min(760px,calc(100dvh - 70px));padding:0;background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:16px;box-shadow:0 18px 75px #10182824}
.artifact-preview::backdrop {background:var(--backdrop)}
.preview-shell {display:flex;flex-direction:column;height:100%;min-height:0}
header {display:flex;gap:10px;align-items:center;padding:12px 16px;border-bottom:1px solid var(--line)}
h2 {font:500 14px/1.3 var(--font-ui,inherit);margin:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
button {background:none;color:inherit;border:0;border-radius:6px;cursor:pointer;padding:5px 8px;font:inherit}
button[aria-pressed=true] {background:var(--surface);box-shadow:0 1px 4px #15162220}
.preview-tabs {font-size:12px;border-radius:8px;background:var(--bg-subtle);padding:2px}
.preview-close {display:grid;place-items:center}
.preview-image {display:grid;place-items:center;overflow:auto;flex:1;min-height:0;background:var(--bg-subtle)} .preview-image img {max-width:100%;max-height:100%;object-fit:contain}
iframe {flex:1;width:100%;border:0;background:white}
.preview-paper,.preview-source {margin:0;padding:clamp(18px,4vw,48px);overflow:auto;flex:1}
.preview-source {font:13px/1.6 var(--font-mono);tab-size:2}
.preview-note {padding:24px;color:var(--muted)}
@media(prefers-reduced-motion:no-preference){
  .artifact-preview[open]{animation:preview-in 210ms cubic-bezier(.2,0,0,1)}
  .artifact-preview[open]::backdrop{animation:backdrop-in 160ms ease-out}
  .artifact-preview[open].closing{animation:preview-out 120ms cubic-bezier(.4,0,1,1) forwards}
  .artifact-preview[open].closing::backdrop{animation:backdrop-in 110ms ease-in reverse forwards}
  @keyframes preview-in{from{opacity:0;transform:translateY(8px) scale(.985)}}
  @keyframes preview-out{to{opacity:0;transform:translateY(4px) scale(.99)}}
  @keyframes backdrop-in{from{opacity:0}to{opacity:1}}
}
</style>
