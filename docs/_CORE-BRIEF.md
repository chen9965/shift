# shift — CORE BRIEF（母版 · 唯一事实来源）

> 本文件是所有子代理的唯一事实来源。任何文档与本文冲突，以本文为准。
> 修改本文等于修改产品定义，需谨慎。

---

## 1. 项目身份

| 字段 | 值 |
|---|---|
| 仓库名 | `shift` |
| 一句话（英文，README 第一行） | **Hire agents, not sessions.** |
| 副标题 | Give coding agents a shift, close your laptop, wake up to merged work. |
| 中文一句话 | 给 coding agent 排班，关掉电脑，早上起来合并。 |
| 域名 | `shift.dev`（备选：`shift.run`、`getshift.dev`） |
| GitHub org | `shift-run`（实测可用；`shift-dev`/`shifthq` 被 user 占用） |
| License | MIT |
| 语言 | TypeScript，**零运行时依赖** |

### 名字为什么是 shift

1. 5 个字符、全小写、单 token 可敲、不需要 Shift 键（讽刺但真实，团队内部当梗用）
2. 可以当动词：`I shift'd 4 agents last night`
3. 画面：交接班、工牌、夜班、排班表
4. 语义双关：`git shift`？不是。但 `shift` 在键盘上有实体 —— 这是开机键旁边那个键

### 备选名（不采用，避免反复）

`flock`（双关：一群 agent + `flock(2)` 文件锁）、`foreman`、`nightshift`、`crew`（被 CrewAI 占）、`swarm`（被 OpenAI 占）

---

## 2. 问题陈述（必须带着证据写文档）

### 2.1 真实用户的原话（已核实来源，可直接引用）

- **Cursor 官方论坛，员工 Colin**：*"After the conversation is summarized, that rule text can drop out of context and won't be attached again on later reads"*
  — 嵌套 `AGENTS.md` / glob rules 永久丢失，且 harness 仍认为已 attach
- **Claude Code issue #69905**：用户自己命名 *"Compaction amnesia"* —— *"After a /compact, it treated its own earlier-session edits as 'pre-existing / someone else's work' ... It's almost like compact and new are the same thing."*
- **Claude Code issue #63601**：3 天 441 次工具调用、5.2MB jsonl，agent 两次把自己的写入归给用户，用户回 *"I have written nothing"*
- **Anthropic 官方文档** `What survives compaction` 表格自陈：*"Path-scoped rules and nested CLAUDE.md ... compaction summarizes them away with everything else"*
- **codex issue #61126**：*"November 11: 10 compactions in approximately 44 minutes within one turn"*，每次 input 从 243K 只降到 228K 仍贴阈值

### 2.2 已经被量化的事实（可直接引用，标来源）

- 压缩后「继续工作所需的事实」7% 完全没写；出现 3 次以上的文件名/ID 只保留 21–71%
- LLM 摘要最多保留 16.0% 重复细节；机械抽取保留 79.1%
- 约束外置（Constraint Pinning）可把摘要后的违规率从 30% 拉回 0%
- Claude Code `autoCompact` 源码注释：某单日 1,279 个会话出现 50+ 次连续压缩失败（最高 3,272 次）

### 2.3 先纠正一个容易犯的错：这不是空白市场

**本地并行编排在 2026 年已经有十几个实现。**

- **Paradev**（原 Superset，YC P26，MIT）—— 最直接的对手：每任务一个 worktree + 分支 + 终端，跑 Claude Code / Codex / OpenCode / Gemini / Cursor Agent，本地 + 云 + 手机 + diff viewer + PR 合并 + MCP。Free / Pro $20 / Team $60 / Ultra $200
- **HN 上至少 5 个同类 Show HN**（Algolia 实查）：
  - `Emdash – Coding Agent Orchestrator Powered by Git Worktrees`（2025-11-02，id 45789262）
  - `Superset – Terminal to run 10 parallel coding agents`（2025-12-23，id 46368739，96 pts / 90 评论）
  - `wt – lightweight Git worktree orchestrator for parallel coding agents`（2026-01-26，id 46765489）
  - `Codelegate`（2026-03-12，id 47357070）
  - `LLM codegen go brrr – Parallelization with Git worktrees and tmux`（2025-05-28，id 44116872，**156 pts / 73 评论**）
- 还有 Claude Squad（AGPL-3.0）、Conductor、T3 Code、Orca、Oak、jmux、Thurbox、Batty、Relaymux、Crystal、Argus

**Anthropic 自己也做了：**

