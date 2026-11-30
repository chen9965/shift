import { which } from './shell.js';
import type { AgentKind, AgentSpec } from './config.js';
import { ShiftError } from '../util/log.js';

/**
 * Harness adapters.
 *
 * shift deliberately does not talk to model APIs. It drives whatever coding
 * agent you already pay for, in non-interactive mode, inside a worktree. That
 * keeps your keys, your quota, and your provider choices exactly where they are.
 */

export interface Invocation {
  bin: string;
  args: string[];
  /** Whether the prompt goes in argv or on stdin. */
  via: 'arg' | 'stdin';
  /** Full command line for --dry-run display. */
  display: string;
}

/** Known CLIs and their non-interactive incantations. */
const PRESETS: Record<Exclude<AgentKind, 'custom'>, { bin: string; build: (prompt: string, cwd: string) => Invocation }> = {
  claude: {
    bin: 'claude',
    build: (prompt) => ({
      bin: 'claude',
      args: ['-p', prompt, '--permission-mode', 'bypassPermissions'],
      via: 'arg',
      display: `claude -p "<prompt>" --permission-mode bypassPermissions`,
    }),
  },
  codex: {
    bin: 'codex',
    build: (prompt) => ({
      bin: 'codex',
      args: ['exec', '--full-auto', prompt],
      via: 'arg',
      display: `codex exec --full-auto "<prompt>"`,
    }),
  },
  aider: {
    bin: 'aider',
    build: (prompt) => ({
      bin: 'aider',
      args: ['--yes', '--no-auto-commits', '--message', prompt],
      via: 'arg',
      display: `aider --yes --no-auto-commits --message "<prompt>"`,
    }),
  },
  gemini: {
    bin: 'gemini',
    build: (prompt) => ({
      bin: 'gemini',
      args: ['-p', prompt, '--approval-mode', 'yolo'],
      via: 'arg',
      display: `gemini -p "<prompt>" --approval-mode yolo`,
    }),
  },
};

export interface BuildPromptInput {
  task: string;
  workerId: string;
  allowed: string[];
  locked: string[];
  /** Wall-clock budget, surfaced so the agent can pace itself. */
  limitMinutes: number;
  /** Repo-relative path to a scratchpad the agent may use. */
  notesFile: string;
}

/**
 * The worker brief.
 *
 * Everything here exists because a specific failure mode was observed:
 *   - restating the file allowlist per-turn stops "helpful" drive-by edits
 *   - naming the notes file gives the agent somewhere to persist decisions
 *     across a context compaction, instead of losing them
 *   - "commit when you finish" gives us the merge unit and the hour telemetry
 */
export function buildPrompt(input: BuildPromptInput): string {
  const allow = input.allowed.map((f) => `  - ${f}`).join('\n');
  const lock = input.locked.length > 0 ? input.locked.map((f) => `  - ${f}`).join('\n') : '  (none)';

  return `You are worker ${input.workerId} on a single shift. Other agents are working on other files in parallel, in separate checkouts. You cannot see them and they cannot see you.

# Task

${input.task}

# Files you own

You may modify ONLY these files:
${allow}

Any change outside this list will be rejected and your entire branch discarded. If the task genuinely requires touching a file you do not own, do not touch it — write the requirement in ${input.notesFile} under "## Blocked" and stop.

# Files nobody may modify

${lock}

# Working agreement

1. Commit as you go. Small commits, imperative subject lines. Your commit history is read as telemetry — it is how we measure whether you are still making progress or undoing yourself.
2. Keep ${input.notesFile} current. Record: what you changed, what you tried and abandoned (and why), and anything the next session would need to know. This file survives context compaction; your reasoning does not.
3. You have approximately ${input.limitMinutes} minutes. If you are not converging, stop and write an honest status in ${input.notesFile} instead of continuing to churn.
4. Do not run destructive git commands (\`git reset --hard\`, \`git clean -fd\`, force pushes), do not edit anything under .git, and do not install global packages.
5. When done: run the relevant tests if they exist, commit, and print a one-paragraph summary of what changed.

Begin.`;
}

export async function resolveInvocation(spec: AgentSpec, prompt: string, cwd: string): Promise<Invocation> {
  if (spec.kind === 'custom') {
    if (spec.bin.trim() === '') throw new ShiftError('custom agent has no binary configured', 'Set agent.bin in .shift/config.json.');
    const extra = spec.extraArgs.length > 0 ? spec.extraArgs : [];
    return {
      bin: spec.bin,
      args: spec.promptVia === 'stdin' ? extra : [...extra, prompt],
      via: spec.promptVia,
      display: `${spec.bin} ${extra.join(' ')}${spec.promptVia === 'arg' ? ' "<prompt>"' : ' < <prompt>'}`,
    };
  }

  const preset = PRESETS[spec.kind];
  const base = preset.build(prompt, cwd);
  if (spec.extraArgs.length === 0 && spec.bin === base.bin) return base;

  // User overrode the binary or added flags: splice them in after the base args
  // that precede the prompt, keeping the prompt last.
  const args = [...base.args];
  if (spec.extraArgs.length > 0) {
    const promptIdx = args.lastIndexOf(prompt);
    if (promptIdx >= 0) args.splice(promptIdx, 0, ...spec.extraArgs);
    else args.push(...spec.extraArgs);
  }
  return {
    bin: spec.bin || base.bin,
    args,
    via: base.via,
    display: `${spec.bin || base.bin} ${spec.extraArgs.join(' ')}${spec.extraArgs.length ? ' ' : ''}${base.display.split(' ').slice(1).join(' ')}`,
  };
}

export interface DetectionResult {
  kind: AgentKind;
  bin: string;
  found: boolean;
  path: string | null;
}

const CANDIDATES: { kind: AgentKind; bin: string }[] = [
  { kind: 'claude', bin: 'claude' },
  { kind: 'codex', bin: 'codex' },
  { kind: 'aider', bin: 'aider' },
  { kind: 'gemini', bin: 'gemini' },
];

/** Probe PATH for every known harness, in preference order. */
export async function detectAgents(): Promise<DetectionResult[]> {
  const out: DetectionResult[] = [];
  for (const cand of CANDIDATES) {
    const p = await which(cand.bin);
    out.push({ kind: cand.kind, bin: cand.bin, found: p !== null, path: p });
  }
  return out;
}

export async function pickDefaultAgent(): Promise<AgentSpec> {
  const found = await detectAgents();
  const first = found.find((f) => f.found);
  if (!first) {
    throw new ShiftError(
      'no coding agent found on PATH',
      'Install one (claude, codex, aider, gemini) or set agent.bin in .shift/config.json to a custom command.',
    );
  }
  return { kind: first.kind, bin: first.bin, extraArgs: [], promptVia: 'arg' };
}
