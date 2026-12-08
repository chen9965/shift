#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DeepSeekClient,
  PROVIDER_PRESETS,
  detectProviderFromEnv,
  resolveProviderConfig,
} from './providers.mjs';
import {
  DockerSolveSandbox,
  loadTaskSpec,
  removeDockerImage,
  verifyPatchPristine,
} from './sandbox.mjs';
import { runShiftArena, runShiftTeam, runSingleBaseline } from './agents.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_SBP_ROOT = '/home/antigravity/.cache/swebench-pro/SWE-bench_Pro-os/v2';
export const DEFAULT_RUNS_DIR = path.resolve(__dirname, '..', 'runs', 'swebench-pro');

/**
 * Deterministic 5-task cross-language smoke subset from HARD-51:
 *   2 Python (ansible, openlibrary) + 2 Go (flipt, navidrome) + 1 JS/Node (NodeBB)
 */
export const SMOKE5_IDS = Object.freeze([
  'instance_ansible__ansible-40ade1f84b8bb10a63576b0ac320c13f57c87d34-v6382ea168a93d80a64aab1fbd8c4f02dc5ada5bf',
  'instance_internetarchive__openlibrary-0dc5b20fa186f9714f8a838178597e69f549d026-v2d9a6c849c60ed19fd0858ce9e40b7cc8e097e59',
  'instance_flipt-io__flipt-2ca5dfb3513e4e786d2b037075617cccc286d5c3',
  'instance_navidrome__navidrome-69e0a266f48bae24a11312e9efbe495a337e4c84',
  'instance_NodeBB__NodeBB-8168c6c40707478f71b8af60300830fe554c778c-vf2cf3cbd463b7ad942381f1c6d077626485a1e9e',
]);

/**
 * Official Scale Labs SWE-bench Pro V2 HARD-51 leaderboard (published Dec 2, 2026)
 * Used ONLY as clearly-labeled external reference rows in comparison reports.
 */
export const OFFICIAL_HARD51_LEADERBOARD = Object.freeze([
  { name: 'Claude Opus 5 (Claude Code · xhigh)', scorePct: 98.00, source: 'Scale Labs Official (Dec 2, 2026)' },
  { name: 'Claude Fable 5.1 (Claude Code · high)', scorePct: 92.20, source: 'Scale Labs Official (Dec 2, 2026)' },
  { name: 'Gemini 4 Argon (mini-swe-agent · high)', scorePct: 92.16, source: 'Scale Labs Official (Dec 2, 2026)' },
  { name: 'GPT-6 Astra (Codex · high)', scorePct: 90.20, source: 'Scale Labs Official (Dec 2, 2026)' },
  { name: 'Claude Sonnet 5 (Claude Code · xhigh)', scorePct: 88.20, source: 'Scale Labs Official (Dec 2, 2026)' },
  { name: 'DeepSeek-V4.1-Flash-1017 (Single Agent)', scorePct: 88.20, source: 'Public HARD-51 Reference (45/51)' },
  { name: 'GPT-5.6 Terra (Codex · xhigh)', scorePct: 86.30, source: 'Scale Labs Official (Dec 2, 2026)' },
  { name: 'GPT-5.6 Sol (Codex · xhigh)', scorePct: 82.40, source: 'Scale Labs Official (Dec 2, 2026)' },
  { name: 'Claude Sonnet 5.5 (mini-swe-agent · xhigh)', scorePct: 70.59, source: 'Scale Labs Official (Dec 2, 2026)' },
]);

