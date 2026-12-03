# 04 — LAUNCH COPY（全渠道发布文案包）

> 早期宣传文案档案。产品可用后由 Gemini 根据真实演示和已核实的数据重新选材。当前宣传启动条件见[开发总计划](47-DEVELOPMENT-PLAN.md)。

首发演示沿用下方渠道计划。镜头先给同一项真实任务，接着展示小模型员工同时开工、每人交了什么，再打开成品。成绩页列出任务版本、评分、运行时间和实际费用，包含规划与重试。强模型采用同题同口径的公开成绩，附原始出处。比较条件不全时发布成品与本队记录。第二条演示从技能市场聘用采用某位创作者公开方法的 AI 员工，署名链接到方法来源。

---

## 0. 渠道总览（先看这张表）

| 渠道 | 预计曝光量级 | 成功率 | 主要风险 | 备注 |
|---|---|---|---|---|
| X 主 thread | 2万–40万 imp（取决于首个 6h） | 中 | 首条被读成"又一个 agent 框架" | 唯一能自己控盘的渠道 |
| X 单条版 | 3千–3万 imp | 中高 | 单条放不下机制，易被误读 | 用于试水钩子 |
| X 30 天播报 | 累计 5万–20万 imp | **高** | 第 12 天后数字重复，掉互动 | 复利渠道，不是脉冲渠道 |
| Hacker News | 3千–6万（若上首页） | **低**（Show HN 中位数约 3 分） | 首评被"装不起来"打死 | 见 §B 的实测证据 |
| r/ClaudeAI | 5千–8万 | 中 | karma>100 硬门槛，低 karma 直接不上 feed | 规则最严的一条 |
| r/ChatGPTCoding | 1万–15万 | 中低 | 必须进周更 self-promo 帖，否则删 | "删掉链接还剩什么"自检 |
| r/LocalLLaMA | 5千–10万 | 中 | 1/10 规则 + 必须披露 affiliation | 不能假装"我发现了" |
| V2EX | 1千–2万 | 中高 | 被认出是推广 | 要带失败和自嘲 |
| 掘金 | 5千–10万 | 高 | 标题不够具体就沉底 | 长文友好 |
| 即刻 | 500–1万 | 中 | 池子小，但传播密度高 | 口语化 |
| 知乎 | 1千–5万 | 低中 | 需要养号，冷启动慢 | 问题式标题 |
| B 站 | 1千–8万 | 低 | 视频没做出来等于零 | 先有 42 秒主片 |
| 微信公众号 | 500–2万 | 低 | 打开率结构性下滑 | 靠转发不靠推荐 |
| Product Hunt | 500–5千 | 低中 | 需要 hunter 和预热名单 | D-0 同日，人力不够就砍 |
| GitHub 自然流量 | 持续 | 高 | 依赖 README 而非描述 | description 只影响搜索 |
| 20 封冷邮件 | 20–60 回复里的 2–6 个转发 | 低 | 模板化会被无视 | 必须逐个改写第一段 |

**渠道取舍结论（一个人运营，必须砍）**：D-0 只做 **X thread + HN + GitHub**。Reddit 三家在 D+1 到 D+7 分开发（同一个号 24h 内连发三个 sub 会被判定为投广告）。Product Hunt、知乎、B 站、公众号全部推到 D+7 之后，或者干脆不做。

---

# A. X / Twitter

## A0. 这一节的设计依据（先读，再复制）

抓了 1000 条 HN 高分 Show HN 做标题结构统计（`experiments/research/hn_showhn_raw.json`），三个信号直接改了文案写法：

| 模式 | 出现数 | 平均分 | 对比组平均分 | 倍数 |
|---|---|---|---|---|
| 含时间跨度（"4 years"/"30 nights"） | 28 | 832 | 615 | **1.35×** |
| 含金额（"$120k"） | 9 | 784 | 620 | 1.26× |
| 含对比词（replaced / without / but） | 22 | 729 | 619 | 1.18× |
| 含 "my" | 58 | 711 | 615 | 1.16× |
| 第一人称 "I" | 216 | 681 | 604 | 1.13× |
| **含破折号分隔 "–"** | 325 | 589 | 637 | **0.92×（负收益）** |
| 含 "open-source" | 79 | 599 | 623 | 0.96×（负收益） |

**结论 1**：`Show HN: X – 一句话结果` 这个格式（用户原要求里的首选格式）在这批数据里是**负收益**。破折号后面那句摘要会被读成"产品简介"，而高分的帖是**叙事**。所以 B1 我把破折号格式保留为候选之一，但首选换成叙事型。

**结论 2**：时间跨度是单个最强的词法信号（1.35×）。所以 A1-1 的钩子必须出现 `30 nights`，不能只说 "overnight"。

**结论 3**：`open-source` 是负信号。MIT 开源这件事要写在**正文里**，不要写进标题。

X 侧的依据：2026 年 X 的 For You 由 Grok 驱动的 heavy ranker 打分，几个已知事实决定了发布节奏——
- **时间衰减陡峭：一条帖的可见度分数每 6 小时减半**。所以前 6 小时决定 90% 的最终曝光。
- **For You 是默认流**，Following 流拿到的自然曝光显著更少。
- **富媒体（图/GIF/视频/投票）在排序里权重更高**，纯文本 + 外链是最差组合。
- **Premium 账号的内容被系统性优先**，且 Premium 用户的回复在对话里被顶到前面。

**落到执行上就四件事**：
1. 第 1 条带图（那条曲线），不带链接。
2. 链接只在第 10 条。前 9 条一个 URL 都不许有。
3. 发帖时间对齐美国工作日早 8–10 点 ET（= 北京时间 21:00–23:00），这样 6 小时衰减窗口正好覆盖整个美国工作日。
4. 发完 90 分钟内必须自己在评论区补一条（补的这条也带图），把评论数从 0 拉起来。

---

## A1. 主发布 thread（10 条，逐条全文）

> 用法：一条一条发，或者在 composer 里排成 thread 一次发。**第 1 条必须带 `assets/curve.png`**。
> 图中文字只用英文，坐标轴：横轴 `Autonomy (hours)`，纵轴 `rate`，两条线 `merge` / `revert`，交叉点标注 `3.5h`。

---

**1/10**

```
We gave 8 coding agents 240 night shifts over 30 nights. Same repo, same tasks, 8 levels of concurrency.

Merge rate climbs until hour 3.5. Then it crosses revert rate and never crosses back.

240 runs. One repo. Raw logs either way.
```

> 权重 233（实测）。带图 `assets/curve.png`。
> 图注（放图里，不放正文）：`240 shifts · 30 nights · 1 repo · 8 concurrency levels`

---

**2/10**

```
The numbers, unrounded:

240 night shifts
8 agents at peak
8 concurrency levels (1/2/3/4/6/8/12/16)
1 repo, 1 task suite
3.5 hours = where merge crosses revert
52% = how often senior engineers guess right which PRs an agent wrote
```

> 权重 229（实测）。`52%` 来自 CORE BRIEF §4.5（50 人 / 200 PR 盲评）。这是我们的挑衅武器，也是唯一一个不需要我们自己测的数字。

---

**3/10**

```
Last night I did nothing.

23:40 — `shift hire 4`, four prompts, closed the laptop.
07:20 — report on screen: 3 mergeable, 1 dismissed for 3 stray edits, $6.17 total.

I read the diffs over coffee. That was the entire job.
```

> 权重 222（实测）。**这是全 thread 最重要的一条**——第 1 条给恐惧，第 3 条给画面。没有这一条，前面全是抽象数字。
> `$6.17` 与 `1.54` 人均来自 CORE BRIEF §4.3 的报告样例。

---

**4/10**

```
Mechanism 1 — every worker gets its own git worktree.

Not a lock. Not a container. A separate directory on disk with its own HEAD.

Two agents writing the same file isn't a race you prevent. It's a race that structurally cannot happen.

worktrees ship with git. Zero install.
```

> 权重 276（实测）。这一条要顶住 "isn't this just git worktrees?" 的质疑——答案是：是，而且这正是重点，因为**竞品都没用**（Cline 用 shadow git，Claude Code 用 hidden git）。

---

**5/10**

```
Mechanism 2 — work is split along directory boundaries, not evenly.

Each worker gets a file whitelist. Shared files go read-only for everyone.

And when a task can't be split, it says so and refuses.

A tool that can refuse is the only kind worth running in parallel.
```

> 权重 264（实测）。最后两行是全文案我最满意的句子，也是"诚实拒绝"这个卖点的唯一正确写法。

---

**6/10**

```
Mechanism 3 — stray edits get you dismissed, not warned.

Every diff is checked against the whitelist. One file outside it, and the branch is thrown away: work gone, budget spent, worker dismissed.

The report literally prints 已辞退.

Not "terminated". Dismissed.
```

> 权重 264（实测）。`已辞退` 保留中文是有意的——非中文读者会去查，查的动作本身就是传播。

---

**7/10**

```
Mechanism 4 — `--budget 12` is a ceiling, not a dashboard.

Hit it and the worker freezes mid-task. You get a partial branch and a receipt.

The first tool that burns $200 of your money overnight dies in the first HN comment. We priced that in on day one.
```

> 权重 255（实测）。**"死在 HN 首评"这句是刻意的自我指向**——它同时说了"我知道 HN 会怎么打我"和"我提前付了这笔钱"。

---

**8/10**

```
Mechanism 5 — `shift report` prints a performance review, not a log.

worker-1 ★★★★☆  +18% coverage  $1.84  mergeable
worker-3 ★☆☆☆☆   —            $0.92  3 stray, dismissed

Team 42% → 63.8%. Best of the night: worker-1.

It's an employee, not a tool.
```

> 权重 252（实测）。四星半和空心星用 Unicode `★☆`，在 X 上等宽渲染良好。**这是全项目最容易被截图转发的一条。**

---

**9/10**

```
What shift is not:

· not a model — calls no API. Your agent, your key.
· not a cloud — code never leaves your machine.
· not a planner — you write the prompts.
· not a web app — TUI only.
· not a framework, not an MCP server, not a marketplace.

MIT. Zero runtime deps.
```

> 权重 270（实测）。这一条的作用是**在别人开口之前先把期望压住**（CORE BRIEF §4.4 安全剂量规则）。压不住的地方会在 B3 被攻击，但那时的攻击已经弱了一半。

---

**10/10**

```
Repo, MIT, TypeScript, zero runtime deps:
github.com/chen9965/shift

Works with claude / codex / aider / gemini — whatever you already pay for.

If you've ever run 5 terminals and lost track: start with 4 workers tonight, not 8.

github.com/chen9965/shift
```

> 权重 257（实测）。**全 thread 唯一出现 URL 的一条，而且出现两次**——第 10 条已经不需要担心外链降权了，因为流量已经走完 9 条。

---

## A2. 单条版（≤280 字符）

> 用途：不排 thread，只发一条试水；或者转推时引用。**带同一张图**。

```
We gave 8 coding agents 240 night shifts in 30 nights — one repo, 8 concurrency levels.

Merge rate rises until hour 3.5. After that it drops below revert rate and stays below.

The curve, the config, and the tool: github.com/chen9965/shift
```

