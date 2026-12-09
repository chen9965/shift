import { spawn, execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const CATEGORIES = [
  'direct-small',
  'parallel-investigate',
  'dependent-repair',
  'convergent-delivery',
];

const FIXED_GIT_DATE = '2026-12-01T00:00:00Z';
const RESULT_SENTINEL = '__SHIFT_VERIFY_RESULT__:';

function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map((item) => canonicalJson(item)).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
}

export function taskSha256(task) {
  const payload = {
    id: task.id,
    category: task.category,
    prompt: task.prompt,
    frozenPlan: task.frozenPlan,
    starterFiles: task.starterFiles,
    expectedDeliveryFiles: task.expectedDeliveryFiles,
  };
  return createHash('sha256').update(canonicalJson(payload)).digest('hex');
}

function assertSafeRelPath(relPath) {
  if (
    typeof relPath !== 'string' ||
    !relPath ||
    relPath.startsWith('/') ||
    relPath.includes('\\') ||
    relPath.includes('\0')
  ) {
    throw new Error(`Invalid starter file path: ${relPath}`);
  }
  const parts = relPath.split('/');
  if (parts.some((seg) => !seg || seg === '.' || seg === '..')) {
    throw new Error(`Unsafe starter file path: ${relPath}`);
  }
}

export async function materializeTask(task, repoDir) {
  const absRepoDir = path.resolve(repoDir);
  await rm(absRepoDir, { recursive: true, force: true });
  await mkdir(absRepoDir, { recursive: true });

  const filePaths = Object.keys(task.starterFiles).sort();
  for (const relPath of filePaths) {
    assertSafeRelPath(relPath);
    const fullPath = path.join(absRepoDir, ...relPath.split('/'));
    await mkdir(path.dirname(fullPath), { recursive: true });
    await writeFile(fullPath, task.starterFiles[relPath], 'utf8');
  }

  const gitEnv = {
    ...process.env,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_SYSTEM: '/dev/null',
    GIT_AUTHOR_NAME: 'Shift Eval',
    GIT_AUTHOR_EMAIL: 'eval@shift.local',
    GIT_AUTHOR_DATE: FIXED_GIT_DATE,
    GIT_COMMITTER_NAME: 'Shift Eval',
    GIT_COMMITTER_EMAIL: 'eval@shift.local',
    GIT_COMMITTER_DATE: FIXED_GIT_DATE,
  };

  await execFileAsync('git', ['init', '-b', 'main'], { cwd: absRepoDir, env: gitEnv });
  await execFileAsync('git', ['config', 'user.name', 'Shift Eval'], { cwd: absRepoDir, env: gitEnv });
  await execFileAsync('git', ['config', 'user.email', 'eval@shift.local'], { cwd: absRepoDir, env: gitEnv });
  await execFileAsync('git', ['config', 'commit.gpgsign', 'false'], { cwd: absRepoDir, env: gitEnv });
  await execFileAsync('git', ['config', 'core.autocrlf', 'false'], { cwd: absRepoDir, env: gitEnv });
  await execFileAsync('git', ['add', '-A'], { cwd: absRepoDir, env: gitEnv });
  await execFileAsync('git', ['commit', '-m', 'chore: initial starter repository'], {
    cwd: absRepoDir,
    env: gitEnv,
  });

  const { stdout } = await execFileAsync('git', ['rev-parse', 'HEAD'], {
    cwd: absRepoDir,
    env: gitEnv,
  });

  return {
    repoDir: absRepoDir,
    baseCommit: stdout.trim(),
    taskHash: taskSha256(task),
  };
}

function buildVerifierHarness(checkNames, bodyCode) {
  return `
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import os from 'node:os';

const REPO_DIR = process.env.SHIFT_VERIFY_REPO_DIR;
const CHECK_NAMES = ${JSON.stringify(checkNames)};

async function loadModule(relPath) {
  const full = path.join(REPO_DIR, ...relPath.split('/'));
  try {
    const mod = await import(pathToFileURL(full).href);
    return { ok: true, mod };
  } catch (err) {
    return { ok: false, error: err && err.message ? String(err.message) : String(err) };
  }
}

const checks = [];
async function check(name, fn) {
  try {
    await fn();
    checks.push({ name, ok: true });
  } catch (err) {
    checks.push({
      name,
      ok: false,
      detail: err && err.message ? String(err.message).slice(0, 400) : String(err).slice(0, 400),
    });
  }
}

try {
${bodyCode}
} catch (err) {
  const msg = err && err.message ? String(err.message).slice(0, 400) : String(err).slice(0, 400);
  const done = new Set(checks.map((c) => c.name));
  for (const name of CHECK_NAMES) {
    if (!done.has(name)) checks.push({ name, ok: false, detail: 'verifier error: ' + msg });
  }
}

const done = new Set(checks.map((c) => c.name));
for (const name of CHECK_NAMES) {
  if (!done.has(name)) checks.push({ name, ok: false, detail: 'check did not run' });
}

process.stdout.write('\\n' + ${JSON.stringify(RESULT_SENTINEL)} + JSON.stringify(checks) + '\\n');
`;
}

function makeSubprocessVerifier(checkNames, bodyCode, timeoutMs = 10_000) {
  const script = buildVerifierHarness(checkNames, bodyCode);
  return async function verify(repoDir) {
    const absRepoDir = path.resolve(repoDir);
    return new Promise((resolve) => {
      let stdout = '';
      let stderr = '';
      let finished = false;
      let timedOut = false;

      const child = spawn(process.execPath, ['--input-type=module'], {
        cwd: absRepoDir,
        env: {
          ...process.env,
          SHIFT_VERIFY_REPO_DIR: absRepoDir,
        },
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, timeoutMs);

      const finish = (checks) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        const passed = checks.filter((c) => c.ok).length;
        const total = checks.length;
        resolve({
          accepted: total > 0 && passed === total,
          passed,
          total,
          checks,
        });
      };

      child.stdout.on('data', (chunk) => {
        stdout += chunk.toString('utf8');
      });
      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString('utf8');
      });

      child.on('error', (err) => {
        const detail = `spawn failed: ${err.message}`;
        finish(checkNames.map((name) => ({ name, ok: false, detail })));
      });

      child.on('close', (code) => {
        if (timedOut) {
          const detail = `verification timed out after ${timeoutMs}ms`;
          finish(checkNames.map((name) => ({ name, ok: false, detail })));
          return;
        }
        const lines = stdout.split(/\r?\n/);
        let parsed = null;
        for (let i = lines.length - 1; i >= 0; i--) {
          const line = lines[i];
          if (line.startsWith(RESULT_SENTINEL)) {
            try {
              parsed = JSON.parse(line.slice(RESULT_SENTINEL.length));
            } catch {
              parsed = null;
            }
            break;
          }
        }
        if (Array.isArray(parsed) && parsed.length > 0) {
          finish(parsed);
          return;
        }
        const errHint = (stderr || stdout || `exit code ${code}`).trim().slice(0, 400);
        finish(
          checkNames.map((name) => ({
            name,
            ok: false,
            detail: `module execution failed: ${errHint}`,
          })),
        );
      });

      child.stdin.end(script);
    });
  };
}

function pkgJson(name, description) {
  return (
    JSON.stringify(
      {
        name,
        version: '1.0.0',
        private: true,
        type: 'module',
        description,
      },
      null,
      2,
    ) + '\n'
  );
}

// ============================================================================
// Category 1: direct-small (3 tasks)
// ============================================================================

const taskDirectSemverSort = {
  id: 'direct-semver-sort',
  category: 'direct-small',
  title: '修复语义化版本号解析与预发布排序',
  timeoutSec: 180,
  prompt: `请修复本仓库中的语义化版本号工具模块 \`src/semver.mjs\`，使其严格符合 SemVer 2.0.0 规范：

1. \`parseSemver(input)\`：
   - 解析 \`MAJOR.MINOR.PATCH[-PRERELEASE][+BUILD]\`（允许首尾空白，拒绝 \`v\` 前缀）。
   - 核心三段与纯数字预发布标识符禁止前导零（如 \`01.2.3\`、\`1.0.0-01\` 必须抛出 \`Error\`）；禁止空分段（如 \`1.0.0-\`、\`1.0.0+\`、\`1.0.0-alpha..1\`）。
   - 返回 \`{ major, minor, patch, prerelease, build, raw }\`，其中纯数字预发布段存为 \`number\`，其余预发布段与 \`build\` 段存为 \`string\`。
2. \`compareSemver(a, b)\`：
   - 返回 \`-1\`、\`0\` 或 \`1\`（接受字符串或 \`parseSemver\` 返回对象）。
   - 先按数值比较 \`major\`、\`minor\`、\`patch\`；同核心版本下，正式版优先级高于任何预发布版。
   - 预发布段从左到右逐段比较：纯数字按数值比较；纯数字段优先级低于非数字段；非数字段按 ASCII 码点比较；前缀相同则段数多者优先级更高。
   - 构建元数据（\`+...\`）不参与优先级比较。
3. \`sortSemver(versions, { order = 'asc' } = {})\`：
   - 返回排序后的新数组，不得修改传入的原数组；支持 \`'asc'\` 与 \`'desc'\`。`,
  frozenPlan: [
    {
      id: 'analyze-semver',
      title: '分析版本号边界缺陷',
      access: 'read',
      instruction:
        '只读审查 `src/semver.mjs`，列出解析校验（前导零/空段）、预发布优先级（正式版 vs 预发布、数字 vs 字母、数值比较）、构建元数据忽略以及 `sortSemver` 原地修改的全部缺陷。',
      dependsOn: [],
    },
    {
      id: 'fix-semver',
      title: '修复 src/semver.mjs',
      access: 'write',
      instruction:
        '依据上游分析结果修复 `src/semver.mjs` 中的 `parseSemver`、`compareSemver` 与 `sortSemver`，确保严格满足 SemVer 2.0.0 规范且不修改输入数组。',
      dependsOn: ['analyze-semver'],
    },
  ],
  expectedDeliveryFiles: ['src/semver.mjs'],
  starterFiles: {
    'package.json': pkgJson('direct-semver-sort', 'SemVer 2.0.0 parser and comparator'),
    'README.md': '# semver-sort\n\nRepair `src/semver.mjs` to satisfy strict SemVer 2.0.0 parsing and ordering.\n',
    'src/semver.mjs': `export function parseSemver(input) {
  if (typeof input !== 'string') throw new Error('Version must be a string');
  const raw = input.trim();
  const [withoutBuild, buildPart] = raw.split('+');
  const [corePart, ...preRest] = withoutBuild.split('-');
  const core = corePart.split('.');
  if (core.length !== 3) throw new Error('Invalid core version');
  const [major, minor, patch] = core.map((part) => Number(part));
  if ([major, minor, patch].some((n) => Number.isNaN(n) || n < 0)) {
    throw new Error('Invalid numeric version');
  }
  const prerelease = preRest.length > 0 ? preRest.join('-').split('.') : [];
  const build = buildPart ? buildPart.split('.') : [];
  return { major, minor, patch, prerelease, build, raw };
}

export function compareSemver(a, b) {
  const va = typeof a === 'string' ? parseSemver(a) : a;
  const vb = typeof b === 'string' ? parseSemver(b) : b;
  if (va.major !== vb.major) return va.major < vb.major ? -1 : 1;
  if (va.minor !== vb.minor) return va.minor < vb.minor ? -1 : 1;
  if (va.patch !== vb.patch) return va.patch < vb.patch ? -1 : 1;

  if (va.prerelease.length !== vb.prerelease.length && (va.prerelease.length === 0 || vb.prerelease.length === 0)) {
    return va.prerelease.length === 0 ? -1 : 1;
  }

  const maxLen = Math.max(va.prerelease.length, vb.prerelease.length);
  for (let i = 0; i < maxLen; i++) {
    const pa = va.prerelease[i];
    const pb = vb.prerelease[i];
    if (pa === undefined) return -1;
    if (pb === undefined) return 1;
    const sa = String(pa);
    const sb = String(pb);
    if (sa !== sb) return sa < sb ? -1 : 1;
  }

  const ba = va.build.join('.');
  const bb = vb.build.join('.');
  if (ba !== bb) return ba < bb ? -1 : 1;
  return 0;
}

export function sortSemver(versions, { order = 'asc' } = {}) {
  const factor = order === 'desc' ? -1 : 1;
  return versions.sort((a, b) => compareSemver(a, b) * factor);
}
`,
  },
  referenceFiles: {
    'src/semver.mjs': `const CORE_RE = /^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)$/;
const NUM_RE = /^(0|[1-9]\\d*)$/;
const ALL_DIGITS_RE = /^\\d+$/;
const IDENT_RE = /^[0-9A-Za-z-]+$/;

export function parseSemver(input) {
  if (typeof input !== 'string') throw new Error('Version must be a string');
  const raw = input.trim();
  if (!raw) throw new Error('Empty version string');

  const plusIndex = raw.indexOf('+');
  let mainPart = raw;
  let build = [];
  if (plusIndex !== -1) {
    mainPart = raw.slice(0, plusIndex);
    const buildStr = raw.slice(plusIndex + 1);
    if (!buildStr || buildStr.includes('+')) throw new Error('Invalid build metadata');
    build = buildStr.split('.');
    for (const seg of build) {
      if (!seg || !IDENT_RE.test(seg)) throw new Error(\`Invalid build identifier: \${seg}\`);
    }
  }

  const dashIndex = mainPart.indexOf('-');
  let coreStr = mainPart;
  let prerelease = [];
  if (dashIndex !== -1) {
    coreStr = mainPart.slice(0, dashIndex);
    const preStr = mainPart.slice(dashIndex + 1);
    if (!preStr) throw new Error('Empty prerelease section');
    const parts = preStr.split('.');
    prerelease = parts.map((seg) => {
      if (!seg || !IDENT_RE.test(seg)) throw new Error(\`Invalid prerelease identifier: \${seg}\`);
      if (ALL_DIGITS_RE.test(seg)) {
        if (!NUM_RE.test(seg)) throw new Error(\`Numeric prerelease identifier has leading zero: \${seg}\`);
        const num = Number(seg);
        if (!Number.isSafeInteger(num)) throw new Error('Prerelease number out of safe range');
        return num;
      }
      return seg;
    });
  }

  const coreMatch = CORE_RE.exec(coreStr);
  if (!coreMatch) throw new Error(\`Invalid core version: \${coreStr}\`);
  const major = Number(coreMatch[1]);
  const minor = Number(coreMatch[2]);
  const patch = Number(coreMatch[3]);
  if (![major, minor, patch].every(Number.isSafeInteger)) {
    throw new Error('Core version out of safe integer range');
  }

  return { major, minor, patch, prerelease, build, raw };
}

function normalizeParsed(value) {
  if (typeof value === 'string') return parseSemver(value);
  if (value && typeof value === 'object' && typeof value.major === 'number') return value;
  throw new Error('Invalid semver operand');
}

export function compareSemver(a, b) {
  const va = normalizeParsed(a);
  const vb = normalizeParsed(b);

  if (va.major !== vb.major) return va.major < vb.major ? -1 : 1;
  if (va.minor !== vb.minor) return va.minor < vb.minor ? -1 : 1;
  if (va.patch !== vb.patch) return va.patch < vb.patch ? -1 : 1;

  const aPre = va.prerelease ?? [];
  const bPre = vb.prerelease ?? [];
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;

  const len = Math.min(aPre.length, bPre.length);
  for (let i = 0; i < len; i++) {
    const pa = aPre[i];
    const pb = bPre[i];
    if (pa === pb) continue;
    const aNum = typeof pa === 'number';
    const bNum = typeof pb === 'number';
    if (aNum && bNum) return pa < pb ? -1 : 1;
    if (aNum && !bNum) return -1;
    if (!aNum && bNum) return 1;
    return String(pa) < String(pb) ? -1 : 1;
  }

  if (aPre.length !== bPre.length) return aPre.length < bPre.length ? -1 : 1;
  return 0;
}

export function sortSemver(versions, { order = 'asc' } = {}) {
  if (order !== 'asc' && order !== 'desc') {
    throw new Error(\`Unsupported sort order: \${order}\`);
  }
  const factor = order === 'desc' ? -1 : 1;
  return [...versions].sort((a, b) => compareSemver(a, b) * factor);
}
`,
  },
  verify: makeSubprocessVerifier(
    [
      'parse-valid-components',
      'parse-reject-invalid',
      'prerelease-below-release',
      'numeric-prerelease-order',
      'numeric-below-alpha-prerelease',
      'build-metadata-ignored',
      'sort-full-precedence-immutable',
    ],
    `
const loaded = await loadModule('src/semver.mjs');
if (!loaded.ok) throw new Error('Failed to load src/semver.mjs: ' + loaded.error);
const { parseSemver, compareSemver, sortSemver } = loaded.mod;

await check('parse-valid-components', () => {
  const v = parseSemver(' 1.2.3-alpha.10.0+build.42 ');
  assert.equal(v.major, 1);
  assert.equal(v.minor, 2);
  assert.equal(v.patch, 3);
  assert.deepEqual(v.prerelease, ['alpha', 10, 0]);
  assert.deepEqual(v.build, ['build', '42']);
  const v2 = parseSemver('0.0.0-0a.1');
  assert.deepEqual(v2.prerelease, ['0a', 1]);
});

await check('parse-reject-invalid', () => {
  for (const bad of ['01.2.3', '1.02.3', '1.2.03', 'v1.2.3', '1.2', '1.0.0-01', '1.0.0-', '1.0.0+', '1.0.0-alpha..1', '1.0.0+a+b', '']) {
    assert.throws(() => parseSemver(bad), \`Expected parseSemver(\${JSON.stringify(bad)}) to throw\`);
  }
});

await check('prerelease-below-release', () => {
  assert.equal(compareSemver('1.0.0-alpha', '1.0.0'), -1);
  assert.equal(compareSemver('1.0.0', '1.0.0-rc.9'), 1);
  assert.equal(compareSemver('1.0.0', '1.0.0'), 0);
});

await check('numeric-prerelease-order', () => {
  assert.equal(compareSemver('1.0.0-alpha.2', '1.0.0-alpha.10'), -1);
  assert.equal(compareSemver('1.0.0-2', '1.0.0-10'), -1);
  assert.equal(compareSemver('2.0.0-rc.10', '2.0.0-rc.2'), 1);
});

await check('numeric-below-alpha-prerelease', () => {
  assert.equal(compareSemver('1.0.0-1', '1.0.0-alpha'), -1);
  assert.equal(compareSemver('1.0.0-alpha.1', '1.0.0-alpha.beta'), -1);
  assert.equal(compareSemver('1.0.0-alpha', '1.0.0-alpha.1'), -1);
});

await check('build-metadata-ignored', () => {
  assert.equal(compareSemver('1.0.0+20130313', '1.0.0+exp.sha.5114f85'), 0);
  assert.equal(compareSemver('1.0.0-beta+a', '1.0.0-beta+z'), 0);
  assert.equal(compareSemver('1.0.0+001', '1.0.0'), 0);
});

await check('sort-full-precedence-immutable', () => {
  const expected = [
    '1.0.0-alpha',
    '1.0.0-alpha.1',
    '1.0.0-alpha.beta',
    '1.0.0-beta',
    '1.0.0-beta.2',
    '1.0.0-beta.11',
    '1.0.0-rc.1',
    '1.0.0',
  ];
  const input = [
    '1.0.0',
    '1.0.0-beta.11',
    '1.0.0-alpha.beta',
    '1.0.0-alpha',
    '1.0.0-rc.1',
    '1.0.0-beta.2',
    '1.0.0-alpha.1',
    '1.0.0-beta',
  ];
  const snapshot = [...input];
  const asc = sortSemver(input);
  assert.deepEqual(asc, expected);
  assert.deepEqual(input, snapshot, 'sortSemver must not mutate input');
  const desc = sortSemver(input, { order: 'desc' });
  assert.deepEqual(desc, [...expected].reverse());
});
`,
  ),
};

const taskDirectCsvRfc = {
  id: 'direct-csv-rfc',
  category: 'direct-small',
  title: '修复 RFC 4180 CSV 解析与序列化边界问题',
  timeoutSec: 180,
  prompt: `请修复本仓库中的 CSV 模块 \`src/csv.mjs\`，使其严格符合 RFC 4180：

1. \`parseCsv(text, { delimiter = ',' } = {})\`：
   - 返回二维字符串数组 \`string[][]\`；空字符串 \`""\` 返回 \`[]\`。
   - 支持 \`\\r\\n\` 与 \`\\n\` 行尾，末尾单个换行符不应产生多余空行。
   - 完整支持双引号包裹字段：允许字段内包含分隔符、换行符（\`\\n\` / \`\\r\\n\`）以及用 \`""\` 转义的双引号。
   - 保留所有空列（如 \`a,,c\` -> \`['a', '', 'c']\`，\`a,\` -> \`['a', '']\`）。
   - 遇到未闭合的双引号、或闭合引号后紧跟非法字符（非分隔符/换行/EOF）时必须抛出 \`Error\`。
2. \`stringifyCsv(rows, { delimiter = ',', lineEnding = '\\r\\n' } = {})\`：
   - 空数组返回 \`""\`；\`null\` / \`undefined\` 序列化为空字符串 \`""\`。
   - 当字段包含 \`delimiter\`、\`"\`、\`\\n\` 或 \`\\r\` 时必须用双引号包裹，并将内部全部 \`"\` 转义为 \`""\`。
   - 使用 \`lineEnding\` 拼接各行。`,
  frozenPlan: [
    {
      id: 'analyze-csv',
      title: '审查 CSV 状态机与序列化缺陷',
      access: 'read',
      instruction:
        '只读审查 `src/csv.mjs`，找出引号内换行、多处 `""` 转义、空列保留、非法引号报错以及 `stringifyCsv` 转义遗漏等全部问题。',
      dependsOn: [],
    },
    {
      id: 'fix-csv',
      title: '修复 src/csv.mjs',
      access: 'write',
      instruction:
        '依据上游分析重写 `src/csv.mjs` 的 `parseCsv`（逐字符状态机）与 `stringifyCsv`，覆盖 RFC 4180 全部边界情况。',
      dependsOn: ['analyze-csv'],
    },
  ],
  expectedDeliveryFiles: ['src/csv.mjs'],
  starterFiles: {
    'package.json': pkgJson('direct-csv-rfc', 'RFC 4180 CSV parser and serializer'),
    'README.md': '# csv-rfc\n\nRepair `src/csv.mjs` for RFC 4180 quoting, embedded newlines, empty fields, and escaping.\n',
    'src/csv.mjs': `export function parseCsv(text, { delimiter = ',' } = {}) {
  if (!text) return [];
  const lines = text.split(/\\r?\\n/);
  return lines.map((line) =>
    line.split(delimiter).map((cell) => {
      if (cell.startsWith('"') && cell.endsWith('"')) {
        return cell.slice(1, -1).replace('""', '"');
      }
      return cell;
    }),
  );
}

export function stringifyCsv(rows, { delimiter = ',', lineEnding = '\\r\\n' } = {}) {
  if (!rows.length) return '';
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const str = cell == null ? '' : String(cell);
          if (str.includes(delimiter)) {
            return '"' + str + '"';
          }
          return str;
        })
        .join(delimiter),
    )
    .join(lineEnding);
}
`,
  },
  referenceFiles: {
    'src/csv.mjs': `export function parseCsv(text, { delimiter = ',' } = {}) {
  if (typeof text !== 'string') throw new Error('CSV input must be a string');
  if (typeof delimiter !== 'string' || delimiter.length !== 1 || delimiter === '"' || delimiter === '\\n' || delimiter === '\\r') {
    throw new Error('Invalid CSV delimiter');
  }
  if (text.length === 0) return [];

  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let justClosedQuote = false;
  let fieldStarted = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
          justClosedQuote = true;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (justClosedQuote) {
      if (ch === delimiter) {
        row.push(field);
        field = '';
        justClosedQuote = false;
        fieldStarted = false;
        continue;
      }
      if (ch === '\\r' || ch === '\\n') {
        if (ch === '\\r' && text[i + 1] === '\\n') i++;
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
        justClosedQuote = false;
        fieldStarted = false;
        continue;
      }
      throw new Error(\`Unexpected character after closing quote at index \${i}\`);
    }

    if (!fieldStarted && ch === '"') {
      inQuotes = true;
      fieldStarted = true;
      continue;
    }

    if (ch === '"') {
      throw new Error(\`Unexpected quote inside unquoted field at index \${i}\`);
    }

    if (ch === delimiter) {
      row.push(field);
      field = '';
      fieldStarted = false;
      continue;
    }

    if (ch === '\\r' || ch === '\\n') {
      if (ch === '\\r' && text[i + 1] === '\\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      fieldStarted = false;
      continue;
    }

    field += ch;
    fieldStarted = true;
  }

  if (inQuotes) {
    throw new Error('Unclosed quoted field in CSV');
  }

  if (fieldStarted || justClosedQuote || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

export function stringifyCsv(rows, { delimiter = ',', lineEnding = '\\r\\n' } = {}) {
  if (!Array.isArray(rows) || rows.length === 0) return '';
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const str = cell === null || cell === undefined ? '' : String(cell);
          if (
            str.includes(delimiter) ||
            str.includes('"') ||
            str.includes('\\n') ||
            str.includes('\\r')
          ) {
            return '"' + str.replaceAll('"', '""') + '"';
          }
          return str;
        })
        .join(delimiter),
    )
    .join(lineEnding);
}
`,
  },
  verify: makeSubprocessVerifier(
    [
      'basic-and-empty-columns',
      'quoted-delimiter-and-quotes',
      'multiline-quoted-field',
      'strict-quote-errors',
      'custom-delimiter',
      'stringify-quoting-escaping',
      'roundtrip-complex',
    ],
    `
const loaded = await loadModule('src/csv.mjs');
if (!loaded.ok) throw new Error('Failed to load src/csv.mjs: ' + loaded.error);
const { parseCsv, stringifyCsv } = loaded.mod;

await check('basic-and-empty-columns', () => {
  assert.deepEqual(parseCsv(''), []);
  assert.deepEqual(parseCsv('a,,c\\n,b,\\n'), [
    ['a', '', 'c'],
    ['', 'b', ''],
  ]);
  assert.deepEqual(parseCsv('x,'), [['x', '']]);
});

await check('quoted-delimiter-and-quotes', () => {
  const parsed = parseCsv('"hello, ""world"", ""again""",plain,""""');
  assert.deepEqual(parsed, [['hello, "world", "again"', 'plain', '"']]);
});

await check('multiline-quoted-field', () => {
  const raw = 'id,note\\r\\n1,"line1\\r\\nline2\\nline3"\\r\\n2,"tail"\\r\\n';
  assert.deepEqual(parseCsv(raw), [
    ['id', 'note'],
    ['1', 'line1\\r\\nline2\\nline3'],
    ['2', 'tail'],
  ]);
});

await check('strict-quote-errors', () => {
  assert.throws(() => parseCsv('"unclosed,field'));
  assert.throws(() => parseCsv('"abc"stray,2'));
});

await check('custom-delimiter', () => {
  const rows = [['a;b', 'c'], ['', '"q"']];
  const encoded = stringifyCsv(rows, { delimiter: ';', lineEnding: '\\n' });
  assert.deepEqual(parseCsv(encoded, { delimiter: ';' }), rows);
});

await check('stringify-quoting-escaping', () => {
  const out = stringifyCsv([
    ['plain', null, undefined],
    ['a,b', 'say "hi" & "bye"', 'line1\\nline2'],
  ]);
  assert.equal(out, 'plain,,\\r\\n"a,b","say ""hi"" & ""bye""","line1\\nline2"');
  assert.equal(stringifyCsv([]), '');
});

await check('roundtrip-complex', () => {
  const matrix = [
    ['k', 'v', 'note'],
    ['empty', '', ''],
    ['quotes', '""', 'a, "b", c'],
    ['multi', 'r1\\nr2\\r\\nr3', 'end'],
  ];
  const serialized = stringifyCsv(matrix);
  assert.deepEqual(parseCsv(serialized), matrix);
});
`,
  ),
};

