import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdir, realpath, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { headCommit } from '../core/worktree.js';
import { Store } from '../server/store.js';
import { Connections } from '../server/connections.js';
import { SkillMarket } from '../server/market.js';
import { Engine } from '../server/engine.js';
import { Teams } from '../server/teams.js';
import { diff } from '../server/git.js';
import { candidateSnapshot, isArena } from '../server/team-arena.js';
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
  }[];
  finalSummary: string;
  arenaReview: TeamRun['arenaReview'] | null;
  reviewValidity: 'current' | 'changed' | 'unavailable' | 'not-applicable';
  application: 'applied' | 'unapplied' | 'unknown' | 'not-applicable';
  verdict: VerdictData | null;
  diffs: RunDiffArtifact[];
  execution: TeamRun['execution'] | null;
}

interface EnvPreset {
  envName: string;
  label: string;
  kind: 'openai-compatible' | 'anthropic-messages' | 'google-generative';
  baseUrl: string;
  model: string;
  priority: number;
}

const ENV_PROVIDER_PRESETS: EnvPreset[] = [
  {
    envName: 'DEEPSEEK_API_KEY',
    label: 'DeepSeek (env)',
    kind: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    priority: 1,
  },
  {
    envName: 'OPENROUTER_API_KEY',
    label: 'OpenRouter (env)',
    kind: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'deepseek/deepseek-chat',
    priority: 2,
  },
  {
    envName: 'OPENAI_API_KEY',
    label: 'OpenAI (env)',
    kind: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4.1-mini',
    priority: 3,
  },
  {
    envName: 'ANTHROPIC_API_KEY',
    label: 'Anthropic (env)',
    kind: 'anthropic-messages',
    baseUrl: 'https://api.anthropic.com',
    model: 'claude-sonnet-4-5',
    priority: 4,
  },
  {
    envName: 'GEMINI_API_KEY',
    label: 'Google Gemini (env)',
    kind: 'google-generative',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    model: 'gemini-2.5-flash',
    priority: 5,
  },
  {
    envName: 'AIMLAPI_API_KEY',
    label: 'AI/ML API (env)',
    kind: 'openai-compatible',
    baseUrl: 'https://api.aimlapi.com/v1',
    model: 'deepseek/deepseek-chat',
    priority: 6,
  },
];

