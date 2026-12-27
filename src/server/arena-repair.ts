import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { git, withGitSnapshot } from '../core/git-index.js';
import type { TeamRun } from '../shared/team.js';
import type { StoredSession } from './protocol.js';
import { evidenceRank, matchesSeal, type Snapshot } from './arena-adaptive.js';
import { candidateSnapshot } from './team-arena.js';
import { checkRepairPath } from './tools.js';

type Letter = 'A'|'B'|'C';
type Source = { id:string; snapshot:Snapshot; body:string };
const role = (letter:Letter) => 'candidate_' + letter.toLowerCase();
const hash = (s:string) => createHash('sha256').update(s).digest('hex');

function boundary(s:string, end:number) {
  if (end >= s.length) return s.length;
  // Never split an astral character between two pages.
  return end > 0 && /[\uD800-\uDBFF]/.test(s[end-1]!) ? end-1 : end;
}

// This map belongs to exactly one running review, never to the engine's global tools.
// Sources enter it only after a fresh isolated snapshot matches its sealed receipt.
export function reviewBook(run:TeamRun, snapshots:ReadonlyMap<string,Snapshot>, contents:ReadonlyMap<string,string>) {
  const sources = new Map<string,Source>();
  for (const [id,snapshot] of snapshots) {
    const task = run.tasks.find(t=>t.id===id);
    const body = contents.get(id);
    if (!task || !/^candidate_[abc]$/.test(id) || !matchesSeal(run,task,snapshot) ||
        !body || hash(body)!==snapshot.sha256) throw Error('候选正文与封存记录不一致。');
    sources.set(id,{id,snapshot,body});
  }
  const read = (candidate:Letter, offset:number) => {
    const s = sources.get(role(candidate));
    if (!s || !Number.isSafeInteger(offset) || offset<0 || offset>=s.body.length ||
        boundary(s.body,offset)!==offset) throw Error('未授权的候选或无效偏移。');
    const end=boundary(s.body,offset+12000);
    return {candidate,sha256:s.snapshot.sha256,offset,text:s.body.slice(offset,end),nextOffset:end<s.body.length?end:null};
  };
  function excerpt(id:string) {
    const s=sources.get(id);
    if (!s) throw Error('缺少已封存的候选正文。');
    const {body}=s;
    const sections=[];
    let files=0;
    for(const m of body.matchAll(/^diff --git ([^\n\r]{1,320})/gm)){
      files++;
      if(sections.length<64) sections.push({offset:m.index,file:m[1]});
    }
    const end=boundary(body,body.length>32000?12000:body.length);
    return {patch:body.slice(0,end),truncated:end<body.length,nextOffset:end<body.length?end:null,
      characters:body.length,files,sections:body.length>end?sections:undefined};
  }
  function repairSource(){
    const challenge=run.tasks.find(t=>t.id==='challenge');
    const advice=challenge?.status==='completed'?challenge.attempts.at(-1)?.result??'':'';
    const votes=[...advice.matchAll(/^[ \t]*BASE:[ \t]*([AB])[ \t]*\r?$/gim)];
    const vote=votes.length===1?role(votes[0]![1]!.toUpperCase() as Letter):'';
    const options=[];
    for(const letter of ['A','B'] as const){
      const id=role(letter);
      const item=sources.get(id);
      const receipt=run.tasks.find(t=>t.id===id)?.attempts.at(-1)?.checkpoint;
      if(!item || receipt?.state!=='ready')continue;
      // The critic breaks ties inside the same strength of evidence. Never transfer test credit.
      const evidence=evidenceRank(receipt);
      options.push({item,evidence,chosen:id===vote});
    }
    options.sort((a,b)=>b.evidence-a.evidence || Number(b.chosen)-Number(a.chosen));
    return options[0]?.item;
  }
  return {read,excerpt,repairSource};
}

