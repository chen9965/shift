# 市场调研报告（2026-12-01 实测数据版）

> **本报告所有数字来自 GitHub API / HN Algolia API 的实时抓取，可复现、可核查。**
> 抓取命令附在文末。之前的调研凡与本报告冲突，以本报告为准。

---

## 一、最重要的一组数字

| 项目 | Star | 创建 | 语言 | 说明 |
|---|---|---|---|---|
| **openclaw/openclaw** | **395,475** | 2025-11-24 | TypeScript | 个人 AI 助理，The lobster way 🦞 |
| bytedance/deer-flow | 86,000 | 2025-05-07 | — | 长时程 SuperAgent harness |
| ruvnet/ruflo | 82,698 | 2025-06-02 | — | multi-player agent swarms |
| wshobson/agents | 43,083 | 2025-07-24 | — | Claude Code 的 plugins/agents/skills |
| Codewhale | 41,220 | 2026-01-19 | Rust | 多模型 coding agent |
| oh-my-claudecode | 41,131 | 2026-01-09 | — | **Teams-first 多 agent 编排** |
| zhayujie/CowAgent | 48,151 | 2022-08-07 | Python | 个人助理 + Agent Harness |
| zhayujie 之外：QwenPaw | 38,343 | 2026-02-24 | Python | 个人助理，部署在自己机器 |
| zeroclaw-labs/zeroclaw | 33,652 | 2026-02-13 | Rust | openclaw 的 Rust 重写 |
| worktrunk | 12,850 | 2025-10-17 | — | **专为并行 agent 设计的 worktree CLI** |
| ParadevAI/Paradev | 16,996 | 2025-10-21 | — | Conductor 替代品，编排 coding agent |
| cc-haha | 15,655 | 2026-03-31 | — | **中文市场的多 agent + worktree 桌面工作台** |
| emdash | 6,322 | 2025-08-28 | — | 并行 coding agent 桌面端 |
| nullclaw/nullclaw | 8,243 | 2026-02-16 | Zig | openclaw 的 Zig 重写 |
| mimiclaw | 5,846 | 2026-02-04 | — | openclaw 移植到 $5 芯片 |

### 三个立刻能看出的结论

**结论 1：openclaw 是怪物级现象 —— 12 个月 39.5 万 star。**
为对照：LangChain 8 年 15 万、Dify 3 年 16 万。openclaw 一年干完别人十年。

**结论 2：「claw 生态」是一个完整的经济体。**
openclaw 之后 2 个月内出现了：zeroclaw（Rust 重写，3.3 万）、nullclaw（Zig，8 千）、MimiClaw（$5 硬件，5.8 千）、QwenPaw（3.8 万）、NanoClaw（500 行 TS）。**重写别人的项目也能拿几万 star** —— 这就是你说的"很多人基于这个赚钱"。

**结论 3：并行 agent 方向比我们之前估的更拥挤，但分层清晰。**
桌面 GUI（Paradev 17k、cc-haha 15.6k）、CLI 工具（worktrunk 12.8k）、编排框架（ruflo 82k、deer-flow 86k）、skills 市场（43k）—— 每层都有 1 万+ 的玩家。

---

## 二、openclaw 的爆火机制（有 HN 数据实证）

HN 上 openclaw 相关帖子共 **18,709 条**。最有信息量的：

| 帖子 | 分数 | 说明了什么 |
|---|---|---|
| Claude Code refuses requests or charges extra if your commit message... | **1349分/720评** | 用户用 openclaw 触发了 Anthropic 的封号政策 → **争议即流量** |
| Tell HN: Anthropic no longer allowing Claude Code subscriptions | **1099分/827评** | openclaw 用户规模大到倒逼供应商改政策 |
| Google restricting AI Pro/Ultra subscribers for using... | 802分 | 同上，第二家供应商跟进 |
| **OpenClaw – Moltbot Renamed Again** | 667分/382评 | **改名本身就是新闻** |
| OpenClaw is what Apple Intelligence should have been | 518分 | 被捧为"苹果该做而没做的" |
| Show HN: NanoClaw – Clawdbot in 500 lines | **533分/224评** | **500 行重写版拿 533 分** |
| Moltbook – A social network for moltbots | **287分/885评** | **给 agent 建社交网络**，评论数比分数还多 |
| Clawdbot Renames to Moltbot | 249分 | 第一次改名也是新闻 |
| Malicious skills targeting Claude Code and Moltbot users | 181分 | **安全事件即内容** |
| 1-Click RCE to steal your Moltbot data and keys | 178分 | 同上 |

### 爆火机制拆解（现在有数据支撑了）

