import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const DEFAULT_DEEPSEEK_BASE_URL = 'https://api.deepseek.com/v1';
export const DEFAULT_WORKER_MODEL = 'deepseek-chat';
export const DEFAULT_PROTOCOL = 'openai-compatible';
export const DEFAULT_CONCURRENCY = 2;
export const DEFAULT_TIMEOUT_SEC = 240;
export const MAX_SHIFT_GROUP_MEMBERS = 32;

const ALLOWED_PROTOCOLS = new Set([
  'openai-compatible',
  'openai-responses',
  'anthropic-messages',
  'google-generative',
]);

function normalizePositiveInt(value, fallback, name) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0) {
    throw new Error(`${name} 必须为正整数，收到: ${value}`);
  }
  return n;
}

export function normalizeBaseUrl(rawUrl, fallback = null) {
  const input = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  const candidate = input || fallback;
  if (!candidate) return null;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error(`无效的端点 URL: ${candidate}`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`端点仅支持 http/https 协议: ${candidate}`);
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error(`端点 URL 不允许包含凭据、查询参数或片段: ${parsed.origin}${parsed.pathname}`);
  }
  return candidate.replace(/\/+$/, '');
}

export function parseKeyList(raw) {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : String(raw).split(/[\r\n,;]+/);
  const seen = new Set();
  const keys = [];
  for (const item of items) {
    const trimmed = String(item ?? '').trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    keys.push(trimmed);
  }
  return keys;
}

function keyFingerprint(secret) {
  return createHash('sha256').update(String(secret), 'utf8').digest('hex').slice(0, 12);
}

function normalizeAccountsFromJson(raw, defaultBaseUrl, defaultKind, env) {
  const accounts = [];
  const seenSecrets = new Set();

  if (Array.isArray(raw.accounts) && raw.accounts.length > 0) {
    for (let i = 0; i < raw.accounts.length; i++) {
      const entry = raw.accounts[i];
      if (!entry || typeof entry !== 'object') {
        throw new Error(`accounts[${i}] 必须为对象。`);
      }
      const envName = typeof entry.envName === 'string' && entry.envName.trim() ? entry.envName.trim() : null;
      const inlineKey = typeof entry.apiKey === 'string' && entry.apiKey.trim() ? entry.apiKey.trim() : null;
      const resolvedKey = inlineKey ?? (envName ? String(env[envName] ?? '').trim() || null : null);
      if (!resolvedKey && !envName) {
        throw new Error(`accounts[${i}] 缺少 apiKey 或 envName。`);
      }
      const dedupeToken = resolvedKey ? `k:${keyFingerprint(resolvedKey)}` : `e:${envName}`;
      if (seenSecrets.has(dedupeToken)) continue;
      seenSecrets.add(dedupeToken);

      const baseUrl = normalizeBaseUrl(entry.baseUrl ?? entry.endpoint, defaultBaseUrl);
      if (!baseUrl) {
        throw new Error(`accounts[${i}] 缺少 endpoint / baseUrl。`);
      }
      const kind = typeof entry.kind === 'string' && entry.kind.trim() ? entry.kind.trim() : defaultKind;
      if (!ALLOWED_PROTOCOLS.has(kind)) {
        throw new Error(`accounts[${i}] 不支持的协议: ${kind}`);
      }
      accounts.push({
        label:
          typeof entry.label === 'string' && entry.label.trim()
            ? entry.label.trim().slice(0, 80)
            : `Pool Account ${accounts.length + 1}`,
        baseUrl,
        kind,
        apiKey: resolvedKey,
        envName: inlineKey ? null : envName,
      });
    }
  } else if (raw.keys !== undefined) {
    const keys = parseKeyList(raw.keys);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const token = `k:${keyFingerprint(k)}`;
      if (seenSecrets.has(token)) continue;
      seenSecrets.add(token);
      if (!defaultBaseUrl) {
        throw new Error('配置 keys 时必须提供 endpoint 或 baseUrl。');
      }
      accounts.push({
        label: `Pool Account ${accounts.length + 1}`,
        baseUrl: defaultBaseUrl,
        kind: defaultKind,
        apiKey: k,
        envName: null,
      });
    }
  } else if (typeof raw.apiKey === 'string' && raw.apiKey.trim()) {
    if (!defaultBaseUrl) {
      throw new Error('配置 apiKey 时必须提供 endpoint 或 baseUrl。');
    }
    accounts.push({
      label: 'Pool Account 1',
      baseUrl: defaultBaseUrl,
      kind: defaultKind,
      apiKey: raw.apiKey.trim(),
      envName: null,
    });
  }

  return accounts;
}

