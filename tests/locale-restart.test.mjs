import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createShiftClient } from './helpers/shift-client.mjs';

test('the UI locale survives a service restart with a new browser origin', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'shift-locale-'));
  let client = await createShiftClient({ dataDir });
  t.after(async () => {
    await client.close();
    await rm(dataDir, { recursive: true, force: true, maxRetries: 3 });
  });
  const path = '/api/view-state/locale';
  assert.deepEqual(await client.getJson(path), { key: 'locale', value: null, revision: 0 });
  const saved = await client.postJson(path, { expectedRevision: 0, value: 'en' });
  assert.deepEqual(saved, { key: 'locale', value: 'en', revision: 1 });
  await client.close();
  client = await createShiftClient({ dataDir });
  assert.deepEqual(await client.getJson(path), saved);

  const stale = await client.post(path, { expectedRevision: 0, value: 'zh-CN' });
  assert.equal(stale.status, 409);
  const invalid = await client.post(path, { expectedRevision: 1, value: 'unknown' });
  assert.equal(invalid.status, 400);
  assert.deepEqual(await client.getJson(path), saved);
  assert.equal((await client.postJson(path, { expectedRevision: 1, value: 'zh-CN' })).revision, 2);
  assert.equal((await client.getJson(path)).value, 'zh-CN');
});
