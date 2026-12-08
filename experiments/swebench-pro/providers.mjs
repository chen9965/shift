import { randomUUID } from 'node:crypto';

export const PROVIDER_PRESETS = Object.freeze({
  deepseek: {
    id: 'deepseek',
    label: 'DeepSeek Official API',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-flash',
    envKey: 'DEEPSEEK_API_KEY',
    supportsReasoningEffort: true,
    supportsCachePreference: false,
    sendOpencodeSession: false,
    // Official DeepSeek-V4.1-Flash-1017 rates (USD per 1M tokens)
    pricing: {
      offPeak: { input: 0.15, output: 0.60, cacheHit: 0.003 },
      peak: { input: 0.30, output: 1.20, cacheHit: 0.006 },
      rmbPerUsd: 7.2,
    },
  },
  'opencode-go': {
    id: 'opencode-go',
    label: 'OpenCode Go (DeepSeek V4.1 Flash)',
    baseUrl: 'https://opencode.ai/zen/go/v1',
    model: 'deepseek-v4.1-flash',
    envKey: 'OPENCODE_API_KEY',
    supportsReasoningEffort: true,
    supportsCachePreference: false,
    sendOpencodeSession: true,
    // OpenCode Go meters DeepSeek V4.1 Flash at official list rates against monthly allowance
    pricing: {
      offPeak: { input: 0.15, output: 0.60, cacheHit: 0.003 },
      peak: { input: 0.30, output: 1.20, cacheHit: 0.006 },
      rmbPerUsd: 7.2,
    },
  },
  deploy: {
    id: 'deploy',
    label: 'Deploy (DeepSeek-V4.1-Flash-1017)',
    baseUrl: 'https://api-cdn.deploy.com/api/v1',
    model: 'deepseek-ai/deepseek-v4.1-flash-1017',
    envKey: 'DEPLOY_API_KEY',
    supportsReasoningEffort: true,
    supportsCachePreference: true,
    sendOpencodeSession: false,
    pricing: {
      offPeak: { input: 0.10, output: 0.35, cacheHit: 0.003 },
      peak: { input: 0.10, output: 0.35, cacheHit: 0.003 },
      rmbPerUsd: 7.2,
    },
  },
  coarena: {
    id: 'coarena',
    label: 'Coarena Free API (DeepSeek-V4.1-Flash-1017)',
    baseUrl: 'https://coarena.ai/api/v1',
    model: 'deepseek-v4-1-flash-1017',
    envKey: 'COARENA_API_KEY',
    supportsReasoningEffort: true,
    supportsCachePreference: false,
    sendOpencodeSession: false,
    pricing: {
      offPeak: { input: 0, output: 0, cacheHit: 0 },
      peak: { input: 0, output: 0, cacheHit: 0 },
      rmbPerUsd: 7.2,
    },
  },
  sandbase: {
    id: 'sandbase',
    label: 'SandBase Free API (DeepSeek-V4.1-Flash)',
    baseUrl: 'https://api.sandbase.ai/v1',
    model: 'deepseek/deepseek-v4.1-flash:free',
    envKey: 'SANDBASE_API_KEY',
    supportsReasoningEffort: true,
    supportsCachePreference: false,
    sendOpencodeSession: false,
    pricing: {
      offPeak: { input: 0, output: 0, cacheHit: 0 },
      peak: { input: 0, output: 0, cacheHit: 0 },
      rmbPerUsd: 7.2,
    },
  },
});

/**
 * Official DeepSeek peak hours: Monday–Friday 01:00–04:00 UTC and 06:00–10:00 UTC
 * (Beijing time 09:00–12:00 and 14:00–18:00). Weekends are always off-peak.
 */
export function isDeepSeekPeakHour(now = new Date()) {
  const day = now.getUTCDay(); // 0 = Sun, 6 = Sat
  if (day === 0 || day === 6) return false;
  const hour = now.getUTCHours();
  return (hour >= 1 && hour < 4) || (hour >= 6 && hour < 10);
}

export function detectProviderFromEnv(env = process.env) {
  const order = ['deepseek', 'opencode-go', 'deploy', 'coarena', 'sandbase'];
  for (const id of order) {
    const preset = PROVIDER_PRESETS[id];
    if (env[preset.envKey] && String(env[preset.envKey]).trim()) {
      return id;
    }
  }
  return null;
}

