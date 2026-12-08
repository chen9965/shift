# Shift 并行架构端到端评测套件（P1）

本目录实现了 [`docs/parallel-evaluation.md`](../../docs/parallel-evaluation.md) 中的 **12 道冻结仓库题**、**DeepSeek 多账号号池接入** 与 **真实 Shift 本地服务（`startShift`）五组对照评测器**，用于分离并量化「调度架构」与「规划模型能力」对交付质量、端到端耗时与合格交付成本的贡献。

## 目录结构

| 文件 | 职责 |
| --- | --- |
| [`tasks.mjs`](./tasks.mjs) | 12 道冻结小型仓库题（4 类 × 3 题，共 **85** 项隐藏子进程验收检查）、确定性 Git 初始化 `materializeTask` 与 `taskSha256` |
| [`pool.mjs`](./pool.mjs) | DeepSeek 单账号/多账号号池配置解析，向 Shift 本地服务自动注册连接与账户路由组（`POST /api/connection-groups` 实现生成前 HTTP 429 自动故障转移） |
| [`runner.mjs`](./runner.mjs) | `baseline` / `freeze` / `run` / `score` / `report` 一体化运行器，覆盖 A/B/C/D_small/D_strong 五组对照与 `--mock` 干跑模式 |
| [`report.mjs`](./report.mjs) | Wilson 95% 置信区间、配对胜/平/负统计、Sanctuary 风格对比看板（SVG/PNG）与视频数据 JSON 导出 |
| [`deepseek-pool.example.json`](./deepseek-pool.example.json) | DeepSeek 多账号号池与强/弱规划模型示例配置 |

---

## 12 道冻结题库概览（4 类 × 3 题，共 85 项隐藏检查）

| 类别 | 题目 ID | 冻结分工图 (`frozenPlan`) | 目标交付文件 | 隐藏检查数 |
| --- | --- | --- | --- | ---: |
| `direct-small` | `direct-semver-sort` | 2 步串行（只读分析 → 修复） | `src/semver.mjs` | 7 |
| `direct-small` | `direct-csv-rfc` | 2 步串行（只读分析 → 修复） | `src/csv.mjs` | 7 |
| `direct-small` | `direct-env-expand` | 2 步串行（只读分析 → 修复） | `src/env.mjs` | 7 |
| `parallel-investigate` | `investigate-auth-cache` | 2 路独立并行写入（`A \|\| B`） | `src/token.mjs`, `src/cache.mjs` | 7 |
| `parallel-investigate` | `investigate-http-retry` | 2 路独立并行写入（`A \|\| B`） | `src/backoff.mjs`, `src/headers.mjs` | 7 |
| `parallel-investigate` | `investigate-log-pipeline` | 2 路独立并行写入（`A \|\| B`） | `src/redact.mjs`, `src/ring.mjs` | 7 |
| `dependent-repair` | `dep-settings-compat` | 2 路只读调查汇合写入（`A \|\| B -> C`） | `src/storage.mjs`, `src/legacy.mjs`, `src/preferences.mjs` | 7 |
| `dependent-repair` | `dep-event-replay` | 2 路只读调查汇合写入（`A \|\| B -> C`） | `src/cursor.mjs`, `src/dedup.mjs`, `src/stream.mjs` | 7 |
| `dependent-repair` | `dep-path-guard` | 2 路只读调查汇合写入（`A \|\| B -> C`） | `src/normalize.mjs`, `src/rules.mjs`, `src/guard.mjs` | 8 |
| `convergent-delivery` | `conv-metrics-html` | 2 路并行实现汇合交付 HTML（`A \|\| B -> C`） | `src/aggregate.mjs`, `src/format.mjs`, `dist/dashboard.html` | 7 |
| `convergent-delivery` | `conv-dag-scheduler` | 2 路并行实现汇合集成（`A \|\| B -> C`） | `src/dag.mjs`, `src/queue.mjs`, `src/scheduler.mjs` | 7 |
| `convergent-delivery` | `conv-patch-merger` | 2 路并行实现汇合集成（`A \|\| B -> C`） | `src/diff-parser.mjs`, `src/overlap.mjs`, `src/planner.mjs` | 7 |

## 五组实验对照口径

| 组别 | 别名 | 执行方式 | 测量问题 |
| --- | --- | --- | --- |
| `A_direct` | `A` | 单会话直跑执行模型 | 简单任务拆分的净开销有多大？ |
| `B_fixed_serial` | `B` | 冻结 `frozenPlan`，所有任务指派给同一席位 `w1`（并发上限 1） | 固定拆分、交接与汇总本身的净影响 |
| `C_fixed_parallel` | `C` | 与 B 完全一致的 `frozenPlan`，每项任务分配独立席位启用 Shift 并行调度 | 在相同模型和分工下，真实并发带来的耗时加速与重叠收益 |
| `D_free_small` | `D_small` | 自由规划（小模型规划 + 同一执行号池） | 自由规划 vs 冻结分工的质量与规划成本 |
| `D_free_strong` | `D_strong` | 自由规划（强模型如 `deepseek-reasoner` 规划 + 同一执行号池） | 更强规划模型新增的费用能否换回更高的验收通过率与更少返工 |

---

## 配置 DeepSeek 号池（零代码改造）

支持以下两种配置方式（按优先级从高到低读取）：

### 方式一：JSON 号池文件（推荐多账号 429 自动切换）

1. 复制示例文件到仓库外或未追踪的本地路径（**切勿提交真实密钥到 Git**）：
   ```bash
   cp experiments/parallel-eval/deepseek-pool.example.json /tmp/deepseek-pool.local.json
   ```