export function parseCliArgs(argv) {
  const args = {
    probe: false,
    verifyGold: null,
    mode: 'shift-team', // single | shift-team | both
    tasks: 'smoke5', // smoke5 | hard51 | <id1,id2,...>
    limit: null,
    offset: 0,
    concurrency: 1,
    provider: null,
    baseUrl: null,
    model: null,
    apiKeyEnv: null,
    sbpRoot: DEFAULT_SBP_ROOT,
    outDir: null,
    resume: null,
    regrade: null,
    reportOnly: null,
    exportVideoJson: null,
    pruneImage: false,
    scoutEffort: 'high',
    coreEffort: 'high',
    singleEffort: 'high',
    maxVerifyRounds: 2,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    const next = () => argv[++i];
    switch (token) {
      case '--help':
      case '-h':
        args.help = true;
        break;
      case '--probe':
        args.probe = true;
        break;
      case '--verify-gold':
        args.verifyGold = next();
        break;
      case '--mode':
        args.mode = next();
        break;
      case '--tasks':
        args.tasks = next();
        break;
      case '--limit':
        args.limit = Number(next());
        break;
      case '--offset':
        args.offset = Number(next());
        break;
      case '--concurrency':
        args.concurrency = Math.max(1, Number(next()) || 1);
        break;
      case '--provider':
        args.provider = next();
        break;
      case '--base-url':
        args.baseUrl = next();
        break;
      case '--model':
        args.model = next();
        break;
      case '--api-key-env':
        args.apiKeyEnv = next();
        break;
      case '--sbp-root':
        args.sbpRoot = next();
        break;
      case '--out-dir':
        args.outDir = next();
        break;
      case '--resume':
        args.resume = next();
        break;
      case '--regrade':
        args.regrade = next();
        break;
      case '--report':
        args.reportOnly = next();
        break;
      case '--export-video-json':
        args.exportVideoJson = next();
        break;
      case '--prune-image':
        args.pruneImage = true;
        break;
      case '--scout-effort':
        args.scoutEffort = next();
        break;
      case '--core-effort':
        args.coreEffort = next();
        break;
      case '--single-effort':
        args.singleEffort = next();
        break;
      case '--max-verify-rounds':
        args.maxVerifyRounds = Number(next());
        break;
      default:
        throw new Error(`Unknown CLI argument: ${token}`);
    }
  }
  return args;
}

export async function resolveTaskIds(tasksArg, sbpRoot, { offset = 0, limit = null } = {}) {
  let ids;
  if (tasksArg === 'smoke5') {
    ids = [...SMOKE5_IDS];
  } else if (tasksArg === 'hard51') {
    const raw = await readFile(path.join(sbpRoot, 'hard51_ids.txt'), 'utf8');
    ids = raw.split('\n').map((s) => s.trim()).filter(Boolean);
  } else {
    ids = String(tasksArg).split(',').map((s) => s.trim()).filter(Boolean);
  }
  const sliced = ids.slice(offset, limit ? offset + limit : undefined);
  return sliced;
}

function repoFromInstanceId(instanceId) {
  const m = instanceId.match(/^instance_([^_]+__[^-]+)-/);
  return m ? m[1].replace('__', '/') : instanceId;
}

