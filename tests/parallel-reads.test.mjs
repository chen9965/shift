import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import { test } from 'node:test';
import { apiTurn } from '../dist/server/api-model.js';
import { runReadBatch } from '../dist/server/tools.js';
import { Store } from '../dist/server/store.js';

const resource = path => ['read_skill_resource', { path }];
const write = ['write_file', { path: 'answer.txt', content: 'new', expectedHash: null }];

function session(t, kind, calls, context) {
  const bodies = [];
  const responses = kind === 'openai-responses';
  const tools = calls.map(([name, args], i) => ({ name, arguments: JSON.stringify(args), id: 'id' + i }));
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    bodies.push(JSON.parse(init.body));
    const first = bodies.length === 1;
    const frames = responses
      ? first
        ? [{ type: 'response.completed', response: { output: tools.map(({ id, ...c }) =>
            ({ type: 'function_call', call_id: id, ...c })) } }]
        : [{ type: 'response.output_text.delta', delta: 'done' }, { type: 'response.completed', response: {} }]
      : [{ choices: [first
          ? { delta: { tool_calls: tools.map(({ id, ...c }, index) => ({ index, id, type: 'function', function: c })) }, finish_reason: 'tool_calls' }
          : { delta: { content: 'done' }, finish_reason: 'stop' }] }];
    return new Response(frames.map(f => 'data: ' + JSON.stringify(f) + '\n\n').join('') + 'data: [DONE]\n\n',
      { headers: { 'content-type': 'text/event-stream' } });
  });
  const run = () => apiTurn({
    session: { mode: 'ask', executionPath: null }, signal: new AbortController().signal,
    emit: () => {}, pendingTools: new Set(), ...context,
  }, { kind, model: 'local', baseUrl: 'https://example.invalid' }, undefined, [], '');
  const replies = () => responses
    ? bodies[1].input.filter(m => m.type === 'function_call_output').map(m => [m.call_id, JSON.parse(m.output)])
    : bodies[1].messages.filter(m => m.role === 'tool').map(m => [m.tool_call_id, JSON.parse(m.content)]);
  return { run, bodies, replies };
}

for (const protocol of ['openai-compatible', 'openai-responses']) {
  test(protocol + ' overlaps consecutive lookups, preserves reply order and waits on both sides of a write', async t => {
    const dir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'shift-reads-')));
    t.after(() => rm(dir, { recursive: true, force: true }));
    let live = 0, peak = 0;
    const events = [], finished = [], approvals = [];
    const calls = ['slow', 'fast', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth'].map(resource);
    calls.push(write, ['read_file', { path: 'answer.txt' }], resource('last'));
    const { run, bodies, replies } = session(t, protocol, calls, {
      session: { mode: 'ask', executionPath: dir, workspacePath: dir },
      emit(kind, data) { if (kind.startsWith('tool.')) events.push(kind + ':' + data.id); },
      async readSkillResource(name) {
        peak = Math.max(peak, ++live);
        await tick();
        if (name === 'slow') await tick();
        live--;
        finished.push(name);
        if (name === 'third') throw new Error('resource unavailable');
        return name + ' text';
      },
      async approve(name) { approvals.push({ name, live, completed: finished.length }); return true; },
    });
    await run();
    assert.equal(bodies.length, 2);
    assert.equal(peak, 8);
    assert.deepEqual(events.filter(x => x.startsWith('tool.result:')), calls.map((_, i) => 'tool.result:id' + i));
    assert.ok(finished.indexOf('fast') < finished.indexOf('slow'));
    assert.deepEqual(approvals, [{ name: 'write_file', live: 0, completed: 9 }]);
    assert.ok(events.indexOf('tool.result:id7') < events.indexOf('tool.start:id8'));
    assert.ok(events.indexOf('tool.result:id8') < events.indexOf('tool.start:id9'));
    assert.ok(events.indexOf('tool.result:id9') < events.indexOf('tool.start:id10'));
    assert.ok(events.indexOf('tool.result:id9') < events.indexOf('tool.start:id11'));
    assert.equal(await readFile(path.join(dir, 'answer.txt'), 'utf8'), 'new');
    const out = replies();
    assert.deepEqual(out.map(([id]) => id), calls.map((_, i) => 'id' + i));
    assert.equal(out[0][1].text, 'slow text');
    assert.equal(out[1][1].text, 'fast text');
    assert.match(out[2][1].error, /resource unavailable/);
    assert.equal(out[10][1].text, 'new');
    assert.equal(out[11][1].text, 'last text');
  });
}