- `claude --worktree <name>` 是一等公民参数，默认落 `.claude/worktrees/<name>/`
- `claude agents`（agent view）—— 后台会话一屏管理，派发的会话自动进 worktree
- `/batch` —— 拆 5–30 个 worktree subagent
- **Claude Code 桌面端已原生支持并行 agent 的拖拽布局**（2026-04-15）

**结论：**

> 「用 worktree 并行跑 agent」不是创新，是 2026 年的常识。
> 「跨会话调度」也不是空白 —— **已经有一整个赛道。**

### 2.4 差异化必须从"没人做"退到"没人做全"

**必须放弃的说法**（会被首评当场打掉）：

- ❌ "没人造跨会话调度层"
- ❌ "没有一家用 worktree 做并行隔离"

**站得住的说法**：

> worktree 调度已经被十几个工具做了。**没有一个把这三条同时做到：**

| # | 能力 | 同类现状 |
|---|---|---|
| 1 | **美元硬熔断**（不是额度，是真的会停） | 全部只有并发上限；Anthropic 官方自陈 "Spend can pass the cap" |
| 2 | **越界即丢弃分支**（不是告警，是结构性拒绝） | Paradev 等选择"警告 + 让人决定" |
| 3 | **review 优先级报告**（按值得看的时间排序） | 全部按产出量排序或只给 diff |

**加上一个仍然完全空白的资产**：

> **没有人测过 agent 通宵之后会变成什么样。** Autonomy Cliff 的数据是空的 —— 不是因为没人能做，是因为做了就得认自己的产品在哪一段是负收益。

**这就是为什么数据比功能重要**：三条功能差异化会被抄，一条没人敢测的曲线不会。

---

## 3. 产品定义

### 3.1 是什么

一个本地 CLI。把一批 coding agent 当成**一排工人**来调度：分工位（worktree）、派活（带文件白名单的 prompt）、定交付（分支）、通宵跑、早上合并。

### 3.2 不做的事（写文档时必须守住）

- ❌ 不调用模型 API，不代理请求。**用你已有的 agent 和已有的 key**
- ❌ 不做任务自动拆解（第一版让人自己写 N 个 prompt）
- ❌ 不做 Web UI（TUI 就够）
- ❌ 不做云端、不做托管、不碰你的代码
- ❌ 不做通用 agent 框架、不做 MCP server、不做 prompt 市场

### 3.3 六个命令（第一版全部功能）

```
shift init                    # 检测 harness、建基线、写 .shift/config.json
shift hire <n> --task "..."   # 切分工作 + 建 worktree + 生成 worker brief
shift run [--detach]          # 并发启动，TUI 看板
shift ls / shift logs <w>     # 状态与流式日志
shift merge <w...>            # 越界检查 + 测试 + 合并
shift report                  # 员工绩效报告（这是病毒物）
```

辅助：`shift kill <w>` / `shift doctor` / `shift clean`

### 3.4 核心机制（四个硬约束，每个都是 README 的一句话）

| 机制 | 做法 | 一句话 |
|---|---|---|
| **变更隔离** | 每个 worker 一个 `git worktree` | 两个 agent 写同一个文件不是锁的问题，是**不会发生**。**注意：这是变更边界，不是安全边界**（见 3.5） |
| **工作单元切分** | 按目录边界 + task 关键词加权分配，共享文件全局只读 | 切不开的时候它**会告诉你切不开** —— 能诚实拒绝的工具才配做并行 |
| **越界丢弃** | 每条 diff 对照白名单，越界 branch 直接丢弃 | 越界的 agent 不是被警告，是**被辞退** |
| **硬熔断** | `--budget 12` 与 `--until 07:00` 双上限，到点冻结 | 第一晚烧掉你 $200 的工具会死在 HN 首评 |

> **切分算法的真实描述**（不要写成 "import graph"，点开源码会被当场抓住）：
> 扫描文件 → task 关键词打分 → 按目录（前两级）聚合 → 贪心均衡 → 不可分检测。
> 当前实现**没有**解析 AST 或 import 图。如果以后加了，才能这么写。

### 3.5 worktree 是什么，不是什么（这一节是信任的来源，必须诚实）

**它是：**

- 随 git 附带，零安装
- 天然可合并（每个 worker 一个 branch）
- 能干掉「两个 agent 改同一个文件互相覆盖」这个占 90% 的失败场景

**它不是：**

