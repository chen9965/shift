import { createHash, randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import type { TeamModel, TeamRun, TeamSummary, TeamTask, Attempt, JobStatus } from '../shared/team.js';
import { fail, reason, type Event } from './protocol.js';
import type { Engine } from './engine.js';
import { openWorkSession } from './work-session.js';
import {
  captureReceipt,
  createTeam,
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
  }

  get(id: string): TeamRun {
    const row = this.store.db.prepare('SELECT data FROM team_runs WHERE id=?').get(id);
    if (!row) fail(404, 'team_missing', '找不到并行任务。');
    return JSON.parse(String(row.data));
  }
  list(): TeamSummary[] {
    const rows = this.store.db
      .prepare(
        `
      SELECT id, json_extract(data,'$.goal') AS goal, json_extract(data,'$.status') AS status,
        json_extract(data,'$.revision') AS revision,updatedAt,json_array_length(data,'$.tasks') AS total,
        (SELECT COUNT(*) FROM json_each(team_runs.data,'$.tasks') t WHERE json_extract(t.value,'$.status')='completed') AS done
      FROM team_runs ORDER BY updatedAt DESC,rowid DESC`,
      )
      .all();
    return rows as unknown as TeamSummary[];
  }
  private save(run: TeamRun) {
    run.revision++;
    run.updatedAt = Date.now();
    this.store.db
      .prepare('UPDATE team_runs SET data=?,updatedAt=? WHERE id=?')
      .run(JSON.stringify(run), run.updatedAt, run.id);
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

  async create(raw: unknown, grant: (p: string) => Promise<string>) {
    const data = createTeam.parse(raw);
    const fingerprint = signature(data);
    const existing = () => {
      const prior = this.store.db.prepare('SELECT fingerprint FROM team_runs WHERE id=?').get(data.id);
      if (!prior) return null;
      if (prior.fingerprint !== fingerprint) fail(409, 'team_conflict', '该请求已用于不同的任务。');
      return this.get(data.id);
    };
    const prior = existing();
    if (prior) return prior;
    if (new Set(data.workers.map((w) => w.id)).size !== data.workers.length)
      fail(400, 'worker_duplicate', '执行席位编号重复。');
    if (data.planner) this.engine.connections.get(data.planner.connectionId);
    for (const w of data.workers) {
      this.engine.connections.get(w.connectionId);
      if (w.skillId && !this.engine.market.available().some((s) => s.id === w.skillId))
        fail(400, 'invalid_skill', '所选技能已停用或不存在。');
    }
    if (!!data.planner === !!data.tasks)
      fail(400, 'assignment_mode', '请选择由规划模型分工或直接提交任务表。');
    const tasks = data.tasks ? validatePlan(data.tasks, data.workers) : [];
    const workspacePath = data.workspacePath ? await grant(data.workspacePath) : null;
    if (data.mode === 'isolated' && !workspacePath)
      fail(409, 'git_required', '隔离模式需要选择 Git 工作区。');
    return this.store.atomic(() => {
      const concurrent = existing();
      if (concurrent) return concurrent;
      const run: TeamRun = {
        ...data,
        workspacePath,
        tasks,
        planning: [],
        revision: 0,
        updatedAt: Date.now(),
        status: data.planner ? 'planning' : 'running',
      };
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
        if (t.status !== 'queued' || occupied.has(t.workerId)) continue;
        if (!t.dependsOn.every((id) => this.task(run, id).status === 'completed')) continue;
        if (
          shared &&
          [...this.jobs.values()].some((j) => j.sharedPath && pathsOverlap(j.sharedPath, shared))
        ) {
          waitingForWorkspace = true;
          break;
        }
        this.launch(run, t, run.workers.find((w) => w.id === t.workerId)!);
        occupied.add(t.workerId);
      }
      if (!this.hasLive(run.id) && !waitingForWorkspace) {
        run.status = run.tasks.every((t) => t.status === 'completed') ? 'completed' : 'failed';
        this.save(run);
      }
    }
  }
  private sharedPath(run: TeamRun) {
    return run.mode === 'ask' ? run.workspacePath : null;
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
        mode: task ? run.mode : 'plan',
        skillId: worker?.skillId ?? null,
      },
      job.sessionId,
    );
    if (job.stopped || this.closing) throw new Error('已停止派工。');
    const prompt = task ? workerPrompt(run, task) : plannerPrompt(run, this.engine.market.available());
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
        if (!parents.length && run.planning.at(-1)?.status === 'completed')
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
    return this.store.events(sessionId).filter((e) => e.turnId === turnId);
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
    } else if (run.status !== 'cancelled') {
      if (status === 'completed') {
        try {
          run.tasks = readProposal(a.result, run.workers);
          run.status = 'review';
        } catch (e) {
          a.status = 'failed';
          a.error = reason(e);
          run.status = 'failed';
        }
      } else run.status = status === 'interrupted' ? 'paused' : 'failed';
    }
  }
  private onEvent = (event: Event) => {
    if (event.kind === 'status' && this.jobs.has(event.sessionId))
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
function pathsOverlap(a: string, b: string) {
  const within = (parent: string, child: string) => {
    const rel = path.relative(parent, child);
    return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
  };
  return within(a, b) || within(b, a);
}
