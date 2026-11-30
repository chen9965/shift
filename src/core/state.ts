import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { shiftDir } from './config.js';
import { ShiftError } from '../util/log.js';

/**
 * On-disk state model.
 *
 * Everything shift knows lives in `.shift/sessions/<id>/` as plain JSON plus the
 * raw agent logs. That makes a shift fully inspectable with `cat` and fully
 * reproducible without shift itself — a hard requirement, because the whole
 * pitch is "you can audit what ran on your machine last night".
 */

export type WorkerStatus = 'queued' | 'running' | 'done' | 'failed' | 'stray' | 'killed';
export type SessionStatus = 'planning' | 'running' | 'finished' | 'aborted';

/**
 * One hour of a worker's life.
 *
 * This is the raw material for the autonomy-cliff curve: we want to know at
 * which hour commits stop becoming merges and start becoming reverts.
 */
export interface HourBucket {
  hour: number;
  commits: number;
  reverts: number;
  edits: number;
  /** Same file edited more than once in this hour — the "undoing itself" signal. */
  repeatedEdits: number;
}

export interface Worker {
  id: string;
  sessionId: string;
  /** Branch the worker commits to. */
  branch: string;
  /** Absolute path to the worker's git worktree. */
  worktree: string;
  /** The instruction handed to the agent. */
  prompt: string;
  /** Repo-relative files this worker is allowed to touch. */
  files: string[];
  status: WorkerStatus;
  pid?: number;
  startedAt?: string;
  endedAt?: string;
  exitCode?: number;
  error?: string;

  // ── measured outcome ──
  commits: number;
  addedLines: number;
  removedLines: number;
  filesChanged: number;
  /** Files touched outside the assignment. Non-empty ⇒ status may become 'stray'. */
  strayFiles: string[];
  costUsd: number;
  /** Per-hour telemetry, filled incrementally by the supervisor. */
  hourBuckets: HourBucket[];
}

export interface Session {
  id: string;
  createdAt: string;
  repo: string;
  task: string;
  baseBranch: string;
  baseCommit: string;
  status: SessionStatus;
  startedAt?: string;
  endedAt?: string;
  budgetUsd: number;
  limitMinutes: number;
  agent: string;
  workers: string[];
}

export function sessionDir(repo: string, sessionId: string): string {
  return path.join(shiftDir(repo), 'sessions', sessionId);
}

export function workerDir(repo: string, sessionId: string, workerId: string): string {
  return path.join(sessionDir(repo, sessionId), 'workers', workerId);
}

/** `2026-11-03-1422` — sortable, human-readable, no timezone ambiguity. */
export function newSessionId(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}`;
}

export async function saveSession(repo: string, s: Session): Promise<void> {
  const dir = sessionDir(repo, s.id);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'session.json'), JSON.stringify(s, null, 2) + '\n', 'utf8');
}

export async function loadSession(repo: string, sessionId: string): Promise<Session> {
  const p = path.join(sessionDir(repo, sessionId), 'session.json');
  if (!existsSync(p)) throw new ShiftError(`no such session: ${sessionId}`, 'Run `shift ls` to list sessions.');
  return JSON.parse(await readFile(p, 'utf8')) as Session;
}

export async function listSessions(repo: string): Promise<Session[]> {
  const root = path.join(shiftDir(repo), 'sessions');
  if (!existsSync(root)) return [];
  const entries = await readdir(root, { withFileTypes: true });
  const out: Session[] = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const p = path.join(root, e.name, 'session.json');
    if (!existsSync(p)) continue;
    try {
      out.push(JSON.parse(await readFile(p, 'utf8')) as Session);
    } catch {
      /* skip corrupt session, keep listing */
    }
  }
  return out.sort((a, b) => b.id.localeCompare(a.id));
}

/** Newest session, or throw with a friendly hint. */
export async function latestSession(repo: string): Promise<Session> {
  const all = await listSessions(repo);
  const first = all[0];
  if (!first) throw new ShiftError('no shifts yet', 'Run `shift hire <n> --task "..."` to start one.');
  return first;
}

export async function saveWorker(repo: string, w: Worker): Promise<void> {
  const dir = workerDir(repo, w.sessionId, w.id);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'worker.json'), JSON.stringify(w, null, 2) + '\n', 'utf8');
}

export async function loadWorker(repo: string, sessionId: string, workerId: string): Promise<Worker> {
  const p = path.join(workerDir(repo, sessionId, workerId), 'worker.json');
  if (!existsSync(p)) throw new ShiftError(`no such worker: ${workerId} in ${sessionId}`);
  return JSON.parse(await readFile(p, 'utf8')) as Worker;
}

export async function loadWorkers(repo: string, sessionId: string): Promise<Worker[]> {
  const root = path.join(sessionDir(repo, sessionId), 'workers');
  if (!existsSync(root)) return [];
  const entries = await readdir(root, { withFileTypes: true });
  const out: Worker[] = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const p = path.join(root, e.name, 'worker.json');
    if (!existsSync(p)) continue;
    try {
      out.push(JSON.parse(await readFile(p, 'utf8')) as Worker);
    } catch {
      /* skip */
    }
  }
  return out.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
}

export function workerLogPath(repo: string, sessionId: string, workerId: string): string {
  return path.join(workerDir(repo, sessionId, workerId), 'log.txt');
}

export function emptyWorker(init: Pick<Worker, 'id' | 'sessionId' | 'branch' | 'worktree' | 'prompt' | 'files'>): Worker {
  return {
    ...init,
    status: 'queued',
    commits: 0,
    addedLines: 0,
    removedLines: 0,
    filesChanged: 0,
    strayFiles: [],
    costUsd: 0,
    hourBuckets: [],
  };
}
