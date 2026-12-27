import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {execFileSync} from 'node:child_process';
import {mkdtemp, mkdir, realpath, readFile, writeFile, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {HeadlessShift} from '../dist/mcp/runtime.js';
import {AdaptiveWindow,considerRepair,remainingExtra,sealReceipt,matchesSeal} from '../dist/server/arena-adaptive.js';
import {buildAdaptivePlan, readyByDependencyDepth} from '../dist/server/team-plan.js';
import {arenaVerdict} from '../dist/server/team-arena.js';

const selection={model:'offline',connectionId:'fixture'};
const plan=()=>({...buildAdaptivePlan('Fix the output',selection),preset:'arena-adaptive',mode:'ask',status:'running',arenaBaseline:'base'});
const winner='WINNER: A\nPOLISH_NEEDED: NO';
const snap={tree:'tree',baseline:'base',sha256:'1'.repeat(64),hasPatch:true,blockers:[],withheld:false,preview:'diff'};
const check={kind:'tool.result',data:{name:'run_command',ok:true,testId:'unit',testsPassed:true,checkedTree:'tree'}};
const event=async (w,n)=>{for(let i=1;i<=n;i++)if(!await w.afterTools(i))return i;return n};
test('Adaptive windows never reward repeated reads, repeated test output or oscillating patches',async()=>{
  let tree='tree';
  const grants=[];
  const w=new AdaptiveWindow(async()=>({...snap,tree}),()=>96,d=>grants.push(d.grant),()=> 'boundary case');
  assert.equal(await event(w,40),40);
  assert.equal(w.limit,56);
  w.observe(check.data);
  assert.equal(await w.afterTools(56),true);
  tree='v2';
  assert.equal(await w.afterTools(64),true);
  tree='tree';
  w.observe(check.data);
  assert.equal(await w.afterTools(80),false);
  assert.deepEqual(grants,[16,8,16,0]);
  assert.equal(await w.afterTools(81),false);
  for(const s of [{...snap,hasPatch:false},{...snap,withheld:true},{...snap,blockers:['patch-truncated']}]) {
    const x=new AdaptiveWindow(async()=>s,()=>96,()=>{},()=>'');
    assert.equal(await x.afterTools(40),false);
  }
});
test('Concurrent writers cannot claim the same last allowance. Completed attempts release unspent grants.',async()=>{
  const run=plan();
  const workers=run.tasks.filter(t=>t.id.startsWith('candidate_'));
  const live=new Map();
  for(const t of workers) {
    t.attempts.push({sessionId:t.id});
    live.set(t.id,new AdaptiveWindow(async()=>snap,()=>remainingExtra(run,k=>live.get(k)?.limit),()=>{},()=>''));
  }
  workers[0].attempts.unshift({sessionId:'old1',apiRequests:100},{sessionId:'old2',apiRequests:70});
  const result=await Promise.all([...live.values()].map(w=>w.afterTools(40)));
  assert.equal(result.filter(Boolean).length,1);
  assert.equal(remainingExtra(run,k=>live.get(k)?.limit),0);
  assert.equal(remainingExtra(run,()=>undefined),6);
});
test('Settled edges are opt-in. A failed, cancelled or changed peer cannot take ownership of a verified patch.',()=>{
  const run=plan(), task=id=>run.tasks.find(t=>t.id===id);
  for(const t of run.tasks){
    if(['judge_adaptive','challenge'].includes(t.id))continue;
    t.status=t.id==='candidate_b'?'failed':'completed';
    t.attempts.push({sessionId:t.id,status:t.status,arenaTree:snap.tree,checkpoint:sealReceipt(snap,[check],true)});
  }
  assert.deepEqual(readyByDependencyDepth(run.tasks),[]);
  assert.deepEqual(readyByDependencyDepth(run.tasks,true).map(t=>t.id),['challenge']);
  const a=task('candidate_a');
  assert(matchesSeal(run,a,snap));
  assert(!matchesSeal(run,a,{...snap,tree:'changed'}));
  assert(!matchesSeal(run,a,{...snap,sha256:'different'}));
  assert(!matchesSeal(run,task('candidate_b'),snap));
  const judge=(answer,s=snap)=>arenaVerdict(run,answer,new Map([['candidate_a',s]]),()=>[check]);
  assert.equal(judge(winner).status,'checks-passed');
  assert.equal(judge('WINNER: NONE').deliverySessionId,undefined);
  assert.equal(judge(winner,{...snap,tree:'drift'}).deliverySessionId,undefined);
  assert.equal(judge(winner,{...snap,blockers:['secret-leak']}).deliverySessionId,undefined);
  assert.equal(judge(winner,{...snap,baseline:'other'}).deliverySessionId,undefined);
  a.status='failed';a.attempts[0].checkpoint=sealReceipt(snap,[check],false);
  assert.equal(judge(winner).status,'needs-review');
  assert.equal(judge(winner).deliverySessionId,a.id);
  a.status='cancelled';assert.equal(judge(winner).deliverySessionId,undefined);
});
test('A challenge can insert exactly one isolated repair. A clean result or user stop spawns no extra work.',()=>{
  for (const mode of ['repair','checked','cancelled','partial','readonly']) {
    const run=plan();
    if(mode==='readonly')run.mode='plan';
    for(const t of run.tasks.filter(t=>t.id!=='judge_adaptive')) {
      t.status=mode==='cancelled'&&t.id==='candidate_b'?'cancelled':'completed';
      t.attempts.push({sessionId:t.id,result:mode==='repair'?'REPAIR: YES':'REPAIR: NO',
        checkpoint:sealReceipt(snap,mode==='partial'?[]:[check],true)});
    }
    considerRepair(run);considerRepair(run);
    const extra=run.tasks.filter(t=>t.id==='candidate_c');
    assert.equal(extra.length,Number(['repair','partial'].includes(mode)));
    if(extra.length){
      assert.equal(extra[0].access,'write');
      assert.deepEqual(run.tasks.at(-1).dependsOn,[...extra[0].dependsOn,'candidate_c']);
    }
  }
});

// Exercise the real Responses parser, runtime, Git worktrees, native test receipt,
// and parent handoff. This server only implements a synthetic local file task.
async function live(t,mode){
  const root=await realpath(await mkdtemp(join(tmpdir(),'shift-adaptive-'))),repo=join(root,'repo'),db=join(root,'db');
  await mkdir(repo);
  const git=(...args)=>execFileSync('git',args,{cwd:repo,encoding:'utf8',windowsHide:true}).trim();
  git('init','-qb','base');git('config','core.autocrlf','false');
  await writeFile(join(repo,'check.test.mjs'),"import {readFileSync} from 'node:fs';import assert from 'node:assert';import test from 'node:test';test('fixture',()=>assert.match(readFileSync('answer.txt','utf8'),/^ok [ABC]/))\n");
  git('add','.');git('-c','user.name=Fixture','-c','user.email=test@example.invalid','-c','commit.gpgsign=false','commit','-qm','base');
  const counts={},seen=[],scoped=new Set(),unscoped=new Set(),limits=[],returned=[];
  const server=createServer(async(req,res)=>{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const b=JSON.parse(Buffer.concat(chunks));
    const prompt=b.input[0].content;
    const stage=[['Map the requested','scout'],['Independently derive','spec'],['Implement a complete solution','A'],
      ['Build an independent','B'],['Read-only. Challenge','check'],['Implement a complete corrected','C'],['Read-only. Compare','judge']]
      .find(([prefix])=>prompt.split('\n')[1].startsWith(prefix))?.[1];
    if(!stage){res.writeHead(400);res.end();return}
    (b.tools.some(tool=>tool.name==='read_candidate_diff')?scoped:unscoped).add(stage);
    counts[stage]=(counts[stage]??0)+1;
    if (b.max_output_tokens) limits.push([stage,b.max_output_tokens]);
    const i=counts[stage],id=randomUUID();
    const say=text=>[{type:'response.output_text.delta',delta:text},{type:'response.completed',response:{model:'offline',output:[{type:'message',role:'assistant',content:[{type:'output_text',text}]}]}}];
    const call=(name,args)=>[{type:'response.completed',response:{model:'offline',output:[{type:'function_call',call_id:'c'+id,name,arguments:JSON.stringify(args)}]}}];
    let reply;
    if(stage==='judge'){seen.push(prompt);reply=say(mode==='repair'?'WINNER: C\nPOLISH_NEEDED: NO':winner)}
    else if(stage==='check'&&mode==='repair'&&i===1)reply=call('read_candidate_diff',{candidate:'A',offset:0});
    else if(stage==='check')reply=say(mode==='repair'?'Regression found.\nBASE: B\nREPAIR: YES':'REPAIR: NO');
    else if(['scout','spec'].includes(stage))reply=say('Check the file.');
    else if(mode==='peer'&&stage==='B')reply=call('list_files',{path:'.'});
    else if(i===1)reply=call('write_file',{path:'answer.txt',expectedHash:stage==='C'?createHash('sha256').update('ok B\n').digest('hex'):null,content:'ok '+stage+'\n'});
    else if(mode==='peer'&&stage==='A'&&i<=40)reply=call('read_file',{path:'answer.txt'});
    else if(mode==='feedback'&&i===2)reply=say('Ready, unchecked.');
    else if(mode==='feedback'&&i===3) {
      returned.push([stage,b.input.at(-1).content]);
      reply=call('run_command',{program:'node',args:['--test','check.test.mjs']});
    } else if(i===(mode==='peer'?41:2))reply=call('run_command',{program:'node',args:['--test','check.test.mjs']});
    else reply=say('Done.');
    res.writeHead(200,{'content-type':'text/event-stream'});
    res.end(reply.map(e=>'data: '+JSON.stringify(e)+'\n\n').join(''));
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const env={SHIFT_BASE_URL:'http://127.0.0.1:'+server.address().port+'/v1',SHIFT_PROTOCOL:'openai-responses',SHIFT_MODEL:'offline'};
  const oldEnv=Object.fromEntries([...Object.keys(env),'SHIFT_API_KEY','NODE_TEST_CONTEXT'].map(k=>[k,process.env[k]]));
  // Node refuses to launch another test runner inside a test child unless it is explicitly isolated.
  delete process.env.NODE_TEST_CONTEXT;
  delete process.env.SHIFT_API_KEY;
  Object.assign(process.env,env);
  t.after(()=>{for(const [k,v]of Object.entries(oldEnv)){if(v===undefined)delete process.env[k];else process.env[k]=v}});
  const runtime=await HeadlessShift.open({dataDir:db,env});
  t.after(async()=>{await runtime.close();server.closeAllConnections();server.close();await rm(root,{recursive:true,force:true,maxRetries:3})});
  const result=await runtime.runParallel({goal:'Fix output locally',workspacePath:repo,preset:'arena-adaptive',...runtime.resolveSelection('Shift Custom (env)','offline'),approvalPolicy:'auto',wait:true,timeoutMs:0});
  assert.equal(counts.judge,1,JSON.stringify([counts,result.tasks.map(t=>[t.id,t.error])]));
  const probes=runtime.store.db.prepare("select json_extract(data, '$.output') as out from events where kind='tool.result' and json_extract(data,'$.name')='run_command'").all();
  assert.equal(result.status,'completed',JSON.stringify([result.arenaReview,probes,result.tasks.map(t=>[t.id,t.error])]));
  assert.equal(result.reviewValidity,'current');
  assert.equal(result.application,'unapplied');
  assert.equal(result.arenaReview.status,'checks-passed');
  assert.equal(result.arenaReview.winner,mode==='repair'?'C':'A');
  assert.equal(git('status','--porcelain'),'');
  const run=runtime.teams.get(result.runId);
  if(mode==='feedback'){
    assert.deepEqual(limits,[['check',16384],['judge',16384]]);
    assert.equal(returned.length,2);
    assert.deepEqual(returned.map(x=>x[0]).sort(),['A','B']);
    for (const [,text] of returned) assert.match(text,/No supported test runner/);
    assert.equal(probes.length,2);
    for (const p of probes) assert.equal(JSON.parse(p.out).shiftTest.result,'passed');
    assert.equal(counts.A,4);assert.equal(counts.B,4);assert.equal(counts.C,undefined);
    assert.equal(run.adaptiveRepair,'not-needed');
    const receipts=runtime.store.db.prepare("SELECT data FROM events WHERE kind='arena.feedback'").all();
    assert.equal(receipts.length,2);
    for (const r of receipts) assert.equal(JSON.parse(r.data).reason,'untested');
  } else if(mode==='peer'){
    assert.equal(counts.B,40);assert.equal(counts.A,42);assert.equal(counts.C,undefined);
    assert.equal(run.tasks.find(t=>t.id==='candidate_b').status,'failed');
    assert.match(seen[0],/"available":false/);
  } else {
    assert.equal(counts.C,3);assert.equal(run.adaptiveRepair,'requested');
    assert.deepEqual([...scoped].sort(),['C','check','judge']);
    for(const actor of ['A','B','spec','scout'])assert(unscoped.has(actor));
    const seed=runtime.store.db.prepare("SELECT data FROM events WHERE kind='arena.repair'").all();
    assert.equal(seed.length,1);
    const receipt=JSON.parse(seed[0].data).seed;
    assert.equal(receipt.source,'candidate_b');
    assert.equal(receipt.sha256,run.tasks.find(t=>t.id==='candidate_b').attempts[0].checkpoint.sha256);
    const reads=runtime.store.db.prepare("SELECT data FROM events WHERE kind='tool.result' AND json_extract(data,'$.name')='read_candidate_diff'").all();
    assert.equal(reads.length,1);assert.equal(JSON.parse(reads[0].data).ok,true);assert.match(reads[0].data,/\+ok A/);
    for(const name of ['a','b','c']){
      const a=run.tasks.find(t=>t.id==='candidate_'+name).attempts.at(-1);
      const d=runtime.store.session(a.sessionId).executionPath;
      assert.equal((await readFile(join(d,'answer.txt'),'utf8')).trim(),'ok '+name.toUpperCase());
      assert.equal(execFileSync('git',['diff','--cached','--name-only'],{cwd:d,encoding:'utf8'}).trim(),'');
    }
    for(const name of ['A','B','C'])assert(seen[0].includes('+ok '+name));
  }
  for(const x of result.tasks.filter(x=>x.checkpoint?.state==='ready')){
    const buf=await readFile(join(db,'arena-patches',x.checkpoint.sha256+'.patch'));
    assert.equal(createHash('sha256').update(buf).digest('hex'),x.checkpoint.sha256);
    assert.equal(x.checkpoint.verifiedCommands,1);
  }
  const session=runtime.store.session(result.arenaReview.deliverySessionId);
  await writeFile(join(session.executionPath,'answer.txt'),'drift\n');
  const changed=await runtime.getRunStatus(run.id,true);
  assert.equal(changed.reviewValidity,'changed');
  assert.equal(changed.arenaReview.status,'needs-review');
}
test('Adaptive returns unchecked drafts to each writer once, then verifies the real final trees without a repair',t=>live(t,'feedback'));
test('Adaptive delivers the verified peer beyond 40 calls despite a stalled sibling',t=>live(t,'peer'));
test('Adaptive repair creates its own patch without mutating A or B',t=>live(t,'repair'));
