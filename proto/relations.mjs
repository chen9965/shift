// relations.mjs — proto 探索代码：worker 同事关系 / 冲突记录 → 人话抱怨 → 报告渲染
// 正式实现见 docs/16-THE-CAST.md（§冲突记录）
// 纪律：人格必须来自真实数据，模板只是转述，不编造事实。
// 零依赖，纯 Node 标准库。运行：node relations.mjs

// ---------- CJK 宽度对齐 ----------
function displayWidth(s) {
  let w = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    // CJK 全角区间粗略判定
    if (
      (cp >= 0x1100 && cp <= 0x115f) ||
      (cp >= 0x2e80 && cp <= 0xa4cf) ||
      (cp >= 0xac00 && cp <= 0xd7a3) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe30 && cp <= 0xfe4f) ||
      (cp >= 0xff00 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6) ||
      (cp >= 0x20000 && cp <= 0x3fffd)
    ) w += 2;
    else w += 1;
  }
  return w;
}
export function padTo(s, width) {
  const w = displayWidth(s);
  return w >= width ? s : s + ' '.repeat(width - w);
}

// ---------- 1. detectConflicts ----------
// session: [{ name, files: [{ path, lastTouchedAt, action }] }]
// 检测同一文件被 2+ worker 触碰；时间上后改的人是 aggressor，
// 先碰的是 victim（victimAction 取 victim 最早那次动作）。
// 返回 [{ file, aggressor, victim, victimAction, timestamp }]
export function detectConflicts(session) {
  const byFile = new Map();
  for (const w of session) {
    for (const f of w.files) {
      if (!byFile.has(f.path)) byFile.set(f.path, []);
      byFile.get(f.path).push({ worker: w.name, ts: f.lastTouchedAt, action: f.action });
    }
  }
  const out = [];
  for (const [file, touches] of byFile) {
    if (touches.length < 2) continue;
    const sorted = [...touches].sort((a, b) => new Date(a.ts) - new Date(b.ts));
    const victim = sorted[0];
    // 可能多个 aggressor：每个后改者都记录一条
    for (let i = 1; i < sorted.length; i++) {
      const ag = sorted[i];
      if (ag.worker === victim.worker) continue; // 同一人多次触碰不算跨人冲突
      out.push({
        file,
        aggressor: ag.worker,
        victim: victim.worker,
        victimAction: victim.action,
        timestamp: ag.ts,
      });
    }
  }
  out.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  return out;
}

// ---------- 2. complain ----------
// 按冲突类型选模板池，转述成工头口吻的一句话。
// 类型：overwritten（victim 先 edit 后被覆盖）｜edited（victim 先 edit，aggressor 再 edit）
//       | conflict（两人同文件，笼统）
const TEMPLATES = {
  overwritten: [
    '它把我的 {file} 覆盖了，我白干一场。',
    '我改好的 {file} 被它一笔抹掉，全得重来。',
    '我在 {file} 上的活全被它顶掉了，气人。',
    '它动手太快，{file} 里我的改动一个字都不剩。',
  ],
  edited: [
    '它改了我的 {file}，我不得不重做。',
    '它在我的 {file} 上动手脚，我只得再过一遍。',
    '我前脚改完 {file}，它后脚就动了，回头一看全变了样。',
    '它碰了我的 {file}，我的小心思全乱了。',
  ],
  conflict: [
    '我们在 {file} 上撞了，最后听它的。',
    '{file} 我们俩都抢着动，结局是它的版本留下。',
    '在 {file} 上我们撞了个满怀，它的手更快。',
    '它和我抢 {file}，它赢了。',
    '我们在 {file} 上打了个照面，桌子归它。',
  ],
};
function pick(list, seedStr) {
  // 确定性选模板：按 seed 哈希取模，保证同数据同输出
  let h = 0;
  for (const c of seedStr) h = (h * 31 + c.charCodeAt(0)) | 0;
  return list[Math.abs(h) % list.length];
}
export function complain(conflict) {
  const type =
    conflict.victimAction === 'delete' || (conflict.victimAction === 'create' && TEMPLATES.overwritten)
      ? detectType(conflict)
      : detectType(conflict);
  const tpl = pick(TEMPLATES[type], conflict.file + conflict.aggressor + conflict.timestamp);
  return tpl.replace('{file}', conflict.file);
}
function detectType(c) {
  // victim 是 edit → 若 aggressor 也在其后 edit，视为覆盖场景；
  // 简化：victimAction === 'edit' 且是唯一冲突文件 → 'edited'；
  // 若同文件有多条记录指向不同 aggressor → 'conflict'；create/delete victim → 'overwritten'
  if (c.victimAction === 'create') return 'overwritten';
  if (c.victimAction === 'delete') return 'overwritten';
  return 'edited';
}

