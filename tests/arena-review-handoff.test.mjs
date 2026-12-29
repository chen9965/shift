import assert from 'node:assert/strict';
import test from 'node:test';
import { compactHandoffText } from '../dist/core/handoff-compact.js';
import { buildShiftArenaPlan, workerPrompt } from '../dist/server/team-plan.js';

test('the Arena judge sees verifier evidence and decision after oversized log lines', () => {
  const run = { goal: 'Fix the counter', ...buildShiftArenaPlan('Fix the counter',
    { connectionId: 'local', model: 'explicit' }) };
  const judge = run.tasks.find(task => task.id === run.finalArtifactTaskId);
  const log = 'x'.repeat(8000);
  const evidence = 'FAIL tests/counter.js:42 incorrect result';
  for (const [result, ending] of [
    [[log, evidence, log, 'VERDICT: REVISE'].join('\n'), 'VERDICT: REVISE'],
    [['Review', log, evidence, log + ' end of report'].join('\n'), 'end of report'],
  ]) {
    for (const task of run.tasks) task.attempts = [{ result: task.id === 'verifier_a' ? result : 'done' }];
    const prompt = workerPrompt(run, judge, [], false);
    const inputs = JSON.parse(prompt.text.split('\n').at(-1));
    const { output } = inputs.find(item => item.id === 'verifier_a');
    assert.equal(prompt.paged, false);
    assert.ok(output.length <= Math.floor(28000 / judge.dependsOn.length));
    assert.ok(output.includes(evidence));
    assert.ok(output.endsWith(ending));
  }
});

test('single-line handoffs retain both ends without splitting Unicode characters', () => {
  const result = 'start ' + '🌍'.repeat(2000) + ' end';
  for (const budget of [100, 251, 512]) {
    const text = compactHandoffText(result, budget);
    assert.ok(text.startsWith('start '));
    assert.ok(text.endsWith(' end'));
    assert.ok(text.length <= budget);
    assert.ok(text.isWellFormed());
  }
  assert.equal(compactHandoffText(result), result);
});