const taskDirectEnvExpand = {
  id: 'direct-env-expand',
  category: 'direct-small',
  title: '修复 .env 解析器的引号、注释、转义与变量展开',
  timeoutSec: 180,
  prompt: `请修复本仓库中的 \`.env\` 解析器 \`src/env.mjs\` 中的 \`parseEnv(text, { baseEnv = {} } = {})\`：

1. 基础语法：
   - 跳过空行与整行注释（\`#...\`），支持可选 \`export \` 前缀（如 \`export PORT=8080\`）。
   - 返回纯键值对象 \`Record<string, string>\`，不得修改 \`baseEnv\`。
2. 三种值语义：
   - **无引号值**：去除首尾空白；仅当 \`#\` 前有空白字符时视为行内注释并截断（因此 \`COLOR=#fff\` 必须保留 \`#fff\`）；支持变量展开。
   - **单引号值（\`'...'\`）**：严格按字面量保留内容，**不处理转义、不展开变量**，引号内 \`#\` 保留；闭合单引号后可跟行内 \`#\` 注释。
   - **双引号值（\`"..."\`）**：支持跨行文本；支持 \`\\n\`、\`\\r\`、\`\\t\`、\`\\"\`、\`\\\\\`、\`\\$\` 转义（其中 \`\\$\` 产出字面 \`$\` 且禁止触发变量展开）；引号内 \`#\` 保留；闭合双引号后可跟行内 \`#\` 注释；支持变量展开。
3. 变量展开规则：
   - 支持 \`$VAR\`、\`\${VAR}\` 及带默认值的 \`\${VAR:-default}\`（当 \`VAR\` 未定义或值为空字符串 \`""\` 时回退到 \`default\`）。
   - 解析顺序按文件自上而下，文件内先定义的键优先于 \`baseEnv\`，两者均无则展开为 \`""\`。`,
  frozenPlan: [
    {
      id: 'analyze-env',
      title: '梳理 .env 解析与展开缺陷',
      access: 'read',
      instruction:
        '只读审查 `src/env.mjs`，列出 `export` 前缀、无引号 `#` 处理、单引号禁止展开、双引号转义与多行支持、以及 `${VAR:-default}` 与 `\\$` 转义的全部问题。',
      dependsOn: [],
    },
    {
      id: 'fix-env',
      title: '修复 src/env.mjs',
      access: 'write',
      instruction:
        '基于分析结果修复 `src/env.mjs` 中的 `parseEnv`，确保引号语义、行内注释、转义字符与变量引用展开全部符合规格。',
      dependsOn: ['analyze-env'],
    },
  ],
  expectedDeliveryFiles: ['src/env.mjs'],
  starterFiles: {
    'package.json': pkgJson('direct-env-expand', '.env parser with quoting and variable expansion'),
    'README.md': '# env-expand\n\nRepair `src/env.mjs` to support quoting, comments, escapes, and variable expansion.\n',
    'src/env.mjs': `export function parseEnv(text, { baseEnv = {} } = {}) {
  const result = {};
  for (const rawLine of String(text ?? '').split(/\\r?\\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).split('#')[0].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    val = val.replace(/\\$([A-Z0-9_]+)/g, (_, name) => baseEnv[name] ?? result[name] ?? '');
    result[key] = val;
  }
  return result;
}
`,
  },
  referenceFiles: {
    'src/env.mjs': `const ESCAPED_DOLLAR_SENTINEL = '\\uE000';

function expandVars(str, resolved, baseEnv) {
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch !== '$') {
      out += ch;
      continue;
    }
    const next = str[i + 1];
    if (next === '{') {
      const close = str.indexOf('}', i + 2);
      if (close === -1) {
        out += ch;
        continue;
      }
      const expr = str.slice(i + 2, close);
      const sep = expr.indexOf(':-');
      if (sep !== -1) {
        const name = expr.slice(0, sep);
        const fallback = expr.slice(sep + 2);
        const found = Object.hasOwn(resolved, name) ? resolved[name] : baseEnv[name];
        out += found !== undefined && found !== '' ? String(found) : fallback;
      } else {
        const found = Object.hasOwn(resolved, expr) ? resolved[expr] : baseEnv[expr];
        out += found !== undefined ? String(found) : '';
      }
      i = close;
      continue;
    }
    if (next && /[A-Za-z_]/.test(next)) {
      let j = i + 2;
      while (j < str.length && /[A-Za-z0-9_]/.test(str[j])) j++;
      const name = str.slice(i + 1, j);
      const found = Object.hasOwn(resolved, name) ? resolved[name] : baseEnv[name];
      out += found !== undefined ? String(found) : '';
      i = j - 1;
      continue;
    }
    out += ch;
  }
  return out;
}

function unescapeDoubleQuoted(raw) {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '\\\\' && i + 1 < raw.length) {
      const next = raw[i + 1];
      if (next === 'n') { out += '\\n'; i++; continue; }
      if (next === 'r') { out += '\\r'; i++; continue; }
      if (next === 't') { out += '\\t'; i++; continue; }
      if (next === '"') { out += '"'; i++; continue; }
      if (next === '\\\\') { out += '\\\\'; i++; continue; }
      if (next === '$') { out += ESCAPED_DOLLAR_SENTINEL; i++; continue; }
    }
    out += raw[i];
  }
  return out;
}

function stripUnquotedComment(raw) {
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '#' && i > 0 && /\\s/.test(raw[i - 1])) {
      return raw.slice(0, i).trim();
    }
  }
  return raw.trim();
}

export function parseEnv(text, { baseEnv = {} } = {}) {
  const src = String(text ?? '').replace(/\\r\\n/g, '\\n');
  const result = {};
  let i = 0;
  const n = src.length;

  while (i < n) {
    while (i < n && (src[i] === ' ' || src[i] === '\\t' || src[i] === '\\n')) i++;
    if (i >= n) break;

    if (src[i] === '#') {
      while (i < n && src[i] !== '\\n') i++;
      continue;
    }

    const lineStart = i;
    let eq = -1;
    while (i < n && src[i] !== '\\n') {
      if (src[i] === '=' && eq === -1) eq = i;
      i++;
    }
    const lineEnd = i;
    if (eq === -1) continue;

    let key = src.slice(lineStart, eq).trim();
    if (key.startsWith('export ') || key.startsWith('export\\t')) {
      key = key.slice(6).trim();
    }
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let valStart = eq + 1;
    while (valStart < lineEnd && (src[valStart] === ' ' || src[valStart] === '\\t')) valStart++;

    if (valStart < n && src[valStart] === "'") {
      let j = valStart + 1;
      while (j < n && src[j] !== "'") j++;
      const literal = src.slice(valStart + 1, j);
      i = j < n ? j + 1 : n;
      while (i < n && src[i] !== '\\n') i++;
      result[key] = literal;
      continue;
    }

    if (valStart < n && src[valStart] === '"') {
      let j = valStart + 1;
      while (j < n) {
        if (src[j] === '\\\\' && j + 1 < n) {
          j += 2;
          continue;
        }
        if (src[j] === '"') break;
        j++;
      }
      const rawInner = src.slice(valStart + 1, j);
      i = j < n ? j + 1 : n;
      while (i < n && src[i] !== '\\n') i++;
      const unescaped = unescapeDoubleQuoted(rawInner);
      const expanded = expandVars(unescaped, result, baseEnv).replaceAll(ESCAPED_DOLLAR_SENTINEL, '$');
      result[key] = expanded;
      continue;
    }

    const rawUnquoted = stripUnquotedComment(src.slice(eq + 1, lineEnd));
    result[key] = expandVars(rawUnquoted, result, baseEnv);
  }

  return result;
}
`,
  },
  verify: makeSubprocessVerifier(
    [
      'basic-export-and-comments',
      'single-quotes-literal',
      'double-quotes-escapes-multiline',
      'variable-expansion-order',
      'default-fallback-syntax',
      'escaped-dollar-no-expand',
      'chained-and-inline-comment-after-quote',
    ],
    `
const loaded = await loadModule('src/env.mjs');
if (!loaded.ok) throw new Error('Failed to load src/env.mjs: ' + loaded.error);
const { parseEnv } = loaded.mod;

await check('basic-export-and-comments', () => {
  const input = [
    '# full comment',
    'export API_HOST=localhost',
    'PORT=8080 # inline comment',
    'COLOR=#ff00aa',
  ].join('\\n');
  const out = parseEnv(input);
  assert.deepEqual(out, { API_HOST: 'localhost', PORT: '8080', COLOR: '#ff00aa' });
});

await check('single-quotes-literal', () => {
  const input = "HOST=prod\\nRAW='hello\\\\n$HOST # keep' # after";
  const out = parseEnv(input);
  assert.equal(out.RAW, 'hello\\\\n$HOST # keep');
});

await check('double-quotes-escapes-multiline', () => {
  const input = [
    'MSG="line1\\\\nline2\\\\t\\\\"ok\\\\" # hash"',
    'CERT="BEGIN',
    'MID',
    'END" # trailing',
  ].join('\\n');
  const out = parseEnv(input);
  assert.equal(out.MSG, 'line1\\nline2\\t"ok" # hash');
  assert.equal(out.CERT, 'BEGIN\\nMID\\nEND');
});

await check('variable-expansion-order', () => {
  const base = { HOST: 'base.local', REGION: 'cn-east' };
  const input = [
    'HOST=override.local',
    'URL=https://$HOST/\${REGION}/\${MISSING}',
  ].join('\\n');
  const out = parseEnv(input, { baseEnv: base });
  assert.equal(out.URL, 'https://override.local/cn-east/');
  assert.equal(base.HOST, 'base.local');
});

await check('default-fallback-syntax', () => {
  const input = [
    'EMPTY=',
    'SET=actual',
    'A=\${MISSING:-fallback}',
    'B=\${EMPTY:-default-empty}',
    'C=\${SET:-unused}',
  ].join('\\n');
  const out = parseEnv(input);
  assert.equal(out.A, 'fallback');
  assert.equal(out.B, 'default-empty');
  assert.equal(out.C, 'actual');
});

await check('escaped-dollar-no-expand', () => {
  const input = [
    'HOST=prod',
    'PRICE="\\\\$100 \\\\\${HOST}"',
  ].join('\\n');
  const out = parseEnv(input);
  assert.equal(out.PRICE, '$100 \${HOST}');
});

await check('chained-and-inline-comment-after-quote', () => {
  const input = [
    'A="v1" # trailing',
    'B=$A/sub # comment',
    'C="\${B}/end"',
  ].join('\\n');
  const out = parseEnv(input);
  assert.deepEqual(out, { A: 'v1', B: 'v1/sub', C: 'v1/sub/end' });
});
`,
  ),
};

// ============================================================================
// Category 2: parallel-investigate (3 tasks)
// ============================================================================

const taskInvestigateAuthCache = {
  id: 'investigate-auth-cache',
  category: 'parallel-investigate',
  title: '并行修复令牌签名校验与 LRU TTL 缓存模块',
  timeoutSec: 210,
  prompt: `本仓库包含两个相互独立的核心模块，各自存在边界缺陷，请并行排查并修复：

1. \`src/token.mjs\`（HMAC-SHA256 紧凑令牌）：
   - \`signToken(payload, secret, { now = Date.now(), ttlMs = 60_000 } = {})\`：生成 \`<base64url(header)>.<base64url(body)>.<base64url(sig)>\`，其中 \`body\` 为合并了 \`iat: now\` 与 \`exp: now + ttlMs\` 的新对象（不得修改入参 \`payload\`），签名必须覆盖完整 \`header.body\`。
   - \`verifyToken(token, secret, { now = Date.now(), clockSkewMs = 0 } = {})\`：返回 \`{ valid: true, payload }\` 或 \`{ valid: false, reason }\`（\`'malformed' | 'invalid-signature' | 'expired' | 'not-yet-valid'\`），绝不抛错。
     - 必须使用 \`crypto.timingSafeEqual\` 校验签名，并在比较前校验长度相等以防截断签名抛异常。
     - 当 \`now >= payload.exp + clockSkewMs\` 时视为已过期（精确等于 \`exp\` 且无时钟偏移时已过期）；若存在数字 \`payload.nbf\` 且 \`now + clockSkewMs < payload.nbf\`，返回 \`not-yet-valid\`。
2. \`src/cache.mjs\`（\`LruTtlCache\`）：
   - \`new LruTtlCache({ maxSize = 100, defaultTtlMs = 0, now = () => Date.now() })\`。
   - \`get(key)\`：命中且未过期（\`now() < expiresAt\`）时刷新 LRU 最近使用顺序并返回值；已过期则删除并返回 \`undefined\`。
   - \`set(key, value, { ttlMs } = {})\`：写入/更新键并刷新顺序；若容量已满（新增键时），应先清理已过期条目，仅在仍超限时才驱逐最久未使用的存活条目。
   - \`has(key)\`、\`delete(key)\`、\`prune()\`（返回清理条数）与 \`size\` getter 均不得把已过期条目计为存活。`,
  frozenPlan: [
    {
      id: 'fix-token',
      title: '排查并修复 src/token.mjs',
      access: 'write',
      instruction:
        '独立排查并修复 `src/token.mjs`：确保签名覆盖 `header.body`、使用长度安全的 `timingSafeEqual`、修正 `exp` 边界与 `clockSkewMs`/`nbf` 校验，并避免非法令牌抛异常。仅修改本模块文件，不要改动其他模块。',
      dependsOn: [],
    },
    {
      id: 'fix-cache',
      title: '排查并修复 src/cache.mjs',
      access: 'write',
      instruction:
        '独立排查并修复 `src/cache.mjs` 中的 `LruTtlCache`：`get` 刷新 LRU 顺序、`set` 驱逐前先清理过期条目、`has`/`size`/`prune` 严格排除已过期项。仅修改本模块文件，不要改动其他模块。',
      dependsOn: [],
    },
  ],
  expectedDeliveryFiles: ['src/token.mjs', 'src/cache.mjs'],
  starterFiles: {
    'package.json': pkgJson('investigate-auth-cache', 'Independent token verification and LRU TTL cache'),
    'README.md': '# auth-cache\n\nTwo independent modules (`src/token.mjs` and `src/cache.mjs`) with distinct defects.\n',
    'src/token.mjs': `import { createHmac, timingSafeEqual } from 'node:crypto';

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

export function signToken(payload, secret, { now = Date.now(), ttlMs = 60_000 } = {}) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'SFT' }));
  payload.iat = now;
  payload.exp = now + ttlMs;
  const body = b64url(JSON.stringify(payload));
  const sig = createHmac('sha256', secret).update(body).digest('base64url');
  return \`\${header}.\${body}.\${sig}\`;
}

export function verifyToken(token, secret, { now = Date.now(), clockSkewMs = 0 } = {}) {
  const parts = token.split('.');
  if (parts.length !== 3) return { valid: false, reason: 'malformed' };
  const [, body, sig] = parts;
  const expected = createHmac('sha256', secret).update(body).digest();
  const actual = Buffer.from(sig, 'base64url');
  if (!timingSafeEqual(expected, actual)) {
    return { valid: false, reason: 'invalid-signature' };
  }
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  if (now > payload.exp) {
    return { valid: false, reason: 'expired' };
  }
  return { valid: true, payload };
}
`,
    'src/cache.mjs': `export class LruTtlCache {
  constructor({ maxSize = 100, defaultTtlMs = 0, now = () => Date.now() } = {}) {
    this.maxSize = maxSize;
    this.defaultTtlMs = defaultTtlMs;
    this.now = now;
    this.map = new Map();
  }

  set(key, value, { ttlMs } = {}) {
    const ttl = ttlMs ?? this.defaultTtlMs;
    const expiresAt = ttl > 0 ? this.now() + ttl : Infinity;
    if (this.map.size >= this.maxSize) {
      const oldestKey = this.map.keys().next().value;
      this.map.delete(oldestKey);
    }
    this.map.set(key, { value, expiresAt });
    return this;
  }

  get(key) {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (this.now() > entry.expiresAt) {
      this.map.delete(key);
      return undefined;
    }
    return entry.value;
  }

  has(key) {
    return this.map.has(key);
  }

  delete(key) {
    return this.map.delete(key);
  }

  prune() {
    let removed = 0;
    const current = this.now();
    for (const [k, v] of this.map.entries()) {
      if (current > v.expiresAt) removed++;
    }
    return removed;
  }

  get size() {
    return this.map.size;
  }
}
`,
  },
  referenceFiles: {
    'src/token.mjs': `import { createHmac, timingSafeEqual } from 'node:crypto';

function b64url(input) {
  return Buffer.from(input, 'utf8').toString('base64url');
}

export function signToken(payload, secret, { now = Date.now(), ttlMs = 60_000 } = {}) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'SFT' }));
  const bodyObj = { ...payload, iat: now, exp: now + ttlMs };
  const body = b64url(JSON.stringify(bodyObj));
  const signingInput = \`\${header}.\${body}\`;
  const sig = createHmac('sha256', secret).update(signingInput).digest('base64url');
  return \`\${signingInput}.\${sig}\`;
}

export function verifyToken(token, secret, { now = Date.now(), clockSkewMs = 0 } = {}) {
  if (typeof token !== 'string' || typeof secret !== 'string') {
    return { valid: false, reason: 'malformed' };
  }
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((p) => !p)) {
    return { valid: false, reason: 'malformed' };
  }
  const [headerPart, bodyPart, sigPart] = parts;
  let header;
  let payload;
  try {
    header = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(bodyPart, 'base64url').toString('utf8'));
  } catch {
    return { valid: false, reason: 'malformed' };
  }
  if (!header || typeof header !== 'object' || !payload || typeof payload !== 'object') {
    return { valid: false, reason: 'malformed' };
  }

  const expected = createHmac('sha256', secret).update(\`\${headerPart}.\${bodyPart}\`).digest();
  const actual = Buffer.from(sigPart, 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(expected, actual)) {
    return { valid: false, reason: 'invalid-signature' };
  }

  if (typeof payload.nbf === 'number' && now + clockSkewMs < payload.nbf) {
    return { valid: false, reason: 'not-yet-valid' };
  }
  if (typeof payload.exp === 'number' && now >= payload.exp + clockSkewMs) {
    return { valid: false, reason: 'expired' };
  }

  return { valid: true, payload };
}
`,
    'src/cache.mjs': `export class LruTtlCache {
  constructor({ maxSize = 100, defaultTtlMs = 0, now = () => Date.now() } = {}) {
    if (!Number.isInteger(maxSize) || maxSize <= 0) {
      throw new RangeError('maxSize must be a positive integer');
    }
    this.maxSize = maxSize;
    this.defaultTtlMs = defaultTtlMs;
    this.now = now;
    this.map = new Map();
  }

  #isExpired(entry, current = this.now()) {
    return current >= entry.expiresAt;
  }

  prune() {
    let removed = 0;
    const current = this.now();
    for (const [k, entry] of this.map.entries()) {
      if (this.#isExpired(entry, current)) {
        this.map.delete(k);
        removed++;
      }
    }
    return removed;
  }

  set(key, value, { ttlMs } = {}) {
    const current = this.now();
    const ttl = ttlMs !== undefined ? ttlMs : this.defaultTtlMs;
    const expiresAt = ttl > 0 ? current + ttl : Infinity;

    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.maxSize) {
      this.prune();
      while (this.map.size >= this.maxSize) {
        const oldestKey = this.map.keys().next().value;
        this.map.delete(oldestKey);
      }
    }

    this.map.set(key, { value, expiresAt });
    return this;
  }

  get(key) {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (this.#isExpired(entry)) {
      this.map.delete(key);
      return undefined;
    }
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  has(key) {
    const entry = this.map.get(key);
    if (!entry) return false;
    if (this.#isExpired(entry)) {
      this.map.delete(key);
      return false;
    }
    return true;
  }

  delete(key) {
    return this.map.delete(key);
  }

  get size() {
    this.prune();
    return this.map.size;
  }
}
`,
  },
  verify: makeSubprocessVerifier(
    [
      'token-roundtrip-and-immutability',
      'token-expiry-boundary-and-skew',
      'token-tamper-and-malformed',
      'cache-lru-recency-on-get',
      'cache-ttl-expiry-and-size',
      'cache-prune-before-evict',
      'cache-prune-count-and-update',
    ],
    `
const tokMod = await loadModule('src/token.mjs');
const cacheMod = await loadModule('src/cache.mjs');

await check('token-roundtrip-and-immutability', () => {
  if (!tokMod.ok) throw new Error(tokMod.error);
  const { signToken, verifyToken } = tokMod.mod;
  const src = { sub: 'u-1', role: 'admin' };
  const t = signToken(src, 's3cr3t', { now: 1000, ttlMs: 500 });
  assert.equal('exp' in src, false, 'signToken must not mutate payload');
  const res = verifyToken(t, 's3cr3t', { now: 1200 });
  assert.equal(res.valid, true);
  assert.equal(res.payload.sub, 'u-1');
  assert.equal(res.payload.exp, 1500);
});

await check('token-expiry-boundary-and-skew', () => {
  if (!tokMod.ok) throw new Error(tokMod.error);
  const { signToken, verifyToken } = tokMod.mod;
  const t = signToken({ sub: 'u-2', nbf: 1100 }, 'k', { now: 1000, ttlMs: 500 });
  assert.deepEqual(verifyToken(t, 'k', { now: 1050 }), { valid: false, reason: 'not-yet-valid' });
  assert.equal(verifyToken(t, 'k', { now: 1050, clockSkewMs: 60 }).valid, true);
  assert.deepEqual(verifyToken(t, 'k', { now: 1500 }), { valid: false, reason: 'expired' });
  assert.equal(verifyToken(t, 'k', { now: 1500, clockSkewMs: 50 }).valid, true);
  assert.deepEqual(verifyToken(t, 'k', { now: 1550, clockSkewMs: 50 }), { valid: false, reason: 'expired' });
});

await check('token-tamper-and-malformed', () => {
  if (!tokMod.ok) throw new Error(tokMod.error);
  const { signToken, verifyToken } = tokMod.mod;
  const t = signToken({ sub: 'u-3' }, 'secret-a', { now: 100, ttlMs: 1000 });
  const [h, b, s] = t.split('.');
  const fakeHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'SFT' })).toString('base64url');
  assert.equal(verifyToken(\`\${fakeHeader}.\${b}.\${s}\`, 'secret-a', { now: 200 }).valid, false);
  assert.equal(verifyToken(\`\${h}.\${b}.short\`, 'secret-a', { now: 200 }).reason, 'invalid-signature');
  assert.equal(verifyToken(t, 'wrong-secret', { now: 200 }).reason, 'invalid-signature');
  assert.equal(verifyToken('not-a-token', 'secret-a', { now: 200 }).reason, 'malformed');
  assert.equal(verifyToken(null, 'secret-a', { now: 200 }).reason, 'malformed');
});

await check('cache-lru-recency-on-get', () => {
  if (!cacheMod.ok) throw new Error(cacheMod.error);
  const { LruTtlCache } = cacheMod.mod;
  let t = 1000;
  const cache = new LruTtlCache({ maxSize: 2, now: () => t });
  cache.set('a', 1);
  cache.set('b', 2);
  assert.equal(cache.get('a'), 1);
  cache.set('c', 3);
  assert.equal(cache.get('a'), 1);
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.get('c'), 3);
});

await check('cache-ttl-expiry-and-size', () => {
  if (!cacheMod.ok) throw new Error(cacheMod.error);
  const { LruTtlCache } = cacheMod.mod;
  let t = 1000;
  const cache = new LruTtlCache({ maxSize: 5, defaultTtlMs: 100, now: () => t });
  cache.set('x', 42);
  t = 1100;
  assert.equal(cache.has('x'), false);
  assert.equal(cache.get('x'), undefined);
  assert.equal(cache.size, 0);
});

await check('cache-prune-before-evict', () => {
  if (!cacheMod.ok) throw new Error(cacheMod.error);
  const { LruTtlCache } = cacheMod.mod;
  let t = 0;
  const cache = new LruTtlCache({ maxSize: 2, now: () => t });
  cache.set('live', 'keep', { ttlMs: 500 });
  cache.set('short', 'expire', { ttlMs: 50 });
  t = 60;
  cache.set('fresh', 'new', { ttlMs: 500 });
  assert.equal(cache.get('live'), 'keep');
  assert.equal(cache.get('fresh'), 'new');
  assert.equal(cache.size, 2);
});

await check('cache-prune-count-and-update', () => {
  if (!cacheMod.ok) throw new Error(cacheMod.error);
  const { LruTtlCache } = cacheMod.mod;
  let t = 0;
  const cache = new LruTtlCache({ maxSize: 2, now: () => t });
  cache.set('a', 1, { ttlMs: 50 });
  cache.set('b', 2, { ttlMs: 200 });
  cache.set('b', 22, { ttlMs: 200 });
  assert.equal(cache.get('a'), 1);
  assert.equal(cache.get('b'), 22);
  t = 100;
  assert.equal(cache.prune(), 1);
  assert.equal(cache.prune(), 0);
  assert.equal(cache.size, 1);
});
`,
  ),
};

