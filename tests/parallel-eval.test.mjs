import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  loadPoolConfig,
  redactSecrets,
  sanitizePoolForDisk,
} from '../experiments/parallel-eval/pool.mjs';
import {
  freezeStudy,
  runBaseline,
  runStudy,
} from '../experiments/parallel-eval/runner.mjs';
import {
  generateReport,
  median,
  scoreDirectory,
  wilson95,
} from '../experiments/parallel-eval/report.mjs';
import { CATEGORIES, tasks } from '../experiments/parallel-eval/tasks.mjs';

const EXPECTED_CATEGORIES = [
  'direct-small',
  'parallel-investigate',
  'dependent-repair',
  'convergent-delivery',
];
const PARALLEL_CATEGORIES = EXPECTED_CATEGORIES.filter((cat) => cat !== 'direct-small');

function representativeTaskIds(categories) {
  return categories.map((cat) => {
    const found = tasks.find((task) => task.category === cat);
    assert.ok(found, `Missing task for category ${cat}`);
    return found.id;
  });
}

function assertWorkerOverlap(t, rows, reps) {
  for (const category of PARALLEL_CATEGORIES) {
    for (let rep = 1; rep <= reps; rep++) {
      const pair = rows.filter((r) => r.category === category && r.rep === rep);
      const serial = pair.find((r) => r.arm === 'B_fixed_serial');
      const parallel = pair.find((r) => r.arm === 'C_fixed_parallel');
      const label = `${category} rep ${rep}`;
      assert.ok(serial && parallel, `Missing B/C rows for ${label}`);
      t.diagnostic(`${label}: B=${serial.wallMs}ms (peak ${serial.maxOverlapPeak}), C=${parallel.wallMs}ms (peak ${parallel.maxOverlapPeak})`);
      assert.ok(serial.wallMs > 0 && parallel.wallMs > 0, `Missing latency for ${label}`);
      assert.equal(serial.maxOverlapPeak, 1, `B must stay serial on ${label}`);
      assert.equal(serial.overlapProven, false);
      assert.ok(parallel.maxOverlapPeak >= 2, `C must overlap on ${label}`);
      assert.equal(parallel.overlapProven, true);
    }
  }
}

test('Parallel Eval Baseline: all 12 frozen tasks fail on starterFiles and 100% pass on referenceFiles', async () => {
  assert.deepEqual(CATEGORIES, EXPECTED_CATEGORIES);
  assert.equal(tasks.length, 12, 'Expected 12 frozen evaluation tasks');
  for (const cat of EXPECTED_CATEGORIES) {
    const count = tasks.filter((t) => t.category === cat).length;
    assert.equal(count, 3, `Category ${cat} must contain exactly 3 tasks (found ${count})`);
  }

  const baseline = await runBaseline({ quiet: true });
  assert.equal(baseline.ok, true);
  assert.equal(baseline.count, 12);
  assert.ok(baseline.totalChecks >= 72, `Expected >= 72 hidden verification checks across 12 tasks, got ${baseline.totalChecks}`);
  for (const r of baseline.results) {
    assert.equal(r.starter.accepted, false, `${r.id} must fail on starterFiles`);
    assert.equal(r.reference.accepted, true, `${r.id} must pass on referenceFiles`);
    assert.equal(r.reference.passed, r.reference.total, `${r.id} must pass 100% of checks on referenceFiles`);
  }
});

