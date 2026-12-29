import assert from 'node:assert/strict';
import test from 'node:test';
import { sdkTurn } from '../dist/server/sdk-model.js';

function frames(kind, limited) {
  if (kind === 'google-generative') return [{
    candidates: [{ index: 0, content: { role: 'model', parts: [{ text: 'answer' }] },
      finishReason: limited ? 'MAX_TOKENS' : 'STOP' }],
    usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2, totalTokenCount: 7 },
  }];
  return [
    { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'test',
      content: [], usage: { input_tokens: 5, output_tokens: 0 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'answer' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: limited ? 'max_tokens' : 'end_turn', stop_sequence: null },
      usage: { output_tokens: 2 } },
    { type: 'message_stop' },
  ];
}

for (const kind of ['anthropic-messages', 'google-generative']) {
  for (const limited of [true, false]) {
    test(kind + (limited ? ' retains partial text but rejects a token limit' : ' accepts a normal stop'), async t => {
      const data = frames(kind, limited).map(frame => 'data: ' + JSON.stringify(frame) + '\n\n').join('');
      t.mock.method(globalThis, 'fetch', async () =>
        new Response(data, { headers: { 'Content-Type': 'text/event-stream' } }));
      const events = [];
      const turn = sdkTurn({
        session: { mode: 'ask', executionPath: null }, signal: new AbortController().signal,
        emit: (kind, data) => events.push({ kind, data }),
      }, { kind, model: kind === 'anthropic-messages' ? 'claude-sonnet-4-5' : 'gemini-2.5-flash',
        baseUrl: 'https://example.invalid' }, 'mock-key',
      [{ kind: 'user.message', data: { text: 'hello' } }], '');
      if (limited) await assert.rejects(turn, /输出上限/);
      else await turn;
      assert.deepEqual(events.filter(e => e.kind === 'assistant.message').map(e => e.data.text), ['answer']);
      assert.equal(events.find(e => e.kind === 'usage').data.outputTokens, 2);
    });
  }
}