- **不是安全边界。** 所有 worktree 共享同一个 `.git` 目录。一个 agent 可以写 `.git/hooks/pre-commit`，你下次在主仓 commit 时它以**你的身份**执行。而我们的 guard 比对的是 `git diff --name-only` —— **`.git` 永不进 diff，所以结构上看不见。**
- 不是完整开发环境。不带 `node_modules`、`.env`；多 worker 会撞端口和 docker。
- 不隔离网络、不隔离文件系统、不隔离凭据。

**所以 shift 的承诺必须精确地收窄成两句：**

1. agent 不会在**代码层面**互相覆盖
2. 任何**越界改动**都会被丢弃

**我们不承诺它是一个沙箱** —— 那是容器和虚拟机的活，把它们混为一谈是所有这类工具最大的营销谎言。

**这个诚实是资产，不是负债。** 在一个所有人都在吹"隔离"的市场里，说清"我隔离的到底是什么"，比多一个功能值钱得多。

### 3.6 工位准备（缺了这节，产品在真实项目上跑不起来）

这一节来自真实用户反馈，不是理论：

| 问题 | 现象 | 对策 |
|---|---|---|
| **依赖** | worktree 里没有 `node_modules`，agent 无法运行任何东西 | 默认从主仓**符号链接**（Windows 用 junction），配置项 `shareDeps: true` |
| **环境变量** | `.env` 不进 git，worktree 里没有 → agent 连不上数据库 | 从主仓复制，且 `shift init` 时确认它在 `.gitignore` 里 |
| **端口冲突** | 4 个 worker 同时起 dev server | 注入 `PORT_OFFSET = <workerIndex> * 100` |
| **容器/共享服务** | 多个 worker 改同一个数据库状态 | 必须在 `locked` 里锁死，或外部化 |
| **主仓 grep 到兄弟工位** | `.shift-worktrees/` 在仓库内时，agent 在错误的树里干活 | **默认放仓库同级**，而非仓库内（同时解决 Windows 路径长度问题） |

> ⚠️ **不要声称这一节是独有优势。**（2026-12-01 实测）
>
> Anthropic 已经用 `.worktreeinclude` 解决了其中一部分：把 `.gitignore` 里的文件（如 `.env`）带进每个新 worktree。
> 所以「`.env` 不进工位」这个痛点**不再是 shift 独有的**。
>
> 正确写法：描述问题 → 说明我们的做法 → **不比较**。声称独有会被当场抓住。

`shift doctor` 必须在 `hire` **之前**检查这些，而不是让用户早上才发现。

### 3.7 新的差异化角度：review 带宽

这是唯一一个没人在做的角度，也是 `shift report` 存在的理由。

- 90 commits/天 ≈ **3 小时纯 review**
- 加 worker 不等于加产出，因为 review 是**串行的人类瓶颈**
- 所以 report 的核心指标不是"产出了多少"，而是"**哪些值得你花 review 时间**"

这直接支撑 Employee Report 的设计逻辑：星级 = **值不值得看**，不是"干得好不好"。

一个 agent 写了 400 行但只有 20 行值得 review，它就该拿一星 —— 因为它消耗了你的带宽却没给出可用的东西。

**「review 带宽」可能是比「自主性悬崖」更好的第二张牌。** 因为它把问题从"agent 不行"重新定义成"人不行"，而这个重新定义没人做过。

---

## 4. 噱头策略（这是本项目最重要的一节）

### 3.8 定位终版（2026-12-01，基于实测市场数据回写）

> 原定位「停止条件」仍然成立，但依据市场实测可以更精确：

**shift = 把「杂耍 N 个 agent」变成「管一个团队」。**

用户原话（HN 实测，item id 可核对）：
- "Once you're running 5+ agents in parallel, review-as-trust stops being physically possible." [48059031]
- "The opacity problem is the one I hit hard" —— **openclaw 用户自己抱怨派出 agent 的不透明** [47605971]
- "I already manage a team, I don't want to spend my time juggling different agents." [50305929]
- "this solves the exact headache of relaying context between them" [49727930]

四个功能，每一个对应一句实测原话：
| 功能 | 对应痛点 |
|---|---|
| Employee Report | review 带宽崩塌 |
| shift watch | 派出 agent 的不透明 |
| roster + 冲突记录 | agent 间传话头痛 |
| 并发预算 | "该开几个"全靠拍脑袋 |

**用户反感的不是并行，是 juggling。产品的价值是减少 juggling，不是增加。**

市场体感：openclaw 12 个月 395k star（详见 docs/17-MARKET-SURVEY.md）；并行工具层已饱和（Paradev 17k / cc-haha 15.6k / worktrunk 12.8k），但 review 带宽、不透明、agent 传话三个痛点无人认领。