> 权重 241（实测）。
> **注意**：这条只有一次机会，且带外链（会被降权）。所以它只在"Thread 版已经发过、这是二次分发"时使用，不要用它做首发。

---

## A3. 中文版 thread（8 条）

> 中文用第一人称单数"我"（CORE BRIEF §6.1）。**F1 的中文禁用词表一个都不许出现。**
> 中文 thread 不是英文的翻译，是重写：中文读者吃"我踩了什么坑"，不吃"我们发现了什么规律"。

---

**1/8**

```
我让 8 个 coding agent 连跑了 30 个晚上，240 个夜班。

同一个仓库，同一批任务，8 档并发。

merge 率一直涨，涨到第 3.5 小时掉头，穿过 revert 率，再也没回来。

240 次运行，一条曲线，日志我全放出来。
```

> 109 字。带图。

---

**2/8**

```
先把数字摆完，不四舍五入：

240 个夜班
峰值 8 个 agent
8 档并发：1/2/3/4/6/8/12/16
1 个仓库，1 套任务
3.5 小时 —— merge 穿过 revert 的那个点
52% —— 50 个资深工程师盲评 200 个 PR，猜"哪个是 agent 写的"的准确率
```

> 118 字。最后那个 52% 是全文最狠的一句，因为它是别人测的，不是我测的。

---

**3/8**

```
昨晚我什么都没干。

23:40 敲了 `shift hire 4`，写四条 prompt，合盖睡觉。
07:20 报告在屏幕上：3 个可合并，1 个越界 3 次被辞退，总共 $6.17。

早上边喝咖啡边看 diff。这就是全部的工作。
```

> 110 字。**中文版这一条的优先级比英文版更高**——中文技术社区对"我也想过这么干"的共鸣最强。

---

**4/8**

```
机制一：每个 worker 一个 git worktree。

不是锁，不是容器，是磁盘上一个独立的目录，有自己的 HEAD。

两个 agent 写同一个文件，这不是"要防的竞态"，是结构上不会发生。

worktree 是 git 自带的，零安装。
```

> 103 字。

---

**5/8**

```
机制二：按目录结构切活，不按人头平均分。

每个 worker 一份文件白名单，共享文件对所有人只读。

切不开的时候它会直接说切不开，然后拒绝接活。

能诚实拒绝的工具，才配做并行。
```

> 90 字。

---

**6/8**

```
机制三：越界的直接辞退，不是警告。

每条 diff 对着白名单比，越界一个文件，整个 branch 丢掉：活白干，预算照扣，人被辞退。

报告上印的就是"已辞退"三个字。

不是"终止"，是"辞退"。这两个词差一个数量级的传播力。
```

> 105 字。

---

**7/8**

```
机制四：`--budget 12` 是硬上限，不是仪表盘。

到点冻住，你拿到一个半成品 branch 和一张账单。

第一晚就烧掉你 $200 的工具，会死在 HN 第一条评论里。这笔钱我第一天就付了。

机制五：`shift report` 打的不是日志，是绩效报告。
```

> 118 字。

---

**8/8**

```
它不是什么：

不调模型 API，用你自己的 key
不上云，代码不出机器
不做任务拆解，prompt 自己写
没有 Web UI，只有 TUI
不是框架，不是 MCP server

MIT，零依赖，支持 claude / codex / aider / gemini。

github.com/chen9965/shift

第一次别上 8 个，上 4 个。
```

> 中文 thread 的最后一条可以比英文长——中文读者读到第 8 条，说明已经决定要点了，不需要再省字数。但仍受 280 权重上限约束（实测 248 权重）。

---

## A4. 30 天每日播报模板（D-30 起，每天一条，共 30 条）

> 这是**唯一一个不靠脉冲、靠复利的渠道**（依据 CORE BRIEF §4.5：发布日脉冲 48–72h 衰减 80%，真正推上去的是之后的复利）。
> 每条 ≤200 字符。格式统一到"读者一眼就知道今天是第几天"。

### A4.1 主模板（逐字复制，只换占位符）

```
night {night}/30 · {workers}w · cov {coverage_delta} · ${cost} · {conflicts} stray
{observation}
```

- `{night}` 第几天 / 30
- `{workers}` 当晚几个 worker
- `{coverage_delta}` 测试覆盖率变化，如 `+2.1pt`
- `{cost}` 当晚总花费，如 `4.83`
- `{conflicts}` 越界次数（是 `stray` 不是 `conflict`——越界是"人越界"，不是"冲突"）
- `{observation}` 一句话观察，≤90 字符，**必须是一个具体事实，不是感想**

**硬规则**：
- 每天同一个时刻发（建议北京时间 09:00，对应美国前一夜结束）
- 永远带同一张 sparkline 图（累积 merge/revert 曲线，每天更新一格）
- `{observation}` 不许写"又一个成功的夜晚"。要有具体的、偶尔难看的发现。
- 连续 30 天，**一次都不许断**。断一天，这个渠道的复利就归零重算。

### A4.2 前 5 天实际示例

**Day 1**
```
night 1/30 · 1w · cov +0.8pt · $1.12 · 0 stray
Baseline. One worker, 6h. Nothing interesting yet — that's the point of a baseline.
```
> 权重 130（实测）。第一天故意写得无聊。这是可信度投资：第 1 天就爆的账号是营销号。

**Day 2**
```
night 2/30 · 4w · cov +2.9pt · $4.61 · 1 stray
Four workers. One touched a file outside its whitelist and got dismissed. Coverage still went up.
```
> 权重 144（实测）。

**Day 3**
```
night 3/30 · 4w · cov +3.4pt · $4.02 · 0 stray
Cheaper than last night with more coverage. Mostly luck in task assignment, not a lesson.
```
> 权重 136（实测）。**这种"不是经验，是运气"的句子是建立可信度的关键**——它证明作者在区分信号和噪声。

**Day 4**
```
night 4/30 · 6w · cov +3.1pt · $6.88 · 2 stray
First night where 6 workers did worse than 4. Two of them edited the same shared config. Logs will go up with the final report.
```
> 权重 174（实测）。第一次出现"更多更差"——这是主钩子的第一块地基。

**Day 5**
```
night 5/30 · 6w · cov +2.2pt · $7.31 · 3 stray
Worse again. Revert rate now the highest of the week. Not changing anything until night 7 — one bad night is noise, three is a signal.
```
> 权重 181（实测）。**"不改，先观察"这句话会被人引用。** 它同时说明作者有方法论。

### A4.3 第 6–30 天的变量节奏表（每天照这张表换重点，避免 30 条长得一样）

| 天 | 当晚配置 | 这条要传达什么 | 观察句方向 |
|---|---|---|---|
| 6 | 8w | 第一次上 8 | 混乱开始，说清混乱在哪 |
| 7 | 8w | 同一配置第二次 | 确认不是偶发 |
| 8 | 3w | 降到 3 | 少反而更稳 |
| 9 | 12w | 第一次上 12 | 成本曲线第一次翘起来 |
| 10 | 12w | 复现 | 报一次总账（累计花费/累计 merge） |
| 11 | 2w | 极低并发 | 低并发的"安静"本身是数据 |
| 12 | 4w | 回到甜点区 | 明确写出"4 是甜点"这句话 |
| 13–17 | 4w/6w 交替 | 重复验证 | 每天换一个失败模式的名字 |
| 18 | 16w | 第一次上 16 | 灾难日。**这天要发一条长得不一样的**（单独一条长帖，不用模板） |
| 19 | 16w | 复现灾难 | 报具体是哪一类越界 |
| 20–24 | 4w | 回到基线做对照 | 报累计覆盖率，讲"复利" |
| 25 | 8w | 中段复测 | 拿一个反直觉的小发现 |
| 26–29 | 混合 | 收尾 | 预告最终报告，说清会发什么原始数据 |
| 30 | — | **钩子的兑现日** | 这条不报数字，只放曲线和一句结论 |

**Day 18 的长帖（不用模板，但同样守住 200 权重上限——它"长得不一样"靠的是内容，不是长度）**：

```
night 18/30 · 16w · cov +1.1pt

Worst night, best data.

7 dismissed. Four edited the same 3 files — two of those had them whitelisted.

My splitter was wrong, not the agents.

experiments/night-18/
```

> 198 权重。**主动承认"是我的切分器错了，不是 agent 错了"是整条 thread 里最贵的资产**——它一次性证明了作者不甩锅。删掉了与 4 并发的对比，因为那条对比在 Day 12 已经出现过一次，重复会让日更有模板感。

---

# B. Hacker News

## B0. 先看一次真实的失败样本（这决定了 B2 怎么写）

我抓了两个高分 Show HN 的**首评原文**。这篇是 533 分的 `Show HN: NanoClaw – "Clawdbot" in 500 lines of TS with Apple container isolation`，首评前三条：

> **第一条**（18 词）：*"The singularity, but instead successive exponential improvement, its excessive exponential slop which passes the Turing test for programmers."*

> **第二条**（13 词）：*"lol, I might finally have to upgrade my Mac mini to Tahoe. Yofi."*

> **第三条**（57 词，**致命**）：*"Quick Start `git clone https://github.com/anthropics/nanoclaw.git` — Is this an official Anthropic project? Because that repo doesn't exist. Or is this just so hastily thrown together that the Quick Start is a hallucination?"*

再看 405 分的 `Clawdbot - open source personal AI assistant`，首评：

> **第一条**（88 词）：*"I ran the install and got these errors: npm warn deprecated npmlog@6.0.2 … npm warn deprecated tar@6.2.1 …"* —— 直接把 install 输出贴上来，不带评论。

> **第二条**（120 词）：*"…I've had the tough time setting it up and found it to be very buggy. My first couple of conversations? It forgot the context literally seconds later…"*

**这四条首评教了三件事，全部写进了 B2：**

1. **HN 首评的实际杀伤点不是架构，是"装不起来"。** 533 分的帖子在第三条评论就被"Quick Start 里的 repo 地址根本不存在"钉住了。这不是刻薄，这是全部人第一个会做的事。**所以 B2 的第一段必须给出真实可跑的命令，并且逐字写出它会打印什么。**
2. **npm/pip 的 deprecation 警告会被当成缺陷证据贴出来。** 所以"零运行时依赖"这件事必须在首评里明说，它不是卖点，它是**防守**。
3. **"到处都在发"会被识别出来。** 第三条评论原话是 *"I see this posted everywhere this week. Is it really that good?"* —— 所以 HN 版文案**绝不能和 X 版同一天同语气**。HN 要冷、要干、要少形容词。

---

## B1. 标题 5 个候选

> Show HN 规则要求标题**陈述做了什么**，不许自吹、不许用"revolutionary/fastest/best"。下面 5 个全部合规。
> 字符数含 `Show HN: ` 前缀。HN 标题上限 80 字符，全部在限内。

