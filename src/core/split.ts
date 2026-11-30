import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { ShiftError } from '../util/log.js';

/**
 * Work splitting — the part that decides whether a shift is useful or a mess.
 *
 * Design stance: we would rather tell you "this cannot be parallelised" than
 * silently hand two agents the same file and let you find out at 7am. Honest
 * refusal is the feature that makes parallel work trustworthy.
 */

const SKIP_DIRS = new Set([
  '.git',
  '.shift',
  '.shift-worktrees',
  'node_modules',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
  'target',
  'vendor',
  '.idea',
  '.vscode',
  'assets',
]);

const BINARY_EXT = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.pdf', '.zip', '.gz', '.tar',
  '.woff', '.woff2', '.ttf', '.otf', '.mp4', '.mp3', '.wav', '.wasm', '.so', '.dylib',
  '.dll', '.exe', '.bin', '.lock',
]);

/** Source-ish extensions we are willing to assign. */
const SOURCE_EXT = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte',
  '.py', '.rb', '.go', '.rs', '.java', '.kt', '.kts', '.scala',
  '.c', '.h', '.cc', '.cpp', '.hpp', '.cs', '.php', '.swift', '.m', '.mm',
  '.sh', '.bash', '.zsh', '.ps1', '.lua', '.sql', '.graphql', '.proto',
  '.css', '.scss', '.sass', '.less', '.html', '.md', '.mdx', '.json', '.yaml', '.yml', '.toml',
]);

export interface SplitOptions {
  repo: string;
  /** Number of workers to produce. */
  workers: number;
  /** Free-text task; used to bias assignment toward mentioned modules. */
  task: string;
  /** Repo-relative globs that must never be assigned. */
  locked: string[];
  /** Extra hints: explicit file or directory paths from the user. */
  only?: string[];
  /** Directory roots to scan. Empty ⇒ repo root minus SKIP_DIRS. */
  roots: string[];
}

export interface SplitPlan {
  /** One entry per worker, repo-relative paths. */
  assignments: string[][];
  /** Files deliberately held back from every worker. */
  lockedFiles: string[];
  /** True when the task mentions files that live in a single indivisible directory. */
  indivisible: boolean;
  /** Human-readable reasoning, surfaced by `shift hire --dry-run`. */
  notes: string[];
}

function toPosix(p: string): string {
  return p.split(path.sep).join('/');
}

/** Minimal glob: supports `**`, `*`, and `?`. Enough for lock lists, no dependency. */
export function globToRegExp(glob: string): RegExp {
  let out = '^';
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i] as string;
    if (ch === '*') {
      if (glob[i + 1] === '*') {
        out += '.*';
        i++;
        if (glob[i + 1] === '/') i++;
      } else {
        out += '[^/]*';
      }
    } else if (ch === '?') {
      out += '[^/]';
    } else if ('\\^$.|+()[]{}'.includes(ch)) {
      out += `\\${ch}`;
    } else {
      out += ch;
    }
  }
  return new RegExp(out + '$');
}

export function matchesAny(file: string, globs: string[]): boolean {
  return globs.some((g) => {
    const re = globToRegExp(g);
    return re.test(file) || re.test(path.posix.basename(file));
  });
}

export async function scanFiles(repo: string, roots: string[]): Promise<string[]> {
  const out: string[] = [];
  const scanRoots = roots.length > 0 ? roots : ['.'];

  async function walk(rel: string): Promise<void> {
    const abs = path.join(repo, rel);
    let entries;
    try {
      entries = await readdir(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const childRel = rel === '.' ? e.name : `${rel}/${e.name}`;
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        await walk(childRel);
      } else if (e.isFile()) {
        const ext = path.extname(e.name).toLowerCase();
        if (BINARY_EXT.has(ext)) continue;
        if (ext && !SOURCE_EXT.has(ext)) continue;
        const s = await stat(path.join(repo, childRel)).catch(() => null);
        if (!s || s.size > 2_000_000) continue; // skip generated monsters
        out.push(toPosix(childRel));
      }
    }
  }

  for (const r of scanRoots) {
    if (r === '.' || r === '') await walk('.');
    else await walk(toPosix(r).replace(/\/$/, ''));
  }

  return [...new Set(out)].sort();
}

/** Tokens from the task that plausibly name a module, directory, or file stem. */
function taskTokens(task: string): string[] {
  const stop = new Set(
    'the a an and or for to of in on with by from as is are be add fix make update improve increase reduce cover test tests write new all our this that it we you please src lib app'.split(' '),
  );
  return [
    ...new Set(
      task
        .toLowerCase()
        .split(/[^a-z0-9_./-]+/)
        .map((t) => t.replace(/^[./-]+|[./-]+$/g, ''))
        .filter((t) => t.length >= 3 && !stop.has(t)),
    ),
  ];
}

