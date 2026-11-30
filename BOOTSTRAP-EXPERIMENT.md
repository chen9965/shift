# 今晚就开跑 —— 不等代码的实验启动手册

> **前提：这个实验不需要 shift。**
>
> shift 现在跑不起来，但 Autonomy Cliff 需要的东西它一样都不缺：
> 四个独立工作区、四个并发 agent、逐小时 commit 时间戳、revert 计数。
> 这些用 `git` 和终端就能做。
>
> **产品只是把这 5 条命令自动化。而这 5 条命令，今晚就能跑。**

---

## 为什么不能等

原计划是「写代码 → 跑实验 → 发布」，那是 **12/05 → 02 月**。

换成「现在跑实验 → 同时写代码 → 1 月初发布」，你提前一个月，而且开局强度完全不同：

| | 先做产品 | 先跑实验 |
|---|---|---|
| 发布时说 | "我做了个 tool，请试试" | "我们跑完 240 个 agent-night，数据在这" |
| 有没有交付 | 没有，只有承诺 | 有，数据先于产品 |
| 连载时长 | 0 | 30 天 |
| 需要的许可 | 求人支持 | 不需要 |

**第二种没有"请支持我们"这个环节。**

---

## 前置：一次性准备（30 分钟）

### 1. 选实验 repo

| 条件 | 为什么 |
|---|---|
| 你能公开谈论它 | 数据要能公开 |
| ≥ 200 个可分配源文件 | 少于这个拆不出 4 份 |
| 有测试 | 否则"有效产出"没法判断 |
| 目录边界清楚 | `packages/` 或清晰分层 |
| **不是 monorepo 地狱** | 第一个实验别选最难的 |

### 2. 打基线 tag

```bash
cd <你的实验 repo>
git checkout main && git pull
git tag exp-baseline && git push origin exp-baseline
```

**30 夜都从这个 tag 出发。** 不然 repo 会漂移到无法比较。

### 3. 建实验目录

```bash
mkdir -p experiments/runs experiments/raw
```

在你的仓库外，或者一个独立的 `shift-experiments` repo 里。

### 4. 造第一份 worker brief

不需要 shift，手写一份就够。四份几乎一样，只换文件名：

```markdown
你是 worker-1。有 3 个别的 agent 在别的 checkout 里并行工作，你们互相看不见。

# 任务
给 src/<模块> 里的导出函数补单元测试。

# 你可以修改的文件
只允许改这些（改别的，你的整个 branch 会被丢弃）：
  - test/<模块>/xxx.test.ts
  - test/<模块>/yyy.test.ts

# 谁都不能改
  - package.json
  - tsconfig.json
  - 任何 lockfile

# 工作协议
1. 小步 commit，祈使句主语
2. 维护 WORKLOG.md：改了什么、试过什么放弃、为什么
3. 你约有 8 小时。不收敛就停下写诚实现状，不要空转
4. 禁止 git reset --hard / clean -fd / force push，不碰 .git
5. 完成后跑测试、commit、打印一段总结
```

存成 `experiments/brief-worker-1.md` 到 `-4.md`。

**这四份 brief 就是将来 `shift hire` 的产物。** 手写一遍，你就知道产品该生成什么。

---

## 每晚的流程（15 分钟启动）

### 启动

```bash
# 1. 确认干净、回到基线
cd <实验 repo>
git status --porcelain          # 必须为空
git checkout main

# 2. 建四个工位
for i in 1 2 3 4; do
  git worktree add ../w$i -b exp-night$1-w$i exp-baseline
done

# 3. 依赖与环境（按你的项目调整）
for i in 1 2 3 4; do
  ln -s "$(pwd)/node_modules" ../w$i/node_modules 2>/dev/null
  cp .env ../w$i/.env 2>/dev/null
done

# 4. 四个终端，各跑一个
# 终端 1:
cd ../w1 && claude -p "$(cat ../experiments/brief-worker-1.md)" --permission-mode bypassPermissions --output-format json > ../experiments/raw/night1-w1.json
# 终端 2/3/4 同上，换 w2/w3/w4
```

**时间**：15 分钟。熟悉之后 5 分钟。

### 睡前

```bash
# 记下这一刻
echo "Night $1 started at $(date -Iseconds)" >> experiments/log.txt
```

### 早上

```bash
node bootstrap/night.mjs collect $1
```

（脚本见下面「数据采集」）

---

## 数据采集

脚本已经写好了：**`bootstrap/night.mjs`**（约 130 行，零依赖）。

```bash
node bootstrap/night.mjs collect 1
```

它做四件事：

1. 扫 `../w1` 到 `../w16`，逐个读 `git log --format=%ct%x09%s exp-baseline..HEAD`
2. 把 commit **按时间戳分桶**（从第一次 commit 起算，每 3600 秒一桶，最多 12 桶）
3. 从 `experiments/raw/night<N>-w<i>.json` 里读 `total_cost_usd`
4. 写出 `experiments/runs/night-NN.json`，**格式与将来 `shift export --raw` 兼容**

最后打印一条可直接复制到推文的播报：

