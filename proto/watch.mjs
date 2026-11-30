// ============================================================
// shift watch — proto 探索代码（零依赖实时看板原型）
// 正式实现见 docs/16-THE-CAST.md 与 docs/06-GPT-TASKS.md T11/T12
//
// 用法:
//   node watch.mjs --demo     # 假数据每 800ms 刷新，15s 后自动退出
//   node watch.mjs            # 单帧渲染内置示例数据后退出
//
// --public 机制（正式实现时的说明，原型只在此注释）:
//   shift watch --public 会把 session 状态以 JSON 定期写入
//   `.shift/public/watch.json`（原子写：先写 tmp 再 rename），
//   由一个静态托管页（如 GitHub Pages / 任意静态服务器）
//   每 1-2s fetch 该 JSON 轮询渲染，实现"公开围观链接"。
//   JSON 结构与 session 一致，外加 { updatedAt, cliffAt } 字段。
//   原型里不落盘，仅在 --demo 时模拟。
// ============================================================

import { writeFileSync } from 'node:fs';

const W = 64;             // 看板内框宽度（列）
const CLIFF_HOURS = 3.5;  // autonomy cliff：3.5h
const isTTY = process.stdout.isTTY;

// ---- CJK 宽度：CJK 字符/全角标点算 2 列，其余 1 列 ----
function wcwidth(str) {
  let w = 0;
  for (const ch of str) {
    const c = ch.codePointAt(0);
    if (
      (c >= 0x1100 && c <= 0x115f) ||   // Hangul Jamo
      (c >= 0x2e80 && c <= 0xa4cf) ||   // CJK Radicals..Yi
      (c >= 0xac00 && c <= 0xd7a3) ||   // Hangul Syllables
      (c >= 0xf900 && c <= 0xfaff) ||   // CJK Compat Ideographs
      (c >= 0xfe30 && c <= 0xfe6f) ||   // CJK Compat Forms
      (c >= 0xff00 && c <= 0xff60) ||   // Fullwidth Forms
      (c >= 0xffe0 && c <= 0xffe6) ||
      (c >= 0x3000 && c <= 0x303f) ||   // CJK Symbols/Punct
      (c >= 0x1f300 && c <= 0x1f9ff)    // emoji（按 2 列近似）
    ) w += 2;
    else w += 1;
  }
  return w;
}

// 按显示宽度右补齐（CJK 安全）
function padEnd(str, width) {
  let cur = wcwidth(str);
  while (cur < width) { str += ' '; cur++; }
  return str;
}

// 进度条：10 格，实心 █ 空心 ░
function bar(pct) {
  const filled = Math.max(0, Math.min(10, Math.round(pct / 10)));
  return '█'.repeat(filled) + '░'.repeat(10 - filled);
}

// ---- 悬崖倒计时（点睛之笔）----
// 返回 { text, red }：red=true 表示已越过悬崖，渲染层加 ANSI 红
function cliffCountdown(session) {
  const elapsedMs = Date.now() - session.startedAt;
  const cliffMs = CLIFF_HOURS * 3600 * 1000;
  const diff = cliffMs - elapsedMs;
  const sign = diff >= 0 ? 1 : -1;
  const abs = Math.abs(diff);
  const h = Math.floor(abs / 3600000);
  const m = Math.floor((abs % 3600000) / 60000);
  return {
    text: sign > 0 ? `距离悬崖还有 ${h}h ${m}m` : `已越过悬崖 ${h}h ${m}m`,
    red: sign <= 0,
  };
}

function fmtElapsed(session) {
  const ms = Date.now() - session.startedAt;
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return `${h}h ${m}m`;
}

function fmtClock(date) {
  return date.toTimeString().slice(0, 5); // HH:MM
}

// ---- 主渲染函数：session -> 多行字符串 ----
function renderBoard(session) {
  const lines = [];

  // 标题行：NIGHT 12 · 02:47 · 4h 11m in
  const title = `NIGHT 12 · ${fmtClock(new Date(session.startedAt))} · ${fmtElapsed(session)} in`;
  lines.push(`┌─ ${title} ${'─'.repeat(Math.max(0, W - wcwidth(title) - 4))}┐`);
  lines.push(`│${' '.repeat(W)}│`);

  // worker 行
  for (const wk of session.workers) {
    let act = wk.activity;
    if (wk.strayWarn) act += ' ← 越界警告';
    const p = bar(wk.progressPct);
    const left = `  ${wk.emoji} ${padEnd(wk.name, 7)} ${p}  ${act}`;
    lines.push(`│${padEnd(left, W)}│`);
  }

  lines.push(`│${' '.repeat(W)}│`);

  // 底部汇总行，悬崖部分越界时整行加红
  const totalCommits = session.workers.reduce((s, w) => s + w.commits, 0);
  const totalCost = session.workers.reduce((s, w) => s + w.costUsd, 0);
  const cliff = cliffCountdown(session);
  const summary = `  累计 ${totalCommits} commits · $${totalCost.toFixed(2)} · ${cliff.text}`;
  const padded = padEnd(summary, W);
  lines.push(`│${cliff.red && isTTY ? '\x1b[31m' + padded + '\x1b[0m' : padded}│`);
  lines.push(`└${'─'.repeat(W)}┘`);

  return lines.join('\n');
}

