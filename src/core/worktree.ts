import path from 'node:path';
import os from 'node:os';
import { git, withGitSnapshot } from './git-index.js';
import { lstat, mkdir, readFile, realpath } from 'node:fs/promises';
import { exec, execOk } from './shell.js';
import { ShiftError } from '../util/log.js';
import { worktreesRoot } from './config.js';

/**
 * Workers edit separate checkouts and share the repository's Git object store.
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
  return execOk('git', ['rev-parse', '--verify', '--end-of-options', ref + '^{commit}'], { cwd: repo });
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

export function worktreePath(repo: string, workerId: string, dataDir?: string): string {
  if (!workerId || /[<>:"/\\|?*\x00-\x1f]|[ .]$/u.test(workerId) ||
      /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(workerId)) {
    throw new ShiftError('worker ID must be a single valid directory name');
  }
  return path.resolve(worktreesRoot(repo, dataDir), workerId);
}

async function directoryExists(dir: string): Promise<boolean> {
  try {
    const entry = await lstat(dir);
    if (entry.isDirectory() && !entry.isSymbolicLink()) return true;
    throw new ShiftError('expected a directory, found a file or link: ' + dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw err;
  }
}

async function gitPath(repo: string, option: string): Promise<string> {
  const result = await exec('git', ['rev-parse', '--path-format=absolute', option], { cwd: repo, throwOnError: true });
  return realpath(result.stdout.replace(/\r?\n$/, ''));
}

async function locateWorktree(repo: string, workerId: string, dataDir?: string) {
  const root = await realpath(repo);
  if (path.relative(root, await gitPath(root, '--show-toplevel')) !== '') {
    throw new ShiftError('select the root directory of the Git repository');
  }
  const dir = worktreePath(root, workerId, dataDir);
  const present = await directoryExists(path.dirname(dir)) && await directoryExists(dir);
  const worktrees = await listWorktrees(root);
  const entry = worktrees.find(w => path.relative(w.path, dir) === '');
  if (entry && (!present || entry === worktrees[0] || !entry.branch)) {
    throw new ShiftError('worker checkout is missing, detached, or the primary worktree: ' + dir);
  }
  if (present && !entry) throw new ShiftError('directory already exists outside the Git worktree registry: ' + dir);
  const source = worktrees.find(w => path.relative(w.path, root) === '');
  return { dir, entry, sourceHead: source?.head };
}

/** A per-worktree ref atomically records the assignment outside the checkout. */
export async function verifyOwner(repo: string, dir: string, workerId: string, branch: string, baseCommit?: string): Promise<void> {
  // rev-parse emits an empty prefix only at the checkout root. Keep the
  // entire admin path (including possible newlines) before the two last fields.
  const [common, registration] = await Promise.all([
    gitPath(repo, '--git-common-dir'),
    git(dir, ['rev-parse', '--path-format=absolute', '--absolute-git-dir', '--show-prefix',
      '--symbolic-full-name', '--verify', '--end-of-options', 'HEAD']),
  ]);
  const record = /^([\s\S]+)\n\n([^\n]+)\n$/.exec(registration);
  if (!record || path.relative(dir, await realpath(dir)) !== '')
    throw new ShiftError('checkout does not belong to this repository: ' + dir);
  const admin = await realpath(record[1]!);
  if (path.relative(path.join(common, 'worktrees'), path.dirname(admin)) !== '')
    throw new ShiftError('checkout does not belong to this repository: ' + dir);
  const backlink = await readFile(path.join(admin, 'gitdir'), 'utf8');
  const target = await realpath(path.resolve(admin, backlink.replace(/\r?\n$/, '')));
  if (path.relative(target, path.join(dir, '.git')) !== '' || record[2] !== 'refs/heads/' + branch) {
    throw new ShiftError('worker checkout registration or branch has changed: ' + dir);
  }
  const ownerRef = 'refs/worktree/shift-owner';
  const lookup = ['rev-parse', '--verify', '--quiet', ownerRef];
  let stored = await exec('git', lookup, { cwd: dir });
  if (stored.code === 1 && baseCommit !== undefined) {
    const id = await execOk('git', ['hash-object', '-w', '--stdin'], {
      cwd: dir, input: JSON.stringify({ workerId, branch, baseCommit }),
    });
    const claim = await exec('git', ['update-ref', ownerRef, id, '0'.repeat(id.length)], { cwd: dir });
    if (claim.code === 0) return;
    // A concurrent reopen may already have claimed the same checkout.
    stored = await exec('git', lookup, { cwd: dir });
    if (stored.code !== 0) throw new ShiftError('could not register worker checkout', claim.stderr.trim());
  }
  if (stored.code !== 0) {
    throw new ShiftError('cannot confirm ownership of worker checkout: ' + dir,
      stored.stderr.trim() || 'Reopen a legacy checkout with its original worker ID and branch before removing it.');
  }
  const data = await execOk('git', ['cat-file', 'blob', stored.stdout.trim()], { cwd: dir });
  let owner;
  try {
    owner = JSON.parse(data) as { workerId: string; branch: string; baseCommit: string } | null;
  } catch {
    throw new ShiftError('invalid worker checkout registration: ' + dir);
  }
  if (owner?.workerId !== workerId || owner.branch !== branch || typeof owner.baseCommit !== 'string') {
    throw new ShiftError('worker checkout registration does not match: ' + dir);
  }
  if (baseCommit !== undefined && owner.baseCommit !== baseCommit) {
    throw new ShiftError('worker checkout was created from a different base commit: ' + dir);
  }
}

