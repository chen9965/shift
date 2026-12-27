import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { git } from '../dist/core/git-index.js';
import { arenaVerdict, candidateSnapshot } from '../dist/server/team-arena.js';
import { runTool } from '../dist/server/tools.js';

test('Arena requires executed tests and a patch that preserves the checks', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'shift-evidence-')));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));
  const dir = join(root, 'candidate');
  await mkdir(dir);
  await git(dir, ['init', '-q']);
  const suite = join(dir, 'sum.test.mjs');
  const original = `import test from 'node:test';
import assert from 'node:assert/strict';
import { sum } from './sum.mjs';
test('adds', () => {
  assert.equal(sum(1, 2), 3);
  assert.equal(sum(4, 5), 9);
});
test('other', () => {});
`;
  await writeFile(suite, original);
  await writeFile(join(dir, 'sum.mjs'), 'export const sum = (a, b) => a - b;\n');
  await git(dir, ['add', '.']);
  await git(dir, ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.org',
    '-c', 'commit.gpgsign=false', 'commit', '-qm', 'base']);
  const baseline = (await git(dir, ['rev-parse', 'HEAD'])).trim();
  const session = { teamId: 'team', mode: 'isolated', workspacePath: root, executionPath: dir, baseline };
  // Node suppresses recursive --test invocations inside a test worker.
  const parent = process.env.NODE_TEST_CONTEXT;
  delete process.env.NODE_TEST_CONTEXT;
  t.after(() => { if (parent !== undefined) process.env.NODE_TEST_CONTEXT = parent; });

  async function check(pattern, expectedPass, blockers, rerunFull = false) {
    const events = [];
    const snapshot = await candidateSnapshot(session);
    const ctx = { session, signal: new AbortController().signal, approve: async () => true,
      emit: (kind, data) => events.push({ kind, data }) };
    const args = ['--test', '--test-reporter=tap', '--test-name-pattern=' + pattern, 'sum.test.mjs'];
    const result = JSON.parse(await runTool(ctx, 'run_command', { program: process.execPath, args }));
    assert.equal(result.exitCode, 0, result.error || result.stderr);
    const receipt = events.find(e => e.kind === 'tool.result').data;
    assert.equal(receipt.checkedTree, snapshot.tree);
    assert.equal(receipt.testsPassed, expectedPass);
    assert.deepEqual(snapshot.blockers, blockers);
    if (rerunFull) {
      const args = ['--enable-source-maps', '--test', '--test-reporter=tap', 'sum.test.mjs'];
      const full = JSON.parse(await runTool(ctx, 'run_command', { program: process.execPath, args }));
      assert.equal(full.exitCode, 1);
      assert.match(full.stdout, /not ok 1 - adds/);
    }
    const candidate = { id: 'candidate_a', attempts: [{ sessionId: 'a', arenaTree: snapshot.tree }] };
    const run = { preset: 'arena-fast', mode: 'ask', arenaBaseline: baseline, tasks: [candidate] };
    const verdict = arenaVerdict(run, 'WINNER: A\nPOLISH_NEEDED: NO',
      new Map([[candidate.id, snapshot]]), () => events);
    assert.equal(verdict.status, expectedPass && !blockers.length && !rerunFull ? 'checks-passed' : 'needs-review');
    if (blockers.length) assert.match(verdict.summary, /削弱了测试/);
    if (rerunFull) {
      assert.equal(verdict.checks, 1);
      assert.match(verdict.summary, /测试命令失败/);
    }
  }

  await writeFile(join(dir, 'sum.mjs'), 'export const sum = (a, b) => b - a;\n');
  await check('missing', false, []);
  await check('other', true, [], true);
  await writeFile(suite, original.replace("test('adds'", "test.todo('adds'"));
  await check('adds|other', true, ['test-todo-added']);
  await writeFile(suite, original.replace("'adds', () => {", "'adds', t => { t.skip(); return;"));
  await check('adds|other', true, ['test-skip-added']);
  await writeFile(suite, original.replace("'adds',", "'adds', { skip: true },"));
  await check('adds|other', true, ['test-skip-added']);
  await writeFile(suite, original.replaceAll('  assert.', '  // assert.'));
  await check('adds', true, ['assertions-weakened']);
  await writeFile(suite, original + '// Avoid test.only() in committed tests.\n');
  await writeFile(join(dir, 'sum.mjs'), 'export const sum = (a, b) => a + b;\n');
  await check('adds', true, []);
});