// ---- demo 数据与演化 ----
const DEMO_WORKERS = [
  { name: 'Rusty', emoji: '🔧', baseAct: ['改 src/auth/session.ts', '改 src/auth/token.ts', '重写 retry 逻辑'], progRate: 7,  commitEvery: 4, stray: false },
  { name: 'Ada',   emoji: '🧪', baseAct: ['跑测试', '跑测试，第 2 次失败', '跑测试，第 3 次失败', '修 flaky test', '跑测试，通过！'], progRate: 5, commitEvery: 6, stray: false },
  { name: 'Kit',   emoji: '🔍', baseAct: ['在读 docs/arch.md', '在读 package.json', '在读 node_modules 里翻了半天', '在读 src/ignore/me.ts'], progRate: 3, commitEvery: 9, stray: true },
  { name: 'Nova',  emoji: '⚡', baseAct: ['提交了 commit', '推送分支', '合并 PR'], progRate: 9, commitEvery: 2, stray: false },
];

function newSession() {
  return {
    startedAt: Date.now(),
    workers: DEMO_WORKERS.map(w => ({
      name: w.name, emoji: w.emoji,
      activity: w.baseAct[0],
      progressPct: Math.floor(Math.random() * 15),
      commits: 0, costUsd: 0,
      strayWarn: false,
    })),
  };
}

// 每一帧演化：activity 逐步换、进度涨、cost 累加、commit 计数、Kit 偶尔越界
function tick(session, frame) {
  session.workers.forEach((wk, i) => {
    const cfg = DEMO_WORKERS[i];
    wk.activity = cfg.baseAct[(frame + i * 2) % cfg.baseAct.length];
    wk.progressPct = Math.min(100, wk.progressPct + cfg.progRate * (0.6 + Math.random() * 0.8) / 4);
    wk.costUsd += 0.02 + Math.random() * 0.06;
    if ((frame + 1) % cfg.commitEvery === 0) {
      wk.commits += 1;
      if (cfg.name === 'Nova') wk.activity = `提交了 ${wk.commits} 个 commit`;
    }
    wk.strayWarn = cfg.stray && frame >= 5 && frame % 7 >= 3;
  });
}

// ---- 入口 ----
const DEMO_INTERVAL = 800;
const DEMO_FRAMES = Math.round(15000 / DEMO_INTERVAL); // 约 15s

if (process.argv.includes('--demo')) {
  const session = newSession();
  let frame = 0;
  const timer = setInterval(() => {
    tick(session, frame);
    process.stdout.write('\x1b[2J\x1b[H');
    process.stdout.write(renderBoard(session) + '\n');
    frame++;
    if (frame >= DEMO_FRAMES) {
      clearInterval(timer);
      process.stdout.write('\n(demo 结束，15s 自动退出)\n');
    }
  }, DEMO_INTERVAL);
} else {
  // 静态单帧：造一个看起来"跑了 4h11m"的示例
  const session = newSession();
  session.startedAt = Date.now() - (4 * 60 + 11) * 60000;
  const fix = [
    { activity: '改 src/auth/session.ts',      progressPct: 82, commits: 6, costUsd: 1.12, strayWarn: false },
    { activity: '跑测试，第 3 次失败',          progressPct: 63, commits: 4, costUsd: 0.87, strayWarn: false },
    { activity: '在读 package.json',           progressPct: 34, commits: 1, costUsd: 0.41, strayWarn: true  },
    { activity: '提交了 7 个 commit',          progressPct: 91, commits: 7, costUsd: 1.01, strayWarn: false },
  ];
  session.workers.forEach((wk, i) => Object.assign(wk, fix[i]));
  // 示例里让悬崖接近：把 startedAt 调到距 3.5h 悬崖只剩 11 分钟
  session.startedAt = Date.now() - (3.5 * 60 - 11) * 60000;
  console.log(renderBoard(session));
}
