import assert from 'node:assert/strict';
import test from 'node:test';
import { apiTurn } from '../dist/server/api-model.js';

test('Chat Completions stops at [DONE] without waiting for HTTP EOF', async t => {
  const events = [];
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) {
      const send = text => controller.enqueue(new TextEncoder().encode(text));
      send('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\r\n\r\n');
      send('data: {"choices":[],"usage":{"completion_tokens":2}}\n\ndata: [DO');
      send('NE]\n\n');
      // A gateway may keep writing after the terminal event.
      send('data: {"error":{"message":"unexpected trailing event"}}\n\n');
    },
    cancel() { cancelled = true; },
  });
  t.mock.method(globalThis, 'fetch', async () =>
    new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }));
  await apiTurn({
    session: { mode: 'ask', executionPath: null }, signal: new AbortController().signal,
    emit: (kind, data) => events.push({ kind, data }),
  }, { kind: 'openai-compatible', model: 'test', baseUrl: 'https://example.invalid' }, undefined, [], '');
  assert.equal(events.find(e => e.kind === 'usage').data.outputTokens, 2);
  assert.equal(events.find(e => e.kind === 'assistant.message').data.text, 'ok');
  assert.equal(cancelled, true);
});

test('Responses completes on response.completed even if the connection stays open', async t => {
  const body = new ReadableStream({
    start(controller) {
      const frames = [
        { type: 'response.output_text.delta', delta: 'ok' },
        { type: 'response.completed', response: { usage: { output_tokens: 1 } } },
        { type: 'error', message: 'unexpected trailing event' },
      ];
      controller.enqueue(new TextEncoder().encode(frames.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join('')));
    },
  });
  t.mock.method(globalThis, 'fetch', async () =>
    new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }));
  const events = [];
  await apiTurn({
    session: { mode: 'ask', executionPath: null }, signal: new AbortController().signal,
    emit: (kind, data) => events.push({ kind, data }),
  }, { kind: 'openai-responses', model: 'test', baseUrl: 'https://example.invalid' }, undefined, [], '');
  assert.equal(events.find(e => e.kind === 'usage').data.outputTokens, 1);
  assert.equal(events.find(e => e.kind === 'assistant.message').data.text, 'ok');
});
