import { spawn, type ChildProcess } from 'node:child_process';
import { ShiftError } from '../util/log.js';

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface ExecOptions {
  cwd?: string;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
  /** Reject on non-zero exit. Default false — callers decide. */
  throwOnError?: boolean;
  input?: string;
}

/**
 * Run a command to completion and capture both streams.
 *
 * `shell: false` everywhere on purpose: shift passes user-supplied agent commands
 * through, and a shell would turn a directory name with a space into an injection.
 */
export function exec(cmd: string, args: string[], opts: ExecOptions = {}): Promise<ExecResult> {
  const { cwd, timeoutMs = 0, env, throwOnError = false, input } = opts;

  return new Promise<ExecResult>((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawn(cmd, args, {
        cwd,
        env: env ?? process.env,
        shell: false,
        windowsHide: true,
        stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      });
    } catch (err) {
      reject(new ShiftError(`failed to spawn ${cmd}: ${(err as Error).message}`));
      return;
    }

    const out: Buffer[] = [];
    const errOut: Buffer[] = [];
    let timer: NodeJS.Timeout | undefined;
    let timedOut = false;

    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGTERM');
        setTimeout(() => child.kill('SIGKILL'), 2000).unref();
      }, timeoutMs);
    }

    child.stdout?.on('data', (b: Buffer) => out.push(b));
    child.stderr?.on('data', (b: Buffer) => errOut.push(b));

    if (input !== undefined && child.stdin) {
      child.stdin.end(input);
    }

    child.on('error', (err) => {
      if (timer) clearTimeout(timer);
      reject(new ShiftError(`cannot run ${cmd}: ${err.message}`, 'Is it installed and on PATH?'));
    });

    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      const result: ExecResult = {
        code: code ?? (timedOut ? 124 : 1),
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(errOut).toString('utf8'),
      };
      if (timedOut) {
        reject(new ShiftError(`${cmd} timed out after ${Math.round(timeoutMs / 1000)}s`));
        return;
      }
      if (throwOnError && result.code !== 0) {
        reject(new ShiftError(`${cmd} exited ${result.code}: ${result.stderr.trim().split('\n').slice(-3).join(' | ')}`));
        return;
      }
      resolve(result);
    });
  });
}

/** Convenience: run and return trimmed stdout, throwing on failure. */
export async function execOk(cmd: string, args: string[], opts: ExecOptions = {}): Promise<string> {
  const r = await exec(cmd, args, { ...opts, throwOnError: true });
  return r.stdout.trim();
}

export interface SpawnHandle {
  pid: number | undefined;
  /** Resolves when the process exits. Never rejects. */
  done: Promise<{ code: number; signal: NodeJS.Signals | null }>;
  kill: (signal?: NodeJS.Signals) => void;
  /** True while the child is still alive. */
  alive: () => boolean;
}

export interface SpawnOptions {
  cwd: string;
  env?: NodeJS.ProcessEnv;
  /** Append stdout+stderr here. Parent dirs are created by the caller. */
  logFile?: import('node:fs').WriteStream;
}

/**
 * Start a long-running agent process, streaming combined output to a log stream.
 *
 * Agents are chatty and unbounded; we never buffer their output in memory.
 * The supervisor (runner.ts) owns the lifetime and reaps via kill().
 */
export function spawnStreaming(cmd: string, args: string[], opts: SpawnOptions): SpawnHandle {
  const child = spawn(cmd, args, {
    cwd: opts.cwd,
    env: opts.env ?? process.env,
    shell: false,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
  });

  let alive = true;

  const pipe = (src: NodeJS.ReadableStream | null, tag: string) => {
    if (!src) return;
    src.on('data', (b: Buffer) => {
      opts.logFile?.write(b);
      void tag;
    });
  };
  pipe(child.stdout, 'out');
  pipe(child.stderr, 'err');

  const done = new Promise<{ code: number; signal: NodeJS.Signals | null }>((resolve) => {
    child.on('close', (code, signal) => {
      alive = false;
      resolve({ code: code ?? 1, signal });
    });
    child.on('error', () => {
      alive = false;
      resolve({ code: 1, signal: null });
    });
  });

  return {
    pid: child.pid,
    done,
    alive: () => alive,
    kill: (signal: NodeJS.Signals = 'SIGTERM') => {
      if (!alive) return;
      try {
        if (process.platform !== 'win32' && child.pid) {
          // Negative pid kills the whole process group (agent -> shell -> tool).
          process.kill(-child.pid, signal);
        } else {
          child.kill(signal);
        }
      } catch {
        /* already gone */
      }
    },
  };
}

/** Check a CLI is resolvable without running it for real. */
export async function which(cmd: string): Promise<string | null> {
  const probe = process.platform === 'win32' ? ['where', [cmd]] : ['which', [cmd]];
  try {
    const r = await exec(probe[0] as string, probe[1] as string[]);
    return r.code === 0 ? r.stdout.trim().split(/\r?\n/)[0] ?? null : null;
  } catch {
    return null;
  }
}
