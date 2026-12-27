import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm, writeFile, readFile, mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { commandLaunch, releaseCommandTemp } from '../dist/server/command-scope.js';
import { toolsFor, runTool } from '../dist/server/tools.js';
import { testRunner, testOutputPassed } from '../dist/server/team-arena.js';
import { AdaptiveWindow, reviewInputs, orderForReview } from '../dist/server/arena-adaptive.js';
import { buildAdaptivePlan, workerPrompt } from '../dist/server/team-plan.js';

async function withEnv(values,fn) {
  const saved=Object.fromEntries(Object.keys(values).map(k=>[k,process.env[k]]));
  for(const [key,value] of Object.entries(values)) {
    if (value===undefined) delete process.env[key];else process.env[key]=value;
  }
  try{return await fn()}finally{
    for(const [key,value] of Object.entries(saved)){
      if(value===undefined)delete process.env[key];else process.env[key]=value;
    }
  }
}
const s={mode:'isolated',workspacePath:'original',executionPath:'branch'};
test('isolated launches reset inherited Git and shell checkout state without mutating the host',async()=>{
  await withEnv({SHIFT_LINUX_WRITE_GUARD:undefined,PWD:'original',GIT_INDEX_FILE:'unwanted',GIT_DIR:'.git',GIT_COMMON_DIR:'old',INIT_CWD:'original'},async()=>{
    const c=await commandLaunch(s,false,'branch','python',['-m','pytest'],new AbortController().signal);
    assert.equal(c.program,'python');
    assert.deepEqual(c.args,['-m','pytest']);
    assert.equal(c.env.PWD,'branch');
    for(const k of ['GIT_DIR','GIT_INDEX_FILE','GIT_COMMON_DIR','INIT_CWD'])assert.equal(c.env[k],undefined);
    assert.equal(process.env.PWD,'original');
    assert.equal(c.guarded,false);
  });
});
test('misconfigured enforcement fails closed for isolated authors and read-only verification',async()=>{
  await withEnv({SHIFT_LINUX_WRITE_GUARD:'untrusted-relative-path'},async()=>{
    for(const mode of ['isolated','plan']){
      const ctx={session:{...s,mode},allowVerifyCommands:true};
      assert.match(toolsFor(ctx).find(x=>x.function.name==='run_command').function.description,/TMPDIR/);
      await assert.rejects(commandLaunch(ctx.session,true,'branch','node',[],new AbortController().signal));
    }
  });
});
test('early inspection emits no grants, identifies unsafe or missing work and reveals no raw evidence', async()=>{
  let state={tree:'v',hasPatch:true,withheld:true,blockers:['private-file-name']};
  const grants=[];
  const win=new AdaptiveWindow(async()=>state,()=>96,t=>grants.push(t),()=>'');
  assert(await win.afterTools(16));assert.equal(win.progress.issue,'blocked');
  assert(!win.notice.includes('private-file-name'));
  assert(await win.afterTools(17));assert.equal(win.progress,undefined);
  state={...state,hasPatch:false,withheld:false,blockers:[]};
  assert(await win.afterTools(28));assert.equal(win.progress.issue,'empty');
  assert.equal(win.limit,40);assert.deepEqual(grants,[]);
  assert(!await win.afterTools(40));assert.equal(grants[0].grant,0);
});
test('the readiness prompt requires a current result but never repeats a successful test', async()=>{
  const snap={tree:'v',hasPatch:true,withheld:false,blockers:[]};
  for(const [checkedTree,ok,expected] of [['v',true,undefined],['v',false,'failed'],['older',true,'unverified']]){
    const win=new AdaptiveWindow(async()=>snap,()=>96,()=>assert.fail(),()=>'');
    win.observe({name:'run_command',testId:'t',checkedTree,ok,testsPassed:ok});
    await win.afterTools(28);
    assert.equal(win.progress?.issue,expected);
  }
});
test('judgment removes author narratives and prior recommendations without changing the dependency graph',()=>{
  const run={...buildAdaptivePlan('real goal',{model:'m',connectionId:'c'}),goal:'real goal',preset:'arena-adaptive'};
  const judge=run.tasks.at(-1);
  const deps=[...judge.dependsOn];
  for(const t of run.tasks)t.attempts.push({result:t.id==='spec_tester'?'independent case':'untrusted claim'});
  const input=workerPrompt(run,reviewInputs(judge)).text;
  assert(!input.includes('untrusted claim'));assert(input.includes('independent case'));
  assert.deepEqual(judge.dependsOn,deps);
  const cases=[{id:'candidate_a'},{id:'candidate_b'},{id:'candidate_c'}];
  const observed=orderForReview(cases,new Map([['candidate_a',{sha256:'f'.repeat(64)}],
    ['candidate_c',{sha256:'2'.repeat(64)}],['candidate_b',{sha256:'6'.repeat(64)}]]));
  assert.deepEqual(observed.map(i=>i.id),['candidate_c','candidate_b','candidate_a']);
  assert.equal(cases[0].id,'candidate_a');
});
test('no-bytecode runners can record evidence, probes and commands disguised as tests cannot',()=>{
  assert(testRunner('python3',['-B','-u','-m','unittest']));
  assert(testRunner('python',['-Bu','-m','pytest','-q']));
  assert(!testRunner('python',['-B','-c','print(1)','-m','pytest']));
  assert(!testRunner('python',['-B','-m','pytest','--collect-only']));
  assert(!testOutputPassed('stale: 9 passed','python',['-B','-m','unittest']));
  assert(testRunner('node',['--no-warnings','--test']));
  assert(!testRunner('node',['--no-warnings','-e','--test']));
});

test('integration with the built guard blocks a command writing into the original even through a subprocess',
{skip:process.platform!=='linux'||!process.env.SHIFT_LINUX_WRITE_GUARD},async()=>{
  const root=await realpath(await mkdtemp(path.join(tmpdir(),'scope-test-')));
  const workspacePath=path.join(root,'original'),executionPath=path.join(root,'branch');
  await mkdir(workspacePath);await mkdir(executionPath);
  const src=path.join(workspacePath,'source.txt');await writeFile(src,'saved');
  const c=new AbortController(),events=[];
  const ctx={session:{mode:'isolated',workspacePath,executionPath},signal:c.signal,pendingTools:new Set(),
    emit:(kind,data)=>events.push([kind,data]),approve:async()=>true};
  try{
    const run=async js=>JSON.parse(await runTool(ctx,'run_command',{program:process.execPath,args:['-e',js]}));
    const first=await run("require('fs').writeFileSync('out.txt','branch');console.log(process.env.TMPDIR)");
    assert.equal(first.exitCode,0);assert.equal(first.writePolicy,'landlock');
    const scratch=first.stdout.trim();
    const blocked=await run("require('child_process').execFileSync(process.execPath,['-e',"+JSON.stringify("require('fs').writeFileSync("+JSON.stringify(src)+",'changed')")+"])");
    assert.notEqual(blocked.exitCode,0);
    assert.equal(await readFile(src,'utf8'),'saved');
    assert.equal(await readFile(path.join(executionPath,'out.txt'),'utf8'),'branch');
    assert.equal((await run("console.log(process.env.TMPDIR)")).stdout.trim(),scratch);
    assert.equal(events.filter(([k,e])=>k==='tool.result'&&e.writePolicy==='landlock').length,3);
    await releaseCommandTemp(c.signal);
    await assert.rejects(stat(scratch),{code:'ENOENT'});
  }finally{
    await releaseCommandTemp(c.signal);
    await rm(root,{recursive:true,force:true});
  }
});