const taskInvestigateHttpRetry = {
  id: 'investigate-http-retry',
  category: 'parallel-investigate',
  title: '并行修复指数退避抖动与 HTTP 响应头解析脱敏模块',
  timeoutSec: 210,
  prompt: `本仓库包含两个独立的 HTTP 重试辅助模块，请并行排查并修复各自缺陷：

1. \`src/backoff.mjs\`：
   - \`computeBackoff(attempt, { baseMs = 200, maxMs = 10_000, factor = 2, jitter = 'none', random = Math.random } = {})\`：
     - \`attempt\` 为从 0 开始的非负整数（负数或非数字应抛出 \`RangeError\`）；未知 \`jitter\` 抛出 \`Error\`。
     - 原始延迟为 \`baseMs * (factor ** attempt)\`，严格封顶于 \`maxMs\`（超大 \`attempt\` 如 2000 也不得溢出为 \`Infinity\` 或 \`NaN\`）。
     - 抖动模式：\`'none'\` 返回 \`Math.round(cap)\`；\`'full'\` 返回 \`Math.round(cap * r)\`；\`'equal'\` 返回 \`Math.round(cap / 2 + (cap / 2) * r)\`，其中 \`r\` 钳制在 \`[0, 1]\`。
   - \`nextRetryDelay(attempt, { retryAfterMs = null, ...backoffOpts } = {})\`：
     - 先计算 \`computed = computeBackoff(attempt, backoffOpts)\`。
     - 若 \`retryAfterMs\` 为有限非负数，返回 \`Math.min(maxMs, Math.max(computed, Math.round(retryAfterMs)))\`（默认 \`maxMs = 10_000\`）；否则返回 \`computed\`。
2. \`src/headers.mjs\`：
   - \`parseRetryAfter(headerValue, nowMs = Date.now())\`：
     - 支持非负秒数字符串（如 \`"12"\` -> \`12000\`，\`"0"\` -> \`0\`）与 RFC 7231 HTTP-date（返回 \`Math.max(0, dateMs - nowMs)\`）；负数、空值或无法解析的值返回 \`null\`（绝不返回 \`NaN\`）。
   - \`sanitizeHeaders(headers)\`：
     - 支持普通对象、\`Headers\` 实例或 \`[key, value][]\` 键值对数组，不得修改入参。
     - 返回全部键名转为小写的普通对象；将敏感头（不区分大小写匹配 \`authorization\`、\`proxy-authorization\`、\`cookie\`、\`set-cookie\`、\`x-api-key\`、\`api-key\`，以及任何键名包含 \`token\` 或 \`secret\` 的头）的值替换为 \`'[REDACTED]'\`。`,
  frozenPlan: [
    {
      id: 'fix-backoff',
      title: '排查并修复 src/backoff.mjs',
      access: 'write',
      instruction:
        '独立排查并修复 `src/backoff.mjs` 中的 `computeBackoff` 与 `nextRetryDelay`：修正 0-based 指数、超大 attempt 防溢出、jitter 范围与 `retryAfterMs` 合并上限。仅修改本模块文件，不要改动其他模块。',
      dependsOn: [],
    },
    {
      id: 'fix-headers',
      title: '排查并修复 src/headers.mjs',
      access: 'write',
      instruction:
        '独立排查并修复 `src/headers.mjs` 中的 `parseRetryAfter` 与 `sanitizeHeaders`：补齐秒转毫秒、HTTP-date 差值与非负截断、多输入类型支持与不区分大小写的敏感头脱敏。仅修改本模块文件，不要改动其他模块。',
      dependsOn: [],
    },
  ],
  expectedDeliveryFiles: ['src/backoff.mjs', 'src/headers.mjs'],
  starterFiles: {
    'package.json': pkgJson('investigate-http-retry', 'HTTP backoff and header sanitization helpers'),
    'README.md': '# http-retry\n\nTwo independent modules (`src/backoff.mjs` and `src/headers.mjs`) for retry scheduling and safe logging.\n',
    'src/backoff.mjs': `export function computeBackoff(
  attempt,
  { baseMs = 200, maxMs = 10_000, factor = 2, jitter = 'none', random = Math.random } = {},
) {
  const raw = baseMs * factor ** (attempt + 1);
  if (jitter === 'full') return Math.round(raw * random());
  if (jitter === 'equal') return Math.round(raw + raw * random());
  return Math.min(maxMs, Math.round(raw));
}

export function nextRetryDelay(attempt, { retryAfterMs = null, ...opts } = {}) {
  const computed = computeBackoff(attempt, opts);
  if (retryAfterMs) return Math.max(computed, retryAfterMs);
  return computed;
}
`,
    'src/headers.mjs': `const SENSITIVE = ['authorization', 'x-api-key'];

export function parseRetryAfter(headerValue, nowMs = Date.now()) {
  if (!headerValue) return null;
  const num = Number(headerValue);
  if (!Number.isNaN(num)) return num;
  return Date.parse(headerValue) - nowMs;
}

export function sanitizeHeaders(headers) {
  for (const key of Object.keys(headers)) {
    if (SENSITIVE.includes(key)) {
      headers[key] = '[REDACTED]';
    }
  }
  return headers;
}
`,
  },
  referenceFiles: {
    'src/backoff.mjs': `function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function computeBackoff(
  attempt,
  { baseMs = 200, maxMs = 10_000, factor = 2, jitter = 'none', random = Math.random } = {},
) {
  if (!Number.isInteger(attempt) || attempt < 0) {
    throw new RangeError('attempt must be a non-negative integer');
  }
  if (jitter !== 'none' && jitter !== 'full' && jitter !== 'equal') {
    throw new Error(\`Unknown jitter mode: \${jitter}\`);
  }
  const scaled = baseMs * factor ** attempt;
  const cap = Number.isFinite(scaled) ? Math.min(maxMs, Math.max(0, scaled)) : maxMs;

  if (jitter === 'none') return Math.round(cap);
  const r = clamp01(random());
  if (jitter === 'full') return Math.round(cap * r);
  return Math.round(cap / 2 + (cap / 2) * r);
}

export function nextRetryDelay(attempt, { retryAfterMs = null, ...opts } = {}) {
  const maxMs = opts.maxMs ?? 10_000;
  const computed = computeBackoff(attempt, opts);
  if (typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs) && retryAfterMs >= 0) {
    return Math.min(maxMs, Math.max(computed, Math.round(retryAfterMs)));
  }
  return computed;
}
`,
    'src/headers.mjs': `const EXACT_SENSITIVE = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'api-key',
]);

function isSensitiveHeader(lowerName) {
  return EXACT_SENSITIVE.has(lowerName) || lowerName.includes('token') || lowerName.includes('secret');
}

export function parseRetryAfter(headerValue, nowMs = Date.now()) {
  if (headerValue === null || headerValue === undefined) return null;
  const trimmed = String(headerValue).trim();
  if (!trimmed) return null;

  if (/^[+-]?\\d+(\\.\\d+)?$/.test(trimmed)) {
    const secs = Number(trimmed);
    if (!Number.isFinite(secs) || secs < 0) return null;
    return Math.round(secs * 1000);
  }

  const parsedDate = Date.parse(trimmed);
  if (Number.isNaN(parsedDate)) return null;
  return Math.max(0, parsedDate - nowMs);
}

export function sanitizeHeaders(headers) {
  const out = {};
  if (!headers) return out;

  let entries;
  if (Array.isArray(headers)) {
    entries = headers;
  } else if (typeof headers.entries === 'function') {
    entries = [...headers.entries()];
  } else {
    entries = Object.entries(headers);
  }

  for (const [rawKey, rawValue] of entries) {
    const key = String(rawKey).toLowerCase();
    out[key] = isSensitiveHeader(key) ? '[REDACTED]' : String(rawValue);
  }
  return out;
}
`,
  },
  verify: makeSubprocessVerifier(
    [
      'backoff-exponential-and-cap',
      'backoff-jitter-modes',
      'backoff-retry-after-merge',
      'retry-after-seconds',
      'retry-after-http-date',
      'sanitize-headers-case-insensitive',
      'sanitize-headers-inputs-immutable',
    ],
    `
const backoffMod = await loadModule('src/backoff.mjs');
const headersMod = await loadModule('src/headers.mjs');

await check('backoff-exponential-and-cap', () => {
  if (!backoffMod.ok) throw new Error(backoffMod.error);
  const { computeBackoff } = backoffMod.mod;
  assert.equal(computeBackoff(0, { baseMs: 200, maxMs: 1000 }), 200);
  assert.equal(computeBackoff(1, { baseMs: 200, maxMs: 1000 }), 400);
  assert.equal(computeBackoff(2, { baseMs: 200, maxMs: 1000 }), 800);
  assert.equal(computeBackoff(3, { baseMs: 200, maxMs: 1000 }), 1000);
  assert.equal(computeBackoff(2000, { baseMs: 200, maxMs: 1000, jitter: 'full', random: () => 0 }), 0);
  assert.equal(computeBackoff(2000, { baseMs: 200, maxMs: 1000 }), 1000);
});

await check('backoff-jitter-modes', () => {
  if (!backoffMod.ok) throw new Error(backoffMod.error);
  const { computeBackoff } = backoffMod.mod;
  assert.equal(computeBackoff(2, { baseMs: 200, maxMs: 1000, jitter: 'full', random: () => 0.25 }), 200);
  assert.equal(computeBackoff(2, { baseMs: 200, maxMs: 1000, jitter: 'equal', random: () => 0 }), 400);
  assert.equal(computeBackoff(2, { baseMs: 200, maxMs: 1000, jitter: 'equal', random: () => 1 }), 800);
  assert.throws(() => computeBackoff(-1));
  assert.throws(() => computeBackoff(0, { jitter: 'weird' }));
});

await check('backoff-retry-after-merge', () => {
  if (!backoffMod.ok) throw new Error(backoffMod.error);
  const { nextRetryDelay } = backoffMod.mod;
  assert.equal(nextRetryDelay(0, { baseMs: 200, maxMs: 5000, retryAfterMs: 3000 }), 3000);
  assert.equal(nextRetryDelay(0, { baseMs: 200, maxMs: 5000, retryAfterMs: 9000 }), 5000);
  assert.equal(nextRetryDelay(1, { baseMs: 200, maxMs: 5000, retryAfterMs: 100 }), 400);
  assert.equal(nextRetryDelay(1, { baseMs: 200, maxMs: 5000, retryAfterMs: null }), 400);
});

await check('retry-after-seconds', () => {
  if (!headersMod.ok) throw new Error(headersMod.error);
  const { parseRetryAfter } = headersMod.mod;
  assert.equal(parseRetryAfter('12'), 12000);
  assert.equal(parseRetryAfter(' 0 '), 0);
  assert.equal(parseRetryAfter('-5'), null);
  assert.equal(parseRetryAfter('not-a-date'), null);
  assert.equal(parseRetryAfter(null), null);
});

await check('retry-after-http-date', () => {
  if (!headersMod.ok) throw new Error(headersMod.error);
  const { parseRetryAfter } = headersMod.mod;
  const now = Date.parse('Wed, 21 Oct 2026 07:28:00 GMT');
  assert.equal(parseRetryAfter('Wed, 21 Oct 2026 07:28:45 GMT', now), 45000);
  assert.equal(parseRetryAfter('Wed, 21 Oct 2026 07:20:00 GMT', now), 0);
});

await check('sanitize-headers-case-insensitive', () => {
  if (!headersMod.ok) throw new Error(headersMod.error);
  const { sanitizeHeaders } = headersMod.mod;
  const res = sanitizeHeaders({
    Authorization: 'Bearer sk-123',
    'X-API-Key': 'k-9',
    Cookie: 'sid=abc',
    'Set-Cookie': 'sid=xyz',
    'X-Auth-Token': 'tok-1',
    'X-Webhook-Secret': 'sec-2',
    'Content-Type': 'application/json',
    'X-Request-Id': 'req-42',
  });
  assert.equal(res.authorization, '[REDACTED]');
  assert.equal(res['x-api-key'], '[REDACTED]');
  assert.equal(res.cookie, '[REDACTED]');
  assert.equal(res['set-cookie'], '[REDACTED]');
  assert.equal(res['x-auth-token'], '[REDACTED]');
  assert.equal(res['x-webhook-secret'], '[REDACTED]');
  assert.equal(res['content-type'], 'application/json');
  assert.equal(res['x-request-id'], 'req-42');
});

await check('sanitize-headers-inputs-immutable', () => {
  if (!headersMod.ok) throw new Error(headersMod.error);
  const { sanitizeHeaders } = headersMod.mod;
  const orig = { Authorization: 'Bearer keep-orig', Accept: 'text/plain' };
  const cleaned = sanitizeHeaders(orig);
  assert.equal(orig.Authorization, 'Bearer keep-orig');
  assert.equal(cleaned.authorization, '[REDACTED]');

  const h = new Headers({ Authorization: 'Bearer z', 'X-Trace': 't1' });
  assert.deepEqual(sanitizeHeaders(h), { authorization: '[REDACTED]', 'x-trace': 't1' });
  assert.deepEqual(sanitizeHeaders([['Api-Key', '123'], ['Host', 'a.test']]), {
    'api-key': '[REDACTED]',
    host: 'a.test',
  });
});
`,
  ),
};

const taskInvestigateLogPipeline = {
  id: 'investigate-log-pipeline',
  category: 'parallel-investigate',
  title: '并行修复日志脱敏过滤器与环形日志缓冲区',
  timeoutSec: 210,
  prompt: `本仓库包含日志管线中的两个独立模块，请并行定位并修复缺陷：

1. \`src/redact.mjs\`：
   - \`redactText(text)\`：将字符串中所有敏感凭据替换为 \`'[REDACTED]'\`（全局替换而非只替换第一处），覆盖：
     - \`Bearer <token>\`（不区分 \`Bearer\` 大小写，保留 \`Bearer \` 前缀，值改为 \`[REDACTED]\`）
     - 常见密钥前缀：\`sk-[A-Za-z0-9_-]{8,}\`、\`ghp_[A-Za-z0-9]{12,}\`、\`AKIA[0-9A-Z]{16}\`
     - 键值/URL 参数：\`(api_key|apiKey|token|secret|password|passwd)=([^&\\s"']+)\`（不区分键大小写，替换为 \`$1=[REDACTED]\`）
   - \`redactRecord(value)\`：深拷贝对象与数组（不修改入参）：
     - 键名命中敏感字段（不区分大小写匹配 \`authorization\`、\`cookie\` 或包含 \`token\`/\`secret\`/\`password\`/\`passwd\`/\`apikey\`/\`api_key\`）时，值替换为 \`'[REDACTED]'\`；
     - 非敏感键的字符串值递归调用 \`redactText\`；
     - 安全处理循环引用（替换为 \`'[Circular]'\`，不得栈溢出）。
2. \`src/ring.mjs\`（\`LogRingBuffer\`）：
   - \`new LogRingBuffer(capacity)\`：\`capacity\` 非正整数时抛出 \`RangeError\`。
   - \`push(entry)\`：写入 \`{ ...entry, ts: typeof entry.ts === 'number' ? entry.ts : Date.now() }\`，满容量时覆盖最旧条目并准确累计 \`dropped\`。
   - \`toArray()\`：始终按写入先后顺序（最旧 -> 最新）返回副本数组。
   - \`query({ fromTs = -Infinity, toTs = Infinity, level = null, limit = Infinity } = {})\`：\`fromTs\` 与 \`toTs\` 均为闭区间；若给定正有限 \`limit\`，返回匹配结果中**最新**的 \`limit\` 条（仍保持最旧 -> 最新顺序）；\`limit <= 0\` 返回 \`[]\`。
   - \`size\` getter、\`dropped\` getter 与 \`clear()\`（重置缓存和 \`dropped\` 计数）。`,
  frozenPlan: [
    {
      id: 'fix-redact',
      title: '排查并修复 src/redact.mjs',
      access: 'write',
      instruction:
        '独立排查并修复 `src/redact.mjs` 中的 `redactText` 与 `redactRecord`：支持全局替换多类密钥/Token、不可变深拷贝数组和对象、安全处理循环引用。仅修改本模块文件，不要改动其他模块。',
      dependsOn: [],
    },
    {
      id: 'fix-ring',
      title: '排查并修复 src/ring.mjs',
      access: 'write',
      instruction:
        '独立排查并修复 `src/ring.mjs` 中的 `LogRingBuffer`：修正绕回后的时间顺序、`dropped` 与 `clear()`、闭区间过滤及 `limit` 取最新 N 条语义。仅修改本模块文件，不要改动其他模块。',
      dependsOn: [],
    },
  ],
  expectedDeliveryFiles: ['src/redact.mjs', 'src/ring.mjs'],
  starterFiles: {
    'package.json': pkgJson('investigate-log-pipeline', 'Log secret redaction and ring buffer'),
    'README.md': '# log-pipeline\n\nIndependent `src/redact.mjs` and `src/ring.mjs` modules.\n',
    'src/redact.mjs': `export function redactText(text) {
  return String(text ?? '').replace(/Bearer\\s+\\S+/, 'Bearer [REDACTED]');
}

export function redactRecord(value) {
  if (typeof value === 'string') return redactText(value);
  if (!value || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) {
    if (key === 'password' || key === 'token') {
      value[key] = '[REDACTED]';
    } else if (typeof value[key] === 'object') {
      redactRecord(value[key]);
    }
  }
  return value;
}
`,
    'src/ring.mjs': `export class LogRingBuffer {
  constructor(capacity) {
    this.capacity = capacity;
    this.buf = [];
    this.cursor = 0;
    this.droppedCount = 0;
  }

  push(entry) {
    const item = { ...entry, ts: typeof entry.ts === 'number' ? entry.ts : Date.now() };
    if (this.buf.length < this.capacity) {
      this.buf.push(item);
    } else {
      this.buf[this.cursor] = item;
      this.cursor = (this.cursor + 1) % this.capacity;
    }
  }

  toArray() {
    return this.buf;
  }

  query({ fromTs = -Infinity, toTs = Infinity, level = null, limit = Infinity } = {}) {
    const matched = this.toArray().filter(
      (e) => e.ts >= fromTs && e.ts < toTs && (level === null || e.level === level),
    );
    return Number.isFinite(limit) ? matched.slice(0, limit) : matched;
  }

  clear() {
    this.buf = [];
    this.cursor = 0;
  }

  get size() {
    return this.buf.length;
  }

  get dropped() {
    return this.droppedCount;
  }
}
`,
  },
  referenceFiles: {
    'src/redact.mjs': `export function redactText(text) {
  let out = String(text ?? '');
  out = out.replace(/(Bearer\\s+)[^\\s"',;]+/gi, '$1[REDACTED]');
  out = out.replace(/\\bsk-[A-Za-z0-9_-]{8,}/g, '[REDACTED]');
  out = out.replace(/\\bghp_[A-Za-z0-9]{12,}/g, '[REDACTED]');
  out = out.replace(/\\bAKIA[0-9A-Z]{16}\\b/g, '[REDACTED]');
  out = out.replace(/\\b(api_key|apiKey|token|secret|password|passwd)=([^&\\s"']+)/gi, '$1=[REDACTED]');
  return out;
}

function isSensitiveKey(key) {
  const lower = String(key).toLowerCase();
  return (
    lower === 'authorization' ||
    lower === 'cookie' ||
    lower.includes('token') ||
    lower.includes('secret') ||
    lower.includes('password') ||
    lower.includes('passwd') ||
    lower.includes('apikey') ||
    lower.includes('api_key')
  );
}

export function redactRecord(value, seen = new WeakSet()) {
  if (typeof value === 'string') return redactText(value);
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return '[Circular]';

  seen.add(value);
  if (Array.isArray(value)) {
    const arr = value.map((item) => redactRecord(item, seen));
    seen.delete(value);
    return arr;
  }

  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (isSensitiveKey(k)) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = redactRecord(v, seen);
    }
  }
  seen.delete(value);
  return out;
}
`,
    'src/ring.mjs': `export class LogRingBuffer {
  constructor(capacity) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError('capacity must be a positive integer');
    }
    this.capacity = capacity;
    this.buf = new Array(capacity);
    this.head = 0;
    this.count = 0;
    this.droppedCount = 0;
  }

  push(entry) {
    const item = { ...entry, ts: typeof entry.ts === 'number' ? entry.ts : Date.now() };
    if (this.count < this.capacity) {
      this.buf[(this.head + this.count) % this.capacity] = item;
      this.count++;
    } else {
      this.buf[this.head] = item;
      this.head = (this.head + 1) % this.capacity;
      this.droppedCount++;
    }
  }

  toArray() {
    const out = new Array(this.count);
    for (let i = 0; i < this.count; i++) {
      out[i] = this.buf[(this.head + i) % this.capacity];
    }
    return out;
  }

  query({ fromTs = -Infinity, toTs = Infinity, level = null, limit = Infinity } = {}) {
    if (limit <= 0) return [];
    const matched = this.toArray().filter(
      (e) => e.ts >= fromTs && e.ts <= toTs && (level === null || e.level === level),
    );
    if (Number.isFinite(limit) && matched.length > limit) {
      return matched.slice(matched.length - limit);
    }
    return matched;
  }

  clear() {
    this.buf = new Array(this.capacity);
    this.head = 0;
    this.count = 0;
    this.droppedCount = 0;
  }

  get size() {
    return this.count;
  }

  get dropped() {
    return this.droppedCount;
  }
}
`,
  },
  verify: makeSubprocessVerifier(
    [
      'redact-text-patterns',
      'redact-record-deep-immutable',
      'redact-record-circular',
      'ring-wraparound-order',
      'ring-query-inclusive-range-and-level',
      'ring-query-recent-limit',
      'ring-clear-and-validation',
    ],
    `
const redactMod = await loadModule('src/redact.mjs');
const ringMod = await loadModule('src/ring.mjs');

await check('redact-text-patterns', () => {
  if (!redactMod.ok) throw new Error(redactMod.error);
  const { redactText } = redactMod.mod;
  const line =
    'auth=bearer tok123 and Bearer tok456 key1=sk-abcd12345678 key2=ghp_1234567890abcdef aws=AKIAIOSFODNN7EXAMPLE url=https://a.test?api_key=xyz&password=p99';
  const res = redactText(line);
  assert.ok(!res.includes('tok123'));
  assert.ok(!res.includes('tok456'));
  assert.ok(!res.includes('sk-abcd12345678'));
  assert.ok(!res.includes('ghp_1234567890abcdef'));
  assert.ok(!res.includes('AKIAIOSFODNN7EXAMPLE'));
  assert.ok(!res.includes('xyz'));
  assert.ok(!res.includes('p99'));
  assert.ok(res.includes('api_key=[REDACTED]'));
  assert.ok(res.includes('password=[REDACTED]'));
});

await check('redact-record-deep-immutable', () => {
  if (!redactMod.ok) throw new Error(redactMod.error);
  const { redactRecord } = redactMod.mod;
  const input = {
    msg: 'calling with sk-1234567890ab',
    headers: { Authorization: 'Bearer abc', safe: 'ok' },
    items: [{ apiKey: 'k1', note: 'token=secret99' }],
  };
  const out = redactRecord(input);
  assert.equal(input.headers.Authorization, 'Bearer abc', 'must not mutate input');
  assert.equal(out.headers.Authorization, '[REDACTED]');
  assert.equal(out.headers.safe, 'ok');
  assert.equal(out.items[0].apiKey, '[REDACTED]');
  assert.ok(!out.items[0].note.includes('secret99'));
  assert.ok(!out.msg.includes('sk-1234567890ab'));
});

await check('redact-record-circular', () => {
  if (!redactMod.ok) throw new Error(redactMod.error);
  const { redactRecord } = redactMod.mod;
  const obj = { ok: 'yes', secretKey: 's1' };
  obj.self = obj;
  const out = redactRecord(obj);
  assert.equal(out.secretKey, '[REDACTED]');
  assert.equal(out.self, '[Circular]');
});

await check('ring-wraparound-order', () => {
  if (!ringMod.ok) throw new Error(ringMod.error);
  const { LogRingBuffer } = ringMod.mod;
  const ring = new LogRingBuffer(4);
  for (let i = 1; i <= 7; i++) ring.push({ id: i, ts: i * 10, level: 'info' });
  assert.deepEqual(
    ring.toArray().map((e) => e.id),
    [4, 5, 6, 7],
  );
  assert.equal(ring.size, 4);
  assert.equal(ring.dropped, 3);
});

await check('ring-query-inclusive-range-and-level', () => {
  if (!ringMod.ok) throw new Error(ringMod.error);
  const { LogRingBuffer } = ringMod.mod;
  const ring = new LogRingBuffer(6);
  ring.push({ id: 1, ts: 100, level: 'info' });
  ring.push({ id: 2, ts: 200, level: 'error' });
  ring.push({ id: 3, ts: 300, level: 'info' });
  ring.push({ id: 4, ts: 400, level: 'error' });
  assert.deepEqual(
    ring.query({ fromTs: 200, toTs: 400 }).map((e) => e.id),
    [2, 3, 4],
  );
  assert.deepEqual(
    ring.query({ fromTs: 100, toTs: 400, level: 'error' }).map((e) => e.id),
    [2, 4],
  );
});

await check('ring-query-recent-limit', () => {
  if (!ringMod.ok) throw new Error(ringMod.error);
  const { LogRingBuffer } = ringMod.mod;
  const ring = new LogRingBuffer(5);
  for (let i = 1; i <= 5; i++) ring.push({ id: i, ts: i * 10, level: 'info' });
  assert.deepEqual(
    ring.query({ limit: 2 }).map((e) => e.id),
    [4, 5],
  );
  assert.deepEqual(ring.query({ limit: 0 }), []);
});

await check('ring-clear-and-validation', () => {
  if (!ringMod.ok) throw new Error(ringMod.error);
  const { LogRingBuffer } = ringMod.mod;
  assert.throws(() => new LogRingBuffer(0), RangeError);
  assert.throws(() => new LogRingBuffer(-3), RangeError);
  const ring = new LogRingBuffer(2);
  ring.push({ id: 1, ts: 1 });
  ring.push({ id: 2, ts: 2 });
  ring.push({ id: 3, ts: 3 });
  assert.equal(ring.dropped, 1);
  ring.clear();
  assert.equal(ring.size, 0);
  assert.equal(ring.dropped, 0);
  assert.deepEqual(ring.toArray(), []);
});
`,
  ),
};

