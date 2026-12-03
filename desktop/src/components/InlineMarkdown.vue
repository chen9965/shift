<script setup lang="ts">
import {inject} from 'vue';
import {barePath,fileDestination,fileLinks} from '@/utils/fileReferences';
const links=inject(fileLinks,null);
function local(raw:string) {const d=fileDestination(raw);const f=d && links?.find(d.path);return f ? {file:f,line:d!.line} : null;}
function parts(text:string) {const out:{text:string;link:ReturnType<typeof local>}[]=[];let pos=0;for(const m of text.matchAll(barePath)){const ref=local(m[0]);if(!ref)continue;const i=m.index!;out.push({text:text.slice(pos,i),link:null},{text:m[0],link:ref});pos=i+m[0].length;}out.push({text:text.slice(pos),link:null});return out;}
import type { InlineSpan } from '@/utils/markdown';

defineOptions({
  name: 'InlineMarkdown',
});

defineProps<{
  spans: InlineSpan[];
}>();

function isSafeHttpHref(href: string): boolean {
  return /^https?:\/\/[^\s<>"'`]+$/i.test(href);
}
</script>

<template>
  <template v-for="(sp, idx) in spans" :key="idx">
    <button v-if="(sp.type==='code' || sp.type==='link') && local(sp.type==='code'?sp.text:sp.href)" type="button" class="file-link" :title="sp.type==='code'?sp.text:sp.href" @click="links?.open(local(sp.type==='code'?sp.text:sp.href)!.file,local(sp.type==='code'?sp.text:sp.href)!.line)">
      <template v-if="sp.type==='code'">{{ sp.text }}</template><template v-else>{{ sp.children.map(c=>'text' in c?c.text:'').join('') || sp.href }}</template>
    </button>
    <code v-else-if="sp.type === 'code'" class="md-inline-code">{{ sp.text }}</code>
    <strong v-else-if="sp.type === 'strong'">
      <InlineMarkdown :spans="sp.children" />
    </strong>
    <em v-else-if="sp.type === 'em'">
      <InlineMarkdown :spans="sp.children" />
    </em>
    <span
      v-else-if="sp.type === 'link' && isSafeHttpHref(sp.href)"
      class="md-link-ref"
      :title="sp.href"
    >
      <InlineMarkdown :spans="sp.children" />
    </span>
    <span v-else-if="sp.type === 'link'">
      <InlineMarkdown :spans="sp.children" />
    </span>
    <template v-else><template v-for="(part,i) in parts(sp.text)" :key="i"><button v-if="part.link" type="button" class="file-link" :title="part.link.file.path" @click="links?.open(part.link.file,part.link.line)">{{ part.text }}</button><template v-else>{{ part.text }}</template></template></template>
  </template>
</template>

<style scoped>
.file-link{display:inline;font:inherit;color:var(--accent);background:none;border:0;padding:0;text-decoration:underline;text-underline-offset:3px;cursor:pointer;overflow-wrap:anywhere;text-align:inherit}
.file-link:hover{text-decoration-thickness:2px}
.md-inline-code {
  padding: 1px 5px;
  border-radius: var(--radius-xs);
  background: var(--code-bg);
  border: 1px solid var(--line);
  font-family: var(--font-mono);
  font-size: 12.5px;
}

.md-link-ref {
  color: var(--ink);
  border-bottom: 1px dotted var(--line-strong);
}
</style>
