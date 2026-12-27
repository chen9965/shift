import os from 'node:os';
import path from 'node:path';
import { lstat, mkdir, mkdtemp, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { worktreesRoot } from '../core/config.js';
import {
  addWorktree,
  headCommit,
  listWorktrees,
  removeWorktree,
  verifyOwner,
  worktreePath,
} from '../core/worktree.js';
import { execOk } from '../core/shell.js';
import { diffArgs, git, gitBlob, gitExclusions, snapshotChanges, snapshotPreview, withGitSnapshot, type SnapshotFile } from '../core/git-index.js';
import { ShiftError } from '../util/log.js';
import { fail, reason, type StoredSession } from './protocol.js';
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
// Read the top level, commit and symbolic ref in a single Git process per
// checkout. An unborn branch has no revision, a detached checkout has no
// refs/heads/ name. Only the final fields are delimited (paths can contain LF).
export async function workspaceHead(dir: string) {
  let raw: string;
  try {
    raw = await git(dir, ['rev-parse', '--show-toplevel', '--revs-only', 'HEAD^{commit}', '--symbolic-full-name', 'HEAD']);
  } catch (error) {
    if (/not a git repository/i.test(String((error as { stderr?: string }).stderr))) return null;
    throw error;
  }
  const record = /^([\s\S]+)\n([a-f0-9]{40}|[a-f0-9]{64})\n([^\n]+)\n$/.exec(raw);
  if (!record || path.relative(record[1]!, dir)) return null;
  const originalRef = record[3]!.startsWith('refs/heads/') ? record[3]! : null;
  return { baseline:record[2]!, originalRef };
}

export async function canIsolate(dir: string) {
  try {
    if (!(await workspaceHead(dir))?.originalRef) return false;
    await clean(dir);
    return true;
  } catch (error) {
    const code=(error as {code?:string|number}).code;
    if (code === 1 || code === 'ENOENT' || code === 'dirty_workspace') return false;
    throw error;
  }
}
export async function branchName(dir: string): Promise<string> {
  try {
    const ref = (await git(dir, ['symbolic-ref', '--quiet', 'HEAD'])).trim();
    if (ref.startsWith('refs/heads/')) return ref;
  } catch (error) {
    if ((error as { code?: number }).code !== 1) throw error;
  }
  fail(409, 'moved_branch', '原工作区未检出本地分支，请切回原分支后重试。');
}
export async function isolate(dir: string, id: string, dataDir?: string) {
  const head = await workspaceHead(dir);
  if (!head) fail(409, 'git_root_required', '隔离模式需要选择有提交记录的 Git 仓库根目录。');
  const { baseline, originalRef } = head;
  if (!originalRef) fail(409, 'moved_branch', '原工作区未检出本地分支，请切回原分支后重试。');
  await clean(dir);
  const tree = await addWorktree(dir, id, 'shift/task-' + id, baseline, dataDir);
  return { executionPath: tree.dir, baseline, originalRef };
}
interface Diff {
  isGit: boolean;
  files: SnapshotFile[];
  patch: string;
  truncated: boolean;
  baseline: string | null;
  comparisonRef: string | null;
}
const empty: Diff = {
  isGit: false, files: [], patch: '', truncated: false, baseline: null, comparisonRef: null,
};
function touchedFiles(entries: Diff['files']): string[] {
  const seen = new Set<string>();
  for (const entry of entries) {
    if (entry.from) seen.add(entry.from);
    seen.add(entry.path);
  }
  return [...seen].sort();
}
async function snapshotFiles(dir: string, base: string, tree: string, env?: NodeJS.ProcessEnv) {
  return touchedFiles(await snapshotChanges(dir, base, tree, env));
}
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
    const files = await snapshotChanges(dir, base, tree, env);
    const preview = await snapshotPreview(dir, base, tree, temp, env, 450000);
    return {
      isGit: true, files, ...preview,
      baseline: base + ':' + tree, comparisonRef: s.baseline,
    };
  });
}
export async function previewChange(s: StoredSession, file: string, expected: string, tmp: string) {
  const dir = s.executionPath;
  if (!dir || !file || file.length > 4096 || /[\\:\x00-\x1f]/.test(file) || file.split('/').some(p => !p || p === '.' || p === '..'))
    fail(400, 'change_file', '请选择改动中的文件。');
  if (!expected || !(await rootOf(dir))) fail(409, 'git_required', '这份改动需要 Git 工作目录。');
  if (path.relative(dir, await realpath(dir)) !== '') fail(409, 'workspace_changed', '工作目录的位置已经改变。');
  const base = s.baseline || await baseOf(dir);
  return withGitSnapshot(dir, base, tmp, async (tree, _, env) => {
    if (base + ':' + tree !== expected) fail(409, 'stale_patch', '改动已经更新，请刷新后再预览。');
    const literal = ':(literal)' + file;
    const changed = await git(dir, [...diffArgs, '--name-only', '--relative', '-z', '--diff-filter=ACMRT', base, tree, '--', literal], env);
    if (!changed.split('\0').includes(file)) fail(404, 'change_file', '此文件不在本次改动中。');
    const index = await git(dir, ['ls-files','--stage','-z','--',literal], env);
    const blob = /^100(?:644|755) ([0-9a-f]{40,64}) 0\t/.exec(index)?.[1];
    if (!blob) fail(415, 'preview_type', '此项改动没有可预览的普通文件。');
    const size = Number(await git(dir, ['cat-file','-s',blob], env));
    const limit = 2 * 1024 * 1024;
    if (!Number.isSafeInteger(size) || size < 0 || size > limit) fail(413, 'preview_size', '当前支持预览 2 MiB 以内的文件。');
    const bytes = await gitBlob(dir, blob, env, limit);
    const header = bytes.subarray(0,12);
    const image = header.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')) ? 'png'
      : header.subarray(0,3).equals(Buffer.from([255,216,255])) ? 'jpeg'
      : ['GIF87a','GIF89a'].includes(header.toString('ascii',0,6)) ? 'gif'
      : header.toString('ascii',0,4) === 'RIFF' && header.toString('ascii',8,12) === 'WEBP' ? 'webp' : null;
    if (image) return { path:file, bytes:size, image:'data:image/' + image + ';base64,' + bytes.toString('base64') };
    if (!bytes.includes(0)) {
      try { return { path:file, bytes:size, text:new TextDecoder('utf-8',{fatal:true}).decode(bytes) }; } catch { /* Unsupported text encoding. */ }
    }
    fail(415, 'preview_type', '这个二进制格式暂时没有预览器。');
  });
}

