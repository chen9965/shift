import { randomUUID } from 'node:crypto';
import { executionDirectory } from './work-session.js';
import { Store } from './store.js';
import { Connections, executable, type Runner } from './connections.js';
import { dispatch } from './dispatch.js';
import { Goals, GoalOutput, goalAction, type TurnOptions } from './goals.js';
import { readHandoff, readTaskInput, type HandoffFile } from './artifacts.js';
import type { SkillMarket } from './market.js';
import { fail, reason, type ModelSelection, type Status } from './protocol.js';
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
  readonly goals: Goals;
  teamTools?: (session: Context['session'], turnId: string, signal: AbortSignal) => Pick<Context, 'delegateTasks' | 'collectResults' | 'fileDelivery' | 'listEmployees'>;
  stopDelegated?: (sessionId: string, turnId: string) => void;
  private live = new Map<string, Live>();
  private redirects = new Map<string, Redirect>();
  private closing = false;
  constructor(
    readonly store: Store,
    readonly connections: Connections,
    readonly market: SkillMarket,
  ) { this.goals = new Goals(store); }
  async send(
    id: string,
    text: string,
    requestId: string,
    interrupt = false,
    override: Partial<ModelSelection> = {},
    options: TurnOptions = {},
  ) {
    const { connectionId, model } = override;
    const mode = options.intent === 'normal' ? undefined : options.intent;
    if ((options.maxTurns !== undefined || options.completion) && mode !== 'goal')
      fail(400, 'goal_options', '完成条件与轮数上限用于目标模式。');
    const selection = connectionId === undefined && model === undefined && !mode && !options.continueGoal
      ? null
      : JSON.stringify({ connectionId, model, intent: mode, completion: options.completion || undefined,
          maxTurns: options.maxTurns, continueGoal: options.continueGoal });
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
    this.connections.selection(choice.connectionId, choice.model);
    if (profile.baseUrl && !choice.model) fail(400,'model_required','请选择或填写要使用的模型。');
    if (!profile.baseUrl && profile.kind !== 'routing-group' && !executable(profile.kind as Runner))
      fail(409,'missing_client','未找到“' + profile.label + '”的本机客户端。');
    if (profile.baseUrl) this.connections.key(profile);
    const currentGoal = this.goals.read(id);
    if (currentGoal?.status === 'active' && !options.continueGoal)
      fail(409,'goal_active','请先暂停或停止正在执行的目标。');
    const start = () => this.start(id, text, requestId, choice, selection, options);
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
    this.stopDelegated?.(id, current.turnId);
    current.controller.abort();
    this.clearDecisions(id, current);
    try {
      return await next.result;
    } finally {
      this.redirects.delete(id);
    }
  }
  private start(id: string, text: string, requestId: string, choice: ModelSelection, selection: string | null, options: TurnOptions) {
    const { turnId, goal } = this.store.atomic(() => {
      const { turnId } = this.store.begin(id, requestId, text, choice, selection, options.intent, !!options.continueGoal);
      return { turnId, goal: this.goals.attach(id, turnId, text, choice, options) };
    });
    const live: Live = {
      controller: new AbortController(),
      turnId,
      decisions: new Map(),
      done: Promise.resolve(),
      closing: false,
      redirecting: false,
    };
    this.live.set(id, live);
    live.done = this.execute(id, live, options.intent === 'plan', goal ? this.goals.instructions(goal) : null);
    return { turnId };
  }
  private async execute(id: string, live: Live, plan: boolean, goal: string | null) {
    const turnId = live.turnId,
      signal = live.controller.signal;
    const session = this.store.session(id);
    if (plan) session.mode = 'plan';
    const output = goal ? new GoalOutput() : null;
    const ctx: Context = {
      session,
      turnId,
      signal,
      pendingTools: new Set(),
      ...this.teamTools?.(session, turnId, signal),
      emit: (kind, data) => {
        signal.throwIfAborted();
        if (output && typeof data.text === 'string' && (kind === 'assistant.delta' || kind === 'assistant.message')) {
          const text = kind === 'assistant.delta' ? output.delta(data.text) : output.message(data.text);
          if (!text) return;
          data = { ...data, text };
        }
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
    let state: Status = 'completed', detail = '';
    try {
      await executionDirectory(this.store, session);
      signal.throwIfAborted();
      const configured = this.connections.get(session.connectionId);
      const p = { ...configured, model: session.model ?? configured.model };
      const start = this.store.turnStart(id, turnId);
      if (start === null) throw new Error('找不到本轮用户消息。');
      const events = this.store.modelContext(id, start + 1);
      const receipt = this.store.db.prepare("SELECT data FROM events WHERE sessionId=? AND kind='team.inputs' LIMIT 1").get(id);
      const handoff = receipt ? JSON.parse(String(receipt.data)) : null;
      const inputs = handoff?.files;
      if (handoff?.brief) ctx.readTaskInput = (taskId, offset) => readTaskInput(this.store, handoff.brief, taskId, offset);
      if (Array.isArray(inputs) && inputs.length) ctx.readHandoff = (seq, offset) => {
        const file = inputs.find((entry: HandoffFile) => entry.seq === seq);
        if (!file) fail(404,'handoff_missing','未向此任务交接该文件。');
        return readHandoff(this.store, file, offset);
      };
      const dynamic = !!p.baseUrl || p.kind === 'routing-group' || p.kind === 'codex';
      const assigned = await this.market.execution(session.skillId, dynamic);
      ctx.readSkillResource = assigned.read;
      const catalog = dynamic ? this.market.findEnabled('', 12) : [];
      if (catalog.length) {
        ctx.findSkills = (query) => this.market.findEnabled(query);
        const loaded = new Set<string>();
        ctx.useSkill = async (id, resource) => {
          const result = await this.market.useInstalled(id, resource);
          if (!loaded.has(id)) {
            ctx.emit('skill.activated', { id });
            loaded.add(id);
          }
          return result;
        };
      }
      const inventory = catalog.length ? 'Installed skills relevant to user tasks may be loaded with use_skill; find_skills searches the full collection. Listed entries are metadata.\n' + JSON.stringify(catalog) : '';
      const skill = [assigned.instructions, inventory, goal].filter(Boolean).join('\n\n');
      signal.throwIfAborted();
      await dispatch(ctx, this.connections, p, events, skill, this.store.dir);
      signal.throwIfAborted();
    } catch (e) {
      state = live.closing || live.redirecting ? 'interrupted' : signal.aborted ? 'cancelled' : 'failed';
      detail = live.closing ? '桌面已关闭。可以从现有记录继续。' : live.redirecting ? '已按新的指示停止上一轮执行。'
        : signal.aborted ? '已停止执行。' : reason(e);
    } finally {
      live.controller.abort();
      this.clearDecisions(id, live);
      await Promise.allSettled(ctx.pendingTools);
      this.live.delete(id);
      const next = this.store.atomic(() => {
        this.store.setStatus(id, turnId, state, detail);
        return output ? this.goals.finish(id, turnId, state, detail, output) : undefined;
      });
      if (next) this.continueGoal(id, next);
    }
  }
  private continueGoal(id: string, expected: string) {
    setImmediate(() => {
      if (this.closing) return;
      const g = this.goals.read(id);
      if (!g || g.id !== expected || g.status !== 'active') return;
      const request = g.id + ':turn-' + (g.turns + 1);
      void this.send(id, '继续当前目标，从已有交付接着执行。', request, false,
        { connectionId: g.connectionId, model: g.model }, { continueGoal: g.id })
        .catch((e) => this.goals.block(id, expected, reason(e)));
    });
  }
  goalCommand(id: string, raw: unknown) {
    const cmd = goalAction.parse(raw);
    const { applied, goal } = this.goals.command(id, cmd, this.active(id));
    if (applied && cmd.action === 'resume') this.continueGoal(id, goal.id);
    else if (applied && this.live.get(id)?.turnId === goal.turnId) this.cancel(id);
    return this.goals.public(id);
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
    if (!l) return { cancelled: this.goals.pauseScheduled(id) || !!next };
    l.redirecting = false;
    if (!this.closing) this.stopDelegated?.(id, l.turnId);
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