```
Night 1/30 · 4 workers · 3 produced · 41 commits (2 reverts) · $4.82
```

### 为什么脚本必须存在

不是为了让事情变简单，是为了**让连载能撑满 30 天**。

手动数 4 个 worktree 的 commit、配 revert、算成本 —— 第一晚会做，第七晚就懒得做，第三十晚已经放弃。

**连载断掉的原因从来不是没数据，是采集太麻烦。**

### 数据格式的三个不可变字段

`hourBuckets` 里的 `hour` / `commits` / `reverts` / `repeatedEdits` —— 与 `docs/02-TECH-SPEC.md` 里定义的完全一致。

这样 12 月底切换到手写脚本跑的数据，和 1 月 shift 跑的数据**能合并进同一张图**。

格式不一致会让 30 夜数据在最后一天作废。

---

---

## 30 天播报模板

### 基础模板（前 10 天）

```
Night {n}/30 · {N} workers · {merged} produced · {commits} commits ({reverts} reverts) · ${cost}
```

### 前 5 天示例（照这个改数字）

```
Night 1/30 · 4 workers · 3 produced · 41 commits (2 reverts) · $4.82
Night 2/30 · 4 workers · 4 produced · 53 commits (1 reverts) · $5.10
Night 3/30 · 2 workers · 2 produced · 28 commits (0 reverts) · $2.40
Night 4/30 · 6 workers · 4 produced · 71 commits (6 reverts) · $8.33
Night 5/30 · 4 workers · 3 produced · 47 commits (3 reverts) · $5.04
```

### 什么时候加料

| 触发 | 加什么 |
|---|---|
| 出现第一次 revert | 加一句 `first revert. worker-2 undid its own work at hour 3.` |
| 某个 worker 改了不该改的文件 | 加一句 `worker-3 touched package.json. branch discarded.` |
| 成本异常高 | 加一句 `most expensive night so far.` |
| 你自己没睡好 | 加一句 `I reviewed 41 commits before coffee.` |
| 第 10 / 20 天 | 加一张累积曲线图 |
| 第 30 天 | 长文 + 完整数据集 |

### 三条纪律

1. **只发数字，不发感受**（除了偶尔一句，见上表）
2. **不做预测**。第 5 天不要说"我猜悬崖在第 4 小时"
3. **失败照发**。跑挂了就发"Night 7: runner crashed at 2am. Zero data. Restarting."

**第 3 条最重要。** 一个只发成功的连载是广告，一个连失败都发的连载是实验。

---

## 异常处理

| 情况 | 怎么办 |
|---|---|
| 某晚完全没跑 | 顺延，不补。记 `missing` |
| 跑到一半挂了 | 保留，标 `partial`，算半样本 |
| agent 大量限流 | 保留，标 `anomaly:rate-limit` |
| 你忘了 merge | 早上补，但 review 延迟记真实值 |
| 模型中途更新 | 保留，记录版本字符串，分析时分段 |

**绝不允许补跑后丢掉原来那次的数据。**

---

## 成本控制（30 夜预算）

```
单 worker-小时 ≈ $0.5 – $1.0
每夜 N 档 × 8 小时 × $0.75
```

| 方案 | 30 夜总成本 |
|---|---|
| **最小可行**：4 worker × 30 夜 | **≈ $720** |
| 三档轮换（2/4/8） | ≈ $1,260 |
| 完整（8 档） | ≈ $1,170（每档只跑 3-4 夜） |

**建议先跑最小可行版**：锁定 4 worker，跑满 30 夜。
牺牲 H2（并发维度），但 H1（时间维度）的数据最完整，而 H1 才是"悬崖"的来源。

预算不够就降到 2 worker × 30 夜（≈$360），数据仍然有效。

---

## 什么时候切换到 shift

不设固定日期，设**判据**：

```
[ ] shift run 能稳定拉起 4 个 worker，且日志流式落盘
[ ] shift report 能出星级表格
[ ] 采集的 hourBuckets 与手写脚本的格式一致
```

三条都满足就切。**切换那天不要重复跑同一夜** —— 把手工版和 shift 版当成两个数据源，分别标注。

---

## 今晚的动作（照这个顺序，20 分钟）

```bash
# 1. 选 repo
cd <你的实验 repo>

# 2. 打基线
git checkout main && git pull && git tag exp-baseline

# 3. 建目录
mkdir -p experiments/runs experiments/raw

# 4. 写 brief（复制上面模板，改 4 份文件路径）

# 5. 建 4 个工位
for i in 1 2 3 4; do git worktree add ../w$i -b exp-night1-w$i exp-baseline; done

# 6. 开 4 个终端跑起来

# 7. 发第一条
#    Night 1/30 · 4 workers · ...
```

---

**最后一句。**

这个实验真正的产出不是那条曲线，是**你连续 30 天在做一件事**这件事本身。

工具可以被抄，代码可以被覆盖，曲线可以被更大的样本推翻 —— 但"有人在连续 30 天公开记录自己产品的失效点"这件事，没人能抄走。

这才是热度真正长出来的地方。
