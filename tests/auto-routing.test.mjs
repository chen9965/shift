import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createMockModelServer, createGate, sleep } from './helpers/mock-model-server.mjs';
import { createShiftClient } from './helpers/shift-client.mjs';
import { meterTurn, providerPrices, usageLedger } from '../dist/server/usage.js';
import { readDirectReply } from '../dist/server/team-plan.js';
import { plannerAnswer } from '../dist/server/teams.js';

async function setup(t) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'shift-routing-'));
  const client = await createShiftClient({ dataDir });
  const main = await createMockModelServer({ models: ['main'] });
  const pool = await createMockModelServer({ models: ['executor'] });
  t.after(async () => {
    await client.close();
    await Promise.all([main.close(), pool.close()]);
    await rm(dataDir, { recursive:true, force:true });
  });
  const register = async (server, model) => {
    const connection = await client.addApiConnection({ label:model, baseUrl:server.baseUrl, model });
    return { connectionId:connection.id, model };
  };
  const selection = await register(main, 'main');
  const workerSelection = await register(pool, 'executor');
  const request = (params = {}) => ({
    automatic:true, id:randomUUID(), goal:'Analyze the trade-offs', mode:'plan', workspacePath:null, selection, ...params,
  });
  async function launch(params) {
    const team = await client.postJson('/api/teams', request(params));
    const run = await client.waitForTeamStatus(team.id, ['completed','failed']);
    const parent = await client.getJson('/api/sessions/' + run.parentSessionId);
    const messages = parent.events.filter(e => e.kind === 'assistant.message' && e.data.teamRunId === run.id);
    return { run, parent, messages };
  }
  return { client, main, pool, selection, workerSelection, request, launch };
}
const task = (id, dependsOn = []) => ({ id, title:id, instruction:'Handle ' + id, access:'read', dependsOn });
const delegate = (id, args) => ({ toolCalls:[{id, name:'delegate_tasks', arguments:args}] });
const direct = JSON.stringify({ directAnswer:'12', directReason:'Simple arithmetic.' });

test('a turn counts API attempts including retries, preserving cumulative partial usage without inventing price', () => {
  const req = {kind:'model.request',data:{}};
  const frame = data => ({kind:'usage',data});
  const result = meterTurn([req, frame({inputTokens:5,outputTokens:2,reportedUsd:0.02}), frame({inputTokens:5,outputTokens:3,reportedUsd:0.03}), req, req, frame({inputTokens:11})]);
  assert.equal(result.apiRequests, 3);
  assert.equal(result.usage.inputTokens, 11);
  assert.equal(result.usage.outputTokens, 3);
  assert.equal(result.reportedUsd, 0.03);
  assert.ok(result.partialUsage);
  assert.ok(result.partialCost);
  const full = meterTurn([req,frame({inputTokens:6,outputTokens:1,reportedUsd:0}),req,frame({inputTokens:14,outputTokens:4,reportedUsd:0.005})]);
  assert.equal(full.apiRequests, 2);
  assert.equal(full.reportedUsd, 0.005);
  assert.equal(full.usage.inputTokens,14);
  assert.equal(full.partialUsage, undefined);
  assert.equal(full.partialCost, undefined);
  const legacy = meterTurn([frame({inputTokens:11,outputTokens:1})]);
  assert.equal(legacy.apiRequests, undefined);
  assert.equal(legacy.reportedUsd, undefined);
});

test('skill names and descriptions stay out of the initial prompt, but explicit discovery and loading still work', async t => {
  const { client, selection, main } = await setup(t);
  const session = await client.createSession({...selection,mode:'plan'});
  main.setDefault(r => {
    const n=r.toolResults.length;
    if (!n) return {toolCalls:[{id:'find',name:'find_skills',arguments:{query:'产品评审'}}]};
    if (n===1) return {toolCalls:[{id:'load',name:'use_skill',arguments:{id:'product-review'}}]};
    return {text:'Reviewed.'};
  });
  await client.sendMessage(session.id,'Review this product.');
  const detail = await client.waitForSessionStatus(session.id,['completed','failed','idle']);
  assert.equal(main.requests.length,3);
  assert.doesNotMatch(main.requests[0].allText, /product-review|产品评审|gstack|Listed entries are metadata/);
  assert.match(main.requests[1].allText, /product-review/);
  assert.match(main.requests[2].allText, /Act as a product reviewer/);
  assert.equal(detail.events.filter(e=>e.kind==='skill.activated').length,1);
});