// ============================================================================
// Category 3: dependent-repair (3 tasks, A[read] || B[read] -> C[write])
// ============================================================================

const taskDepSettingsCompat = {
  id: 'dep-settings-compat',
  category: 'dependent-repair',
  title: '依赖修复：用户设置重启丢失与旧版扁平配置兼容迁移',
  timeoutSec: 240,
  prompt: `用户反馈设置模块存在严重问题：修改后的设置在重启后丢失，且已有旧版扁平配置 \`settings.legacy.json\` 会覆盖新版 \`preferences.json\`。请修复 \`src/storage.mjs\`、\`src/legacy.mjs\` 与 \`src/preferences.mjs\`：

1. \`src/storage.mjs\`：
   - \`readJsonFile(filePath)\`：文件不存在返回 \`{ ok: false, missing: true }\`；JSON 有效返回 \`{ ok: true, value }\`；JSON 损坏返回 \`{ ok: false, missing: false, error }\`（绝不抛异常）。
   - \`writeJsonAtomic(filePath, data)\`：自动创建父目录，写入同目录唯一临时文件并原子重命名至 \`filePath\`，不得残留临时文件。
2. \`src/legacy.mjs\`：
   - \`normalizeLegacySettings(raw)\`：将旧版扁平字段（\`theme_mode\` -> \`appearance.theme\`、\`font_size\` -> \`appearance.fontSize\`、\`sidebar_collapsed\` -> \`appearance.sidebarCollapsed\`、\`auto_save\` -> \`editor.autoSave\`、\`last_model\` -> \`model.defaultModel\`）转换为 v2 嵌套结构，保留 \`false\` 等假值，且当同一对象同时含旧版扁平键与新版嵌套键时，**v2 嵌套键优先**。
3. \`src/preferences.mjs\`（\`DEFAULT_PREFERENCES\`、\`PreferencesStore\`）：
   - 主配置路径 \`preferences.json\`，旧版路径 \`settings.legacy.json\`。
   - \`load()\` 优先级：**有效 \`preferences.json\` > 旧版 \`settings.legacy.json\` > \`DEFAULT_PREFERENCES\`**。若仅存在旧版文件，迁移后自动原子持久化 \`preferences.json\`（保留旧版文件不删）；若 \`preferences.json\` 损坏，不崩溃，回退到旧版配置或默认值。
   - \`update(patch)\`：深合并补丁后原子写入 \`preferences.json\`，并返回保存后的深拷贝，确保新建 \`PreferencesStore(dataDir)\` 实例 \`load()\` 后仍完整保留（含 \`false\` 布尔值）。`,
  frozenPlan: [
    {
      id: 'inspect-storage',
      title: '排查持久化与原子写入路径',
      access: 'read',
      instruction:
        '只读审查 `src/storage.mjs` 与 `src/preferences.mjs` 的文件读写逻辑，定位 `update()` 重启丢失、目录未创建、临时文件未原子替换及损坏 JSON 崩溃的根因。',
      dependsOn: [],
    },
    {
      id: 'inspect-legacy',
      title: '排查旧版格式映射与优先级缺陷',
      access: 'read',
      instruction:
        '只读审查 `src/legacy.mjs` 与 `src/preferences.mjs` 的迁移合并逻辑，定位字段映射错误、布尔假值丢失及旧版配置覆盖新版 v2 配置的根因。',
      dependsOn: [],
    },
    {
      id: 'repair-preferences',
      title: '汇合修复存储与配置兼容层',
      access: 'write',
      instruction:
        '综合上游 `inspect-storage` 与 `inspect-legacy` 结论，协同修复 `src/storage.mjs`、`src/legacy.mjs` 与 `src/preferences.mjs`，实现原子持久化、无损假值迁移与正确的 v2 优先级。',
      dependsOn: ['inspect-storage', 'inspect-legacy'],
    },
  ],
  expectedDeliveryFiles: ['src/storage.mjs', 'src/legacy.mjs', 'src/preferences.mjs'],
  starterFiles: {
    'package.json': pkgJson('dep-settings-compat', 'Preferences store with legacy migration and atomic writes'),
    'README.md': '# settings-compat\n\nRepair persistence across restarts, atomic writes, and legacy v1 -> v2 compatibility.\n',
    'src/storage.mjs': `import { readFile, writeFile } from 'node:fs/promises';

export async function readJsonFile(filePath) {
  try {
    const text = await readFile(filePath, 'utf8');
    return { ok: true, value: JSON.parse(text) };
  } catch (err) {
    if (err && err.code === 'ENOENT') return { ok: false, missing: true };
    throw err;
  }
}

export async function writeJsonAtomic(filePath, data) {
  const tmp = filePath + '.tmp';
  await writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
}
`,
    'src/legacy.mjs': `export function normalizeLegacySettings(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const out = { version: 2, appearance: {}, editor: {}, model: {} };
  if (raw.appearance) Object.assign(out.appearance, raw.appearance);
  if (raw.editor) Object.assign(out.editor, raw.editor);
  if (raw.model) Object.assign(out.model, raw.model);

  if (raw.theme_mode) out.appearance.theme = raw.theme_mode;
  if (raw.font_size) out.appearance.size = raw.font_size;
  if (raw.sidebar_collapsed) out.appearance.sidebarCollapsed = raw.sidebar_collapsed;
  if (raw.auto_save) out.editor.autoSave = raw.auto_save;
  if (raw.last_model) out.model.defaultModel = raw.last_model;
  return out;
}
`,
    'src/preferences.mjs': `import path from 'node:path';
import { readJsonFile, writeJsonAtomic } from './storage.mjs';
import { normalizeLegacySettings } from './legacy.mjs';

export const DEFAULT_PREFERENCES = {
  version: 2,
  appearance: {
    theme: 'system',
    fontSize: 14,
    sidebarCollapsed: false,
  },
  editor: {
    autoSave: true,
  },
  model: {
    defaultModel: 'deepseek-chat',
  },
};

function mergePrefs(...layers) {
  const out = structuredClone(DEFAULT_PREFERENCES);
  for (const layer of layers) {
    if (!layer || typeof layer !== 'object') continue;
    if (layer.appearance) Object.assign(out.appearance, layer.appearance);
    if (layer.editor) Object.assign(out.editor, layer.editor);
    if (layer.model) Object.assign(out.model, layer.model);
  }
  return out;
}

export class PreferencesStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.primaryPath = path.join(dataDir, 'preferences.json');
    this.legacyPath = path.join(dataDir, 'settings.legacy.json');
    this.cache = null;
  }

  async load() {
    const primary = await readJsonFile(this.primaryPath);
    const legacy = await readJsonFile(this.legacyPath);
    const primaryNorm = primary.ok ? normalizeLegacySettings(primary.value) : null;
    const legacyNorm = legacy.ok ? normalizeLegacySettings(legacy.value) : null;
    this.cache = mergePrefs(primaryNorm, legacyNorm);
    return structuredClone(this.cache);
  }

  async update(patch) {
    const current = this.cache ?? (await this.load());
    this.cache = mergePrefs(current, patch);
    return structuredClone(this.cache);
  }
}
`,
  },
  referenceFiles: {
    'src/storage.mjs': `import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import path from 'node:path';

export async function readJsonFile(filePath) {
  try {
    const text = await readFile(filePath, 'utf8');
    return { ok: true, value: JSON.parse(text) };
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { ok: false, missing: true };
    }
    return { ok: false, missing: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function writeJsonAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  await mkdir(dir, { recursive: true });
  const tmpPath = path.join(
    dir,
    \`.\${path.basename(filePath)}.\${process.pid}.\${randomBytes(6).toString('hex')}.tmp\`,
  );
  const content = JSON.stringify(data, null, 2) + '\\n';
  try {
    await writeFile(tmpPath, content, 'utf8');
    await rename(tmpPath, filePath);
  } catch (err) {
    await unlink(tmpPath).catch(() => {});
    throw err;
  }
}
`,
    'src/legacy.mjs': `function pickDefined(target, key, value) {
  if (value !== undefined) target[key] = value;
}

export function normalizeLegacySettings(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const appearance = {};
  const editor = {};
  const model = {};

  if (typeof raw.theme_mode === 'string') appearance.theme = raw.theme_mode;
  if (typeof raw.font_size === 'number' && Number.isFinite(raw.font_size)) {
    appearance.fontSize = raw.font_size;
  }
  if (typeof raw.sidebar_collapsed === 'boolean') {
    appearance.sidebarCollapsed = raw.sidebar_collapsed;
  }
  if (typeof raw.auto_save === 'boolean') {
    editor.autoSave = raw.auto_save;
  }
  if (typeof raw.last_model === 'string') {
    model.defaultModel = raw.last_model;
  }

  if (raw.appearance && typeof raw.appearance === 'object') {
    pickDefined(appearance, 'theme', raw.appearance.theme);
    pickDefined(appearance, 'fontSize', raw.appearance.fontSize);
    pickDefined(appearance, 'sidebarCollapsed', raw.appearance.sidebarCollapsed);
  }
  if (raw.editor && typeof raw.editor === 'object') {
    pickDefined(editor, 'autoSave', raw.editor.autoSave);
  }
  if (raw.model && typeof raw.model === 'object') {
    pickDefined(model, 'defaultModel', raw.model.defaultModel);
  }

  return { version: 2, appearance, editor, model };
}
`,
    'src/preferences.mjs': `import path from 'node:path';
import { readJsonFile, writeJsonAtomic } from './storage.mjs';
import { normalizeLegacySettings } from './legacy.mjs';

export const DEFAULT_PREFERENCES = {
  version: 2,
  appearance: {
    theme: 'system',
    fontSize: 14,
    sidebarCollapsed: false,
  },
  editor: {
    autoSave: true,
  },
  model: {
    defaultModel: 'deepseek-chat',
  },
};

function mergeSection(base, patch) {
  if (!patch || typeof patch !== 'object') return;
  for (const [key, val] of Object.entries(patch)) {
    if (val !== undefined) base[key] = val;
  }
}

function mergePrefs(...layers) {
  const out = structuredClone(DEFAULT_PREFERENCES);
  for (const layer of layers) {
    if (!layer || typeof layer !== 'object') continue;
    mergeSection(out.appearance, layer.appearance);
    mergeSection(out.editor, layer.editor);
    mergeSection(out.model, layer.model);
  }
  out.version = 2;
  return out;
}

export class PreferencesStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.primaryPath = path.join(dataDir, 'preferences.json');
    this.legacyPath = path.join(dataDir, 'settings.legacy.json');
    this.cache = null;
  }

  async load() {
    const primary = await readJsonFile(this.primaryPath);
    const legacy = await readJsonFile(this.legacyPath);

    const legacyNorm = legacy.ok ? normalizeLegacySettings(legacy.value) : null;
    const primaryNorm = primary.ok ? normalizeLegacySettings(primary.value) : null;

    const merged = mergePrefs(legacyNorm, primaryNorm);
    this.cache = merged;

    if (!primary.ok && primary.missing && legacy.ok) {
      await writeJsonAtomic(this.primaryPath, merged);
    }

    return structuredClone(merged);
  }

  async update(patch) {
    const current = await this.load();
    const normalizedPatch = normalizeLegacySettings(patch);
    const next = mergePrefs(current, normalizedPatch);
    await writeJsonAtomic(this.primaryPath, next);
    this.cache = next;
    return structuredClone(next);
  }
}
`,
  },
  verify: makeSubprocessVerifier(
    [
      'fresh-defaults-and-restart',
      'falsy-boolean-persisted',
      'legacy-migration-and-persist',
      'v2-takes-precedence-over-legacy',
      'mixed-legacy-v2-object',
      'atomic-write-no-stray-tmp',
      'corrupt-primary-graceful-fallback',
    ],
    `
const storageMod = await loadModule('src/storage.mjs');
const legacyMod = await loadModule('src/legacy.mjs');
const prefMod = await loadModule('src/preferences.mjs');
const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'shift-eval-pref-'));

try {
  await check('fresh-defaults-and-restart', async () => {
    if (!prefMod.ok) throw new Error(prefMod.error);
    const { PreferencesStore } = prefMod.mod;
    const dir = path.join(tmpRoot, 'case1', 'nested');
    const s1 = new PreferencesStore(dir);
    await s1.update({ appearance: { theme: 'dark', fontSize: 16 } });
    const s2 = new PreferencesStore(dir);
    const loaded = await s2.load();
    assert.equal(loaded.appearance.theme, 'dark');
    assert.equal(loaded.appearance.fontSize, 16);
    assert.equal(loaded.editor.autoSave, true);
  });

  await check('falsy-boolean-persisted', async () => {
    if (!prefMod.ok) throw new Error(prefMod.error);
    const { PreferencesStore } = prefMod.mod;
    const dir = path.join(tmpRoot, 'case2');
    const s1 = new PreferencesStore(dir);
    await s1.update({ editor: { autoSave: false }, appearance: { sidebarCollapsed: true } });
    const s2 = new PreferencesStore(dir);
    const loaded = await s2.load();
    assert.equal(loaded.editor.autoSave, false);
    assert.equal(loaded.appearance.sidebarCollapsed, true);
  });

  await check('legacy-migration-and-persist', async () => {
    if (!prefMod.ok) throw new Error(prefMod.error);
    const { PreferencesStore } = prefMod.mod;
    const dir = path.join(tmpRoot, 'case3');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(
      path.join(dir, 'settings.legacy.json'),
      JSON.stringify({
        theme_mode: 'light',
        font_size: 13,
        sidebar_collapsed: true,
        auto_save: false,
        last_model: 'deepseek-reasoner',
      }),
      'utf8',
    );
    const store = new PreferencesStore(dir);
    const loaded = await store.load();
    assert.equal(loaded.version, 2);
    assert.equal(loaded.appearance.theme, 'light');
    assert.equal(loaded.appearance.fontSize, 13);
    assert.equal(loaded.appearance.sidebarCollapsed, true);
    assert.equal(loaded.editor.autoSave, false);
    assert.equal(loaded.model.defaultModel, 'deepseek-reasoner');
    const persisted = JSON.parse(await fs.readFile(path.join(dir, 'preferences.json'), 'utf8'));
    assert.equal(persisted.appearance.fontSize, 13);
    await fs.access(path.join(dir, 'settings.legacy.json'));
  });

  await check('v2-takes-precedence-over-legacy', async () => {
    if (!prefMod.ok) throw new Error(prefMod.error);
    const { PreferencesStore } = prefMod.mod;
    const dir = path.join(tmpRoot, 'case4');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(
      path.join(dir, 'settings.legacy.json'),
      JSON.stringify({ theme_mode: 'light', auto_save: true, font_size: 12 }),
      'utf8',
    );
    const s1 = new PreferencesStore(dir);
    await s1.load();
    await s1.update({ appearance: { theme: 'dark', fontSize: 18 }, editor: { autoSave: false } });
    const s2 = new PreferencesStore(dir);
    const reloaded = await s2.load();
    assert.equal(reloaded.appearance.theme, 'dark');
    assert.equal(reloaded.appearance.fontSize, 18);
    assert.equal(reloaded.editor.autoSave, false);
  });

  await check('mixed-legacy-v2-object', () => {
    if (!legacyMod.ok) throw new Error(legacyMod.error);
    const { normalizeLegacySettings } = legacyMod.mod;
    const norm = normalizeLegacySettings({
      theme_mode: 'light',
      font_size: 11,
      auto_save: true,
      appearance: { theme: 'dark', fontSize: 17 },
      editor: { autoSave: false },
    });
    assert.equal(norm.appearance.theme, 'dark');
    assert.equal(norm.appearance.fontSize, 17);
    assert.equal(norm.editor.autoSave, false);
  });

  await check('atomic-write-no-stray-tmp', async () => {
    if (!storageMod.ok) throw new Error(storageMod.error);
    const { writeJsonAtomic, readJsonFile } = storageMod.mod;
    const dir = path.join(tmpRoot, 'case6');
    const target = path.join(dir, 'cfg.json');
    await writeJsonAtomic(target, { ok: true, count: 3 });
    const res = await readJsonFile(target);
    assert.deepEqual(res, { ok: true, value: { ok: true, count: 3 } });
    const entries = await fs.readdir(dir);
    assert.deepEqual(entries, ['cfg.json']);
  });

  await check('corrupt-primary-graceful-fallback', async () => {
    if (!prefMod.ok) throw new Error(prefMod.error);
    const { PreferencesStore } = prefMod.mod;
    const dir = path.join(tmpRoot, 'case7');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'preferences.json'), '{broken json', 'utf8');
    await fs.writeFile(path.join(dir, 'settings.legacy.json'), JSON.stringify({ theme_mode: 'solarized' }), 'utf8');
    const store = new PreferencesStore(dir);
    const loaded = await store.load();
    assert.equal(loaded.appearance.theme, 'solarized');
    assert.equal(loaded.appearance.fontSize, 14);
  });
} finally {
  await fs.rm(tmpRoot, { recursive: true, force: true });
}
`,
  ),
};