export function buildSummaryReport(records, metadata = {}) {
  const byMode = {};
  for (const rec of records) {
    const m = rec.mode;
    if (!byMode[m]) {
      byMode[m] = {
        mode: m,
        total: 0,
        passed: 0,
        failed: 0,
        errored: 0,
        passRatePct: 0,
        totalUsd: 0,
        totalRmb: 0,
        avgUsdPerTask: 0,
        totalListCostUsd: 0,
        totalAllowanceUsd: 0,
        avgAllowanceUsdPerTask: 0,
        totalWallMs: 0,
        avgWallSec: 0,
        speedupSum: 0,
        speedupCount: 0,
        avgParallelSpeedup: 1,
        totalPromptTokens: 0,
        totalCachedTokens: 0,
        totalCompletionTokens: 0,
        cacheHitRate: 0,
        totalLoopGuardInterventions: 0,
        byRepo: {},
      };
    }
    const bucket = byMode[m];
    bucket.total += 1;
    if (rec.error) bucket.errored += 1;
    if (rec.verifier?.passed) bucket.passed += 1;
    else bucket.failed += 1;

    const led = rec.ledgerSummary || {};
    bucket.totalUsd += led.estimatedUsd || 0;
    bucket.totalRmb += led.estimatedRmb || 0;
    bucket.totalListCostUsd += led.opencodeListCostUsd || 0;
    bucket.totalAllowanceUsd += led.opencodeAllowanceUsd || 0;
    if (!rec.error) {
      bucket.totalWallMs += rec.wallMs || 0;
    }
    if (!rec.error && typeof rec.parallelSpeedup === 'number' && Number.isFinite(rec.parallelSpeedup)) {
      bucket.speedupSum += rec.parallelSpeedup;
      bucket.speedupCount += 1;
    }
    bucket.totalPromptTokens += led.promptTokens || 0;
    bucket.totalCachedTokens += led.cachedTokens || 0;
    bucket.totalCompletionTokens += led.completionTokens || 0;
    bucket.totalLoopGuardInterventions += rec.totalLoopGuardInterventions || 0;

    const repo = repoFromInstanceId(rec.instanceId);
    if (!bucket.byRepo[repo]) bucket.byRepo[repo] = { total: 0, passed: 0 };
    if (!rec.error) {
      bucket.byRepo[repo].total += 1;
      if (rec.verifier?.passed) bucket.byRepo[repo].passed += 1;
    }
  }

  for (const bucket of Object.values(byMode)) {
    const evaluated = Math.max(0, bucket.total - bucket.errored);
    const denom = evaluated > 0 ? evaluated : bucket.total;
    bucket.evaluated = evaluated;
    bucket.passRatePct = bucket.total > 0 ? Number(((bucket.passed / bucket.total) * 100).toFixed(2)) : 0;
    bucket.evaluatedPassRatePct = evaluated > 0 ? Number(((bucket.passed / evaluated) * 100).toFixed(2)) : 0;
    bucket.totalUsd = Number(bucket.totalUsd.toFixed(4));
    bucket.totalRmb = Number(bucket.totalRmb.toFixed(2));
    bucket.avgUsdPerTask = denom > 0 ? Number((bucket.totalUsd / denom).toFixed(4)) : 0;
    bucket.totalListCostUsd = Number(bucket.totalListCostUsd.toFixed(4));
    bucket.totalAllowanceUsd = Number(bucket.totalAllowanceUsd.toFixed(4));
    bucket.avgAllowanceUsdPerTask = denom > 0 ? Number((bucket.totalAllowanceUsd / denom).toFixed(4)) : 0;
    bucket.avgWallSec = denom > 0 ? Number(((bucket.totalWallMs / denom) / 1000).toFixed(1)) : 0;
    bucket.avgParallelSpeedup = bucket.speedupCount > 0 ? Number((bucket.speedupSum / bucket.speedupCount).toFixed(2)) : 1;
    delete bucket.speedupSum;
    delete bucket.speedupCount;
    bucket.cacheHitRate = bucket.totalPromptTokens > 0
      ? Number((bucket.totalCachedTokens / bucket.totalPromptTokens).toFixed(4))
      : 0;
  }

  return {
    generatedAt: new Date().toISOString(),
    benchmark: 'SWE-bench Pro V2 (HARD-51)',
    protocol: 'Locked Offline Solve (--network none) + Pristine Fresh-Container Official Verifier',
    metadata,
    modes: byMode,
    officialReferenceLeaderboard: OFFICIAL_HARD51_LEADERBOARD,
    tasks: records.map((r) => ({
      instanceId: r.instanceId,
      repo: repoFromInstanceId(r.instanceId),
      mode: r.mode,
      passed: Boolean(r.verifier?.passed),
      reward: r.verifier?.reward ?? 0,
      applyRc: r.verifier?.applyRc ?? null,
      patchBytes: r.patchInfo?.bytes ?? 0,
      patchSha256: r.patchInfo?.sha256 ?? null,
      wallSec: Number(((r.wallMs || 0) / 1000).toFixed(1)),
      estimatedUsd: r.ledgerSummary?.estimatedUsd ?? 0,
      estimatedRmb: r.ledgerSummary?.estimatedRmb ?? 0,
      opencodeAllowanceUsd: r.ledgerSummary?.opencodeAllowanceUsd ?? 0,
      cacheHitRate: r.ledgerSummary?.cacheHitRate ?? 0,
      parallelSpeedup: r.parallelSpeedup ?? 1,
      finalVerdict: r.finalVerdict ?? null,
      error: r.error || null,
    })),
  };
}

