import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPresetPlan } from '../dist/server/team-plan.js';
import { parseVerdictFromRun } from '../dist/shared/verdict.js';

for (const preset of ['verify-patch', 'roast-code', 'yc-pitch', 'content-studio']) {
  test(preset + ' cannot turn a worker report into a verdict when final review is missing', () => {
    const goal = 'Check this change';
    const plan = buildPresetPlan(preset, goal, { connectionId: 'mock', model: 'review' });
    const run = { ...plan, goal, preset, status: 'failed' };
    const final = plan.tasks.find(task => task.id === plan.finalArtifactTaskId);
    for (const task of plan.tasks) {
      if (task === final) continue;
      task.status = 'completed';
      task.attempts.push({ status: 'completed', result: 'My checks passed. 10/10' });
    }

    for (const status of ['failed', 'cancelled']) {
      run.status = final.status = status;
      final.attempts.push({ status, result: 'Partial review' });
      assert.equal(parseVerdictFromRun(run), null);
    }

    run.status = final.status = 'completed';
    final.attempts.push({ status: 'completed', result: '' });
    assert.equal(parseVerdictFromRun(run), null);
    final.attempts.at(-1).result = 'The final reviewer found a blocker. 3/10';
    assert.equal(parseVerdictFromRun(run).score, 3);
    assert.equal(parseVerdictFromRun({ ...run, finalArtifactTaskId: undefined }).score, 3);
    final.attempts.push({ status: 'failed', result: '' });
    assert.equal(parseVerdictFromRun(run), null, 'do not reuse a stale receipt');
  });
}