2. 编辑 `/tmp/deepseek-pool.local.json`，填入真实 DeepSeek API Key：
   - 完整写法使用 `accounts: [{ "label": "...", "apiKey": "sk-...", "baseUrl"?: "..." }]`（也可改用 `"envName": "DEEPSEEK_KEY_1"` 从环境变量读取）；
   - 精简写法支持直接提供 `keys: ["sk-1", "sk-2"]` 与 `baseUrl`（或别名 `endpoint`）；
   - 当提供 ≥2 个账号时，运行器会自动向 Shift 注册为 **账户路由组**（`POST /api/connection-groups`），触发 HTTP 429 时自动故障转移至下一个账号；
   - 若填写 `plannerStrongModel`（如 `"deepseek-reasoner"`）且与 `workerModel`（默认 `"deepseek-chat"`）不同，将自动为 `D_free_strong` 建立独立的强规划连接/账户组；未配置或相同时自动跳过 `D_free_strong` 并在 `protocol.json` 中记录。
3. 运行时通过 `--pool /tmp/deepseek-pool.local.json` 或设置环境变量 `SHIFT_POOL_CONFIG=/tmp/deepseek-pool.local.json` 指定。

### 方式二：环境变量

```bash
export SHIFT_DEEPSEEK_BASE_URL="https://api.deepseek.com/v1"     # 亦兼容 SHIFT_RESEARCH_BASE_URL / SHIFT_RESEARCH_ENDPOINT
export SHIFT_DEEPSEEK_KEYS="sk-key-1,sk-key-2,sk-key-3"          # 逗号或换行分隔多账号；单账号可用 SHIFT_DEEPSEEK_API_KEY / SHIFT_RESEARCH_API_KEY / SHIFT_PROJECT_RESEARCH_KEY
export SHIFT_EVAL_WORKER_MODEL="deepseek-chat"                   # 可选，亦兼容 SHIFT_DEEPSEEK_MODEL，默认 deepseek-chat
export SHIFT_EVAL_PLANNER_SMALL_MODEL="deepseek-chat"            # 可选，默认与执行模型一致
export SHIFT_EVAL_PLANNER_STRONG_MODEL="deepseek-reasoner"       # 可选，配置且不同于执行模型时启用 D_free_strong
export SHIFT_EVAL_CONCURRENCY="2"                                # 可选，默认 2
export SHIFT_EVAL_TIMEOUT_SEC="240"                              # 可选，默认 240
```

> **安全保证**：任何 API Key 仅用于本地 Shift 进程内存注册，绝不写入 `protocol.json`、`.receipt.json`、日志、`summary.json` 或图表报告。

---

## 一键运行命令

执行前请先构建服务端产物（`npm run build`）：

### 1. 基线校验（`baseline`）

验证全部 12 道题在初始 `starterFiles` 上均不通过，在应用 `referenceFiles` 后 100% 通过全部 85 项隐藏检查：

```bash
node experiments/parallel-eval/runner.mjs baseline
```

### 2. 冻结协议（`freeze`）

在任何推理开始前冻结题库哈希、评测代码哈希、随机交错执行顺序与参数到 `<dir>/protocol.json`（排他写防覆盖）：

```bash
# 真实 DeepSeek 号池全量 12 题 × 3 次重复
node experiments/parallel-eval/runner.mjs freeze experiments/runs/deepseek-p1 \
  --reps 3 --arms A,B,C,D_small,D_strong --pool /tmp/deepseek-pool.local.json --mode live

# 快速干跑验证（每类抽 1 题，mock 模式）
node experiments/parallel-eval/runner.mjs freeze /tmp/shift-mock-study \
  --reps 1 --arms A,B,C,D_small \
  --tasks direct-semver-sort,investigate-auth-cache,dep-settings-compat,conv-metrics-html \
  --mode mock
```

### 3. 执行评测（`run` / `run --mock`）

支持崩溃安全与断点续跑（每条 assignment 先写 `.started.json`，完成后原子写入 `.receipt.json`，重跑自动跳过已完成项，不重复发送已启动但未终结的真实计费请求）：

```bash
# 无额度本地干跑（内置可控 Mock OpenAI SSE 服务，输出明确标记 mode="mock-dry-run"）
node experiments/parallel-eval/runner.mjs run /tmp/shift-mock-study --mock

# 真实 DeepSeek 号池批量执行
node experiments/parallel-eval/runner.mjs run experiments/runs/deepseek-p1 \
  --pool /tmp/deepseek-pool.local.json --concurrency 2
```

### 4. 汇总计分（`score`）

从 `<dir>` 中全部回执计算分组通过率、Wilson 95% 置信区间、配对胜/平/负与中位耗时：

```bash
node experiments/parallel-eval/runner.mjs score experiments/runs/deepseek-p1
```

### 5. 生成报告与可视化图表（`report`）

生成 `<dir>/summary.json`、`<dir>/REPORT.md`、`<dir>/charts/comparison-overview.svg` 与 `<dir>/charts/comparison-overview.png`，并可选导出宣传片数据 JSON：

```bash
node experiments/parallel-eval/runner.mjs report experiments/runs/deepseek-p1 \
  --export-video-json /tmp/eval-data.json
```

---

## 数据口径说明

- **严禁混淆干跑与实测**：`--mock` 干跑用于验证调度重叠、协议冻结与报告管线，所有回执、Markdown 报告与对比图均强制标注 `MOCK DRY-RUN`，绝不冒充真实 DeepSeek 评测结果。
- **费用严格按实记录**：仅汇总服务商显式返回的 `reportedUsd`，缺失或零成功组的 `costPerAcceptedUsd` 保持 `null` 并单独列示，不以估算值替代实付账单。