function relevance(file: string, tokens: string[]): number {
  if (tokens.length === 0) return 0;
  const lower = file.toLowerCase();
  const stem = path.posix.basename(lower, path.posix.extname(lower));
  let score = 0;
  for (const t of tokens) {
    if (stem === t) score += 6;
    else if (stem.includes(t)) score += 4;
    else if (lower.includes(`/${t}/`) || lower.startsWith(`${t}/`)) score += 3;
    else if (lower.includes(t)) score += 1;
  }
  return score;
}

/**
 * Build a split plan.
 *
 * Order of precedence:
 *   1. Explicit `only` paths (user knows best).
 *   2. Task-mentioned modules, grouped by directory so imports stay together.
 *   3. Balanced fill by directory: never split a file, prefer whole directories.
 */
export async function planSplit(opts: SplitOptions): Promise<SplitPlan> {
  const notes: string[] = [];
  const all = await scanFiles(opts.repo, opts.roots);

  if (all.length === 0) {
    throw new ShiftError('no assignable source files found', 'Check `roots` in .shift/config.json.');
  }

  const lockedFiles = all.filter((f) => matchesAny(f, opts.locked));
  let assignable = all.filter((f) => !matchesAny(f, opts.locked));

  if (opts.only && opts.only.length > 0) {
    const wanted = new Set<string>();
    for (const o of opts.only) {
      const norm = toPosix(o);
      const hit = assignable.filter((f) => f === norm || f.startsWith(`${norm}/`) || matchesAny(f, [norm, `${norm}/**`]));
      if (hit.length === 0) notes.push(`--only ${o} matched nothing`);
      for (const h of hit) wanted.add(h);
    }
    if (wanted.size > 0) {
      assignable = [...wanted];
      notes.push(`restricted to ${assignable.length} file(s) from --only`);
    }
  }

  const n = Math.max(1, opts.workers);
  if (assignable.length < n) {
    throw new ShiftError(
      `not enough assignable files: ${assignable.length} file(s) for ${n} workers`,
      'Lower the worker count, widen `roots`, or narrow `locked`.',
    );
  }

  const tokens = taskTokens(opts.task);
  const scored = assignable.map((f) => ({ f, s: relevance(f, tokens) }));
  const hot = scored.filter((x) => x.s > 0);

  // Group by top-level directory so a worker owns coherent modules.
  const groups = new Map<string, string[]>();
  const key = (f: string) => {
    const parts = f.split('/');
    return parts.length > 1 ? parts.slice(0, Math.min(2, parts.length - 1)).join('/') : '.';
  };

  const pool = hot.length >= n ? hot.map((x) => x.f) : assignable;
  if (hot.length > 0 && hot.length < n) {
    notes.push(`task named only ${hot.length} relevant file(s); balancing across the wider tree`);
  }

  for (const f of pool) {
    const k = key(f);
    const arr = groups.get(k);
    if (arr) arr.push(f);
    else groups.set(k, [f]);
  }

  // Largest groups first ⇒ greedy balance.
  const ordered = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
  const assignments: string[][] = Array.from({ length: n }, () => []);

  for (const [, files] of ordered) {
    let target = 0;
    for (let i = 1; i < n; i++) {
      if ((assignments[i]?.length ?? 0) < (assignments[target]?.length ?? 0)) target = i;
    }
    (assignments[target] as string[]).push(...files);
  }

  // Drop empties and renumber gaps.
  const nonEmpty = assignments.filter((a) => a.length > 0);
  while (nonEmpty.length < n) {
    // Split the biggest shard in half to honour the requested worker count.
    nonEmpty.sort((a, b) => b.length - a.length);
    const biggest = nonEmpty[0];
    if (!biggest || biggest.length < 2) break;
    const half = Math.ceil(biggest.length / 2);
    const rest = biggest.splice(half);
    nonEmpty.push(rest);
  }

  for (const a of nonEmpty) a.sort();

  // Detect the "everything lives in one file" case honestly.
  const indivisible = nonEmpty.some((a) => a.length === 0) || nonEmpty.length < n;
  if (indivisible) notes.push(`only ${nonEmpty.length} coherent unit(s) available; asked for ${n}`);

  return { assignments: nonEmpty, lockedFiles, indivisible, notes };
}

/** Render a split plan for `--dry-run`. */
export function describePlan(plan: SplitPlan, root = '.'): string {
  const lines: string[] = [];
  plan.assignments.forEach((files, i) => {
    lines.push(`worker-${i + 1}  (${files.length} files)`);
    for (const f of files.slice(0, 6)) lines.push(`  ${path.posix.join(root, f)}`);
    if (files.length > 6) lines.push(`  … +${files.length - 6} more`);
  });
  if (plan.lockedFiles.length > 0) {
    lines.push(`locked (read-only for every worker): ${plan.lockedFiles.join(', ')}`);
  }
  for (const n of plan.notes) lines.push(`note: ${n}`);
  return lines.join('\n');
}
