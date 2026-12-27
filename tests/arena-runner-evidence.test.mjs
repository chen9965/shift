import test from 'node:test';
import assert from 'node:assert/strict';
import { testOutputPassed } from '../dist/server/team-arena.js';

test('Node uses its final TAP or spec summary even if a log line reports an earlier pass', () => {
  for (const marker of ['#', 'ℹ']) {
    const summary = n => [marker+' tests 2', marker+' suites 0', marker+' pass '+n,
      marker+' fail 0', marker+' cancelled 0', marker+' skipped '+(1-n), marker+' todo 1'].join('\r\n');
    const output = 'previous build: 9 passed\r\n' + summary(1) + '\r\n' + summary(0);
    assert.equal(testOutputPassed(output, 'node', ['--test']), false);
    assert.equal(testOutputPassed(output, 'npm', ['test']), false);
    assert.equal(testOutputPassed(output), false);
    assert.equal(testOutputPassed(summary(0)+'\n'+summary(1), 'node', ['--test']), true);
    assert.equal(testOutputPassed(summary(1)+'\n'+marker+' cancelled 1', 'node', ['--test']), false);
  }
  assert.equal(testOutputPassed('old build: 9 passed', 'node.exe', ['--test']), false);
  assert.equal(testOutputPassed('Ran 1 test in 0.002s\nOK\n# pass 0\n# fail 0', 'node', ['--test']), false);
});

test('Go empty and cached-empty packages cannot supply a pass, even alongside test logs', () => {
  const empty = ['ok  \texample.org/a\t0.001s [no tests to run]', 'ok  \texample.org/b\t(cached) [no tests to run]'];
  const go = lines => testOutputPassed(lines.join('\r\n'), 'go.exe', ['test','./...']);
  assert.equal(go(empty), false);
  assert.equal(go(['earlier 9 passed', ...empty]), false);
  assert.equal(go(['earlier 9 passed', '?   \texample.org/a\t[no test files]']), false);
  assert.equal(go([...empty, 'ok  \texample.org/c\t0.141s\tcoverage: 80.0% of statements']), true);
  assert.equal(go(['ok  \texample.org/c\t(cached)', ...empty]), true);
  assert.equal(testOutputPassed(empty.join('\n')), false);
});
