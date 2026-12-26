import os from 'node:os';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { execOk } from './shell.js';
import { git, gitExclusions, withGitSnapshot } from './git-index.js';

export type AuditSeverity = 'blocker' | 'warning';

export interface AuditFinding {
  rule: string;
  severity: AuditSeverity;
  file: string;
  line: number | null;
  message: string;
  excerpt?: string;
}

export interface PatchAuditStats {
  filesChanged: number;
  addedLines: number;
  removedLines: number;
  codeFilesChanged: number;
  testFilesChanged: number;
  untrackedFiles: number;
}

export interface PatchAuditReport {
  isGit: boolean;
  workspacePath: string | null;
  baseRef: string | null;
  verdict: 'PASS' | 'WARN' | 'FAIL';
  score: number;
  stats: PatchAuditStats;
  findings: AuditFinding[];
  files: { path: string; status: string; from?: string }[];
  patch: string;
  truncated: boolean;
}

const TEST_FILE_RE =
  /(?:^|\/)(?:__tests__|tests?|spec)\/|(?:\.|_)(?:test|spec)\.[a-z0-9]+$|(?:^|\/)test_[^/]+\.py$|(?:^|\/)test(?:-[^/]+)?\.[cm]?[jt]s$/i;

const CODE_FILE_RE =
  /\.(?:ts|tsx|js|jsx|mjs|cjs|vue|svelte|py|go|rs|java|kt|cs|cpp|cc|c|h|hpp|rb|php|swift|scala|sh|ps1)$/i;

const SENSITIVE_FILE_RE =
  /(?:^|\/)(?:\.env(?:\.[^/]+)?|id_rsa|id_ed25519|credentials\.json|secrets?\.ya?ml)$|\.(?:pem|key|p12|pfx)$/i;

const PROBE_FILE_RE =
  /(?:^|\/)(?:probe[_.-]|tmp[_.-]|debug[_.-]|scratch[_.-]|repro[_.-])|\.(?:bak|orig|tmp)$/i;