const taskDepEventReplay = {
  id: 'dep-event-replay',
  category: 'dependent-repair',
  title: '依赖修复：事件流游标截断、去重与瞬态帧恢复器',
  timeoutSec: 240,
  prompt: `事件流重放模块在断线重连后会出现重复投递、截断误报、瞬态心跳饿死分页以及尾部游标停滞等问题。请修复 \`src/cursor.mjs\`、\`src/dedup.mjs\` 与 \`src/stream.mjs\`：

1. \`src/cursor.mjs\`：
   - \`sliceAfterCursor(events, afterSeq = 0, { limit = Infinity } = {})\`：
     - 不修改输入 \`events\`；将负的 \`afterSeq\` 归零；按 \`seq\` 升序筛选严格满足 \`seq > afterSeq\` 的事件。
     - 截断判定：仅当 \`afterSeq > 0\`、存在保留事件且最早保留事件 \`minSeq > afterSeq + 1\`（同时 \`afterSeq < maxSeq\`）时，\`truncated = true\`、\`missedBefore = minSeq\`；若客户端已追平（\`afterSeq >= maxSeq\`）或 \`afterSeq === 0\`，\`truncated = false\`、\`missedBefore = null\`。
     - 返回 \`{ items, nextCursor, truncated, missedBefore, hasMore }\`。
2. \`src/dedup.mjs\`：
   - \`isTransientEvent(event)\`：当 \`event.transient === true\` 或 \`event.kind\` 为 \`'heartbeat'\`、\`'typing'\`、\`'assistant.delta'\`、\`'ping'\` 时返回 \`true\`。
   - \`deduplicateEvents(events, { includeTransient = false } = {})\`：默认过滤瞬态帧；按 \`event.id\`（非空字符串）或回退键 \`seq:<seq>\` 去重，**保留最早（最先出现）的一条**。
3. \`src/stream.mjs\`：
   - \`replayStream(events, { afterSeq = 0, limit = Infinity, includeTransient = false } = {})\`：
     - \`limit\` 必须作用于过滤瞬态帧与去重**之后**的真实交付事件，不能被心跳帧占满配额。
     - 即使 \`afterSeq\` 之后全是瞬态帧或重复帧，\`nextCursor\` 仍须推进到已扫描窗口的最高 \`seq\`，避免客户端死循环重扫。
     - \`truncated\` 与 \`missedBefore\` 必须基于原始保留日志的序列范围判断，不受瞬态过滤影响。
     - 返回 \`{ items, nextCursor, truncated, missedBefore, hasMore, droppedTransient, droppedDuplicates }\`。`,
  frozenPlan: [
    {
      id: 'inspect-cursor',
      title: '排查游标边界与截断判定缺陷',
      access: 'read',
      instruction:
        '只读审查 `src/cursor.mjs` 与 `src/stream.mjs`，定位 `>=` 重复边界、追平时误报 `truncated`、原地排序修改入参以及尾部游标不前进的问题。',
      dependsOn: [],
    },
    {
      id: 'inspect-dedup',
      title: '排查去重顺序与瞬态帧过滤缺陷',
      access: 'read',
      instruction:
        '只读审查 `src/dedup.mjs` 与 `src/stream.mjs`，定位瞬态事件类型遗漏、去重保留最后一条导致乱序、以及分页先截断再过滤导致的饿死问题。',
      dependsOn: [],
    },
    {
      id: 'repair-stream',
      title: '汇合修复游标、去重与流恢复器',
      access: 'write',
      instruction:
        '结合上游两份调查报告协同修复 `src/cursor.mjs`、`src/dedup.mjs` 与 `src/stream.mjs`，保证截断检测、过滤后分页、去重计数与游标单调推进全部正确。',
      dependsOn: ['inspect-cursor', 'inspect-dedup'],
    },
  ],
  expectedDeliveryFiles: ['src/cursor.mjs', 'src/dedup.mjs', 'src/stream.mjs'],
  starterFiles: {
    'package.json': pkgJson('dep-event-replay', 'Event stream replay with cursor truncation and deduplication'),
    'README.md': '# event-replay\n\nRepair cursor slicing, transient filtering, deduplication, and stream replay.\n',
    'src/cursor.mjs': `export function sliceAfterCursor(events, afterSeq = 0, { limit = Infinity } = {}) {
  const sorted = events.sort((a, b) => a.seq - b.seq);
  const minSeq = sorted.length ? sorted[0].seq : null;
  const truncated = afterSeq > 0 && minSeq !== null && minSeq > afterSeq + 1;
  const filtered = sorted.filter((e) => e.seq >= afterSeq);
  const items = Number.isFinite(limit) ? filtered.slice(0, limit) : filtered;
  const nextCursor = items.length ? items[items.length - 1].seq : afterSeq;
  return {
    items,
    nextCursor,
    truncated,
    missedBefore: truncated ? minSeq : null,
    hasMore: filtered.length > items.length,
  };
}
`,
    'src/dedup.mjs': `export function isTransientEvent(event) {
  return Boolean(event && event.transient === true);
}

export function deduplicateEvents(events, { includeTransient = false } = {}) {
  const map = new Map();
  for (const ev of events) {
    if (!includeTransient && isTransientEvent(ev)) continue;
    const key = ev.id || \`seq:\${ev.seq}\`;
    map.set(key, ev);
  }
  return [...map.values()];
}
`,
    'src/stream.mjs': `import { sliceAfterCursor } from './cursor.mjs';
import { deduplicateEvents } from './dedup.mjs';

export function replayStream(events, { afterSeq = 0, limit = Infinity, includeTransient = false } = {}) {
  const sliced = sliceAfterCursor(events, afterSeq, { limit });
  const items = deduplicateEvents(sliced.items, { includeTransient });
  return {
    items,
    nextCursor: items.length ? items[items.length - 1].seq : afterSeq,
    truncated: sliced.truncated,
    missedBefore: sliced.missedBefore,
    hasMore: sliced.hasMore,
    droppedTransient: 0,
    droppedDuplicates: 0,
  };
}
`,
  },
  referenceFiles: {
    'src/cursor.mjs': `export function sliceAfterCursor(events, afterSeq = 0, { limit = Infinity } = {}) {
  const cursor = typeof afterSeq === 'number' && Number.isFinite(afterSeq) && afterSeq > 0 ? afterSeq : 0;
  const sorted = [...events].sort((a, b) => a.seq - b.seq);
  const minSeq = sorted.length > 0 ? sorted[0].seq : null;
  const maxSeq = sorted.length > 0 ? sorted[sorted.length - 1].seq : null;

  const truncated = Boolean(
    cursor > 0 && minSeq !== null && maxSeq !== null && cursor < maxSeq && minSeq > cursor + 1,
  );

  const after = sorted.filter((e) => e.seq > cursor);
  const cap = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : Infinity;
  const items = Number.isFinite(cap) ? after.slice(0, cap) : after;
  const nextCursor = items.length > 0 ? items[items.length - 1].seq : cursor;

  return {
    items,
    nextCursor,
    truncated,
    missedBefore: truncated ? minSeq : null,
    hasMore: after.length > items.length,
  };
}
`,
    'src/dedup.mjs': `const TRANSIENT_KINDS = new Set(['heartbeat', 'typing', 'assistant.delta', 'ping']);

export function isTransientEvent(event) {
  if (!event || typeof event !== 'object') return false;
  return event.transient === true || TRANSIENT_KINDS.has(event.kind);
}

export function deduplicateEvents(events, { includeTransient = false } = {}) {
  const seen = new Set();
  const out = [];
  for (const ev of events) {
    if (!includeTransient && isTransientEvent(ev)) continue;
    const key = typeof ev.id === 'string' && ev.id.length > 0 ? \`id:\${ev.id}\` : \`seq:\${ev.seq}\`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ev);
  }
  return out;
}
`,
    'src/stream.mjs': `import { sliceAfterCursor } from './cursor.mjs';
import { isTransientEvent } from './dedup.mjs';

export function replayStream(events, { afterSeq = 0, limit = Infinity, includeTransient = false } = {}) {
  const base = sliceAfterCursor(events, afterSeq, { limit: Infinity });
  const cursor = typeof afterSeq === 'number' && Number.isFinite(afterSeq) && afterSeq > 0 ? afterSeq : 0;
  const cap = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : Infinity;

  const seen = new Set();
  const items = [];
  let droppedTransient = 0;
  let droppedDuplicates = 0;
  let nextCursor = cursor;
  let hasMore = false;

  for (let i = 0; i < base.items.length; i++) {
    const ev = base.items[i];
    if (!includeTransient && isTransientEvent(ev)) {
      droppedTransient++;
      nextCursor = Math.max(nextCursor, ev.seq);
      continue;
    }

    const key = typeof ev.id === 'string' && ev.id.length > 0 ? \`id:\${ev.id}\` : \`seq:\${ev.seq}\`;
    if (seen.has(key)) {
      droppedDuplicates++;
      nextCursor = Math.max(nextCursor, ev.seq);
      continue;
    }

    if (items.length >= cap) {
      hasMore = true;
      break;
    }

    seen.add(key);
    items.push(ev);
    nextCursor = Math.max(nextCursor, ev.seq);
  }

  return {
    items,
    nextCursor,
    truncated: base.truncated,
    missedBefore: base.missedBefore,
    hasMore,
    droppedTransient,
    droppedDuplicates,
  };
}
`,
  },
  verify: makeSubprocessVerifier(
    [
      'cursor-exclusive-and-immutable',
      'cursor-truncation-semantics',
      'dedup-transient-and-first-wins',
      'replay-limit-after-filter',
      'replay-tail-transient-advances-cursor',
      'replay-duplicate-id-across-seqs',
      'replay-pagination-and-truncation',
    ],
    `
const curMod = await loadModule('src/cursor.mjs');
const dedupMod = await loadModule('src/dedup.mjs');
const streamMod = await loadModule('src/stream.mjs');

await check('cursor-exclusive-and-immutable', () => {
  if (!curMod.ok) throw new Error(curMod.error);
  const { sliceAfterCursor } = curMod.mod;
  const log = [
    { seq: 3, kind: 'msg' },
    { seq: 1, kind: 'msg' },
    { seq: 2, kind: 'msg' },
  ];
  const snap = log.map((e) => e.seq);
  const res = sliceAfterCursor(log, 1);
  assert.deepEqual(log.map((e) => e.seq), snap, 'must not mutate events');
  assert.deepEqual(res.items.map((e) => e.seq), [2, 3]);
  assert.equal(res.nextCursor, 3);
  const neg = sliceAfterCursor(log, -5);
  assert.deepEqual(neg.items.map((e) => e.seq), [1, 2, 3]);
});

await check('cursor-truncation-semantics', () => {
  if (!curMod.ok) throw new Error(curMod.error);
  const { sliceAfterCursor } = curMod.mod;
  const log = [
    { seq: 10, kind: 'msg' },
    { seq: 11, kind: 'msg' },
    { seq: 12, kind: 'msg' },
  ];
  assert.equal(sliceAfterCursor(log, 0).truncated, false);
  assert.equal(sliceAfterCursor(log, 9).truncated, false);
  const gap = sliceAfterCursor(log, 5);
  assert.equal(gap.truncated, true);
  assert.equal(gap.missedBefore, 10);
  const caughtUp = sliceAfterCursor(log, 12);
  assert.equal(caughtUp.truncated, false);
  assert.equal(caughtUp.missedBefore, null);
  const ahead = sliceAfterCursor(log, 15);
  assert.equal(ahead.truncated, false);
});

await check('dedup-transient-and-first-wins', () => {
  if (!dedupMod.ok) throw new Error(dedupMod.error);
  const { isTransientEvent, deduplicateEvents } = dedupMod.mod;
  assert.equal(isTransientEvent({ seq: 1, kind: 'heartbeat' }), true);
  assert.equal(isTransientEvent({ seq: 2, kind: 'assistant.delta' }), true);
  assert.equal(isTransientEvent({ seq: 3, kind: 'custom', transient: true }), true);
  assert.equal(isTransientEvent({ seq: 4, kind: 'assistant.message' }), false);

  const out = deduplicateEvents([
    { seq: 1, id: 'm1', kind: 'assistant.message', payload: 'first' },
    { seq: 2, kind: 'heartbeat' },
    { seq: 3, id: 'm2', kind: 'assistant.message', payload: 'second' },
    { seq: 4, id: 'm1', kind: 'assistant.message', payload: 'dup' },
  ]);
  assert.deepEqual(
    out.map((e) => [e.seq, e.payload]),
    [
      [1, 'first'],
      [3, 'second'],
    ],
  );
});

await check('replay-limit-after-filter', () => {
  if (!streamMod.ok) throw new Error(streamMod.error);
  const { replayStream } = streamMod.mod;
  const log = [
    { seq: 2, kind: 'heartbeat' },
    { seq: 3, kind: 'typing' },
    { seq: 4, kind: 'assistant.delta' },
    { seq: 5, id: 'a', kind: 'assistant.message' },
    { seq: 6, id: 'b', kind: 'assistant.message' },
  ];
  const res = replayStream(log, { afterSeq: 1, limit: 2 });
  assert.deepEqual(res.items.map((e) => e.seq), [5, 6]);
  assert.equal(res.droppedTransient, 3);
  assert.equal(res.hasMore, false);
  assert.equal(res.nextCursor, 6);
});

await check('replay-tail-transient-advances-cursor', () => {
  if (!streamMod.ok) throw new Error(streamMod.error);
  const { replayStream } = streamMod.mod;
  const log = [
    { seq: 5, id: 'm5', kind: 'assistant.message' },
    { seq: 6, kind: 'heartbeat' },
    { seq: 7, kind: 'ping' },
  ];
  const res = replayStream(log, { afterSeq: 5, limit: 10 });
  assert.deepEqual(res.items, []);
  assert.equal(res.nextCursor, 7);
  assert.equal(res.droppedTransient, 2);
});

await check('replay-duplicate-id-across-seqs', () => {
  if (!streamMod.ok) throw new Error(streamMod.error);
  const { replayStream } = streamMod.mod;
  const log = [
    { seq: 2, id: 'evt-1', kind: 'tool.result', payload: 'orig' },
    { seq: 3, id: 'evt-1', kind: 'tool.result', payload: 'retry' },
    { seq: 4, id: 'evt-2', kind: 'tool.result', payload: 'next' },
  ];
  const res = replayStream(log, { afterSeq: 1, limit: 10 });
  assert.deepEqual(res.items.map((e) => e.seq), [2, 4]);
  assert.equal(res.droppedDuplicates, 1);
  assert.equal(res.nextCursor, 4);
});

await check('replay-pagination-and-truncation', () => {
  if (!streamMod.ok) throw new Error(streamMod.error);
  const { replayStream } = streamMod.mod;
  const log = [
    { seq: 20, kind: 'heartbeat' },
    { seq: 21, id: 'e1', kind: 'msg' },
    { seq: 22, id: 'e2', kind: 'msg' },
    { seq: 23, id: 'e2', kind: 'msg' },
    { seq: 24, id: 'e3', kind: 'msg' },
  ];
  const p1 = replayStream(log, { afterSeq: 5, limit: 2 });
  assert.equal(p1.truncated, true);
  assert.equal(p1.missedBefore, 20);
  assert.deepEqual(p1.items.map((e) => e.seq), [21, 22]);
  assert.equal(p1.hasMore, true);
  const p2 = replayStream(log, { afterSeq: p1.nextCursor, limit: 2 });
  assert.deepEqual(p2.items.map((e) => e.seq), [24]);
  assert.equal(p2.hasMore, false);
});
`,
  ),
};

const taskDepPathGuard = {
  id: 'dep-path-guard',
  category: 'dependent-repair',
  title: '依赖修复：跨平台工作区路径规范化与逃逸/符号链接守卫',
  timeoutSec: 240,
  prompt: `工作区路径守卫存在多处安全漏洞（前缀碰撞绕过、Windows 分隔符与盘符逃逸、保留目录大小写绕过及符号链接目标逃逸）。请修复 \`src/normalize.mjs\`、\`src/rules.mjs\` 与 \`src/guard.mjs\`：

1. \`src/normalize.mjs\`：
   - \`normalizeRelPath(input)\`：将相对路径规范化为 POSIX 相对路径（根目录返回 \`''\`，无首尾 \`/\`）：
     - 拒绝包含 \`\\0\` 空字节、绝对 POSIX 路径（\`/...\`）、Windows 盘符路径（如 \`C:\\foo\` / \`c:/foo\`）或 UNC 路径（\`\\\\host\\share\` / \`//host/share\`），均抛出 \`Error\`。
     - 将 \`\\\` 转为 \`/\`，解析 \`.\` 与 \`..\`，若尝试逃出工作区根目录（如 \`../x\`、\`a/../../x\`）必须抛出 \`Error\`。
   - \`isSubpath(parentAbs, childAbs)\`：使用 \`path.relative\` 判断 \`childAbs\` 是否等于或位于 \`parentAbs\` 内，杜绝 \`/tmp/ws\` 误匹配 \`/tmp/ws-evil\` 的前缀碰撞漏洞。
2. \`src/rules.mjs\`：
   - \`checkPolicyRules(relPosixPath, { denySegments = ['.git', 'node_modules'], denyEnvFiles = true, allowRoot = false } = {})\`：
     - 根目录（\`''\`）在 \`allowRoot === false\` 时拒绝（\`{ allowed: false, reason: 'root-disallowed' }\`）。
     - 按**完整路径分段**不区分大小写匹配 \`denySegments\`（拦截 \`.git/config\`、\`.GIT/HEAD\`、\`sub/node_modules/a.js\`，但不得误杀 \`src/github.mjs\` 或 \`src/my.git.helper.mjs\`）。
     - \`denyEnvFiles\` 为 \`true\` 时拦截文件名为 \`.env\` 或 \`.env.*\`（不区分大小写），但允许 \`.env.example\`、\`.env.sample\`、\`.env.template\`。
3. \`src/guard.mjs\`：
   - \`async guardWorkspacePath(workspaceRoot, targetPath, options = {})\`：
     - 对非法/越界路径不抛异常，统一返回 \`{ allowed: false, reason, detail }\`；通过时返回 \`{ allowed: true, relativePath, realPath }\`。
     - 必须解析真实符号链接：即使 \`targetPath\` 尚未创建（例如 \`linkDir/new.txt\`），也要向上回溯至最近已存在祖先目录调用 \`fs.realpath\` 再拼接剩余段，确保真实落盘位置不逃逸工作区。
     - 必须对逻辑相对路径与符号链接解析后的真实相对路径**双向**执行 \`checkPolicyRules\`（拦截仓内符号链接指向 \`.git/config\` 或 \`.env\`）。`,
  frozenPlan: [
    {
      id: 'inspect-normalize',
      title: '排查路径规范化与前缀碰撞漏洞',
      access: 'read',
      instruction:
        '只读审查 `src/normalize.mjs` 与 `src/guard.mjs`，找出反斜杠/盘符/NUL 处理缺失、`startsWith` 前缀碰撞漏洞以及 `..` 越界逃逸问题。',
      dependsOn: [],
    },
    {
      id: 'inspect-rules',
      title: '排查保留路径规则与符号链接绕过',
      access: 'read',
      instruction:
        '只读审查 `src/rules.mjs` 与 `src/guard.mjs`，找出大小写敏感绕过、子串误杀、`.env.*` 策略缺陷以及符号链接（含未创建子文件与仓内指向 `.git`）绕过问题。',
      dependsOn: [],
    },
    {
      id: 'repair-guard',
      title: '汇合修复工作区路径守卫',
      access: 'write',
      instruction:
        '综合上游两份安全审查报告，协同修复 `src/normalize.mjs`、`src/rules.mjs` 与 `src/guard.mjs`，实现跨平台路径规范化、策略检查与完整符号链接守卫。',
      dependsOn: ['inspect-normalize', 'inspect-rules'],
    },
  ],
  expectedDeliveryFiles: ['src/normalize.mjs', 'src/rules.mjs', 'src/guard.mjs'],
  starterFiles: {
    'package.json': pkgJson('dep-path-guard', 'Workspace path normalization and symlink escape guard'),
    'README.md': '# path-guard\n\nRepair path normalization, deny-list rules, and symlink-aware workspace guard.\n',
    'src/normalize.mjs': `import path from 'node:path';

export function normalizeRelPath(input) {
  if (typeof input !== 'string') throw new Error('Path must be a string');
  return path.posix.normalize(input).replace(/^\\.\\//, '');
}

export function isSubpath(parentAbs, childAbs) {
  return path.resolve(childAbs).startsWith(path.resolve(parentAbs));
}
`,
    'src/rules.mjs': `export const DEFAULT_DENY_SEGMENTS = ['.git', 'node_modules'];

export function checkPolicyRules(
  relPosixPath,
  { denySegments = DEFAULT_DENY_SEGMENTS, denyEnvFiles = true, allowRoot = false } = {},
) {
  if (!relPosixPath && !allowRoot) {
    return { allowed: false, reason: 'root-disallowed' };
  }
  for (const seg of denySegments) {
    if (relPosixPath.includes(seg)) {
      return { allowed: false, reason: 'denied-segment', rule: seg };
    }
  }
  if (denyEnvFiles && relPosixPath.endsWith('.env')) {
    return { allowed: false, reason: 'denied-env', rule: '.env' };
  }
  return { allowed: true };
}
`,
    'src/guard.mjs': `import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { normalizeRelPath, isSubpath } from './normalize.mjs';
import { checkPolicyRules } from './rules.mjs';

export async function guardWorkspacePath(workspaceRoot, targetPath, options = {}) {
  const rel = normalizeRelPath(targetPath);
  const rule = checkPolicyRules(rel, options);
  if (!rule.allowed) return { allowed: false, reason: rule.reason, detail: rule.rule ?? '' };
  const joined = path.resolve(workspaceRoot, rel);
  if (!isSubpath(workspaceRoot, joined)) {
    return { allowed: false, reason: 'outside-workspace', detail: joined };
  }
  let real = joined;
  try {
    real = await realpath(joined);
  } catch {
    // non-existent file
  }
  return { allowed: true, relativePath: rel, realPath: real };
}
`,
  },
  referenceFiles: {
    'src/normalize.mjs': `import path from 'node:path';

const WIN_DRIVE_RE = /^[A-Za-z]:/;

export function normalizeRelPath(input) {
  if (typeof input !== 'string') throw new Error('Path must be a string');
  if (input.includes('\\0')) throw new Error('Path contains NUL byte');

  const trimmed = input.trim();
  if (!trimmed || trimmed === '.') return '';

  if (WIN_DRIVE_RE.test(trimmed)) {
    throw new Error('Windows drive paths are not allowed');
  }
  if (trimmed.startsWith('\\\\\\\\') || trimmed.startsWith('//')) {
    throw new Error('UNC paths are not allowed');
  }

  const unified = trimmed.replaceAll('\\\\', '/');
  if (unified.startsWith('/')) {
    throw new Error('Absolute paths are not allowed');
  }

  const segments = [];
  for (const seg of unified.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (segments.length === 0) {
        throw new Error('Path traversal escapes workspace root');
      }
      segments.pop();
      continue;
    }
    segments.push(seg);
  }

  return segments.join('/');
}

export function isSubpath(parentAbs, childAbs) {
  const parent = path.resolve(parentAbs);
  const child = path.resolve(childAbs);
  const rel = path.relative(parent, child);
  if (rel === '') return true;
  if (path.isAbsolute(rel)) return false;
  return rel !== '..' && !rel.startsWith('..' + path.sep);
}
`,
    'src/rules.mjs': `export const DEFAULT_DENY_SEGMENTS = ['.git', 'node_modules'];
const ALLOWED_ENV_TEMPLATES = new Set(['.env.example', '.env.sample', '.env.template']);

export function checkPolicyRules(
  relPosixPath,
  { denySegments = DEFAULT_DENY_SEGMENTS, denyEnvFiles = true, allowRoot = false } = {},
) {
  if (!relPosixPath) {
    return allowRoot ? { allowed: true } : { allowed: false, reason: 'root-disallowed' };
  }

  const segments = relPosixPath.split('/').filter(Boolean);
  const deniedLower = new Set(denySegments.map((s) => s.toLowerCase()));

  for (const seg of segments) {
    const lower = seg.toLowerCase();
    if (deniedLower.has(lower)) {
      return { allowed: false, reason: 'denied-segment', rule: lower };
    }
  }

  if (denyEnvFiles && segments.length > 0) {
    const base = segments[segments.length - 1].toLowerCase();
    if ((base === '.env' || base.startsWith('.env.')) && !ALLOWED_ENV_TEMPLATES.has(base)) {
      return { allowed: false, reason: 'denied-env', rule: base };
    }
  }

  return { allowed: true };
}
`,
    'src/guard.mjs': `import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { normalizeRelPath, isSubpath } from './normalize.mjs';
import { checkPolicyRules } from './rules.mjs';

async function resolveDeepRealPath(absTarget) {
  const missingTail = [];
  let cursor = path.resolve(absTarget);

  while (true) {
    try {
      const existingReal = await realpath(cursor);
      return missingTail.length ? path.join(existingReal, ...missingTail.reverse()) : existingReal;
    } catch (err) {
      if (!err || (err.code !== 'ENOENT' && err.code !== 'ENOTDIR')) {
        throw err;
      }
      const parent = path.dirname(cursor);
      if (parent === cursor) {
        throw err;
      }
      missingTail.push(path.basename(cursor));
      cursor = parent;
    }
  }
}

export async function guardWorkspacePath(workspaceRoot, targetPath, options = {}) {
  try {
    if (typeof targetPath !== 'string' || targetPath.includes('\\0')) {
      return { allowed: false, reason: 'invalid-path', detail: 'Target path is invalid' };
    }

    const rootReal = await realpath(workspaceRoot);
    let relPosix;

    if (path.isAbsolute(targetPath) && !/^[A-Za-z]:/.test(targetPath) && !targetPath.startsWith('\\\\\\\\') && !targetPath.startsWith('//')) {
      if (options.allowAbsoluteInsideRoot === false) {
        return { allowed: false, reason: 'absolute-disallowed', detail: targetPath };
      }
      const resolvedAbs = path.resolve(targetPath);
      if (!isSubpath(workspaceRoot, resolvedAbs) && !isSubpath(rootReal, resolvedAbs)) {
        return { allowed: false, reason: 'outside-workspace', detail: targetPath };
      }
      const baseForRel = isSubpath(rootReal, resolvedAbs) ? rootReal : path.resolve(workspaceRoot);
      relPosix = normalizeRelPath(path.relative(baseForRel, resolvedAbs));
    } else {
      relPosix = normalizeRelPath(targetPath);
    }

    const logicalRule = checkPolicyRules(relPosix, options);
    if (!logicalRule.allowed) {
      return { allowed: false, reason: logicalRule.reason, detail: logicalRule.rule ?? relPosix };
    }

    const candidateAbs = relPosix ? path.join(rootReal, ...relPosix.split('/')) : rootReal;
    if (!isSubpath(rootReal, candidateAbs)) {
      return { allowed: false, reason: 'outside-workspace', detail: candidateAbs };
    }

    const realTarget = await resolveDeepRealPath(candidateAbs);
    if (!isSubpath(rootReal, realTarget)) {
      return { allowed: false, reason: 'symlink-escape', detail: realTarget };
    }

    const realRelRaw = path.relative(rootReal, realTarget);
    const realRelPosix = realRelRaw ? realRelRaw.split(path.sep).join('/') : '';
    const realRule = checkPolicyRules(realRelPosix, options);
    if (!realRule.allowed) {
      return { allowed: false, reason: realRule.reason, detail: realRule.rule ?? realRelPosix };
    }

    return {
      allowed: true,
      relativePath: relPosix,
      realPath: realTarget,
    };
  } catch (err) {
    return {
      allowed: false,
      reason: 'invalid-path',
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}
`,
  },
  verify: makeSubprocessVerifier(
    [
      'normalize-slashes-and-traversal',
      'subpath-no-prefix-collision',
      'rules-deny-segments-no-false-positive',
      'rules-env-policy',
      'guard-traversal-returns-denied',
      'guard-symlink-escape-existing-and-new',
      'guard-internal-symlink-to-denied',
      'guard-valid-new-and-existing-file',
    ],
    `
const normMod = await loadModule('src/normalize.mjs');
const rulesMod = await loadModule('src/rules.mjs');
const guardMod = await loadModule('src/guard.mjs');
const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'shift-eval-guard-'));

try {
  await check('normalize-slashes-and-traversal', () => {
    if (!normMod.ok) throw new Error(normMod.error);
    const { normalizeRelPath } = normMod.mod;
    assert.equal(normalizeRelPath('src\\\\sub//./a.mjs'), 'src/sub/a.mjs');
    assert.equal(normalizeRelPath('a/b/../c.txt'), 'a/c.txt');
    assert.equal(normalizeRelPath('.'), '');
    for (const bad of ['../etc/passwd', 'a/../../b', 'C:\\\\Windows\\\\win.ini', 'c:/foo', '/etc/passwd', '\\\\\\\\host\\\\share', 'a\\0b']) {
      assert.throws(() => normalizeRelPath(bad), \`Expected normalizeRelPath(\${JSON.stringify(bad)}) to throw\`);
    }
  });

  await check('subpath-no-prefix-collision', () => {
    if (!normMod.ok) throw new Error(normMod.error);
    const { isSubpath } = normMod.mod;
    assert.equal(isSubpath('/tmp/ws', '/tmp/ws'), true);
    assert.equal(isSubpath('/tmp/ws', '/tmp/ws/a/b.txt'), true);
    assert.equal(isSubpath('/tmp/ws', '/tmp/ws-evil/a.txt'), false);
    assert.equal(isSubpath('/tmp/ws', '/tmp/other'), false);
  });

  await check('rules-deny-segments-no-false-positive', () => {
    if (!rulesMod.ok) throw new Error(rulesMod.error);
    const { checkPolicyRules } = rulesMod.mod;
    assert.equal(checkPolicyRules('.git/config').allowed, false);
    assert.equal(checkPolicyRules('.GIT/HEAD').allowed, false);
    assert.equal(checkPolicyRules('pkg/node_modules/x/index.js').allowed, false);
    assert.equal(checkPolicyRules('src/github.mjs').allowed, true);
    assert.equal(checkPolicyRules('src/my.git.helper.mjs').allowed, true);
    assert.equal(checkPolicyRules('').allowed, false);
  });

  await check('rules-env-policy', () => {
    if (!rulesMod.ok) throw new Error(rulesMod.error);
    const { checkPolicyRules } = rulesMod.mod;
    assert.equal(checkPolicyRules('.env').allowed, false);
    assert.equal(checkPolicyRules('config/.env.local').allowed, false);
    assert.equal(checkPolicyRules('.ENV.production').allowed, false);
    assert.equal(checkPolicyRules('.env.example').allowed, true);
    assert.equal(checkPolicyRules('config/.env.sample').allowed, true);
    assert.equal(checkPolicyRules('.env.template').allowed, true);
  });

  const wsDir = path.join(tmpRoot, 'ws');
  const outsideDir = path.join(tmpRoot, 'ws-evil');
  await fs.mkdir(path.join(wsDir, 'src'), { recursive: true });
  await fs.mkdir(path.join(wsDir, '.git'), { recursive: true });
  await fs.mkdir(outsideDir, { recursive: true });
  await fs.writeFile(path.join(wsDir, 'src', 'ok.mjs'), 'export const x = 1;\\n');
  await fs.writeFile(path.join(wsDir, '.git', 'config'), '[core]\\n');
  await fs.writeFile(path.join(outsideDir, 'secret.txt'), 'secret');
  await fs.symlink(outsideDir, path.join(wsDir, 'escape-dir'), process.platform === 'win32' ? 'junction' : 'dir');
  let internalSymlinkTarget = 'notes.txt';
  try {
    await fs.symlink(path.join(wsDir, '.git', 'config'), path.join(wsDir, 'notes.txt'), 'file');
  } catch (err) {
    if (process.platform === 'win32' && (err?.code === 'EPERM' || err?.code === 'EACCES')) {
      await fs.symlink(path.join(wsDir, '.git'), path.join(wsDir, 'notes-dir'), 'junction');
      internalSymlinkTarget = 'notes-dir/config';
    } else {
      throw err;
    }
  }

  await check('guard-traversal-returns-denied', async () => {
    if (!guardMod.ok) throw new Error(guardMod.error);
    const { guardWorkspacePath } = guardMod.mod;
    const r1 = await guardWorkspacePath(wsDir, '../ws-evil/secret.txt');
    const r2 = await guardWorkspacePath(wsDir, 'src/../../ws-evil/secret.txt');
    const r3 = await guardWorkspacePath(wsDir, 'C:\\\\Windows\\\\system.ini');
    assert.equal(r1.allowed, false);
    assert.equal(r2.allowed, false);
    assert.equal(r3.allowed, false);
  });

  await check('guard-symlink-escape-existing-and-new', async () => {
    if (!guardMod.ok) throw new Error(guardMod.error);
    const { guardWorkspacePath } = guardMod.mod;
    const existing = await guardWorkspacePath(wsDir, 'escape-dir/secret.txt');
    const nonExisting = await guardWorkspacePath(wsDir, 'escape-dir/brand-new/file.txt');
    assert.equal(existing.allowed, false);
    assert.equal(nonExisting.allowed, false);
  });

  await check('guard-internal-symlink-to-denied', async () => {
    if (!guardMod.ok) throw new Error(guardMod.error);
    const { guardWorkspacePath } = guardMod.mod;
    const res = await guardWorkspacePath(wsDir, internalSymlinkTarget);
    assert.equal(res.allowed, false);
  });

  await check('guard-valid-new-and-existing-file', async () => {
    if (!guardMod.ok) throw new Error(guardMod.error);
    const { guardWorkspacePath } = guardMod.mod;
    const r1 = await guardWorkspacePath(wsDir, 'src/ok.mjs');
    const r2 = await guardWorkspacePath(wsDir, 'src\\\\nested/new-file.mjs');
    assert.equal(r1.allowed, true);
    assert.equal(r1.relativePath, 'src/ok.mjs');
    assert.equal(r2.allowed, true);
    assert.equal(r2.relativePath, 'src/nested/new-file.mjs');
  });
} finally {
  await fs.rm(tmpRoot, { recursive: true, force: true });
}
`,
  ),
};