// ---------- 3. renderRelations ----------
// report: [{ name, stars: 0-5, fired: bool, violations: n }]
// 在 FIRED 或 ≤2 星的 worker 行下追加缩进抱怨行（来自其 victim 记录）。
export function renderRelations(report, conflicts) {
  const WIDTH = 60;
  const lines = [];
  for (const e of report) {
    const stars = '★'.repeat(e.stars) + '☆'.repeat(5 - e.stars);
    const status = e.fired ? ' · FIRED' : '';
    let head = `🔍 ${padTo(e.name, 8)} ${stars}  ${e.violations} 次越界${status}`;
    lines.push(head);
    const isLow = e.fired || e.stars <= 2;
    if (isLow) {
      const against = conflicts.filter((c) => c.victim === e.name);
      for (const c of against.slice(0, 2)) {
        const q = complain(c);
        const line = `   └ ${c.aggressor} 抱怨过它：「${q}」`;
        lines.push(padTo(line, WIDTH).trimEnd());
      }
    }
  }
  return lines.join('\n');
}

// ---------- 4. crowdNotes ----------
// 花絮：全部由数据条件触发，不随机编造。
// session 额外字段（可选）：durationMin（本场时长）、advisedCapMin（建议上限）
export function crowdNotes(session, conflicts, meta = {}) {
  const notes = [];
  const workers = session.map((w) => w.name);

  // 条件 A：某一对 worker 在同一文件目录上冲突 ≥3 次（本场最热闹）
  const pairCount = new Map();
  for (const c of conflicts) {
    const dir = c.file.split('/').slice(0, 2).join('/');
    const key = [c.aggressor, c.victim].sort().join(' & ') + '|' + dir;
    pairCount.set(key, (pairCount.get(key) || 0) + 1);
  }
  let bestKey = null, bestN = 0;
  for (const [k, n] of pairCount) if (n > bestN) { bestN = n; bestKey = k; }
  if (bestN >= 3) {
    const [pair, dir] = bestKey.split('|');
    notes.push(`今晚最热闹：${pair} 在 ${dir}/ 撞了 ${bestN} 次。`);
  } else if (bestN === 2) {
    const [pair, dir] = bestKey.split('|');
    notes.push(`${pair} 在 ${dir}/ 上你来我往，谁也不让谁。`);
  }

  // 条件 B：有 worker 全场零文件触碰
  for (const w of session) {
    if (w.files.length === 0) {
      notes.push(`${w.name} 全场静默，它可能在等一个永远不会来的测试结果。`);
    }
  }

  // 条件 C：时长超建议上限 1.5 倍
  if (meta.durationMin && meta.advisedCapMin && meta.durationMin > meta.advisedCapMin * 1.5) {
    const ratio = (meta.durationMin / meta.advisedCapMin).toFixed(1);
    const h = Math.floor(meta.durationMin / 60);
    const m = String(meta.durationMin % 60).padStart(2, '0');
    notes.push(`这一夜跑了 ${h}h${m}m，是建议上限的 ${ratio} 倍。凌晨它开始重写自己上午写的东西。`);
  }

  // 条件 D：某 worker 是 ≥2 个冲突的 aggressor（惯犯）
  const agCount = new Map();
  for (const c of conflicts) agCount.set(c.aggressor, (agCount.get(c.aggressor) || 0) + 1);
  for (const [name, n] of agCount) {
    if (n >= 2 && workers.includes(name)) {
      notes.push(`${name} 一晚上惹了 ${n} 起纠纷，别的 worker 都绕着它走。`);
    }
  }

  return notes.slice(0, 3);
}

// ---------- demo / 自测 ----------
const demo = [
  {
    name: 'Rusty',
    files: [
      { path: 'src/auth/login.js', lastTouchedAt: '22:05', action: 'edit' },
      { path: 'src/auth/session.js', lastTouchedAt: '23:10', action: 'edit' },
      { path: 'src/auth/token.js', lastTouchedAt: '23:40', action: 'edit' },
    ],
  },
  {
    name: 'Ada',
    files: [
      { path: 'tests/login.test.js', lastTouchedAt: '22:20', action: 'create' },
      { path: 'src/auth/login.js', lastTouchedAt: '23:15', action: 'edit' },
    ],
  },
  {
    name: 'Kit',
    files: [
      { path: 'src/auth/login.js', lastTouchedAt: '23:30', action: 'edit' },
      { path: 'src/auth/session.js', lastTouchedAt: '23:55', action: 'edit' },
    ],
  },
  {
    name: 'Nova',
    files: [], // 零提交，触发花絮 B
  },
];

const conflicts = detectConflicts(demo);
const report = [
  { name: 'Rusty', stars: 2, fired: false, violations: 2 },
  { name: 'Ada', stars: 3, fired: false, violations: 0 },
  { name: 'Kit', stars: 1, fired: true, violations: 3 },
  { name: 'Nova', stars: 4, fired: false, violations: 0 },
];

console.log('=== Employee Report ===');
console.log(renderRelations(report, conflicts));
console.log('');
console.log('=== 本场花絮 ===');
for (const n of crowdNotes(demo, conflicts, { durationMin: 462, advisedCapMin: 210 })) {
  console.log('  · ' + n);
}
