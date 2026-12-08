import { z } from 'zod';
import path from 'node:path';
import { open, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fail, type StoredSession } from './protocol.js';
import type { Store } from './store.js';
import type { TeamRun } from '../shared/team.js';
import { locateWrittenFile, workspaceFile } from './tools.js';

const fileReceipt = z.object({
  path: z.string().min(1),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  bytes: z.number().int().nonnegative().max(2 * 1024 * 1024),
});

function artifactReceipt(store: Store, session: StoredSession, sequence: string) {
  if (session.connectionId === 'external') fail(409, 'external_artifact', '这是来自原工具的记录。');
  const seq = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER).parse(sequence);
  const row = store.db.prepare(
    "SELECT json_extract(data,'$.output') AS output FROM events WHERE sessionId=? AND seq=? AND kind='tool.result' AND json_extract(data,'$.name')='write_file' AND json_extract(data,'$.ok')=1",
  ).get(session.id, seq);
  if (typeof row?.output !== 'string') fail(404, 'artifact_record', '此记录没有成功写入的文件。');
  const receipt = fileReceipt.parse(JSON.parse(row.output));
  return { ...receipt, seq };
}

export async function previewArtifact(store: Store, session: StoredSession, sequence: string) {
  const receipt = artifactReceipt(store, session, sequence);
  const ext=path.extname(receipt.path).slice(1).toLowerCase();
  if (['png','jpg','jpeg','gif','webp'].includes(ext)) {
    const verified=await writtenArtifact(store,session,sequence);
    if (!verified.matchesReceipt) fail(409,'artifact_changed','图片与交付时的版本不同。');
    const bytes=await readFile(verified.path);
    if (bytes.length!==receipt.bytes || createHash('sha256').update(bytes).digest('hex')!==receipt.sha256) fail(409,'artifact_changed','图片与交付时的版本不同。');
    return {path:receipt.path,image:'data:image/'+(ext==='jpg'?'jpeg':ext)+';base64,'+bytes.toString('base64')};
  }
  const file = { ...receipt, taskId: '', sessionId: session.id };
  const page = await readHandoff(store, file, 0, receipt.bytes);
  return { path: file.path, bytes: file.bytes, sha256: file.sha256, text: page.text };
}

export async function writtenArtifact(store: Store, session: StoredSession, sequence: string) {
  const receipt = artifactReceipt(store, session, sequence);
  return locateWrittenFile(artifactRoot(store,session,receipt.seq), receipt.path, receipt.sha256, receipt.bytes);
}

function artifactRoot(store:Store,session:StoredSession,seq:number) {
  let root = session.executionPath;
  if (session.mode !== 'isolated') {
    const directory = store.db.prepare(
      "SELECT CASE kind WHEN 'session.created' THEN coalesce(json_extract(data,'$.executionPath'),json_extract(data,'$.workspacePath')) ELSE json_extract(data,'$.path') END AS path FROM events WHERE sessionId=? AND seq<=? AND kind IN ('workspace','workspace.resolved','session.created') ORDER BY seq DESC LIMIT 1",
    ).get(session.id, seq);
    if (typeof directory?.path === 'string') root = directory.path;
    else if (store.db.prepare("SELECT 1 FROM events WHERE sessionId=? AND seq>? AND kind='workspace' LIMIT 1").get(session.id, seq))
      root = null;
  }
  if (!root) fail(409, 'artifact_workspace', '这条历史记录未保留写入时的目录。');
  return root;
}

export interface BriefReference {
  runId: string;
  parents: { id:string; sessionId:string; turnId:string | null }[];
}
export function readTaskInput(store: Store, brief: BriefReference, taskId: string | undefined, offset: number) {
  const row = store.db.prepare('SELECT data FROM team_runs WHERE id=?').get(brief.runId);
  if (!row) fail(404, 'team_missing', '找不到原任务。');
  const run: TeamRun = JSON.parse(String(row.data));
  let text = run.goal;
  if (taskId) {
    const reference = brief.parents.find(parent => parent.id === taskId);
    const task = run.tasks.find(item => item.id === taskId);
    const attempt = reference && task?.attempts.find(a => a.sessionId === reference.sessionId && a.turnId === reference.turnId);
    if (!attempt) fail(404, 'handoff_missing', '这项工作没有交接给当前会话。');
    text = attempt.result;
  }
  const end = Math.min(offset + 12000, text.length);
  return { offset, characters:text.length, text:text.slice(offset,end), nextOffset:end < text.length ? end : null };
}

