import assert from 'node:assert/strict';
import test from 'node:test';
import { apiTurn } from '../dist/server/api-model.js';
import { meterTurn } from '../dist/server/usage.js';

async function terminalReceipt(t, frames, error, kind = 'openai-responses') {
  const events = [];
  const queue = [...frames];
  t.mock.method(globalThis, 'fetch', async () => {
    const data = queue.shift();
    if (!data) throw new Error('Unexpected additional request');
    return new Response(data.map(frame => 'data: ' + JSON.stringify(frame) + '\n\n').join(''),
      {headers:{'Content-Type':'text/event-stream'}});
  });
  const run = apiTurn({
    session:{mode:'ask',executionPath:null},signal:new AbortController().signal,
    emit:(kind,data)=>events.push({kind,data}),
  },{kind,model:'test',baseUrl:'https://example.invalid'},undefined,[],'');
  if (error) await assert.rejects(run,error);
  else await run;
  assert.equal(queue.length,0);
  return meterTurn(events);
}

test('Responses accounts for a truncated leg and its continuation only once, including reasoning', async t => {
  const result = await terminalReceipt(t, [
    [{type:'response.output_text.delta',delta:'start'},
     {type:'response.incomplete',response:{incomplete_details:{reason:'max_output_tokens'},
       usage:{input_tokens:47,output_tokens:12,output_tokens_details:{reasoning_tokens:9}}}}],
    [{type:'response.output_text.delta',delta:'end'},
     {type:'response.completed',response:{usage:{input_tokens:61,output_tokens:7}}}],
  ]);
  assert.equal(result.apiRequests,2);
  assert.equal(result.usage.inputTokens,108);
  assert.equal(result.usage.outputTokens,19);
  assert.ok(!result.partialUsage && result.partialCost);
  assert.equal(result.reportedUsd,undefined);
});

test('A failed Responses request preserves provider totals without making it a success', async t => {
  const result=await terminalReceipt(t,[[{type:'response.failed',response:{
    error:{message:'request failed'},usage:{input_tokens:31,output_tokens:0,cost_usd:0.004},
  }}]],/request failed/);
  assert.equal(result.reportedUsd,0.004);
  assert.equal(result.usage.inputTokens,31);
  assert.equal(result.usage.outputTokens,0);
  assert.equal(result.apiRequests,1);
  assert.ok(!result.partialUsage && !result.partialCost);
});

test('A missing Responses failure receipt stays unknown, not free', async t => {
  const result=await terminalReceipt(t,[[{type:'response.failed',response:{error:{message:'interrupted'},usage:null}}]],/interrupted/);
  assert.equal(result.reportedUsd,undefined);
  assert.equal(result.usage,null);
  assert.ok(result.partialCost && result.partialUsage);
});

test('A stop by the Chat Completions provider keeps final-frame usage and the stop reason', async t => {
  const result=await terminalReceipt(t,[[{choices:[{finish_reason:'content_filter'}],
    usage:{prompt_tokens:17,completion_tokens:4}}]],/content_filter/,'openai-compatible');
  assert.equal(result.usage.inputTokens,17);
  assert.equal(result.usage.outputTokens,4);
  assert.equal(result.reportedUsd,undefined);
});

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

test('a 400 compatibility retry counts both HTTP attempts and only the usage that arrived', async t => {
  const bodies = [], events = [];
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const body = JSON.parse(init.body);
    bodies.push(body);
    if (body.stream_options) return new Response('option unsupported', {status:400});
    const frames = [
      {choices:[{delta:{content:'ok'}, finish_reason:'stop'}]},
      {choices:[],usage:{prompt_tokens:15}},
      {choices:[],usage:{completion_tokens:2,cost_usd:0.005}},
    ];
    return new Response(frames.map(f=>'data: ' + JSON.stringify(f) + '\n\n').join('') + 'data: [DONE]\n\n',
      {headers:{'Content-Type':'text/event-stream'}});
  });
  await apiTurn({
    session:{ mode:'ask', executionPath:null }, signal:new AbortController().signal,
    emit:(kind,data)=>events.push({kind,data}),
  }, {kind:'openai-compatible',model:'test',baseUrl:'https://example.invalid'}, undefined, [], '');
  const receipt = meterTurn(events);
  assert.equal(bodies.length, 2);
  assert.equal(receipt.apiRequests, bodies.length);
  assert.equal(receipt.usage.inputTokens, 15);
  assert.equal(receipt.usage.outputTokens, 2);
  assert.equal(receipt.reportedUsd, 0.005);
  assert.ok(receipt.partialCost && receipt.partialUsage);
  for (const e of events.filter(e=>e.kind==='model.request')) assert.deepEqual(e.data,{});
});

async function streamChunks(t, chunks, kind = 'openai-compatible', failure) {
  const events = [];
  const decoder = new TextEncoder();
  const data = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(decoder.encode(chunk));
      controller.close();
    },
  });
  t.mock.method(globalThis, 'fetch', async () =>
    new Response(data, { headers: { 'Content-Type': 'text/event-stream' } }));
  const run = apiTurn({
    session: { mode: 'ask', executionPath: null }, signal: new AbortController().signal,
    emit: (kind, data) => events.push({ kind, data }),
  }, { kind, model: 'test', baseUrl: 'https://example.invalid' }, undefined, [], '');
  if (failure) await assert.rejects(run, failure);
  else await run;
  return events;
}

test('Chat ignores split null keepalives and a null frame at EOF, preserving the receipt', async t => {
  const events = await streamChunks(t, [
    ': heartbeat\r\ndata: nu', 'll\r\n\r\ndata:   \r\n\r\n',
    'data: {"choices":[{"delta":{"content":"完成"},"finish_reason":"stop"}]}\n\n',
    'data: {"choices":[],\r\ndata: "usage":{"prompt_tokens":5,"completion_tokens":3}}\r\n\r\n',
    'data: null',
  ]);
  assert.deepEqual(events.filter(e => e.kind === 'assistant.message').map(e => e.data.text), ['完成']);
  const receipt = meterTurn(events);
  assert.equal(receipt.apiRequests, 1);
  assert.equal(receipt.usage.inputTokens, 5);
  assert.equal(receipt.usage.outputTokens, 3);
});

test('Responses accepts a final completion without a newline after a null keepalive', async t => {
  const events = await streamChunks(t, [
    'data: {"type":"response.output_text.delta","delta":"ok"}\n\ndata: null\n\n',
    'data: {"type":"response.completed","response":{"usage":{"input_tokens":11,"output_tokens":2}}}',
  ], 'openai-responses');
  const receipt = meterTurn(events);
  assert.equal(receipt.apiRequests, 1);
  assert.equal(receipt.usage.inputTokens, 11);
  assert.equal(receipt.usage.outputTokens, 2);
});

test('Null-only streams still fail without a terminal response', async t => {
  const events = await streamChunks(t, ['data: null\n\ndata: null'], 'openai-compatible', /提前断开/);
  assert.ok(!events.some(e => e.kind === 'assistant.message'));
  assert.equal(meterTurn(events).usage, null);
});

test('Invalid SSE data is rejected without echoing the response body', async t => {
  for (const payload of ['unexpected-private-body', '[]', '42']) {
    await streamChunks(t, ['data: ' + payload], 'openai-compatible', error => {
      assert.match(error.message, /SSE/);
      assert.ok(!error.message.includes(payload));
      return true;
    });
    t.mock.restoreAll();
  }
});
