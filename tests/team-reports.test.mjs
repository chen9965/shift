import {test} from 'node:test';
import assert from 'node:assert/strict';
import {currentReview, deliveryFiles, deliveryRows, presentTimeline, reportDetail} from '../desktop/src/utils/teamReports.ts';

const notice = (seq, phase, extra={}) => ({key:String(seq), type:'team-notice', seq, at:seq, notice:{runId:'r', phase, ...extra}});
const view = (entries, status='completed', updatedAt=10, resolved=[]) =>
  presentTimeline(entries, [{id:'r', status, updatedAt}], new Set(resolved));

test('Opening a history item never promotes an old application summary to a live checkout status',()=>{
  const labels={checking:'reading',unavailable:'unknown'};
  const record=notice(2,'completed',{detail:'not yet applied'}).notice;
  const review={status:'checks-passed',summary:'applied to workspace',deliverySessionId:'b'};
  const ready={state:'ready',phase:'completed',review};
  for (const live of [undefined,{state:'checking'},{state:'unavailable'},{...ready,phase:'failed'}]) {
    assert.equal(currentReview(record,live),undefined);
    assert.equal(reportDetail(record,true,live,labels),live?.state==='checking'?'reading':'unknown');
  }
  assert.equal(currentReview(record,ready),review);
  assert.equal(reportDetail(record,true,ready,labels),'applied to workspace');
  assert.equal(reportDetail(record,false,undefined,labels),'not yet applied');
  const approval=notice(4,'approval',{detail:'check this command'}).notice;
  assert.equal(currentReview(approval,ready),undefined);
  assert.equal(reportDetail(approval,true,{state:'checking'},labels),'check this command');
  const failed=notice(7,'failed',{detail:'worker failed before review'}).notice;
  assert.equal(reportDetail(failed,true,{state:'ready',phase:'failed'},labels),failed.detail);
});

test('An offline notice carries historical test rows but never authorizes a checkout or selects a winner',()=>{
  const checks=[{sessionId:'a',candidate:'A',commands:{T1:'failed'}},{sessionId:'b',candidate:'B',commands:{T1:'passed'}}];
  const record=notice(8,'completed',{detail:'old status',candidateChecks:checks,
    deliveries:[{sessionId:'b',text:'success'},{sessionId:'a',text:'success'}],
    files:[{sessionId:'a',seq:1,path:'same.ts'},{sessionId:'b',seq:5,path:'same.ts'}]}).notice;
  assert.deepEqual(deliveryRows(record).map(r=>r.checks),[[['T1','passed']],[['T1','failed']]]);
  assert.equal(reportDetail(record,false,undefined,{unavailable:'unknown'}),'unknown');
  assert.equal(currentReview(record,undefined),undefined);
  assert.deepEqual(deliveryFiles(record,undefined,'Candidate').map(r=>r.displayName),['Candidate A · same.ts','Candidate B · same.ts']);
  assert.equal(deliveryRows(record,{status:'needs-review'}).every(r=>!r.checks),true);
  const replaced={...record,deliveries:[{sessionId:'next-a',text:'success'}]};
  assert.equal(deliveryRows(replaced)[0].checks,undefined);
});

test('Candidate test records follow the selected attempt, including failed reviews and absent records',()=>{
  const deliveries=[{sessionId:'new-b',text:'Claim B'},{sessionId:'a',text:'Claim A'},{sessionId:'c',text:'Claim C'}];
  const report=notice(4,'failed',{deliveries}).notice;
  const recorded={status:'needs-review',candidateChecks:[
    {candidate:'A',sessionId:'a',commands:{T1:'failed',T2:'stale'}},
    {candidate:'B',sessionId:'old-b',commands:{T1:'passed'}},
    {candidate:'C',sessionId:'c',commands:{}},
  ]};
  assert.deepEqual(deliveryRows(report,recorded).map(row=>row.checks),[undefined,[['T1','failed'],['T2','stale']],[]]);
  assert.equal(deliveryRows(report).every(row=>row.checks===undefined),true);
  assert.equal(deliveryRows(notice(1,'failed').notice,recorded).length,0);
  assert.equal(Object.hasOwn(deliveries[0],'checks'),false);
});