/**
 * Load DeepSeek / OpenAI-compatible account pool config.
 * Priority:
 *   1. explicit `poolPath` (--pool <path.json>) or `env.SHIFT_POOL_CONFIG`
 *   2. environment variables:
 *      - Base URL: SHIFT_RESEARCH_BASE_URL / SHIFT_RESEARCH_ENDPOINT / SHIFT_DEEPSEEK_BASE_URL
 *      - Multi keys: SHIFT_DEEPSEEK_KEYS (comma/newline separated)
 *      - Single key: SHIFT_RESEARCH_API_KEY / SHIFT_PROJECT_RESEARCH_KEY / SHIFT_DEEPSEEK_API_KEY
 */
export async function loadPoolConfig(options = {}) {
  const env = options.env ?? process.env;
  const requireKeys = options.requireKeys ?? true;
  const poolPath = options.poolPath || env.SHIFT_POOL_CONFIG || null;

  if (poolPath) {
    const resolvedPath = path.resolve(poolPath);
    const raw = JSON.parse(await readFile(resolvedPath, 'utf8'));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error(`号池配置文件必须为 JSON 对象: ${resolvedPath}`);
    }
    const kind = String(raw.protocol ?? raw.kind ?? DEFAULT_PROTOCOL).trim();
    if (!ALLOWED_PROTOCOLS.has(kind)) {
      throw new Error(`不支持的协议 kind/protocol: ${kind}`);
    }
    const defaultBaseUrl = normalizeBaseUrl(raw.endpoint ?? raw.baseUrl, DEFAULT_DEEPSEEK_BASE_URL);
    const accounts = normalizeAccountsFromJson(raw, defaultBaseUrl, kind, env);
    if (requireKeys && accounts.length === 0) {
      throw new Error(`号池配置 ${resolvedPath} 未提供任何有效密钥 (keys 或 accounts)。`);
    }
    const workerModel = String(raw.workerModel ?? DEFAULT_WORKER_MODEL).trim() || DEFAULT_WORKER_MODEL;
    const plannerSmallModel =
      String(raw.plannerSmallModel ?? workerModel).trim() || workerModel;
    const rawStrong =
      typeof raw.plannerStrongModel === 'string' ? raw.plannerStrongModel.trim() : '';
    const plannerStrongModel = rawStrong && rawStrong !== workerModel ? rawStrong : null;
    const plannerStrongBaseUrl = normalizeBaseUrl(
      raw.plannerStrongEndpoint ?? raw.plannerStrongBaseUrl,
      defaultBaseUrl,
    );
    const concurrency = normalizePositiveInt(raw.concurrency, DEFAULT_CONCURRENCY, 'concurrency');
    const timeoutSec = normalizePositiveInt(raw.timeoutSec, DEFAULT_TIMEOUT_SEC, 'timeoutSec');

    return {
      source: 'file',
      sourceLabel: path.basename(resolvedPath),
      label: String(raw.label ?? 'DeepSeek Pool').trim() || 'DeepSeek Pool',
      kind,
      baseUrl: defaultBaseUrl,
      plannerStrongBaseUrl,
      accounts,
      workerModel,
      plannerSmallModel,
      plannerStrongModel,
      concurrency,
      timeoutSec,
      isMock: false,
    };
  }

  const kind = String(env.SHIFT_EVAL_PROTOCOL ?? DEFAULT_PROTOCOL).trim();
  if (!ALLOWED_PROTOCOLS.has(kind)) {
    throw new Error(`不支持的协议 SHIFT_EVAL_PROTOCOL: ${kind}`);
  }

  const multiKeys = parseKeyList(env.SHIFT_DEEPSEEK_KEYS);
  const singleKeyEnvName =
    env.SHIFT_RESEARCH_API_KEY
      ? 'SHIFT_RESEARCH_API_KEY'
      : env.SHIFT_PROJECT_RESEARCH_KEY
        ? 'SHIFT_PROJECT_RESEARCH_KEY'
        : env.SHIFT_DEEPSEEK_API_KEY
          ? 'SHIFT_DEEPSEEK_API_KEY'
          : null;
  const singleKey = singleKeyEnvName ? String(env[singleKeyEnvName]).trim() : '';

  const envBaseUrl =
    env.SHIFT_RESEARCH_BASE_URL ||
    env.SHIFT_RESEARCH_ENDPOINT ||
    env.SHIFT_DEEPSEEK_BASE_URL ||
    '';

  const hasAnyKey = multiKeys.length > 0 || Boolean(singleKey);
  const baseUrl = normalizeBaseUrl(
    envBaseUrl,
    hasAnyKey || !requireKeys ? DEFAULT_DEEPSEEK_BASE_URL : null,
  );

  const accounts = [];
  if (multiKeys.length > 0) {
    for (let i = 0; i < multiKeys.length; i++) {
      accounts.push({
        label: `DeepSeek Env Account ${i + 1}`,
        baseUrl,
        kind,
        apiKey: multiKeys[i],
        envName: null,
      });
    }
  } else if (singleKey) {
    accounts.push({
      label: `DeepSeek Env (${singleKeyEnvName})`,
      baseUrl,
      kind,
      apiKey: singleKey,
      envName: null,
    });
  }

  if (requireKeys && accounts.length === 0) {
    throw new Error(
      '未检测到 DeepSeek 号池配置。请传入 --pool <path.json>，设置 SHIFT_POOL_CONFIG，或设置 SHIFT_DEEPSEEK_KEYS / SHIFT_RESEARCH_API_KEY / SHIFT_PROJECT_RESEARCH_KEY / SHIFT_DEEPSEEK_API_KEY。',
    );
  }

  const workerModel =
    String(env.SHIFT_EVAL_WORKER_MODEL ?? env.SHIFT_DEEPSEEK_MODEL ?? DEFAULT_WORKER_MODEL).trim() ||
    DEFAULT_WORKER_MODEL;
  const plannerSmallModel =
    String(env.SHIFT_EVAL_PLANNER_SMALL_MODEL ?? workerModel).trim() || workerModel;
  const rawStrong = String(env.SHIFT_EVAL_PLANNER_STRONG_MODEL ?? '').trim();
  const plannerStrongModel = rawStrong && rawStrong !== workerModel ? rawStrong : null;
  const concurrency = normalizePositiveInt(
    env.SHIFT_EVAL_CONCURRENCY,
    DEFAULT_CONCURRENCY,
    'SHIFT_EVAL_CONCURRENCY',
  );
  const timeoutSec = normalizePositiveInt(
    env.SHIFT_EVAL_TIMEOUT_SEC,
    DEFAULT_TIMEOUT_SEC,
    'SHIFT_EVAL_TIMEOUT_SEC',
  );

  return {
    source: 'env',
    sourceLabel: multiKeys.length > 0 ? 'env:SHIFT_DEEPSEEK_KEYS' : singleKeyEnvName ? `env:${singleKeyEnvName}` : 'env:defaults',
    label: 'DeepSeek Pool',
    kind,
    baseUrl,
    plannerStrongBaseUrl: baseUrl,
    accounts,
    workerModel,
    plannerSmallModel,
    plannerStrongModel,
    concurrency,
    timeoutSec,
    isMock: false,
  };
}