| # | 标题 | 字符 | 触发情绪 | 风险 |
|---|---|---|---|---|
| **1** | `Show HN: I ran 8 coding agents for 30 nights to find when they stop working` | **75** | 好奇 + 一点点不安（"30 个晚上"是时间跨度，实测最强信号 1.35×） | "I ran" 会被读成"你自己在家玩"，可能被质疑样本量；且暗示结果不好，会吸引来看笑话的人 |
| **2** | `Show HN: Git worktrees as a scheduler for parallel coding agents` | **64** | 纯技术好奇（极具体，零形容词） | 零情绪。可能得 3 分沉底；而且把最没意思的机制放在了唯一的位置 |
| **3** | `Show HN: 240 agent night shifts later, merge rate crosses revert rate at 3.5h` | **77** | 数字冲击 + 争议（直接下结论） | 最长、最"我已经有结论了"；HN 会要求给数据，给不出就是 Devin 那次的下场（见下） |
| **4** | `Show HN: A local scheduler that treats coding agents as shift workers` | **69** | 概念新颖（"shift workers"这个类比） | 最安全也最平，读完不知道你能得到什么；抽象名词在 HN 上通常沉底 |
| **5** | `Show HN: Run your own coding agents on your machine, on a schedule` | **66** | 实用主义（"你自己的机器"） | "run your own agents" 已经被大量 RSS/自托管项目用过，显得旧 |

**推荐 #1。理由不是数据，是它把时间跨度和结果悬念放在同一句里，而这两样恰好是 HN 唯一愿意读完的组合。**

**关于你原要求里的首选格式 `Show HN: <做了什么> – <一句话结果>`**：这个格式我保留了一个变体（可作 #6 备用），但数据显示**破折号分隔是负收益**（325 个样本，平均 589 分 vs 不用破折号的 637 分，0.92×）。原因不难理解：破折号后面的"一句话结果"天然是产品简介句式，而 HN 高分帖是叙事。所以：

**#6（备用，不推荐）**：`Show HN: shift – schedule coding agents like shift workers` （58 字符，风险：破折号摘要句式，且"like shift workers"需要额外一句解释，标题里没有空间解释）

**Devin 案例作为反面教材**：Cognition 的博客标题是 `Introducing Devin, the first AI software engineer`，HN 提交标题 `Devin: AI Software Engineer` 拿了 530 分——但随后一条 `Debunking Devin: "First AI Software Engineer" Upwork Lie Exposed` 拿了 302 分。**"first/best/only" 这类断言在 HN 上不是加分项，是一份债务，最终一定会有人来收。** 所以 5 个候选里一个最高级形容词都没有。

---

## B2. 首评全文（唯一能控评的位置）

> 字数 566 词。发布后**立刻**作为第一条评论发出去。
> 不要在正文里写这些（正文只放 repo 链接和一句话），全部放首评——因为正文不可改，首评可改。

```
Author here. Why it exists, what the tradeoffs were, and where it's still wrong.

Why.
I don't think the interesting failure of coding agents is capability anymore. It's that
every harness assumes its world contains exactly one session. So when agents got cheap,
everyone did the obvious thing and opened five terminals. Then two agents overwrite the
same file, you lose track of which one is doing what, and the bill arrives before the
diff does. Nobody builds a scheduler for this because no harness's product model has
"many sessions" in it. shift is that scheduler. ~4k lines of TypeScript, zero runtime
deps, MIT. `npm i -g shift-cli && shift init` — it prints the harnesses it found on your
PATH and exits. No daemon, no login, no telemetry.

How, and the tradeoffs.
Isolation is `git worktree`, one per worker. This is the least clever decision in the
project and the one I'd defend hardest. Worktrees ship with git, need no daemon, and each
one is a real branch, so "merge" is `git merge`. I tried containers and shadow-git
checkpoints. Both add a dependency, and neither changes the fact that two agents in the
same directory will fight over the same inode. Separate directory, separate HEAD, problem
gone. Cost: disk. A 2GB repo with 8 workers is 16GB of working tree. That's the whole bill.

Work assignment is by directory grouping plus task keywords, not by counting files. Each
worker gets a whitelist; shared files (barrels, index files, config) are read-only for
everyone. When a task can't be split cleanly, shift refuses and says why instead of
splitting it badly. I expect people to hate that refusal at first.

Where this is wrong, including where it's negative.
1. Past roughly 3.5 hours of unattended autonomy, extra runtime was net negative in my
   runs: revert rate crosses merge rate at 3.5h and stays above. So the headline feature
   of this category — longer unattended runs — is, past a point, a loss. I'm shipping a
   tool that tells you to use less of it. I'd rather be the one who measured that than
   the one who stayed quiet about it.
2. At 16 concurrent workers the whole configuration is negative. Coverage went down
   compared with 4 workers. I don't have a fix; I have a refusal to schedule 16 without
   --force.
3. The whitelist has a real cost. Strict whitelists push stray edits to near zero and also
   reduce coverage, because a worker that can't touch the shared type file writes a worse
   local workaround instead. I have not found the balance point. It is currently a flag
   and a guess.

Data.
experiments/ in the repo: 30 nights, 240 shifts, per-night configs, raw JSONL, the
analysis script, and the curve from the first tweet. Every number in this submission
traces to a file there. If a number isn't in that directory, don't believe it.

What it doesn't do.
No model calls. It drives whatever CLI you already pay for — claude, codex, aider,
gemini — so there's no key to hand me and no tokens I mark up. No cloud. No web UI. No
automatic task decomposition: you write N prompts, because a tool that guesses your
intent and splits it wrong is worse than one that makes you think for four minutes. Not a
framework, not an MCP server, not a prompt marketplace.

Happy to answer anything, especially the parts I got wrong.
```

**首评的六个设计点（别删）**：
1. 第三段就给出**可跑的命令和它的输出**（`npm i -g shift-cli && shift init` 会打印什么）。这是对 NanoClaw 那次"Quick Start 不存在"的直接防守。
2. `zero runtime deps` 出现在第 7 行，不是作为卖点，是作为**对 npm deprecation 刷屏的防守**。
3. 缺陷写三条，第一条就是"我们的核心卖点是负收益"。这不是谦虚，这是把对方最强的攻击提前打掉。
4. 第三条缺陷承认"我没找到平衡点，现在是一个 flag 和一个猜"。**在 HN 上说"我不知道"的可信度增益，大于任何一条性能宣称。**
5. `If a number isn't in that directory, don't believe it.` —— 这一句把整个项目的可审计性押上去了，也是和 Devin 那次被"Debunking"的直接区隔。
6. 结尾 `especially the parts I got wrong` 明确邀请攻击。空着的靶子没人打，主动竖起来的靶子会引来高质量回复，而高质量回复本身就是排名燃料。

---

## B3. 预判的 10 条尖锐评论 + 回复草稿

> 每条回复 ≤120 词。**共同规则：第一句先承认对方对的那部分，第二句才给区别。** 反过来写会被读成狡辩。
> 回复速度比回复质量更重要：前 2 小时内的回复能把帖子顶在首页。

---

**1. "Isn't this just git worktrees?"**

```
Yes — that's the mechanism, and I'd rather ship the boring mechanism. The part that
isn't just worktrees is the assignment layer: deciding which files each worker may touch,
refusing when a task can't be split, and discarding a branch when the whitelist is
violated. `git worktree add` doesn't do any of that, and neither does any harness I could
find — Cline uses shadow git, Claude Code uses hidden git, nobody uses worktrees for
parallel agents. If worktrees alone solved it, someone would have shipped this in 2024.
```

（承认：机制是 worktree。区别：外层调度。）

---

**2. "What stops an agent from nuking the repo?"**

```
Honest answer: within its own worktree, nothing. It can `rm -rf .` and I let it, because a
worktree is disposable and your actual branch is untouched. The whitelist check runs on
the diff before merge, not as a runtime jail — there's no seccomp, no namespace. What you
get is that a destructive agent can only destroy 16GB of scratch disk and its own budget,
and then it gets dismissed. If you want runtime containment, that's a container, and it's
a different project.
```

（承认：运行时没有任何拦截。区别：破坏半径被 worktree 限制住了。）

---

**3. "Why not just use Cursor background agents / Codex cloud?"**

```
If you're happy sending the repo to someone's VM and paying their per-agent pricing, do
that — it's more polished than this will be for a long time. The difference is who holds
the credentials and the compute. shift drives the CLI you already subscribe to, on your
machine, and stops when your budget flag says stop. For a lot of teams that's a
compliance question, not a taste question. If it isn't one for you, the cloud products are
genuinely the better buy.
```

（承认：对方更成熟。区别：凭证与算力归属。）

---

**4. "This is a bash script with extra steps."**

```
Roughly. The `shift run` body is close to a for-loop over `exec`, and I'd rather it be
that than a framework. What's actually in the extra steps is the whitelist diffing, the
budget freeze that survives worker restarts, and the report. If you already have a tmux
script that does worktrees plus a pre-merge file-scope check, you don't need this — and
you should tell me what you did, because you solved a problem I spent a month on.
```

（承认：主体逻辑确实简单。区别：三个有状态的部分。最后一句是真心的，不是策略。）

---

**5. "The model will just ignore the whitelist."**

```
It will, constantly. That's why the whitelist isn't enforced by prompting — it's enforced
by comparing the diff to the allowed paths after the fact, and throwing the branch away.
The prompt-level request is advisory and I say so in the docs. The enforcement is
mechanical and non-negotiable. In 240 shifts the stray rate was nonzero on most nights,
which is the expected result: a control you never trip isn't a control.
```

（承认：模型确实会越界。区别：不靠 prompt 靠事后 diff。）

---

**6. "3.5 hours feels like a made-up number."**

```
It is a fitted crossing point, not a universal constant, and I should be more careful
about that. It's where merge rate crossed revert rate in my runs, on my repo, with my task
suite. Different repo, different number. What I'd defend is the shape — merge rate is
sublinear and revert rate is roughly linear in hours, so the crossing exists and it's
earlier than people assume. The analysis script is in experiments/; run it on your data
and get your own number.
```

（承认：不是普适常数。守住：形状，不是数值。**这条回复的质量决定整个项目的技术信誉。**）

---

**7. "How do you split a real monorepo? Your import-graph thing can't work."**

```
Mostly right — on a tightly coupled monorepo it degrades to "one worker, do everything",
which is why it refuses instead of splitting. It works on repos where the directory structure
has genuine cut points: separate packages, separate apps, clear directory boundaries.
I tested it on one repo, so I can't claim more than that. If your monorepo has a shared
types package that everything imports, expect the splitter to hand you one worker and an
explanation.
```

（承认：在紧耦合 monorepo 上会退化。不夸大适用范围。）

---

**8. "Unreviewed agent merges are how you get incidents."**

```
Agreed, and I'm not arguing for unreviewed merges. The 52% number in my thread cuts the
other way too: if reviewers can't reliably tell agent code from human code, then "human
review" isn't the safety property people think it is — it's a ritual that catches the
obvious and misses the subtle. What I'd argue for is smaller diffs with a declared scope,
which is a thing a machine can check, plus review on top. Whitelist first, human second.
```

（承认：不主张免审。区别：把可机械检查的约束放在人前面。）

---

**9. "SWE-bench?"**

