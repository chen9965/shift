import { z } from 'zod';
import type { Store } from './store.js';
import { Connections, isNonChatModel } from './connections.js';
import { ModelCatalogs } from './models.js';
import { apiRoot } from './provider-endpoints.js';
import { discoverMagpie } from './magpie.js';
import { providers, credentialVariable, credentialNameHint } from './provider-directory.js';
import { connectionInput, fail, modelId, type Kind } from './protocol.js';
import { viewState } from './view-state.js';

const quick = z.object({ providerId: z.string().min(1).max(180), apiKey: z.string().min(1).max(8192).optional(), model: modelId.optional() }).strict();
const native = ['codex', 'claude', 'antigravity', 'opencode'];
const local = [
  { id: 'ollama-local', label: 'Ollama', url: 'http://127.0.0.1:11434/v1' },
  { id: 'lmstudio-local', label: 'LM Studio', url: 'http://127.0.0.1:1234/v1' },
];

export class Connect {
  constructor(private store: Store, private connections: Connections, private catalogs: ModelCatalogs) {}
  private matches(kind: Kind, url: string) {
    return this.store.db.prepare('SELECT id,label FROM connections WHERE kind=? AND baseUrl=? ORDER BY rowid').all(kind, url);
  }
  catalog() {
    const saved = this.store.db.prepare('SELECT label,kind,baseUrl FROM connections').all() as { label: string; kind: string; baseUrl: string | null }[];
    const present = new Set(saved.map(p => p.kind + ' ' + p.baseUrl));
    const magpieSaved = saved.some(p => p.label === 'Magpie' && p.kind === 'openai-compatible' && /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\//i.test(p.baseUrl || ''));
    const installed = this.connections.list();
    return [
      ...installed.filter(p => native.includes(p.id)).map(p => ({
        id: p.id,
        label: p.label,
        kind: p.kind,
        configured: p.available,
        installed: p.available,
        requiresKey: false,
        modelCount: 0,
      })),
      { id: 'magpie', label: 'Magpie', kind: 'openai-compatible', configured: magpieSaved, requiresKey: false, modelCount: 0 },
      ...local.map(p => ({ id: p.id, label: p.label, kind: 'openai-compatible', configured: present.has('openai-compatible ' + p.url), requiresKey: false, modelCount: 0 })),
      ...providers.map(p => {
        const configured = present.has(p.kind + ' ' + p.url);
        const envVar = credentialVariable(p.url);
        const displayLabel = p.id === 'opencode' ? 'OpenCode (API)' : p.label;
        return {
          id: 'api:' + p.id,
          label: displayLabel,
          kind: p.kind,
          baseUrl: p.url,
          configured,
          envDetected: Boolean(envVar),
          canStoreSecrets: this.connections.canStoreSecrets,
          suggestedEnvName: credentialNameHint(p.url),
          requiresKey: !configured && !envVar,
          modelCount: p.models.length,
        };
      }),
    ];
  }
  private endpoint(input: unknown, createOnly = false): { id: string; created: boolean } {
    const p = connectionInput.parse(input);
    if (!('baseUrl' in p)) fail(400, 'connect_protocol', '请选择服务商或指定 API 地址。');
    if (p.envName && !process.env[p.envName])
      fail(409, 'missing_key', 'Shift 未检测到该环境变量。请设置后重新启动 Shift 服务。');
    const url = apiRoot(p.baseUrl, p.kind);
    const same = this.matches(p.kind, url).filter(r => r.label === p.label);
    if (createOnly && same.length) fail(409, 'duplicate_connection', '该地址已有同名连接。可返回使用它，或在更多选项里为新账户命名。');
    if (same.length > 1) fail(409, 'choose_account', '同名账户有多个，请在连接设置中选择。');
    const id = same[0] ? String(same[0].id) : undefined;
    if (id && !p.apiKey && !p.envName && (!p.model || p.model === this.connections.get(id).model)) return { id, created: false };
    const previous = id ? this.connections.get(id) : null;
    const result = this.connections.add({ ...p, model: p.model || previous?.model || undefined }, () => false, id);
    this.catalogs.invalidate(result.id);
    return { id: result.id, created: !id };
  }
  async configure(input: unknown, createOnly = false) {
    const before = viewState(this.store, 'selection:new');
    // Distinguish a previously advertised automatic selection from a private
    // alias that the user entered even though the provider did not list it.
    const wasAdvertised = before.value?.model && this.store.db.prepare(
      'SELECT 1 FROM connection_models c, json_each(c.models) m WHERE c.id=? AND m.value=? LIMIT 1'
    ).get(before.value.connectionId, before.value.model);
    let id: string, created = false, requested: string | undefined;
    if (input && typeof input === 'object' && 'providerId' in input) {
      const p = quick.parse(input);
      requested = p.model;
      if (native.includes(p.providerId)) {
        if (p.apiKey) fail(400, 'native_key', '此客户端通过自己的登录管理凭据。');
        id = p.providerId;
      } else {
        const directory = providers.find(v => 'api:' + v.id === p.providerId);
        const localService = local.find(v => v.id === p.providerId);
        const magpie = p.providerId === 'magpie' ? await discoverMagpie() : null;
        const kind = directory?.kind ?? 'openai-compatible';
        const url = directory?.url ?? localService?.url ?? magpie?.baseUrl;
        if (!url) fail(404, 'provider_missing', '找不到所选服务。');
        const label = directory?.label ?? localService?.label ?? 'Magpie';
        const matches = this.matches(kind, url);
        if (matches.length > 1) fail(409, 'choose_account', '此端点有多个已连接账户，请在模型选择器中选择账户。');
        const prior = matches[0];
        const envName = directory && !p.apiKey && !prior ? credentialVariable(url) : undefined;
        if (directory && !p.apiKey && !prior && !envName) fail(400, 'credential_required', '请提供此服务的 API 密钥。');
        const saved = this.endpoint({ kind, baseUrl: url, label: prior ? String(prior.label) : label, apiKey: p.apiKey, envName, model: p.model });
        id = saved.id;
        created = saved.created;
      }
    } else {
      const p = connectionInput.parse(input);
      requested = p.model;
      const saved = this.endpoint(p, createOnly);
      id = saved.id;
      created = saved.created;
    }
    let catalog;
    try {
      catalog = await this.catalogs.get(id);
    } catch (err) {
      // Never leave a broken newly-created API connection trapped as "configured" after a failed key check.
      if (created) {
        try {
          this.connections.remove(id);
          this.catalogs.invalidate(id);
        } catch {}
      }
      throw err;
    }
    const previous = before.value?.connectionId === id ? before.value.model : null;
    const remembered = previous && !isNonChatModel(previous) &&
      (catalog.models.some(m => m.id === previous) || (catalog.allowCustomModel && !wasAdvertised)) ? previous : null;
    const model = requested || remembered || catalog.defaultModel || this.connections.chooseModel(id);
    if (model && !catalog.allowCustomModel && !catalog.models.some(m => m.id === model))
      fail(400,'model_missing','当前客户端未提供所选模型。');
    const selection = model ? { connectionId: id, model: String(model) } : null;
    if ((selection || previous) && viewState(this.store, 'selection:new').revision === before.revision)
      viewState(this.store, 'selection:new', { expectedRevision: before.revision, value: selection });
    return { connection: this.connections.describe(id), selection, modelCount: catalog.models.length, detail: catalog.detail };
  }
}
