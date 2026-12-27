import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { HeadlessShift } from '../dist/mcp/runtime.js';
import { createMcpHandler, formatRunMarkdown } from '../dist/mcp/server.js';
import { candidateSnapshot } from '../dist/server/team-arena.js';
import { liveTeam, requiresManualReview } from '../dist/server/delivery.js';
import { openWorkSession } from '../dist/server/work-session.js';
import { createMockModelServer } from './helpers/mock-model-server.mjs';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));

async function sandbox(t, beforeRemove) {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'shift-arena-resume-')));
  t.after(async () => {
    // Windows keeps an active CLI's database open. Always stop it before removing the sandbox.
    try { await beforeRemove?.(); }
    finally { await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
  });
  return root;
}

function start(root, args, env = {}) {
  const child = spawn(process.execPath, [cli, 'arena', '--data-dir', path.join(root,'data'), '--json', ...args], {
    cwd: root, windowsHide: true, stdio: ['ignore','pipe','pipe'],
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, NODE_OPTIONS: process.env.NODE_OPTIONS,
      HOME: root, USERPROFILE: root, APPDATA: root, LOCALAPPDATA: root, TMP: root, TEMP: root,
      SHIFT_API_KEY: 'offline-placeholder', SHIFT_MODEL: 'requested', ...env,
    },
  });
  let stdout = '', stderr = '';
  child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  const done = new Promise((resolve,reject) => {
    child.on('error',reject);
    child.on('close',code => resolve({code,stdout,stderr}));
  });
  return {child,done};
}

for (const [tier, seats] of [['fast',5],['full',12]]) {
  test('CLI '+tier+' recovery preserves completed work, model, run ID and policy after an interrupted process', async t => {
    let stopFixture;
    const root = await sandbox(t, () => stopFixture?.());
    const dataDir = path.join(root,'data');
    const mock = await createMockModelServer({ models:['requested','other'] });
    const gate = mock.createGate();
    const reply = {text:'Local analysis only',usage:{inputTokens:25,outputTokens:4}};
    mock.setDefault(async req => {
      if (mock.requests.length === seats) await gate.wait(req.signal);
      return reply;
    });
    const first = start(root,['--tier',tier,'--read-only','--no-workspace','Compare two ideas'],{SHIFT_BASE_URL:mock.baseUrl});
    stopFixture = async () => {
      gate.release();
      if (first.child.exitCode == null && first.child.signalCode == null) first.child.kill();
      await first.done;
      await mock.close();
    };
    // Detect a stalled request, without charging the last worker for earlier workers' time.
    const earlyExit = first.done.then(r => { throw new Error('CLI exited before interruption: '+r.stderr); });
    for (let count = 1; count <= seats; count++) {
      await Promise.race([mock.waitForRequest(rows => rows.length >= count, 30000), earlyExit]);
    }
    assert.equal(mock.requests.length, seats);
    await assert.rejects(HeadlessShift.open({dataDir,env:{}}), /Another Shift process/);
    first.child.kill();
    const interrupted = await first.done;
    const id = interrupted.stderr.match(/Arena runId ([0-9a-f-]{36})/)?.[1];
    assert.ok(id,interrupted.stderr);
    gate.release();
    const saved = await HeadlessShift.open({dataDir,env:{}});
    const before = saved.teams.get(id);
    await saved.close();
    assert.equal(before.status,'paused');
    assert.equal(before.tasks.filter(t => t.status === 'completed').length,seats-1);
    const retry = await start(root,['--resume',id],{SHIFT_MODEL:'other'}).done;
    assert.equal(retry.code,0,retry.stderr);
    const result = JSON.parse(retry.stdout);
    assert.equal(result.runId,id);
    assert.equal(result.status,'completed');
    assert.equal(result.arenaReview.status,'read-only');
    assert.equal(result.preset,tier==='full'?'arena':'arena-fast');
    assert.equal(mock.requests.length,seats+1);
    assert.ok(mock.requests.every(r=>r.model==='requested'));
    const reopened = await HeadlessShift.open({dataDir,env:{}});
    try {
      const after = reopened.teams.get(id);
      assert.equal(after.approvalPolicy,before.approvalPolicy);
      assert.equal(after.mode,before.mode);
      assert.deepEqual(after.workers,before.workers);
      assert.equal(after.parentSessionId,before.parentSessionId);
      for (const task of before.tasks.filter(t=>t.status==='completed'))
        assert.deepEqual(after.tasks.find(t=>t.id===task.id).attempts,task.attempts);
      await assert.rejects(reopened.resumeArena(id),/paused/);
    } finally {
      await reopened.close();
    }
  });
}

