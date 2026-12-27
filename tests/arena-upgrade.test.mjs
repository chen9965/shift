import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../dist/server/store.js';
import { Teams } from '../dist/server/teams.js';
import { openWorkSession } from '../dist/server/work-session.js';
import { createShiftClient } from './helpers/shift-client.mjs';
import { candidateSnapshot, storedTestEvents, recheckReceipt, arenaEvidence, ARENA_CHECK_VERSION } from '../dist/server/team-arena.js';

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('CREATE TABLE events(seq INTEGER PRIMARY KEY, sessionId, turnId, kind, data)');
  const run = {
    preset:'arena', status:'completed',
    arenaReview:{ status:'checks-passed', checks:1, winner:'B', summary:'Prior receipt',
      candidateChecks:[{candidate:'B',sessionId:'author',commands:{T1:'passed'}}] },
    tasks:['candidate_b','verifier_b'].map((id,i)=>({ id, status:'completed',
      attempts:[{sessionId:i?'verifier':'author',turnId:'latest'}] })),
  };
  const snapshot = {tree:'current',blockers:[]};
  const save = (summary, session = 'author', extra = {}, turnId = 'latest') => {
    const output = JSON.stringify({exitCode:0,stdout:'private transcript',stderr:summary,truncated:false,timedOut:false});
    db.prepare("INSERT INTO events(sessionId,turnId,kind,data) VALUES(?,?,'tool.result',?)")
      .run(session,turnId,JSON.stringify({name:'run_command',testId:'private id',ok:true,testsPassed:true,
        output,checkedTree:'current',...extra}));
  };
  const recheck = () => recheckReceipt({db},run,snapshot);
  const compare = () => arenaEvidence(run,new Map([['candidate_b',snapshot]]),task=>storedTestEvents({db},task));
  return {run,snapshot,save,recheck,compare};
}

const skipped = 'Ran 1 test in 0.010s\n\nOK (skipped=1)';
const passed = 'Ran 2 tests in 0.010s\n\nOK (skipped=1)';

test('An old skip-only pass loses its green status on reopen and before a resumed judge sees it', t => {
  const {run,save,recheck,compare} = fixture(t);
  const original = JSON.stringify(run);
  save(skipped);
  const review = recheck();
  assert.equal(review.status,'needs-review');
  assert.equal(review.checks,0);
  assert.deepEqual(review.candidateChecks[0].commands,{T1:'unconfirmed'});
  assert.deepEqual(compare()[0].tests,{T1:'unconfirmed'});
  assert.doesNotMatch(JSON.stringify([review,compare()]),/private|skipped=1/);
  assert.equal(JSON.stringify(run),original);
  save('Ran 1 test in 0.001s\n\nOK (expected failures=1)');
  assert.equal(recheck().status,'needs-review');
});

test('A disputed legacy check keeps the competing evidence visible without transferring a pass',t=>{
  const {run,save,recheck} = fixture(t);
  run.tasks.push({id:'candidate_a',status:'completed',attempts:[
    {sessionId:'alternative',turnId:'latest',arenaTree:'other'}]});
  run.arenaReview.candidateChecks.unshift({candidate:'A',sessionId:'alternative',commands:{T1:'passed'}});
  save(passed,'alternative',{checkedTree:'other'});
  save(skipped);
  const missing = recheck();
  assert.equal(missing.status,'needs-review');
  assert.deepEqual(missing.candidateChecks.map(row=>row.commands),[{T1:'passed'},{T1:'unconfirmed'}]);
  save(passed);
  save(skipped,'alternative',{checkedTree:'other'});
  const valid = recheck();
  assert.equal(valid.status,'checks-passed');
  assert.deepEqual(valid.candidateChecks.map(row=>row.commands),[{T1:'unconfirmed'},{T1:'passed'}]);
  assert.equal(run.arenaReview.candidateChecks[0].commands.T1,'passed');
});

test('Only the latest matching command on the current attempt counts, including verifier overrides', t => {
  const {save,recheck,compare} = fixture(t);
  save(skipped,'verifier',{},'older');
  save(skipped);
  save(passed);
  assert.equal(recheck(),undefined);
  save(skipped,'verifier');
  assert.equal(recheck().status,'needs-review');
  save(passed,'verifier');
  assert.equal(recheck(),undefined);
  assert.deepEqual(compare()[0].tests,{T1:'passed'});
  save(passed,'verifier',{checkedTree:'previous'});
  assert.equal(recheck().status,'needs-review');
});

test('Static risks invalidate old approvals without overwriting genuine failures or rewriting history', t => {
  const {run,snapshot,save,recheck} = fixture(t);
  save('# pass 3\n# fail 0');
  assert.equal(recheck(),undefined);
  for (const rule of ['test-file-moved','test-file-deleted','patch-truncated','sensitive-content']) {
    snapshot.blockers=[rule];
    const revised = recheck();
    assert.equal(revised.status,'needs-review');
    assert.equal(revised.checks,0);
    assert.equal(run.arenaReview.status,'checks-passed');
  }
  run.arenaReview.status='needs-review';
  assert.equal(recheck(),undefined);
  run.arenaReview.status='checks-passed';
  run.arenaReview.checkVersion=ARENA_CHECK_VERSION;
  snapshot.blockers=[];
  assert.equal(recheck(),undefined);
});

