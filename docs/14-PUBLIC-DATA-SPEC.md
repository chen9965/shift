# 运行记录公开规范

> 这份文档决定增长飞轮能不能转起来。
> 飞轮只需要一个条件：**用户愿意公开自己的失败数据。**
> 所以这份规范的全部目的，是让「愿意分享但怕出事」的人能够安全地分享。

---

## 1. 为什么要有这份规范

### 1.1 飞轮逻辑

```
shift 工具  →  用户跑出数据  →  公开数据  →  传播  →  更多用户  →  更多数据
```

这个飞轮不是靠功能驱动的，是靠**数据**驱动的。而数据只能来自用户自愿分享。

### 1.2 一条绝对原则

**shift 本身不联网，不上传任何东西。**

没有遥测、没有 analytics、没有 crash report、没有"匿名使用统计"。
用户想分享，必须**手动执行一条命令**，并且**肉眼确认**导出的内容。

这条原则不是道德姿态，是产品设计：在一个所有人都在偷偷收集遥测的年代，**"我什么都没收集"本身就是一个卖点**。它应该写在 README 的 "What shift is not" 一节里。

---

## 2. 一条运行记录包含什么

### 2.1 顶层结构

```jsonc
{
  "$schema": "https://shift.dev/schemas/run-v1.json",
  "schemaVersion": 1,

  // ── 元信息 ──
  "shiftVersion": "0.1.0",
  "runId": "2026-11-03-1422",          // 时间戳式 ID，不含仓库名
  "exportedAt": "2026-11-04T08:12:00Z",

  // ── 环境（自愿填写）──
  "environment": {
    "os": "darwin",                     // darwin | linux | win32
    "arch": "arm64",
    "nodeVersion": "20.11.0",
    "harness": "claude",                // claude | codex | aider | gemini | custom
    "harnessVersion": "2.1.4"           // 若可获取
  },

  // ── 配置 ──
  "config": {
    "concurrency": 4,
    "budgetUsd": 12,
    "limitMinutes": 480,
    "autonomyCeilingHours": 3.5,
    "lockedFileCount": 4,
    "roots": ["src", "test"]            // 只保留目录名，不保留完整路径
  },

  // ── 任务摘要（不是任务原文）──
  "task": {
    "lengthBuckets": "medium",          // short | medium | long，按字数分桶
    "kind": "test-coverage",            // 用户从预设分类里选，或 "other"
    "splitOutcome": "ok"                // ok | indivisible | forced
  },

  // ── 仓库画像（不是仓库身份）──
  "repo": {
    "language": "typescript",
    "assignableFiles": 214,
    "totalLoc": 48210,
    "hasTests": true,
    "isMonorepo": false
  },

  // ── 结果 ──
  "outcome": {
    "workersTotal": 4,
    "workersMerged": 3,
    "workersFired": 1,
    "workersFailed": 0,
    "wallClockMinutes": 462,
    "costUsd": 6.17,
    "costSource": "reported"            // reported | estimated | unavailable
  },

  // ── 逐 worker ──
  "workers": [ /* 见 2.2 */ ],

  // ── 逐小时 ──
  "hourBuckets": [ /* 见 2.3 */ ]
}
```

### 2.2 worker 级字段

```jsonc
{
  "id": "worker-1",                     // 只保留序号
  "status": "done",                     // done | stray | failed | killed
  "assignedFiles": 28,                  // 数量，不是文件名
  "filesChanged": 12,
  "strayFiles": 0,                      // 数量，不是文件名
  "commits": 14,
  "addedLines": 842,
  "removedLines": 119,
  "costUsd": 1.84,
  "durationMinutes": 462,
  "exitCode": 0,
  "notesFileWritten": true              // agent 有没有写工作日志（质量信号）
}
```

### 2.3 hourBucket 级字段

这是 Autonomy Cliff 的核心数据，**必须逐小时**：

```jsonc
{
  "hour": 1,
  "commits": 5,
  "reverts": 0,
  "edits": 23,
  "repeatedEdits": 1,                   // 同一文件在同一小时内被改多次
  "costUsd": 0.81,
  "cumulativeMergeRate": null           // 只有 merge 后才能算，导出时若未 merge 为 null
}
```

---

## 3. 字段敏感度分级与脱敏规则

### 3.1 三级分类