test('Resume rejects any new goal, workspace, model, approval or tier before opening data',async t=>{
  const root = await sandbox(t);
  const id = randomUUID();
  for (const extra of [['different goal'],['--model','other'],['--connection','x'],['--tier','fast'],
                       ['--worker-model','new'],['--worker-connection','x'],['--task-skill','tdd'],
                       ['--read-only'],['-w',root],['--no-workspace'],['--approval-policy','auto']]) {
    const r = await start(root,['--resume',id,...extra]).done;
    assert.equal(r.code,1);
    assert.match(r.stderr,/Only --data-dir and --json/);
    assert.equal(r.stdout,'');
  }
});

test('Current selected worktree appears first, other diffs remain visible and an edited patch loses its checks',async t=>{
  const root = await sandbox(t);
  const dir = path.join(root,'repo');
  const git = (...args) => execFileSync('git',args,{cwd:root,windowsHide:true});
  git('init','--quiet','-b','fixture','repo');
  await writeFile(path.join(dir,'file.txt'),'initial\n');
  git('-C',dir,'add','file.txt');
  git('-C',dir,'-c','user.name=Fixture','-c','user.email=fixture@invalid','-c','commit.gpgsign=false','commit','-qm','fixture');
  const runtime = await HeadlessShift.open({dataDir:path.join(root,'data'),env:{}});
  try {
    runtime.teams.prepareClose(); // No dispatch. Persist two isolated candidates as a status fixture.
    const selection = {connectionId:'fixture',model:'local'};
    runtime.store.db.prepare('INSERT INTO connections(id,label,kind,model,baseUrl) VALUES(?,?,?,?,?)')
      .run('fixture','Mock','openai-compatible','local','http://127.0.0.1:1/v1');
    const run = await runtime.teams.create({id:randomUUID(),automatic:true,preset:'arena-fast',goal:'Review',
      workspacePath:dir,selection,mode:'ask'},async p=>p);
    let selectedPath;
    for (const task of run.tasks) {
      task.status='completed';
      if (!task.id.startsWith('candidate_')) continue;
      const session=await openWorkSession(runtime.store,{...selection,mode:'isolated',workspacePath:dir,teamId:run.id,skillId:null});
      const target=path.join(session.executionPath,'file.txt');
      await writeFile(target,task.id+'\n');
      const snapshot=await candidateSnapshot(session);
      task.attempts.push({sessionId:session.id,status:'completed',result:task.id,arenaTree:snapshot.tree});
      if (task.id==='candidate_b') {
        selectedPath=target;
        run.arenaReview={status:'checks-passed',winner:'B',checks:1,patchSha256:snapshot.sha256,
                         deliverySessionId:session.id,summary:'Recorded local test'};
      }
    }
    run.status='completed';
    runtime.store.db.prepare('UPDATE team_runs SET data=? WHERE id=?').run(JSON.stringify(run),run.id);
    const current=await runtime.getRunStatus(run.id);
    assert.equal(current.reviewValidity,'current');
    assert.equal(current.application,'unapplied');
    assert.deepEqual(current.diffs.map(d=>d.taskId),['candidate_b','candidate_a']);
    assert.match(formatRunMarkdown(current),/Not applied/);
    const other = current.diffs.find(d => d.taskId === 'candidate_a');
    assert.ok(other.patch.includes('candidate_a'));
    // A later change in an unselected worktree must not cross the MCP boundary.
    const otherDir = runtime.store.session(other.sessionId).executionPath;
    await writeFile(path.join(otherDir, '.env'), 'FIXTURE=do-not-export-this\n');
    const protectedResult = await runtime.getRunStatus(run.id);
    const withheld = protectedResult.diffs.find(d => d.taskId === 'candidate_a');
    assert.equal(withheld.patch, '');
    assert.equal(withheld.withheld, true);
    assert.doesNotMatch(JSON.stringify(protectedResult), /do-not-export-this/);
    assert.match(formatRunMarkdown(protectedResult), /withheld/i);
    assert.ok(protectedResult.diffs.find(d => d.selected).patch.includes('candidate_b'));
    assert.equal(protectedResult.reviewValidity, 'current');
    const selected = runtime.store.session(run.arenaReview.deliverySessionId);
    const token = run.arenaBaseline + ':' + run.tasks.find(t=>t.id==='candidate_b').attempts[0].arenaTree;
    const alternative = runtime.store.session(run.tasks.find(t=>t.id==='candidate_a').attempts[0].sessionId);
    assert.equal(requiresManualReview(run,selected,token),false);
    assert.equal(requiresManualReview(run,selected,token+'x'),true);
    assert.equal(requiresManualReview(run,alternative,token),true);
    assert.equal(requiresManualReview({...run,status:'paused'},selected,token),true);
    assert.equal(requiresManualReview({...run,arenaReview:undefined},selected,token),true);
    const failedReview={...run.arenaReview,status:'needs-review',checks:0,summary:'Candidate B failed a check.',
      candidateChecks:[{candidate:'B',sessionId:selected.id,commands:{T1:'failed'}}]};
    const failedRun={...run,status:'failed',arenaReview:failedReview};
    runtime.store.db.prepare('UPDATE team_runs SET data=? WHERE id=?').run(JSON.stringify(failedRun),run.id);
    for (const includeDiff of [true,false]) {
      const refused=await runtime.getRunStatus(run.id, includeDiff);
      assert.equal(refused.status,'failed');
      assert.equal(refused.reviewValidity,'current');
      assert.equal(refused.arenaReview.status,'needs-review');
      assert.equal(refused.finalSummary,failedReview.summary);
      assert.match(formatRunMarkdown(refused),/Candidate B · T1 failed/);
      assert.doesNotMatch(formatRunMarkdown(refused),/baseline changed|checks-passed/);
    }
    assert.equal((await liveTeam(runtime.store,failedRun)).arenaReview.summary,failedReview.summary);
    assert.equal((await liveTeam(runtime.store,{...run,status:'paused'})).arenaReview.status,'needs-review');
    assert.equal(requiresManualReview(failedRun,selected,token),true);
    git('-C',dir,'switch','-qc','other');
    const staleFailure=await runtime.getRunStatus(run.id,false);
    assert.equal(staleFailure.reviewValidity,'changed');
    assert.match(staleFailure.arenaReview.summary,/baseline changed/);
    runtime.store.db.prepare('UPDATE team_runs SET data=? WHERE id=?').run(JSON.stringify(run),run.id);
    assert.equal((await liveTeam(runtime.store,run)).arenaReview.status,'needs-review');
    git('-C',dir,'switch','-q','fixture');
    assert.equal((await liveTeam(runtime.store,run)).arenaReview.status,'checks-passed');
    runtime.store.db.prepare('UPDATE sessions SET applied=? WHERE id=?')
      .run(run.arenaBaseline + ':' + run.tasks.find(task=>task.id==='candidate_b').attempts[0].arenaTree,
           run.arenaReview.deliverySessionId);
    // A database receipt alone cannot prove that the worktree still contains this patch.
    assert.equal((await runtime.getRunStatus(run.id, false)).application,'unapplied');
    await writeFile(path.join(dir,'file.txt'),'candidate_b\n');
    git('-C',dir,'add','file.txt');
    git('-C',dir,'write-tree');
    const applied = await runtime.getRunStatus(run.id, false);
    assert.equal(applied.application,'applied');
    assert.match((await liveTeam(runtime.store,run)).arenaReview.summary,/已应用/);
    assert.equal(run.arenaReview.summary,'Recorded local test');
    assert.doesNotMatch(formatRunMarkdown(applied),/before applying/);
    await writeFile(selectedPath,'edited\n');
    const changed=await runtime.getRunStatus(run.id);
    assert.equal(changed.reviewValidity,'changed');
    assert.equal((await liveTeam(runtime.store,run)).arenaReview.status,'needs-review');
    assert.equal(changed.arenaReview.status,'needs-review');
    assert.equal(changed.arenaReview.checks,0);
    assert.doesNotMatch(formatRunMarkdown(changed),/Recorded local test|checks-passed/);
    delete run.arenaReview;
    runtime.store.db.prepare('UPDATE team_runs SET data=? WHERE id=?').run(JSON.stringify(run),run.id);
    assert.equal((await runtime.getRunStatus(run.id,false)).arenaReview.status,'needs-review');
    run.preset='roast-code';
    run.status='paused';
    runtime.store.db.prepare('UPDATE team_runs SET data=? WHERE id=?').run(JSON.stringify(run),run.id);
    await assert.rejects(runtime.resumeArena(run.id),/Fast or Full/);
  } finally {
    await runtime.close();
  }
});