export interface HandoffFile { sessionId: string; taskId: string; seq: number; path: string; sha256: string; bytes: number }
export async function readHandoff(store: Store, file: HandoffFile, offset: number, length = 12000) {
  const page = (text: string) => ({ path: file.path, sha256: file.sha256, offset,
    text: text.slice(offset, offset + length), nextOffset: offset + length < text.length ? offset + length : null });
  // Host write approvals already contain the exact proposed bytes. A later edit
  // in either worktree must not change what a dependent task receives.
  const inputs = store.db.prepare(
    "SELECT json_extract(a.data,'$.detail') AS detail FROM events r JOIN events a ON a.sessionId=r.sessionId AND a.turnId=r.turnId AND a.seq<r.seq WHERE r.sessionId=? AND r.seq=? AND r.kind='tool.result' AND json_extract(r.data,'$.name')='write_file' AND json_extract(r.data,'$.ok')=1 AND a.kind='approval.request' AND json_extract(a.data,'$.name')='write_file' AND EXISTS (SELECT 1 FROM events v WHERE v.sessionId=a.sessionId AND v.turnId=a.turnId AND v.seq BETWEEN a.seq AND r.seq AND v.kind='approval.resolved' AND json_extract(v.data,'$.id')=json_extract(a.data,'$.id') AND json_extract(v.data,'$.allow')=1) ORDER BY a.seq DESC",
  ).iterate(file.sessionId,file.seq);
  for (const row of inputs) {
    let approved;
    try { approved = JSON.parse(String(row.detail)); } catch { continue; }
    if (approved?.path !== file.path || typeof approved.content !== 'string') continue;
    const bytes = Buffer.from(approved.content,'utf8');
    if (bytes.length === file.bytes && createHash('sha256').update(bytes).digest('hex') === file.sha256)
      return page(bytes.toString('utf8'));
  }
  const target = await writtenArtifact(store, store.session(file.sessionId), String(file.seq));
  if (!target.matchesReceipt) fail(409, 'handoff_changed', '上游文件已发生改变。');
  const h = await open(target.path, 'r');
  try {
    const stat = await h.stat();
    if (!stat.isFile() || stat.size !== file.bytes || stat.size > 2 * 1024 * 1024)
      fail(409, 'handoff_changed', '上游文件已发生改变。');
    const bytes = Buffer.alloc(stat.size);
    let pos = 0;
    while (pos < bytes.length) {
      const read = await h.read(bytes, pos, bytes.length - pos, pos);
      if (!read.bytesRead) break;
      pos += read.bytesRead;
    }
    if (pos !== bytes.length || createHash('sha256').update(bytes).digest('hex') !== file.sha256)
      fail(409, 'handoff_changed', '上游文件已发生改变。');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return page(text);
  } finally { await h.close(); }
}

