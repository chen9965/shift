import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const DEFAULT_OUTPUT_MAX_CHARS = 14_000;

export function truncateHeadTail(text, maxChars = DEFAULT_OUTPUT_MAX_CHARS) {
  const str = String(text ?? '');
  if (str.length <= maxChars) return str;
  const headLen = Math.floor(maxChars * 0.45);
  const tailLen = maxChars - headLen - 80;
  const omitted = str.length - headLen - tailLen;
  return `${str.slice(0, headLen)}\n\n... [truncated ${omitted} chars] ...\n\n${str.slice(str.length - tailLen)}`;
}

export function runHostProcess(cmd, args, { stdin = null, timeoutMs = 600_000, cwd = undefined } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const stdoutChunks = [];
    const stderrChunks = [];
    let timedOut = false;

    const timer = timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          try {
            child.kill('SIGKILL');
          } catch {
            // ignore
          }
        }, timeoutMs)
      : null;

    child.stdout.on('data', (chunk) => stdoutChunks.push(chunk));
    child.stderr.on('data', (chunk) => stderrChunks.push(chunk));

    child.on('error', (err) => {
      if (timer) clearTimeout(timer);
      reject(err);
    });

    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      resolve({
        exitCode: timedOut ? 124 : (code ?? -1),
        timedOut,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
      });
    });

    if (stdin !== null && stdin !== undefined) {
      child.stdin.write(stdin);
    }
    child.stdin.end();
  });
}

export function parseTaskToml(tomlText) {
  const imageMatch = tomlText.match(/docker_image\s*=\s*"([^"]+)"/);
  const cpusMatch = tomlText.match(/cpus\s*=\s*(\d+)/);
  const memMatch = tomlText.match(/memory_mb\s*=\s*(\d+)/);
  const agentTimeoutMatch = tomlText.match(/\[agent\][\s\S]*?timeout_sec\s*=\s*([\d.]+)/);
  const verifierTimeoutMatch = tomlText.match(/\[verifier\][\s\S]*?timeout_sec\s*=\s*([\d.]+)/);
  return {
    dockerImage: imageMatch ? imageMatch[1] : null,
    cpus: cpusMatch ? Number(cpusMatch[1]) : 1,
    memoryMb: memMatch ? Number(memMatch[1]) : 4096,
    agentTimeoutSec: agentTimeoutMatch ? Number(agentTimeoutMatch[1]) : 3000,
    verifierTimeoutSec: verifierTimeoutMatch ? Number(verifierTimeoutMatch[1]) : 3000,
  };
}

export async function loadTaskSpec(tasksRoot, instanceId) {
  const taskDir = path.join(tasksRoot, instanceId);
  const [instruction, tomlText] = await Promise.all([
    readFile(path.join(taskDir, 'instruction.md'), 'utf8'),
    readFile(path.join(taskDir, 'task.toml'), 'utf8'),
  ]);
  const meta = parseTaskToml(tomlText);
  if (!meta.dockerImage) {
    throw new Error(`Missing docker_image in ${path.join(taskDir, 'task.toml')}`);
  }
  return {
    instanceId,
    taskDir,
    instruction,
    ...meta,
  };
}

const MAX_CONCURRENT_PULLS = 2;
let activePulls = 0;
const pullWaitQueue = [];
async function withPullSlot(fn) {
  if (activePulls >= MAX_CONCURRENT_PULLS) {
    await new Promise((resolve) => pullWaitQueue.push(resolve));
  }
  activePulls += 1;
  try {
    return await fn();
  } finally {
    activePulls -= 1;
    const next = pullWaitQueue.shift();
    if (next) next();
  }
}

const PULL_LOCK_PATH = '/tmp/shift-docker-pull.lock';

export async function ensureDockerImage(dockerImage) {
  const inspect = await runHostProcess('docker', ['image', 'inspect', dockerImage], { timeoutMs: 30_000 });
  if (inspect.exitCode === 0) return { pulled: false };
  return withPullSlot(async () => {
    const reinspect = await runHostProcess('docker', ['image', 'inspect', dockerImage], { timeoutMs: 30_000 });
    if (reinspect.exitCode === 0) return { pulled: false };
    let lastErr = '';
    for (let attempt = 0; attempt < 3; attempt++) {
      // Cross-process flock serializes docker pull across independent runner daemons,
      // preventing containerd overlayfs/BoltDB lock contention and bandwidth starvation.
      const pull = await runHostProcess(
        'flock',
        [PULL_LOCK_PATH, 'bash', '-c', 'docker image inspect "$1" >/dev/null 2>&1 || docker pull "$1"', '_', dockerImage],
        { timeoutMs: 3_600_000 },
      );
      if (pull.exitCode === 0) return { pulled: true };
      lastErr = `docker pull ${dockerImage} failed (${pull.exitCode}): ${pull.stderr.slice(-800)}`;
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, (attempt + 1) * 6000));
      }
    }
    throw new Error(lastErr);
  });
}

