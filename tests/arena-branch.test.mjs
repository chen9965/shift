import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../dist/server/store.js';
import { Teams } from '../dist/server/teams.js';
import { openWorkSession } from '../dist/server/work-session.js';

const selection = { connectionId:'offline', model:'fixture' };

async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(),'shift-branch-')));
  const dir = join(root,'repo');
  const store = new Store(join(root,'db'));
  const engine = {store, market:{employees:()=>[]}, connections:{
    get:()=>({kind:'openai-compatible'}), selection:()=>{},
  }};
  const teams = new Teams(engine,()=>{});
  teams.prepareClose(); // Exercise dispatch guards without scheduling real model calls.
  t.after(async()=>{
    store.close();
    await rm(root,{recursive:true,force:true,maxRetries:3});
  });
  await mkdir(dir);
  const git = (...args)=>execFileSync('git',args,{cwd:dir,encoding:'utf8'}).trim();
  git('init','-q','-b','feature/source');
  git('-c','user.name=Test','-c','user.email=test@example.invalid','-c','commit.gpgsign=false',
    'commit','-qm','base','--allow-empty');
  const create = (mode='ask')=>teams.create({
    id:randomUUID(), goal:'offline', preset:'arena-fast', automatic:true, workspacePath:dir, mode, selection,
  },async p=>p);
  const run = await create();
  const persist = ()=>store.db.prepare('UPDATE team_runs SET data=? WHERE id=?').run(JSON.stringify(run),run.id);
  run.status = 'paused';
  persist();
  const child = (mode)=>openWorkSession(store,{...selection,workspacePath:dir,mode,skillId:null,teamId:run.id});
  return {teams,store,engine,git,create,run,persist,child};
}

test('Arena pins branch and commit before dispatch, including retries and detached HEAD',async t=>{
  const {teams,store,git,create,run,persist} = await fixture(t);
  const task = run.tasks.find(task=>task.id==='candidate_a');
  task.status='interrupted';
  persist();
  const resume = {action:'resume',requestId:randomUUID()};
  const retry = {action:'retry',requestId:randomUUID(),taskId:task.id};
  const job = {sessionId:randomUUID()};
  assert.equal(teams.get(run.id).arenaOriginalRef,'refs/heads/feature/source');
  git('switch','-qc','other');
  assert.equal(git('rev-parse','HEAD'),run.arenaBaseline);
  await assert.rejects(teams.act(run.id,resume),{code:'arena_stale_workspace'});
  await assert.rejects(teams.act(run.id,retry),{code:'arena_stale_workspace'});
  await assert.rejects(teams.send(job,run,task,selection),/分支/);
  assert.equal(store.db.prepare('SELECT 1 FROM sessions WHERE id=?').get(job.sessionId),undefined);
  git('switch','-q','--detach');
  await assert.rejects(teams.act(run.id,resume),{code:'arena_stale_workspace'});
  assert.equal((await create('plan')).arenaOriginalRef,undefined);
  git('switch','-q','feature/source');
  assert.equal((await teams.act(run.id,resume)).status,'running');

  // A worktree opened against another source branch must not reach the model.
  store.listeners.add(e=>{
    if (e.sessionId===job.sessionId && e.kind==='session.created')
      store.db.prepare('UPDATE git_intents SET originalRef=? WHERE sessionId=?').run('refs/heads/other',job.sessionId);
  });
  await assert.rejects(teams.send(job,run,task,selection),/候选的原分支/);
});

test('Legacy resume requires consistent original refs from actual candidate sessions',async t=>{
  const {teams,store,run,persist,child} = await fixture(t);
  delete run.arenaOriginalRef;
  persist();
  const resume = {action:'resume',requestId:randomUUID()};
  await assert.rejects(teams.act(run.id,resume),{code:'arena_stale_workspace'});
  const candidate = run.tasks.find(task=>task.id==='candidate_a');
  candidate.status='interrupted';
  const a = await child('isolated');
  const b = await child('isolated');
  candidate.attempts = [a,b].map(s=>({sessionId:s.id,status:'interrupted'}));
  persist();
  const change = store.db.prepare('UPDATE git_intents SET originalRef=? WHERE sessionId=?');
  change.run('refs/heads/other',b.id);
  await assert.rejects(teams.act(run.id,resume),{code:'arena_stale_workspace'});
  change.run('refs/heads/feature/source',b.id);
  await teams.act(run.id,resume);
  assert.equal(teams.get(run.id).arenaOriginalRef,'refs/heads/feature/source');
});

test('Restart mirrors interrupted child decisions exactly once and leaves unresolved notices open',async t=>{
  const {store,engine,run,child} = await fixture(t);
  const a = await child('plan');
  const b = await child('plan');
  const request = (s,id)=>{
    store.event(s.id,null,'approval.request',{id,name:'run_command',detail:'review me'});
    store.event(run.parentSessionId,run.id,'team.notice',{
      runId:run.id,phase:'approval',childSessionId:s.id,approvalId:id,
    });
  };
  request(a,'interrupted');
  store.setStatus(a.id,null,'awaiting_approval');
  store.recover();
  request(b,'pending');
  store.event(a.id,null,'approval.resolved',{id:'pending',allow:false});
  for (let i=0;i<2;i++) {
    const restarted = new Teams(engine,()=>{});
    restarted.prepareClose();
    const closed = store.events(run.parentSessionId).filter(e=>e.kind==='team.approval.resolved');
    assert.deepEqual(closed.map(e=>[e.turnId,e.data.approvalId]),[[run.id,'interrupted']]);
    assert.equal(restarted.list()[0].unreadPhase,'approval');
  }
  assert.equal(store.events(b.id).at(-1).data.detail,'review me');
});

test('Ordinary teams require individual retries for interrupted tasks but can resume queued work',async t=>{
  const {teams,store} = await fixture(t);
  const team = await teams.create({
    id:randomUUID(),goal:'offline',mode:'ask',workspacePath:null,planner:null,
    workers:[{...selection,id:'worker',name:'worker',skillId:null}],
    tasks:[
      {id:'prepare',workerId:'worker',instruction:'prepare',dependsOn:[]},
      {id:'deliver',workerId:'worker',instruction:'deliver',dependsOn:['prepare']},
    ],
  },async p=>p);
  const persist = ()=>store.db.prepare('UPDATE team_runs SET data=? WHERE id=?').run(JSON.stringify(team),team.id);
  team.status='paused';
  team.tasks[0].status='interrupted';
  persist();
  const resume = {action:'resume',requestId:randomUUID()};
  await assert.rejects(teams.act(team.id,resume),{statusCode:409,code:'team_state',message:/逐项重试/});
  assert.deepEqual(teams.get(team.id),JSON.parse(JSON.stringify(team)));
  const retried = await teams.act(team.id,{action:'retry',requestId:randomUUID(),taskId:'prepare'});
  assert.equal(retried.tasks[0].status,'queued');
  team.tasks[0].status='completed';
  persist();
  const resumed = await teams.act(team.id,resume);
  assert.equal(resumed.status,'running');
  assert.deepEqual(resumed.tasks.map(t=>t.status),['completed','queued']);
});