const referencesInput = z.object({
  turnId:z.string().min(1).max(128), seq:z.number().int().positive().optional(),
  paths:z.array(z.string().min(1).max(4096)).max(96),
});
function referenceScope(store:Store, session:StoredSession, turnId:string, seq?:number) {
  if (session.connectionId === 'external') fail(409,'external_artifact','导入的会话没有本地工作目录授权。');
  const row = store.db.prepare("SELECT seq, data FROM events WHERE sessionId=? AND turnId=? AND (? IS NULL OR seq=?) ORDER BY seq DESC LIMIT 1").get(session.id,turnId,seq ?? null,seq ?? null);
  if (!row) fail(404,'missing_turn','找不到这次回复。');
  const forwarded = JSON.parse(String(row.data)).deliverySessionId;
  if (typeof forwarded==='string' && forwarded !== session.id) {
    const child=store.session(forwarded);
    if (child.teamId === turnId) {
      const event=store.db.prepare("SELECT seq,turnId FROM events WHERE sessionId=? AND kind='assistant.message' ORDER BY seq DESC LIMIT 1").get(child.id);
      if (event?.turnId) return { session:child,turnId:String(event.turnId),seq:Number(event.seq) };
    }
  }
  return {session,turnId,seq:Number(row.seq)};
}
function json(value:unknown):any { try {return JSON.parse(String(value));} catch {return null;} }
function producedFiles(store:Store, session:string, turn:string, seq:number) {
  const rows = store.db.prepare("SELECT r.seq, r.data, a.data AS start FROM events r LEFT JOIN events a ON a.sessionId=r.sessionId AND a.turnId=r.turnId AND a.kind='tool.start' AND json_extract(a.data,'$.id')=json_extract(r.data,'$.id') WHERE r.sessionId=? AND r.turnId=? AND r.seq<=? AND r.kind='tool.result' AND json_extract(r.data,'$.ok')=1 ORDER BY r.seq").all(session,turn,seq);
  const files = new Map<string,number | null>();
  for (const row of rows) {
    const result=json(row.data), start=json(row.start);
    const output=json(result?.output);
    if (result?.name==='write_file' && typeof output?.path==='string') files.set(output.path,Number(row.seq));
    if (['Write','Edit','MultiEdit','NotebookEdit'].includes(start?.name)) {
      const p=start.filePath ?? json(start.detail)?.file_path;
      if (typeof p==='string') files.set(p,null);
    }
    if (result?.name==='fileChange') {
      for (const change of (Array.isArray(result.fileChanges) ? result.fileChanges : Array.isArray(output) ? output : [])) {
        if (typeof change?.path==='string' && (change.kind?.type ?? change.kind) !== 'delete') files.set(change.path,null);
      }
    }
    if (start?.fileKind==='edit') for (const p of start.paths ?? []) if (typeof p==='string') files.set(p,null);
  }
  return files;
}
export async function resolveFileReferences(store:Store,session:StoredSession,input:unknown) {
  const args=referencesInput.parse(input), scope=referenceScope(store,session,args.turnId,args.seq);
  const root = artifactRoot(store,scope.session,scope.seq);
  const produced = producedFiles(store,scope.session.id,scope.turnId,scope.seq);
  const results = await Promise.all([...new Set([...args.paths,...produced.keys()])].slice(0,256).map(async reference=>{
    const receipt=produced.get(reference);
    try {
      const file=await workspaceFile(root,reference);
      return {reference,path:file.path,produced:produced.has(reference),receipt};
    } catch {
      return receipt ? {reference,path:reference,produced:true,receipt} : null;
    }
  }));
  return {sessionId:scope.session.id, turnId:scope.turnId, seq:scope.seq, files:results.filter(Boolean)};
}
export async function openFileReference(store:Store,session:StoredSession,input:unknown,openDocument?: (p:string)=>Promise<void>) {
  const args=z.object({path:z.string().min(1).max(4096),turnId:z.string().min(1).max(128),seq:z.number().int().positive(),preview:z.boolean().optional()}).parse(input);
  const scope=referenceScope(store,session,args.turnId,args.seq);
  const file=await workspaceFile(artifactRoot(store,scope.session,scope.seq),args.path);
  const ext=path.extname(file.path).slice(1).toLowerCase();
  if (!args.preview && ['html','htm','pdf','docx','xlsx','pptx','odt','ods','odp','mp4','webm','mp3','wav'].includes(ext)) {
    if (!openDocument) fail(409,'desktop_required','请在 Shift 桌面版打开此类文件。');
    await openDocument(file.target);
    return {opened:true};
  }
  if (file.size>2*1024*1024) fail(413,'preview_size','文件超过 2 MiB 预览上限。');
  const bytes=await readFile(file.target);
  if (['png','jpg','jpeg','gif','webp'].includes(ext)) return {path:file.path,image:'data:image/'+(ext==='jpg'?'jpeg':ext)+';base64,'+bytes.toString('base64')};
  if (bytes.includes(0)) fail(415,'preview_binary','此文件格式无法预览。');
  return {path:file.path,text:new TextDecoder('utf-8',{fatal:true}).decode(bytes)};
}
