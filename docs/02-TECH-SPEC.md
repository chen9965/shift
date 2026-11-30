# shift · 技术规格 v1

> 上游唯一事实来源：`docs/_CORE-BRIEF.md`。本文与 brief 冲突时以 brief 为准。
>
> 本文的目标读者是**实现者（人或 AI）**：读完可以直接写代码，不需要再做设计决策。
> 所有伪代码都是 `TypeScript`（ESM、`node:` 协议导入、严格模式），可以直接翻译。
> 所有标注 `[需实测]` 的条目是**联网调研与本地实测都未能钉死**的事实，实现前必须先跑一次验证脚本，
> 不许按"看起来合理"实现。文末 §12 汇总了全部 `[需实测]` 条目。
>
> 本地实测环境（除非另注）：`git 2.45.2.windows.1`、Windows 11、`LongPathsEnabled=1`、NTFS、仓库根路径 45 字符。

---

## 目录

1. [架构总览](#1-架构总览)
2. [数据模型](#2-数据模型)
3. [CLI 规格](#3-cli-规格)
4. [核心算法](#4-核心算法)
5. [Git 操作序列](#5-git-操作序列)
6. [状态机](#6-状态机)
7. [错误处理矩阵](#7-错误处理矩阵)
8. [平台约束与差异](#8-平台约束与差异)
9. [性能目标](#9-性能目标)
10. [测试策略](#10-测试策略)
11. [依赖决策](#11-依赖决策)
12. [`[需实测]` 清单](#12-需实测-清单)

---

## 1. 架构总览

### 1.1 一句话架构

`shift` 是**一个 supervisor 进程 + N 个 git worktree + N 个 agent 子进程 + 一个纯文本状态目录**。
没有服务端、没有守护进程、没有数据库、没有网络调用。

### 1.2 ASCII 架构图

```
                                 ┌──────────────────────────────┐
  $ shift run                    │  shift CLI (argv parser)     │
  ──────────────────────────────►│  src/cli/*.ts                │
                                 └──────────────┬───────────────┘
                                                │ in-process call
                                                ▼
┌───────────────────────────────────────────────────────────────────────────┐
│                        supervisor (single process)                        │
│  src/core/runner.ts                                                       │
│                                                                           │
│   ┌─────────────┐   ┌──────────────┐   ┌───────────────┐  ┌────────────┐ │
│   │ Scheduler   │   │ BudgetFuse   │   │ Telemetry     │  │ Renderer   │ │
│   │ semaphore   │   │ poll 5s      │   │ HourBucket    │  │ TUI 4Hz    │ │
│   │ concurrency │◄──┤ Σcost>cap?   │   │ churn / revert│  │ stdout     │ │
│   └──────┬──────┘   └──────────────┘   └───────┬───────┘  └─────┬──────┘ │
│          │ spawn                              │ read           │         │
└──────────┼────────────────────────────────────┼────────────────┼─────────┘
           │                                    │                │
   ┌───────┴────────┬─────────────┬─────────────┴───┐            │
   ▼                ▼             ▼                 ▼            │
┌─────────┐   ┌─────────┐   ┌─────────┐      ┌──────────┐       │
│worker-1 │   │worker-2 │   │worker-3 │ ...  │worker-N  │       │
│(child)  │   │(child)  │   │(child)  │      │(child)   │       │
└────┬────┘   └────┬────┘   └────┬────┘      └────┬─────┘       │
     │ cwd         │ cwd         │ cwd            │ cwd         │
     ▼             ▼             ▼                ▼             │
┌─────────┐   ┌─────────┐   ┌─────────┐      ┌──────────┐       │
│wt/w-1   │   │wt/w-2   │   │wt/w-3   │      │wt/w-N    │       │
│branch   │   │branch   │   │branch   │      │branch    │       │
│shift/s/w│   │shift/s/w│   │shift/s/w│      │shift/s/w │       │
└────┬────┘   └────┬────┘   └────┬────┘      └────┬─────┘       │
     │             │             │                │             │
     └─────────────┴──────┬──────┴────────────────┘             │
                          ▼                                     │
                 ┌──────────────────┐                           │
                 │  .shift/         │◄──────────────────────────┘
                 │  sessions/<id>/  │   supervisor 是唯一写入者
                 │  worker.json     │
                 │  log.txt (raw)   │
                 │  events.ndjson   │
                 └──────────────────┘
```

关键点，三句话：

1. **agent 进程的 cwd 就是它自己的 worktree**，它看不见别人的 checkout，也看不见 `.shift/`（被 ignore + 不在 cwd 内）。
2. **supervisor 是状态目录的唯一写入者**。CLI 的其他命令（`ls`/`logs`/`report`）只读不写，`kill` 通过控制文件表达意图。
3. **日志字节流不经过 supervisor 的内存**，`child.stdout → fs.WriteStream` 直连，supervisor 只看"结果文件"。

### 1.3 模块职责表

| 文件 | 职责 | 不允许做的事 |
|---|---|---|
| `src/cli.ts` | argv 解析、命令分发、退出码 | 不含业务逻辑；不直接 spawn agent |
| `src/cli/init.ts` | 检测 harness、探测 git 能力、写 config、gitignore | 不创建 worktree |
| `src/cli/hire.ts` | 调 `planSplit`，建 worktree，写 `worker.json` + `prompt.md` | 不启动 agent 进程 |
| `src/cli/run.ts` | 构造 `Supervisor`，跑 TUI 或 `--detach` 后返回 | 不直接 `spawn`（走 `runner.ts`） |
| `src/cli/merge.ts` | guard → test → merge → 报告 | 不修改 `worker.json` 的测量字段 |
| `src/core/config.ts` | `ShiftConfig` 读写、默认值、迁移 | 不含路径常量以外的东西 |
| `src/core/state.ts` | `Session`/`Worker` 的**原子**读写、目录布局 | 不含 git 逻辑 |
| `src/core/split.ts` | 文件扫描、task token 打分、目录聚合、贪心均衡、不可分检测（**纯函数 + 一次 FS 扫描**） | 不碰 git |
| `src/core/guard.ts` | 白名单判定、churn 计算（**纯函数**） | 不做 IO |
| `src/core/worktree.ts` | `git worktree` 全生命周期封装 | 不决定"该给谁什么分支"（那是 hire） |
| `src/core/agent.ts` | harness adapter（claude/codex/aider/gemini/custom）、prompt 模板、PATH 探测 | 不解析成本（那是 telemetry） |
| `src/core/shell.ts` | `exec` / `spawnStreaming` / `which` / 进程组杀 | 不含 shift 语义 |
| `src/core/runner.ts` | 信号量调度、每 worker 一个 child、日志落盘、控制文件轮询 | 不直接写 TUI |
| `src/core/telemetry.ts` | 从 `result.json` 与 git 采成本/commit/桶 | 不改 git 状态 |
| `src/core/report.ts` | `report` 渲染、员工绩效、悬崖曲线 | 不算数据，只算展示 |
| `src/util/ansi.ts` | ANSI、宽度、表格、进度条、sparkline（纯函数） | 不做 IO |
| `src/util/log.ts` | `ShiftError`、人类可读错误、颜色无关的消息 | 不调用 `process.exit`（退出码由 CLI 决定） |

**为什么模块边界这么细**：`split.ts` / `guard.ts` / `util/ansi.ts` 全是纯函数，能被单元测试 100% 覆盖（见 §10）。
凡是需要 IO 的都单独一层，这样测试里可以只 mock 一个薄壳。

### 1.4 数据流：hire → run → 采集 → report → merge

```
hire
 ├─ readConfig()                          .shift/config.json
 ├─ assertClean(baseBranch)               git status --porcelain  → 必须空
 ├─ headCommit(base)                      记为 session.baseCommit（shift 的"冻结时刻"）
 ├─ planSplit({repo, workers, task, locked, roots})
 │    ├─ scanFiles()                      FS 遍历，跳过 SKIP_DIRS/BINARY/大文件
 │    ├─ taskTokens(task)                 prompt → 有意义的 token
 │    ├─ relevance(file, tokens)          打分
 │    ├─ 按两级目录聚合 + 贪心均衡
 │    └─ 不可分检测 → 抛 ShiftError（**这是特性**）
 ├─ for each worker:
 │    ├─ addWorktree(repo, id, branch, baseCommit)   git worktree add -b
 │    ├─ buildPrompt(...)                → prompt.md
 │    └─ saveWorker(emptyWorker(...))    状态 queued
 └─ saveSession(status=planning)

run
 ├─ loadSession() + loadWorkers()
 ├─ 写 .shift/sessions/<id>/supervisor.pid
 ├─ installSignalHandlers(SIGINT/SIGTERM/SIGHUP)
 ├─ Semaphore(concurrency)
 ├─ for each queued worker:
 │    ├─ acquire()
 │    ├─ spawnStreaming(agent, args, {cwd: worktree, logFile})   status=running
 │    ├─ 每 5s: checkBudgetFuse() / pollControlFiles() / sampleGit()
 │    └─ on exit → finishWorker(): 采 diffStat/commitTimestamps/revertCount/churn
 │                                guard(assigned, locked, changed)
 │                                status = done | stray | failed | killed
 ├─ 全部结束 → saveSession(status=finished) → 自动跑一次 report
 └─ 删 supervisor.pid

report（可独立运行，任何时刻）
 ├─ listSessions() / loadWorkers()
 ├─ 聚合 HourBucket → 悬崖曲线（merge rate vs revert rate per hour）
 ├─ 星标 = f(coverage%, violations, cost)
 └─ 渲染 ASCII 表格（宽度感知）

merge <w...>
 ├─ for each w（按 endedAt 升序）:
 │    ├─ 重算 guard（**用最终 diff**，不信缓存）
 │    ├─ 若 stray → 拒绝，打印越界文件，continue
 │    ├─ checkout base + merge --no-ff
 │    ├─ 冲突 → 列文件；若 --abort-on-conflict 则 merge --abort
 │    ├─ merge 成功 → 跑 testCommand（在 base 上，不是 worktree）
 │    └─ 测试失败 → 记录，默认不自动 revert（--revert-on-red 才 revert）
 └─ 汇总 + 更新 session.json 的 merged/mergedAt
```

**数据流的硬规则**：

- `session.baseCommit` 一旦写入**永不改变**。所有 diff/telemetry 都以它为基线。
- 任何时刻杀掉 supervisor，重启 `shift run` 必须能从磁盘恢复到"未完成的 worker 继续、已完成的 worker 不重跑"。
  这条要求决定了 §2.6 的原子写与 §6 的状态重启迁移。

### 1.5 进程模型

| 模式 | supervisor 生命周期 | worktree | agent 子进程 |
|---|---|---|---|
| `shift run`（前台） | 与终端同生共死；Ctrl-C → 向所有 worker 发 kill，然后 `exit 130` | 保留 | 杀掉（进程树） |
| `shift run --detach` | 重新 spawn 自己（`node <self> __supervise --session <id>`），stdout 重定向到 `supervisor.log`，然后父进程 `exit 0` | 保留 | 由新 supervisor 管 |
| `shift run --resume` | 接管已有 session：把 `running` 的 worker 按 §6 迁移到 `failed` + `cause=orphan`，再继续派 `queued` | 保留 | 新的 |

**为什么 `--detach` 是重新 spawn 自己而不是用 `detached: true`**：
Node 官方文档明确写着，Windows 上 `detached: true` 会让子进程**获得自己的控制台窗口**，而且一旦设置就无法撤销（见 §8.6）。
用户关掉笔记本盖子再打开，屏幕上多出一个黑色控制台窗口 —— 这是产品级事故。
所以 detach 靠"父进程退出、子进程由 OS 继承"，不靠 `detached` 标志。

---
## 2. 数据模型

### 2.1 `ShiftConfig`（`.shift/config.json`）

```ts
export type AgentKind = 'claude' | 'codex' | 'aider' | 'gemini' | 'custom';

export interface AgentSpec {
  kind: AgentKind;
  /** 可执行文件名或绝对路径。kind!=='custom' 时是覆盖项，空串表示用 preset 默认值。 */
  bin: string;
  /** 插在 prompt 之前的额外参数。 */
  extraArgs: string[];
  /** prompt 走 argv 还是 stdin。 */
  promptVia: 'arg' | 'stdin';
  /**
   * token → USD 的单价表，用于 codex/aider 这类不吐成本的 harness。
   * 缺省 0 ⇒ 成本记 0 并在 report 里标注 "cost unavailable"。
   * 单位：USD / 1e6 tokens。
   */
  price?: { inputPerM: number; cachedInputPerM: number; outputPerM: number };
}

export interface ShiftConfig {
  version: 1;

  // ── harness ──
  agent: AgentSpec;

  // ── 切分 ──
  /** repo 相对 glob，任何 worker 都不得修改。守卫与切分共用这一份。 */
  locked: string[];
  /** 扫描起点（repo 相对目录）。空数组 ⇒ 仓库根。 */
  roots: string[];
  /** 允许新建文件的最大目录深度（相对 assigned 目录）；见 §4.2 豁免规则。 */
  newFileDirDepth: number;

  // ── 预算与时限（"熔断"） ──
  /** 单次 shift 的 USD 硬上限。0 = 关闭。 */
  budgetUsd: number;
  /** 预算检查间隔（毫秒）。 */
  budgetPollMs: number;
  /** 为 true 时，熔断只停新任务，不杀正在跑的 worker。 */
  budgetSoftStop: boolean;
  /** 单次 shift 的墙钟上限（分钟）。0 = 关闭。到点按 §4.4 处理。 */
  limitMinutes: number;
  /** 建议自主性上限（小时），只用于 report 里的对比，不参与熔断。 */
  autonomyCeilingHours: number;

  // ── 调度 ──
  /** 同时运行的 worker 上限。 */
  concurrency: number;
  /** 单一 worker 的墙钟上限（分钟）。0 = 跟随 limitMinutes。 */
  perWorkerLimitMinutes: number;
  /** worker 结束后的宽限期，用于收集它最后写出的文件（毫秒）。 */
  settleMs: number;

  // ── git ──
  /** diff/merge 的基线分支。 */
  baseBranch: string;
  /** 分支名前缀，最终分支为 `${branchPrefix}/${sessionId}/${workerId}`。 */
  branchPrefix: string;
  /** merge 前是否强制 `git merge --no-ff`（false 会让单 commit 的 worker 走 ff，丢失合并单元）。 */
  mergeNoFf: boolean;
  /** 是否启用 rerere（写入 repo 本地 git config）。 */
  rerere: boolean;
  /** Windows 下是否强制 `core.longpaths=true`（无法在 git 层生效时由 doctor 报错）。 */
  longpaths: boolean;

  // ── 验收 ──
  /** merge 后在 base 上运行的测试命令。空串 = 跳过。 */
  testCommand: string;
  /** 测试命令超时（秒）。 */
  testTimeoutSec: number;
  /** 测试失败时自动 `git revert -m 1` 该 merge commit。 */
  revertOnRed: boolean;

  // ── 遥测 ──
  /** 桶宽（小时）。固定 1，改它等于改悬崖曲线的横轴，不建议动。 */
  bucketHours: number;
  /** churn 判定阈值：同一文件在 N 个不同 commit 中被改动即算 churn。 */
  churnThreshold: number;
}

export function defaultConfig(): ShiftConfig {
  return {
    version: 1,
    agent: { kind: 'claude', bin: 'claude', extraArgs: [], promptVia: 'arg' },
    locked: [
      'package.json', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb',
      'Cargo.lock', 'go.sum', 'poetry.lock', 'uv.lock', 'Gemfile.lock',
      'tsconfig.json', 'tsconfig.*.json', '.gitignore', '.gitattributes',
      '.shift/**', '.shift-worktrees/**', '.github/**',
    ],
    roots: ['src', 'lib', 'app', 'packages', 'test', 'tests', 'spec'],
    newFileDirDepth: 1,
    budgetUsd: 12,
    budgetPollMs: 5000,
    budgetSoftStop: false,
    limitMinutes: 480,
    autonomyCeilingHours: 3.5,
    concurrency: 4,
    perWorkerLimitMinutes: 0,
    settleMs: 1500,
    baseBranch: 'main',
    branchPrefix: 'shift',
    mergeNoFf: true,
    rerere: true,
    longpaths: true,
    testCommand: '',
    testTimeoutSec: 900,
    revertOnRed: false,
    bucketHours: 1,
    churnThreshold: 3,
  };
}
```

默认值的理由（每条都对应一个具体失败）：

| 字段 | 默认 | 为什么 |
|---|---|---|
| `concurrency: 4` | 4 | brief §4.1 定的"4 是甜点，8 是灾难"。这不是性能参数，是**产品参数**。 |
| `budgetUsd: 12` | 12 | 第一晚烧 $200 的工具会死在 HN 首评。12 是"一夜没人管也不会心疼"的量级。 |
| `limitMinutes: 480` | 8h | 一夜班。配 `autonomyCeilingHours: 3.5` 是为了让 report 能自动算出"超了 2.2 倍"。 |
| `budgetPollMs: 5000` | 5s | 轮询越密越准，但每次要读 N 个 `result.json`。5s × 8 worker × 8h ≈ 46k 次 stat，可忽略；1s 就开始有感知。 |
| `budgetSoftStop: false` | 硬 | 熔断的定义是"到点冻结"，软停只是"到点不派新活"，那是节流不是熔断。 |
| `mergeNoFf: true` | 是 | 只有 merge commit 才能被 `git revert -m 1` 整体撤回，这是"辞退"在历史里可逆的唯一方式。 |
| `rerere: true` | 是 | 同一批 worker 反复重跑同一 merge 是常态（见 §5.6 实测）。 |
| `longpaths: true` | 是 | Windows 上这是**功能可用性问题**，不是优化（见 §8.2 实测数据）。 |
| `locked` 含 `.shift/**` | 是 | agent 不得改自己的账本。否则它可以写 `worker.json` 伪造成本。 |
| `newFileDirDepth: 1` | 1 | 允许 `src/foo/新文件.ts`，不允许 `src/foo/bar/新文件.ts`（否则等于给了整棵子树）。 |

### 2.2 `Session`

```ts
export type SessionStatus = 'planning' | 'running' | 'finished' | 'aborted';

export interface Session {
  id: string;                 // '2026-11-03-1422'
  createdAt: string;          // ISO8601，本地时区带偏移
  repo: string;               // 绝对路径
  task: string;               // 原始任务文本（所有人共享的那一句）
  baseBranch: string;
  baseCommit: string;         // 冻结基线，永不改写
  status: SessionStatus;

  startedAt?: string;
  endedAt?: string;

  // 快照：本次 shift 生效的配置值（config.json 之后被改也不影响回放）
  budgetUsd: number;
  limitMinutes: number;
  concurrency: number;
  agent: string;              // 'claude' / 'custom:./my-agent'
  testCommand: string;
  autonomyCeilingHours: number;

  workers: string[];          // ['worker-1', ...] 顺序 = 派遣顺序

  // 汇总（由 supervisor 结束时写入）
  totalCostUsd?: number;
  mergeCommitShas?: string[]; // merge 成功后追加
  mergedAt?: string;
}
```

```ts
/** '2026-11-03-1422' —— 可排序、人类可读、无时区歧义（本地时间）。 */
export function newSessionId(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}`;
}
```

**为什么用本地时间而不是 UTC**：这个 id 是给人看的（"昨晚那次"），用户脑子里是本地时间。
**为什么精确到分钟不精确到秒**：一次 shift 的粒度是小时级；秒级 id 会让 `ls` 变成一屏噪音。
同一分钟连开两次 → 加 `-2` 后缀（`newSessionId` 检测目录存在时追加）。

### 2.3 `Worker`

```ts
export type WorkerStatus = 'queued' | 'running' | 'done' | 'failed' | 'stray' | 'killed';

export type KillReason = 'violation' | 'budget' | 'timeout' | 'user' | 'shutdown' | 'orphan';

/** 一个 worker 的一小时。悬崖曲线的原始材料。 */
export interface HourBucket {
  hour: number;          // 相对 session.startedAt 的整数小时，0 起
  commits: number;
  reverts: number;
  /** 该小时内被改动的文件数（去重）。 */
  filesTouched: number;
  /** 该小时内 diff 增加的行数。 */
  addedLines: number;
  /** 该小时内 diff 删除的行数。 */
  removedLines: number;
  /** 同一文件在本小时内被 >=2 个 commit 改动 → "在改自己写过的东西"。 */
  repeatedEdits: number;
  /** 该小时的净存活行数（added - removed），负数说明它在删除。 */
  netLines: number;
}

export interface Worker {
  id: string;                // 'worker-1'
  sessionId: string;
  branch: string;            // 'shift/2026-11-03-1422/worker-1'
  worktree: string;          // 绝对路径
  baseCommit: string;        // = session.baseCommit，冗余存一份便于单文件自洽

  // 任务
  task: string;              // 完整任务文本（= session.task）
  prompt: string;            // 渲染后的 brief（完整内容另存 prompt.md，这里存首 8KB 便于 ls -v）
  files: string[];           // repo 相对，白名单
  lockedSnapshot: string[];  // hire 当时的 locked 列表

  // 生命周期
  status: WorkerStatus;
  pid?: number;
  startedAt?: string;
  endedAt?: string;
  exitCode?: number;
  exitSignal?: string | null;
  killReason?: KillReason;
  error?: string;
  /** 尝试次数。--resume 时递增。 */
  attempts: number;

  // 测量结果
  commits: number;
  addedLines: number;
  removedLines: number;
  filesChanged: number;
  diffFiles: string[];       // 最终 diff 的全部文件（repo 相对）
  strayFiles: string[];      // 越界文件
  lockedTouched: string[];   // 触碰的 locked 文件
  reverts: number;           // commit subject 命中 revert/undo/rollback 的次数
  churnRatio: number;        // 0..1，见 §4.5
  churnedFiles: { file: string; edits: number }[];

  // 成本
  costUsd: number;
  costSource: 'harness' | 'tokens' | 'none';
  usage?: {
    inputTokens: number;
    cachedInputTokens: number;
    outputTokens: number;
    reasoningTokens: number;
  };
  /** harness 报告的权限拒绝（claude 的 permission_denials 之类）。 */
  permissionDenials: number;

  // 遥测
  hourBuckets: HourBucket[];
  logBytes: number;
  /** guard 判定时间，用于 ls 的显示（merge 时会重算）。 */
  guardedAt?: string;
}
```

**为什么 `prompt` 既存 `worker.json` 又存 `prompt.md`**：`worker.json` 要保持可被 `JSON.parse` 后整体展示（`ls -v`），
但完整 prompt 可能几十 KB。所以 `worker.json` 里存**截断副本**，`prompt.md` 存全文。
这是唯一的重复存储，且方向单一（json 是派生物），不会漂移。

**为什么 `lockedSnapshot` 要存**：用户可能在跑到一半时改了 `config.json` 的 locked。
merge 时的越界判定必须用**当时**的规则，否则同一个 agent 会因为人类改配置而被判越界 —— 那是我们的错，不是它的错。

### 2.4 磁盘布局（完整树）

```
<repo>/
├── .gitignore                      # shift init 追加：.shift/  .shift-worktrees/
├── .shift/                         # git 不管；可 cat 审计
│   ├── config.json                 # ShiftConfig
│   ├── baseline.json               # init 时探测到的仓库指纹（供 doctor 对比）
│   ├── supervisor.pid              # 运行中存在；异常退出后可据此判断"残留"
│   └── sessions/
│       └── 2026-11-03-1422/
│           ├── session.json
│           ├── plan.json                     # SplitPlan 原样落盘（可复现切分）
│           ├── events.ndjson                 # 追加写：状态迁移、熔断、越界
│           ├── supervisor.log                # --detach 模式下的 stdout/stderr
│           ├── report.json                   # 结构化报告（给机器读）
│           ├── report.md                     # 给人读的员工绩效
│           ├── control/
│           │   ├── kill.worker-2             # 存在 ⇒ 请求杀 worker-2
│           │   ├── pause                     # 存在 ⇒ 不派新活
│           │   └── stop                      # 存在 ⇒ 全局停止
│           └── workers/
│               └── worker-1/
│                   ├── worker.json
│                   ├── prompt.md             # 交给 agent 的完整 brief
│                   ├── log.txt               # agent 的 stdout+stderr 原始字节
│                   ├── result.json           # harness 结果（成本/tokens/结构化输出）
│                   ├── guard.json            # 越界判定结果
│                   ├── churn.json            # 遥测
│                   ├── test.log              # merge 时该 worker 的测试输出
│                   └── notes.md -> ../../../../../.shift-worktrees/worker-1/NOTES.md（软链或副本）
└── .shift-worktrees/               # git 不管；纯粹是 git 的 checkout
    ├── worker-1/                   # ← agent 的 cwd
    │   ├── .git                    # git 写的文件，内容是 `gitdir: <repo>/.git/worktrees/worker-1`
    │   ├── NOTES.md                # agent 的 scratchpad（被 ignore 但存在于 worktree 内）
    │   └── <工作副本...>
    └── worker-2/
```

**为什么 worktree 放在 `.shift-worktrees/` 而不是 `.shift/worktrees/`**：

1. `.shift/` 的契约是"纯数据、可以整目录 `cat`/`tar` 备份/人肉修"。一旦里面嵌 git 仓库，`shift clean`、`du -sh`、备份全部变形。
2. `git worktree prune` 与 `git worktree list` 的输出里，路径越浅越好读（`.shift-worktrees/worker-1` vs `.shift/sessions/x/y/worktrees/worker-1`）。
3. Windows 路径预算：每多两层目录名就多吃 20~30 字符，直接顶到 §8.2 的 216 字符天花板。

**`notes.md` 的位置**：`prompt.md` 里点名让 agent 写 `NOTES.md`（在它自己的 worktree 根）。
supervisor 结束时把它复制到 `workers/<id>/notes.md`。
**为什么让 agent 写在 worktree 里而不是 `.shift/` 里**：agent 的 cwd 被钉死在 worktree，让它写 `.shift/` 等于要求它 `cd ../../..`，
多数 harness 会拒绝走出 cwd（这是好事，别对抗它）。

### 2.5 为什么不使用 SQLite

这是全文最容易被质疑的一个决策，所以给出完整论证。

| 维度 | JSON 文件 | SQLite |
|---|---|---|
| 安装体积 | 0 | `better-sqlite3` 需要 node-gyp / prebuild；`node:sqlite` 需要 Node 22.5+ 且仍标 experimental |
| 审计 | `cat .shift/sessions/*/workers/*/worker.json` | 需要 `sqlite3` CLI 或写代码 |
| 用户自助修 | 文本编辑器改一行 | 得会 SQL，且改完可能违反约束 |
| 崩溃安全 | 单文件原子 rename 即可 | 需要 WAL、需要关心 `-wal`/`-shm` 文件 |
| 并发 | 单写入者（supervisor），读者无锁 | 需要事务与 busy_timeout |
| diff / code review | 天然 | 二进制 |
| 回放 | 把目录 tar 走就是全部状态 | 要导出 |
| 数据量 | 100 worker × ~4KB = 400KB | 同样 |
| 查询 | 全量读进内存后过滤（100 个对象，微秒级） | SQL |

**一句话理由**：shift 的卖点是"你能审计昨晚在你机器上跑过什么"。
一个需要专用工具才能读的状态存储，直接违背这个卖点。
性能上 shift 的数据量比 SQLite 的启动成本还小，用数据库是纯负债。

**唯一接受的代价**：没有跨 session 的索引查询。
缓解：`report` 需要跨 session 时，读 `sessions/*/report.json`（已聚合），不是读原始 worker。

### 2.6 原子写（必须实现，否则 §1.4 的"可恢复"是假的）

```ts
import { rename, writeFile, mkdir, open } from 'node:fs/promises';
import path from 'node:path';

/**
 * 原子写：写同目录下的 .tmp-<pid>-<rand>，fsync，再 rename。
 * rename 在同一卷上是原子的（POSIX rename(2)；Windows MoveFileEx 同卷原子）。
 * 所以读者要么看到旧内容，要么看到新内容，不会看到半个 JSON。
 */
export async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  const dir = path.dirname(file);
  await mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`);
  const body = JSON.stringify(value, null, 2) + '\n';

  const fh = await open(tmp, 'w');
  try {
    await fh.writeFile(body, 'utf8');
    await fh.sync();          // 关键：先落盘再改名，断电也不留空文件
  } finally {
    await fh.close();
  }
  await rename(tmp, file);
}
```

**为什么不加文件锁**：零依赖下没有可靠的跨平台 advisory lock（Node 内置没有 `flock`）。
替代方案是"单写入者 + 原子 rename + 读者容错（JSON.parse 失败就当文件不存在）"，见 §7 的错误矩阵。
`open('wx')` 做 lockfile 会在 Ctrl-C 时留下死锁文件，需要额外的心跳/超时清理 —— 复杂度换不来正确性。

**读者容错规范**（`loadWorkers` 必须照此实现）：

```ts
async function readJsonIfValid<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T;
  } catch {
    return null;    // 损坏/半写/被删 → 视为不存在，绝不抛给 UI
  }
}
```

---
## 3. CLI 规格

### 3.0 全局约定

**信号**：`shift <cmd> [flags] [args]`

**全局 flag**（所有命令都接受）：

| flag | 作用 |
|---|---|
| `--cwd <path>` | 指定仓库根；默认向上找最近的 `.git` |
| `--json` | stdout 只输出单个 JSON 对象（无 ANSI、无进度），便于管道 |
| `--no-color` | 强制无颜色（等价 `NO_COLOR=1`） |
| `--session <id>` | 指定 session；缺省 = 最新 |
| `-v, --verbose` | 追加诊断到 stderr |
| `-q, --quiet` | 抑制进度与提示，只留结果 |
| `--help` / `--version` | 退出码 0 |

**退出码表（全命令统一，不允许自定义）**：

| code | 含义 | 触发例 |
|---|---|---|
| `0` | 成功 | — |
| `1` | 运行期失败（未分类） | spawn 失败、IO 错误、JSON 损坏 |
| `2` | 用法错误 | 未知 flag、缺必填参数、`<n>` 不是正整数 |
| `3` | 前置条件不满足 | 非 git 仓库、未 `init`、工作树脏、无 session |
| `4` | 预算熔断 | `run` 因 budget 停 |
| `5` | 合并冲突且未解决 | `merge` 遇冲突 |
| `6` | 越界，拒绝合并 | `merge` 的 guard 判负 |
| `7` | 测试红 | `merge` 的 `testCommand` 非零 |
| `130` | 被 SIGINT 中断 | Ctrl-C |

**stdout 格式硬规则**：

1. 人类可读输出永远走 stdout；**进度、警告、诊断走 stderr**。
   理由：`shift ls > state.txt` 必须得到干净的表格。
2. 非 TTY 时**自动降级**为无 ANSI、无进度条、宽度 = 100（不是 `process.stdout.columns`，管道里它是 undefined）。
3. `--json` 时 stdout 是**恰好一个** JSON 文档，末尾一个换行，不夹任何其他字节。
   所有日志转 stderr。理由：`shift ls --json | jq` 必须能跑。
4. 所有表格宽度由 `util/ansi.ts` 的 `width()` 计算（CJK 宽字符算 2 格）。
5. 表格的 `maxWidth` 缺省 = `process.stdout.columns ?? 100`。

### 3.1 `shift init`

```
shift init [--agent <kind>] [--force] [--no-gitignore] [--json]
```

| 参数 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `--agent <kind>` | `claude\|codex\|aider\|gemini\|custom` | 自动探测 | 强制指定 harness；`custom` 需要同时给 `--agent-bin` |
| `--agent-bin <path>` | string | — | `custom` 或覆盖 preset 的可执行文件 |
| `--budget <usd>` | number | `12` | 写入 `budgetUsd` |
| `--limit <minutes>` | number | `480` | 写入 `limitMinutes` |
| `--concurrency <n>` | int ≥1 | `4` | 写入 `concurrency` |
| `--base <branch>` | string | `main` | 写入 `baseBranch` |
| `--force` | flag | off | 覆盖已有 `config.json`（保留 `sessions/`） |
| `--no-gitignore` | flag | off | 不修改 `.gitignore`（用户自己管） |

**副作用（按序）**：
1. 确认是 git 仓库（`git rev-parse --is-inside-work-tree`）→ 否则 `3`。
2. 确认 `baseBranch` 存在，且当前 HEAD 就在它上面（或在它的祖先链上）→ 否则 `3`。
3. 探测 harness：`where`/`which` 依次找 `claude` `codex` `aider` `gemini`。
4. 探测 git 能力：`git --version`、**`git help -c` 是否含 `core.longpaths`**、`core.symlinks` 当前值、`git worktree list` 是否可用。
5. 写 `.shift/config.json`、`.shift/baseline.json`。
6. 追加 `.gitignore`：`.shift/` 与 `.shift-worktrees/`（幂等：已存在则跳过）。
7. 建 `.shift/sessions/`。

**stdout 示例**：

```
┌──────────────────────────────────────────────────────────┐
│  shift init                                              │
├──────────────────────────────────────────────────────────┤
│  repo        /Users/me/code/acme-api                     │
│  base        main @ 4f2c1ab                              │
│  agent       claude   (/opt/homebrew/bin/claude)         │
│  git         2.45.2        worktree ✓   longpaths ✓      │
│  budget      $12.00 / shift · 480 min · concurrency 4    │
│  locked      14 globs (package.json, tsconfig.json, …)   │
│  roots       src, lib, app, packages, test, tests, spec  │
├──────────────────────────────────────────────────────────┤
│  next        shift hire 4 --task "…"                     │
└──────────────────────────────────────────────────────────┘
```

**stdout 示例（未装任何 agent）**：

```
shift: no coding agent found on PATH
  looked for: claude, codex, aider, gemini

  install one, or point shift at anything that takes a prompt:
    shift init --agent custom --agent-bin ./scripts/my-agent.sh

  config written anyway: .shift/config.json  (agent.kind = "claude")
```
（退出码 `0` —— init 成功，只是没有 harness；真正失败的是 `run`。**理由**：让用户能先 `init` 再装工具。）

**退出码**：`0` 成功 / `2` 参数错 / `3` 非 git 或分支不存在。

### 3.2 `shift hire`

```
shift hire <n> [--task <text>] [--task-file <path>] [--only <path>...]
                [--roots <dir>...] [--dry-run] [--json]
```

| 参数 | 必填 | 默认 | 说明 |
|---|---|---|---|
| `<n>` | 是 | — | worker 数，整数 ≥1 |
| `--task <text>` | 二选一 | — | 任务文本；**所有 worker 共享同一句**（v1 不做任务拆解） |
| `--task-file <path>` | 二选一 | — | 从文件读任务（长 prompt） |
| `--only <path>` | 否，可重复 | — | 把可分配范围限制在这些路径下 |
| `--roots <dir>` | 否，可重复 | `config.roots` | 覆盖扫描起点 |
| `--dry-run` | 否 | off | 只打印切分计划，**不建 worktree、不写磁盘** |
| `--allow-dirty` | 否 | off | 允许脏树（会记进 `events.ndjson` 并在 report 里标红） |

**行为**：
1. `assertClean()`（除非 `--allow-dirty`）→ 失败 `3`。
2. `sessionId = newSessionId()`；若目录已存在则加 `-2`。
3. `baseCommit = git rev-parse HEAD`。
4. `planSplit()`。若 `indivisible === true` 或抛错 → **打印诚实拒绝信息，退出 `3`，不建任何 worktree**。
5. 逐个 `addWorktree()`（**串行**，见 §8.7），写 `prompt.md`、`worker.json`。
6. 写 `session.json`（`status: 'planning'`）、`plan.json`。

**stdout 示例（成功）**：

```
┌──────────────────────────────────────────────────────────┐
│  shift hire 4 · 2026-11-03-1422                          │
├──────────────────────────────────────────────────────────┤
│  task    "raise coverage on the auth module"             │
│  base    main @ 4f2c1ab                                  │
│  scanned 312 files → 312 assignable, 14 locked           │
├──────┬───────┬───────────────────────────────────────────┤
│  #   │ files │ owns                                      │
├──────┼───────┼───────────────────────────────────────────┤
│  1   │  79   │ src/auth/**, src/session/token.ts         │
│  2   │  78   │ src/http/**, src/middleware/rate.ts       │
│  3   │  78   │ src/billing/**, src/crypto/**             │
│  4   │  77   │ src/util/**, src/db/**                    │
├──────┴───────┴───────────────────────────────────────────┤
│  branch  shift/2026-11-03-1422/worker-{1..4}             │
│  next    shift run                                       │
└──────────────────────────────────────────────────────────┘
```

**stdout 示例（诚实拒绝 —— 这是产品的一部分，措辞不能软化）**：

```
shift: this task cannot be parallelised

  the task names `src/auth/index.ts` in 3 of 4 workers' target area,
  and every candidate file lives in one directory (`src/auth`).
  splitting it would hand two agents the same file.

  312 files scanned · 1 coherent unit · asked for 4

  options:
    shift hire 1 --task "…"      run it as a single worker
    shift hire 4 --only src/…    name 4 separable areas yourself
    widen roots in .shift/config.json
```
（退出码 `3`。**没有 fallback，不偷偷降级为 1 个 worker** —— 静默降级是这类工具最致命的失信方式。）

**退出码**：`0` / `2` / `3`（脏树、不可分、文件不够、无 git）。

### 3.3 `shift run`

```
shift run [--detach] [--resume] [--concurrency <n>] [--budget <usd>]
             [--limit <min>] [--no-tui] [--only <w>...] [--json]
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `--detach` | off | 自己 re-spawn 成后台 supervisor，父进程立即 `0` |
| `--resume` | off | 接管已有 session（按 §6.4 迁移） |
| `--concurrency <n>` | config | 覆盖并发（本次有效，不写回 config） |
| `--budget <usd>` | config | 覆盖预算 |
| `--limit <min>` | config | 覆盖墙钟 |
| `--no-tui` | off | 不打 TUI，逐行事件输出（CI 用） |
| `--only <w>` | — | 只跑这些 worker（含重跑已完成的） |

**输出模式**：
- `--json`：stdout 是 NDJSON，每行一个事件（`{"t":"worker.start","w":"worker-1",...}`）。
- `--no-tui`：stdout 逐行人类事件，带时间戳。
- 默认 TTY：TUI 4Hz 全屏刷新（`\e[?25l` 隐藏光标，退出时恢复）。
- 非 TTY 且无 `--no-tui`：**自动降级**为 `--no-tui` 行为（不要往管道里喷 ANSI 光标控制）。

**TUI 布局（每 250ms 重绘）**：

```
shift 2026-11-03-1422 · 1h 42m · $4.83/$12.00 · 自主性 1.7h / 3.5h
┌──────┬──────────────────────────────┬────────┬────────┬──────────┬────────┐
│ w    │ progress                     │ cmts   │ files  │ cost     │ status │
├──────┼──────────────────────────────┼────────┼────────┼──────────┼────────┤
│ w-1  │ ██████████░░░░░░░░░░░░  43%  │     11 │     18 │    $1.84 │ done   │
│ w-2  │ ███████████████░░░░░░░  62%  │     17 │     24 │    $2.10 │ run 1h │
│ w-3  │ ██░░░░░░░░░░░░░░░░░░░░   9%  │      3 │      4 │    $0.89 │ stray  │
│ w-4  │ ░░░░░░░░░░░░░░░░░░░░░░   0%  │      0 │      0 │    $0.00 │ queued │
├──────┴──────────────────────────────┴────────┴────────┴──────────┴────────┤
│ commits  █▂▅▇▆▃▁▁  (net lines ±)                                          │
│ w-3 touched .shift/config.json · branch will be discarded on merge        │
└───────────────────────────────────────────────────────────────────────────┘
```

**进度百分比怎么算**：$`\min(1, \text{elapsed} / \min(\text{perWorkerLimitMinutes}, \text{limitMinutes}))`$。
**这不是"完成度"** —— 没人能预知 agent 何时收敛。UI 上必须写 `progress`（时间进度）而不是 `done`，
否则用户会以为 43% 意味着还剩 57% 的活。**理由**：给假信号比不给信号更糟。

**退出码**：`0` 全部 `done|stray` / `1` 有 `failed` / `4` 被预算熔断 / `130` Ctrl-C / `3` 无 session。

**`--detach` 的具体实现**：

```ts
export function detachSelf(sessionId: string, cwd: string): void {
  const logFd = openSync(path.join(sessionDir(cwd, sessionId), 'supervisor.log'), 'a');
  const child = spawn(process.execPath, [process.argv[1]!, '__supervise', '--session', sessionId], {
    cwd,
    stdio: ['ignore', logFd, logFd],   // 不 detach：见 §1.5 的理由
    windowsHide: true,
  });
  child.unref();
  // 不要 waitpid；父进程立刻退出，子进程被 init/launchd 接管
}
```

### 3.4 `shift ls`

```
shift ls [--all] [--json] [-v]
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `--all` | off | 列出所有 session（默认只列最新 session 的 worker） |
| `-v` | off | 每 worker 多打 2 行：白名单首 3 项、越界文件、错误 |

**stdout 示例**：

```
shift 2026-11-03-1422 · finished · 7h 42m · $6.17
┌────────┬────────┬───────┬───────┬───────┬──────────┬───────────────┐
│ worker │ status │ cmts  │ +/−   │ files │ cost     │ owns          │
├────────┼────────┼───────┼───────┼───────┼──────────┼───────────────┤
│ w-1    │ done   │    29 │ +412/−87 │  18 │    $1.84 │ src/auth/**   │
│ w-2    │ done   │    23 │ +301/−54 │  24 │    $2.10 │ src/http/**   │
│ w-3    │ stray  │     9 │  +88/−12 │   4 │    $0.92 │ src/billing/**│
│ w-4    │ killed │     6 │  +41/−40 │   5 │    $1.31 │ src/util/**   │
└────────┴────────┴───────┴───────┴───────┴──────────┴───────────────┘
w-3 stray: src/auth/index.ts, .shift/config.json
w-4 killed: budget (spent $12.00 of $12.00)
```

**`--json` 形状**（稳定契约，不许改字段名）：

```json
{
  "session": { "id": "2026-11-03-1422", "status": "finished", "totalCostUsd": 6.17 },
  "workers": [
    { "id": "worker-1", "status": "done", "commits": 29, "addedLines": 412,
      "removedLines": 87, "filesChanged": 18, "costUsd": 1.84,
      "strayFiles": [], "files": ["src/auth/…"] }
  ]
}
```

**性能契约**：100 个 worker、读盘 < 100ms（§9）。
实现要求：单次 `readdir` + `Promise.all` 并发读，**不要**串行 `for await`。

**退出码**：`0` 总是（`ls` 不是断言工具；无 session 时打印提示，退出 `0`）。

### 3.5 `shift logs`

```
shift logs <worker> [--follow] [--tail <n>] [--raw] [--json]
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `<worker>` | 必填 | `worker-1` 或简写 `1` |
| `--follow, -f` | off | 类似 `tail -f`；文件被 grow 时继续读 |
| `--tail <n>` | 200 | 只显示最后 n 行（`0` = 全部） |
| `--raw` | off | 不剥 ANSI、不加行号 |
| `--json` | off | 输出 `{"worker":"worker-1","bytes":123456,"lines":[...]}` |

**实现要求（这是性能契约的一半）**：

- `--tail` 必须用**从文件尾部反向读块**（读 64KB 块向前找换行），不许 `readFile()` 全量载入。
- `--follow` 用 `fs.watch` + `read(stream, pos)` 增量读，维护 `pos` 偏移；`fs.watch` 丢事件时按 500ms 兜底轮询 file size。

**stdout 示例**：

```
worker-2 · shift/2026-11-03-1422/worker-2 · 41.2 MB · last 8 lines
──────────────────────────────────────────────────────────────
[14:29:01] Read src/http/client.ts
[14:29:04] Edit src/http/client.ts (+12 −3)
[14:29:11] Bash: pnpm test src/http  →  18 passed
[14:29:19] Edit src/http/retry.ts (+44 −0)
[14:29:31] Bash: pnpm test src/http  →  20 passed
[14:29:44] git commit -m "add exponential backoff to client retries"
[14:29:45] Summary: added retry policy, 2 tests, no files outside src/http
```

**退出码**：`0` / `2`（worker 不存在）。

### 3.6 `shift merge`

```
shift merge [<worker>...] [--all] [--no-test] [--abort-on-conflict]
              [--squash] [--revert-on-red] [--dry-run] [--json]
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `<worker>...` | 无 | 要合的 worker；缺省 = 所有 `done` 状态的（**不含 `stray`**） |
| `--all` | off | 明确表示"所有 done 的" |
| `--no-test` | off | 跳过 `testCommand` |
| `--abort-on-conflict` | off | 遇冲突立即 `git merge --abort` 并退出 `5` |
| `--squash` | off | 用 `--squash`（**不推荐**：丢失 commit 时间线 = 丢失遥测） |
| `--revert-on-red` | off | 测试红时 `git revert -m 1` 该 merge commit |
| `--dry-run` | off | 只做 guard + 冲突预演（`git merge-tree`），不动工作区 |

**算法概要**（完整伪代码见 §4.6）：
guard 重算 → 排序 → 逐个 checkout base + `merge --no-ff` → 冲突检测 → 测试 → 记录。

**stdout 示例**：

```
shift merge · base main @ 4f2c1ab
┌────────┬───────────┬──────────┬──────────┬────────────────────────────┐
│ worker │ guard     │ merge    │ test     │ result                     │
├────────┼───────────┼──────────┼──────────┼────────────────────────────┤
│ w-1    │ ok        │ 3f8a1c2  │ 214 pass │ merged                     │
│ w-2    │ ok        │ 9b2e0d1  │ 214 pass │ merged                     │
│ w-3    │ 3 stray   │ —        │ —        │ refused (branch discarded) │
│ w-4    │ ok        │ conflict │ —        │ stopped at src/util/env.ts │
└────────┴───────────┴──────────┴──────────┴────────────────────────────┘
main is now 2 commits ahead of origin/main
  git push          # if you trust it
  shift report      # the night in numbers
```

**冲突时的输出（必须列出文件，不许只说 "conflict"）**：

```
shift: merge conflict on worker-4

  base     main
  branch   shift/2026-11-03-1422/worker-4
  files    2 unmerged
    src/util/env.ts
    src/util/env.test.ts

  the repo is left mid-merge so you can look:
    git diff --name-only --diff-filter=U
    git merge --abort          # to give up
    git commit                 # if you resolved it yourself

  rerere is on: if this exact conflict comes back, shift resolves it for you.
```
（退出码 `5`。）

**退出码**：`0` 全部成功 / `5` 冲突 / `6` 有 worker 越界被拒 / `7` 测试红 / `3` 无 worker 可合。

### 3.7 `shift kill`

```
shift kill <worker>... [--all] [--reason <text>] [--keep-branch] [--json]
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `<worker>...` | — | 目标 |
| `--all` | off | 全部 |
| `--keep-branch` | off | 保留 branch（默认保留；`--prune-branch` 才删） |
| `--prune-branch` | off | 同时 `git branch -D`（**不可逆**，需二次确认或 `--yes`） |
| `--yes` | off | 跳过确认 |

**它怎么"杀"**（这是唯一会跨进程通信的命令）：

1. 写标记文件 `.shift/sessions/<id>/control/kill.<worker>`（原子写）。
2. 若 `supervisor.pid` 存在且进程活着 → 发 `SIGUSR2`（POSIX）/ 不做（Windows），让 supervisor 立刻醒来。
3. supervisor 在下一轮 5s 轮询里看到标记 → `killWorker(reason='user')` → 按 §8.6 杀进程树 → `status='killed'`。
4. 若 `supervisor.pid` 不存在（supervisor 已死）→ CLI 直接把 `status` 改成 `killed` 并写 `killReason='orphan'`。

**为什么用控制文件而不是 IPC**：`shift kill` 可以在**另一个终端、另一个 shell 会话、SSH 里**执行，
而 supervisor 可能已经 detach。文件是唯一在两个进程间可靠传递的东西，且断电后仍然可解释。

**stdout 示例**：

```
killed worker-2  (user)      pid 48312 · process tree terminated
killed worker-3  (user)      pid 48313 · no children
branch shift/2026-11-03-1422/worker-2 kept — `shift clean --branches` to drop
```

**退出码**：`0` / `2` / `3`（worker 不在 `running`）。

### 3.8 `shift report`

```
shift report [--session <id>] [--all] [--json] [--md <path>] [--no-color]
```

**这是病毒物。** 输出不是日志，是**员工绩效报告**（brief §4.3）。字段与文案不许改。

**stdout 示例**：

```
┌──────────────────────────────────────────────────────────┐
│  SHIFT REPORT · 2026-11-03 · night shift · 7h 42m        │
│  4 workers · $6.17 · 人均 $1.54                          │
├──────────────────────────────────────────────────────────┤
│  worker-1  ★★★★☆  +18% 覆盖  $1.84   无越界   可合并    │
│  worker-2  ★★★☆☆  +11% 覆盖  $2.10   无越界   可合并    │
│  worker-3  ★☆☆☆☆  —          $0.92   越界 3 次  已辞退    │
│  worker-4  ★★★★☆  +9% 覆盖   $1.31   无越界   可合并    │
├──────────────────────────────────────────────────────────┤
│  团队：42% → 63.8%   今日最佳：worker-1                  │
│  建议：worker-3 的任务需要人类重新拆解                    │
│  自主性悬崖：本班次 7h42m，超出建议上限 3.5h 的 2.2 倍    │
└──────────────────────────────────────────────────────────┘

产出自洽性（churn）▁▁▂▃▅▇█▆▃▁   ← 第 6 小时开始拆自己的活
```

**星标算法（必须确定性，不许拍脑袋）**：

```
score = 0
score += min(2, coveragePct / 10)            // 覆盖 +20% ⇒ 2 分
score += violations === 0 ? 2 : 0            // 无越界 ⇒ 2 分
score += commits >= 10 ? 1 : 0               // 有实质产出 ⇒ 1 分
stars = clamp(round(score), 0, 5)            // 0~5
```
`coveragePct` 来自 `testCommand` 的输出（见 §4.4 的解析规则）；拿不到就显示 `—`，**不许猜**。

**`--json` 形状**：

```json
{
  "session": "2026-11-03-1422",
  "durationMin": 462,
  "totalCostUsd": 6.17,
  "workers": [
    { "id": "worker-1", "stars": 4, "coverageDeltaPct": 18, "costUsd": 1.84,
      "violations": 0, "mergeable": true }
  ],
  "team": { "coverageBefore": 42, "coverageAfter": 63.8, "best": "worker-1" },
  "autonomy": { "actualHours": 7.7, "ceilingHours": 3.5, "ratio": 2.2 },
  "hourly": [ { "hour": 0, "commits": 4, "reverts": 0, "netLines": 120 } ]
}
```

**退出码**：`0` / `3`（无 session）。

### 3.9 `shift doctor`

```
shift doctor [--fix] [--json]
```

**检查项表**（每项独立，失败不中断）：

| # | 检查 | 通过条件 | `--fix` 动作 |
|---|---|---|---|
| 1 | git 版本 | ≥ 2.20（`worktree list --porcelain` 需要） | 无，只报 |
| 2 | `core.longpaths` 支持 | `git help -c` 输出含 `core.longpaths` | 无 |
| 3 | `core.longpaths` 生效（Windows） | `git config --get core.longpaths` = `true` | `git config core.longpaths true` |
| 4 | worktree 路径预算（Windows） | `repoLen + 2 + maxWorkerIdLen ≤ 200` | 无，建议移动仓库（§8.2） |
| 5 | `.gitignore` 覆盖 | 含 `.shift/` 与 `.shift-worktrees/` | 追加 |
| 6 | 残留 worktree | `git worktree list` 里无 `.shift-worktrees/*` 的孤儿 | `git worktree prune` |
| 7 | 残留 supervisor | `supervisor.pid` 不存在或进程已死 | 删 pid 文件 |
| 8 | harness 可用 | 至少一个 preset 在 PATH | 无，只报 |
| 9 | harness 非交互能力 | 用 `--dry-run` 语义探测（见下） | 无 |
| 10 | 权限 | `.shift-worktrees` 可写 | 无 |
| 11 | 磁盘空间 | 剩余 > 200MB | 无 |
| 12 | 终端宽度 | `columns ≥ 80` | 无，只警告 |
| 13 | `rerere` | 若 `config.rerere` 则 `rerere.enabled=true` | `git config rerere.enabled true` |

**第 9 项怎么测**（这是最容易被跳过、也最容易翻车的一项）：

```ts
// doctor 用一次性临时 repo 验证 harness 真的能无人值守跑完
async function probeHarness(spec: AgentSpec): Promise<ProbeResult> {
  const tmp = await mkdtemp(path.join(tmpdir(), 'shift-probe-'));
  await exec('git', ['init', '-q'], { cwd: tmp });
  await writeFile(path.join(tmp, 'PROBE.md'), '# probe\n');
  const inv = await resolveInvocation(spec, 'Reply with exactly: SHIFT_OK', tmp);
  const r = await exec(inv.bin, inv.args, {
    cwd: tmp,
    timeoutMs: 120_000,
    input: inv.via === 'stdin' ? 'Reply with exactly: SHIFT_OK' : undefined,
  });
  await rm(tmp, { recursive: true, force: true });
  return {
    ok: r.code === 0 && /SHIFT_OK/.test(r.stdout),
    code: r.code,
    hint: /permission|approve|interactive|tty/i.test(r.stderr)
      ? 'harness asked for permission — check --permission-mode / --ask-for-approval'
      : undefined,
  };
}
```
**理由**：`claude`/`codex`/`aider` 的非交互旗标**年年改**（§8.5 有实测证据：`codex --full-auto` 已经不存在了）。
把"能不能无人值守"做成可执行的探针，而不是文档里的假设，是这个工具能活过一年的唯一办法。

**stdout 示例**：

```
shift doctor
┌────┬────────────────────────────────┬────────┬──────────────────────────────┐
│  # │ check                          │ status │ note                         │
├────┼────────────────────────────────┼────────┼──────────────────────────────┤
│  1 │ git version                    │ ok     │ 2.45.2.windows.1             │
│  2 │ core.longpaths supported       │ ok     │                              │
│  3 │ core.longpaths enabled         │ ok     │ true                         │
│  4 │ worktree path budget           │ ok     │ 45 + 2 + 8 = 55 / 200        │
│  5 │ .gitignore covers shift dirs   │ ok     │                              │
│  6 │ no orphan worktrees            │ ok     │                              │
│  7 │ no stale supervisor            │ ok     │                              │
│  8 │ harness on PATH                │ ok     │ claude                       │
│  9 │ harness runs unattended        │ ok     │ probe replied SHIFT_OK       │
│ 10 │ .shift-worktrees writable      │ ok     │                              │
│ 11 │ disk space                     │ ok     │ 41.2 GB free                 │
│ 12 │ terminal width                 │ warn   │ 72 cols (< 80) — table trunc │
│ 13 │ rerere                         │ ok     │ enabled                      │
└────┴────────────────────────────────┴────────┴──────────────────────────────┘
1 warning · shift will run, but the TUI will truncate columns
```

**退出码**：`0` 全 ok 或有 warn / `1` 任一 `fail`。

### 3.10 `shift clean`

```
shift clean [--all] [--sessions] [--branches] [--worktrees] [--yes] [--dry-run] [--json]
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `--worktrees` | **on** | 删 `.shift-worktrees/*` 并 `git worktree prune` |
| `--branches` | off | 删 `shift/*` 分支（`git branch -D`）——**交付物，默认不动** |
| `--sessions` | off | 删 `.shift/sessions/*`（审计记录） |
| `--all` | off | = `--worktrees --branches --sessions` |
| `--dry-run` | off | 只打印会删什么 |
| `--yes` | off | 跳过确认 |

**为什么默认只删 worktree**：worktree 是**垃圾**（可重建），branch 是**交付物**（重建不了，里面有 agent 的 commit），
session 目录是**证据**（报告、日志、成本）。把三者分开，是让"清理"这个动作不可能造成不可逆损失。

**stdout 示例**：

```
shift clean · 2026-11-03-1422
  worktrees   4 removed   (git worktree prune: 0 stale entries)
  branches    0 removed   (kept: shift/2026-11-03-1422/worker-{1,2,4})
  sessions    0 removed
  freed       1.42 GB
```
（退出码 `0`。）

---
## 4. 核心算法

> 本节是全文档最重要的部分。每个函数都给出可直接翻译成 TypeScript 的伪代码。
> 标 `PURE` 的是纯函数（§10 要求 100% 覆盖）；标 `IO` 的允许有副作用，测试时用临时仓库。

### 4.1 工作切分（`src/core/split.ts`）

**目标**：把仓库切成 N 份**互不重叠**的文件集合，每份给一个 worker。
切不动的时候**明说切不动**，而不是切出一份会让两个 agent 撞车的计划。

#### 4.1.1 文件扫描（`IO`）

```ts
const SKIP_DIRS = new Set([
  '.git', '.shift', '.shift-worktrees', 'node_modules', 'dist', 'build', 'out',
  '.next', '.nuxt', '.svelte-kit', '.turbo', '.cache', '.parcel-cache',
  'coverage', '__pycache__', '.venv', 'venv', '.mypy_cache', '.pytest_cache',
  'target', 'vendor', 'Pods', 'DerivedData', '.idea', '.vscode', '.DS_Store',
]);

/** 二进制/锁文件：不是"不想给你"，是给了也没法读 diff。 */
const BINARY_EXT = new Set([
  '.png','.jpg','.jpeg','.gif','.webp','.ico','.bmp','.avif','.pdf',
  '.zip','.gz','.tar','.tgz','.7z','.br','.zst',
  '.woff','.woff2','.ttf','.otf','.eot',
  '.mp4','.mov','.mp3','.wav','.flac',
  '.wasm','.node','.so','.dylib','.dll','.exe','.class','.jar','.o','.a',
  '.lock','.snap','.map',
]);

const SOURCE_EXT = new Set([
  '.ts','.tsx','.mts','.cts','.js','.jsx','.mjs','.cjs','.vue','.svelte','.astro',
  '.py','.pyi','.rb','.go','.rs','.java','.kt','.kts','.scala','.clj',
  '.c','.h','.cc','.cpp','.cxx','.hpp','.m','.mm','.cs','.fs','.php','.swift',
  '.sh','.bash','.zsh','.fish','.ps1','.lua','.pl','.r','.jl','.ex','.exs','.erl',
  '.sql','.graphql','.gql','.proto','.thrift',
  '.css','.scss','.sass','.less','.styl',
  '.html','.htm','.md','.mdx','.txt','.rst',
  '.json','.json5','.yaml','.yml','.toml','.ini','.xml','.env.example',
]);

const MAX_FILE_BYTES = 2_000_000;   // 生成物怪物不进池子

export interface ScanEntry {
  /** repo 相对、posix 分隔。 */
  path: string;
  /** 字节数，用作均衡权重。 */
  size: number;
}

export function isSourceFile(name: string): boolean {
  const ext = extname(name).toLowerCase();
  if (BINARY_EXT.has(ext)) return false;
  if (ext === '') return false;        // 无扩展名的（Makefile/Dockerfile）单独判断
  return SOURCE_EXT.has(ext);
}

/** IO */
export async function scanFiles(repo: string, roots: string[]): Promise<ScanEntry[]> {
  const out: ScanEntry[] = [];
  const seen = new Set<string>();

  async function walk(rel: string): Promise<void> {
    let entries: Dirent[];
    try {
      entries = await readdir(join(repo, rel), { withFileTypes: true });
    } catch {
      return;                                  // 权限/消失 → 跳过，不中断
    }
    // 稳定顺序：文件名的 code-unit 序，保证同一仓库两次扫描结果字节一致
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const e of entries) {
      const childRel = rel === '' ? e.name : `${rel}/${e.name}`;
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        await walk(childRel);
        continue;
      }
      if (!e.isSymbolicLink() && !e.isFile()) continue;
      if (!isSourceFile(e.name)) continue;

      const st = await stat(join(repo, childRel)).catch(() => null);
      if (!st || !st.isFile()) continue;        // 断链的 symlink
      if (st.size > MAX_FILE_BYTES) continue;
      if (seen.has(childRel)) continue;
      seen.add(childRel);
      out.push({ path: childRel, size: st.size });
    }
  }

  for (const r of roots.length > 0 ? roots : ['']) {
    await walk(r.replace(/^\.?\//, '').replace(/\/$/, ''));
  }
  return out;
}
```

> **对称性要求**：`scanFiles` 必须对同一份工作树产生**逐字节相同**的数组。
> 所以 `readdir` 后显式排序 —— 文件系统返回顺序在 ext4/APFS/NTFS 上都不一样，
> 不排序会让同一任务在两次 `hire` 里得到不同的计划，`plan.json` 也就失去可复现性。

#### 4.1.2 glob 编译（`PURE`）

```ts
/**
 * 极简 glob：`**`（任意层）、`*`（不跨 /）、`?`（单字符）。
 * 只服务 locked 列表和 --only，不做完整 gitignore 语义。
 */
export function globToRegExp(glob: string): RegExp {
  let out = '^';
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i]!;
    if (ch === '*') {
      if (glob[i + 1] === '*') {
        // '**/' 吃掉任意前缀目录；'**' 结尾吃掉任意后缀
        if (glob[i + 2] === '/') { out += '(?:.*/)?'; i += 2; }
        else { out += '.*'; i += 1; }
      } else {
        out += '[^/]*';
      }
    } else if (ch === '?') {
      out += '[^/]';
    } else if ('\\^$.|+()[]{}'.includes(ch)) {
      out += '\\' + ch;
    } else {
      out += ch;
    }
  }
  return new RegExp(out + '$');
}

/** 预编译：不要在 matchesAny 内部重复 new RegExp（100 worker × 300 文件 × 14 glob = 42 万次编译）。 */
export class GlobSet {
  private readonly res: RegExp[];
  private readonly bases: RegExp[];
  constructor(globs: readonly string[]) {
    this.res = globs.map(globToRegExp);
    // 同时对"裸文件名"匹配，这样 locked 里写 'package.json' 能命中 packages/a/package.json
    this.bases = globs.filter((g) => !g.includes('/')).map(globToRegExp);
  }
  test(file: string): boolean {
    if (this.res.some((r) => r.test(file))) return true;
    const base = file.slice(file.lastIndexOf('/') + 1);
    return this.bases.some((r) => r.test(base));
  }
}
```

#### 4.1.3 task token 打分（`PURE`）

```ts
const STOP = new Set(`
the a an and or for to of in on with by from as is are be been being
add fix make update improve increase reduce remove delete cover test tests
write new all our this that it we you please should must need want
src lib app pkg packages code file files module modules function functions
`.trim().split(/\s+/));

export function taskTokens(task: string): string[] {
  const raw = task.toLowerCase().split(/[^a-z0-9_./-]+/);
  const out = new Set<string>();
  for (let t of raw) {
    t = t.replace(/^[./-]+|[./-]+$/g, '');
    if (t.length < 3) continue;
    if (STOP.has(t)) continue;
    out.add(t);
    // `src/auth/` 这类带路径的 token，额外拆出最后一段作为 stem 线索
    if (t.includes('/')) {
      const last = t.split('/').filter(Boolean).pop();
      if (last && last.length >= 3 && !STOP.has(last)) out.add(last);
    }
  }
  return [...out].sort();
}

/**
 * 相关度：越高说明"任务点名了这个文件/模块"。
 * 权重刻意做成整数，便于单元测试断言精确值。
 */
export function relevance(file: string, tokens: readonly string[]): number {
  if (tokens.length === 0) return 0;
  const lower = file.toLowerCase();
  const base = lower.slice(lower.lastIndexOf('/') + 1);
  const stem = base.includes('.') ? base.slice(0, base.lastIndexOf('.')) : base;
  const dirs = lower.split('/').slice(0, -1);

  let score = 0;
  for (const t of tokens) {
    if (stem === t) score += 8;                       // foo.ts  ← "foo"
    else if (base === `${t}.ts` || base === `${t}.js`) score += 7;
    else if (stem.includes(t)) score += 4;            // auth_controller ← "auth"
    else if (dirs.includes(t)) score += 5;            // src/auth/x.ts ← "auth"
    else if (lower.includes(`/${t}/`)) score += 3;
    else if (lower.startsWith(`${t}/`)) score += 3;
    else if (lower.includes(t)) score += 1;           // 兜底：弱信号
  }
  return score;
}
```

**打分权重为什么是这一套整数**：
`stem === t`（8 分）> `base === t.ext`（7 分）> `dirs.includes(t)`（5 分）> `stem.includes(t)`（4 分）> 弱包含（1 分）。
理由：任务文本里出现的词，出现在**文件名主干**上比出现在**目录名**上更可能指同一个东西
（`auth.ts` 是"auth 模块"，`src/auth/` 是"auth 目录下的所有东西"），而"出现在路径任意位置"几乎没信息量。
这是可测试的：`relevance('src/auth/token.ts', ['auth']) === 5`。

#### 4.1.4 目录聚合 + 贪心均衡（`PURE`）

```ts
export interface SplitPlan {
  assignments: string[][];    // 每 worker 一个数组，repo 相对路径，已排序
  weights: number[];          // 与 assignments 对齐，便于测试均衡度
  lockedFiles: string[];
  indivisible: boolean;
  /** 机器可读的原因码，report/doctor/测试都依赖它。 */
  reason?: 'one-unit' | 'too-few-files' | 'dominated-group' | 'single-dir';
  notes: string[];
}

export interface SplitInput {
  files: ScanEntry[];
  workers: number;
  task: string;
  locked: readonly string[];
  only?: readonly string[];
  /** 聚合深度：1 = 顶层目录，2 = 两级。 */
  groupDepth: number;
}

const MAX_WEIGHT = 200;  // 5MB 的大文件别把均衡算歪

export function planSplit(input: SplitInput): SplitPlan {
  const notes: string[] = [];
  const n = Math.max(1, Math.floor(input.workers));
  const lockedSet = new GlobSet(input.locked);

  const lockedFiles = input.files.filter((f) => lockedSet.test(f.path)).map((f) => f.path);
  let pool = input.files.filter((f) => !lockedSet.test(f.path));

  // ── 步骤 0：--only 收窄 ──
  if (input.only && input.only.length > 0) {
    const onlySet = new GlobSet(input.only.map((o) => o.replace(/\/$/, '') + '/**'));
    const prefix = input.only.map((o) => o.replace(/\/$/, ''));
    const kept = pool.filter((f) =>
      onlySet.test(f.path) || prefix.some((p) => f.path === p || f.path.startsWith(p + '/')));
    if (kept.length === 0) {
      return { assignments: [], weights: [], lockedFiles, indivisible: true, reason: 'too-few-files',
               notes: [`--only matched 0 files (looked for: ${input.only.join(', ')})`] };
    }
    pool = kept;
    notes.push(`restricted to ${kept.length} file(s) by --only`);
  }

  // ── 步骤 1：文件数硬闸门 ──
  if (pool.length < n) {
    return { assignments: [], weights: [], lockedFiles, indivisible: true, reason: 'too-few-files',
             notes: [`only ${pool.length} assignable file(s) for ${n} worker(s)`] };
  }

  // ── 步骤 2：按 groupDepth 聚合成"不可分的单元" ──
  // 为什么按目录而不是按文件：import 关系高度局部化，同目录的文件几乎总是一起改；
  // 把 src/a/x.ts 给 w1、src/a/y.ts 给 w2，等于人为制造合并冲突。
  const groups = new Map<string, ScanEntry[]>();
  const keyOf = (p: string): string => {
    const parts = p.split('/');
    if (parts.length === 1) return '.';                       // 仓库根文件
    const dir = parts.slice(0, Math.min(input.groupDepth, parts.length - 1));
    return dir.join('/');
  };
  for (const f of pool) {
    const k = keyOf(f.path);
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(f);
  }

  // ── 步骤 3：单目录统治检测（"这活切不开"的第一种形态）──
  const totalWeight = pool.reduce((a, f) => a + Math.min(MAX_WEIGHT, Math.max(1, Math.round(f.size / 1024))), 0);
  const ranked = [...groups.entries()]
    .map(([k, fs]) => ({
      key: k,
      files: fs,
      weight: fs.reduce((a, f) => a + Math.min(MAX_WEIGHT, Math.max(1, Math.round(f.size / 1024))), 0),
    }))
    .sort((a, b) => b.weight - a.weight || (a.key < b.key ? -1 : 1));

  const top = ranked[0]!;
  if (groups.size === 1) {
    notes.push(`every assignable file lives under \`${top.key === '.' ? '<repo root>' : top.key}\``);
    return { assignments: [], weights: [], lockedFiles, indivisible: true, reason: 'single-dir',
             notes: [...notes, `1 coherent unit available, asked for ${n}`] };
  }
  if (top.weight / totalWeight > 0.7 && n > 1) {
    notes.push(`\`${top.key}\` holds ${Math.round((top.weight / totalWeight) * 100)}% of the work`);
    return { assignments: [], weights: [], lockedFiles, indivisible: true, reason: 'dominated-group',
             notes: [...notes, `splitting it would hand two agents overlapping imports`] };
  }

  // ── 步骤 4：贪心均衡（largest group → 当前最空的 bin）──
  const bins: { files: string[]; weight: number }[] = Array.from({ length: n }, () => ({ files: [], weight: 0 }));
  for (const g of ranked) {
    // 找最空的 bin；平手取编号最小，保证确定性
    let target = 0;
    for (let i = 1; i < n; i++) if (bins[i]!.weight < bins[target]!.weight) target = i;
    for (const f of g.files) bins[target]!.files.push(f.path);
    bins[target]!.weight += g.weight;
  }

  // ── 步骤 5：任务相关度再平衡（让"任务点名的模块"分散到不同 worker）──
  // 这不是为了均衡，是为了让 4 个 worker 不都在做同一件事 —— brief 说 v1 不拆任务，
  // 但至少不该把任务提到的所有文件塞进一个 worker。
  const tokens = taskTokens(input.task);
  if (tokens.length > 0) {
    const hotBins = new Set<number>();
    for (let i = 0; i < bins.length; i++) {
      const hot = bins[i]!.files.reduce((a, p) => a + relevance(p, tokens), 0);
      if (hot > 0) hotBins.add(i);
    }
    if (hotBins.size === 1 && n > 1) {
      const only = [...hotBins][0]!;
      const movable = bins[only]!.files
        .map((p) => ({ p, s: relevance(p, tokens) }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s);
      if (movable.length > 1) {
        // 把相关度最低的一半搬到最空的另一个 bin
        const half = movable.slice(Math.ceil(movable.length / 2));
        const dest = bins.reduce((best, b, i) => (i !== only && b.weight < bins[best]!.weight ? i : best), (only + 1) % n);
        for (const { p } of half) {
          bins[only]!.files = bins[only]!.files.filter((x) => x !== p);
          bins[dest]!.files.push(p);
        }
        notes.push(`task tokens touched only one worker; moved ${half.length} file(s) to worker-${dest + 1}`);
      }
    }
  }

  // ── 步骤 6：丢空 bin（诚实：n 个 worker 不一定能凑出来）──
  const nonEmpty = bins.filter((b) => b.files.length > 0);
  if (nonEmpty.length < n) {
    notes.push(`only ${nonEmpty.length} coherent unit(s) available; asked for ${n}`);
  }

  // ── 步骤 7：确定性收尾 ──
  const assignments = nonEmpty.map((b) => b.files.sort());
  const weights = nonEmpty.map((b) => b.weight);
  return {
    assignments,
    weights,
    lockedFiles,
    indivisible: nonEmpty.length < n,
    reason: nonEmpty.length < n ? 'one-unit' : undefined,
    notes,
  };
}
```

**均衡度指标**（测试用，不对外）：

```ts
/** 0 = 完美均衡，>0.35 视为切分质量不合格（§10 的断言阈值）。 */
export function imbalance(weights: readonly number[]): number {
  if (weights.length <= 1) return 0;
  const max = Math.max(...weights);
  const min = Math.min(...weights);
  const mean = weights.reduce((a, b) => a + b, 0) / weights.length;
  return mean === 0 ? 0 : (max - min) / (2 * mean);
}
```

**三个反直觉决策，逐个解释**：

1. **权重用字节数，不用文件数**。
   一个 4000 行的 `legacy.ts` 和一个 20 行的 `index.ts` 算一个文件，会让某个 worker 开局就落后 200 倍。
   字节数是 `stat` 免费给的，是 LOC 的单调代理，且不需要读文件内容（读内容 = 切分变成 IO 密集，`hire` 从 200ms 变 3s）。
   **代价**：压缩过的大文件会失真 —— 用 `MAX_WEIGHT = 200` 削顶，副作用可接受。

2. **按目录聚合，不按 import graph**。
   brief §3.4 写的是"按 import graph + 目录边界"，但 v1 **只做目录边界**。
   理由：解析 import graph 需要为 20 种语言写解析器，或者引入一个编译器前端 —— 与"零运行时依赖"直接冲突。
   而目录边界对 90% 的仓库是 import 局部性的一个保序近似：同一目录内互相 import 的概率远高于跨目录。
   **这是有意的能力降级，必须在 README 的"不是什么"清单里写明。**

3. **相关度再平衡（步骤 5）只在"只有一个 bin 命中任务"时触发**。
   为什么不做全局最优分配：那需要知道"任务到底要干什么"，而 v1 明确不拆任务。
   唯一可接受的最小干预是"别把被点名的模块全塞给一个工人"，因为那会让另外 3 个 worker 无事可做 ——
   而"无事可做的 worker"仍然会消耗 token 去"探索"，是最贵的一种失败。

#### 4.1.5 不可分检测（三种形态 + 对应文案）

| `reason` | 触发 | 用户可见文案（不许软化） |
|---|---|---|
| `too-few-files` | `pool.length < n` 或 `--only` 命中 0 | `only 3 assignable file(s) for 4 worker(s)` |
| `single-dir` | 全部分配文件在同一目录 | `every assignable file lives under \`src/auth\`` |
| `dominated-group` | 最大组权重 > 70% | `\`src/core\` holds 84% of the work` |
| `one-unit` | 非空 bin 数 < n（聚合后组数不够） | `only 2 coherent unit(s) available; asked for 4` |

**关键行为**：`indivisible === true` 时 `hire` **必须退出 3 并且不建任何 worktree**。
不许"降级为 1 个 worker 继续跑" —— 静默降级会让用户以为并行发生了。

### 4.2 越界检测（`src/core/guard.ts`）

**前置事实（必须理解，否则会写错整个模块）**：

`git diff` **看不到未跟踪文件**。所以 guard 的输入只能是**已提交的 diff**：

```ts
git diff --name-status -z <baseCommit>..HEAD
```

这个集合正好等于 worker 的"合并单元" —— 未提交的东西既不会被 guard 检查，也不会被 merge 带走，
所以它对用户是**无害**的。这条必须在代码注释里写死，否则将来一定有人给它加 `--others` 然后引入一堆噪音。

**`-z` 是必须的**：路径里有空格、`"`、`\`、非 ASCII 时，默认输出是带引号的 C 风格转义，解析会错。
`-z` 给出 NUL 分隔的原始字节。

```ts
export type ChangeStatus = 'A' | 'M' | 'D' | 'R' | 'C' | 'T' | 'U';

export interface Change {
  status: ChangeStatus;
  /** 新路径（D 时是旧路径）。repo 相对，posix。 */
  path: string;
  /** 仅 R/C 有：被改名前/被复制的源路径。 */
  from?: string;
}

/** IO：解析 `git diff --name-status -z` 的字节流。 */
export function parseNameStatusZ(buf: string): Change[] {
  const parts = buf.split('\0');
  const out: Change[] = [];
  for (let i = 0; i < parts.length; i++) {
    const code = parts[i];
    if (!code) continue;
    const letter = code[0] as ChangeStatus;
    if (letter === 'R' || letter === 'C') {
      const from = parts[++i];
      const to = parts[++i];
      if (from && to) out.push({ status: letter, from, path: to });
    } else {
      const p = parts[++i];
      if (p) out.push({ status: letter, path: p });
    }
  }
  return out;
}
```

```ts
export interface GuardInput {
  /** worker 被分配的文件（repo 相对）。 */
  assigned: readonly string[];
  /** hire 时冻结的 locked 快照。 */
  locked: readonly string[];
  /** 已提交的变更。 */
  changes: readonly Change[];
  /** 允许在 assigned 目录下新建文件的深度（见 §2.1 newFileDirDepth）。 */
  newFileDirDepth: number;
  /** 额外的"允许新文件"前缀（例如测试夹具目录）。 */
  allowNewUnder?: readonly string[];
}

export interface GuardVerdict {
  ok: boolean;
  /** 越界（改了没分配的既有文件 / 越深度的新文件 / 越界的删除）。 */
  violations: string[];
  /** 触碰 locked，单列：它永远是 fatal，且优先级高于 violations。 */
  lockedTouched: string[];
  /** 被豁免的变更，写进报告让人知道"守卫放过了什么"。 */
  exempted: { path: string; why: 'new-in-assigned-dir' | 'allowed-prefix' }[];
  reason: string;
}

function dirOf(p: string): string {
  const i = p.lastIndexOf('/');
  return i === -1 ? '.' : p.slice(0, i);
}

function depthOf(p: string): number {
  return p.split('/').length - 1;   // 'a.ts' → 0, 'a/b.ts' → 1
}

/** PURE */
export function guard(input: GuardInput): GuardVerdict {
  const assigned = new Set(input.assigned);
  const assignedDirs = new Set(input.assigned.map(dirOf));
  const lockedSet = new GlobSet(input.locked);
  const allowSet = new GlobSet((input.allowNewUnder ?? []).map((p) => p.replace(/\/$/, '') + '/**'));

  const violations: string[] = [];
  const lockedTouched: string[] = [];
  const exempted: GuardVerdict['exempted'] = [];

  for (const c of input.changes) {
    // ── 规则 1：locked 优先，任何形态的触碰都是 fatal ──
    // 为什么先判 locked：locked 是全局不变量，与 assigned 无关。
    // 若后判，会出现"既 assigned 又 locked"时给出互相矛盾的结论（A 说不 ok、B 说 ok）。
    const touchedByLock = [c.path, ...(c.from ? [c.from] : [])];
    if (touchedByLock.some((p) => lockedSet.test(p))) {
      lockedTouched.push(c.path);
      continue;
    }

    // ── 规则 2：删除 = 对 existing 文件的破坏，按 assigned 判定 ──
    if (c.status === 'D') {
      if (!assigned.has(c.path)) violations.push(c.path);
      continue;
    }

    // ── 规则 3：rename 的两端都要在 assigned 内 ──
    if (c.status === 'R') {
      if (!assigned.has(c.path) || (c.from !== undefined && !assigned.has(c.from))) {
        violations.push(c.path);
      }
      continue;
    }

    // ── 规则 4：正常改动 ──
    if (assigned.has(c.path)) continue;

    // ── 规则 5：新增文件豁免 ──
    // 三个条件同时成立才豁免：
    //   a) 状态是 A（新增，不是修改别人的文件）
    //   b) 落在某个 assigned 目录内，且该目录不是仓库根
    //   c) 深度不超过 newFileDirDepth
    // 为什么要求 a：只豁免"它自己造的东西"，不豁免"它改了别人的东西"。
    // 为什么排除 '.'：assigned 里只要有根目录文件，'.' 就会进 assignedDirs，
    //   而"拥有仓库根目录"等于"拥有全仓库" —— 这是必须堵死的后门。
    if (c.status === 'A') {
      if (allowSet.test(c.path)) {
        exempted.push({ path: c.path, why: 'allowed-prefix' });
        continue;
      }
      const d = dirOf(c.path);
      const depthOk = depthOf(c.path) - depthOf(d === '.' ? '' : d) <= input.newFileDirDepth;
      if (d !== '.' && assignedDirs.has(d) && depthOk) {
        exempted.push({ path: c.path, why: 'new-in-assigned-dir' });
        continue;
      }
    }

    violations.push(c.path);
  }

  if (lockedTouched.length > 0) {
    return { ok: false, violations, lockedTouched, exempted,
             reason: `touched locked file(s): ${lockedTouched.join(', ')}` };
  }
  if (violations.length > 0) {
    return { ok: false, violations, lockedTouched, exempted,
             reason: `changed ${violations.length} file(s) outside assignment` };
  }
  return { ok: true, violations, lockedTouched, exempted, reason: 'within assignment' };
}
```

**必须存在的边界用例**（§10 要求全部覆盖）：

| 用例 | `changes` | 期望 |
|---|---|---|
| 只改 assigned | `M src/auth/a.ts` | `ok` |
| 改同目录未分配文件 | `M src/auth/b.ts` | **violation**（参考实现会放过，这是 bug） |
| 在 assigned 目录新建 | `A src/auth/new.test.ts` | `ok` + exempted |
| 在 assigned 子目录新建 | `A src/auth/deep/new.ts`（depth 2） | violation（超 `newFileDirDepth=1`） |
| 在仓库根新建 | `A scripts/x.ts` 且 assigned 含根文件 | violation（`. !== '.'`） |
| 触碰 locked（即使 assigned） | `M .shift/config.json` | `ok=false` + `lockedTouched` |
| 删除 assigned | `D src/auth/a.ts` | `ok` |
| 删除未分配 | `D src/http/x.ts` | violation |
| rename 两端都在 | `R src/auth/a.ts → src/auth/b.ts` | `ok`（b 需在 assigned 或豁免） |
| rename 源在界外 | `R src/http/x.ts → src/auth/x.ts` | violation |
| 空 diff | `[]` | `ok` |

### 4.3 并发调度（`src/core/runner.ts`）

#### 4.3.1 信号量（`PURE`，可单测）

```ts
export class Semaphore {
  private permits: number;
  private readonly waiters: (() => void)[] = [];

  constructor(permits: number) {
    if (!Number.isInteger(permits) || permits < 1) throw new ShiftError(`invalid concurrency: ${permits}`);
    this.permits = permits;
  }

  /** 立即拿；拿不到时挂起，直到有 release。永不 reject。 */
  acquire(): Promise<void> {
    if (this.permits > 0) { this.permits--; return Promise.resolve(); }
    return new Promise<void>((resolve) => this.waiters.push(resolve));
  }

  release(): void {
    const next = this.waiters.shift();
    if (next) next();               // 直接把名额转交，permits 不增
    else this.permits++;
  }

  get available(): number { return this.permits; }
  get queued(): number { return this.waiters.length; }
}
```

**为什么手写而不是用 `Promise.all` 分批**：`Promise.all` 会等最慢的那个，形成"波浪式"并发 ——
4 个 worker 里 1 个卡住，另外 3 个名额就空着。信号量是"谁先完谁先补位"，这才是工位模型。

#### 4.3.2 主循环

```ts
export interface RunOptions {
  repo: string;
  session: Session;
  workers: Worker[];
  cfg: ShiftConfig;
  signal: AbortSignal;              // Ctrl-C / control/stop 触发
  onEvent: (e: RunEvent) => void;   // TUI 或 NDJSON 消费者
}

export async function runShift(opts: RunOptions): Promise<RunSummary> {
  const { cfg, session } = opts;
  const sem = new Semaphore(cfg.concurrency);
  const budget = new BudgetFuse(cfg, session);
  const inflight = new Map<string, SpawnHandle>();
  const pending = opts.workers.filter((w) => w.status === 'queued');
  const results: RunSummary['workers'] = [];

  const tasks = pending.map(async (w) => {
    // 派遣前再问一次预算：预算检查必须发生在"承诺花钱"之前
    if (budget.shouldStopDispatch()) {
      await saveWorker(opts.repo, { ...w, status: 'queued', error: 'not dispatched: budget' });
      return;
    }
    await sem.acquire();
    try {
      if (opts.signal.aborted) return;
      await runOneWorker(opts, w, inflight, budget);
    } finally {
      sem.release();
    }
  });

  // 预算轮询与 abort 竞速：谁先触发谁赢
  const stopSettled = Promise.allSettled(tasks);
  const ticker = setInterval(async () => {
    if (await budget.evaluate(opts.repo, opts.workers)) {
      opts.onEvent({ t: 'budget.tripped', spentUsd: budget.spent(), capUsd: cfg.budgetUsd });
      if (!cfg.budgetSoftStop) await killAll(inflight, 'budget');
    }
    await pollControlFiles(opts.repo, session.id, inflight);
  }, cfg.budgetPollMs);

  try { await stopSettled; } finally { clearInterval(ticker); }
  return { workers: results, stopped: opts.signal.aborted };
}
```

#### 4.3.3 单个 worker

```ts
async function runOneWorker(
  opts: RunOptions, w: Worker,
  inflight: Map<string, SpawnHandle>, budget: BudgetFuse,
): Promise<void> {
  const { repo, session, cfg } = opts;
  const wdir = workerDir(repo, session.id, w.id);
  await mkdir(wdir, { recursive: true });

  const logPath = path.join(wdir, 'log.txt');
  const log = createWriteStream(logPath, { flags: 'a' });

  // prompt 走 stdin 的 harness（custom）用这段
  const promptText = w.prompt;
  const inv = await resolveInvocation(cfg.agent, promptText, w.worktree);

  const startedAt = new Date().toISOString();
  w = { ...w, status: 'running', startedAt, attempts: (w.attempts ?? 0) + 1 };
  await saveWorker(repo, w);
  opts.onEvent({ t: 'worker.start', w: w.id, pid: undefined, cmd: inv.display });

  const handle = spawnStreaming(inv.bin, inv.args, {
    cwd: w.worktree,
    logFile: log,
    maxLogBytes: cfg.maxLogBytes,          // 见 §4.3.4
    stdin: inv.via === 'stdin' ? promptText : undefined,
    env: {
      ...process.env,
      // 让 harness 知道自己在被机器调度（也方便用户在自己的脚本里分支）
      SHIFT_SESSION: session.id,
      SHIFT_WORKER: w.id,
      SHIFT_BASE_COMMIT: w.baseCommit,
      // 关键：禁掉一切"问我一下"的行为
      CI: '1',
      NONINTERACTIVE: '1',
      TERM: 'dumb',
    },
  });
  inflight.set(w.id, handle);
  await saveWorker(repo, { ...w, pid: handle.pid });

  const { code, signal } = await handle.done;
  inflight.delete(w.id);
  await new Promise<void>((r) => log.end(r));   // 等日志落完再采测量值

  await finishWorker(opts, w, { code, signal }, Math.max(0, cfg.settleMs));
}
```

**`TERM=dumb` 与 `CI=1` 是必须的**：多数 CLI 在 `TERM=dumb` 时关闭 spinner / 进度条 / 光标控制，
否则 `log.txt` 会塞满 `\r` 和 ANSI 重绘序列，`shift logs` 无法阅读，且文件体积上涨 5–10 倍。
`CI=1` 则让一部分工具（含 aider）放弃"要不要更新版本"之类的询问。

#### 4.3.4 日志流式落盘（含背压与上限）

```ts
export interface SpawnOptions {
  cwd: string;
  env?: NodeJS.ProcessEnv;
  logFile?: WriteStream;
  /** 超过这个字节数后停止写日志并记一条截断标记。默认 256MB。 */
  maxLogBytes?: number;
  stdin?: string;
}

export interface SpawnHandle {
  pid: number | undefined;
  done: Promise<{ code: number; signal: NodeJS.Signals | null }>;
  kill: (signal?: NodeJS.Signals) => Promise<void>;
  alive: () => boolean;
}

export function spawnStreaming(cmd: string, args: string[], o: SpawnOptions): SpawnHandle {
  const maxBytes = o.maxLogBytes ?? 256 * 1024 * 1024;
  let written = 0;
  let truncated = false;

  const child = spawn(cmd, args, {
    cwd: o.cwd,
    env: o.env ?? process.env,
    shell: false,                 // 见 §11.3：永远 true 的 shell 是注入面
    windowsHide: true,
    stdio: [o.stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    // 注意：这里刻意不设 detached（§8.6）
  });

  const pump = (src: NodeJS.ReadableStream) => {
    src.on('data', (b: Buffer) => {
      if (!o.logFile || truncated) return;
      if (written + b.length > maxBytes) {
        truncated = true;
        o.logFile.write(`\n[shift] log truncated at ${maxBytes} bytes\n`);
        return;
      }
      written += b.length;
      // 背压：write 返回 false 时暂停可读流，drain 后恢复。
      // 没有这段，一个吐 500MB 的 agent 会把 supervisor 的 RSS 顶到几百 MB 然后 OOM。
      if (!o.logFile.write(b)) {
        src.pause();
        o.logFile.once('drain', () => src.resume());
      }
    });
  };
  if (child.stdout) pump(child.stdout);
  if (child.stderr) pump(child.stderr);
  if (o.stdin !== undefined && child.stdin) child.stdin.end(o.stdin);

  const done = new Promise<{ code: number; signal: NodeJS.Signals | null }>((resolve) => {
    child.on('close', (code, signal) => resolve({ code: code ?? 1, signal }));
    child.on('error', (err) => {
      o.logFile?.write(`\n[shift] spawn error: ${err.message}\n`);
      resolve({ code: 127, signal: null });
    });
  });

  return {
    pid: child.pid,
    done,
    alive: () => child.exitCode === null && child.signalCode === null,
    kill: (sig = 'SIGTERM') => killTree(child, sig),
  };
}
```

**为什么 stdout 和 stderr 混进同一个文件**：用户看 `shift logs` 时想看的是**时序**。
分开存会出现"它先报了错再改了文件"这种因果在文件里对不上。
代价：无法按流过滤 —— 用 `--raw` 时在行首加 `[out]`/`[err]` 前缀来补偿（默认关闭，因为多数 harness 的 stderr 只是进度）。

**256MB 上限的理由**：Claude Code issue #63601 记录过 3 天 5.2MB 的 jsonl；但那是 jsonl 不是终端输出。
真正会让日志爆炸的是 agent 反复 `cat` 大文件或跑 `--verbose` 测试。256MB 足够覆盖正常一夜，
同时保证"4 个 worker 一起失控"也只吃掉 1GB 磁盘。

### 4.4 预算熔断（`src/core/telemetry.ts` + `BudgetFuse`）

#### 4.4.1 成本来源（三条路，按可靠性排序）

| 来源 | 适用 | 怎么拿 | 精度 |
|---|---|---|---|
| `harness` | `claude -p --output-format json` | 结果 JSON 的 `total_cost_usd` | 客户端估算，非账单（官方文档明确说明） |
| `tokens` | `codex exec --json`、以及任何能吐 usage 的 | `turn.completed` 的 usage × `config.agent.price` | 取决于单价表，`[需实测]` |
| `none` | `aider`、`gemini`、`custom` | 拿不到 | 记 0，report 标 `cost unavailable` |

**为什么不从日志里刮成本**：日志是给人看的文本流，格式随 harness 版本漂移。
把预算熔断建立在一个会变的文本格式上，等于让"钱"这个约束依赖别人家的排版。

**为什么 `total_cost_usd` 只能当参考**：Anthropic 自己的文档写着它是本地 price table 算出来的估算，
会因模型不识别、价格变动、账单规则而漂移。所以：
- 熔断用它（宁可早停）
- report 里必须标注 `estimate`
- 不许在任何地方把它写成"你的账单"

#### 4.4.2 解析（`PURE` 部分必须可单测）

```ts
/** PURE：从 claude 的单行 JSON 结果里取成本。 */
export function parseClaudeResult(stdout: string): {
  costUsd: number; turns: number; ok: boolean; denials: number; sessionId?: string;
} | null {
  const line = stdout.trim().split('\n').filter(Boolean).pop();
  if (!line) return null;
  try {
    const j = JSON.parse(line) as Record<string, unknown>;
    if (j['type'] !== 'result') return null;
    return {
      costUsd: typeof j['total_cost_usd'] === 'number' ? (j['total_cost_usd'] as number) : 0,
      turns: typeof j['num_turns'] === 'number' ? (j['num_turns'] as number) : 0,
      ok: j['is_error'] !== true && j['subtype'] === 'success',
      denials: Array.isArray(j['permission_denials']) ? (j['permission_denials'] as unknown[]).length : 0,
      sessionId: typeof j['session_id'] === 'string' ? (j['session_id'] as string) : undefined,
    };
  } catch {
    return null;
  }
}

/** PURE：从 codex 的 JSONL 里累加 usage（可能有多轮）。 */
export function parseCodexUsage(jsonl: string): {
  inputTokens: number; cachedInputTokens: number; outputTokens: number; reasoningTokens: number;
} | null {
  let any = false;
  const acc = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, reasoningTokens: 0 };
  for (const line of jsonl.split('\n')) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line) as Record<string, unknown>;
      if (e['type'] !== 'turn.completed') continue;
      const u = e['usage'] as Record<string, number> | undefined;
      if (!u) continue;
      any = true;
      acc.inputTokens += Number(u['input_tokens'] ?? 0);
      acc.cachedInputTokens += Number(u['cached_input_tokens'] ?? 0);
      acc.outputTokens += Number(u['output_tokens'] ?? 0);
      acc.reasoningTokens += Number(u['reasoning_output_tokens'] ?? 0);
    } catch { /* 半行/非 JSON → 跳过 */ }
  }
  return any ? acc : null;
}

/** PURE：tokens → USD。缺单价时返回 0，绝不用"猜的单价"。 */
export function costFromTokens(u: Worker['usage'], p?: AgentSpec['price']): number {
  if (!u || !p) return 0;
  const fresh = Math.max(0, u.inputTokens - u.cachedInputTokens);
  return (fresh / 1e6) * p.inputPerM
       + (u.cachedInputTokens / 1e6) * p.cachedInputPerM
       + ((u.outputTokens + u.reasoningTokens) / 1e6) * p.outputPerM;
}
```

#### 4.4.3 熔断器

```ts
export class BudgetFuse {
  private readonly capUsd: number;
  private readonly pollMs: number;
  /** 已结算成本（来自已结束 worker 的 result.json）。 */
  private settled = 0;
  /** 最近一次采样时间，用于估算在跑 worker 的消耗速率。 */
  private lastSampleAt = Date.now();
  private lastTotal = 0;
  /** USD/秒 的滑动速率。 */
  private rate = 0;

  constructor(private readonly cfg: ShiftConfig, private readonly session: Session) {
    this.capUsd = cfg.budgetUsd > 0 ? cfg.budgetUsd : Infinity;
    this.pollMs = cfg.budgetPollMs;
  }

  spent(): number { return this.settled + this.estimatedInflight(); }

  /**
   * 在跑 worker 的成本估算。
   * 为什么必须估：harness 只在**结束时**吐成本，而 4 个 worker 同时在跑时，
   * 你随时可能已经花掉了 3 个 worker 的钱却一分钱都不知道。
   * 估算用"已观测速率 × 在跑时长"，速率来自上一轮的 settled 增量。
   * 承认误差：这是估算，可能低估（首轮拿不到速率时 rate=0）。
   */
  estimatedInflight(): number {
    const runningMs = this.runningMs();
    return (this.rate / 1000) * runningMs;
  }

  private runningMs(): number { return Date.now() - this.runStart; }
  private runStart = Date.now();

  shouldStopDispatch(): boolean {
    // 90% 就开始拦新活：派遣是"瞬时成本承诺"，等真到 100% 再拦就已经超了
    return this.spent() >= this.capUsd * 0.9;
  }

  /** IO：重新采样已结束 worker 的 result.json，更新 settled 与 rate。 */
  async evaluate(repo: string, workers: readonly Worker[]): Promise<boolean> {
    let total = 0;
    for (const w of workers) {
      const r = await readJsonIfValid<{ costUsd?: number }>(
        path.join(workerDir(repo, this.session.id, w.id), 'result.json'));
      total += typeof r?.costUsd === 'number' ? r.costUsd : 0;
    }
    const now = Date.now();
    const dt = (now - this.lastSampleAt) / 1000;
    if (dt >= 0.5) {
      const delta = total - this.lastTotal;
      if (delta > 0) this.rate = this.rate === 0 ? delta / dt : this.rate * 0.7 + (delta / dt) * 0.3;
      this.lastSampleAt = now;
      this.lastTotal = total;
    }
    this.settled = total;
    return this.spent() >= this.capUsd;
  }
}
```

**熔断动作（必须全部实现，顺序固定）**：

```
1. 写 events.ndjson: {"t":"budget.tripped","spent":X,"cap":Y,"at":iso}
2. 停止派遣：不再 acquire 新的 permit（shouldStopDispatch 返回 true 之后 dispatch 直接跳过）
3. budgetSoftStop=false（默认）：
     a. 对每个在跑 worker 调 killTree（SIGTERM → 3s → SIGKILL/taskkill /F）
     b. status = 'killed', killReason = 'budget'
     c. 保留它们已经 commit 的工作（branch 不动）
4. budgetSoftStop=true：
     只做 2，等它们自然收敛，最多等 perWorkerLimitMinutes
5. saveSession({ status:'aborted' })
6. 退出码 4
```

**为什么不回滚已花的钱对应的工作**：预算熔断的目标是**止损**，不是惩罚。
已完成的 commit 是沉没成本换来的资产，丢掉它等于双重损失。
（这与"越界就辞退"不同：越界是**信任问题**，处理方式是丢 branch；超预算是**资源问题**，处理方式是停手。）

### 4.5 逐小时遥测（`HourBucket`）

#### 4.5.1 桶的原点与宽度

```ts
/** PURE：把 commit 时间戳分桶。t0 = session.startedAt 的 epoch 秒。 */
export function bucketOf(commitEpochSec: number, t0EpochSec: number, bucketHours: number, maxHour: number): number {
  const width = Math.max(1, bucketHours) * 3600;
  const raw = Math.floor((commitEpochSec - t0EpochSec) / width);
  if (raw < 0) return 0;                 // 时钟回拨/未来 commit → 归 0，不丢数据
  return Math.min(raw, maxHour);
}

export function maxHourOf(cfg: ShiftConfig): number {
  return Math.max(0, Math.floor(cfg.limitMinutes / 60) - 1);
}
```

**为什么 t0 用 `session.startedAt` 而不是每个 worker 自己的开始时间**：
悬崖曲线的横轴是"自主小时数"，是**团队级**的 X 轴。如果每个 worker 用自己的 t0，
4 个 worker 的"第 3 小时"落在墙钟上不同的时刻，曲线就无法叠加，也无法和"你睡了 7 小时"对齐。
**代价**：晚派遣的 worker 的第一个桶是"残缺"的。缓解：`Worker.hourBuckets[i].hour` 是绝对小时，
report 另外算一份"worker 内相对小时"的曲线用于单兵分析（`report --per-worker`）。

#### 4.5.2 一次调用拿全时间线（关键性能决策）

```ts
export interface CommitRecord {
  sha: string;
  epochSec: number;
  subject: string;
  files: string[];        // 该 commit 改动的文件
  added: number;
  removed: number;
}

/**
 * IO：一次 git 调用拿全部 commit + numstat + subject。
 * 为什么不用 `git log --format=%ct` + `git show --numstat` 循环：
 *   100 个 commit × 2 次 spawn = 200 次进程创建，Windows 上每次 15~40ms ⇒ 3~8 秒。
 *   一次 parse 是 30ms。
 *
 * 用 \x01 做记录分隔符（commit 头），\x02 做字段分隔。
 * 理由：这两个字节不可能出现在 `%s` 里（git 会拒绝含 \x01 的 commit message）。
 */
export async function readTimeline(dir: string, base: string): Promise<CommitRecord[]> {
  const fmt = '%x01%H%x02%ct%x02%s';
  const r = await exec('git', [
    '-c', 'core.quotePath=false',
    'log', '--reverse', '--no-merges', `--format=${fmt}`, '--numstat', '-z',
    `${base}..HEAD`,
  ], { cwd: dir });
  if (r.code !== 0) return [];
  return parseTimeline(r.stdout);
}

/** PURE：解析上面的输出。必须有单测，输入样本见 §10。 */
export function parseTimeline(raw: string): CommitRecord[] {
  const out: CommitRecord[] = [];
  for (const chunk of raw.split('\x01')) {
    if (!chunk.trim()) continue;
    const headerEnd = chunk.indexOf('\0');          // -z 让 numstat 行以 NUL 分隔
    const headPart = headerEnd === -1 ? chunk : chunk.slice(0, headerEnd);
    const rest = headerEnd === -1 ? '' : chunk.slice(headerEnd + 1);

    const [sha, ct, ...subjParts] = headPart.split('\x02');
    if (!sha) continue;
    let added = 0, removed = 0;
    const files: string[] = [];
    for (const line of rest.split('\0')) {
      const t = line.trim();
      if (!t) continue;
      const m = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(t);
      if (!m) continue;
      if (m[1] !== '-') added += Number(m[1]);
      if (m[2] !== '-') removed += Number(m[2]);
      files.push(m[3]!);
    }
    out.push({
      sha,
      epochSec: Number(ct) || 0,
      subject: subjLines(subjParts),
      files,
      added,
      removed,
    });
  }
  return out;
}
```

#### 4.5.3 桶聚合（`PURE`）

```ts
const REVERT_RE = /^revert\b|\brevert(?:ing|ed)?\b|^undo\b|\brollback\b|revert(?:ing)? (?:my|the|its) (?:own )?(?:change|work)/i;

export function buildBuckets(
  timeline: readonly CommitRecord[],
  t0EpochSec: number,
  cfg: ShiftConfig,
): { buckets: HourBucket[]; reverts: number; churnRatio: number; churned: { file: string; edits: number }[] } {
  const maxHour = maxHourOf(cfg);
  const buckets: HourBucket[] = Array.from({ length: maxHour + 1 }, (_, h) => ({
    hour: h, commits: 0, reverts: 0, filesTouched: 0, addedLines: 0, removedLines: 0,
    repeatedEdits: 0, netLines: 0,
  }));

  // 每个桶内的"文件 → 被几个 commit 碰过"
  const perBucket = new Map<number, Map<string, number>>();
  const globalCount = new Map<string, number>();
  let reverts = 0;

  for (const c of timeline) {
    const h = bucketOf(c.epochSec, t0EpochSec, cfg.bucketHours, maxHour);
    const b = buckets[h]!;
    b.commits++;
    b.addedLines += c.added;
    b.removedLines += c.removed;

    const seen = new Set<string>();
    for (const f of c.files) {
      globalCount.set(f, (globalCount.get(f) ?? 0) + 1);
      if (seen.has(f)) continue;          // 同一 commit 内改同一文件只算一次
      seen.add(f);
      b.filesTouched++;

      const m = perBucket.get(h) ?? perBucket.set(h, new Map()).get(h)!;
      const prev = m.get(f) ?? 0;
      if (prev === 1) b.repeatedEdits++;   // 第二次碰它 ⇒ 一次"重复编辑"
      m.set(f, prev + 1);
    }

    if (REVERT_RE.test(c.subject)) { b.reverts++; reverts++; }
  }

  for (const b of buckets) b.netLines = b.addedLines - b.removedLines;

  // churn: 同一文件在 >= churnThreshold 个 commit 里出现
  const churned = [...globalCount.entries()]
    .filter(([, n]) => n >= cfg.churnThreshold)
    .map(([file, edits]) => ({ file, edits }))
    .sort((a, b) => b.edits - a.edits || (a.file < b.file ? -1 : 1));

  // churnRatio: 有多少比例的 commit 是"回头改已经改过的文件"
  const seenFiles = new Set<string>();
  let revisits = 0;
  for (const c of timeline) {
    const revisitsThis = c.files.some((f) => seenFiles.has(f));
    if (revisitsThis) revisits++;
    for (const f of c.files) seenFiles.add(f);
  }
  const churnRatio = timeline.length === 0 ? 0 : revisits / timeline.length;

  return { buckets, reverts, churnRatio, churned };
}
```

**为什么 `repeatedEdits` 用"桶内第二次触碰"计数，而不是 `edits - 1`**：
我们要的信号是"在**这一小时内**它是否在同一个文件上反复折腾"。
跨小时的重复是正常迭代（晚上改 A，凌晨再改 A），同小时内的重复才是"在转圈"。
这个区分让曲线在第 4 小时的拐点更锐利 —— 这正是 brief 要量化的东西。

### 4.6 合并（`src/core/merge.ts`）

```ts
export interface MergeOutcome {
  worker: string;
  guard: GuardVerdict;
  status: 'merged' | 'refused' | 'conflicted' | 'test-red' | 'skipped';
  mergeCommit?: string;
  conflicts: string[];
  testExit?: number;
  message: string;
}

export async function mergeWorkers(opts: {
  repo: string; session: Session; workers: Worker[]; cfg: ShiftConfig;
  noTest?: boolean; abortOnConflict?: boolean; dryRun?: boolean; json?: boolean;
}): Promise<{ outcomes: MergeOutcome[]; exitCode: number }> {
  const { repo, session, cfg } = opts;

  // ── 0. base 漂移检查 ──
  // 为什么：所有 worker 的测试结果是"基于 baseCommit 这个树"成立的。
  // base 被别人推了 3 个 commit 之后，那些测试结果不再代表合并后的树。
  const tip = await headCommit(repo, cfg.baseBranch);
  if (tip !== session.baseCommit) {
    throw new ShiftError(
      `${cfg.baseBranch} moved since this shift started`,
      `shift base ${session.baseCommit.slice(0, 8)} → now ${tip.slice(0, 8)}\n` +
      `  Re-run with --allow-base-drift if you know what you are doing.`,
    );
  }
  await assertClean(repo);       // base 上有未提交改动 ⇒ 不许合

  // ── 1. 排序：按结束时间，早的先进 ──
  // 理由：先完成的 worker 大概率是"更简单的改动"，先落地它们能让后面的冲突面更小。
  const list = [...opts.workers].sort((a, b) => (a.endedAt ?? '').localeCompare(b.endedAt ?? ''));

  const outcomes: MergeOutcome[] = [];
  let blocked = false;

  for (const w of list) {
    // ── 2. guard 重算（不信缓存）──
    const changes = parseNameStatusZ(
      (await exec('git', ['diff', '--name-status', '-z', `${w.baseCommit}..${w.branch}`], { cwd: repo })).stdout);
    const verdict = guard({
      assigned: w.files, locked: w.lockedSnapshot, changes,
      newFileDirDepth: cfg.newFileDirDepth,
    });
    await writeJsonAtomic(path.join(workerDir(repo, session.id, w.id), 'guard.json'), verdict);

    if (!verdict.ok) {
      outcomes.push({ worker: w.id, guard: verdict, status: 'refused', conflicts: [],
                      message: verdict.reason });
      blocked = true;
      continue;                              // 辞退：不合，但也不停别人
    }

    // ── 3. 脏 worktree 拒绝 ──
    // 未提交的改动既不在 branch 上也不在 guard 里；合并它等于绕过守卫。
    const dirty = (await exec('git', ['status', '--porcelain'], { cwd: w.worktree })).stdout.trim();
    if (dirty && !opts.dryRun) {
      outcomes.push({ worker: w.id, guard: verdict, status: 'refused', conflicts: [],
                      message: `worktree has uncommitted changes (${dirty.split('\n').length} file(s)); commit them or drop the worker` });
      blocked = true;
      continue;
    }

    if (opts.dryRun) {
      // git merge-tree --write-tree 需要 git >= 2.38
      const t = await exec('git', ['merge-tree', '--write-tree', cfg.baseBranch, w.branch], { cwd: repo });
      const conflicted = t.code !== 0;
      outcomes.push({ worker: w.id, guard: verdict, status: conflicted ? 'conflicted' : 'merged',
                      conflicts: conflicted ? t.stdout.split('\n').filter((l) => l.includes('\t')) : [],
                      message: conflicted ? 'would conflict' : 'clean merge' });
      continue;
    }

    // ── 4. checkout base + merge --no-ff ──
    const r = await mergeBranch(repo, w.branch, cfg.baseBranch);   // 见 §5.5
    if (!r.ok) {
      const stillConflicted = r.conflicts.length > 0;
      if (stillConflicted) {
        if (opts.abortOnConflict) await abortMerge(repo);
        outcomes.push({ worker: w.id, guard: verdict, status: 'conflicted', conflicts: r.conflicts,
                        message: r.message });
        blocked = true;
        if (opts.abortOnConflict) continue;
        break;                                  // 默认：停下来，把树留给人类
      }
      // 非冲突失败（钩子、权限、磁盘）→ 归类为 refused
      outcomes.push({ worker: w.id, guard: verdict, status: 'refused', conflicts: [],
                      message: r.message });
      blocked = true;
      continue;
    }

    const mergeCommit = await headCommit(repo);
    session.mergeCommitShas = [...(session.mergeCommitShas ?? []), mergeCommit];

    // ── 5. 在 base 上跑测试 ──
    if (!opts.noTest && cfg.testCommand.trim() !== '') {
      const t = await runTest(repo, cfg);       // §5.6
      await writeFile(path.join(workerDir(repo, session.id, w.id), 'test.log'), t.output, 'utf8');
      if (t.code !== 0) {
        outcomes.push({ worker: w.id, guard: verdict, status: 'test-red', mergeCommit,
                        conflicts: [], testExit: t.code, message: tail(t.output, 4) });
        if (cfg.revertOnRed) {
          await exec('git', ['revert', '-m', '1', '--no-edit', mergeCommit], { cwd: repo });
          outcomes.push({ worker: w.id, guard: verdict, status: 'refused', mergeCommit,
                          conflicts: [], message: 'reverted: tests red' });
        }
        continue;                                // 测试红不算 blocked：后面的 worker 可能是干净的
      }
    }

    outcomes.push({ worker: w.id, guard: verdict, status: 'merged', mergeCommit,
                    conflicts: [], message: 'merged' });
  }

  await saveSession(repo, session);
  return { outcomes, exitCode: exitCodeFor(outcomes, blocked) };
}

function exitCodeFor(o: readonly MergeOutcome[], blocked: boolean): number {
  if (o.some((x) => x.status === 'conflicted')) return 5;
  if (o.some((x) => x.status === 'refused' && x.guard.lockedTouched.length + x.guard.violations.length > 0)) return 6;
  if (o.some((x) => x.status === 'test-red')) return 7;
  return 0;
}
```

**四个反直觉决策**：

1. **默认"第一个冲突就停"，而不是跳过继续合。**
   理由：中间状态的工作区（mid-merge）只有一个，不能被下一个 merge 覆盖。
   要继续得先 `git merge --abort`，那是人的决定。`--abort-on-conflict` 把"abort + 继续"做成显式选项。

2. **测试在 base 上跑，不在 worker 的 worktree 上跑。**
   理由：worker 的 worktree 里跑绿，不代表合进 base 之后是绿的（别人改了它依赖的东西）。
   **代价**：每个 worker 合完都跑一遍测试，8 个 worker × 15 分钟测试 = 2 小时。
   缓解：`--no-test` + 只在最后一个 worker 之后跑一次（`shift merge --all --test-once`，v1.1）。

3. **guard 在 merge 时**重算**，不信 `worker.json` 里的 `strayFiles`。**
   理由：`hire` 到现在，用户在中间可能改了 `config.json` 的 locked；更重要的是，
   guard 必须对着**即将被合并的那个 diff**判定，而不是对着"上次判定时的 diff"。

4. **`--revert-on-red` 默认关闭。**
   理由：`git revert -m 1` 会在 base 上留下一个 revert commit，把历史搞脏。
   而"测试红"经常是**测试本身**的问题（flaky），自动 revert 会让好代码消失。
   默认让红着、让人看，比自动清理更诚实。

---
## 5. Git 操作序列

**总原则**：每个命令的 git 调用序列是**固定顺序**，且每一步都声明"失败了怎么办"。
不允许出现"抛异常就走"的隐式回滚 —— 用户醒来时磁盘状态必须能被 `git status` 解释清楚。

### 5.1 `shift init`

```
 1. git rev-parse --is-inside-work-tree
      失败 → 退出 3 "not a git repository"
 2. git rev-parse --abbrev-ref HEAD
      失败（detached HEAD）→ 退出 3 "you are in detached HEAD; checkout a branch first"
 3. git rev-parse --verify --quiet refs/heads/<baseBranch>
      失败 → 退出 3 "base branch <base> does not exist"
 4. git rev-parse HEAD                                → baseline.commit
 5. git --version                                     → baseline.gitVersion
 6. git help -c                                       → baseline.supportsLongpaths = /core\.longpaths/
 7. git config --get core.symlinks                    → baseline.symlinks（Windows 常为 false）
 8. git config --get core.longpaths                   → baseline.longpaths
 9. git worktree list --porcelain                      → 探测 worktree 可用性 + 找孤儿
10. [--fix 或首次] git config core.longpaths true
11. [rerere] git config rerere.enabled true
12. [rerere] git config rerere.autoUpdate true
13. 写 .shift/config.json / .shift/baseline.json（原子写）
14. 追加 .gitignore（幂等）
```

**失败回滚**：第 1–9 步全是只读，无回滚。
第 10–12 步改的是**本地** git config（`.git/config`，不随仓库分发）。
若第 13 步失败 → 已写的 config 保留（无害），退出 1。
若第 14 步失败 → 打印"请手动把这两行加进 .gitignore"，退出 0（不阻塞）。

**为什么 `core.longpaths` 写进仓库本地 config 而不是 `--global`**：
`--global` 是改用户的机器，一个 CLI 不该在没被要求时动它。`--local` 跟着仓库走，且 `shift doctor` 能复检。
**为什么 symlinks 只探测不修改**：Windows 上把 `core.symlinks` 改 true 会让 checkout 出真实的符号链接文件，
没有 Developer Mode 权限时 checkout 直接失败 —— 这是"帮倒忙"的经典案例。

### 5.2 `shift hire`

```
 1. git status --porcelain
     非空且无 --allow-dirty → 退出 3（打印前 5 行脏文件）
 2. git rev-parse HEAD                                → baseCommit（冻结）
 3. git rev-parse --abbrev-ref HEAD                   → 只用于提示
 4. planSplit(...)（纯本地扫描，无 git）
     抛错 / indivisible → 退出 3（**此时磁盘零改动**）
 5. mkdir -p .shift/sessions/<id>/workers/<w>/
 6. 对每个 worker（串行）：
    6a. git worktree list --porcelain                 → 找同 branch 的活 worktree
        若找到 → git worktree remove --force <thatPath>；再 prune
    6b. rm -rf .shift-worktrees/<w>                   （git 会拒绝已存在的目录）
    6c. git worktree prune
    6d. git rev-parse --verify --quiet refs/heads/<branch>
        存在 → git branch -D <branch>   （丢弃上次残留，见下"为什么不 --force"）
    6e. git worktree add -b <branch> .shift-worktrees/<w> <baseCommit>
        失败 → 回滚：删掉已建的所有 worktree（6f 的逆），退出 1（见矩阵 E-WT-3）
    6f. git -C .shift-worktrees/<w> rev-parse HEAD
        必须 === baseCommit，否则回滚退出 1（说明 branch 起点不对）
 7. git worktree list --porcelain                      → 断言 N 个新增条目
 8. 写 prompt.md / worker.json / session.json / plan.json
```

**为什么不用 `git worktree add --force <dir> <branch>` 复用分支（参考实现的做法）**：
本地实测证明 `--force` 会让**两个活着的 worktree 指向同一个 branch**（exit 0，无警告）：

```
$ git worktree add -b feat1 ../wt1      → ok
$ git worktree add --force ../wt5 feat1 → ok      ← 两个 worktree 都在 feat1 上
```

两个 agent 提交到同一 branch 时，它们会互相 rebase 掉对方的 commit，`worker.json` 里的
`commits`/`addedLines` 全是错的，merge 时会拿到一个"混合体"。这是**静默数据损坏**。
所以策略是"每个 (session, worker) 分支唯一；发现残留就删掉重建"，用 `git branch -D` 而不是 `--force`。

**为什么 6a→6f 必须串行**：`git worktree add` 会写 `.git/worktrees/<id>/` 与 `refs/heads/<branch>`（两个文件锁）。
并发 add 是否安全 `[需实测]`；在钉死之前一律串行（4 个 worker × 200ms = 0.8s，对 `hire` 的体感无影响）。

### 5.3 `shift run`（运行期 git 调用）

运行期 git 调用必须**极省**（每秒都在跑），且全部带超时。

| 时机 | 命令 | 用途 | 频率 |
|---|---|---|---|
| 派遣后 | `git -C <wt> rev-parse HEAD` | 确认 worktree 可用 | 每 worker 1 次 |
| 轮询 | `git -C <wt> rev-list --count <base>..HEAD` | TUI 上的 commit 数 | 每 10s |
| 结束 | `git -C <wt> status --porcelain` | 检测未提交（见 §6 的 `stray` 判定） | 每 worker 1 次 |
| 结束 | `git -C <wt> diff --name-status -z <base>..HEAD` | guard 输入 | 每 worker 1 次 |
| 结束 | `git -C <wt> diff --numstat -z <base>..HEAD` | 行数统计 | 每 worker 1 次 |
| 结束 | `git -C <wt> log --reverse --no-merges --format=… --numstat -z <base>..HEAD` | 时间线 | 每 worker 1 次 |

**全部带 `timeoutMs`**（默认 30s，时间线 120s）。
理由：一个被索引锁住的 git（另一个进程持 `.git/index.lock`）会让 supervisor 永久挂起。
超时后按"数据不可得"处理（保留 0），绝不让遥测杀主循环。

### 5.4 `shift kill`

```
1. 原子写 .shift/sessions/<id>/control/kill.<worker>
2. [POSIX] kill -USR2 <supervisor.pid>     （唤醒轮询，可选）
3. supervisor 侧：killTree(child, 'SIGTERM')
     3a. POSIX: process.kill(-pid, 'SIGTERM')
     3b. Windows: taskkill /PID <pid> /T /F
     3c. 等 3s；仍活 → SIGKILL / taskkill /F
4. 不碰 git（branch 与 worktree 保留）
5. [--prune-branch] git branch -D <branch>
```

### 5.5 `shift merge`（含 rerere 的双趟逻辑）

```
 0. git rev-parse <base>                              → 与 session.baseCommit 比较
 1. git status --porcelain                             → base 必须干净
 2. 对每个 worker（按 endedAt 升序）：
    2a. git diff --name-status -z <baseCommit>..<branch>     → guard 输入
    2b. git -C <wt> status --porcelain                       → 脏则拒绝
    2c. [--dry-run] git merge-tree --write-tree <base> <branch>    （git ≥ 2.38）
    2d. git checkout <base>
        失败 → 记录，继续下一个（checkout 失败是仓库级问题）
    2e. git merge --no-ff --no-edit <branch>
        exit 0                → 成功，取 HEAD 作 mergeCommit
        exit != 0 且 U 非空    → 冲突（见 2f）
        exit != 0 且 U 为空    → 检查 rerere 是否已解决（见下）
    2f. git diff --name-only --diff-filter=U -z
        非空 → 真冲突：
                [--abort-on-conflict] git merge --abort  → 继续下一个
                [默认]           保留 mid-merge 状态，break
        空   → rerere 已暂存解决方案：git commit --no-edit
    2g. [测试] 在 base 上跑 cfg.testCommand
        非零 → [revertOnRed] git revert -m 1 --no-edit <mergeCommit>
 3. 汇总写 session.json（mergeCommitShas）
```

#### 5.5.1 rerere 的坑（已实测，必须实现这段）

`rerere.enabled=true` + `rerere.autoUpdate=true` 时，**第二次遇到同一个冲突**：

```
$ git merge --no-ff --no-edit B
Auto-merging f.txt
CONFLICT (content): Merge conflict in f.txt
Automatic merge failed; fix conflicts and then commit the result.
Staged 'f.txt' using previous resolution.
$ echo $?
1
$ git diff --name-only --diff-filter=U
              ← 空
$ cat f.txt
AAA
line2
#resolved     ← 已经是我们上次手工解决的内容
```

**结论**：`git merge` **仍然退出 1**，但索引里已经**没有未解决路径**，工作区是最终内容。
任何"看退出码就 abort"的自动化，都会把一次已经成功的合并丢掉。

所以 merge 的判定必须是：

```ts
if (r.code !== 0) {
  const unmerged = await exec('git', ['diff', '--name-only', '--diff-filter=U', '-z'], { cwd: repo });
  if (unmerged.stdout.trim() === '') {
    // rerere 已解决：补一个 merge commit 就完事
    const c = await exec('git', ['commit', '--no-edit'], { cwd: repo });
    if (c.code === 0) return { ok: true, conflicts: [], message: 'resolved by rerere' };
  }
  return { ok: false, conflicts: splitZ(unmerged.stdout), message: r.stderr };
}
```

**rerere 的能力边界（必须在文档里说清，否则用户会以为冲突自动化了）**：

- 只重放**已经记录过的、内容完全相同的**冲突块。第一次冲突永远要人解决。
- 记录在 `.git/rr-cache/`，是本地的、不随仓库分发的。换台机器就没了。
- 对"两边都新增了同名函数"这类冲突，rerere 会记录你的解决方式并重放 —— 这**可能**是错的，
  因为第二次的上下文可能不同。所以 `--revert-on-red` 之后跑测试是必须的补偿手段。

### 5.6 `shift clean`

```
1. git worktree list --porcelain                      → 找出 .shift-worktrees/* 条目
2. 对每个：git worktree remove --force <path>
             失败 → rm -rf <path>（兜底），继续
3. git worktree prune
4. [--branches] git for-each-ref --format='%(refname:short)' 'refs/heads/<prefix>/*'
5. [--branches] git branch -D <each>
6. [--sessions] rm -rf .shift/sessions/<each>
7. [--all 一起] rm -rf .shift-worktrees
```

**`git worktree remove` 失败时为什么直接 `rm -rf`**：
`worktree remove` 在没有权限/文件被占用（Windows 上杀软扫描刚写的文件很常见）时会失败，
而目录留着就是垃圾。`rm -rf` + 后续 `prune` 是 git 官方认可的恢复路径
（实测：目录被手工删掉后，git 报 `is a missing but already registered worktree; use 'add -f' to override, or 'prune'`，
`prune` 之后一切正常）。

---

## 6. 状态机

### 6.1 Worker 状态转移图

```
                    ┌─────────────────────────────────────────────┐
                    │                                             │
                    │            hire 创建（emptyWorker）          │
                    ▼                                             │
              ┌──────────┐                                        │
       ┌──────│  queued  │◄──────────────┐                        │
       │      └────┬─────┘               │                        │
       │           │                     │ resume: 未派遣的保持    │
       │           │ T1                  │                        │
       │           ▼                     │                        │
       │      ┌──────────┐               │                        │
       │      │ running  │───────────────┘                        │
       │      └──┬─┬─┬─┬─┘  T7 (resume 时判定为孤儿→failed)        │
       │         │ │ │ │                                          │
       │   T2    │ │ │ T4                                         │
       │  ┌──────┘ │ └──────────┐                                 │
       │  ▼        │ T3         ▼                                 │
       │ ┌──────┐  │      ┌──────────┐                            │
       │ │ done │  │      │  stray   │                            │
       │ └──┬───┘  │      └────┬─────┘                            │
       │    │      │           │                                  │
       │    │      ▼ T5        │ T6                               │
       │    │ ┌──────────┐     │                                  │
       │    │ │  failed  │     │                                  │
       │    │ └──────────┘     │                                  │
       │    │                  ▼                                  │
       │    │            ┌──────────┐                             │
       │    └───────────►│  killed  │◄──── T8 (user/budget/timeout)│
       │                 └──────────┘                             │
       │                                                          │
       └──────────────────────────────────────────────────────────┘
                    （只有 --resume 会回到 queued）
```

### 6.2 每条转移的触发条件

| # | from → to | 触发条件（全部必须成立） | 副作用 |
|---|---|---|---|
| **T1** | `queued` → `running` | ①拿到信号量 permit ②`budget.shouldStopDispatch() === false` ③`control/stop` 不存在 ④spawn 成功并拿到 pid | 写 `startedAt`、`pid`、`attempts++`、追加 `events.ndjson` |
| **T2** | `running` → `done` | ①子进程退出码 == 0 ②`git status --porcelain` 为空（无未提交） ③`guard().ok === true` | 采集 `commits`/`addedLines`/`hourBuckets`/`costUsd`，写 `result.json`、`churn.json` |
| **T3** | `running` → `stray` | ①退出码 == 0 但 `guard().ok === false`，**或** ②退出码 == 0 但 worktree 有未提交改动（见下） | 记 `strayFiles`/`lockedTouched`；branch **保留**但 `merge` 会拒绝 |
| **T4** | `running` → `killed` | `killWorker()` 被调用，且 `killReason ∈ {budget, user, shutdown, timeout}` | 记 `endedAt`、`killReason`、`exitSignal`；仍采集已 commit 的工作 |
| **T5** | `running` → `failed` | ①退出码 != 0 且不是被我们杀的 ②spawn error（ENOENT） ③机器可读结果里 `is_error === true` | 记 `error`（stderr 末 20 行）、`exitCode` |
| **T6** | `stray` → `killed` | 用户显式 `shift kill <w>`（`--prune-branch` 时同时删 branch） | 同 T4 |
| **T7** | `running` → `failed` | `--resume` 启动时发现 `supervisor.pid` 不存在或进程已死，且 `status === 'running'` | `error='orphan: supervisor died'`、`killReason='orphan'` |
| **T8** | `killed` → `queued` | `shift run --resume --only <w>`（显式重跑） | `attempts++`，保留历史 `hourBuckets` 追加而非覆盖 |

### 6.3 状态的判定顺序（不能乱）

```ts
/** 子进程退出后，按这个顺序判定最终状态。顺序错了会得到不同的结论。 */
export function classifyOutcome(input: {
  exitCode: number;
  wasKilled: boolean;
  killReason?: KillReason;
  guard: GuardVerdict;
  dirty: string[];          // git status --porcelain 的行
  harnessIsError: boolean;  // 从 result.json 解析
}): { status: WorkerStatus; killReason?: KillReason; error?: string } {
  // 1. 我们杀的 → killed。即使它同时"失败"，我们的意图优先。
  if (input.wasKilled) return { status: 'killed', killReason: input.killReason ?? 'user' };

  // 2. 进程失败 → failed（无论 diff 多好，它没跑完）
  if (input.exitCode !== 0 || input.harnessIsError) return { status: 'failed' };

  // 3. 有未提交改动 → stray（未提交 = 不可合并 = 交付不完整）
  if (input.dirty.length > 0) return { status: 'stray' };

  // 4. 越界 → stray
  if (!input.guard.ok) return { status: 'stray' };

  // 5. 干净完成
  return { status: 'done' };
}
```

**为什么 `dirty` 判成 `stray` 而不是 `done`**：
未提交的改动是一个**交接失败** —— 它做了活但没交付。
按 brief §3.4 的语义，`stray` 的含义是"结果不可接受"，而"没提交"正是不接受的理由之一。
把它归到 `failed` 也不对：它没崩，只是没做完最后一厘米。`stray` 的文案是"越界/未交付"，恰好覆盖两种。

**为什么"我们杀的"优先于"它失败了"**：
`killWorker` 会因为预算/超时/关机触发，此时子进程大概率以非零码退出（信号）。
若先判退出码，所有被熔断杀掉的 worker 都会被记成 `failed`，report 的"失败率"就变成了"我们主动停了几次"。

### 6.4 `--resume` 的迁移表

| 磁盘上的状态 | 额外条件 | 迁移到 | 理由 |
|---|---|---|---|
| `running` | `pid` 还活着 且 `pid` 的 cmdline 含该 worker 的 worktree 路径 | 保持 `running`，接管 | 上一代 supervisor 被 Ctrl-C 但子进程没死 |
| `running` | `pid` 死了 / 不存在 | `failed`（`orphan`） | 它已经不可能完成了 |
| `running` | `pid` 存在但被 OS 复用给了别的进程 | `failed`（`orphan`） | 用 cmdline 比对来识别 pid 复用 `[需实测]` 各平台可行性 |
| `queued` | — | 保持 `queued` | 继续派 |
| `done` / `stray` / `failed` | — | 保持不变 | 不重跑（重跑要 `--only` 显式要求） |
| `killed` | — | 保持不变 | 同上 |

**pid 复用的检测**（POSIX `/proc`、Windows 走 `tasklist`）：
```ts
async function pidLooksLike(path: string, pid: number, marker: string): Promise<boolean> {
  try {
    if (process.platform === 'linux') {
      const cmd = await readFile(`/proc/${pid}/cmdline`, 'utf8');
      return cmd.includes(marker);          // marker = worktree 绝对路径
    }
    if (process.platform === 'darwin') {
      const r = await exec('ps', ['-o', 'command=', '-p', String(pid)]);
      return r.code === 0 && r.stdout.includes(marker);
    }
    const r = await exec('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH']);
    return r.code === 0 && r.stdout.includes(String(pid));   // Windows 拿不到 cmdline，只能弱校验
  } catch { return false; }
}
```
Windows 分支只做了弱校验（拿不到命令行），所以 Windows 上 `--resume` 对"pid 复用"会误判为存活。
**缓解**：Windows 上额外要求 `startedAt` 距今 < `limitMinutes + 10min`，否则一律 `orphan`。

---

## 7. 错误处理矩阵

**列含义**：
- **检测点**：代码里哪个位置发现它（便于写测试和埋点）。
- **用户可见消息**：必须逐字实现，不许改写（这是产品语言的一部分）。
- **自动恢复**：`none` = 直接报错退出；其余为自动动作，失败则降级为 `none`。

| ID | 错误 | 检测点 | 用户可见消息 | 自动恢复动作 |
|---|---|---|---|---|
| **E-GIT-1** | 不是 git 仓库 | `init`/`hire` 的 `rev-parse --is-inside-work-tree` | `shift: not a git repository`<br>`  cd into a repo, or git init` | none（退出 3） |
| **E-GIT-2** | git 太旧 | `init` 解析 `git --version` < 2.20 | `shift: git 2.20+ required (found 2.17.1)`<br>`  worktree list --porcelain landed in 2.20` | none（退出 3） |
| **E-GIT-3** | 工作树脏 | `hire`/`merge` 的 `status --porcelain` | `shift: working tree is dirty (7 files)`<br>`  commit or stash first, or pass --allow-dirty`<br>`    M src/a.ts`<br>`    ?? scratch.txt`（最多 5 行） | none（退出 3） |
| **E-GIT-4** | base 分支不存在 | `init`/`hire` 的 `rev-parse --verify` | `shift: base branch \`main\` does not exist`<br>`  branches here: master, develop` | none（退出 3） |
| **E-GIT-5** | base 在 shift 期间被推动 | `merge` 的 tip 比对 | `shift: main moved since this shift started`<br>`  shift base 4f2c1ab → now 9d3e770`<br>`  re-run with --allow-base-drift if you know what you are doing` | none（退出 3） |
| **E-WT-1** | worktree 路径过长（Windows） | `hire` 的 `worktree add`，stderr 含 `Filename too long` | `shift: worktree path is too long for Windows`<br>`  .shift-worktrees/worker-1 → 268 chars (limit ~215)`<br>`  git config core.longpaths true   # already tried`<br>`  move the repo shallower, e.g. C:\code\<repo>` | 尝试 ①`git config core.longpaths true` ②重试一次 ③仍失败 → 退出 3 |
| **E-WT-2** | worktree 路径过长（`$GIT_DIR too big`） | 同上，stderr 含 `'$GIT_DIR' too big` | 同 E-WT-1 但附加：`` `  note: core.longpaths does not help past ~215 chars on git for windows` `` | none（退出 3）—— **实测 `core.longpaths=true` 在这种情况下无效** |
| **E-WT-3** | 分支已被别的活 worktree 占用 | `hire` 的 `worktree list --porcelain` 比对 | `shift: branch \`shift/…/worker-1\` is checked out at`<br>`  .shift-worktrees/worker-1 (still alive)`<br>`  removing it before recreating` | ①`git worktree remove --force <path>` ②`prune` ③`branch -D` ④重试 add |
| **E-WT-4** | 目录已存在但不是 worktree | `worktree add` 报 `already exists` | `shift: .shift-worktrees/worker-1 exists and is not a worktree`<br>`  removing it` | `rm -rf` 该目录 → 重试一次 |
| **E-WT-5** | 目录被手工删了但 git 还记着 | `worktree add` 报 `is a missing but already registered worktree` | `shift: stale worktree registration for .shift-worktrees/worker-1`<br>`  pruning` | `git worktree prune` → 重试一次 |
| **E-WT-6** | worktree add 中途失败（第 2 个开始） | `hire` 的第 6e 步 | `shift: could not create worktree for worker-2`<br>`  rolled back 1 worktree(s); nothing was written` | 反向删除已建的 worktree + `branch -D` + `prune` → 退出 1 |
| **E-SP-1** | 可分配文件不足 | `planSplit` 返回 `reason='too-few-files'` | 见 §3.2 的"诚实拒绝"块 | none（退出 3） |
| **E-SP-2** | 全在一个目录 | `planSplit` 返回 `reason='single-dir'` | 同上，第二行改 `every assignable file lives under \`src/auth\`` | none（退出 3） |
| **E-SP-3** | 一个目录占 70%+ | `reason='dominated-group'` | 同上，第二行改 `\`src/core\` holds 84% of the work` | none（退出 3） |
| **E-AG-1** | PATH 上没 harness | `detectAgents()` 全 false | `shift: no coding agent found on PATH`<br>`  looked for: claude, codex, aider, gemini`<br>`  shift init --agent custom --agent-bin ./scripts/my-agent.sh` | none（`run` 退出 3） |
| **E-AG-2** | spawn ENOENT | `spawnStreaming` 的 `error` 事件 | `shift: cannot run \`claude\`: ENOENT`<br>`  is it installed and on PATH?` | 标记该 worker `failed`，继续其他 worker |
| **E-AG-3** | harness 弹权限询问后卡住 | 运行期"无输出超过 `idleTimeoutMs`（默认 180s）" | `worker-2: no output for 180s — the agent is probably waiting for a permission prompt`<br>`  killed; fix agent.extraArgs (claude: --permission-mode, codex: --ask-for-approval)` | `killTree` → `failed`（`error='stalled'`）+ 在 report 里单列 |
| **E-AG-4** | harness 退出码非零但 diff 完好 | `classifyOutcome` | `worker-3 exited 1 · 12 commits are on the branch anyway`<br>`  shift merge worker-3 --no-test   # to salvage` | 状态 `failed`，**branch 保留**（可救援） |
| **E-BG-1** | 预算到点 | `BudgetFuse.evaluate` | `shift: budget exhausted — $12.00 of $12.00`<br>`  stopped dispatching · killed 2 running worker(s)`<br>`  their branches are kept` | 杀在跑 worker → `aborted` → 退出 4 |
| **E-BG-2** | 单个 worker 超时 | `perWorkerLimitMinutes` 定时器 | `worker-2: hit the 120 min per-worker limit`<br>`  killed; 8 commits kept` | `killTree` → `killed`（`timeout`），继续 |
| **E-BG-3** | 成本不可得 | `result.json` 的 `costSource === 'none'` | （TUI 显示 `n/a`；report 显示 `cost unavailable`） | none —— **不许估算成 0 然后显示 $0.00**，会让人以为免费 |
| **E-MG-1** | merge 冲突 | `merge --no-ff` 非零 且 `diff-filter=U` 非空 | 见 §3.6 冲突块 | 默认停；`--abort-on-conflict` 则 abort 并继续 |
| **E-MG-2** | rerere 已解决但退出码非零 | 非零 且 `diff-filter=U` **为空** | （无感，静默成功） | `git commit --no-edit` → 视为成功（§5.5.1） |
| **E-MG-3** | worktree 有未提交改动 | `merge` 的 `status --porcelain` | `worker-4 has uncommitted changes (3 files)`<br>`  cd .shift-worktrees/worker-4 && git status`<br>`  commit them, or rm -rf the worktree to discard` | 拒绝该 worker（`refused`），继续下一个 |
| **E-MG-4** | 测试红 | `testCommand` 非零 | `worker-1: tests red after merge (exit 1)`<br>`  last lines:`<br>`    FAIL src/auth/token.test.ts › refreshes expired token`<br>`  merge commit 3f8a1c2 is on main — revert -m 1 to undo` | `revertOnRed` 时 `git revert -m 1`；否则保留（退出 7） |
| **E-MG-5** | 越界被拒 | `guard().ok === false` | 见 §3.6 的 refused 行 + 越界文件列表 | 不合，branch 保留（`--prune-branch` 可删） |
| **E-ST-1** | `worker.json` 损坏 | `readJsonIfValid` 返回 null | `shift: skipping corrupt state for worker-2`<br>`  .shift/sessions/…/worker-2/worker.json` | 视为不存在；`ls` 继续列出其他 worker |
| **E-ST-2** | `session.json` 缺失 | `loadSession` | `shift: no such session: 2026-11-03-1422`<br>`  run \`shift ls --all\` to list sessions` | none（退出 3） |
| **E-ST-3** | 残留 supervisor.pid | `run` 启动时 | `shift: another supervisor is running (pid 48312)`<br>`  shift kill --all   # or delete .shift/supervisor.pid if it is stale` | 校验 pid 存活+cmdline；确认已死则删文件继续 |
| **E-ST-4** | 磁盘写满 | 任意 `writeJsonAtomic` 的 `ENOSPC` | `shift: disk full while writing worker-3 state`<br>`  stopping; no partial files were left` | 停止派遣 + 杀在跑 → `aborted`（退回 1） |
| **E-TL-1** | git 调用超时 | `exec` 的 `timeoutMs` | `shift: git log timed out on worker-4 (120s)`<br>`  telemetry for this worker is incomplete` | 该项遥测记 0，继续（**不让遥测杀主循环**） |
| **E-TL-2** | 非 UTF-8 输出 | 解码后含 `\uFFFD` | （无感） | 保留替换字符，`events.ndjson` 记 `encoding=lossy` |
| **E-CL-1** | `clean` 时文件被占用（Windows） | `worktree remove` 非零 | `shift: could not remove .shift-worktrees/worker-2 (file in use)`<br>`  retrying after killing nothing — close your editor` | 降级 `rm -rf`；仍失败 → 记为待清理，退出 0（不阻塞） |

**错误消息的三条硬规则**：

1. **第一行说发生了什么，第二行说怎么办。** 不许出现只有第一行的错误。
2. **不许用 "Error:" 开头**。用 `shift:` 前缀。理由：用户可能在管道里混入多个工具的输出，前缀是唯一的归属标记。
3. **能给出具体路径/数字的，必须给。** `worktree path is too long` 是废话；`268 chars (limit ~215)` 是可行动的。

---
## 8. 平台约束与差异

> 本节每一条都有来源：`[docs]` = 官方文档原文，`[src]` = 上游源码，`[measured]` = 本机实测，
> `[需实测]` = 两者都没钉死，实现前必须自己跑一次。
> 实测环境：`git 2.45.2.windows.1` / Windows 11 / NTFS / `LongPathsEnabled=1` / 仓库根 45 字符。

### 8.1 三平台总表

| 维度 | macOS | Linux | Windows | 对策 |
|---|---|---|---|---|
| 路径分隔符 | `/` | `/` | `\` 也接受 `/` | 内部一律 posix，只在 `join()` 处转换 |
| 大小写敏感 | 默认**不敏感**（APFS） | 敏感 | 不敏感（NTFS） | 分支/文件名去重用小写比较 `[需实测]` |
| 符号链接 | 原生 | 原生 | 需 Developer Mode/管理员 | 只探测不修改（§5.1） |
| 进程组 | 有 | 有 | **无 POSIX 进程组** | 见 §8.7 |
| 杀进程树 | `kill(-pid)` | `kill(-pid)` | `taskkill /T /F` | 见 §8.7 |
| 路径长度 | 1024（`PATH_MAX`） | 4096 | **~215 实测天花板** | 见 §8.2 |
| 文件锁 | `flock`/`fcntl` | 同 | 强制锁语义不同 | 不用锁（§2.6） |
| 换行 | LF | LF | 仓库常配 `core.autocrlf` | 遥测只看行数，不看字节 |
| 长路径开关 | N/A | N/A | `core.longpaths` + 注册表 | 见 §8.2 |

### 8.2 `git worktree` 在 Windows 上的已知问题（重点）

#### (a) 路径长度：两个不同的失败，名字都不诚实

`[docs]` `git help -c` 在 `2.45.2.windows.1` 上确实列出了 `core.longpaths`（同时可见 `core.symlinks`），
说明这两个键是本版本 git 支持的。

`[measured]` 用同一个仓库（根 45 字符）连续试不同长度的 worktree 目标路径，结果：

| 目标路径长度 | `core.longpaths=false`（默认） | `core.longpaths=true` |
|---|---|---|
| 148 | ✅ ok | ✅ ok |
| 198 | ✅ ok | ✅ ok |
| **200** | — | ✅ ok |
| **212** | — | ✅ ok |
| **216** | — | ❌ `fatal: '$GIT_DIR' too big` |
| 228 | — | ❌ 同上 |
| 398 | — | ❌ `fatal: could not create directory of '.git/worktrees/<basename>': Invalid argument` |
| 480 | ❌ `fatal: could not create leading directories of '<path>/.git': Filename too long` | ❌ `'$GIT_DIR' too big` |

三条结论，每条都会改变实现：

1. **`core.longpaths=false`（即未设置时的默认）在 ~260 字符处死于 `Filename too long`。**
   这是"经典"的 Windows 长路径问题，修法是 `git config core.longpaths true`。
2. **但 `core.longpaths=true` 并不能救 worktree —— 它在 ~215 字符处死于 `'$GIT_DIR' too big`。**
   原因是 worktree 的 `.git` 是一个**文本文件**，内容为绝对路径
   `gitdir: C:/Users/…/r/.git/worktrees/<basename>`（`[measured]` 已确认跨盘时也是绝对路径），
   Git for Windows 在把 `$GIT_DIR` 塞进环境/缓冲区时有自己的上限。
   **所以"打开 longpaths 就好了"是错的，而错误消息（`$GIT_DIR too big`）完全没提路径长度。**
   这个上限的确切判定机制在 Git for Windows 的 C 代码里，`[需实测]`：换不同长度的仓库根重画长度梯度，
   看它是"绝对路径长度"还是"basename 长度"在起作用（本机数据只能用来说明量级，不能当公式用）。
3. **超长路径还有第三种种死法**（`could not create directory of '.git/worktrees/<basename>'`），
   因为 `.git/worktrees/` 下的目录名 = worktree 目录的 basename。**basename 太长会独立触发一次失败**。

**对策（必须实现）**：

```ts
/** PURE：Windows worktree 路径预算。返回 null 表示可用。 */
export function checkPathBudget(repoAbs: string, workerId: string): string | null {
  if (process.platform !== 'win32') return null;
  const target = `${repoAbs}\\.shift-worktrees\\${workerId}`;
  const len = target.length;                       // 只用字符数，不用 realpath（更保守）
  if (len <= 200) return null;                     // 安全区（实测 212 ok，留 12 字符余量）
  return (
    `worktree path is too long for Windows: ${len} chars (limit ~215)\n` +
    `  ${target}\n` +
    `  move the repo shallower, e.g. C:\\code\\${basename(repoAbs)}, or shorten the worker ids`
  );
}
```

- `shift init` 与 `shift hire` 都在**建目录之前**调用它 → 变成 E-WT-1 的早期失败，而不是留下半成品。
- `shift doctor` 把它作为第 4 项，附带算式 `repoLen + 2 + maxWorkerIdLen = 55 / 200`。
- **不尝试用 `\\?\` 前缀绕过**：那会让 worktree 的绝对路径与 git 记录的路径不一致，
  后续 `worktree remove` / `prune` 全部对不上，是把一个清晰错误换成一堆诡异错误。

#### (b) 盘符：跨盘**可以**，但 `.git` 里存的是绝对路径

`[measured]` 仓库在 `C:\…`，worktree 建在 `E:\…`：

```
$ git worktree add -b XD E:\…\xtest-wt
Preparing worktree (new branch 'XD')
HEAD is now at d25d926 init          → exit 0
$ cat E:\…\xtest-wt\.git
gitdir: C:/Users/freedom/AppData/Local/Temp/st-…/r/.git/worktrees/xtest-wt
```

**结论**：跨盘不是问题，**不需要**把 worktree 强行放到同一个盘。
**但绝对路径意味着**：仓库目录一旦被移动/重命名，所有 worktree 全部失效
（`.git` 里的 `gitdir:` 指向旧位置）。所以：

- `shift doctor` 第 6 项顺便校验 `.git` 文件里记录的路径是否存在。
- `shift clean` 必须能在"worktree 已失效"的情况下工作（`rm -rf` + `prune` 兜底，§5.6）。
- 文档里要写：**移动仓库前先 `shift clean`。**

#### (c) 符号链接

`[docs]` `core.symlinks` 是 git 的配置项，Windows 上通常为 `false`
（因为创建符号链接需要 `SeCreateSymbolicLinkPrivilege`，即管理员或开发者模式）。
`[measured]` 本机 `git help -c` 确认该键存在。

后果：一个含 symlink 的仓库在 Windows 上 checkout 出来是**普通文本文件**，内容为链接目标。
对这个仓库跑测试会失败，而 agent 会把这个失败当成"代码坏了"去改代码 —— 这是最坏的连锁。

`[需实测]`：`core.symlinks=false` 时，`git worktree add` 是否会在 checkout 阶段就报错，
还是静默降级为文本文件；以及 `git status` 在这种 worktree 里是否会长期显示"已修改"（脏树 → 所有 worker 变 stray）。

**对策**：`shift doctor` 检查仓库里是否有 symlink（`git ls-files -s | awk '$1=="120000"'`），
有且在 Windows 上 → 警告：`this repo has 3 symlinks; on Windows they are checked out as text and your tests may fail`。
**不自动改 `core.symlinks`**（§5.1 已解释）。

#### (d) `core.longpaths` 与注册表 `LongPathsEnabled` 的关系

`[measured]` 本机 `HKLM\SYSTEM\CurrentControlSet\Control\FileSystem\LongPathsEnabled = 1`，
但 `core.longpaths=false` 时 480 字符仍然失败。说明 **git 侧开关单独就能造成失败**，
不能假设"系统开了长路径 → git 就好了"。

`[需实测]`：`LongPathsEnabled=0` 时 `core.longpaths=true` 是否还能力挽狂澜（即 git 的 `\\?\` 内部前缀是否绕过注册表）。
这决定 `doctor` 要不要额外检查注册表。

### 8.3 `git worktree add -b` 与"分支已存在"的行为差异

`[docs]`（git-worktree 手册）：

> By default, `-b` refuses to create a new branch if it already exists. `-B` overrides this safeguard,
> resetting `<new-branch>` to `<commit-ish>`.
> By default, `add` refuses to create a new worktree when `<commit-ish>` is a branch name and is
> already checked out by another worktree, or if `<path>` is already assigned to some worktree but is missing.
> This option overrides these safeguards (`--force`).

`[measured]` 逐项验证（同一仓库连续操作）：

| # | 命令 | 实际输出 | exit |
|---|---|---|---|
| T1 | `git worktree add -b feat1 ../wt1 <sha>` | `Preparing worktree (new branch 'feat1')` / `HEAD is now at …` | `0` |
| T2 | `git worktree add -b feat1 ../wt2 <sha>` | `fatal: a branch named 'feat1' already exists` | `255` |
| T3 | `git worktree add ../wt3 feat1`（feat1 已被 wt1 签出） | `fatal: 'feat1' is already used by worktree at '…/wt1'` | `128` |
| T4 | `git worktree add -B feat1 ../wt4 <sha>` | **同上错误** —— `-B` 在"被活 worktree 占用"时**不生效** | `128` |
| T5 | `git worktree add --force ../wt5 feat1` | **成功**，于是 **wt1 与 wt5 同时在 feat1 上** | `0` |
| T6 | `rm -rf ../wt1` 后 `git worktree add ../wt1 feat1` | `fatal: '../wt1' is a missing but already registered worktree; use 'add -f' to override, or 'prune' or 'remove' to clear` | `128` |
| T7 | `git worktree prune` 后 `git worktree add ../wt1 feat1` | `fatal: 'feat1' is already used by worktree at '…/wt5'` | `128` |

**四条必须写进代码注释的结论**：

1. `-b` 对"分支已存在"是**硬失败**，exit code 是 **255**（不是 128，也不是 1）。
   任何"看退出码是否 0"的判断都对，但任何"退出码 128 = 冲突"的判断会漏掉它。
2. `-B` **不解决**"被活 worktree 占用"的问题。`-B` 只能重置一个**没人签出**的分支。
3. **`--force` 会静默造成两个 worktree 共用一个 branch**（T5，exit 0，无警告）。
   这是整份规格里最危险的 git 行为 —— 它不报错，只是让两个 agent 的 commit 混在一起。
   **实现里禁止对 `add` 使用 `--force`。**
4. 目录被删但 git 还记着时必须 `prune`（T6 → T7）。**顺序不能反**：
   先 `prune` 再 `add`；若先 `add -f`，会把一个"不存在的路径"重新注册成 worktree，状态更乱。

**`prune` 还有一个坑（T7）**：`prune` 只清"路径不存在"的注册，**不释放分支**。
所以 `hire` 的正确顺序是 §5.2 的 6a→6f：先找出占用该分支的活 worktree 并 remove，再 prune，再 `branch -D`，最后 `add -b`。

### 8.4 Claude Code 的非交互模式

`[docs]`（`code.claude.com/docs/en/cli-reference`、`/permission-modes`、`/agent-sdk/cost-tracking`、`/headless`）：

| 事实 | 原文/取值 |
|---|---|
| 非交互入口 | `--print` / `-p`：`Print response without interactive mode` |
| `--permission-mode` 取值 | `default`, `acceptEdits`, `plan`, `auto`, `dontAsk`, `bypassPermissions`，以及 `manual`（= `default` 的别名） |
| 无 prompt 的权限模式 | `--dangerously-skip-permissions` **等价于** `--permission-mode bypassPermissions` |
| 结构化输出 | `--output-format` 取值 `text` / `json` / `stream-json`（print mode only） |
| 成本能不能拿 | **能**。`--output-format json` 的响应含 `total_cost_usd` 与 per-model 成本明细 |
| 成本的权威性 | **不是账单**。官方明确：`total_cost_usd` 是客户端本地 price table 的估算，会漂移 |
| 硬预算旗标 | `--max-budget-usd <amt>`（print mode only，需 v2.1.217+）；**"Spend can pass the cap"** —— 官方自己承认会超 |
| 轮数上限 | `--max-turns <n>`（print mode only） |
| 无人值守时权限提示怎么办 | `--permission-prompts none`（v2.1.259+）：没人应答就一律 deny，而不是挂起 |
| 流式细分 | `--include-partial-messages` 需 `--print` + `--output-format stream-json` + `--verbose` |
| stdin 上限 | 管道输入上限 10MB，超了非零退出并报错 |
| JSON 结果字段（SDK 类型） | `type:"result"`, `subtype:"success"\|…`, `session_id`, `duration_ms`, `is_error`, `num_turns`, `result`, `stop_reason`, `total_cost_usd`, `usage`, `modelUsage`, `permission_denials` |

**shift 的调用形态**：

```
claude -p "<prompt>" \
       --permission-mode bypassPermissions \
       --output-format json \
       --output-format json  # ← 只出现一次，写这里是提醒：json 是必须的，否则拿不到成本
```

**推荐默认（写进 preset）**：

```ts
claude: {
  bin: 'claude',
  args: ['-p', prompt, '--permission-mode', 'bypassPermissions', '--output-format', 'json'],
  via: 'arg',
}
```

**为什么用 `bypassPermissions` 而不是 `acceptEdits`**：
`acceptEdits` 仍然会对 Bash 命令、网络访问等弹提示。在 `-p` 模式下这些提示没有 host 可应答，
结果要么挂起（我们最怕的），要么被 deny（agent 会误以为"这个命令不被允许"然后绕路）。
worker 已经在**独立的 worktree + 独立的 branch** 里，变更隔离已经承担了大部分风险（但注意：共享 `.git`，这不是安全边界，见 §平台约束）；
再加一层提示只会让自动化卡住。**这是有意的取舍，必须在 README 里明说。**

`[需实测]`：`-p` + `default` 权限模式、且没有任何 host 时，到底是**永久挂起**还是**立即 deny 并继续**。
这决定 E-AG-3（stalled 检测）的 `idleTimeoutMs` 是不是唯一防线。

`[需实测]`：进程被 `killTree` 杀掉时，已经产生的 `result.json`（含部分 `total_cost_usd`）是否还会被写出。
若能，熔断后的成本统计就是准的；若不能，被杀的 worker 成本只能靠 `estimatedInflight()` 的估算。

### 8.5 OpenAI Codex CLI 的 `codex exec`

`[src]`（`openai/codex` 仓库 `codex-rs/exec/src/cli.rs` + `codex-rs/cli/src/main.rs`，`main` 分支）：

**最重要的发现：当前的 `codex exec` 没有 `--full-auto`。**
`exec` 的参数表里与"自动"相关的是这三个：

| 旗标 | 取值 | 含义（源码 doc comment） |
|---|---|---|
| `--ask-for-approval` | `never` / `on-request` / `on-failure` / `untrusted` | 审批策略 |
| `--sandbox` | `read-only` / `workspace-write` / `danger-full-access` | 沙箱模式 |
| `--dangerously-bypass-approvals-and-sandbox` | flag | 同时关掉审批与沙箱 |

其他与 shift 直接相关的：

| 旗标 | 作用 |
|---|---|
| `--json`（别名 `--experimental-json`） | **`Print events to stdout as JSONL`** |
| `--output-last-message <FILE>` / `-o` | 把 agent 最后一条消息写到文件 |
| `--output-schema <FILE>` | 用 JSON Schema 约束最终响应形状 |
| `--skip-git-repo-check` | 允许在非 git 目录跑 |
| `--ephemeral` | 不落 session 文件 |
| `--ignore-user-config` / `--ignore-rules` | 不加载用户 config / execpolicy 规则 |
| `<PROMPT>` 位置参数 | 省略或用 `-` 时从 **stdin** 读；**stdin 有管道且同时给了 prompt 时，stdin 会作为 `<stdin>` 块附加** |

`[src]` `--json` 的事件类型（`exec_events.rs` 的 serde rename）：

```
thread.started   turn.started   turn.completed   turn.failed
item.started     item.updated   item.completed   error
```

`turn.completed` 携带 `usage`，字段为：

```
input_tokens  cached_input_tokens  cache_write_input_tokens  output_tokens  reasoning_output_tokens
```

**没有 USD 成本字段。** 所以 codex 的成本只能走 `tokens × config.agent.price`（§4.4.1 的第二条路）。

**shift 的调用形态**：

```
codex exec --ask-for-approval never --sandbox workspace-write --json "<prompt>"
```

`[需实测]`：`--full-auto` 在哪些旧版本存在、从哪个版本起被 `--ask-for-approval`/`--sandbox` 取代，
以及**旧版 codex 是否仍接受 `--full-auto`**。这决定 `doctor` 是否需要做版本分支，
也决定 README 里的示例该写哪个（用户装的版本可能比源码落后一年）。

`[需实测]`：`codex exec` 是否有 `--cd <dir>` 之类的"工作目录"旗标。
shift 目前**只靠 `cwd` 传递**（`spawn` 的 `cwd` 选项），这在任何 harness 上都成立；
如果 codex 有 `--cd`，就不需要；如果没有，也必须确保 codex 不在 git 边界上"向上找仓库"
（`codex exec` 在 worktree 里跑时，它的 git 根就是 worktree，这是对的）。

### 8.6 aider 的无人值守

`[docs]`（`aider.chat/docs/scripting.html`）明确列出的可脚本化旗标：

```
--message COMMAND, --msg, -m   Specify a single message to send GPT, process reply then exit
                               (disables chat mode)
--message-file MESSAGE_FILE   同上，从文件读
--yes                          Always say yes to every confirmation      [env: AIDER_YES]
--auto-commits / --no-auto-commits   Enable/disable auto commit (default: True)
--dirty-commits / --no-dirty-commits Enable/disable commits when repo is dirty (default: True)
--dry-run / --no-dry-run
--commit                       Commit all pending changes, then exit
```

**但 `[src]`（`aider/args.py`，`main` 分支）里只定义了 `--yes-always`：**

```python
group.add_argument(
    "--yes-always",
    action="store_true",
    help="Always say yes to every confirmation",
    default=None,
)
```

用 `grep -i yes` 扫整个 `args.py` 只有这一处。**文档里的 `--yes` 在源码里不存在。**

`[docs]` 还写了一个关键前提：`--message` "process reply then exit (disables chat mode)" ——
这就是"完全无人值守"的开关，加上 `--yes`（或 `--yes-always`）抑制所有确认。

**结论 + 对策**：

- 用 `--message "<prompt>"` + `--yes-always`，**不要写 `--yes`**。
- `--yes` 大概率仍能用（argparse 的 `allow_abbrev` 默认 True，`--yes` 是 `--yes-always` 的前缀），
  但这是**实现细节级的巧合**，不该依赖。
- 保留 `--auto-commits`（默认 True）：shift 需要 commit 作为合并单元与遥测来源。
  **不要**加 `--no-auto-commits`（参考实现里加了，会让 aider 的产出没有 commit，`merge` 无东西可合）。
- `--no-dirty-commits` 保持默认 True：worktree 一开始是干净的，脏了说明有别的东西在动它。

`[需实测]`：`--yes` 是否经 argparse 前缀匹配仍可用（一条命令：`aider --yes --dry-run --message x`，看是否报
`unrecognized arguments`）。

`[需实测]`：aider 首次运行/首次见到某仓库时是否还有别的人机交互（例如"是否把文件加入 chat"、
"是否创建 .aider.conf.yml"、"是否检查更新"）。这些不在 `--yes` 的覆盖范围内，
需要跑一次 `aider --message "reply OK" --yes-always --no-check-update` 看是否有 TTY 依赖。

`[需实测]`：aider 是否输出 token usage（用于 `costFromTokens`）。
aider 有 `/tokens` 命令和 `.aider.chat.history.md`，但**非交互模式下是否打印到 stdout** 未验证。

### 8.7 Windows 上杀进程组的正确方式

#### Node.js 官方文档给出的三条事实

`[docs]`（`nodejs.org/api/child_process.html`）：

1. `options.detached`：
   > **On Windows**, setting `options.detached` to `true` makes it possible for the child process to
   > continue running after the parent exits. The child process **will have its own console window**.
   > Once enabled for a child process, **it cannot be disabled**.
2. `options.detached`（非 Windows）：
   > On non-Windows platforms, if `options.detached` is set to `true`, the child process will be made
   > **the leader of a new process group and session**.
3. `subprocess.kill([signal])`：
   > On Windows, where **POSIX signals do not exist**, signals are handled as follows.
   > `'SIGKILL'`, `'SIGTERM'`, `'SIGINT'` and `'SIGQUIT'` **terminate the process forcefully and abruptly**
   > (similar to `'SIGKILL'`)。

#### `[measured]` `taskkill` 的语义

```
$ taskkill /?
/T     Terminates the specified process and any child processes that it started.
/F     Specifies to forcefully terminate the process(es).
```

#### 结论：两个平台必须走两条完全不同的路

```ts
export async function killTree(child: ChildProcess, signal: NodeJS.Signals = 'SIGTERM'): Promise<void> {
  const pid = child.pid;
  if (pid === undefined) return;

  if (process.platform === 'win32') {
    // 为什么不是 child.kill()：它只杀直接子进程。
    // agent（node/python）会再 spawn 编译器、测试跑、语言服务器，
    // 杀掉 agent 之后这些孙进程还在写文件/占端口 —— 这是 Windows 上最典型的"杀不干净"。
    await exec('taskkill', ['/PID', String(pid), '/T', '/F'], { timeoutMs: 10_000 });
    return;
  }

  // POSIX：子进程是它自己的进程组组长（spawn 时 detached: true），
  // 负 pid 把信号发给整个组：agent → shell → 工具，一次全中。
  try { process.kill(-pid, signal); }
  catch { try { process.kill(pid, signal); } catch { /* 已经没了 */ } }

  // 3 秒宽限后 SIGKILL，仍然打整组
  await delay(3000);
  if (child.exitCode === null) {
    try { process.kill(-pid, 'SIGKILL'); } catch { /* ignore */ }
  }
}
```

**关键取舍表**：

| | POSIX | Windows |
|---|---|---|
| `spawn` 的 `detached` | **必须 `true`**（否则没有独立进程组，`-pid` 无效） | **必须不设**（否则弹控制台窗口，且不可撤销） |
| `windowsHide` | 无关（但设 true 无害） | `true` |
| 杀法 | `process.kill(-pid, SIGTERM)` → 3s → `SIGKILL` | `taskkill /PID <pid> /T /F` |
| 信号语义 | 真实信号，agent 可以做 graceful shutdown（保存 NOTES.md） | 无 POSIX 信号；SIGTERM 等同强杀，**做不到 graceful** |
| 失败兜底 | `process.kill(pid)` | `child.kill()`（只杀直接子进程） |

**Windows 上做不到 graceful shutdown 的后果**：
agent 被 `taskkill /F` 杀掉时不会 flush 它的 NOTES.md，`log.txt` 末尾可能截断半行。
对策：①`kill` 前先尝试 `child.kill('SIGTERM')`（在 Windows 上等价强杀，但至少给 Node 一个 close 事件的理由）；
②`finishWorker` 必须在 `log.end()` 之后才读日志（§4.3.3 已写）；
③report 里对 `killed` 的 worker 显示 `log may be truncated`。

`[需实测]`：Windows 上 `taskkill /T` 是否仍能杀到**已经脱离父子链**的孙进程
（例如 agent 用 `start` / `wmic process call create` 起的进程，或者中间套了一层 cmd.exe 并已退出）。
如果杀不到，需要额外的"按 worktree 路径找进程"兜底（`Get-CimInstance Win32_Process` 过滤命令行）。

### 8.8 `git merge --no-ff` 与 `rerere` 能否用于自动化冲突处理

`[docs]`：

- `git merge --no-ff`：即使可以快进也**总是**创建 merge commit。这给"每个 worker 一个可整体撤回的单元"。
- `rerere.enabled`：`Activate recording of resolved conflicts, so that identical conflict hunks can be
  resolved automatically, should they be encountered again.`
  **默认**：如果 `$GIT_DIR` 下有 `rr-cache` 目录（即以前用过 rerere），则视为启用。
- `rerere.autoUpdate`：`When set to true, git-rerere updates the index with the resulting contents after
  it cleanly resolves conflicts using previously recorded resolutions. **Defaults to false.**`
- `rerere.lockTimeout`：默认 1000ms。

`[measured]`：**开 `rerere.enabled=true` + `rerere.autoUpdate=true` 后，第二次相同冲突的真实行为**：

```
$ git merge --no-ff --no-edit B
Auto-merging f.txt
CONFLICT (content): Merge conflict in f.txt
Automatic merge failed; fix conflicts and then commit the result.
Staged 'f.txt' using previous resolution.
$ echo $?                                    → 1        ← 仍然非零！
$ git diff --name-only --diff-filter=U       → （空）   ← 但已经没有未解决路径
$ cat f.txt                                  → AAA / line2 / #resolved   ← 是上次的解
```

**结论（这条比 rerere 本身重要）**：

> **rerere 能在第二次自动解决相同冲突，但 `git merge` 的退出码依然是 1。**
> 任何以退出码为准的自动化，都会把一次**已经成功**的合并当成失败并 abort 掉。

因此 merge 的判定必须以 **索引里是否还有 unmerged 路径** 为准，退出码只作参考（§5.5.1 的代码）。
并且成功之后必须补 `git commit --no-edit` —— rerere 只更新索引和工作区，不替你提交。

**rerere 的能力边界（写进 README，否则会被误解成"冲突自动解决"）**：

| 能 | 不能 |
|---|---|
| 重放**完全相同的**冲突块（同文件、同上下文、同两侧内容） | 第一次出现的冲突 |
| 在 `--abort-on-conflict` + 重试的循环里省掉重复劳动 | 上下文变了一行的"相似"冲突 |
| 跨 session 有效（`rr-cache` 在 `.git/` 里） | 跨机器（`rr-cache` 不分发） |
| 配合 `shift merge` 反复重跑同一批 worker | 判断"你的解决方式是否正确" |

**为什么 shift 仍然默认开 rerere**：`merge` 的典型使用是"今晚 4 个 worker 冲突了 2 个，我明早解决，
然后 `shift merge` 再跑一次" —— 这正是 rerere 的最佳场景。省掉的是**重复劳动**，不是判断。

**`--no-ff` 的必要性**（反直觉部分）：单 commit 的 worker 在没有 `--no-ff` 时会 fast-forward，
于是 base 上**没有 merge commit**，你想撤回这个 worker 就得 `git reset --hard`（会连带干掉别人的工作），
而有了 merge commit 就能 `git revert -m 1 <sha>`（只干掉它）。
**代价**：历史里每个 worker 都多一个 merge commit，`git log --graph` 变长。
对一个"一排工人交班"的工具，这个 trade 是对的。

### 8.9 其他平台细节

| 项 | 现象 | 对策 |
|---|---|---|
| CRLF | `[measured]` 在 Windows 上做 merge 时反复出现 `warning: in the working copy of 'f.txt', LF will be replaced by CRLF` | 遥测只看行数；不要用字节数比较；把这类 warning 从 `merge` 的 stderr 里过滤掉，否则会污染错误消息 |
| 大小写不敏感（macOS/Windows） | 两个 worker 的 assigned 集合可能只差大小写 → 在敏感文件系统上是两个文件，在不敏感系统上是一个 | 切分时对 `assigned` 集合做 `toLowerCase()` 唯一性检查，冲突则报 E-SP-1 |
| macOS APFS 默认不敏感 | 同契约：`src/Auth.ts` 与 `src/auth.ts` 不能共存 | `[需实测]`：worktree checkout 这种仓库时的具体报错 |
| 杀软扫描（Windows Defender） | 刚写的文件被占用 → `git worktree remove` / `rm -rf` 失败（EPERM/EBUSY） | 重试 3 次、间隔 200ms；仍失败走 E-CL-1 |
| submodule | worktree 里的子模块目录可能是空的（git 不自动初始化） | `[需实测]`：含 submodule 的仓库 `worktree add` 之后是否要补 `git submodule update --init`；`[需实测]` 若需要，`hire` 之后自动跑会不会把 8 个 worker 的 submodule 各下载一遍（磁盘 × 8） |
| 文件系统 watcher 上限（Linux inotify） | `hire 16` 时可能有大量 watch | shift 不用 watcher（只有 `logs -f` 用 `fs.watch`，单文件） |
| `TERM` 缺失（CI / `--detach`） | 有些 CLI 在 `TERM` 未设时行为异常 | spawn 时强制 `TERM=dumb`（§4.3.3） |

---

## 9. 性能目标

### 9.1 硬指标

| 场景 | 目标 | 测量方式 | 失败即视为 bug |
|---|---|---|---|
| `shift ls`（100 worker，热缓存） | **< 100ms** | `hyperfine --warmup 3 'shift ls'` | 是 |
| `shift ls`（100 worker，冷缓存） | < 250ms | 清 page cache 后测 | 否（软目标） |
| 冷启动：`shift --version` | **< 200ms** | `node dist/cli.js --version` 的 wall time | 是 |
| 冷启动：`shift ls`（含 ESM 加载） | **< 350ms** | 同上 | 否 |
| `shift report`（100 worker） | < 400ms | — | 否 |
| `shift hire 8`（300 文件） | < 3s | 含 8 次 worktree add | 否 |
| supervisor 常驻 RSS（8 worker） | **< 120MB** | `process.memoryUsage().rss` 每 60s 采样 | 是 |
| 日志写入 | **0 缓冲驻留** | 见 9.3 | 是 |

`[需实测]`：`shift ls` 100 worker < 100ms 的实测基线。
理由：100 个 `worker.json`（各约 4KB）在 NTFS 上是 100 次 `stat` + 100 次 `read`，
Windows 上单次 0.3–1ms（Defender 实时扫描会翻倍），所以 30–100ms 是完全可能的，
但**必须测**才能确定要不要引入一个"只读 `session.json` + 懒加载 worker"的快路径。

### 9.2 为什么冷启动必须 < 200ms（这是产品决策，不是性能洁癖）

`shift` 的对手是"直接开一个终端跑 claude"。如果 `shift ls` 要 1 秒，
用户就不会在"我现在有几个 worker 在跑"这种问题上用它 —— 而那正是这个工具存在的理由。
`npm i -g @shift-run/cli` 的安装体验也依赖同一个数字：包小 + 启动快 = 可以随手装。

实现约束（每条都是硬的）：

1. **零运行时依赖**（§11）→ `node_modules` 不存在 → 无 `require` 解析开销。
2. **不用 `ts-node` / 不用 bundler 的 runtime**：`tsc` 编译成普通 ESM，Node 直接跑。
3. **顶层不做 IO**：`cli.ts` 只 parse argv，`--help` / `--version` 不许 `readFile`。
4. **不 import 整个 `core/*`**：命令用动态 `import()` 按需加载（`ls` 不加载 `split.ts`）。
   代价：`await import()` 有 ~5ms；收益：`--version` 从 120ms 降到 30ms。
5. **不用 `fs.existsSync` 链**：一次 `readdir` 拿到所有信息，不要"先 exists 再 read"。

### 9.3 日志流式：内存不随日志增长

**验收方式（必须写成测试）**：

```ts
// test/perf/log-streaming.test.ts
it('does not buffer agent output in memory', async () => {
  const before = process.memoryUsage().rss;
  // 假 agent 吐 200MB
  const h = spawnStreaming(process.execPath, [fakeAgentHeavy], {
    cwd: tmp, logFile: createWriteStream(logPath),
  });
  await h.done;
  const after = process.memoryUsage().rss;
  expect(after - before).toBeLessThan(40 * 1024 * 1024);      // < 40MB 增长
  expect(statSync(logPath).size).toBeGreaterThan(190 * 1024 * 1024);
});
```

三条实现要求（缺一条就做不到）：

1. `child.stdout.pipe(logStream)` 而不是 `on('data', chunk => buf.push(chunk))`。
2. 手写背压（`write()` 返回 false → `src.pause()`，`drain` 后 `resume()`），见 §4.3.4。
3. **绝不对日志做 `readFile`**：`logs --tail` 反向读块（§3.5）。

### 9.4 supervisor 的 CPU 预算

| 动作 | 频率 | 单次预算 |
|---|---|---|
| TUI 重绘 | 4Hz | < 2ms（100 worker × 一行字符串） |
| 预算采样 | 0.2Hz（5s） | < 5ms（8 次小文件读） |
| 控制文件轮询 | 0.2Hz | < 1ms（3 次 `access`） |
| git 采样（每 worker） | 0.1Hz（10s） | < 30ms（一次 `rev-list --count`） |

8 worker 时合计 CPU < 3%。**超过 5% 说明某个轮询在做 O(n²) 的事**（例如每次重绘都重读所有 `worker.json`）。
实现要求：TUI 只在 `events.ndjson` 有新行时重读**变化的那一个** worker。

---

## 10. 测试策略

### 10.1 单元测试（纯函数，要求 100% 行 + 分支覆盖）

这些模块**没有任何 IO**，可以被穷举测试。CI 里覆盖率低于 100% 直接 fail。

| 模块 | 函数 | 必须覆盖的用例 |
|---|---|---|
| `util/ansi.ts` | `width` | ASCII、CJK（`中文` = 4）、emoji（`🚀` = 2）、ZWJ 序列、组合字符、ANSI 包裹后仍算对 |
| | `padEnd`/`padStart`/`truncate` | 目标宽度 < 内容宽度、恰好相等、含 ANSI、含 CJK、ellipsis 自身宽度 |
| | `table` | 宽度溢出时按 priority 收缩、border=false、空 rows、`min` 生效、列数不齐 |
| | `bar`/`sparkline` | ratio 0 / 1 / NaN / 负数、cells=0、全等值序列（span=0） |
| `core/split.ts` | `globToRegExp` | `**/x`、`a/**`、`*.ts`、`?`、含 `.`/`+`/`(` 的路径、**不匹配跨段** |
| | `GlobSet` | 裸文件名匹配 `packages/a/package.json`、预编译不重复 |
| | `taskTokens` | 停用词剔除、`src/auth/` 拆出 `auth`、长度 < 3 丢弃、大小写归一 |
| | `relevance` | **精确断言**：`('src/auth/token.ts', ['auth']) === 5`、stem 命中 8、`.ts` 命中 7、弱包含 1 |
| | `planSplit` | 见 10.2 的表 |
| | `imbalance` | 单元素 0、全等 0、`[1,100]` 接近 1 |
| `core/guard.ts` | `parseNameStatusZ` | `A/M/D/R/C`、含空格/中文/引号的路径、R 的双路径 |
| | `guard` | §4.2 的 11 条边界用例全部 |
| | `buildBuckets` | t0 之前的 commit 归 0、超 maxHour 归末桶、同 commit 重复文件只算一次、`repeatedEdits` 判定、revert 正则 |
| | `bucketOf` | 边界（正好 3600s、3599s、负数） |
| `core/telemetry.ts` | `parseClaudeResult` | 多行取最后一行、非 JSON、`type!=="result"`、`is_error`、缺字段 |
| | `parseCodexUsage` | 多轮累加、半行 JSON 跳过、无 `turn.completed` 返回 null |
| | `costFromTokens` | cached 抵扣、无 price 返回 0、reasoning 计入 output |
| `core/worktree.ts` | `checkPathBudget` | Windows 长度 200/201/215/216、非 Windows 恒 null |
| `core/runner.ts` | `Semaphore` | 顺序获取、并发上限、release 转交名额、`available`/`queued` 读数 |
| `core/state.ts` | `classifyOutcome` | §6.3 的 5 条顺序全部（含"被杀的失败"） |
| | `newSessionId` | 固定日期 → 固定字符串、同分钟冲突 → `-2` |

### 10.2 `planSplit` 的表驱动测试（这是最容易写错、也最值钱的测试）

```ts
const cases: { name: string; files: [string, number][]; n: number; task: string;
               expect: Partial<SplitPlan> }[] = [
  { name: 'even 4-way split', files: [['a/1.ts',100],['a/2.ts',100],['b/1.ts',100],['b/2.ts',100],
                                       ['c/1.ts',100],['c/2.ts',100],['d/1.ts',100],['d/2.ts',100]],
    n: 4, task: '', expect: { indivisible: false } },                          // assignments.length === 4

  { name: 'too few files', files: [['a.ts',10],['b.ts',10]], n: 4, task: '',
    expect: { indivisible: true, reason: 'too-few-files', assignments: [] } },

  { name: 'single directory', files: [['src/auth/a.ts',10],['src/auth/b.ts',10],['src/auth/c.ts',10]],
    n: 2, task: '', expect: { indivisible: true, reason: 'single-dir' } },

  { name: 'one group dominates 70%+',
    files: [['core/1.ts',900],['core/2.ts',900],['ui/1.ts',50],['ui/2.ts',50]],
    n: 2, task: '', expect: { indivisible: true, reason: 'dominated-group' } },

  { name: 'locked files are excluded but reported',
    files: [['a/x.ts',100],['b/y.ts',100],['package.json',10]],
    n: 2, task: '', expect: { indivisible: false /* lockedFiles: ['package.json'] */ } },

  { name: 'no file appears twice', files: /* 50 files */ [], n: 4, task: '',
    expect: {} },   // 断言：所有 assignments 展平后 Set.size === 总数
];

// 额外断言（每个 case 都要跑）：
// 1. assignments 展平后无重复
// 2. 每个 assignment 内部已排序
// 3. 同一输入两次调用 deepEqual（确定性）
// 4. imbalance(weights) < 0.35（当 indivisible === false）
```

### 10.3 集成测试：假 agent

**不要 mock `spawn`。** mock 掉进程边界，就测不到信号、退出码、日志落盘、进程组杀 —— 而这些正是 platform 差异所在。

假 agent = 一个**真的可执行脚本**，用环境变量控制行为：

```sh
#!/bin/sh
# test/fixtures/fake-agent.sh
# 契约：prompt 从 argv[1] 或 stdin；行为由 FAKE_* 环境变量控制
set -e
PROMPT="${1:-$(cat)}"

: "${FAKE_FILES:=1}"          # 写几个文件
: "${FAKE_COMMITS:=1}"        # 提交几次
: "${FAKE_STRAY:=0}"          # 是否故意越界
: "${FAKE_EXIT:=0}"           # 退出码
: "${FAKE_SLEEP:=0}"          # 睡多久（测超时/并发）
: "${FAKE_STALL:=0}"          # 是否卡住不输出（测 idle 检测）

[ "$FAKE_STALL" = "1" ] && { sleep 100000; }

i=0
while [ "$i" -lt "$FAKE_COMMITS" ]; do
  i=$((i+1))
  echo "step $i" >> NOTES.md
  # 在分配目录里造文件（目录名从 prompt 里抠出来，真实 agent 也是这么做的）
  for f in $(echo "$PROMPT" | grep -oE 'src/[a-z]+/[a-z_]+\.ts' | head -n "$FAKE_FILES"); do
    mkdir -p "$(dirname "$f")"
    echo "// step $i" >> "$f"
    git add "$f"
  done
  [ "$FAKE_STRAY" = "1" ] && { echo "oops" >> src/http/untouched.ts; git add -A; }
  git -c user.email=fake@shift -c user.name=fake commit -qm "step $i" || true
  sleep "$FAKE_SLEEP"
done

echo "fake-agent done: $FAKE_COMMITS commits"
exit "$FAKE_EXIT"
```

**为什么假 agent 必须真的 `git commit`**：shift 的全部遥测（`hourBuckets`、`churn`、`reverts`、`diffStat`）
都建立在真实 commit 上。用 mock 的 `git` 输出会测出一堆**只对 mock 成立**的断言。

**集成测试清单**：

| 测试 | 用 `FAKE_*` | 断言 |
|---|---|---|
| happy path | `FAKE_COMMITS=3` | 状态 `done`，`commits===3`，`hourBuckets[0].commits===3`，cost 0 |
| 越界 | `FAKE_STRAY=1` | 状态 `stray`，`strayFiles` 含该文件，`merge` 拒绝（exit 6） |
| 非零退出 | `FAKE_EXIT=1` | 状态 `failed`，branch 保留，`merge <w>` 仍可救 |
| 超时 | `FAKE_SLEEP=5` + `perWorkerLimitMinutes=0.02` | 状态 `killed`，`killReason='timeout'` |
| 卡住 | `FAKE_STALL=1` + `idleTimeoutMs=500` | 状态 `failed`，`error='stalled'` |
| 并发上限 | 4 个 worker + `concurrency=2` | 最大同时存活 child 数 === 2（用 `ps`/`tasklist` 数） |
| 预算 | `budgetUsd=0.01` + 假 agent 写假 `result.json` | 退出码 4，后续 worker 停在 `queued` |
| 冲突 | 两个 worker 改同一文件的不同 tab | `merge --all` 退出 5，冲突文件列对 |
| 进程树 | 假 agent 起一个 `sleep 100` 子进程 | `kill` 之后子进程也消失（§8.7 的验收） |
| 恢复 | kill supervisor 后 `run --resume` | 原 `running` → `failed(orphan)`，`queued` 继续 |

### 10.4 在 CI 里测 worktree

**必须跨三个 OS 跑**（`.github/workflows/ci.yml`）：

```yaml
strategy:
  matrix:
    os: [ubuntu-latest, macos-latest, windows-latest]
    node: [20, 22]
```

三个 OS 各自的 `setup` 差异：

| OS | 必做 | 为什么 |
|---|---|---|
| Linux | `git config --global user.email/name` | CI 容器没有身份，`commit` 会失败 |
| macOS | 无特殊 | APFS 不敏感，顺便验证大小写冲突检测 |
| Windows | `git config --global core.longpaths true` + **在短路径下 clone**（`C:\s\repo`） | 默认 `D:\a\repo\repo` 已经吃掉 15 字符，再叠 8 个 worker 的 worktree 就会撞 §8.2 的天花板 |

**Windows CI 的路径预算**是真实痛点：

```yaml
# 不要用默认工作目录
- uses: actions/checkout@v4
  with: { path: 'r' }        # D:\a\<repo>\<repo>\r → 短
```

**CI 里必须跑的"平台回归"测试**（每个 OS 一次，比单元测试重要得多）：

```ts
describe('platform: worktree', () => {
  it('creates a worktree at base commit', async () => { … });
  it('fails with a readable message when the path is too long', async () => {
    if (process.platform !== 'win32') return;
    const deep = makeDeepPath(260);
    const err = await addWorktree(repo, 'worker-1', 'b1', base).catch((e) => e);
    expect(err).toBeInstanceOf(ShiftError);
    expect(err.message).toMatch(/too long|GIT_DIR/);
  });
  it('kills the whole process tree', async () => {
    const h = spawnStreaming('sh', ['-c', 'sleep 100 & sleep 100'], { cwd: tmp });
    await h.kill();
    // 断言：没有残留的 sleep 进程（按启动前的 pid 集合做差）
  });
});
```

**不做的事**（明确写出来，防止有人加）：

- 不在 CI 里跑真实 harness（要 key、要钱、不确定）。真实 harness 只在 `doctor` 的探针里跑，且是用户手动触发。
- 不测 TUI 的像素。测 `render(workers, width)` 返回的字符串（纯函数），宽度 40/80/120 各一份快照。

---

## 11. 依赖决策

### 11.1 "零运行时依赖"的确切边界

`package.json` 的 `dependencies` **必须为空对象**，且 CI 有一条断言：

```json
"scripts": { "check:deps": "node -e \"const p=require('./package.json');if(Object.keys(p.dependencies||{}).length)process.exit(1)\"" }
```

`devDependencies` 可以有（`typescript`、`@types/node`、测试框架）。**运行时不许有。**

### 11.2 能用什么（`node:` 标准库白名单）

| 模块 | 用途 | 备注 |
|---|---|---|
| `node:fs/promises` | 读写状态、日志流 | 用 `open`/`rename` 做原子写 |
| `node:fs` | `createWriteStream`、`createReadStream`、`Dirent` 类型 | — |
| `node:path` | `join`/`dirname`/`extname` | 内部统一 posix，只在边界转换 |
| `node:child_process` | `spawn`/`exec` | 见 11.3 |
| `node:readline` | `logs --follow` 的行切分 | — |
| `node:process` | `argv`/`env`/`exitCode`/`killed` | — |
| `node:os` | `tmpdir`/`platform`/`cpus` | — |
| `node:util` | `parseArgs`（Node 18.3+）、`inspect` | 见 11.4 |
| `node:url` | `fileURLToPath` | ESM 拿自身路径 |
| `node:crypto` | 随机 tmp 名、hash | — |
| `node:assert` | 测试里的断言（若不用 vitest） | — |

### 11.3 不许用 / 为什么不用

| 想用的 | 为什么不用 | 用什么代替 |
|---|---|---|
| **`commander` / `yargs`** | ①启动开销：`commander` 的 require 链在冷启动里吃掉 15–30ms，直接顶破 §9.1 的 200ms；②它决定 `--help` 的格式，而 shift 的 help 要是**表格**（`util/ansi.ts`），与它对抗的成本高于自己写 150 行 | `node:util.parseArgs`（见 11.4）+ 手写 `help()` |
| **`chalk` / `kleur`** | ①`chalk` 5.x 是纯 ESM，且带 `supports-color` 探测（又一个依赖）；②shift 需要**确定性输出**（CI 里 diff 表格快照），chalk 的颜色探测会让同一个输入在不同终端产生不同字节 | `util/ansi.ts`（已有，零依赖，`NO_COLOR`/`isTTY` 判定 5 行） |
| **`execa`** | ①它的价值是"更好的 promise 封装 + 跨平台 kill"，而**跨平台 kill 恰好是 shift 的核心逻辑**（§8.7），必须自己掌控，不能外包给一个会随版本改行为的库；②它默认 `stripFinalNewline`、默认 buffer 输出，与"日志流式 0 缓冲"冲突 | `child_process.spawn` + `shell.ts` 的 60 行封装 |
| **`fs-extra`** | `fs/promises` 已够；`ensureDir` 就是 `mkdir({recursive:true})` | 标准库 |
| **`glob` / `fast-glob` / `micromatch`** | ①`fast-glob` 有 8 个传递依赖；②shift 只需要 `**`/`*`/`?` 三个语义，`globToRegExp` 30 行；③扫描要**自己控制排序与跳过目录**（§4.1.1 的确定性要求），库的遍历顺序不可控 | `split.ts` 的 `scanFiles` + `globToRegExp` |
| **`simple-git`** | 把 git 调用变成链式 API，代价是你看不清**到底跑了哪条命令**。而 shift 的 git 序列（§5）是产品正确性的一部分，必须逐条可见、可记录、可测试 | `exec('git', [...])` + 一个 `git()` 薄包装 |
| **`better-sqlite3` / `node:sqlite`** | §2.5 已论证 | JSON 文件 |
| **`nanoid` / `uuid`** | session id 是时间戳；tmp 名用 `Math.random` 足够（同进程内唯一即可） | 标准库 |
| **`chokidar`** | 只用一次 `fs.watch`（`logs -f`），不需要跨平台 watch 抽象 | `fs.watch` + 500ms 轮询兜底 |
| **`ora` / TUI 框架（`ink`/`blessed`）** | ①`ink` 会拉进 React，冷启动 +400ms，直接违反 §9.1；②shift 的 TUI 是**固定 6 列的表格**，自己 `\e[H` + 逐行重写 40 行就够；③`ink` 的重绘是 diff 式的，在 Windows Terminal 上会有残影 | `util/ansi.ts` 的 `screen.moveHome()` + `table()` |
| **`dotenv`** | 不需要；配置只有 `.shift/config.json` | — |
| **`zod` / `ajv`** | 配置校验只需要 20 条 `if`，且错误消息要**人类可读的中文/英文句子**，不是 `schema validation failed at /agent/kind` | 手写 `validateConfig()` |
| **`p-limit`** | 30 行信号量（§4.3.1），且要能被单测 | 手写 `Semaphore` |

### 11.4 `parseArgs` 的用法与它的边界

`node:util.parseArgs`（Node ≥ 18.3）能满足 shift 的全部需求，但有两个限制必须自己补：

```ts
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  strict: true,                       // 未知 flag 直接抛 → 我们转成 exit 2
  options: {
    task: { type: 'string' },
    'task-file': { type: 'string' },
    only: { type: 'string', multiple: true },
    roots: { type: 'string', multiple: true },
    'dry-run': { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
    // …
  },
});
```

需要自己补的两件事：

1. **子命令**：`parseArgs` 不支持。做法是先取 `argv[0]` 当子命令名，再用该子命令的 option 表 parse 剩下部分。
2. **`--flag=value` vs `--flag value`**：`parseArgs` 都支持；**但 `--no-<flag>` 的否定形式不支持**。
   shift 需要 `--no-test` / `--no-tui` / `--no-color`，所以把它们当作**独立的 boolean option** 显式声明，
   而不是指望 `--no-` 前缀被解释。

### 11.5 零依赖换来的三个具体代价（诚实记录）

1. **没有现成的 TUI 组件**：表格/进度条/sparkline 全部自己写（`util/ansi.ts` 已有 230 行）。
   收益：输出**逐字节确定**，能进 CI 快照，能截图当文档。
2. **没有现成的 glob**：`globToRegExp` 不支持 `{a,b}` 花括号和 `[abc]` 字符类。
   缓解：`locked` 列表里不许用花括号；`doctor` 检测到 `{` 就报错提示展开。
3. **没有现成的跨平台进程管理**：`killTree` 的两条分支必须自己测（§8.7），
   而且 Windows 分支的"graceful shutdown 做不到"这个事实要写进文档。

**为什么这些代价可以接受**：shift 的整个卖点是"你能审计在你机器上跑过什么"。
一个 200KB 的 CLI 可以被读完全部源码；一个带 40 个传递依赖的 CLI 不行。
零依赖不是性能优化，是**信任模型的一部分**。

---

## 12. `[需实测]` 清单

> 以下 17 条是"联网调研 + 本地实测都没能钉死"的事实。
> **每一条都必须在写对应代码之前跑一次验证，并把结果写回本文对应小节。**
> 不许按"看起来合理"实现 —— 这个列表存在的唯一目的就是阻止那种实现。

| ID | 条目 | 为什么没钉死 | 验证方法（一条命令） | 影响面 |
|---|---|---|---|---|
| **E1** | `codex --full-auto` 从哪个版本起消失，旧版是否仍接受 | 上游 `main` 分支已无此 flag，但用户装的可能是旧版 | `codex exec --full-auto --help` 对比 `codex --version` | agent preset、doctor 版本分支、README 示例 |
| **E2** | `codex exec` 是否有 `--cd <dir>` 类旗标 | 只读了 `exec/src/cli.rs`，未确认 `SharedCliOptions` 全集 | `codex exec --help \| grep -i -- --cd` | 是否只靠 `spawn.cwd` |
| **E3** | `claude -p` 在 `default` 权限模式下无 host 时：挂起还是 deny | 官方文档只描述了 `--permission-prompts none` 的行为 | `echo x \| timeout 60 claude -p "write a file"`（不加 `--permission-mode`） | E-AG-3 的 `idleTimeoutMs` 是否唯一防线 |
| **E4** | `claude` 被 SIGKILL 时是否仍写 `result.json`（部分成本） | 只验证了正常退出时的字段 | 跑长任务，中途 `killTree`，检查是否有 `result.json` | 熔断后的成本统计准确性 |
| **E5** | `aider --yes` 是否经 argparse 前缀匹配仍可用 | 文档写 `--yes`，源码只有 `--yes-always` | `aider --yes --dry-run --message x` 看是否 `unrecognized arguments` | aider preset 写成什么 |
| **E6** | aider 除 `--yes` 外是否还有人机交互（加文件/更新检查） | 文档只列了 flag，没描述首次运行流程 | 干净仓库里跑 `aider --message "reply OK" --yes-always`，观察是否等 stdin | 无人值守是否成立 |
| **E7** | aider 非交互模式是否把 token usage 打到 stdout | 只知有 `/tokens` 命令与 `.aider.chat.history.md` | 跑一次，`grep -i token` 输出 | aider 的成本来源能否从 `none` 升级为 `tokens` |
| **E8** | `core.longpaths=true` 与注册表 `LongPathsEnabled=0` 的交互 | 本机注册表已是 1，无法在不改系统设置下测试 | 在 `LongPathsEnabled=0` 的机器上重跑 §8.2 的长度梯度 | doctor 是否要检查注册表 |
| **E9** | `'$GIT_DIR' too big` 的判定机制与跨机器阈值 | 只测到"45 字符根 + 212 ok / 216 fail"，机制在 Git for Windows 的 C 代码里 | 换 25/65/85 字符三种仓库根，重跑长度梯度，画出线性关系 | `checkPathBudget` 的 200 阈值是否要按 repoLen 动态调整 |
| **E10** | `core.symlinks=false` 时含 symlink 仓库在 worktree 里的实际表现 | 只知道该配置存在，不知道 checkout 是报错还是静默降级 | 造一个含 symlink 的仓库，`worktree add` 后 `ls -l` + `git status` | doctor 的 symlink 警告文案；是否要直接拒绝运行 |
| **E11** | 并发 `git worktree add`（同一 repo 多进程）是否安全 | 未找到权威说明，测试需要精心构造竞态 | 脚本并发 8 个 `worktree add`，跑 50 轮，检查是否有失败/坏 ref | `hire` 能否并行建 worktree（当前串行，8 worker 慢 1.6s） |
| **E12** | 含 submodule 的仓库能否正常 `worktree add` | git 手册未提及；社区有零散报告 | 造 submodule 仓库，`worktree add` 后检查子模块目录是否为空/是否要 `submodule update` | 是否需要在 hire 后自动 `git submodule update --init` |
| **E13** | 各 harness 的 token → USD 单价表 | 单价随模型/供应商/时间变化，不能写死 | 读官方 pricing 页，写进 `config.agent.price`，标注抓取日期 | `costFromTokens` 的准确性；report 的成本可信度 |
| **E14** | APFS 大小写不敏感时 worktree 与主仓文件名大小写冲突的实际报错 | 无法在 Windows 上测 APFS | macOS 上造 `src/Auth.ts` + worktree 里 `src/auth.ts` | 切分的大小写去重检查是否够 |
| **E15** | `taskkill /T` 是否杀得掉已脱离父子链的孙进程 | 文档只说"any child processes that it started" | 假 agent 用 `cmd /c start` 起一个进程，再 kill，看是否残留 | 是否需要 `Get-CimInstance Win32_Process` 兜底 |
| **E16** | `shift ls` 100 worker 是否真的 < 100ms | 只是估算（100 次 stat+read 在 NTFS 上 30–100ms） | 造 100 个 worker 目录，`hyperfine --warmup 3 'shift ls'` | 是否需要"只读 session.json + 懒加载"的快路径 |
| **E17** | 如何在各平台可靠识别"pid 被 OS 复用" | 只知道 Linux 能读 `/proc/<pid>/cmdline`，Windows 拿不到命令行 | 一个长跑进程 + 一个已退出进程的 pid，比对 `ps -o command=` / `Get-CimInstance Win32_Process` 能否区分 | `--resume` 的 T7 迁移是否会误判"孤儿还活着" |

**共 17 条。**

---

## 附录 A：与参考实现的关键差异（给实现者的"不要照抄"清单）

现有 `src/core/*` 是可用的骨架，但以下 7 处按本文必须改：

| # | 位置 | 现状 | 规格要求 | 理由 |
|---|---|---|---|---|
| 1 | `worktree.ts addWorktree` | 分支存在时用 `worktree add --force <dir> <branch>` 复用 | 删残留分支后 `add -b`（§5.2） | `--force` 会让两个活 worktree 共用一个 branch（实测 T5），静默数据损坏 |
| 2 | `guard.ts` | 同目录内**任何**未分配文件都被豁免 | 只豁免 `status==='A'` 且深度 ≤ `newFileDirDepth`（§4.2） | 现状等于允许改同目录下的其他既有文件 |
| 3 | `mergeBranch` | 只看退出码 | 非零时再查 `--diff-filter=U`（§5.5.1） | rerere 已解决时退出码仍为 1（实测） |
| 4 | `split.ts` 均衡 | 按**文件数**贪心 | 按**字节权重**贪心（§4.1.4） | 2000 行 vs 20 行的文件等权是错的 |
| 5 | `split.ts indivisible` | 在重新分配之后计算，且先合并空 bin 再切半 | 计算在聚合后、分配前；不做"切半"补救（§4.1.4） | 现状的"切半"会把一个目录的 import 硬拆开，制造冲突 |
| 6 | `shell.ts spawnStreaming` | `detached: platform !== 'win32'`，kill 走 `-pid` / `child.kill` | Windows 走 `taskkill /T /F`（§8.7） | 现状在 Windows 上杀不掉孙进程 |
| 7 | `agent.ts` presets | `claude -p <prompt> --permission-mode bypassPermissions` | 加 `--output-format json`（§8.4） | 不加就拿不到 `total_cost_usd`，预算熔断只能靠估算 |

## 附录 B：一页纸实现顺序（建议）

```
第 1 周   util/ansi.ts + util/log.ts + core/config.ts + core/state.ts（含原子写）
          → 此时可以跑 `shift init` / `shift ls`
第 2 周   core/split.ts（纯函数 + 表驱动测试）+ `shift hire --dry-run`
          → 切分质量在没有任何 agent 的情况下就能验证
第 3 周   core/worktree.ts + `shift hire`（§5.2 的串行序列）+ core/guard.ts
          → 此时可以用手写的假 agent 跑通 hire→手改→merge
第 4 周   core/shell.ts（进程组杀）+ core/agent.ts + core/runner.ts（信号量）+ `shift run`
          → 第一个能真的跑起来的版本；此时立刻加 §8.7 的三平台回归测试
第 5 周   core/telemetry.ts（HourBucket / churn / 成本三条路）+ 预算熔断
第 6 周   core/merge.ts（rerere 双趟）+ core/report.ts（员工绩效）+ doctor/clean/kill
第 7 周   跑 30 个夜晚（Autonomy Cliff 实验），用真数据修 §9 的性能与 §2 的字段
```

**第 4 周结束时必须做的事**：在 Windows 上把 `E15`（taskkill /T 的孙进程）和 `E11`（并发 worktree）
实测掉。这两个如果晚发现，会推翻 `runner.ts` 和 `hire.ts` 的结构。

---

**本文结束。**





