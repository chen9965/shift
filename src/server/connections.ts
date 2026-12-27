import path from 'node:path';
import os from 'node:os';
import { accessSync, constants, statSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { connectionInput, groupInput, fail, type Kind, type Connection, type ConnectionGroup, type Readiness, type SecretStorage } from './protocol.js';
import { apiRoot } from './provider-endpoints.js';
import type { Store } from './store.js';
import { viewState } from './view-state.js';
import { publicProfile } from './provider-directory.js';
export interface CatalogModel { id: string; label: string; toolCall?: boolean; multiplier?: number }
/** Catalogue-only exclusion. Explicit model IDs remain usable for custom aliases. */
export function isNonChatModel(id: string) {
  const name = id.trim().split('/').at(-1) ?? '';
  return /^(?:(?:text[-_]?)?embeddings?|(?:[\w.-]+[-_])?(?:embed(?:dings?)?|rerank(?:er)?|moderation|transcribe|tts)|whisper|dall-e|gpt-image|stable-diffusion)(?:[-_.:@]|$)/i.test(name) ||
    /^(?:bge-(?:m3|small|large|base)|text-similarity-|text-search-|gpt-4o-mini-tts|gpt-4o-(?:mini-)?transcribe)(?:$|[-_.:@]|\d)/i.test(name);
}
const names = { codex: 'Codex', claude: 'Claude Code', antigravity: 'Google Antigravity', opencode: 'OpenCode' } as const;
export type Runner = keyof typeof names;
export interface Profile {
  id: string;
  label: string;
  kind: Kind;
  model: string;
  baseUrl: string | null;
  envName: string | null;
  secret: Uint8Array | null;
  profileDir: string | null;
}
export function runnerEnv(p: Profile) {
  const env = { ...process.env };
  // Never inherit nested Claude Code guard or stray API keys that silently override native subscriptions.
  delete env.CLAUDECODE;
  if (p.kind === 'claude') {
    delete env.ANTHROPIC_API_KEY;
    delete env.ANTHROPIC_AUTH_TOKEN;
    if (p.profileDir) env.CLAUDE_CONFIG_DIR = p.profileDir;
  } else if (p.kind === 'codex') {
    delete env.OPENAI_API_KEY;
    if (p.profileDir) env.CODEX_HOME = p.profileDir;
  } else if (p.kind === 'antigravity') {
    delete env.GEMINI_API_KEY;
    delete env.GOOGLE_API_KEY;
  }
  return env;
}
export function executable(
  kind: Runner,
  opts: { platform?: NodeJS.Platform; arch?: string; env?: NodeJS.ProcessEnv; homeDir?: string; exists?: (p: string) => boolean } = {},
) {
  const platform = opts.platform ?? process.platform;
  const arch = opts.arch ?? process.arch;
  const env = opts.env ?? process.env;
  const home = opts.homeDir ?? (env.USERPROFILE || env.HOME || os.homedir());
  const bin = kind === 'antigravity' ? 'agy' : kind;
  const delim = platform === 'win32' ? ';' : ':';
  const rawDirs = (env.PATH || '').split(delim).filter((x) => (platform === 'win32' ? /^[a-z]:[\\/]|^\\\\/i.test(x) : x.startsWith('/')));
  const extraDirs: string[] = [];
  if (platform === 'win32') {
    if (home) {
      extraDirs.push(
        path.win32.join(home, '.local', 'bin'),
        path.win32.join(home, '.opencode', 'bin'),
        path.win32.join(home, '.bun', 'bin'),
      );
    }
    if (env.APPDATA) extraDirs.push(path.win32.join(env.APPDATA, 'npm'));
    if (env.LOCALAPPDATA) {
      extraDirs.push(
        path.win32.join(env.LOCALAPPDATA, 'Programs', 'Antigravity', 'bin'),
        path.win32.join(env.LOCALAPPDATA, 'agy', 'bin'),
        path.win32.join(env.LOCALAPPDATA, 'pnpm'),
      );
    }
  } else {
    if (home) {
      extraDirs.push(
        path.posix.join(home, '.local', 'bin'),
        path.posix.join(home, '.opencode', 'bin'),
        path.posix.join(home, '.bun', 'bin'),
      );
    }
    extraDirs.push('/opt/homebrew/bin', '/usr/local/bin');
  }
  const dirs = [...new Set([...rawDirs, ...extraDirs])];
  const joiner = platform === 'win32' ? path.win32.join : path.posix.join;
  const options: string[] = [];

  if (platform === 'win32') {
    const winArch = arch === 'arm64' ? 'arm64' : 'x64';
    const targetTriple = winArch === 'arm64' ? 'aarch64-pc-windows-msvc' : 'x86_64-pc-windows-msvc';
    for (const dir of dirs) {
      options.push(joiner(dir, bin + '.exe'));
    }
    if (kind === 'opencode') {
      for (const dir of dirs) {
        for (const prefix of ['opencode-ai/node_modules/', '']) {
          options.push(joiner(dir, 'node_modules', prefix + 'opencode-windows-' + winArch, 'bin', 'opencode.exe'));
        }
      }
    }
    if (kind === 'claude') {
      for (const dir of dirs) {
        options.push(joiner(dir, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'));
      }
    }
    if (kind === 'codex') {
      for (const dir of dirs) {
        for (const prefix of ['@openai/codex/node_modules/', '']) {
          options.push(
            joiner(
              dir,
              'node_modules',
              prefix + '@openai',
              'codex-win32-' + winArch,
              'vendor',
              targetTriple,
              'codex',
              'codex.exe',
            ),
          );
        }
      }
    }
    // Fall back to .cmd / .bat shims (npm/pnpm/yarn/bun/Antigravity) after native .exe candidates.
    for (const dir of dirs) {
      options.push(joiner(dir, bin + '.cmd'), joiner(dir, bin + '.bat'));
    }
  } else {
    for (const dir of dirs) {
      options.push(joiner(dir, bin));
    }
  }

  return options.find((p) => {
    try {
      if (opts.exists) return opts.exists(p);
      accessSync(p, platform === 'win32' ? constants.F_OK : constants.X_OK);
      return statSync(p).isFile();
    } catch {
      return false;
    }
  });
}
export class Connections {
  get canStoreSecrets(): boolean {
    return Boolean(this.secrets);
  }

  constructor(
    private store: Store,
    private secrets?: SecretStorage,
    private readonly customEndpoint?: { baseUrl?: string; protocol?: string },
  ) {}
  list() {
    return [
      ...Object.keys(names).map((id) => this.get(id)),
      ...(this.store.db
        .prepare('SELECT * FROM connections ORDER BY rowid')
        .all() as unknown as Profile[]),
      ...this.groups().map((g) => this.groupProfile(g)),
    ].map((p) => this.public(p));
  }
  describe(id: string) {
    return this.public(this.get(id));
  }
  get(id: string): Profile {
    if (Object.hasOwn(names, id))
      return {
        id,
        kind: id as Runner,
        label: names[id as Runner],
        model: '',
        baseUrl: null,
        envName: null,
        secret: null,
        profileDir: null,
      };
    const row = this.store.db.prepare('SELECT * FROM connections WHERE id=?').get(id);
    if (row) return row as unknown as Profile;
    const group = this.group(id);
    if (group) return this.groupProfile(group);
    fail(404, 'connection_missing', '找不到所选连接。');
  }
  private groupProfile(g: ConnectionGroup): Profile {
    return { id: g.id, label: g.label, model: g.model, kind: 'routing-group', baseUrl: null, secret: null, envName: null, profileDir: null };
  }
  private decodeGroup(row: Record<string, unknown>): ConnectionGroup {
    return { id: String(row.id), label: String(row.label), model: String(row.model), connectionIds: JSON.parse(String(row.members)) };
  }
  groups() {
    return this.store.db.prepare('SELECT * FROM connection_groups ORDER BY rowid').all().map((r) => this.decodeGroup(r));
  }
  group(id: string) {
    const row = this.store.db.prepare('SELECT * FROM connection_groups WHERE id=?').get(id);
    return row ? this.decodeGroup(row) : null;
  }
  addGroup(raw: unknown, existingId?: string) {
    const group = groupInput.parse(raw);
    if (new Set(group.connectionIds).size !== group.connectionIds.length)
      fail(400, 'duplicate_account', '每个账户在组内只能出现一次。');
    for (const id of group.connectionIds) {
      const p = this.get(id);
      if (!p.baseUrl) fail(400, 'group_member', '请选择使用同一模型的 API 连接。');
      const catalog = this.store.db.prepare('SELECT models FROM connection_models WHERE id=?').get(id);
      if (catalog && p.model !== group.model && !(JSON.parse(String(catalog.models)) as string[]).includes(group.model))
        fail(400, 'group_model', p.label + ' 的已获取目录没有模型 ' + group.model + '。可刷新目录；若服务支持这个隐藏模型，可在该连接的模型设置中填写它。');
    }
    const id = existingId ?? randomUUID();
    const previous = existingId ? this.group(existingId) : null;
    if (existingId) {
      if (!previous) fail(404, 'group_missing', '找不到账户组。');
      this.assertIdle(id);
    }
    this.store.atomic(() => {
      this.store.db.prepare('INSERT INTO connection_groups VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET label=excluded.label,model=excluded.model,members=excluded.members')
        .run(id, group.label, group.model, JSON.stringify(group.connectionIds));
      if (previous && (previous.model !== group.model || JSON.stringify(previous.connectionIds) !== JSON.stringify(group.connectionIds)))
        this.store.db.prepare('DELETE FROM connection_health WHERE id=?').run(id);
    });
    return { ...group, id };
  }
  selection(id: string, model: string | null) {
    const p = this.get(id);
    if (p.kind === 'routing-group' && model && model !== p.model)
      fail(400, 'group_model', '此账户组只运行已授权的模型 ' + p.model + '。');
    return p;
  }
  chooseModel(id: string, workers = false): string | null {
    const p = this.get(id);
    const row = this.store.db.prepare('SELECT models,details,defaultModel FROM connection_models WHERE id=?').get(id);
    if (!workers && p.model) return p.model;
    const eligible = (model: string) => !p.baseUrl || !isNonChatModel(model);
    const ids: string[] = row ? (JSON.parse(String(row.models)) as string[]).filter(eligible) : [];
    const models: CatalogModel[] = row ? (JSON.parse(String(row.details)) as CatalogModel[]).filter(m => eligible(m.id)) : [];
    if (!workers) {
      if (row?.defaultModel && eligible(String(row.defaultModel))) return String(row.defaultModel);
      const last = this.store.db.prepare('SELECT lastSuccessModel FROM connection_health WHERE id=?').get(id)?.lastSuccessModel;
      if (typeof last === 'string' && ids.includes(last)) return last;
    }
    const priced = models.filter(m => m.toolCall === true && m.multiplier !== undefined).sort((a,b) => a.multiplier! - b.multiplier!);
    if (priced.length) return priced[0]!.id;
    if (workers) {
      const published = p.baseUrl ? publicProfile(p.kind, p.baseUrl) : null;
      const active = new Set(models.map(m => m.id));
      return published?.workerOrder.find(model => active.has(model)) ?? null;
    }
    const supportsTools = models.find(m => m.toolCall === true);
    if (supportsTools) return supportsTools.id;
    const published = p.baseUrl ? publicProfile(p.kind, p.baseUrl) : null;
    return (published ? ids.find(id => published.models.includes(id)) : ids[0]) || null;
  }
  defaultSelection(all: Connection[] = this.list()) {
    const saved = viewState(this.store, 'selection:new');
    const current = saved.value;
    if (current && all.some(c => c.id === current.connectionId && c.available)) {
      const profile = this.get(current.connectionId);
      const invalidAuto = profile.baseUrl && current.model && current.model !== profile.model && isNonChatModel(current.model);
      const model = (!invalidAuto && current.model) || this.chooseModel(current.connectionId);
      return model ? { connectionId: String(current.connectionId), model: String(model) } : null;
    }
    if (saved.revision) return null;
    const usable = all.filter(c => c.available && (c.readiness.catalog === 'discovered' || c.readiness.lastSuccessAt !== null || c.model));
    if (usable.length !== 1) return null;
    const model = this.chooseModel(usable[0]!.id);
    return model ? { connectionId: usable[0]!.id, model } : null;
  }
  recordCatalog(id: string, state: Readiness['catalog'], error: string | null = null, models?: CatalogModel[], defaultModel?: string | null) {
    this.store.atomic(() => {
      this.store.db.prepare('INSERT INTO connection_health(id,catalog,catalogError) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET catalog=excluded.catalog,catalogError=excluded.catalogError')
        .run(id, state, error);
      if (models?.length || (state === 'discovered' && models))
        this.store.db.prepare('INSERT OR REPLACE INTO connection_models(id,models,observedAt,defaultModel,details) VALUES(?,?,?,?,?)')
          .run(id, JSON.stringify(models.map(m => m.id)), Date.now(), defaultModel || null, JSON.stringify(models));
      else if (state === 'manual') this.store.db.prepare('DELETE FROM connection_models WHERE id=?').run(id);
    });
  }
  recordSuccess(id: string, model: string | null) {
    this.store.db.prepare('INSERT INTO connection_health(id,lastSuccessAt,lastSuccessModel) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET lastSuccessAt=excluded.lastSuccessAt,lastSuccessModel=excluded.lastSuccessModel,runError=NULL')
      .run(id, Date.now(), model);
  }
  recordFailure(id: string, error: string) {
    this.store.db.prepare('INSERT INTO connection_health(id,runError) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET runError=excluded.runError')
      .run(id, error.slice(0, 600));
  }
  // A rotated environment key must never be read by a profile for another
  // gateway, even during a resume or via an account group.
  private matchesCustomEndpoint(p: Profile) {
    if (p.envName !== 'SHIFT_API_KEY' && !(p.label === 'Shift Custom (env)' && !p.secret && !p.envName)) return true;
    if (!p.envName && process.env.SHIFT_API_KEY) return false;
    const url = process.env.SHIFT_BASE_URL ?? this.customEndpoint?.baseUrl;
    if (url) {
      try {
        const kind = process.env.SHIFT_PROTOCOL || this.customEndpoint?.protocol || 'openai-compatible';
        return p.kind === kind && p.baseUrl === apiRoot(url, p.kind);
      } catch {
        return false;
      }
    }
    if (p.envName !== 'SHIFT_API_KEY') return true;
    return !this.store.db.prepare(
      "SELECT 1 FROM connections WHERE envName='SHIFT_API_KEY' AND baseUrl<>? LIMIT 1",
    ).get(p.baseUrl);
  }
  private configured(p: Profile) {
    return (!p.secret || !!this.secrets) && (!p.envName || !!process.env[p.envName]?.trim()) && this.matchesCustomEndpoint(p);
  }
  private public(p: Profile): Connection {
    const api = p.baseUrl !== null;
    const group = p.kind === 'routing-group' ? this.group(p.id) : null;
    const available = group ? group.connectionIds.some(id => this.configured(this.get(id)))
      : api ? this.configured(p)
      : !!executable(p.kind as Runner);
    const detail = group ? '按所选顺序使用同一模型，首次请求遇到限流时切换。' : api
      ? available
        ? '使用已配置的模型端点'
        : '此连接的凭据当前不可用'
      : available
        ? '已找到本机官方客户端，账户由客户端管理'
        : '未找到本机官方客户端';
    const health = this.store.db.prepare('SELECT * FROM connection_health WHERE id=?').get(p.id);
    return {
      id: p.id,
      kind: p.kind,
      label: p.label,
      model: p.model,
      billing: group ? 'API · 所选账户组' : api ? 'API · 端点账户' : '本机客户端 · 当前登录账户',
      available,
      detail,
      readiness: {
        setup: api || group ? (available ? 'configured' : 'missing_credential') : (available ? 'client_detected' : 'client_missing'),
        catalog: (health?.catalog || 'unknown') as Readiness['catalog'],
        lastSuccessAt: health?.lastSuccessAt == null ? null : Number(health.lastSuccessAt),
        lastSuccessModel: health?.lastSuccessModel == null ? null : String(health.lastSuccessModel),
        lastError: String(health?.runError || health?.catalogError || '') || null,
      },
    };
  }
  private assertIdle(id: string) {
    const busy = this.store.db.prepare(
      `WITH related(id) AS (
        SELECT ? UNION SELECT g.id FROM connection_groups g,json_each(g.members) m WHERE m.value=?
      )
      SELECT 1 FROM sessions WHERE status IN ('running','awaiting_approval') AND connectionId IN related
      UNION ALL SELECT 1 FROM team_runs r WHERE json_extract(r.data,'$.status') IN ('planning','running') AND (
        json_extract(r.data,'$.planner.connectionId') IN related OR json_extract(r.data,'$.workerSelection.connectionId') IN related OR
        EXISTS (SELECT 1 FROM json_each(r.data,'$.workers') w WHERE json_extract(w.value,'$.connectionId') IN related)
      ) LIMIT 1`,
    ).get(id,id);
    if (busy) fail(409, 'connection_busy', '该连接正在运行任务，请在本轮结束后修改。');
  }
  config(id: string) {
    const p = this.get(id);
    if (Object.hasOwn(names, id) || p.kind === 'routing-group') fail(409, 'managed_connection', '此连接由原工具或账户组管理。');
    return { id, kind: p.kind, label: p.label, model: p.model, baseUrl: p.baseUrl, profileDir: p.profileDir,
      envName: p.envName, hasStoredKey: !!p.secret };
  }
  add(input: unknown, granted: (p: string) => boolean, existingId?: string, clear = false) {
    const p = connectionInput.parse(input);
    const existing = existingId ? this.get(existingId) : null;
    if (existing) {
      this.config(existing.id);
      this.assertIdle(existing.id);
      if (existing.kind !== p.kind) fail(400,'protocol_change','如需另一种协议，请新增连接。');
    }
    let baseUrl: string | null = null,
      envName: string | null = null,
      secret: Uint8Array | null = null;
    if ('baseUrl' in p) {
      baseUrl = apiRoot(p.baseUrl, p.kind);
      envName = p.envName || null;
      if (existing && !p.apiKey && !p.envName && !clear) {
        if (existing.baseUrl !== baseUrl && (existing.secret || existing.envName))
          fail(400, 'confirm_credential', '更换端点地址时，请重新指定凭据或选择清除凭据。');
        secret = existing.secret;
        envName = existing.envName;
      }
      if (p.apiKey) {
        if (envName) fail(400, 'credential_source', '请选择一种凭据来源。');
        if (!this.secrets) fail(409, 'secret_storage', '系统凭据存储不可用，请选择环境变量。');
        secret = this.secrets.encrypt(p.apiKey);
      }
    }
    const id = existingId ?? randomUUID();
    const profileDir = 'profileDir' in p && p.profileDir ? p.profileDir : null;
    if (profileDir && (!['codex','claude'].includes(p.kind) || (existing?.profileDir !== profileDir && !granted(profileDir))))
      fail(400, 'profile_dir', '请从目录选择器选择 Codex 或 Claude Code 已配置的账户目录。');
    this.store.atomic(() => {
      this.store.db.prepare('INSERT INTO connections(id,label,kind,model,baseUrl,envName,secret,profileDir) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET label=excluded.label,model=excluded.model,baseUrl=excluded.baseUrl,envName=excluded.envName,secret=excluded.secret,profileDir=excluded.profileDir')
        .run(id, p.label, p.kind, p.model || '', baseUrl, envName, secret, profileDir);
      if (existing && (existing.baseUrl !== baseUrl || existing.profileDir !== profileDir || existing.envName !== envName || existing.secret !== secret)) {
        this.store.db.prepare('DELETE FROM connection_health WHERE id=? OR id IN (SELECT g.id FROM connection_groups g,json_each(g.members) m WHERE m.value=?)').run(id,id);
        this.store.db.prepare('DELETE FROM connection_models WHERE id=?').run(id);
      }
    });
    return this.public(this.get(id));
  }
  remove(id: string) {
    if (Object.hasOwn(names, id)) fail(400, 'builtin_connection', '内置客户端连接不能删除。');
    return this.store.atomic(() => {
      const existing = this.store.db.prepare('SELECT 1 FROM connections WHERE id=?').get(id);
      if (!existing) fail(404, 'connection_missing', '找不到所选连接。');
      const usedByGroup = this.store.db
        .prepare(
          'SELECT g.label FROM connection_groups g, json_each(g.members) m WHERE m.value=? LIMIT 1',
        )
        .get(id);
      if (usedByGroup)
        fail(
          409,
          'connection_in_use',
          '此连接仍被账户组「' + String(usedByGroup.label) + '」引用，请先从账户组中移除。',
        );
      this.assertIdle(id);
      this.store.db.prepare('DELETE FROM connections WHERE id=?').run(id);
      this.store.db.prepare('DELETE FROM connection_health WHERE id=?').run(id);
      this.store.db.prepare('DELETE FROM connection_models WHERE id=?').run(id);
      return { deleted: true };
    });
  }
  removeGroup(id: string) {
    return this.store.atomic(() => {
      if (!this.group(id)) fail(404, 'group_missing', '找不到账户组。');
      this.assertIdle(id);
      this.store.db.prepare('DELETE FROM connection_groups WHERE id=?').run(id);
      this.store.db.prepare('DELETE FROM connection_health WHERE id=?').run(id);
      this.store.db.prepare('DELETE FROM connection_models WHERE id=?').run(id);
      return { deleted: true };
    });
  }
  key(p: Profile) {
    if (p.secret) {
      if (!this.secrets) fail(409, 'secret_storage', '无法解密此连接。');
      try {
        return this.secrets.decrypt(Buffer.from(p.secret));
      } catch {
        fail(409, 'credential_decrypt_failed', '已保存的密钥无法在当前系统凭据库解密，请在连接设置中重新输入 API 密钥。');
      }
    }
    if (p.envName) {
      if (!this.matchesCustomEndpoint(p))
        fail(409, 'credential_endpoint_mismatch', '当前 SHIFT_API_KEY 无法匹配此连接，请核对 SHIFT_BASE_URL 和协议。');
      const key = process.env[p.envName];
      if (!key) fail(409, 'missing_key', '未设置 ' + p.envName);
      return key;
    }
    return undefined;
  }
}
