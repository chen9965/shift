import path from 'node:path';
import { lstat, readdir } from 'node:fs/promises';
import { loadSession } from '../core/state.js';
import { reason } from './protocol.js';
export async function legacySessions(workspace: string | null) {
  const sessions: {
    id: string;
    title: string;
    status: string;
    branch: string;
    baseline: string;
    workers: string[];
  }[] = [];
  const issues: { id: string; message: string }[] = [];
  if (!workspace) return { sessions, issues };
  const root = path.join(workspace, '.shift', 'sessions');
  try {
    for (const p of [path.join(workspace, '.shift'), root]) {
      const d = await lstat(p);
      if (!d.isDirectory() || d.isSymbolicLink()) throw new Error('历史会话目录不是普通目录。');
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') issues.push({ id: '', message: reason(e) });
    return { sessions, issues };
  }
  for (const d of await readdir(root, { withFileTypes: true })) {
    if (!d.isDirectory() || d.isSymbolicLink()) continue;
    try {
      const meta = await lstat(path.join(root, d.name, 'session.json'));
      if (!meta.isFile() || meta.isSymbolicLink() || meta.size > 2 * 1024 * 1024)
        throw new Error('历史会话元数据无效。');
      const s = await loadSession(workspace, d.name);
      if (s.id !== d.name || typeof s.task !== 'string') throw new Error('历史会话标识或任务内容无效。');
      sessions.push({
        id: s.id,
        title: s.task,
        status: s.status,
        branch: s.baseBranch,
        baseline: s.baseCommit,
        workers: (s.workers || []).filter((x) => typeof x === 'string'),
      });
    } catch (e) {
      issues.push({ id: d.name, message: reason(e) });
    }
  }
  return { sessions, issues };
}