export interface ApplyOptions {
  acceptedIndexTree?: string | null;
  appliedFiles?: string[];
  candidateFiles?: string[];
}

export interface ApplyResult {
  applied: true;
  indexTree: string;
  files: string[];
}

export interface DiffOverlap {
  overlaps: { path: string; sessionIds: string[] }[];
  bySession: Record<string, string[]>;
}

const stagedOnlyCodes = new Set(['M', 'A', 'D', 'R', 'C', 'T']);

async function inspectWorkspace(dir: string) {
  const result = await git(dir, [
    'status',
    '--porcelain=v1',
    '-z',
    '--untracked-files=all',
    '--',
    '.',
    ...gitExclusions,
  ]);
  if (!result) return { clean: true, hasUnstagedOrUntracked: false };
  const parts = result.split('\0');
  let hasStaged = false;
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i]!;
    if (!entry) continue;
    if (entry.length < 4 || entry[2] !== ' ') {
      return { clean: false, hasUnstagedOrUntracked: true };
    }
    const x = entry[0]!;
    const y = entry[1]!;
    if (x === 'R' || x === 'C') i++; // Skip NUL-terminated original path for staged rename/copy.
    if (!stagedOnlyCodes.has(x) || y !== ' ') {
      return { clean: false, hasUnstagedOrUntracked: true };
    }
    hasStaged = true;
  }
  return { clean: !hasStaged, hasUnstagedOrUntracked: false };
}

async function currentIndexTree(dir: string): Promise<string | null> {
  try {
    return (await git(dir, ['write-tree'])).trim() || null;
  } catch {
    return null;
  }
}

