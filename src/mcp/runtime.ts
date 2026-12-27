import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdir, realpath, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { inspectDelivery, patchApplication } from '../server/delivery.js';
import { Store } from '../server/store.js';
import { Connections } from '../server/connections.js';
import { apiRoot } from '../server/provider-endpoints.js';
import { viewState } from '../server/view-state.js';
import { SkillMarket } from '../server/market.js';
import { Engine } from '../server/engine.js';
import { plannerAnswer, Teams } from '../server/teams.js';
import { diff } from '../server/git.js';
import { isArena, reviewDiff } from '../server/team-arena.js';
import type { ApprovalPolicy, Connection, SecretStorage } from '../server/protocol.js';
import type { TeamPreset, TeamRun } from '../shared/team.js';
import { parseVerdictFromRun, type VerdictData } from '../shared/verdict.js';

export interface HeadlessShiftOptions {
  dataDir: string;
  secrets?: SecretStorage;
  env?: NodeJS.ProcessEnv;
}

export interface RunParallelOptions {
  goal: string;
  workspacePath?: string | null;
  preset?: TeamPreset | 'default';
  connectionId?: string;
  model?: string;
  workerConnectionId?: string;
  workerModel?: string;
  taskSkillId?: string;
  readOnly?: boolean;
  approvalPolicy?: ApprovalPolicy;
  wait?: boolean;
  timeoutMs?: number;
  onCreated?: (runId: string) => void;
  stopOnApproval?: boolean;
}

export interface RunDiffArtifact {
  taskId: string;
  title: string;
  sessionId: string;
  files: { path: string; status: string; from?: string }[];
  patch: string;
  truncated: boolean;
  withheld?: boolean;
  selected?: boolean;
  applied?: boolean | null;
  error?: string;
}

export interface RunStatusPayload {
  runId: string;
  preset: TeamPreset | 'default';
  status: TeamRun['status'];
  goal: string;
  workspacePath: string | null;
  isolatedWrites: boolean;
  progress: { done: number; total: number };
  approvalRequired?: {
    pending: { task: number | 'planner'; operation: string; risk: string }[];
    dataDir: string;
    nextStep: string;
  };
  tasks: {
    id: string;
    title: string;
    worker: string;
    status: string;
    model: string;
    summary: string;
    error: string | null;
    checkpoint?: TeamRun['tasks'][number]['attempts'][number]['checkpoint'];
  }[];
  finalSummary: string;
  arenaReview: TeamRun['arenaReview'] | null;
  adaptiveRepair?: TeamRun['adaptiveRepair'];
  reviewValidity: 'current' | 'changed' | 'unavailable' | 'not-applicable';
  application: 'applied' | 'unapplied' | 'unknown' | 'not-applicable';
  verdict: VerdictData | null;
  diffs: RunDiffArtifact[];
  execution: TeamRun['execution'] | null;
}

interface EnvPreset {
  envName: string;
  label: string;
  kind: 'openai-compatible' | 'openai-responses' | 'anthropic-messages' | 'google-generative';
  baseUrl: string;
  model: string;
}

const ENV_PROVIDER_PRESETS: EnvPreset[] = [
  {
    envName: 'DEEPSEEK_API_KEY',
    label: 'DeepSeek (env)',
    kind: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
  },
  {
    envName: 'OPENROUTER_API_KEY',
    label: 'OpenRouter (env)',
    kind: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'deepseek/deepseek-chat',
  },
  {
    envName: 'OPENAI_API_KEY',
    label: 'OpenAI (env)',
    kind: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4.1-mini',
  },
  {
    envName: 'ANTHROPIC_API_KEY',
    label: 'Anthropic (env)',
    kind: 'anthropic-messages',
    baseUrl: 'https://api.anthropic.com',
    model: 'claude-sonnet-4-5',
  },
  {
    envName: 'GEMINI_API_KEY',
    label: 'Google Gemini (env)',
    kind: 'google-generative',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    model: 'gemini-2.5-flash',
  },
  {
    envName: 'AIMLAPI_API_KEY',
    label: 'AI/ML API (env)',
    kind: 'openai-compatible',
    baseUrl: 'https://api.aimlapi.com/v1',
    model: 'deepseek/deepseek-chat',
  },
];

