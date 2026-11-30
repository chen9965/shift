# Autonomy Cliff 实验协议

> **这份协议的第 6 节（分析方法）必须在开跑前定稿并公开。**
> 这是防止"事后挑选数据"的唯一手段 —— 也是这个数据资产唯一值钱的原因。

---

## 0. 一句话

用 30 个夜晚、8 档并发，测出 agent 的**有效产出率**在第几小时由正转负。

---

## 1. 研究问题与三个可证伪假设

### H1（时间维度）
单个 worker 的有效产出率在连续运行 N 小时后转负。**N 在哪里？**

可证伪条件：如果 8 个并发档位下、30 个夜晚里，"merge rate" 从未在任何小时之后低于 "revert rate"，H1 不成立。

### H2（并发维度）
N 个并行 worker 的总产出边际收益在某点塌陷。**拐点在哪里？**

可证伪条件：如果从 1 到 16 的所有档位，每增加一个 worker 的边际交付都保持正增长，H2 不成立。

### H3（交互维度）
冲突率随 N 超线性增长（N²而不是 N）。

可证伪条件：如果冲突数随 N 线性增长或亚线性增长，H3 不成立。

**三个假设分别对应三张图。** 任何一张出不来，另外两张仍然可发。

---

## 2. 操作化定义（开跑前必须锁死）

| 概念 | 定义 | 采集方式 |
|---|---|---|
| **一次运行** | 一个 worker 从 spawn 到退出 | `worker.json` |
| **有效产出** | 该 worker 的 commit 中，**最终被合并进 base 分支**的那部分 | merge 后统计 |
| **转负** | 某小时区间内 `revert` 数 ≥ `commit` 数 | 逐桶统计 |
| **merge rate** | 该小时区间内产生的 commit 里，最终被合并的比例 | `mergedCommits / totalCommits` |
| **revert rate** | 该小时区间内 subject 匹配 `/^revert\|^undo\|rollback/i` 的 commit 占比 | 正则匹配 |
| **冲突** | 两个 worker 的 diff 触及同一文件的同一 hunk | merge 时检测 |
| **自主性悬崖** | merge rate 与 revert rate 两条曲线的**最后一次交叉点**的小时数 | 见 §6.2 |
| **$/交付** | 总成本 ÷ 被合并的 worker 数（不是 ÷ 总 worker 数） | 见下方警告 |
| **review 带宽** | 被合并 worker 的 `addedLines + removedLines` ÷ 人工 review 速度常数 | 见 §2.1 |

### 2.1 关于 review 带宽的关键警告

**这是 H1 最容易被误读的地方。**

产出下降可能**不是** agent 变傻，而是**人类 review 不过来**导致合并积压。

所以必须同时记录两个序列：

| 序列 | 含义 | 如果它下降说明 |
|---|---|---|
| **A: merge rate** | agent 交出可用的东西的比例 | agent 变傻 |
| **B: 人工 review 延迟** | 从 worker 退出到你 merge 的时间 | 你不行 |

**H1 只在 A 下降、同时 B 没有显著上升时成立。**

如果 A 和 B 同时下降，那是"agent 越来越乱，你越来越懒得看"——**这是另一个更有意思的结论**，但要说清楚。

### 2.2 $/交付 的口径陷阱

分母必须是**被合并的 worker 数**，不是总 worker 数。

一个跑了 8 小时被辞退的 worker，成本照样发生。如果按总数平均，你会得出"每个交付很便宜"的假象。

---

## 3. 实验设计

### 3.1 因子

| 因子 | 水平 |
|---|---|
| 并发数 N | 1, 2, 3, 4, 6, 8, 12, 16（8 档） |
| 夜晚 | 30 |
| 任务类型 | 测试覆盖 / 重构 / 修 bug / 迁移（4 类，每类至少覆盖到） |

**总运行数 = 8 × 30 = 240 个 worker-night**（实际 worker 数更多，因为 N>1）。

### 3.2 样本独立性（最容易被攻击的点，必须正面处理）

**问题**：如果同一晚跑 8 档，它们共享同一台机器、同一个 repo、同一批任务——那不是独立样本。

**方案：分组轮换设计**

```
第 1–8 夜：每晚跑 1 档，8 夜覆盖 8 档（每档 1 次）
第 9–16 夜：同样 8 档，但任务集换成第二组
第 17–24 夜：第三组
第 25–30 夜：第四组，只覆盖 1/2/4/8 四档（各 1.5 次）
```

**每档的独立性保证**：
- 每档至少 3 个不同的夜晚
- 每档至少 2 个不同的任务类型
- 同一晚只跑一档（不同时跑多档）

