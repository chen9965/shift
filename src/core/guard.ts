import { matchesAny } from './split.js';

/**
 * The guard: post-hoc boundary enforcement.
 *
 * We cannot stop an agent from editing a file mid-run (it owns a checkout).
 * What we can do is refuse the result. Every worker's diff is checked against
 * its assignment before merge, and a violation is reported by filename.
 *
 * This is the honest version of "sandboxing": physical isolation via worktree
 * for the 90% case, plus a hard gate for the remaining 10%.
 */

export interface GuardVerdict {
  ok: boolean;
  /** Files touched that were not assigned and are not locked-but-relevant. */
  violations: string[];
  /** Locked files that were touched — always fatal. */
  lockedTouched: string[];
  reason: string;
}

export interface GuardInput {
  assigned: string[];
  locked: string[];
  changed: string[];
  /** When true, an agent may create brand-new files inside its assigned dirs. */
  allowNewFilesInAssignedDirs?: boolean;
}

function dirOf(file: string): string {
  const i = file.lastIndexOf('/');
  return i === -1 ? '.' : file.slice(0, i);
}

export function guard(input: GuardInput): GuardVerdict {
  const assigned = new Set(input.assigned);
  const assignedDirs = new Set(input.assigned.map(dirOf));
  const allowNew = input.allowNewFilesInAssignedDirs ?? true;

  const violations: string[] = [];
  const lockedTouched: string[] = [];

  for (const f of input.changed) {
    if (matchesAny(f, input.locked)) {
      lockedTouched.push(f);
      continue;
    }
    if (assigned.has(f)) continue;

    // A brand-new file (e.g. a test fixture) is acceptable if it lands in a
    // directory the worker already owns — but only when nothing assigned lives
    // at the repo root, where "owns the directory" means nothing.
    if (allowNew && assignedDirs.has(dirOf(f)) && dirOf(f) !== '.') continue;

    violations.push(f);
  }

  if (lockedTouched.length > 0) {
    return {
      ok: false,
      violations,
      lockedTouched,
      reason: `touched locked file(s): ${lockedTouched.join(', ')}`,
    };
  }
  if (violations.length > 0) {
    return {
      ok: false,
      violations,
      lockedTouched,
      reason: `changed ${violations.length} file(s) outside assignment`,
    };
  }
  return { ok: true, violations: [], lockedTouched: [], reason: 'within assignment' };
}

/**
 * Detect the "undoing itself" pattern that the autonomy-cliff experiment
 * quantified: the same file edited on multiple commits, or a file edited,
 * then reverted, then edited again.
 */
export interface ChurnInput {
  /** Files changed per commit, oldest first. */
  perCommitFiles: string[][];
}

export interface ChurnResult {
  /** Files edited in 3+ separate commits. */
  churned: { file: string; edits: number }[];
  /** 0..1 — fraction of commits that merely revisit an already-touched file. */
  churnRatio: number;
}

export function churn(input: ChurnInput): ChurnResult {
  const counts = new Map<string, number>();
  let revisits = 0;

  for (const files of input.perCommitFiles) {
    let touchedExisting = false;
    for (const f of files) {
      const prev = counts.get(f) ?? 0;
      if (prev > 0) touchedExisting = true;
      counts.set(f, prev + 1);
    }
    if (touchedExisting) revisits++;
  }

  const churned = [...counts.entries()]
    .filter(([, n]) => n >= 3)
    .map(([file, edits]) => ({ file, edits }))
    .sort((a, b) => b.edits - a.edits);

  return {
    churned,
    churnRatio: input.perCommitFiles.length === 0 ? 0 : revisits / input.perCommitFiles.length,
  };
}
