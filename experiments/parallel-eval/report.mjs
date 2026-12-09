import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { deflateSync } from 'node:zlib';

const execFileAsync = promisify(execFile);

export const ARM_ORDER = [
  'A_direct',
  'B_fixed_serial',
  'C_fixed_parallel',
  'D_free_small',
  'D_free_strong',
];

export const ARM_META = {
  A_direct: {
    id: 'A_direct',
    short: 'A',
    label: 'A · 单模型直做',
    labelEn: 'A · Direct Single',
    color: '#94A3B8',
  },
  B_fixed_serial: {
    id: 'B_fixed_serial',
    short: 'B',
    label: 'B · 固定分工串行',
    labelEn: 'B · Fixed Serial (1 seat)',
    color: '#F59E0B',
  },
  C_fixed_parallel: {
    id: 'C_fixed_parallel',
    short: 'C',
    label: 'C · Shift 并行调度',
    labelEn: 'C · Shift Parallel',
    color: '#38BDF8',
  },
  D_free_small: {
    id: 'D_free_small',
    short: 'D1',
    label: 'D1 · 自由规划(小模型)',
    labelEn: 'D1 · Free Plan (Small)',
    color: '#2DD4BF',
  },
  D_free_strong: {
    id: 'D_free_strong',
    short: 'D2',
    label: 'D2 · 自由规划(强模型)',
    labelEn: 'D2 · Free Plan (Strong)',
    color: '#34D399',
  },
};

export const CATEGORY_ORDER = [
  'direct-small',
  'parallel-investigate',
  'dependent-repair',
  'convergent-delivery',
];

export const CATEGORY_LABELS = {
  'direct-small': { zh: '直接小修', en: 'direct-small' },
  'parallel-investigate': { zh: '独立并行排查', en: 'parallel-investigate' },
  'dependent-repair': { zh: '多步依赖修复', en: 'dependent-repair' },
  'convergent-delivery': { zh: '多分支汇合交付', en: 'convergent-delivery' },
};

const PARALLEL_CATEGORIES = new Set([
  'parallel-investigate',
  'dependent-repair',
  'convergent-delivery',
]);

function round(val, digits = 4) {
  if (val === null || val === undefined || !Number.isFinite(val)) return null;
  const f = 10 ** digits;
  return Math.round(val * f) / f;
}

function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function formatJson(obj) {
  return JSON.stringify(obj, null, 2) + '\n';
}

export function wilson95(passed, total) {
  if (!total || total <= 0) return null;
  const z = 1.95996398454;
  const p = passed / total;
  const denom = 1 + (z * z) / total;
  const center = (p + (z * z) / (2 * total)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) / denom;
  return [round(Math.max(0, center - margin), 4), round(Math.min(1, center + margin), 4)];
}

export function median(values) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (!nums.length) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 === 1 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

export function mean(values) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

export function percentile(values, p) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (!nums.length) return null;
  if (nums.length === 1) return nums[0];
  const idx = Math.max(0, Math.min(nums.length - 1, p * (nums.length - 1)));
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return nums[lo];
  return nums[lo] + (nums[hi] - nums[lo]) * (idx - lo);
}

function sumFinite(values) {
  return values.reduce((acc, v) => acc + (typeof v === 'number' && Number.isFinite(v) ? v : 0), 0);
}

export function aggregateRows(rows) {
  const runs = rows.length;
  const accepted = rows.filter((r) => r.verification?.accepted === true).length;
  const passedChecks = sumFinite(rows.map((r) => r.verification?.passed ?? 0));
  const totalChecks = sumFinite(rows.map((r) => r.verification?.total ?? 0));
  const perTaskCheckRates = rows
    .filter((r) => (r.verification?.total ?? 0) > 0)
    .map((r) => (r.verification.passed ?? 0) / r.verification.total);

  const wallValues = rows.map((r) => r.timing?.wallMs).filter((v) => typeof v === 'number');
  const planningValues = rows.map((r) => r.timing?.planningMs).filter((v) => typeof v === 'number');
  const executionValues = rows.map((r) => r.timing?.executionMs).filter((v) => typeof v === 'number');
  const summaryValues = rows.map((r) => r.timing?.summaryMs).filter((v) => typeof v === 'number');
  const approvalWaitValues = rows.map((r) => r.timing?.approvalWaitMs).filter((v) => typeof v === 'number');
  const peakValues = rows.map((r) => r.timing?.maxOverlapPeak ?? 0);
  const overlapProvenRuns = rows.filter((r) => r.timing?.overlapProven === true).length;

  const reportedAttempts = sumFinite(rows.map((r) => r.usage?.reportedAttempts ?? 0));
  const pricedAttempts = sumFinite(rows.map((r) => r.usage?.pricedAttempts ?? 0));
  const totalAttempts = sumFinite(rows.map((r) => r.usage?.totalAttempts ?? 0));
  const usageComplete = runs > 0 && totalAttempts > 0 && reportedAttempts === totalAttempts;
  const costComplete = runs > 0 && totalAttempts > 0 && pricedAttempts === totalAttempts;

  const knownInput = rows
    .map((r) => r.usage?.inputTokens)
    .filter((v) => typeof v === 'number' && Number.isFinite(v));
  const knownOutput = rows
    .map((r) => r.usage?.outputTokens)
    .filter((v) => typeof v === 'number' && Number.isFinite(v));
  const inputTokens = knownInput.length ? sumFinite(knownInput) : null;
  const outputTokens = knownOutput.length ? sumFinite(knownOutput) : null;
  const totalTokens =
    inputTokens !== null || outputTokens !== null ? (inputTokens ?? 0) + (outputTokens ?? 0) : null;

  const allUsd = costComplete
    ? round(sumFinite(rows.map((r) => r.usage?.reportedUsd ?? 0)), 6)
    : null;
  const partialUsd =
    !costComplete && pricedAttempts > 0
      ? round(sumFinite(rows.map((r) => r.usage?.reportedUsd ?? r.usage?.partialReportedUsd ?? 0)), 6)
      : null;

  const costPerAcceptedUsd =
    accepted > 0 && allUsd !== null ? round(allUsd / accepted, 6) : null;

  // Failure & rework token/cost share: all tokens/USD from unaccepted runs + failed attempts inside accepted runs.
  let failureReworkTokens = 0;
  let failureReworkUsd = 0;
  for (const r of rows) {
    const runInput = typeof r.usage?.inputTokens === 'number' ? r.usage.inputTokens : 0;
    const runOutput = typeof r.usage?.outputTokens === 'number' ? r.usage.outputTokens : 0;
    const runUsd = typeof r.usage?.reportedUsd === 'number' ? r.usage.reportedUsd : 0;
    if (!r.verification?.accepted) {
      failureReworkTokens += runInput + runOutput;
      failureReworkUsd += runUsd;
    } else {
      failureReworkTokens += r.usage?.failedAttemptTokens ?? 0;
      failureReworkUsd += r.usage?.failedAttemptUsd ?? 0;
    }
  }
  const failureReworkTokenShare =
    totalTokens !== null && totalTokens > 0 ? round(failureReworkTokens / totalTokens, 4) : null;
  const failureReworkCostShare =
    allUsd !== null && allUsd > 0 ? round(failureReworkUsd / allUsd, 4) : null;

  return {
    runs,
    accepted,
    zeroAccepted: runs > 0 && accepted === 0,
    acceptRate: runs ? round(accepted / runs, 4) : null,
    acceptRateWilson95: wilson95(accepted, runs),
    passedChecks,
    totalChecks,
    checkPassRate: totalChecks ? round(passedChecks / totalChecks, 4) : null,
    meanTaskCheckRate: perTaskCheckRates.length ? round(mean(perTaskCheckRates), 4) : null,
    medianWallMs: round(median(wallValues), 1),
    meanWallMs: round(mean(wallValues), 1),
    p90WallMs: round(percentile(wallValues, 0.9), 1),
    medianPlanningMs: round(median(planningValues), 1),
    medianExecutionMs: round(median(executionValues), 1),
    medianSummaryMs: round(median(summaryValues), 1),
    medianApprovalWaitMs: round(median(approvalWaitValues), 1),
    maxOverlapPeak: peakValues.length ? Math.max(...peakValues) : 0,
    meanOverlapPeak: peakValues.length ? round(mean(peakValues), 2) : null,
    overlapProvenRuns,
    overlapProvenRate: runs ? round(overlapProvenRuns / runs, 4) : null,
    inputTokens,
    outputTokens,
    totalTokens,
    usageComplete,
    usageCoverage: { reportedAttempts, totalAttempts },
    totalReportedUsd: allUsd,
    partialReportedUsd: partialUsd,
    costComplete,
    costCoverage: { pricedAttempts, totalAttempts },
    costPerAcceptedUsd,
    failureReworkTokens: totalTokens !== null ? failureReworkTokens : null,
    failureReworkTokenShare,
    failureReworkUsd: allUsd !== null ? round(failureReworkUsd, 6) : null,
    failureReworkCostShare,
    reliability: {
      failures: sumFinite(rows.map((r) => r.reliability?.failures ?? 0)),
      retries: sumFinite(rows.map((r) => r.reliability?.retries ?? 0)),
      routeAttempts: sumFinite(rows.map((r) => r.reliability?.routeAttempts ?? 0)),
      routeFailovers: sumFinite(rows.map((r) => r.reliability?.routeFailovers ?? 0)),
      writeConflicts: sumFinite(rows.map((r) => r.reliability?.writeConflicts ?? 0)),
      timeouts: rows.filter((r) => r.reliability?.timeout === true).length,
      approvalCount: sumFinite(rows.map((r) => r.reliability?.approvalCount ?? 0)),
      handoffReads: sumFinite(rows.map((r) => r.reliability?.handoffReads ?? 0)),
    },
  };
}

