import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ApprovalPolicy } from './protocol.js';

export type CommandRisk = 'read' | 'safe-dev' | 'write' | 'dangerous';

export type PermissionRuleEffect = 'allow' | 'ask' | 'deny';
export type PermissionRuleScope = 'workspace' | 'global';

export interface PermissionRule {
  id: string;
  effect: PermissionRuleEffect;
  pattern: string;
  scope: PermissionRuleScope;
  workspacePath?: string | null;
  createdAt: number;
}

export interface RiskAssessment {
  risk: CommandRisk;
  reason?: string;
}

export interface ApprovalDecision {
  autoAllow: boolean;
  denied?: boolean;
  risk: CommandRisk;
  reason?: string;
  matchedRule?: PermissionRule;
}

const SENSITIVE_ENV_RE =
  /(?:_API_KEY|_SECRET|_TOKEN|_PASSWORD|_PASSWD|_CREDENTIAL|_PRIVATE_KEY|^OPENAI_|^ANTHROPIC_|^GEMINI_|^GOOGLE_API|^DEEPSEEK_|^OPENCODE_|^GH_TOKEN$|^GITHUB_TOKEN$|^GITLAB_TOKEN$|^AWS_SECRET|^AWS_SESSION_TOKEN$|^STRIPE_|^NPM_TOKEN$|^HF_TOKEN$|^HUGGING_FACE|^CLAUDECODE$)/i;

const SHELL_WRAPPERS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish', 'cmd', 'powershell', 'pwsh']);

const SAFE_COMMAND_WRAPPERS = new Set(['time', 'nohup', 'nice', 'timeout', 'stdbuf']);

const SAFE_LEADING_ENV_KEYS = new Set([
  'NODE_ENV',
  'CI',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'TERM',
  'NO_COLOR',
  'FORCE_COLOR',
  'CLICOLOR',
  'DEBUG',
  'TZ',
  'RUST_BACKTRACE',
  'RUST_LOG',
  'PYTHONDONTWRITEBYTECODE',
  'PYTHONUNBUFFERED',
  'GOFLAGS',
  'CGO_ENABLED',
  'CARGO_TERM_COLOR',
  'VITEST',
  'JEST_WORKER_ID',
]);

const UNSAFE_RULE_PROGRAMS = new Set([
  ...SHELL_WRAPPERS,
  'rm',
  'rmdir',
  'del',
  'erase',
  'mv',
  'chmod',
  'chown',
  'xargs',
  'watch',
  'setsid',
  'flock',
  'env',
  'eval',
  'exec',
  'sudo',
  'su',
  'doas',
  'runas',
  'pkexec',
  'dd',
  'mkfs',
  'shred',
  'ssh',
  'scp',
  'sftp',
  'nc',
  'ncat',
  'netcat',
]);

const GENERIC_INTERPRETERS = new Set(['node', 'python', 'python3', 'py', 'ruby', 'perl', 'php', 'lua', 'deno', 'bun']);

const UNSAFE_GIT_RULE_SUBCOMMANDS = new Set([
  'push',
  'reset',
  'clean',
  'rebase',
  'filter-branch',
  'filter-repo',
  'config',
  'remote',
  'gc',
]);

const SENSITIVE_DOTENV_SAFE = new Set([
  '.env.example',
  '.env.sample',
  '.env.template',
  '.env.dist',
  '.env.defaults',
]);

const SENSITIVE_FILENAMES = new Set([
  '.npmrc',
  '.pypirc',
  '.netrc',
  '.git-credentials',
  'authorized_keys',
  'credentials.json',
  'secrets.json',
  'secrets.yaml',
  'secrets.yml',
]);

const ALWAYS_DANGEROUS_PROGRAMS = new Set([
  'sudo',
  'su',
  'doas',
  'runas',
  'pkexec',
  'mkfs',
  'mkfs.ext4',
  'mkfs.xfs',
  'mkfs.btrfs',
  'mkfs.vfat',
  'dd',
  'fdisk',
  'parted',
  'diskpart',
  'format',
  'shred',
  'wipefs',
  'systemctl',
  'service',
  'launchctl',
  'shutdown',
  'reboot',
  'poweroff',
  'halt',
  'init',
  'killall',
  'pkill',
  'reg',
  'regedit',
  'sc',
  'netsh',
  'iptables',
  'ip6tables',
  'ufw',
  'crontab',
  'ssh',
  'scp',
  'sftp',
  'nc',
  'ncat',
  'netcat',
  'telnet',
]);

