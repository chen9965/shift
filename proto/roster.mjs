// shift proto: roster.mjs — 探索性原型，不是最终产品代码。
// 正式实现参考: docs/02-TECH-SPEC.md 与 docs/16-THE-CAST.md
// 为什么存在这个文件：在写正式实现前，先用可跑的最小脚本验证
//   1) 角色（cast）的名字/性格/数据结构是否足够支撑排班 UX；
//   2) 按历史表现推荐角色的统计口径是否合理；
//   3) "Employee Report" 这种拟人化报表是否值得做进正式版。
// 零依赖：只用 Node 标准库（crypto 做 FNV-1a hash、fs 做 roster.json 持久化）。

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";

// ---------------------------------------------------------------------------
// 1. 角色池：24 个。为什么池子固定？因为同一 worker 序号要"永远同一角色"，
//    池子一旦扩容/换序，历史 roster.json 里的数据会错位 —— 正式版应给角色一个
//    稳定的 id（这里 proto 直接用数组下标 + hash 代替，够用了）。
// ---------------------------------------------------------------------------
const CAST = [
  { emoji: "🔧", name: "Rusty", bio: "老扳手：话少，commit 多" },
  { emoji: "🧪", name: "Ada", bio: "测试狂：没测试覆盖的代码她不认" },
  { emoji: "🔍", name: "Kit", bio: "好奇心过重：总要读点不该读的文件" },
  { emoji: "⚡", name: "Nova", bio: "冲得快：commit 数永远第一" },
  { emoji: "🌱", name: "Sage", bio: "新苗：反馈慢，但从不重复同一个错" },
  { emoji: "🧹", name: "Mop", bio: "洁癖：看到 lint 报警就睡不着" },
  { emoji: "📜", name: "Doc", bio: "文书员：改一行代码配三行注释" },
  { emoji: "🧱", name: "Bolt", bio: "搬砖型选手：需求再烂也能先跑通" },
  { emoji: "🎭", name: "Fable", bio: "话痨：PR 描述比 diff 还长" },
  { emoji: "🛡️", name: "Warden", bio: "保安队长：非必要不 open port" },
  { emoji: "🪄", name: "Hexa", bio: "正则魔人：一行替换别人写一上午" },
  { emoji: "🕰️", name: "Quartz", bio: "守时狂：估时误差从不超过 10%" },
  { emoji: "🧭", name: "Compass", bio: "路痴但不认输：迷路三次仍坚持问路" },
  { emoji: "🧊", name: "Frost", bio: "冷静派：线上事故也先倒杯水再修" },
  { emoji: "🌶️", name: "Pepper", bio: "毒舌 code review：只留 harsh comment" },
  { emoji: "🪢", name: "Knot", bio: "接盘侠：烂尾 repo 到他手里总能续上" },
  { emoji: "🔭", name: "Orbit", bio: "架构迷：三行脚本也要画一张图" },
  { emoji: "🍬", name: "Candy", bio: "糖系编码：变量名起得像童话角色" },
  { emoji: "🦴", name: "Fossil", bio: "古董爱好者：只信十年前的 Stack Overflow" },
  { emoji: "🌊", name: "Tide", bio: "潮汐式产出：一阵高产，一阵装死" },
  { emoji: "🪙", name: "Penny", bio: "成本控：跑一次任务要对比三家模型价目表" },
  { emoji: "🎪", name: "Jester", bio: "整活型：bug 复现脚本都写得很好笑" },
  { emoji: "🧶", name: "Twist", bio: "重构狂：不改逻辑，只改_indentation_" },
  { emoji: "🕯️", name: "Ember", bio: "夜班担当：凌晨三点的 commit 是他的签名" },
];

// ---------------------------------------------------------------------------
// 2. assign(n)：按 worker 序号稳定分配角色。
//    为什么用 hash 而不是 n % 24？因为 worker 序号在真实实现里可能是字符串
//    或者不连续（例如按会话 uuid 分配），hash 让任意输入都有均匀稳定的映射。
//    用 FNV-1a 32bit：比 sha256 快，碰撞概率在 24 个桶上完全可以忽略。
// ---------------------------------------------------------------------------
function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function assign(workerId) {
  // 为什么不直接取模下标：角色池顺序即数据契约，hash 之后取模能容忍
  // 未来池子加入"权重位"或"轮休位"，不破坏当前映射。
  return CAST[fnv1a(String(workerId)) % CAST.length];
}

