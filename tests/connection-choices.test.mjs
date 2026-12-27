import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createMockModelServer } from './helpers/mock-model-server.mjs';
import { createShiftClient } from './helpers/shift-client.mjs';

async function connect(t, models, params = {}) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'shift-choices-'));
  const client = await createShiftClient({ dataDir });
  const api = await createMockModelServer({ models });
  t.after(async () => {
    await client.close();
    await api.close();
    await rm(dataDir, {recursive:true,force:true});
  });
  const request = {kind:'openai-compatible',label:'Local API',baseUrl:api.baseUrl,...params};
  const result = await client.postJson('/api/connect', request);
  return {api,client,result,request};
}

const incompatible = [
  {id:'text-embedding-3-large',is_default:true}, 'provider/bge-reranker-v2-m3', 'whisper-1', 'voice/tts-1-hd',
  {id:'image-service', output_modalities:['image']}, {id:'custom', task:'embeddings'}, 'embed-english-v3.0',
  {id:'another-image-service',architecture:{output_modalities:['image']}},
];

test('first connect excludes non-chat rows, respects tool capability and provider multipliers without a generation', async t => {
  const {api,client,result} = await connect(t, [...incompatible, 'multimodal-helper', {id:'costly',supports_tool_call:true,credits:'x4'},
    {id:'compact',supports_tool_call:true,credits:'x0.5'}, {id:'plain',supports_tool_call:false,credits:'x0.1'}]);
  assert.equal(result.selection.model,'compact');
  assert.equal(result.modelCount,4);
  const catalog = await client.getJson('/api/connections/' + result.connection.id + '/models');
  assert.deepEqual(catalog.models.map(m=>m.id),['multimodal-helper','costly','compact','plain']);
  assert.equal(catalog.defaultModel,null);
  assert.deepEqual((await client.getJson('/api/state')).selection,result.selection);
  assert.equal(api.requests.length,0);
});

test('an all-embedding endpoint cannot preselect or invent a chat model', async t => {
  const {api,client,result} = await connect(t, incompatible);
  assert.equal(result.selection, null);
  assert.equal(result.modelCount, 0);
  assert.match(result.detail, /没有可用于对话/);
  assert.equal((await client.getJson('/api/state')).selection, null);
  assert.equal(api.requests.length,0);
});

test('provider default and explicit hidden model take precedence over suggestions', async t => {
  const {api,client,result,request} = await connect(t, ['unfamiliar-chat-id', {id:'compact',supports_tool_call:true,credits:'x0.1'},
    {id:'chosen-by-provider',is_default:true}]);
  assert.equal(result.selection.model,'chosen-by-provider');
  const explicit = await client.postJson('/api/connect', {...request,model:'private-vision-chat'});
  assert.equal(explicit.selection.model,'private-vision-chat');
  assert.equal((await client.getJson('/api/state')).selection.model,'private-vision-chat');
  assert.equal(api.requests.length,0);
});

test('creating a gateway cannot silently overwrite an existing account with the same address and name', async t => {
  const {client,result,request,api} = await connect(t, ['existing-chat']);
  const dup = await client.post('/api/connect?new=1', {...request, model:'changed'});
  assert.equal(dup.status,409);
  assert.deepEqual((await client.getJson('/api/state')).selection,result.selection);
  const other = await client.postJson('/api/connect?new=1', {...request,label:'Second account'});
  assert.notEqual(other.connection.id,result.connection.id);
  assert.equal(other.selection.model,'existing-chat');
  assert.equal(api.requests.length,0);
});

test('unknown valid chat aliases survive filter and connect even with an embedding listed first', async t => {
  const {result} = await connect(t, ['text-embedding-3-large', 'vision-lite', 'custom-code-v1']);
  assert.equal(result.modelCount,2);
  assert.equal(result.selection.model,'vision-lite');
});

test('reconnecting a changed catalog drops obsolete automatic picks without replacing explicit aliases', async t => {
  const {api,client,result,request} = await connect(t,['former-chat']);
  assert.equal(result.selection.model,'former-chat');
  api.setModels(incompatible);
  const next = await client.postJson('/api/connect',request);
  assert.equal(next.selection,null);
  assert.equal((await client.getJson('/api/state')).selection,null);
  api.setModels(['new-chat']);
  const active = await client.postJson('/api/connect',request);
  assert.equal(active.selection.model,'new-chat');
  const manual = await client.postJson('/api/connect',{...request,model:'custom-secret-alias'});
  api.setModels(['another-chat']);
  const refreshed = await client.postJson('/api/connect',request);
  assert.equal(refreshed.selection.model,manual.selection.model);
  assert.equal(api.requests.length,0);
});