export class HeadlessShift {
  readonly dataDir: string;
  readonly store: Store;
  readonly connections: Connections;
  readonly market: SkillMarket;
  readonly engine: Engine;
  readonly teams: Teams;
  private listeners = new Set<(runId: string) => void>();

  private constructor(
    dataDir: string,
    store: Store,
    connections: Connections,
    market: SkillMarket,
    engine: Engine,
    teams: Teams,
    private readonly lock: DatabaseSync,
  ) {
    this.dataDir = dataDir;
    this.store = store;
    this.connections = connections;
    this.market = market;
    this.engine = engine;
    this.teams = teams;
  }

  private static async openAccounts(options: HeadlessShiftOptions) {
    await mkdir(options.dataDir, { recursive: true });
    const dir = await realpath(options.dataDir);
    // Same lock as startShift. Acquiring it must precede Store.recover(), which
    // marks every active turn in the directory as interrupted.
    const lock = new DatabaseSync(path.join(dir, 'runtime-lock.sqlite'));
    try {
      lock.exec('BEGIN EXCLUSIVE; CREATE TABLE IF NOT EXISTS owner(pid INTEGER)');
    } catch {
      lock.close();
      throw new Error('Another Shift process is using this data directory. Close it before resuming.');
    }
    let store: Store | undefined;
    try {
      store = new Store(dir);
      const connections = new Connections(store, options.secrets, {
        baseUrl: options.env?.SHIFT_BASE_URL, protocol: options.env?.SHIFT_PROTOCOL,
      });
      HeadlessShift.seedEnvConnections(connections, options.env ?? process.env);
      return { dir, store, connections, lock };
    } catch (err) {
      try { store?.close(); } finally { lock.close(); }
      throw err;
    }
  }

  private static defaultAccount(store: Store, connections: Connections, all: Connection[], model?: string) {
    const requested = model?.trim();
    const saved = viewState(store, 'selection:new');
    if (!saved.revision) {
      // A configured endpoint without a model is still a possible destination.
      // Ignore idle native clients that have only been detected on PATH.
      const accounts = all.filter(c => c.available && (c.readiness.setup === 'configured' || c.model ||
        c.readiness.catalog === 'discovered' || c.readiness.lastSuccessAt !== null));
      if (accounts.length > 1) return null;
      if (accounts.length === 1 && requested)
        return { connectionId: accounts[0]!.id, model: requested };
    }
    const selected = connections.defaultSelection(all);
    return selected && requested ? { ...selected, model: requested } : selected;
  }

  // Listing accounts must not recover interrupted work or initialize the scheduler.
  static async inspectConnections(options: HeadlessShiftOptions) {
    const { store, connections, lock } = await HeadlessShift.openAccounts(options);
    try {
      const all = connections.list();
      return {
        recommended: HeadlessShift.defaultAccount(store, connections, all),
        connections: all.map(({ id, label, kind, available, model }) => ({ id, label, kind, available, model })),
      };
    } finally {
      try { store.close(); } finally { lock.close(); }
    }
  }

  static async open(options: HeadlessShiftOptions): Promise<HeadlessShift> {
    const { dir, store, connections, lock } = await HeadlessShift.openAccounts(options);
    try {
      store.recover();
      const market = new SkillMarket(store);
      const engine = new Engine(store, connections, market);
      let instance!: HeadlessShift;
      const teams = new Teams(engine, (runId) => {
        if (!instance) return;
        for (const fn of instance.listeners) fn(runId);
      });
      instance = new HeadlessShift(dir, store, connections, market, engine, teams, lock);
      return instance;
    } catch (err) {
      try { store?.close(); } finally { lock.close(); }
      throw err;
    }
  }