async function withScratchIndex<T>(
  repo: string,
  baseTree: string,
  tempDir: string,
  work: (env: NodeJS.ProcessEnv, scratch: string) => Promise<T>,
): Promise<T> {
  const scratch = await mkdtemp(path.join(tempDir, 'recover-'));
  try {
    const objects = path.join(scratch, 'objects');
    await mkdir(objects);
    const reference = (
      await git(repo, ['rev-parse', '--path-format=absolute', '--git-path', 'objects'])
    ).trimEnd();
    const env = {
      ...process.env,
      GIT_INDEX_FILE: path.join(scratch, 'index'),
      GIT_OBJECT_DIRECTORY: objects,
      GIT_ALTERNATE_OBJECT_DIRECTORIES: [reference, process.env.GIT_ALTERNATE_OBJECT_DIRECTORIES]
        .filter(Boolean)
        .join(path.delimiter),
    };
    await git(repo, ['read-tree', baseTree], env);
    return await work(env, scratch);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

async function previewPatchedTree(
  repo: string,
  baseTree: string,
  patchFile: string,
  tempDir: string,
): Promise<string | null> {
  try {
    return await withScratchIndex(repo, baseTree, tempDir, async (env) => {
      await git(repo, ['apply', '--cached', '--binary', '--', patchFile], env);
      return (await git(repo, ['write-tree'], env)).trim() || null;
    });
  } catch {
    return null;
  }
}

function patchConflictMessage(err: unknown): string {
  const stderr = typeof (err as { stderr?: unknown }).stderr === 'string'
    ? (err as { stderr: string }).stderr.trim()
    : '';
  const summary = stderr
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 3)
    .join('；');
  return summary ? `补丁与当前工作区冲突：${summary}` : '补丁与当前工作区冲突，无法应用。';
}

async function runGitApply(original: string, args: string[]) {
  try {
    await git(original, args);
  } catch (e) {
    if (typeof (e as { code?: unknown }).code === 'number') {
      fail(409, 'patch_conflict', patchConflictMessage(e));
    }
    throw e;
  }
}

export async function checkOriginal(dir: string, base: string, originalRef: string) {
  if ((await branchName(dir)) !== originalRef)
    fail(409, 'moved_branch', '原工作区已经切换分支，请切回原分支后重试。');
  const head = await git(dir, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']).catch(error => {
    if (error.code === 1) return '';
    throw error;
  });
  if (head.trim() !== base)
    fail(409, 'moved_base', '原分支基线已改变，请按当前提交重新审阅改动。');
}

function diverged(message: string): never {
  fail(409, 'applied_patch_diverged', message + '请检查原工作区和暂存区，重新审阅改动。');
}

// User-configured index flags can hide worktree edits even from a clean status.
// Only inspect paths this patch touches. Batch literal pathspecs for Windows.
async function checkVisiblePaths(dir:string, files:string[]) {
  let batch:string[] = [];
  let length = 0;
  const inspect = async () => {
    const entries = await git(dir, ['--literal-pathspecs','ls-files','-v','-z','--',...batch]);
    if (entries.split('\0').some(entry => /^[a-zS] /.test(entry)))
      fail(409, 'hidden_workspace_changes', '本次补丁涉及 Git 跳过检查的文件。请先核对工作区的文件和索引标记。');
  };
  for (const file of files) {
    if (batch.length && length + file.length > 10000) {
      await inspect();
      batch = [];
      length = 0;
    }
    batch.push(file);
    length += file.length + 4;
  }
  if (batch.length) await inspect();
}

// Older receipts have no per-session paths. The first patch's tree may still
// exist in Git even after cleanup. Otherwise require an exact isolated snapshot.
async function legacyPaths(s: StoredSession, base: string, tree: string, tmp: string) {
  try {
    return await snapshotFiles(s.workspacePath!, base, tree);
  } catch (error) {
    if ((error as { code?: number }).code !== 128 || !s.executionPath) throw error;
    return withGitSnapshot(s.executionPath, base, tmp, async (current, _, env) => {
      if (current !== tree) diverged('隔离区已变化，无法核实此前采纳的补丁。');
      return snapshotFiles(s.executionPath!, base, tree, env);
    });
  }
}