export function createMockPoolConfig(baseUrl, options = {}) {
  const normalizedBaseUrl = normalizeBaseUrl(baseUrl, 'http://127.0.0.1:0/v1');
  const workerModel = options.workerModel ?? 'mock-deepseek-chat';
  const plannerSmallModel = options.plannerSmallModel ?? workerModel;
  const plannerStrongModel =
    options.plannerStrongModel === undefined ? 'mock-deepseek-reasoner' : options.plannerStrongModel;
  const accountCount = normalizePositiveInt(options.accountCount, 2, 'accountCount');
  const accounts = [];
  for (let i = 0; i < accountCount; i++) {
    accounts.push({
      label: `Mock Pool Key ${i + 1}`,
      baseUrl: normalizedBaseUrl,
      kind: 'openai-compatible',
      apiKey: `mock-pool-key-${i + 1}`,
      envName: null,
    });
  }
  return {
    source: 'mock',
    sourceLabel: 'mock-local-sse',
    label: 'Mock DeepSeek Pool',
    kind: 'openai-compatible',
    baseUrl: normalizedBaseUrl,
    plannerStrongBaseUrl: normalizedBaseUrl,
    accounts,
    workerModel,
    plannerSmallModel,
    plannerStrongModel:
      plannerStrongModel && plannerStrongModel !== workerModel ? plannerStrongModel : null,
    concurrency: normalizePositiveInt(options.concurrency, DEFAULT_CONCURRENCY, 'concurrency'),
    timeoutSec: normalizePositiveInt(options.timeoutSec, 60, 'timeoutSec'),
    isMock: true,
  };
}

