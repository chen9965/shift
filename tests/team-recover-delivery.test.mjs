import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { HeadlessShift } from '../dist/mcp/runtime.js';
import { createGate, createMockModelServer } from './helpers/mock-model-server.mjs';

test('restart preserves worker receipts without claiming an interrupted synthesis completed', async t => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'shift-team-delivery-'));
  const mock = await createMockModelServer({ models: ['mock'] });
  const gate = createGate();
  const options = { dataDir, env: { SHIFT_BASE_URL: mock.baseUrl, SHIFT_MODEL: 'mock' } };
  let runtime = await HeadlessShift.open(options);
  t.after(async () => {
    gate.release();
    await runtime.close();
    await mock.close();
    await rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
  });

  mock.when(() => true, async r => {
    if (r.toolResults.length) return { beforeHeaders: () => gate.wait(r.signal), text: 'Synthesis' };
    if (r.lastUserText.includes('Study option')) return { text: 'Worker result' };
    const tasks = ['a', 'b'].map(id => ({
      id, instruction: 'Study option ' + id, access: 'read', dependsOn: [],
    }));
    return { toolCalls: [{ name: 'delegate_tasks', arguments: { tasks } }] };
  });

  const { runId } = await runtime.runParallel({ goal: 'Compare options', readOnly: true, wait: false });
  await mock.waitForRequest(requests => requests.length === 4);
  const pending = runtime.teams.get(runId);
  assert.ok(pending.plannerDelivery);
  assert.equal(pending.planning.at(-1).status, 'running');
  assert.deepEqual(pending.tasks.map(t => t.status), ['completed', 'completed']);
  await runtime.close();
  runtime = await HeadlessShift.open(options);

  const recovered = runtime.teams.get(runId);
  assert.equal(recovered.planning.at(-1).status, 'interrupted');
  assert.deepEqual(recovered.tasks, pending.tasks);
  assert.equal(recovered.status, 'failed');
  const notices = runtime.store.events(recovered.parentSessionId).filter(e => e.kind === 'team.notice');
  assert.equal(notices.at(-1).data.phase, 'failed');
  assert.equal(mock.requests.length, 4, 'restart must not dispatch another request');
});