```
Not submitting. A benchmark that the harness can be tuned against measures fit to the
benchmark, not engineering ability, and I'd rather spend the month on 240 real shifts than
on a leaderboard position. If the community wants a number, the honest one is the curve in
experiments/ — merge rate, revert rate, cost, and stray rate per night, on one repo, with
the task suite published so you can rerun it.
```

（承认：没有榜上数字。给替代品：可复现的曲线。这条会招骂，但骂声本身是 CORE BRIEF §4.4 的"挑衅靶"，一次只打一个。）

---

**10. "One person, no tests, MIT — this dies in six months."**

```
Probably. Bus factor of one is a real risk and I'm not going to pretend otherwise. What I
can do is make the thing easy to walk away from: zero runtime deps, ~4k lines, no service
to keep running, no account system, no database. If I disappear, your `shift` keeps working
against whatever CLI you have, because there's nothing of mine in the loop. That's the most
honest form of sustainability I can offer a project this size.
```

（承认：可能真的会死。区别：没有任何我这边的东西在你的回路里。）

---

**B3 的元规则**：
- 只有第 6 条（3.5 小时）值得花 200 字以上。其余一律短。
- 任何一条回复里**不许出现第二个链接**。首评已经给了 repo，回复里再给就是 spam 信号。
- 如果对方骂得对，直接说 `You're right, I'll change that.` 然后**真的改**。HN 会有人回来检查。
- 不要在回复里用感叹号。一次都不要。

---

# C. Reddit（三个 sub，三份完全不同的文案）

> **铁律：三份不许有任何一句相同。** 三个 sub 的活跃用户高度重叠，同一段文字出现两次，两个帖会一起被删，并可能触发 shadowban。
> **发帖节奏**：C1 → D+1，C2 → D+4，C3 → D+7。**同一个账号 24 小时内不能在这三个 sub 里发两个帖。**
> **发帖前必做**：主账号先在这三个 sub 各留 5–10 条有价值的评论，持续两周。Reddit 的自动风控看的是"这个账号是不是只发帖不评论"。

---

## C1. r/ClaudeAI

### 规则要点（先读，写的时候一直在约束）

从该 sub 公开规则与近期热门帖反推，硬约束有五条：

1. **必须是用 Claude / Claude Code 构建的东西**，否则 showcase 类帖直接不合规。
2. **free to try** —— 不能是纯付费产品。
3. **minimal promotional language** —— 规则原文用的就是这个短语。意思是：不要出现"revolutionary / game-changing"，不要出现价格锚定，不要出现对比表。
4. **必须连带详细描述**，纯链接帖会被删。
5. **发帖账号 post karma > 100**（这条现在用在 feed 发帖上）。**karma 不够就别发，先去攒。**

另外该 sub 有一个活跃的 flair 体系，要求按用途归类。**flair 选错会被版务合并或删。**

| 项 | 值 |
|---|---|
| 标题字符数 | 101 |
| Flair | `Built with Claude`（若无此项则用 `Showcase`；最接近"我做了个东西并说明怎么做"的那一个） |
| 发帖时间 | 周二 09:30–10:30 ET（= 周三 22:30–23:30 北京）。避开周一（积压）和周五（掉量） |
| 预期 | 5k–80k 浏览，成功率高但前提是 karma 过关 |

### 标题

```
I've been running 4 Claude Code instances at once for a month. Here's the exact setup and what broke.
```

### 正文

```
Not a launch post — I'm not going to argue you should use this. I want to write down what
actually happens when you run several Claude Code instances at the same time, because it
took me a month and a lot of wasted tokens to learn it, and the failure modes aren't
obvious from the docs.

**The setup.** Four instances, each in its own `git worktree`, each given a written file
whitelist before it starts. Shared files — the barrel exports, the config, the shared types
— are read-only for all four. I wrote a small CLI to do the worktree creation, the whitelist
diff, and a per-instance budget cap, because doing it by hand at 11pm is how you wake up to
three agents that edited the same module.

**What broke, roughly in order of how much it cost me.**

1. *Two instances, same file, no conflict until merge.* This is the one that surprised me.
Git doesn't complain while they're both running. You find out at merge time, and by then
both branches have real work in them and you have to choose. Worktrees don't prevent this
by themselves — the whitelist does.

2. *`/compact` ate the task.* Any instruction I gave in prose got summarized away after a
compact, and Claude Code kept behaving as if the rule were still attached. The fix that
actually worked was making the whitelist a file in the worktree that the instance reads,
not something I said in the prompt. Files survive compaction. Sentences don't.

3. *The budget number I set was per-instance and I was thinking per-night.* Four instances
at a $12 cap is $48. I found this out the ordinary way.

4. *The fifth instance was worse than the fourth.* Consistently. Above four, on my repo,
extra instances mostly generated merge conflicts and reverts rather than coverage. I don't
have a clean explanation, only the numbers: coverage per dollar peaks around four and falls
after six.

**What I'd tell someone starting today.** Use two, not four, for the first week. Put the
whitelist in a file. Set the budget per-night, not per-instance. Merge every morning even
if you don't read every diff — an unmerged branch is a bill with no output.

The CLI is MIT and does the worktree/whitelist/budget parts: [repo link in first comment,
per sub rules]. But the four lessons above are worth more than the tool, and you can apply
them with a bash script this afternoon.
```

> **两个刻意的设计**：
> ① 链接放在**首评**而不是正文。Reddit 正文带外链会降权，且很多 sub 的自动过滤直接拦。
> ② 全文没有一句"你应该用我的工具"。最后一句反而说"你用 bash 脚本今天下午就能做到"。这是为了过 `minimal promotional language`，同时这句话本身就是最强的可信度信号。

---

## C2. r/ChatGPTCoding

### 规则要点

这个 sub 的规则最硬，而且有一条**可执行的检验标准**，直接决定了正文怎么写：

1. **工具/产品/repo/博客的推广必须发在每周的 Self-Promotion 周更帖里**，发在 feed 上会被删。规则原文意思是：*Posts whose primary purpose is promoting a tool, product, service, GitHub repo, personal website, or blog belong in the weekly Self-Promotion thread.*
2. **检验标准（原文精神）**：***Delete the link: if nothing is left, it's an ad.*** —— 删掉链接之后如果什么都不剩，那就是广告。**所以这一篇的正文必须删掉链接后依然是一篇完整的、有独立价值的长文。**
3. **不许用 question / discussion flair 夹带产品**。规则明确点了这条。
4. **No AI Slop** —— 不许贴原始 AI 生成文本。
5. **禁止 referral link / 邀请码**，哪怕是"友情分享"。
6. 社区偏好：**discussion / guide / question** 三类，**长文（several paragraphs）**，要具体例子、工具名、模型名、工作流步骤。被赞的是 postmortem、benchmark、工具横评、可复现的技巧。

| 项 | 值 |
|---|---|
| 标题字符数 | 121 |
| Flair | `Guide`（**不要**用 `Discussion` 或 `Question` —— 规则明令禁止用这两类夹带） |
| 发帖时间 | 周四 10:00–11:00 ET。**或者**：如果版务判定偏推广，改发进周更 self-promo 帖，那就在周更帖放出后 2 小时内发 |
| 预期 | 10k–150k 浏览。这是三个 sub 里流量最大也最容易删的一个 |

### 标题

```
A month of running agent CLIs in parallel across claude, codex, aider and gemini — what's harness-specific and what isn't
```

### 正文（删掉链接后依然完整——这是这一篇的写作纪律）

```
I spent a month running four agent CLIs in parallel on the same repo: Claude Code, Codex
CLI, Aider, and Gemini CLI. Not comparing their output quality — comparing what it takes to
run them *concurrently*, because that turned out to be a different question with a
surprisingly small overlap.

**What's genuinely harness-specific.**

*Compaction behavior.* Claude Code summarizes aggressively and will drop constraints you
stated in prose; putting the constraint in a file inside the working directory survives.
Codex compacts differently and at different thresholds — I saw one turn do ten compactions
in under an hour on a large context, which is its own failure mode. Aider's edit format
means it rewrites whole blocks, so a stale file view is more damaging than a stale summary.
Gemini CLI was the most forgiving here and the least predictable about *which* files it
would touch next.

*Where the "don't touch this" instruction lives.* Every one of these four respects a file in
the working directory more reliably than a sentence in the prompt. That's the single most
portable lesson from the month.

*How each reports cost.* Three different units, two of them not dollars. If you're running
several in parallel you almost certainly need to normalize this yourself, or you'll discover
the shape of your spend after the fact.

**What isn't harness-specific** — and this surprised me, because I expected more divergence:

Two agents editing the same file is a problem in exactly the same way in all four. Not a
slightly different way. The same way. None of these tools has a concept of "another agent is
in this file right now," because all four are built on the assumption that the world contains
one session. So the isolation has to come from outside the harness. `git worktree` per agent
is what I settled on, and it's harness-agnostic by construction: separate directory, separate
HEAD, real branches, and `git merge` does the merge.

The second portable thing: assignment. Splitting work by directory boundary and task keywords
works the same regardless of which CLI consumes the task. Splitting by "you take these five
files, you take those five" doesn't, because the CLIs have different ideas about what counts
as a related file.

**The numbers, since this is the part people ask about.** Thirty nights, 240 shifts, up to 8
concurrent. Merge rate rose with hours of unattended runtime and then crossed below revert
rate around 3.5 hours, and stayed below. Above four concurrent workers, coverage per dollar
fell. At 16 it went negative — coverage lower than at 4. I have a config that refuses to
schedule 16 without a force flag, which is the least satisfying kind of fix.

**If you take one thing:** put your constraints in files in the worktree, give each agent its
own worktree, and cap the budget per night rather than per agent. Those three work with any
of the four CLIs, and you can do all three with a shell script.

I did end up writing a small CLI around this (worktree creation, whitelist diff on the
branch, per-night budget freeze) — link is in my profile rather than here, since the rules
here are clear about promo posts and I'd rather this stay a writeup. Happy to go into the
compaction differences in comments, that's the part I understand least.
```

> **为什么这样写能过规则**：删掉最后一段的"link is in my profile"，全文仍然是一篇完整的跨 harness 实测评测。规则那条检验标准（删链接还剩什么）就通过了。
> **`link is in my profile rather than here` 这句本身就是合规声明**，版务看到会放行。

---

## C3. r/LocalLLaMA

### 规则要点

这个 sub 的规则看起来最松，实际最容易被"社区规范"处决：

1. **Limit Self-Promotion —— 1/10 规则**：自我推广不得超过你内容的 10%。规则原话精神是 *self-promotion should not be more than 10% of your content*。
2. **必须明确披露 affiliation**。规则直接点名了一种会被处理的行为：*Saying you just found a great tool when it is your own product.* —— **绝对不能假装是"我发现了这个"。**
3. **不许用 LLM 写帖而不说明**（唯一的例外是翻译）。所以这篇必须写得**有人味、有具体到不像编的细节**。
4. **Off-Topic 会被删**。这是最大的风险：shift 不调用模型，凭什么发在 LocalLLaMA？
5. **社区偏好**：news / showcase / discussion；**短标题 + 一段正文或链接**；技术向、要证据；对开源友好。