export function renderMarkdownReport(summary) {
  const lines = [
    `# Shift × DeepSeek V4.1 Flash — SWE-bench Pro V2 Benchmark Report`,
    '',
    `- **Generated**: ${summary.generatedAt}`,
    `- **Protocol**: ${summary.protocol}`,
    `- **Provider / Model**: \`${summary.metadata?.provider || 'unknown'}\` / \`${summary.metadata?.model || 'unknown'}\``,
    '',
    '## Mode Summary (Pristine Fresh-Container Official Verifier)',
    '',
    '| Mode | Passed / Eval | Pass Rate | Infra Err | Total Allowance / List | Avg Allowance/Task | Cache Hit | Speedup | Avg Wall |',
    '| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |',
  ];

  for (const m of Object.values(summary.modes)) {
    const ev = m.evaluated ?? m.total;
    const rate = (m.evaluatedPassRatePct ?? m.passRatePct).toFixed(2);
    const allow = m.totalAllowanceUsd > 0 ? `$${m.totalAllowanceUsd.toFixed(3)}` : '—';
    const avgAllow = m.avgAllowanceUsdPerTask > 0 ? `$${m.avgAllowanceUsdPerTask.toFixed(4)}` : `$${m.avgUsdPerTask.toFixed(4)}`;
    lines.push(
      `| **${m.mode}** | ${m.passed}/${ev} | **${rate}%** | ${m.errored || 0} | ${allow} / $${m.totalUsd.toFixed(3)} | ${avgAllow} | ${(m.cacheHitRate * 100).toFixed(1)}% | ${(m.avgParallelSpeedup ?? 1).toFixed(2)}× | ${m.avgWallSec}s |`,
    );
  }

  lines.push(
    '',
    '## External Reference: Official Scale Labs HARD-51 Leaderboard (Dec 2, 2026)',
    '',
    '| Model & Harness | Official HARD-51 Score | Source |',
    '| :--- | :---: | :--- |',
  );
  for (const ref of summary.officialReferenceLeaderboard) {
    lines.push(`| ${ref.name} | ${ref.scorePct.toFixed(2)}% | ${ref.source} |`);
  }

  lines.push(
    '',
    '## Per-Task Audit Ledger',
    '',
    '| Task | Repo | Mode | Result | Patch SHA-256 (12) | Cost (USD) | Wall (s) |',
    '| :--- | :--- | :--- | :---: | :---: | :---: | :---: |',
  );
  for (const t of summary.tasks) {
    const shortId = t.instanceId.slice(0, 42);
    const sha = t.patchSha256 ? t.patchSha256.slice(0, 12) : 'none';
    const badge = t.error ? `ERR` : (t.passed ? 'PASS' : 'FAIL');
    lines.push(`| \`${shortId}\` | ${t.repo} | ${t.mode} | **${badge}** | \`${sha}\` | $${t.estimatedUsd.toFixed(4)} | ${t.wallSec} |`);
  }

  return `${lines.join('\n')}\n`;
}

