import assert from 'node:assert/strict';
import test from 'node:test';
import { apiTurn } from '../dist/server/api-model.js';

function request(t, reason) {
  const usage = [];
  let round = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    const first = ++round === 1;
    const frames = [
      { type: 'response.output_text.delta', delta: first ? 'partial' : 'final' },
      first ? { type: 'response.incomplete', response: {
        incomplete_details: { reason }, usage: { input_tokens: 18, output_tokens: 100, cost_usd: 0.25 },
      } } : { type: 'response.completed', response: {
        usage: { input_tokens: 120, output_tokens: 10, cost_usd: 0.125 },
      } },
    ];
    return new Response(frames.map(f => 'data: ' + JSON.stringify(f) + '\n\n').join(''),
      { headers: { 'Content-Type': 'text/event-stream' } });
  });
  const turn = apiTurn({
    session: { mode: 'ask', executionPath: null }, signal: new AbortController().signal,
    emit(kind, data) {
      if (kind === 'usage') usage.push([data.inputTokens, data.outputTokens, data.reportedUsd]);
    },
  }, { kind: 'openai-responses', model: 'test', baseUrl: 'https://example.invalid' }, undefined, [], '');
  return { turn, usage };
}

test('Responses totals include billed tokens from a truncated round before continuation', async t => {
  const { turn, usage } = request(t, 'max_output_tokens');
  await turn;
  assert.deepEqual(usage, [[18, 100, 0.25], [138, 110, 0.375]]);
});

test('Responses reports supplied usage even when the incomplete turn cannot continue', async t => {
  const { turn, usage } = request(t, 'content_filter');
  await assert.rejects(turn, /content_filter/);
  assert.deepEqual(usage, [[18, 100, 0.25]]);
});
