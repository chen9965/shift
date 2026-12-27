import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtemp,realpath,readFile,writeFile,mkdir,rm,access} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {prepareRepair,reviewBook} from '../dist/server/arena-repair.js';
import {candidateSnapshot} from '../dist/server/team-arena.js';
import {canReturnChanges} from '../dist/server/arena-destination.js';
import {AdaptiveWindow} from '../dist/server/arena-adaptive.js';
import {toolsFor} from '../dist/server/tools.js';
import {evaluateApproval} from '../dist/server/approval-policy.js';
const hash=s=>createHash('sha256').update(s).digest('hex');
const decision=i=>({status:'completed',id:'challenge',attempts:[{result:'BASE: '+i+'\nREPAIR: YES'}]});
function fixture(id,body,failedCommands=0){
  const receipt={state:'ready',tree:'tree-'+id,sha256:hash(body),verifiedCommands:1,failedCommands};
  const snapshot={baseline:'root',tree:receipt.tree,sha256:receipt.sha256,hasPatch:true,blockers:[],withheld:false};
  const task={id:'candidate_'+id,status:'completed',attempts:[{arenaTree:receipt.tree,checkpoint:receipt}]};
  return {snapshot,task,body};
}
function book(items,advice){
  return reviewBook({arenaBaseline:'root',tasks:[...items.map(x=>x.task),decision(advice)]},
    new Map(items.map(x=>[x.task.id,x.snapshot])),new Map(items.map(x=>[x.task.id,x.body])));
}
test('Sealed diff paging reaches the last file, preserves astral characters, rejects missing and altered inputs',()=>{
  const raw='diff --git a/a b/a\n'.padEnd(11999,'a')+'🚀'+'z'.repeat(41030)+'\ndiff --git a/b b/b\n+last\n';
  const x=fixture('b',raw),b=book([x],'B');
  const excerpt=b.excerpt('candidate_b');
  assert.equal(excerpt.nextOffset,11999);
  assert.equal(excerpt.sections.length,2);
  assert(!excerpt.patch.includes('+last'));
  assert.match(b.read('B',excerpt.sections[1].offset).text,/\+last/);
  let out='',next=0;
  while(next!=null){const page=b.read('B',next);out+=page.text;next=page.nextOffset}
  assert.equal(out,raw);
  for(const i of [-1,12000,Infinity,raw.length])assert.throws(()=>b.read('B',i));
  assert.throws(()=>b.read('A',0));
  assert.throws(()=>book([{...x,body:'changed'}],'B'));
  assert.throws(()=>book([{...x,snapshot:{...x.snapshot,blockers:['sensitive-content']}}],'B'));
  const names=ctx=>toolsFor({session:{mode:'plan',executionPath:'.'},...ctx}).map(t=>t.function.name);
  assert(!names({}).includes('read_candidate_diff'));
  assert(names({readCandidateDiff:b.read}).includes('read_candidate_diff'));
});
test('Evidence ranks above a critic vote, partial work cannot become the automatic repair base',()=>{
  const a=fixture('a','first',1),b=fixture('b','second');
  assert.equal(book([a,b],'A').repairSource().id,'candidate_b');
  a.task.attempts[0].checkpoint.failedCommands=0;
  assert.equal(book([a,b],'A').repairSource().id,'candidate_a');
  assert.equal(book([a,b],'B').repairSource().id,'candidate_b');
  b.task.status='failed';b.task.attempts[0].checkpoint.state='partial';
  assert.equal(book([b],'B').repairSource(),undefined);
});
test('C inherits tracked edits and a new file only after policy, base, index and content checks',async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'shift-repair-safety-')));
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:6}));
  const main=join(root,'main'),writer=join(root,'author'),repair=join(root,'repair');
  const git=(dir,...args)=>execFileSync('git',args,{cwd:dir,windowsHide:true,encoding:'utf8'}).trim();
  await mkdir(main);git(main,'init','-q','-b','base');git(main,'config','core.autocrlf','false');
  await writeFile(join(main,'old.txt'),'original\n');git(main,'add','old.txt');
  git(main,'-c','user.name=Test','-c','user.email=test@example.invalid','-c','commit.gpgsign=false','commit','-qm','init');
  const base=git(main,'rev-parse','HEAD');
  for(const d of [writer,repair])git(main,'worktree','add','-q','--detach',d,base);
  const original={workspacePath:main,id:'a',mode:'isolated',teamId:'team',baseline:base,executionPath:writer};
  const dest={...original,id:'c',executionPath:repair};
  const body='body\n'.repeat(9000)+'tail\n';
  await writeFile(join(writer,'old.txt'),body);
  await writeFile(join(writer,'extra.txt'),'second\n');
  let patch;
  const snap=await candidateSnapshot(original,{extended:true,capture:s=>{patch=s}});
  assert.equal(snap.truncated,true);
  const task={id:'candidate_a',status:'completed',attempts:[{sessionId:'a',arenaTree:snap.tree,checkpoint:{...snap,state:'ready'}}]};
  const run={preset:'arena-adaptive',id:'team',arenaBaseline:base,tasks:[task,{id:'candidate_c',attempts:[{sessionId:'c'}]}]};
  const source={id:'candidate_a',body:patch,snapshot:snap};
  const yes=()=>true;
  const policy=(policy,rules=[])=>filePath=>evaluateApproval({action:'write_file',commandRisk:'write',filePath,policy,rules}).autoAllow;
  for(const permit of [policy('ask'), policy('auto',[{effect:'deny',pattern:'write_file(extra.txt)'}]),file=>file!=='old.txt']){
    assert.deepEqual(await prepareRepair(run,dest,source,permit,yes),{fresh:'file-policy'});
    assert.equal(git(repair,'status','--porcelain'),'');
  }
  await assert.rejects(prepareRepair(run,{...dest,executionPath:main},source,yes,yes));
  await assert.rejects(prepareRepair(run,dest,{...source,body:patch+'x'},yes,yes));
  await assert.rejects(prepareRepair(run,dest,source,yes,()=>false));
  await writeFile(join(repair,'old.txt'),'external\n');
  await assert.rejects(prepareRepair(run,dest,source,yes,yes));
  assert.equal(await readFile(join(repair,'old.txt'),'utf8'),'external\n');
  await writeFile(join(repair,'old.txt'),'original\n');
  const {seed}=await prepareRepair(run,dest,source,policy('auto'),yes);
  assert.equal(seed.changes,2);assert.equal(seed.tree,snap.tree);assert.equal(seed.sha256,snap.sha256);
  assert.equal(await readFile(join(repair,'old.txt'),'utf8'),body);
  assert.equal(await readFile(join(repair,'extra.txt'),'utf8'),'second\n');
  assert.equal(git(repair,'diff','--cached','--name-only'),'');
  assert.equal(git(main,'status','--porcelain'),'');
  await assert.rejects(access(join(main,'extra.txt')));
  await writeFile(join(repair,'old.txt'),'edit\n');
  assert.equal((await candidateSnapshot(original)).sha256,snap.sha256);
});
test('Inherited code is not progress. A new current test earns eight steps, unsafe changes earn none',async()=>{
  const state={hasPatch:true,tree:'inherited',withheld:false,blockers:[]};
  const decisions=[];
  const make=()=>{
    const win=new AdaptiveWindow(async()=>state,()=>96,s=>decisions.push(s),()=>'');
    win.rememberSeed('inherited');return win;
  };
  assert.equal(await make().afterTools(40),false);
  assert.equal(decisions.at(-1).reason,'no-progress');
  const test=make();
  test.observe({name:'run_command',testId:'regression',checkedTree:state.tree,ok:true,testsPassed:true});
  assert.equal(await test.afterTools(40),true);
  assert.equal(decisions.at(-1).grant,8);
  state.tree='new';state.blockers=['test-file-deleted'];
  const blocked=make();
  assert.equal(await blocked.afterTools(34),true);assert.match(blocked.notice,/cannot be handed off safely/);
  assert.equal(await blocked.afterTools(40),false);assert.equal(decisions.at(-1).reason,'withheld');
});
test('A writable worktree does not authorize an unwritable delivery path or symlink in its parent',async()=>{
  const root=join(tmpdir(),'synthetic-destination');
  const writable=join(root,'editable'),executable=join(writable,'check'),readOnly=join(writable,'readonly');
  const forbidden=join(writable,'link'),attempts=[];
  const probe={
    canonical:async d=>d,stat:async f=>{
      if(![writable,executable,forbidden,readOnly].includes(f))throw Object.assign(Error('absent'),{code:'ENOENT'});
      return {isFile:()=>f===executable||f===readOnly,isDirectory:()=>f===writable,isSymbolicLink:()=>f===forbidden};
    },
    access:async p=>{attempts.push(p);if(p!==writable && p!==executable)throw Error('access denied')}
  };
  assert.equal(await canReturnChanges(root,['editable/check','editable/new/one','editable/new/two'],probe),true);
  assert.deepEqual(attempts,[writable,executable]);
  for(const rel of ['created-here/optional','editable/readonly','editable/link/name','../escape','editable/../other','.git/config'])
    assert.equal(await canReturnChanges(root,[rel],probe),false);
});