**如果时间不允许**（比如只能跑 30 夜），**降级方案**：
只跑 1 / 4 / 8 三档 × 10 夜，牺牲 H2 的精度，保住 H1。

### 3.3 任务集构造

**不要用 benchmark，用真实任务。**

从你自己的 repo 里挑 40 个真实的可并行任务，分成 4 组（每组 10 个），每组覆盖 4 种类型。

**任务可比性**：
- 每组任务的文件数分布中位数接近
- 每组的 LOC 改动预期接近（用历史 commit 估算）
- 每组至少 2 个"看起来可拆但拆不开"的任务（用于测 indivisible 分支）

**记录**：每个任务的 `{id, kind, expectedFiles, expectedLoc}`，任务正文不公开。

### 3.4 控制变量

| 变量 | 控制方式 |
|---|---|
| 模型 | 全程锁一个模型版本，**记下每次运行的实际版本字符串** |
| harness | 全程锁一个 harness 版本 |
| 硬件 | 同一台机器，插电，不休眠 |
| 网络 | 有线优先，记录延迟 |
| 时间段 | 全部在同一时段跑（比如 22:00–06:00），控制 API 负载周期 |
| 温度 | 不用管（context 温度是概念，不是参数） |
| repo | 全程同一个 repo，全程同一个 base commit 范围 |
| 起始状态 | 每夜从 `main` 的同一个 tag 出发 |

### 3.5 混淆因素与对策

| 混淆 | 现象 | 对策 |
|---|---|---|
| **模型静默更新** | 第 15 夜之后突然变好/变差 | 每夜记录模型版本字符串；用版本变化点做分段分析 |
| **任务难度漂移** | 后面的夜任务更难 | 四组任务轮换（§3.2），每组难度预先匹配 |
| **学习效应** | 你自己越跑越熟练，review 变快 | 记录 review 延迟序列（§2.1 的 B 序列） |
| **API 限流** | 某夜大量 429 | 异常夜标记（§6.4），不删除 |
| **机器负载** | 16 档时机器跑满 | 记录 CPU/内存峰值，作为协变量 |
| **prompt 漂移** | 你中途改了 brief | 锁死 brief，改了就当新实验 |
| **repo 状态漂移** | 30 天后 main 前进很多 | 每晚从同一个 tag 出发 |
| **你自己的注意力** | 后半夜你睡了，merge 推迟到早上 | 所有 merge 都在次日同一时段做 |

---

## 4. 数据采集

### 4.1 每条记录

```jsonc
{
  "night": 1,
  "date": "2026-12-06",
  "concurrency": 4,
  "taskGroup": "A",
  "taskKinds": ["test","refactor"],

  "model": { "name": "...", "versionString": "...", "harness": "...", "harnessVersion": "..." },
  "machine": { "os": "...", "arch": "...", "cpuPeakPct": 0, "memPeakPct": 0 },
  "repo": { "baseCommit": "...", "assignableFiles": 0, "loc": 0 },

  "startedAt": "ISO",
  "endedAt": "ISO",

  "workers": [
    {
      "id": "worker-1",
      "status": "done|stray|failed|killed",
      "costUsd": 0.0,
      "costSource": "reported|unavailable",
      "commits": 0, "addedLines": 0, "removedLines": 0,
      "strayFiles": 0,
      "merged": true,
      "reviewDelayMinutes": 0,
      "hourBuckets": [
        { "hour": 1, "commits": 0, "reverts": 0, "edits": 0, "repeatedEdits": 0 }
      ]
    }
  ],

  "conflicts": [ { "workers": ["w1","w2"], "file": "…", "resolvedBy": "human|rerere|abandoned" } ],

  "anomalies": [],
  "notes": ""
}
```

### 4.2 采集频率

| 数据 | 频率 |
|---|---|
| hourBuckets | 每 60 秒（`shift` 内置） |
| cost / commits | 每 60 秒 |
| merge 结果 | merge 后立即 |
| review 延迟 | merge 时补填 |
| 模型版本 | 每夜开跑前 |
| 机器负载 | 每 5 分钟采样 |

### 4.3 存储

`experiments/runs/<date>.json` + `experiments/raw/<date>/*.log`

**原始日志必须保留**（可以脱敏，不能删）。这是可信度的根。

---

## 5. 执行清单

### 5.1 逐日流程

