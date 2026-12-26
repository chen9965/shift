import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { auditWorkspacePatch } from '../dist/core/patch-audit.js';
import { arenaVerdict, candidateSnapshot } from '../dist/server/team-arena.js';

test('Arena and workspace audits agree on deleted, renamed and modified tests', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'shift-arena-audit-')));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  const dir = join(root, 'candidate');
  await mkdir(join(dir, 'tests'), { recursive: true });
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'core.autocrlf', 'false');
  const file = join(dir, 'tests', 'counter test.js');
  await writeFile(file, 'check(1);\n');
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'fixture');
  const baseline = git('rev-parse', 'HEAD');
  const session = { mode: 'isolated', baseline, workspacePath: root, executionPath: dir };
  async function check(status, blockers) {
    const audit = await auditWorkspacePatch(dir);
    assert.equal(audit.files[0].status, status);
    assert.deepEqual(audit.findings.filter(f => f.severity === 'blocker').map(f => f.rule), blockers);
    const snapshot = await candidateSnapshot(session);
    assert.deepEqual(snapshot.blockers, blockers);
    return snapshot;
  }

  await writeFile(file, 'check(2);\n');
  await check('M', []);
  await writeFile(file, 'check(1);\n');
  const moved = join(dir, 'tests', 'renamed.js');
  await rename(file, moved);
  await check('R100', []);
  await rm(moved);
  const deleted = await check('D', ['test-file-deleted']);
  const candidate = { id: 'candidate_a', attempts: [{ sessionId: 'a' }] };
  const review = arenaVerdict({ preset: 'arena-fast', mode: 'ask', tasks: [candidate] },
    'WINNER: A\nPOLISH_NEEDED: NO', new Map([[candidate.id, deleted]]), () => [
      { kind: 'tool.result', data: { name: 'run_command', testId: 'test', ok: true,
        checkedTree: deleted.tree, testsPassed: true } },
    ]);
  assert.equal(review.status, 'needs-review');
  assert.equal(git('diff', '--cached', '--name-only'), '');
});