async function runOneTaskMode({ taskSpec, mode, client, runDir, args, activeSandboxes = null }) {
  const taskOutDir = path.join(runDir, 'tasks', mode, taskSpec.instanceId);
  const receiptPath = path.join(taskOutDir, 'receipt.json');

  if (args.resume && existsSync(receiptPath)) {
    const existing = JSON.parse(await readFile(receiptPath, 'utf8'));
    if (existing.completed && !existing.error) {
      console.log(`[RESUME SKIP] ${mode} | ${taskSpec.instanceId} (passed=${existing.verifier?.passed})`);
      return existing;
    }
  }

  await mkdir(taskOutDir, { recursive: true });
  const sandbox = new DockerSolveSandbox(taskSpec);
  const sandboxB = mode === 'shift-arena' ? new DockerSolveSandbox(taskSpec) : null;
  const sandboxC = mode === 'shift-arena' ? new DockerSolveSandbox(taskSpec) : null;
  if (activeSandboxes) {
    activeSandboxes.add(sandbox);
    if (sandboxB) activeSandboxes.add(sandboxB);
    if (sandboxC) activeSandboxes.add(sandboxC);
  }
  const startedAt = Date.now();
  let solveResult = null;
  let verifierResult = null;
  let errorMsg = null;

  try {
    console.log(`\n[START] ${mode} | ${taskSpec.instanceId}`);
    const info = await sandbox.start();
    if (sandboxB && sandboxC) {
      const [infoB, infoC] = await Promise.all([sandboxB.start(), sandboxC.start()]);
      console.log(`  offline containers A=${info.containerName} B=${infoB.containerName} C=${infoC.containerName} root=${info.repoRoot} head=${info.baseHead.slice(0, 10)}`);
    } else if (sandboxB) {
      const infoB = await sandboxB.start();
      console.log(`  offline containers A=${info.containerName} B=${infoB.containerName} root=${info.repoRoot} head=${info.baseHead.slice(0, 10)}`);
    } else {
      console.log(`  offline container=${info.containerName} root=${info.repoRoot} head=${info.baseHead.slice(0, 10)}`);
    }

    const onStep = ({ role, step, maxSteps, toolCount, usage, latencyMs }) => {
      const hitPct = usage.promptTokens > 0 ? Math.round((usage.cachedTokens / usage.promptTokens) * 100) : 0;
      console.log(
        `  [${role}] step ${step}/${maxSteps} tools=${toolCount} in=${usage.promptTokens}(cache ${hitPct}%) out=${usage.completionTokens} ${(latencyMs / 1000).toFixed(1)}s`,
      );
    };

    if (mode === 'single') {
      solveResult = await runSingleBaseline(client, sandbox, taskSpec.instruction, {
        reasoningEffort: args.singleEffort,
        onStep,
      });
    } else if (mode === 'shift-team') {
      solveResult = await runShiftTeam(client, sandbox, taskSpec.instruction, {
        scoutEffort: args.scoutEffort,
        coreEffort: args.coreEffort,
        maxVerifyRounds: args.maxVerifyRounds,
        onStep,
      });
    } else if (mode === 'shift-arena') {
      solveResult = await runShiftArena(client, sandbox, sandboxB, taskSpec.instruction, {
        sandboxC,
        scoutEffort: args.scoutEffort,
        coreEffort: args.coreEffort,
        maxVerifyRounds: args.maxVerifyRounds,
        onStep,
      });
    } else {
      throw new Error(`Unsupported mode: ${mode}`);
    }
  } catch (err) {
    errorMsg = String(err?.stack || err?.message || err);
    console.error(`  [ERROR] ${mode} | ${taskSpec.instanceId}: ${err?.message || err}`);
  } finally {
    // Always destroy offline solve container(s) BEFORE pristine verification
    await Promise.allSettled([
      sandbox.stop(),
      sandboxB ? sandboxB.stop() : Promise.resolve(),
      sandboxC ? sandboxC.stop() : Promise.resolve(),
    ]);
    if (activeSandboxes) {
      activeSandboxes.delete(sandbox);
      if (sandboxB) activeSandboxes.delete(sandboxB);
      if (sandboxC) activeSandboxes.delete(sandboxC);
    }
  }

  const patchText = solveResult?.patchInfo?.patch || '';
  await writeFile(path.join(taskOutDir, 'model.patch'), patchText, 'utf8');

  if (!errorMsg) {
    console.log(`  [VERIFY PRISTINE] bytes=${Buffer.byteLength(patchText, 'utf8')} sha=${(solveResult?.patchInfo?.sha256 || '').slice(0, 12)}...`);
    verifierResult = await verifyPatchPristine(taskSpec, patchText, taskOutDir);
    console.log(
      `  [RESULT] ${mode} | ${taskSpec.instanceId} => ${verifierResult.passed ? 'PASS' : 'FAIL'} (reward=${verifierResult.reward}, apply_rc=${verifierResult.applyRc}, verify=${(verifierResult.durationMs / 1000).toFixed(1)}s, cost=$${(solveResult?.ledgerSummary?.estimatedUsd ?? 0).toFixed(4)})`,
    );
  }

  const receipt = {
    completed: true,
    timestamp: new Date().toISOString(),
    instanceId: taskSpec.instanceId,
    dockerImage: taskSpec.dockerImage,
    mode,
    provider: client.config.id,
    model: client.config.model,
    wallMs: Date.now() - startedAt,
    arenaVersion: solveResult?.arenaVersion ?? null,
    winner: solveResult?.winner ?? null,
    candidateVerdicts: solveResult?.candidateVerdicts ?? null,
    judgePolishNeeded: solveResult?.judgePolishNeeded ?? null,
    blindSpecAuthored: solveResult?.blindSpecAuthored ?? null,
    diffTestAuthored: solveResult?.diffTestAuthored ?? null,
    rolledBackToPrePolish: solveResult?.rolledBackToPrePolish ?? null,
    fallbackCandidateId: solveResult?.fallbackCandidateId ?? null,
    finalVerdict: solveResult?.finalVerdict ?? null,
    parallelSpeedup: solveResult?.parallelSpeedup ?? 1,
    totalLoopGuardInterventions: solveResult?.totalLoopGuardInterventions ?? 0,
    ledgerSummary: solveResult?.ledgerSummary ?? null,
    patchInfo: solveResult?.patchInfo
      ? {
          bytes: solveResult.patchInfo.bytes,
          sha256: solveResult.patchInfo.sha256,
          diffStat: solveResult.patchInfo.diffStat,
          changedFiles: solveResult.patchInfo.changedFiles,
        }
      : null,
    workers: (solveResult?.workers || []).map((w) => ({
      role: w.role,
      phase: w.phase,
      parallelGroup: w.parallelGroup,
      stopReason: w.stopReason,
      steps: w.steps,
      wallMs: w.wallMs,
      loopGuardInterventions: w.loopGuardInterventions,
      ledgerSummary: w.ledgerSummary,
    })),
    verifier: verifierResult,
    error: errorMsg,
  };

  await writeFile(receiptPath, JSON.stringify(receipt, null, 2), 'utf8');
  if (solveResult?.workers) {
    await writeFile(
      path.join(taskOutDir, 'transcript.json'),
      JSON.stringify(
        solveResult.workers.map((w) => ({
          role: w.role,
          phase: w.phase,
          finalText: w.finalText,
          transcript: w.transcript,
        })),
        null,
        2,
      ),
      'utf8',
    );
  }
  return receipt;
}

