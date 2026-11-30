#!/usr/bin/env node
/**
 * Autonomy Cliff — 统计功效模拟（协议 §6 的数字出处）
 *
 * 用途：在开跑前用蒙特卡洛回答三个问题，回答写进 03-EXPERIMENT-PROTOCOL.md：
 *   Q1  n=30 个马拉松夜、每小时分箱，交叉点 h* 的 95% CI 有多宽？覆盖率够不够？
 *   Q2  30 夜 × 8 档，能否把"冲突率超线性"的指数 α 与 α=1 分开？
 *   Q3  n=30 / n=15 的配对检验能测到多大的效应？（解析式，脚本一并打印）
 *
 * 这是**分析计划的预演**，不是结果。它不产生任何实验数据，只产生"我们的仪器精度"。
 *
 *   node experiments/autonomy-cliff/power/power-sim.mjs
 *
 * 零依赖，纯函数式随机数（可复现；seed 固定）。
 */

const REP = { hstar: 2000, alpha: 1200 };
let seed = 20261103;
function rnd() { // mulberry32
  seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function rnorm() {
  let u = 0, v = 0;
  while (u === 0) u = rnd();
  while (v === 0) v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
function rpois(l) {
  if (l <= 0) return 0;
  if (l > 30) return Math.max(0, Math.round(l + Math.sqrt(l) * rnorm()));
  let L = Math.exp(-l), k = 0, p = 1;
  do { k++; p *= rnd(); } while (p > L);
  return k - 1;
}
const sig = (x) => 1 / (1 + Math.exp(-x));
const q = (a, p) => { // 线性插值分位数
  const s = a.slice().sort((x, y) => x - y);
  const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
  return lo === hi ? s[lo] : s[lo] + (s[hi] - s[lo]) * (i - lo);
};

/* ───────────────────── Q1：交叉点 h* 的精度 ─────────────────────
 * 生成模型（每小时一箱，h = 0..7，共 8 箱）：
 *   logit merge(h)  = a + b*h + u0
 *   logit revert(h) = c + d*h + v0
 *   u0、v0 ~ N(0, 0.4)   ← 夜与夜之间的真实异质性（这是不确定性的主来源）
 *   每小时 commits ~ Poisson(6)，merge/revert 计数 ~ Binomial(commits, p)
 * 真值 h* = (a - c) / (d - b)
 * 估计：对每个小时做 pooled logistic（IRLS），再解 (â - ĉ)/(d̂ - b̂)；
 *       CI 用**按夜聚类** bootstrap（30 个夜有放回重抽，重拟合）。
 * 这正是协议 §6 写的方法，模拟它就是为了知道这方法行不行。
 */
function logitIRLS(X, y, w) { // X: n×k，含截距列；返回系数
  const n = X.length, k = X[0].length;
  let beta = new Array(k).fill(0);
  for (let it = 0; it < 60; it++) {
    const g = new Array(k).fill(0);
    const H = Array.from({ length: k }, () => new Array(k).fill(0));
    for (let i = 0; i < n; i++) {
      const xb = X[i].reduce((s, v, j) => s + v * beta[j], 0);
      const p = sig(xb), wi = w[i] * p * (1 - p);
      for (let j = 0; j < k; j++) {
        g[j] += w[i] * (y[i] - p) * X[i][j];
        for (let l = 0; l < k; l++) H[j][l] += wi * X[i][j] * X[i][l];
      }
    }
    // 解 H·delta = g（H 是 2×2 或 3×3，直接高斯消元）
    const delta = solve(H, g);
    let maxd = 0;
    for (let j = 0; j < k; j++) { beta[j] += delta[j]; maxd = Math.max(maxd, Math.abs(delta[j])); }
    if (maxd < 1e-9) break;
  }
  return beta;
}
function solve(A, b) {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    let piv = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[piv][i])) piv = r;
    if (Math.abs(M[piv][i]) < 1e-12) return new Array(n).fill(0);
    [M[i], M[piv]] = [M[piv], M[i]];
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = M[r][i] / M[i][i];
      for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

function fitHstar(runs) {
  // runs: [{hours:[{h,commits,merges,reverts}]}]
  const Xm = [], ym = [], wm = [], Xr = [], yr = [], wr = [];
  for (const r of runs) for (const c of r.hours) {
    if (c.commits === 0) continue;
    Xm.push([1, c.h]); ym.push(c.merges / c.commits); wm.push(c.commits);
    Xr.push([1, c.h]); yr.push(c.reverts / c.commits); wr.push(c.commits);
  }
  if (Xm.length < 4) return null;
  const bm = logitIRLS(Xm, ym, wm);
  const br = logitIRLS(Xr, yr, wr);
  const [a, b] = bm, [c, d] = br;
  const den = d - b;
  if (Math.abs(den) < 1e-6) return null;
  const h = (a - c) / den;
  if (!isFinite(h) || h < -20 || h > 30) return null; // 无交叉 / 数值爆炸
  return h;
}

function simHstar(trueH, reps, runSD = 0.40) {
  const a = 1.40, c = -2.94;
  const b = -0.25;
  const d = b + (a - c) / trueH;        // 由目标 h* 反解 d
  const out = [], covers = [];
  let nulls = 0;
  for (let rep = 0; rep < reps; rep++) {
    const runs = [];
    for (let k = 0; k < 30; k++) {
      const u = runSD * rnorm(), v = runSD * rnorm();
      const hours = [];
      for (let h = 0; h < 8; h++) {
        const commits = Math.max(1, rpois(6));
        const pm = sig(a + b * h + u), pr = sig(c + d * h + v);
        let merges = 0, reverts = 0;
        for (let i = 0; i < commits; i++) {
          if (rnd() < pm) merges++;
          if (rnd() < pr) reverts++;
        }
        hours.push({ h, commits, merges, reverts });
      }
      runs.push({ hours });
    }
    const est = fitHstar(runs);
    if (est === null) { nulls++; continue; }
    out.push(est);
    // 聚类 bootstrap
    const bs = [];
    for (let B = 0; B < 120; B++) {
      const samp = [];
      for (let i = 0; i < 30; i++) samp.push(runs[(rnd() * 30) | 0]);
      const e = fitHstar(samp);
      if (e !== null) bs.push(e);
    }
    if (bs.length > 20) {
      const lo = q(bs, 0.025), hi = q(bs, 0.975);
      covers.push(lo <= trueH && trueH <= hi ? 1 : 0);
    }
  }
  const bsAll = [];
  // 用点估计的分布近似 CI 宽度（每 rep 的 CI 宽度取中位数更慢，这里直接给 2.5–97.5 跨度）
  const lo = q(out, 0.025), hi = q(out, 0.975);
  return {
    trueH, reps, estimated: out.length, nullRate: nulls / reps,
    mean: out.reduce((s, v) => s + v, 0) / out.length,
    bias: out.reduce((s, v) => s + v, 0) / out.length - trueH,
    sd: Math.sqrt(out.reduce((s, v) => s + (v - out.reduce((t, w) => t + w, 0) / out.length) ** 2, 0) / out.length),
    ciWidth: hi - lo, ciLo: lo, ciHi: hi,
    coverage: covers.length ? covers.reduce((s, v) => s + v, 0) / covers.length : NaN,
    coverN: covers.length,
  };
}

/* ───────────────── Q2：冲突率指数 α 的检出力 ─────────────────
 * 生成：第 k 夜、档位 N 的冲突事件数 C ~ Poisson(κ · N^α · e^{ν_k})，ν_k ~ N(0,0.5)
 * 估计：Poisson GLM，log E[C] = β0 + Σ_k γ_k·1[night=k] + α·log N（night 作为固定效应，
 *       等价于条件化在每夜总冲突量上——这是最保守也最容易被审计的做法）
 * 判定：α 的 95% Wald CI 下界 > 1 ⇒ 支持 H3
 */
function poissonIRLS(X, y) {
  const n = X.length, k = X[0].length;
  let beta = new Array(k).fill(0.1);
  for (let it = 0; it < 200; it++) {
    const g = new Array(k).fill(0);
    const H = Array.from({ length: k }, () => new Array(k).fill(0));
    for (let i = 0; i < n; i++) {
      const xb = X[i].reduce((s, v, j) => s + v * beta[j], 0);
      const mu = Math.exp(Math.min(30, xb));
      for (let j = 0; j < k; j++) {
        g[j] += (y[i] - mu) * X[i][j];
        for (let l = 0; l < k; l++) H[j][l] += mu * X[i][j] * X[i][l];
      }
    }
    const delta = solve(H, g);
    let maxd = 0;
    for (let j = 0; j < k; j++) { beta[j] += delta[j]; maxd = Math.max(maxd, Math.abs(delta[j])); }
    if (maxd < 1e-9) break;
  }
  // 方差 = (X'WX)^-1 对角线
  const k2 = beta.length;
  const H = Array.from({ length: k2 }, () => new Array(k2).fill(0));
  for (let i = 0; i < n; i++) {
    const xb = X[i].reduce((s, v, j) => s + v * beta[j], 0);
    const mu = Math.exp(Math.min(30, xb));
    for (let j = 0; j < k2; j++) for (let l = 0; l < k2; l++) H[j][l] += mu * X[i][j] * X[i][l];
  }
  const se = [];
  for (let j = 0; j < k2; j++) {
    const e = new Array(k2).fill(0); e[j] = 1;
    const col = solve(H, e);
    se.push(Math.sqrt(Math.max(0, col[j])));
  }
  return { beta, se };
}

function simAlpha(trueAlpha, reps, kappa = 0.30) {
  const LEVELS = [1, 2, 3, 4, 6, 8, 12, 16];
  const hits = [], ests = [];
  // 31 列：截距 + 29 个夜虚拟（夜 0 作参照，避免与截距共线）+ log N
  const NCOL = 31, ALPHA_COL = 30;
  for (let rep = 0; rep < reps; rep++) {
    const X = [], y = [];
    const nu = Array.from({ length: 30 }, () => 0.50 * rnorm());
    // 与真协议一致：每夜 8 波，每档每夜一次
    for (let k = 0; k < 30; k++) {
      for (const N of LEVELS) {
        const row = new Array(NCOL).fill(0);
        row[0] = 1;
        if (k > 0) row[k] = 1;          // 夜 1..29 的虚拟变量
        row[ALPHA_COL] = Math.log(N);
        X.push(row);
        y.push(rpois(kappa * Math.pow(N, trueAlpha) * Math.exp(nu[k])));
      }
    }
    const { beta, se } = poissonIRLS(X, y);
    const a = beta[ALPHA_COL], s = se[ALPHA_COL];
    ests.push(a);
    hits.push(a - 1.96 * s > 1 ? 1 : 0);
  }
  const mean = ests.reduce((s, v) => s + v, 0) / ests.length;
  return {
    trueAlpha, reps,
    meanEst: mean,
    bias: mean - trueAlpha,
    sd: Math.sqrt(ests.reduce((s, v) => s + (v - mean) ** 2, 0) / ests.length),
    power: hits.reduce((s, v) => s + v, 0) / hits.length,
  };
}

/* ───────────────── Q3：解析 MDES ───────────────── */
function mdes(n, alpha = 0.05, power = 0.8) {
  const z = (p) => { // 正态分位数（Acklam 近似，够用）
    const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02,
      1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
    const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02,
      6.680131188771972e+01, -1.328068155288572e+01];
    const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00,
      -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
    const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
    const pl = 0.02425;
    if (p < pl) { const qq = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * qq + c[1]) * qq + c[2]) * qq + c[3]) * qq + c[4]) * qq + c[5]) / ((((d[0] * qq + d[1]) * qq + d[2]) * qq + d[3]) * qq + 1); }
    if (p > 1 - pl) { const qq = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * qq + c[1]) * qq + c[2]) * qq + c[3]) * qq + c[4]) * qq + c[5]) / ((((d[0] * qq + d[1]) * qq + d[2]) * qq + d[3]) * qq + 1); }
    const qq = p - 0.5, r = qq * qq;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * qq /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  };
  return (z(1 - alpha / 2) + z(power)) / Math.sqrt(n); // Cohen's d_z（配对）
}