/**
 * Produce a strictly secret-free summary safe for protocol.json, receipts, logs, and reports.
 */
export function sanitizePoolForDisk(poolConfig) {
  let endpointHost = null;
  if (poolConfig.baseUrl) {
    try {
      const u = new URL(poolConfig.baseUrl);
      endpointHost = `${u.protocol}//${u.host}${u.pathname}`;
    } catch {
      endpointHost = null;
    }
  }
  const accountCount = Array.isArray(poolConfig.accounts) ? poolConfig.accounts.length : 0;
  return {
    source: poolConfig.source,
    sourceLabel: poolConfig.sourceLabel,
    label: poolConfig.label,
    kind: poolConfig.kind,
    endpoint: endpointHost,
    accountCount,
    accountLabels: (poolConfig.accounts ?? []).map((a, idx) => a.label || `Account ${idx + 1}`),
    routingMode: accountCount >= 2 ? 'routing-group' : accountCount === 1 ? 'single-connection' : 'unconfigured',
    workerModel: poolConfig.workerModel,
    plannerSmallModel: poolConfig.plannerSmallModel,
    plannerStrongModel: poolConfig.plannerStrongModel ?? null,
    concurrency: poolConfig.concurrency,
    timeoutSec: poolConfig.timeoutSec,
    isMock: Boolean(poolConfig.isMock),
  };
}

/**
 * Scrub any configured API key from arbitrary log or error strings.
 */
export function redactSecrets(text, poolConfig) {
  if (typeof text !== 'string' || !text) return text;
  let clean = text;
  for (const account of poolConfig?.accounts ?? []) {
    if (account?.apiKey && account.apiKey.length >= 4) {
      clean = clean.split(account.apiKey).join('[REDACTED_KEY]');
    }
  }
  return clean;
}

function rotateSlice(items, offset, maxLen) {
  if (items.length <= 1) return [...items];
  const start = ((offset % items.length) + items.length) % items.length;
  const rotated = [...items.slice(start), ...items.slice(0, start)];
  return rotated.slice(0, maxLen);
}

async function registerConnectionSet(client, accounts, { model, groupLabel, baseUrlOverride = null }) {
  if (!accounts.length) {
    throw new Error('号池中没有可用账号，无法向 Shift 注册连接。');
  }
  const createdIds = [];
  for (let i = 0; i < accounts.length; i++) {
    const acc = accounts[i];
    const payload = {
      kind: acc.kind || DEFAULT_PROTOCOL,
      label: `${acc.label} (${model})`.slice(0, 100),
      baseUrl: baseUrlOverride ?? acc.baseUrl,
      model,
    };
    if (acc.apiKey) {
      payload.apiKey = acc.apiKey;
    } else if (acc.envName) {
      payload.envName = acc.envName;
    }
    const conn = await client.postJson('/api/connections', payload);
    createdIds.push(conn.id);
  }

  if (createdIds.length === 1) {
    return {
      selection: { connectionId: createdIds[0], model },
      connectionIds: createdIds,
      groupId: null,
      routingMode: 'single-connection',
    };
  }

  const group = await client.postJson('/api/connection-groups', {
    label: groupLabel.slice(0, 100),
    model,
    connectionIds: createdIds,
  });
  return {
    selection: { connectionId: group.id, model },
    connectionIds: createdIds,
    groupId: group.id,
    routingMode: 'routing-group',
  };
}