  private static seedEnvConnections(connections: Connections, env: NodeJS.ProcessEnv): void {
    const existing = connections.list();
    const hasEnvName = (name: string) =>
      existing.some((c) => {
        try {
          return connections.get(c.id).envName === name;
        } catch {
          return false;
        }
      });

    if (env.SHIFT_BASE_URL && (env.SHIFT_API_KEY || env.SHIFT_MODEL)) {
      const envName = env.SHIFT_API_KEY ? 'SHIFT_API_KEY' : null;
      const kind = (env.SHIFT_PROTOCOL || 'openai-compatible') as EnvPreset['kind'];
      const label = 'Shift Custom (env)';
      let baseUrl: string;
      try {
        baseUrl = apiRoot(env.SHIFT_BASE_URL, kind);
      } catch {
        throw new Error('Invalid SHIFT_BASE_URL. Use an HTTPS API root or a private local endpoint without credentials.');
      }
      // Retain old profiles for their original runs. Never retarget a saved ID.
      const matches = existing.filter(c => c.label === label && c.kind === kind)
        .map(c => connections.get(c.id))
        .filter(p => p.baseUrl === baseUrl && p.envName === envName && !p.secret);
      if (!matches.length) {
        connections.add({
          kind, label, baseUrl, ...(env.SHIFT_MODEL?.trim() ? {model: env.SHIFT_MODEL.trim()} : {}),
          ...(envName ? { envName } : {}),
        }, () => false);
      }
    }

    for (const preset of ENV_PROVIDER_PRESETS) {
      if (!env[preset.envName]?.trim() || hasEnvName(preset.envName)) continue;
      try {
        connections.add(
          {
            kind: preset.kind,
            label: preset.label,
            baseUrl: preset.baseUrl,
            model: preset.model,
            envName: preset.envName,
          },
          () => false,
        );
      } catch {
        /* ignore duplicate or invalid preset */
      }
    }
  }

  listConnections(): { connections: Connection[]; recommended: { connectionId: string; model: string } | null } {
    const connections = this.connections.list();
    const recommended = this.resolveSelection(undefined, undefined, false, connections);
    return { connections, recommended };
  }

  resolveSelection(
    connectionId?: string,
    model?: string,
    throwOnMissing = true,
    all = this.connections.list(),
  ): { connectionId: string; model: string } | null {
    if (connectionId) {
      const key = connectionId.toLowerCase();
      const exact = all.find(c => c.id === connectionId);
      const matches = exact ? [exact] : all.filter(c => c.label.toLowerCase() === key || c.kind.toLowerCase() === key);
      if (matches.length > 1) {
        if (throwOnMissing) throw new Error('Multiple connections match "' + connectionId + '". Get the exact ID from shift connections or shift_connections.');
        return null;
      }
      const match = matches[0];
      if (!match) {
        if (throwOnMissing) {
          throw new Error(`Connection not found: "${connectionId}". Run shift connections or call shift_connections to inspect available accounts.`);
        }
        return null;
      }
      if (!match.available) {
        if (throwOnMissing) throw new Error('Connection "' + match.label + '" is unavailable. Check the client or credential before starting.');
        return null;
      }
      const resolvedModel = model?.trim() || this.connections.chooseModel(match.id) || match.model || '';
      if (!resolvedModel) {
        if (throwOnMissing) throw new Error(`Connection "${match.label}" requires an explicit model ID.`);
        return null;
      }
      return { connectionId: match.id, model: resolvedModel };
    }

    const def = HeadlessShift.defaultAccount(this.store, this.connections, all, model);
    if (def) return def;

    // A model ID can be sold by multiple providers. Only a saved selection
    // or one usable account identifies a billing destination without an ID.
    const available = all.filter(c => c.available);
    const saved = viewState(this.store, 'selection:new');
    if (!saved.revision && available.length === 1 && model?.trim())
      return { connectionId: available[0]!.id, model: model.trim() };
    if (throwOnMissing) {
      const choose = 'Run shift connections or call shift_connections, then pass --connection or connectionId.';
      if (saved.revision)
        throw new Error('The saved connection is unavailable or was cleared. ' + choose);
      if (available.length > 1)
        throw new Error('Multiple connections are available. ' + choose);
      if (available.length === 1)
        throw new Error('The selected connection needs a model ID. Set model or pass --model.');
      throw new Error(
        'No available model connection detected. Set DEEPSEEK_API_KEY / OPENAI_API_KEY / OPENROUTER_API_KEY, configure a connection in Shift, or sign in to a local CLI (codex / claude / opencode / agy).',
      );
    }
    return null;
  }