export function computePairedComparison(rows, leftArm, rightArm) {
  const leftMap = new Map();
  const rightMap = new Map();
  for (const r of rows) {
    const key = `${r.taskId}::${r.rep ?? 1}`;
    if (r.arm === leftArm) leftMap.set(key, r);
    if (r.arm === rightArm) rightMap.set(key, r);
  }

  let pairs = 0;
  let wins = 0;
  let ties = 0;
  let losses = 0;
  let acceptedWins = 0;
  let acceptedTies = 0;
  let acceptedLosses = 0;
  let leftFaster = 0;
  let rightFaster = 0;
  let speedTies = 0;
  const speedups = [];
  const parallelSpeedups = [];
  const timeSavedMs = [];
  const byCategory = {};

  for (const [key, left] of leftMap.entries()) {
    const right = rightMap.get(key);
    if (!right) continue;
    pairs++;

    const lAcc = left.verification?.accepted ? 1 : 0;
    const rAcc = right.verification?.accepted ? 1 : 0;
    if (lAcc > rAcc) acceptedWins++;
    else if (lAcc < rAcc) acceptedLosses++;
    else acceptedTies++;

    const lPassed = left.verification?.passed ?? 0;
    const rPassed = right.verification?.passed ?? 0;
    let outcome = 'tie';
    if (lAcc !== rAcc) {
      outcome = lAcc > rAcc ? 'win' : 'loss';
    } else if (lPassed !== rPassed) {
      outcome = lPassed > rPassed ? 'win' : 'loss';
    }
    if (outcome === 'win') wins++;
    else if (outcome === 'loss') losses++;
    else ties++;

    const lMs = left.timing?.wallMs;
    const rMs = right.timing?.wallMs;
    let ratio = null;
    if (typeof lMs === 'number' && typeof rMs === 'number' && lMs > 0 && rMs > 0) {
      ratio = rMs / lMs;
      speedups.push(ratio);
      if (PARALLEL_CATEGORIES.has(left.category)) {
        parallelSpeedups.push(ratio);
      }
      timeSavedMs.push(rMs - lMs);
      if (lMs < rMs) leftFaster++;
      else if (lMs > rMs) rightFaster++;
      else speedTies++;
    }

    const cat = left.category || 'unknown';
    byCategory[cat] ??= { pairs: 0, wins: 0, ties: 0, losses: 0, speedups: [], timeSavedMs: [] };
    byCategory[cat].pairs++;
    if (outcome === 'win') byCategory[cat].wins++;
    else if (outcome === 'loss') byCategory[cat].losses++;
    else byCategory[cat].ties++;
    if (ratio !== null) {
      byCategory[cat].speedups.push(ratio);
      byCategory[cat].timeSavedMs.push(rMs - lMs);
    }
  }

  const categorySummary = {};
  for (const [cat, bucket] of Object.entries(byCategory)) {
    categorySummary[cat] = {
      pairs: bucket.pairs,
      wins: bucket.wins,
      ties: bucket.ties,
      losses: bucket.losses,
      medianSpeedup: round(median(bucket.speedups), 3),
      medianTimeSavedMs: round(median(bucket.timeSavedMs), 1),
    };
  }

  return {
    leftArm,
    rightArm,
    pairs,
    wins,
    ties,
    losses,
    accepted: { wins: acceptedWins, ties: acceptedTies, losses: acceptedLosses },
    speed: {
      leftFaster,
      ties: speedTies,
      rightFaster,
      medianSpeedup: round(median(speedups), 3),
      parallelCategoriesMedianSpeedup: round(median(parallelSpeedups), 3),
      medianTimeSavedMs: round(median(timeSavedMs), 1),
    },
    byCategory: categorySummary,
  };
}

function normalizeMode(protocolMode, rows) {
  const modes = new Set(rows.map((r) => r.mode).filter(Boolean));
  if (modes.has('mock-dry-run') && (modes.has('live') || modes.has('live-pool'))) {
    throw new Error('检测到同一评测目录混用了 mock-dry-run 与 live 回执，拒绝汇总！');
  }
  const raw = modes.size === 1 ? [...modes][0] : protocolMode || 'mock-dry-run';
  if (raw === 'mock' || raw === 'mock-dry-run') return 'mock-dry-run';
  if (raw === 'live' || raw === 'live-pool') return 'live-pool';
  return raw;
}

export async function scoreDirectory(folder) {
  const dir = path.resolve(folder);
  const protocolRaw = await readFile(path.join(dir, 'protocol.json'), 'utf8');
  const protocol = JSON.parse(protocolRaw);
  const runsDir = path.join(dir, 'runs');

  let entries = [];
  try {
    entries = await readdir(runsDir);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }

  const receiptFiles = entries.filter((f) => f.endsWith('.receipt.json')).sort();
  const startedFiles = entries.filter((f) => f.endsWith('.started.json')).sort();
  const completedIds = new Set(receiptFiles.map((f) => f.replace(/\.receipt\.json$/, '')));
  const inFlightIds = startedFiles
    .map((f) => f.replace(/\.started\.json$/, ''))
    .filter((id) => !completedIds.has(id));

  const rows = [];
  for (const file of receiptFiles) {
    const receipt = JSON.parse(await readFile(path.join(runsDir, file), 'utf8'));
    rows.push(receipt);
  }

  const mode = normalizeMode(protocol.mode, rows);
  const isMock = mode === 'mock-dry-run';
  const modeLabel = isMock
    ? 'MOCK DRY-RUN · 本地模拟演练（非真实模型跑分）'
    : 'LIVE DEEPSEEK POOL · 真实 DeepSeek 号池实测';
  const disclaimer = isMock
    ? '本报告来自本地可控 Mock OpenAI SSE 服务器的端到端回归演练（mock-dry-run），仅用于验证 Shift 真实并行调度、工具审批、文件交接与统计链路，绝不代表真实 DeepSeek 模型成绩。'
    : '本报告基于真实 Shift 本地服务与 DeepSeek 号池 API 实测回执生成；未上报账单的费用字段保持 null，绝不按单价推算伪造金额。';

  const activeArms = ARM_ORDER.filter(
    (arm) =>
      (protocol.arms ?? []).includes(arm) || rows.some((r) => r.arm === arm),
  );

  const arms = {};
  for (const arm of activeArms) {
    const armRows = rows.filter((r) => r.arm === arm);
    arms[arm] = {
      ...ARM_META[arm],
      ...aggregateRows(armRows),
    };
  }

  // Attach median wall-clock speedup ratios relative to B_fixed_serial and A_direct.
  const serialWall = arms.B_fixed_serial?.medianWallMs ?? null;
  const directWall = arms.A_direct?.medianWallMs ?? null;
  for (const arm of activeArms) {
    const w = arms[arm].medianWallMs;
    arms[arm].speedupVsSerial =
      serialWall !== null && w !== null && w > 0 ? round(serialWall / w, 3) : null;
    arms[arm].speedupVsDirect =
      directWall !== null && w !== null && w > 0 ? round(directWall / w, 3) : null;
  }

  const presentCategories = CATEGORY_ORDER.filter(
    (c) =>
      (protocol.taskHashes ?? []).some((t) => t.category === c) ||
      rows.some((r) => r.category === c),
  );

  const byCategory = {};
  for (const cat of presentCategories) {
    const catRows = rows.filter((r) => r.category === cat);
    const catArms = {};
    for (const arm of activeArms) {
      catArms[arm] = aggregateRows(catRows.filter((r) => r.arm === arm));
    }
    const catSerialWall = catArms.B_fixed_serial?.medianWallMs ?? null;
    const catParallelWall = catArms.C_fixed_parallel?.medianWallMs ?? null;
    byCategory[cat] = {
      id: cat,
      label: CATEGORY_LABELS[cat]?.zh ?? cat,
      labelEn: CATEGORY_LABELS[cat]?.en ?? cat,
      taskCount: new Set(catRows.map((r) => r.taskId)).size,
      arms: catArms,
      speedupCvsB:
        catSerialWall !== null && catParallelWall !== null && catParallelWall > 0
          ? round(catSerialWall / catParallelWall, 3)
          : null,
      pairedCvsB: computePairedComparison(catRows, 'C_fixed_parallel', 'B_fixed_serial'),
    };
  }

  const paired = {
    C_vs_B: computePairedComparison(rows, 'C_fixed_parallel', 'B_fixed_serial'),
    C_vs_A: computePairedComparison(rows, 'C_fixed_parallel', 'A_direct'),
    B_vs_A: computePairedComparison(rows, 'B_fixed_serial', 'A_direct'),
    D_strong_vs_D_small: computePairedComparison(rows, 'D_free_strong', 'D_free_small'),
  };

  const plannedAssignments = Array.isArray(protocol.assignments) ? protocol.assignments.length : rows.length;
  const status =
    rows.length === plannedAssignments && inFlightIds.length === 0 ? 'complete' : 'partial';

  const summary = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    mode,
    isMock,
    modeLabel,
    disclaimer,
    status,
    shiftVersion: protocol.shiftVersion ?? '0.1.9',
    protocolHash: sha256(protocolRaw),
    codeHash: protocol.codeHash ?? null,
    taskCount: (protocol.taskHashes ?? []).length || new Set(rows.map((r) => r.taskId)).size,
    reps: protocol.reps ?? 1,
    plannedAssignments,
    completedAssignments: rows.length,
    inFlightAssignments: inFlightIds.length,
    inFlightIds,
    skippedArms: protocol.skippedArms ?? [],
    pool: protocol.pool ?? null,
    activeArms,
    arms,
    byCategory,
    paired,
    rows: rows.map((r) => ({
      blindId: r.blindId,
      taskId: r.taskId,
      category: r.category,
      arm: r.arm,
      rep: r.rep,
      mode: r.mode,
      status: r.execution?.status ?? 'unknown',
      teamApiMode: r.execution?.teamApiMode ?? null,
      plannerRequestedModel: r.execution?.plannerRequestedModel ?? null,
      workerRequestedModel: r.execution?.workerRequestedModel ?? null,
      accepted: Boolean(r.verification?.accepted),
      passed: r.verification?.passed ?? 0,
      total: r.verification?.total ?? 0,
      wallMs: r.timing?.wallMs ?? null,
      planningMs: r.timing?.planningMs ?? null,
      executionMs: r.timing?.executionMs ?? null,
      approvalWaitMs: r.timing?.approvalWaitMs ?? null,
      maxOverlapPeak: r.timing?.maxOverlapPeak ?? 0,
      overlapProven: Boolean(r.timing?.overlapProven),
      inputTokens: r.usage?.inputTokens ?? null,
      outputTokens: r.usage?.outputTokens ?? null,
      reportedUsd: r.usage?.reportedUsd ?? null,
      failures: r.reliability?.failures ?? 0,
      retries: r.reliability?.retries ?? 0,
      routeFailovers: r.reliability?.routeFailovers ?? 0,
      writeConflicts: r.reliability?.writeConflicts ?? 0,
      handoffReads: r.reliability?.handoffReads ?? 0,
    })),
  };

  await writeFile(path.join(dir, 'summary.json'), formatJson(summary), 'utf8');
  return summary;
}

