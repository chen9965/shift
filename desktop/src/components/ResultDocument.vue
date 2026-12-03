<script setup lang="ts">
import { computed } from 'vue';
import InlineMarkdown from './InlineMarkdown.vue';
import { parseMarkdownBlocks } from '@/utils/markdown';
import { previewKind, type PreviewTarget } from '@/utils/preview';

const props = defineProps<{ text: string }>();
const emit = defineEmits<{ preview: [target: PreviewTarget] }>();
const blocks = computed(() => parseMarkdownBlocks(props.text));
</script>

<template>
  <div class="result-document">
    <template v-for="(block, index) in blocks" :key="index">
      <component v-if="block.type === 'heading'" :is="'h' + Math.min(block.level + 1, 6)"><InlineMarkdown :spans="block.spans" /></component>
      <p v-else-if="block.type === 'paragraph'"><InlineMarkdown :spans="block.spans" /></p>
      <component v-else-if="block.type === 'list'" :is="block.ordered ? 'ol' : 'ul'" :start="block.ordered ? block.start : undefined">
        <li v-for="(row, i) in block.items" :key="i"><InlineMarkdown :spans="row" /></li>
      </component>
      <blockquote v-else-if="block.type === 'blockquote'"><p v-for="(line,i) in block.lines" :key="i"><InlineMarkdown :spans="line" /></p></blockquote>
      <div v-else-if="block.type === 'table'" class="result-table"><table><thead><tr><th v-for="(cell,i) in block.headers" :key="i"><InlineMarkdown :spans="cell" /></th></tr></thead>
        <tbody><tr v-for="(row,i) in block.rows" :key="i"><td v-for="(cell,j) in row" :key="j"><InlineMarkdown :spans="cell" /></td></tr></tbody></table></div>
      <div v-else-if="block.type === 'code'" class="result-code"><div v-if="block.language" class="code-heading"><span>{{ block.language }}</span>
        <button v-if="block.closed && previewKind(block.language) !== 'source'" type="button" @click="emit('preview',{title: block.language.toUpperCase(), text: block.code, language: block.language})">预览</button></div><pre><code>{{ block.code }}</code></pre></div>
      <hr v-else />
    </template>
  </div>
</template>

<style scoped>
.result-document {font-size:14px;line-height:1.7;overflow-wrap:anywhere;color:var(--ink);min-width:0}
.result-document :is(h2,h3,h4,h5) {font-weight:600;line-height:1.35;margin:1.1em 0 .35em}
.result-document p {margin:.5em 0;white-space:pre-wrap}
.result-document > :first-child {margin-top:0}
.result-document > :last-child {margin-bottom:0}
.result-document ul,.result-document ol {padding-inline-start:1.5em}
.result-document blockquote {margin:.7em 0;padding-left:1em;border-left:2px solid var(--line-strong)}
.result-code {border-radius:9px;background:var(--bg-subtle);margin:.6em 0}
.result-code pre {padding:12px;overflow:auto;line-height:1.5;margin:0;font-family:var(--font-mono)}
.code-heading {padding:6px 12px;display:flex;align-items:center;justify-content:space-between;color:var(--muted);font-size:12px}
.code-heading button {font:inherit;color:var(--accent);background:none;border:0;cursor:pointer}
.result-table {overflow:auto}
table {border-collapse:collapse} td,th {border-bottom:1px solid var(--line);padding:5px 9px;text-align:start}
</style>