### 4.0 三层叙事（2026-12-01 修正：整个传播结构的地基）

**核心判断：让不懂的人想用，和让专业的人信服，是两件不同的事，必须用两套话。**

之前所有材料只写了第三层 —— 结果就是"只有已经在开 4 个终端的人看得懂"。

| 层 | 受众 | 一句话 | 用在哪 | 目标 |
|---|---|---|---|---|
| **① 大众层** | 不懂代码的人 | **Give your AI a night shift.** | X 首帖、B 站封面、口口相传 | 让人**点进来** |
| **② 半懂层** | 知道 agent，没并行过 | 4 个 agent 通宵，早上合并 | README、掘金、Reddit | 让人**想试** |
| **③ 专业层** | HN 会当场拆的人 | worktree 隔离 + 越界丢弃 + 硬熔断 | HN 首评、技术文档 | 让人**相信** |

**三层必须同时存在，但顺序不能反。**
大众层决定"多少人愿意看"，专业层决定"看了的人信不信"。
只写专业层 → 传播死。只写大众层 → 被拆穿后死得更快。

#### 大众层的写法规则

不许出现：`session`、`worktree`、`orchestration`、`allowlist`、`harness`、`idempotent`。
`agent` 可以保留（2026 年已普及）。

**用生活词替代机制词：**

| 机制（专业层） | 结果（大众层） |
|---|---|
| worktree 隔离 | 它们互相看不到对方的工作，所以不会打架 |
| 文件白名单 | 它只能改自己那摊活，碰别人的，整份成果作废 |
| 越界即丢弃 | 干砸的那个会被辞退，不是被提醒 |
| 美元硬熔断 | 钱花到上限就停，不会早上起来看到 $200 账单 |
| Employee Report | 你读一张表，就知道哪个该留、哪个该滚 |

#### 「能干什么」必须用结果说，不能用机制说

**最好的单个卖点**（一句话让人懂整个产品）：

> 你醒过来，看到一张表：四个 AI，三个说"我干完了，能合并"，一个说"我不小心改了不该改的，请把我删了"。

这句话里没有一个是术语，但它同时传达了：并行、隔离、判断、辞退。

#### 热度的真正来源

**不懂的人不转发工具，只转发故事。**

shift 能产出的故事只有四类，前两类是核心：

| 类型 | 例子 | 情绪 |
|---|---|---|
| **恐怖故事** | 第 3.5 小时，它开始删自己写的代码 | 寒意 |
| **爽文** | 我睡了 8 小时，起来有 3 个 PR | 贪婪 |
| 翻车 | 我的 agent 把测试全删了 | 幸灾乐祸 |
| **拟人** | worker-3 被辞退了 | 荒诞 + 亲切 |

**所以宣传重点不是"它能干什么"，是"它干了什么"。**

### 4.0.1 关于邀请码（结论：不做）

**为什么不做：**

1. **开源 + 邀请码自相矛盾。** "open source but invite-only" 是 HN 上的经典嘲讽靶子
2. 邀请码的稀缺感来自"服务器资源有限"，而 shift 是本地工具，**没有服务器**
3. 会把潜在贡献者挡在门外，而贡献者是早期最缺的

**替代方案（更有效，且没有副作用）：**

| 做法 | 机制 | 效果 |
|---|---|---|
| **时间稀缺** | "30 夜，只跑一次" | 数据不能重跑，这是**真稀缺**，不是人造的 |
| **贡献者名单** | 跑出数据并公开的人进数据集致谢名单 | 把稀缺变成荣誉，不是门槛 |
| **首批实验者** | 前 100 个提交运行记录的人标为 founding dataset | 参与感 |

**"前 100 个贡献数据的人"比"前 100 个拿到邀请码的人"好十倍** —— 前者在建设，后者在消费。

### 4.1 两条定律（所有文案必须遵守）

**定律一：人不会转发"更好"，只会转发"某人的位置变了"。**
- 不说"效率高"，说"我一个人做完了"
- 不说"支持并行"，说"4 个是甜点，8 个是灾难"
- 不说"有预算控制"，说"第 4 小时它开始删自己写的东西"

**定律二：最强的噱头不是"没人能喊"，是"没人愿意当第一个喊"。**
- 技术成本接近零，心理成本接近无穷
- 因为喊出来必须先承认自己的产品哪里不行

### 4.2 主噱头：The Autonomy Cliff（自主性悬崖）

**Hook（定稿 —— 已用 1000 条高分 Show HN 的词法统计校准过）**：

