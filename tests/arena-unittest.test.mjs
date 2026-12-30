import assert from 'node:assert/strict';
import test from 'node:test';
import { testOutputPassed } from '../dist/server/team-arena.js';

test('unittest needs a completed run with at least one ordinary pass', () => {
  for (const summary of [
    'Ran 1 test in 0.001s\n\nOK (skipped=1)',
    'Ran 12 tests in 0.002s\r\n\r\nOK (skipped=12)',
    'Ran 2 tests in 0.001s\n\nOK (skipped=1, expected failures=1)',
    'Ran 1 test in 0.001s\n\nOK (expected failures=1)',
    'Ran 0 tests in 0.000s\n\nOK',
    'Ran 2 tests in 0.002s',
    'Ran 2 tests in 0.002s\n\nFAILED (failures=1)',
  ]) assert.equal(testOutputPassed(summary), false, summary);
});

test('unittest accepts partial skips if another test passed', () => {
  for (const summary of [
    'Ran 1 test in 0.001s\n\nOK',
    'Ran 3 tests in 0.002s\r\n\r\nOK (skipped=2)',
    'Ran 12 tests in 0.002s\n\nOK (skipped=10, expected failures=1)',
  ]) assert.equal(testOutputPassed(summary), true, summary);
});
