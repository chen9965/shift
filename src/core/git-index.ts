import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { execOk } from './shell.js';
const execFileAsync = promisify(execFile);
export const gitExclusions = [':(top,exclude).shift-worktrees', ':(top,exclude).shift'];
// The audit parser expects a/ and b/ paths, and git apply requires context.
// Keep machine-consumed patches independent of the user's diff display settings.
export const snapshotDiffArgs = [
  'diff', '--no-color', '--no-ext-diff', '--no-textconv', '--find-renames',
  '--src-prefix=a/', '--dst-prefix=b/', '--unified=3',
];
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
export async function gitBlob(cwd: string, id: string, env: NodeJS.ProcessEnv, limit: number) {
  const { stdout } = await execFileAsync('git', ['cat-file', 'blob', id], {
    cwd, env, windowsHide: true, encoding: 'buffer', maxBuffer: limit + 1, timeout: 30000,
  });
  return stdout;
}
export async function privateIndexEnv(dir: string, temp: string): Promise<NodeJS.ProcessEnv> {
  const objects = path.join(temp, 'objects');
  await mkdir(objects);
  const reference = (await git(dir, ['rev-parse', '--path-format=absolute', '--git-path', 'objects'])).trimEnd();
  // Git accepts C-quoted entries. Quote only our path, leaving the inherited list intact.
  const entry = reference.includes(path.delimiter) ? JSON.stringify(reference) : reference;
  return {
    ...process.env,
    GIT_INDEX_FILE: path.join(temp, 'index'),
    GIT_OBJECT_DIRECTORY: objects,
    GIT_ALTERNATE_OBJECT_DIRECTORIES: [entry, process.env.GIT_ALTERNATE_OBJECT_DIRECTORIES]
      .filter(Boolean)
      .join(path.delimiter),
  };
}

// Overlay tracked changes before scanning disk. A plain add against the base alone
// misses newly tracked ignored paths and index-only executable bits on Windows.
async function seedTrackedChanges(dir: string, base: string, env: NodeJS.ProcessEnv) {
  const raw = await git(dir, [
    'diff-index', '--cached', '--raw', '--no-abbrev', '--no-renames', '--no-relative', '-z',
    '--diff-filter=AMTD', base, '--', '.', ...gitExclusions,
  ]);
  if (!raw) return;
  // With renames disabled each record has a header, then one NUL-delimited
  // repository-relative path. Feed the new mode and object ID to the private index.
  const fields = raw.split('\0');
  const entries: string[] = [];
  for (let i = 0; i < fields.length - 1; i += 2) {
    const [, mode, , id] = fields[i]!.split(' ');
    entries.push(`${mode} ${id}\t${fields[i + 1]}\0`);
  }
  await execOk('git', ['update-index', '--replace', '-z', '--index-info'], {
    cwd: dir, env, input: entries.join(''),
  });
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
    const env = await privateIndexEnv(dir, temp);
    await git(dir, ['read-tree', base], env);
    await seedTrackedChanges(dir, base, env);
    await git(dir, ['add', '-A', '--', '.', ...gitExclusions], env);
    const tree = (await git(dir, ['write-tree'], env)).trim();
    return await work(tree, temp, env);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