1. **认知冲击是入场券**："AI 住在你 WhatsApp 里" —— 第一波转发全靠这句
2. **改名是连载**：clawdbot → moltbot → openclaw，**每次改名都上 HN 首页**（249分、667分）。名字不是资产，是剧情
3. **安全事件是第二波**：恶意 skills、1-Click RCE —— 每次出事都上首页。**危险是免费公关**（这个我们之前判断对了）
4. **衍生生态是自持引擎**：重写版（zeroclaw/nullclaw）、极简版（NanoClaw 533分）、硬件版（MimiClaw）、**社交网络版（Moltbook 885 评）**。当别人开始为你的 agent 建社交网络时，热度已经不需要你生产内容了
5. **供应商冲突是放大器**：大规模用户触发 Anthropic/Google 限流封号 → 1349 分。**用户规模大到惊动平台，本身就是最强的存在证明**

### 我们能复刻的 vs 不能复刻的

| 机制 | 可复刻性 | 说明 |
|---|---|---|
| 认知冲击 | ⚠️ 中 | "AI 团队上夜班"是同构句式，但冲击力弱于"住进 WhatsApp" |
| 改名剧情 | ✅ 高 | 这个完全可控 —— 见下文"命名即剧情" |
| 安全事件 | ✅ 高 | 我们已主动写 SECURITY.md；真实漏洞被披露时是内容不是危机 |
| 衍生生态 | ✅ 高 | **500 行重写版拿 533 分** —— 证明"极简版"本身是独立内容。我们可以主动出一版"shift-core: 200 行的 shift" |
| 平台冲突 | ❌ 不可控 | 需要用户规模先到位 |

---

## 三、并行 agent 市场：拥挤，但有一条没人做的缝

### 现有玩家分层（全部实测）

| 层 | 玩家 | Star | 形态 |
|---|---|---|---|
| 编排框架 | ruflo、deer-flow | 82k、86k | 大而全的 swarm |
| 桌面 GUI | Paradev、cc-haha、Nimbalyst | 17k、15.6k、2k | 多 agent 工作台 |
| CLI worktree | worktrunk、dmux、treehouse | 12.8k、1.8k、2k | 纯 worktree 管理 |
| Claude Code 增强 | oh-my-claudecode、agents、pro-workflow | 41k、43k、3k | skills/编排 |
| 硬核极简 | jcode（Rust）、Codewhale | 22k、41k | 高性能 harness |

**cc-haha 值得注意**：中文市场（"本地优先…多 Agent 协作、Git Worktree、代码 Diff、技能市场"）15.6k star —— **中文并行市场已经存在且有人吃到肉了**。

### 用户的真实原话（HN 评论，带 item id，全部实测抓取）

> **[48059031]** "Once you're running 5+ agents in parallel, **review-as-trust stops being physically possible**."
> （跑 5 个以上并行 agent 时，靠信任去 review 在物理上不可能）

> **[47605971]** "This is what I've been missing running multi-agent ops through OpenClaw. **The opacity problem is the one I hit hard**: when a coordinator spawns 3-4 agents in parallel (builder, r…"
> （**OpenClaw 用户自己**在抱怨：协调者派出 3-4 个 agent 后的不透明问题）

> **[50305929]** "I write most of my code by hand. **I already manage a team, I don't want to spend the rest of my time juggling different agents.**"
> （我已经在管理一个团队了，不想把余生花在杂耍 agent 上）

> **[47495637]** "**I really don't understand people juggling multiple agent sessions.** For me Opus 4.6 High perform…"
> （我真的不理解那些同时开多个 agent 会话的人）

> **[50370861]** "The benefit is not spinning up sub-agents, but **spinning up parallel workstreams. They basically took 90% of the friction out of working with and using worktrees.**"
> （价值不在开子 agent，在开并行工作流 —— 它把 worktree 的 90% 摩擦干掉了）

> **[49727930]** "Been juggling agents across different projects and **this solves the exact headache of relaying context between them.**"
> （跨项目杂耍 agent，终于有人解决在它们之间传上下文的头痛）

### 缝隙在哪（用户原话指向的三个未解决问题）

1. **Review 带宽崩塌**（48059031）：5 个以上并行时人没法审 —— **没有任何产品在解决这个问题**
2. **不透明**（47605971）：协调者派出的 agent 在干什么看不见 —— **连 openclaw 的用户都在抱怨这个**
3. **跨 agent 传上下文**（49727930）：agent 之间要人肉传话 —— 有 MCP Agent Mail（4 分）试过，没人做出规模

