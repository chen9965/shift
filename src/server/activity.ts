import type { Store } from './store.js';
import type { Connections } from './connections.js';
import { ApiError, type Data } from './protocol.js';

function resolveConnection(connections: Connections, id: string) {
  try {
    return connections.get(id);
  } catch (e) {
    if (e instanceof ApiError && e.code === 'connection_missing')
      return { label: '已移除连接', kind: undefined, model: '' };
    throw e;
  }
}

export function codexActivityStatus(kind: unknown) {
  if (kind === 'started') return 'running';
  if (kind === 'completed' || kind === 'interrupted') return kind;
  // An interaction reports contact, without giving a new execution state.
  return undefined;
}

export const activityKinds = new Set([
  'session.created',
  'status',
  'model',
  'tool.start',
  'tool.result',
  'approval.request',
  'approval.resolved',
  'plan.updated',
  'usage',
  'agent.activity',
  'team.assigned',
  'team.link',
  'assistant.message',
  'user.message',
]);
interface Actor {
  id: string;
  sessionId: string;
  title: string;
  provider: string;
  providerKind?: string;
  model: string | null;
  status: string;
  tool: string | null;
  plan: { completed: number; total: number } | null;
  tokensPerSecond: number | null;
  speedSource: string | null;
  updatedAt: number;
  workspacePath: string | null;
  skillId: string | null;
}
export function activity(store: Store, connections: Connections) {
  const nodes: Actor[] = [],
    edges: { from: string; to: string; kind: string; at: number }[] = [];
  const last = store.db.prepare(
    'SELECT data FROM events WHERE sessionId=? AND kind=? ORDER BY seq DESC LIMIT 1',
  );
  const lastTurn = store.db.prepare(
    'SELECT turnId FROM events WHERE sessionId=? AND turnId IS NOT NULL ORDER BY seq DESC LIMIT 1',
  );
  const lastModel = store.db.prepare(
    "SELECT data FROM events WHERE sessionId=? AND turnId=? AND kind='model' ORDER BY seq DESC LIMIT 1",
  );
  const lastPlan = store.db.prepare(
    "SELECT data FROM events WHERE sessionId=? AND turnId=? AND kind='plan.updated' ORDER BY seq DESC LIMIT 1",
  );
  const lastRate = store.db.prepare(
    "SELECT data FROM events WHERE sessionId=? AND turnId=? AND kind='usage' AND json_type(data,'$.tokensPerSecond') IN ('integer','real') ORDER BY seq DESC LIMIT 1",
  );
  const pending = store.db.prepare(
    "SELECT json_extract(t.data,'$.name') AS name FROM events t WHERE t.sessionId=? AND t.kind='tool.start' AND t.turnId=(SELECT turnId FROM events WHERE sessionId=? ORDER BY seq DESC LIMIT 1) AND NOT EXISTS(SELECT 1 FROM events r WHERE r.sessionId=t.sessionId AND r.turnId=t.turnId AND r.kind='tool.result' AND json_extract(r.data,'$.id')=json_extract(t.data,'$.id')) ORDER BY t.seq DESC LIMIT 1",
  );
  const subagents = store.db.prepare(
    "SELECT data,at FROM events WHERE sessionId=? AND kind='agent.activity' ORDER BY seq",
  );
  const list = store.list();
  const teamLinks = store.db.prepare("SELECT data,at FROM events WHERE sessionId=? AND kind='team.link'");
  const recent = list.filter((s) => s.status === 'running' || s.status === 'awaiting_approval');
  const ids = new Set(recent.map((s) => s.id));
  for (const s of list) {
    if (recent.length >= Math.max(ids.size, 50)) break;
    if (!ids.has(s.id)) recent.push(s);
  }
  for (const s of recent) {
    const get = (kind: string): Data => {
      const r = last.get(s.id, kind);
      return r ? JSON.parse(String(r.data)) : {};
    };
    const p = s.connectionId === 'external' ? null : resolveConnection(connections, s.connectionId);
    const source =
      s.connectionId === 'external'
        ? String(get('user.message').source || get('assistant.message').source || '外部会话')
        : p!.label;
    const turnId = lastTurn.get(s.id)?.turnId ?? null;
    const modelRow = lastModel.get(s.id, turnId);
    const modelEvent = p ? (modelRow ? JSON.parse(String(modelRow.data)) : {}) : get('model');
    const planRow = lastPlan.get(s.id, turnId);
    const plan = planRow ? (JSON.parse(String(planRow.data)) as Data).items : null;
    const speed = lastRate.get(s.id, turnId);
    const rate = speed ? JSON.parse(String(speed.data)) : null;
    const active = s.status === 'running' || s.status === 'awaiting_approval';
    const node: Actor = {
      id: s.id,
      sessionId: s.id,
      title: s.title,
      provider: source,
      providerKind: p?.kind,
      model: typeof modelEvent.model === 'string' ? modelEvent.model : s.model || p?.model || null,
      status: s.status,
      tool: active ? String(pending.get(s.id, s.id)?.name ?? '') || null : null,
      plan:
        Array.isArray(plan) && plan.length
          ? { completed: plan.filter((i) => i?.status === 'completed').length, total: plan.length }
          : null,
      tokensPerSecond: rate?.tokensPerSecond ?? null,
      speedSource: rate?.source ?? null,
      updatedAt: s.updatedAt,
      workspacePath: s.workspacePath,
      skillId: s.skillId,
    };
    nodes.push(node);
    for (const link of teamLinks.all(s.id)) {
      const { from, kind } = JSON.parse(String(link.data));
      edges.push({ from, to: s.id, kind, at: Number(link.at) });
    }
    const children = new Map<string, Actor>(),
      relations = new Map<string, (typeof edges)[number]>();
    const reports = subagents.all(s.id).map((row) => ({
      data: JSON.parse(String(row.data)),
      at: Number(row.at),
    }));
    const aliases = new Map<string, string>();
    for (const { data } of reports) {
      if (data.path && data.child && data.child !== data.path) aliases.set(data.path, data.child);
    }
    for (const { data: r, at } of reports) {
      if (!r.child) continue;
      const id = s.id + '/agent/' + (aliases.get(r.child) ?? r.child);
      const childConn =
        typeof r.connectionId === 'string' && r.connectionId
          ? resolveConnection(connections, r.connectionId)
          : null;
      const child = children.get(id) ?? {
        ...node,
        id,
        provider: childConn ? childConn.label : String(r.source || 'Codex'),
        providerKind: childConn ? childConn.kind : undefined,
        title: r.title || '子 Agent',
        plan: null,
        tokensPerSecond: null,
        speedSource: null,
        model: null,
        tool: null,
        status: 'unknown',
        skillId: null,
      };
      child.title = r.title || child.title;
      child.status = r.status || child.status;
      child.model = r.model || child.model;
      if ('plan' in r) child.plan = r.plan;
      if ('tool' in r) child.tool = r.tool;
      if ('tokensPerSecond' in r) {
        child.tokensPerSecond = r.tokensPerSecond;
        child.speedSource = r.speedSource;
      }
      if (['completed', 'interrupted', 'failed', 'cancelled', 'shutdown'].includes(child.status))
        child.tool = null;
      child.updatedAt = at;
      children.set(id, child);
      if (r.relation) {
        const from = r.parent && r.parent !== r.root
          ? s.id + '/agent/' + (aliases.get(r.parent) ?? r.parent)
          : s.id;
        relations.set(from + ' ' + id + ' ' + r.relation, { from, to: id, kind: r.relation, at });
      }
    }
    nodes.push(...children.values());
    edges.push(...relations.values());
  }
  const revision = Number(store.db.prepare('SELECT MAX(seq) AS n FROM events').get()?.n || 0);
  return { revision, nodes, edges, sessionCount: list.length };
}
