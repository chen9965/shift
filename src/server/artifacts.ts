import { z } from 'zod';
import { open } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fail, type StoredSession } from './protocol.js';
import type { Store } from './store.js';
import type { TeamRun } from '../shared/team.js';
import { locateWrittenFile } from './tools.js';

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
  const file = { ...receipt, taskId: '', sessionId: session.id };
  const page = await readHandoff(store, file, 0, receipt.bytes);
  return { path: file.path, bytes: file.bytes, sha256: file.sha256, text: page.text };
}

export async function writtenArtifact(store: Store, session: StoredSession, sequence: string) {
  const receipt = artifactReceipt(store, session, sequence);
  const seq = receipt.seq;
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
  return locateWrittenFile(root, receipt.path, receipt.sha256, receipt.bytes);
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