// ---------------------------------------------------------------------------
// 3. record(workerId, outcome)：累加一次运行结果到 roster.json。
//    roster.json 结构（proto 口径，正式版可能加 session 明细表）：
//    {
//      "<workerId>": {
//        shifts, merged, fired, failed,
//        strengths: { taskKind: { ok, total } },  // 为什么存分子分母：平均成功率
//        costTotalUsd, commits, addedLines,
//        notes: ["..."]                            // 自动生成的人话
//      }
//    }
// ---------------------------------------------------------------------------
function defaultRoster() {
  return {};
}

function loadRoster(dir) {
  const p = join(dir, "roster.json");
  if (!existsSync(p)) return defaultRoster();
  try { return JSON.parse(readFileSync(p, "utf8")); }
  catch { return defaultRoster(); } // 为什么吞掉：proto 阶段数据损坏直接重开比报错友好
}

function saveRoster(dir, roster) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "roster.json"), JSON.stringify(roster, null, 2) + "\n");
}

function makeNote(outcome, rec) {
  const bits = [];
  if (rec.shifts >= 2 && outcome.commits / rec.shifts >= 5) bits.push("偏好小步提交");
  if (outcome.fired) bits.push("越界过一次");
  else if (outcome.addedLines > 500) bits.push("单次改动偏大");
  if (outcome.merged) bits.push("这次稳了");
  else bits.push("这次没成");
  if (outcome.costUsd > 2) bits.push("烧钱");
  else if (outcome.costUsd < 0.3) bits.push("省钱小能手");
  return bits.join("，");
}

function record(workerId, outcome, dir) {
  const roster = loadRoster(dir);
  const rec = roster[workerId] ?? {
    shifts: 0, merged: 0, fired: 0, failed: 0,
    strengths: {}, costTotalUsd: 0, commits: 0, addedLines: 0,
    notes: [],
  };
  rec.shifts += 1;
  if (outcome.merged) rec.merged += 1; else rec.failed += 1;
  if (outcome.fired) rec.fired += 1;
  const s = (rec.strengths[outcome.taskKind] ??= { ok: 0, total: 0 });
  s.total += 1;
  if (outcome.merged) s.ok += 1;
  rec.costTotalUsd += outcome.costUsd;
  rec.commits += outcome.commits;
  rec.addedLines += outcome.addedLines;
  rec.notes.push(makeNote(outcome, rec));
  rec.notes = rec.notes.slice(-3); // 只留最近三条，避免文件无限膨胀
  roster[workerId] = rec;
  saveRoster(dir, roster);
  return rec;
}

// ---------------------------------------------------------------------------
// 4. recommend(taskKind, n)：按该任务类型的成功率排序。
//    为什么有数据时才显示百分比：样本为 0 的角色排进去会误导用户。
//    次级排序：成本更低者靠前（同成功率时）。
// ---------------------------------------------------------------------------
function strengthPct(rec, taskKind) {
  const s = rec?.strengths?.[taskKind];
  if (!s || s.total === 0) return null;
  return Math.round((s.ok / s.total) * 100);
}

function recommend(taskKind, n, dir) {
  const roster = loadRoster(dir);
  const scored = [];
  for (const [workerId, rec] of Object.entries(roster)) {
    const pct = strengthPct(rec, taskKind);
    if (pct === null) continue; // 为什么 continue：零样本角色不该挤占推荐位
    const role = assign(workerId);
    scored.push({
      workerId, role, pct,
      shifts: rec.shifts,
      avgCost: rec.costTotalUsd / rec.shifts,
    });
  }
  scored.sort((a, b) => b.pct - a.pct || a.avgCost - b.avgCost);
  const picks = scored.slice(0, n);
  return picks.map(p =>
    `${p.role.name}（${taskKind} ${p.pct}%，上过 ${p.shifts} 个夜班）`
  ).join("、");
}

// ---------------------------------------------------------------------------
// 5. report(session)：渲染 Employee Report。
//    60 字符宽、细线框、★ 星级、FIRED 标记、底部团队统计 + 本月最佳。
//    星级口径：成功率 ≥80% 5星、≥60% 4星、≥40% 3星、>0 2星、0或无数据 1星。
// ---------------------------------------------------------------------------
const W = 60;
const line = (l, m, r) => l + "─".repeat(W - 2) + r;
const mid = (text) => {
  // 为什么手动算宽度：emoji 在等宽终端占 2 格，直接 padEnd 会歪。
  const vis = [...text].reduce((n, ch) => n + (ch.codePointAt(0) > 0xffff ? 2 : 1), 0);
  return "│ " + text + " ".repeat(Math.max(0, W - 4 - vis)) + " │";
};

