import { releaseCommandTemp } from './command-scope.js';
import { randomUUID } from 'node:crypto';
import { executionDirectory, registerSession } from './work-session.js';
import { Store, type CheckpointEvent } from './store.js';
import { Connections, executable, type Runner } from './connections.js';
import { dispatch } from './dispatch.js';
import { Goals, GoalOutput, goalAction, type TurnOptions } from './goals.js';
import { readHandoff, readTaskInput, type HandoffFile } from './artifacts.js';
import type { SkillMarket } from './market.js';
import { fail, reason, type ApprovalPolicy, type ModelSelection, type Status, type StoredSession, type Data } from './protocol.js';
import { isLocalLookup, type ApprovalMeta, type ApprovalOutcome, type Context } from './tools.js';
import {
  evaluateApproval,
  PermissionRuleStore,
  type PermissionRuleScope,
} from './approval-policy.js';

type TerminalStatus = Extract<Status, 'completed' | 'failed' | 'cancelled' | 'interrupted'>;
type EngineTurnOptions = TurnOptions & {
  // Internal only. A new worker, inputs and assignment share the first turn's commit.
  newWorker?: StoredSession;
  inputs?: Data;
  onBegin?: (turnId: string) => void;
  // Called synchronously after the last event, before publishing the terminal status.
  onEnd?: (turnId: string, status: TerminalStatus, detail: string) => void;
};
interface Pending {
  name: string;
  detail: string;
  meta?: ApprovalMeta;
  choose: (result: ApprovalOutcome) => void;
}
interface Live {
  controller: AbortController;
  turnId: string;
  session: Context['session'] | null;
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
  readonly permissionRules: PermissionRuleStore;
  teamTools?: (session: Context['session'], turnId: string, signal: AbortSignal) => Pick<Context, 'delegateTasks' | 'collectResults' | 'fileDelivery' | 'listEmployees' | 'adaptiveWindow' | 'adaptiveReview' | 'readCandidateDiff'>;
  allowVerifyCommands?: (session: Context['session']) => boolean;
  stopDelegated?: (sessionId: string, turnId: string) => void;
  private live = new Map<string, Live>();
  private redirects = new Map<string, Redirect>();
  private closing = false;
  constructor(
    readonly store: Store,
    readonly connections: Connections,
    readonly market: SkillMarket,
  ) {
    this.goals = new Goals(store);
    this.permissionRules = new PermissionRuleStore(store.dir);
  }
  async send(
    id: string,
    text: string,
    requestId: string,
    interrupt = false,
    override: Partial<ModelSelection> = {},
    options: EngineTurnOptions = {},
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
    const draft = options.newWorker;
    if (draft && (draft.id !== id || !draft.teamId || draft.mode === 'isolated' || !draft.executionPath ||
        interrupt || options.approvalPolicy || !options.onBegin)) throw new Error('Invalid worker session');
    const session = draft ?? this.store.session(id);
    if (session.connectionId === 'external') fail(409, 'read_only', '此会话来自外部工具。');
    if (options.approvalPolicy && options.approvalPolicy !== (session.approvalPolicy ?? 'ask')) {
      this.setApprovalPolicy(id, options.approvalPolicy);
    }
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
  private async start(id: string, text: string, requestId: string, choice: ModelSelection, selection: string | null, options: EngineTurnOptions) {
    const begin = () => {
      if (this.closing) fail(503, 'closing', 'Shift 正在关闭。');
      if (options.newWorker) registerSession(this.store, options.newWorker);
      if (options.inputs) this.store.event(id, null, 'team.inputs', options.inputs);
      const { turnId } = this.store.begin(id, requestId, text, choice, selection, options.intent, !!options.continueGoal);
      const goal = this.goals.attach(id, turnId, text, choice, options);
      options.onBegin?.(turnId);
      return { turnId, goal };
    };
    const { turnId, goal } = options.newWorker
      ? await this.store.startWorker(options.newWorker.teamId!, begin)
      : this.store.atomic(begin);
    const live: Live = {
      controller: new AbortController(),
      turnId,
      session: null,
      decisions: new Map(),
      done: Promise.resolve(),
      closing: false,
      redirecting: false,
    };
    this.live.set(id, live);
    live.done = this.execute(id, live, options.intent === 'plan', goal ? this.goals.instructions(goal) : null, options.onEnd);
    return { turnId };
  }
  private async execute(id: string, live: Live, plan: boolean, goal: string | null, onEnd?: EngineTurnOptions['onEnd']) {
    const turnId = live.turnId,
      signal = live.controller.signal;
    const session = this.store.session(id);
    live.session = session;
    if (plan) session.mode = 'plan';
    const output = goal ? new GoalOutput() : null;
    let pendingDelta = '';
    // Coalesce adjacent API frames without delaying tool or request barriers.
    // A stall still flushes on the next event-loop turn.
    let streamingApi = false;
    let observations: CheckpointEvent[] = [];
    let flushHandle: NodeJS.Immediate | undefined;
    let writeError: unknown;
    const takeObservations = () => {
      if (flushHandle) clearImmediate(flushHandle);
      flushHandle = undefined;
      const batch = observations;
      observations = [];
      return batch;
    };
    const flushObservations = () => {
      if (writeError) throw writeError;
      if (!observations.length) return;
      const batch = takeObservations();
      this.store.atomic(() => {
        for (const e of batch) this.store.event(id, turnId, e.kind, e.data, e.at);
      });
    };
    const observe = (kind: string, data: CheckpointEvent['data']) => {
      observations.push({ kind, data, at: Date.now() });
      flushHandle ??= setImmediate(() => {
        try { flushObservations(); }
        catch (error) { writeError = error; }
      });
    };
    const ctx: Context = {
      session,
      turnId,
      signal,
      pendingTools: new Set(),
      allowVerifyCommands: this.allowVerifyCommands?.(session) ?? false,
      checkpoint: async (kind, data) => {
        if (writeError) throw writeError;
        if (kind === 'tool.result') ctx.adaptiveWindow?.observe(data);
        if (streamingApi && kind === 'tool.result' && data.ok === true && isLocalLookup(String(data.name))) {
          observe(kind, data);
          return;
        }
        await this.store.checkpoint(id, turnId, [...takeObservations(), {kind, data, at:Date.now()}], signal);
      },
      emit: (kind, data) => {
        signal.throwIfAborted();
        if (writeError) throw writeError;
        if (kind === 'usage' || kind === 'route.attempt' || (streamingApi && kind === 'model')) {
          observe(kind, data);
          return;
        }
        if (output && typeof data.text === 'string' && (kind === 'assistant.delta' || kind === 'assistant.message')) {
          const text = kind === 'assistant.delta' ? output.delta(data.text) : output.message(data.text);
          if (!text) {
            if (kind === 'assistant.message') pendingDelta = '';
            return;
          }
          data = { ...data, text };
        }
        const event = kind === 'agent.activity' ? { ...data, connectionId: session.connectionId } : data;
        if (kind === 'assistant.delta') {
          // Never push live text ahead of a preceding answer or model event.
          if (observations.length) flushObservations();
          if (typeof event.text === 'string') pendingDelta += event.text;
          this.store.ephemeral(id, turnId, kind, event);
          return;
        }
        if (kind === 'assistant.message') {
          pendingDelta = '';
          if (streamingApi) {
            observe(kind, event);
            return;
          }
        }
        this.store.atomic(() => {
          flushObservations();
          this.store.event(id, turnId, kind, event);
        });
      },
      approve: (name, detail, meta) => {
        signal.throwIfAborted();
        flushObservations();
        const approvalId = randomUUID();
        const policy: ApprovalPolicy = session.approvalPolicy ?? 'ask';
        const rules = this.permissionRules.forWorkspace(session.workspacePath);
        const decision = evaluateApproval({
          policy,
          action: meta?.action ?? 'other',
          commandRisk: meta?.risk,
          riskReason: meta?.riskReason,
          commandText: meta?.commandText,
          filePath: meta?.filePath,
          rules,
        });
        if (decision.denied) {
          this.store.event(id, turnId, 'approval.auto', {
            id: approvalId,
            name,
            detail,
            policy,
            risk: decision.risk,
            allow: false,
            denied: true,
            ...(decision.reason ? { reason: decision.reason } : {}),
            ...(decision.matchedRule ? { ruleId: decision.matchedRule.id, rulePattern: decision.matchedRule.pattern } : {}),
          });
          return Promise.resolve({ allow: false, reason: decision.reason });
        }
        if (decision.autoAllow) {
          this.store.event(id, turnId, 'approval.auto', {
            id: approvalId,
            name,
            detail,
            policy,
            risk: decision.risk,
            allow: true,
            ...(decision.reason ? { reason: decision.reason } : {}),
            ...(decision.matchedRule ? { ruleId: decision.matchedRule.id, rulePattern: decision.matchedRule.pattern } : {}),
          });
          return Promise.resolve({ allow: true });
        }
        return new Promise<ApprovalOutcome>((resolve) => {
          this.store.atomic(() => {
            this.store.afterCommit(() => live.decisions.set(approvalId, { name, detail, meta, choose: resolve }));
            this.store.event(id, turnId, 'approval.request', {
              id: approvalId,
              name,
              detail,
              risk: decision.risk,
              ...(decision.reason ? { riskReason: decision.reason } : {}),
              ...(meta?.suggestedRule ? { suggestedRule: meta.suggestedRule } : {}),
            });
            this.store.setStatus(id, turnId, 'awaiting_approval');
          });
        });
      },
    };
    let state: TerminalStatus = 'completed', detail = '';
    let success: Awaited<ReturnType<typeof dispatch>>;
    try {
      await executionDirectory(this.store, session);
      signal.throwIfAborted();
      const configured = this.connections.get(session.connectionId);
      const p = { ...configured, model: session.model ?? configured.model };
      const dynamic = !!p.baseUrl || p.kind === 'routing-group' || p.kind === 'codex';
      if (dynamic) Object.assign(ctx, this.teamTools?.(session, turnId, signal));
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
      const assigned = await this.market.execution(session.skillId, dynamic);
      ctx.readSkillResource = assigned.read;
      // Keep discovery lazy: sending every installed description to every worker
      // both expands the prompt and exposes unrelated local skill metadata.
      if (dynamic) {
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
      const skill = [assigned.instructions, goal].filter(Boolean).join('\n\n');
      signal.throwIfAborted();
      streamingApi = !!p.baseUrl || p.kind === 'routing-group';
      const route = await dispatch(ctx, this.connections, p, events, skill, this.store);
      signal.throwIfAborted();
      success = route;
    } catch (e) {
      state = live.closing || live.redirecting ? 'interrupted' : signal.aborted ? 'cancelled' : 'failed';
      detail = live.closing ? '桌面已关闭。可以从现有记录继续。' : live.redirecting ? '已按新的指示停止上一轮执行。'
        : signal.aborted ? '已停止执行。' : reason(e);
    } finally {
      live.controller.abort();
      this.clearDecisions(id, live);
      await Promise.allSettled(ctx.pendingTools);
      try {await releaseCommandTemp(signal)}
      catch (err) {
        state='failed';
        detail='命令临时目录清理未完成。'+reason(err);
      }
      this.live.delete(id);
      let receiptError: Error | undefined;
      const next = this.store.atomic(() => {
        if (writeError) {
          state = 'failed';
          detail = reason(writeError);
        } else flushObservations();
        if (success && state === 'completed') {
          const {connectionId, model, actualModel, groupId} = success;
          this.connections.recordSuccess(connectionId, actualModel);
          if (groupId) {
            this.connections.recordSuccess(groupId, actualModel);
            this.store.event(id, turnId, 'route.result', {connectionId, model, actualModel, completed:true});
          }
        }
        if (pendingDelta) this.store.event(id, turnId, 'assistant.delta', { text: pendingDelta, snapshot: true });
        if (onEnd) {
          // Keep the model's answer and metering even if the parent cannot save
          // its receipt. Never publish a successful child in that case.
          this.store.workerSavepoint(() => {
            this.store.setStatus(id, turnId, state, detail);
            onEnd(turnId, state, detail);
          }, error => {
            receiptError = new Error('无法保存任务回执：' + reason(error));
            this.store.setStatus(id, turnId, 'failed', receiptError.message);
          });
        } else this.store.setStatus(id, turnId, state, detail);
        return output ? this.goals.finish(id, turnId, state, detail, output) : undefined;
      });
      if (receiptError) throw receiptError;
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
    if (!live.decisions.size) return;
    const pending = [...live.decisions];
    this.store.atomic(() => {
      for (const [key] of pending)
        this.store.event(id, live.turnId, 'approval.resolved', { id: key, allow: false });
      this.store.afterCommit(() => {
        for (const [key, request] of pending) if (live.decisions.delete(key)) request.choose(false);
      });
    });
  }
  recheckPendingApprovals(targetSessionId?: string) {
    const entries = targetSessionId
      ? (() => {
          const live = this.live.get(targetSessionId);
          return live ? ([[targetSessionId, live]] as Array<[string, Live]>) : [];
        })()
      : [...this.live.entries()];

    for (const [sid, live] of entries) {
      if (live.decisions.size === 0) continue;
      const session = live.session ?? this.store.session(sid);
      const policy: ApprovalPolicy = session.approvalPolicy ?? 'ask';
      const rules = this.permissionRules.forWorkspace(session.workspacePath);
      const resolvedList: Array<{ key: string; pending: Pending; allow: boolean; reason?: string }> = [];

      for (const [key, pending] of live.decisions) {
        const decision = evaluateApproval({
          policy,
          action: pending.meta?.action ?? 'other',
          commandRisk: pending.meta?.risk,
          riskReason: pending.meta?.riskReason,
          commandText: pending.meta?.commandText,
          filePath: pending.meta?.filePath,
          rules,
        });
        if (decision.denied) {
          resolvedList.push({ key, pending, allow: false, reason: decision.reason });
        } else if (decision.autoAllow) {
          resolvedList.push({ key, pending, allow: true, reason: decision.reason });
        }
      }

      if (resolvedList.length > 0) {
        this.store.atomic(() => {
          for (const item of resolvedList) {
            this.store.event(sid, live.turnId, 'approval.resolved', {
              id: item.key,
              allow: item.allow,
              auto: true,
              policy,
              ...(item.reason ? { reason: item.reason } : {}),
            });
          }
          if (live.decisions.size === resolvedList.length) this.store.setStatus(sid, live.turnId, 'running');
          this.store.afterCommit(() => {
            for (const { key, pending, allow, reason } of resolvedList)
              if (live.decisions.delete(key)) pending.choose({ allow, reason });
          });
        });
      }
    }
  }
  setApprovalPolicy(id: string, policy: ApprovalPolicy) {
    const updated = this.store.setApprovalPolicy(id, policy);
    const live = this.live.get(id);
    if (live?.session) live.session.approvalPolicy = policy;
    this.recheckPendingApprovals(id);
    return updated;
  }
  decide(
    id: string,
    key: string,
    allow: boolean,
    options?:
      | ApprovalPolicy
      | {
          rememberPolicy?: ApprovalPolicy;
          rememberRule?: string;
          rememberScope?: PermissionRuleScope;
          reason?: string;
        },
  ) {
    const opts = typeof options === 'string' ? { rememberPolicy: options } : (options ?? {});
    const { rememberPolicy, rememberRule, rememberScope } = opts;
    const feedback = typeof opts.reason === 'string' && opts.reason.trim() ? opts.reason.trim() : undefined;

    const live = this.live.get(id),
      pending = live?.decisions.get(key);
    if (!live || !pending) {
      const previous = this.store.db
        .prepare(
          "SELECT data FROM events WHERE sessionId=? AND kind='approval.resolved' AND json_extract(data,'$.id')=? LIMIT 1",
        )
        .get(id, key);
      if (previous && JSON.parse(String(previous.data)).allow === allow) {
        if (allow && rememberPolicy) this.setApprovalPolicy(id, rememberPolicy);
        if (allow && rememberRule) {
          const sess = this.store.session(id);
          this.permissionRules.add({
            effect: 'allow',
            pattern: rememberRule,
            scope: rememberScope ?? 'workspace',
            workspacePath: sess.workspacePath,
          });
          this.recheckPendingApprovals(id);
        }
        return { accepted: true };
      }
      fail(409, 'stale_approval', '审批已失效或已经以不同结果处理。');
    }

    let savedRuleId: string | undefined;
    this.store.atomic(() => {
      if (allow && rememberRule) {
        try {
          const sess = live.session ?? this.store.session(id);
          const prior = this.permissionRules.list();
          const created = this.permissionRules.add({
            effect: 'allow',
            pattern: rememberRule,
            scope: rememberScope ?? 'workspace',
            workspacePath: sess.workspacePath,
          });
          if (!prior.some(rule => rule.id === created.id))
            this.store.onRollback(() => this.permissionRules.remove(created.id));
          savedRuleId = created.id;
        } catch (err) {
          fail(400, 'invalid_permission_rule', reason(err));
        }
      }
      this.store.event(id, live.turnId, 'approval.resolved', {
        id: key,
        allow,
        ...(allow && rememberPolicy ? { rememberPolicy } : {}),
        ...(allow && rememberRule ? { rememberRule, ruleId: savedRuleId } : {}),
        ...(!allow && feedback ? { reason: feedback } : {}),
      });
      if (live.decisions.size === 1) this.store.setStatus(id, live.turnId, 'running');
      this.store.afterCommit(() => {
        if (live.decisions.delete(key)) pending.choose({ allow, reason: !allow ? feedback : undefined });
      });
    });
    if (allow && rememberPolicy) this.setApprovalPolicy(id, rememberPolicy);
    else if (allow && rememberRule) this.recheckPendingApprovals(id);
    return { accepted: true, ...(savedRuleId ? { ruleId: savedRuleId } : {}) };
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
