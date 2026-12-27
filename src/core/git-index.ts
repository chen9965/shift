import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, open, rm } from 'node:fs/promises';
import path from 'node:path';
const execFileAsync = promisify(execFile);
export const gitExclusions = [':(top,exclude).shift-worktrees', ':(top,exclude).shift'];
export async function git(cwd: string, args: string[], env?: NodeJS.ProcessEnv) {
  const result = await execFileAsync(
    'git',
    ['--no-optional-locks', '-c', 'core.quotepath=false', ...args],
    {
      cwd,
      windowsHide: true,
      maxBuffer: 12 * 1024 * 1024,
      timeout: 120000,
      encoding: 'utf8',
      env: env ?? process.env,
    },
  );
  return result.stdout;
}

export const diffArgs = ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '--find-renames'];
export interface SnapshotFile { path: string; status: string; from?: string }

// Read both sides of renames from the same immutable tree as the patch.
export async function snapshotChanges(dir: string, base: string, tree: string, env?: NodeJS.ProcessEnv) {
  const output = await git(dir, [...diffArgs, '--relative', '--name-status', '-z', base, tree, '--', '.'], env);
  const names = output.split('\0');
  const files: SnapshotFile[] = [];
  for (let i = 0; i < names.length && names[i]; ) {
    const status = names[i++]!;
    const previous = names[i++]!;
    const moved = /^[RC]/.test(status);
    const file = moved ? names[i++]! : previous;
    if (!file || !previous) throw new Error('Git 返回的文件状态不完整。');
    files.push({ path: file, status, ...(moved ? { from: previous } : {}) });
  }
  return files;
}

// Keep the patch on disk in the private snapshot. The preview budget applies to
// bytes of source text, independently of Git's stdout limit and any UI marker.
export async function snapshotPreview(
  dir: string, base: string, tree: string, temp: string, env: NodeJS.ProcessEnv, maxBytes: number,
) {
  const output = path.join(temp, 'view.patch');
  await git(dir, [...diffArgs, '--relative', '--output=' + output, base, tree, '--', '.'], env);
  const file = await open(output, 'r');
  try {
    const { size } = await file.stat();
    const bytes = Buffer.alloc(Math.min(size, Math.max(0, maxBytes)));
    let used = 0;
    while (used < bytes.length) {
      const { bytesRead } = await file.read(bytes, used, bytes.length - used, used);
      if (bytesRead === 0) break;
      used += bytesRead;
    }
    const truncated = used < size;
    const patch = new TextDecoder().decode(bytes.subarray(0, used), { stream: truncated });
    return { patch, truncated };
  } finally {
    await file.close();
  }
}

export async function gitBlob(cwd: string, id: string, env: NodeJS.ProcessEnv, limit: number) {
  const { stdout } = await execFileAsync('git', ['cat-file', 'blob', id], {
    cwd, env, windowsHide: true, encoding: 'buffer', maxBuffer: limit + 1, timeout: 30000,
  });
  return stdout;
}
// A private index and object directory capture tracked, untracked and binary files.
// Git can compare the snapshot with real history without populating the user's index or object store.
export async function withGitSnapshot<T>(
  dir: string,
  base: string,
  tempDir: string,
  work: (tree: string, temp: string, env: NodeJS.ProcessEnv) => Promise<T>,
) {
  const temp = await mkdtemp(path.join(tempDir, 'shift-index-'));
  try {
    const objects = path.join(temp, 'objects');
    await mkdir(objects);
    const reference = (
      await git(dir, ['rev-parse', '--path-format=absolute', '--git-path', 'objects'])
    ).trimEnd();
    const env = {
      ...process.env,
      GIT_INDEX_FILE: path.join(temp, 'index'),
      GIT_OBJECT_DIRECTORY: objects,
      GIT_ALTERNATE_OBJECT_DIRECTORIES: [reference, process.env.GIT_ALTERNATE_OBJECT_DIRECTORIES]
        .filter(Boolean)
        .join(path.delimiter),
    };
    await git(dir, ['read-tree', base], env);
    await git(dir, ['add', '-A', '--', '.', ...gitExclusions], env);
    const tree = (await git(dir, ['write-tree'], env)).trim();
    return await work(tree, temp, env);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
