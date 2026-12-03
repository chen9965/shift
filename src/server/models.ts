import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { Connections, executable, runnerEnv, type Profile, type Runner } from './connections.js';
import { ApiError, fail, modelId } from './protocol.js';
import { clientInfo, Lines, Rpc, type Wire } from './runner-transport.js';

interface Model {
  id: string;
  label: string;
}
interface Catalog {
  connectionId: string;
  models: Model[];
  defaultModel: string | null;
  allowCustomModel: boolean;
  source: string;
}

function rows(value: unknown): Wire[] {
  if (!Array.isArray(value)) fail(502, 'invalid_catalog', '连接返回的模型目录格式有误。');
  return value.filter((v) => v && typeof v === 'object');
}
function distinct(items: Model[]) {
  const models = new Map<string, Model>();
  for (const { id, label } of items) {
    const parsed = modelId.safeParse(id);
    if (!parsed.success || models.has(parsed.data)) continue;
    const name = typeof label === 'string' ? label.trim() : '';
    models.set(parsed.data, { id: parsed.data, label: name || parsed.data });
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
    const work = this.read(p).finally(() => this.pending.delete(id));
    this.pending.set(id, work);
    return work;
  }
  async close() {
    this.shutdown.abort();
    await Promise.allSettled(this.pending.values());
  }
  private async read(p: Profile): Promise<Catalog> {
    const signal = AbortSignal.any([this.shutdown.signal, AbortSignal.timeout(45000)]);
    try {
      const result = p.baseUrl ? await this.endpoint(p, signal) : await this.client(p, signal);
      return {
        connectionId: p.id,
        models: distinct(result.models),
        defaultModel: p.model || result.defaultModel || null,
        allowCustomModel: p.kind !== 'antigravity',
        source: result.source,
      };
    } catch (e) {
      if (e instanceof ApiError) throw e;
      if (signal.aborted)
        fail(
          503,
          'catalog_interrupted',
          this.shutdown.signal.aborted ? 'Shift 正在关闭。' : '读取模型目录超时，可重新打开选择器重试。',
        );
      fail(502, 'model_catalog', '无法读取“' + p.label + '”的模型目录，请检查连接和客户端授权。');
    }
  }
  private async endpoint(p: Profile, signal: AbortSignal) {
    const key = this.connections.key(p);
    const res = await fetch(p.baseUrl + '/models', {
      signal,
      redirect: 'error',
      headers: { Accept: 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
    });
    if (!res.ok) {
      await res.body?.cancel();
      if ([404, 405, 501].includes(res.status) && p.model)
        return { models: [{ id: p.model, label: p.model }], defaultModel: p.model, source: '连接配置' };
      fail(502, 'endpoint_model_catalog', '模型端点返回 HTTP ' + res.status + '，无法读取目录。');
    }
    const json = (await res.json()) as Wire;
    return {
      models: rows(json.data).map((m) => ({ id: m.id, label: m.display_name || m.name || m.id })),
      defaultModel: null,
      source: 'API · /models',
    };
  }
  private async client(p: Profile, signal: AbortSignal) {
    const bin = executable(p.kind as Runner);
    if (!bin) fail(409, 'missing_client', '未找到“' + p.label + '”的官方客户端。');
    const env = runnerEnv(p);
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
