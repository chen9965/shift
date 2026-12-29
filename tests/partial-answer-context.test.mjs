import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../dist/server/store.js';
import { createGate, createMockModelServer } from './helpers/mock-model-server.mjs';
import { createShiftClient } from './helpers/shift-client.mjs';

test('a follow-up after restart gets the saved interrupted answer once, not transient chunks', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'shift-resume-text-'));
  const mock = await createMockModelServer();
  let client = await createShiftClient({ dataDir });
  const gate = createGate();
  t.after(async () => {
    gate.release();
    await client.close();
    await mock.close();
    await rm(dataDir, { recursive: true, force: true, maxRetries: 3 });
  });
  const conn = await client.addApiConnection({ baseUrl: mock.baseUrl });
  const { id } = await client.createSession({ connectionId: conn.id, model: 'mock-model' });
  const sub = client.subscribeSession(id);
  await sub.ready;
  mock.enqueue({ chunks: ['Chapter one: 雨落下', 'unseen'], afterFirstChunk: r => gate.wait(r.signal) });
  const { turnId } = await client.sendMessage(id, 'Draft a story');
  await sub.waitFor(e => e.kind === 'assistant.delta');
  await client.postJson('/api/sessions/' + id + '/cancel', {});
  const stopped = await client.waitForSessionStatus(id, ['cancelled']);
  assert.equal(stopped.events.filter(e => e.kind === 'assistant.message').length, 0);
  gate.release();
  await client.close();

  const store = new Store(dataDir);
  try {
    store.event(id, turnId, 'assistant.delta', { text: 'legacy chunk' });
  } finally {
    store.close();
  }

  client = await createShiftClient({ dataDir });
  mock.enqueue({ text: 'Second chapter' });
  await client.sendMessage(id, 'Continue from the last line');
  const done = await client.waitForSessionStatus(id, ['completed']);
  const messages = mock.requests.at(-1).messages.filter(m => m.role !== 'system');
  assert.deepEqual(messages.map(m => m.role), ['user', 'assistant', 'user']);
  assert.match(messages[1].content, /interrupted/i);
  assert.match(messages[1].content, /Chapter one: 雨落下$/);
  assert.doesNotMatch(JSON.stringify(messages), /legacy chunk|unseen/);
  assert.equal(messages[2].content, 'Continue from the last line');
  assert.equal(done.events.filter(e => e.kind === 'assistant.message').length, 1);
});
