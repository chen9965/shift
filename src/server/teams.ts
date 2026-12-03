import { createHash, randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import type { TeamModel, TeamRun, TeamSummary, TeamTask, Attempt, JobStatus, Worker } from '../shared/team.js';
import { fail, reason, type Event } from './protocol.js';
import type { Context } from './tools.js';
import type { Engine } from './engine.js';
import { canIsolate } from './git.js';
import { openWorkSession } from './work-session.js';
import { readHandoff, type HandoffFile } from './artifacts.js';
import { pathsOverlap } from './workspace-access.js';
import {
  captureReceipt,
  createTeam,
  automaticTeam,
  automaticProposal,
  plannerPrompt,
  readProposal,
  teamAction,
  validatePlan,
  workerPrompt,
} from './team-plan.js';

interface Job {
  runId: string;
  taskId: string | null;
  sessionId: string;
  sharedPath: string | null;
  nativeWrites: boolean;
  stopped: boolean;
}

const terminal = new Set<JobStatus>(['completed', 'failed', 'interrupted', 'cancelled']);
const signature = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function attemptFor(run: TeamRun, taskId: string | null) {
  return (taskId === null ? run.planning : run.tasks.find((t) => t.id === taskId)?.attempts)?.at(-1);
}

export class Teams {
  private jobs = new Map<string, Job>();
  private launching = new Set<Promise<void>>();
  private notified = new Set<string>();
  private tick: NodeJS.Immediate | null = null;
  private closing = false;
  private get store() {
    return this.engine.store;
  }

  constructor(
    private engine: Engine,
    private notify: (id: string) => void,
  ) {
    this.recover();
    this.store.listeners.add(this.onEvent);
    engine.delegation = (session, turnId, signal) => this.delegation(session, turnId, signal);
  }

  get(id: string): TeamRun {
    const row = this.store.db.prepare('SELECT data FROM team_runs WHERE id=?').get(id);
    if (!row) fail(404, 'team_missing', '找不到并行任务。');
    return JSON.parse(String(row.data));
  }
  details(id: string) {
    const run = this.get(id);
    run.attention = {};
    for (const task of run.tasks) {
      for (const a of task.attempts) {
        this.restoreArtifacts(a);
        if (a.turnId && !a.reportedModel) {
          const reported=this.store.db.prepare("SELECT json_extract(data,'$.model') AS model FROM events WHERE sessionId=? AND turnId=? AND kind='model' AND json_type(data,'$.model')='text' ORDER BY seq DESC LIMIT 1").get(a.sessionId,a.turnId);
          if (typeof reported?.model === 'string') a.reportedModel=reported.model.slice(0,256);
        }
      }
      const live = task.attempts.at(-1);
      if (live?.status !== 'running' || !live.turnId) continue;
      const rows = this.store.db.prepare(
        "SELECT kind,json_extract(data,'$.id') AS id,json_extract(data,'$.name') AS name FROM events WHERE sessionId=? AND turnId=? AND kind IN ('approval.request','approval.resolved','tool.start','tool.result') ORDER BY seq",
      ).all(live.sessionId, live.turnId);
      const approvals = new Set<string>(), tools = new Map<string,string>();
      for (const e of rows) {
        const key = String(e.id);
        if (e.kind === 'approval.request') approvals.add(key);
        if (e.kind === 'approval.resolved') approvals.delete(key);
        if (e.kind === 'tool.start') tools.set(key, String(e.name));
        if (e.kind === 'tool.result') tools.delete(key);
      }
      run.attention[task.id] = { approval: approvals.size > 0, tool: [...tools.values()].at(-1) ?? null };
    }
    if (!['running','planning'].includes(run.status)) run.execution=this.execution(run);
    return run;
  }
  private execution(run: TeamRun) {
    const children=run.tasks.flatMap(t => t.attempts);
    const attempts=[...run.planning,...children];
    const receipt={peak:0,total:attempts.length,reported:0,input:null as number|null,output:null as number|null,usd:0,priced:0};
    const add=(attempt: Pick<Attempt,'usage'|'reportedUsd'>) => {
      if (attempt.usage) {
        receipt.reported++;
        if (attempt.usage.inputTokens !== null) receipt.input=(receipt.input ?? 0)+attempt.usage.inputTokens;
        if (attempt.usage.outputTokens !== null) receipt.output=(receipt.output ?? 0)+attempt.usage.outputTokens;
      }
      if (typeof attempt.reportedUsd==='number') { receipt.priced++; receipt.usd+=attempt.reportedUsd; }
    };
    attempts.forEach(add);
    if (run.dispatched && !run.automatic && run.parentSessionId) {
      receipt.total++;
      const parentUsage=this.store.db.prepare("SELECT data FROM events WHERE sessionId=? AND turnId=? AND kind='usage' AND (json_type(data,'$.inputTokens')='integer' OR json_type(data,'$.outputTokens')='integer') ORDER BY seq DESC LIMIT 1").get(run.parentSessionId,run.id);
      if (parentUsage) {
        const u=JSON.parse(String(parentUsage.data));
        add({usage:{inputTokens:u.inputTokens ?? null,outputTokens:u.outputTokens ?? null,source:String(u.source ?? '')},reportedUsd:u.reportedUsd});
      }
    }
    const edges: {at:number; change:number}[]=[];
    const statuses=this.store.db.prepare("SELECT at,json_extract(data,'$.status') AS status FROM events WHERE sessionId=? AND turnId=? AND kind='status' ORDER BY seq");
    for (const a of children) {
      if (!a.turnId) continue;
      let start: number | null=null;
      for (const e of statuses.iterate(a.sessionId,a.turnId)) {
        const at=Number(e.at);
        if (e.status==='running') start ??= at;
        else if (start!==null) {
          if (at>start) edges.push({at:start,change:1},{at,change:-1});
          start=null;
        }
      }
    }
    let active=0;
    for (const e of edges.sort((a,b)=>a.at-b.at || a.change-b.change)) { active+=e.change; receipt.peak=Math.max(receipt.peak,active); }
    return receipt;
  }
  private restoreArtifacts(a: Attempt) {
    if (a.artifacts || !a.turnId || a.status === 'running') return;
    const copy = { ...a };
    captureReceipt(copy, this.store.turnEvents(a.sessionId, a.turnId));
    a.artifacts = copy.artifacts;
  }
  list(): TeamSummary[] {
    const rows = this.store.db
      .prepare(
        `
      SELECT id, json_extract(data,'$.goal') AS goal, json_extract(data,'$.status') AS status,
        json_extract(data,'$.revision') AS revision,json_extract(data,'$.parentSessionId') AS parentSessionId,updatedAt,json_array_length(data,'$.tasks') AS total,
        (SELECT COUNT(*) FROM json_each(team_runs.data,'$.tasks') t WHERE json_extract(t.value,'$.status')='completed') AS done
      FROM team_runs ORDER BY updatedAt DESC,rowid DESC`,
      )
      .all();
    return rows as unknown as TeamSummary[];
  }
  private save(run: TeamRun) {
    run.revision++;
    run.updatedAt = Date.now();
    this.store.atomic(() => {
      if (run.parentSessionId && ['completed','failed','cancelled'].includes(run.status) && !this.hasLive(run.id)) {
        const receipt = signature([run.status, run.planning.at(-1)?.sessionId,
          ...run.tasks.map(t => [t.status, t.attempts.at(-1)?.sessionId])]);
        if (receipt !== run.parentReceipt) {
          const delivered = run.tasks.filter(t => t.status === 'completed');
          const consumed = new Set(delivered.flatMap(t => t.dependsOn));
          const results = delivered.filter(t => !consumed.has(t.id)).map(t => {
            const a = t.attempts.at(-1)!;
            return { title: t.title || run.workers.find(w => w.id === t.workerId)?.name || t.instruction.slice(0, 80), text: a.result };
          });
          const budget = Math.floor(20000 / Math.max(results.length, 1));
          const text = results.filter(r => r.text).map(r => '### ' + r.title + '\n\n' + (r.text.length > budget ? r.text.slice(0,budget) + '\n…' : r.text)).join('\n\n');
          const state = run.status === 'failed' ? '并行工作需要处理。' : run.status === 'cancelled' ? '并行工作已停止。' : '并行工作已完成。';
          this.store.event(run.parentSessionId, run.id, 'assistant.message', { text: [state, text].filter(Boolean).join('\n\n'), teamRunId: run.id });
          run.parentReceipt = receipt;
        }
      }
      this.store.db.prepare('UPDATE team_runs SET data=?,updatedAt=? WHERE id=?').run(JSON.stringify(run), run.updatedAt, run.id);
    });
    this.notified.add(run.id);
    this.wake();
  }
  private wake() {
    if (this.closing || this.tick) return;
    this.tick = setImmediate(() => {
      this.tick = null;
      const changed = [...this.notified];
      this.notified.clear();
      for (const id of changed) this.notify(id);
      this.schedule();
    });
  }

  private delegation(session: Context['session'], turnId: string, signal: AbortSignal): Context['delegateTasks'] {
    const job = this.jobs.get(session.id);
    if (job) {
      if (job.taskId || !this.get(job.runId).automatic) return;
      return async input => {
        const run = this.get(job.runId);
        if (run.dispatched) return { runId:run.id, dispatched:run.tasks.length };
        if (job.stopped || this.closing || run.status !== 'planning' || !run.planner) fail(409,'team_state','派工已经结束。');
        const model = this.engine.connections.chooseModel(run.planner.connectionId, true) || run.planner.model;
        const plan = automaticProposal(JSON.stringify(input), model, run.planner.connectionId, run.workers.filter(w => w.employeeId));
        Object.assign(run, plan, { dispatched:true, status:'running' });
        this.useIndependentWorktrees(run);
        this.save(run);
        return { runId:run.id, dispatched:run.tasks.length };
      };
    }
    if (session.teamId || session.mode === 'plan' || !session.model) return;
    return async input => {
      if (this.closing) fail(409,'team_state','当前正在关闭工作区。');
      const message = this.store.db.prepare('SELECT text FROM requests WHERE sessionId=? AND turnId=?').get(session.id,turnId);
      if (typeof message?.text !== 'string') fail(409,'parent_context','找不到发起本次派工的消息。');
      const model = this.engine.connections.chooseModel(session.connectionId, true) || session.model!;
      const plan = automaticProposal(JSON.stringify(input), model, session.connectionId, this.engine.market.employees()
        .filter(e => e.skillId).map(e => ({ id:e.id,employeeId:e.id,name:e.name,skillId:e.skillId,model,connectionId:session.connectionId })));
      const run = await this.create({ id:turnId,goal:message.text,planner:null,workers:plan.workers,
        tasks:plan.tasks.map(({status,attempts,...task}) => task),workspacePath:session.workspacePath,mode:session.mode },
        async () => { throw new Error('缺少父会话工作目录授权。'); }, session, signal);
      return { runId:run.id, dispatched:run.tasks.length };
    };
  }

  async create(raw: unknown, grant: (p: string) => Promise<string>, caller?: Context['session'], signal?: AbortSignal) {
    const intent = raw && typeof raw === 'object' && 'automatic' in raw ? automaticTeam.parse(raw) : createTeam.parse(raw);
    const fingerprint = signature(intent);
    const existing = () => {
      const prior = this.store.db.prepare('SELECT fingerprint FROM team_runs WHERE id=?').get(intent.id);
      if (!prior) return null;
      if (prior.fingerprint !== fingerprint) fail(409, 'team_conflict', '该请求已用于不同的任务。');
      return this.get(intent.id);
    };
    const prior = existing();
    if (prior) return prior;
    const automatic = 'automatic' in intent;
    const planner = automatic ? intent.selection || this.engine.connections.defaultSelection() : intent.planner;
    if (automatic && !planner) fail(409, 'select_model', '请选择一个已连接的模型。');
    const employees = this.engine.market.employees();
    const workerModel = automatic && planner ? this.engine.connections.chooseModel(planner.connectionId, true) || planner.model : null;
    const hired: Worker[] = automatic && planner ? employees.filter(e => e.skillId).map(e => ({
      id: e.id, employeeId: e.id, name: e.name, skillId: e.skillId, connectionId: planner.connectionId,
      model: workerModel!,
    })) : [];
    const parent = caller ?? (automatic && intent.parentSessionId ? this.store.session(intent.parentSessionId) : null);
    if (parent && (parent.connectionId === 'external' || parent.workspacePath !== intent.workspacePath || parent.mode !== intent.mode))
      fail(409, 'parent_context', '父会话的工作目录或权限已改变，请重新打开会话。');
    const data = automatic
      ? { id: intent.id, goal: intent.goal, automatic: true, planner, workers: hired, workspacePath: intent.workspacePath, mode: intent.mode, tasks: undefined }
      : intent;
    if (new Set(data.workers.map((w) => w.id)).size !== data.workers.length)
      fail(400, 'worker_duplicate', '执行席位编号重复。');
    if (data.planner) this.engine.connections.selection(data.planner.connectionId, data.planner.model);
    for (const w of data.workers) {
      this.engine.connections.selection(w.connectionId, w.model);
      if (w.employeeId && !employees.some(e => e.id === w.employeeId && e.skillId && e.skillId === w.skillId))
        fail(409, 'employee_missing', '所选员工或其技能已不可用。');
      if (w.skillId && !this.engine.market.available().some((s) => s.id === w.skillId))
        fail(400, 'invalid_skill', '所选技能已停用或不存在。');
    }
    const assignments = data.tasks ?? (!data.planner && data.workers.length === 1 ? [
      { id: 'work', workerId: data.workers[0]!.id, instruction: data.goal, dependsOn: [] },
    ] : undefined);
    if (!!data.planner === !!assignments)
      fail(400, 'assignment_mode', '请选择由规划模型分工或直接提交任务表。');
    const tasks = assignments ? validatePlan(assignments, data.workers) : [];
    const workspacePath = parent ? parent.workspacePath : data.workspacePath ? await grant(data.workspacePath) : null;
    if (data.mode === 'isolated' && !workspacePath)
      fail(409, 'git_required', '隔离模式需要选择 Git 工作区。');
    const nativeWriter = automatic && planner ? this.nativeWrites(planner) : !!caller && data.workers.some(w => this.nativeWrites(w));
    const worktreeEligible = !!(nativeWriter && workspacePath && data.mode === 'ask' && await canIsolate(workspacePath));
    return this.store.atomic(() => {
      signal?.throwIfAborted();
      const concurrent = existing();
      if (concurrent) return concurrent;
      const rootModel = data.planner ?? data.workers[0]!;
      const parentSession = parent ?? this.store.create({
        id: randomUUID(), title: data.goal.slice(0, 90), status: 'idle', updatedAt: Date.now(), connectionId: rootModel.connectionId, model: rootModel.model,
        mode: data.mode === 'isolated' ? 'plan' : data.mode, workspacePath, executionPath: workspacePath, baseline: null, applied: null, skillId: null,
      });
      if (!parent) this.store.event(parentSession.id, null, 'session.created', { workspacePath });
      if (parent && !this.store.db.prepare("SELECT 1 FROM events WHERE sessionId=? AND kind='user.message' LIMIT 1").get(parent.id))
        this.store.db.prepare('UPDATE sessions SET title=? WHERE id=?').run(data.goal.slice(0,90), parent.id);
      if (!caller) this.store.event(parentSession.id, data.id, 'user.message', { text: data.goal, teamRunId: data.id });
      const run: TeamRun = {
        ...data,
        parentSessionId: parentSession.id,
        ...(caller ? { dispatched:true } : {}),
        ...(worktreeEligible ? {worktreeEligible:true} : {}),
        workspacePath,
        tasks,
        planning: [],
        revision: 0,
        updatedAt: Date.now(),
        status: data.planner ? 'planning' : 'running',
      };
      this.useIndependentWorktrees(run);
      this.store.db
        .prepare('INSERT INTO team_runs VALUES(?,?,?,?)')
        .run(run.id, fingerprint, '{}', run.updatedAt);
      this.save(run);
      return run;
    });
  }

  act(id: string, input: unknown) {
    const cmd = teamAction.parse(input);
    const fingerprint = signature(cmd);
    const stop: Job[] = [];
    const result = this.store.atomic(() => {
      const run = this.get(id);
      const prior = this.store.db
        .prepare('SELECT fingerprint FROM team_commands WHERE runId=? AND requestId=?')
        .get(id, cmd.requestId);
      if (prior) {
        if (prior.fingerprint !== fingerprint) fail(409, 'team_conflict', '该操作已用于不同的请求。');
        return run;
      }
      if (cmd.action === 'stop') {
        if (cmd.taskId) {
          const t = this.task(run, cmd.taskId);
          if (t.status === 'queued') t.status = 'cancelled';
          else if (t.status !== 'running') fail(409, 'task_state', '此项工作已经结束。');
        } else {
          if (!['planning', 'running', 'paused'].includes(run.status))
            fail(409, 'team_state', '当前没有执行中的任务。');
          run.status = 'cancelled';
          for (const t of run.tasks) if (t.status === 'queued') t.status = 'cancelled';
        }
        stop.push(
          ...[...this.jobs.values()].filter(
            (j) => j.runId === id && (!cmd.taskId || j.taskId === cmd.taskId),
          ),
        );
      } else if (cmd.action === 'start') {
        if (
          attemptedTasks(run) ||
          !['review', 'failed', 'paused', 'cancelled'].includes(run.status) ||
          run.revision !== cmd.revision ||
          this.hasLive(run.id)
        )
          fail(409, 'stale_plan', '任务表已变更，请重新查看后派工。');
        run.tasks = validatePlan(cmd.tasks, run.workers);
        run.status = 'running';
      } else if (cmd.action === 'retry') {
        const t = this.task(run, cmd.taskId);
        if (!['failed', 'interrupted', 'cancelled'].includes(t.status) || this.hasLive(run.id, t.id))
          fail(409, 'task_state', '只能重新派发已失败、中断或停止的工作。');
        if (cmd.workerId) {
          if (!run.workers.some((w) => w.id === cmd.workerId))
            fail(400, 'worker_id', '请选择已有的执行席位。');
          t.workerId = cmd.workerId;
        }
        t.status = 'queued';
        run.status = 'running';
      } else if (cmd.action === 'direct') {
        if (!run.automatic || !run.planner || run.status!=='failed' || run.tasks.length || this.hasLive(run.id))
          fail(409,'team_state','当前工作已经有执行分支。');
        const {connectionId,model}=run.planner;
        run.workers=[{id:'direct',name:'',skillId:null,connectionId,model:this.engine.connections.chooseModel(connectionId,true) || model}];
        run.tasks=validatePlan([{id:'work',workerId:'direct',instruction:run.goal,dependsOn:[]}],run.workers);
        run.status='running';
      } else if (cmd.action === 'replan') {
        if (
          !run.planner ||
          attemptedTasks(run) ||
          !['review', 'failed', 'paused', 'cancelled'].includes(run.status) ||
          this.hasLive(run.id)
        )
          fail(409, 'team_state', '当前不能重新规划。');
        run.tasks = [];
        run.status = 'planning';
      } else if (cmd.action === 'resume') {
        if (run.status !== 'paused' || !run.tasks.length)
          fail(409, 'team_state', '没有可继续调度的工作。');
        run.status = 'running';
      }
      this.store.db
        .prepare('INSERT INTO team_commands VALUES(?,?,?)')
        .run(id, cmd.requestId, fingerprint);
      this.save(run);
      return run;
    });
    for (const j of stop) {
      j.stopped = true;
      this.engine.cancel(j.sessionId);
    }
    return result;
  }
  private task(run: TeamRun, id: string) {
    const t = run.tasks.find((t) => t.id === id);
    if (!t) fail(404, 'task_missing', '找不到这项工作。');
    return t;
  }
  private hasLive(runId: string, taskId?: string) {
    return [...this.jobs.values()].some(
      (j) => j.runId === runId && (taskId === undefined || j.taskId === taskId),
    );
  }
  private schedule() {
    const rows = this.store.db
      .prepare(
        "SELECT data FROM team_runs WHERE json_extract(data,'$.status') IN ('running','planning') ORDER BY updatedAt,rowid",
      )
      .all();
    for (const row of rows) {
      const run: TeamRun = JSON.parse(String(row.data));
      if (run.status === 'planning') {
        if (run.planner && !this.hasLive(run.id)) this.launch(run, null, run.planner);
        continue;
      }
      const occupied = new Set(run.tasks.filter((t) => t.status === 'running').map((t) => t.workerId));
      const shared = this.sharedPath(run);
      let waitingForWorkspace = false;
      for (const t of run.tasks) {
        if (occupied.size >= 4 && (run.automatic || run.dispatched)) break;
        if (t.status !== 'queued' || occupied.has(t.workerId)) continue;
        if (!t.dependsOn.every((id) => this.task(run, id).status === 'completed')) continue;
        const worker = run.workers.find((w) => w.id === t.workerId)!;
        const nativeWrites = t.access !== 'read' && this.nativeWrites(worker);
        if (
          shared &&
          [...this.jobs.values()].some((j) => j.sharedPath && (nativeWrites || j.nativeWrites) && pathsOverlap(j.sharedPath, shared))
        ) {
          waitingForWorkspace = true;
          continue;
        }
        this.launch(run, t, worker);
        occupied.add(t.workerId);
      }
      if (!this.hasLive(run.id) && !waitingForWorkspace) {
        run.status = run.tasks.every((t) => t.status === 'completed') ? 'completed' : 'failed';
        this.save(run);
      }
    }
  }
  private useIndependentWorktrees(run: TeamRun) {
    run.isolatedWrites = !!run.worktreeEligible && run.tasks.length > 1 &&
      run.tasks.every(task => !task.dependsOn.length) && run.tasks.some(task => task.access !== 'read');
  }
  private sharedPath(run: TeamRun) {
    return run.mode === 'ask' && !run.isolatedWrites ? run.workspacePath : null;
  }
  private nativeWrites(model: TeamModel) {
    const kind = this.engine.connections.get(model.connectionId).kind;
    const native = (value: string) => ['claude','antigravity','opencode'].includes(value);
    return kind === 'routing-group' ? !!this.engine.connections.group(model.connectionId)?.connectionIds
      .some(id => native(this.engine.connections.get(id).kind)) : native(kind);
  }
  private launch(run: TeamRun, task: TeamTask | null, model: TeamModel) {
    const sessionId = randomUUID();
    const a: Attempt = {
      connectionId: model.connectionId,
      model: model.model,
      sessionId,
      turnId: null,
      startedAt: Date.now(),
      endedAt: null,
      status: 'running',
      error: null,
      result: '',
      usage: null,
    };
    if (task) {
      task.status = 'running';
      task.attempts.push(a);
    } else run.planning.push(a);
    const job: Job = {
      runId: run.id,
      taskId: task?.id ?? null,
      sessionId,
      sharedPath: task ? this.sharedPath(run) : null,
      nativeWrites: !!task && task.access !== 'read' && this.nativeWrites(model),
      stopped: false,
    };
    this.jobs.set(sessionId, job);
    this.save(run);
    const pending = this.send(job, run, task, model).catch((e) => {
      this.finish(job, this.closing ? 'interrupted' : job.stopped ? 'cancelled' : 'failed', reason(e));
    });
    this.launching.add(pending);
    void pending.finally(() => this.launching.delete(pending));
  }
  private async send(job: Job, run: TeamRun, task: TeamTask | null, model: TeamModel) {
    if (run.workspacePath && path.relative(run.workspacePath, await realpath(run.workspacePath)) !== '')
      throw new Error('工作目录指向已发生变化。');
    const worker = task ? run.workers.find((w) => w.id === task.workerId) : null;
    const session = await openWorkSession(
      this.store,
      {
        connectionId: model.connectionId,
        model: model.model,
        workspacePath: run.workspacePath,
        mode: task && task.access !== 'read' ? (run.isolatedWrites ? 'isolated' : run.mode) : 'plan',
        skillId: worker?.skillId ?? null,
      },
      job.sessionId,
    );
    if (job.stopped || this.closing) throw new Error('已停止派工。');
    const files: HandoffFile[] = [];
    if (task) {
      for (const id of task.dependsOn) {
        const upstream = this.task(run, id).attempts.at(-1)!;
        this.restoreArtifacts(upstream);
        const versions = new Map((upstream.artifacts ?? []).map((file) => [file.path, file]));
        for (const artifact of versions.values())
          files.push({ taskId: id, sessionId: upstream.sessionId, ...artifact });
      }
    }
    const preview = files.map(({ taskId, seq, path, bytes }) => ({ taskId, seq, path, bytes, preview: undefined as string | undefined }));
    if (files.length) {
      this.store.event(session.id, null, 'team.inputs', { files });
      const kind = this.engine.connections.get(model.connectionId).kind;
      if (kind === 'claude' || kind === 'antigravity' || kind === 'opencode') {
        const sample = files.slice(0, 12), limit = Math.floor(6000 / sample.length);
        for (const [i, file] of sample.entries()) {
          try {
            const page = await readHandoff(this.store, file, 0, limit);
            preview[i]!.preview = page.text + (page.nextOffset === null ? '' : '\n[节选]');
          } catch (e) { preview[i]!.preview = reason(e); }
        }
      }
    }
    if (job.stopped || this.closing) throw new Error('已停止派工。');
    let prompt = task ? workerPrompt(run, task, preview) : plannerPrompt(run, this.engine.market.available(), run.workers);
    if (!task && run.parentSessionId) {
      const start = this.store.db.prepare("SELECT seq FROM events WHERE sessionId=? AND turnId=? AND kind='user.message' LIMIT 1").get(run.parentSessionId, run.id);
      const context = this.store.modelContext(run.parentSessionId, Number(start?.seq ?? 0))
        .filter(e => e.kind === 'user.message' || e.kind === 'assistant.message');
      const excerpt = context.map(e => (e.kind === 'user.message' ? 'User: ' : 'Assistant: ') + String(e.data.text)).join('\n').slice(-10000);
      if (excerpt) prompt += '\n\n父会话此前的对话记录\n' + excerpt;
    }
    const { turnId } = await this.engine.send(session.id, prompt, session.id);
    const current = this.get(run.id);
    attemptFor(current, job.taskId)!.turnId = turnId;
    this.store.atomic(() => {
      this.store.db
        .prepare('UPDATE sessions SET title=? WHERE id=?')
        .run((task?.instruction ?? run.goal).slice(0, 90), session.id);
      this.store.event(session.id, turnId, 'team.assigned', {
        runId: run.id,
        taskId: job.taskId,
        workerId: worker?.id ?? null,
      });
      if (task) {
        const parents = task.dependsOn.map((id) => this.task(run, id).attempts.at(-1)!.sessionId);
        if (run.parentSessionId) this.store.event(session.id, turnId, 'team.link', { from: run.parentSessionId, kind: 'assign' });
        if (!parents.length && !run.parentSessionId && run.planning.at(-1)?.status === 'completed')
          parents.push(run.planning.at(-1)!.sessionId);
        for (const from of parents)
          this.store.event(session.id, turnId, 'team.link', {
            from,
            kind: task.dependsOn.length ? 'handoff' : 'assign',
          });
      }
      this.save(current);
    });
    await this.engine.settled(session.id);
    const events = this.turnEvents(session.id, turnId);
    const last = events.filter((e) => e.kind === 'status').at(-1)?.data;
    const status = last?.status as JobStatus;
    this.finish(
      job,
      terminal.has(status) ? status : 'interrupted',
      last?.message ? String(last.message) : null,
      events,
    );
  }
  private turnEvents(sessionId: string, turnId: string) {
    return this.store.turnEvents(sessionId, turnId);
  }
  private finish(job: Job, status: JobStatus, error: string | null, events: Event[] = []) {
    this.jobs.delete(job.sessionId);
    const run = this.get(job.runId);
    this.record(run, job.taskId, status, error, events);
    this.save(run);
  }
  private record(
    run: TeamRun,
    taskId: string | null,
    status: JobStatus,
    error: string | null,
    events: Event[],
  ) {
    const a = attemptFor(run, taskId)!;
    a.turnId ??= events.at(-1)?.turnId ?? null;
    a.endedAt = events.at(-1)?.at ?? Date.now();
    a.status = status;
    a.error = error;
    captureReceipt(a, events);
    if (taskId !== null) {
      if (status === 'completed' && !a.result && run.tasks.some((t) => t.dependsOn.includes(taskId))) {
        a.status = 'failed';
        a.error = '本次执行没有返回可交接的文本或文件记录。';
      }
      this.task(run, taskId).status = a.status;
    } else if (run.status !== 'cancelled' && !run.dispatched) {
      if (status === 'completed') {
        try {
          if (run.automatic && run.planner) {
            const { connectionId, model } = run.planner;
            const selection = this.engine.connections.chooseModel(connectionId, true) || model;
            const plan = automaticProposal(a.result, selection, connectionId, run.workers.filter(w => w.employeeId));
            run.tasks = plan.tasks;
            run.workers = plan.workers;
            this.useIndependentWorktrees(run);
            run.status = 'running';
          } else {
            run.tasks = readProposal(a.result, run.workers);
            run.status = 'review';
          }
        } catch (e) {
          a.status = 'failed';
          a.error = reason(e);
          run.status = 'failed';
        }
      } else run.status = status === 'interrupted' ? 'paused' : 'failed';
    }
  }
  private onEvent = (event: Event) => {
    if (['status','approval.request','approval.resolved','tool.start','tool.result'].includes(event.kind) && this.jobs.has(event.sessionId))
      this.notify(this.jobs.get(event.sessionId)!.runId);
  };
  private recover() {
    // Restore receipts from the original request. Starting another model call always requires a user action.
    const rows = this.store.db
      .prepare(
        "SELECT data FROM team_runs WHERE json_extract(data,'$.status') IN ('running','planning','cancelled','paused')",
      )
      .all();
    for (const row of rows) {
      const run: TeamRun = JSON.parse(String(row.data));
      let changed = false;
      for (const id of [null, ...run.tasks.map((t) => t.id)]) {
        const a = attemptFor(run, id);
        if (a?.status !== 'running') continue;
        const turnId =
          a.turnId ||
          this.store.db
            .prepare('SELECT turnId FROM requests WHERE sessionId=? AND requestId=?')
            .get(a.sessionId, a.sessionId)?.turnId;
        const events = turnId ? this.turnEvents(a.sessionId, String(turnId)) : [];
        const last = events.filter((e) => e.kind === 'status').at(-1)?.data;
        const status = last?.status as JobStatus;
        this.record(
          run,
          id,
          terminal.has(status) ? status : 'interrupted',
          last?.message ? String(last.message) : terminal.has(status) ? null : '上次派工中断。',
          events,
        );
        changed = true;
      }
      if (run.status === 'running' || run.status === 'planning') {
        run.status =
          run.tasks.length && run.tasks.every((t) => t.status === 'completed') ? 'completed' : 'paused';
        changed = true;
      }
      if (changed) this.save(run);
    }
  }
  prepareClose() {
    this.engine.delegation=undefined;
    this.closing = true;
    if (this.tick) clearImmediate(this.tick);
    this.store.listeners.delete(this.onEvent);
  }
  async drain() {
    await Promise.allSettled([...this.launching]);
  }
}

function attemptedTasks(run: TeamRun) {
  return run.tasks.some((t) => t.attempts.length > 0);
}
