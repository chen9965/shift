<script setup lang="ts">
import { computed, provide, ref, watch } from 'vue';
import { requestApi } from '@/services/api';
import { parseMarkdownBlocks, type InlineSpan } from '@/utils/markdown';
import { barePath, fileDestination, fileLinks, type FileLink } from '@/utils/fileReferences';
import { isVisualFile, type PreviewTarget } from '@/utils/preview';
import InlineArtifact from './InlineArtifact.vue';
const props = defineProps<{
  sessionId?: string;
  turnId?: string | null;
  seq?: number;
  text: string;
  enabled?: boolean;
}>();
const emit = defineEmits<{ preview: [target: PreviewTarget] }>();
interface Manifest {
  sessionId: string;
  turnId: string;
  seq: number;
  files: FileLink[];
}
const manifest = ref<Manifest | null>(null);
const error = ref('');
const candidates = computed(() => {
  if (!props.turnId || props.enabled === false) return [];
  const paths = new Set<string>();
  function add(raw: string) {
    const dest = fileDestination(raw);
    if (dest && paths.size < 96 && dest.path.length <= 4096) paths.add(dest.path);
  }
  function inline(spans: InlineSpan[]) {
    for (const span of spans) {
      if (span.type === 'link') add(span.href);
      else if (span.type === 'code') add(span.text);
      else if (span.type === 'text') for (const m of span.text.matchAll(barePath)) add(m[0]);
      else inline(span.children);
    }
  }
  for (const node of parseMarkdownBlocks(props.text)) {
    if ('spans' in node) inline(node.spans);
    else if (node.type === 'list') node.items.forEach(inline);
    else if (node.type === 'blockquote') node.lines.forEach(inline);
    else if (node.type === 'table') {
      node.headers.forEach(inline);
      node.rows.forEach((r) => r.forEach(inline));
    }
  }
  return [...paths];
});
watch(
  () => [props.sessionId, props.turnId, props.seq, props.enabled, candidates.value] as const,
  async ([id, turnId, seq, enabled, paths], _, cleanup) => {
    manifest.value = null;
    error.value = '';
    if (!id || !turnId || enabled === false) return;
    const abort = new AbortController();
    cleanup(() => abort.abort());
    try {
      const next = await requestApi<Manifest>(
        '/api/sessions/' + encodeURIComponent(id) + '/file-references',
        { method: 'POST', body: JSON.stringify({ turnId, seq, paths }), signal: abort.signal },
      );
      if (!abort.signal.aborted) manifest.value = next;
    } catch (e) {
      if (!abort.signal.aborted && paths.length)
        error.value = e instanceof Error ? e.message : String(e);
    }
  },
  { immediate: true },
);
const byPath = computed(() => new Map(manifest.value?.files.map((f) => [f.reference, f])));
const extra = computed(() => {
  const mentioned = new Set(candidates.value.map((p) => byPath.value.get(p)?.path));
  return (manifest.value?.files ?? []).filter(
    (f) => f.produced && !mentioned.has(f.path) && mentioned.add(f.path),
  );
});
const inlineTargets = computed(() => {
  const m=manifest.value;
  if(!m) return [];
  const seen=new Set<string>();
  return m.files.flatMap(file=>{
    if (file.receipt || !isVisualFile(file.path) || seen.has(file.path)) return [];
    seen.add(file.path);
    return [{sessionId:m.sessionId,turnId:m.turnId,anchor:m.seq,path:file.path}];
  });
});
async function open(file: FileLink, line?: number) {
  const m = manifest.value;
  if (!m) return;
  error.value = '';
  if (file.receipt && !line) {
    emit('preview', { sessionId: m.sessionId, seq: file.receipt, path: file.path });
    return;
  }
  const target = { sessionId: m.sessionId, turnId: m.turnId, anchor: m.seq, path: file.path, line };
  if (!/\.(pdf|docx|xlsx|pptx|odt|ods|odp|mp4|webm|mp3|wav)$/i.test(file.path)) {
    emit('preview', target);
    return;
  }
  try {
    await requestApi('/api/sessions/' + encodeURIComponent(m.sessionId) + '/file-references/open', {
      method: 'POST',
      body: JSON.stringify({ turnId: m.turnId, seq: m.seq, path: file.path }),
    });
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  }
}
provide(fileLinks, { find: (text) => byPath.value.get(text), open });
</script>
<template>
  <slot />
  <div v-if="extra.length" class="produced-files">
    <button v-for="f in extra" :key="f.path" type="button" :title="f.path" @click="open(f)">
      {{ f.path }}
    </button>
  </div>
  <InlineArtifact v-for="target in inlineTargets" :key="target.path" :target="target" @expand="t=>emit('preview',t)" />
  <p v-if="error" role="status">{{ error }}</p>
</template>
<style scoped>
.produced-files {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  margin: 6px 0;
}
.produced-files button {
  border: 0;
  background: none;
  padding: 0;
  font: inherit;
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
  overflow-wrap: anywhere;
}
</style>