/**
 * Register the configured pool accounts with a running Shift instance.
 * - 1 account -> single openai-compatible connection
 * - >=2 accounts -> individual connections + Shift account routing group (HTTP 429 pre-generation failover)
 * - Optional distinct plannerStrongModel -> dedicated connection / routing group for Arm D_free_strong
 */
export async function registerPoolWithShift(client, poolConfig, options = {}) {
  const startOffset = options.startOffset ?? 0;
  const ordered = rotateSlice(poolConfig.accounts, startOffset, MAX_SHIFT_GROUP_MEMBERS);

  const workerReg = await registerConnectionSet(client, ordered, {
    model: poolConfig.workerModel,
    groupLabel: `${poolConfig.label} · ${poolConfig.workerModel}`,
  });

  let plannerSmallReg;
  if (poolConfig.plannerSmallModel === poolConfig.workerModel) {
    plannerSmallReg = workerReg;
  } else {
    plannerSmallReg = await registerConnectionSet(client, ordered, {
      model: poolConfig.plannerSmallModel,
      groupLabel: `${poolConfig.label} · SmallPlanner (${poolConfig.plannerSmallModel})`,
    });
  }

  let plannerStrongReg = null;
  if (poolConfig.plannerStrongModel && poolConfig.plannerStrongModel !== poolConfig.workerModel) {
    plannerStrongReg = await registerConnectionSet(client, ordered, {
      model: poolConfig.plannerStrongModel,
      groupLabel: `${poolConfig.label} · StrongPlanner (${poolConfig.plannerStrongModel})`,
      baseUrlOverride: poolConfig.plannerStrongBaseUrl ?? null,
    });
  }

  return {
    routingMode: workerReg.routingMode,
    accountCount: ordered.length,
    worker: workerReg,
    plannerSmall: plannerSmallReg,
    plannerStrong: plannerStrongReg,
  };
}

/**
 * Optional preflight check for live endpoints to fail fast on bad credentials (401/403).
 * Tolerates 404/405/501 when a compatible gateway does not expose /models.
 */
export async function probePoolEndpoint(poolConfig, { timeoutMs = 15000 } = {}) {
  const first = poolConfig.accounts?.[0];
  if (!first) return { ok: false, status: 0, models: null, note: 'No accounts configured' };
  const url = `${first.baseUrl}/models`;
  const headers = { Accept: 'application/json' };
  if (first.apiKey) {
    if (first.kind === 'anthropic-messages') {
      headers['x-api-key'] = first.apiKey;
      headers['anthropic-version'] = '2023-06-01';
    } else if (first.kind === 'google-generative') {
      headers['x-goog-api-key'] = first.apiKey;
    } else {
      headers.Authorization = `Bearer ${first.apiKey}`;
    }
  }
  const res = await fetch(url, {
    method: 'GET',
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status === 401 || res.status === 403) {
    throw new Error(`号池端点鉴权失败 (HTTP ${res.status})，请检查 API Key。`);
  }
  if ([404, 405, 501].includes(res.status)) {
    return { ok: true, status: res.status, models: null, note: 'Endpoint does not publish /models' };
  }
  if (!res.ok) {
    return { ok: false, status: res.status, models: null, note: `HTTP ${res.status}` };
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    return { ok: true, status: res.status, models: null, note: 'Non-JSON /models response' };
  }
  const ids = Array.isArray(data?.data) ? data.data.map((m) => m.id).filter(Boolean) : null;
  return { ok: true, status: res.status, models: ids, note: 'ok' };
}