export async function verifyAppliedPatch(
  s: StoredSession,
  expected: string,
  tmp: string,
  originalRef: string,
  options?: ApplyOptions,
): Promise<ApplyResult> {
  const { workspacePath: original, baseline: base } = s;
  if (s.mode !== 'isolated' || !original || !base)
    fail(409, 'isolated_required', '此会话没有独立的 Git 工作区。');
  const tree = expected.startsWith(base + ':') ? expected.slice(base.length + 1) : '';
  const indexTree = options?.acceptedIndexTree ?? tree;
  const objectId = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
  if (s.applied !== expected || !objectId.test(tree) || !objectId.test(indexTree))
    diverged('采纳记录与当前补丁不符。');

  try {
    const top = await rootOf(original);
    if (!top || path.relative(top, original) !== '') diverged('原 Git 工作区的位置已改变。');
    await checkOriginal(original, base, originalRef);
    // A read-only comparison avoids writing a new tree into the real object store.
    const compareIndex = [
      'diff', '--cached', '--name-only', '--no-renames', '--no-ext-diff',
      '--ignore-submodules=none', '-z', indexTree, '--',
    ];
    if ((await inspectWorkspace(original)).hasUnstagedOrUntracked)
      diverged('原工作区存在未暂存的改动或新文件。');
    try {
      if (await git(original, compareIndex)) diverged('此前采纳的改动已撤销或暂存区已变化。');
    } catch (error) {
      if (options?.acceptedIndexTree || (error as { code?: number }).code !== 128) throw error;
      // A crash after staging may leave no tree object in the repository.
      // Compare the real index against a private snapshot of the working files.
      return await withGitSnapshot<ApplyResult>(original, base, tmp, async (current, _, env) => {
        const realIndex = { ...env, GIT_INDEX_FILE: process.env.GIT_INDEX_FILE };
        if (current !== tree || await git(original, compareIndex, realIndex))
          diverged('当前工作区或暂存区与此前采纳的补丁不符。');
        const files = await snapshotFiles(original, base, tree, env);
        if (!files.length) diverged('采纳记录中没有可核实的改动。');
        await checkVisiblePaths(original, files);
        return { applied: true, indexTree, files };
      });
    }

    let files: string[];
    if (tree === indexTree) {
      files = await snapshotFiles(original, base, tree);
    } else {
      // A later non-overlapping patch changes the aggregate tree. Reconstruct
      // this session alone from the accepted paths, including removed paths.
      const paths = options?.candidateFiles?.length ? options.candidateFiles : await legacyPaths(s, base, tree, tmp);
      if (!paths.length || paths.some(file => !file || file.includes('\0')))
        diverged('无法核实这份补丁的文件清单。');
      files = await withScratchIndex(original, base, tmp, async (env, scratch) => {
        const list = path.join(scratch, 'paths');
        await writeFile(list, paths.join('\0') + '\0');
        await git(original, [
          '--literal-pathspecs', 'restore', '--staged', '--source=' + indexTree,
          '--pathspec-from-file=' + list, '--pathspec-file-nul',
        ], env);
        if ((await git(original, ['write-tree'], env)).trim() !== tree)
          diverged('当前暂存的内容不再包含这份补丁的完整改动。');
        return snapshotFiles(original, base, tree, env);
      });
    }
    if (!files.length) diverged('采纳记录中没有可核实的改动。');
    await checkVisiblePaths(original, files);
    return { applied: true, indexTree, files };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | { code: number }).code;
    if (typeof code === 'number' || code === 'ENOENT' || code === 'ENOTDIR')
      diverged('原仓库或补丁快照不可用，无法核实此前采纳的改动。');
    throw error;
  }
}

