import { z } from 'zod';
import { fail, type StoredSession } from './protocol.js';
import type { Store } from './store.js';
import { locateWrittenFile } from './tools.js';

const fileReceipt = z.object({
  path: z.string().min(1),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  bytes: z.number().int().nonnegative().max(2 * 1024 * 1024),
});

export async function writtenArtifact(store: Store, session: StoredSession, sequence: string) {
  if (session.connectionId === 'external') fail(409, 'external_artifact', '这是来自原工具的记录。');
  const seq = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER).parse(sequence);
  const row = store.db.prepare(
    "SELECT json_extract(data,'$.output') AS output FROM events WHERE sessionId=? AND seq=? AND kind='tool.result' AND json_extract(data,'$.name')='write_file' AND json_extract(data,'$.ok')=1",
  ).get(session.id, seq);
  if (typeof row?.output !== 'string') fail(404, 'artifact_record', '此记录没有成功写入的文件。');
  const receipt = fileReceipt.parse(JSON.parse(row.output));
  let root = session.executionPath;
  if (session.mode !== 'isolated') {
    const directory = store.db.prepare(
      "SELECT CASE kind WHEN 'workspace' THEN json_extract(data,'$.path') ELSE json_extract(data,'$.workspacePath') END AS path FROM events WHERE sessionId=? AND seq<=? AND (kind='workspace' OR (kind='session.created' AND json_type(data,'$.workspacePath')='text')) ORDER BY seq DESC LIMIT 1",
    ).get(session.id, seq);
    if (typeof directory?.path === 'string') root = directory.path;
    else if (store.db.prepare("SELECT 1 FROM events WHERE sessionId=? AND seq>? AND kind='workspace' LIMIT 1").get(session.id, seq))
      root = null;
  }
  if (!root) fail(409, 'artifact_workspace', '这条历史记录未保留写入时的目录。');
  return locateWrittenFile(root, receipt.path, receipt.sha256, receipt.bytes);
}
