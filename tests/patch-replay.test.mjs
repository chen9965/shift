import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { apply, branchName, cleanupWorktree, diff, isolate, verifyAppliedPatch } from '../dist/server/git.js';
import { git } from '../dist/core/git-index.js';

const stale = { statusCode: 409, code: 'applied_patch_diverged' };
const moved = { statusCode: 409, code: 'moved_branch' };

async function fixture(t) {
  const temp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'shift-replay-')));
  t.after(() => rm(temp, { recursive: true, force: true, maxRetries: 3 }));
  const repo = path.join(temp, 'repo');
  await mkdir(repo);
  const run = (...args) => git(repo, args);
  await run('init', '-b', 'main');
  await run('config', 'user.name', 'Shift Test');
  await run('config', 'user.email', 'shift-test@example.com');
  await run('config', 'core.autocrlf', 'false');
  await run('config', 'commit.gpgSign', 'false');
  await writeFile(path.join(repo, 'note.txt'), 'original\n');
  await writeFile(path.join(repo, 'old.txt'), 'rename this\n');
  await run('add', '.');
  await run('commit', '-m', 'base');

  const candidate = async (id) => {
    const { executionPath, baseline, originalRef } = await isolate(repo, id);
    const session = { id, executionPath, baseline, mode: 'isolated', workspacePath: repo, applied: null };
    const intent = { originalRef, pending: null };
    const accept = async (options) => {
      const expected = (await diff(session, temp)).baseline;
      const result = await apply(session, expected, temp, intent, () => {}, options);
      session.applied = expected;
      return result;
    };
    const replay = (options) => apply(session, session.applied, temp, intent,
      () => assert.fail('a replay must never record a new write intent'), options);
    const verify = (options) => verifyAppliedPatch(session, session.applied, temp, originalRef, options);
    const cleanup = () => cleanupWorktree(repo, executionPath);
    return { executionPath, session, accept, replay, verify, cleanup };
  };

  const first = await candidate('one');
  await writeFile(path.join(first.executionPath, 'note.txt'), 'accepted\n');
  return { temp, repo, run, candidate, first };
}

test('legacy receipt can verify a staged patch without persisting its missing tree', async t => {
  const { temp, repo, run, first } = await fixture(t);
  first.session.applied = (await diff(first.session, temp)).baseline;
  const tree = first.session.applied.split(':')[1];
  await writeFile(path.join(repo, 'note.txt'), 'accepted\n');
  await run('add', 'note.txt');
  await assert.rejects(run('cat-file', '-e', tree));
  assert.deepEqual(await first.replay(), { applied: true, indexTree: tree, files: ['note.txt'] });
  await assert.rejects(run('cat-file', '-e', tree));
});

test('replay verifies the original branch and commit even when the index still matches', async t => {
  const { repo, run, first } = await fixture(t);
  const result = await first.accept();
  assert.equal(await branchName(repo), 'refs/heads/main');
  assert.deepEqual(await first.replay(), result);
  await run('switch', '-c', 'other');
  await assert.rejects(first.replay(), moved);
  await run('switch', '--detach', 'HEAD');
  await assert.rejects(branchName(repo), moved);
  await assert.rejects(first.verify(), moved);
  await run('switch', 'main');
  await run('commit', '-m', 'user commit');
  await assert.rejects(first.replay(), { statusCode: 409, code: 'moved_base' });
  assert.equal((await run('write-tree')).trim(), result.indexTree);
});

test('hidden Git index flags cannot mask edits during first application or replay', async t => {
  const {repo, run, first} = await fixture(t);
  const note = path.join(repo, 'note.txt');
  const hidden = {statusCode:409, code:'hidden_workspace_changes'};
  await run('update-index', '--assume-unchanged', 'note.txt');
  await writeFile(note, 'keep me\n');
  await assert.rejects(first.accept(), hidden);
  assert.equal(await readFile(note, 'utf8'), 'keep me\n');
  await run('update-index', '--no-assume-unchanged', 'note.txt');
  await writeFile(note, 'original\n');
  const result = await first.accept();
  await run('update-index', '--skip-worktree', 'note.txt');
  await writeFile(note, 'keep this edit\n');
  await assert.rejects(first.replay({acceptedIndexTree:result.indexTree}), hidden);
  assert.equal(await readFile(note, 'utf8'), 'keep this edit\n');
});

test('discarded, unstaged and replaced receipts never report success or rewrite user files', async t => {
  const { repo, run, first } = await fixture(t);
  const result = await first.accept();
  const options = { acceptedIndexTree: result.indexTree };
  const note = path.join(repo, 'note.txt');
  await writeFile(note, 'user edit\n');
  await assert.rejects(first.verify(options), stale);
  assert.equal(await readFile(note, 'utf8'), 'user edit\n');
  assert.equal((await run('write-tree')).trim(), result.indexTree);
  await run('add', 'note.txt');
  await assert.rejects(first.replay(options), stale);
  assert.equal(await run('show', ':note.txt'), 'user edit\n');
  await run('restore', '--staged', '--worktree', '--source=HEAD', 'note.txt');
  await assert.rejects(first.replay(options), stale);
  await assert.rejects(first.replay(), stale);
  assert.equal(await readFile(note, 'utf8'), 'original\n');
  assert.equal(await run('diff', '--cached', '--name-only'), '');
});

test('stacked replay verifies each patch, including a rename after both worktrees are removed', async t => {
  const { repo, run, first, candidate } = await fixture(t);
  const second = await candidate('two');
  const renamed = 'new [1].txt';
  await rename(path.join(second.executionPath, 'old.txt'), path.join(second.executionPath, renamed));
  const a = await first.accept();
  await first.cleanup();
  assert.deepEqual(await first.verify(), a);
  const b = await second.accept({ acceptedIndexTree: a.indexTree, appliedFiles: a.files });
  assert.deepEqual(b.files, [renamed, 'old.txt']);
  const stack = { acceptedIndexTree: b.indexTree, appliedFiles: [...a.files, ...b.files] };
  assert.deepEqual(await first.replay({ ...stack, candidateFiles: [] }), { ...a, indexTree: b.indexTree });
  assert.deepEqual(await second.replay(stack), b);
  await second.cleanup();
  assert.deepEqual(await second.replay({ ...stack, candidateFiles: b.files }), b);
  await assert.rejects(second.replay({ ...stack, candidateFiles: [renamed] }), stale);
  assert.equal((await run('write-tree')).trim(), b.indexTree);

  // A newer, internally consistent aggregate receipt is insufficient if it
  // no longer contains the exact content of the first candidate.
  await writeFile(path.join(repo, 'note.txt'), 'replaced after acceptance\n');
  await run('add', 'note.txt');
  const indexTree = (await run('write-tree')).trim();
  await assert.rejects(first.replay({ ...stack, acceptedIndexTree: indexTree, candidateFiles: a.files }), stale);
  assert.equal((await run('write-tree')).trim(), indexTree);
  assert.equal(await run('show', ':note.txt'), 'replaced after acceptance\n');
});