```
22:00  确认工作树干净，切到基线 tag
22:05  记录模型版本字符串、机器状态
22:10  shift init（若是新 repo）/ shift hire <N> --task <组内任务> --dry-run
22:15  确认分配合理，真 hire
22:20  shift run --budget <B> --until 06:00
22:20  肉眼确认第一个 worker 起来了，日志在动
—— 睡觉 ——
06:00  检查 shift ls
06:10  逐个 merge（只合看着对的），记录 review 延迟
06:40  shift report，把整份数据存到 experiments/runs/<date>.json
07:00  填 anomalies 字段（有没有异常）
```

### 5.2 每天必须产出的 3 个播报数字

```
Night {n}/30 · {N} workers · {merged}/{N} merged · ${cost}
```

这条**当晚就发**（X / Discord）。30 条播报本身就是发布前的持续曝光。

### 5.3 中断与补救

| 情况 | 处理 |
|---|---|
| 某夜完全没跑 | 顺延，不补。记录 `missing` |
| 某夜跑到一半挂了 | 保留，标记 `partial`，算半样本 |
| 某夜 API 大量限流 | 保留，标记 `anomaly:rate-limit`，分析时排除 |
| 某夜你自己忘了 merge | 补 merge，但 `reviewDelayMinutes` 记真实值（可能很大） |
| 模型中途更新 | 保留，用版本变化点分段，**不要求重跑** |

**绝不允许补跑后丢掉原来那次的数据。** 所有运行都留下，包括失败的。

---

## 6. 分析方法（**开跑前定稿，事后不许改**）

### 6.1 主图

- 横轴：小时（0 到 12，超过 12 的截断）
- 纵轴：比例（0 到 1）
- 两条线：merge rate（实线）、revert rate（虚线）
- 每个点是该小时所有档位、所有夜晚的**中位数**
- 阴影：IQR（不用标准差，分布明显非正态）

### 6.2 交叉点判定规则

**这是"3.5"这个数字的唯一来源，必须写死。**

方法：**分段线性插值，取最后一次交叉**

```
1. 按小时聚合，得到 mergeRate[h] 和 revertRate[h]，h = 1..12
2. 找所有满足 mergeRate[h] >= revertRate[h] 且 mergeRate[h+1] < revertRate[h+1] 的 h
3. 取【最大的那个 h】（最后一次交叉，不是第一次）
4. 线性插值求精确交叉点：
   t = h + (mergeRate[h] - revertRate[h]) /
           ((mergeRate[h] - revertRate[h]) - (mergeRate[h+1] - revertRate[h+1]))
5. 如果只有一次交叉，就用它
6. 如果一次都没有，报告"未观察到交叉"
```

**为什么取最后一次而不是第一次**：第一次交叉可能是噪声（某个小时恰好 revert 多）。最后一次交叉代表"再也回不去了"——这才是"悬崖"。

**"3.5 小时"这个数字必须由这个公式算出，不允许凭感觉取整。**

### 6.3 置信区间

**bootstrap，5000 次重采样，按「夜」为单位的块重采样（block bootstrap）**。

理由：同一夜的多个 worker 不独立，必须整夜一起重采样。

```
for i in 1..5000:
  随机抽 30 个夜（有放回）
  对抽中的夜算交叉点
取 2.5% 和 97.5% 分位
```

**报告格式**：`3.5h (95% CI: 2.8–4.6)`

如果 CI 宽度超过 ±2 小时，**必须在报告里承认精度不足**。

### 6.4 异常夜剔除

**先标记，后剔除，剔除规则写死：**

| 标记 | 条件 | 是否剔除 |
|---|---|---|
| `rate-limit` | 单夜 429 错误 > 总调用 5% | 剔除 |
| `machine-overload` | CPU 峰值 100% 持续 > 30 分钟 | 剔除 |
| `harness-crash` | harness 进程非预期退出 > 2 次 | 剔除 |
| `human-error` | 你自己操作失误（如忘了 hire） | **保留**，标记但不剔除 |
| `model-update` | 检测到版本变化 | **保留**，分段分析 |
| `partial` | 跑了一半 | **保留**，算半样本 |

**报告时必须同时给出「剔除前」和「剔除后」两个结果。** 只给剔除后会被质疑挑选数据。

### 6.5 子集分析

- 按任务类型（4 类）
- 按并发档位（8 档）
- 按 repo 规模（只有 1 个 repo，所以这条做不了 —— 要诚实说明）

### 6.6 什么情况下宣布假设不成立

| 假设 | 不成立的条件 |
|---|---|
| H1 | 交叉点不存在，或 bootstrap CI 覆盖 [0, 12] 全域 |
| H2 | 1→16 档的边际交付始终为正且单调 |
| H3 | 冲突数 / N 的比值随 N 下降（亚线性） |

**宣布不成立要写成正式段落，不能藏在括号里。**

---

## 7. 三种结果的发布策略

