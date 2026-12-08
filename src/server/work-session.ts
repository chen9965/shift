import { randomUUID } from 'node:crypto';
import { mkdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { isolate } from './git.js';
import { fail, type ApprovalPolicy, type Mode, type StoredSession } from './protocol.js';
import type { Store } from './store.js';

export interface SessionSpec {
  teamId?: string;
  connectionId: string;
  model: string | null;
  workspacePath: string | null;
  mode: Mode;
  approvalPolicy?: ApprovalPolicy;
  skillId: string | null;
}

export async function sessionFiles(store: Store, id: string) {
  const root = path.join(store.dir, 'scratch');
  const directory = path.join(root, id);
  if (path.dirname(directory) !== root) fail(400, 'session_id', '无效的会话编号。');
  await mkdir(root, { recursive: true });
  if (path.relative(root, await realpath(root)) !== '')
    fail(409, 'workspace_changed', '会话文件目录的位置已改变。');
  await mkdir(directory, { recursive: true });
  if (path.relative(directory, await realpath(directory)) !== '')
    fail(409, 'workspace_changed', '会话文件夹的位置已改变。');
  return directory;
}

export async function executionDirectory(store: Store, session: StoredSession) {
  if (session.connectionId === 'external') fail(409, 'read_only', '此会话来自外部工具。');
  if (!session.executionPath) {
    const directory = session.workspacePath ?? await sessionFiles(store, session.id);
    store.atomic(() => {
      const changed = store.db.prepare('UPDATE sessions SET executionPath=? WHERE id=? AND executionPath IS NULL').run(directory, session.id);
      if (changed.changes) store.event(session.id, null, 'workspace.resolved', { path: directory });
    });
    session.executionPath = store.session(session.id).executionPath;
  }
  const directory = session.executionPath;
  if (!directory || path.relative(directory, await realpath(directory)) !== '' || !(await stat(directory)).isDirectory())
    fail(409, 'workspace_changed', '工作目录的位置已改变，请重新选择。');
  return directory;
}

export async function openWorkSession(store: Store, spec: SessionSpec, id = randomUUID() as string, inheritedDirectory?: string) {
  const { workspacePath, mode } = spec;
  if (mode === 'isolated' && !workspacePath) fail(409, 'git_required', '隔离模式需要选择 Git 工作区。');
  const layout =
    mode === 'isolated'
      ? await isolate(workspacePath!, id)
      : { executionPath: inheritedDirectory ?? workspacePath ?? await sessionFiles(store, id), baseline: null };
  return store.atomic(() => {
    const session = store.create({
      ...spec,
      approvalPolicy: spec.approvalPolicy ?? 'ask',
      id,
      title: '新会话',
      status: 'idle',
      updatedAt: Date.now(),
      executionPath: layout.executionPath,
      baseline: layout.baseline,
      applied: null,
    });
    if ('originalRef' in layout)
      store.db
        .prepare('INSERT INTO git_intents(sessionId,originalRef) VALUES(?,?)')
        .run(id, String(layout.originalRef));
    store.event(id, null, 'session.created', {
      workspacePath,
      executionPath: layout.executionPath,
      approvalPolicy: session.approvalPolicy ?? 'ask',
    });
    return session;
  });
}