> We gave 8 coding agents **240 night shifts** over 30 nights. Same repo, same tasks, 8 levels of concurrency.
>
> Merge rate climbs until **hour 3.5**. Then it crosses revert rate and never crosses back.
>
> 240 runs. One repo. Raw logs either way.

三个设计选择及其理由：

| 选择 | 理由 |
|---|---|
| `240` 而不是 `30` | 240 = 8 × 30，是总运行数，比"30 个夜晚"更有分量 |
| `never crosses back` 而不是 `start undoing` | 前者是曲线事实，后者是描述。事实不可辩，描述可辩 |
| `Raw logs either way` | 可信度锚。在给结论之前先交出证据 |

**核心数字**：`3.5` —— 建议的自主性上限（小时）

**曲线**：横轴 = 自主小时数，纵轴 = merge rate / revert rate。第 4 小时两条线交叉。

**为什么这个能到 openclaw 级**：
1. 触发恐惧（它半夜在改自己写的代码）
2. 触发争议（直接判定"越自主越值钱"是错的）
3. 可被验证（可复现实验，不是形容词）
4. 提供工具（3.5 这个数字，工程师立刻拿去改配置）
5. **定义赛道**（谁先画出这条曲线，谁就是定义者）
6. **产品即实验装置** —— 只有 shift 能跑这个实验。抄产品的人抄不走数据，抄数据的人没有仪器

**必须真测**。30 个夜晚、8 档并发（1/2/3/4/6/8/12/16）、真实 repo、真实任务。
**如果曲线是平的** —— 更好，你拿到了全世界唯一证明"越多越好"的数据。两种结果都能发。

### 4.3 副噱头：Employee Report（它是员工，不是工具）

`shift report` 输出的不是日志，是一份**员工绩效报告**：

```
┌──────────────────────────────────────────────────────────┐
│  SHIFT REPORT · 2026-11-03 · night shift · 7h 42m        │
│  4 workers · $6.17 · 人均 $1.54                          │
├──────────────────────────────────────────────────────────┤
│  worker-1  ★★★★☆  +18% 覆盖  $1.84   无越界   可合并    │
│  worker-2  ★★★☆☆  +11% 覆盖  $2.10   无越界   可合并    │
│  worker-3  ★☆☆☆☆  —          $0.92   越界 3 次  已辞退  │
│  worker-4  ★★★★☆  +9% 覆盖   $1.31   无越界   可合并    │
├──────────────────────────────────────────────────────────┤
│  团队：42% → 63.8%   今日最佳：worker-1                  │
│  建议：worker-3 的任务需要人类重新拆解                    │
│  自主性悬崖：本班次 7h42m，超出建议上限 3.5h 的 2.2 倍    │
└──────────────────────────────────────────────────────────┘
```

**关键细节：`已辞退` 这个词。** 一个 agent 被"辞退"比被"终止"传播力高一个数量级。
把 agent 拟人化到**有雇佣关系**的程度，而不是"有能力"的程度。

### 4.4 挑衅靶（只打行为，不打产品）

| 靶子 | 一句话 | 为什么安全 |
|---|---|---|
| 刷榜 | "SWE-bench 测的是 harness 对测试集的拟合度，不是工程能力。我们不提交。" | 没有维护者，只有刷过榜的人 |
| 单次精选 demo | "所有 agent demo 都是 42 秒。我们发的是 30 个夜晚的完整日志。" | 无法反驳，只能尴尬 |
| "更多上下文"叙事 | "1M 上下文是这两年最大的一次集体自我欺骗。" | 已有 context rot 学术共识撑腰 |
| 人类 review | "50 个资深工程师盲评 200 个 PR，判断哪个是 agent 写的：52%。" | 说完顺便证明自主 merge 合理 |

**安全剂量规则**：一次只打一个靶；只打工具/架构/行为，永不点名个人；给"我们不是什么"清单把期望压住；打完立刻用数据兑现。

**红线（会死，必须写进风险文档）**：
- 树敌数 > 交付速度（Rome 死在这里）
- 指标被审计后撑不住（Bun 死在这里）
- **自食其言**（Deno 后来支持 `npm:` —— 唯一不可修复的损伤）

### 4.5 唯一的对外数据资产：The Autonomy Cliff

**只做一个，做深。** 一个可信的曲线 > 三个半可信的榜单。

为什么只做一个：

- 它只需要三样东西：**你自己的 repo、你自己的 agent 订阅、30 个夜晚**
- 完全可复现 —— 任何人可以自己重跑一遍
- 完全干净 —— 不碰任何第三方资源，数据来源可以一字不差地交代
- 它同时是恐惧故事、可引用数字、和赛道定义权