  async runParallel(options: RunParallelOptions): Promise<RunStatusPayload> {
    const cleanGoal = options.goal.trim();
    if (!cleanGoal) throw new Error('goal is required.');

    const all = this.connections.list();
    const selection = this.resolveSelection(options.connectionId, options.model, true, all)!;
    const workerSelection = options.workerConnectionId || options.workerModel
      ? this.resolveSelection(options.workerConnectionId || selection.connectionId, options.workerModel, true, all)!
      : undefined;
    let workspacePath: string | null = null;
    if (options.workspacePath) {
      const actual = await realpath(path.resolve(options.workspacePath));
      if (!(await stat(actual)).isDirectory()) {
        throw new Error(`Workspace is not a directory: ${options.workspacePath}`);
      }
      workspacePath = actual;
    }

    const preset = options.preset && options.preset !== 'default' ? options.preset : undefined;
    const runId = randomUUID();
    const grant = async (p: string) => realpath(path.resolve(p));

    const created = await this.teams.create(
      {
        id: runId,
        goal: cleanGoal,
        automatic: true,
        ...(preset ? { preset } : {}),
        ...(options.readOnly ? { readOnly: true } : {}),
        approvalPolicy: options.approvalPolicy ?? 'auto-edit',
        selection,
        ...(workerSelection ? {workerSelection} : {}),
        ...(options.taskSkillId ? {taskSkillId:options.taskSkillId} : {}),
        mode: 'ask',
        workspacePath,
      },
      grant,
    );

    options.onCreated?.(created.id);
    if (options.wait === false) {
      return this.getRunStatus(created.id, false);
    }

    const timeoutMs = options.timeoutMs ?? 15 * 60 * 1000;
    await this.waitForTerminal(created.id, timeoutMs, options.stopOnApproval);
    return this.getRunStatus(created.id, true);
  }

  async resumeArena(runId: string): Promise<RunStatusPayload> {
    const saved = this.teams.get(runId);
    if (!isArena(saved)) throw new Error('Resume requires an Adaptive, Fast or Full Arena run.');
    if (saved.status !== 'paused') throw new Error('Only a paused Arena run can be resumed. Status: ' + saved.status);
    // Teams performs the consistency checks and requeues eligible work in place.
    // Do not resolve a new model, seed a new plan or pass any replacement policy.
    await this.teams.act(runId, { action: 'resume', requestId: randomUUID() });
    await this.waitForTerminal(runId, 0, true);
    return this.getRunStatus(runId, true);
  }

  private pendingApprovals(run: TeamRun) {
    const pending: NonNullable<RunStatusPayload['approvalRequired']>['pending'] = [];
    // Never forward permission prompts, command arguments or workspace rules.
    for (const [index, task] of run.tasks.entries()) {
      const attention = run.attention?.[task.id];
      if (!attention?.approval) continue;
      const approval = attention.pendingApproval;
      const name = approval?.name ?? '';
      const risk = approval?.risk ?? '';
      pending.push({
        task: index + 1,
        operation: ['write_file','run_command'].includes(name) ? name : 'other',
        risk: ['read','safe-dev','write','dangerous'].includes(risk) ? risk : 'unknown',
      });
    }
    // Planner sessions are separate from Teams.details().attention.
    const planner = run.planning.at(-1);
    if (planner?.status === 'running' && this.store.db.prepare(
      "SELECT 1 FROM sessions WHERE id=? AND status='awaiting_approval'"
    ).get(planner.sessionId)) pending.push({ task:'planner', operation:'other', risk:'unknown' });
    return pending;
  }

