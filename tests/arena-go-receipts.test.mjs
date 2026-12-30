import assert from 'node:assert/strict';
import test from 'node:test';
import { arenaVerdict, testOutputPassed, testRunner } from '../dist/server/team-arena.js';

test('Go test discovery does not produce a test receipt', () => {
  for (const flag of ['-list', '-list=Test', '--list=Test', '-test.list', '-test.list=Test']) {
    assert.equal(testRunner('go', ['test', './...', flag, ...(flag.includes('=') ? [] : ['Test'])]), false, flag);
  }
  assert.equal(testRunner('go', ['test', './...', '-run', 'TestSum']), true);
});

test('empty Go selections cannot satisfy Arena even when go test exits successfully', () => {
  const empty = 'ok  \texample.com/a\t0.002s [no tests to run]';
  const cached = 'ok  \texample.com/b\t(cached) [no tests to run]';
  const coverage = 'ok  \texample.com/c\t0.003s\tcoverage: 0.0% of statements [no tests to run]';
  const noStatements = 'ok  \texample.com/c\t0.003s\tcoverage: [no statements] [no tests to run]';
  const run = { preset: 'arena-fast', mode: 'ask', arenaBaseline: 'base',
    tasks: [{ id: 'candidate_a', attempts: [{ sessionId: 'a', arenaTree: 'tree' }] }] };
  const snapshots = new Map([['candidate_a', { hasPatch: true, blockers: [], baseline: 'base', tree: 'tree' }]]);
  const review = output => arenaVerdict(run, 'WINNER: A\nPOLISH_NEEDED: NO', snapshots, () => [
    { kind: 'tool.result', data: { name: 'run_command', testId: 'go', ok: true, checkedTree: 'tree',
      testsPassed: testOutputPassed(output) } },
  ]);
  const noFuzz = 'ok  \texample.com/d\t0.001s [no fuzz tests to fuzz]';
  const manyFuzz = "ok  \texample.com/d\t0.001s[-fuzz matches more than one fuzz test, won't fuzz]";
  for (const output of [empty, cached, coverage, noStatements, noFuzz, manyFuzz, [empty, cached, coverage].join('\r\n')]) {
    assert.equal(review(output).status, 'needs-review', output);
  }
  for (const result of ['0.003s', '(cached)', '0.003s\tcoverage: 95.0% of statements']) {
    assert.equal(review([empty, 'ok  \texample.com/pkg\t' + result, cached].join('\n')).status, 'checks-passed');
  }
});
