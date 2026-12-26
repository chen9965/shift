import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { auditWorkspacePatch } from '../dist/core/patch-audit.js';
import { apply, diff, isolate } from '../dist/server/git.js';
import { candidateSnapshot } from '../dist/server/team-arena.js';

async function fixture(t, key, value) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'shift-diff-options-')));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  const repo = join(root, 'project');
  await mkdir(repo);
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'core.autocrlf', 'false');
  git('config', key, value);
  await writeFile(join(repo, 'counter.test.js'), 'setup();\nrun();\ncleanup();\n');
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'fixture');
  const id = randomUUID();
  const { executionPath, baseline, originalRef } = await isolate(repo, id);
  const session = { id, mode: 'isolated', workspacePath: repo, executionPath, baseline };
  return { root, repo, session, originalRef, git };
}

test('diff.noprefix cannot hide test-only changes from workspace and Arena audits', async t => {
  const { session } = await fixture(t, 'diff.noprefix', 'true');
  await writeFile(join(session.executionPath, 'counter.test.js'), "test.only('counter', run);\n");
  const report = await auditWorkspacePatch(session.executionPath);
  assert.equal(report.verdict, 'FAIL');
  assert.equal(report.stats.addedLines, 1);
  assert.equal(report.findings[0].rule, 'test-only-added');
  assert.deepEqual((await candidateSnapshot(session)).blockers, ['test-only-added']);
});

for (const [key, value] of [['diff.noprefix', 'true'], ['diff.context', '0']]) {
  test('isolated changes still apply with ' + key + '=' + value, async t => {
    const { root, repo, session, originalRef, git } = await fixture(t, key, value);
    const edited = 'setup();\nrun(1);\ncleanup();\n';
    await writeFile(join(session.executionPath, 'counter.test.js'), edited);
    const preview = await diff(session, root);
    const result = await apply(session, preview.baseline, root, { originalRef, pending: null }, () => {});
    assert.equal(result.applied, true);
    assert.equal(await readFile(join(repo, 'counter.test.js'), 'utf8'), edited);
    assert.equal(git('config', key), value);
  });
}