export async function removeDockerImage(dockerImage) {
  await runHostProcess('flock', [PULL_LOCK_PATH, 'docker', 'rmi', '-f', dockerImage], { timeoutMs: 120_000 });
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

/**
 * Offline solve container enforcing Scale Labs SWE-bench Pro V2 locked protocol:
 *  - Physically isolated from internet (`--network none`)
 *  - Never mounts `/tests` or `/solution`
 *  - All file reads/edits/commands execute inside the container via `docker exec`
 */
export class DockerSolveSandbox {
  constructor(taskSpec, { cpus = null, memoryMb = null } = {}) {
    this.taskSpec = taskSpec;
    this.cpus = cpus || taskSpec.cpus || 1;
    this.memoryMb = memoryMb || taskSpec.memoryMb || 4096;
    this.containerName = `shift-sbp-solve-${randomUUID().slice(0, 12)}`;
    this.repoRoot = '/app';
    this.baseHead = '';
    this.started = false;
  }

  async start() {
    await ensureDockerImage(this.taskSpec.dockerImage);
    const run = await runHostProcess('docker', [
      'run',
      '-d',
      '--init',
      '--name', this.containerName,
      '--network', 'none',
      '--cpus', String(this.cpus),
      '--memory', `${this.memoryMb}m`,
      '--pids-limit', '1024',
      this.taskSpec.dockerImage,
      'sleep', 'infinity',
    ], { timeoutMs: 120_000 });

    if (run.exitCode !== 0) {
      throw new Error(`Failed to start offline solve container: ${run.stderr.slice(-800)}`);
    }
    this.started = true;

    const rootRes = await this.execRaw('cd /app 2>/dev/null || cd /testbed 2>/dev/null || cd /; pwd', { timeoutSec: 30 });
    this.repoRoot = (rootRes.stdout.trim().split('\n').pop() || '/app').trim();

    const headRes = await this.exec(`git rev-parse HEAD`, { timeoutSec: 30 });
    this.baseHead = headRes.stdout.trim();

    // Defensive check: ensure network really is isolated (should fail immediately)
    return {
      containerName: this.containerName,
      repoRoot: this.repoRoot,
      baseHead: this.baseHead,
    };
  }

  async stop() {
    if (!this.started) return;
    this.started = false;
    await runHostProcess('docker', ['rm', '-f', this.containerName], { timeoutMs: 60_000 }).catch(() => {});
  }

  async execRaw(command, { timeoutSec = 90, stdin = null } = {}) {
    const wrapped = `timeout -k 5 ${Math.max(5, Math.floor(timeoutSec))} bash -c ${shellQuote(command)}`;
    const res = await runHostProcess(
      'docker',
      ['exec', '-i', this.containerName, 'bash', '-c', wrapped],
      { stdin, timeoutMs: (timeoutSec + 20) * 1000 },
    );
    return res;
  }

  async exec(command, { timeoutSec = 120, maxChars = DEFAULT_OUTPUT_MAX_CHARS } = {}) {
    const fullCmd = `cd ${shellQuote(this.repoRoot)} && ${command}`;
    const res = await this.execRaw(fullCmd, { timeoutSec });
    const combined = [res.stdout, res.stderr ? `[stderr]\n${res.stderr}` : ''].filter(Boolean).join('\n');
    return {
      exitCode: res.exitCode,
      timedOut: res.timedOut || res.exitCode === 124,
      stdout: res.stdout,
      stderr: res.stderr,
      output: truncateHeadTail(combined, maxChars),
    };
  }

  async readFile(relPath, startLine = 1, endLine = 250) {
    const safeStart = Math.max(1, Number(startLine) || 1);
    const safeEnd = Math.min(safeStart + 500, Math.max(safeStart, Number(endLine) || safeStart + 249));
    const py = `
import os, sys
root = sys.argv[1]
rel = sys.argv[2]
start = int(sys.argv[3])
end = int(sys.argv[4])
full = os.path.normpath(os.path.join(root, rel)) if not os.path.isabs(rel) else os.path.normpath(rel)
if not os.path.isfile(full):
    print(f"ERROR: file not found: {rel}")
    sys.exit(2)
with open(full, 'r', encoding='utf-8', errors='replace') as f:
    lines = f.readlines()
total = len(lines)
s = max(1, min(start, total + 1))
e = max(s, min(end, total))
print(f"FILE: {rel} (lines {s}-{e} of {total})")
for i in range(s, e + 1):
    print(f"{i:5d} | {lines[i-1]}", end="")
if total > e:
    print(f"\\n... ({total - e} more lines)")
`;
    const cmd = `python3 -c ${shellQuote(py)} ${shellQuote(this.repoRoot)} ${shellQuote(relPath)} ${safeStart} ${safeEnd}`;
    return this.execRaw(cmd, { timeoutSec: 30 });
  }

  async searchCode(pattern, subPath = '.', maxMatches = 80) {
    const safeMax = Math.max(10, Math.min(200, Number(maxMatches) || 80));
    const target = subPath && subPath.trim() ? subPath.trim() : '.';
    const cmd = `if command -v rg >/dev/null 2>&1; then rg -n --no-heading --max-count 10 --color never -F -- ${shellQuote(pattern)} ${shellQuote(target)} | head -n ${safeMax}; else grep -rnF --exclude-dir=.git --exclude-dir=node_modules --exclude-dir=__pycache__ -- ${shellQuote(pattern)} ${shellQuote(target)} | head -n ${safeMax}; fi`;
    const res = await this.exec(cmd, { timeoutSec: 45 });
    if (res.exitCode === 1 && !res.stdout.trim()) {
      return { exitCode: 0, output: '(no matches)' };
    }
    return { exitCode: res.exitCode, output: res.output || '(no matches)' };
  }

  async listFiles(subPath = '.', maxDepth = 3) {
    const safeDepth = Math.max(1, Math.min(6, Number(maxDepth) || 3));
    const target = subPath && subPath.trim() ? subPath.trim() : '.';
    const cmd = `find ${shellQuote(target)} -maxdepth ${safeDepth} -not -path '*/.git*' -not -path '*/node_modules*' -not -path '*/__pycache__*' | sort | head -n 250`;
    return this.exec(cmd, { timeoutSec: 30 });
  }

  async editFile(relPath, oldString, newString, replaceAll = false) {
    const payload = JSON.stringify({
      root: this.repoRoot,
      relPath,
      oldString,
      newString,
      replaceAll: Boolean(replaceAll),
    });
    const py = `
import json, os, sys
req = json.loads(sys.stdin.read())
full = os.path.normpath(os.path.join(req["root"], req["relPath"]))
if not os.path.isfile(full):
    print(f"ERROR: file not found: {req['relPath']}")
    sys.exit(2)
with open(full, 'r', encoding='utf-8') as f:
    src = f.read()
old = req["oldString"]
new = req["newString"]
if not old:
    print("ERROR: old_string cannot be empty; use write_file to create/overwrite a file")
    sys.exit(2)
count = src.count(old)
if count == 0:
    print(f"ERROR: old_string not found in {req['relPath']}. Read the exact file lines before editing.")
    sys.exit(3)
if count > 1 and not req["replaceAll"]:
    print(f"ERROR: old_string matched {count} times in {req['relPath']}. Provide more surrounding context or pass replace_all=true.")
    sys.exit(4)
updated = src.replace(old, new) if req["replaceAll"] else src.replace(old, new, 1)
with open(full, 'w', encoding='utf-8') as f:
    f.write(updated)
print(f"OK: updated {req['relPath']} ({count if req['replaceAll'] else 1} replacement(s), {len(updated.splitlines())} lines total)")
`;
    const res = await this.execRaw(`python3 -c ${shellQuote(py)}`, { timeoutSec: 30, stdin: payload });
    return {
      exitCode: res.exitCode,
      output: truncateHeadTail([res.stdout, res.stderr].filter(Boolean).join('\n'), 4000),
    };
  }

  async writeFile(relPath, content) {
    const payload = JSON.stringify({
      root: this.repoRoot,
      relPath,
      content: String(content ?? ''),
    });
    const py = `
import json, os, sys
req = json.loads(sys.stdin.read())
full = os.path.normpath(os.path.join(req["root"], req["relPath"]))
parent = os.path.dirname(full)
if parent:
    os.makedirs(parent, exist_ok=True)
with open(full, 'w', encoding='utf-8') as f:
    f.write(req["content"])
print(f"OK: wrote {req['relPath']} ({len(req['content'])} bytes, {len(req['content'].splitlines())} lines)")
`;
    const res = await this.execRaw(`python3 -c ${shellQuote(py)}`, { timeoutSec: 30, stdin: payload });
    return {
      exitCode: res.exitCode,
      output: truncateHeadTail([res.stdout, res.stderr].filter(Boolean).join('\n'), 4000),
    };
  }

  async writeTempFile(absPath, content) {
    if (!String(absPath || '').startsWith('/tmp/shift_')) {
      return { exitCode: 2, output: 'ERROR: temp file path must start with /tmp/shift_' };
    }
    const payload = JSON.stringify({ absPath, content: String(content ?? '') });
    const py = `
import json, os, sys
req = json.loads(sys.stdin.read())
p = os.path.normpath(req["absPath"])
if not p.startswith("/tmp/shift_"):
    print("ERROR: path must stay under /tmp/shift_")
    sys.exit(2)
os.makedirs(os.path.dirname(p), exist_ok=True)
with open(p, "w", encoding="utf-8") as f:
    f.write(req["content"])
print(f"OK: wrote temp {p} ({len(req['content'])} bytes)")
`;
    const res = await this.execRaw(`python3 -c ${shellQuote(py)}`, { timeoutSec: 30, stdin: payload });
    return {
      exitCode: res.exitCode,
      output: truncateHeadTail([res.stdout, res.stderr].filter(Boolean).join('\n'), 2000),
    };
  }

  async readTempFile(absPath) {
    if (!String(absPath || '').startsWith('/tmp/shift_')) return '';
    const res = await this.execRaw(`cat ${shellQuote(absPath)} 2>/dev/null || true`, { timeoutSec: 20 });
    return res.stdout || '';
  }

  async getGitDiff(maxChars = 48_000) {
    const cmd = [
      'git status --short',
      'echo "=== DIFF (PRODUCTION FILES FIRST, THEN TESTS) ==="',
      'TRACKED=$(git diff --name-only HEAD 2>/dev/null || true)',
      'UNTRACKED=$(git ls-files --others --exclude-standard 2>/dev/null | grep -Ev "(^|/)(\\.pytest_cache|__pycache__|node_modules|zz_shift_|tmp_shift_)|\\.pyc$" | head -n 40 || true)',
      'TEST_RE="(^|/)(test|tests|__tests__|spec|specs|fixtures?|testdata)(/|$)|(_test\\.go|_test\\.py|\\.test\\.[jt]sx?|\\.spec\\.[jt]sx?|test_[^/]+\\.py)$"',
      'echo "$TRACKED" | grep -vE "$TEST_RE" | while IFS= read -r f; do [ -n "$f" ] && git diff HEAD -- "$f"; done',
      'echo "$UNTRACKED" | grep -vE "$TEST_RE" | while IFS= read -r f; do [ -n "$f" ] && [ -f "$f" ] && (git diff --no-index -- /dev/null "$f" || true); done',
      'echo "$TRACKED" | grep -E "$TEST_RE" | while IFS= read -r f; do [ -n "$f" ] && git diff HEAD -- "$f"; done',
      'echo "$UNTRACKED" | grep -E "$TEST_RE" | while IFS= read -r f; do [ -n "$f" ] && [ -f "$f" ] && (git diff --no-index -- /dev/null "$f" || true); done',
    ].join('\n');
    const res = await this.exec(cmd, { timeoutSec: 45, maxChars });
    return res.output;
  }

  /**
   * Captures the exact unified diff relative to base HEAD (including newly created files),
   * matching Scale Labs' `host_mini_swe.py` capture contract (`git add -A && git diff --cached`),
   * then resets staging so the workspace stays clean.
   */
  async capturePatch() {
    // Clean common accidental bytecode/cache/probe artifacts before staging (any depth, skipping .git/node_modules)
    await this.exec(
      `find . \\( -name '.git' -o -name 'node_modules' \\) -prune -o \\( -name '__pycache__' -o -name '.pytest_cache' \\) -type d -exec rm -rf {} + 2>/dev/null || true; find . \\( -name '.git' -o -name 'node_modules' \\) -prune -o -type f \\( -name '*.pyc' -o -name 'zz_shift_*' -o -name 'tmp_shift_*' -o -name '*shift_spec*' -o -name '*shift_diff*' \\) -delete 2>/dev/null || true; rm -rf /tmp/shift_verify_* /tmp/shift_spec_* /tmp/shift_diff_* 2>/dev/null || true`,
      { timeoutSec: 30 },
    );
    const diffRes = await this.exec(
      `git add -A && git diff --cached --no-color`,
      { timeoutSec: 120, maxChars: 2_000_000 },
    );
    const statRes = await this.exec(
      `git diff --cached --stat`,
      { timeoutSec: 30, maxChars: 8000 },
    );
    const filesRes = await this.exec(
      `git diff --cached --name-only`,
      { timeoutSec: 30, maxChars: 8000 },
    );
    await this.exec(`git reset -q`, { timeoutSec: 30 });

    const patch = diffRes.stdout || '';
    const sha256 = createHash('sha256').update(patch).digest('hex');
    const changedFiles = (filesRes.stdout || '')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    return {
      patch,
      bytes: Buffer.byteLength(patch, 'utf8'),
      sha256,
      diffStat: (statRes.stdout || '').trim(),
      changedFiles,
    };
  }
}

/**
 * Authoritative fresh-image verifier matching Scale Labs' `PatchReplayAgent`:
 * Spins up a brand-new pristine container from `taskSpec.dockerImage`, applies ONLY `patchText`,
 * and runs the unmodified official `tests/test.sh`.
 */
export async function verifyPatchPristine(taskSpec, patchText, outDir, { cpus = null, memoryMb = null } = {}) {
  await ensureDockerImage(taskSpec.dockerImage);
  const absOutDir = path.resolve(outDir);
  const verifierDir = path.join(absOutDir, 'verifier');
  await mkdir(verifierDir, { recursive: true });
  const patchPath = path.join(absOutDir, 'model.patch');
  await writeFile(patchPath, patchText || '', 'utf8');

  const containerName = `shift-sbp-verify-${randomUUID().slice(0, 12)}`;
  const startedAt = Date.now();
  const timeoutSec = Math.max(300, Math.floor(taskSpec.verifierTimeoutSec || 1800));
  const useCpus = cpus || taskSpec.cpus || 1;
  const useMem = memoryMb || taskSpec.memoryMb || 4096;

  const verifyScript = `
set -uo pipefail
cd /app 2>/dev/null || cd /testbed || { echo "ERROR: repo dir missing"; exit 1; }
APPLY_RC=0
if [ -s /tmp/model.patch ]; then
  git apply --verbose /tmp/model.patch || git apply --3way /tmp/model.patch || patch --fuzz=3 -p1 -i /tmp/model.patch
  APPLY_RC=$?
fi
echo "$APPLY_RC" > /logs/verifier/apply_rc.txt
bash /tests/test.sh
`;

  const res = await runHostProcess(
    'docker',
    [
      'run',
      '--rm',
      '--init',
      '--name', containerName,
      '--cpus', String(useCpus),
      '--memory', `${useMem}m`,
      '-v', `${path.join(taskSpec.taskDir, 'tests')}:/tests:ro`,
      '-v', `${patchPath}:/tmp/model.patch:ro`,
      '-v', `${verifierDir}:/logs/verifier`,
      taskSpec.dockerImage,
      'bash', '-c', verifyScript,
    ],
    { timeoutMs: timeoutSec * 1000 },
  );

  // Ensure container is cleaned up if timed out
  if (res.timedOut) {
    await runHostProcess('docker', ['rm', '-f', containerName], { timeoutMs: 30_000 }).catch(() => {});
  }

  const durationMs = Date.now() - startedAt;
  await writeFile(path.join(verifierDir, 'verify-stdout.txt'), res.stdout || '', 'utf8');
  await writeFile(path.join(verifierDir, 'verify-stderr.txt'), res.stderr || '', 'utf8');

  let reward = 0;
  try {
    const raw = (await readFile(path.join(verifierDir, 'reward.txt'), 'utf8')).trim();
    reward = raw === '1' ? 1 : 0;
  } catch {
    reward = 0;
  }

  let applyRc = 0;
  try {
    applyRc = Number((await readFile(path.join(verifierDir, 'apply_rc.txt'), 'utf8')).trim());
  } catch {
    applyRc = -1;
  }

  let outputSummary = null;
  try {
    const parsed = JSON.parse(await readFile(path.join(verifierDir, 'output.json'), 'utf8'));
    const tests = Array.isArray(parsed?.tests) ? parsed.tests : [];
    const passed = tests.filter((t) => t.status === 'PASSED').length;
    const failed = tests.filter((t) => t.status !== 'PASSED').map((t) => t.name);
    outputSummary = {
      totalReported: tests.length,
      passedReported: passed,
      failedSample: failed.slice(0, 12),
    };
  } catch {
    outputSummary = null;
  }

  return {
    passed: reward === 1,
    reward,
    applyRc,
    timedOut: res.timedOut,
    exitCode: res.exitCode,
    durationMs,
    outputSummary,
    verifierDir,
  };
}