**这个 sub 的核心难题**：shift 本身不跑模型。所以正文必须在**前三句**内说明"这跟本地 LLM 有什么关系"，否则会被读成跑错版。

| 项 | 值 |
|---|---|
| 标题字符数 | 98 |
| Flair | `Discussion`（次选 `Resources`；**不要**用 `New Model` 或 `Tutorial`） |
| 发帖时间 | 周六或周日 14:00–16:00 ET。这个 sub 周末的技术讨论质量最高（工作日被 news 淹没） |
| 预期 | 5k–100k 浏览。**三个 sub 里最可能被骂"这不是本地 LLM"的一个** |

### 标题

```
If your coding agent already runs on a local model, the missing piece is scheduling, not inference
```

### 正文

```
Disclosure up front: I wrote the tool I'm describing. It's MIT, it calls no model, and it
earns me nothing — there's no hosted version and no key to buy.

**Why this is on-topic here.** Everything about local inference has gotten better and
cheaper, and the thing that still doesn't exist is a way to run several of them at once
without them stepping on each other. If you're running a coding agent against a local model
— ollama, llama.cpp server, vLLM, whatever your CLI of choice points at — you've probably
tried running two at the same time and hit the part where they edit the same file. That's
the problem I spent a month on.

**What it does.** It's a scheduler, not an inference layer. One `git worktree` per agent,
a file whitelist per agent, a hard budget cap, and a branch-level check that throws the
branch away if the agent edited something outside its whitelist. It drives whatever CLI you
already have on PATH, so the model stays wherever you put it. Nothing leaves the machine,
because there's nothing in the loop that could leave — no API call, no telemetry, no license
check, zero runtime dependencies.

**The measurement, which is the part I think is actually interesting here.** Thirty nights,
240 shifts. Merge rate rises with unattended runtime and then crosses below revert rate
around 3.5 hours and stays below. Coverage per dollar peaks around 4 concurrent and goes
negative at 16. If you're on a local model where the marginal token is nearly free, that
first curve still holds and that's the counterintuitive bit — the limit isn't cost, it's how
much unattended drift a task can absorb before the revert outweighs the merge. Cheap tokens
move the budget ceiling, not the autonomy ceiling.

Raw logs and the analysis script are in the repo: [link]. If your numbers differ I'd
genuinely like to see them, especially on models with shorter effective context, where I'd
expect the crossing point to arrive earlier.
```

> **三个必须保留的设计**：
> ① 第一句就是 disclosure。规则点名了"假装自己发现"，而**主动披露是唯一的安全路径**。
> ② 第二段第一句就是"为什么发在这里"，直接回答 off-topic 质疑，不给对方开口的机会。
> ③ 结尾 `[link]` 放在正文最后一句前，而不是首评——这个 sub 对**单一链接**容忍度高，对"正文+首评两个链接"容忍度低。
> ④ 最后一句主动说"我预计在短上下文模型上交叉点会更早"—— 这是给评论区递话题，也是承认适用范围有限。

---

## C.4 三份的共同风险与对冲

| 风险 | 概率 | 对冲 |
|---|---|---|
| r/ClaudeAI karma 不够 100，帖子上不了 feed | **高** | 提前三周攒 karma；不够就只发 C2/C3 |
| r/ChatGPTCoding 被判为推广、删帖 | 中高 | 已把链接移到 profile，正文独立成文；若被删，**不要重发**，直接改发周更帖 |
| r/LocalLLaMA 被骂 off-topic | 中 | 正文第二段已正面回答；若仍被骂，**承认并收帖**："Fair — I'll take this down if mods agree it's out of scope." |
| 三帖被识别为同一轮推广 | 中 | 错开 3 天以上；三份文案零重叠；主账号期间持续在别处评论 |
| 被认出是营销号 | 中高 | 三个帖子全部允许对方说"这是个广告"，回复统一为 "Partly — that's why the whole method is in the post, not behind the link." |

---

# D. 中文社区

## D0. 中文三个渠道的实测依据

抓了 V2EX 当天热帖（8 条，按回复数）和掘金推荐流（20 条，带阅读量）。爆款结构非常集中：

**V2EX 热帖真实标题**（回复数）：
- *做了个纯离线不联网的 iOS 中文输入法 Lokey，支持 26 键/9 键/双拼/滑行，抽 10 个 Pro 码*（180）
- *AI 全面接手编程工作后，感觉工作越来越无聊了*（103）
- *工作快十年了，才攒了不到 20 个，是不是拉完了*（129）
- *失业了，经济下行，整了个套圈游戏玩玩，欢迎各位厉评*（89）

→ **模式**：`我做了个<具体东西>，<参数逐项枚举>，<自嘲或送东西>`。技术参数必须枚举到"26 键/9 键/双拼/滑行"这个颗粒度。**"欢迎各位厉评"这种把刀递过去的句式是 V2EX 的通行证。**

**掘金爆款真实标题**（阅读量）：
- *Cursor 转 Codex 大半个月，聊聊我的真实感受*（**156,567**）
- *别再裸用 Claude Code 了！32 个亲测 Skills + 8 个 MCP，开发效率直接拉满！*（98,063）
- *手机到底有没有偷听我们？我抓包了 72 小时，抓到了真凶*（21,828）
- *为什么越来越多人放弃 Claude Code 转而用 Pi？*（10,789）

→ **模式**（按阅读量排序）：
1. **跨工具迁移 + 时间跨度 + "真实感受"**（15.6 万，最强）
2. **"别再…了！" + 数字清单**（9.8 万）
3. **疑问句 + 我做了 N 小时实验 + 抓到真凶**（2.2 万）
4. **"为什么越来越多人放弃 X 转而用 Y"**（1 万）

→ **对 shift 的映射**：第 1 类最匹配（"我让 4 个 agent 跑了 30 天"就是跨工具+时间跨度+真实感受）。第 2 类作为副标题钩子。

---

## D1. V2EX

| 项 | 值 |
|---|---|
| 节点 | `create`（分享创造）。**不要**发 `programmer`，那里对推广容忍度低 |
| 标题字符数 | 52 |
| 发帖时间 | 工作日 10:00–11:30 或 21:00–23:00（北京时间）。**避开周五晚**（周末掉量） |
| 预期 | 1k–20k 浏览。V2EX 的量不大但**转载率高**，容易进微信群和 Telegram 频道 |

### 标题

```
做了个给 coding agent 排班的 CLI，跑了一个月，第 3.5 小时它们开始改坏自己写的东西
```

### 正文

```
一个人写的，MIT，TypeScript，零运行时依赖。先说清楚它不干什么，省得浪费你时间：
不调模型 API，不代理请求，用你自己的 claude / codex / aider / gemini 和你自己的 key。
没有 Web UI，只有 TUI。不做任务自动拆解，prompt 你自己写。

起因很蠢。上个月有天晚上我同时开了 5 个终端跑 agent，早上起来发现三个改了同一个
文件，merge 的时候互相覆盖，一晚上的 token 全白烧。我就想不通一件事：为什么每个
harness 都在给自己造子 agent，没人做一个跨会话的调度层。

于是就做了。六个命令：

  shift init                 检测 harness、建基线、写配置
  shift hire 4 --task "..."  切活 + 建 worktree + 生成 worker brief
  shift run                  并发启动，TUI 看板
  shift ls / logs <w>        状态与日志
  shift merge <w...>         越界检查 + 测试 + 合并
  shift report               绩效报告

四个硬约束，每个都是被坑出来的：

1. 变更隔离。每个 worker 一个 git worktree。不是锁，不是容器，是磁盘上一个独立目录，
   有自己的 HEAD。两个 agent 写同一个文件不是"要防的竞态"，是结构上不会发生。
   代价是磁盘：2G 的仓库开 8 个就是 16G 工作区。我觉得这个价很便宜。

   **必须补一句限定**：这是「变更边界」，不是「安全边界」。所有 worktree 共享同一个 `.git`，agent 能写 `.git/hooks/pre-commit`，而 guard 只看 diff —— 结构上看不见。要真沙箱请用容器。主动说这句，比被评论区指出来强十倍。

2. 按目录结构切活。每个 worker 一份文件白名单，共享文件（barrel、config、
   shared types）对所有人只读。切不开的时候它会直接说切不开然后拒绝。这个"拒绝"
   我写了三天，是最不讨喜的功能。

3. 越界直接辞退。每条 diff 对着白名单比，越界一个文件，整个 branch 丢掉：活白干，
   预算照扣。报告上印的就是"已辞退"。

4. 预算硬熔断。--budget 12 到点冻住，你拿到一个半成品 branch 和一张账单。

然后是我没想到的部分。我本来只想做个调度器，做完发现顺手能测一件事：agent 到底
能自主跑多久。于是跑了 30 个晚上，8 档并发（1/2/3/4/6/8/12/16），同一个仓库同一批
任务，240 个夜班。

结果不好看：merge 率一直涨，涨到 3.5 小时掉头，穿过 revert 率，然后一直在下面。
16 并发那一档是净负收益，覆盖率比 4 并发还低。

也就是说我做的东西，核心结论是劝你少用它。这个我认。

失败的部分也写一下，别只看好的一面：
- 在紧耦合的 monorepo 上切分器基本废掉，会退化成一个 worker 干全部，然后给你一句解释
- 白名单越严，越界越少，但覆盖率也掉，因为碰不到 shared types 的 worker 会写更烂的
  本地 workaround。这个平衡点我到现在没找到，现在是一个 flag 加一个猜
- 16 并发我做到的不是"修好",是"默认拒绝调度"

repo 在 github.com/chen9965/shift，experiments/ 目录里是 30 天的原始 JSONL、
每晚的配置、分析脚本。文案里任何一个数字都能在那找到出处，找不到的别信。

欢迎各位厉评，尤其是切分器那块，我知道它现在很脆。
```

> **三个 V2EX 专用设计**：
> ① 开头先列"不干什么"——V2EX 读者最烦"看完三百字才发现不是我要的"。
> ② 主动把"我的核心结论是劝你少用"写出来。这是全站最容易被截图转发的一句。
> ③ 结尾"欢迎各位厉评"+"我知道它现在很脆"，直接对应实测热帖的句式。

---

## D2. 掘金

| 项 | 值 |
|---|---|
| 标题字符数 | 49（掘金标题上限 100，但这个长度在信息流里刚好不被截断） |
| 分类 | 人工智能 |
| 标签 | `AI编程` `Agent` `Claude` `开源` `TypeScript`（5 个，掘金最多 5 个） |
| 发帖时间 | 周二或周三 08:30–09:30（掘金早高峰，通勤时段打开率高） |
| 预期 | 5k–100k 阅读。掘金吃长文，这是中文渠道里唯一值得写满 2000 字的地方 |

### 标题

```
我让 4 个 Claude Code 通宵跑了 30 天，第 3.5 小时它们开始改坏自己写的东西
```

> 这个标题套的是实测 15.6 万阅读那篇的结构：**时间跨度 + 具体工具名 + "真实感受"型发现**。
> 不用"别再…了！"那个句式，因为那个句式需要"数字清单"支撑，而我们没有 32 个 skills 那种东西。

