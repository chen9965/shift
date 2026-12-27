import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { Engine } from '../dist/server/engine.js';
import { Store } from '../dist/server/store.js';
import { Teams } from '../dist/server/teams.js';
import { PermissionRuleStore } from '../dist/server/approval-policy.js';

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'shift-approval-state-'));
  const store = new Store(dir);
  const engine = new Engine(store, {}, {});
  const teams = new Teams(engine, () => {});
  t.after(async () => {
    teams.prepareClose();
    store.close();
    await rm(dir,{recursive:true,force:true,maxRetries:4});
  });
  for (const id of ['parent','child']) {
    store.create({id,connectionId:'offline',model:'local',skillId:null,title:id,mode:'ask',status:'idle',
      workspacePath:dir,executionPath:dir,baseline:null,applied:null,updatedAt:Date.now()});
  }
  const run={id:'run',parentSessionId:'parent',status:'running',goal:'Write results',
    tasks:[{id:'write',title:'Output',status:'running',attempts:[],dependsOn:[]}]};
  store.db.prepare('INSERT INTO team_runs(id,fingerprint,data,updatedAt) VALUES(?,?,?,?)')
    .run('run','fixture',JSON.stringify(run),Date.now());
  teams.jobs.set('child',{sessionId:'child',runId:'run',taskId:'write'});
  const session=store.session('child');
  const decisions=new Map();
  const granted=[];
  const request=id=>{
    decisions.set(id,{name:'write_file',detail:'report',meta:{action:'write_file',filePath:'report.txt'},
      choose:result=>granted.push({id,allow:result.allow,inTransaction:store.db.isTransaction})});
    store.atomic(()=>{
      store.event('child','turn','approval.request',{id,name:'write_file',detail:'report'});
      store.setStatus('child','turn','awaiting_approval');
    });
  };
  engine.live.set('child',{turnId:'turn',session,decisions});
  const rejectMirror=()=>store.db.exec("CREATE TEMP TRIGGER fail_parent BEFORE INSERT ON events WHEN new.kind='team.approval.resolved' BEGIN SELECT RAISE(ABORT,'parent unavailable'); END");
  return {store,engine,teams,request,session,decisions,granted,rejectMirror,dir};
}

test('Parent notices and child approvals are visible together only after the same commit',async t=>{
  const {store,engine,request,granted}=await fixture(t);
  const observed=[];
  store.listeners.add(e=>{
    if(e.kind==='approval.request'||e.kind==='approval.resolved')
      observed.push([e.kind,store.db.isTransaction,store.events('parent').map(x=>x.kind),granted.length]);
  });
  request('one');
  engine.decide('child','one',true);
  engine.decide('child','one',true);
  assert.deepEqual(observed,[
    ['approval.request',false,['team.notice'],0],
    ['approval.resolved',false,['team.notice','team.approval.resolved'],1],
  ]);
  assert.deepEqual(granted,[{id:'one',allow:true,inTransaction:false}]);
  assert.equal(store.session('child').status,'running');
});

test('A failed parent write rolls back a manual child decision and leaves it retryable',async t=>{
  const {store,engine,request,decisions,granted,rejectMirror}=await fixture(t);
  request('one');
  rejectMirror();
  assert.throws(()=>engine.decide('child','one',true),/parent unavailable/);
  assert.equal(decisions.size,1);
  assert.equal(granted.length,0);
  assert.equal(store.session('child').status,'awaiting_approval');
  assert.equal(store.events('child').filter(e=>e.kind==='approval.resolved').length,0);
  store.db.exec('DROP TRIGGER fail_parent');
  engine.decide('child','one',false);
  assert.deepEqual(granted,[{id:'one',allow:false,inTransaction:false}]);
  assert.equal(store.events('parent').filter(e=>e.kind==='team.approval.resolved').length,1);
});

test('A policy recheck waits for the outermost commit and grants nothing on rollback',async t=>{
  const {store,engine,session,request,decisions,granted}=await fixture(t);
  request('one');request('two');
  session.approvalPolicy='auto-edit';
  assert.throws(()=>store.atomic(()=>{
    engine.recheckPendingApprovals('child');
    throw Error('interrupted transaction');
  }),/interrupted transaction/);
  assert.equal(granted.length,0);
  assert.equal(decisions.size,2);
  assert.equal(store.events('parent').filter(e=>e.kind==='team.approval.resolved').length,0);
  engine.recheckPendingApprovals('child');
  assert.deepEqual(granted,[{id:'one',allow:true,inTransaction:false},{id:'two',allow:true,inTransaction:false}]);
  assert.equal(decisions.size,0);
  assert.equal(store.events('parent').filter(e=>e.kind==='team.approval.resolved').length,2);
});

test('Rolling back a remembered approval only removes the newly created rule',async t=>{
  const {dir,engine,request,decisions,granted,rejectMirror}=await fixture(t);
  const prior=engine.permissionRules.add({scope:'workspace',workspacePath:dir,effect:'allow',pattern:'run_command(npm test *)'});
  request('record');
  rejectMirror();
  for (const rememberRule of ['write_file(report.txt)',prior.pattern]) {
    assert.throws(()=>engine.decide('child','record',true,{rememberRule,rememberScope:'workspace'}),/parent unavailable/);
    assert.equal(granted.length,0);
    assert.equal(decisions.size,1);
    assert.deepEqual(engine.permissionRules.list(),[prior]);
    assert.deepEqual(new PermissionRuleStore(dir).list(),[prior]);
  }
});

test('Workspace rules require a workspace and failed persistence never changes the active rules',async t=>{
  const {dir}=await fixture(t);
  const input={scope:'workspace',effect:'allow',pattern:'run_command(npm test *)'};
  const rules=new PermissionRuleStore(dir);
  assert.throws(()=>rules.add(input),/工作区/);
  assert.deepEqual(rules.forWorkspace(null),[]);
  await mkdir(join(dir,'permission-rules.json'));
  assert.throws(()=>rules.add({...input,workspacePath:dir}));
  assert.deepEqual(rules.forWorkspace(dir),[]);
});