const DANGEROUS_SHELL_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /\brm\s+(?:-[a-z]*[rf][a-z]*\s+|--(?:recursive|force)\s+)*(?:\/|~|\.\.|-[a-z]*r)/i, reason: '包含递归或强制删除指令 (rm -rf)' },
  { re: /\brm\s+-[a-z]*r[a-z]*\b/i, reason: '包含递归删除指令 (rm -r)' },
  { re: /\b(?:rmdir|rd)\s+\/[sq]/i, reason: '包含强制删除目录指令' },
  { re: /\bdel\s+\/[fqsa]/i, reason: '包含强制删除文件指令' },
  { re: /\bRemove-Item\b[^\n]*-(?:Recurse|Force)/i, reason: '包含 PowerShell 强制递归删除' },
  { re: /\bgit\s+push\b[^\n]*(?:--force|-f\b|--mirror|--delete)/i, reason: '包含强制推送或删除远程分支 (git push --force)' },
  { re: /\bgit\s+reset\s+--hard\b/i, reason: '包含硬重置工作区 (git reset --hard)' },
  { re: /\bgit\s+clean\s+-[a-z]*f/i, reason: '包含清理未追踪文件 (git clean -f)' },
  { re: /\bgit\s+(?:filter-branch|filter-repo)\b/i, reason: '包含重写 Git 历史指令' },
  { re: /\b(?:sudo|su|doas|runas|pkexec)\b/i, reason: '包含提权命令 (sudo/su)' },
  { re: /\b(?:curl|wget|Invoke-WebRequest|iwr)\b[^\n]*\|\s*(?:sh|bash|zsh|pwsh|powershell|python|node)\b/i, reason: '包含下载并直接管道执行脚本' },
  { re: /\b(?:Invoke-Expression|iex)\b/i, reason: '包含 PowerShell 动态执行 (iex)' },
  { re: /\b(?:mkfs|dd\s+if=|fdisk|diskpart|format\s+[a-z]:|shred|shutdown|reboot|poweroff)\b/i, reason: '包含高危系统/磁盘操作' },
  { re: /\bchmod\s+(?:-R\s+)?0?777\b/i, reason: '包含高危权限放开 (chmod 777)' },
  { re: /\bchown\s+-R\b/i, reason: '包含递归变更文件归属 (chown -R)' },
  { re: /(?:^|[\s"'`])(?:\/etc\/|\/usr\/|\/bin\/|\/sbin\/|\/root\/|~\/\.ssh|~\/\.aws|c:\\windows|c:\\program files)/i, reason: '试图访问敏感系统或凭据目录' },
  { re: /(?:^|\s)>(?:>)?\s*(?:\/dev\/|\/etc\/|\.\.\/)/i, reason: '包含重定向写入系统或工作区外路径' },
];

const READ_ONLY_PROGRAMS = new Set([
  'pwd',
  'ls',
  'dir',
  'cat',
  'head',
  'tail',
  'wc',
  'stat',
  'file',
  'which',
  'where',
  'rg',
  'grep',
  'tree',
  'realpath',
  'dirname',
  'basename',
  'echo',
  'sort',
  'uniq',
  'cut',
  'tr',
  'diff',
]);

const GIT_READ_SUBCOMMANDS = new Set([
  'status',
  'diff',
  'log',
  'show',
  'rev-parse',
  'ls-files',
  'ls-tree',
  'describe',
  'shortlog',
  'blame',
  'grep',
]);

const SAFE_PKG_SCRIPTS = new Set([
  'test',
  't',
  'build',
  'lint',
  'typecheck',
  'check',
  'verify',
  'format:check',
  'fmt:check',
]);

function normalizeProgram(program: string): string {
  const base = path.basename(String(program || '').trim()).toLowerCase();
  return base.replace(/\.(?:exe|cmd|bat|com|ps1)$/i, '');
}

function normalizeWorkspaceKey(workspacePath?: string | null): string | null {
  if (!workspacePath || !workspacePath.trim()) return null;
  let resolved = path.resolve(workspacePath.trim());
  try {
    resolved = fs.realpathSync.native(resolved);
  } catch {
    // Path may not exist yet (e.g. unit test fixtures); fall back to path.resolve.
  }
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function isSensitiveWorkspacePath(relPath: string): boolean {
  const normalized = String(relPath || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!normalized) return false;
  const parts = normalized.split('/').filter(Boolean);
  const base = (parts.at(-1) || '').toLowerCase();
  if (!base) return false;

  if (base === '.env' || base.startsWith('.env.')) {
    return !SENSITIVE_DOTENV_SAFE.has(base);
  }
  if (SENSITIVE_FILENAMES.has(base)) return true;
  if (/\.(?:pem|key|p12|pfx|jks|keystore|kdbx)$/i.test(base)) return true;
  if (/^id_(?:rsa|ed25519|ecdsa|dsa)(?:\.|$)/i.test(base)) return true;
  if (/^service[-_]?account.*\.json$/i.test(base)) return true;
  if (parts.some((p) => p.toLowerCase() === '.ssh' || p.toLowerCase() === '.aws')) return true;
  if (normalized.toLowerCase().endsWith('.docker/config.json')) return true;
  return false;
}

/**
 * Tokenize a single shell segment respecting single/double quotes and backslash escapes.
 * Returns null if quotes are unclosed.
 */
function tokenizeSegment(seg: string): string[] | null {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let hasToken = false;

  for (let i = 0; i < seg.length; i++) {
    const ch = seg[i]!;
    if (quote === "'") {
      if (ch === "'") quote = null;
      else current += ch;
      continue;
    }
    if (quote === '"') {
      if (ch === '\\' && i + 1 < seg.length) {
        current += seg[++i]!;
      } else if (ch === '"') {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '\\' && i + 1 < seg.length) {
      current += seg[++i]!;
      hasToken = true;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      hasToken = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (hasToken) {
        tokens.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }
    current += ch;
    hasToken = true;
  }
  if (quote !== null) return null;
  if (hasToken) tokens.push(current);
  return tokens;
}

/**
 * Quote-aware splitter for compound shell commands (`&&`, `||`, `;`, `|`, `\n`).
 * Returns null if the command contains subshells, command substitutions, redirects,
 * background operators, or unbalanced quotes so callers fall back to conservative handling.
 */
export function splitCompoundShellSegments(cmdString: string): string[] | null {
  const src = String(cmdString || '').trim();
  if (!src) return [];

  const segments: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    const next = i + 1 < src.length ? src[i + 1]! : '';

    if (quote === "'") {
      if (ch === "'") quote = null;
      cur += ch;
      continue;
    }
    if (quote === '"') {
      if (ch === '\\' && i + 1 < src.length) {
        cur += ch + next;
        i++;
        continue;
      }
      if (ch === '`' || (ch === '$' && next === '(')) return null;
      if (ch === '"') quote = null;
      cur += ch;
      continue;
    }

    if (ch === '\\' && i + 1 < src.length) {
      cur += ch + next;
      i++;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      cur += ch;
      continue;
    }
    // Reject command substitution, subshells, process substitution, and redirections
    if (ch === '`' || ch === '(' || ch === ')' || ch === '>' || ch === '<') {
      return null;
    }
    if (ch === '&' && next === '&') {
      if (cur.trim()) segments.push(cur.trim());
      cur = '';
      i++;
      continue;
    }
    if (ch === '&') {
      // Background execution `&`
      return null;
    }
    if (ch === '|' && next === '|') {
      if (cur.trim()) segments.push(cur.trim());
      cur = '';
      i++;
      continue;
    }
    if (ch === '|' || ch === ';' || ch === '\n' || ch === '\r') {
      if (cur.trim()) segments.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }

  if (quote !== null) return null;
  if (cur.trim()) segments.push(cur.trim());
  return segments;
}

/**
 * Strip safe leading wrappers (`timeout`, `time`, `nice`, `nohup`, `stdbuf`) and
 * leading environment assignments (`NODE_ENV=test ...`).
 * When `stripAnyEnv` is true (used for `deny`/`ask` checks), ANY `KEY=VAL` assignment is stripped
 * so malicious env prefixes cannot evade deny/ask rules.
 */
export function unwrapCommandTokens(
  tokens: string[],
  options: { stripAnyEnv?: boolean } = {},
): { program: string; args: string[]; strippedUnsafeEnv: boolean } | null {
  let idx = 0;
  let strippedUnsafeEnv = false;

  // 1. Leading KEY=VALUE env assignments
  while (idx < tokens.length) {
    const tok = tokens[idx]!;
    const eq = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(tok);
    if (!eq) break;
    const key = eq[1]!;
    if (options.stripAnyEnv) {
      idx++;
      continue;
    }
    if (SAFE_LEADING_ENV_KEYS.has(key)) {
      idx++;
      continue;
    }
    strippedUnsafeEnv = true;
    break;
  }

  // 2. Leading safe command wrappers (timeout, time, nice, nohup, stdbuf)
  let guard = 0;
  while (idx < tokens.length && guard < 6) {
    guard++;
    const prog = normalizeProgram(tokens[idx]!);
    if (!SAFE_COMMAND_WRAPPERS.has(prog)) break;
    if (prog === 'time' || prog === 'nohup') {
      idx++;
      while (idx < tokens.length && tokens[idx]!.startsWith('-')) {
        if (tokens[idx] === '--') {
          idx++;
          break;
        }
        idx++;
      }
      continue;
    }
    if (prog === 'nice') {
      idx++;
      while (idx < tokens.length && tokens[idx]!.startsWith('-')) {
        const flag = tokens[idx]!;
        idx++;
        if ((flag === '-n' || flag === '--adjustment') && idx < tokens.length) idx++;
      }
      continue;
    }
    if (prog === 'timeout') {
      idx++;
      while (idx < tokens.length && tokens[idx]!.startsWith('-')) {
        const flag = tokens[idx]!;
        idx++;
        if ((flag === '-s' || flag === '-k' || flag === '--signal' || flag === '--kill-after') && idx < tokens.length) {
          idx++;
        }
      }
      // Next positional token is the duration (e.g. `30`, `30s`, `2m`)
      if (idx < tokens.length && /^\d+(?:\.\d+)?[smhd]?$/i.test(tokens[idx]!)) {
        idx++;
      }
      continue;
    }
    if (prog === 'stdbuf') {
      idx++;
      while (idx < tokens.length && tokens[idx]!.startsWith('-')) {
        const flag = tokens[idx]!;
        idx++;
        if (['-i', '-o', '-e', '--input', '--output', '--error'].includes(flag) && idx < tokens.length) {
          idx++;
        }
      }
      continue;
    }
  }

  if (idx >= tokens.length) return null;
  return {
    program: tokens[idx]!,
    args: tokens.slice(idx + 1),
    strippedUnsafeEnv,
  };
}

function escapesWorkspace(arg: string, workspaceRoot?: string | null): string | null {
  if (!arg || arg.startsWith('-')) return null;
  const trimmed = arg.trim();
  if (/^(?:\/etc|\/usr|\/bin|\/sbin|\/var|\/root|~\/\.ssh|~\/\.aws|c:\\windows)/i.test(trimmed)) {
    return `参数指向敏感系统目录: ${trimmed.slice(0, 60)}`;
  }
  if (/(?:^|[\\/])\.git(?:[\\/]|$)/i.test(trimmed)) {
    return `参数直接触及 .git 目录: ${trimmed.slice(0, 60)}`;
  }
  if (!workspaceRoot) return null;
  if (trimmed === '..' || trimmed.startsWith('../') || trimmed.startsWith('..\\') || trimmed.includes('/../') || trimmed.includes('\\..\\')) {
    const resolved = path.resolve(workspaceRoot, trimmed);
    const rel = path.relative(workspaceRoot, resolved);
    if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
      return `路径越出工作目录边界: ${trimmed.slice(0, 60)}`;
    }
  }
  if (path.isAbsolute(trimmed)) {
    const rel = path.relative(workspaceRoot, path.resolve(trimmed));
    if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
      if (!/^\/tmp(?:\/|$)/i.test(trimmed)) {
        return `绝对路径越出工作目录边界: ${trimmed.slice(0, 60)}`;
      }
    }
  }
  return null;
}

export function assessCommandRisk(
  program: string,
  args: string[] = [],
  workspaceRoot?: string | null,
): RiskAssessment {
  const unwrapped = unwrapCommandTokens([program, ...args.map((a) => String(a ?? ''))]);
  const effProgram = unwrapped ? unwrapped.program : program;
  const effArgs = unwrapped ? unwrapped.args : args.map((a) => String(a ?? ''));

  const prog = normalizeProgram(effProgram);
  const rawArgs = effArgs.map((a) => String(a ?? ''));
  const lowerArgs = rawArgs.map((a) => a.toLowerCase());

  if (ALWAYS_DANGEROUS_PROGRAMS.has(prog)) {
    return { risk: 'dangerous', reason: `高危系统/提权/远程命令: ${prog}` };
  }

  // Shell wrappers: inspect embedded command string carefully
  if (SHELL_WRAPPERS.has(prog)) {
    if (lowerArgs.some((a) => a === '-encodedcommand' || a === '-enc' || a === '-ec')) {
      return { risk: 'dangerous', reason: '编码后的 PowerShell 命令不可自动审批' };
    }
    const cFlagIdx = lowerArgs.findIndex((a) => a === '-c' || a === '-lc' || a === '/c' || a === '-command');
    if (cFlagIdx >= 0 && rawArgs[cFlagIdx + 1]) {
      const inner = rawArgs[cFlagIdx + 1]!;
      for (const rule of DANGEROUS_SHELL_PATTERNS) {
        if (rule.re.test(inner)) {
          return { risk: 'dangerous', reason: rule.reason };
        }
      }
      if (/(?:^|\s)\.\.[\\/]/.test(inner)) {
        return { risk: 'dangerous', reason: 'Shell 脚本包含上级目录越界路径 (../)' };
      }
      const innerSegs = splitCompoundShellSegments(inner);
      if (innerSegs && innerSegs.length > 0) {
        let worst: RiskAssessment = { risk: 'read' };
        for (const seg of innerSegs) {
          const toks = tokenizeSegment(seg);
          if (!toks || toks.length === 0) return { risk: 'write', reason: 'Shell 包装命令' };
          const assessed = assessCommandRisk(toks[0]!, toks.slice(1), workspaceRoot);
          if (RISK_RANK[assessed.risk] > RISK_RANK[worst.risk]) worst = assessed;
          if (worst.risk === 'dangerous') return worst;
        }
        return worst;
      }
      return { risk: 'write', reason: 'Shell 包装命令' };
    }
    const joined = rawArgs.join(' ');
    for (const rule of DANGEROUS_SHELL_PATTERNS) {
      if (rule.re.test(joined)) {
        return { risk: 'dangerous', reason: rule.reason };
      }
    }
    if (/(?:^|\s)\.\.[\\/]/.test(joined)) {
      return { risk: 'dangerous', reason: 'Shell 脚本包含上级目录越界路径 (../)' };
    }
    return { risk: 'write', reason: 'Shell 包装命令' };
  }

  // Destructive file deletion
  if (prog === 'rm') {
    if (lowerArgs.some((a) => a === '--recursive' || a === '--force' || /^-[a-z]*[rf]/.test(a))) {
      return { risk: 'dangerous', reason: '包含递归或强制删除参数 (rm -r/-f)' };
    }
  }
  if (prog === 'rmdir' || prog === 'del' || prog === 'erase') {
    if (lowerArgs.some((a) => /^\/[sqf]/i.test(a))) {
      return { risk: 'dangerous', reason: `包含强制删除参数 (${prog})` };
    }
  }
  if (prog === 'chmod' && lowerArgs.some((a) => a === '-r' || a.includes('777'))) {
    return { risk: 'dangerous', reason: '包含高危权限修改 (chmod)' };
  }
  if (prog === 'chown' && lowerArgs.includes('-r')) {
    return { risk: 'dangerous', reason: '包含递归修改归属 (chown -R)' };
  }
  if (prog === 'rsync' && rawArgs.some((a) => a.includes(':'))) {
    return { risk: 'dangerous', reason: '包含远程主机 rsync 传输' };
  }

  // Check path escapes on non-URL args
  for (const arg of rawArgs) {
    if (/^https?:\/\//i.test(arg)) continue;
    const escape = escapesWorkspace(arg, workspaceRoot);
    if (escape) return { risk: 'dangerous', reason: escape };
  }

  // Git commands
  if (prog === 'git') {
    const subIdx = lowerArgs.findIndex((a) => !a.startsWith('-'));
    const sub = subIdx >= 0 ? lowerArgs[subIdx]! : '';
    const rest = subIdx >= 0 ? lowerArgs.slice(subIdx + 1) : [];
    if (sub === 'push' && rest.some((a) => a === '-f' || a === '--force' || a === '--force-with-lease' || a === '--mirror' || a === '--delete')) {
      return { risk: 'dangerous', reason: '强制推送或删除远程分支 (git push --force)' };
    }
    if (sub === 'reset' && rest.includes('--hard')) {
      return { risk: 'dangerous', reason: '硬重置工作区会丢失未提交改动 (git reset --hard)' };
    }
    if (sub === 'clean' && rest.some((a) => /^-[a-z]*f/.test(a) || a === '--force')) {
      return { risk: 'dangerous', reason: '强制清理未追踪文件 (git clean -f)' };
    }
    if (sub === 'filter-branch' || sub === 'filter-repo') {
      return { risk: 'dangerous', reason: '重写 Git 历史' };
    }
    if (sub === 'branch' && rest.some((a) => a === '-d' || a === '-D' || a === '--delete')) {
      return { risk: 'dangerous', reason: '删除 Git 分支' };
    }
    if (sub === 'checkout' && rest.includes('--') && rest.includes('.')) {
      return { risk: 'dangerous', reason: '丢弃工作区全部改动 (git checkout -- .)' };
    }
    if (GIT_READ_SUBCOMMANDS.has(sub)) return { risk: 'read' };
    if ((sub === 'branch' || sub === 'tag') && (rest.length === 0 || rest.every((a) => a === '-a' || a === '-l' || a === '--list' || a === '-v' || a === '--show-current'))) {
      return { risk: 'read' };
    }
    return { risk: 'write' };
  }

  // Read-only inspection tools
  if (READ_ONLY_PROGRAMS.has(prog)) return { risk: 'read' };
  if (prog === 'find') {
    if (lowerArgs.some((a) => ['-exec', '-execdir', '-ok', '-okdir', '-delete', '-fprint', '-fprintf'].includes(a))) {
      return { risk: 'dangerous', reason: 'find 命令包含执行或删除动作' };
    }
    return { risk: 'read' };
  }

  // Safe dev/test/build runners
  if (prog === 'npm' || prog === 'pnpm' || prog === 'yarn' || prog === 'bun') {
    const first = lowerArgs[0] || '';
    const second = lowerArgs[1] || '';
    if (first === 'publish' || first === 'login' || first === 'adduser') {
      return { risk: 'dangerous', reason: `包含发布/鉴权操作 (${prog} ${first})` };
    }
    if (SAFE_PKG_SCRIPTS.has(first) || (first === 'run' && SAFE_PKG_SCRIPTS.has(second))) {
      return { risk: 'safe-dev' };
    }
    return { risk: 'write' };
  }
  if (prog === 'npx' || prog === 'pnpx') {
    const tool = lowerArgs.find((a) => !a.startsWith('-')) || '';
    if (['vitest', 'jest', 'tsc', 'eslint', 'prettier', 'mocha', 'ava'].includes(tool)) {
      return { risk: 'safe-dev' };
    }
    return { risk: 'write' };
  }
  if (prog === 'node') {
    if (lowerArgs.includes('--test') || lowerArgs.includes('--check') || lowerArgs.includes('-v') || lowerArgs.includes('--version')) {
      return { risk: 'safe-dev' };
    }
    return { risk: 'write' };
  }
  if (prog === 'pytest' || prog === 'py.test' || prog === 'vitest' || prog === 'jest' || prog === 'tsc' || prog === 'eslint' || prog === 'ctest' || prog === 'mypy' || prog === 'flake8') {
    return { risk: 'safe-dev' };
  }
  if (prog === 'ruff') {
    if (['check', 'version'].includes(lowerArgs[0] || '') || (lowerArgs[0] === 'format' && lowerArgs.includes('--check'))) {
      return { risk: 'safe-dev' };
    }
    return { risk: 'write' };
  }
  if (prog === 'uv' || prog === 'poetry') {
    if (lowerArgs[0] === 'run' && ['pytest', 'mypy', 'ruff', 'flake8', 'python', 'python3'].includes(lowerArgs[1] || '')) {
      if (lowerArgs[1] === 'python' || lowerArgs[1] === 'python3') {
        if (lowerArgs[2] === '-m' && ['pytest', 'unittest', 'py_compile', 'mypy', 'ruff', 'flake8'].includes(lowerArgs[3] || '')) {
          return { risk: 'safe-dev' };
        }
        return { risk: 'write' };
      }
      return { risk: 'safe-dev' };
    }
    return { risk: 'write' };
  }
  if (prog === 'docker') {
    if (['ps', 'images', 'version', 'info', 'inspect', 'stats', 'logs'].includes(lowerArgs[0] || '')) {
      return { risk: 'read' };
    }
    return { risk: 'write' };
  }
  if (prog === 'python' || prog === 'python3' || prog === 'py') {
    if (lowerArgs[0] === '-m' && ['pytest', 'unittest', 'py_compile', 'mypy', 'ruff', 'flake8'].includes(lowerArgs[1] || '')) {
      return { risk: 'safe-dev' };
    }
    if (lowerArgs[0] === '--version' || lowerArgs[0] === '-v') return { risk: 'read' };
    return { risk: 'write' };
  }
  if (prog === 'go') {
    if (['test', 'vet', 'build', 'list', 'version', 'doc'].includes(lowerArgs[0] || '')) {
      return { risk: 'safe-dev' };
    }
    return { risk: 'write' };
  }
  if (prog === 'cargo') {
    if (lowerArgs[0] === 'publish' || lowerArgs[0] === 'login') {
      return { risk: 'dangerous', reason: `包含发布操作 (cargo ${lowerArgs[0]})` };
    }
    if (['test', 'check', 'clippy', 'build', 'metadata'].includes(lowerArgs[0] || '')) {
      return { risk: 'safe-dev' };
    }
    return { risk: 'write' };
  }
  if (prog === 'mvn' || prog === 'gradle' || prog === 'gradlew') {
    if (lowerArgs.some((a) => ['test', 'check', 'verify', 'compile', 'compilejava', 'testclasses'].includes(a)) && !lowerArgs.includes('publish')) {
      return { risk: 'safe-dev' };
    }
    return { risk: 'write' };
  }
  if (prog === 'cmake' || prog === 'make') {
    if (lowerArgs.includes('install')) return { risk: 'write' };
    return { risk: 'safe-dev' };
  }

  return { risk: 'write' };
}

const RISK_RANK: Record<CommandRisk, number> = {
  read: 0,
  'safe-dev': 1,
  write: 2,
  dangerous: 3,
};

export function assessShellStringRisk(cmdString: string, workspaceRoot?: string | null): RiskAssessment {
  const trimmed = String(cmdString || '').trim();
  if (!trimmed) return { risk: 'write' };
  for (const rule of DANGEROUS_SHELL_PATTERNS) {
    if (rule.re.test(trimmed)) return { risk: 'dangerous', reason: rule.reason };
  }
  const segments = splitCompoundShellSegments(trimmed);
  if (segments && segments.length > 0) {
    let worst: RiskAssessment = { risk: 'read' };
    for (const seg of segments) {
      const tokens = tokenizeSegment(seg);
      if (!tokens || tokens.length === 0) return { risk: 'write', reason: 'Shell 命令解析保守降级' };
      const assessed = assessCommandRisk(tokens[0]!, tokens.slice(1), workspaceRoot);
      if (RISK_RANK[assessed.risk] > RISK_RANK[worst.risk]) {
        worst = assessed;
      }
      if (worst.risk === 'dangerous') return worst;
    }
    return worst;
  }
  return assessCommandRisk('bash', ['-c', trimmed], workspaceRoot);
}

/**
 * Suggest a safe persistent permission rule (Claude Code / Codex execpolicy style)
 * for a non-dangerous command. Returns null for dangerous commands, shell wrappers,
 * destructive binaries, or unconstrained generic interpreters.
 */
export function suggestCommandRule(
  program: string,
  args: string[] = [],
  risk: CommandRisk = 'write',
): string | null {
  if (risk === 'dangerous' || risk === 'read') return null;
  const unwrapped = unwrapCommandTokens([program, ...args.map((a) => String(a ?? ''))]);
  if (!unwrapped || unwrapped.strippedUnsafeEnv) return null;

  const prog = normalizeProgram(unwrapped.program);
  if (!prog || UNSAFE_RULE_PROGRAMS.has(prog) || ALWAYS_DANGEROUS_PROGRAMS.has(prog)) {
    return null;
  }
  const rawArgs = unwrapped.args.map((a) => a.trim()).filter(Boolean);
  const safeToken = (tok: string | undefined) => !!tok && /^[A-Za-z0-9._:@/-]+$/.test(tok) && !tok.startsWith('-');

  if (prog === 'npm' || prog === 'pnpm' || prog === 'yarn' || prog === 'bun') {
    const first = rawArgs[0];
    const second = rawArgs[1];
    if (!safeToken(first)) return null;
    if (['publish', 'login', 'adduser', 'exec', 'dlx'].includes(first!.toLowerCase())) return null;
    if (first!.toLowerCase() === 'run' && safeToken(second)) {
      return `run_command(${prog} run ${second} *)`;
    }
    return `run_command(${prog} ${first} *)`;
  }

  if (prog === 'git') {
    const sub = rawArgs.find((a) => !a.startsWith('-'));
    if (!safeToken(sub)) return null;
    if (UNSAFE_GIT_RULE_SUBCOMMANDS.has(sub!.toLowerCase())) return null;
    return `run_command(git ${sub} *)`;
  }

  if (prog === 'cargo' || prog === 'go' || prog === 'docker' || prog === 'ruff' || prog === 'gh') {
    const sub = rawArgs[0];
    if (!safeToken(sub)) return null;
    if (['publish', 'login', 'run', 'exec'].includes(sub!.toLowerCase()) && prog !== 'go') {
      if (prog === 'docker' && (sub === 'run' || sub === 'exec')) return null;
      if (prog === 'cargo' && (sub === 'publish' || sub === 'login')) return null;
    }
    return `run_command(${prog} ${sub} *)`;
  }

  if (prog === 'uv' || prog === 'poetry') {
    if (rawArgs[0] === 'run' && safeToken(rawArgs[1])) {
      if (rawArgs[1] === 'python' || rawArgs[1] === 'python3') {
        if (rawArgs[2] === '-m' && safeToken(rawArgs[3])) {
          return `run_command(${prog} run ${rawArgs[1]} -m ${rawArgs[3]} *)`;
        }
        return null;
      }
      return `run_command(${prog} run ${rawArgs[1]} *)`;
    }
    if (safeToken(rawArgs[0]) && rawArgs[0] !== 'publish') {
      return `run_command(${prog} ${rawArgs[0]} *)`;
    }
    return null;
  }

  if (prog === 'npx' || prog === 'pnpx') {
    const tool = rawArgs.find((a) => !a.startsWith('-'));
    if (!safeToken(tool)) return null;
    return `run_command(${prog} ${tool} *)`;
  }

  if (prog === 'python' || prog === 'python3' || prog === 'py') {
    if (rawArgs[0] === '-m' && safeToken(rawArgs[1])) {
      return `run_command(${prog} -m ${rawArgs[1]} *)`;
    }
    return null;
  }

  if (prog === 'node') {
    if (rawArgs.includes('--test')) return 'run_command(node --test *)';
    return null;
  }

  if (GENERIC_INTERPRETERS.has(prog)) return null;

  return `run_command(${prog} *)`;
}

export function suggestShellCommandRule(cmdString: string, risk: CommandRisk = 'write'): string | null {
  if (risk === 'dangerous' || risk === 'read') return null;
  const segments = splitCompoundShellSegments(cmdString);
  if (!segments || segments.length !== 1) return null;
  const tokens = tokenizeSegment(segments[0]!);
  if (!tokens || tokens.length === 0) return null;
  return suggestCommandRule(tokens[0]!, tokens.slice(1), risk);
}

interface ParsedPattern {
  tool: 'run_command' | 'write_file' | 'read' | '*';
  specifier: string | null;
}

export function normalizePermissionPattern(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const match = /^([A-Za-z_*][A-Za-z0-9_*-]*)(?:\((.*)\))?$/.exec(trimmed);
  if (!match) return trimmed;
  const toolRaw = match[1]!.toLowerCase();
  const spec = match[2] !== undefined ? match[2].trim() : null;
  let tool: string;
  if (toolRaw === 'bash' || toolRaw === 'shell' || toolRaw === 'cmd' || toolRaw === 'run_command') {
    tool = 'run_command';
  } else if (toolRaw === 'write' || toolRaw === 'edit' || toolRaw === 'write_file') {
    tool = 'write_file';
  } else if (toolRaw === 'read' || toolRaw === 'read_file') {
    tool = 'read';
  } else {
    tool = toolRaw;
  }
  return spec !== null && spec.length > 0 ? `${tool}(${spec})` : tool;
}

function parsePermissionPattern(pattern: string): ParsedPattern | null {
  const normalized = normalizePermissionPattern(pattern);
  if (!normalized) return null;
  const match = /^([a-z_*][a-z0-9_*-]*)(?:\((.*)\))?$/.exec(normalized);
  if (!match) return null;
  const tool = match[1]!;
  if (tool !== 'run_command' && tool !== 'write_file' && tool !== 'read' && tool !== '*') {
    return null;
  }
  const spec = match[2] !== undefined ? match[2].trim() : null;
  return { tool, specifier: spec && spec.length > 0 ? spec : null };
}

function globToRegExp(glob: string, pathMode: boolean): RegExp {
  let out = '^';
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i]!;
    if (ch === '*') {
      if (pathMode && glob[i + 1] === '*') {
        // `**/` matches zero or more path segments
        if (glob[i + 2] === '/') {
          out += '(?:.*/)?';
          i += 2;
        } else {
          out += '.*';
          i++;
        }
      } else {
        out += pathMode ? '[^/]*' : '.*';
      }
    } else if (ch === '?') {
      out += pathMode ? '[^/]' : '.';
    } else {
      out += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  out += '$';
  return new RegExp(out, process.platform === 'win32' && pathMode ? 'i' : undefined);
}

/**
 * Match a single normalized command string against a Claude Code / Codex command specifier.
 * Supports:
 * - `npm run test *` or legacy `npm run test:*` (word-boundary prefix match: matches `npm run test` AND `npm run test --watch`, NOT `npm run testing`)
 * - `*` wildcard anywhere in the specifier
 */
function matchCommandSpecifier(specifier: string, candidate: string): boolean {
  const spec = specifier.trim();
  const cmd = candidate.trim();
  if (!spec || !cmd) return false;
  if (spec === '*') return true;

  // Legacy Claude Code colon prefix syntax: `git log:*` -> prefix `git log`
  if (spec.endsWith(':*') && !spec.slice(0, -2).includes('*')) {
    const prefix = spec.slice(0, -2).trim();
    return cmd === prefix || cmd.startsWith(prefix + ' ');
  }
  // Space-before-trailing-wildcard prefix syntax: `npm run test *` -> matches bare `npm run test` OR `npm run test ...`
  if (spec.endsWith(' *') && !spec.slice(0, -2).includes('*')) {
    const prefix = spec.slice(0, -2).trim();
    return cmd === prefix || cmd.startsWith(prefix + ' ');
  }
  return globToRegExp(spec, false).test(cmd);
}

function canonicalCommandFromTokens(tokens: string[], stripAnyEnv: boolean): string | null {
  const unwrapped = unwrapCommandTokens(tokens, { stripAnyEnv });
  if (!unwrapped) return null;
  if (!stripAnyEnv && unwrapped.strippedUnsafeEnv) return null;
  const prog = normalizeProgram(unwrapped.program);
  return [prog, ...unwrapped.args].join(' ').trim();
}

export function matchPermissionRule(
  pattern: string,
  target: {
    action: 'read' | 'write_file' | 'run_command' | 'other';
    commandText?: string;
    filePath?: string;
    effectForCompound?: PermissionRuleEffect;
  },
): boolean {
  const parsed = parsePermissionPattern(pattern);
  if (!parsed) return false;

  if (parsed.tool !== '*' && parsed.tool !== target.action) {
    return false;
  }
  if (!parsed.specifier) {
    return true;
  }

  if (target.action === 'write_file' || target.action === 'read') {
    const rel = String(target.filePath || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
    if (!rel) return false;
    const spec = parsed.specifier.replace(/\\/g, '/').replace(/^\.\//, '');
    return globToRegExp(spec, true).test(rel);
  }

  if (target.action === 'run_command') {
    const rawCmd = String(target.commandText || '').trim();
    if (!rawCmd) return false;

    const strictForAllow = target.effectForCompound === 'allow';
    const segments = splitCompoundShellSegments(rawCmd);

    if (!strictForAllow) {
      // For `deny` / `ask`, match against full command OR any segment (stripping ANY leading env vars/wrappers)
      if (matchCommandSpecifier(parsed.specifier, rawCmd)) return true;
      const checkSegs = (segs: string[] | null): boolean => {
        if (!segs || segs.length === 0) return false;
        for (const seg of segs) {
          if (matchCommandSpecifier(parsed.specifier!, seg)) return true;
          const toks = tokenizeSegment(seg);
          if (toks && toks.length > 0) {
            const canon = canonicalCommandFromTokens(toks, true);
            if (canon && matchCommandSpecifier(parsed.specifier!, canon)) return true;
            // Also inspect `bash -c "..."` / `pwsh -Command "..."` inner script for deny/ask
            const unwrapped = unwrapCommandTokens(toks, { stripAnyEnv: true });
            if (unwrapped && SHELL_WRAPPERS.has(normalizeProgram(unwrapped.program))) {
              const cIdx = unwrapped.args.findIndex((a) =>
                ['-c', '-lc', '/c', '-command'].includes(a.toLowerCase()),
              );
              if (cIdx >= 0 && unwrapped.args[cIdx + 1]) {
                const inner = unwrapped.args.slice(cIdx + 1).join(' ').trim();
                if (matchCommandSpecifier(parsed.specifier!, inner)) return true;
                const innerSegs = splitCompoundShellSegments(inner);
                if (innerSegs) {
                  for (const iseg of innerSegs) {
                    if (matchCommandSpecifier(parsed.specifier!, iseg)) return true;
                    const itoks = tokenizeSegment(iseg);
                    if (itoks && itoks.length > 0) {
                      const icanon = canonicalCommandFromTokens(itoks, true);
                      if (icanon && matchCommandSpecifier(parsed.specifier!, icanon)) return true;
                    }
                  }
                }
              }
            }
          }
        }
        return false;
      };
      if (checkSegs(segments)) return true;
      // Fallback when rawCmd couldn't split (e.g. contains `>` or `$()`)
      const rawToks = tokenizeSegment(rawCmd);
      if (rawToks && rawToks.length > 0) {
        const unwrapped = unwrapCommandTokens(rawToks, { stripAnyEnv: true });
        if (unwrapped && SHELL_WRAPPERS.has(normalizeProgram(unwrapped.program))) {
          const cIdx = unwrapped.args.findIndex((a) =>
            ['-c', '-lc', '/c', '-command'].includes(a.toLowerCase()),
          );
          if (cIdx >= 0 && unwrapped.args[cIdx + 1]) {
            const inner = unwrapped.args.slice(cIdx + 1).join(' ').trim();
            if (matchCommandSpecifier(parsed.specifier, inner)) return true;
          }
        }
      }
      return false;
    }

    // For `allow`: command MUST be cleanly splittable and EVERY non-read segment must match!
    if (!segments || segments.length === 0) return false;
    for (const seg of segments) {
      const toks = tokenizeSegment(seg);
      if (!toks || toks.length === 0) return false;
      const canon = canonicalCommandFromTokens(toks, false);
      if (!canon) return false;
      if (matchCommandSpecifier(parsed.specifier, canon)) continue;
      // Allow chaining with safe read-only pipe/filter steps (e.g. `npm test | head -n 50`)
      const segRisk = assessCommandRisk(toks[0]!, toks.slice(1));
      if (segRisk.risk === 'read') continue;
      return false;
    }
    return true;
  }

  return false;
}

export function scrubCommandEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) continue;
    if (SENSITIVE_ENV_RE.test(k)) continue;
    clean[k] = v;
  }
  return clean;
}

/**
 * Evaluate approval with strict Deny > Ask > Allow precedence:
 * 1. Explicit `deny` rules ALWAYS reject (never prompts, never bypassed).
 * 2. Hard `dangerous` guardrail ALWAYS blocks auto-allow (never bypassed by `allow` rule or `auto` policy).
 * 3. Explicit `ask` rules ALWAYS prompt (can override built-in read-only or session auto modes).
 * 4. Built-in safe read-only actions (`read` or `run_command` with `risk === 'read'`) auto-allow EVEN in `ask` mode.
 * 5. Explicit `allow` rules auto-allow matching commands / paths (including compound commands where every segment is allowed or read-only).
 * 6. Session approval policy fallback (`ask` / `auto-edit` / `auto`).
 */
export function evaluateApproval(params: {
  policy: ApprovalPolicy;
  action: 'read' | 'write_file' | 'run_command' | 'other';
  commandRisk?: CommandRisk;
  riskReason?: string;
  commandText?: string;
  filePath?: string;
  rules?: PermissionRule[];
}): ApprovalDecision {
  const risk: CommandRisk = params.commandRisk ?? (params.action === 'read' ? 'read' : 'write');
  const rules = params.rules ?? [];

  // 1. Explicit `deny` rules take absolute precedence
  for (const rule of rules) {
    if (rule.effect !== 'deny') continue;
    if (
      matchPermissionRule(rule.pattern, {
        action: params.action,
        commandText: params.commandText,
        filePath: params.filePath,
        effectForCompound: 'deny',
      })
    ) {
      return {
        autoAllow: false,
        denied: true,
        risk,
        reason: `已被权限规则拦截：${rule.pattern}`,
        matchedRule: rule,
      };
    }
  }

  // 2. Hard dangerous guardrail (rm -rf, git push --force, sudo, .env/private keys, workspace escapes)
  if (risk === 'dangerous') {
    return {
      autoAllow: false,
      risk: 'dangerous',
      reason: params.riskReason || '高危操作已触发安全拦截，需手动确认',
    };
  }

  // 3. Explicit `ask` rules override read-only / allow rules / auto policies
  for (const rule of rules) {
    if (rule.effect !== 'ask') continue;
    if (
      matchPermissionRule(rule.pattern, {
        action: params.action,
        commandText: params.commandText,
        filePath: params.filePath,
        effectForCompound: 'ask',
      })
    ) {
      return {
        autoAllow: false,
        risk,
        reason: `权限规则要求确认：${rule.pattern}`,
        matchedRule: rule,
      };
    }
  }

  // 4. Built-in safe read-only operations auto-allow in ALL modes (including `ask`)
  if (params.action === 'read' || (params.action === 'run_command' && risk === 'read')) {
    return {
      autoAllow: true,
      risk: 'read',
      reason: '只读操作自动放行',
    };
  }

  // 5. Explicit `allow` rules
  const allowRules = rules.filter((r) => r.effect === 'allow');
  if (allowRules.length > 0) {
    // Direct single-rule match
    for (const rule of allowRules) {
      if (
        matchPermissionRule(rule.pattern, {
          action: params.action,
          commandText: params.commandText,
          filePath: params.filePath,
          effectForCompound: 'allow',
        })
      ) {
        return {
          autoAllow: true,
          risk,
          reason: `已匹配允许规则：${rule.pattern}`,
          matchedRule: rule,
        };
      }
    }
    // Multi-rule compound command match: every segment matches some allow rule OR is read-only
    if (params.action === 'run_command' && params.commandText) {
      const segments = splitCompoundShellSegments(params.commandText);
      if (segments && segments.length > 1) {
        let firstMatched: PermissionRule | undefined;
        let allAllowed = true;
        for (const seg of segments) {
          const toks = tokenizeSegment(seg);
          if (!toks || toks.length === 0) {
            allAllowed = false;
            break;
          }
          const segRisk = assessCommandRisk(toks[0]!, toks.slice(1));
          if (segRisk.risk === 'read') continue;
          const matched = allowRules.find((r) =>
            matchPermissionRule(r.pattern, {
              action: 'run_command',
              commandText: seg,
              effectForCompound: 'allow',
            }),
          );
          if (!matched) {
            allAllowed = false;
            break;
          }
          if (!firstMatched) firstMatched = matched;
        }
        if (allAllowed && firstMatched) {
          return {
            autoAllow: true,
            risk,
            reason: `组合命令所有分段已匹配允许规则`,
            matchedRule: firstMatched,
          };
        }
      }
    }
  }

  // 6. Session approval policy fallback
  if (params.policy === 'ask') {
    return { autoAllow: false, risk };
  }
  if (params.policy === 'auto-edit') {
    if (params.action === 'write_file') {
      return { autoAllow: true, risk: 'write', reason: '自动编辑策略已放行工作区写入' };
    }
    if (params.action === 'run_command' && risk === 'safe-dev') {
      return { autoAllow: true, risk, reason: '自动编辑策略已放行测试 / 构建命令' };
    }
    return { autoAllow: false, risk };
  }
  if (params.policy === 'auto') {
    if (params.action === 'write_file' || params.action === 'run_command') {
      return { autoAllow: true, risk, reason: '全自动策略已放行（已通过高危指令拦截校验）' };
    }
    return { autoAllow: false, risk };
  }
  return { autoAllow: false, risk };
}

export class PermissionRuleStore {
  private readonly file: string;
  private rules: PermissionRule[] = [];

  constructor(dataDir: string) {
    this.file = path.join(dataDir, 'permission-rules.json');
    this.load();
  }

  private load() {
    try {
      if (!fs.existsSync(this.file)) {
        this.rules = [];
        return;
      }
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8')) as unknown;
      if (!Array.isArray(parsed)) {
        this.rules = [];
        return;
      }
      this.rules = parsed.filter(
        (item): item is PermissionRule =>
          !!item &&
          typeof item === 'object' &&
          typeof (item as PermissionRule).id === 'string' &&
          ['allow', 'ask', 'deny'].includes((item as PermissionRule).effect) &&
          typeof (item as PermissionRule).pattern === 'string' &&
          ['workspace', 'global'].includes((item as PermissionRule).scope),
      );
    } catch {
      this.rules = [];
    }
  }

  private persist(next: PermissionRule[]) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), {encoding:'utf8', flag:'wx', mode:0o600});
    try {
      fs.renameSync(tmp, this.file);
      this.rules = next;
    } catch (error) {
      fs.rmSync(tmp, {force:true});
      throw error;
    }
  }

  list(workspacePath?: string | null): PermissionRule[] {
    if (!workspacePath) return [...this.rules];
    const key = normalizeWorkspaceKey(workspacePath);
    return this.rules.filter(
      (r) => r.scope === 'global' || (r.scope === 'workspace' && normalizeWorkspaceKey(r.workspacePath) === key),
    );
  }

  forWorkspace(workspacePath?: string | null): PermissionRule[] {
    const key = normalizeWorkspaceKey(workspacePath);
    return this.rules.filter(
      (r) => r.scope === 'global' || (key !== null && r.scope === 'workspace' && normalizeWorkspaceKey(r.workspacePath) === key),
    );
  }

  add(input: {
    effect: PermissionRuleEffect;
    pattern: string;
    scope?: PermissionRuleScope;
    workspacePath?: string | null;
  }): PermissionRule {
    const pattern = normalizePermissionPattern(input.pattern);
    if (!parsePermissionPattern(pattern)) {
      throw new Error('无效的权限规则格式，请使用如 run_command(npm test *) 或 write_file(src/**)。');
    }
    const wsNorm = normalizeWorkspaceKey(input.workspacePath);
    if (input.scope === 'workspace' && !wsNorm) throw Error('当前会话没有工作区，无法保存工作区规则。');
    const scope: PermissionRuleScope = input.scope ?? 'global';
    const storedWs = scope === 'workspace' ? path.resolve(input.workspacePath!.trim()) : null;

    const existing = this.rules.find(
      (r) =>
        r.effect === input.effect &&
        r.pattern === pattern &&
        r.scope === scope &&
        normalizeWorkspaceKey(r.workspacePath) === (scope === 'workspace' ? wsNorm : null),
    );
    if (existing) return existing;

    const rule: PermissionRule = {
      id: randomUUID(),
      effect: input.effect,
      pattern,
      scope,
      workspacePath: storedWs,
      createdAt: Date.now(),
    };
    this.persist([rule, ...this.rules]);
    return rule;
  }

  remove(id: string): { deleted: boolean } {
    const next = this.rules.filter((r) => r.id !== id);
    if (next.length !== this.rules.length) {
      this.persist(next);
      return { deleted: true };
    }
    return { deleted: false };
  }
}

