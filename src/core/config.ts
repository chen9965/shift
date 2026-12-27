import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { ShiftError } from '../util/log.js';

export const SHIFT_DIR = '.shift';
export const WORKTREE_DIR = '.shift-worktrees';
export const CONFIG_FILE = 'config.json';

export type AgentKind = 'claude' | 'codex' | 'aider' | 'gemini' | 'custom';

export interface AgentSpec {
  kind: AgentKind;
  /** Executable to spawn. Defaults per kind. */
  bin: string;
  /** Extra args appended after the resolved flags. */
  extraArgs: string[];
  /** How the prompt is delivered. */
  promptVia: 'arg' | 'stdin';
}

export interface ShiftConfig {
  version: 1;
  /** Which agent runs workers. */
  agent: AgentSpec;
  /** Repo-relative globs no worker may modify. Seeded at `shift init`. */
  locked: string[];
  /** Directories scanned when splitting work. */
  roots: string[];
  /** Hard ceiling in USD for one shift run. 0 disables. */
  budgetUsd: number;
  /** Wall-clock ceiling for one shift run, in minutes. 0 disables. */
  limitMinutes: number;
  /** Max workers that may run at once. */
  concurrency: number;
  /** Recommended autonomy ceiling derived from the autonomy-cliff experiment. */
  autonomyCeilingHours: number;
  /** Test command run by `shift merge` before accepting a branch. Empty skips. */
  testCommand: string;
  /** Default branch to merge into and diff against. */
  baseBranch: string;
}

export const DEFAULT_LOCKED = [
  'package.json',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lockb',
  'Cargo.lock',
  'go.sum',
  'poetry.lock',
  'tsconfig.json',
  '.gitignore',
];

export function defaultConfig(): ShiftConfig {
  return {
    version: 1,
    agent: { kind: 'claude', bin: 'claude', extraArgs: [], promptVia: 'arg' },
    locked: [...DEFAULT_LOCKED],
    roots: ['src', 'lib', 'app', 'packages', 'test', 'tests'],
    budgetUsd: 12,
    limitMinutes: 480,
    concurrency: 4,
    autonomyCeilingHours: 3.5,
    testCommand: '',
    baseBranch: 'main',
  };
}

export function shiftDir(repo: string): string {
  return path.join(repo, SHIFT_DIR);
}

export function configPath(repo: string): string {
  return path.join(shiftDir(repo), CONFIG_FILE);
}

/** New sessions keep checkouts with the store. Old sessions keep their original repo-local path. */
export function worktreesRoot(repo: string, dataDir?: string): string {
  return dataDir === undefined ? path.join(repo, WORKTREE_DIR) : path.join(dataDir, 'worktrees');
}

export async function configExists(repo: string): Promise<boolean> {
  return existsSync(configPath(repo));
}

export async function readConfig(repo: string): Promise<ShiftConfig> {
  const p = configPath(repo);
  if (!existsSync(p)) {
    throw new ShiftError('not a shift repository', 'Run `shift init` first.');
  }
  try {
    const raw = JSON.parse(await readFile(p, 'utf8')) as Partial<ShiftConfig>;
    return { ...defaultConfig(), ...raw, agent: { ...defaultConfig().agent, ...(raw.agent ?? {}) } };
  } catch (err) {
    throw new ShiftError(`cannot parse ${SHIFT_DIR}/${CONFIG_FILE}`, (err as Error).message);
  }
}

export async function writeConfig(repo: string, cfg: ShiftConfig): Promise<void> {
  await mkdir(shiftDir(repo), { recursive: true });
  await writeFile(configPath(repo), JSON.stringify(cfg, null, 2) + '\n', 'utf8');
}

export async function ensureShiftDir(repo: string): Promise<void> {
  await mkdir(shiftDir(repo), { recursive: true });
  await mkdir(path.join(shiftDir(repo), 'sessions'), { recursive: true });
}

export async function exists(p: string): Promise<boolean> {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}