/** A retry resumes the registered branch, including its unpublished edits. */
export async function addWorktree(repo: string, workerId: string, branch: string, baseCommit: string, dataDir?: string): Promise<WorktreeRef> {
  const { dir, entry, sourceHead } = await locateWorktree(repo, workerId, dataDir);
  if (await execOk('git', ['check-ref-format', '--branch', branch], { cwd: repo }) !== branch) {
    throw new ShiftError('expected a literal local branch name');
  }
  if (entry && entry.branch !== branch) throw new ShiftError('worker checkout is already on branch ' + entry.branch);
  // The worktree registry already supplied the exact source HEAD. Other refs,
  // older bases and unborn worktrees still require normal commit resolution.
  const base = sourceHead && sourceHead === baseCommit && !/^0+$/.test(sourceHead)
    ? sourceHead : await headCommit(repo, baseCommit);
  const ref = 'refs/heads/' + branch;
  const existing = await exec('git', ['show-ref', '--verify', '--quiet', ref], { cwd: repo });
  if (existing.code > 1) throw new ShiftError('cannot resolve worker branch', existing.stderr.trim());
  if (entry && existing.code !== 0) throw new ShiftError('registered worker branch is missing: ' + branch);
  if (existing.code === 0 && !entry && await headCommit(repo, ref) !== base) {
    throw new ShiftError('existing branch tip differs from the requested base: ' + branch,
      'Choose an unused worker branch or explicitly select its existing tip as the new task base.');
  }
  if (entry) {
    const ancestry = await exec('git', ['merge-base', '--is-ancestor', base, ref], { cwd: repo });
    if (ancestry.code !== 0) {
      throw new ShiftError('worker branch does not contain the requested base commit', ancestry.stderr.trim());
    }
  }
  if (!entry) {
    await mkdir(path.dirname(dir), { recursive: true });
    await directoryExists(path.dirname(dir));
    const args = existing.code === 0 ? [dir, branch] : ['-b', branch, dir, base];
    await execOk('git', ['worktree', 'add', ...args], { cwd: repo });
  }
  await verifyOwner(repo, dir, workerId, branch, base);
  return { dir, branch };
}

export async function removeWorktree(
  repo: string,
  workerId: string,
  options?: { force?: boolean; dataDir?: string },
): Promise<void> {
  const { dir, entry } = await locateWorktree(repo, workerId, options?.dataDir);
  if (!entry) return;
  await verifyOwner(repo, dir, workerId, entry.branch);
  if (!options?.force) {
    const status = await exec('git', ['status', '--porcelain=v1', '-z', '--ignored=matching',
      '--untracked-files=normal', '--ignore-submodules=none'], { cwd: dir, throwOnError: true });
    if (status.stdout) throw new ShiftError('worker checkout still contains local changes or files: ' + dir);
  }
  await execOk('git', ['worktree', 'remove', ...(options?.force ? ['--force'] : []), dir], { cwd: repo });
}

export async function listWorktrees(repo: string): Promise<{ path: string; branch: string; head: string }[]> {
  const result = await exec('git', ['worktree', 'list', '--porcelain', '-z'], { cwd: repo, throwOnError: true });
  return result.stdout.split('\0\0').filter(Boolean).map(block => {
    const fields = block.split('\0');
    const get = (key: string) => fields.find(field => field.startsWith(key))?.slice(key.length) ?? '';
    return { path: get('worktree '), branch: get('branch refs/heads/'), head: get('HEAD ') };
  });
}

/** Files the worker changed relative to the shift base commit. */
export async function changedFiles(dir: string, baseCommit: string): Promise<string[]> {
  const root = await gitPath(dir, '--show-toplevel');
  const base = await headCommit(root, baseCommit);
  const options = { cwd: root, throwOnError: true };
  const tracked = await exec('git', [
    'diff', '--name-only', '--no-renames', '--no-relative', '--ignore-submodules=none', '-z', base, '--',
  ], options);
  const untracked = await exec('git', ['ls-files', '--others', '--exclude-standard', '--full-name', '-z', '--'], options);
  return [...new Set([...tracked.stdout.split('\0'), ...untracked.stdout.split('\0')].filter(Boolean))];
}

export interface DiffStat {
  added: number;
  removed: number;
  files: number;
  commits: number;
}

export async function diffStat(dir: string, baseCommit: string): Promise<DiffStat> {
  const root = await gitPath(dir, '--show-toplevel');
  const base = await headCommit(root, baseCommit);
  return withGitSnapshot(root, base, os.tmpdir(), async (tree, _temp, env) => {
    const output = await git(root, ['diff', '--numstat', '--find-renames', '-z', base, tree, '--'], env);
    const fields = output.split('\0');
    let added = 0, removed = 0, files = 0;
    for (let i = 0; i < fields.length && fields[i]; i++) {
      const match = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(fields[i]!);
      if (!match) throw new ShiftError('malformed Git numstat record');
      if (match[1] !== '-') added += Number(match[1]);
      if (match[2] !== '-') removed += Number(match[2]);
      if (!match[3]) i += 2; // A rename stores its old and new paths in the next two NUL fields.
      files++;
    }
    const commits = Number((await git(root, ['rev-list', '--count', base + '..HEAD'])).trim());
    return { added, removed, files, commits };
  });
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
