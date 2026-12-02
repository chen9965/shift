import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { Store } from './store.js';
import { Connections } from './connections.js';
import { apiTurn } from './api-model.js';
import { runnerTurn } from './runners.js';
import { skillPrompt } from './skills.js';
import { fail, reason } from './protocol.js';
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
}
export class Engine {
  private live = new Map<string, Live>();
  constructor(
    readonly store: Store,
    readonly connections: Connections,
  ) {}
  send(id: string, text: string, requestId: string) {
    const { turnId, fresh } = this.store.begin(id, requestId, text);
    if (fresh) {
      const controller = new AbortController();
      const live: Live = {
        controller,
        turnId,
        decisions: new Map(),
        done: Promise.resolve(),
        closing: false,
      };
      this.live.set(id, live);
      live.done = this.execute(id, live);
    }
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
      emit: (kind, data) => {
        signal.throwIfAborted();
        this.store.event(id, turnId, kind, data);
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
      const p = this.connections.get(session.connectionId);
      const events = this.store.events(id);
      const skill = skillPrompt(session.skillId);
      if (p.baseUrl) await apiTurn(ctx, p, this.connections.key(p), events, skill);
      else await runnerTurn(ctx, p, events, skill, this.store.dir);
      signal.throwIfAborted();
      this.store.setStatus(id, turnId, 'completed');
    } catch (e) {
      if (live.closing)
        this.store.setStatus(id, turnId, 'interrupted', '桌面已关闭。可以从现有记录继续。');
      else if (signal.aborted) this.store.setStatus(id, turnId, 'cancelled', '已停止执行。');
      else this.store.setStatus(id, turnId, 'failed', reason(e));
    } finally {
      this.clearDecisions(id, live);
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
    const l = this.live.get(id);
    if (!l) return { cancelled: false };
    l.controller.abort();
    this.clearDecisions(id, l);
    return { cancelled: true };
  }
  active(id: string) {
    return this.live.has(id);
  }
  async close() {
    const all = [...this.live.entries()];
    for (const [id, l] of all) {
      l.closing = true;
      this.cancel(id);
    }
    await Promise.allSettled(all.map(([, l]) => l.done));
  }
}