  private waitForTerminal(runId: string, timeoutMs: number, stopOnApproval = false): Promise<TeamRun> {
    const isTerminal = (status: TeamRun['status']) =>
      status === 'completed' || status === 'failed' || status === 'cancelled' || status === 'paused';

    return new Promise<TeamRun>((resolve, reject) => {
      let settled = false;
      let timer: NodeJS.Timeout | undefined;
      const cleanup = () => {
        this.listeners.delete(onNotify);
        clearTimeout(timer);
        clearInterval(poller);
      };
      const check = (timedOut = false) => {
        if (settled) return;
        try {
          const latest = this.teams.details(runId);
          const blocked = this.pendingApprovals(latest).length > 0;
          if (blocked && stopOnApproval) {
            throw new Error('Approval required. No action was approved. Open the run in Shift using the same data directory.');
          }
          if (timedOut || blocked || isTerminal(latest.status)) {
            settled = true;
            cleanup();
            resolve(latest);
          }
        } catch (err) {
          settled = true;
          cleanup();
          reject(err);
        }
      };
      const onNotify = (id: string) => {
        if (id === runId) check();
      };
      this.listeners.add(onNotify);
      const poller = setInterval(check, 250);
      if (timeoutMs > 0) {
        poller.unref?.();
        timer = setTimeout(() => check(true), timeoutMs);
        timer.unref?.();
      }
      // Treat an approval or lookup failure already present at registration like a notification.
      check();
    });
  }

