import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { changedFileReceipt } from '../experiments/parallel-eval/runner.mjs';

test('Git receipts preserve paths for unstaged edits, renames and new directories', async t => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'shift-eval-status-')));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 4 }));
  const git = (...args) => promisify(execFile)('git', args, { cwd: root });
  const write = (file, body) => writeFile(path.join(root, file), body);
  await git('init');
  await mkdir(path.join(root, 'src'));
  await write('src/storage.mjs', 'before\n');
  await write('old.txt', 'renamed\n');
  await git('add', '-A');
  await git('-c', 'user.email=test@example.invalid', '-c', 'user.name=Test',
    '-c', 'commit.gpgsign=false', 'commit', '-m', 'initial');
  assert.deepEqual(await changedFileReceipt(root), { changedFiles: [] });
  await write('src/storage.mjs', 'after\n');
  await git('mv', 'old.txt', 'new file.txt');
  await mkdir(path.join(root, 'new'));
  const files = ['new/中文 1.txt', 'new/ leading.txt'];
  if (process.platform !== 'win32') files.push('new/literal\nnewline.txt');
  for (const file of files) await write(file, 'untracked\n');
  const result = await changedFileReceipt(root);
  assert.deepEqual(result.changedFiles.sort(), ['src/storage.mjs', 'old.txt', 'new file.txt', ...files].sort());
});

test('Failed Git inspection is distinct from a clean worktree and does not expose local paths', async () => {
  const missing = path.join(tmpdir(), 'shift-missing-' + process.pid, 'repo');
  assert.deepEqual(await changedFileReceipt(missing), { changedFiles: null, changedFilesError: 'git_status_unavailable' });
});