test('direct responses require the exact envelope and cannot bypass a requested team, skill or workspace', () => {
  const blank = { automatic:true, tasks:[] };
  for (const text of ['12', 'result ' + direct, '{"directAnswer":"12"}', '{"directAnswer":"12","directReason":" ","tasks":[]}', direct + '...']) {
    assert.equal(readDirectReply(blank, text), undefined);
  }
  for (const extra of [{automatic:false}, {workspacePath:'repo'}, {workerSelection:{}}, {dispatched:true},
    {tasks:[task('a')]}, {preset:'arena'}, {preferredEmployeeIds:['x']}, {taskSkillId:'tdd'}]) {
    assert.equal(readDirectReply({...blank,...extra}, direct), undefined);
  }
  assert.equal(readDirectReply(blank, direct).directAnswer, '12');
});

test('one simple question generates one answer, no placeholder workers and one durable parent notice', async t => {
  const { main, launch, client } = await setup(t);
  main.setDefault({ text:direct });
  const { run, parent, messages } = await launch({goal:'What is 7 + 5?'});
  assert.equal(run.status, 'completed', run.planning[0]?.error);
  assert.equal(run.directReason, 'Simple arithmetic.');
  assert.equal(run.execution.total, 1);
  assert.equal(run.execution.apiRequests, 1);
  assert.equal(run.execution.priced, 0);
  assert.equal(run.tasks.length, 0);
  assert.equal(run.workers.length, 0);
  assert.equal(main.requests.length, 1);
  assert.deepEqual(messages.map(m => m.data.text), ['12']);
  assert.equal(plannerAnswer(run), '12');
  assert.equal(plannerAnswer({...run,tasks:[{...task('later'),status:'queued',attempts:[]}]}), undefined);
  const notices = parent.events.filter(e => e.kind === 'team.notice');
  assert.equal(notices.length, 1);
  assert.equal(notices[0].data.total, 0);
  assert.equal(notices[0].data.directReason, run.directReason);
  assert.equal((await client.getJson('/api/teams/' + run.id)).planning.at(-1).result, '12');
});

test('malformed planner text and a failed tool call never count as direct success', async t => {
  const { main, launch } = await setup(t);
  main.setDefault({ text:'I probably finished.' });
  assert.equal((await launch()).run.status, 'failed');
  main.setDefault(r => !r.toolResults.length ? delegate('bad', {tasks:[]}) : {text:direct});
  assert.equal((await launch()).run.status, 'failed');
});

test('one self-contained read skips a redundant wrap-up while an explicit main/worker split retains review', async t => {
  const { main, pool, workerSelection, launch } = await setup(t);
  const args = {tasks:[task('one')],singleTaskReason:'One continuous close reading.'};
  main.setDefault(r => !r.lastUserText.includes('用户明确选择并行') ? { text:'One result' }
    : !r.toolResults.length ? delegate('read', args) : { text:'Reviewed' });
  pool.setDefault({text:'Worker result'});
  const solo = await launch();
  assert.equal(solo.run.status, 'completed', solo.run.planning[0]?.error);
  assert.equal(main.requests.length, 2);
  assert.equal(solo.messages[0].data.text, 'One result');
  assert.equal(solo.messages[0].data.deliverySessionId, solo.run.tasks[0].attempts[0].sessionId);
  const split = await launch({workerSelection});
  assert.equal(split.run.status, 'completed');
  assert.equal(main.requests.length, 4);
  assert.equal(pool.requests.length, 1);
  assert.equal(pool.requests[0].model, 'executor');
  assert.equal(split.messages[0].data.text, 'Reviewed');
});

