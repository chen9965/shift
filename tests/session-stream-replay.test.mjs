import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGate, createMockModelServer } from './helpers/mock-model-server.mjs';
import { createShiftClient } from './helpers/shift-client.mjs';

test('a mid-stream subscriber receives the missing prefix once without replaying it to other peers', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'shift-live-replay-'));
  const mock = await createMockModelServer({ models: ['mock-model'] });
  const client = await createShiftClient({ dataDir });
  const gate = createGate();
  t.after(async () => {
    gate.release();
    await client.close();
    await mock.close();
    await rm(dataDir, { recursive: true, force: true, maxRetries: 3 });
  });
  const conn = await client.addApiConnection({ baseUrl: mock.baseUrl });
  const { id } = await client.createSession({ connectionId: conn.id, model: 'mock-model' });
  const original = client.subscribeSession(id);
  await original.ready;
  mock.enqueue({ chunks: ['前半段 ', '后半段'], afterFirstChunk: r => gate.wait(r.signal) });
  const { turnId } = await client.sendMessage(id, 'Start a stream');
  await original.waitFor(e => e.kind === 'assistant.delta');
  const cursor = Math.max(...original.events.map(e => e.seq));
  const resumed = client.subscribeSession(id, cursor);
  await resumed.ready;
  gate.release();

  for (const peer of [original, resumed]) {
    await peer.waitFor(e => e.kind === 'assistant.message');
    const deltas = peer.events.filter(e => e.kind === 'assistant.delta');
    assert.deepEqual(deltas.map(e => e.data.text), ['前半段 ', '后半段']);
    assert.equal(Boolean(deltas[0].data.snapshot), peer === resumed);
    assert.ok(deltas.every(e => e.seq === -1 && e.turnId === turnId));
  }
  const completed = await client.waitForSessionStatus(id, ['completed']);
  assert.equal(completed.events.some(e => e.kind === 'assistant.delta'), false);
  const late = client.subscribeSession(id);
  await late.waitFor(e => e.kind === 'assistant.message');
  assert.equal(late.events.some(e => e.kind === 'assistant.delta'), false);
});