function stars(rec) {
  const merged = rec?.merged ?? 0, total = rec?.shifts ?? 0;
  const p = total ? merged / total : 0;
  if (total === 0) return "★☆☆☆☆";
  if (p >= 0.8) return "★★★★★";
  if (p >= 0.6) return "★★★★☆";
  if (p >= 0.4) return "★★★☆☆";
  if (p > 0) return "★★☆☆☆";
  return "★☆☆☆☆";
}

function report(session) {
  const rows = session.map(({ workerId, outcome }) => {
    const role = assign(workerId);
    return {
      role, outcome,
      fired: outcome.fired === true,
      merged: outcome.merged === true,
    };
  });
  const out = [line("┌", "┬", "┐")];
  rows.forEach((r, i) => {
    out.push(mid(`${r.role.emoji} ${r.role.name} — ${r.role.bio}`));
    out.push(mid(`  ${stars({ shifts: 1, merged: r.merged ? 1 : 0 })}  ${r.fired ? "⚠ FIRED" : r.merged ? "✅ merged" : "❌ failed"}`));
    out.push(mid(`  $${r.outcome.costUsd.toFixed(2)} · ${r.outcome.commits} commits · +${r.outcome.addedLines} lines`));
    if (i < rows.length - 1) out.push(line("├", "┼", "┤"));
  });
  out.push(line("└", "┴", "┘"));

  const merged = rows.filter(r => r.merged).length;
  const fired = rows.filter(r => r.fired).length;
  const cost = rows.reduce((s, r) => s + r.outcome.costUsd, 0);
  const commits = rows.reduce((s, r) => s + r.outcome.commits, 0);
  out.push(mid(`团队统计: ${rows.length} 名员工 · ${merged} 个合并 · ${fired} 人被开除`));
  out.push(mid(`总成本 $${cost.toFixed(2)} · 总提交 ${commits}`));

  const best = rows
    .filter(r => r.merged && !r.fired)
    .sort((a, b) => (a.outcome.costUsd / Math.max(1, a.outcome.commits)) - (b.outcome.costUsd / Math.max(1, b.outcome.commits)))[0];
  if (best) out.push(mid(`🏆 本月最佳: ${best.role.emoji} ${best.role.name}（性价比最高）`));
  return out.join("\n");
}

// ---------------------------------------------------------------------------
// 6. 自测：走真实代码路径，roster.json 写进临时目录，结束删除。
// ---------------------------------------------------------------------------
const isMain = process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("roster.mjs");
if (isMain) {
  const demoDir = join(process.cwd(), ".shift-demo-proto");
  if (existsSync(demoDir)) rmSync(demoDir, { recursive: true, force: true });

  console.log("── assign(4) ──");
  for (const id of ["worker-1", "worker-2", "worker-3", "worker-4"]) {
    const r = assign(id);
    console.log(`${id} → ${r.emoji} ${r.name} 「${r.bio}」`);
  }
  console.log("assign 稳定性检查:", assign("worker-1").name === assign("worker-1").name ? "✓ 同一序号同一角色" : "✗");

  console.log("\n── record(3) ──");
  record("worker-1", { taskKind: "测试", merged: true, fired: false, costUsd: 0.42, commits: 7, addedLines: 180 }, demoDir);
  record("worker-2", { taskKind: "测试", merged: true, fired: false, costUsd: 1.10, commits: 12, addedLines: 340 }, demoDir);
  record("worker-1", { taskKind: "测试", merged: false, fired: true, costUsd: 2.30, commits: 3, addedLines: 620 }, demoDir);
  record("worker-3", { taskKind: "重构", merged: true, fired: false, costUsd: 0.25, commits: 5, addedLines: 90 }, demoDir);
  console.log("roster.json 已写入", join(demoDir, "roster.json"));

  console.log("\n── recommend ──");
  console.log(`推荐：${recommend("测试", 2, demoDir)}`);

  console.log("\n── Employee Report ──");
  console.log(report([
    { workerId: "worker-1", outcome: { taskKind: "测试", merged: true, fired: false, costUsd: 0.42, commits: 7, addedLines: 180 } },
    { workerId: "worker-2", outcome: { taskKind: "测试", merged: false, fired: true, costUsd: 1.10, commits: 12, addedLines: 340 } },
    { workerId: "worker-3", outcome: { taskKind: "重构", merged: true, fired: false, costUsd: 0.25, commits: 5, addedLines: 90 } },
  ]));

  rmSync(demoDir, { recursive: true, force: true });
  console.log("\n临时 roster.json 已清理 ✓");
}

export { CAST, assign, record, recommend, report };
