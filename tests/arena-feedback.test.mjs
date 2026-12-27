import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {AdaptiveWindow, sealReceipt, evidenceRank} from '../dist/server/arena-adaptive.js';
import {reviewBook} from '../dist/server/arena-repair.js';
import {apiTurn} from '../dist/server/api-model.js';
import {createHash} from 'node:crypto';

const tree='current';
const snap={tree,baseline:'base',hasPatch:true,withheld:false,blockers:[],sha256:'a'.repeat(64)};
const passed={name:'run_command',checkedTree:tree,ok:true,testId:'unit',testsPassed:true};
const capture=events=>sealReceipt(snap,events.map(data=>({kind:'tool.result',data})),true);
const gate=(s=snap,examples='')=>new AdaptiveWindow(async()=>s,()=>96,()=>assert.fail('No budget decision expected'),()=>examples);

test('The same command replaces old evidence. Four outcomes stay distinct and partial runs earn no approval',()=>{
  const events=[{...passed,ok:false},passed,{...passed,checkedTree:'earlier',testId:'stale'},
    {...passed,ok:false,testId:'broken'},{...passed,checkedTree:null,testId:'moved'}];
  const s=capture(events);
  assert.deepEqual([s.verifiedCommands,s.failedCommands,s.staleCommands,s.unconfirmedCommands],[1,1,1,1]);
  assert.equal(evidenceRank(s),0);
  assert.equal(evidenceRank(capture([passed])),3);
  assert.equal(evidenceRank(capture([passed,events[2]])),2);
  assert.equal(evidenceRank(capture([events[2]])),1);
  assert.equal(evidenceRank({verifiedCommands:1,failedCommands:1}),0);
  assert.equal(capture([{...passed,testId:''}]).verifiedCommands,0);
  assert.equal(sealReceipt(snap,[],false).state,'partial');
});
test('An unconfirmed command is not a known failure when choosing the seed, even against a critic vote',()=>{
  const tasks=[{id:'challenge',status:'completed',attempts:[{result:'BASE: A'}]}];
  const snapshots=new Map(),bodies=new Map();
  for(const letter of ['a','b']){
    const id='candidate_'+letter;
    const sha256=createHash('sha256').update(id).digest('hex');
    const status=letter==='a'?{...passed,ok:false}:{...passed,checkedTree:'old'};
    snapshots.set(id,{...snap,sha256});bodies.set(id,id);
    tasks.push({id,status:'completed',attempts:[{arenaTree:tree,checkpoint:{...capture([status]),sha256}}]});
  }
  assert.equal(reviewBook({arenaBaseline:'base',tasks},snapshots,bodies).repairSource().id,'candidate_b');
});
test('A draft can receive one targeted diagnostic without a new turn or extra budget',async()=>{
  const cases=[
    [{hasPatch:false},null,'empty'], [{withheld:true,blockers:['sensitive-content']},null,'blocked'],
    [{},null,'untested'], [{},{...passed,ok:false},'failed'],[{}, {...passed,checkedTree:'prior'},'stale'],
    [{},{...passed,checkedTree:null},'unconfirmed'],[{}, {...passed,testsPassed:false},'unconfirmed']];
  for(const [changes,event,reason] of cases) {
    const w=gate({...snap,...changes},'blind example');
    if(event)w.observe({...event,output:'private text'});
    const check=await w.beforeFinish(38);
    assert.equal(check.receipt.reason,reason);
    assert.match(check.text,/blind example/);
    assert.doesNotMatch(check.text+JSON.stringify(check.receipt),/private text/);
    assert.equal(w.checkingDraft,false);
    assert.equal(await w.beforeFinish(39),undefined);
    assert.equal(await w.beforeFinish(12),undefined);
    assert.equal(w.limit,40);
  }
  for(const step of [39,40])assert.equal(await gate().beforeFinish(step),undefined);
  const w=gate();w.observe(passed);
  assert.equal(await w.beforeFinish(8),undefined);
});
test('Independent case data reaches a working candidate at most once, even if the case arrives late',async()=>{
  let cases='';
  const w=new AdaptiveWindow(async()=>snap,()=>96,()=>{},()=>cases);
  await w.afterTools(3); assert.equal(w.notice,'');
  cases='edge: 42'; await w.afterTools(6); assert.match(w.notice,/edge: 42/);
  await w.afterTools(9);assert.equal(w.notice,'');
  assert.doesNotMatch((await w.beforeFinish(12)).text,/edge: 42/);
});

