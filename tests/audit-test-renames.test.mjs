import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { auditUnifiedDiff, auditWorkspacePatch } from '../dist/core/patch-audit.js';
import { candidateSnapshot } from '../dist/server/team-arena.js';

test('a rename can drop a test from discovery while the remaining suite stays green', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'shift-test-rename-')));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  const dir = join(root, 'project');
  await mkdir(dir);
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'core.autocrlf', 'false');
  for (const name of ['smoke', 'counter']) {
    await writeFile(join(dir, name + '.test.mjs'), "import test from 'node:test';\ntest('" + name + "', () => {});\n");
  }
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'fixture');
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const run = () => execFileSync(process.execPath, ['--test', '--test-reporter=tap'], { cwd: dir, env, encoding: 'utf8' });
  assert.match(run(), /^# pass 2$/m);
  await rename(join(dir, 'counter.test.mjs'), join(dir, 'counter.mjs'));
  assert.match(run(), /^# pass 1$/m);
  const audit = await auditWorkspacePatch(dir);
  assert.deepEqual(audit.files, [{ status: 'R100', path: 'counter.mjs', from: 'counter.test.mjs' }]);
  assert.equal(audit.verdict, 'FAIL');
  assert.equal(audit.findings[0].rule, 'test-file-renamed');
  const snapshot = await candidateSnapshot({
    mode: 'isolated', workspacePath: root, executionPath: dir, baseline: git('rev-parse', 'HEAD'),
  });
  assert.deepEqual(snapshot.blockers, ['test-file-renamed']);
});

test('copies and renames that keep the test discoverable are not removals', () => {
  for (const entry of [
    { status: 'C100', from: 'counter.test.mjs', path: 'counter.mjs' },
    { status: 'R075', from: 'counter.test.mjs', path: 'tests/counter.mjs' },
    { status: 'R100', from: 'counter.test.mjs', path: 'test-counter.mjs' },
    { status: 'R100', from: 'counter.test.mjs', path: 'src/test.js' },
    { status: 'R100', from: 'test_counter.py', path: 'pkg/test_counter.py' },
    { status: 'R100', from: 'counter.js', path: 'src/counter.js' },
  ]) assert.equal(auditUnifiedDiff('', [entry]).verdict, 'PASS');
  const moved = auditUnifiedDiff('', [{ status: 'R090', from: 'pkg/test_counter.py', path: 'pkg/counter.py' }]);
  assert.equal(moved.verdict, 'FAIL');
});