export function resolveProviderConfig(options = {}, env = process.env) {
  const requestedId = options.provider || detectProviderFromEnv(env) || 'deepseek';
  const preset = PROVIDER_PRESETS[requestedId] || {
    id: requestedId,
    label: requestedId,
    baseUrl: '',
    model: 'deepseek-flash',
    envKey: options.apiKeyEnv || 'OPENAI_API_KEY',
    supportsReasoningEffort: true,
    supportsCachePreference: false,
    sendOpencodeSession: false,
    pricing: PROVIDER_PRESETS.deepseek.pricing,
  };

  const baseUrl = String(options.baseUrl || env.SBP_BASE_URL || preset.baseUrl || '').replace(/\/+$/, '');
  const model = String(options.model || env.SBP_MODEL || preset.model || '').trim();
  const envKey = options.apiKeyEnv || preset.envKey;
  const apiKey = String(options.apiKey || env[envKey] || env.SBP_API_KEY || '').trim();

  if (!baseUrl) {
    throw new Error(`Provider "${requestedId}" missing baseUrl (pass --base-url or set SBP_BASE_URL)`);
  }
  if (!model) {
    throw new Error(`Provider "${requestedId}" missing model (pass --model or set SBP_MODEL)`);
  }

  return {
    ...preset,
    baseUrl,
    model,
    envKey,
    apiKey,
    sendOpencodeSession: preset.sendOpencodeSession || baseUrl.includes('opencode.ai'),
    supportsCachePreference: preset.supportsCachePreference || baseUrl.includes('deploy.com'),
  };
}

export function extractUsage(rawUsage = {}) {
  const promptTokens = Number(rawUsage?.prompt_tokens ?? 0) || 0;
  const completionTokens = Number(rawUsage?.completion_tokens ?? 0) || 0;
  const cachedTokens = Number(
    rawUsage?.prompt_tokens_details?.cached_tokens ??
      rawUsage?.prompt_cache_hit_tokens ??
      rawUsage?.opencode?.tokens?.cache_read ??
      0,
  ) || 0;
  const reasoningTokens = Number(
    rawUsage?.completion_tokens_details?.reasoning_tokens ??
      rawUsage?.opencode?.tokens?.reasoning ??
      0,
  ) || 0;
  const uncachedInputTokens = Math.max(0, promptTokens - cachedTokens);
  const opencodeListCostUsd = Number(rawUsage?.opencode?.list_cost ?? 0) || 0;
  const opencodeAllowanceUsd = Number(rawUsage?.opencode?.allowance ?? 0) || 0;
  return {
    promptTokens,
    cachedTokens,
    uncachedInputTokens,
    completionTokens,
    reasoningTokens,
    totalTokens: Number(rawUsage?.total_tokens ?? promptTokens + completionTokens) || (promptTokens + completionTokens),
    opencodeListCostUsd,
    opencodeAllowanceUsd,
  };
}

export function estimateCallCostUsd(usage, pricing, now = new Date()) {
  if (!pricing) return 0;
  const rates = isDeepSeekPeakHour(now) ? pricing.peak : pricing.offPeak;
  const inputUsd = (usage.uncachedInputTokens / 1_000_000) * rates.input;
  const cacheUsd = (usage.cachedTokens / 1_000_000) * rates.cacheHit;
  const outputUsd = (usage.completionTokens / 1_000_000) * rates.output;
  return inputUsd + cacheUsd + outputUsd;
}

export function createLedger(pricing = PROVIDER_PRESETS.deepseek.pricing) {
  return {
    calls: 0,
    retries: 0,
    promptTokens: 0,
    cachedTokens: 0,
    uncachedInputTokens: 0,
    completionTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    estimatedUsd: 0,
    estimatedRmb: 0,
    opencodeListCostUsd: 0,
    opencodeAllowanceUsd: 0,
    totalLatencyMs: 0,
    pricing,
  };
}

export function recordLedgerCall(ledger, usage, latencyMs, now = new Date()) {
  const usd = estimateCallCostUsd(usage, ledger.pricing, now);
  ledger.calls += 1;
  ledger.promptTokens += usage.promptTokens;
  ledger.cachedTokens += usage.cachedTokens;
  ledger.uncachedInputTokens += usage.uncachedInputTokens;
  ledger.completionTokens += usage.completionTokens;
  ledger.reasoningTokens += usage.reasoningTokens;
  ledger.totalTokens += usage.totalTokens;
  ledger.estimatedUsd += usd;
  ledger.estimatedRmb = ledger.estimatedUsd * (ledger.pricing?.rmbPerUsd ?? 7.2);
  ledger.opencodeListCostUsd += usage.opencodeListCostUsd || 0;
  ledger.opencodeAllowanceUsd += usage.opencodeAllowanceUsd || 0;
  ledger.totalLatencyMs += latencyMs;
  return usd;
}

