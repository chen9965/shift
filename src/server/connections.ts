import path from 'node:path';
import { accessSync, constants, statSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { connectionInput, fail, type Kind, type Connection, type SecretStorage } from './protocol.js';
import type { Store } from './store.js';
const names = { codex: 'Codex', claude: 'Claude Code', antigravity: 'Google Antigravity' } as const;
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
  if (p.profileDir && p.kind === 'codex') env.CODEX_HOME = p.profileDir;
  if (p.profileDir && p.kind === 'claude') env.CLAUDE_CONFIG_DIR = p.profileDir;
  return env;
}
export function executable(kind: Runner) {
  const bin = kind === 'antigravity' ? 'agy' : kind;
  const dirs = (process.env.PATH || '').split(path.delimiter).filter((x) => path.isAbsolute(x));
  const options = dirs.map((dir) => path.join(dir, bin + (process.platform === 'win32' ? '.exe' : '')));
  if (process.platform === 'win32') {
    if (kind === 'claude')
      for (const dir of dirs)
        options.push(
          path.join(dir, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'),
        );
    if (kind === 'antigravity' && process.env.LOCALAPPDATA)
      options.push(path.join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe'));
    if (kind === 'codex')
      for (const dir of dirs)
        options.push(
          path.join(
            dir,
            'node_modules',
            '@openai',
            'codex',
            'node_modules',
            '@openai',
            'codex-win32-x64',
            'vendor',
            'x86_64-pc-windows-msvc',
            'codex',
            'codex.exe',
          ),
        );
  }
  return options.find((p) => {
    try {
      accessSync(p, constants.X_OK);
      return statSync(p).isFile();
    } catch {
      return false;
    }
  });
}
export class Connections {
  constructor(
    private store: Store,
    private secrets?: SecretStorage,
  ) {}
  list() {
    return [
      ...Object.keys(names).map((id) => this.get(id)),
      ...(this.store.db
        .prepare('SELECT * FROM connections ORDER BY rowid')
        .all() as unknown as Profile[]),
    ].map((p) => this.public(p));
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
    if (!row) fail(404, 'connection_missing', '找不到所选连接。');
    return row as unknown as Profile;
  }
  private public(p: Profile): Connection {
    const api = p.baseUrl !== null;
    const available = api
      ? (!p.envName || !!process.env[p.envName]) && (!p.secret || !!this.secrets)
      : !!executable(p.kind as Runner);
    const detail = api
      ? available
        ? '使用已配置的模型端点'
        : '此连接的凭据当前不可用'
      : available
        ? '已找到本机官方客户端，账户由客户端管理'
        : '未找到本机官方客户端';
    return {
      id: p.id,
      kind: p.kind,
      label: p.label,
      model: p.model,
      billing: api ? 'API · 服务商计费' : '本机客户端 · 当前登录账户',
      available,
      detail,
    };
  }
  add(input: unknown, granted: (p: string) => boolean) {
    const p = connectionInput.parse(input);
    let baseUrl: string | null = null,
      envName: string | null = null,
      secret: Buffer | null = null;
    if ('baseUrl' in p) {
      const url = new URL(p.baseUrl);
      const loopback = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname);
      if (
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        !(url.protocol === 'https:' || (loopback && url.protocol === 'http:'))
      )
        fail(400, 'invalid_endpoint', '模型端点需要 HTTPS 或本机 HTTP 地址。');
      baseUrl = url.href.replace(/\/+$/, '');
      envName = p.envName || null;
      if (p.apiKey) {
        if (envName) fail(400, 'credential_source', '请选择一种凭据来源。');
        if (!this.secrets) fail(409, 'secret_storage', '系统凭据存储不可用，请选择环境变量。');
        secret = this.secrets.encrypt(p.apiKey);
      }
    }
    const id = randomUUID();
    const profileDir = 'profileDir' in p && p.profileDir ? p.profileDir : null;
    if (profileDir && (p.kind === 'antigravity' || !granted(profileDir)))
      fail(400, 'profile_dir', '请从目录选择器选择 Codex 或 Claude Code 已配置的账户目录。');
    this.store.db
      .prepare(
        'INSERT INTO connections(id,label,kind,model,baseUrl,envName,secret,profileDir) VALUES(?,?,?,?,?,?,?,?)',
      )
      .run(id, p.label, p.kind, p.model || '', baseUrl, envName, secret, profileDir);
    return this.public(this.get(id));
  }
  key(p: Profile) {
    if (p.secret) {
      if (!this.secrets) fail(409, 'secret_storage', '无法解密此连接。');
      return this.secrets.decrypt(Buffer.from(p.secret));
    }
    if (p.envName) {
      const key = process.env[p.envName];
      if (!key) fail(409, 'missing_key', '未设置 ' + p.envName);
      return key;
    }
    return undefined;
  }
}
