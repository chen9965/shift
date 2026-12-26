import test from 'node:test';
import assert from 'node:assert/strict';
import { arenaVerdict, visibleText, testOutputPassed, testRunner, reviewDiff, taskLabel } from '../dist/server/team-arena.js';
import { buildPresetPlan } from '../dist/server/team-plan.js';

const selected = {connectionId:'local',model:'explicit'};
const pass = 'WINNER: A\nPOLISH_NEEDED: NO';
const receipt = (extra={}) => ({kind:'tool.result',data:{name:'run_command',testId:'t',ok:true,testsPassed:true,checkedTree:'tree-a',...extra}});
function example(preset='arena-fast', mode='ask') {
  const run = {preset,mode,arenaBaseline:'same',...buildPresetPlan(preset,'Change and test',selected,mode==='plan')};
  const current = new Map();
  for (const task of run.tasks) {
    task.attempts = [{sessionId:task.id+'-session',result:'VERDICT: PASS'}];
    if (task.id.startsWith('candidate_')) {
      const tree = 'tree-'+task.id.at(-1);
      task.attempts[0].arenaTree = tree;
      current.set(task.id,{tree,baseline:run.arenaBaseline,hasPatch:true,sha256:task.id,blockers:[]});
    }
  }
  return {run,current,judge:(answer=pass,events=[receipt()])=>arenaVerdict(run,answer,current,t=>t.id==='candidate_a'?events:[])};
}

test('Both Arena presets leave review read-only and point to the chosen isolated candidate',()=>{
  for (const preset of ['arena','arena-fast']) {
    const {run,judge}=example(preset);
    assert.equal(run.tasks.find(t=>t.id===run.finalArtifactTaskId).access,'read');
    assert.ok(run.workers.every(w=>w.model===selected.model));
    const review=judge();
    assert.equal(review.status,'checks-passed');
    assert.equal(review.checks,1);
    assert.equal(review.deliverySessionId,'candidate_a-session');
    assert.equal(review.patchSha256,'candidate_a');
    const read=example(preset,'plan');
    assert.ok(read.run.tasks.every(t=>t.access==='read'));
    assert.ok(read.run.tasks.every(t=>!/源码|测试命令|盲写|候选实现/.test(t.title)));
    assert.ok(read.run.workers.every(w=>w.name===read.run.tasks.find(t=>t.workerId===w.id).title));
    assert.equal(read.judge('Analysis only',[]).status,'read-only');
  }
});

test('Review cannot accept ambiguous, incomplete or contradictory decisions',()=>{
  const {run,judge}=example('arena');
  for (const answer of ['', 'WINNER: A', 'WINNER: A\nPOLISH_NEEDED: YES', pass+'\nWINNER: B', pass+'\n**VERDICT**: REVISE', pass+'\nNote POLISH_NEEDED: YES']) {
    assert.equal(judge(answer).status,'needs-review');
  }
  run.tasks.find(t=>t.id==='verifier_a').attempts[0].result='VERDICT: REVISE';
  assert.equal(judge().status,'needs-review');
  assert.equal(visibleText('Conclusion\n**WINNER:** A\nPOLISH_NEEDED: NO\nVERDICT： PASS'),'Conclusion');
  assert.equal(taskLabel({tasks:[{}],workers:[]},{title:'Deliverable',instruction:'hidden'}),'Deliverable');
});

test('Successful ordinary commands, stale trees and missing or failed checks cannot establish test success',()=>{
  const {judge,current}=example();
  for (const events of [[],[receipt({testId:undefined})],[receipt({checkedTree:'tree-b'})],[receipt({ok:false})],[receipt({testsPassed:false})],
     [receipt(),receipt({testId:'other',ok:false})],[receipt(),receipt({checkedTree:null})]]) {
    assert.equal(judge(pass,events).status,'needs-review');
  }
  assert.equal(judge(pass,[receipt({ok:false}),receipt()]).checks,1);
  current.get('candidate_b').baseline='another-commit';
  assert.equal(judge().status,'needs-review');
  current.delete('candidate_b');
  assert.equal(judge().status,'needs-review');
});