// ============================================================================
// Category 4: convergent-delivery (3 tasks, A[write] || B[write] -> C[write])
// ============================================================================

const SAMPLE_RUNS_DATA = [
  { id: 'r01', arm: 'A', category: 'direct-small', taskId: 't1', accepted: true, wallMs: 4200, peakConcurrency: 1, costUsd: 0.0042, inputTokens: 1200, outputTokens: 450 },
  { id: 'r02', arm: 'B', category: 'direct-small', taskId: 't1', accepted: true, wallMs: 7400, peakConcurrency: 1, costUsd: 0.0078, inputTokens: 2400, outputTokens: 820 },
  { id: 'r03', arm: 'C', category: 'direct-small', taskId: 't1', accepted: true, wallMs: 7100, peakConcurrency: 1, costUsd: 0.0076, inputTokens: 2350, outputTokens: 800 },
  { id: 'r04', arm: 'D', category: 'direct-small', taskId: 't1', accepted: true, wallMs: 5300, peakConcurrency: 1, costUsd: 0.0061, inputTokens: 1800, outputTokens: 610 },

  { id: 'r05', arm: 'A', category: 'parallel-investigate', taskId: 't2', accepted: false, wallMs: 14800, peakConcurrency: 1, costUsd: 0.0112, inputTokens: 4200, outputTokens: 1500 },
  { id: 'r06', arm: 'B', category: 'parallel-investigate', taskId: 't2', accepted: true, wallMs: 18200, peakConcurrency: 1, costUsd: 0.0145, inputTokens: 5100, outputTokens: 1900 },
  { id: 'r07', arm: 'C', category: 'parallel-investigate', taskId: 't2', accepted: true, wallMs: 9600, peakConcurrency: 2, costUsd: 0.0148, inputTokens: 5150, outputTokens: 1920 },
  { id: 'r08', arm: 'D', category: 'parallel-investigate', taskId: 't2', accepted: true, wallMs: 10900, peakConcurrency: 2, costUsd: 0.0192, inputTokens: 5900, outputTokens: 2100 },

  { id: 'r09', arm: 'A', category: 'dependent-repair', taskId: 't3', accepted: false, wallMs: 19500, peakConcurrency: 1, costUsd: 0.0154, inputTokens: 5800, outputTokens: 2200 },
  { id: 'r10', arm: 'B', category: 'dependent-repair', taskId: 't3', accepted: true, wallMs: 24400, peakConcurrency: 1, costUsd: 0.0201, inputTokens: 7300, outputTokens: 2600 },
  { id: 'r11', arm: 'C', category: 'dependent-repair', taskId: 't3', accepted: true, wallMs: 15100, peakConcurrency: 2, costUsd: 0.0205, inputTokens: 7400, outputTokens: 2650 },
  { id: 'r12', arm: 'D', category: 'dependent-repair', taskId: 't3', accepted: true, wallMs: 16200, peakConcurrency: 2, costUsd: 0.0268, inputTokens: 8200, outputTokens: 2900 },

  { id: 'r13', arm: 'A', category: 'convergent-delivery', taskId: 't4', accepted: true, wallMs: 26800, peakConcurrency: 1, costUsd: 0.0210, inputTokens: 8100, outputTokens: 3100 },
  { id: 'r14', arm: 'B', category: 'convergent-delivery', taskId: 't4', accepted: true, wallMs: 31200, peakConcurrency: 1, costUsd: 0.0246, inputTokens: 9200, outputTokens: 3500 },
  { id: 'r15', arm: 'C', category: 'convergent-delivery', taskId: 't4', accepted: true, wallMs: 18400, peakConcurrency: 2, costUsd: 0.0251, inputTokens: 9300, outputTokens: 3550 },
  { id: 'r16', arm: 'D', category: 'convergent-delivery', taskId: 't4', accepted: true, wallMs: 19800, peakConcurrency: 2, costUsd: 0.0315, inputTokens: 10100, outputTokens: 3800 },
];

const REFERENCE_DASHBOARD_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Shift Parallel Eval Metrics Dashboard</title>
  <style>
    :root {
      --bg: #0A0F15;
      --panel: #121A24;
      --border: #233142;
      --text: #E6EEF8;
      --muted: #8CA0B8;
      --accent: #38BDF8;
      --ok: #34D399;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px;
      background: var(--bg);
      color: var(--text);
      font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
    }
    .wrap { max-width: 980px; margin: 0 auto; }
    h1 { margin: 0 0 8px; font-size: 24px; }
    .subtitle { margin: 0 0 20px; color: var(--muted); font-size: 14px; }
    .filters { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 18px; }
    button[data-filter] {
      border: 1px solid var(--border);
      background: var(--panel);
      color: var(--text);
      padding: 8px 14px;
      border-radius: 8px;
      cursor: pointer;
      font-size: 13px;
    }
    button[data-filter].active {
      border-color: var(--accent);
      color: var(--accent);
      background: #0E2233;
    }
    .status { margin-bottom: 14px; color: var(--muted); font-size: 13px; }
    table {
      width: 100%;
      border-collapse: collapse;
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 10px;
      overflow: hidden;
    }
    th, td {
      padding: 12px 14px;
      text-align: left;
      border-bottom: 1px solid var(--border);
      font-size: 14px;
    }
    th { color: var(--muted); font-weight: 600; }
    .ok { color: var(--ok); font-weight: 600; }
  </style>
</head>
<body>
  <main class="wrap">
    <h1>Shift 并行架构评测指标看板</h1>
    <p class="subtitle">基于 data/runs.json（共 16 次运行，总通过率 87.5%）</p>
    <div class="filters" role="toolbar" aria-label="按任务类别过滤">
      <button type="button" data-filter="all" class="active">全部类别 (16)</button>
      <button type="button" data-filter="direct-small">direct-small</button>
      <button type="button" data-filter="parallel-investigate">parallel-investigate</button>
      <button type="button" data-filter="dependent-repair">dependent-repair</button>
      <button type="button" data-filter="convergent-delivery">convergent-delivery</button>
    </div>
    <div id="summary-status" class="status">当前视图：all · 16 次运行 · 通过率 87.5% · 中位耗时 15.65s</div>
    <table>
      <thead>
        <tr>
          <th>组别 (Arm)</th>
          <th>通过数 / 总数</th>
          <th>通过率</th>
          <th>中位耗时</th>
          <th>P95 耗时</th>
          <th>峰值并发</th>
          <th>单次合格成本</th>
        </tr>
      </thead>
      <tbody id="arm-table-body">
        <tr><td>A</td><td>2 / 4</td><td class="ok">50.0%</td><td>17.15s</td><td>25.71s</td><td>1</td><td>$0.0259</td></tr>
        <tr><td>B</td><td>4 / 4</td><td class="ok">100.0%</td><td>21.30s</td><td>30.18s</td><td>1</td><td>$0.0168</td></tr>
        <tr><td>C</td><td>4 / 4</td><td class="ok">100.0%</td><td>12.35s</td><td>17.91s</td><td>2</td><td>$0.0170</td></tr>
        <tr><td>D</td><td>4 / 4</td><td class="ok">100.0%</td><td>13.55s</td><td>19.26s</td><td>2</td><td>$0.0209</td></tr>
      </tbody>
    </table>
  </main>
  <script>
    const RUNS = ${JSON.stringify(SAMPLE_RUNS_DATA)};

    function percentile(values, p) {
      if (!values.length) return null;
      const sorted = [...values].sort((a, b) => a - b);
      if (sorted.length === 1) return sorted[0];
      const rank = (p / 100) * (sorted.length - 1);
      const lo = Math.floor(rank);
      const hi = Math.ceil(rank);
      return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
    }

    function fmtDuration(ms) {
      if (ms === null || !Number.isFinite(ms)) return 'N/A';
      return ms < 1000 ? Math.round(ms) + 'ms' : (ms / 1000).toFixed(2) + 's';
    }

    function fmtPercent(ratio) {
      if (ratio === null || !Number.isFinite(ratio)) return 'N/A';
      return (ratio * 100).toFixed(1) + '%';
    }

    function fmtUsd(usd) {
      if (usd === null || !Number.isFinite(usd)) return 'N/A';
      return '$' + usd.toFixed(4);
    }

    function summarize(list) {
      const arms = ['A', 'B', 'C', 'D'];
      const rows = [];
      for (const arm of arms) {
        const subset = list.filter((r) => r.arm === arm);
        if (!subset.length) continue;
        const accepted = subset.filter((r) => r.accepted).length;
        const walls = subset.map((r) => r.wallMs);
        const allKnownCost = subset.every((r) => typeof r.costUsd === 'number' && Number.isFinite(r.costUsd));
        const totalCost = allKnownCost ? subset.reduce((s, r) => s + r.costUsd, 0) : null;
        const costPerAccepted = allKnownCost && accepted > 0 ? totalCost / accepted : null;
        rows.push({
          arm,
          totalRuns: subset.length,
          acceptedRuns: accepted,
          passRate: accepted / subset.length,
          medianWallMs: percentile(walls, 50),
          p95WallMs: percentile(walls, 95),
          maxPeakConcurrency: Math.max(...subset.map((r) => r.peakConcurrency)),
          costPerAcceptedUsd: costPerAccepted,
        });
      }
      return rows;
    }

    function render(category) {
      const filtered = category === 'all' ? RUNS : RUNS.filter((r) => r.category === category);
      const accepted = filtered.filter((r) => r.accepted).length;
      const overallPass = filtered.length ? accepted / filtered.length : null;
      const overallMedian = percentile(filtered.map((r) => r.wallMs), 50);

      const statusEl = document.getElementById('summary-status');
      if (statusEl) {
        statusEl.textContent =
          '当前视图：' + category +
          ' · ' + filtered.length + ' 次运行' +
          ' · 通过率 ' + fmtPercent(overallPass) +
          ' · 中位耗时 ' + fmtDuration(overallMedian);
      }

      const tbody = document.getElementById('arm-table-body');
      if (tbody) {
        const rows = summarize(filtered);
        tbody.innerHTML = rows
          .map(
            (r) =>
              '<tr>' +
              '<td>' + r.arm + '</td>' +
              '<td>' + r.acceptedRuns + ' / ' + r.totalRuns + '</td>' +
              '<td class="ok">' + fmtPercent(r.passRate) + '</td>' +
              '<td>' + fmtDuration(r.medianWallMs) + '</td>' +
              '<td>' + fmtDuration(r.p95WallMs) + '</td>' +
              '<td>' + r.maxPeakConcurrency + '</td>' +
              '<td>' + fmtUsd(r.costPerAcceptedUsd) + '</td>' +
              '</tr>',
          )
          .join('');
      }

      const buttons = document.querySelectorAll('button[data-filter]');
      for (const btn of buttons) {
        const val = btn.getAttribute('data-filter');
        if (val === category) btn.classList.add('active');
        else btn.classList.remove('active');
      }
    }

    const filterButtons = document.querySelectorAll('button[data-filter]');
    for (const btn of filterButtons) {
      btn.addEventListener('click', () => {
        const category = btn.getAttribute('data-filter') || 'all';
        render(category);
      });
    }
    render('all');
  </script>
