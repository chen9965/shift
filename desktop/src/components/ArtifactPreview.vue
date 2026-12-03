<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { FileText, X } from '@lucide/vue';
import createPurifier from 'dompurify';
import { requestApi } from '@/services/api';
import { previewKind, type PreviewTarget } from '@/utils/preview';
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
  if ('text' in target) { content.value = target; return; }
  try {
    const action = 'seq' in target ? 'artifacts/' + target.seq + '/preview'
      : 'turnId' in target ? 'file-references/open' : 'changes/preview?' + new URLSearchParams({path:target.path,baseline:target.baseline});
    const file = await requestApi<{ path: string; text?: string; image?: string }>(
      '/api/sessions/' + encodeURIComponent(target.sessionId) + '/' + action, { signal: abort.signal, ...('turnId' in target ? {method:'POST',body:JSON.stringify({path:target.path,turnId:target.turnId,seq:target.anchor})} : {}) });
    if (!abort.signal.aborted && 'line' in target && target.line) source.value=true;
    if (!abort.signal.aborted) content.value = { title:file.path,text:file.text ?? '',language:file.path,image:file.image };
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
const purifier = createPurifier(window);
purifier.addHook('uponSanitizeAttribute', (_, attr) => {
  if (attr.attrName === 'src' && !/^data:image\/(png|gif|webp|jpeg);base64,/i.test(attr.attrValue)) attr.keepAttr = false;
});
const documentHtml = computed(() => {
  if (kind.value !== 'visual' || source.value || !content.value) return '';
  const safe = purifier.sanitize(content.value.text, { WHOLE_DOCUMENT: true, USE_PROFILES: { html: true, svg: true, svgFilters: true },
    FORBID_TAGS: ['meta','base','link','iframe','frame','object','embed','script','form','audio','video','foreignObject','animate','animateTransform','set'],
    FORBID_ATTR: ['href','xlink:href','action','formaction','srcset','target','ping','background','poster'] });
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'">` + safe;
});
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
      </div><button type="button" class="preview-close" aria-label="关闭预览" autofocus @click="dismiss"><X :size="18" /></button>
    </header>
    <p v-if="error" class="preview-note" role="alert">{{ error }}</p>
    <p v-else-if="!content" class="preview-note" role="status">正在读取交付物…</p>
    <div v-else-if="content.image" class="preview-image"><img :src="content.image" :alt="content.title" /></div>
    <iframe v-else-if="!source && kind === 'visual'" title="交付物静态预览" sandbox="" referrerpolicy="no-referrer" :srcdoc="documentHtml" />
    <div v-else-if="!source && kind === 'markdown'" class="preview-paper"><ResultDocument :text="content.text" @preview="target => emit('preview',target)" /></div>
    <pre v-else-if="'line' in target && target.line" class="preview-source" tabindex="0"><template v-for="(row,i) in formatted.split('\n')" :key="i"><mark v-if="i+1===target.line" :ref="el=>{lineNode=el as HTMLElement}">{{ row }}</mark><template v-else>{{ row }}</template>{{ '\n' }}</template></pre>
    <pre v-else class="preview-source" tabindex="0">{{ formatted }}</pre></div>
  </dialog>
</template>

<style scoped>
.artifact-preview {width:min(960px,calc(100vw - 40px));height:min(760px,calc(100dvh - 70px));padding:0;background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:16px;box-shadow:0 18px 75px #10182824}
.artifact-preview::backdrop {background:#10182844}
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
