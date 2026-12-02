import os from 'node:os';
import path from 'node:path';
import { open, stat } from 'node:fs/promises';
import { addWorktree, headCommit } from '../core/worktree.js';
import { execOk } from '../core/shell.js';
import { git, gitExclusions, withGitSnapshot } from '../core/git-index.js';
import { fail, type StoredSession } from './protocol.js';
async function rootOf(dir: string) {
  try {
    return (await git(dir, ['rev-parse', '--show-toplevel'])).trimEnd();
  } catch (e) {
    if (/not a git repository/i.test(String((e as { stderr?: string }).stderr))) return null;
    throw e;
  }
}
async function baseOf(dir: string) {
  try {
    return await headCommit(dir);
  } catch (e) {
    // An unborn branch has a symbolic HEAD and a missing branch ref.
    const ref = (await git(dir, ['symbolic-ref', 'HEAD'])).trim();
    try {
      await git(dir, ['show-ref', '--verify', '--quiet', ref]);
      throw e;
    } catch (noRef) {
      if ((noRef as { code?: number }).code !== 1) throw noRef;
    }
    return execOk('git', ['mktree'], { cwd: dir, input: '' });
  }
}
async function clean(dir: string) {
  const result = await git(dir, [
    'status',
    '--porcelain=v1',
    '-z',
    '--untracked-files=all',
    '--',
    '.',
    ...gitExclusions,
  ]);
  if (result) fail(409, 'dirty_workspace', '原工作区已有改动，请先处理。隔离区中的改动会保留。');
}
export async function isolate(dir: string, id: string) {
  const top = await rootOf(dir);
  if (!top || path.relative(top, dir) !== '')
    fail(409, 'git_root_required', '隔离模式需要选择有提交记录的 Git 仓库根目录。');
  await clean(dir);
  const originalRef = (await git(dir, ['symbolic-ref', 'HEAD'])).trim();
  const baseline = await headCommit(dir);
  const tree = await addWorktree(dir, id, 'shift/task-' + id, baseline);
  return { executionPath: tree.dir, baseline, originalRef };
}
interface Diff {
  isGit: boolean;
  files: { path: string; status: string; from?: string }[];
  patch: string;
  truncated: boolean;
  baseline: string | null;
  comparisonRef: string | null;
}
const empty: Diff = {
  isGit: false, files: [], patch: '', truncated: false, baseline: null, comparisonRef: null,
};
const diffArgs = ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '--find-renames'];
export async function resolveReviewBase(s: StoredSession, ref: string | null) {
  if (s.mode === 'isolated') fail(409, 'isolated_baseline', '隔离任务沿用创建时的 Git 基线。');
  if (!s.executionPath || !(await rootOf(s.executionPath)))
    fail(409, 'git_required', '请先关联本地 Git 目录。');
  if (ref === null) return null;
  try {
    const commit = await git(s.executionPath, [
      'rev-parse', '--verify', '--quiet', '--end-of-options', ref + '^{commit}',
    ]);
    return commit.trim();
  } catch (e) {
    if ((e as { code?: number }).code === 1)
      fail(400, 'invalid_git_ref', '找不到指定的 Git 提交或分支。');
    throw e;
  }
}
export async function diff(s: StoredSession, tmp = os.tmpdir()): Promise<Diff> {
  const dir = s.executionPath;
  if (!dir || !(await rootOf(dir))) return { ...empty };
  const base = s.baseline || (await baseOf(dir));
  return withGitSnapshot(dir, base, tmp, async (tree, temp, env) => {
    const names = (
      await git(dir, [...diffArgs, '--relative', '--name-status', '-z', base, tree, '--', '.'], env)
    ).split('\0');
    const files: Diff['files'] = [];
    for (let i = 0; i < names.length && names[i]; ) {
      const status = names[i++]!,
        previous = names[i++]!;
      const moved = /^[RC]/.test(status);
      const file = moved ? names[i++]! : previous;
      files.push({ path: file, status, ...(moved ? { from: previous } : {}) });
    }
    const output = path.join(temp, 'view.patch');
    await git(dir, [...diffArgs, '--relative', '--output=' + output, base, tree, '--', '.'], env);
    const size = (await stat(output)).size;
    const file = await open(output, 'r');
    let patch: string;
    try {
      const bytes = Buffer.alloc(Math.min(size, 450000));
      await file.read(bytes, 0, bytes.length, 0);
      patch = bytes.toString('utf8');
    } finally {
      await file.close();
    }
    return {
      isGit: true, files, patch, truncated: size > 450000,
      baseline: base + ':' + tree, comparisonRef: s.baseline,
    };
  });
}
export async function apply(
  s: StoredSession,
  expected: string,
  tmp: string,
  intent: { originalRef: string; pending: string | null },
  recordIntent: () => void,
) {
  if (s.mode !== 'isolated' || !s.baseline || !s.workspacePath || !s.executionPath)
    fail(409, 'isolated_required', '此会话没有独立的 Git 工作区。');
  if (s.applied === expected) return { applied: true };
  const dir = s.executionPath,
    original = s.workspacePath,
    base = s.baseline;
  return withGitSnapshot(dir, base, tmp, async (tree, temp, env) => {
    if (expected !== base + ':' + tree) fail(409, 'stale_patch', '补丁已更新，请重新审阅。');
    if ((await headCommit(original)) !== base) fail(409, 'moved_base', '原分支基线已改变。');
    if ((await git(original, ['symbolic-ref', 'HEAD'])).trim() !== intent.originalRef)
      fail(409, 'moved_branch', '原工作区已经切换分支。');
    if (intent.pending === expected) {
      const staged = (await git(original, ['write-tree'])).trim();
      if (
        staged === tree &&
        (await withGitSnapshot(original, base, tmp, async (current) => current === tree))
      )
        return { applied: true };
    }
    await clean(original);
    const patch = path.join(temp, 'apply.patch');
    await git(
      dir,
      [...diffArgs, '--binary', '--full-index', '--output=' + patch, base, tree, '--', '.'],
      env,
    );
    if (!(await stat(patch)).size) fail(409, 'empty_patch', '没有可以应用的改动。');
    await git(original, ['apply', '--check', '--index', '--binary', '--', patch]);
    recordIntent();
    await git(original, ['apply', '--index', '--binary', '--', patch]);
    return { applied: true };
  });
}