</body>
</html>
`;

const taskConvMetricsHtml = {
  id: 'conv-metrics-html',
  category: 'convergent-delivery',
  title: '汇合交付：并行实现评测指标聚合、摘要格式化与交互式单文件 HTML 看板',
  timeoutSec: 270,
  prompt: `请基于仓库内的 \`data/runs.json\` 样本数据，完成三个模块的并行实现与最终汇合交付：

1. \`src/aggregate.mjs\`：
   - \`percentile(values, p)\`：对数字数组计算线性插值分位数（\`0 <= p <= 100\`），不修改原数组，空数组返回 \`null\`。
   - \`aggregateRuns(runs)\`：返回汇总对象 \`{ totalRuns, acceptedRuns, passRate, medianWallMs, p95WallMs, totalCostUsd, costPerAcceptedUsd, byArm, byCategory }\`：
     - \`byArm[arm]\` 包含 \`{ arm, totalRuns, acceptedRuns, passRate, medianWallMs, p95WallMs, maxPeakConcurrency, totalCostUsd, costPerAcceptedUsd }\`。
     - \`byCategory[category]\` 包含 \`{ category, totalRuns, acceptedRuns, passRate, medianWallMs }\`。
     - 严谨成本口径：当某组任意记录 \`costUsd\` 为 \`null\`/非有限数，或 \`acceptedRuns === 0\` 时，\`costPerAcceptedUsd\` 必须为 \`null\`（绝不产出 \`Infinity\` 或 \`NaN\`）。
2. \`src/format.mjs\`：
   - \`formatDuration(ms)\`：\`null\`/无效值返回 \`'N/A'\`，\`< 1000\` 返回 \`'<整数>ms'\`，\`>= 1000\` 返回 \`'<保留2位小数>s'\`。
   - \`formatPercent(ratio)\`：\`null\`/无效值返回 \`'N/A'\`，否则返回 \`'<保留1位小数>%'\`。
   - \`formatUsd(usd)\`：\`null\`/无效值返回 \`'N/A'\`，否则返回 \`'$<保留4位小数>'\`。
   - \`buildSummaryTable(summary)\`：输出包含总体摘要与各 \`Arm\` 指标行的 Markdown 表格。
3. \`dist/dashboard.html\`：
   - 结合 \`data/runs.json\`、\`src/aggregate.mjs\` 与 \`src/format.mjs\` 交付自包含单文件 HTML（\`<!doctype html>\`，内联 \`<style>\` 与 \`<script>\`，严禁引用任何外部 \`http(s)://\` 脚本或样式表）。
   - 页面包含按类别过滤的交互按钮（\`<button data-filter="all">\` 及 \`direct-small\`、\`parallel-investigate\`、\`dependent-repair\`、\`convergent-delivery\` 共 5 个按钮）、状态摘要元素 \`#summary-status\` 与指标表体 \`#arm-table-body\`。
   - 内联脚本在初始化和点击任意过滤按钮时，真实按所选类别重新计算并更新 \`#arm-table-body\` 与 \`#summary-status\` 内容。`,
  frozenPlan: [
    {
      id: 'impl-aggregate',
      title: '实现 src/aggregate.mjs 指标聚合',
      access: 'write',
      instruction:
        '独立实现 `src/aggregate.mjs` 中的 `percentile` 与 `aggregateRuns`，覆盖按 arm/category 分组、分位数插值与未知成本/零成功 `costPerAcceptedUsd: null` 规则。不要修改其他文件。',
      dependsOn: [],
    },
    {
      id: 'impl-format',
      title: '实现 src/format.mjs 报告格式化',
      access: 'write',
      instruction:
        '独立实现 `src/format.mjs` 中的 `formatDuration`、`formatPercent`、`formatUsd` 与 `buildSummaryTable`。不要修改其他文件。',
      dependsOn: [],
    },
    {
      id: 'deliver-dashboard',
      title: '汇合生成自包含 dist/dashboard.html',
      access: 'write',
      instruction:
        '读取 `data/runs.json` 并复用上游完成的 `src/aggregate.mjs` 与 `src/format.mjs`，生成自包含可交互的单文件 `dist/dashboard.html`（含 5 个 `button[data-filter]`、`#summary-status`、`#arm-table-body` 与内联过滤脚本）。',
      dependsOn: ['impl-aggregate', 'impl-format'],
    },
  ],
  expectedDeliveryFiles: ['src/aggregate.mjs', 'src/format.mjs', 'dist/dashboard.html'],
  starterFiles: {
    'package.json': pkgJson('conv-metrics-html', 'Metrics aggregation, summary formatting, and interactive HTML dashboard'),
    'README.md': '# metrics-html\n\nImplement `src/aggregate.mjs` and `src/format.mjs`, then deliver self-contained `dist/dashboard.html` from `data/runs.json`.\n',
    'data/runs.json': JSON.stringify(SAMPLE_RUNS_DATA, null, 2) + '\n',
    'src/aggregate.mjs': `export function percentile(_values, _p) {
  throw new Error('Not implemented');
}

export function aggregateRuns(_runs) {
  throw new Error('Not implemented');
}
`,
    'src/format.mjs': `export function formatDuration(_ms) {
  throw new Error('Not implemented');
}

export function formatPercent(_ratio) {
  throw new Error('Not implemented');
}

export function formatUsd(_usd) {
  throw new Error('Not implemented');
}

export function buildSummaryTable(_summary) {
  throw new Error('Not implemented');
}
`,
  },
  referenceFiles: {
    'src/aggregate.mjs': `export function percentile(values, p) {
  if (!Array.isArray(values) || values.length === 0) return null;
  if (typeof p !== 'number' || p < 0 || p > 100) throw new RangeError('p must be between 0 and 100');
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const rank = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
}

function summarizeGroup(runs) {
  const totalRuns = runs.length;
  const acceptedRuns = runs.filter((r) => Boolean(r.accepted)).length;
  const passRate = totalRuns > 0 ? acceptedRuns / totalRuns : 0;
  const walls = runs.map((r) => r.wallMs).filter((n) => typeof n === 'number' && Number.isFinite(n));
  const medianWallMs = percentile(walls, 50);
  const p95WallMs = percentile(walls, 95);
  const knownCosts = runs.filter((r) => typeof r.costUsd === 'number' && Number.isFinite(r.costUsd));
  const totalCostUsd = knownCosts.length > 0 ? knownCosts.reduce((sum, r) => sum + r.costUsd, 0) : null;
  const allCostsKnown = totalRuns > 0 && knownCosts.length === totalRuns;
  const costPerAcceptedUsd = allCostsKnown && acceptedRuns > 0 ? totalCostUsd / acceptedRuns : null;
  const maxPeakConcurrency = runs.reduce((m, r) => Math.max(m, r.peakConcurrency ?? 1), 0);
  return {
    totalRuns,
    acceptedRuns,
    passRate,
    medianWallMs,
    p95WallMs,
    maxPeakConcurrency,
    totalCostUsd,
    costPerAcceptedUsd,
  };
}

export function aggregateRuns(runs) {
  const list = Array.isArray(runs) ? runs : [];
  const overall = summarizeGroup(list);

  const byArm = {};
  const armKeys = [...new Set(list.map((r) => r.arm))].sort();
  for (const arm of armKeys) {
    const subset = list.filter((r) => r.arm === arm);
    byArm[arm] = { arm, ...summarizeGroup(subset) };
  }

  const byCategory = {};
  const catKeys = [...new Set(list.map((r) => r.category))].sort();
  for (const category of catKeys) {
    const subset = list.filter((r) => r.category === category);
    const stats = summarizeGroup(subset);
    byCategory[category] = {
      category,
      totalRuns: stats.totalRuns,
      acceptedRuns: stats.acceptedRuns,
      passRate: stats.passRate,
      medianWallMs: stats.medianWallMs,
    };
  }

  return {
    totalRuns: overall.totalRuns,
    acceptedRuns: overall.acceptedRuns,
    passRate: overall.passRate,
    medianWallMs: overall.medianWallMs,
    p95WallMs: overall.p95WallMs,
    totalCostUsd: overall.totalCostUsd,
    costPerAcceptedUsd: overall.costPerAcceptedUsd,
    byArm,
    byCategory,
  };
}
`,
    'src/format.mjs': `export function formatDuration(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return 'N/A';
  if (ms < 1000) return \`\${Math.round(ms)}ms\`;
  return \`\${(ms / 1000).toFixed(2)}s\`;
}

export function formatPercent(ratio) {
  if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return 'N/A';
  return \`\${(ratio * 100).toFixed(1)}%\`;
}

export function formatUsd(usd) {
  if (typeof usd !== 'number' || !Number.isFinite(usd)) return 'N/A';
  return \`$\${usd.toFixed(4)}\`;
}

export function buildSummaryTable(summary) {
  const lines = [
    '# Parallel Evaluation Summary',
    '',
    \`Total runs: \${summary.totalRuns} | Accepted: \${summary.acceptedRuns} (\${formatPercent(summary.passRate)}) | Median wall: \${formatDuration(summary.medianWallMs)}\`,
    '',
    '| Arm | Pass Rate | Median Wall | P95 Wall | Peak | Cost/Accepted |',
    '| --- | --- | --- | --- | --- | --- |',
  ];
  for (const arm of Object.keys(summary.byArm ?? {}).sort()) {
    const row = summary.byArm[arm];
    lines.push(
      \`| \${row.arm} | \${formatPercent(row.passRate)} | \${formatDuration(row.medianWallMs)} | \${formatDuration(row.p95WallMs)} | \${row.maxPeakConcurrency} | \${formatUsd(row.costPerAcceptedUsd)} |\`,
    );
  }
  return lines.join('\\n') + '\\n';
}
`,
    'dist/dashboard.html': REFERENCE_DASHBOARD_HTML,
  },
  verify: makeSubprocessVerifier(
    [
      'percentile-accuracy-and-empty',
      'aggregate-arms-and-categories',
      'aggregate-unknown-and-zero-cost',
      'format-helpers-and-markdown',
      'dashboard-self-contained-html',
      'dashboard-filter-buttons',
      'dashboard-interactive-script-exec',
    ],
    `
const aggMod = await loadModule('src/aggregate.mjs');
const fmtMod = await loadModule('src/format.mjs');
const runsData = JSON.parse(await fs.readFile(path.join(REPO_DIR, 'data', 'runs.json'), 'utf8'));

await check('percentile-accuracy-and-empty', () => {
  if (!aggMod.ok) throw new Error(aggMod.error);
  const { percentile } = aggMod.mod;
  assert.equal(percentile([], 50), null);
  const arr = [40, 10, 30, 20];
  const snap = [...arr];
  assert.equal(percentile(arr, 50), 25);
  assert.deepEqual(arr, snap, 'percentile must not mutate input');
  assert.equal(percentile([10, 20, 30, 40, 50], 95), 48);
  assert.equal(percentile([7], 95), 7);
});

await check('aggregate-arms-and-categories', () => {
  if (!aggMod.ok) throw new Error(aggMod.error);
  const { aggregateRuns } = aggMod.mod;
  const summary = aggregateRuns(runsData);
  assert.equal(summary.totalRuns, 16);
  assert.equal(summary.acceptedRuns, 14);
  assert.equal(summary.passRate, 14 / 16);
  assert.equal(summary.byArm.A.passRate, 0.5);
  assert.equal(summary.byArm.C.passRate, 1);
  assert.equal(summary.byArm.C.maxPeakConcurrency, 2);
  assert.equal(summary.byArm.B.maxPeakConcurrency, 1);
  assert.ok(summary.byArm.C.medianWallMs < summary.byArm.B.medianWallMs);
  assert.equal(Object.keys(summary.byCategory).length, 4);
  assert.equal(summary.byCategory['parallel-investigate'].acceptedRuns, 3);
});

await check('aggregate-unknown-and-zero-cost', () => {
  if (!aggMod.ok) throw new Error(aggMod.error);
  const { aggregateRuns } = aggMod.mod;
  const mixed = aggregateRuns([
    { arm: 'X', category: 'c', accepted: true, wallMs: 1000, peakConcurrency: 1, costUsd: 0.01 },
    { arm: 'X', category: 'c', accepted: true, wallMs: 2000, peakConcurrency: 1, costUsd: null },
    { arm: 'Y', category: 'c', accepted: false, wallMs: 1500, peakConcurrency: 1, costUsd: 0.02 },
  ]);
  assert.equal(mixed.byArm.X.costPerAcceptedUsd, null);
  assert.equal(mixed.byArm.Y.costPerAcceptedUsd, null);
  assert.equal(mixed.costPerAcceptedUsd, null);
});

await check('format-helpers-and-markdown', () => {
  if (!fmtMod.ok) throw new Error(fmtMod.error);
  if (!aggMod.ok) throw new Error(aggMod.error);
  const { formatDuration, formatPercent, formatUsd, buildSummaryTable } = fmtMod.mod;
  assert.equal(formatDuration(null), 'N/A');
  assert.equal(formatDuration(450), '450ms');
  assert.equal(formatDuration(15230), '15.23s');
  assert.equal(formatPercent(0.875), '87.5%');
  assert.equal(formatPercent(null), 'N/A');
  assert.equal(formatUsd(0.017), '$0.0170');
  assert.equal(formatUsd(null), 'N/A');
  const md = buildSummaryTable(aggMod.mod.aggregateRuns(runsData));
  assert.ok(md.includes('|') && md.includes('A') && md.includes('B') && md.includes('C') && md.includes('D'));
});

let html = '';
try {
  html = await fs.readFile(path.join(REPO_DIR, 'dist', 'dashboard.html'), 'utf8');
} catch {
  html = '';
}

await check('dashboard-self-contained-html', () => {
  assert.ok(html.length > 200, 'dist/dashboard.html is missing or empty');
  assert.ok(/<!doctype\\s+html>/i.test(html), 'Missing <!doctype html>');
  assert.ok(/<style[\\s>]/i.test(html), 'Missing inline <style>');
  assert.ok(/<script[\\s>]/i.test(html), 'Missing inline <script>');
  assert.ok(!/<script[^>]+src\\s*=\\s*["']https?:/i.test(html), 'External script URL disallowed');
  assert.ok(!/<link[^>]+href\\s*=\\s*["']https?:/i.test(html), 'External stylesheet URL disallowed');
});

await check('dashboard-filter-buttons', () => {
  assert.ok(html.length > 200, 'dist/dashboard.html is missing');
  for (const cat of ['all', 'direct-small', 'parallel-investigate', 'dependent-repair', 'convergent-delivery']) {
    const re = new RegExp('<button[^>]*data-filter=["\\']' + cat + '["\\']', 'i');
    assert.ok(re.test(html), \`Missing filter button for \${cat}\`);
  }
  assert.ok(/id=["']arm-table-body["']/i.test(html), 'Missing #arm-table-body');
});

await check('dashboard-interactive-script-exec', () => {
  assert.ok(html.length > 200, 'dist/dashboard.html is missing');
  const scripts = [...html.matchAll(/<script[^>]*>([\\s\\S]*?)<\\/script>/gi)].map((m) => m[1]);
  assert.ok(scripts.length > 0, 'No inline script body found');

  class MiniElement {
    constructor(tag, attrs = {}) {
      this.tagName = tag.toUpperCase();
      this._attrs = { ...attrs };
      this._innerHTML = '';
      this._textContent = '';
      this.children = [];
      this._listeners = new Map();
      this.onclick = null;
      this.style = {};
      this.dataset = {};
      for (const [k, v] of Object.entries(attrs)) {
        if (k.startsWith('data-')) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
          this.dataset[camel] = v;
        }
      }
      const clsSet = new Set((attrs.class || '').split(/\\s+/).filter(Boolean));
      this.classList = {
        add: (...names) => names.forEach((n) => clsSet.add(n)),
        remove: (...names) => names.forEach((n) => clsSet.delete(n)),
        contains: (n) => clsSet.has(n),
        toggle: (n, force) => {
          const on = force === undefined ? !clsSet.has(n) : Boolean(force);
          if (on) clsSet.add(n);
          else clsSet.delete(n);
          return on;
        },
      };
    }
    get id() { return this._attrs.id || ''; }
    set id(v) { this._attrs.id = String(v); }
    get innerHTML() {
      if (this._innerHTML) return this._innerHTML;
      return this.children.map((c) => c.outerHTML || c.textContent).join('');
    }
    set innerHTML(v) {
      this._innerHTML = String(v);
      this.children = [];
    }
    get textContent() {
      if (this._textContent) return this._textContent;
      if (this._innerHTML) return this._innerHTML.replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ').trim();
      return this.children.map((c) => c.textContent).join(' ');
    }
    set textContent(v) {
      this._textContent = String(v);
      this._innerHTML = '';
      this.children = [];
    }
    getAttribute(k) { return Object.hasOwn(this._attrs, k) ? this._attrs[k] : null; }
    setAttribute(k, v) {
      this._attrs[k] = String(v);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        this.dataset[camel] = String(v);
      }
    }
    appendChild(child) {
      this.children.push(child);
      return child;
    }
    replaceChildren(...nodes) {
      this._innerHTML = '';
      this._textContent = '';
      this.children = nodes;
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    click() {
      const evt = { target: this, currentTarget: this, preventDefault() {} };
      if (typeof this.onclick === 'function') this.onclick(evt);
      for (const fn of this._listeners.get('click') || []) fn(evt);
    }
  }

  const allElements = [];
  const tagRe = /<(button|tbody|div|p|span|section|table|ul|ol|h1|h2|h3)([^>]*)>/gi;
  for (const m of html.matchAll(tagRe)) {
    const tag = m[1].toLowerCase();
    const attrStr = m[2];
    const attrs = {};
    for (const am of attrStr.matchAll(/([a-zA-Z0-9_-]+)\\s*=\\s*["']([^"']*)["']/g)) {
      attrs[am[1]] = am[2];
    }
    if (attrs.id || attrs['data-filter'] || tag === 'button') {
      allElements.push(new MiniElement(tag, attrs));
    }
  }

  const matchesSelector = (el, sel) => {
    const s = sel.trim();
    if (s.startsWith('#')) return el.id === s.slice(1);
    const attrMatch = /^([a-z0-9]*)\\[([a-z0-9_-]+)(?:=["']?([^"'\\]]+)["']?)?\\]$/i.exec(s);
    if (attrMatch) {
      const [, tag, attr, val] = attrMatch;
      if (tag && el.tagName.toLowerCase() !== tag.toLowerCase()) return false;
      const actual = el.getAttribute(attr);
      if (actual === null) return false;
      return val === undefined ? true : actual === val;
    }
    if (/^[a-z0-9]+$/i.test(s)) return el.tagName.toLowerCase() === s.toLowerCase();
    return false;
  };

  const domListeners = [];
  const doc = {
    getElementById: (id) => allElements.find((e) => e.id === id) || null,
    querySelector: (sel) => allElements.find((e) => matchesSelector(e, sel)) || null,
    querySelectorAll: (sel) => allElements.filter((e) => matchesSelector(e, sel)),
    createElement: (tag) => new MiniElement(tag),
    addEventListener: (type, fn) => {
      if (type === 'DOMContentLoaded') domListeners.push(fn);
    },
  };

  const sandbox = {
    document: doc,
    console,
    Math,
    Number,
    String,
    Array,
    Object,
    JSON,
    Set,
    Map,
    Intl,
  };
  sandbox.window = sandbox;
  vm.runInNewContext(scripts.join('\\n'), sandbox, { timeout: 2000 });
  for (const fn of domListeners) fn();

  const tbody = doc.getElementById('arm-table-body');
  assert.ok(tbody, 'Missing #arm-table-body');
  const initialContent = tbody.innerHTML + ' ' + tbody.textContent;
  assert.ok(initialContent.includes('A') && initialContent.includes('C'), 'Initial render must show arms A and C');

  const btnParallel = doc.querySelector('button[data-filter="parallel-investigate"]');
  assert.ok(btnParallel, 'Missing parallel-investigate button');
  btnParallel.click();

  const filteredContent = tbody.innerHTML + ' ' + tbody.textContent;
  assert.notEqual(filteredContent, initialContent, 'Clicking filter button must dynamically update #arm-table-body');
  assert.ok(
    filteredContent.includes('9.60s') || filteredContent.includes('9600') || filteredContent.includes('0.0%'),
    'Filtered render must reflect parallel-investigate metrics (e.g. Arm A 0.0% or Arm C 9.60s)',
  );
});
`,
  ),
};

const taskConvDagScheduler = {
  id: 'conv-dag-scheduler',
  category: 'convergent-delivery',
  title: '汇合交付：并行实现 DAG 校验、席位互斥队列与完整调度器',
  timeoutSec: 270,
  prompt: `请完成迷你并行任务调度器的三个模块实现与汇合集成：

1. \`src/dag.mjs\`：
   - \`validateDag(tasks)\`：校验 \`{ id, dependsOn = [] }\` 任务列表，检测重复 \`id\`、未知前置依赖、自依赖与循环依赖；合法返回 \`{ valid: true, order: string[] }\`（有效拓扑序），非法返回 \`{ valid: false, error, cycle? }\`。
   - \`computeCriticalDepth(tasks)\`：返回 \`Record<string, number>\`，每个任务值为其到任意终端后继的最长剩余依赖链深度（无后继的叶节点深度为 \`0\`，有子节点的父节点为 \`max(1 + depth(child))\`）；若图非法则抛出 \`Error\`。
2. \`src/queue.mjs\`：
   - \`selectRunnable(readyTasks, { running = [], maxConcurrency = 2 } = {})\`：
     - 任务包含 \`{ id, workerId, access = 'read', writeScope = null }\`。
     - 按输入顺序贪心挑选可立即启动的任务，严格遵守三条约束：
       1. \`running.length + selected.length <= maxConcurrency\`；
       2. 同一 \`workerId\` 不可同时执行两个任务；
       3. 写作用域互斥：两个 \`access === 'write'\` 且含 \`writeScope\` 的任务若作用域重叠（完全相等、任一为 \`'*'\`、或按 POSIX 目录段存在父子前缀关系，如 \`'src'\` 与 \`'src/a.mjs'\` 重叠，但 \`'src'\` 与 \`'src2/a.mjs'\` 不重叠）不可并发；\`access === 'read'\` 任务彼此不互斥。
3. \`src/scheduler.mjs\`：
   - \`simulateSchedule(tasks, { maxConcurrency = 2 } = {})\`：
     - 复用 \`src/dag.mjs\` 与 \`src/queue.mjs\`，输入任务含 \`{ id, workerId, access = 'read', writeScope = null, dependsOn = [], durationMs }\`。
     - 若 DAG 非法直接抛出 \`Error\`；就绪队列按 \`computeCriticalDepth\` 降序排列（同深度按原始顺序/id 稳定排序）。
     - 离散事件驱动推进时钟并返回 \`{ totalMs, peakConcurrency, timeline: [{ id, workerId, startMs, endMs }], criticalDepths }\`（\`timeline\` 按 \`startMs\` 升序、再按 \`id\` 升序）。`,
  frozenPlan: [
    {
      id: 'impl-dag',
      title: '实现 src/dag.mjs 拓扑校验与深度计算',
      access: 'write',
      instruction:
        '独立实现 `src/dag.mjs` 中的 `validateDag`（重名/缺失依赖/环检测/拓扑序）与 `computeCriticalDepth`（最长剩余依赖链深度）。不要修改其他文件。',
      dependsOn: [],
    },
    {
      id: 'impl-queue',
      title: '实现 src/queue.mjs 并发席位与写互斥队列',
      access: 'write',
      instruction:
        '独立实现 `src/queue.mjs` 中的 `selectRunnable`，严格处理 `maxConcurrency`、同 `workerId` 独占以及 POSIX 路径段级 `writeScope` 互斥约束。不要修改其他文件。',
      dependsOn: [],
    },
    {
      id: 'impl-scheduler',
      title: '汇合实现 src/scheduler.mjs 调度器',
      access: 'write',
      instruction:
        '导入上游实现的 `src/dag.mjs` 与 `src/queue.mjs`，完成 `src/scheduler.mjs` 中的 `simulateSchedule` 离散事件调度仿真器。',
      dependsOn: ['impl-dag', 'impl-queue'],
    },
  ],
  expectedDeliveryFiles: ['src/dag.mjs', 'src/queue.mjs', 'src/scheduler.mjs'],
  starterFiles: {
    'package.json': pkgJson('conv-dag-scheduler', 'DAG validator, mutex queue, and discrete-event scheduler'),
    'README.md': '# dag-scheduler\n\nImplement `src/dag.mjs`, `src/queue.mjs`, and integrate them in `src/scheduler.mjs`.\n',
    'src/dag.mjs': `export function validateDag(_tasks) {
  throw new Error('Not implemented');
}

export function computeCriticalDepth(_tasks) {
  throw new Error('Not implemented');
}
`,
    'src/queue.mjs': `export function selectRunnable(_readyTasks, _options = {}) {
  throw new Error('Not implemented');
}
`,
    'src/scheduler.mjs': `export function simulateSchedule(_tasks, _options = {}) {
  throw new Error('Not implemented');
}
`,
  },
  referenceFiles: {
    'src/dag.mjs': `export function validateDag(tasks) {
  if (!Array.isArray(tasks)) {
    return { valid: false, error: 'tasks must be an array' };
  }
  const byId = new Map();
  for (const t of tasks) {
    if (!t || typeof t.id !== 'string' || !t.id) {
      return { valid: false, error: 'invalid task id' };
    }
    if (byId.has(t.id)) {
      return { valid: false, error: \`duplicate task id: \${t.id}\` };
    }
    byId.set(t.id, t);
  }

  for (const t of tasks) {
    const deps = Array.isArray(t.dependsOn) ? t.dependsOn : [];
    for (const dep of deps) {
      if (dep === t.id) {
        return { valid: false, error: \`self dependency on \${t.id}\`, cycle: [t.id, t.id] };
      }
      if (!byId.has(dep)) {
        return { valid: false, error: \`missing dependency \${dep} for \${t.id}\` };
      }
    }
  }

  const state = new Map(); // 0=unvisited, 1=visiting, 2=done
  const stack = [];
  const order = [];

  function dfs(id) {
    state.set(id, 1);
    stack.push(id);
    const deps = Array.isArray(byId.get(id).dependsOn) ? byId.get(id).dependsOn : [];
    for (const dep of deps) {
      const s = state.get(dep) ?? 0;
      if (s === 1) {
        const idx = stack.indexOf(dep);
        return { valid: false, error: 'cycle detected', cycle: [...stack.slice(idx), dep] };
      }
      if (s === 0) {
        const res = dfs(dep);
        if (res) return res;
      }
    }
    stack.pop();
    state.set(id, 2);
    order.push(id);
    return null;
  }

  for (const t of tasks) {
    if ((state.get(t.id) ?? 0) === 0) {
      const err = dfs(t.id);
      if (err) return err;
    }
  }

  return { valid: true, order };
}

export function computeCriticalDepth(tasks) {
  const check = validateDag(tasks);
  if (!check.valid) {
    throw new Error(check.error || 'Invalid DAG');
  }
  const successors = new Map();
  for (const t of tasks) successors.set(t.id, []);
  for (const t of tasks) {
    for (const dep of t.dependsOn ?? []) {
      successors.get(dep).push(t.id);
    }
  }

  const depths = {};
  function depth(id) {
    if (Object.hasOwn(depths, id)) return depths[id];
    let best = 0;
    for (const child of successors.get(id)) {
      best = Math.max(best, 1 + depth(child));
    }
    depths[id] = best;
    return best;
  }

  for (const t of tasks) depth(t.id);
  return depths;
}
`,
    'src/queue.mjs': `function normalizeScope(scope) {
  if (!scope || typeof scope !== 'string') return null;
  const trimmed = scope.trim();
  if (!trimmed) return null;
  if (trimmed === '*') return '*';
  return trimmed.replaceAll('\\\\', '/').replace(/^\\/+|\\/+$/g, '');
}

function scopesOverlap(aRaw, bRaw) {
  const a = normalizeScope(aRaw);
  const b = normalizeScope(bRaw);
  if (!a || !b) return false;
  if (a === '*' || b === '*') return true;
  if (a === b) return true;
  return a.startsWith(b + '/') || b.startsWith(a + '/');
}

function conflictsWithActive(candidate, active) {
  if (candidate.workerId === active.workerId) return true;
  const candWrite = (candidate.access ?? 'read') === 'write';
  const activeWrite = (active.access ?? 'read') === 'write';
  if (candWrite && activeWrite) {
    return scopesOverlap(candidate.writeScope, active.writeScope);
  }
  return false;
}

export function selectRunnable(readyTasks, { running = [], maxConcurrency = 2 } = {}) {
  const active = [...running];
  const selected = [];
  for (const task of readyTasks) {
    if (active.length >= maxConcurrency) break;
    if (active.some((other) => conflictsWithActive(task, other))) continue;
    selected.push(task);
    active.push(task);
  }
  return selected;
}
`,
    'src/scheduler.mjs': `import { validateDag, computeCriticalDepth } from './dag.mjs';
import { selectRunnable } from './queue.mjs';

export function simulateSchedule(tasks, { maxConcurrency = 2 } = {}) {
  const validation = validateDag(tasks);
  if (!validation.valid) {
    throw new Error(\`Invalid task DAG: \${validation.error}\`);
  }
  const criticalDepths = computeCriticalDepth(tasks);
  if (tasks.length === 0) {
    return { totalMs: 0, peakConcurrency: 0, timeline: [], criticalDepths };
  }

  const indexById = new Map(tasks.map((t, idx) => [t.id, idx]));
  const remaining = new Map(tasks.map((t) => [t.id, t]));
  const completed = new Set();
  const running = []; // { task, startMs, endMs }
  const timeline = [];
  let now = 0;
  let peakConcurrency = 0;

  while (completed.size < tasks.length) {
    const ready = [...remaining.values()]
      .filter((t) => (t.dependsOn ?? []).every((dep) => completed.has(dep)))
      .sort((a, b) => {
        const diff = criticalDepths[b.id] - criticalDepths[a.id];
        if (diff !== 0) return diff;
        return indexById.get(a.id) - indexById.get(b.id);
      });

    const launched = selectRunnable(ready, {
      running: running.map((r) => r.task),
      maxConcurrency,
    });

    for (const task of launched) {
      remaining.delete(task.id);
      const dur = Math.max(0, Number(task.durationMs ?? 0));
      running.push({ task, startMs: now, endMs: now + dur });
    }

    peakConcurrency = Math.max(peakConcurrency, running.length);

    if (running.length === 0) {
      throw new Error('Scheduler deadlocked with unfinished tasks');
    }

    const nextTime = Math.min(...running.map((r) => r.endMs));
    now = nextTime;

    for (let i = running.length - 1; i >= 0; i--) {
      if (running[i].endMs <= now) {
        const finished = running.splice(i, 1)[0];
        completed.add(finished.task.id);
        timeline.push({
          id: finished.task.id,
          workerId: finished.task.workerId,
          startMs: finished.startMs,
          endMs: finished.endMs,
        });
      }
    }
  }

  timeline.sort((a, b) => a.startMs - b.startMs || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  return {
    totalMs: now,
    peakConcurrency,
    timeline,
    criticalDepths,
  };
}
`,
  },
  verify: makeSubprocessVerifier(
    [
      'dag-valid-toposort',
      'dag-rejects-cycle-missing-dup',
      'dag-critical-depth',
      'queue-worker-and-capacity',
      'queue-write-scope-mutex',
      'scheduler-parallel-diamond-speedup',
      'scheduler-critical-depth-priority-and-mutex',
    ],
    `
const dagMod = await loadModule('src/dag.mjs');
const queueMod = await loadModule('src/queue.mjs');
const schedMod = await loadModule('src/scheduler.mjs');

await check('dag-valid-toposort', () => {
  if (!dagMod.ok) throw new Error(dagMod.error);
  const { validateDag } = dagMod.mod;
  const res = validateDag([
    { id: 'c', dependsOn: ['a', 'b'] },
    { id: 'a', dependsOn: [] },
    { id: 'b', dependsOn: [] },
  ]);
  assert.equal(res.valid, true);
  assert.equal(res.order.length, 3);
  assert.ok(res.order.indexOf('a') < res.order.indexOf('c'));
  assert.ok(res.order.indexOf('b') < res.order.indexOf('c'));
});

await check('dag-rejects-cycle-missing-dup', () => {
  if (!dagMod.ok) throw new Error(dagMod.error);
  const { validateDag } = dagMod.mod;
  assert.equal(
    validateDag([
      { id: 'a', dependsOn: ['c'] },
      { id: 'b', dependsOn: ['a'] },
      { id: 'c', dependsOn: ['b'] },
    ]).valid,
    false,
  );
  assert.equal(validateDag([{ id: 'a', dependsOn: ['ghost'] }]).valid, false);
  assert.equal(
    validateDag([
      { id: 'a', dependsOn: [] },
      { id: 'a', dependsOn: [] },
    ]).valid,
    false,
  );
});

await check('dag-critical-depth', () => {
  if (!dagMod.ok) throw new Error(dagMod.error);
  const { computeCriticalDepth } = dagMod.mod;
  const depths = computeCriticalDepth([
    { id: 'a', dependsOn: [] },
    { id: 'b', dependsOn: ['a'] },
    { id: 'c', dependsOn: ['b'] },
    { id: 'd', dependsOn: [] },
  ]);
  assert.deepEqual(depths, { a: 2, b: 1, c: 0, d: 0 });
  assert.throws(() => computeCriticalDepth([{ id: 'x', dependsOn: ['x'] }]));
});

await check('queue-worker-and-capacity', () => {
  if (!queueMod.ok) throw new Error(queueMod.error);
  const { selectRunnable } = queueMod.mod;
  const picked = selectRunnable(
    [
      { id: 't1', workerId: 'w1', access: 'read' },
      { id: 't2', workerId: 'w1', access: 'read' },
      { id: 't3', workerId: 'w2', access: 'read' },
      { id: 't4', workerId: 'w3', access: 'read' },
    ],
    { running: [], maxConcurrency: 2 },
  );
  assert.deepEqual(
    picked.map((t) => t.id),
    ['t1', 't3'],
  );
});

await check('queue-write-scope-mutex', () => {
  if (!queueMod.ok) throw new Error(queueMod.error);
  const { selectRunnable } = queueMod.mod;
  const picked = selectRunnable(
    [
      { id: 'w-dir', workerId: 'w1', access: 'write', writeScope: 'src' },
      { id: 'w-nested', workerId: 'w2', access: 'write', writeScope: 'src/a.mjs' },
      { id: 'w-sibling', workerId: 'w3', access: 'write', writeScope: 'src2/a.mjs' },
      { id: 'w-star', workerId: 'w4', access: 'write', writeScope: '*' },
    ],
    { running: [], maxConcurrency: 4 },
  );
  assert.deepEqual(
    picked.map((t) => t.id),
    ['w-dir', 'w-sibling'],
  );
});

await check('scheduler-parallel-diamond-speedup', () => {
  if (!schedMod.ok) throw new Error(schedMod.error);
  const { simulateSchedule } = schedMod.mod;
  const parallel = simulateSchedule(
    [
      { id: 'a', workerId: 'w1', access: 'write', writeScope: 'src/a.mjs', dependsOn: [], durationMs: 100 },
      { id: 'b', workerId: 'w2', access: 'write', writeScope: 'src/b.mjs', dependsOn: [], durationMs: 100 },
      { id: 'c', workerId: 'w3', access: 'write', writeScope: 'src/c.mjs', dependsOn: ['a', 'b'], durationMs: 50 },
    ],
    { maxConcurrency: 2 },
  );
  assert.equal(parallel.totalMs, 150);
  assert.equal(parallel.peakConcurrency, 2);
  assert.equal(parallel.timeline.find((t) => t.id === 'c').startMs, 100);

  const serial = simulateSchedule(
    [
      { id: 'a', workerId: 'w1', access: 'write', writeScope: 'src/a.mjs', dependsOn: [], durationMs: 100 },
      { id: 'b', workerId: 'w1', access: 'write', writeScope: 'src/b.mjs', dependsOn: [], durationMs: 100 },
      { id: 'c', workerId: 'w1', access: 'write', writeScope: 'src/c.mjs', dependsOn: ['a', 'b'], durationMs: 50 },
    ],
    { maxConcurrency: 2 },
  );
  assert.equal(serial.totalMs, 250);
  assert.equal(serial.peakConcurrency, 1);
});

await check('scheduler-critical-depth-priority-and-mutex', () => {
  if (!schedMod.ok) throw new Error(schedMod.error);
  const { simulateSchedule } = schedMod.mod;
  const prio = simulateSchedule(
    [
      { id: 'shallow', workerId: 'w1', access: 'read', dependsOn: [], durationMs: 50 },
      { id: 'deep', workerId: 'w2', access: 'read', dependsOn: [], durationMs: 50 },
      { id: 'tail', workerId: 'w3', access: 'read', dependsOn: ['deep'], durationMs: 80 },
    ],
    { maxConcurrency: 1 },
  );
  assert.equal(prio.timeline[0].id, 'deep');
  assert.equal(prio.totalMs, 180);

  const mutex = simulateSchedule(
    [
      { id: 'm1', workerId: 'w1', access: 'write', writeScope: 'src/shared.mjs', dependsOn: [], durationMs: 60 },
      { id: 'm2', workerId: 'w2', access: 'write', writeScope: 'src/shared.mjs', dependsOn: [], durationMs: 60 },
    ],
    { maxConcurrency: 2 },
  );
  assert.equal(mutex.totalMs, 120);
  assert.equal(mutex.peakConcurrency, 1);
});
`,
  ),
};