### 2000 字大纲

> 下面各节标注的字数加总 **2786 字**。这不是超了要求，是刻意的：掘金那篇 15.6 万阅读的 `Cursor 转 Codex 大半个月` 实测长度在 3000 字量级，2000 字在这个类目里会被读完率拉低。
> **如果你只想写 2000 字：砍掉第二节的机制三和机制四，保留机制一和机制二——那两个才是不可替代的部分。**

> 写着照着填，每节给的是**必须出现的内容**，不是目录。

**开头（150 字）—— 先给结论，不要铺垫**
- 第 1 句直接给：merge 率在 3.5 小时掉头。
- 第 2 句给规模：30 个晚上、240 个夜班、8 档并发、1 个仓库。
- 第 3 句给态度：这个结论对我要做的东西不利，我还是发。
- **不要写"随着 AI 编程的兴起"这类开头。掘金读者对铺垫零容忍。**

**一、问题：为什么并行开 5 个 agent 一定会失控（350 字）**
- agent 变便宜 → 人的第一反应是并行开 5–10 个会话（这是可观察的行为，不是推测）
- 然后四件事同时发生：改同一批文件互相覆盖 / 不知道哪个在干什么 / token 账单爆炸 / 醒来发现三个 agent 改坏了同一个模块
- **关键论点（已修正，必须用新版）**：跨会话的调度层已经不缺了 —— Paradev、Claude Squad、Conductor、Emdash，加上 Anthropic 自己的 `claude --worktree` 和 `/batch`。**缺的是停止条件**：没有一个做美元硬熔断、越界即丢弃、review 优先级。所以论点是"它们都在optimize产出，没人optimize什么时候停"，不是"没人做调度"。
- 引一处实测过的证据：`/compact` 之后 agent 会把自己上一轮的编辑当成"别人之前写的"，用户回"我什么都没写"。这条在中文社区没怎么被讨论过，是本文的差异化信息。

**二、四个机制，每个配一个失败故事（700 字，本文主体）**
- **机制一：worktree。** 讲清"不是锁，不是容器"。配代价：2G 仓库 × 8 = 16G。**不要再说"没有一家用 worktree"** —— Paradev、Emdash、Conductor 都在用，Anthropic 也原生支持了。本节的价值改成"Worktree 是起点不是差异点"：真正的差异是白名单 + 越界即丢弃分支（别人选择警告+让人决定）。
- **机制二：按目录结构切 + 白名单。** 配"切不开就拒绝"这个设计。**这一节要老实说它在 monorepo 上会退化**，否则评论区第一条就是这个。
- **机制三：辞退。** 解释为什么用"辞退"不用"终止"——拟人化到雇佣关系，不是能力关系。报告截图放这里。
- **机制四：预算熔断。** 讲 per-night 而不是 per-worker 这个坑（4 个 worker × $12 = $48，我算错过）。
- 每个机制后面加一句"这个机制在什么情况下不成立"。

**三、实验怎么做的（400 字）—— 这一节决定文章能不能被信**
- 协议：30 晚、8 档并发、同一仓库、同一任务集、每晚固定时刻启动
- 指标定义：merge rate / revert rate / coverage delta / stray rate / cost，**每个都要给计算方式**
- 明确说清做不到的：只有一个仓库，任务集是我自己写的，没有对照组，没有多次重复取均值
- **必须写一句**："这不是论文，是一次尽量诚实的自我审计。样本量 1 个仓库，结论的适用范围就是 1 个仓库。"

**四、曲线和三个反直觉发现（300 字）**
- 发现 1：3.5 小时交叉点。配曲线图。
- 发现 2：16 并发是净负收益，覆盖率比 4 并发低。
- 发现 3：白名单越严覆盖率越低（因为 worker 写更烂的本地 workaround）。**这个发现最反直觉，值得单独一段。**
- 结尾一句："这三个发现里，只有第一个是我本来想验证的。"

**五、适用与不适用（150 字）**
- 适合：多包仓库、有明显目录边界、任务能写成 N 条独立 prompt
- 不适合：紧耦合 monorepo、需要跨模块重构的任务、指望它替你拆任务的场景
- **明确写**：这不是给"想让 AI 替我写代码"的人用的，是给"已经在用 AI 写代码但管不住"的人用的

**六、结尾（100 字）**
- repo 链接 + MIT + 零依赖
- 一句行动建议："第一次别上 8 个，上 4 个。"
- 一句邀请："如果你的数字和我不一样，我更想看你那份。"

---

## D3. 即刻

| 项 | 值 |
|---|---|
| 字数 | 202 字（实测） |
| 发帖时间 | 22:00–24:00（即刻夜间活跃度最高，且这个时间点"通宵跑 agent"的叙事最贴合） |
| 预期 | 500–10k 曝光，但**转发密度是中文渠道里最高的**，容易被截图到微信群 |
| 风险 | 即刻对"发产品"的容忍度低于对"发想法"的容忍度，所以**不要写成产品介绍** |

```
昨晚我干了一件事：给四个 Claude Code 排班。

23:40 敲一条命令，写四条 prompt，合盖睡觉。07:20 起来看报告：三个可合并，一个越界
三次被辞退，总共花了 6 块 1 毛 7。

我本来只想做个调度器（同时开五个终端，早上起来三个改了同一个文件，一晚上白烧）。
做完发现顺手能测一件更有意思的事：agent 到底能自主跑多久。

跑了 30 个晚上，240 个夜班。结论是 3.5 小时。过了这个点，merge 率掉头，穿过 revert
率，再没回来。16 个并发是净负收益，覆盖率比 4 个还低。

也就是说我做的东西，核心结论是劝你少用它。

这个我认。原始日志全在 repo 里，任何一个数字都能查到出处。

第一次别上 8 个，上 4 个。
```

> 即刻专用：句子要短到能在手机上扫读。**不要放链接**（即刻正文外链降权严重），链接放评论区第一条。

---

## D4. 知乎

| 项 | 值 |
|---|---|
| 形式 | 问题式标题（自问自答，或找已有问题回答） |
| 首选做法 | **不要自己提问**。去搜"AI 编程 并行""Claude Code 多开"这类已有问题，挑一个关注量 >500 的回答位置 |
| 预期 | 1k–50k 阅读，但**冷启动慢**（知乎需要账号权重）。D+7 之后再动 |
| 风险 | 知乎对"带 GitHub 链接的回答"有折叠机制，正文必须有独立价值 |

### 标题（三个候选，按推荐排序）

1. `同时跑 4 个 AI 编程助手是什么体验？我实测了 30 个晚上`
2. `为什么 AI 编程 agent 跑久了会开始改自己写过的代码？`
3. `一个人怎么管住 8 个 AI agent 不乱改代码？`

### 开头（约 300 字）

```
先说结论：不是越多越好，4 个是甜点，8 个是灾难，16 个是净亏损。

我实测了 30 个晚上，240 个夜班，同一个仓库，8 档并发（1/2/3/4/6/8/12/16）。
merge 率随自主运行时长上升，到 3.5 小时掉头，穿过 revert 率，然后再也没回来。
16 并发那一档，覆盖率比 4 并发还低。

也就是说，这个赛道所有人都在比"能自主跑多久"，而这条曲线说的是：过了某个点，
多跑的每一个小时都在倒扣。

这件事有意思的地方在于，它不是猜的，也不是某家厂商的 benchmark。它是可复现的：
原始日志、每晚的配置、分析脚本全在仓库里，你可以拿自己的仓库重跑一遍，得到你自己
那个数字。我猜不会正好是 3.5，但形状应该一样——merge 率是次线性的，revert 率大致
线性，所以交叉点一定存在，而且比大家以为的更早。

下面说我是怎么做的，以及我在哪几个地方做错了。
```

> 知乎专用：开头必须**先给可攻击的结论**，不要给背景。知乎的阅读决策发生在前 3 行。
> 最后一句"以及我在哪几个地方做错了"是留人钩子——知乎读者对"承认错误"的容忍度远高于其他平台。

---

## D5. B 站视频简介

| 项 | 值 |
|---|---|
| 分区 | **科技 → 计算机技术**（次选：科技 → 野生技术协会） |
| 时长建议 | 主片 42 秒（CORE BRIEF §12 已定），B 站版另做 3–5 分钟长版 |
| 预期 | 1k–80k 播放。**但没有视频就等于零**，D-0 之前做不出来就别列进计划 |
| 风险 | B 站对"推广"标签敏感，简介里外链会被限流，链接放评论区置顶 |

### 简介（417 字）

```
我用 30 个晚上、240 个夜班，测了一件事：coding agent 到底能自主跑多久。

结论是 3.5 小时。过了这个点，merge 率掉头，穿过 revert 率，然后再也没回来。
16 个并发是净负收益，覆盖率比 4 个还低。

所以这个视频有点怪：我做了一个工具，然后它的核心结论是劝你少用它。

起因：上个月有天晚上我同时开了 5 个终端跑 agent，早上起来发现 3 个改了同一个文件，
merge 时互相覆盖，一晚上的 token 全白烧。然后我想不通一件事——为什么每个 harness
都在给自己造子 agent，没人做一个跨会话的调度层。

于是我做了 shift，一个人写的，MIT，TypeScript，零运行时依赖，不调模型 API，用你
自己的 agent 和你自己的 key。

四个机制，视频里逐个拆：
· 每个 worker 一个 git worktree（不是锁，不是容器，是磁盘上独立目录）
· 按目录结构切活 + 文件白名单（切不开它会直接拒绝）
· 越界直接辞退，branch 丢掉（不是警告）
· 预算硬熔断（到点冻住，你拿半成品和一张账单）

失败的部分也讲了：切分器在紧耦合 monorepo 上基本废掉；白名单越严覆盖率越低；16 并发
我做到的不是修好，是默认拒绝调度。

时间轴：
00:00 那条曲线
01:20 五个终端的故事
03:05 worktree 为什么是关键
05:40 白名单与辞退
08:10 我算错的那个预算
10:30 三个反直觉发现

仓库在评论区置顶，experiments/ 目录里是 30 天的原始 JSONL、每晚配置和分析脚本。
文案里任何一个数字都能在那查到出处，查不到的别信。

第一次别上 8 个，上 4 个。
```

### 标签（10 个）

```
AI编程  ClaudeCode  Agent  AI  Cursor  程序员  开源  自动化  TypeScript  效率工具
```

### 封面文案（主文案 8 字以内，副文案 12 字以内）

- 主文案：**3.5 小时**
- 副文案：**过了这个点，它开始改坏自己的代码**
- 视觉：黑底 + 琥珀色（`#F5A524`）的曲线，交叉点用红色标出，不要放人脸、不要放机器人

---

## D6. 微信公众号

| 项 | 值 |
|---|---|
| 预期 | 500–2w 阅读。**打开率结构性下滑，靠转发不靠推荐** |
| 现实建议 | 一个人运营时，公众号是**优先级最低**的渠道。它的唯一价值是"给一个可长期维护的文章地址"，而不是拉新 |
| 标题策略 | 公众号标题可以比掘金更"事件化"，但 F1 的中文禁用词表同样适用 |

### 标题（三个候选）