  async getRunStatus(runId: string, includeDiff = true): Promise<RunStatusPayload> {
    const run = this.teams.details(runId);
    const workersById = new Map(run.workers.map((w) => [w.id, w]));
    const done = run.tasks.filter((t) => t.status === 'completed').length;

    const pending = this.pendingApprovals(run);
    if (pending.length) {
      // This is also the response to shift_run_status for asynchronous runs.
      // No free-form task text or diffs while a human decision is pending.
      return {
        runId:run.id, preset:run.preset ?? 'default', status:run.status,
        progress:{ done, total:run.tasks.length }, isolatedWrites:Boolean(run.isolatedWrites),
        goal:'', workspacePath:null, tasks:[], finalSummary:'', verdict:null, diffs:[], execution:null,
        arenaReview:null, reviewValidity:'not-applicable', application:'not-applicable',
        approvalRequired:{
          pending, dataDir:this.dataDir,
          nextStep:'No permission was granted. MCP cannot approve this request. Let other jobs finish, then stop this Shift MCP server. ' +
            'Open Shift Web with --data-dir set to the same directory. Find this run, resume or retry interrupted work and review any new prompt. ' +
            'Stopping the server interrupts active work and dismisses old prompts.',
        },
      };
    }

    const tasks = run.tasks.map((task) => {
      const worker = workersById.get(task.workerId);
      const latest = task.attempts.at(-1);
      const rawText = latest?.result?.trim() ?? '';
      return {
        id: task.id,
        title: task.title || task.id,
        worker: worker?.name || task.workerId,
        status: task.status,
        model: latest?.reportedModel || worker?.model || '',
        summary: rawText.length > 600 ? `${rawText.slice(0, 600)}…` : rawText,
        error: latest?.error ?? null,
        ...(latest?.checkpoint ? {checkpoint:latest.checkpoint} : {}),
      };
    });

    const finalTask =
      (run.finalArtifactTaskId ? run.tasks.find((t) => t.id === run.finalArtifactTaskId) : undefined) ??
      run.tasks.find((t) => t.status === 'completed' && !run.tasks.some((o) => o.dependsOn.includes(t.id))) ??
      run.tasks.at(-1);
    const arena = isArena(run);
    let arenaReview = run.arenaReview ?? null;
    const selected = arenaReview?.deliverySessionId;
    let {reviewValidity, application, selectedTree, revisedReview} = await inspectDelivery(this.store, run);
    if (revisedReview) arenaReview = revisedReview;
    const diffs: RunDiffArtifact[] = [];
    if (includeDiff && run.workspacePath) {
      const writeTasks = run.tasks.filter(t => t.access !== 'read' && t.attempts.at(-1)?.sessionId);
      const priority = (task: TeamRun['tasks'][number]) =>
        selected && task.attempts.at(-1)?.sessionId === selected ? 2 : Number(task.id === run.finalArtifactTaskId);
      const ordered = writeTasks.sort((a, b) => priority(b) - priority(a));
      const tmpDir = path.join(os.tmpdir(), 'shift-mcp-diff');
      await mkdir(tmpDir, { recursive: true });
      for (const task of arena ? ordered : ordered.slice(0, 4)) {
        const sid = task.attempts.at(-1)!.sessionId;
        const base = { taskId: task.id, title: task.title || task.id, sessionId: sid };
        try {
          const session = this.store.session(sid);
          if (arena && (session.teamId !== run.id || session.mode !== 'isolated' || !session.executionPath ||
              path.relative(session.executionPath, await realpath(session.executionPath)))) {
            throw new Error('Independent worktree unavailable.');
          }
          const d = await diff(session, tmpDir);
          if (arena && !d.isGit) throw new Error('Candidate worktree unavailable.');
          if (selected === sid && selectedTree && selectedTree !== d.baseline) {
            reviewValidity = 'changed';
            application = 'unknown';
          }
          if (arena || (d.isGit && d.files.length > 0)) {
            const state = !arena ? 'not-applicable' : sid===selected
              ? application : (await patchApplication(this.store,session,d.baseline)).application;
            // The MCP client receives both Markdown and structured JSON. Filter
            // before building either output, including for unselected candidates.
            const withheld = reviewDiff(d.patch, d.files).withheld;
            const preview = withheld
              ? { files: [], patch: '', truncated: true, withheld: true }
              : { files: d.files, patch: d.patch, truncated: d.truncated };
            diffs.push({ ...base, ...preview,
              ...(arena ? { selected: sid === selected, applied: state==='unknown' ? null : state==='applied' } : {}) });
          }
        } catch {
          if (selected === sid) {
            reviewValidity = 'unavailable';
            application = 'unknown';
          }
          if (arena) diffs.push({ ...base, selected: sid === selected, applied: null, files: [], patch: '',
            truncated: false, error: 'Candidate worktree or diff unavailable.' });
        }
      }
    }
    if (arena && arenaReview && arenaReview.status !== 'read-only' &&
        ((selected && (reviewValidity !== 'current' || application==='unknown')) ||
         (arenaReview.status !== 'needs-review' && (run.status !== 'completed' || !selected)))) {
      const issue = reviewValidity === 'changed' ? 'Candidate or workspace baseline changed since review.' : 'Review could not be confirmed.';
      arenaReview = { ...arenaReview, status: 'needs-review', checks: 0, summary: issue + ' Review current changes and rerun checks.' };
    }
    if (arena && run.status === 'completed' && !arenaReview) {
      arenaReview = { status:'needs-review', checks:0, summary:'This older run has no review receipt. Inspect its results manually.' };
    }
    if (arenaReview?.status === 'checks-passed' && application === 'applied') {
      arenaReview = { ...arenaReview, summary:'The original workspace contains this version and its local checks passed.' };
    }
    const finalSummary = arena && (run.status !== 'completed' || arenaReview?.status === 'needs-review')
      ? arenaReview?.summary ?? '' : (plannerAnswer(run) ?? finalTask?.attempts.at(-1)?.result ?? '').trim();
    const verdict = arena ? null : parseVerdictFromRun(run);

    return {
      runId: run.id,
      preset: run.preset ?? 'default',
      status: run.status,
      goal: run.goal,
      workspacePath: run.workspacePath,
      isolatedWrites: Boolean(run.isolatedWrites),
      progress: { done, total: run.tasks.length },
      tasks,
      finalSummary,
      arenaReview,
      ...(run.adaptiveRepair ? {adaptiveRepair:run.adaptiveRepair} : {}),
      reviewValidity,
      application,
      verdict,
      diffs,
      execution: run.execution ?? null,
    };
  }

  private closing?: Promise<void>;
  close(): Promise<void> {
    return this.closing ??= this.shutdown();
  }

  private async shutdown(): Promise<void> {
    try {
      this.teams.prepareClose();
      await this.engine.close();
      await this.teams.drain();
    } finally {
      try { this.store.close(); } finally { this.lock.close(); }
    }
  }
}
