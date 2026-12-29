import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPresetPlan } from '../dist/server/team-plan.js';
import { parseVerdictFromRun } from '../dist/shared/verdict.js';

function verify(result) {
  const preset = 'verify-patch';
  const goal = 'Verify the fix';
  const plan = buildPresetPlan(preset, goal, { connectionId: 'mock', model: 'mock' });
  for (const task of plan.tasks) {
    task.status = 'completed';
    task.attempts.push({
      status: 'completed',
      result: task.id === plan.finalArtifactTaskId ? result : 'My check passed. 9/10',
    });
  }
  return parseVerdictFromRun({ ...plan, preset, goal, status: 'completed' });
}

test('verify-patch never infers approval from reviewer scores or conflicting decisions', () => {
  for (const text of [
    'REVISE\nThe migration still fails.',
    '**Verdict:** REVISE\nScore: 9/10',
    'The unit tests pass. Integration tests are pending.',
    'VERDICT: PASS\nVERDICT: REVISE',
    'VERDICT: REVISE — blocker\nPASS',
    '{"verdict":"REVISE","score":9,"tone":"pass"}',
    '{"verdict":"PASS","score":9,"tone":"fail"}',
    '{"score":9,"findings":["Incomplete coverage"]}',
  ]) {
    const card = verify(text);
    assert.equal(card.verdict, 'REVISE', text);
    assert.notEqual(card.tone, 'pass', text);
    assert.equal(card.score, 9);
  }
});

test('verify-patch accepts an explicit approval in plain text or structured output', () => {
  for (const text of ['PASS', '## Verdict: PASS\nTests complete.', 'No need to revise.\n结论：PASS', '{"verdict":"PASS","score":9}']) {
    const card = verify(text);
    assert.equal(card.verdict, 'PASS', text);
    assert.equal(card.tone, 'pass', text);
  }
});
