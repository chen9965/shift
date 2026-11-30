# 命名与语调

> 这份文档管两件事：**叫什么**、**怎么说话**。
> 视觉资产（logo / 配色 / 视频）不在本文档范围内。

---

## 1. 名字：`shift`

### 1.1 为什么是它

**理由一：它是一个动作，不是一个概念。**
工具名能当动词用，是传播的硬门槛。`I shift'd four agents last night` 这句话成立，`I curology'd` 不成立。
判断标准：你的用户会不会在 Slack 里说"我 shift 一下"。

**理由二：它自带一个完整的隐喻系统。**
排班、工位、班次、交接、辞退、绩效、日报 —— 一整套词汇都是现成的，而且互相咬合。
这意味着产品里每一个新功能都能用同一套词命名，不需要每次重新发明语言。
（反例：叫 `agentrun` 就只能造出 run/runner/running。）

**理由三：它有一个免费的自我调侃。**
`shift` 是键盘上那个键。团队内部开场白可以是：

> We named it `shift` and then made it five letters so you never have to press it.

这句话会被人转发。一个能拿自己开玩笑的项目，比一个一本正经的项目更容易被信任。

### 1.2 名字的四个硬指标（全部满足）

| 指标 | 要求 | shift |
|---|---|---|
| 字符数 | ≤ 9 | 5 ✅ |
| 可键入 | 全小写、无连字符、无数字 | ✅ |
| 可动词化 | 能进句子 | `I shift'd it` ✅ |
| 可做 logo | 一个图形能表达 | 工牌 / 排班表 / 三行横条 ✅ |

### 1.3 备选名与淘汰原因（记下来，防止反复）

| 名字 | 优点 | 淘汰原因 |
|---|---|---|
| `flock` | 双关精妙：一群 agent + `flock(2)` 文件锁 | 太聪明。用户要在 3 秒内懂，不能靠双关 |
| `foreman` | 语义最准（工头 = 派活的人） | 撞 Ruby 的 Foreman（进程管理），搜索结果被污染 |
| `nightshift` | 画面最强（夜班） | 太长，且不能当动词 |
| `crew` | 短、有画面 | 被 CrewAI 占据 |
| `swarm` | 短、有画面 | 被 OpenAI Swarm 占据 |
| `bench` | 工位 | 撞 benchmark，语义严重污染 |
| `desk` | 一张桌子几个人 | 太泛，搜不到 |

### 1.4 命名的唯一硬规则

**名字里不许出现：** `ai`、`gpt`、`llm`、`agent`、`bot`、`-js`、`-py`、`-hq`、`get` 前缀。

原因：这些后缀是"第一个项目"的信号。`getshift.ai` 和 `shift` 是两个不同的可信度等级。

---

## 2. 语调

### 2.1 一句话定义

**像工头，不像推销员。**

工头说话的特征：短、具体、给数字、承认限制、不解释为什么自己厉害。

### 2.2 五条 do

**Do 1：用数字代替形容词。**
- ✅ `It fired one of four workers at 3am.`
- ❌ `It intelligently manages worker quality.`

**Do 2：先承认，再补充。**
- ✅ `Yes, this is git worktree with an opinion. The opinion is the product.`
- ❌ `Unlike simple worktree scripts, shift provides...`

**Do 3：把限制写成功能。**
- ✅ `If your task can't be split, shift tells you so and runs it with one worker. That refusal is the feature.`
- ❌ `Supports flexible worker configurations.`

**Do 4：用第二人称，不用第三人称。**
- ✅ `You wake up to four branches.`
- ❌ `Users are presented with branch outputs.`

**Do 5：允许短句。允许断句。允许一句话一段。**
- ✅ `Four workers. One night. Six dollars.`
- ❌ `shift is designed to optimize multi-agent workflows across a single overnight session.`

### 2.3 五条 don't

**Don't 1：不解释架构，除非被问。**
README 前 40 行里出现"architecture"这个词，就是失败。

**Don't 2：不说"我们相信"。**
`We believe that agents should...` —— 没人关心你相信什么，给证据。

**Don't 3：不用行业黑话。**
`orchestration layer`、`agentic workflow`、`autonomous pipeline` —— 这些词在 2026 年已经等于"我不知道我在说什么"。

**Don't 4：不承诺未来。**
`Coming soon: 团队协作` 会让用户等到那天，而不是今天 star。

**Don't 5：不在产品文案里打竞品。**
挑衅只在发布帖和博客里做，产品界面和 README 里必须中立。**用户是来用工具的，不是来看你吵架的。**

### 2.4 禁用词表

**英文（15 个）**

```
blazingly fast        seamless              next-generation
revolutionary         powerful              cutting-edge
effortless            robust                enterprise-grade
game-changer          unlock                supercharge
delight               magical               state-of-the-art
```

**中文（15 个）**

