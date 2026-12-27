import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Store } from '../dist/server/store.js';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { HeadlessShift } from '../dist/mcp/runtime.js';
import { viewState } from '../dist/server/view-state.js';

const names = ['AIMLAPI_API_KEY', 'OPENAI_API_KEY', 'DEEPSEEK_API_KEY',
  'SHIFT_BASE_URL', 'SHIFT_API_KEY', 'SHIFT_PROTOCOL', 'SHIFT_MODEL'];

async function profile(t) {
  const dataDir = await realpath(await mkdtemp(join(tmpdir(), 'shift-route-')));
  const original = Object.fromEntries(names.map(key => [key, process.env[key]]));
  const set = env => {
    for (const name of names) {
      if (env[name] === undefined) delete process.env[name];
      else process.env[name] = env[name];
    }
  };
  let runtime;
  t.after(async () => {
    try { await runtime?.close(); } finally { set(original); }
    await rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
  });
  return async env => {
    await runtime?.close();
    runtime = undefined;
    set(env);
    runtime = await HeadlessShift.open({ dataDir, env });
    return runtime;
  };
}

test('Changing the order of configured providers cannot choose a billing account', async t => {
  const open = await profile(t);
  const direct = { OPENAI_API_KEY: 'fixture-direct' };
  const both = { ...direct, AIMLAPI_API_KEY: 'fixture-router' };
  const first = await open({ AIMLAPI_API_KEY: both.AIMLAPI_API_KEY });
  assert.equal(first.listConnections().recommended.model, 'deepseek/deepseek-chat');
  const runtime = await open(both);
  const { connections, recommended } = runtime.listConnections();
  assert.equal(recommended, null);
  assert.throws(() => runtime.resolveSelection(undefined, 'gpt-4.1-mini'), /multiple.*connections/i);
  const account = connections.find(c => c.label === 'OpenAI (env)');
  assert.equal(runtime.resolveSelection(account.id, 'chosen').model, 'chosen');
  viewState(runtime.store, 'selection:new', { expectedRevision: 0, value: { connectionId: account.id, model: 'chosen' } });
  const again = await open(both);
  assert.deepEqual(again.listConnections().recommended, { connectionId: account.id, model: 'chosen' });
  const missing = await open({ AIMLAPI_API_KEY: both.AIMLAPI_API_KEY });
  assert.equal(missing.listConnections().recommended, null);
  assert.throws(() => missing.resolveSelection(), /saved.*connection/i);
  assert.throws(() => missing.resolveSelection(account.id), /unavailable/i);
  assert.ok(!JSON.stringify(missing.listConnections()).includes('fixture-router'));
});

test('A provider label cannot take precedence over another configured account', async t => {
  const open = await profile(t);
  const runtime = await open({ OPENAI_API_KEY: 'fixture-a', DEEPSEEK_API_KEY: 'fixture-b' });
  assert.equal(runtime.listConnections().recommended, null);
  assert.throws(() => runtime.resolveSelection(), /multiple.*connections/i);
  const direct = runtime.resolveSelection('OpenAI (env)');
  assert.equal(direct.model, 'gpt-4.1-mini');
  assert.equal(runtime.resolveSelection('DeepSeek (env)').model, 'deepseek-chat');
});