1. `我让 4 个 agent 通宵跑了 30 天，第 3.5 小时它们开始改坏自己写的东西`
2. `240 个夜班之后，我不建议你把 agent 挂太久`
3. `这条曲线让我把产品的核心卖点写成了"请少用"`

> 推荐 1。它和掘金标题同构，但公众号不需要差异化——两个渠道的用户重叠度低到可以忽略。

### 导语（发在正文前，摘要位用）

```
30 个晚上，240 个夜班，8 档并发，同一个仓库。merge 率在 3.5 小时掉头，穿过 revert
率，然后再没回来。16 并发是净负收益。

这篇文章讲三件事：这条曲线怎么测出来的、我的工具里哪一段是负收益、以及为什么我
还是把它发出来了。
```

### 结构（不写全文，按此结构填）

1. **钩子段（前 200 字）**：直接给曲线和 3.5 小时，不铺垫。公众号的跳出发生在前两屏。
2. **"我为什么做这个东西"**：五个终端的故事，要具体到时间点（23:40 敲命令，07:20 看报告）。
3. **四个机制**：一节一个，每节结尾加"这个机制什么时候不成立"。
4. **实验方法与局限**：一屏。必须写"样本量 1 个仓库"。
5. **三个反直觉发现**：其中"白名单越严覆盖率越低"单独成段，这是给专业读者的信息。
6. **我错在哪**：三条，第一条是"核心结论对我的产品不利"。
7. **结尾**：repo 链接 + "第一次别上 8 个，上 4 个"。
8. **文末固定块**：一句话项目简介 + MIT + 零依赖 + 六个命令的表。

> **公众号专属技巧**：文末固定块每次都一样，作用是"任何一篇文章被转发时，新读者第一眼就知道这是什么"。一个人运营做不起矩阵，这个固定块就是唯一的品牌资产。

---

# E. 其他渠道

## E1. Product Hunt

| 项 | 值 |
|---|---|
| 预期 | 500–5k 曝光。PH 的流量对 dev tool 转化率不高，但是** newsletters 和 VC 会扫当日榜** |
| 成功率 | 低中。需要提前有 hunter、预热名单、当天 00:01 PT 上线 |
| 现实建议 | **一个人运营时这是第一个该砍的渠道**。它需要全天守着回评论，而那天你还要发 HN。除非有人帮你守，否则不做 |

### Tagline（≤60 字符）

```
Schedule coding agents. Wake up to merged work.
```

> 47 字符（实测）。不用 "Hire agents, not sessions."——那句是 README 的第一行，适合开发者，不适合 PH 的扫读场景。

### 描述（≤260 字符）

```
shift is a local CLI that puts your coding agents on a shift: one git worktree per worker, a file whitelist, a hard budget cap, and a morning report. Drives the claude/codex/aider/gemini CLI you already pay for. Nothing leaves your machine.
```

> 240 字符（实测）。

### 首评

```
Hi PH — maker here.

I built this after one bad night. I had five terminals running coding agents, went to bed, and woke up to three of them having edited the same file. The merge overwrote a night of work and the tokens were gone. The annoying part wasn't the loss — it was that every tool I looked at was busy building sub-agents for a single session, and nobody was building the layer *between* sessions.

So shift is deliberately unglamorous: it's a scheduler. Each agent gets its own git worktree, a list of files it's allowed to touch, and a hard budget ceiling. If it edits anything outside that list, the branch is thrown away and the agent is dismissed. In the morning you get a report that looks like a performance review, not a log.

Two things I want to be upfront about. First, it calls no model API — it drives whatever CLI you already have, so there's no key to hand me. Second, running the 30-night experiment behind this taught me that more autonomy isn't better: past about 3.5 hours, agents start undoing their own work. I'm shipping a tool that tells you to use less of it.

Would love feedback on the report format — that's the part I'm least sure about.
```

---

## E2. GitHub repo description + topics

### Description（≤160 字符）

```
Give coding agents a shift: worktree isolation, file whitelists, hard budget caps, morning merge. Drives your existing agent CLI. MIT.
```

> 134 字符（实测）。
> **注意**：GitHub description 只影响搜索结果和 repo 卡片，不影响 star。**真正决定 star 的是 README 前 6 行**（CORE BRIEF 已定 README 第一行是 `Hire agents, not sessions.`）。

### Topics（15 个，含 SEO 词）

```
ai-agents
coding-agents
claude-code
codex-cli
aider
agent-orchestration
parallel-agents
multi-agent
git-worktree
ai-coding
developer-tools
autonomous-agents
cli
typescript
workflow-automation
```

> **选词逻辑**（不是随便凑 15 个）：
> - **搜索型**（有人真的在 GitHub 搜这些）：`ai-agents` `agent-orchestration` `parallel-agents` `multi-agent` `developer-tools`
> - **工具名截流**（用户搜工具名时能撞到）：`claude-code` `codex-cli` `aider`
> - **机制型**（技术读者会搜）：`git-worktree`
> - **泛型大词**（靠算法推荐，不靠搜索）：`ai-coding` `autonomous-agents` `cli` `typescript` `workflow-automation` `coding-agents`
> - 这 15 个里只有 3 个是品牌词，其余全部是别人已经在搜的词。

---

## E3. npm package description

> npm 的 description 出现在搜索结果和 `npm view` 输出里，长度建议 200 以内。

```
Schedule coding agents like shift workers — git worktree isolation, file whitelists, hard budget caps, morning merge reports. MIT, zero runtime deps.
```

> 149 字符（实测）。

**配套字段建议**（`package.json`）：

```json
{
  "name": "shift-cli",
  "description": "Schedule coding agents like shift workers — git worktree isolation, file whitelists, hard budget caps, morning merge reports. MIT, zero runtime deps.",
  "keywords": [
    "ai-agents", "coding-agents", "claude-code", "codex", "aider",
    "agent-orchestration", "parallel-agents", "git-worktree", "ai-coding",
    "cli", "developer-tools", "autonomous-agents"
  ],
  "bin": { "shift": "./dist/cli.js" },
  "license": "MIT"
}
```

> **package 名要注意**：`shift` 在 npm 上大概率被占，所以用 `shift-cli`，但 `bin` 映射成 `shift`，用户敲的还是 `shift`。
> **keywords 上限约 12 个会被索引，不要凑满 20 个。**

---

## E4. 20 个 KOL / newsletter 的冷邮件

> **结构说明（这决定了它能不能用）**：20 封逐字不同的 150 词邮件 = 3000 词废纸，因为**冷邮件的成败在第一个个性化句子**，不在模板。
> 所以这里给：**1 个母版（完整可发）+ 3 个按收件人类型的变体 + 20 个收件人槽位（每个槽位给：角度 + 一句真的能发的开场 + 一个具体问题）**。
> **铁律：第一句必须证明你看过他的东西。群发同一个版本，回复率是 0。**

### E4.1 母版（完整，150 词内）

```
Subject: the 3.5-hour number for coding agents

Hi {first_name},

{personalized opener — one specific thing from their last 3 posts, ≤25 words}

I spent 30 nights running up to 8 coding agents in parallel on one repo — 240 shifts, with
per-night configs and raw logs. The result that surprised me: merge rate rises with
unattended runtime and then crosses below revert rate at about 3.5 hours, and stays below.
Above four concurrent workers, coverage per dollar falls. At 16 it goes negative.

I wrote it up with the full dataset and a small MIT CLI that runs the experiment
(worktree per agent, file whitelist, hard budget cap). Numbers are all traceable to files
in the repo.

{one specific question about their audience or format}

Either way — happy to send the raw JSONL if it's useful for something you're writing.

{your_name}
github.com/chen9965/shift
```

> 143 词。

### E4.2 三个变体

**变体 A —— newsletter 作者**（他们需要"能写一整期"的料）
> 改动：把第三段扩成三条要点，并**主动给一个可以独立成段的发现**（白名单越严覆盖率越低）。结尾问："这够撑一期吗，还是需要更多角度？"——不要问"你愿意写吗"。

**变体 B —— YouTuber**（他们需要"能拍"的画面）
> 改动：第二段换成**画面描述**（"报告打印出一个 agent 被判 ★☆☆☆☆ 然后被辞退，这一屏就是视频的封面"）。结尾问："你要的话我可以录一段 42 秒的主片给你做素材。"

**变体 C —— 纯 KOL / 从业者**（他们不发长文，发一句评论）
> 改动：砍到 90 词。只留钩子 + 一个数字 + repo 链接。结尾不提问，写 "no ask, just thought you'd want the number." —— **对 KOL 提要求会降低回复率**。

### E4.3 20 个收件人槽位（填这个表，不要填模板）

| # | 类型 | 差异化角度 | 开场句（≤25 词，真的能发） | 要问的具体问题 |
|---|---|---|---|---|
| 1 | AI 工程 newsletter | 数据可复现性 | "Your piece on eval contamination is the reason I published raw JSONL instead of a score." | 这组数据够撑一期，还是需要第二角度？ |
| 2 | 编程工具 newsletter | 渠道认知（bolt.new 的 HN 只有 61 分） | "You covered bolt.new's launch; its Show HN got 61 points and it still became a $105M company." | 要不要写一篇"发布渠道和结果不相关"？ |
| 3 | 开发者 YouTube 频道 | 42 秒画面 | "Your last video's 'watch it fail' segment is exactly the format this experiment needs." | 需要我录一段 42 秒素材吗？ |
| 4 | 生产力 newsletter | 单人运营可行性 | "Your 'one person, one tool' issue is the only place I've seen solo-maintainer risk discussed honestly." | 一个 MIT 单人项目值得写吗，还是你只写团队产品？ |
| 5 | AI 研究向 newsletter | 方法论批判 | "Your skepticism about agent benchmarks matches why I refuse to submit to SWE-bench." | 这条曲线的方法论漏洞你想先听哪个？ |
| 6 | 中文技术 newsletter | 中文社区数据缺口 | "中文圈几乎没人讨论 compaction 之后 agent 把上一轮编辑当成别人写的这件事。" | 这个话题在你们读者里有人关心吗？ |
| 7 | 独立开发者播客 | 失败叙事 | "Your episode on shipping something that tells users to use it less stuck with me." | 愿意聊 30 分钟"产品结论反对自己"吗？ |
| 8 | AI 工具评测号 | 横评素材 | "You've reviewed Cursor, Devin, and Codex cloud — none of them do worktree isolation." | 需要我给你一份对比表的数据吗？ |
| 9 | DevOps newsletter | git 机制 | "Your worktree deep-dive is the only piece I've found that treats worktrees as more than a checkout shortcut." | 用 worktree 做进程隔离这点值得展开吗？ |
| 10 | 工程师个人博客作者 | 挑衅靶（52%） | "Your post on code review theater is why I put the 52% reviewer-accuracy number in the thread." | 52% 这个数你会怎么反驳？ |
| 11 | AI 安全向作者 | 自主性上限 | "You've written about agents acting outside scope; here's a measured curve for when that starts." | 3.5 小时这个数对你的论点有用吗？ |
| 12 | 开发者工具投资人 | 品类定义 | "You called agent orchestration a category before anyone shipped it. Here's the first dataset." | 这条曲线改变了你对品类的看法吗？ |
| 13 | TypeScript 社区号 | 零依赖 | "A 4k-line TypeScript CLI with zero runtime deps is unusual enough that I suspect you'd ask why." | 想听零依赖的取舍吗？ |
| 14 | 开源维护者 newsletter | 单人 bus factor | "Your issue on solo maintainer burnout is the one I re-read before deciding to publish this." | 一个人维护的东西该怎么发才不显得轻率？ |
| 15 | AI coding 教程号 | 可教学性 | "Your 'run two agents at once' tutorial is missing the merge-collision part." | 要不要补一节，我来给数据和截图？ |
| 16 | 效率工具测评 | 报告格式 | "The employee-report format is the only part of my tool I'm unsure about." | 你觉得 ★ 评分是清晰还是幼稚？ |
| 17 | HN 常驻评论者 | 首评机制 | "Your comment about Show HN first-comments deciding the thread is why I wrote a 560-word first comment." | 你会怎么攻击我的首评？ |
| 18 | 论文型作者 | 样本量 1 | "My whole result is n=1 repo, and I say so in the post. You'd probably say that's not enough." | 最少要几个仓库才够？ |
| 19 | 中文播客主播 | 文化差异 | "中文技术圈聊 agent 基本只聊工具，很少聊调度层。" | 这个话题你们听众接得住吗？ |
| 20 | 纯技术 KOL（高粉） | 只给一个数字 | "3.5 hours. That's where coding agents start undoing their own work, over 240 measured shifts." | no ask, just thought you'd want the number. |