test('Old approvals cannot bypass the application gate by skipping the diff request', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(),'shift-legacy-')));
  t.after(() => rm(root,{recursive:true,force:true,maxRetries:4}));
  const repo = join(root,'source');
  const dataDir = join(root,'data');
  await mkdir(repo);
  const git = (...args) => execFileSync('git',args,{cwd:repo,encoding:'utf8',windowsHide:true}).trim();
  git('init','-q','-b','feature/old-review');
  await writeFile(join(repo,'check.test.js'),'// check\n');
  git('add','.');
  git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','-qm','baseline');

  const store = new Store(dataDir);
  const selection = {connectionId:'offline',model:'fixture'};
  const teams = new Teams({store,market:{employees:()=>[]},connections:{
    get:()=>({kind:'openai-compatible'}), selection:()=>{},
  }},()=>{});
  teams.prepareClose();
  let run, session, token;
  try {
    run = await teams.create({id:randomUUID(),goal:'Local change',preset:'arena-fast',automatic:true,
      workspacePath:repo,mode:'ask',selection},async p=>p);
    session = await openWorkSession(store,{...selection,workspacePath:repo,mode:'isolated',skillId:null,teamId:run.id});
    await writeFile(join(session.executionPath,'result.txt'),'change\n');
    const snapshot = await candidateSnapshot(session);
    token = snapshot.baseline + ':' + snapshot.tree;
    const turnId = randomUUID();
    const output = JSON.stringify({stdout:'',stderr:skipped,exitCode:0,timedOut:false,truncated:false});
    store.event(session.id,turnId,'tool.result',{id:randomUUID(),name:'run_command',testId:'cmd',
      ok:true,testsPassed:true,checkedTree:snapshot.tree,output});
    for (const task of run.tasks) task.status='completed';
    run.tasks.find(t=>t.id==='candidate_b').attempts.push({
      sessionId:session.id, turnId, status:'completed', arenaTree:snapshot.tree, result:'done',
    });
    run.status='completed';
    run.arenaReview={status:'checks-passed',winner:'B',checks:1,patchSha256:snapshot.sha256,
      deliverySessionId:session.id,summary:'Old approval'};
    store.db.prepare('UPDATE team_runs SET data=? WHERE id=?').run(JSON.stringify(run),run.id);
  } finally {store.close();}
  const client = await createShiftClient({dataDir});
  try {
    const url='/api/sessions/'+session.id;
    const apply = await client.post(url+'/apply',{baseline:token});
    assert.equal(apply.status,409);
    assert.equal(apply.error.code,'review_changed');
    assert.equal(git('status','--porcelain','--untracked-files=all'),'');
    const diff = await client.getJson(url+'/diff');
    assert.equal(diff.manualReview,true);
    assert.equal(diff.baseline,token);
    const view = await client.getJson('/api/teams/'+run.id);
    assert.equal(view.arenaReview.status,'needs-review');
    assert.equal(view.arenaReview.checks,0);
    assert.doesNotMatch(view.arenaReview.summary,/Old approval/);
  } finally {await client.close();}
  const stored = new Store(dataDir);
  try {
    const row=stored.db.prepare('SELECT data FROM team_runs WHERE id=?').get(run.id);
    assert.deepEqual(JSON.parse(row.data).arenaReview,run.arenaReview);
  } finally {stored.close();}
});

test('Preview 7 zero-pass Node and Go results are rechecked on reopen and before a resumed review',t=>{
  for (const text of [
    'prior run: 9 passed\n# pass 0\n# fail 0\n# skipped 1',
    'prior run: 9 passed\nℹ pass 0\nℹ fail 0\nℹ todo 1',
    'ok  \texample.org/app\t(cached) [no tests to run]',
  ]) {
    const {run,save,recheck,compare}=fixture(t);
    run.arenaReview.checkVersion=2;
    save(text,'author',{checkVersion:2});
    const revised=recheck();
    assert.equal(revised?.status,'needs-review');
    assert.equal(revised?.checks,0);
    assert.equal(revised?.candidateChecks[0].commands.T1,'unconfirmed');
    assert.equal(compare()[0].tests.T1,'unconfirmed');
    assert.doesNotMatch(JSON.stringify(revised),/prior run|example\.org|private/);
    save('# pass 1\n# fail 0','author',{checkVersion:2});
    assert.equal(recheck(),undefined);
  }
});

test('An earlier rejection keeps the failure but withdraws a false claim about the other candidate',t=>{
  const {run,save,recheck}=fixture(t);
  run.status='failed';
  run.tasks.push({id:'candidate_a',status:'completed',attempts:[
    {sessionId:'other',turnId:'latest',arenaTree:'alternate'}]});
  Object.assign(run.arenaReview,{status:'needs-review',checks:0,
    summary:'尚未验收。候选 B 有 1 条测试命令失败。终审时，候选 A 跑通了相同命令。请对照差异和测试范围。'});
  run.arenaReview.candidateChecks[0].commands.T1='failed';
  run.arenaReview.candidateChecks.unshift({candidate:'A',sessionId:'other',commands:{T1:'passed'}});
  save('earlier 9 passed\n# pass 0\n# fail 0','other',{checkedTree:'alternate',checkVersion:2});
  save('# pass 0\n# fail 1','author',{ok:false,testsPassed:false,checkVersion:2});
  const old=JSON.stringify(run.arenaReview);
  const revised=recheck();
  assert.equal(revised?.status,'needs-review');
  assert.deepEqual(revised?.candidateChecks.map(r=>r.commands),[{T1:'unconfirmed'},{T1:'failed'}]);
  assert.match(revised.summary,/候选 B 有 1 条测试命令失败/);
  assert.doesNotMatch(revised.summary,/跑通了相同命令/);
  assert.equal(JSON.stringify(run.arenaReview),old);
});
