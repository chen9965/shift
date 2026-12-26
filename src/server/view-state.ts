import { z } from 'zod';
import type { Store } from './store.js';
import { approvalPolicy, fail, modelSelection } from './protocol.js';

const view = z.object({
  activeSessionId: z.uuid().nullable(),
  stageMode: z.enum(['conversation', 'team']),
  theme: z.enum(['light', 'dark']),
  sidebarCollapsed: z.boolean(),
}).strict();
const draft = z.string().max(120000);
const position = z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER);
const update = z.object({ expectedRevision: z.number().int().nonnegative(), value: z.unknown() }).strict();

export function viewState(store: Store, encodedKey: string, input?: unknown) {
  let key: string;
  try {
    key = decodeURIComponent(encodedKey);
  } catch {
    fail(400, 'invalid_view_key', '无效的界面状态名称。');
  }
  let schema: z.ZodType = view;
  if (key === 'execution-mode') schema = z.enum(['normal','plan']);
  else if (key === 'locale') schema = z.enum(['zh-CN', 'en']);
  else if (key === 'approval-policy') schema = approvalPolicy;
  else if (key !== 'view') {
    const [kind, id, extra] = key.split(':');
    if ((kind !== 'draft' && kind !== 'position' && kind !== 'selection') || !id || extra !== undefined)
      fail(400, 'invalid_view_key', '无效的界面状态名称。');
    if (kind === 'position' || id !== 'new') store.session(z.uuid().parse(id));
    schema = kind === 'selection' ? modelSelection : kind === 'draft' ? draft : position;
  }
  const row = store.db.prepare('SELECT value,revision FROM view_state WHERE key=?').get(key);
  const revision = Number(row?.revision ?? 0);
  const previous = row ? String(row.value) : 'null';
  if (input === undefined) return { key, value: JSON.parse(previous), revision };
  const { expectedRevision, value } = update.parse(input);
  const parsed = schema.nullable().parse(value);
  const serialized = JSON.stringify(parsed);
  if (serialized === previous) return { key, value: parsed, revision };
  if (expectedRevision !== revision)
    fail(409, 'view_state_conflict', '另一个窗口已更新这项记录，请读取最新版本。');
  store.db.prepare(
    'INSERT INTO view_state(key,value,revision) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,revision=excluded.revision',
  ).run(key, serialized, revision + 1);
  return { key, value: parsed, revision: revision + 1 };
}