function pct(val) {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `${(val * 100).toFixed(1)}%`;
}

function fmtCi(ci) {
  if (!Array.isArray(ci) || ci.length !== 2) return '—';
  return `[${(ci[0] * 100).toFixed(1)}%, ${(ci[1] * 100).toFixed(1)}%]`;
}

function fmtMs(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`;
  return `${Math.round(ms)}ms`;
}

function fmtUsd(usd) {
  if (usd === null || usd === undefined || !Number.isFinite(usd)) return 'null (未上报)';
  return `$${usd.toFixed(4)}`;
}

function fmtInt(n) {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return Math.round(n).toLocaleString('en-US');
}

function fmtSpeedup(s) {
  if (s === null || s === undefined || !Number.isFinite(s)) return '—';
  return `${s.toFixed(2)}x`;
}

export function renderMarkdownReport(summary) {
  const lines = [];
  const bannerIcon = summary.isMock ? 'WARNING' : 'NOTE';
  lines.push(`# Shift 并行架构端到端评测报告 (${summary.isMock ? 'MOCK DRY-RUN' : 'LIVE DEEPSEEK POOL'})`);
  lines.push('');
  lines.push(`> [!${bannerIcon}]`);
  lines.push(`> **口径标识**：\`${summary.mode}\` — **${summary.modeLabel}**`);
  lines.push(`> ${summary.disclaimer}`);
  lines.push('');

  lines.push('## 1. 实验概览与复现指纹');
  lines.push('');
  lines.push('| 项目 | 值 |');
  lines.push('| --- | --- |');
  lines.push(`| 运行模式 | \`${summary.mode}\` |`);
  lines.push(`| 状态 | \`${summary.status}\` (${summary.completedAssignments}/${summary.plannedAssignments} 已完成，${summary.inFlightAssignments} 未终结) |`);
  lines.push(`| Shift 版本 | \`${summary.shiftVersion}\` |`);
  lines.push(`| 题目数量 × 重复次数 | ${summary.taskCount} 题 × ${summary.reps} 次 |`);
  lines.push(`| 执行模型 (Worker) | \`${summary.pool?.workerModel ?? '—'}\` |`);
  lines.push(`| 规划模型 (Small / Strong) | \`${summary.pool?.plannerSmallModel ?? '—'}\` / \`${summary.pool?.plannerStrongModel ?? '未配置（已跳过 D_free_strong）'}\` |`);
  lines.push(`| 号池路由方式 | \`${summary.pool?.routingMode ?? '—'}\` (${summary.pool?.accountCount ?? 0} 个账号，密钥已脱敏不落盘) |`);
  lines.push(`| Protocol SHA-256 | \`${summary.protocolHash.slice(0, 16)}\` |`);
  lines.push(`| Code SHA-256 | \`${(summary.codeHash ?? '—').slice(0, 16)}\` |`);
  lines.push(`| 生成时间 | ${summary.generatedAt} |`);
  lines.push('');

  if (summary.skippedArms?.length) {
    lines.push('**已跳过的实验组**：');
    for (const s of summary.skippedArms) {
      lines.push(`- \`${s.arm}\`: ${s.reason}`);
    }
    lines.push('');
  }

  lines.push('## 2. 总览对比（按实验组）');
  lines.push('');
  lines.push('| 组别 | 通过率 | Wilson 95% CI | 检查点通过率 | 中位墙钟耗时 | 相对 B 加速比 | 峰值并发 (重叠证明) | Input / Output Tokens | 每合格交付成本 | 失败/返工 Token 占比 | 429 切换 |');
  lines.push('| --- | ---: | :---: | ---: | ---: | ---: | :---: | ---: | ---: | ---: | ---: |');
  for (const armId of summary.activeArms) {
    const a = summary.arms[armId];
    const tokenText =
      a.inputTokens !== null || a.outputTokens !== null
        ? `${fmtInt(a.inputTokens)} / ${fmtInt(a.outputTokens)}${a.usageComplete ? '' : ' *'}`
        : '—';
    const costText = a.zeroAccepted
      ? '零成功 (null)'
      : a.costPerAcceptedUsd !== null
        ? `$${a.costPerAcceptedUsd.toFixed(4)}`
        : 'null (未上报)';
    lines.push(
      `| **${a.label}** | ${a.accepted}/${a.runs} (${pct(a.acceptRate)}) | ${fmtCi(a.acceptRateWilson95)} | ${a.passedChecks}/${a.totalChecks} (${pct(a.checkPassRate)}) | ${fmtMs(a.medianWallMs)} | ${fmtSpeedup(a.speedupVsSerial)} | ${a.maxOverlapPeak}x (${a.overlapProvenRuns}/${a.runs}) | ${tokenText} | ${costText} | ${pct(a.failureReworkTokenShare)} | ${a.reliability.routeFailovers} |`,
    );
  }
  lines.push('');
  lines.push('> 注：若服务端未显式返回 `cost_usd` / `cost`，费用与每合格交付成本严格记为 `null`，绝不按公开价目推算实付金额。');
  lines.push('');

  lines.push('## 3. 按 4 类任务分层对比');
  lines.push('');
  const armHeaders = summary.activeArms.map((id) => ARM_META[id].short);
  lines.push(`| 任务类别 | 题数 | ${armHeaders.map((h) => `${h} 通过率 / 中位耗时`).join(' | ')} | C vs B 加速比 | C 峰值并发 |`);
  lines.push(`| --- | ---: | ${armHeaders.map(() => '---:').join(' | ')} | ---: | ---: |`);
  for (const catId of Object.keys(summary.byCategory)) {
    const cat = summary.byCategory[catId];
    const cells = summary.activeArms.map((armId) => {
      const m = cat.arms[armId];
      if (!m || !m.runs) return '—';
      return `${m.accepted}/${m.runs} · ${fmtMs(m.medianWallMs)}`;
    });
    const peakC = cat.arms.C_fixed_parallel?.maxOverlapPeak ?? '—';
    lines.push(
      `| **${cat.label}** (\`${cat.id}\`) | ${cat.taskCount} | ${cells.join(' | ')} | ${fmtSpeedup(cat.speedupCvsB)} | ${peakC}x |`,
    );
  }
  lines.push('');

  lines.push('## 4. 配对胜 / 平 / 负与并行加速分析');
  lines.push('');
  lines.push('| 配对比较 | 样本对 | 胜 / 平 / 负 (质量) | 左方更快 / 平 / 右方更快 | 中位加速比 | 并行类题中位加速比 | 中位节省时间 |');
  lines.push('| --- | ---: | :---: | :---: | ---: | ---: | ---: |');
  const pairRows = [
    ['C_fixed_parallel vs B_fixed_serial（纯并发净收益）', summary.paired.C_vs_B],
    ['C_fixed_parallel vs A_direct（并行团队 vs 单模型直做）', summary.paired.C_vs_A],
    ['B_fixed_serial vs A_direct（拆分与交接净开销）', summary.paired.B_vs_A],
    ['D_free_strong vs D_free_small（强规划模型净贡献）', summary.paired.D_strong_vs_D_small],
  ];
  for (const [title, p] of pairRows) {
    if (!p || !p.pairs) {
      lines.push(`| ${title} | 0 | — | — | — | — | — |`);
      continue;
    }
    lines.push(
      `| ${title} | ${p.pairs} | ${p.wins} / ${p.ties} / ${p.losses} | ${p.speed.leftFaster} / ${p.speed.ties} / ${p.speed.rightFaster} | ${fmtSpeedup(p.speed.medianSpeedup)} | ${fmtSpeedup(p.speed.parallelCategoriesMedianSpeedup)} | ${fmtMs(p.speed.medianTimeSavedMs)} |`,
    );
  }
  lines.push('');

  lines.push('## 5. 逐题运行明细');
  lines.push('');
  lines.push('| 题目 | 类别 | 组别 | 状态 | 验收 | 墙钟 | 规划 | 执行 | 峰值并发 | Tokens (In/Out) | 实付 USD | 交接读回 | 冲突/失败 |');
  lines.push('| --- | --- | --- | --- | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  const sortedRows = [...summary.rows].sort(
    (a, b) =>
      CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) ||
      a.taskId.localeCompare(b.taskId) ||
      ARM_ORDER.indexOf(a.arm) - ARM_ORDER.indexOf(b.arm) ||
      (a.rep ?? 1) - (b.rep ?? 1),
  );
  for (const r of sortedRows) {
    lines.push(
      `| \`${r.taskId}\` | \`${r.category}\` | \`${r.arm}\` | ${r.status} | ${r.accepted ? 'PASS' : 'FAIL'} (${r.passed}/${r.total}) | ${fmtMs(r.wallMs)} | ${fmtMs(r.planningMs)} | ${fmtMs(r.executionMs)} | ${r.maxOverlapPeak}x | ${fmtInt(r.inputTokens)} / ${fmtInt(r.outputTokens)} | ${fmtUsd(r.reportedUsd)} | ${r.handoffReads} | ${r.writeConflicts}/${r.failures} |`,
    );
  }
  lines.push('');

  lines.push('## 6. 图表与可视化产物');
  lines.push('');
  lines.push('- 矢量对比看板：`charts/comparison-overview.svg`');
  lines.push('- 高清位图看板（1600×960 Sanctuary 暗色）：`charts/comparison-overview.png`');
  lines.push('- 机器可读汇总：`summary.json`');
  lines.push('');
  return lines.join('\n');
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Render a 1600x960 Sanctuary Dark (#0A0F15, strictly zero purple) SVG overview dashboard.
 */
export function renderOverviewSvg(summary) {
  const W = 1600;
  const H = 960;
  const arms = summary.activeArms.map((id) => summary.arms[id]).filter(Boolean);
  const categories = Object.values(summary.byCategory);

  const badgeBg = summary.isMock ? '#2A1F0A' : '#0A271E';
  const badgeBorder = summary.isMock ? '#D97706' : '#10B981';
  const badgeText = summary.isMock ? '#FBBF24' : '#34D399';
  const badgeLabel = summary.isMock
    ? 'MOCK DRY-RUN · 本地模拟回归（非真实模型跑分）'
    : 'LIVE DEEPSEEK POOL · 真实号池实测数据';

  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
  parts.push(`<defs>
    <style>
      .sans { font-family: "Noto Sans CJK SC", "DejaVu Sans", system-ui, sans-serif; }
      .mono { font-family: "DejaVu Sans Mono", ui-monospace, monospace; }
    </style>
  </defs>`);

  // Background
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#0A0F15"/>`);

  // Header
  parts.push(`<text x="48" y="54" class="sans" font-size="28" font-weight="700" fill="#F1F5F9">Shift v${escapeXml(summary.shiftVersion)} 并行架构端到端评测对比看板</text>`);
  parts.push(`<text x="48" y="82" class="mono" font-size="13" fill="#94A3B8">Tasks: ${summary.taskCount} · Reps: ${summary.reps} · Completed: ${summary.completedAssignments}/${summary.plannedAssignments} · Worker: ${escapeXml(summary.pool?.workerModel ?? 'n/a')} · Routing: ${escapeXml(summary.pool?.routingMode ?? 'n/a')}</text>`);

  // Mode provenance pill (top right)
  parts.push(`<rect x="1080" y="26" width="472" height="44" rx="10" fill="${badgeBg}" stroke="${badgeBorder}" stroke-width="1.5"/>`);
  parts.push(`<circle cx="1104" cy="48" r="6" fill="${badgeText}"/>`);
  parts.push(`<text x="1120" y="53" class="sans" font-size="14" font-weight="700" fill="${badgeText}">${escapeXml(badgeLabel)}</text>`);

  // Top KPI strip (4 KPI cards)
  const kpiY = 104;
  const kpiH = 92;
  const kpiW = 364;
  const kpiGap = 16;
  const armC = summary.arms.C_fixed_parallel;
  const cVsB = summary.paired.C_vs_B;
  const kpis = [
    {
      title: 'C vs B 并行加速比 (中位)',
      value: fmtSpeedup(cVsB?.speed?.parallelCategoriesMedianSpeedup ?? cVsB?.speed?.medianSpeedup ?? armC?.speedupVsSerial),
      sub: `全题中位 ${fmtSpeedup(cVsB?.speed?.medianSpeedup)} · 节省 ${fmtMs(cVsB?.speed?.medianTimeSavedMs)}`,
      accent: '#38BDF8',
    },
    {
      title: 'Shift 并行实测峰值并发',
      value: `${armC?.maxOverlapPeak ?? 0}x`,
      sub: `重叠证明 ${armC?.overlapProvenRuns ?? 0}/${armC?.runs ?? 0} 次 · B 串行峰值 ${summary.arms.B_fixed_serial?.maxOverlapPeak ?? 0}x`,
      accent: '#2DD4BF',
    },
    {
      title: 'C 组验收通过率 (Wilson 95%)',
      value: armC ? `${pct(armC.acceptRate)} (${armC.accepted}/${armC.runs})` : '—',
      sub: armC ? `CI ${fmtCi(armC.acceptRateWilson95)} · 检查点 ${pct(armC.checkPassRate)}` : '—',
      accent: '#34D399',
    },
    {
      title: 'C 组每合格交付成本 / Tokens',
      value: armC?.costPerAcceptedUsd != null ? `$${armC.costPerAcceptedUsd.toFixed(4)}` : '未上报 (null)',
      sub: `总 Tokens ${fmtInt(armC?.totalTokens)} · 429 切换 ${armC?.reliability?.routeFailovers ?? 0} 次`,
      accent: '#F59E0B',
    },
  ];
  kpis.forEach((k, idx) => {
    const x = 48 + idx * (kpiW + kpiGap);
    parts.push(`<rect x="${x}" y="${kpiY}" width="${kpiW}" height="${kpiH}" rx="12" fill="#111822" stroke="#1E2B3A" stroke-width="1"/>`);
    parts.push(`<rect x="${x}" y="${kpiY}" width="4" height="${kpiH}" rx="2" fill="${k.accent}"/>`);
    parts.push(`<text x="${x + 20}" y="${kpiY + 26}" class="sans" font-size="13" fill="#94A3B8">${escapeXml(k.title)}</text>`);
    parts.push(`<text x="${x + 20}" y="${kpiY + 58}" class="mono" font-size="24" font-weight="700" fill="#F1F5F9">${escapeXml(k.value)}</text>`);
    parts.push(`<text x="${x + 20}" y="${kpiY + 80}" class="sans" font-size="11.5" fill="#64748B">${escapeXml(k.sub)}</text>`);
  });

  // Panel 1 (Top-Left): Accept Rate + Wilson 95% CI & Check Pass Rate
  const p1 = { x: 48, y: 216, w: 744, h: 332 };
  parts.push(`<rect x="${p1.x}" y="${p1.y}" width="${p1.w}" height="${p1.h}" rx="12" fill="#111822" stroke="#1E2B3A" stroke-width="1"/>`);
  parts.push(`<text x="${p1.x + 22}" y="${p1.y + 32}" class="sans" font-size="16" font-weight="700" fill="#F1F5F9">各实验组验收通过率与 Wilson 95% 置信区间</text>`);
  parts.push(`<text x="${p1.x + 22}" y="${p1.y + 52}" class="sans" font-size="12" fill="#64748B">条形为完全验收通过率，白色误差线为 Wilson 95% CI，右侧标注检查点通过率</text>`);

  const barLeft1 = p1.x + 205;
  const barMaxW1 = 340;
  const rowStep1 = arms.length ? Math.min(50, Math.floor(245 / arms.length)) : 48;
  arms.forEach((a, i) => {
    const ry = p1.y + 82 + i * rowStep1;
    const rate = a.acceptRate ?? 0;
    const bw = Math.max(2, Math.round(rate * barMaxW1));
    parts.push(`<text x="${p1.x + 22}" y="${ry + 17}" class="sans" font-size="13" fill="#E2E8F0">${escapeXml(a.label)}</text>`);
    parts.push(`<rect x="${barLeft1}" y="${ry + 3}" width="${barMaxW1}" height="20" rx="5" fill="#0B121B" stroke="#1E2B3A" stroke-width="1"/>`);
    parts.push(`<rect x="${barLeft1}" y="${ry + 3}" width="${bw}" height="20" rx="5" fill="${a.color}" fill-opacity="0.88"/>`);
    if (Array.isArray(a.acceptRateWilson95)) {
      const ciLo = barLeft1 + Math.round(a.acceptRateWilson95[0] * barMaxW1);
      const ciHi = barLeft1 + Math.round(a.acceptRateWilson95[1] * barMaxW1);
      parts.push(`<line x1="${ciLo}" y1="${ry + 13}" x2="${ciHi}" y2="${ry + 13}" stroke="#F8FAFC" stroke-width="2"/>`);
      parts.push(`<line x1="${ciLo}" y1="${ry + 8}" x2="${ciLo}" y2="${ry + 18}" stroke="#F8FAFC" stroke-width="2"/>`);
      parts.push(`<line x1="${ciHi}" y1="${ry + 8}" x2="${ciHi}" y2="${ry + 18}" stroke="#F8FAFC" stroke-width="2"/>`);
    }
    parts.push(`<text x="${barLeft1 + barMaxW1 + 14}" y="${ry + 17}" class="mono" font-size="12" fill="#E2E8F0">${a.accepted}/${a.runs} (${pct(a.acceptRate)}) · chk ${pct(a.checkPassRate)}</text>`);
  });

  // Panel 2 (Top-Right): Median Wall-Clock Time (Planning vs Execution) + Peak Overlap
  const p2 = { x: 808, y: 216, w: 744, h: 332 };
  parts.push(`<rect x="${p2.x}" y="${p2.y}" width="${p2.w}" height="${p2.h}" rx="12" fill="#111822" stroke="#1E2B3A" stroke-width="1"/>`);
  parts.push(`<text x="${p2.x + 22}" y="${p2.y + 32}" class="sans" font-size="16" font-weight="700" fill="#F1F5F9">中位墙钟耗时拆解与真实峰值并发</text>`);
  parts.push(`<text x="${p2.x + 22}" y="${p2.y + 52}" class="sans" font-size="12" fill="#64748B">浅色前段为规划耗时 (planningMs)，主色段为执行耗时，右侧标注峰值并发</text>`);

  const maxWall = Math.max(1, ...arms.map((a) => a.medianWallMs ?? 0));
  const barLeft2 = p2.x + 205;
  const barMaxW2 = 345;
  arms.forEach((a, i) => {
    const ry = p2.y + 82 + i * rowStep1;
    const totalMs = a.medianWallMs ?? 0;
    const planMs = Math.min(totalMs, a.medianPlanningMs ?? 0);
    const totalW = Math.max(2, Math.round((totalMs / maxWall) * barMaxW2));
    const planW = planMs > 0 ? Math.max(2, Math.round((planMs / maxWall) * barMaxW2)) : 0;
    parts.push(`<text x="${p2.x + 22}" y="${ry + 17}" class="sans" font-size="13" fill="#E2E8F0">${escapeXml(a.label)}</text>`);
    parts.push(`<rect x="${barLeft2}" y="${ry + 3}" width="${barMaxW2}" height="20" rx="5" fill="#0B121B" stroke="#1E2B3A" stroke-width="1"/>`);
    parts.push(`<rect x="${barLeft2}" y="${ry + 3}" width="${totalW}" height="20" rx="5" fill="${a.color}" fill-opacity="0.88"/>`);
    if (planW > 0) {
      parts.push(`<rect x="${barLeft2}" y="${ry + 3}" width="${planW}" height="20" rx="5" fill="#F8FAFC" fill-opacity="0.35"/>`);
    }
    const peakTag = a.maxOverlapPeak >= 2 ? `peak ${a.maxOverlapPeak}x` : `peak ${a.maxOverlapPeak}x`;
    parts.push(`<text x="${barLeft2 + barMaxW2 + 14}" y="${ry + 17}" class="mono" font-size="12" fill="#E2E8F0">${fmtMs(totalMs)} · ${peakTag}</text>`);
  });

  // Panel 3 (Bottom-Left): Category Latency Comparison (A_direct vs B_serial vs C_parallel)
  const p3 = { x: 48, y: 568, w: 940, h: 326 };
  parts.push(`<rect x="${p3.x}" y="${p3.y}" width="${p3.w}" height="${p3.h}" rx="12" fill="#111822" stroke="#1E2B3A" stroke-width="1"/>`);
  parts.push(`<text x="${p3.x + 22}" y="${p3.y + 32}" class="sans" font-size="16" font-weight="700" fill="#F1F5F9">4 类任务中位墙钟耗时对比（A 直做 · B 串行 · C 并行）</text>`);

  // Legend
  const legendItems = [
    { label: 'A 直做', color: ARM_META.A_direct.color },
    { label: 'B 固定串行', color: ARM_META.B_fixed_serial.color },
    { label: 'C Shift 并行', color: ARM_META.C_fixed_parallel.color },
  ];
  legendItems.forEach((lg, idx) => {
    const lx = p3.x + 620 + idx * 104;
    parts.push(`<rect x="${lx}" y="${p3.y + 19}" width="12" height="12" rx="3" fill="${lg.color}"/>`);
    parts.push(`<text x="${lx + 18}" y="${p3.y + 30}" class="sans" font-size="12" fill="#CBD5E1">${lg.label}</text>`);
  });

  const catMaxWall = Math.max(
    1,
    ...categories.flatMap((c) => [
      c.arms.A_direct?.medianWallMs ?? 0,
      c.arms.B_fixed_serial?.medianWallMs ?? 0,
      c.arms.C_fixed_parallel?.medianWallMs ?? 0,
    ]),
  );
  const chartBottom = p3.y + 266;
  const chartHeight = 180;
  parts.push(`<line x1="${p3.x + 36}" y1="${chartBottom}" x2="${p3.x + p3.w - 28}" y2="${chartBottom}" stroke="#263649" stroke-width="1"/>`);

  const groupSpan = categories.length ? Math.floor((p3.w - 80) / categories.length) : 200;
  categories.forEach((cat, idx) => {
    const gx = p3.x + 56 + idx * groupSpan;
    const trio = [
      { key: 'A_direct', val: cat.arms.A_direct?.medianWallMs ?? 0, color: ARM_META.A_direct.color },
      { key: 'B_fixed_serial', val: cat.arms.B_fixed_serial?.medianWallMs ?? 0, color: ARM_META.B_fixed_serial.color },
      { key: 'C_fixed_parallel', val: cat.arms.C_fixed_parallel?.medianWallMs ?? 0, color: ARM_META.C_fixed_parallel.color },
    ];
    trio.forEach((bar, bi) => {
      const bx = gx + bi * 44;
      const bh = bar.val > 0 ? Math.max(4, Math.round((bar.val / catMaxWall) * chartHeight)) : 2;
      const by = chartBottom - bh;
      parts.push(`<rect x="${bx}" y="${by}" width="34" height="${bh}" rx="4" fill="${bar.color}" fill-opacity="0.9"/>`);
      if (bar.val > 0) {
        parts.push(`<text x="${bx + 17}" y="${by - 6}" text-anchor="middle" class="mono" font-size="10.5" fill="#CBD5E1">${fmtMs(bar.val)}</text>`);
      }
    });
    const center = gx + 61;
    parts.push(`<text x="${center}" y="${chartBottom + 20}" text-anchor="middle" class="sans" font-size="12.5" font-weight="700" fill="#E2E8F0">${escapeXml(cat.label)}</text>`);
    parts.push(`<text x="${center}" y="${chartBottom + 38}" text-anchor="middle" class="mono" font-size="11" fill="#38BDF8">C/B ${fmtSpeedup(cat.speedupCvsB)}</text>`);
  });

  // Panel 4 (Bottom-Right): Paired Head-to-Head Scorecard & Reliability
  const p4 = { x: 1004, y: 568, w: 548, h: 326 };
  parts.push(`<rect x="${p4.x}" y="${p4.y}" width="${p4.w}" height="${p4.h}" rx="12" fill="#111822" stroke="#1E2B3A" stroke-width="1"/>`);
  parts.push(`<text x="${p4.x + 22}" y="${p4.y + 32}" class="sans" font-size="16" font-weight="700" fill="#F1F5F9">配对胜/平/负与成本口径审计</text>`);

  const scorecard = [
    { name: 'C 并行 vs B 串行', pair: summary.paired.C_vs_B, accent: '#38BDF8' },
    { name: 'C 并行 vs A 直做', pair: summary.paired.C_vs_A, accent: '#2DD4BF' },
    { name: 'D2 强规划 vs D1 小规划', pair: summary.paired.D_strong_vs_D_small, accent: '#34D399' },
  ];
  scorecard.forEach((item, idx) => {
    const sy = p4.y + 58 + idx * 66;
    parts.push(`<rect x="${p4.x + 20}" y="${sy}" width="${p4.w - 40}" height="54" rx="8" fill="#0D141D" stroke="#1E2B3A" stroke-width="1"/>`);
    parts.push(`<rect x="${p4.x + 20}" y="${sy}" width="4" height="54" rx="2" fill="${item.accent}"/>`);
    parts.push(`<text x="${p4.x + 36}" y="${sy + 23}" class="sans" font-size="13" font-weight="700" fill="#E2E8F0">${escapeXml(item.name)}</text>`);
    const p = item.pair;
    const detail =
      p && p.pairs > 0
        ? `质量 W/T/L: ${p.wins}/${p.ties}/${p.losses}  ·  中位加速 ${fmtSpeedup(p.speed.medianSpeedup)}  ·  左更快 ${p.speed.leftFaster}/${p.pairs}`
        : '本批次未包含配对样本（已跳过或单组运行）';
    parts.push(`<text x="${p4.x + 36}" y="${sy + 43}" class="mono" font-size="11.5" fill="#94A3B8">${escapeXml(detail)}</text>`);
  });

  // Provenance / Anti-Fabrication note inside Panel 4
  const noteY = p4.y + 266;
  parts.push(`<rect x="${p4.x + 20}" y="${noteY}" width="${p4.w - 40}" height="44" rx="8" fill="#0B121B" stroke="#1E2B3A" stroke-width="1"/>`);
  parts.push(`<text x="${p4.x + 32}" y="${noteY + 19}" class="sans" font-size="11.5" fill="#CBD5E1">费用审计口径：仅采纳服务商显式返回的 reportedUsd，缺报保持 null</text>`);
  parts.push(`<text x="${p4.x + 32}" y="${noteY + 36}" class="mono" font-size="11" fill="#64748B">Protocol ${summary.protocolHash.slice(0, 12)} · Generated ${summary.generatedAt.slice(0, 19)}Z</text>`);

  // Footer
  parts.push(`<text x="48" y="932" class="sans" font-size="12" fill="#64748B">数据来源：${escapeXml(summary.modeLabel)} · Shift Parallel Eval Harness · Sanctuary Dark (#0A0F15)</text>`);
  parts.push(`<text x="1552" y="932" text-anchor="end" class="mono" font-size="12" fill="#64748B">github.com/chen9965/shift</text>`);

  parts.push('</svg>');
  return parts.join('\n') + '\n';
}

const PILLOW_RENDER_SCRIPT = String.raw`
import json
import os
import sys
from PIL import Image, ImageDraw, ImageFont

summary_path, out_png = sys.argv[1], sys.argv[2]
with open(summary_path, 'r', encoding='utf-8') as f:
    summary = json.load(f)

W, H = 1600, 960
img = Image.new('RGB', (W, H), '#0A0F15')
draw = ImageDraw.Draw(img)

CJK_FONTS = [
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc',
    '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
]
MONO_FONTS = [
    '/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
]

def load_font(candidates, size):
    for p in candidates:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                continue
    return ImageFont.load_default()

f_title = load_font(CJK_FONTS, 28)
f_h2 = load_font(CJK_FONTS, 17)
f_body = load_font(CJK_FONTS, 13)
f_small = load_font(CJK_FONTS, 12)
f_badge = load_font(CJK_FONTS, 14)
f_kpi = load_font(MONO_FONTS, 24)
f_kpi_cjk = load_font(CJK_FONTS, 22)
f_mono = load_font(MONO_FONTS, 13)
f_mono_sm = load_font(MONO_FONTS, 11)

def is_ascii(s):
    return all(ord(ch) < 128 for ch in str(s))

def pct(v):
    if v is None:
        return '—'
    return f'{v * 100:.1f}%'

def fmt_ms(v):
    if v is None:
        return '—'
    if v >= 1000:
        return f'{v / 1000:.2f}s'
    return f'{int(round(v))}ms'

def fmt_speedup(v):
    if v is None:
        return '—'
    return f'{v:.2f}x'

def fmt_int(v):
    if v is None:
        return '—'
    return f'{int(round(v)):,}'

def fmt_ci(ci):
    if not ci or len(ci) != 2:
        return '—'
    return f'[{ci[0]*100:.1f}%, {ci[1]*100:.1f}%]'

def draw_card(x, y, w, h, fill='#111822', outline='#1E2B3A', r=12):
    draw.rounded_rectangle([x, y, x + w, y + h], radius=r, fill=fill, outline=outline, width=1)

# Header
is_mock = bool(summary.get('isMock'))
version = summary.get('shiftVersion', '0.1.9')
draw.text((48, 26), f'Shift v{version} 并行架构端到端评测对比看板', font=f_title, fill='#F1F5F9')
pool = summary.get('pool') or {}
subtitle = (
    f"Tasks: {summary.get('taskCount', 0)}  |  Reps: {summary.get('reps', 1)}  |  "
    f"Done: {summary.get('completedAssignments', 0)}/{summary.get('plannedAssignments', 0)}  |  "
    f"Worker: {pool.get('workerModel', 'n/a')}  |  Routing: {pool.get('routingMode', 'n/a')}"
)
draw.text((48, 66), subtitle, font=f_mono, fill='#94A3B8')

# Mode provenance badge (top right)
badge_bg = '#2A1F0A' if is_mock else '#0A271E'
badge_border = '#D97706' if is_mock else '#10B981'
badge_fg = '#FBBF24' if is_mock else '#34D399'
badge_label = 'MOCK DRY-RUN · 本地模拟回归（非真实模型跑分）' if is_mock else 'LIVE DEEPSEEK POOL · 真实号池实测数据'
draw.rounded_rectangle([1060, 24, 1552, 72], radius=10, fill=badge_bg, outline=badge_border, width=2)
draw.ellipse([1080, 42, 1092, 54], fill=badge_fg)
draw.text((1104, 39), badge_label, font=f_badge, fill=badge_fg)

# KPI strip
arms_map = summary.get('arms') or {}
active_arm_ids = summary.get('activeArms') or list(arms_map.keys())
arms = [arms_map[k] for k in active_arm_ids if k in arms_map]
arm_c = arms_map.get('C_fixed_parallel') or {}
arm_b = arms_map.get('B_fixed_serial') or {}
paired = summary.get('paired') or {}
c_vs_b = paired.get('C_vs_B') or {}
c_vs_b_speed = c_vs_b.get('speed') or {}

kpis = [
    (
        'C vs B 并行加速比 (并行类题中位)',
        fmt_speedup(c_vs_b_speed.get('parallelCategoriesMedianSpeedup') or c_vs_b_speed.get('medianSpeedup') or arm_c.get('speedupVsSerial')),
        f"全题中位 {fmt_speedup(c_vs_b_speed.get('medianSpeedup'))} · 节省 {fmt_ms(c_vs_b_speed.get('medianTimeSavedMs'))}",
        '#38BDF8',
    ),
    (
        'Shift 并行实测峰值并发',
        f"{arm_c.get('maxOverlapPeak', 0)}x",
        f"重叠证明 {arm_c.get('overlapProvenRuns', 0)}/{arm_c.get('runs', 0)} · B 串行峰值 {arm_b.get('maxOverlapPeak', 0)}x",
        '#2DD4BF',
    ),
    (
        'C 组验收通过率 (Wilson 95%)',
        f"{pct(arm_c.get('acceptRate'))} ({arm_c.get('accepted', 0)}/{arm_c.get('runs', 0)})",
        f"CI {fmt_ci(arm_c.get('acceptRateWilson95'))} · 检查点 {pct(arm_c.get('checkPassRate'))}",
        '#34D399',
    ),
    (
        'C 组每合格交付成本 / Tokens',
        '$' + f"{arm_c['costPerAcceptedUsd']:.4f}" if arm_c.get('costPerAcceptedUsd') is not None else '未上报 (null)',
        f"总 Tokens {fmt_int(arm_c.get('totalTokens'))} · 429 切换 {(arm_c.get('reliability') or {}).get('routeFailovers', 0)} 次",
        '#F59E0B',
    ),
]

kpi_y, kpi_h, kpi_w, kpi_gap = 100, 96, 364, 16
for idx, (title, val, sub, accent) in enumerate(kpis):
    kx = 48 + idx * (kpi_w + kpi_gap)
    draw_card(kx, kpi_y, kpi_w, kpi_h)
    draw.rounded_rectangle([kx, kpi_y, kx + 5, kpi_y + kpi_h], radius=2, fill=accent)
    draw.text((kx + 20, kpi_y + 12), title, font=f_small, fill='#94A3B8')
    draw.text((kx + 20, kpi_y + 36), val, font=f_kpi if is_ascii(val) else f_kpi_cjk, fill='#F1F5F9')
    draw.text((kx + 20, kpi_y + 72), sub, font=f_small, fill='#64748B')

# Panel 1: Accept Rate + Wilson CI
p1x, p1y, p1w, p1h = 48, 214, 744, 334
draw_card(p1x, p1y, p1w, p1h)
draw.text((p1x + 22, p1y + 16), '各实验组验收通过率与 Wilson 95% 置信区间', font=f_h2, fill='#F1F5F9')
draw.text((p1x + 22, p1y + 42), '条形为完全验收通过率，白色线段为 Wilson 95% CI，右侧标注检查点通过率', font=f_small, fill='#64748B')

bar_left_1 = p1x + 205
bar_max_1 = 330
row_step = min(50, 245 // max(1, len(arms)))
for i, a in enumerate(arms):
    ry = p1y + 78 + i * row_step
    rate = a.get('acceptRate') or 0.0
    bw = max(3, int(round(rate * bar_max_1)))
    color = a.get('color') or '#38BDF8'
    draw.text((p1x + 22, ry + 4), a.get('label', a.get('id', '')), font=f_body, fill='#E2E8F0')
    draw.rounded_rectangle([bar_left_1, ry + 2, bar_left_1 + bar_max_1, ry + 22], radius=5, fill='#0B121B', outline='#1E2B3A')
    draw.rounded_rectangle([bar_left_1, ry + 2, bar_left_1 + bw, ry + 22], radius=5, fill=color)
    ci = a.get('acceptRateWilson95')
    if ci and len(ci) == 2:
        c0 = bar_left_1 + int(round(ci[0] * bar_max_1))
        c1 = bar_left_1 + int(round(ci[1] * bar_max_1))
        draw.line([(c0, ry + 12), (c1, ry + 12)], fill='#F8FAFC', width=2)
        draw.line([(c0, ry + 7), (c0, ry + 17)], fill='#F8FAFC', width=2)
        draw.line([(c1, ry + 7), (c1, ry + 17)], fill='#F8FAFC', width=2)
    lbl = f"{a.get('accepted', 0)}/{a.get('runs', 0)} ({pct(a.get('acceptRate'))})  chk {pct(a.get('checkPassRate'))}"
    draw.text((bar_left_1 + bar_max_1 + 14, ry + 5), lbl, font=f_mono_sm, fill='#E2E8F0')

# Panel 2: Median Wall-Clock Time & Overlap
p2x, p2y, p2w, p2h = 808, 214, 744, 334
draw_card(p2x, p2y, p2w, p2h)
draw.text((p2x + 22, p2y + 16), '中位墙钟耗时拆解与真实峰值并发', font=f_h2, fill='#F1F5F9')
draw.text((p2x + 22, p2y + 42), '亮白前段为规划耗时 (planningMs)，主色段为执行耗时，右侧标注峰值并发', font=f_small, fill='#64748B')

max_wall = max([1] + [a.get('medianWallMs') or 0 for a in arms])
bar_left_2 = p2x + 205
bar_max_2 = 340
for i, a in enumerate(arms):
    ry = p2y + 78 + i * row_step
    total_ms = a.get('medianWallMs') or 0
    plan_ms = min(total_ms, a.get('medianPlanningMs') or 0)
    total_w = max(3, int(round((total_ms / max_wall) * bar_max_2)))
    plan_w = int(round((plan_ms / max_wall) * bar_max_2)) if plan_ms > 0 else 0
    color = a.get('color') or '#38BDF8'
    draw.text((p2x + 22, ry + 4), a.get('label', a.get('id', '')), font=f_body, fill='#E2E8F0')
    draw.rounded_rectangle([bar_left_2, ry + 2, bar_left_2 + bar_max_2, ry + 22], radius=5, fill='#0B121B', outline='#1E2B3A')
    draw.rounded_rectangle([bar_left_2, ry + 2, bar_left_2 + total_w, ry + 22], radius=5, fill=color)
    if plan_w > 2:
        draw.rounded_rectangle([bar_left_2, ry + 2, bar_left_2 + plan_w, ry + 22], radius=5, fill='#CBD5E1')
    lbl = f"{fmt_ms(total_ms)}  |  peak {a.get('maxOverlapPeak', 0)}x"
    draw.text((bar_left_2 + bar_max_2 + 14, ry + 5), lbl, font=f_mono_sm, fill='#E2E8F0')

# Panel 3: Category grouped bar chart (A vs B vs C)
p3x, p3y, p3w, p3h = 48, 566, 940, 328
draw_card(p3x, p3y, p3w, p3h)
draw.text((p3x + 22, p3y + 16), '4 类任务中位墙钟耗时对比（A 直做 · B 串行 · C 并行）', font=f_h2, fill='#F1F5F9')

legend = [('A 直做', '#94A3B8'), ('B 固定串行', '#F59E0B'), ('C Shift 并行', '#38BDF8')]
for idx, (lg_lbl, lg_col) in enumerate(legend):
    lx = p3x + 610 + idx * 108
    draw.rounded_rectangle([lx, p3y + 19, lx + 12, p3y + 31], radius=3, fill=lg_col)
    draw.text((lx + 18, p3y + 17), lg_lbl, font=f_small, fill='#CBD5E1')

cats = list((summary.get('byCategory') or {}).values())
cat_max = max(
    [1]
    + [
        (c.get('arms') or {}).get(k, {}).get('medianWallMs') or 0
        for c in cats
        for k in ('A_direct', 'B_fixed_serial', 'C_fixed_parallel')
    ]
)
chart_bottom = p3y + 266
chart_h = 176
draw.line([(p3x + 36, chart_bottom), (p3x + p3w - 28, chart_bottom)], fill='#263649', width=1)
group_span = (p3w - 84) // max(1, len(cats))
for idx, cat in enumerate(cats):
    gx = p3x + 56 + idx * group_span
    trio = [
        ((cat.get('arms') or {}).get('A_direct', {}).get('medianWallMs') or 0, '#94A3B8'),
        ((cat.get('arms') or {}).get('B_fixed_serial', {}).get('medianWallMs') or 0, '#F59E0B'),
        ((cat.get('arms') or {}).get('C_fixed_parallel', {}).get('medianWallMs') or 0, '#38BDF8'),
    ]
    for bi, (val, col) in enumerate(trio):
        bx = gx + bi * 44
        bh = max(4, int(round((val / cat_max) * chart_h))) if val > 0 else 2
        by = chart_bottom - bh
        draw.rounded_rectangle([bx, by, bx + 34, chart_bottom], radius=4, fill=col)
        if val > 0:
            txt = fmt_ms(val)
            tb = draw.textbbox((0, 0), txt, font=f_mono_sm)
            tw = tb[2] - tb[0]
            draw.text((bx + 17 - tw // 2, by - 16), txt, font=f_mono_sm, fill='#CBD5E1')
    center = gx + 61
    c_lbl = cat.get('label', cat.get('id', ''))
    tb = draw.textbbox((0, 0), c_lbl, font=f_body)
    draw.text((center - (tb[2] - tb[0]) // 2, chart_bottom + 10), c_lbl, font=f_body, fill='#E2E8F0')
    sp_lbl = f"C/B {fmt_speedup(cat.get('speedupCvsB'))}"
    tb2 = draw.textbbox((0, 0), sp_lbl, font=f_mono_sm)
    draw.text((center - (tb2[2] - tb2[0]) // 2, chart_bottom + 30), sp_lbl, font=f_mono_sm, fill='#38BDF8')

# Panel 4: Paired Head-to-Head & Cost Audit
p4x, p4y, p4w, p4h = 1004, 566, 548, 328
draw_card(p4x, p4y, p4w, p4h)
draw.text((p4x + 22, p4y + 16), '配对胜/平/负与成本口径审计', font=f_h2, fill='#F1F5F9')

cards = [
    ('C 并行 vs B 串行（纯并发净收益）', paired.get('C_vs_B'), '#38BDF8'),
    ('C 并行 vs A 直做（并行 vs 单模型）', paired.get('C_vs_A'), '#2DD4BF'),
    ('D2 强规划 vs D1 小规划（强规划贡献）', paired.get('D_strong_vs_D_small'), '#34D399'),
]
for idx, (title, p, accent) in enumerate(cards):
    sy = p4y + 54 + idx * 66
    draw_card(p4x + 20, sy, p4w - 40, 54, fill='#0D141D', outline='#1E2B3A', r=8)
    draw.rounded_rectangle([p4x + 20, sy, p4x + 24, sy + 54], radius=2, fill=accent)
    draw.text((p4x + 36, sy + 8), title, font=f_body, fill='#E2E8F0')
    if p and p.get('pairs', 0) > 0:
        sp = p.get('speed') or {}
        detail = f"W/T/L: {p['wins']}/{p['ties']}/{p['losses']}  ·  加速 {fmt_speedup(sp.get('medianSpeedup'))}  ·  左更快 {sp.get('leftFaster', 0)}/{p['pairs']}"
    else:
        detail = '本批次未包含配对样本（已跳过或单组运行）'
    draw.text((p4x + 36, sy + 29), detail, font=f_small, fill='#94A3B8')

ny = p4y + 262
draw_card(p4x + 20, ny, p4w - 40, 48, fill='#0B121B', outline='#1E2B3A', r=8)
draw.text((p4x + 32, ny + 8), '费用审计口径：仅采纳服务商显式返回的 reportedUsd，缺报保持 null', font=f_small, fill='#CBD5E1')
draw.text((p4x + 32, ny + 28), f"Protocol {(summary.get('protocolHash') or '')[:12]}  |  Generated {(summary.get('generatedAt') or '')[:19]}Z", font=f_mono_sm, fill='#64748B')

# Footer
draw.text((48, 918), f"数据来源：{summary.get('modeLabel', '')}  |  Shift Parallel Eval Harness  |  Sanctuary Dark (#0A0F15)", font=f_small, fill='#64748B')
ft_right = 'github.com/chen9965/shift'
tb_ft = draw.textbbox((0, 0), ft_right, font=f_mono_sm)
draw.text((1552 - (tb_ft[2] - tb_ft[0]), 919), ft_right, font=f_mono_sm, fill='#64748B')

os.makedirs(os.path.dirname(out_png), exist_ok=True)
img.save(out_png, 'PNG', optimize=True)
`;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function hexToRgb(hex) {
  const clean = String(hex || '#38BDF8').replace('#', '');
  const n = Number.parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

async function renderOverviewPngPureNode(summary, outPngPath) {
  const W = 1600;
  const H = 960;
  const stride = W * 3 + 1;
  const raw = Buffer.alloc(stride * H);
  const bg = hexToRgb('#0A0F15');

  for (let y = 0; y < H; y++) {
    const row = y * stride;
    raw[row] = 0; // PNG filter type 0 (None)
    for (let x = 0; x < W; x++) {
      const idx = row + 1 + x * 3;
      raw[idx] = bg[0];
      raw[idx + 1] = bg[1];
      raw[idx + 2] = bg[2];
    }
  }

  const fillRect = (x0, y0, w, h, hex) => {
    const [r, g, b] = hexToRgb(hex);
    const sx = Math.max(0, Math.round(x0));
    const sy = Math.max(0, Math.round(y0));
    const ex = Math.min(W, Math.round(x0 + w));
    const ey = Math.min(H, Math.round(y0 + h));
    for (let y = sy; y < ey; y++) {
      const row = y * stride + 1;
      for (let x = sx; x < ex; x++) {
        const idx = row + x * 3;
        raw[idx] = r;
        raw[idx + 1] = g;
        raw[idx + 2] = b;
      }
    }
  };

  const drawCard = (x, y, w, h, fill = '#101822', border = '#1E2B3A') => {
    fillRect(x, y, w, h, border);
    fillRect(x + 1, y + 1, w - 2, h - 2, fill);
  };

  // Header accent and 4 dashboard cards (Sanctuary Dark)
  fillRect(0, 0, W, 4, '#38BDF8');
  fillRect(48, 28, 320, 26, '#101822');
  fillRect(48, 28, 6, 26, summary.isMock ? '#F59E0B' : '#34D399');

  drawCard(48, 108, 736, 372);
  drawCard(816, 108, 736, 372);
  drawCard(48, 504, 736, 392);
  drawCard(816, 504, 736, 392);

  const activeArms = Array.isArray(summary.activeArms) ? summary.activeArms : [];
  const arms = summary.arms || {};
  const maxWall = Math.max(
    1,
    ...activeArms.map((id) => Number(arms[id]?.medianWallMs || 0)),
  );

  // Panel 1: Pass rate horizontal bars; Panel 2: Wall-clock latency horizontal bars
  for (let i = 0; i < activeArms.length; i++) {
    const id = activeArms[i];
    const arm = arms[id] || {};
    const color = ARM_META[id]?.color || '#38BDF8';
    const y = 172 + i * 56;
    fillRect(72, y, 688, 28, '#0D141D');
    const passW = Math.max(4, Math.round(688 * Math.min(1, Math.max(0, Number(arm.acceptRate ?? 0)))));
    fillRect(72, y, passW, 28, color);

    fillRect(840, y, 688, 28, '#0D141D');
    const wallW = Math.max(4, Math.round(688 * Math.min(1, Math.max(0, Number(arm.medianWallMs ?? 0) / maxWall))));
    fillRect(840, y, wallW, 28, color);
  }

  // Panel 3: Category grid rows; Panel 4: Paired comparison accent strips
  const catIds = Object.keys(summary.byCategory || {});
  for (let r = 0; r < catIds.length; r++) {
    const cy = 568 + r * 74;
    drawCard(72, cy, 688, 58, '#0D141D', '#1E2B3A');
    const cat = summary.byCategory[catIds[r]];
    for (let c = 0; c < activeArms.length; c++) {
      const id = activeArms[c];
      const cell = cat?.arms?.[id];
      const bx = 92 + c * 130;
      const fill = cell?.runs ? (ARM_META[id]?.color || '#38BDF8') : '#1E2B3A';
      const ratio = cell?.runs ? Math.min(1, Math.max(0.15, Number(cell.accepted ?? 0) / cell.runs)) : 0.15;
      fillRect(bx, cy + 16, Math.round(112 * ratio), 26, fill);
    }
  }

  const pairAccents = ['#38BDF8', '#2DD4BF', '#F59E0B', '#34D399'];
  for (let i = 0; i < pairAccents.length; i++) {
    const sy = 568 + i * 68;
    drawCard(840, sy, 688, 54, '#0D141D', '#1E2B3A');
    fillRect(840, sy, 6, 54, pairAccents[i]);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const compressed = deflateSync(raw, { level: 6 });
  const png = Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  await writeFile(outPngPath, png);
}

export async function renderOverviewPng(summary, outPngPath) {
  await mkdir(path.dirname(outPngPath), { recursive: true });
  if (process.env.SHIFT_EVAL_PURE_NODE_PNG === '1') {
    await renderOverviewPngPureNode(summary, outPngPath);
    return;
  }
  const tmpFile = path.join(
    os.tmpdir(),
    `shift-eval-summary-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.json`,
  );
  await writeFile(tmpFile, JSON.stringify(summary), 'utf8');
  try {
    const pyBin = process.platform === 'win32' ? 'python' : 'python3';
    await execFileAsync(pyBin, ['-c', PILLOW_RENDER_SCRIPT, tmpFile, outPngPath], {
      maxBuffer: 4 * 1024 * 1024,
    });
  } catch {
    await renderOverviewPngPureNode(summary, outPngPath);
  } finally {
    await rm(tmpFile, { force: true });
  }
}

/**
 * Build the structured JSON consumed by videos/shift-launch/eval-data.json
 * (aligned with launch-film contract #37 + extended category/paired fields).
 */
export function buildVideoEvalJson(summary, { svgPath = null, pngPath = null } = {}) {
  const armC = summary.arms.C_fixed_parallel ?? null;
  const cVsB = summary.paired.C_vs_B ?? { wins: 0, ties: 0, losses: 0, speed: {} };

  const arms = summary.activeArms.map((id) => {
    const a = summary.arms[id];
    return {
      id: a.id,
      short: a.short,
      label: a.label,
      labelEn: a.labelEn,
      runs: a.runs,
      accepted: a.accepted,
      passRate: a.acceptRate ?? 0,
      checkPassRate: a.checkPassRate ?? 0,
      ci95: a.acceptRateWilson95 ?? [0, 0],
      medianWallMs: a.medianWallMs ?? 0,
      medianPlanningMs: a.medianPlanningMs ?? 0,
      medianExecutionMs: a.medianExecutionMs ?? 0,
      speedupVsB: a.speedupVsSerial ?? null,
      peakConcurrency: a.maxOverlapPeak ?? 0,
      overlapProvenRuns: a.overlapProvenRuns ?? 0,
      costPerAcceptedUsd: a.costPerAcceptedUsd ?? null,
      totalTokens: a.totalTokens ?? 0,
      inputTokens: a.inputTokens ?? null,
      outputTokens: a.outputTokens ?? null,
    };
  });

  const categories = Object.values(summary.byCategory).map((c) => ({
    id: c.id,
    label: c.label,
    labelEn: c.labelEn,
    taskCount: c.taskCount,
    speedupCvsB: c.speedupCvsB,
    arms: Object.fromEntries(
      summary.activeArms.map((armId) => [
        armId,
        {
          runs: c.arms[armId]?.runs ?? 0,
          accepted: c.arms[armId]?.accepted ?? 0,
          passRate: c.arms[armId]?.acceptRate ?? null,
          medianWallMs: c.arms[armId]?.medianWallMs ?? null,
          peakConcurrency: c.arms[armId]?.maxOverlapPeak ?? 0,
        },
      ]),
    ),
  }));

  return {
    schemaVersion: 1,
    mode: summary.mode,
    isMock: summary.isMock,
    modeLabel: summary.modeLabel,
    disclaimer: summary.disclaimer,
    shiftVersion: summary.shiftVersion,
    generatedAt: summary.generatedAt,
    protocolHash: summary.protocolHash,
    source: {
      provider: summary.isMock ? 'Mock Local OpenAI SSE' : summary.pool?.label ?? 'DeepSeek Pool',
      workerModel: summary.pool?.workerModel ?? '',
      plannerSmallModel: summary.pool?.plannerSmallModel ?? null,
      plannerStrongModel: summary.pool?.plannerStrongModel ?? null,
      taskCount: summary.taskCount,
      reps: summary.reps,
      poolAccounts: summary.pool?.accountCount ?? null,
      routingMode: summary.pool?.routingMode ?? null,
    },
    arms,
    highlights: {
      speedupCvsB:
        cVsB.speed?.parallelCategoriesMedianSpeedup ??
        cVsB.speed?.medianSpeedup ??
        armC?.speedupVsSerial ??
        null,
      allTasksSpeedupCvsB: cVsB.speed?.medianSpeedup ?? armC?.speedupVsSerial ?? null,
      peakConcurrencyC: armC?.maxOverlapPeak ?? null,
      passRateC: armC?.acceptRate ?? null,
      costPerAcceptedC: armC?.costPerAcceptedUsd ?? null,
      pairedCvsB: {
        wins: cVsB.wins ?? 0,
        ties: cVsB.ties ?? 0,
        losses: cVsB.losses ?? 0,
      },
    },
    categories,
    paired: summary.paired,
    charts: {
      svg: svgPath,
      png: pngPath,
    },
  };
}

export async function generateReport(folder, options = {}) {
  const dir = path.resolve(folder);
  const summary = await scoreDirectory(dir);
  const chartsDir = path.join(dir, 'charts');
  await mkdir(chartsDir, { recursive: true });

  const reportMdPath = path.join(dir, 'REPORT.md');
  const svgPath = path.join(chartsDir, 'comparison-overview.svg');
  const pngPath = path.join(chartsDir, 'comparison-overview.png');

  const md = renderMarkdownReport(summary);
  const svg = renderOverviewSvg(summary);
  await Promise.all([
    writeFile(reportMdPath, md, 'utf8'),
    writeFile(svgPath, svg, 'utf8'),
    renderOverviewPng(summary, pngPath),
  ]);

  let videoJsonPath = null;
  if (options.exportVideoJson) {
    videoJsonPath = path.resolve(options.exportVideoJson);
    await mkdir(path.dirname(videoJsonPath), { recursive: true });
    const videoData = buildVideoEvalJson(summary, {
      svgPath: path.relative(path.dirname(videoJsonPath), svgPath).split(path.sep).join('/'),
      pngPath: path.relative(path.dirname(videoJsonPath), pngPath).split(path.sep).join('/'),
    });
    await writeFile(videoJsonPath, formatJson(videoData), 'utf8');
  }

  return {
    summary,
    summaryPath: path.join(dir, 'summary.json'),
    reportMdPath,
    svgPath,
    pngPath,
    videoJsonPath,
  };
}

function parseReportCli(argv) {
  let dir = null;
  let exportVideoJson = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--export-video-json') {
      exportVideoJson = argv[++i] ?? null;
    } else if (!arg.startsWith('-') && !dir) {
      dir = arg;
    } else {
      throw new Error(`未知参数: ${arg}`);
    }
  }
  if (!dir) {
    throw new Error('用法: node experiments/parallel-eval/report.mjs <dir> [--export-video-json <path>]');
  }
  return { dir, exportVideoJson };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { dir, exportVideoJson } = parseReportCli(process.argv.slice(2));
  generateReport(dir, { exportVideoJson })
    .then((out) => {
      console.log(
        JSON.stringify(
          {
            mode: out.summary.mode,
            status: out.summary.status,
            summaryPath: out.summaryPath,
            reportMdPath: out.reportMdPath,
            svgPath: out.svgPath,
            pngPath: out.pngPath,
            videoJsonPath: out.videoJsonPath,
          },
          null,
          2,
        ),
      );
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    });
}