test('Parallel Eval E2E (--mock): freeze -> run -> resume -> score -> report across 4 categories & 5 arms', async (t) => {
  const workDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'shift-peval-e2e-')));
  const studyDir = path.join(workDir, 'study');
  const videoJsonPath = path.join(workDir, 'eval-data.json');

  t.after(async () => {
    await rm(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  // Select 1 representative task from each of the 4 categories.
  const selectedTasks = representativeTaskIds(EXPECTED_CATEGORIES);

  const protocol = await freezeStudy(studyDir, {
    reps: 1,
    arms: ['A', 'B', 'C', 'D_small', 'D_strong'],
    taskIds: selectedTasks,
    mode: 'mock',
    seed: 20261205,
    concurrency: 2,
    timeoutSec: 60,
    quiet: true,
  });

  assert.equal(protocol.mode, 'mock-dry-run');
  assert.equal(protocol.arms.length, 5);
  assert.equal(protocol.assignments.length, 20);
  assert.equal(protocol.pool.routingMode, 'routing-group');

  // Exclusive write (wx) must prevent overwriting an already frozen study.
  await assert.rejects(
    () => freezeStudy(studyDir, { mode: 'mock', taskIds: selectedTasks, quiet: true }),
    /已存在|EEXIST/,
  );

  // Protocol on disk must never contain any raw key value.
  const protocolText = await readFile(path.join(studyDir, 'protocol.json'), 'utf8');
  assert.equal(protocolText.includes('mock-pool-key-1'), false);
  assert.equal(protocolText.includes('mock-pool-key-2'), false);

  // Exercise concurrent assignments here. Measure latency separately with isolated B/C pairs.
  const firstRun = await runStudy(studyDir, {
    mock: true,
    concurrency: 2,
    mockOptions: {
      branchDelayMs: 220,
      writeStepDelayMs: 50,
      directDelayMs: 220,
      planningSmallDelayMs: 90,
      planningStrongDelayMs: 110,
    },
    quiet: true,
  });
  assert.equal(firstRun.completedCount, 20);
  assert.equal(firstRun.skippedCount, 0);

  // Idempotent resume: second run must skip all 20 already-completed receipts.
  const resumeRun = await runStudy(studyDir, { mock: true, concurrency: 2, quiet: true });
  assert.equal(resumeRun.completedCount, 0);
  assert.equal(resumeRun.skippedCount, 20);

  // Score & generate full report + SVG/PNG charts + video eval-data.json.
  const scored = await scoreDirectory(studyDir);
  assert.equal(scored.status, 'complete');
  assert.equal(scored.mode, 'mock-dry-run');
  assert.equal(scored.isMock, true);
  assert.equal(scored.completedAssignments, 20);

  const reportOut = await generateReport(studyDir, { exportVideoJson: videoJsonPath });
  const { summary } = reportOut;

  // All 20 runs must be marked mock-dry-run, pass hidden verification, and never fabricate USD cost.
  for (const row of summary.rows) {
    assert.equal(row.mode, 'mock-dry-run');
    assert.equal(row.accepted, true, `Expected ${row.taskId} [${row.arm}] to pass verification`);
    assert.equal(row.reportedUsd, null, `Expected null reportedUsd when provider omits cost_usd`);
    assert.ok(row.inputTokens > 0 && row.outputTokens > 0, `Expected non-zero token counts for ${row.taskId} [${row.arm}]`);
  }

  for (const armId of protocol.arms) {
    assert.equal(summary.arms[armId].acceptRate, 1);
    assert.equal(summary.arms[armId].costPerAcceptedUsd, null);
    assert.deepEqual(summary.arms[armId].acceptRateWilson95, wilson95(4, 4));
  }

  assertWorkerOverlap(t, summary.rows, 1);

  // Verify Arm D planner separation: D_free_strong plans with mock-deepseek-reasoner, executes with mock-deepseek-chat.
  const dStrongRows = summary.rows.filter((r) => r.arm === 'D_free_strong');
  const dSmallRows = summary.rows.filter((r) => r.arm === 'D_free_small');
  assert.equal(dStrongRows.length, 4);
  assert.equal(dSmallRows.length, 4);
  for (const r of dStrongRows) {
    assert.equal(r.plannerRequestedModel, 'mock-deepseek-reasoner');
    assert.equal(r.workerRequestedModel, 'mock-deepseek-chat');
  }
  for (const r of dSmallRows) {
    assert.equal(r.plannerRequestedModel, 'mock-deepseek-chat');
    assert.equal(r.workerRequestedModel, 'mock-deepseek-chat');
  }

  // Verify generated report artifacts (summary.json, REPORT.md, SVG, 1600x960 PNG, eval-data.json).
  const reportMd = await readFile(reportOut.reportMdPath, 'utf8');
  assert.match(reportMd, /MOCK DRY-RUN/);
  assert.match(reportMd, /C · Shift 并行调度/);
  assert.match(reportMd, /parallel-investigate/);
  assert.match(reportMd, /null \(未上报\)/);

  const svgText = await readFile(reportOut.svgPath, 'utf8');
  assert.ok(svgText.startsWith('<svg'));
  assert.match(svgText, /#0A0F15/);
  assert.match(svgText, /MOCK DRY-RUN/);
  // Enforce Sanctuary Dark zero-purple rule.
  assert.equal(/#(7c3aed|8b5cf6|a855f7|9333ea|6d28d9)/i.test(svgText), false);

  const pngBytes = await readFile(reportOut.pngPath);
  assert.ok(pngBytes.length > 2000, `Expected non-trivial PNG chart, got ${pngBytes.length} bytes`);
  assert.deepEqual([...pngBytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(pngBytes.subarray(12, 16).toString('ascii'), 'IHDR');
  const pngWidth = pngBytes.readUInt32BE(16);
  const pngHeight = pngBytes.readUInt32BE(20);
  assert.equal(`${pngWidth}x${pngHeight}`, '1600x960');

  const videoJson = JSON.parse(await readFile(videoJsonPath, 'utf8'));
  assert.equal(videoJson.schemaVersion, 1);
  assert.equal(videoJson.mode, 'mock-dry-run');
  assert.equal(videoJson.isMock, true);
  assert.equal(videoJson.arms.length, 5);
  assert.equal(videoJson.categories.length, 4);
  assert.ok(videoJson.highlights.peakConcurrencyC >= 2);
  assert.equal(videoJson.highlights.speedupCvsB, summary.paired.C_vs_B.speed.parallelCategoriesMedianSpeedup);
  assert.equal(videoJson.highlights.costPerAcceptedC, null);
});

test('Parallel Eval latency (--mock): fixed parallel beats serial across repeated paired runs', async (t) => {
  const dir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'shift-peval-latency-')));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

  // One host stall can outweigh the single branch saved by parallel execution.
  // Predeclare three pairs per category so a single outlier cannot decide its median.
  const reps = 3;
  const constrained = process.platform === 'win32' || Boolean(process.env.CI);
  await freezeStudy(dir, {
    mode: 'mock',
    arms: ['B', 'C'],
    taskIds: representativeTaskIds(PARALLEL_CATEGORIES),
    reps,
    seed: 20261205,
    concurrency: 1,
    timeoutSec: 60,
    quiet: true,
  });
  const { summary } = await runStudy(dir, {
    mock: true,
    mockOptions: { branchDelayMs: constrained ? 550 : 380, writeStepDelayMs: 50 },
    quiet: true,
  });

  assert.equal(summary.status, 'complete');
  for (const row of summary.rows) {
    const label = `${row.category} rep ${row.rep} ${row.arm}`;
    assert.equal(row.status, 'completed', label);
    assert.equal(row.accepted, true, `Verification failed for ${label}`);
  }
  assertWorkerOverlap(t, summary.rows, reps);
  const { byCategory, speed } = summary.paired.C_vs_B;
  const categorySpeedups = PARALLEL_CATEGORIES.map((cat) => {
    const { pairs, medianSpeedup } = byCategory[cat];
    assert.equal(pairs, reps);
    t.diagnostic(`${cat}: median speedup ${medianSpeedup}x`);
    return medianSpeedup;
  });
  const fasterCount = categorySpeedups.filter((value) => value > 1).length;
  const required = constrained ? 2 : PARALLEL_CATEGORIES.length;
  assert.ok(fasterCount >= required, `Expected C to beat B on at least ${required}/3 categories, got ${fasterCount}/3`);
  const overall = speed.parallelCategoriesMedianSpeedup;
  t.diagnostic(`Median speedup across all pairs: ${overall}x`);
  assert.ok(overall > 1.15, `Expected paired speedup > 1.15x, got ${overall}x`);
  assert.ok(median(categorySpeedups) > 1.15, `Expected median category speedup > 1.15x, got ${categorySpeedups}`);
});

test('Pool config priority, secret redaction, automatic delegate_tasks + 429 routing-group failover, and crash-safety lock', async (t) => {
  const workDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'shift-peval-pool-')));
  t.after(async () => {
    await rm(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  // 1. JSON pool config priority & strict secret sanitization.
  const poolFile = path.join(workDir, 'pool.json');
  const secret1 = 'sk-test-secret-alpha-123456';
  const secret2 = 'sk-test-secret-beta-789012';
  await writeFile(
    poolFile,
    JSON.stringify({
      endpoint: 'https://api.deepseek.com/v1',
      keys: [secret1, secret2, secret1],
      workerModel: 'deepseek-chat',
      concurrency: 3,
      timeoutSec: 180,
    }),
    'utf8',
  );

  const fromFile = await loadPoolConfig({
    poolPath: poolFile,
    env: { SHIFT_DEEPSEEK_KEYS: 'sk-env-ignored-key' },
  });
  assert.equal(fromFile.source, 'file');
  assert.equal(fromFile.accounts.length, 2, 'Duplicate keys must be deduplicated');
  assert.equal(fromFile.workerModel, 'deepseek-chat');
  assert.equal(fromFile.plannerStrongModel, null);
  assert.equal(fromFile.concurrency, 3);

  const sanitized = JSON.stringify(sanitizePoolForDisk(fromFile));
  assert.equal(sanitized.includes(secret1), false);
  assert.equal(sanitized.includes(secret2), false);
  assert.equal(redactSecrets(`Error with ${secret1} and ${secret2}`, fromFile), 'Error with [REDACTED_KEY] and [REDACTED_KEY]');

  // 2. Environment variable fallback (multi-key SHIFT_DEEPSEEK_KEYS + single-key SHIFT_RESEARCH_API_KEY).
  const fromMultiEnv = await loadPoolConfig({
    env: {
      SHIFT_DEEPSEEK_BASE_URL: 'https://api.deepseek.com/v1/',
      SHIFT_DEEPSEEK_KEYS: 'sk-a,\n sk-b ; sk-c',
      SHIFT_EVAL_PLANNER_STRONG_MODEL: 'deepseek-reasoner',
    },
  });
  assert.equal(fromMultiEnv.accounts.length, 3);
  assert.equal(fromMultiEnv.plannerStrongModel, 'deepseek-reasoner');
  assert.equal(fromMultiEnv.baseUrl, 'https://api.deepseek.com/v1');

  const fromSingleEnv = await loadPoolConfig({
    env: {
      SHIFT_RESEARCH_ENDPOINT: 'https://api.deepseek.com/v1',
      SHIFT_PROJECT_RESEARCH_KEY: 'sk-single-only',
    },
  });
  assert.equal(fromSingleEnv.accounts.length, 1);
  assert.equal(sanitizePoolForDisk(fromSingleEnv).routingMode, 'single-connection');

  // 3. Auto-skip D_free_strong when pool lacks plannerStrongModel, AND test automatic:true + 429 routing-group failover.
  const autoStudyDir = path.join(workDir, 'auto-failover');
  const parallelTask = tasks.find((item) => item.category === 'parallel-investigate');
  assert.ok(parallelTask);

  const autoProtocol = await freezeStudy(autoStudyDir, {
    reps: 1,
    arms: ['D_small', 'D_strong'],
    taskIds: [parallelTask.id],
    poolPath: poolFile,
    mode: 'mock',
    dMode: 'auto',
    seed: 99,
    quiet: true,
  });
  assert.deepEqual(autoProtocol.arms, ['D_free_small']);
  assert.equal(autoProtocol.skippedArms.length, 1);
  assert.equal(autoProtocol.skippedArms[0].arm, 'D_free_strong');

  const failoverRun = await runStudy(autoStudyDir, {
    mock: true,
    concurrency: 1,
    mockOptions: {
      branchDelayMs: 220,
      writeStepDelayMs: 40,
      planningSmallDelayMs: 70,
      failFirstKeyWith429: true,
      primaryKeyAuth: 'Bearer mock-pool-key-1',
    },
    quiet: true,
  });
  assert.equal(failoverRun.completedCount, 1);
  const receiptFile = path.join(autoStudyDir, 'runs', `${autoProtocol.assignments[0].blindId}.receipt.json`);
  const receipt = JSON.parse(await readFile(receiptFile, 'utf8'));
  assert.equal(receipt.execution.teamApiMode, 'automatic', 'D_free_small without strong pair must exercise POST /api/teams { automatic: true }');
  assert.equal(receipt.execution.routingMode, 'routing-group');
  assert.equal(receipt.verification.accepted, true);
  assert.ok(receipt.reliability.routeFailovers >= 1, `Expected Shift 429 account-group failover >= 1, got ${receipt.reliability.routeFailovers}`);
  assert.ok(receipt.timing.maxOverlapPeak >= 2, `Expected automatic delegate_tasks parallel overlap >= 2, got ${receipt.timing.maxOverlapPeak}`);

  // 4. Crash-safety anti-double-billing guard: orphan .started.json without .receipt.json blocks re-sending.
  const crashStudyDir = path.join(workDir, 'crash-guard');
  const crashProto = await freezeStudy(crashStudyDir, {
    reps: 1,
    arms: ['A'],
    taskIds: [parallelTask.id],
    mode: 'mock',
    seed: 7,
    quiet: true,
  });
  const orphanStarted = path.join(crashStudyDir, 'runs', `${crashProto.assignments[0].blindId}.started.json`);
  await writeFile(orphanStarted, JSON.stringify({ startedAt: new Date().toISOString() }), 'utf8');
  await assert.rejects(
    () => runStudy(crashStudyDir, { mock: true, quiet: true }),
    /未终结|重复计费/,
  );
});