type Permit = (file:string) => boolean;
export type Seed = {source:string;tree:string;sha256:string;changes:number};
export type Preparation = {seed:Seed}|{fresh:'no-complete-source'|'file-policy'|'unsupported-change'};

// Use a temporary index AND temporary object directory in C. Do not stage, commit,
// run tests, copy ignored files, or touch the parent or either author's worktree.
export async function prepareRepair(run:TeamRun, session:StoredSession, source:Source|undefined,
    allowed:Permit, active:()=>boolean):Promise<Preparation> {
  const dir=session.executionPath, base=session.baseline;
  const current=() => {
    if(!active())throw Error('修复任务已停止。');
  };
  current();
  const dest=run.tasks.find(t=>t.id==='candidate_c')?.attempts.at(-1);
  if(!dir || !base || !session.workspacePath || run.preset!=='arena-adaptive' || run.mode==='plan' ||
     session.mode!=='isolated' || session.applied || base!==run.arenaBaseline ||
     session.teamId!==run.id || session.id!==dest?.sessionId || !relative(dir,session.workspacePath))
    throw Error('无法确认修复工作树的归属。');
  if(!source)return {fresh:'no-complete-source'};
  const task=run.tasks.find(t=>t.id===source.id);
  if(!task || !/^candidate_[ab]$/.test(task.id) || task.attempts.at(-1)?.checkpoint?.state!=='ready' ||
     !matchesSeal(run,task,source.snapshot) || hash(source.body)!==source.snapshot.sha256)
    throw Error('修复基线已经改变。');
  const target=source.snapshot;
  const clean=await candidateSnapshot(session);
  if(clean.hasPatch || clean.baseline!==base || (await git(dir,['rev-parse','HEAD'])).trim()!==base)
    throw Error('修复工作树不是初始版本。');
  return withGitSnapshot<Preparation>(dir,base,tmpdir(),async (initial,temp,env)=>{
    if(initial!==clean.tree)throw Error('修复工作树有未预期的修改。');
    const patch=join(temp,'seed.patch');
    await writeFile(patch,source.body,{flag:'wx',mode:0o600});
    const apply=['--whitespace=nowarn','--',patch];
    await git(dir,['apply','--cached',...apply],env);
    if((await git(dir,['write-tree'],env)).trim()!==target.tree)throw Error('修复来源与目标树不一致。');
    const raw=await git(dir,['diff','--no-ext-diff','--no-textconv','--no-renames','--raw','-z',initial,target.tree,'--','.'],env);
    const parts=raw.split('\0');
    if (parts.pop()!=='' || !parts.length || parts.length%2)throw Error('修复文件清单不完整。');
    const files:string[]=[];
    for(let i=0;i<parts.length;i+=2){
      const meta=parts[i]!,file=parts[i+1]!;
      // Only ordinary text additions or in-place edits. No deletions, new executables, mode
      // changes, symlinks, submodules or changes to Git's transfer behaviour.
      if(!/^:(?:000000 100644 [\da-f]+ [\da-f]+ A|(100644|100755) \1 [\da-f]+ [\da-f]+ M)$/.test(meta) ||
          /(?:^|\/)\.git(?:attributes|ignore|modules)?(?:\/|$)/i.test(file) || file.includes('\ufffd'))
        return {fresh:'unsupported-change'};
      await checkRepairPath(dir,file);
      files.push(file);
    }
    current();
    if(!files.every(allowed))return {fresh:'file-policy'};
    await git(dir,['apply','--check',...apply],env);
    current();
    if(!files.every(allowed))return {fresh:'file-policy'};
    await git(dir,['apply',...apply],env);
    const done=await candidateSnapshot(session);
    current();
    if(done.tree!==target.tree || done.baseline!==base || done.sha256!==target.sha256 ||
       done.withheld || done.blockers.length)throw Error('修复工作树与封存的来源不一致。');
    return {seed:{source:task.id,tree:done.tree,sha256:done.sha256,changes:files.length}};
  });
}