const SECRET_PATTERNS: { name: string; re: RegExp }[] = [
  { name: 'OpenAI/Anthropic-style key', re: /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{24,}\b/ },
  { name: 'GitHub PAT', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{24,}\b/ },
  { name: 'AWS Access Key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'Google API Key', re: /\bAIza[0-9A-Za-z_-]{30,}\b/ },
  { name: 'Slack Token', re: /\bxox[baprs]-[0-9A-Za-z-]{12,}\b/ },
  { name: 'Private Key Header', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/ },
];

const TEST_SKIP_RE =
  /\b(?:it|test|describe|suite)\.skip\s*\(|\b(?:xit|xtest|xdescribe)\s*\(|@(?:pytest\.mark\.skip|unittest\.skip)\b|\bt\.Skip\s*\(|#\[ignore\]/;

const TEST_ONLY_RE = /\b(?:it|test|describe|suite)\.only\s*\(|\b(?:fit|ftest|fdescribe)\s*\(/;

const ASSERTION_RE =
  /\b(?:assert(?:\.\w+)?|expect|assertEqual|assertTrue|assertFalse|assertRaises|require\.\w+|assert_eq!|assert!)\s*\(/;

const LINT_SUPPRESS_RE =
  /\/\/\s*@ts-(?:ignore|nocheck)\b|\/\*\s*eslint-disable\b|\/\/\s*eslint-disable(?:-next-line)?\b|#\s*type:\s*ignore\b|#\s*noqa\b|#\[allow\(warnings\)\]/;

const EMPTY_CATCH_SINGLE_RE = /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}|\bexcept(?:\s+[^:]+)?\s*:\s*pass\b/;

const PLACEHOLDER_SLOP_RE =
  /\bNotImplementedError\b|throw\s+new\s+Error\(\s*['"`]not implemented['"`]\s*\)|\/\/\s*\.\.\.\s*(?:rest of|existing code|remaining|unchanged)/i;

const DEBUG_TRACE_RE = /\bdebugger\s*;|\bpdb\.set_trace\s*\(|\bbreakpoint\s*\(\s*\)/;

const DANGEROUS_EXEC_RE =
  /\b(?:eval|Function)\s*\(|\bdangerouslySetInnerHTML\b|shell\s*=\s*True\b|\brm\s+-rf\s+\//;

function isTestFile(filePath: string): boolean {
  return TEST_FILE_RE.test(filePath.replace(/\\/g, '/'));
}

function isCodeFile(filePath: string): boolean {
  return CODE_FILE_RE.test(filePath);
}

interface ParsedFileDiff {
  path: string;
  added: { line: number; text: string }[];
  removed: { text: string }[];
}

function parseDiffByFile(patch: string): ParsedFileDiff[] {
  const files: ParsedFileDiff[] = [];
  let current: ParsedFileDiff | null = null;
  let newLine: number | null = null;

  for (const rawLine of patch.split(/\r?\n/)) {
    if (rawLine.startsWith('diff --git ')) {
      const match = /^diff --git a\/(.+?) b\/(.+)$/.exec(rawLine);
      current = { path: match ? match[2]! : '', added: [], removed: [] };
      files.push(current);
      newLine = null;
      continue;
    }
    if (!current) continue;
    if (rawLine.startsWith('@@ ')) {
      const hunk = /\+(\d+)(?:,\d+)?/.exec(rawLine);
      newLine = hunk ? Number(hunk[1]) : 0;
      continue;
    }
    // Only file headers precede the first hunk. Inside a hunk, +++ and --- are content.
    if (newLine === null) {
      if (rawLine.startsWith('+++ b/')) current.path = rawLine.slice(6).trim();
      continue;
    }
    if (rawLine.startsWith('+')) {
      current.added.push({ line: newLine || 1, text: rawLine.slice(1) });
      newLine++;
    } else if (rawLine.startsWith('-')) {
      current.removed.push({ text: rawLine.slice(1) });
    } else if (!rawLine.startsWith('\\')) {
      newLine++;
    }
  }
  return files;
}

export function auditUnifiedDiff(
  patch: string,
  files: { path: string; status: string; from?: string }[] = [],
  meta: { isGit?: boolean; workspacePath?: string | null; baseRef?: string | null; untrackedFiles?: string[]; truncated?: boolean } = {},
): PatchAuditReport {
  const findings: AuditFinding[] = [];
  const parsed = parseDiffByFile(patch);
  const fileEntries: PatchAuditReport['files'] =
    files.length > 0
      ? files
      : parsed.filter((f) => f.path).map((f) => ({ path: f.path, status: 'M' }));

  const untracked = meta.untrackedFiles ?? [];
  let addedLines = 0;
  let removedLines = 0;
  let codeFilesChanged = 0;
  let testFilesChanged = 0;

  for (const entry of fileEntries) {
    const norm = entry.path.replace(/\\/g, '/');
    const isTest = isTestFile(norm);
    if (isTest) testFilesChanged++;
    else if (isCodeFile(norm)) codeFilesChanged++;

    if (SENSITIVE_FILE_RE.test(norm) && !/\.example$|\.sample$|\.template$/i.test(norm)) {
      findings.push({
        rule: 'sensitive-file-touched',
        severity: 'blocker',
        file: norm,
        line: null,
        message: 'Sensitive credential or environment file was added or modified in the patch.',
      });
    }

    if (isTest && entry.status === 'D') {
      findings.push({
        rule: 'test-file-deleted',
        severity: 'blocker',
        file: norm,
        line: null,
        message: 'An existing test file was deleted. Verify this was explicitly requested rather than bypassing failures.',
      });
    } else if (!isTest && entry.status.startsWith('R') && entry.from && isTestFile(entry.from)) {
      findings.push({
        rule: 'test-file-renamed',
        severity: 'blocker',
        file: norm,
        line: null,
        message: 'Test moved from ' + entry.from + ' to an unrecognized test path. Verify the suite still runs it.',
      });
    }
  }

  for (const u of untracked) {
    const norm = u.replace(/\\/g, '/');
    if (PROBE_FILE_RE.test(norm)) {
      findings.push({
        rule: 'untracked-probe-file',
        severity: 'warning',
        file: norm,
        line: null,
        message: 'Untracked temporary/probe file left in workspace. Clean up before merging.',
      });
    }
  }

  for (const file of parsed) {
    const norm = file.path.replace(/\\/g, '/');
    if (!norm) continue;
    const isTest = isTestFile(norm);
    const isSelfAudit = norm.endsWith('patch-audit.ts') || norm.endsWith('patch-audit.test.mjs');

    addedLines += file.added.length;
    removedLines += file.removed.length;

    // Python's assert is a statement. Count replacements in either direction
    // between unittest calls and plain assertions, ignoring commented-out checks.
    const python = /\.py$/i.test(norm);
    const isAssertion = (text: string) => {
      if (python && /^\s*#/.test(text)) return false;
      return (python && /^\s*assert\b/.test(text)) || ASSERTION_RE.test(text);
    };
    let addedAssertions = 0;
    let removedAssertions = 0;
    for (const r of file.removed) {
      if (isTest && isAssertion(r.text)) removedAssertions++;
    }

    for (let i = 0; i < file.added.length; i++) {
      const { line, text } = file.added[i]!;
      const trimmed = text.trim();
      if (isTest && isAssertion(text)) addedAssertions++;
      if (isSelfAudit) continue;

      for (const secret of SECRET_PATTERNS) {
        if (secret.re.test(text) && !/mock|dummy|example|fake|test-key|placeholder/i.test(text)) {
          findings.push({
            rule: 'secret-leak',
            severity: 'blocker',
            file: norm,
            line,
            message: `Possible hardcoded secret (${secret.name}) detected in added code.`,
            excerpt: trimmed.slice(0, 80),
          });
        }
      }

      if (isTest && TEST_SKIP_RE.test(text)) {
        findings.push({
          rule: 'test-skip-added',
          severity: 'blocker',
          file: norm,
          line,
          message: 'Test skip directive added — could silently hide failing tests.',
          excerpt: trimmed.slice(0, 120),
        });
      }

      if (isTest && TEST_ONLY_RE.test(text)) {
        findings.push({
          rule: 'test-only-added',
          severity: 'blocker',
          file: norm,
          line,
          message: 'Focused `.only` test directive added — disables all sibling tests.',
          excerpt: trimmed.slice(0, 120),
        });
      }

      if (!isTest && LINT_SUPPRESS_RE.test(text)) {
        findings.push({
          rule: 'type-or-lint-suppression',
          severity: 'warning',
          file: norm,
          line,
          message: 'Type/lint suppression comment added (`@ts-ignore` / `eslint-disable` / `type: ignore`).',
          excerpt: trimmed.slice(0, 120),
        });
      }

      if (!isTest && EMPTY_CATCH_SINGLE_RE.test(text)) {
        findings.push({
          rule: 'empty-catch-block',
          severity: 'warning',
          file: norm,
          line,
          message: 'Silent empty catch/except block swallows errors without logging or handling.',
          excerpt: trimmed.slice(0, 120),
        });
      }

      if (PLACEHOLDER_SLOP_RE.test(text)) {
        findings.push({
          rule: 'placeholder-slop',
          severity: 'blocker',
          file: norm,
          line,
          message: 'Incomplete placeholder or truncated code comment detected.',
          excerpt: trimmed.slice(0, 120),
        });
      }

      if (!isTest && DEBUG_TRACE_RE.test(text)) {
        findings.push({
          rule: 'debug-breakpoint',
          severity: 'warning',
          file: norm,
          line,
          message: 'Debugger breakpoint left in production code.',
          excerpt: trimmed.slice(0, 120),
        });
      }

      if (!isTest && DANGEROUS_EXEC_RE.test(text)) {
        findings.push({
          rule: 'dangerous-pattern',
          severity: 'warning',
          file: norm,
          line,
          message: 'Potentially unsafe dynamic execution or shell pattern introduced.',
          excerpt: trimmed.slice(0, 120),
        });
      }
    }

    if (isTest && removedAssertions >= 2 && addedAssertions < removedAssertions) {
      findings.push({
        rule: 'assertions-weakened',
        severity: 'blocker',
        file: norm,
        line: null,
        message: `Test assertions dropped (${removedAssertions} removed vs ${addedAssertions} added) — verify failures were not hidden.`,
      });
    }
  }

  if (codeFilesChanged > 0 && addedLines >= 40 && testFilesChanged === 0) {
    findings.push({
      rule: 'no-tests-updated',
      severity: 'warning',
      file: fileEntries.find((f) => isCodeFile(f.path))?.path || '.',
      line: null,
      message: `${addedLines} production lines added across ${codeFilesChanged} code file(s) with 0 test files updated.`,
    });
  }

  if (meta.truncated) {
    findings.push({
      rule: 'patch-truncated',
      severity: 'warning',
      file: '.',
      line: null,
      message: 'The patch was truncated. Line counts and content checks cover only the visible prefix. Review the remaining changes.',
    });
  }

  const blockers = findings.filter((f) => f.severity === 'blocker').length;
  const warnings = findings.filter((f) => f.severity === 'warning').length;
  const score = Math.max(0, 100 - blockers * 28 - warnings * 8);
  const verdict: PatchAuditReport['verdict'] =
    blockers > 0 ? 'FAIL' : warnings > 0 ? 'WARN' : 'PASS';

  return {
    isGit: meta.isGit ?? true,
    workspacePath: meta.workspacePath ?? null,
    baseRef: meta.baseRef ?? null,
    verdict,
    score,
    stats: {
      filesChanged: fileEntries.length,
      addedLines,
      removedLines,
      codeFilesChanged,
      testFilesChanged,
      untrackedFiles: untracked.length,
    },
    findings,
    files: fileEntries,
    patch,
    truncated: Boolean(meta.truncated),
  };
}

function parseNameStatus(output: string): { path: string; status: string; from?: string }[] {
  const names = output.split('\0');
  const files: { path: string; status: string; from?: string }[] = [];
  for (let i = 0; i < names.length && names[i]; ) {
    const status = names[i++]!;
    const previous = names[i++]!;
    const moved = /^[RC]/.test(status);
    const file = moved ? names[i++]! : previous;
    files.push({ path: file, status, ...(moved ? { from: previous } : {}) });
  }
  return files;
}

const diffArgs = ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '--find-renames'];

export async function snapshotAuditFiles(dir: string, base: string, tree: string, env: NodeJS.ProcessEnv) {
  const output = await git(dir, [...diffArgs, '--relative', '--name-status', '-z', base, tree, '--', '.'], env);
  return parseNameStatus(output);
}

export async function auditWorkspacePatch(
  workspacePath: string,
  options: { baseRef?: string | null; maxPatchBytes?: number } = {},
): Promise<PatchAuditReport> {
  const dir = path.resolve(workspacePath);
  let root: string | null = null;
  try {
    root = (await git(dir, ['rev-parse', '--show-toplevel'])).trimEnd();
  } catch {
    return auditUnifiedDiff('', [], { isGit: false, workspacePath: dir, baseRef: null });
  }
  if (!root) {
    return auditUnifiedDiff('', [], { isGit: false, workspacePath: dir, baseRef: null });
  }

  let base: string;
  const requestedBase = options.baseRef?.trim() || null;
  if (requestedBase) {
    base = (await git(dir, ['rev-parse', '--verify', `${requestedBase}^{commit}`])).trim();
  } else {
    try {
      base = (await git(dir, ['rev-parse', '--verify', 'HEAD'])).trim();
    } catch {
      base = (await execOk('git', ['mktree'], { cwd: dir, input: '' })).trim();
    }
  }

  const untrackedRaw = await git(dir, [
    'ls-files',
    '--others',
    '--exclude-standard',
    '-z',
    '--',
    '.',
    ...gitExclusions,
  ]);
  const untrackedFiles = untrackedRaw.split('\0').filter(Boolean);

  const maxBytes = options.maxPatchBytes ?? 256 * 1024;
  const tempRoot = path.join(os.tmpdir(), 'shift-audit-tmp');
  await mkdir(tempRoot, { recursive: true });
  const { files, patch, truncated } = await withGitSnapshot(dir, base, tempRoot, async (tree, _temp, env) => {
    const fileList = await snapshotAuditFiles(dir, base, tree, env);
    const fullPatch = await git(dir, [...diffArgs, '--relative', base, tree, '--', '.'], env);
    if (Buffer.byteLength(fullPatch, 'utf8') <= maxBytes)
      return { files: fileList, patch: fullPatch, truncated: false };
    // Buffer.write stops before a partial UTF-8 character. Keep the marker outside the budget.
    const prefix = Buffer.alloc(Math.max(0, maxBytes));
    const written = prefix.write(fullPatch, 'utf8');
    const clipped = prefix.toString('utf8', 0, written) + '\n... [diff truncated]\n';
    return { files: fileList, patch: clipped, truncated: true };
  });

  return auditUnifiedDiff(patch, files, {
    isGit: true,
    workspacePath: dir,
    baseRef: requestedBase ?? base.slice(0, 10),
    untrackedFiles,
    truncated,
  });
}

export function formatPatchAuditMarkdown(report: PatchAuditReport): string {
  if (!report.isGit) {
    return '## Shift Patch Audit\n\nTarget directory is not a Git repository.';
  }
  const blockers = report.findings.filter((f) => f.severity === 'blocker');
  const warnings = report.findings.filter((f) => f.severity === 'warning');
  const lines: string[] = [
    `## Shift Anti-Cheat Patch Audit — **${report.verdict}** (${report.score}/100)`,
    '',
    `- **Files changed**: ${report.stats.filesChanged} (${report.stats.codeFilesChanged} code, ${report.stats.testFilesChanged} test) · **+${report.stats.addedLines} / -${report.stats.removedLines}**`,
    ...(report.baseRef ? [`- **Baseline**: \`${report.baseRef}\``] : []),
    `- **Findings**: ${blockers.length} blocker(s), ${warnings.length} warning(s)`,
  ];

  if (report.findings.length === 0) {
    lines.push('', 'Zero anti-cheat or static slop findings detected.');
  } else {
    lines.push('');
    for (const f of report.findings) {
      const loc = f.line ? `${f.file}:${f.line}` : f.file;
      const badge = f.severity === 'blocker' ? '[BLOCKER]' : '[WARN]';
      lines.push(`- **${badge} \`${f.rule}\`** (\`${loc}\`): ${f.message}${f.excerpt ? ` — \`${f.excerpt}\`` : ''}`);
    }
  }

  return lines.join('\n');
}
