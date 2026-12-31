import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HeadlessShift } from '../dist/mcp/runtime.js';
import { viewState } from '../dist/server/view-state.js';
import { automaticPriority, ENV_PROVIDER_PRESETS } from '../dist/server/provider-presets.js';
import { credentialNameHint } from '../dist/server/provider-directory.js';

async function fixture(t, env = {}) {
  const dataDir = await realpath(await mkdtemp(join(tmpdir(), 'shift-selection-')));
  const previous = new Map(Object.keys(env).map(name => [name, process.env[name]]));
  Object.assign(process.env, env);
  let runtime;
  t.after(async () => {
    try {
      await runtime?.close();
    } finally {
      for (const [name, value] of previous) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      await rm(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });
  return async (keys = env) => {
    await runtime?.close();
    runtime = await HeadlessShift.open({ dataDir, env: keys });
    return runtime;
  };
}

function add(runtime, label, baseUrl, extra = {}) {
  return runtime.connections.add({ label, baseUrl, kind: 'openai-compatible', model: 'demo', ...extra }, () => false);
}

test('only approved preset roots and protocols get automatic priority', () => {
  const priorities = new Set();
  for (const preset of ENV_PROVIDER_PRESETS) {
    assert.equal(credentialNameHint(preset.baseUrl), preset.envName);
    assert.equal(automaticPriority({ ...preset, baseUrl: 'https://other.invalid/v1' }), null);
    const rank = automaticPriority(preset);
    if (rank === null) continue;
    assert.equal(automaticPriority({ ...preset, kind: 'openai-responses' }), null);
    assert(!priorities.has(rank));
    priorities.add(rank);
  }
  assert.equal(priorities.size, 4);
});

for (const key of ['AIMLAPI_API_KEY', 'OPENROUTER_API_KEY', 'TRUSTEDROUTER_API_KEY']) {
  test(key + ' remains visible but needs an explicit selection, including after restart', async t => {
    const open = await fixture(t, { [key]: 'offline-test-key' });
    let runtime = await open();
    const { connections, recommended } = runtime.listConnections();
    const relay = connections.find(c => c.requiresExplicitSelection);
    assert.ok(relay?.available);
    assert.equal(recommended, null);
    assert.equal(runtime.connections.defaultSelection(), null);
    assert.throws(() => runtime.resolveSelection('openai-compatible'), /explicit selection/);
    assert.throws(() => runtime.resolveSelection(undefined, 'any-model'), /automatically selectable/);
    await assert.rejects(runtime.runParallel({ goal: 'offline only', readOnly: true }), /automatically selectable/);
    assert.equal(runtime.resolveSelection(relay.id).connectionId, relay.id);
    assert.equal(runtime.resolveSelection(relay.label.toLowerCase()).connectionId, relay.id);
    assert.equal(JSON.stringify(connections).includes('offline-test-key'), false);
    runtime.connections.recordSuccess(relay.id, relay.model);
    runtime = await open();
    assert.equal(runtime.listConnections().connections.filter(c => c.requiresExplicitSelection).length, 1);
    assert.equal(runtime.listConnections().recommended, null);
    assert.equal(runtime.connections.defaultSelection(), null);
  });
}

test('saved choices survive restart, unavailable choices do not reroute, exact ID wins', async t => {
  const open = await fixture(t, { OPENROUTER_API_KEY: 'mock', OPENAI_API_KEY: 'mock' });
  const first = await open();
  const rows = first.connections.list();
  const relay = rows.find(c => c.label === 'OpenRouter (env)');
  const direct = rows.find(c => c.label === 'OpenAI (env)');
  const selected = { connectionId: relay.id, model: 'saved-model' };
  viewState(first.store, 'selection:new', { expectedRevision: 0, value: selected });
  const runtime = await open();
  assert.deepEqual(runtime.connections.defaultSelection(), selected);
  assert.deepEqual(runtime.listConnections().recommended, selected);
  assert.equal(runtime.resolveSelection(undefined, 'override').model, 'override');
  assert.equal(runtime.resolveSelection(direct.id).connectionId, direct.id);
  process.env.OPENROUTER_API_KEY = '   ';
  assert.equal(runtime.listConnections().recommended, null);
  assert.throws(() => runtime.resolveSelection(), /Saved connection is unavailable/);
  assert.throws(() => runtime.resolveSelection(relay.id), /unavailable/);
  assert.equal(runtime.resolveSelection(direct.id).connectionId, direct.id);
});

test('reversed creation order and editable labels cannot move a provider ahead', async t => {
  const env = { ANTHROPIC_API_KEY: 'mock', OPENAI_API_KEY: 'mock', DEEPSEEK_API_KEY: 'mock' };
  const open = await fixture(t, env);
  const first = await open({ ANTHROPIC_API_KEY: 'mock' });
  add(first, 'DeepSeek Shift Custom', 'https://other.invalid/v1');
  const next = await open({ OPENAI_API_KEY: 'mock' });
  assert.equal(next.resolveSelection().model, 'gpt-4.1-mini');
  const last = await open();
  assert.equal(last.resolveSelection().model, 'deepseek-chat');
  assert.throws(() => last.resolveSelection('openai-compatible'), /Ambiguous/);
});

test('custom endpoint, an opt-in root with another credential and a failover group', async t => {
  const open = await fixture(t, {
    SHIFT_BASE_URL: 'https://custom.invalid/v1', SHIFT_MODEL: 'demo', SHIFT_API_KEY: 'mock',
    DEEPSEEK_API_KEY: 'mock',
  });
  const runtime = await open();
  const custom = runtime.resolveSelection();
  assert.equal(custom.model, 'demo');
  const relay = add(runtime, 'Renamed', 'https://api.aimlapi.com/v1/chat/completions', { envName: 'SHIFT_API_KEY' });
  const group = runtime.connections.addGroup({
    label: 'Backup', model: 'demo', connectionIds: [custom.connectionId, relay.id],
  });
  assert.equal(runtime.connections.automaticPriority(relay.id), null);
  assert.equal(runtime.connections.automaticPriority(group.id), null);
  assert.throws(() => runtime.resolveSelection('routing-group'), /explicit selection/);
  assert.equal(runtime.resolveSelection(group.id).connectionId, group.id);
  assert.deepEqual(runtime.resolveSelection(), custom);
});

test('equally ranked connections and duplicate labels require a specific ID', async t => {
  const open = await fixture(t);
  const runtime = await open();
  const one = add(runtime, 'Account', 'https://a.invalid/v1');
  const two = add(runtime, 'account', 'https://b.invalid/v1');
  assert.equal(runtime.listConnections().recommended, null);
  assert.throws(() => runtime.resolveSelection(), /equal priority/);
  assert.throws(() => runtime.resolveSelection('Account'), /Ambiguous/);
  assert.equal(runtime.resolveSelection(two.id).connectionId, two.id);
  add(runtime, one.id, 'https://c.invalid/v1');
  assert.equal(runtime.resolveSelection(one.id).connectionId, one.id);
});
