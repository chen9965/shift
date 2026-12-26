import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { git } from '../dist/core/git-index.js';
import { apply, diff, isolate } from '../dist/server/git.js';

async function fixture(t) {
  const repo = await realpath(await mkdtemp(path.join(os.tmpdir(), 'shift-whitespace-')));
  t.after(() => rm(repo, { recursive: true, force: true, maxRetries: 3 }));
  await git(repo, ['init']);
  await git(repo, ['config', 'core.autocrlf', 'false']);
  await git(repo, ['-c', 'user.name=Test', '-c', 'user.email=test@example.org',
    'commit', '--allow-empty', '-m', 'base']);
  const iso = await isolate(repo, 'markdown');
  const session = { ...iso, mode: 'isolated', workspacePath: repo };
  const text = 'first line  \nsecond line\n';
  await writeFile(path.join(iso.executionPath, 'README.md'), text);
  const preview = await diff(session);
  const intent = { originalRef: iso.originalRef, pending: null };
  const accept = () => apply(session, preview.baseline, os.tmpdir(), intent, () => {});
  return { repo, text, preview, accept };
}

test('applying a reviewed Markdown hard break preserves the exact preview tree', async t => {
  const { repo, text, preview, accept } = await fixture(t);
  await git(repo, ['config', 'apply.whitespace', 'fix']);
  const result = await accept();
  assert.equal(await readFile(path.join(repo, 'README.md'), 'utf8'), text);
  assert.equal(result.indexTree, preview.baseline.split(':')[1]);
  assert.equal((await git(repo, ['config', 'apply.whitespace'])).trim(), 'fix');
});

test('strict whitespace policies can still reject a patch before changing the workspace', async t => {
  const { repo, accept } = await fixture(t);
  await git(repo, ['config', 'apply.whitespace', 'error']);
  await assert.rejects(accept, { code: 'patch_conflict' });
  assert.equal(await git(repo, ['status', '--porcelain', '--', 'README.md']), '');
});