export function summarizeLedger(ledger) {
  const cacheHitRate = ledger.promptTokens > 0
    ? Number((ledger.cachedTokens / ledger.promptTokens).toFixed(4))
    : 0;
  return {
    calls: ledger.calls,
    retries: ledger.retries,
    promptTokens: ledger.promptTokens,
    cachedTokens: ledger.cachedTokens,
    uncachedInputTokens: ledger.uncachedInputTokens,
    completionTokens: ledger.completionTokens,
    reasoningTokens: ledger.reasoningTokens,
    totalTokens: ledger.totalTokens,
    cacheHitRate,
    estimatedUsd: Number(ledger.estimatedUsd.toFixed(6)),
    estimatedRmb: Number(ledger.estimatedRmb.toFixed(4)),
    opencodeListCostUsd: Number((ledger.opencodeListCostUsd || 0).toFixed(6)),
    opencodeAllowanceUsd: Number((ledger.opencodeAllowanceUsd || 0).toFixed(6)),
    totalLatencyMs: Math.round(ledger.totalLatencyMs),
  };
}

export function mergeLedgers(ledgers, pricing = PROVIDER_PRESETS.deepseek.pricing) {
  const out = createLedger(pricing);
  for (const item of ledgers) {
    if (!item) continue;
    out.calls += item.calls || 0;
    out.retries += item.retries || 0;
    out.promptTokens += item.promptTokens || 0;
    out.cachedTokens += item.cachedTokens || 0;
    out.uncachedInputTokens += item.uncachedInputTokens || 0;
    out.completionTokens += item.completionTokens || 0;
    out.reasoningTokens += item.reasoningTokens || 0;
    out.totalTokens += item.totalTokens || 0;
    out.estimatedUsd += item.estimatedUsd || 0;
    out.opencodeListCostUsd += item.opencodeListCostUsd || 0;
    out.opencodeAllowanceUsd += item.opencodeAllowanceUsd || 0;
    out.totalLatencyMs += item.totalLatencyMs || 0;
  }
  out.estimatedRmb = out.estimatedUsd * (pricing?.rmbPerUsd ?? 7.2);
  return out;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(status) {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

/**
 * Normalize an assistant message from Chat Completions so DeepSeek V4.1 Flash's
 * strict tool-calling thinking contract is always honored:
 *   - Preserve `reasoning_content` verbatim whenever present (required by DeepSeek API
 *     on all subsequent requests that include `tools`, else HTTP 400).
 *   - Preserve `tool_calls` verbatim when present.
 */
export function buildAssistantHistoryMessage(rawMessage = {}) {
  const msg = {
    role: 'assistant',
    content: rawMessage.content ?? '',
  };
  if (rawMessage.reasoning_content !== undefined && rawMessage.reasoning_content !== null) {
    msg.reasoning_content = rawMessage.reasoning_content;
  }
  if (Array.isArray(rawMessage.tool_calls) && rawMessage.tool_calls.length > 0) {
    msg.tool_calls = rawMessage.tool_calls.map((tc) => ({
      id: tc.id,
      type: tc.type || 'function',
      function: {
        name: tc.function?.name || '',
        arguments: typeof tc.function?.arguments === 'string'
          ? tc.function.arguments
          : JSON.stringify(tc.function?.arguments ?? {}),
      },
    }));
  }
  return msg;
}

function parseSseStreamPayload(sseText, fallbackModel) {
  let id = null;
  let model = fallbackModel;
  let finishReason = null;
  let content = '';
  let reasoningContent = '';
  let sawReasoning = false;
  let usage = null;
  const toolCallMap = new Map();

  const lines = String(sseText || '').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') continue;
    let chunk;
    try {
      chunk = JSON.parse(data);
    } catch {
      continue;
    }
    if (chunk.id) id = chunk.id;
    if (chunk.model) model = chunk.model;
    if (chunk.usage) usage = chunk.usage;
    const choice = chunk.choices?.[0];
    if (!choice) continue;
    if (choice.finish_reason) finishReason = choice.finish_reason;
    const delta = choice.delta || {};
    if (typeof delta.content === 'string') content += delta.content;
    if (typeof delta.reasoning_content === 'string') {
      sawReasoning = true;
      reasoningContent += delta.reasoning_content;
    }
    if (Array.isArray(delta.tool_calls)) {
      for (const tcDelta of delta.tool_calls) {
        const idx = tcDelta.index ?? 0;
        let entry = toolCallMap.get(idx);
        if (!entry) {
          entry = {
            id: tcDelta.id || `call_${idx}`,
            type: tcDelta.type || 'function',
            function: { name: '', arguments: '' },
          };
          toolCallMap.set(idx, entry);
        }
        if (tcDelta.id) entry.id = tcDelta.id;
        if (tcDelta.type) entry.type = tcDelta.type;
        if (tcDelta.function?.name) entry.function.name += tcDelta.function.name;
        if (tcDelta.function?.arguments) entry.function.arguments += tcDelta.function.arguments;
      }
    }
  }

  const toolCalls = [...toolCallMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, v]) => v);

  return {
    id,
    model,
    finishReason,
    usage: usage || {},
    rawMessage: {
      role: 'assistant',
      content,
      ...(sawReasoning ? { reasoning_content: reasoningContent } : {}),
      ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
    },
  };
}