async function runVerifyGold(instanceId, sbpRoot) {
  const tasksRoot = path.join(sbpRoot, 'tasks');
  const taskSpec = await loadTaskSpec(tasksRoot, instanceId);
  const goldPatch = await readFile(path.join(taskSpec.taskDir, 'solution', 'gold_patch.diff'), 'utf8');
  const tmpDir = path.join(DEFAULT_RUNS_DIR, `_gold_check_${Date.now()}`);
  const goldRes = await verifyPatchPristine(taskSpec, goldPatch, path.join(tmpDir, 'gold'));
  const nopRes = await verifyPatchPristine(taskSpec, '', path.join(tmpDir, 'nop'));
  const summary = {
    instanceId,
    goldPatchSha256: createHash('sha256').update(goldPatch).digest('hex'),
    oraclePassed: goldRes.passed,
    oracleReward: goldRes.reward,
    nopFailedAsExpected: !nopRes.passed,
    nopReward: nopRes.reward,
    ok: goldRes.passed && !nopRes.passed,
  };
  console.log(JSON.stringify(summary, null, 2));
  if (!summary.ok) process.exit(1);
}

async function collectReceiptsFromRunDir(runDir) {
  const records = [];
  const tasksBase = path.join(runDir, 'tasks');
  if (!existsSync(tasksBase)) return records;
  const { readdir } = await import('node:fs/promises');
  for (const mode of await readdir(tasksBase)) {
    const modeDir = path.join(tasksBase, mode);
    for (const tid of await readdir(modeDir)) {
      const rp = path.join(modeDir, tid, 'receipt.json');
      if (existsSync(rp)) {
        records.push(JSON.parse(await readFile(rp, 'utf8')));
      }
    }
  }
  return records;
}

async function collectReceiptsFromRunDirs(dirsArg) {
  const dirs = String(dirsArg).split(',').map((d) => d.trim()).filter(Boolean);
  const byKey = new Map();
  for (const dir of dirs) {
    const recs = await collectReceiptsFromRunDir(dir);
    for (const r of recs) {
      const key = `${r.mode}:${r.instanceId}`;
      const prev = byKey.get(key);
      // Strictly honest pass@1 dedup: only replace an infra-error receipt with a real evaluated receipt
      if (!prev || (prev.error && !r.error)) {
        byKey.set(key, r);
      }
    }
  }
  return [...byKey.values()];
}