| 级别 | 含义 | 默认导出 |
|---|---|---|
| 🟢 **安全** | 纯数字或枚举，无法反推业务 | ✅ 是 |
| 🟡 **需脱敏** | 可能泄漏内部信息，但可结构化替换 | ✅ 脱敏后导出 |
| 🔴 **绝不导出** | 代码、diff、凭据、路径全文 | ❌ 永不 |

### 3.2 逐字段规则（可被代码实现）

| 字段 | 级别 | 规则 |
|---|---|---|
| 并发数、小时数、耗时、成本 | 🟢 | 原样 |
| commit 数、revert 数、增删行数 | 🟢 | 原样 |
| worker 状态、退出码 | 🟢 | 原样 |
| 仓库语言、文件数、LOC | 🟢 | 原样（量大后不可反推） |
| **任务原文** | 🔴 | **永不导出**。只导出 `lengthBuckets` 与 `kind` |
| **文件路径（完整）** | 🟡 | 替换为 `depth:ext` 模式，如 `src/**/auth.ts` → `{depth:3, ext:".ts"}`。**目录名一律丢弃** |
| **commit message** | 🟡 | 只保留类型前缀（`feat` / `fix` / `test` / `refactor` / `chore` / `other`），正文丢弃 |
| **commit hash** | 🟡 | 丢弃或不可逆哈希（默认丢弃） |
| **错误信息** | 🟡 | 只保留错误**类别**（`timeout` / `rate-limit` / `auth` / `tool-error` / `unknown`），文本丢弃 |
| **仓库名 / remote URL** | 🔴 | 永不导出，即使是哈希也不默认带 |
| **代码内容 / diff** | 🔴 | 永不导出 |
| `.env` / token / 凭据 | 🔴 | 永不触碰（shift 不读它们） |
| harness 版本 | 🟡 | 原样（用于分析版本相关性），用户可选关闭 |

### 3.3 脱敏前后对照

```
导出前：
  worker-2 changed src/billing/invoice/stripe-sync.ts
  commit: "fix: stripe webhook signature for acme-corp enterprise tier"

导出后：
  worker-2 changed {depth:4, ext:".ts"}
  commit: "fix"
```

**注意**：连 `depth` 都可能泄漏（4 层深度说明是大项目）。所以 `depth` 也是可选的。

---

## 4. 导出命令

### 4.1 行为规格

```bash
shift export --share
```

步骤：

1. **生成** `.shift/exports/<runId>.share.json`（脱敏后）
2. **打印脱敏预览**（默认显示前 40 行 + 统计）
3. **打印一份「我检查了什么」清单**（见 4.3）
4. **要求输入 `yes` 确认**
5. 确认后才写出最终文件

### 4.2 两个开关

| 开关 | 作用 |
|---|---|
| `--redact-preview` | 只打印预览，不写文件。用于"我想先看看会导出什么" |
| `--minimal` | 只导出 🟢 字段，跳过所有 🟡。数据价值降低但零风险 |

### 4.3 二次确认时打印的清单

```
About to export. Check each line:

  [x] No source code in this file
  [x] No file paths in this file
  [x] No commit messages in this file
  [x] No repository name or remote URL
  [x] No task text
  [?] harnessVersion: "2.1.4"  —  keep? (y/n, default y)

  Total: 1 run, 4 workers, 462 minutes, $6.17

Type 'yes' to write .shift/exports/2026-11-03-1422.share.json:
```

**关键设计**：清单里有一项是 `[?]`，会现场问。目的是**让用户意识到自己在做选择**，而不是点一下就走。

---

## 5. 发布格式

### 5.1 单条记录

一个 JSON 文件 + 一份自动生成的 README：

```markdown
# Run 2026-11-03-1422

4 workers · 7h 42m · $6.17 · 3 merged, 1 fired
TypeScript · 214 files · 48k LOC

Cliff position: hour 3.5 (crossed)
```

### 5.2 数据集结构

```
shift-runs-<handle>/
├── README.md
├── LICENSE
├── manifest.json          # 索引：所有 run 的元信息
└── runs/
    ├── 2026-11-01-2200.share.json
    ├── 2026-11-02-2230.share.json
    └── ...
```

### 5.3 许可证建议

**CC0 1.0（公共领域）**

理由：

- 数据要能被自由聚合才有价值，任何限制都会阻碍复用
- CC-BY 需要署名，聚合 100 个人的数据时署名会变成负担，反而降低被引用的机会
- 用户已经决定公开了，多余的许可限制只是摩擦

如果用户想保留署名，用 **CC-BY-4.0**，但要在 manifest 里列出所有贡献者。