export function formatWriteApprovalDetail(
  cwd: string,
  relPath: string,
  expectedHash: string | null,
  newContent: string,
  previousContent?: string | null,
  extra?: { risk?: CommandRisk; riskReason?: string },
): string {
  const newLines = newContent.split(/\r?\n/);
  const oldLines = typeof previousContent === 'string' ? previousContent.split(/\r?\n/) : null;
  let preview: string;
  if (oldLines === null) {
    preview = newLines.slice(0, 40).map((l) => '+ ' + l).join('\n')
      + (newLines.length > 40 ? `\n... (+${newLines.length - 40} 行)` : '');
  } else {
    let prefix = 0;
    while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix++;
    let suffix = 0;
    while (
      suffix < oldLines.length - prefix &&
      suffix < newLines.length - prefix &&
      oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
    ) {
      suffix++;
    }
    const removed = oldLines.slice(prefix, oldLines.length - suffix);
    const added = newLines.slice(prefix, newLines.length - suffix);
    const ctxStart = Math.max(0, prefix - 2);
    const parts: string[] = [`@@ 行 ${prefix + 1} (-${removed.length} / +${added.length}) @@`];
    for (let i = ctxStart; i < prefix; i++) parts.push('  ' + oldLines[i]);
    for (const l of removed.slice(0, 20)) parts.push('- ' + l);
    if (removed.length > 20) parts.push(`... (-${removed.length - 20} 行)`);
    for (const l of added.slice(0, 25)) parts.push('+ ' + l);
    if (added.length > 25) parts.push(`... (+${added.length - 25} 行)`);
    preview = parts.join('\n');
  }
  return JSON.stringify({
    kind: 'write_file',
    cwd,
    path: relPath,
    action: expectedHash === null ? 'create' : 'modify',
    bytes: Buffer.byteLength(newContent, 'utf8'),
    lines: newLines.length,
    diffPreview: preview.slice(0, 4000),
    ...(extra?.risk ? { risk: extra.risk } : {}),
    ...(extra?.riskReason ? { riskReason: extra.riskReason } : {}),
  });
}
