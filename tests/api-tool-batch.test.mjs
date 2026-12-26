import assert from 'node:assert/strict';
import test from 'node:test';
import { apiTurn } from '../dist/server/api-model.js';

function run(t, finish, calls) {
  let requests = 0;
  const started = [];
  t.mock.method(globalThis, 'fetch', async () => {
    const choice = ++requests === 1
      ? { delta: { tool_calls: calls }, finish_reason: finish }
      : { delta: { content: 'done' }, finish_reason: 'stop' };
    return new Response('data: ' + JSON.stringify({ choices: [choice] }) + '\n\ndata: [DONE]\n\n',
      { headers: { 'Content-Type': 'text/event-stream' } });
  });
  const turn = apiTurn({
    session: { mode: 'ask', executionPath: null }, signal: new AbortController().signal,
    modelIdentity: () => ({ requestedModel: 'test' }),
    emit(kind, data) { if (kind === 'tool.start') started.push(data.id); },
  }, { kind: 'openai-compatible', model: 'test', baseUrl: 'https://example.invalid' }, undefined, [], '');
  return { turn, started, requests: () => requests };
}

const first = { index: 0, id: 'one', function: { name: 'model_info', arguments: '{}' } };

test('a token limit during a tool batch does not dispatch its first call', async t => {
  const result = run(t, 'length', [first,
    { index: 1, id: 'two', function: { name: 'model_info', arguments: '{' } }]);
  await assert.rejects(result.turn, /输出上限/);
  assert.deepEqual(result.started, []);
  assert.equal(result.requests(), 1);
});

test('a missing call identifier is detected before dispatching earlier calls', async t => {
  const result = run(t, 'tool_calls', [first, { index: 1, function: first.function }]);
  await assert.rejects(result.turn, /不完整的工具调用/);
  assert.deepEqual(result.started, []);
});

test('a complete batch still runs in index order', async t => {
  const result = run(t, 'tool_calls', [{ ...first, index: 1, id: 'two' }, first]);
  await result.turn;
  assert.deepEqual(result.started, ['one', 'two']);
  assert.equal(result.requests(), 2);
});