export async function apply(
  s: StoredSession,
  expected: string,
  tmp: string,
  intent: { originalRef: string; pending: string | null },
  recordIntent: () => void,
  options?: ApplyOptions,
): Promise<ApplyResult> {
  if (s.applied === expected) return verifyAppliedPatch(s, expected, tmp, intent.originalRef, options);
  if (s.mode !== 'isolated' || !s.baseline || !s.workspacePath || !s.executionPath)
    fail(409, 'isolated_required', '此会话没有独立的 Git 工作区。');
  const dir = s.executionPath,
    original = s.workspacePath,
    base = s.baseline;
  return withGitSnapshot(dir, base, tmp, async (tree, temp, env) => {
    if (expected !== base + ':' + tree) fail(409, 'stale_patch', '补丁已更新，请重新审阅。');
    await checkOriginal(original, base, intent.originalRef);
    const files = await snapshotFiles(dir, base, tree, env);
    await checkVisiblePaths(original, files);
    let patchFile: string | null = null;
    const ensurePatch = async () => {
      if (patchFile) return patchFile;
      const target = path.join(temp, 'apply.patch');
      await git(
        dir,
        [...diffArgs, '--binary', '--full-index', '--output=' + target, base, tree, '--', '.'],
        env,
      );
      patchFile = target;
      return target;
    };
    if (intent.pending === expected) {
      const staged = await currentIndexTree(original);
      if (staged) {
        if (
          staged === tree &&
          (await withGitSnapshot(original, base, tmp, async (current) => current === tree))
        )
          return { applied: true, indexTree: staged, files };
        if (options?.acceptedIndexTree && staged !== options.acceptedIndexTree) {
          const candidatePatch = await ensurePatch();
          if ((await stat(candidatePatch)).size > 0) {
            const expectedStacked = await previewPatchedTree(
              original,
              options.acceptedIndexTree,
              candidatePatch,
              temp,
            );
            if (
              expectedStacked &&
              staged === expectedStacked &&
              (await withGitSnapshot(
                original,
                base,
                tmp,
                async (current) => current === expectedStacked,
              ))
            )
              return { applied: true, indexTree: staged, files };
          }
        }
      }
    }
    const ws = await inspectWorkspace(original);
    if (ws.hasUnstagedOrUntracked)
      fail(409, 'dirty_workspace', '原工作区已有改动，请先处理。隔离区中的改动会保留。');
    let stacked = false;
    if (!ws.clean) {
      const staged = await currentIndexTree(original);
      if (!options?.acceptedIndexTree || !staged || staged !== options.acceptedIndexTree)
        fail(409, 'dirty_workspace', '原工作区已有改动，请先处理。隔离区中的改动会保留。');
      stacked = true;
    }
    if (stacked && options?.appliedFiles?.length) {
      const prior = new Set(options.appliedFiles);
      const overlaps = files.filter((file) => prior.has(file));
      if (overlaps.length)
        fail(409, 'patch_conflict', `补丁与此前已采纳的改动存在文件重叠：${overlaps.join('、')}`);
    }
    const patch = await ensurePatch();
    if (!(await stat(patch)).size) fail(409, 'empty_patch', '没有可以应用的改动。');
    // A user can restore the exact bytes with a new timestamp. Status runs with
    // --no-optional-locks, so refresh the cached file stats before apply --index.
    // Do not pass paths here: update-index with paths would stage user changes.
    await runGitApply(original, ['update-index', '--refresh']);
    await runGitApply(original, ['apply', '--check', '--index', '--binary', '--', patch]);
    recordIntent();
    await runGitApply(original, ['apply', '--index', '--binary', '--', patch]);
    const indexTree = (await git(original, ['write-tree'])).trim();
    return { applied: true, indexTree, files };
  });
}

async function sessionChangedFiles(s: StoredSession, tmp: string): Promise<string[]> {
  const dir = s.executionPath;
  if (!dir) return [];
  try {
    if (!(await rootOf(dir))) return [];
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return [];
    throw e;
  }
  const base = s.baseline || (await baseOf(dir));
  return withGitSnapshot(dir, base, tmp, async (tree, _temp, env) =>
    snapshotFiles(dir, base, tree, env),
  );
}

export async function diffOverlap(
  sessions: StoredSession[],
  tmp = os.tmpdir(),
): Promise<DiffOverlap> {
  const unique: StoredSession[] = [];
  const seenSessions = new Set<string>();
  for (const s of sessions) {
    if (seenSessions.has(s.id)) continue;
    seenSessions.add(s.id);
    unique.push(s);
  }
  const entries = await Promise.all(
    unique.map(async (s) => [s.id, await sessionChangedFiles(s, tmp)] as const),
  );
  const bySession: Record<string, string[]> = {};
  const byFile = new Map<string, string[]>();
  for (const [sessionId, files] of entries) {
    bySession[sessionId] = files;
    for (const file of files) {
      let list = byFile.get(file);
      if (!list) {
        list = [];
        byFile.set(file, list);
      }
      list.push(sessionId);
    }
  }
  const overlaps = [...byFile.entries()]
    .filter(([, sessionIds]) => sessionIds.length > 1)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([filePath, sessionIds]) => ({ path: filePath, sessionIds }));
  return { overlaps, bySession };
}

