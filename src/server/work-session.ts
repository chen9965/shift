import { randomUUID } from 'node:crypto';
import { isolate } from './git.js';
import { fail, type Mode } from './protocol.js';
import type { Store } from './store.js';

export interface SessionSpec {
  connectionId: string;
  model: string | null;
  workspacePath: string | null;
  mode: Mode;
  skillId: string | null;
}

export async function openWorkSession(store: Store, spec: SessionSpec, id = randomUUID() as string) {
  const { workspacePath, mode } = spec;
  if (mode === 'isolated' && !workspacePath) fail(409, 'git_required', '隔离模式需要选择 Git 工作区。');
  const layout =
    mode === 'isolated'
      ? await isolate(workspacePath!, id)
      : { executionPath: workspacePath, baseline: null };
  return store.atomic(() => {
    const session = store.create({
      ...spec,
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
    store.event(id, null, 'session.created', { workspacePath });
    return session;
  });
}