test('A changed custom endpoint cannot reuse the previous target with the new environment key', async t => {
  const open = await profile(t);
  const first = { SHIFT_BASE_URL: 'https://gateway.invalid/v1', SHIFT_API_KEY: 'fixture-one', SHIFT_MODEL: 'small' };
  const second = { SHIFT_BASE_URL: 'https://gateway.invalid/other/v1/', SHIFT_API_KEY: 'fixture-two', SHIFT_MODEL: 'large' };
  const original = await open(first);
  const prior = original.listConnections().recommended.connectionId;
  const next = await open(second);
  const selected = next.listConnections().recommended;
  assert.notEqual(selected.connectionId, prior);
  assert.equal(selected.model, 'large');
  const current = next.connections.get(selected.connectionId);
  assert.equal(current.baseUrl, 'https://gateway.invalid/other/v1');
  assert.equal(next.connections.key(current), 'fixture-two');
  assert.equal(next.connections.describe(prior).available, false);
  assert.throws(() => next.connections.key(next.connections.get(prior)), { code: 'credential_endpoint_mismatch' });
  const repeat = await open({ ...second, SHIFT_BASE_URL: second.SHIFT_BASE_URL + 'chat/completions' });
  assert.equal(repeat.listConnections().recommended.connectionId, current.id);
  const ambiguous = await open({ SHIFT_API_KEY: 'fixture-ambiguous' });
  assert.equal(ambiguous.listConnections().recommended, null);
  assert.throws(() => ambiguous.connections.key(ambiguous.connections.get(prior)), { code: 'credential_endpoint_mismatch' });
  assert.throws(() => ambiguous.connections.key(ambiguous.connections.get(current.id)), { code: 'credential_endpoint_mismatch' });
});

test('An invalid explicit custom endpoint cannot silently switch to a working provider', async t => {
  const open = await profile(t);
  await assert.rejects(open({ SHIFT_BASE_URL: 'not-a-valid-url', SHIFT_API_KEY: 'fixture-invalid',
    OPENAI_API_KEY: 'fixture-other' }), error => {
    assert.match(error.message, /SHIFT_BASE_URL/);
    assert.doesNotMatch(error.message, /fixture-invalid|fixture-other/);
    return true;
  });
});

test('A custom connection with no model needs an explicit model and cannot redirect to another API', async t => {
  const open = await profile(t);
  const settings = { SHIFT_BASE_URL: 'https://gateway.invalid/v1', SHIFT_API_KEY: 'fixture-no-model' };
  const runtime = await open(settings);
  assert.equal(runtime.listConnections().recommended, null);
  const custom = runtime.listConnections().connections.find(c => c.label === 'Shift Custom (env)');
  assert.equal(custom.model, '');
  assert.deepEqual(runtime.resolveSelection(undefined, 'my-model'), { connectionId: custom.id, model: 'my-model' });
  const several = await open({ ...settings, OPENAI_API_KEY: 'fixture-other' });
  assert.equal(several.listConnections().recommended, null);
  assert.throws(() => several.resolveSelection(undefined, 'my-model'), /multiple.*connections/i);
});

test('shift connections exposes usable IDs without credentials or recovering interrupted sessions', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'shift cli accounts ')));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));
  const id = randomUUID();
  const store = new Store(root);
  try {
    store.create({ id, title: 'Unfinished', connectionId: 'fixture', mode: 'ask', status: 'running',
      model: null, workspacePath: null, skillId: null, updatedAt: Date.now(),
      executionPath: null, baseline: null, applied: null });
  } finally { store.close(); }
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, NODE_OPTIONS: process.env.NODE_OPTIONS,
    HOME: root, APPDATA: root, USERPROFILE: root, LOCALAPPDATA: root, TMP: root, TEMP: root,
    OPENAI_API_KEY: 'fixture-never-print', AIMLAPI_API_KEY: 'fixture-router' };
  const list = (...args) => execFileSync(process.execPath,
    [fileURLToPath(new URL('../dist/cli.js', import.meta.url)), 'connections', '--data-dir', root, ...args],
    { cwd: root, encoding: 'utf8', env, windowsHide: true });
  const json = list('--json');
  assert.doesNotMatch(json, /fixture-never-print|fixture-router|baseUrl|lastError|Unfinished/);
  const accounts = JSON.parse(json);
  assert.equal(accounts.recommended, null);
  const openai = accounts.connections.find(c => c.label === 'OpenAI (env)');
  assert.ok(openai.available && openai.id);
  const text = list();
  assert.ok(text.includes(openai.id));
  assert.match(text, /--connection/);
  assert.doesNotMatch(text, /fixture-never-print|fixture-router/);
  const reopened = new Store(root);
  try { assert.equal(reopened.session(id).status, 'running'); } finally { reopened.close(); }
});
