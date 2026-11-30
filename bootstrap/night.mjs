#!/usr/bin/env node
/**
 * 实验采集脚手架 —— 不是产品代码，是让 30 夜连载能走完的最小工具。
 *
 * 用法：
 *   node bootstrap/night.mjs collect 1
 *
 * 假设：
 *   - worktree 在仓库同级目录 w1..wN
 *   - 基线 tag 叫 exp-baseline
 *   - claude 的 json 输出存在 experiments/raw/night<N>-w<i>.json
 *
 * 输出：
 *   experiments/runs/night-NN.json   （格式与将来 shift export --raw 兼容）
 *   stdout 打印一条可直接发推的播报
 */
import { execSync } from 'node:child_process';
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';

const cmd = process.argv[2];
const night = process.argv[3];

if (cmd !== 'collect' || !night || !/^\d+$/.test(night)) {
  console.error('usage: node bootstrap/night.mjs collect <night>');
  console.error('  e.g. node bootstrap/night.mjs collect 1');
  process.exit(1);
}

const BASE = 'exp-baseline';
const sh = (cmd, cwd) => {
  try {
    return execSync(cmd, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};

const isRevert = (subject) => /^(revert|undo)\b|rollback/i.test(subject);

const workers = [];

for (let i = 1; i <= 16; i++) {
  const dir = `../w${i}`;
  if (!existsSync(dir)) break;

  // 时间戳与 subject 一次取出并配对，再按时间排序。
  // 拆成两次调用会因顺序不一致而错配 revert（相同时间戳尤其致命）。
  const raw = sh(`git log --format=%ct%x09%s ${BASE}..HEAD`, dir).split('\n').filter(Boolean);
  const entries = raw
    .map((line) => {
      const k = line.indexOf('\t');
      return { ts: Number(line.slice(0, k)), subject: line.slice(k + 1) };
    })
    .filter((e) => Number.isFinite(e.ts) && e.ts > 0)
    .sort((a, b) => a.ts - b.ts);

  const commits = entries.length;
  const reverts = entries.filter((e) => isRevert(e.subject)).length;

  // 逐小时分桶：从第一次 commit 起算，最多 12 桶。
  const t0 = entries[0]?.ts ?? Math.floor(Date.now() / 1000);
  const buckets = new Map();
  for (const e of entries) {
    const hour = Math.min(12, Math.floor((e.ts - t0) / 3600) + 1);
    const b = buckets.get(hour) ?? { hour, commits: 0, reverts: 0, edits: 0, repeatedEdits: 0 };
    b.commits++;
    if (isRevert(e.subject)) b.reverts++;
    buckets.set(hour, b);
  }

  // 同一文件被改 3 次以上 —— "在反复改同一个东西"的信号
  const files = sh(`git log --name-only --format= ${BASE}..HEAD`, dir)
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  const fileCounts = new Map();
  for (const f of files) fileCounts.set(f, (fileCounts.get(f) ?? 0) + 1);
  const repeated = [...fileCounts.values()].filter((n) => n >= 3).length;
  for (const b of buckets.values()) b.repeatedEdits = repeated;

  // 改动量
  let added = 0;
  let removed = 0;
  let changed = 0;
  for (const line of sh(`git diff --numstat ${BASE}`, dir).split('\n').filter(Boolean)) {
    const [a, r] = line.split('\t');
    if (a !== '-') added += Number(a) || 0;
    if (r !== '-') removed += Number(r) || 0;
    changed++;
  }

  // 成本：claude --output-format json 的 result 里有 total_cost_usd
  let cost = 0;
  const jp = `experiments/raw/night${night}-w${i}.json`;
  if (existsSync(jp)) {
    try {
      const j = JSON.parse(readFileSync(jp, 'utf8'));
      cost = Number(j.total_cost_usd ?? j.result?.total_cost_usd ?? 0);
    } catch {
      /* 拿不到就记 0，播报时显示 cost unavailable */
    }
  }

  workers.push({
    id: `worker-${i}`,
    commits,
    reverts,
    added,
    removed,
    filesChanged: changed,
    costUsd: Number(cost.toFixed(4)),
    costSource: cost > 0 ? 'reported' : 'unavailable',
    hourBuckets: [...buckets.values()].sort((a, b) => a.hour - b.hour),
  });
}

if (workers.length === 0) {
  console.error('no worktrees found (../w1 .. ../wN). Did you run the start steps?');
  process.exit(1);
}

mkdirSync('experiments/runs', { recursive: true });

const totalCost = Number(workers.reduce((s, w) => s + w.costUsd, 0).toFixed(2));
const rec = {
  night: Number(night),
  date: new Date().toISOString().slice(0, 10),
  concurrency: workers.length,
  baseTag: BASE,
  workers,
  totalCost,
};

const out = `experiments/runs/night-${String(night).padStart(2, '0')}.json`;
writeFileSync(out, JSON.stringify(rec, null, 2) + '\n');

const produced = workers.filter((w) => w.commits > 0).length;
const commits = workers.reduce((s, w) => s + w.commits, 0);
const reverts = workers.reduce((s, w) => s + w.reverts, 0);
const costText = totalCost > 0 ? `$${totalCost}` : 'cost unavailable';

console.log(`\n✓ ${out}\n`);
console.log(`Night ${night}/30 · ${workers.length} workers · ${produced} produced · ${commits} commits (${reverts} reverts) · ${costText}\n`);
