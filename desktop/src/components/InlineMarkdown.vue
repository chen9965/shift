<script setup lang="ts">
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
    <code v-if="sp.type === 'code'" class="md-inline-code">{{ sp.text }}</code>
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
    <template v-else>{{ sp.text }}</template>
  </template>
</template>

<style scoped>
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