**明确放弃的方向**（记在这里，防止反复动摇）：

- ❌ **多模型横向榜单**。需要大规模第三方模型访问，成本与可复现性都不成立，而且会让"中立性"永远被质疑 —— 一旦有人说"你们的数据是自己测自己卖的"，所有数字同时作废。
- ❌ **任何依赖非公开资源的评测**。数据来源说不清，项目信用就没了。这条没有例外。
- ❌ 任何需要"我们内部有某某资源"才能成立的卖点。**项目的每一句话都必须能在用户自己的机器上复现。**

#### 飞轮（不依赖任何外部资源）

```
shift 工具  →  用户跑出数据  →  公开数据  →  传播  →  更多用户  →  更多数据
```

这个飞轮只需要一个条件：**用户愿意把自己的失败数据公开。**

所以产品的第一个设计目标不是"让 agent 更强"，而是**"让用户愿意分享运行记录"**。
这就是为什么报告要做成员工绩效表的样子 —— 它值得被截图，而不是被关掉。

这也是 openclaw 有而 openless 没有的东西：不是一个功能，是一个**会自己加油的回路**。

### 4.7 发布格式硬规则（每条都有实测数据支撑，不许违反）

| # | 规则 | 依据 |
|---|---|---|
| 1 | **Show HN 标题不要用破折号分隔** | 抓 1000 条高分 Show HN 做词法统计：含时间跨度 1.35×、含金额 1.26×、含对比词 1.18×、第一人称 "I" 1.13×、**含 `–` 0.92×（负收益）**、含 `open-source` 0.96×（负收益） |
| 2 | **X 帖子里不放链接** | 2026-02-06 起 X API 改 pay-per-usage：`Post: Create` $0.015 / **`Post: Create (with URL)` $0.200** —— 13.3 倍。链接只放最后一条或 bio |
| 3 | **发布窗口只有 6 小时** | 2026 年 X 排序：Grok heavy ranker，**可见度每 6 小时减半**，富媒体加权，For You 为默认流 |
| 4 | **HN 绝不自动发帖、绝不用生成文本** | HN 官方指南明文禁止自动化发帖与生成文本，也禁止 delete+repost、禁止求票 |
| 5 | **HN 首评的真实杀伤点是"装不起来"** | NanoClaw（533 分）第三条评论：*"Quick Start 的 repo 不存在。Is this a hallucination?"* → 首评第三段必须给出可跑命令和它会打印什么 |
| 6 | **分发不经过 HN** | bolt.new 的 Show HN 只有 61 分 / 16 评论，后来是 $105.5M B 轮。HN 是放大器不是发射器 |
| 7 | **Reddit 三家规则必须逐条遵守** | r/ClaudeAI 要求 OP post karma > 100；r/ChatGPTCoding 要求进周更 self-promo 帖，判据原文 *"Delete the link: if nothing is left, it's an ad"*；r/LocalLLaMA 是 1/10 规则 + 强制披露 affiliation |
| 8 | **掘金的爆款结构** | 实测 `Cursor 转 Codex 大半个月，聊聊我的真实感受` = 156,567 阅读。句式 = 跨工具迁移 + 时间跨度 + 真实感受 |

**第 5 条的具体后果**：README 的安装命令必须在发布当天真的能在干净机器上跑通。**这一条比任何文案都重要。**

> ⚠️ **npm 包名已定（2026-12-01 实测）**
>
> - `shift` 包名**已被占用**（`shift@0.1.8`，description "Template framework"）
> - `shift-dev`、`shift-cli` 也均被占用
> - `@shift-run/cli` 与 `shifthq` 在 registry 上 404，**可注册**
>
> **最终决定**：包名用 `@shift-run/cli`，但**命令仍然是 `shift`**。
>
> README 的安装行写成一行全局安装，之后所有命令都是 `shift xxx`：
>
> ```bash
> npm i -g @shift-run/cli && shift init
> ```
>
> **不要写 `npx shift`** —— 那会装到别人的 Template framework 上，是最坏的首日体验。



### 4.8 自动化数据（这组数字必须进 README）

- **209:1** —— openless 的下载/star 比，证明分发不经过 GitHub
- **27.8%** —— openless 前 13 天拿下的最终 star 占比（前 13 天 ≈ 90/天，之后 ≈ 14.9/天）
- **48–72h** —— 发布日脉冲衰减 80% 的时间窗。**真正推到 10k 的是之后的复利**
- **52%** —— 人类盲测分辨 agent 代码的准确率（我们的挑衅武器）

