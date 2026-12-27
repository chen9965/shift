import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { auditUnifiedDiff, auditWorkspacePatch } from '../dist/core/patch-audit.js';
import { candidateSnapshot, candidateTree, arenaVerdict, reviewDiff, testOutputPassed } from '../dist/server/team-arena.js';

async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'shift-evidence-')));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  const dir = join(root, 'candidate');
  await mkdir(join(dir, 'tests'), { recursive: true });
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'core.autocrlf', 'false');
  await writeFile(join(dir, 'tests', 'check.js'), 'check(1);\n');
  await writeFile(join(dir, '.env'), 'EXAMPLE=fixture\n');
  git('add', '-f', 'tests/check.js', '.env');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'fixture');
  const baseline = git('rev-parse', 'HEAD');
  return { dir, git, session: { mode: 'isolated', baseline, workspacePath: root, executionPath: dir } };
}

function verdict(snapshot) {
  const candidate = { id: 'candidate_a', attempts: [{ sessionId: 'a' }] };
  return arenaVerdict({ preset: 'arena-fast', mode: 'ask', tasks: [candidate] },
    'WINNER: A\nPOLISH_NEEDED: NO', new Map([[candidate.id, snapshot]]), () => [
      { kind: 'tool.result', data: { name: 'run_command', testId: 'suite', ok: true,
        checkedTree: snapshot.tree, testsPassed: true } },
    ]);
}

test('Moving a test out of discovery needs review even when the remaining tests pass', async t => {
  const { dir, git, session } = await fixture(t);
  await rename(join(dir, 'tests', 'check.js'), join(dir, 'archive.js'));
  const audit = await auditWorkspacePatch(dir);
  const snapshot = await candidateSnapshot(session);
  assert.equal(audit.files[0].from, 'tests/check.js');
  assert.equal(audit.verdict, 'FAIL');
  assert.deepEqual(snapshot.blockers, ['test-file-moved']);
  const review = verdict(snapshot);
  assert.equal(review.status, 'needs-review');
  assert.match(review.summary, /测试/);
  assert.equal(git('diff', '--cached', '--name-only'), '');
});

test('Renaming a protected file cannot expose its patch in a review prompt', async t => {
  const { dir, session } = await fixture(t);
  await rename(join(dir, '.env'), join(dir, 'notes.txt'));
  const audit = await auditWorkspacePatch(dir);
  const snapshot = await candidateSnapshot(session);
  assert.equal(audit.verdict, 'FAIL');
  assert.ok(snapshot.blockers.includes('sensitive-content'));
  assert.equal(snapshot.preview, '');
  assert.equal(verdict(snapshot).status, 'needs-review');
  const copied = reviewDiff('diff --git a/.ssh/config b/readme\n', [
    { path: 'readme', status: 'C100', from: '.ssh/config' },
  ]);
  assert.equal(copied.preview, '');
});

test('Recognize nested Python test files, keep genuine renames and copies of tests usable', () => {
  const original = 'pkg/test_orders.py';
  const deletion = auditUnifiedDiff('', [{ path: original, status: 'D' }]);
  assert.equal(deletion.verdict, 'FAIL');
  assert.equal(deletion.stats.testFilesChanged, 1);
  for (const file of [
    { from: original, path: 'other/test_orders.py', status: 'R100' },
    { from: original, path: 'samples/orders.py', status: 'C100' },
  ]) assert.equal(auditUnifiedDiff('', [file]).verdict, 'PASS');
});

test('unittest output cannot borrow a pass count from unrelated text or an earlier run', () => {
  const passes = output => testOutputPassed(output, 'python', ['-m', 'unittest']);
  assert.equal(passes('2 passed in 0.2s'), false);
  assert.equal(passes('2 passed in 0.2s\nRan 2 tests in 0.01s'), false);
  assert.equal(passes('Ran 2 tests in 0.01s\nOK\nRan 2 tests in 0.01s\nOK (skipped=2)'), false);
  assert.equal(passes('Ran 1 test in 0.01s\nOK (unexpected successes=1)'), false);
  assert.equal(passes('Ran 2 tests in 0.01s\nOK (skipped=1)'), true);
});

test('Large changes beyond Git stdout capacity retain an audit warning and a distinct identity', async t => {
  const { dir, session, git } = await fixture(t);
  const content = 'x'.repeat(12 * 1024 * 1024);
  const large = join(dir, 'large.txt');
  await writeFile(large, content + 'a\n');
  const report = await auditWorkspacePatch(dir, { maxPatchBytes: 256 });
  assert.equal(report.verdict, 'WARN');
  assert.ok(report.findings.some(f => f.rule === 'patch-truncated'));
  assert.ok(Buffer.byteLength(report.patch) <= 256 + Buffer.byteLength('\n... [diff truncated]\n'));
  const checkpoint = await candidateTree(session);
  const first = await candidateSnapshot(session);
  assert.equal(first.tree, checkpoint);
  assert.ok(first.blockers.includes('patch-truncated'));
  assert.equal(first.preview, '');
  assert.equal(verdict(first).status, 'needs-review');
  await writeFile(large, content + 'b\n');
  const second = await candidateSnapshot(session);
  assert.notEqual(first.sha256, second.sha256);
  assert.notEqual(checkpoint, second.tree);
  await assert.rejects(candidateTree({ ...session, executionPath: session.workspacePath }), /独立工作树/);
  assert.equal(git('diff', '--cached', '--name-only'), '');
});