test('Arena checks the selected attempt checkpoint even when tests match the live tree',()=>{
  for (const preset of ['arena-fast','arena']) {
    const {run,current,judge}=example(preset);
    const attempt=run.tasks.find(t=>t.id==='candidate_a').attempts.at(-1);
    const snapshot=current.get('candidate_a');
    // The candidate changed after completion but before the judge took its first snapshot.
    snapshot.tree='edited';
    const source=preset==='arena'?'verifier_a':'candidate_a';
    const review=arenaVerdict(run,pass,current,t=>t.id===source?[receipt({checkedTree:'edited'})]:[]);
    assert.equal(review.status,'needs-review');
    assert.equal(review.checks,0);

    snapshot.tree=attempt.arenaTree;
    assert.equal(judge().status,'checks-passed');
    run.arenaBaseline='different-base';
    assert.equal(judge().status,'needs-review');
    run.arenaBaseline=snapshot.baseline;
    delete attempt.arenaTree;
    assert.equal(judge().status,'needs-review');
  }
});

test('Local detection requires a test runner and an actual nonzero passing count',()=>{
  assert.equal(testRunner('node',['--test','suite.mjs']),true);
  assert.equal(testRunner('python',['-m','pytest','--collect-only']),false);
  assert.equal(testRunner('node',['-e','print("ok")']),false);
  assert.equal(testRunner('npm',['run','build']),false);
  for (const output of ['# pass 1\n# fail 0','ℹ pass 3','2 passed in 1.1s','Ran 7 tests in 2.1s\nOK']) assert.equal(testOutputPassed(output),true);
  for (const output of ['ok','0 passed','2 passed, 1 failed','# pass 3\n# fail 1']) assert.equal(testOutputPassed(output),false);
});

test('Sensitive files stay out of review prompts and static blockers prevent approval',()=>{
  const patch = 'diff --git a/.env b/.env\n--- a/.env\n+++ b/.env\n@@ -0,0 +1 @@\n+SAMPLE=something\n';
  const result=reviewDiff(patch);
  assert.equal(result.preview,'');
  assert.equal(result.truncated,true);
  assert.ok(result.blockers.length);
  const {judge,current}=example();
  Object.assign(current.get('candidate_a'),result);
  assert.equal(judge().status,'needs-review');
});

test('Unsafe Arena writes stop before creation, but workspace-less analysis and collaboration remain usable',async t=>{
  const {Store}=await import('../dist/server/store.js');
  const {Teams}=await import('../dist/server/teams.js');
  const {mkdtemp,realpath,rm}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const {randomUUID}=await import('node:crypto');
  // Use the same native canonicalization as launchServer and HeadlessShift (Windows 8.3 TEMP aliases).
  const dir=await realpath(await mkdtemp(join(tmpdir(),'shift-review-test-')));
  const store=new Store(dir);
  const engine={store,market:{employees:()=>[]},connections:{
    get:()=>({kind:'openai-compatible'}),selection:()=>{},chooseModel:()=> 'cheaper',
    defaultSelection:()=>({connectionId:'local',model:'other'}),
  }};
  const teams=new Teams(engine,()=>{});
  t.after(async()=>{
    teams.prepareClose();
    await teams.drain();
    store.close();
    await rm(dir,{recursive:true,force:true});
  });
  const create=(options)=>teams.create({
    id:randomUUID(),goal:'Review',automatic:true,preset:'arena-fast',selection:selected,...options,
  },async p=>p);
  for (const workspacePath of [null,dir]) {
    await assert.rejects(create({workspacePath}),{code:'arena_isolation_required'});
    assert.equal(teams.list().length,0);
  }
  // Do not dispatch to any model. Only exercise creation and permission resolution.
  teams.prepareClose();
  const plan=await create({mode:'plan'});
  assert.ok(plan.tasks.every(task=>task.access==='read'));
  assert.ok(plan.workers.every(worker=>worker.model===selected.model));
  const inherited=await create({mode:'plan',selection:undefined,parentSessionId:plan.parentSessionId});
  assert.ok(inherited.workers.every(worker=>worker.model===selected.model));
  const collab=await create({preset:undefined});
  assert.equal(collab.planner.model,selected.model);
});
