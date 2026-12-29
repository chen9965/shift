import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createMockModelServer } from './helpers/mock-model-server.mjs';
import { createShiftClient } from './helpers/shift-client.mjs';

async function setup(t) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'shift-team-continuation-'));
  const mock = await createMockModelServer();
  const client = await createShiftClient({ dataDir });
  t.after(async () => {
    await client.close();
    await mock.close();
    await rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
  });
  const connection = await client.addApiConnection({ baseUrl: mock.baseUrl });
  return { client, mock, selection: { connectionId: connection.id, model: 'mock-model' } };
}

test('continued worker text reaches the dependent task without joining unrelated tool progress', async t => {
  const { client, mock, selection } = await setup(t);
  mock.enqueue(
    { text: 'The result is ', finishReason: 'length' },
    { text: 'multi', finishReason: 'length' },
    { text: 'part.' },
    { text: 'Checking files', finishReason: 'length' },
    { toolCalls: [{ name: 'list_files', arguments: {} }] },
    { text: 'Final review' },
  );
  const id = randomUUID();
  await client.postJson('/api/teams', {
    id, goal: 'Compare options', planner: null, workspacePath: null, mode: 'plan',
    workers: [{ ...selection, id: 'worker', name: 'Worker', skillId: null }],
    tasks: [
      { id: 'draft', workerId: 'worker', instruction: 'Draft', dependsOn: [] },
      { id: 'review', workerId: 'worker', instruction: 'Review', dependsOn: ['draft'] },
    ],
  });
  const run = await client.waitForTeamStatus(id, ['completed', 'failed']);
  assert.equal(run.status, 'completed');
  assert.equal(run.tasks[0].attempts[0].result, 'The result is multipart.');
  assert.ok(mock.requests[3].lastUserText.includes('The result is multipart.'));
  assert.equal(run.tasks[1].attempts[0].result, 'Final review');
});

test('automatic planning can parse a JSON plan split by a model output limit', async t => {
  const { client, mock, selection } = await setup(t);
  mock.enqueue(
    { text: '{"tasks":[{"id":"draft","instruction":"Dra', finishReason: 'length' },
    { text: 'ft","dependsOn":[]}],"singleTaskReason":"Single file"}' },
    { text: 'Ready' },
  );
  const id = randomUUID();
  await client.postJson('/api/teams', {
    id, goal: 'Draft a document', automatic: true, selection, readOnly: true,
  });
  const run = await client.waitForTeamStatus(id, ['completed', 'failed']);
  assert.equal(run.status, 'completed');
  assert.equal(run.tasks[0].instruction, 'Draft');
  assert.equal(run.tasks[0].attempts[0].result, 'Ready');
});