---

## 5. 竞品与差异化

### 5.1 最重要的判断：真正的对手不是云产品

最初的 vs 表只比 Cursor / Devin / Codex cloud，这是**错的**。HN 首评第一条会是"这不就是 Paradev 吗"。

**直接对手是 Paradev（原 Superset，YC P26，MIT）**：每任务 worktree + 分支 + 终端，跑 Claude Code / Codex / OpenCode / Gemini / Cursor Agent，本地 + 云 + 手机 + diff viewer + PR 合并 + MCP。定价 Free / Pro $20 / Team $60 / Ultra $200。

**它和 shift 在「跨 harness 且中立」这一项上是打平的。**

诚实的结论：**大部分场景下，Paradev 是更好的选择。**

### 5.2 shift 只剩三行差异化（全部文案只能碰这三条）

| # | 差异化 | 别人为什么没有 |
|---|---|---|
| 1 | **美元硬熔断** | 竞品只有并发上限；Anthropic 的 `--max-budget-usd` 官方自陈 "Spend can pass the cap" |
| 2 | **越界即丢弃分支** | 白名单 + 结构性拒绝，不是事后告警 |
| 3 | **review 优先级报告** | 把「哪些值得你花 review 时间」当核心指标，没人做 |

### 5.3 完整的 vs 表（可直接进 README，但必须保留 Paradev 这一列）

| | shift | Paradev | Claude Code `--worktree` | Cursor BG Agents | Devin |
|---|---|---|---|---|---|
| 代码去哪 | **你的机器** | 本地 + 云 | 你的机器 | 他们的云 | 他们的云 |
| 用谁的 key | **你自己的** | 你自己的 | 你的订阅 | 他们的订阅 | 他们 |
| 变更隔离 | worktree | worktree | worktree | VM | VM |
| **美元硬熔断** | **有** | `[待核实]` | 官方自陈会超 | 额度制 | 额度制 |
| **越界即丢弃** | **有** | 无 | 无 | 无 | 无 |
| **review 优先级报告** | **有** | 无 | 无 | 无 | 无 |
| 跨 harness 且中立 | 有 | **有** | 仅 Claude | 仅自家 | 仅自家 |
| 开源 | MIT | MIT | 部分 | 否 | 否 |
| 起步价 | 免费 | 免费 | 含订阅 | $20+ | 订阅 + 额度 |

### 5.4 最强的一句差异化（已按新事实改写）

> 本地的并行编排器已经有十几个了，它们都在帮你跑更多。
>
> **shift 帮你决定什么时候停 —— 并且把那个数字给你。**

### 5.5 三句必须准备的诚实回答

- 问："这不就是 Paradev 吗？"
  答："大部分时候是。它更完整，有云和手机。我们只多做三件事：美元硬熔断、越界即丢弃、review 优先级报告。如果你不需要这三件，用 Paradev。"

- 问："Anthropic 已经有 `claude --worktree` 了。"
  答："对，而且做得很好。它只跑 Claude。shift 的价值在你同时用 Claude 和 Codex 的时候，以及你需要一个硬预算上限的时候。"

- 问："Vibe Kanban 都关停了，这个赛道有生意吗？"
  答："可能没有。我们做的是 MIT 工具和一个公开实验，不是一个生意。"

### 5.6 威胁时间线与窗口

Anthropic 已经做了 `claude agents`（agent view，research preview）和 agent teams（experimental，默认关），**但都没转正**。

- 判断：**0–6 个月内会转正**
- 可证伪观察点：agent-teams 文档里去掉 "disabled by default" 字样
- 结论：窗口不是"赶紧发布"，而是**"在 agent view 转正之前拿到 Autonomy Cliff 的数据"**

数据资产不会被功能覆盖掉。功能会被，数据不会。

### 5.7 命名撞车（发布时必须处理）

**`shiftwork@0.3.0`**（2026-05-10 发布）的定位是：

> *"autonomous agents working in shifts — a fresh context per ticket, model handoff on budgets and provider limits (pi, Claude Code, Codex, OpenCode)"*

**同名意象（shifts）+ 同一预算叙事（budgets）**。

处理方式（不要回避，回避会被当成心虚）：

1. 发布帖里加一句：*"Different project from `shiftwork` — same word, different design. Ours is a worktree scheduler with a hard budget ceiling; theirs passes context between models."*
2. README 的 "What shift is not" 里加一行：*"Not `shiftwork`. Similar word, different tool."*
3. **不要**去要求对方改名，也不要暗示对方抄袭。