test('main delegates two simultaneous workers then appends one dependent worker on the chosen connection with the requested skill', async t => {
  const { main, pool, workerSelection, selection, launch, client } = await setup(t);
  main.setDefault(r => r.toolResults.length === 0 ? delegate('first', { tasks:[task('left'), task('right')] })
    : r.toolResults.length === 1 ? delegate('next', {tasks:[task('merge',['left','right'])]})
    : {text:'Combined and checked'});
  pool.setDefault(async r => { await sleep(180,r.signal); return {text:'Work done'}; });
  const {run, parent, messages} = await launch({workerSelection, taskSkillId:'product-review'});
  assert.equal(run.status, 'completed', run.planning.at(-1)?.error);
  assert.deepEqual(run.tasks.map(t => t.id), ['left','right','merge']);
  assert.equal(run.execution.peak, 2);
  assert.equal(run.execution.apiRequests, 6);
  assert.equal(run.execution.counted, 4);
  assert.ok(run.hasSynthesis);
  assert.deepEqual(run.execution.models.map(r=>[r.role,r.requested,r.apiRequests]),[['main','main',3],['worker','executor',3]]);
  assert.ok(run.execution.elapsedMs > 0);
  assert.deepEqual(run.workerSelection, workerSelection);
  assert.equal(parent.session.connectionId, selection.connectionId);
  assert.equal(parent.session.skillId, null);
  assert.deepEqual(main.requests.map(r => r.model), ['main','main','main']);
  assert.deepEqual(pool.requests.map(r => r.model), ['executor','executor','executor']);
  assert.ok(pool.requests.slice(0,2).every(r => r.endedAt <= pool.requests[2].startedAt));
  for (const entry of [...run.planning, ...run.tasks.flatMap(t => t.attempts)]) {
    const {session} = await client.getJson('/api/sessions/' + entry.sessionId);
    assert.equal(session.skillId, 'product-review');
  }
  for (const r of [...main.requests, ...pool.requests]) assert.match(r.allText, /Act as a product reviewer/);
  assert.deepEqual(messages.map(m => m.data.text), ['Combined and checked']);
});

test('JSON plan also honors worker routing and a pending worker connection cannot be removed', async t => {
  const { main, pool, workerSelection, client, request } = await setup(t);
  const gate = createGate();
  main.setDefault(async r => { await gate.wait(r.signal); return {text:JSON.stringify({tasks:[task('a'),task('b')]})}; });
  pool.setDefault({text:'Worker delivery'});
  const captured = request({workerSelection});
  const run = await client.postJson('/api/teams', captured);
  try {
    const remove = await client.post('/api/connections/' + workerSelection.connectionId + '/delete', {});
    assert.equal(remove.status, 409);
    assert.equal((await client.post('/api/teams', {...captured, workerSelection:captured.selection})).status, 409);
  } finally { gate.release(); }
  const finished = await client.waitForTeamStatus(run.id, ['completed','failed']);
  assert.equal(finished.status, 'completed', finished.planning[0].error);
  assert.equal(main.requests.length, 1);
  assert.deepEqual(pool.requests.map(r => r.model), ['executor','executor']);
  assert.ok(finished.workers.every(w => w.connectionId === workerSelection.connectionId));
  assert.equal((await client.post('/api/connections/' + workerSelection.connectionId + '/delete', {})).status, 200);
});

test('Fast Arena keeps independent review clean and the parent model owns the verdict', async t => {
  const { client, main, pool, selection, workerSelection, launch } = await setup(t);
  main.setDefault({text:'Compared A and B against independent checks.'});
  pool.setDefault({text:'Read-only branch evidence.'});
  const {run,parent} = await launch({preset:'arena-fast',workerSelection,taskSkillId:'tdd'});
  assert.equal(run.status, 'completed', run.arenaReview?.summary);
  assert.equal(run.arenaReview.status, 'read-only');
  assert.equal(run.tasks.length, 5);
  assert.equal(parent.session.connectionId, selection.connectionId);
  for (const job of run.tasks) {
    const { session } = await client.getJson('/api/sessions/' + job.attempts.at(-1).sessionId);
    assert.equal(session.connectionId, (job.id === run.finalArtifactTaskId ? selection : workerSelection).connectionId);
    assert.equal(session.skillId, job.id.startsWith('candidate_') ? 'tdd' : null);
  }
  assert.equal(main.requests.length, 1);
  assert.equal(pool.requests.length, 4);
  assert.equal(run.execution.apiRequests, 5);
  assert.doesNotMatch(main.requests[0].systemText,/测试驱动开发|test-driven development|product-review/);
  assert.equal(pool.requests.filter(r => r.systemText.includes('Matt Pocock')).length, 2);
});