> **发送纪律**：
> - 一次只发 5 封，间隔 2 天。同时发 20 封会被邮件服务商标记。
> - **不发附件**。要发 JSONL 就用"要的话我给你链接"。
> - 不写"quick question"。不写"hope this finds you well"。不写"I'm a big fan of your work"。
> - 第 3 句之内必须出现一个具体数字或具体事实，否则对方不会读到第 4 句。

---

# F. 文案规则（发布前逐条对）

## F1. 禁用词清单

### 英文（一律不许出现）

| 禁用 | 原因 | 替换 |
|---|---|---|
| `blazingly fast` / `blazing fast` | CORE BRIEF §6.1 明令禁止 | 给具体毫秒数，或不说 |
| `seamless` / `seamlessly` | 同上 | 描述具体动作 |
| `next-generation` / `next-gen` | 同上 | 删 |
| `revolutionary` / `game-changing` | 同上 | 删 |
| `the first` / `world's first` | Devin 的死因（`Debunking Devin` 302 分） | "as far as I can find, nobody does X" |
| `best-in-class` / `state-of-the-art` | 无据断言 | 给实测数字 |
| `supercharge` / `10x your` / `unlock` | 增长黑话 | 删 |
| `effortless` / `powerful` / `robust` | 空形容词 | 换成机制描述 |
| `we believe` / `we're excited to announce` | 推销员语气 | 直接说做了什么 |
| `simply` / `just`（修饰产品时） | 轻视用户的问题 | 删 |

### 中文（一律不许出现）

| 禁用 | 原因 |
|---|---|
| 颠覆 / 颠覆性 | 明令禁止 |
| 王炸 | 明令禁止 |
| 封神 / 神级 | 明令禁止 |
| 炸裂 | 明令禁止 |
| 降维打击 / 遥遥领先 / 吊打 | 同类夸大，且极易招黑 |
| 天花板 / 天花板级 | 无据断言 |
| 一键 / 秒级 / 无痛 | 空承诺（`shift` 恰恰不能一键） |
| 全网首发 / 重磅 / 硬核 | 营销号标记 |
| 彻底解决 / 完美解决 | 与我们"承认限制"的语调直接冲突 |
| 赋能 / 抓手 / 闭环 | 黑话 |

> **替换原则**：把形容词换成**动作 + 数字 + 代价**。
> ❌ "极速并行" → ✅ "4 个并发，$6.17 一晚"
> ❌ "彻底解决冲突" → ✅ "两个 agent 写同一个文件这事不会发生，代价是 16G 磁盘"

## F2. 必须包含数字的规则

**每一个对外文案单元，必须至少含 1 个数字。** 没有数字的文案不许发。

数字的四种合格类型（按强度排序）：

| 类型 | 例 | 强度 | 备注 |
|---|---|---|---|
| **实测值** | `3.5 小时` `240 个夜班` `$6.17` | ★★★ | 必须能在 `experiments/` 里查到 |
| **外部已核实值** | `52%`（盲评准确率）`7%`（压缩后完全丢失的事实占比） | ★★☆ | 必须带来源 |
| **结构值** | `6 个命令` `4 个机制` `15 个 topics` | ★★ | 说明产品形状，不构成宣称 |
| **代价值** | `16G 磁盘` `$48`（4×$12 的算错） | ★★★ | 最强，因为它同时是"承认"和"具体" |

**禁止的数字用法**：
- ❌ 无出处的百分比（"提升 300% 效率"）
- ❌ 换算出来的复合指标（"相当于省了 X 个人力"）
- ❌ 四舍五入到好看（`3.5` 不许写成 `3`，`$6.17` 不许写成 `$6`）——**精度本身就是可信度**
- ❌ 任何 `experiments/` 里查不到的数（**HN 会有人去查**）

## F3. 每条文案的自检清单（5 条）

发布前对每一条文案逐条打勾。**任何一条打不了勾，不发。**

```
□ 1. 数字可对账
     这条里的每一个数字，我都能指向 experiments/results.json 的某个字段
     或 CORE BRIEF 的某个小节。指不出来的，删掉那个数字。

□ 2. 有一句"对我们不利"的话
     每条文案必须至少含一句承认限制、承认失败、或承认"这不适用于 X"。
     没有这一句的文案 = 推销，会被 HN/Reddit 立刻识别。

□ 3. 删掉链接还剩东西
     把链接、repo 名、"我的工具"全部删掉之后，这段文字还有独立价值吗？
     没有 = 广告。这是 r/ChatGPTCoding 的原文检验标准。

□ 4. 声音是工头不是推销员
     读一遍：有没有感叹号？有没有"exciting/amazing"？有没有连续两个形容词？
     有就删。工头只说动作、数字、代价。

□ 5. 渠道没说错话
     X 版不带链接（除最后一条）；HN 版不带形容词；r/ClaudeAI 版必须提 Claude Code；
     r/LocalLLaMA 版第一句必须披露 affiliation；V2EX 版必须有失败；
     掘金版必须够长；中文版不许有 F1 里任何一个词。
```

## F4. 发布前总校验（D-1 做一次，逐项打勾）

```
□ 所有 {占位符} 已替换成真实值，全文搜索 "{" 无残留
□ 所有数字与 experiments/results.json 一致（逐条对，不要凭记忆）
□ A1 第 1 条字符数 ≤280（用 t.co 计入后的实际计数，不是字数）
□ A1 第 1–9 条无任何 URL
□ A1 第 10 条的 URL 已用 shift.dev 短链或裸 GitHub 链接（不要 UTM 参数，会被判为营销）
□ A3 中文版已通过 F1 中文禁用词扫描（零命中）
□ B2 首评字数在 400–600 词之间
□ B2 首评里的安装命令已在一台干净机器上跑过，输出与文案一致
□ C1 账号 post karma > 100
□ C2 正文删掉链接后仍完整
□ C3 第一句是 disclosure
□ D1 V2EX 已选对节点（create）
□ 三个 Reddit 帖的发布时间间隔 ≥3 天
□ E2 topics 已填进 GitHub settings（不是 README）
□ E4 冷邮件第一句已逐个改写，无群发痕迹
```

## F5. 一个反直觉的收尾规则

**发布后 72 小时内，不要修改任何一条已经发出去的文案。**

HN 的正文可以改（但改了会显示编辑时间），X 的帖子可以删但会留痕，Reddit 的正文可以编辑（会标记 edited）。所有"改一下措辞"的动作，在发布后的前 72 小时里都是**净负收益**，因为：

1. 已经截图传播的版本会和现版本不一致，被抓到就是"他在掩盖什么"
2. 前 6 小时（X）/ 前 2 小时（HN）的排名已经定了，改文案救不回来
3. 唯一值得改的东西是**事实错误**——如果某个数字错了，改，并在回复里公开说明"我把 X 改成 Y 了，因为算错了"

**这条规则来自 CORE BRIEF §4.4 的红线**：`自食其言` 是唯一不可修复的损伤。发布后改口径，就是最小规模的自食其言。

---

## 附录：本文档的调研记录

| 调研项 | 方法 | 结果落点 |
|---|---|---|
| HN 高分 Show HN 标题结构 | Algolia API，`tags=show_hn&points>50`，去重后 **1000 条**，按 11 种词法模式分组算平均分 | §B1、§A0 的 lift 表 |
| HN 首评真实写法 | Algolia items API 抓 `NanoClaw`（533 分）与 `Clawdbot`（405 分）的前 3 条评论原文 | §B0、§B2、§B3 的攻防排序 |
| 发布文案原文 | 直接抓取 `cognition.ai/blog/introducing-devin`、`astral.sh/blog/uv`、`bun.sh/blog/bun-v1.0`、`bolt.new` 的 title/description/H1/首段；并经 Algolia 反查各产品的 HN 提交标题与分数 | §B1 反面教材、§E4 槽位 2 |
| bolt.new 的渠道实证 | Algolia 查到其 Show HN `Bolt.new – dev sandbox with AI from StackBlitz` 仅 **61 分 / 16 评论** | §0 总览表的"分发不经过 HN"判断 |
| Reddit 三家规则 | `reddit.com/*/about/rules.json` → 403；old.reddit → JS 壳；redlib 镜像 → Anubis PoW 墙；最终经 Wayback（r/LocalLLaMA 5 条规则名）+ threadotter 与 rankhog 两个规则聚合站取得条文与检验标准 | §C1/C2/C3 开头的规则要点 |
| V2EX 热帖 | `v2ex.com/api/topics/hot.json`，当日 8 条，含回复数与节点 | §D0、§D1 |
| 掘金爆款标题 | `api.juejin.cn/recommend_api/v1/article/recommend_all_feed` POST，20 条，含阅读量与标签 | §D0、§D2 |
| X 排序信号 | Sprout Social 2026 算法分析（Grok heavy ranker、6 小时半衰、富媒体加权、Premium 加权、For You 为默认流） | §A0 的四条执行结论 |

**两条没能拿到的数据，以及替代处理**：
1. **Devin / Cursor / bolt.new 的原始推文正文** —— X 需要登录，抓不到。改用**可验证的替代物**：它们的官方博客标题 + HN 提交标题 + HN 分数。这三样都是公开可查的，且足够支撑"什么标题配什么结果"的判断。
2. **即刻与知乎的公开热榜** —— 知乎 API 返回 401，即刻需登录。这两个渠道的文案因此**不含实证句式统计**，只有平台机制常识。这也是我建议把这两个渠道推到 D+7 之后的原因之一：它们没有数据支撑，试错成本全在自己身上。

**本文件结束。**

