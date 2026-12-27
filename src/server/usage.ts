import type { Attempt, ExecutionReceipt, ModelUsage, ReferencePrice, ReferencePrices, UsageSummary } from '../shared/team.js';
import type { Event } from './protocol.js';

const positiveOrZero = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const references: ReferencePrice[] = ['list', 'allowance', 'estimate'];
type Meter = Pick<Attempt, 'usage'|'reportedUsd'|'apiRequests'|'partialUsage'|'partialCost'|'referencePrices'>;

// https://opencode.ai/docs/console/api/inference/#cost
// A Go request can return a zero balance charge, a nonzero list price AND
// a separate allowance debit. These are different views of the same request.
export function providerPrices(usage?: Record<string, unknown>) {
  const meta = usage?.opencode && typeof usage.opencode === 'object'
    ? usage.opencode as Record<string, unknown> : undefined;
  const currency = typeof usage?.currency === 'string' ? usage.currency.toUpperCase() : undefined;
  const explicit = positiveOrZero(usage?.cost_usd) ? usage.cost_usd : undefined;
  // An arbitrary compatible gateway's plain "cost" may be in credits.
  const usd = explicit ?? ((meta || currency === 'USD') && positiveOrZero(usage?.cost) ? usage.cost : undefined);
  const prices: Partial<Record<ReferencePrice, number>> = {};
  if (positiveOrZero(meta?.list_cost)) prices.list = meta.list_cost;
  if (positiveOrZero(meta?.allowance)) prices.allowance = meta.allowance;
  if (meta?.estimated === true && usd !== undefined) prices.estimate = usd;
  return {
    usd: meta?.estimated === true ? undefined : usd,
    requestPrices: Object.keys(prices).length ? prices : undefined,
  };
}

function addPrice(target: ReferencePrices, kind: ReferencePrice, usd: number, requests: number) {
  const totals = target[kind] ??= { usd: 0, requests: 0 };
  totals.usd += usd;
  totals.requests += requests;
}

// Token and reported-USD frames are cumulative within a turn. Per-request
// reference prices can be repeated in a stream and count only once.
export function meterTurn(events: Pick<Event, 'kind'|'data'>[]): Meter {
  let apiRequests = 0, metered = 0, priced = 0;
  let inputTokens: number | null = null, outputTokens: number | null = null;
  let inputSeen = false, outputSeen = false, costSeen = false;
  let reportedUsd: number | undefined;
  let source = '';
  const referencePrices: ReferencePrices = {};
  let current: Partial<Record<ReferencePrice, number>> = {};
  function finishRequest() {
    if (!apiRequests) return;
    if (inputSeen && outputSeen) metered++;
    if (costSeen) priced++;
    for (const kind of references) {
      const amount = current[kind];
      if (amount !== undefined) addPrice(referencePrices, kind, amount, 1);
    }
    current = {};
    inputSeen = outputSeen = costSeen = false;
  }
  for (const { kind, data } of events) {
    if (kind === 'model.request') {
      finishRequest();
      apiRequests++;
      continue;
    }
    if (kind !== 'usage') continue;
    if (positiveOrZero(data.inputTokens)) {
      inputSeen = true;
      inputTokens = data.inputTokens;
    }
    if (positiveOrZero(data.outputTokens)) {
      outputSeen = true;
      outputTokens = data.outputTokens;
    }
    if (positiveOrZero(data.reportedUsd)) {
      costSeen = true;
      reportedUsd = data.reportedUsd;
    }
    if (typeof data.source === 'string') source = data.source;
    if (data.requestPrices && typeof data.requestPrices === 'object') {
      for (const field of references) {
        const value = (data.requestPrices as Record<string, unknown>)[field];
        if (positiveOrZero(value)) current[field] = value;
      }
    }
  }
  finishRequest();
  return {
    usage: inputTokens !== null || outputTokens !== null ? { inputTokens, outputTokens, source } : null,
    ...(reportedUsd !== undefined ? { reportedUsd } : {}),
    ...(Object.keys(referencePrices).length ? { referencePrices } : {}),
    ...(apiRequests ? { apiRequests } : {}),
    ...(metered < apiRequests ? { partialUsage: true } : {}),
    ...(priced < apiRequests ? { partialCost: true } : {}),
  };
}

function blank(): UsageSummary {
  return { total: 0, reported: 0, input: null, output: null, usd: 0, priced: 0 };
}

function accumulate(totals: UsageSummary, a: Meter) {
  totals.total++;
  if (a.apiRequests) {
    totals.apiRequests = (totals.apiRequests ?? 0) + a.apiRequests;
    totals.counted = (totals.counted ?? 0) + 1;
  }
  if (a.partialUsage) totals.partialUsage = true;
  if (a.partialCost) totals.partialCost = true;
  if (a.usage) {
    totals.reported++;
    if (a.usage.inputTokens !== null) totals.input = (totals.input ?? 0) + a.usage.inputTokens;
    if (a.usage.outputTokens !== null) totals.output = (totals.output ?? 0) + a.usage.outputTokens;
    if (a.usage.inputTokens === null || a.usage.outputTokens === null) totals.partialUsage = true;
  }
  if (positiveOrZero(a.reportedUsd)) {
    totals.priced++;
    totals.usd += a.reportedUsd;
  }
  for (const kind of references) {
    const price = a.referencePrices?.[kind];
    if (price) addPrice(totals.referencePrices ??= {}, kind, price.usd, price.requests);
  }
}

export function usageLedger() {
  const receipt: ExecutionReceipt = { ...blank(), peak: 0, models: [] };
  const groups = new Map<string, ModelUsage>();
  function add(role: ModelUsage['role'], requested: string, reportedModel: string | null, meter: Meter) {
    const key = JSON.stringify([role, requested, reportedModel]);
    let row = groups.get(key);
    if (!row) {
      row = { ...blank(), role, requested, reportedModel };
      groups.set(key, row);
      receipt.models.push(row);
    }
    accumulate(row, meter);
    accumulate(receipt, meter);
  }
  return { receipt, add };
}