test('invalid skill and missing worker fail before billing either model', async t => {
  const {main, pool, request, client} = await setup(t);
  const badSkill = await client.post('/api/teams', request({taskSkillId:'missing'}));
  assert.equal(badSkill.status, 409);
  const badModel = await client.post('/api/teams', request({workerSelection:{connectionId:'gone',model:'unavailable'}}));
  assert.equal(badModel.status, 404);
  assert.equal(main.requests.length + pool.requests.length, 0);
});

test('a write assignment never bypasses the coordinator review intended for it', async t => {
  const {main,launch} = await setup(t);
  const job = { ...task('write'),access:'write' };
  main.setDefault(r => !r.lastUserText.includes('用户明确选择并行') ? {text:'Work done'}
    : !r.toolResults.length ? delegate('write',{tasks:[job],singleTaskReason:'One shared document.'})
      : {text:'Checked by coordinator'});
  const {run,messages} = await launch({mode:'ask'});
  assert.equal(run.status,'completed',run.planning[0]?.error);
  assert.equal(run.tasks[0].access,'write');
  assert.equal(main.requests.length,3);
  assert.equal(messages[0].data.text,'Checked by coordinator');
});

test('a manually assigned team rejects a skill that no active seat can use', async t => {
  const {client,selection,main} = await setup(t);
  const response = await client.post('/api/teams', {
    id:randomUUID(),mode:'plan',goal:'Read the document',workspacePath:null,planner:null,
    workers:[{...selection, id:'active',name:'',skillId:'tdd'}, {...selection,id:'unused',name:'',skillId:null}],
    tasks:[{...task('read'),workerId:'active'}],taskSkillId:'product-review',
  });
  assert.equal(response.status,400);
  assert.match(response.text,/skill_unassigned/);
  assert.equal(main.requests.length,0);
});

test('Go billing shows balance, list price and allowance separately; credits and BYOK estimates are never added to spend', () => {
  const go = providerPrices({cost:0, opencode:{billing_source:'go',list_cost:0.8,allowance:0.25}});
  assert.equal(go.usd,0);
  assert.equal(providerPrices({cost:10}).usd,undefined);
  assert.equal(providerPrices({cost:10,currency:'EUR'}).usd,undefined);
  assert.equal(providerPrices({cost:0.1,currency:'USD'}).usd,0.1);
  assert.equal(providerPrices({opencode:{list_cost:5}}).usd,undefined);
  const byok = providerPrices({cost:0.3,opencode:{billing_source:'byok',estimated:true,list_cost:0.5}});
  assert.equal(byok.usd,undefined);
  const req = {kind:'model.request',data:{}};
  const frame = p => ({kind:'usage',data:{reportedUsd:p.usd,requestPrices:p.requestPrices}});
  const main = meterTurn([req,frame(go),frame(go),req,frame(go)]);
  const worker = meterTurn([req,frame(byok)]);
  assert.deepEqual(main.referencePrices.list,{usd:1.6,requests:2});
  assert.deepEqual(main.referencePrices.allowance,{usd:0.5,requests:2});
  const {receipt,add} = usageLedger();
  add('main','logical','physical',main);
  add('worker','small','small',worker);
  assert.equal(receipt.apiRequests,3);
  assert.equal(receipt.usd,0);
  assert.equal(receipt.priced,1);
  assert.equal(receipt.partialCost,true);
  assert.deepEqual(receipt.referencePrices.list,{usd:2.1,requests:3});
  assert.deepEqual(receipt.referencePrices.estimate,{usd:0.3,requests:1});
  assert.equal(receipt.models[0].requested,'logical');
  assert.equal(receipt.models[0].reportedModel,'physical');
});
