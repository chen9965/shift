import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { stopChild } from './tools.js';
import manifest from '../../package.json' with { type: 'json' };
export const clientInfo = { name: 'shift', version: manifest.version };
export type Wire = Record<string, any>;
// Both official RPC transports use newline-delimited JSON. Stderr is captured for diagnostics and kept out of event payloads.
export class Lines {
  private child;
  readonly ended: Promise<never>;
  private readonly exited: Promise<void>;
  private stop: () => void;
  private onExit!: (error: Error) => void;
  private stderrTail = '';
  onMessage: (msg: Wire) => void = () => {};
  constructor(
    bin: string,
    args: string[],
    cwd: string,
    private signal: AbortSignal,
    env: NodeJS.ProcessEnv = process.env,
  ) {
    signal.throwIfAborted();
    const isWinBatch = process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(bin);
    const spawnCmd = isWinBatch ? (process.env.ComSpec || 'cmd.exe') : bin;
    const spawnArgs = isWinBatch ? ['/d', '/c', bin, ...args] : args;
    this.child = spawn(spawnCmd, spawnArgs, {
      cwd,
      env,
      windowsHide: true,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.stop = () => {
      stopChild(this.child);
      this.onExit(new Error('执行已停止。'));
    };
    this.ended = new Promise<never>((_, reject) => (this.onExit = reject));
    void this.ended.catch(() => {});
    this.child.stdin.on('error', (e) => this.onExit(e));
    this.child.on('error', (e) => this.onExit(e));
    this.child.stderr.on('data', (chunk: Buffer) => {
      const next = this.stderrTail + chunk.toString('utf8');
      this.stderrTail = next.length > 2048 ? next.slice(-2048) : next;
    });
    this.exited = new Promise((resolve) => {
      this.child.once('close', (code) => {
        const hint = this.stderrTail
          .replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(-400);
        const detail = hint ? `：${hint}` : '。请检查客户端授权与诊断。';
        this.onExit(new Error('官方客户端已退出，退出码 ' + String(code) + detail));
        resolve();
      });
    });
    const rl = createInterface({ input: this.child.stdout, crlfDelay: Infinity });
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
        // Ignore stray CLI update banners / Node warnings on stdout instead of aborting the RPC session.
        const next = this.stderrTail + '\n' + trimmed;
        this.stderrTail = next.length > 2048 ? next.slice(-2048) : next;
        return;
      }
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object') this.onMessage(parsed);
      } catch {
        const next = this.stderrTail + '\n' + trimmed;
        this.stderrTail = next.length > 2048 ? next.slice(-2048) : next;
      }
    });
    this.signal.addEventListener('abort', this.stop, { once: true });
  }
  send(msg: Wire) {
    this.signal.throwIfAborted();
    this.child.stdin.write(JSON.stringify(msg) + '\n');
  }
  close() {
    this.signal.removeEventListener('abort', this.stop);
    this.child.stdin.end();
    if (!this.signal.aborted) stopChild(this.child);
    return this.exited;
  }
}
export class Rpc {
  private seq = 0;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  notify: (method: string, p: Wire) => void = () => {};
  request: (method: string, p: Wire) => Promise<unknown> = async (m) => {
    throw new Error('不支持 ' + m);
  };
  constructor(
    readonly io: Lines,
    private version: boolean,
  ) {
    io.onMessage = (m) => {
      if (typeof m.method === 'string') {
        if (m.id === undefined) {
          this.notify(m.method, m.params || {});
          return;
        }
        void this.request(m.method, m.params || {})
          .then(
            (result) => this.send({ id: m.id, result }),
            (error) =>
              this.send({ id: m.id, error: { code: -32601, message: String(error.message || error) } }),
          )
          .catch(() => {});
      } else if (m.id !== undefined) {
        const p = this.pending.get(m.id);
        if (!p) return;
        this.pending.delete(m.id);
        if (m.error) p.reject(new Error(String(m.error.message || m.error.code)));
        else p.resolve(m.result);
      }
    };
  }
  private send(m: Wire) {
    this.io.send(this.version ? { jsonrpc: '2.0', ...m } : m);
  }
  note(method: string, params?: Wire) {
    this.send({ method, ...(params ? { params } : {}) });
  }
  async call(method: string, params: Wire, timeout = 0) {
    const id = ++this.seq;
    let timer: NodeJS.Timeout | undefined;
    const reply = new Promise<any>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      if (timeout) timer = setTimeout(() => reject(new Error(method + ' 握手超时。')), timeout);
    });
    try {
      this.send({ id, method, params });
      return await Promise.race([reply, this.io.ended]);
    } finally {
      this.pending.delete(id);
      clearTimeout(timer);
    }
  }
}
