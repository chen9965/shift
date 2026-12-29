import assert from 'node:assert/strict';
import test from 'node:test';
import { apiTurn } from '../dist/server/api-model.js';

function run(t, kind, limits) {
  const messages = [];
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    const clipped = ++requests <= limits;
    const text = clipped ? 'partial-' + requests : 'done';
    const frames = kind === 'openai-responses' ? [
      { type: 'response.output_text.delta', delta: text },
      clipped
        ? { type: 'response.incomplete', response: { incomplete_details: { reason: 'max_output_tokens' } } }
        : { type: 'response.completed', response: { output: [] } },
    ] : [{ choices: [{ delta: { content: text }, finish_reason: clipped ? 'length' : 'stop' }] }];
    return new Response(frames.map(frame => 'data: ' + JSON.stringify(frame) + '\n\n').join(''),
      { headers: { 'Content-Type': 'text/event-stream' } });
  });
  const turn = apiTurn({
    session: { mode: 'ask', executionPath: null },
    signal: new AbortController().signal,
    emit(event, data) { if (event === 'assistant.message') messages.push(data.text); },
  }, { kind, model: 'test', baseUrl: 'https://example.invalid' }, undefined, [], '');
  return { turn, messages, requestCount: () => requests };
}

for (const kind of ['openai-compatible', 'openai-responses']) {
  test(kind + ' reports exhaustion after two continuations and retains partial messages', async t => {
    const result = run(t, kind, Infinity);
    await assert.rejects(result.turn, /输出上限/);
    assert.equal(result.requestCount(), 3);
    assert.deepEqual(result.messages, ['partial-1', 'partial-2', 'partial-3']);
  });

  test(kind + ' still completes when the last continuation succeeds', async t => {
    const result = run(t, kind, 2);
    await result.turn;
    assert.equal(result.requestCount(), 3);
    assert.deepEqual(result.messages, ['partial-1', 'partial-2', 'done']);
  });
}