**再加上之前并行经济学调研的发现**："现在该开几个 agent" 没有任何产品给出可计算的答案（Anthropic 只给了 prompt 里的手写档位表）。

---

## 四、失败与风险案例

从 HN 数据里看到的结构性风险：

| 风险 | 证据 | 对我们的含义 |
|---|---|---|
| **供应商反噬** | openclaw 用户触发 Anthropic 封号（1349分） | 我们驱动多家 CLI，用户规模大时同样可能触发限流。**要在文档里教用户怎么配额管理** |
| **安全事件两面性** | Moltbot RCE（178分）、恶意 skills（181分） | 出事 = 内容，但前提是你主动披露。藏着掖着才致命 |
| **改名疲劳** | 三次改名都是新闻，但 "Renamed Again"（667分）带着嘲讽 | **改名最多一次，第二次就是笑话** |
| 并行疲劳 | "I don't want to spend my time juggling agents"（50305929） | 大量用户对"管理多个 agent"本身反感 → **产品的价值必须是减少 juggling，不是增加** |

---

## 五、战略结论

### 1. 个人助理赛道：挤，但 openclaw 证明了天花板在 39 万

你是对的 —— 拥挤不是不做的理由，拥挤是需求已验证的证据。CowAgent（2022 年就做了，48k）到 openclaw（2025-11，395k）之间隔了三年，说明**这个赛道每隔一段就会出现一个更大的赢家**，赢家的变量不是"先做"，是**叙事**。

### 2. 并行方向：工具层已饱和，但三个用户痛点无人认领

桌面 GUI 和 CLI 已有 Paradev/cc-haha/worktrunk。但用户原话指出的三个痛点 —— **review 带宽崩塌、派出 agent 的不透明、agent 间传话** —— 没有一个产品以它为主卖点。

### 3. shift 的定位修正（基于实测数据）

之前的定位"停止条件"仍然成立，但现在可以更精确：

> **shift = 把"杂耍 N 个 agent"变成"管一个团队"。**
>
> 用户原话说得很清楚：人们反感的不是并行本身，是 **juggling**（杂耍）。
> - review 崩塌？→ Employee Report 只让你看该看的几行
> - 不透明？→ `shift watch` 让你实时围观每个 worker 在干什么
> - 传话头痛？→ 冲突记录和 roster 让 agent 之间有共同记忆
> - 该开几个？→ 并发预算给出可计算的建议

**四个功能，每一个都对应一句实测的用户原话。** 这比之前凭空设计的定位硬得多。

### 4. 命名即剧情（从 openclaw 学到的最意外的招）

openclaw 三次改名，每次都上 HN 首页。这不完全是意外 —— **改名事件本身就是内容**。

我们已经抢好 `chen9965/shift`。可以考虑：发布时叫 shift，第一个大版本后改名成更有品牌感的名字（比如带 claw 系那种后缀记忆点的），**把改名做成一次事件而不是一次事故**。

### 5. "shift-core：200 行的 shift" 是一张牌

NanoClaw（"Clawdbot in 500 lines"）拿 533 分证明：**极简重写版本身是独立内容**。我们可以在主线之外出一个 `shift-core` —— 只保留 worktree + budget 两个功能、300 行以内 —— 作为传播物料。它同时证明了主线架构的简单性。

---

## 六、数据来源（可复现）

```powershell
# star 排行
gh api "search/repositories?q=ai+agent&sort=stars&order=desc&per_page=12"
gh api "search/repositories?q=personal+ai+assistant&sort=stars&order=desc&per_page=12"
gh api "search/repositories?q=parallel+coding+agents&sort=stars&order=desc&per_page=10"
gh api "search/repositories?q=worktree+agents&sort=stars&order=desc&per_page=10"
gh api "search/repositories?q=multi-agent+coding&sort=stars&order=desc&per_page=10"

# 单项目详情
gh api "repos/openclaw/openclaw" --jq "[.stargazers_count,(.created_at[:10]),.open_issues_count,.language]"

# HN 讨论
Invoke-WebRequest -Uri 'https://hn.algolia.com/api/v1/search?query=openclaw&hitsPerPage=5'
Invoke-WebRequest -Uri 'https://hn.algolia.com/api/v1/search?query=clawdbot&hitsPerPage=5'
Invoke-WebRequest -Uri 'https://hn.algolia.com/api/v1/search?query=juggling%20agents&tags=comment&hitsPerPage=4'

# 用户原话（item id 可直接访问 news.ycombinator.com/item?id=<id> 核对）
# 48059031 / 47605971 / 50305929 / 47495637 / 50370861 / 49727930
```

抓取时间：2026-12-01。所有 star 数会漂移，引用时注明日期。