export async function cleanupWorktree(
  workspacePath: string,
  executionPath: string,
  options?: { force?: boolean; dataDir?: string; sessionId?: string },
): Promise<{ removed: boolean }> {
  if (!workspacePath || !executionPath)
    fail(409, 'unmanaged_worktree', '缺少工作区或隔离目录路径。');
  let targetStat;
  try {
    targetStat = await lstat(executionPath);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { removed: false };
    throw e;
  }
  if (targetStat.isSymbolicLink() || !targetStat.isDirectory())
    fail(409, 'unmanaged_worktree', '目标路径不是受管的隔离工作区目录。');

  let repoRoot: string;
  try {
    repoRoot = await realpath(workspacePath);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT')
      fail(409, 'unmanaged_worktree', '原工作区目录不存在。');
    throw e;
  }
  const top = await rootOf(repoRoot);
  if (!top || path.relative(await realpath(top), repoRoot) !== '')
    fail(409, 'unmanaged_worktree', '原工作区不是有效的 Git 仓库根目录。');

  const execReal = await realpath(executionPath);
  if (path.relative(repoRoot, execReal) === '')
    fail(409, 'unmanaged_worktree', '不能清理原仓库根目录。');

  // The persisted path never grants ownership. Only the store and the legacy repo-local
  // root can own a checkout, and a session must not remove another session's directory.
  const parent = path.dirname(execReal);
  const legacy = path.relative(worktreesRoot(repoRoot), parent) === '';
  const dataDir = legacy ? undefined : options?.dataDir;
  const managedDir = worktreesRoot(repoRoot, dataDir);
  if (path.relative(managedDir, parent) !== '')
    fail(409, 'unmanaged_worktree', '目标目录不在 Shift 受管隔离目录下。');
  let managedStat;
  try {
    managedStat = await lstat(managedDir);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT')
      fail(409, 'unmanaged_worktree', '目标目录不在 Shift 受管隔离目录下。');
    throw e;
  }
  if (managedStat.isSymbolicLink() || !managedStat.isDirectory())
    fail(409, 'unmanaged_worktree', '隔离工作区根目录无效。');

  const managedReal = await realpath(managedDir);
  const workerId = path.relative(managedReal, execReal);
  if (
    !workerId ||
    (options?.sessionId !== undefined && workerId !== options.sessionId) ||
    workerId === '.' ||
    workerId === '..' ||
    workerId.startsWith('..' + path.sep) ||
    path.isAbsolute(workerId) ||
    workerId.includes(path.sep) ||
    workerId.includes('/') ||
    workerId.includes('\\')
  )
    fail(409, 'unmanaged_worktree', '目标目录不在 Shift 受管隔离目录下。');

  let expectedDir: string;
  try {
    expectedDir = worktreePath(repoRoot, workerId, dataDir);
  } catch (e) {
    fail(409, 'unmanaged_worktree', '目标目录名不是有效的受管工作区：' + reason(e));
  }
  if (path.relative(expectedDir, execReal) !== '')
    fail(409, 'unmanaged_worktree', '目标目录与 Shift 受管工作区路径不匹配。');

  const worktrees = await listWorktrees(repoRoot);
  const entry = worktrees.find((w) => path.relative(w.path, execReal) === '');
  if (!entry || entry === worktrees[0] || !entry.branch)
    fail(409, 'unmanaged_worktree', '目标目录未登记为有效的 Shift 隔离工作区。');

  try {
    await verifyOwner(repoRoot, execReal, workerId, entry.branch);
  } catch (e) {
    fail(409, 'unmanaged_worktree', '无法验证该隔离工作区归属 Shift：' + reason(e));
  }

  try {
    await removeWorktree(repoRoot, workerId, { force: options?.force ?? true, dataDir });
  } catch (e) {
    if (e instanceof ShiftError) fail(409, 'cleanup_failed', e.message);
    throw e;
  }
  return { removed: true };
}