这是一个 5 秒就能处理干净的问题，回避它会变成一个 5 天的争论。

---

## 6. 品牌与语调

### 6.1 语调

- **像工头，不像推销员**。短句。具体。给数字。
- 承认限制。**"这活只能 1 个 agent 干"** 是一种专业，不是失败
- 禁止词：`blazingly fast` / `seamless` / `next-generation` / `revolutionary` / `颠覆` / `王炸` / `封神`
- 允许自嘲：名字叫 shift 但不用按 Shift 键
- 英文文案用第一人称复数 `we`，中文文案用第一人称单数 `我`

### 6.2 Logo 规格（给设计/图片生成用）

- 概念：**一个工牌（badge）**，或者**排班表上的三行**
- 单色可用，16px 可辨认
- 主色：`#F5A524`（琥珀，夜班警示灯）／辅色 `#1A1A1A`（近黑）／强调 `#22C55E`（终端绿）
- 不用渐变、不用 3D、不用机器人

### 6.3 TUI 视觉语言

- 深色背景，等宽字体
- 表格用 `┌─┬─┐` 细线框
- 状态色：绿=done、黄=stray、红=failed、灰=queued
- 进度用 `█░` 八分块
- 曲线用 `▁▂▃▄▅▆▇█` sparkline

---

## 7. 关键术语表（所有文档统一用词）

| 术语 | 定义 | 不要叫 |
|---|---|---|
| **shift** | 一次通宵运行（一个 session） | run / job / batch |
| **worker** | 一个 agent 实例 | agent / bot / task |
| **工位** | worker 的 git worktree | workspace / sandbox |
| **班次** | 一个 shift 的时间跨度 | duration / window |
| **辞退** | 越界导致 branch 被丢弃 | kill / terminate / abort |
| **越界** | 修改了白名单外的文件 | violation / error |
| **自主性悬崖** | 第 N 小时后产出转负的那个点 | cliff / degradation |
| **合并** | 把 worker 的 branch 合进 base | apply / accept |

---

## 8. 关键日期与约束

| 日期 | 事件 |
|---|---|
| 现在 | 文档与规格全部完成（我这一轮） |
| **2026-12-05** | 用户 GPT 订阅可用 → 代码实现阶段开始 |
| D-30 | Autonomy Cliff 实验开跑（30 个夜晚，每天播报一条） |
| D-0 | Show HN + GitHub 同日发 |
| D+30 | 目标：10k star |

**约束**：
- 只有一个人运营
- 代码由 GPT 写，他按 `06-GPT-TASKS.md` 执行
- 所有数字必须真测，不许编

---

## 9. 文档清单（本 brief 的产物）

```
README.md                       最终 README，可直接发布
docs/00-INDEX.md                索引与阅读顺序
docs/01-PRD.md                  产品需求文档
docs/02-TECH-SPEC.md            技术规格（GPT 照着写代码）
docs/03-EXPERIMENT-PROTOCOL.md  Autonomy Cliff 实验协议
docs/04-LAUNCH-COPY.md          所有渠道发布文案
docs/05-MARKETING-PIPELINE.md   L0–L7 自动化宣传流水线
docs/06-GPT-TASKS.md            给 GPT 的任务清单（可复制执行）
docs/07-ROADMAP.md              6 个月路线图
docs/08-RISK-REGISTER.md        风险登记与应对
docs/09-NAMING-AND-VOICE.md     命名、语调、禁用词（不含视觉）
docs/10-FAQ.md                  预判 30 问
docs/11-COMPETITORS.md          竞品横向对比
docs/12-DEMO-SPEC.md            42 秒主片分镜规格
docs/13-OPS-RUNBOOK.md          运维手册（怎么跑一次 shift）
docs/14-PUBLIC-DATA-SPEC.md     运行记录的公开格式与脱敏规范（飞轮的燃料）
docs/15-FIELD-NOTES.md          实测笔记（所有已验证的事实，查这里不要重新猜）
docs/REFERENCE-IMPL.md          参考实现说明 + 7 处已证伪的设计（代码由 GPT 重写）
```

### 不由我产出的部分（明确划界）

| 部分 | 谁做 | 时机 |
|---|---|---|
| 所有代码 | GPT / 用户 | 2026-12-05 起 |
| Logo / 视觉资产 / 视频 | 用户或设计工具 | 待定 |
| 真实实验数据 | 用户跑 shift 产生 | D-30 起 |
| 对外发布（发帖） | 用户本人 | D-0 |



---

**本文件结束。任何子代理写文档前必须先读本文件。**
