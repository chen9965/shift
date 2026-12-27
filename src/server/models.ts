import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { Connections, isNonChatModel, executable, runnerEnv, type Profile, type Runner, type CatalogModel as Model } from './connections.js';
import { publicProfile } from './provider-directory.js';
import { ApiError, fail, modelId } from './protocol.js';
import { clientInfo, Lines, Rpc, type Wire } from './runner-transport.js';
import { httpFailure, endpointHeaders, sameOriginFetch } from './provider-endpoints.js';

interface Catalog {
  connectionId: string;
  models: Model[];
  defaultModel: string | null;
  allowCustomModel: boolean;
  source: string;
  detail?: string;
}

function rows(value: unknown): Wire[] {
  if (!Array.isArray(value)) fail(502, 'invalid_catalog', '连接返回的模型目录格式有误。');
  return value.filter((v) => v && typeof v === 'object');
}
function distinct(items: Model[]) {
  const models = new Map<string, Model>();
  for (const { id, label, ...metadata } of items) {
    const parsed = modelId.safeParse(id);
    if (!parsed.success || models.has(parsed.data)) continue;
    const name = typeof label === 'string' ? label.trim() : '';
    models.set(parsed.data, { id: parsed.data, label: name || parsed.data, ...metadata });
  }
  return [...models.values()];
}
async function codex(io: Lines) {
  const rpc = new Rpc(io, false);
  await rpc.call('initialize', { clientInfo, capabilities: {} });
  rpc.note('initialized');
  const { config } = await rpc.call('config/read', { includeLayers: false });
  const models: Model[] = [];
  const seen = new Set<string>();
  let recommended: string | null = null;
  let cursor: string | null = null;
  do {
    const page = await rpc.call('model/list', {
      limit: 100,
      cursor,
      includeHidden: false,
      ...(config?.model_provider ? { modelProvider: config.model_provider } : {}),
    });
    for (const m of rows(page.data)) {
      if (m.hidden) continue;
      const id = m.model || m.id;
      models.push({ id, label: m.displayName });
      if (m.isDefault) recommended = id;
    }
    cursor = page.nextCursor || null;
    if (cursor && seen.has(cursor)) fail(502, 'invalid_catalog', 'Codex 重复返回了同一页模型。');
    if (cursor) seen.add(cursor);
  } while (cursor);
  return { models, defaultModel: config?.model || recommended, source: 'Codex app-server' };
}
async function claude(io: Lines) {
  const requestId = randomUUID();
  const metadata = new Promise<Wire>((resolve, reject) => {
    io.onMessage = (m) => {
      if (m.type !== 'control_response' || m.response?.request_id !== requestId) return;
      if (m.response.subtype === 'success') resolve(m.response.response);
      else reject(new ApiError(502, 'model_catalog', 'Claude Code 无法读取此账户的模型目录。'));
    };
    io.send({
      type: 'control_request',
      request_id: requestId,
      request: { subtype: 'initialize', hooks: {} },
    });
  });
  const data = await Promise.race([metadata, io.ended]);
  const options = rows(data?.models);
  const models = options
    .filter((m) => m.resolvedModel || m.value !== 'default')
    .map((m) => ({
      id: m.resolvedModel || m.value,
      label: m.resolvedModel || m.displayName || m.value,
    }));
  return {
    models,
    defaultModel: options.find((m) => m.value === 'default')?.resolvedModel || null,
    source: 'Claude Code',
  };
}

