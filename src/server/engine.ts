import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { Store } from './store.js';
import { Connections } from './connections.js';
import { apiTurn } from './api-model.js';
import { runnerTurn } from './runners.js';
import type { SkillMarket } from './market.js';
import { fail, reason, type ModelSelection } from './protocol.js';
import type { Context } from './tools.js';
interface Pending {
  name: string;
  choose: (allow: boolean) => void;
}
interface Live {
  controller: AbortController;
  turnId: string;
  decisions: Map<string, Pending>;
  done: Promise<void>;
  closing: boolean;
  redirecting: boolean;
}
interface Redirect {
  requestId: string;
  text: string;
  selection: string | null;
  stopped: boolean;
  result: Promise<{ turnId: string }>;
}
export class Engine {
  private live = new Map<string, Live>();
  private redirects = new Map<string, Redirect>();
  private closing = false;
  constructor(
    readonly store: Store,
    readonly connections: Connections,
    readonly market: SkillMarket,
  ) {}
  async send(
    id: string,
    text: string,
    requestId: string,
    interrupt = false,
    override: Partial<ModelSelection> = {},
  ) {
    const { connectionId, model } = override;
    const selection = connectionId === undefined && model === undefined
      ? null
      : JSON.stringify({ connectionId, model });
    const previous = this.store.previousRequest(id, requestId, text, selection);
    if (previous) return previous;
    if (this.closing) fail(503, 'closing', 'Shift 正在关闭。');
    const redirect = this.redirects.get(id);
    if (redirect) {
      if (redirect.requestId !== requestId)
        fail(409, 'turn_switching', '上一条调整正在生效，请稍后再发。');
      if (redirect.text !== text || redirect.selection !== selection)
        fail(409, 'request_conflict', '这次提交的内容或模型已更改。');
      return redirect.result;
    }
    const session = this.store.session(id);
    if (session.connectionId === 'external') fail(409, 'read_only', '此会话来自外部工具。');
    const profile = this.connections.get(connectionId ?? session.connectionId);
    const previousModel = profile.id === session.connectionId ? session.model : null;
    const choice = {
      connectionId: profile.id,
      model: (model === undefined ? previousModel : model) ?? (profile.model || null),
    };
    const start = () => this.start(id, text, requestId, choice, selection);
    const current = this.live.get(id);
    if (!current) return start();
    if (!interrupt) fail(409, 'turn_active', '当前任务仍在执行，可以调整任务或停止。');

    // Acknowledge the instruction only after the previous runner and its tools have stopped.
    // An unacknowledged submission can safely be retried with the same request ID.
    const next: Redirect = {
      requestId,
      text,
      selection,
      stopped: false,
      result: current.done.then(() => {
        if (next.stopped || this.closing) fail(409, 'adjustment_stopped', '本次调整已停止。');
        return start();
      }),
    };
    this.redirects.set(id, next);
    current.redirecting = true;
    current.controller.abort();
    this.clearDecisions(id, current);
    try {
      return await next.result;
    } finally {
      this.redirects.delete(id);
    }
  }
  private start(id: string, text: string, requestId: string, choice: ModelSelection, selection: string | null) {
    const { turnId } = this.store.begin(id, requestId, text, choice, selection);
    const live: Live = {
      controller: new AbortController(),
      turnId,
      decisions: new Map(),
      done: Promise.resolve(),
      closing: false,
      redirecting: false,
    };
    this.live.set(id, live);
    live.done = this.execute(id, live);
    return { turnId };
  }
  private async execute(id: string, live: Live) {
    const turnId = live.turnId,
      signal = live.controller.signal;
    const session = this.store.session(id);
    const ctx: Context = {
      session,
      turnId,
      signal,
      pendingTools: new Set(),
      emit: (kind, data) => {
        signal.throwIfAborted();
        const event = kind === 'agent.activity' ? { ...data, connectionId: session.connectionId } : data;
        this.store.event(id, turnId, kind, event);
      },
      approve: (name, detail) => {
        signal.throwIfAborted();
        const approvalId = randomUUID();
        return new Promise<boolean>((resolve) => {
          live.decisions.set(approvalId, { name, choose: resolve });
          this.store.atomic(() => {
            this.store.event(id, turnId, 'approval.request', { id: approvalId, name, detail });
            this.store.setStatus(id, turnId, 'awaiting_approval');
          });
        });
      },
    };
    try {
      if (
        session.executionPath &&
        path.relative(session.executionPath, await realpath(session.executionPath)) !== ''
      )
        throw new Error('工作目录指向已发生变化，请重新选择。');
      const configured = this.connections.get(session.connectionId);
      const p = { ...configured, model: session.model ?? configured.model };
      const events = this.store.events(id);
      const assigned = await this.market.execution(session.skillId, !!p.baseUrl || p.kind === 'codex');
      ctx.readSkillResource = assigned.read;
      const skill = assigned.instructions;
      signal.throwIfAborted();
      if (p.baseUrl) await apiTurn(ctx, p, this.connections.key(p), events, skill);
      else await runnerTurn(ctx, p, events, skill, this.store.dir);
      signal.throwIfAborted();
      this.store.setStatus(id, turnId, 'completed');
    } catch (e) {
      if (live.closing)
        this.store.setStatus(id, turnId, 'interrupted', '桌面已关闭。可以从现有记录继续。');
      else if (live.redirecting)
        this.store.setStatus(id, turnId, 'interrupted', '已按新的指示停止上一轮执行。');
      else if (signal.aborted) this.store.setStatus(id, turnId, 'cancelled', '已停止执行。');
      else this.store.setStatus(id, turnId, 'failed', reason(e));
    } finally {
      live.controller.abort();
      this.clearDecisions(id, live);
      await Promise.allSettled(ctx.pendingTools);
      this.live.delete(id);
    }
  }
  private clearDecisions(id: string, live: Live) {
    for (const [key, pending] of live.decisions) {
      this.store.event(id, live.turnId, 'approval.resolved', { id: key, allow: false });
      pending.choose(false);
    }
    live.decisions.clear();
  }
  decide(id: string, key: string, allow: boolean) {
    const live = this.live.get(id),
      pending = live?.decisions.get(key);
    if (!live || !pending) {
      const previous = this.store.db
        .prepare(
          "SELECT data FROM events WHERE sessionId=? AND kind='approval.resolved' AND json_extract(data,'$.id')=? LIMIT 1",
        )
        .get(id, key);
      if (previous && JSON.parse(String(previous.data)).allow === allow) return { accepted: true };
      fail(409, 'stale_approval', '审批已失效或已经以不同结果处理。');
    }
    live.decisions.delete(key);
    this.store.atomic(() => {
      this.store.event(id, live.turnId, 'approval.resolved', { id: key, allow });
      if (!live.decisions.size) this.store.setStatus(id, live.turnId, 'running');
    });
    pending.choose(allow);
    return { accepted: true };
  }
  cancel(id: string) {
    const next = this.redirects.get(id);
    if (next) next.stopped = true;
    const l = this.live.get(id);
    if (!l) return { cancelled: !!next };
    l.redirecting = false;
    l.controller.abort();
    this.clearDecisions(id, l);
    return { cancelled: true };
  }
  active(id: string) {
    return this.live.has(id) || this.redirects.has(id);
  }
  settled(id: string) {
    return this.live.get(id)?.done ?? Promise.resolve();
  }
  async close() {
    this.closing = true;
    const all = [...this.live.entries()];
    for (const [id, l] of all) {
      l.closing = true;
      this.cancel(id);
    }
    await Promise.allSettled([
      ...all.map(([, l]) => l.done),
      ...[...this.redirects.values()].map((s) => s.result),
    ]);
  }
}