test('MCP returns the blocked run ID and safe handoff instructions without forwarding the approval prompt',
  {timeout:30000},async t=>{
    const root = await sandbox(t);
    const mock = await createMockModelServer({models:['local']});
    const runtime = await HeadlessShift.open({
      dataDir:path.join(root,'data'),
      env:{SHIFT_BASE_URL:mock.baseUrl,SHIFT_MODEL:'local'},
    });
    try {
      const marker='private-fixture-argument';
      const plan={singleTaskReason:'One workspace operation',tasks:[
        {id:'write',title:marker,access:'write',instruction:marker,dependsOn:[]},
      ]};
      mock.enqueue({text:JSON.stringify(plan)}, {
        toolCalls:[{name:'run_command',arguments:{program:'missing-fixture-tool',args:[marker]}}],
      });
      const handle=createMcpHandler(runtime,'test',root);
      const call=(name,args)=>handle({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}});
      const response=await call('shift_parallel_run',{goal:marker,wait:true,connectionId:'Shift Custom (env)'});
      const result=response.result.structuredContent;
      assert.ok(result?.runId,JSON.stringify(response.result.content));
      assert.equal(result.status,'running');
      assert.deepEqual(result.approvalRequired.pending,[{task:1,operation:'run_command',risk:'write'}]);
      assert.equal(result.approvalRequired.dataDir,runtime.dataDir);
      assert.match(response.result.content[0].text,/Approval required/);
      assert.match(response.result.content[0].text,/--data-dir/);
      assert.doesNotMatch(JSON.stringify(response),/missing-fixture-tool|private-fixture-argument/);
      const status=await call('shift_run_status',{runId:result.runId,includeDiff:true});
      assert.deepEqual(status.result.structuredContent.approvalRequired,result.approvalRequired);
      assert.doesNotMatch(JSON.stringify(status),/missing-fixture-tool|private-fixture-argument/);
      const pending=runtime.teams.details(result.runId).attention.write.pendingApproval;
      assert.ok(pending.detail.includes(marker));
      assert.equal(runtime.store.session(pending.sessionId).status,'awaiting_approval');
      assert.equal(mock.requests.length,2);
    } finally {
      await runtime.close();
      await mock.close();
    }
  });

test('CLI puts workers on the requested model, protects blind checks and reports actual attempts', async t => {
  const mock=await createMockModelServer({models:['requested','runner']});
  const root=await sandbox(t,()=>mock.close());
  mock.setDefault({text:'Reviewed both approaches',usage:{inputTokens:25,outputTokens:4}});
  const result=await start(root,['--read-only','--no-workspace','--worker-model','runner',
    '--task-skill','tdd','Check two alternatives'],{SHIFT_BASE_URL:mock.baseUrl}).done;
  assert.equal(result.code,0,result.stderr);
  const report=JSON.parse(result.stdout);
  assert.equal(report.execution.apiRequests,5);
  assert.equal(report.tasks.filter(task=>task.model==='runner').length,4);
  assert.equal(mock.requests.filter(r=>r.model==='requested').length,1);
  assert.equal(mock.requests.filter(r=>r.systemText.includes('Matt Pocock')).length,2);
  assert.ok(mock.requests.filter(r=>r.systemText.includes('Matt Pocock')).every(r=>r.model==='runner'));
});