### 7.1 如果曲线符合预期（有悬崖）

```
We gave 8 coding agents 240 night shifts.

Merge rate climbs until hour 3.5. Then it crosses revert rate,
and never crosses back.

30 nights. 8 concurrency levels. One repo. Raw logs, either way.
```

### 7.2 如果曲线是平的（越久越好）

```
We expected to find a cliff. We did not.

Across 240 agent-nights at 8 concurrency levels, merge rate kept
climbing. There is no hour where autonomy turns against you —
at least not on this repo, with this model, in this month.

That is a more useful result than the one we were looking for,
and it is the one we got. Data and scripts, either way.
```

### 7.3 如果数据一片混乱（无信号）

```
We ran 240 agent-nights and could not measure a stable curve.

Variance between nights swamped any within-night trend. Here is
the full dataset, here are the three analyses we tried, and here
is why each failed.

If you think we measured the wrong thing, the scripts are here.
```

**三种都发。** 第三种最难发，但它建立的信任比前两种加起来都多。

---

## 8. 可信度加固

### 8.1 预注册（最强的信号）

**开跑前 7 天**，把这份文档的第 1、2、6 节（假设、操作化定义、分析方法）发布到一个公开 gist 或 repo，带时间戳。

**这不保护你免于失败，它保护你免于"事后编故事"的指控。**

### 8.2 必须公开的东西

| 项 | 形式 |
|---|---|
| 数据集 | JSON，一条夜一文件 |
| 分析脚本 | Python/R，能一键复现三张图 |
| 原始日志 | 脱敏后的 `.log`（路径替换为 `src/**`） |
| 任务分类 | 只公开 `{id, kind, expectedFiles}`，不公开任务正文 |
| 版本字符串 | 每夜的模型/harness 实际版本 |

### 8.3 主动披露的弱点（写在报告开头，不藏在末尾）

1. **只有一个 repo。** 结论不能外推到所有项目。
2. **只有一个模型。** 换模型可能换悬崖位置。
3. **n = 30。** CI 会很宽。
4. **"有效产出"用"被合并"代理。** 合并了不代表好。
5. **你自己是唯一的 reviewer。** 你的判断引入了偏差。
6. **30 天横跨可能的模型更新。**

### 8.4 如何回应"你只测了一个 repo"

> 对。这是最弱的环节，我们写在第一段。
>
> 但它仍然有用：如果你在多 repo 上测出不同的悬崖位置，那本身就是更有价值的发现。
> 我们的脚本可以直接跑，欢迎你测五个 repo 然后推翻我们。

---

## 9. 成本与边界

### 9.1 成本估算

```
单 worker-小时成本 ≈ $0.5 – $1.0（视模型）
平均每夜：N 档 × 8 小时 × $0.75
```

| 档位 | 每夜成本 | 30 夜总成本（8 档轮换，每档约 3.75 夜） |
|---|---|---|
| 1 | ~$6 | ~$22 |
| 2 | ~$12 | ~$45 |
| 3 | ~$18 | ~$68 |
| 4 | ~$24 | ~$90 |
| 6 | ~$36 | ~$135 |
| 8 | ~$48 | ~$180 |
| 12 | ~$72 | ~$270 |
| 16 | ~$96 | ~$360 |
| **合计** | — | **约 $1,170** |

**降级到 3 档（1/4/8）× 10 夜：约 $280。**

建议先跑降级版，确认流程没问题，再决定要不要跑全量。

### 9.2 不测什么

- 不测别人的私有代码
- 不测未经授权的系统
- 不测 16 以上的并发（收益已经明确为负，没必要烧钱）
- 不测不同模型之间的对比（那是另一个实验，且很容易被质疑中立性）

### 9.3 数据脱敏

按 `docs/14-PUBLIC-DATA-SPEC.md` 执行。核心三条：

- 文件路径 → 只留深度和扩展名
- commit message → 只留类型前缀
- 任务正文 → **永不公开**

---

## 10. 一页纸摘要（开跑时贴在屏幕上）

```
假设：H1 时间 / H2 并发 / H3 交互
样本：30 夜 × 8 档，分组轮换，同夜只跑一档
锁死：同一个模型版本、同一个 repo tag、同一时段
每夜必做：记版本 → hire → run → 睡 → merge → 存 JSON → 发播报
分析：分段插值取【最后一次】交叉；block bootstrap 5000 次；IQR 不用 SD
剔除：先标记后剔除，规则写死，剔除前后都给数
发布：三种结果都发
```

---

*本协议第 1、2、6 节必须在开跑前 7 天公开。事后修改任何一条，整个数据资产立即归零。*
