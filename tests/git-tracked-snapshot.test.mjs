import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { git } from '../dist/core/git-index.js';
import { auditWorkspacePatch } from '../dist/core/patch-audit.js';
import { apply, diff, isolate } from '../dist/server/git.js';

async function fixture(t) {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'shift-tracked-')));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  await git(root, ['init']);
  await git(root, ['config', 'user.name', 'Test']);
  await git(root, ['config', 'user.email', 'test@example.org']);
  await git(root, ['config', 'core.autocrlf', 'false']);
  await git(root, ['config', 'core.filemode', 'false']);
  await writeFile(path.join(root, '.gitignore'), '*.snap\n');
  await writeFile(path.join(root, 'run.sh'), 'echo ok\n');
  await git(root, ['add', '.']);
  await git(root, ['commit', '-m', 'base']);
  return root;
}

test('review and apply keep a committed fixture even when its extension is ignored', async t => {
  const root = await fixture(t);
  const iso = await isolate(root, 'fixture');
  const worker = iso.executionPath;
  await writeFile(path.join(worker, 'test.snap'), 'committed\n');
  await writeFile(path.join(worker, 'other.snap'), 'ignored\n');
  await git(worker, ['add', '-f', 'test.snap']);
  await git(worker, ['commit', '-m', 'add snapshot']);
  await writeFile(path.join(worker, 'test.snap'), 'updated\n');

  const session = { ...iso, mode: 'isolated', workspacePath: root };
  const preview = await diff(session);
  assert.deepEqual(preview.files, [{ path: 'test.snap', status: 'A' }]);
  assert.match(preview.patch, /\+updated/);
  assert.equal(await git(worker, ['show', ':test.snap']), 'committed\n');
  const result = await apply(session, preview.baseline, os.tmpdir(),
    { originalRef: iso.originalRef, pending: null }, () => {});
  assert.equal(result.indexTree, preview.baseline.split(':')[1]);
  assert.equal(await git(root, ['show', ':test.snap']), 'updated\n');
});

test('audit includes staged executable mode changes even when core.filemode is false', async t => {
  const root = await fixture(t);
  await git(root, ['update-index', '--chmod=+x', 'run.sh']);
  const audit = await auditWorkspacePatch(root);
  assert.match(audit.patch, /new mode 100755/);
});

test('review of a subdirectory includes staged fixtures without mutating the index', async t => {
  const root = await fixture(t);
  const sub = path.join(root, 'nested');
  await mkdir(sub);
  await writeFile(path.join(sub, 'new file.snap'), 'fixture\n');
  await git(sub, ['add', '-f', 'new file.snap']);
  const before = await git(root, ['write-tree']);
  const preview = await diff({ executionPath: sub });
  assert.deepEqual(preview.files, [{ path: 'new file.snap', status: 'A' }]);
  assert.equal(await git(root, ['write-tree']), before);
});

test('a staged removal stays deleted when the disk copy is now ignored', async t => {
  const root = await fixture(t);
  await git(root, ['rm', '--cached', 'run.sh']);
  await writeFile(path.join(root, '.gitignore'), '*.snap\nrun.sh\n');
  const preview = await diff({ executionPath: root });
  assert.ok(preview.files.some(f => f.path === 'run.sh' && f.status === 'D'));
});

test('a file recreated after a staged removal uses its new disk contents', async t => {
  const root = await fixture(t);
  await git(root, ['rm', 'run.sh']);
  await writeFile(path.join(root, 'run.sh'), 'echo rebuilt\n');
  const preview = await diff({ executionPath: root });
  assert.deepEqual(preview.files, [{ path: 'run.sh', status: 'M' }]);
  assert.match(preview.patch, /\+echo rebuilt/);
  assert.equal(await git(root, ['ls-files', '--', 'run.sh']), '');
});

test('a newly tracked fixture deleted from disk stays absent from an unborn snapshot', async t => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'shift-unborn-')));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  await git(root, ['init']);
  assert.deepEqual((await diff({ executionPath: root })).files, []);
  await writeFile(path.join(root, 'new.txt'), 'first\n');
  await git(root, ['add', 'new.txt']);
  assert.deepEqual((await diff({ executionPath: root })).files, [{ path: 'new.txt', status: 'A' }]);
  await rm(path.join(root, 'new.txt'));
  assert.deepEqual((await diff({ executionPath: root })).files, []);
  assert.equal(await git(root, ['show', ':new.txt']), 'first\n');
});