test('An oscillating test cannot renew the same unchanged checkout twice',async()=>{
  const decisions=[];
  const w=new AdaptiveWindow(async()=>snap,()=>96,d=>decisions.push(d),()=>'');
  w.rememberSeed(tree);
  w.observe(passed);assert.equal(await w.afterTools(40),true);
  w.observe({...passed,ok:false}); w.observe(passed);
  assert.equal(await w.afterTools(48),false);
  assert.deepEqual(decisions.map(d=>d.grant),[8,0]);
  assert.equal(decisions[1].reason,'no-progress');
});
const say=(text,done=true)=>[{type:'response.output_text.delta',delta:text},
  {type:done?'response.completed':'response.incomplete',response:{
    model:'local',output:[{type:'message',role:'assistant',content:[{type:'output_text',text}]}],
    incomplete_details:done?null:{reason:'max_output_tokens'},usage:{input_tokens:12,output_tokens:31}}}];
async function fixture(t,sequence,options={},kind='openai-responses') {
  const seen=[],events=[];
  const server=createServer(async(req,res)=>{
    const blocks=[];for await (const block of req)blocks.push(block);
    seen.push(JSON.parse(Buffer.concat(blocks)));
    const frames=sequence[seen.length-1];
    if(!frames){res.writeHead(422);res.end();return}
    res.writeHead(200,{'Content-Type':'text/event-stream'});
    res.end(frames.map(e=>'data: '+JSON.stringify(e)+'\n\n').join(''));
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close()});
  const ctx={session:{id:'test',mode:options.adaptiveWindow?'isolated':'plan',model:'local'},
    signal:new AbortController().signal,pendingTools:new Set(),emit:(kind,data)=>events.push({kind,data}),...options};
  const profile={kind,model:'local',label:'test',baseUrl:'http://127.0.0.1:'+server.address().port+'/v1'};
  const call=()=>apiTurn(ctx,profile,undefined,[{kind:'user.message',data:{text:'Verify behavior.'}}],'');
  return {seen,events,call};
}
test('An unfinished decision is metered and cannot win, even if a partial response includes a marker',async t=>{
  const {call,seen,events}=await fixture(t,[say('WINNER: A',false),say('WINNER: B')],{adaptiveReview:true});
  await call();
  assert.deepEqual(seen.map(p=>p.max_output_tokens),[16384,32768]);
  assert.doesNotMatch(JSON.stringify(seen[1]),/WINNER: A/);
  assert.deepEqual(events.filter(e=>e.kind==='assistant.message').map(e=>e.data.text),['WINNER: B']);
  assert.equal(events.filter(e=>e.kind==='usage').at(-1).data.outputTokens,62);
  assert.equal(events.filter(e=>e.kind==='arena.review-length').length,1);
});
test('Multiple incomplete reviews fail closed and never produce a verdict',async t=>{
  const {call,seen,events}=await fixture(t,Array(3).fill(say('WINNER: C',false)),{adaptiveReview:true});
  await assert.rejects(call,/未完成/);
  assert.deepEqual(seen.map(p=>p.max_output_tokens),[16384,32768,65536]);
  assert.equal(events.some(e=>e.kind==='assistant.message'),false);
});
test('The normal API keeps its stream. Only the adaptive writer gets a private draft check',async t=>{
  const ordinary=await fixture(t,[say('ok')]);await ordinary.call();
  assert.equal(ordinary.seen[0].max_output_tokens,undefined);
  assert.equal(ordinary.events.some(e=>e.kind==='assistant.delta'),true);
  const {call,seen,events}=await fixture(t,[say('tentative'),say('limitations')],{adaptiveWindow:gate()});
  await call();
  assert.deepEqual(seen.map(p=>p.max_output_tokens),[undefined,undefined]);
  assert.match(JSON.stringify(seen[1].input),/tentative/);
  assert.match(seen[1].input.at(-1).content,/No supported test runner/);
  assert.deepEqual(events.filter(e=>e.kind==='assistant.message').map(e=>e.data.text),['limitations']);
  assert.equal(events.filter(e=>e.kind==='arena.feedback').length,1);
});
test('Cancelling the candidate during inspection cannot schedule another request',async t=>{
  const controller=new AbortController();
  const w=new AdaptiveWindow(async()=>{controller.abort();return snap},()=>96,()=>{},()=>'');
  const {seen,call}=await fixture(t,[say('tentative')],{adaptiveWindow:w,signal:controller.signal});
  await assert.rejects(call,{name:'AbortError'});
  assert.equal(seen.length,1);
});
test('Chat Completions feedback keeps the required assistant packet and never expands the review option',async t=>{
  const chat=text=>[{choices:[{delta:{content:text,reasoning_content:'stub'},finish_reason:'stop'}]}];
  const {call,seen,events}=await fixture(t,[chat('first'),chat('second')],{adaptiveWindow:gate()},'openai-compatible');
  await call();
  assert.equal(seen[1].max_output_tokens,undefined);
  assert.deepEqual(seen[1].messages.at(-2),{role:'assistant',content:'first',reasoning_content:'stub'});
  assert.deepEqual(events.filter(e=>e.kind==='assistant.message').map(e=>e.data.text),['second']);
});