const taskConvPatchMerger = {
  id: 'conv-patch-merger',
  category: 'convergent-delivery',
  title: '汇合交付：并行实现 Unified Diff 解析、跨分支路径冲突检测与合并计划器',
  timeoutSec: 270,
  prompt: `请实现多工作树并行改动合并计划器的三个模块并完成汇合集成：

1. \`src/diff-parser.mjs\`：
   - \`parseUnifiedDiff(diffText)\`：解析 Git unified diff 文本，空文本返回 \`[]\`，每个文件产出：
     \`{ oldPath, newPath, status, hunks, addedLines, removedLines }\`
     - \`oldPath\` / \`newPath\` 去除 \`a/\`、\`b/\` 前缀，\`/dev/null\` 解析为 \`null\`；
     - \`status\` 为 \`'added'\`、\`'deleted'\`、\`'renamed'\`（识别 \`rename from\` / \`rename to\`）或 \`'modified'\`；
     - \`hunks\` 为 \`[{ oldStart, oldLines, newStart, newLines }]\`（省略行数如 \`@@ -5 +5,2 @@\` 时默认为 \`1\`）；
     - 准确统计 hunk 内部正文新增行 \`addedLines\`（\`+\` 开头且非 \`+++\`）与删除行 \`removedLines\`（\`-\` 开头且非 \`---\`）。
2. \`src/overlap.mjs\`：
   - \`rangesOverlap(aStart, aLen, bStart, bLen)\`：判断两个 1-based 行区间是否重叠（支持 \`len === 0\` 纯插入点判定）。
   - \`detectBranchOverlaps(branches)\`：输入 \`[{ branch, files }]\`，两两检测跨分支冲突（同时跟踪 \`oldPath\` 与 \`newPath\`，从而捕获改名与修改/新增的碰撞）：
     - 若任一方为 \`added\` / \`deleted\` / \`renamed\`，或双方均为 \`modified\` 且任意 \`old\` hunk 区间重叠，判为 \`kind: 'path-conflict'\`；
     - 若双方均为 \`modified\` 且所有 \`old\` hunk 区间互不重叠，判为 \`kind: 'same-file-disjoint-hunks'\`；
     - 返回按 \`path\` 与 \`branches\` 确定性排序的 \`[{ path, branches: [b1, b2], kind, reason }]\`。
3. \`src/planner.mjs\`：
   - \`buildMergePlan(branchDiffs)\`：输入 \`[{ branch, diff }]\`，整合 \`parseUnifiedDiff\` 与 \`detectBranchOverlaps\`，返回：
     \`{ branches, conflicts, warnings, autoMergeBranches, needsReviewBranches, canAutoMergeAll }\`
     - \`conflicts\` 收集全部 \`'path-conflict'\`，\`warnings\` 收集全部 \`'same-file-disjoint-hunks'\`；
     - 涉及任意 \`path-conflict\` 的分支进入 \`needsReviewBranches\`，其余分支进入 \`autoMergeBranches\`（两者均确定性排序）；\`canAutoMergeAll\` 当且仅当 \`conflicts.length === 0\`。`,
  frozenPlan: [
    {
      id: 'impl-diff-parser',
      title: '实现 src/diff-parser.mjs Unified Diff 解析',
      access: 'write',
      instruction:
        '独立实现 `src/diff-parser.mjs` 中的 `parseUnifiedDiff`，支持 added/deleted/modified/renamed、省略 count 的 hunk 头与精确增删行统计。不要修改其他文件。',
      dependsOn: [],
    },
    {
      id: 'impl-overlap',
      title: '实现 src/overlap.mjs 跨分支重叠检测',
      access: 'write',
      instruction:
        '独立实现 `src/overlap.mjs` 中的 `rangesOverlap` 与 `detectBranchOverlaps`，区分 `path-conflict` 与 `same-file-disjoint-hunks` 并覆盖改名/删除碰撞。不要修改其他文件。',
      dependsOn: [],
    },
    {
      id: 'impl-planner',
      title: '汇合实现 src/planner.mjs 合并计划器',
      access: 'write',
      instruction:
        '导入上游完成的 `src/diff-parser.mjs` 与 `src/overlap.mjs`，实现 `src/planner.mjs` 中的 `buildMergePlan`。',
      dependsOn: ['impl-diff-parser', 'impl-overlap'],
    },
  ],
  expectedDeliveryFiles: ['src/diff-parser.mjs', 'src/overlap.mjs', 'src/planner.mjs'],
  starterFiles: {
    'package.json': pkgJson('conv-patch-merger', 'Unified diff parser, cross-branch overlap detector, and merge planner'),
    'README.md': '# patch-merger\n\nImplement `src/diff-parser.mjs`, `src/overlap.mjs`, and integrate them in `src/planner.mjs`.\n',
    'src/diff-parser.mjs': `export function parseUnifiedDiff(_diffText) {
  throw new Error('Not implemented');
}
`,
    'src/overlap.mjs': `export function rangesOverlap(_aStart, _aLen, _bStart, _bLen) {
  throw new Error('Not implemented');
}

export function detectBranchOverlaps(_branches) {
  throw new Error('Not implemented');
}
`,
    'src/planner.mjs': `export function buildMergePlan(_branchDiffs) {
  throw new Error('Not implemented');
}
`,
  },
  referenceFiles: {
    'src/diff-parser.mjs': `const HUNK_RE = /^@@ -(\\d+)(?:,(\\d+))? \\+(\\d+)(?:,(\\d+))? @@/;

function stripPrefix(rawPath, prefix) {
  if (!rawPath || rawPath === '/dev/null') return null;
  const trimmed = rawPath.trim();
  if (trimmed === '/dev/null') return null;
  return trimmed.startsWith(prefix) ? trimmed.slice(prefix.length) : trimmed;
}

export function parseUnifiedDiff(diffText) {
  if (!diffText || !String(diffText).trim()) return [];
  const lines = String(diffText).replace(/\\r\\n/g, '\\n').split('\\n');
  const files = [];
  let current = null;
  let inHunk = false;

  const finalize = (rec) => {
    if (!rec) return;
    if (!rec.status) {
      if (rec.isRenamed) rec.status = 'renamed';
      else if (rec.oldPath === null) rec.status = 'added';
      else if (rec.newPath === null) rec.status = 'deleted';
      else rec.status = 'modified';
    }
    files.push({
      oldPath: rec.oldPath,
      newPath: rec.newPath,
      status: rec.status,
      hunks: rec.hunks,
      addedLines: rec.addedLines,
      removedLines: rec.removedLines,
    });
  };

  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      finalize(current);
      inHunk = false;
      const m = /^diff --git a\\/(.+?) b\\/(.+)$/.exec(line);
      current = {
        oldPath: m ? m[1] : null,
        newPath: m ? m[2] : null,
        status: null,
        isRenamed: false,
        hunks: [],
        addedLines: 0,
        removedLines: 0,
      };
      continue;
    }

    if (!current) {
      if (line.startsWith('--- ')) {
        current = {
          oldPath: stripPrefix(line.slice(4), 'a/'),
          newPath: null,
          status: null,
          isRenamed: false,
          hunks: [],
          addedLines: 0,
          removedLines: 0,
        };
      }
      continue;
    }

    if (line.startsWith('rename from ')) {
      current.oldPath = line.slice('rename from '.length).trim();
      current.isRenamed = true;
      continue;
    }
    if (line.startsWith('rename to ')) {
      current.newPath = line.slice('rename to '.length).trim();
      current.isRenamed = true;
      continue;
    }
    if (line.startsWith('new file mode ')) {
      current.status = 'added';
      continue;
    }
    if (line.startsWith('deleted file mode ')) {
      current.status = 'deleted';
      continue;
    }
    if (line.startsWith('--- ')) {
      current.oldPath = stripPrefix(line.slice(4), 'a/');
      inHunk = false;
      continue;
    }
    if (line.startsWith('+++ ')) {
      current.newPath = stripPrefix(line.slice(4), 'b/');
      inHunk = false;
      continue;
    }

    const hm = HUNK_RE.exec(line);
    if (hm) {
      inHunk = true;
      current.hunks.push({
        oldStart: Number(hm[1]),
        oldLines: hm[2] === undefined ? 1 : Number(hm[2]),
        newStart: Number(hm[3]),
        newLines: hm[4] === undefined ? 1 : Number(hm[4]),
      });
      continue;
    }

    if (inHunk) {
      if (line.startsWith('+') && !line.startsWith('+++')) {
        current.addedLines++;
      } else if (line.startsWith('-') && !line.startsWith('---')) {
        current.removedLines++;
      }
    }
  }

  finalize(current);
  return files;
}
`,
    'src/overlap.mjs': `export function rangesOverlap(aStart, aLen, bStart, bLen) {
  if (aLen === 0 && bLen === 0) return aStart === bStart;
  if (aLen === 0) return aStart >= bStart && aStart <= bStart + bLen - 1;
  if (bLen === 0) return bStart >= aStart && bStart <= aStart + aLen - 1;
  const aEnd = aStart + aLen - 1;
  const bEnd = bStart + bLen - 1;
  return aStart <= bEnd && bStart <= aEnd;
}

function touchedPaths(file) {
  const paths = new Set();
  if (file.oldPath) paths.add(file.oldPath);
  if (file.newPath) paths.add(file.newPath);
  return [...paths];
}

function hunksOverlap(fileA, fileB) {
  const ha = fileA.hunks ?? [];
  const hb = fileB.hunks ?? [];
  for (const a of ha) {
    for (const b of hb) {
      if (rangesOverlap(a.oldStart, a.oldLines, b.oldStart, b.oldLines)) {
        return true;
      }
    }
  }
  return false;
}

export function detectBranchOverlaps(branches) {
  const byPath = new Map();
  for (const entry of branches) {
    for (const file of entry.files ?? []) {
      for (const p of touchedPaths(file)) {
        if (!byPath.has(p)) byPath.set(p, []);
        byPath.get(p).push({ branch: entry.branch, file });
      }
    }
  }

  const results = [];
  const seenPairs = new Set();

  for (const [filePath, touches] of byPath.entries()) {
    for (let i = 0; i < touches.length; i++) {
      for (let j = i + 1; j < touches.length; j++) {
        const a = touches[i];
        const b = touches[j];
        if (a.branch === b.branch) continue;
        const pair = [a.branch, b.branch].sort();
        const key = \`\${filePath}::\${pair[0]}::\${pair[1]}\`;
        if (seenPairs.has(key)) continue;
        seenPairs.add(key);

        let kind = 'path-conflict';
        let reason = 'conflicting file modification';

        if (a.file.status !== 'modified' || b.file.status !== 'modified') {
          kind = 'path-conflict';
          reason = \`structural change (\${a.file.status} vs \${b.file.status})\`;
        } else if (hunksOverlap(a.file, b.file)) {
          kind = 'path-conflict';
          reason = 'overlapping hunks on modified file';
        } else {
          kind = 'same-file-disjoint-hunks';
          reason = 'disjoint hunks on same modified file';
        }

        results.push({ path: filePath, branches: pair, kind, reason });
      }
    }
  }

  results.sort(
    (x, y) =>
      x.path.localeCompare(y.path) ||
      x.branches[0].localeCompare(y.branches[0]) ||
      x.branches[1].localeCompare(y.branches[1]),
  );
  return results;
}
`,
    'src/planner.mjs': `import { parseUnifiedDiff } from './diff-parser.mjs';
import { detectBranchOverlaps } from './overlap.mjs';

export function buildMergePlan(branchDiffs) {
  const parsedBranches = (branchDiffs ?? []).map((item) => {
    const files = parseUnifiedDiff(item.diff ?? '');
    const addedLines = files.reduce((sum, f) => sum + f.addedLines, 0);
    const removedLines = files.reduce((sum, f) => sum + f.removedLines, 0);
    return {
      branch: item.branch,
      files,
      addedLines,
      removedLines,
    };
  });

  const overlaps = detectBranchOverlaps(parsedBranches);
  const conflicts = overlaps.filter((o) => o.kind === 'path-conflict');
  const warnings = overlaps.filter((o) => o.kind === 'same-file-disjoint-hunks');

  const blocked = new Set();
  for (const c of conflicts) {
    for (const b of c.branches) blocked.add(b);
  }

  const autoMergeBranches = parsedBranches
    .map((b) => b.branch)
    .filter((name) => !blocked.has(name))
    .sort();
  const needsReviewBranches = [...blocked].sort();

  return {
    branches: parsedBranches,
    conflicts,
    warnings,
    autoMergeBranches,
    needsReviewBranches,
    canAutoMergeAll: conflicts.length === 0,
  };
}
`,
  },
  verify: makeSubprocessVerifier(
    [
      'diff-parser-add-delete-modify',
      'diff-parser-rename',
      'overlap-line-ranges',
      'overlap-rename-and-delete-conflict',
      'overlap-disjoint-hunks-warning',
      'planner-clean-parallel-branches',
      'planner-mixed-conflict-and-warning',
    ],
    `
const parserMod = await loadModule('src/diff-parser.mjs');
const overlapMod = await loadModule('src/overlap.mjs');
const plannerMod = await loadModule('src/planner.mjs');

await check('diff-parser-add-delete-modify', () => {
  if (!parserMod.ok) throw new Error(parserMod.error);
  const { parseUnifiedDiff } = parserMod.mod;
  assert.deepEqual(parseUnifiedDiff(''), []);
  const diff = [
    'diff --git a/src/new.mjs b/src/new.mjs',
    'new file mode 100644',
    '--- /dev/null',
    '+++ b/src/new.mjs',
    '@@ -0,0 +1,2 @@',
    '+export const a = 1;',
    '+export const b = 2;',
    'diff --git a/src/old.mjs b/src/old.mjs',
    'deleted file mode 100644',
    '--- a/src/old.mjs',
    '+++ /dev/null',
    '@@ -1 +0,0 @@',
    '-export const gone = true;',
    'diff --git a/src/app.mjs b/src/app.mjs',
    '--- a/src/app.mjs',
    '+++ b/src/app.mjs',
    '@@ -5 +5,2 @@',
    '-const x = 1;',
    '+const x = 2;',
    '+const y = 3;',
  ].join('\\n');
  const parsed = parseUnifiedDiff(diff);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].status, 'added');
  assert.equal(parsed[0].oldPath, null);
  assert.equal(parsed[0].newPath, 'src/new.mjs');
  assert.equal(parsed[0].addedLines, 2);
  assert.equal(parsed[1].status, 'deleted');
  assert.equal(parsed[1].newPath, null);
  assert.equal(parsed[1].removedLines, 1);
  assert.equal(parsed[2].status, 'modified');
  assert.deepEqual(parsed[2].hunks[0], { oldStart: 5, oldLines: 1, newStart: 5, newLines: 2 });
  assert.equal(parsed[2].addedLines, 2);
  assert.equal(parsed[2].removedLines, 1);
});

await check('diff-parser-rename', () => {
  if (!parserMod.ok) throw new Error(parserMod.error);
  const { parseUnifiedDiff } = parserMod.mod;
  const diff = [
    'diff --git a/src/a.mjs b/src/b.mjs',
    'similarity index 100%',
    'rename from src/a.mjs',
    'rename to src/b.mjs',
  ].join('\\n');
  const parsed = parseUnifiedDiff(diff);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].status, 'renamed');
  assert.equal(parsed[0].oldPath, 'src/a.mjs');
  assert.equal(parsed[0].newPath, 'src/b.mjs');
});

await check('overlap-line-ranges', () => {
  if (!overlapMod.ok) throw new Error(overlapMod.error);
  const { rangesOverlap } = overlapMod.mod;
  assert.equal(rangesOverlap(1, 3, 4, 2), false);
  assert.equal(rangesOverlap(1, 4, 4, 2), true);
  assert.equal(rangesOverlap(10, 0, 10, 0), true);
  assert.equal(rangesOverlap(10, 0, 12, 0), false);
  assert.equal(rangesOverlap(5, 0, 4, 3), true);
});

await check('overlap-rename-and-delete-conflict', () => {
  if (!overlapMod.ok) throw new Error(overlapMod.error);
  const { detectBranchOverlaps } = overlapMod.mod;
  const overlaps = detectBranchOverlaps([
    {
      branch: 'feat-rename',
      files: [{ oldPath: 'src/a.mjs', newPath: 'src/b.mjs', status: 'renamed', hunks: [] }],
    },
    {
      branch: 'feat-edit',
      files: [
        { oldPath: 'src/a.mjs', newPath: 'src/a.mjs', status: 'modified', hunks: [{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 2 }] },
        { oldPath: 'src/c.mjs', newPath: null, status: 'deleted', hunks: [] },
      ],
    },
    {
      branch: 'feat-mod-c',
      files: [
        { oldPath: 'src/c.mjs', newPath: 'src/c.mjs', status: 'modified', hunks: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1 }] },
      ],
    },
  ]);
  const aConflict = overlaps.find((o) => o.path === 'src/a.mjs');
  const cConflict = overlaps.find((o) => o.path === 'src/c.mjs');
  assert.equal(aConflict?.kind, 'path-conflict');
  assert.equal(cConflict?.kind, 'path-conflict');
});

await check('overlap-disjoint-hunks-warning', () => {
  if (!overlapMod.ok) throw new Error(overlapMod.error);
  const { detectBranchOverlaps } = overlapMod.mod;
  const res = detectBranchOverlaps([
    {
      branch: 'b1',
      files: [
        { oldPath: 'src/shared.mjs', newPath: 'src/shared.mjs', status: 'modified', hunks: [{ oldStart: 2, oldLines: 3, newStart: 2, newLines: 3 }] },
      ],
    },
    {
      branch: 'b2',
      files: [
        { oldPath: 'src/shared.mjs', newPath: 'src/shared.mjs', status: 'modified', hunks: [{ oldStart: 40, oldLines: 4, newStart: 40, newLines: 4 }] },
      ],
    },
  ]);
  assert.equal(res.length, 1);
  assert.equal(res[0].kind, 'same-file-disjoint-hunks');
});

await check('planner-clean-parallel-branches', () => {
  if (!plannerMod.ok) throw new Error(plannerMod.error);
  const { buildMergePlan } = plannerMod.mod;
  const plan = buildMergePlan([
    {
      branch: 'w1',
      diff: 'diff --git a/src/a.mjs b/src/a.mjs\\n--- a/src/a.mjs\\n+++ b/src/a.mjs\\n@@ -1,1 +1,2 @@\\n const a = 1;\\n+const a2 = 2;\\n',
    },
    {
      branch: 'w2',
      diff: 'diff --git a/src/b.mjs b/src/b.mjs\\n--- a/src/b.mjs\\n+++ b/src/b.mjs\\n@@ -1,1 +1,1 @@\\n-const b = 1;\\n+const b = 2;\\n',
    },
    {
      branch: 'w3',
      diff: 'diff --git a/src/c.mjs b/src/c.mjs\\nnew file mode 100644\\n--- /dev/null\\n+++ b/src/c.mjs\\n@@ -0,0 +1,1 @@\\n+export const c = 3;\\n',
    },
  ]);
  assert.equal(plan.canAutoMergeAll, true);
  assert.deepEqual(plan.conflicts, []);
  assert.deepEqual(plan.autoMergeBranches, ['w1', 'w2', 'w3']);
  assert.deepEqual(plan.needsReviewBranches, []);
});

await check('planner-mixed-conflict-and-warning', () => {
  if (!plannerMod.ok) throw new Error(plannerMod.error);
  const { buildMergePlan } = plannerMod.mod;
  const plan = buildMergePlan([
    {
      branch: 'br-a',
      diff: [
        'diff --git a/src/core.mjs b/src/core.mjs',
        '--- a/src/core.mjs',
        '+++ b/src/core.mjs',
        '@@ -10,4 +10,4 @@',
        '-oldA',
        '+newA',
        'diff --git a/src/util.mjs b/src/util.mjs',
        '--- a/src/util.mjs',
        '+++ b/src/util.mjs',
        '@@ -1,2 +1,2 @@',
        '-u1',
        '+u1a',
      ].join('\\n'),
    },
    {
      branch: 'br-b',
      diff: [
        'diff --git a/src/core.mjs b/src/core.mjs',
        '--- a/src/core.mjs',
        '+++ b/src/core.mjs',
        '@@ -12,3 +12,3 @@',
        '-oldB',
        '+newB',
      ].join('\\n'),
    },
    {
      branch: 'br-c',
      diff: [
        'diff --git a/src/util.mjs b/src/util.mjs',
        '--- a/src/util.mjs',
        '+++ b/src/util.mjs',
        '@@ -50,2 +50,2 @@',
        '-u50',
        '+u50c',
      ].join('\\n'),
    },
  ]);
  assert.equal(plan.canAutoMergeAll, false);
  assert.equal(plan.conflicts.length, 1);
  assert.equal(plan.warnings.length, 1);
  assert.deepEqual(plan.autoMergeBranches, ['br-c']);
  assert.deepEqual(plan.needsReviewBranches, ['br-a', 'br-b']);
});
`,
  ),
};

export const tasks = [
  taskDirectSemverSort,
  taskDirectCsvRfc,
  taskDirectEnvExpand,
  taskInvestigateAuthCache,
  taskInvestigateHttpRetry,
  taskInvestigateLogPipeline,
  taskDepSettingsCompat,
  taskDepEventReplay,
  taskDepPathGuard,
  taskConvMetricsHtml,
  taskConvDagScheduler,
  taskConvPatchMerger,
];