test('Same-path candidates open their own files, including after retry and a failed review',()=>{
  const files = [{sessionId:'a',seq:7,path:'settings.mjs'},{sessionId:'b',seq:7,path:'settings.mjs'},
    {sessionId:'b',seq:9,path:'deep/view.html'}];
  const report=notice(5,'completed',{files}).notice;
  const review={status:'checks-passed',deliverySessionId:'b',candidateChecks:[
    {candidate:'B',sessionId:'b',commands:{T1:'passed'}},
    {candidate:'A',sessionId:'a',commands:{T1:'failed'}}]};
  const choices=deliveryFiles(report,review,'候选');
  assert.deepEqual(choices.map(f=>[f.displayName,f.sessionId,f.seq,f.path]),[
    ['候选 B · settings.mjs','b',7,'settings.mjs'],['deep/view.html','b',9,'deep/view.html'],
    ['候选 A · settings.mjs','a',7,'settings.mjs']]);
  const failed=deliveryFiles(report,{...review,status:'needs-review'},'Candidate');
  assert.equal(failed[0].displayName,'Candidate A · settings.mjs');
  assert.equal(failed[1].displayName,'Candidate B · settings.mjs');
  const replaced=deliveryFiles({...report,files:[files[0],{...files[1],sessionId:'replacement'}]},review,'Candidate');
  assert.equal(replaced[1].displayName.includes('Candidate B'),false);
  assert.equal(Object.hasOwn(files[0],'displayName'),false);
  assert.equal(files[0].sessionId,'a');
});

test('Legacy reports retain every file without guessing candidate letters',()=>{
  const files=['one','two'].map(sessionId=>({sessionId,seq:9,path:'index.html'}));
  for (const deliveries of [[],files.map(f=>({sessionId:f.sessionId,title:'Same title'}))]) {
    const rows=deliveryFiles({files,deliveries},undefined,'Candidate');
    assert.equal(new Set(rows.map(f=>f.displayName)).size,2);
    assert.equal(rows.some(f=>f.displayName.includes('Candidate')),false);
    assert.deepEqual(rows.map(f=>f.path),['index.html','index.html']);
  }
  assert.deepEqual(deliveryFiles({},undefined,'Candidate'),[]);
});

test('replayed and resumed events show one current report without changing underlying logs', () => {
  const log = [notice(1,'review'), notice(2,'paused'), notice(3,'failed'), notice(4,'completed')];
  assert.deepEqual(view(log).visible, [log[3]]);
  assert.deepEqual([...view(log).reported], ['r']);
  assert.deepEqual(view(log, 'running').visible, []);
  assert.equal(view(log, 'running').reported.size, 0);
  assert.deepEqual(view(log, 'running', 2).visible, [log[3]]);
  assert.equal(log.length, 4);
});

test('parallel approvals stay independent, disappear when resolved, and do not survive completion', () => {
  const log = [notice(1,'approval',{approvalId:'a'}), notice(2,'approval',{approvalId:'b'})];
  assert.deepEqual(view(log, 'running', 3, ['a']).visible, [log[1]]);
  assert.deepEqual(view(log, 'completed').visible, []);
  const done = notice(3, 'completed');
  assert.deepEqual(view([...log, done], 'running', 1).visible, [done]);
});

test('reports keep the actual answer, other teams and unrelated messages', () => {
  const message = {type:'assistant', seq:1, text:'已核对\n\n实际结论', teamRunId:'r'};
  const other = {...message, teamRunId:'s'};
  const note = notice(2,'completed',{detail:'已核对'});
  const user = {type:'user', text:'已核对'};
  const result = view([message, other, user, note]);
  assert.deepEqual(result.visible, [{...message, text:'实际结论'}, other, user, note]);
  assert.equal(message.text,'已核对\n\n实际结论');
  assert.deepEqual(view([{...message,text:'已核对'},note]).visible,[note]);
});

test('one run has one card even after multiple tool results, keeping errors and all user messages', () => {
  const tool = {type:'tool', name:'delegate_tasks', output:'{"runId":"r"}', ok:true};
  const error = {...tool, ok:false};
  const user = {type:'user', teamRunId:'r'};
  assert.deepEqual(view([tool,tool,error]).visible, [{...tool, teamRunId:'r'}, error]);
  assert.deepEqual(view([user,tool,user]).visible, [user,user]);
});

test('completed runs with an inline card keep only actionable reports and preserve unread state', () => {
  const user = {type:'user',teamRunId:'r'};
  const text = {type:'assistant',seq:2,teamRunId:'r',text:'Final answer'};
  const done = notice(3,'completed',{done:2,total:2});
  const merged = view([user,text,done]);
  assert.deepEqual(merged.visible,[user,text]);
  assert.ok(merged.reported.has('r'));
  for (const extra of [{files:[{path:'report.html'}]}, {deliveries:[{text:'A'}]}, {detail:'Check before applying'}, {childSessionId:'a'}]) {
    const note=notice(3,'completed',extra);
    assert.deepEqual(view([user,text,note]).visible,[user,text,note]);
  }
  assert.deepEqual(view([text,done]).visible,[text,done]);
  const failure=notice(3,'failed');
  assert.deepEqual(view([user,failure],'failed').visible,[user,failure]);
});
