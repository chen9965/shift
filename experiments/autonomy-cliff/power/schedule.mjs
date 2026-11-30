#!/usr/bin/env node
/**
 * Autonomy Cliff — 30 夜排班表（冻结产物，不是随机数）
 *
 * 这是 03-EXPERIMENT-PROTOCOL.md §3.4 那张表的**唯一生成源**。表已硬编码，
 * 因此任何人在任何时间运行本脚本都得到同一张表——预注册要求它不可变。
 *
 *   node experiments/autonomy-cliff/power/schedule.mjs        # 打印表 + 校验约束
 *   node experiments/autonomy-cliff/power/schedule.mjs --json # 给 runner 消费
 *
 * 设计约束（全部在下面 assert 里）：
 *   C1 每夜 8 波，波序是 base=[1,2,3,4,6,8,12,16] 的循环移位 → 档位×波位 近似平衡
 *   C2 每夜 4 个 A regime（flat 预算）+ 4 个 B regime（per-worker 预算）
 *   C3 每一档在整个 30 夜里 A、B 各恰好 15 次  ← 这是"预算摊薄"可分离的前提
 *   C4 每个波位在 30 夜里 A 出现 14–16 次（波位是 nuisance 因子，近似平衡即可）
 */

export const BASE = [1, 2, 3, 4, 6, 8, 12, 16];
export const NIGHTS = 30;
/** M[night-1][pos] = 1 ⇒ A regime(flat budget)，0 ⇒ B regime(per-worker budget) */
const M = [
  [0, 0, 1, 1, 0, 0, 1, 1], // 1
  [1, 0, 1, 1, 0, 0, 1, 0], // 2
  [0, 1, 1, 1, 1, 0, 0, 0], // 3
  [0, 0, 1, 1, 0, 0, 1, 1], // 4
  [1, 1, 0, 0, 0, 1, 1, 0], // 5
  [0, 0, 0, 1, 1, 1, 1, 0], // 6
  [1, 1, 0, 1, 1, 0, 0, 0], // 7
  [1, 1, 1, 0, 0, 0, 1, 0], // 8
  [1, 1, 0, 1, 0, 1, 0, 0], // 9
  [0, 1, 1, 0, 0, 1, 0, 1], // 10
  [1, 0, 1, 0, 0, 0, 1, 1], // 11
  [1, 1, 1, 0, 0, 0, 0, 1], // 12
  [0, 1, 0, 1, 1, 0, 0, 1], // 13
  [0, 0, 1, 1, 1, 0, 0, 1], // 14
  [1, 0, 1, 0, 1, 1, 0, 0], // 15
  [1, 1, 0, 0, 0, 0, 1, 1], // 16
  [0, 0, 0, 0, 1, 1, 1, 1], // 17
  [1, 1, 1, 0, 0, 1, 0, 0], // 18
  [0, 1, 1, 0, 0, 1, 0, 1], // 19
  [1, 1, 0, 0, 0, 1, 1, 0], // 20
  [1, 0, 1, 1, 0, 0, 1, 0], // 21
  [0, 0, 0, 1, 1, 1, 0, 1], // 22
  [1, 0, 0, 0, 1, 1, 0, 1], // 23
  [1, 0, 0, 1, 1, 0, 1, 0], // 24
  [0, 0, 0, 0, 1, 1, 1, 1], // 25
  [0, 1, 1, 0, 0, 1, 0, 1], // 26
  [0, 0, 1, 1, 1, 0, 1, 0], // 27
  [0, 1, 0, 1, 1, 1, 0, 0], // 28
  [0, 1, 0, 1, 1, 1, 0, 0], // 29
  [1, 0, 1, 0, 1, 0, 0, 1], // 30
];

/** 每夜每波的预算上限（USD，【设定】）——A regime 是整波总额，B regime 是每个 worker 的额度。 */
export const WAVE_BUDGET_USD = 1.2;

export function nightPlan(k) {
  const off = (k - 1) % 8;
  const levels = [...BASE.slice(off), ...BASE.slice(0, off)];
  return levels.map((level, pos) => ({
    night: k,
    wave: pos + 1,
    level,
    regime: M[k - 1][pos] === 1 ? 'A' : 'B',
    budgetUsd: M[k - 1][pos] === 1 ? WAVE_BUDGET_USD : WAVE_BUDGET_USD * level,
  }));
}

export function allNights() {
  return Array.from({ length: NIGHTS }, (_, i) => nightPlan(i + 1));
}

export function validate() {
  const errs = [];
  const perLevel = Object.fromEntries(BASE.map((l) => [l, { A: 0, B: 0 }]));
  const perPos = new Array(8).fill(0);
  let total = 0;
  for (const night of allNights()) {
    const a = night.filter((w) => w.regime === 'A').length;
    if (a !== 4) errs.push(`night ${night[0].night}: ${a} 个 A regime（应为 4）`);
    for (const w of night) {
      perLevel[w.level][w.regime]++;
      if (w.regime === 'A') perPos[w.wave - 1]++;
      total += w.budgetUsd;
    }
  }
  for (const l of BASE) {
    if (perLevel[l].A !== 15 || perLevel[l].B !== 15) {
      errs.push(`level ${l}: A=${perLevel[l].A} B=${perLevel[l].B}（应各 15）`);
    }
  }
  for (let p = 0; p < 8; p++) if (perPos[p] < 14 || perPos[p] > 16) errs.push(`波位 ${p + 1}: A=${perPos[p]}（应 14–16）`);
  return { errs, perLevel, perPos, armBBudgetUsd: total };
}

const invokedDirectly =
  typeof process !== 'undefined' && !!process.argv[1] && /(^|[\\/])schedule\.mjs$/.test(process.argv[1]);
if (invokedDirectly) {
  const asJson = process.argv.includes('--json');
  const v = validate();
  if (asJson) {
    console.log(JSON.stringify({ nights: allNights(), validate: v }, null, 2));
  } else {
    console.log('夜次 | 档位顺序                     | regime（按波序） | 当夜 Arm B 预算上限');
    for (const night of allNights()) {
      const sum = night.reduce((s, w) => s + w.budgetUsd, 0);
      const lv = night.map((w) => String(w.level).padStart(2)).join(' ');
      const rg = night.map((w) => w.regime).join(' ');
      console.log(`${String(night[0].night).padStart(2)}   | ${lv} | ${rg}        | $${sum.toFixed(1)}`);
    }
    console.log('');
    console.log('level A/B 分布:', JSON.stringify(v.perLevel));
    console.log('波位 A 分布  :', JSON.stringify(v.perPos));
    console.log(`Arm B 总预算 : $${v.armBBudgetUsd.toFixed(1)}`);
    console.log(v.errs.length ? `❌ 约束失败:\n${v.errs.join('\n')}` : '✅ C1–C4 全部满足');
  }
}