test('lookups share a durable start before any read and the loop guard follows model order', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'shift-read-checkpoints-'));
  const store = new Store(dir);
  t.after(async () => { store.close(); await rm(dir, { recursive: true, force: true }); });
  store.create({ id: 's', title: 'read', connectionId: 'mock', model: 'mock', workspacePath: null, skillId: null,
    mode: 'plan', status: 'running', updatedAt: Date.now(), executionPath: dir, baseline: null, applied: null });
  const observations = [], controller = new AbortController();
  const { run, bodies, replies } = session(t, 'openai-compatible', Array.from({ length: 3 }, () => resource('same')), {
    signal: controller.signal,
    checkpoint(kind, data) {
      return store.checkpoint('s', 'turn', [{ kind, data, at: Date.now() }], controller.signal);
    },
    async readSkillResource() {
      const i = observations.length;
      observations.push([store.db.isTransaction, store.events('s').filter(e => e.kind === 'tool.start').length]);
      if (i === 0) await tick();
      return 'result ' + i;
    },
  });
  await run();
  assert.equal(bodies.length, 2);
  assert.deepEqual(observations, [[false, 3], [false, 3], [false, 3]]);
  const out = replies().map(([, record]) => record);
  assert.deepEqual(out.map(x => x.text), ['result 0', 'result 1', 'result 2']);
  assert.deepEqual(out.map(x => !!x._shiftLoopGuard), [false, false, true]);
  assert.deepEqual(store.events('s').filter(e => e.kind === 'tool.result').map(e => e.data.id), ['id0', 'id1', 'id2']);
});

for (const failure of ['cancel', 'checkpoint']) {
  test(failure + ' drains started lookups and never begins a following tool or API request', async t => {
    const controller = new AbortController();
    const started = [], completed = [];
    const { run, bodies } = session(t, 'openai-compatible', [resource('first'), resource('slow'), write], {
      signal: controller.signal,
      async checkpoint(kind, data) {
        if (kind !== 'tool.start') return;
        started.push(data.id);
        if (failure === 'checkpoint' && data.id === 'id0') throw new Error('checkpoint failed');
      },
      async readSkillResource(name) {
        await tick();
        if (name === 'first') controller.abort(new Error('cancelled'));
        else await tick();
        completed.push(name);
        return 'done';
      },
    });
    await assert.rejects(run(), failure === 'cancel' ? /cancelled/ : /checkpoint failed/);
    assert.deepEqual(started, ['id0', 'id1']);
    assert.ok(completed.includes('slow'));
    assert.equal(bodies.length, 1);
  });
}

test('non-read actions cannot enter a batch or start before a validation error', async () => {
  const seen = [];
  const ctx = {
    signal: new AbortController().signal, session: { mode: 'ask', executionPath: null },
    emit: kind => seen.push(kind), approve: async () => { seen.push('approval'); return false; },
  };
  for (const name of ['run_command', 'write_file', 'delegate_tasks', 'collect_results', 'use_skill', 'set_plan', 'unknown']) {
    await assert.rejects(runReadBatch(ctx, [
      { id: 'read', name: 'read_file', input: { path: 'first' } }, { id: 'other', name, input: {} },
    ]), /只读工具/);
  }
  assert.deepEqual(seen, []);
});

test('an error saving a read receipt drains the remaining receipts and stops before a write', async t => {
  const records = [], starts = [];
  const { run, bodies } = session(t, 'openai-responses', [resource('one'), resource('two'), write], {
    readSkillResource: async name => name,
    async checkpoint(kind, data) {
      if (kind === 'tool.start') starts.push(data.id);
      if (kind !== 'tool.result') return;
      if (data.id === 'id0') throw new Error('receipt rejected');
      await tick();
      records.push(data.id);
    },
  });
  await assert.rejects(run(), /receipt rejected/);
  assert.deepEqual(starts, ['id0', 'id1']);
  assert.deepEqual(records, ['id1']);
  assert.equal(bodies.length, 1);
});

test('one failed tool persists the original error and returns a JSON error to the provider', async t => {
  const recorded = [];
  const { run, replies } = session(t, 'openai-compatible', [resource('missing')], {
    emit(kind, data) { if (kind === 'tool.result') recorded.push(data); },
    async readSkillResource() { throw new Error('missing resource'); },
  });
  await run();
  assert.deepEqual(recorded, [{ id: 'id0', name: 'read_skill_resource', ok: false, output: 'missing resource' }]);
  assert.deepEqual(replies(), [['id0', { error: 'missing resource' }]]);
});