```
颠覆    王炸    封神    炸裂    史诗级
彻底变天    吊打    碾压    神器    天花板
一键    丝滑    极致    赋能    闭环
```

**例外**：`闭环` 和 `赋能` 在内部文档里可以用（因为准确），但**任何对外文字里出现一次，整篇重写**。

### 2.5 中英文语气差异

| 维度 | 英文 | 中文 |
|---|---|---|
| 人称 | `we`（团队） | `我`（个人） |
| 句长 | 短，可以断成单句段落 | 可以稍长，但不超过 3 个逗号 |
| 幽默 | 冷、自嘲、克制 | 可以有情绪，但不许夸张 |
| 数字 | 必须给 | 必须给，而且要更具体（"6 块 1" 比 "$6.17" 更有画面） |
| 称呼读者 | `you` | `你`（不用"您"，"您"会拉开距离） |
| 失败叙述 | 直接说 `it broke` | 说 `它挂了`，不说"遇到了一些挑战" |

**中文特有的一条**：中文技术社区对"我自己踩的坑"的容忍度远高于英文社区。所以中文文案里**可以写更多失败细节**，这是优势不是劣势。

---

## 3. 术语表（所有文档统一用词，不许自创同义词）

| 中文 | 英文 | 定义 | 不要叫 |
|---|---|---|---|
| 班次 | **shift** | 一次通宵运行 | run / job / batch / session |
| 工人 | **worker** | 一个 agent 实例 | agent / bot / task / node |
| 工位 | **worktree** | worker 的 git worktree | workspace / sandbox / slot |
| 派活 | **hire** | 分配任务并启动 | dispatch / assign / spawn |
| 越界 | **stray** | 修改了白名单外的文件 | violation / error / escape |
| 辞退 | **fire** | 越界导致 branch 被丢弃 | kill / terminate / abort |
| 合并 | **merge** | 把 worker 的 branch 合进 base | apply / accept / land |
| 报告 | **report** | 员工绩效报告 | dashboard / summary / log |
| 自主性悬崖 | **autonomy cliff** | 产出转负的那个小时 | cliff / degradation / decay |
| 冻结 | **freeze** | 预算到点后停止 | halt / pause / stop |
| 白名单 | **allowlist** | worker 可改的文件集 | whitelist / scope / permissions |

**注意**：`whitelist` 不要用，用 `allowlist`。这不是政治正确问题，是 GitHub 和多数代码库已经统一了。

---

## 4. 社媒与仓库命名

### 4.1 需要占的坑（优先级从高到低）

| 平台 | 建议 | 备注 |
|---|---|---|
| GitHub org | `shift-run` | 已实测可用 |
| GitHub repo | `shift-run/shift` | 组织名和仓库名重复是标准做法（如 `astral-sh/uv`） |
| npm | `shift` | 若被占，用 `@shift-run/cli` |
| 域名 | `shift.dev` | 若被占，退 `shift.run` / `getshift.dev` |
| X / Twitter | `@shift_dev` | 若被占，退 `@shiftrun` |
| Discord | 自建 | 名字 `shift` |

**占坑前先查**，不要在设计完 logo 之后才发现域名没了。

### 4.2 GitHub repo 元数据（可直接复制）

**Description（≤160 字符）**

```
Hire agents, not sessions. Run N coding agents in isolated git worktrees overnight, then merge what survived.
```

**Topics（15 个，按搜索价值排序）**

```
ai-agents, coding-agent, claude-code, codex-cli, aider, git-worktree,
multi-agent, parallel-agents, agent-orchestration, cli, typescript,
developer-tools, autonomous-agents, overnight, orchestration
```

**注意**：不要放 `llm`、`gpt`、`openai` 这些泛词 —— 它们会让你的仓库淹没在十万个同类里。

### 4.3 一句话的三种长度

| 场合 | 文案 |
|---|---|
| 一句话（README 第一行） | **Hire agents, not sessions.** |
| 两句话（repo description） | Hire agents, not sessions. Run N coding agents in isolated git worktrees overnight, then merge what survived. |
| 一段话（About 页 / 演讲稿） | shift treats coding agents like a crew instead of a chat window. Each one gets its own git worktree, its own file allowlist, and its own branch. You give them a shift, close your laptop, and in the morning you look at a report that tells you which ones earned their keep — and which ones got fired for touching files they didn't own. |

---

## 5. 文案自检清单（每次写完对外文字，逐条打勾）

- [ ] 有没有至少 1 个具体数字？
- [ ] 有没有一句能被人原样复述的话？
- [ ] 有没有承认一个限制？
- [ ] 有没有出现禁用词表里的词？
- [ ] 把公司名换成竞品名，这段话还成立吗？（如果成立，说明太泛）

**五条全过才算能用。**

---

*本文件属于对外文字的基础规范。任何与 `docs/_CORE-BRIEF.md` 冲突之处，以 CORE BRIEF 为准。*