### 5.4 命名规范

`<YYYY-MM-DD>-<HHMM>.share.json` —— 可排序、无歧义、不含仓库信息。

---

## 6. 复现性等级

| 等级 | 包含什么 | 别人能做什么 |
|---|---|---|
| **Level 0** | 只有脱敏后的 JSON | 能看统计规律，不能复现 |
| **Level 1** | + 仓库画像（语言、文件数、LOC 分布） | 能判断"我的项目像不像这个" |
| **Level 2** | + 任务分类与实际并发配置 | 能设计自己的对照实验 |
| **Level 3** | + 完整未脱敏记录（用户自己保管，不公开） | 能让别人联系你请求复现 |

**默认导出到 Level 1。** 公开数据集一般不追求 Level 3 —— 那需要公开代码，门槛太高。

### 6.1 「可复现」的诚实定义

一条记录**不能**复现具体的代码改动。它只能复现**统计规律**。

必须明确写：*"这不是可复现的 bug report，是可比较的运行画像。"*

这句话要放在文档和导出文件里，防止有人误解。

---

## 7. 聚合

### 7.1 质量校验（收到社区数据时）

| 检查 | 规则 |
|---|---|
| schema 版本 | 必须是已知版本 |
| 内部一致性 | `workersMerged + fired + failed ≤ workersTotal` |
| 时间合理性 | `wallClockMinutes` ≤ `limitMinutes` × 1.5 |
| 成本合理性 | 与 `hourBuckets` 累计差 < 5% |
| 重复检测 | 相同 `runId` + 相同 config 视为重复 |
| 异常值 | 单小时 commits > 500 标记可疑 |

**可疑记录不删除，但打标记并在聚合时排除。** 保留是为了让规则可审计。

### 7.2 聚合产出

- `n` 条记录 → 按并发档位分组 → 每档给中位数与 IQR
- **不做显著性检验**（社区数据不是随机抽样，做检验是伪科学）
- 明确标注"这是观察性数据，不是实验"

---

## 8. 隐私边界

### 8.1 什么情况下不建议导出

- 公司代码（即使脱敏，运行画像也可能暴露内部工程状况）
- 客户项目（NDA）
- 未公开的产品（文件数 + LOC + 语言组合可能识别项目）

### 8.2 导出前自检（8 条）

- [ ] 这个 repo 我能公开谈论吗
- [ ] 文件数 + LOC + 语言组合会不会识别出我的项目
- [ ] 成本数字会不会暴露我的团队规模
- [ ] 运行时间会不会暴露我的工作习惯
- [ ] 我有没有在任务分类里手滑写了业务信息
- [ ] `--redact-preview` 的输出我逐行看过吗
- [ ] 我确认 shift 不上传任何东西（这是它不联网的意义）
- [ ] 我读过这份文档第 3 节

### 8.3 误发后

1. 立刻删除（GitHub 会保留在 reflog 和缓存里，需要联系支持）
2. 如果 repo 是公开的，假设它已经被索引
3. 在上游数据集的 manifest 里请求移除
4. **无法撤回已克隆的副本** —— 这是为什么第 8.2 节的检查要在导出前做

---

## 9. 激励

### 9.1 用户为什么愿意公开（5 个真实动机）

1. **想知道"别人是不是也这样"** —— 这是最强的动机。失败数据比成功数据更能引起共鸣
2. **想被引用** —— 研究者、博主、其他工具作者会引用公开数据集
3. **想证明自己的判断** —— "我说 agent 通宵会变傻，我有 30 条记录"
4. **想帮下一个倒霉的人** —— 开源社区的老动机
5. **想被看见** —— 数据集带 handle，是一种技术声誉

### 9.2 要不要做排行榜

**不做。**

理由：

- 排行榜会激励用户优化数字而不是诚实记录
- 一旦有人刷榜，整个数据集的可信度就被污染
- 排行榜是"竞争"，而这个项目的基调是"一起搞清楚"

**替代方案**：一个「数据集画廊」，按用途分类（测试覆盖率 / 重构 / 迁移 / 修 bug），不排名。

### 9.3 给署名，不给徽章

数据集 repo 的 README 里列出所有贡献者 handle。这是唯一的形式。

徽章会变成收集游戏，署名是真实的信用。

---

*本规范属于对外文字的基础条款。与 `docs/_CORE-BRIEF.md` 冲突之处，以 CORE BRIEF 为准。*
