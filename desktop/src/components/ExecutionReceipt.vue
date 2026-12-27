<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from '@/i18n';
import { formatDurationMs, formatTokenCount } from '@/utils/format';
import type { TeamRun } from '@/types/protocol';

const props = defineProps<{ run: TeamRun }>();
const { t } = useI18n();
const stats = computed(() => props.run.execution);
type Totals = NonNullable<TeamRun['execution']>;
type Row = Totals['models'][number];

const roles = computed(() => ({
  main: t('主模型', 'Main'), worker: t('执行', 'Workers'),
  review: t('终审', 'Review'), delivery: t('交付', 'Delivery'),
}));

function money(usd: number) {
  return usd > 0 && usd < 1e-8 ? '< USD 0.00000001' : 'USD ' + usd.toLocaleString(undefined, { maximumFractionDigits: 8 });
}
function partialTokens(row: Row | Totals) {
  return row.partialUsage || row.reported < row.total || row.input === null || row.output === null;
}
function partialPrice(row: Row | Totals) {
  return row.partialCost || row.priced < row.total;
}
const title = computed(() => {
  const s = stats.value;
  if (!s?.total || !['completed', 'failed', 'cancelled', 'paused'].includes(props.run.status)) return '';
  const parts: string[] = [];
  const duration = formatDurationMs(s.elapsedMs);
  if (duration) parts.push(duration);
  if (s.apiRequests) parts.push(t('API 请求 ', 'API attempts ') + s.apiRequests +
    (s.counted !== s.total ? t('（部分记录）', ' (partial)') : ''));
  if (s.peak) parts.push(t('峰值并行 ', 'Peak concurrency ') + s.peak);
  if (s.reported) {
    const tokens = [];
    if (s.input !== null) tokens.push(t('输入 ', 'In ') + formatTokenCount(s.input));
    if (s.output !== null) tokens.push(t('输出 ', 'Out ') + formatTokenCount(s.output));
    if (tokens.length) parts.push(tokens.join(' / ') + ' token' + (partialTokens(s) ? t('（部分计量）', ' (partial)') : ''));
  }
  const allowance = s.referencePrices?.allowance;
  if (allowance) parts.push(t('Go 额度 ', 'Go allowance ') + money(allowance.usd) +
    (allowance.requests !== s.apiRequests || s.counted !== s.total ? t('（部分记录）', ' (partial)') : ''));
  if (s.priced && (!allowance || s.usd > 0)) parts.push(t('报告金额 ', 'Reported ') + money(s.usd) +
    (partialPrice(s) ? t('（部分记录）', ' (partial)') : ''));
  return parts.join(' · ') || t('执行记录', 'Execution details');
});
const references = computed(() => {
  const s = stats.value;
  if (!s?.referencePrices) return [];
  const labels = {
    list: t('模型标价', 'List price'), allowance: t('Go 额度消耗', 'Go allowance used'),
    estimate: t('服务商估算', 'Provider estimate'),
  };
  return (['allowance', 'list', 'estimate'] as const).flatMap(kind => {
    const price = s.referencePrices?.[kind];
    return price ? [labels[kind] + ' ' + money(price.usd) +
      (price.requests !== s.apiRequests || s.counted !== s.total ? t('（部分记录）',' (partial)') : '')] : [];
  });
});
const needNote = computed(() => stats.value?.models.some(row =>
  (row.reported && partialTokens(row)) || (row.priced && partialPrice(row)) || (row.apiRequests && row.counted !== row.total)));
</script>

<template>
  <details v-if="title && stats" class="meter">
    <summary>{{ title }}</summary>
    <div v-for="row in stats.models" :key="JSON.stringify([row.role, row.requested, row.reportedModel])" class="meter-line">
      <span>{{ roles[row.role] }} · <template v-if="row.requested && row.reportedModel && row.requested !== row.reportedModel">{{ row.requested }} → </template>{{ row.reportedModel || row.requested || '—' }}</span>
      <span v-if="row.apiRequests">{{ t('请求 ', 'Calls ') }}{{ row.apiRequests }}{{ row.counted !== row.total ? '*' : '' }}</span>
      <span v-if="row.reported">{{ t('输入 ', 'In ') }}{{ row.input?.toLocaleString() ?? '—' }} / {{ t('输出 ', 'Out ') }}{{ row.output?.toLocaleString() ?? '—' }}{{ partialTokens(row) ? '*' : '' }}</span>
      <span v-if="row.priced">{{ row.referencePrices?.allowance ? t('余额扣款 ', 'Balance charge ') : '' }}{{ money(row.usd) }}{{ partialPrice(row) ? '*' : '' }}</span>
    </div>
    <p v-if="references.length">{{ references.join(' · ') }}</p>
    <p v-if="!stats.priced">{{ t('服务商未报告美元费用。', 'The provider did not report a cost in USD.') }}</p>
    <p v-if="stats.referencePrices?.allowance">{{ t('额度和标价分开计算，不计入余额扣款。', 'Allowance and list price are separate from the balance charge.') }}</p>
    <p v-else-if="references.length">{{ t('标价和估算仅供参考，未加到报告金额中。', 'List prices and estimates are shown separately from reported cost.') }}</p>
    <p v-if="needNote">{{ t('* 仅包含有记录的部分。', '* Partial records only.') }}</p>
    <p v-if="stats.apiRequests">{{ t('API 请求包括重试，不含模型目录查询。', 'API attempts include retries and exclude catalog queries.') }}</p>
    <p v-if="run.directReason">{{ run.directReason }}</p>
  </details>
</template>

<style scoped>
.meter { margin: 5px 0 10px; font-size: 12px; line-height: 1.6; color: var(--muted); font-variant-numeric: tabular-nums; }
summary { width: fit-content; cursor: pointer; overflow-wrap: anywhere; }
summary:hover { color: var(--ink); }
p { margin: 6px 0; }
.meter-line { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 14px; padding: 6px 0; border-bottom: 1px solid var(--line); }
.meter-line span:first-child { margin-inline-end: auto; color: var(--ink); overflow-wrap: anywhere; }
</style>
