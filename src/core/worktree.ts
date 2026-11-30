import path from 'node:path';
import { mkdir, rm } from 'node:fs/promises';
import { exec, execOk } from './shell.js';
import { ShiftError } from '../util/log.js';
import { worktreesRoot } from './config.js';

/**
 * git worktree is the only real isolation primitive that ships with every
 * developer's machine. Each worker gets a physical checkout, so two agents
 * writing the same file is not a locking problem — it is a non-event.
 */

export interface WorktreeRef {
  dir: string;
  branch: string;
}

export async function isGitRepo(repo: string): Promise<boolean> {
  const r = await exec('git', ['rev-parse', '--is-inside-work-tree'], { cwd: repo });
  return r.code === 0 && r.stdout.trim() === 'true';
}

export async function currentBranch(repo: string): Promise<string> {
  return execOk('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: repo });
}

export async function headCommit(repo: string, ref = 'HEAD'): Promise<string> {
  return execOk('git', ['rev-parse', ref], { cwd: repo });
}

/** Refuse to run on a dirty tree: a shift must start from a known commit. */
export async function assertClean(repo: string, allowDirty = false): Promise<void> {
  if (allowDirty) return;
  const r = await exec('git', ['status', '--porcelain'], { cwd: repo });
  if (r.code !== 0) throw new ShiftError('git status failed', r.stderr.trim());
  const dirty = r.stdout.trim();
  if (dirty.length > 0) {
    const lines = dirty.split('\n').slice(0, 5);
    throw new ShiftError(
      `working tree is dirty (${dirty.split('\n').length} file(s))`,
      `Commit or stash first, or pass --allow-dirty.\n  ${lines.join('\n  ')}`,
    );
  }
}

export function worktreePath(repo: string, workerId: string): string {
  return path.join(worktreesRoot(repo), workerId);
}

/**
 * Create a detached-but-tracked branch per worker off `baseCommit`.
 * Idempotent: re-creating an existing worktree is a no-op only when the branch matches.
 */
export async function addWorktree(repo: string, workerId: string, branch: string, baseCommit: string): Promise<WorktreeRef> {
  const dir = worktreePath(repo, workerId);
  await mkdir(path.dirname(dir), { recursive: true });

  // Clean slate: `git worktree add` refuses an existing dir.
  await rm(dir, { recursive: true, force: true });
  await exec('git', ['worktree', 'prune'], { cwd: repo });

  const existing = await exec('git', ['rev-parse', '--verify', '--quiet', branch], { cwd: repo });
  if (existing.code === 0) {
    // Branch left over from a previous run — reuse it at the same commit.
    const r = await exec('git', ['worktree', 'add', '--force', dir, branch], { cwd: repo });
    if (r.code !== 0) throw new ShiftError(`cannot attach worktree for ${workerId}`, r.stderr.trim());
    return { dir, branch };
  }

  const r = await exec('git', ['worktree', 'add', '-b', branch, dir, baseCommit], { cwd: repo });
  if (r.code !== 0) {
    throw new ShiftError(`cannot create worktree for ${workerId}`, r.stderr.trim());
  }
  return { dir, branch };
}

export async function removeWorktree(repo: string, workerId: string): Promise<void> {
  const dir = worktreePath(repo, workerId);
  await exec('git', ['worktree', 'remove', '--force', dir], { cwd: repo });
  await rm(dir, { recursive: true, force: true });
  await exec('git', ['worktree', 'prune'], { cwd: repo });
}

export async function listWorktrees(repo: string): Promise<{ path: string; branch: string; head: string }[]> {
  const out = await execOk('git', ['worktree', 'list', '--porcelain'], { cwd: repo });
  const blocks = out.split(/\r?\n\r?\n/).filter(Boolean);
  return blocks.map((b) => {
    const get = (k: string) => b.split(/\r?\n/).find((l) => l.startsWith(k))?.slice(k.length).trim() ?? '';
    return { path: get('worktree '), branch: get('branch ').replace('refs/heads/', ''), head: get('HEAD ') };
  });
}

/** Files the worker changed relative to the shift base commit. */
export async function changedFiles(dir: string, baseCommit: string): Promise<string[]> {
  const r = await exec('git', ['diff', '--name-only', baseCommit], { cwd: dir });
  if (r.code !== 0) return [];
  return r.stdout
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface DiffStat {
  added: number;
  removed: number;
  files: number;
  commits: number;
}

export async function diffStat(dir: string, baseCommit: string): Promise<DiffStat> {
  const numstat = await exec('git', ['diff', '--numstat', baseCommit], { cwd: dir });
  let added = 0;
  let removed = 0;
  let files = 0;
  if (numstat.code === 0) {
    for (const line of numstat.stdout.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const [a, d] = line.split('\t');
      if (a === '-' || d === '-') continue; // binary
      added += Number(a) || 0;
      removed += Number(d) || 0;
      files += 1;
    }
  }
  const log = await exec('git', ['rev-list', '--count', `${baseCommit}..HEAD`], { cwd: dir });
  const commits = log.code === 0 ? Number(log.stdout.trim()) || 0 : 0;
  return { added, removed, files, commits };
}

/**
 * Per-hour commit timeline for the autonomy-cliff telemetry.
 * Returns commit timestamps (epoch seconds) so the supervisor can bucket them.
 */
export async function commitTimestamps(dir: string, baseCommit: string): Promise<number[]> {
  const r = await exec('git', ['log', '--format=%ct', `${baseCommit}..HEAD`], { cwd: dir });
  if (r.code !== 0) return [];
  return r.stdout
    .split(/\r?\n/)
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
}

/** Look for commits whose message signals the agent undoing itself. */
export async function revertCount(dir: string, baseCommit: string): Promise<number> {
  const r = await exec('git', ['log', '--format=%s', `${baseCommit}..HEAD`], { cwd: dir });
  if (r.code !== 0) return 0;
  const patterns = [/^revert\b/i, /\brevert\b/i, /^undo\b/i, /rollback/i, /revert(?:ing)? (?:my|the) (?:own )?change/i];
  return r.stdout.split(/\r?\n/).filter((s) => patterns.some((p) => p.test(s.trim()))).length;
}

export async function mergeBranch(repo: string, branch: string, into: string): Promise<{ ok: boolean; conflicts: string[]; message: string }> {
  const co = await exec('git', ['checkout', into], { cwd: repo });
  if (co.code !== 0) return { ok: false, conflicts: [], message: co.stderr.trim() };

  const r = await exec('git', ['merge', '--no-ff', '--no-edit', branch], { cwd: repo });
  if (r.code === 0) return { ok: true, conflicts: [], message: 'fast-forward disabled, merge commit created' };

  const status = await exec('git', ['diff', '--name-only', '--diff-filter=U'], { cwd: repo });
  const conflicts = status.stdout
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  return { ok: false, conflicts, message: r.stdout.trim() || r.stderr.trim() };
}

export async function abortMerge(repo: string): Promise<void> {
  await exec('git', ['merge', '--abort'], { cwd: repo });
}