export class DeepSeekClient {
  constructor(providerConfig, opts = {}) {
    this.config = providerConfig;
    this.timeoutMs = opts.timeoutMs ?? 480_000;
    this.maxRetries = opts.maxRetries ?? 5;
    this.useStreaming = opts.useStreaming ?? true;
    this.fetchImpl = opts.fetchImpl ?? globalThis.fetch;
    this.stripReasoningEffort = false;
    this.stripCachePreference = false;
    this.stripStreamOptions = false;
  }

  async chat({
    messages,
    tools = undefined,
    reasoningEffort = 'high',
    maxTokens = 18432,
    sessionId = null,
    ledger = null,
    cachePreference = 8,
  }) {
    if (!this.config.apiKey) {
      throw new Error(`Missing API key for provider "${this.config.id}" (expected env ${this.config.envKey})`);
    }

    const endpoint = `${this.config.baseUrl}/chat/completions`;
    const activeSessionId = sessionId || randomUUID();

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const body = {
        model: this.config.model,
        messages,
        max_tokens: maxTokens,
        top_p: 0.95,
      };
      if (this.useStreaming) {
        body.stream = true;
        if (!this.stripStreamOptions) {
          body.stream_options = { include_usage: true };
        }
      }
      if (Array.isArray(tools) && tools.length > 0) {
        body.tools = tools;
        // DeepSeek official API rejects tool_choice: "required"; stick to "auto"
        body.tool_choice = 'auto';
      }
      if (reasoningEffort && this.config.supportsReasoningEffort && !this.stripReasoningEffort) {
        body.reasoning_effort = reasoningEffort;
      }
      if (this.config.supportsCachePreference && !this.stripCachePreference && cachePreference) {
        body.cache_preference = cachePreference;
      }

      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.config.apiKey}`,
      };
      if (this.config.sendOpencodeSession) {
        headers['x-opencode-session'] = activeSessionId;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      const startedAt = Date.now();

      try {
        const res = await this.fetchImpl(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        const text = await res.text();
        const latencyMs = Date.now() - startedAt;

        if (!res.ok) {
          // Graceful single-shot fallback if an upstream rejects optional params
          if (res.status === 400 && /reasoning_effort/i.test(text) && !this.stripReasoningEffort) {
            this.stripReasoningEffort = true;
            continue;
          }
          if (res.status === 400 && /cache_preference/i.test(text) && !this.stripCachePreference) {
            this.stripCachePreference = true;
            continue;
          }
          if (res.status === 400 && /stream_options/i.test(text) && !this.stripStreamOptions) {
            this.stripStreamOptions = true;
            continue;
          }
          if (isRetryableStatus(res.status) && attempt < this.maxRetries) {
            if (ledger) ledger.retries += 1;
            const retryAfterSec = Number(res.headers?.get?.('retry-after') || 0);
            const backoffMs = retryAfterSec > 0
              ? Math.min(retryAfterSec * 1000, 60_000)
              : Math.min(2000 * (2 ** attempt) + Math.floor(Math.random() * 800), 45_000);
            await sleep(backoffMs);
            continue;
          }
          throw new Error(`HTTP ${res.status} from ${this.config.id} (${endpoint}): ${text.slice(0, 600)}`);
        }

        const contentType = String(res.headers?.get?.('content-type') || '');
        const isSse = contentType.includes('text/event-stream') || text.trimStart().startsWith('data:');

        let id = null;
        let model = this.config.model;
        let finishReason = null;
        let rawMessage = null;
        let rawUsage = {};

        if (isSse) {
          const parsed = parseSseStreamPayload(text, this.config.model);
          id = parsed.id;
          model = parsed.model;
          finishReason = parsed.finishReason;
          rawMessage = parsed.rawMessage;
          rawUsage = parsed.usage;
          const emptyStream =
            !rawMessage.content &&
            !rawMessage.reasoning_content &&
            !(rawMessage.tool_calls && rawMessage.tool_calls.length > 0) &&
            !rawUsage?.prompt_tokens &&
            !rawUsage?.completion_tokens;
          if (emptyStream && attempt < this.maxRetries) {
            if (ledger) ledger.retries += 1;
            const backoffMs = Math.min(2000 * (2 ** attempt) + Math.floor(Math.random() * 800), 30_000);
            await sleep(backoffMs);
            continue;
          }
        } else {
          let payload;
          try {
            payload = JSON.parse(text);
          } catch {
            throw new Error(`Invalid JSON from ${this.config.id}: ${text.slice(0, 400)}`);
          }
          const choice = payload?.choices?.[0];
          if (!choice?.message) {
            throw new Error(`Empty choices from ${this.config.id}: ${text.slice(0, 400)}`);
          }
          id = payload.id || null;
          model = payload.model || this.config.model;
          finishReason = choice.finish_reason || null;
          rawMessage = choice.message;
          rawUsage = payload.usage || {};
        }

        const usage = extractUsage(rawUsage);
        const callUsd = ledger ? recordLedgerCall(ledger, usage, latencyMs) : 0;

        return {
          id,
          model,
          finishReason,
          message: buildAssistantHistoryMessage(rawMessage),
          usage,
          latencyMs,
          callUsd,
        };
      } catch (err) {
        const isAbort = err?.name === 'AbortError';
        const errText = `${err?.name || ''} ${err?.message || ''} ${err?.cause?.code || ''} ${err?.cause?.message || ''}`;
        const isNetwork = isAbort || /terminated|aborted|fetch failed|ECONNRESET|ETIMEDOUT|EPIPE|UND_ERR|socket|EAI_AGAIN|other side closed|premature/i.test(errText);
        if (isNetwork && attempt < this.maxRetries) {
          if (ledger) ledger.retries += 1;
          const backoffMs = Math.min(2000 * (2 ** attempt) + Math.floor(Math.random() * 800), 45_000);
          await sleep(backoffMs);
          continue;
        }
        throw err;
      } finally {
        clearTimeout(timer);
      }
    }

    throw new Error(`Exhausted retries calling ${this.config.id}`);
  }

  async probe() {
    const ledger = createLedger(this.config.pricing);
    const sessionId = `shift-probe-${randomUUID().slice(0, 8)}`;
    const tools = [
      {
        type: 'function',
        function: {
          name: 'echo_check',
          description: 'Echo a short string to verify tool calling.',
          parameters: {
            type: 'object',
            properties: {
              value: { type: 'string' },
            },
            required: ['value'],
          },
        },
      },
    ];

    const messages = [
      { role: 'system', content: 'You are a concise probe assistant. Call echo_check with value "ok", then reply "PROBE_OK".' },
      { role: 'user', content: 'Run the echo_check tool with value="ok".' },
    ];

    const turn1 = await this.chat({
      messages,
      tools,
      reasoningEffort: 'high',
      maxTokens: 1024,
      sessionId,
      ledger,
    });
    messages.push(turn1.message);

    let turn2 = null;
    if (turn1.message.tool_calls?.length) {
      for (const tc of turn1.message.tool_calls) {
        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: JSON.stringify({ echoed: 'ok' }),
        });
      }
      turn2 = await this.chat({
        messages,
        tools,
        reasoningEffort: 'high',
        maxTokens: 512,
        sessionId,
        ledger,
      });
    }

    return {
      ok: true,
      provider: this.config.id,
      baseUrl: this.config.baseUrl,
      requestedModel: this.config.model,
      reportedModel: turn2?.model || turn1.model,
      toolCallSupported: Boolean(turn1.message.tool_calls?.length),
      reasoningReturned: Boolean(turn1.message.reasoning_content),
      reasoningRoundtripOk: Boolean(turn2),
      finalReply: (turn2?.message?.content || turn1.message.content || '').trim().slice(0, 200),
      turn1Usage: turn1.usage,
      turn2Usage: turn2?.usage || null,
      ledger: summarizeLedger(ledger),
    };
  }
}