export function buildVideoExportPayload(summary) {
  const arena = summary.modes['shift-arena'] || summary.modes['shift-team'] || Object.values(summary.modes)[0] || null;
  const single = summary.modes.single || null;
  const evaluated = arena ? (arena.evaluated ?? Math.max(0, arena.total - (arena.errored || 0))) : 0;
  const passed = arena?.passed ?? 0;
  const passRatePct = evaluated > 0 ? Number(((passed / evaluated) * 100).toFixed(2)) : null;
  const isComplete = evaluated >= 51;
  return {
    schemaVersion: 2,
    mode: evaluated === 0 ? 'running' : isComplete ? 'live-hard51-complete' : 'live-hard51-partial',
    generatedAt: summary.generatedAt,
    benchmark: summary.benchmark,
    protocol: summary.protocol,
    provider: summary.metadata?.provider || 'opencode-go',
    model: summary.metadata?.model || 'deepseek-v4.1-flash',
    shiftArena: arena ? {
      total: evaluated,
      rawTotal: arena.total,
      erroredPendingRetry: arena.errored || 0,
      passed,
      failed: Math.max(0, evaluated - passed),
      passRatePct,
      avgUsdPerTask: arena.avgUsdPerTask,
      totalUsd: arena.totalUsd,
      totalRmb: arena.totalRmb,
      avgAllowanceUsdPerTask: arena.avgAllowanceUsdPerTask,
      totalAllowanceUsd: arena.totalAllowanceUsd,
      avgWallSec: arena.avgWallSec,
      avgParallelSpeedup: arena.avgParallelSpeedup,
      cacheHitRate: arena.cacheHitRate,
      totalLoopGuardInterventions: arena.totalLoopGuardInterventions,
      byRepo: arena.byRepo,
    } : null,
    singleBaseline: single ? {
      total: single.evaluated ?? single.total,
      passed: single.passed,
      passRatePct: single.evaluatedPassRatePct ?? single.passRatePct,
      avgUsdPerTask: single.avgUsdPerTask,
    } : null,
    officialReferenceLeaderboard: summary.officialReferenceLeaderboard,
    taskCountVerified: evaluated,
    tasks: summary.tasks.filter((t) => !t.error).map((t) => ({
      instanceId: t.instanceId,
      repo: t.repo,
      passed: t.passed,
      patchSha256: t.patchSha256,
      wallSec: t.wallSec,
      estimatedUsd: t.estimatedUsd,
      cacheHitRate: t.cacheHitRate,
    })),
  };
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.help) {
    console.log(`Shift × SWE-bench Pro V2 (HARD-51) Benchmark Runner

Usage:
  node experiments/swebench-pro/runner.mjs --probe [--provider deepseek|opencode-go|deploy|coarena|sandbase]
  node experiments/swebench-pro/runner.mjs --verify-gold <instance_id>
  node experiments/swebench-pro/runner.mjs --mode <single|shift-team|shift-arena|both> --tasks <smoke5|hard51|id1,id2> [options]
  node experiments/swebench-pro/runner.mjs --report <run-dir[,shard2,...]> [--export-video-json <out.json>]

Providers (${Object.keys(PROVIDER_PRESETS).join(', ')}):
  Auto-detected from env: DEEPSEEK_API_KEY, OPENCODE_API_KEY, DEPLOY_API_KEY, COARENA_API_KEY, SANDBASE_API_KEY
`);
    return;
  }

  if (args.verifyGold) {
    await runVerifyGold(args.verifyGold, args.sbpRoot);
    return;
  }

  if (args.reportOnly) {
    const records = await collectReceiptsFromRunDirs(args.reportOnly);
    const firstDir = String(args.reportOnly).split(',')[0].trim();
    const meta = records[0] ? { provider: records[0].provider, model: records[0].model } : {};
    const summary = buildSummaryReport(records, meta);
    await writeFile(path.join(firstDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');
    await writeFile(path.join(firstDir, 'summary.md'), renderMarkdownReport(summary), 'utf8');
    if (args.exportVideoJson) {
      const payload = buildVideoExportPayload(summary);
      await mkdir(path.dirname(path.resolve(args.exportVideoJson)), { recursive: true });
      await writeFile(args.exportVideoJson, JSON.stringify(payload, null, 2), 'utf8');
    }
    console.log(renderMarkdownReport(summary));
    return;
  }

  const providerConfig = resolveProviderConfig({
    provider: args.provider,
    baseUrl: args.baseUrl,
    model: args.model,
    apiKeyEnv: args.apiKeyEnv,
  });
  const client = new DeepSeekClient(providerConfig);

  if (args.probe) {
    console.log(`Probing provider=${providerConfig.id} model=${providerConfig.model} baseUrl=${providerConfig.baseUrl}...`);
    const result = await client.probe();
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  const tasksRoot = path.join(args.sbpRoot, 'tasks');
  const taskIds = await resolveTaskIds(args.tasks, args.sbpRoot, { offset: args.offset, limit: args.limit });
  const modes = args.mode === 'both' ? ['single', 'shift-team'] : [args.mode];

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const runDir = args.resume || args.outDir || path.join(DEFAULT_RUNS_DIR, `${stamp}-${providerConfig.id}-${args.mode}`);
  await mkdir(runDir, { recursive: true });

  const activeSandboxes = new Set();
  const cleanupActive = async () => {
    await Promise.allSettled([...activeSandboxes].map((sb) => sb.stop()));
  };
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      cleanupActive().finally(() => process.exit(130));
    });
  }

  let reportWriteChain = Promise.resolve();
  const flushLiveSummary = () => {
    reportWriteChain = reportWriteChain.then(async () => {
      const liveRecords = await collectReceiptsFromRunDir(runDir);
      const summary = buildSummaryReport(liveRecords, {
        provider: providerConfig.id,
        baseUrl: providerConfig.baseUrl,
        model: providerConfig.model,
        tasksSelection: args.tasks,
        concurrency: args.concurrency,
        scoutEffort: args.scoutEffort,
        coreEffort: args.coreEffort,
        singleEffort: args.singleEffort,
        maxVerifyRounds: args.maxVerifyRounds,
      });
      await writeFile(path.join(runDir, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');
      await writeFile(path.join(runDir, 'summary.md'), renderMarkdownReport(summary), 'utf8');
    }).catch(() => {});
    return reportWriteChain;
  };

  console.log(`Run directory: ${runDir}`);
  console.log(`Provider: ${providerConfig.id} (${providerConfig.model}) | Detected env: ${detectProviderFromEnv() || 'explicit'}`);
  console.log(`Tasks (${taskIds.length}): ${args.tasks} | Modes: ${modes.join(', ')} | Concurrency: ${args.concurrency}`);

  let cursor = 0;
  const workerCount = Math.min(args.concurrency, taskIds.length);
  const runWorker = async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= taskIds.length) return;
      const instanceId = taskIds[idx];
      const taskSpec = await loadTaskSpec(tasksRoot, instanceId);
      let didRunAnyMode = false;
      for (const mode of modes) {
        const taskOutDir = path.join(runDir, 'tasks', mode, taskSpec.instanceId);
        const receiptPath = path.join(taskOutDir, 'receipt.json');
        if (args.resume && existsSync(receiptPath)) {
          const existing = JSON.parse(await readFile(receiptPath, 'utf8'));
          if (existing.completed && !existing.error) {
            console.log(`[RESUME SKIP] ${mode} | ${taskSpec.instanceId} (passed=${existing.verifier?.passed})`);
            continue;
          }
        }
        didRunAnyMode = true;
        await runOneTaskMode({ taskSpec, mode, client, runDir, args, activeSandboxes });
        await flushLiveSummary();
      }
      if (args.pruneImage && didRunAnyMode) {
        console.log(`  [PRUNE IMAGE] ${taskSpec.dockerImage}`);
        await removeDockerImage(taskSpec.dockerImage);
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  await reportWriteChain;

  const finalRecords = await collectReceiptsFromRunDir(runDir);
  const finalSummary = buildSummaryReport(finalRecords, {
    provider: providerConfig.id,
    baseUrl: providerConfig.baseUrl,
    model: providerConfig.model,
    tasksSelection: args.tasks,
    concurrency: args.concurrency,
  });
  await writeFile(path.join(runDir, 'summary.json'), JSON.stringify(finalSummary, null, 2), 'utf8');
  await writeFile(path.join(runDir, 'summary.md'), renderMarkdownReport(finalSummary), 'utf8');

  console.log('\n' + renderMarkdownReport(finalSummary));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err?.stack || err?.message || err);
    process.exit(1);
  });
}