// A preview ending halfway through a UTF-16 pair can make the entire
// JSON-RPC response unreadable to clients that reject lone surrogates.
export function previewPrefix(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const last = text.charCodeAt(limit - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? limit - 1 : limit);
}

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

  static async open(options: HeadlessShiftOptions): Promise<HeadlessShift> {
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
      store.recover();
      const connections = new Connections(store, options.secrets);
      const market = new SkillMarket(store);
      const engine = new Engine(store, connections, market);
      let instance!: HeadlessShift;
      const teams = new Teams(engine, (runId) => {
        if (!instance) return;
        for (const fn of instance.listeners) fn(runId);
      });
      instance = new HeadlessShift(dir, store, connections, market, engine, teams, lock);
      instance.seedEnvConnections(options.env ?? process.env);
      return instance;
    } catch (err) {
      try { store?.close(); } finally { lock.close(); }
      throw err;
    }
  }

  private seedEnvConnections(env: NodeJS.ProcessEnv): void {
    const existing = this.connections.list();
    const hasEnvName = (name: string) =>
      existing.some((c) => {
        try {
          return this.connections.get(c.id).envName === name;
        } catch {
          return false;
        }
      });

    if (env.SHIFT_BASE_URL && (env.SHIFT_API_KEY || env.SHIFT_MODEL)) {
      const envName = env.SHIFT_API_KEY ? 'SHIFT_API_KEY' : '';
      const already = existing.some((c) => c.label === 'Shift Custom (env)');
      if (!already) {
        try {
          this.connections.add(
            {
              kind: (env.SHIFT_PROTOCOL as EnvPreset['kind']) || 'openai-compatible',
              label: 'Shift Custom (env)',
              baseUrl: env.SHIFT_BASE_URL,
              model: env.SHIFT_MODEL || 'deepseek-chat',
              ...(envName ? { envName } : {}),
            },
            () => false,
          );
        } catch {
          /* ignore malformed user env override */
        }
      }
    }

    for (const preset of ENV_PROVIDER_PRESETS) {
      if (!env[preset.envName]?.trim() || hasEnvName(preset.envName)) continue;
      try {
        this.connections.add(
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
    const recommended = this.resolveSelection(undefined, undefined, false);
    return { connections, recommended };
  }

  resolveSelection(
    connectionId?: string,
    model?: string,
    throwOnMissing = true,
  ): { connectionId: string; model: string } | null {
    const all = this.connections.list();
    if (connectionId) {
      const match = all.find(
        (c) =>
          c.id === connectionId ||
          c.label.toLowerCase() === connectionId.toLowerCase() ||
          c.kind.toLowerCase() === connectionId.toLowerCase(),
      );
      if (!match) {
        if (throwOnMissing) {
          throw new Error(`Connection not found: "${connectionId}". Run shift_connections to inspect available connections.`);
        }
        return null;
      }
      const resolvedModel = model?.trim() || this.connections.chooseModel(match.id) || match.model || '';
      if (!resolvedModel) {
        if (throwOnMissing) throw new Error(`Connection "${match.label}" requires an explicit model ID.`);
        return null;
      }
      return { connectionId: match.id, model: resolvedModel };
    }

    const def = this.connections.defaultSelection();
    if (def) {
      return { connectionId: def.connectionId, model: model?.trim() || def.model };
    }

    // Prefer fast/cheap configured API connections (e.g. DeepSeek, OpenRouter, custom) before native CLIs
    const available = all.filter((c) => c.available);
    const ranked = [...available].sort((a, b) => {
      const score = (c: Connection) => {
        if (/deepseek|shift custom/i.test(c.label)) return 0;
        if (['openai-compatible', 'openai-responses', 'anthropic-messages', 'google-generative'].includes(c.kind)) return 1;
        if (c.kind === 'routing-group') return 2;
        return 3;
      };
      return score(a) - score(b);
    });

    for (const candidate of ranked) {
      const resolvedModel = model?.trim() || this.connections.chooseModel(candidate.id) || candidate.model;
      if (resolvedModel) return { connectionId: candidate.id, model: resolvedModel };
    }

    if (throwOnMissing) {
      throw new Error(
        'No available model connection detected. Set DEEPSEEK_API_KEY / OPENAI_API_KEY / OPENROUTER_API_KEY, configure a connection in Shift, or sign in to a local CLI (codex / claude / opencode / agy).',
      );
    }
    return null;
  }

  async runParallel(options: RunParallelOptions): Promise<RunStatusPayload> {
    const cleanGoal = options.goal.trim();
    if (!cleanGoal) throw new Error('goal is required.');

    const selection = this.resolveSelection(options.connectionId, options.model, true)!;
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
    if (!isArena(saved)) throw new Error('Only Fast or Full Arena runs can be resumed.');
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

    const current = this.teams.details(runId);
    if (isTerminal(current.status)) return Promise.resolve(current);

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
        summary: rawText.length > 600 ? `${previewPrefix(rawText, 600)}…` : rawText,
        error: latest?.error ?? null,
      };
    });

    const finalTask =
      (run.finalArtifactTaskId ? run.tasks.find((t) => t.id === run.finalArtifactTaskId) : undefined) ??
      run.tasks.find((t) => t.status === 'completed' && !run.tasks.some((o) => o.dependsOn.includes(t.id))) ??
      run.tasks.at(-1);
    const arena = isArena(run);
    let arenaReview = run.arenaReview ?? null;
    const selected = arenaReview?.deliverySessionId;
    let reviewValidity: RunStatusPayload['reviewValidity'] = selected ? 'unavailable' : 'not-applicable';
    let application: RunStatusPayload['application'] = selected ? 'unknown' : 'not-applicable';
    let selectedTree: string | null = null;
    if (selected && arenaReview?.patchSha256) {
      try {
        const task = run.tasks.find(t => t.attempts.at(-1)?.sessionId === selected);
        const session = this.store.session(selected);
        if (task?.status === 'completed' && session.teamId === run.id &&
            task.id === 'candidate_' + arenaReview.winner?.toLowerCase()) {
          const snapshot = await candidateSnapshot(session);
          selectedTree = snapshot.baseline + ':' + snapshot.tree;
          application = session.applied === selectedTree ? 'applied' : 'unapplied';
          reviewValidity = snapshot.hasPatch && arenaReview.patchSha256 === snapshot.sha256 &&
            snapshot.baseline === run.arenaBaseline && snapshot.tree === task.attempts.at(-1)?.arenaTree &&
            run.workspacePath && !path.relative(run.workspacePath, await realpath(run.workspacePath)) &&
            await headCommit(run.workspacePath) === snapshot.baseline
              ? 'current' : 'changed';
        }
      } catch {
        // An absent worktree cannot substantiate an old review.
      }
    }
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
            diffs.push({ ...base, files: d.files, patch: d.patch, truncated: d.truncated,
              ...(arena ? { selected: sid === selected, applied: !!d.baseline && session.applied === d.baseline } : {}) });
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
        ((selected && reviewValidity !== 'current') ||
         (arenaReview.status !== 'needs-review' && (run.status !== 'completed' || !selected)))) {
      const issue = reviewValidity === 'changed' ? 'Candidate or workspace baseline changed since review.' : 'Review could not be confirmed.';
      arenaReview = { ...arenaReview, status: 'needs-review', checks: 0, summary: issue + ' Review current changes and rerun checks.' };
    }
    if (arena && run.status === 'completed' && !arenaReview) {
      arenaReview = { status:'needs-review', checks:0, summary:'This older run has no review receipt. Inspect its results manually.' };
    }
    if (arenaReview?.status === 'checks-passed' && application === 'applied') {
      arenaReview = { ...arenaReview, summary:'Shift recorded application of this version after local checks.' };
    }
    const finalSummary = arena && (run.status !== 'completed' || arenaReview?.status === 'needs-review')
      ? arenaReview?.summary ?? '' : finalTask?.attempts.at(-1)?.result?.trim() ?? '';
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