/* ───────────────────── 输出 ───────────────────── */
const line = (s) => console.log(s);
line('# Autonomy Cliff — 功效模拟（协议 §6 引用本文件输出）');
line(`# node ${process.version}  seed=${20261103}`);
line('');
line('## Q1 交叉点 h* 的估计精度（30 个马拉松夜 × 8 个 hourly bin，按夜聚类 bootstrap）');
line('期望 h*  点估计均值  bias    SD    覆盖区间(2.5–97.5%)  宽度   覆盖率  拟合失败率');
for (const h of [2.5, 3.5, 5.0]) {
  const r = simHstar(h, REP.hstar);
  line(`${r.trueH.toFixed(1)}      ${r.mean.toFixed(2)}      ${r.bias.toFixed(2)}   ${r.sd.toFixed(2)}  [${r.ciLo.toFixed(2)}, ${r.ciHi.toFixed(2)}]        ${r.ciWidth.toFixed(2)}   ${isNaN(r.coverage) ? 'n/a' : r.coverage.toFixed(2)}    ${(r.nullRate * 100).toFixed(0)}%`);
}
line('');
line('## Q1b 敏感性：夜间/夜内异质性放大（真实世界更可能比模拟更脏）');
line('runSD  期望 h*  点估计均值  bias    SD    覆盖区间(2.5–97.5%)  宽度   覆盖率  拟合失败率');
for (const sd of [0.80, 1.50, 2.50]) {
  for (const h of [2.5, 3.5]) {
    const r = simHstar(h, Math.round(REP.hstar / 4), sd);
    line(`${sd.toFixed(2)}   ${r.trueH.toFixed(1)}      ${r.mean.toFixed(2)}      ${r.bias.toFixed(2)}   ${r.sd.toFixed(2)}  [${r.ciLo.toFixed(2)}, ${r.ciHi.toFixed(2)}]        ${r.ciWidth.toFixed(2)}   ${isNaN(r.coverage) ? 'n/a' : r.coverage.toFixed(2)}    ${(r.nullRate * 100).toFixed(0)}%`);
  }
}
line('');
line('## Q2 冲突指数 α 的检出力（30 夜 × 8 档，Poisson GLM + 夜固定效应，Wald CI 下界 > 1）');
line('真 α    点估计均值  bias    SD     power(α>1 判定成立)');
for (const a of [1.0, 1.2, 1.5, 2.0]) {
  const r = simAlpha(a, REP.alpha);
  line(`${r.trueAlpha.toFixed(1)}     ${r.meanEst.toFixed(3)}    ${r.bias >= 0 ? '+' : ''}${r.bias.toFixed(3)}  ${r.sd.toFixed(3)}   ${(r.power * 100).toFixed(1)}%`);
}
line('');
line('## Q3 配对检验的最小可测效应（双侧 95% 置信区间 / 80% 效力，Cohen d_z）');
for (const n of [15, 30, 60]) line(`n=${n}  d_z = ${mdes(n).toFixed(3)}`);
line('');
line('# 注：以上全部是**计划的分析方法在合成数据上的行为**，不是实验结果。');
