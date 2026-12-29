import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createGate, createMockModelServer } from './helpers/mock-model-server.mjs';
import { createShiftClient } from './helpers/shift-client.mjs';

test('removing a queued worker connection fails only that task and allows reassignment', async t => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'shift-queued-connection-'));
  const mock = await createMockModelServer();
  const client = await createShiftClient({ dataDir });
  const gate = createGate();
  t.after(async () => {
    gate.release();
    await client.close();
    await mock.close();
    await rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
  });
  mock.when(() => true, async r => ({ beforeHeaders: () => gate.wait(r.signal), text: 'Done' }));
  const workers = [];
  for (const id of ['active', 'queued']) {
    const connection = await client.addApiConnection({ label: id, baseUrl: mock.baseUrl });
    workers.push({ id, name: id, skillId: null, connectionId: connection.id, model: 'mock-model' });
  }
  const id = randomUUID();
  await client.postJson('/api/teams', {
    id, goal: 'Plan and implement', mode: 'ask', workspacePath: null, planner: null, workers,
    tasks: [
      { id: 'plan', workerId: 'active', instruction: 'Plan', access: 'read', dependsOn: [] },
      { id: 'edit', workerId: 'queued', instruction: 'Implement', access: 'write', dependsOn: ['plan'] },
      { id: 'check', workerId: 'active', instruction: 'Check', access: 'read', dependsOn: ['plan'] },
    ],
  });
  await mock.waitForRequest(requests => requests.length === 1);
  await client.postJson('/api/connections/' + workers[1].connectionId + '/delete');
  gate.release();

  const failed = await client.waitForTeamStatus(id, 'failed');
  assert.deepEqual(failed.tasks.map(t => t.status), ['completed', 'failed', 'completed']);
  assert.match(failed.tasks[1].attempts[0].error, /连接/);
  assert.equal(mock.requests.length, 2);
  await client.postJson('/api/teams/' + id, {
    action: 'retry', taskId: 'edit', workerId: 'active', requestId: randomUUID(),
  });
  const done = await client.waitForTeamStatus(id, 'completed');
  assert.deepEqual(done.tasks.map(t => t.attempts.length), [1, 2, 1]);
  assert.equal(mock.requests.length, 3);
});