export class ModelCatalogs {
  private readonly shutdown = new AbortController();
  private readonly pending = new Map<string, Promise<Catalog>>();
  constructor(
    private connections: Connections,
    private cwd: string,
  ) {}
  get(id: string) {
    const p = this.connections.get(id);
    const current = this.pending.get(id);
    if (current) return current;
    const work = this.read(p).then((result) => {
      if (this.pending.get(id) !== work) fail(409, 'connection_changed', '连接配置已改变，请重新读取目录。');
      this.connections.recordCatalog(id, ['连接配置', '账户组配置', 'Models.dev'].includes(result.source) ? 'manual' : 'discovered', result.detail ?? null, result.models, result.defaultModel);
      return result;
    }).catch((e) => {
      if (!this.shutdown.signal.aborted && this.pending.get(id) === work) this.connections.recordCatalog(id, 'failed', e instanceof Error ? e.message : '无法读取目录。');
      throw e;
    }).finally(() => { if (this.pending.get(id) === work) this.pending.delete(id); });
    this.pending.set(id, work);
    return work;
  }
  invalidate(id: string) { this.pending.delete(id); }
  async close() {
    this.shutdown.abort();
    await Promise.allSettled(this.pending.values());
  }
  private async read(p: Profile): Promise<Catalog> {
    if (p.kind === 'routing-group') return {
      connectionId: p.id, models: [{ id: p.model, label: p.model }], defaultModel: p.model,
      allowCustomModel: false, source: '账户组配置',
    };
    const signal = AbortSignal.any([this.shutdown.signal, AbortSignal.timeout(45000)]);
    try {
      const result = p.baseUrl ? await this.endpoint(p, signal) : await this.client(p, signal);
      return {
        connectionId: p.id,
        models: distinct(result.models),
        defaultModel: p.model || result.defaultModel || null,
        allowCustomModel: p.kind !== 'antigravity' && p.kind !== 'opencode',
        source: result.source,
        ...('detail' in result && typeof result.detail === 'string' ? { detail: result.detail } : {}),
      };
    } catch (e) {
      if (e instanceof ApiError) throw e;
      if (signal.aborted)
        fail(
          503,
          'catalog_interrupted',
          this.shutdown.signal.aborted ? 'Shift 正在关闭。' : '读取模型目录超时，可重新打开选择器重试。',
        );
      const detail = e instanceof Error && e.message ? '：' + e.message.slice(0, 300) : '，请检查连接和客户端授权。';
      fail(502, 'model_catalog', '无法读取“' + p.label + '”的模型目录' + detail);
    }
  }
  private async endpoint(p: Profile, signal: AbortSignal) {
    const key = this.connections.key(p);
    const google = p.kind === 'google-generative';
    const anthropic = p.kind === 'anthropic-messages';
    const url = new URL(p.baseUrl + '/models');
    const headers = { Accept: 'application/json', ...endpointHeaders(p.kind, key) };
    const models: Model[] = [];
    const seen = new Set<string>();
    let preferred: string | null = null;
    let incompatible = 0;
    const fallbackCatalog = (detail: string) => {
      const profile = publicProfile(p.kind, p.baseUrl!);
      if (profile) {
        return {
          models: profile.models.map((id) => ({ id, label: id })),
          defaultModel: p.model || null,
          source: 'Models.dev',
          detail,
        };
      }
      return {
        models: p.model ? [{ id: p.model, label: p.model }] : [],
        defaultModel: p.model || null,
        source: '连接配置',
        detail,
      };
    };
    do {
      const res = await sameOriginFetch(url, { signal, headers });
      if (!res.ok) {
        const failure = await httpFailure(res, key);
        if (!seen.size && [403, 404, 405, 501].includes(res.status)) {
          return fallbackCatalog(
            res.status === 403
              ? '此密钥未开放 /models 目录权限，已回退到预置目录或手动模型 ID。'
              : '服务未公开账户目录（HTTP ' + res.status + '），已回退到 Models.dev 或手动填写模型 ID。',
          );
        }
        fail(502, 'endpoint_model_catalog', failure.message);
      }
      const data = await res.json() as Wire;
      if (typeof data?.default_model === 'string') preferred = data.default_model;
      const listRaw = Array.isArray(data)
        ? data
        : google
          ? data?.models ?? data?.data ?? []
          : data?.data ?? data?.models;
      for (const m of rows(listRaw)) {
        const id = google ? String(m.name || m.id || '').replace(/^models\//, '') : m.id;
        const output = m.modalities?.output ?? m.output_modalities ?? m.architecture?.output_modalities;
        const task = m.task ?? m.pipeline_tag ?? m.type;
        if ((Array.isArray(output) && output.length && !output.includes('text')) ||
            (google && Array.isArray(m.supportedGenerationMethods) && !m.supportedGenerationMethods.includes('generateContent')) ||
            (typeof task === 'string' && /^(?:embeddings?|feature-extraction|rerank(?:ing)?|text-to-(?:image|speech)|speech-to-text|image-generation|moderation)$/i.test(task)) ||
            (typeof id === 'string' && isNonChatModel(id))) {
          incompatible++;
          continue;
        }
        if (m.is_default === true) preferred = id;
        const credits = typeof m.credits === 'string' ? /^x(\d+(?:\.\d+)?)$/i.exec(m.credits.trim()) : null;
        models.push({ id, label: m.displayName || m.display_name || m.name || id,
          ...(typeof m.supports_tool_call === 'boolean' ? { toolCall: m.supports_tool_call } : {}),
          ...(credits && Number.isFinite(Number(credits[1])) ? { multiplier: Number(credits[1]) } : {}) });
      }
      const cursor = google ? data?.nextPageToken : anthropic && data?.has_more ? data?.last_id : null;
      if (!cursor) break;
      if (typeof cursor !== 'string' || seen.has(cursor) || seen.size >= 100)
        fail(502, 'catalog_pagination', '模型目录分页异常，请检查服务端。');
      seen.add(cursor);
      url.searchParams.set(google ? 'pageToken' : 'after_id', cursor);
    } while (true);
    const source = google ? 'Gemini · models.list' : anthropic ? 'Anthropic · /models' : 'API · /models';
    if (!models.length) {
      if (incompatible) return { models, defaultModel: null, source, detail:'当前目录没有可用于对话的模型。可手动填写支持对话的模型 ID，或更换连接。' };
      return fallbackCatalog('服务端返回了空模型列表，已回退到预置目录或手动模型 ID。');
    }
    return { models, defaultModel: models.some(m => m.id === preferred) ? preferred : null, source };
  }
  private async client(p: Profile, signal: AbortSignal) {
    const bin = executable(p.kind as Runner);
    if (!bin) fail(409, 'missing_client', '未找到“' + p.label + '”的官方客户端。');
    const env = runnerEnv(p);
    if (p.kind === 'opencode') {
      const cwd = path.join(this.cwd, 'scratch', 'opencode-catalog');
      await mkdir(cwd, { recursive: true });
      const io = new Lines(bin, ['acp'], cwd, signal, env);
      try {
        const rpc = new Rpc(io, true);
        await rpc.call('initialize', { protocolVersion: 1, clientCapabilities: {}, clientInfo });
        const session = await rpc.call('session/new', { cwd, mcpServers: [] });
        const option = session.configOptions?.find((v: Wire) => v.category === 'model' || v.id === 'model');
        const models = rows(session.models?.availableModels || []).map((m) => ({ id: m.modelId, label: m.name }));
        for (const group of rows(option?.options ?? []))
          for (const m of rows(group.options ?? [group])) models.push({ id: m.value, label: m.name || m.label });
        return { models, defaultModel: session.models?.currentModelId || option?.currentValue || null, source: 'OpenCode ACP' };
      } finally { await io.close(); }
    }
    if (p.kind === 'antigravity') {
      const { stdout } = await promisify(execFile)(bin, ['--output-format', 'json', 'models'], {
        cwd: this.cwd,
        env,
        signal,
        windowsHide: true,
        maxBuffer: 4 * 1024 * 1024,
      });
      const data = JSON.parse(stdout).command?.data;
      return {
        models: rows(data?.models).map((m) => ({ id: m.id, label: m.label })),
        defaultModel: null,
        source: 'Google Antigravity CLI',
      };
    }
    const args =
      p.kind === 'codex'
        ? ['app-server']
        : [
            '-p',
            '--input-format',
            'stream-json',
            '--output-format',
            'stream-json',
            '--verbose',
            '--no-session-persistence',
            '--tools',
            '',
          ];
    const io = new Lines(bin, args, this.cwd, signal, env);
    try {
      return p.kind === 'codex' ? await codex(io) : await claude(io);
    } finally {
      await io.close();
    }
  }
}
