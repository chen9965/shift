# shift — 竞品横向对比

> **查询日期：2026-12-01（全部数据以此日为准）**
> **方法**：只用官方定价页、官方文档、官方仓库 LICENSE/README、HN Algolia 检索。每个数字都带 URL（见第 7 节）。
> **标注约定**：`[未能核实]` = 本次抓取没有拿到可引用的一手数字，一律不填猜测值；`n/a` = 该维度对这家产品不成立（不是"没有"，是"问法不适用"）。
> **价格口径**：凡写"不含税"，是官方页面自己声明的；凡没写，是官方页面未声明——按不含税记，且全部为**月付现价**，年付折扣单独注明。

---

## 0. 先说三句难听的

这份文档会被竞品用户读。所以我先把我自己会挨打的地方写出来。

**(1) brief 第 5 节有两处已经不成立，必须改。**

CORE-BRIEF 3.5 写"**竞品都没用 worktree 做并行隔离**"。2026-12-01 的事实是：

- Anthropic 官方文档已有独立页面 `Run parallel sessions with worktrees`，`claude --worktree <name>` 是一等公民参数，默认落在 `.claude/worktrees/<name>/`，分支名 `worktree-<name>`，并且**会强制拦截"命令跑出 worktree 之外"**（`How Claude Code enforces isolation` 一节明确写"blocks the tool calls the checks below define… You can't turn this check off"）。subagent 支持 `isolation: worktree` 前置字段。
- Anthropic 已有 `claude agents`（agent view）用来"dispatch and monitor sessions running in the background"，且**从 agent view 派发的会话会先自动进入自己的 worktree 再改文件**。
- Anthropic 已有 `/batch`：把一个大改动拆成 **5–30 个 worktree 隔离的 subagent**。

也就是说：**"worktree 物理隔离"不再是一个可以单独拿出去说的差异点**，至少在 Claude Code 用户群里不是。shift 还能说的是"跨 harness 的 worktree 隔离 + 白名单 + 预算"，不是"worktree"本身。

**(2) 第二个不成立：本地并行这个生态不是空白，是过度拥挤。**

截至本次检索，HN 上能数出的"本地多 agent 调度"项目至少有：Paradev（原 Superset，YC P26，Launch HN 108 分 / 135 评论）、Claude Squad、Conductor、T3 Code、Orca、jmux、Thurbox、Batty、Relaymux、Paseo、Crystal、Argus、Kanban CLI。其中 **Paradev 是 MIT 开源、每个任务一个 worktree + 分支 + 终端、支持 Claude Code / Codex / OpenCode / Gemini / Cursor Agent、还带本地+云端+手机**。这不是"空白"，这是 shift 要正面撞的一堵墙。

**(3) 第三个趋势：这个赛道正在往云走，而且有人已经死了。**

- Vibe Kanban（HN 195 分 / 132 评论，曾是最知名的 agent 看板）母公司 bloop **2026-04-10 关停**，公告原话："we couldn't find a business model that we could get excited about"，项目转社区维护、远程服务 30 天后移除。
- Roo Code 团队把主站 `roocode.com` 换成了 **Roomote**（云端 coding agent，"unlimited parallel tasks"，"On infrastructure you control"）。本地 IDE 插件那条线是否还活跃 `[未能核实]`。

**这两条对 shift 的直接含义**：本地并行工具的付费意愿被验证过一次是"不够"。shift 的 CLI 免费 + MIT 路线短期不冲突，但"靠这个赚钱"这件事在同类项目上失败过一次。

---

## 1. 竞争格局地图

横轴 = 代码在哪（你的机器 → 别人的云）；纵轴 = 单会话（你盯着一个）→ 多会话并行（N 个同时干）。

```
                     多会话并行（N 个 worker 同时干，人不盯着）
                                  ▲
                                  │
                                  │        ● Cursor Cloud Agents
                                  │        ● Devin
                                  │        ● GitHub Copilot coding agent
                                  │        ● Claude Code 云会话 / Projects
                                  │        ● Codex Cloud
                                  │        ● Jules
                                  │        ● Roomote（Roo 团队的云端线）
                                  │
 ─────────────────────────────────┼─────────────────────────────────►
  本地（代码不出机器）              │                        云（代码离开你的机器）
                                  │
  ┌── 挤，但闸门空 ───────────┐    │
  │ ● shift ★                │    │
  │ ● Paradev (Free/Pro)     │    │
  │ ● Claude Squad           │    │
  │ ● Claude Code --worktree │    │
  │   + claude agents        │    │
  │ ● Conductor / T3 Code    │    │
  │ ● jmux / Thurbox / Batty │    │
  │ ● Vibe Kanban(停更/社区)  │    │
  └──────────────────────────┘    │
                                  │
  ● Aider / Cline / Roo /         │
    Goose / SWE-agent             │
  ● OpenHands（自托管单会话）       │
                                  ▼
                     单会话（1 个 agent，你盯着它改）

  ★ = shift 宣称要占的位置：本地 + 多会话 + 白名单 + 硬预算 + 跨 harness
  ┌ 空白带（真实存在但很窄）───────────────────────────────────────┐
  │ 本地多会话这一格里，目前没有任何产品同时具备：                  │
  │   ① 每 worker 文件白名单，越界 = 丢弃分支（不是警告、不是弹窗）  │
  │   ② 美元硬上限，到点冻结（不是"额度用完降速"）                  │
  │   ③ 跨 harness 且中立（不卖模型，所以不偏向任何模型）           │
  │ Paradev 有 ①的一部分（worktree 隔离文件，但没有白名单和丢弃）；  │
  │ OpenHands Teams 有 ②（"Budgeting controls"，$500/mo 起）。      │
  │ 没人同时有 ①②③。这就是 shift 全部的地盘。                      │
  └────────────────────────────────────────────────────────────────┘
```

**另一张图：闸门在哪**

```
                 有越界/白名单闸门
                        ▲
                        │
        shift ★         │
                        │
   ─────────────────────┼─────────────────────►
   无预算闸门            │            有预算闸门
                        │   OpenHands Teams($500/mo)
   Aider/Cline/Roo      │   Cursor(spend limit)
   Goose/Paradev        │   Devin(3 档 cost controls)
   Claude Squad         │   Copilot(AI credits + 管理员限额)
   Claude Code --wt     │   Claude Code(额度池，非美元)
                        ▼
                 无越界/白名单闸门
```

读法：**右上角是空的**。这不是营销话术，是我把 14 个产品逐个查完的结果——没有任何一家同时做"文件级越界拦截"和"美元级熔断"。原因是结构性的：卖订阅的公司不愿意做美元上限（会压缩收入），做 IDE 的公司不愿意丢弃分支（会制造差评）。

---

## 2. 主对比表

可直接进 README。列说明：**越界拦截** = 是否按文件白名单判定并处置；**预算控制** = 是否有金额维度的上限；**跨 harness** = 能否调度非自家的 agent。

| 产品 | 代码位置 | 用谁的 key | 隔离方式 | 并发模型 | 越界拦截 | 预算控制 | 跨 harness | 开源 | 起步价 |
|---|---|---|---|---|---|---|---|---|---|
| **shift** | 你的机器 | 你自己的订阅/API key | 每 worker 一个 `git worktree` + 分支 | 你指定 N 个 prompt，N 个 worker 并行，TUI 看板 | **有**：文件白名单，越界丢弃分支（"辞退"） | **有**：`--budget` 美元硬上限，到点冻结 | **有**：claude / codex / aider / gemini | **MIT** | $0（软件免费） |
| Cursor Cloud Agents | 他们的云 VM | 他们的订阅 | 隔离 VM（Cursor 管 provisioning/snapshot） | 官方原文"You can run as many agents as you want in parallel"，无公布硬上限 | 无文件白名单；有出网域名限制 | 有 spend limit（建 agent 时要求设置） | 仅自家 agent（可挂 MCP） | 否 | Premium **$30/月**（不含税） |
| Devin | 他们的云 | 他们的 | 云 VM | 官方表：Up to 10 / Up to 10 / Unlimited / Unlimited；Free 模式 2 会话/人 | 无 | 有：Teams 3 档 cost controls；超额按 API 价 | 否 | 否 | Pro **$20/月**；Teams **$80/月**（税 [未能核实]） |
| OpenAI Codex Cloud | 他们的云 | ChatGPT 订阅 | 每 task 独立 workspace + 云环境 | 官方："Each task has its own workspace"；并发数未公布 | 无文件级；有网络目的地白名单（network secrets） | 走 ChatGPT 额度 | 否 | 否 | ChatGPT 订阅，**数字 [未能核实]** |
| Google Jules | 他们的云 VM | Google 订阅 | 云 VM（clone 到 Cloud VM） | Free 3 / Pro 15 / Ultra 60 并发任务 | 无（靠 PR 人工审） | 按任务数配额（15/100/300 每日），非美元 | 否 | 否 | Free **$0**（15 任务/日）；付费走 Google AI Pro/Ultra，**订阅价 [未能核实]** |
| GitHub Copilot coding agent | 他们的云沙箱 / GitHub Actions runner / 自建 remote | 他们的（AI credits） | cloud sandbox 或 Actions runner；Actions 会话**上限 59 分钟** | 一次一个分支、一个任务一个 PR；无公布会话并发上限 | 无文件白名单；有 repo/org firewall allowlist | 有：AI credits，1 credit = **$0.01**；管理员可设限额 | **反向**：Copilot 可调用第三方 agent（Claude Code / Codex） | 否 | Pro **$10/人/月**（含 $15 credits） |
| Claude Code 云会话 | 他们的云 VM（Anthropic 管理） | 你的 Claude 订阅 | 隔离 Anthropic VM；网络默认受限可关闭 | 官方："Running multiple tasks in parallel consumes more rate limits proportionately"；无公布硬上限 | 无文件白名单；VM 级隔离 | 额度池（非美元）；云 VM **不单独收费** | 否（云会话仅自家） | 否 | Pro **$17/月**（年付，$200 预付）或 **$20** 月付 |
| **Claude Code 本地并行**（`--worktree` + `claude agents` + `/batch`） | 你的机器 | 你的 Claude 订阅/API key | **git worktree**，且强制拦截跑出 worktree 的命令 | agent view 派发后台会话；`/batch` 拆 5–30 个 worktree subagent；agent teams（实验，默认关） | **有目录级**（不能跑出 worktree），**无文件白名单** | 无美元上限（额度池） | 否（自家会话） | 否 | 同上（订阅内含） |
| **Paradev**（原 Superset） | 本地 / 云 / 远程机 | 你自己的（Claude Code、Codex 等） | **每任务一个 worktree + 分支 + 终端**；云 workspace 用独立 clone | 任意并行（"run many coding agents in parallel"） | 无白名单（worktree 隔离文件，但越界不丢弃） | 未见美元熔断 `[未能核实]` | **有**：Claude Code / Codex / OpenCode / Gemini / Cursor Agent + 任意 CLI | **MIT** | Free **$0**；Pro **$20/月**（年付 $16，$192/年）；Team **$60/月**（$54 年付，含 150 云小时/seat） |
| Claude Squad | 你的机器 | 你自己的 | 每任务独立 git workspace + tmux | 多实例并行，一个终端管 | 无 | 无 | **有**：Claude Code / Codex / Gemini / Aider | **AGPL-3.0** | $0（软件免费） |
| Conductor | 你的机器 | 你自己的 | 每任务 worktree（据 Paradev 迁移文档与 HN） | 多 workspace 并行 | 无 | 无 | 仅 Claude Code 系 | 否 | **价格 [未能核实]**（站点 403） |
| OpenHands（Agent Canvas / 自托管） | 本地 / Docker / VM / 你的云 | **你自己的 LLM key** | 后端可为本地、Docker、VM、公司内网 | 多会话 + automations（自托管控制台） | 无文件白名单 | **有**（Teams 档 "Budgeting controls"） | **有**：OpenHands / Claude Code / Codex / Gemini / Pi / OpenCode（ACP） | **MIT** | 自托管 **$0**；Teams **$500/月**（含 10 用户，+$50/seat） |
| Aider | 你的机器 | 你自己的 | 无（单进程，直接改工作区） | 单会话 | 无 | 无（有 `--yes` 自动确认，非预算） | 单 harness | **Apache-2.0** | $0 |
| Cline | 你的机器（VS Code） | 你自己的 | 无（shadow git 做 checkpoint） | 单会话（一个编辑器窗口） | 无 | 无 | 单 harness | **Apache-2.0** | $0 |
| Roo Code | 你的机器（VS Code） | 你自己的 | 无（Boomerang 是上下文隔离，不是文件隔离） | Orchestrator 串行派子任务（默认每个子任务要你批准） | 无 | 无 | 单 harness | **Apache-2.0** | $0 |
| Goose | 你的机器（桌面/CLI） | 你自己的（85+ provider，含本地模型） | 无 | 单会话（可被 ACP 当后端） | 无 | 无 | 单 harness | **Apache-2.0** | $0 |
| SWE-agent | 你的机器 / 容器 | 你自己的 | Docker 容器（跑 benchmark 用） | 单会话（batch 模式是顺序跑） | 无 | 无 | 单 harness | **MIT** | $0 |
| 手开 5 个终端 | 你的机器 | 你自己的 | 无 | 5 个并行，互相覆盖文件 | 无 | 无 | 任意（你自己切） | n/a | $0 |

---

## 3. 逐产品分析

每节四段：**解决什么 / 不解决什么 / 4 个并行跑一晚的真实成本 / 什么时候该选它而不是 shift**。最后一节是这份文档的信用所在，我会尽量往"该选它"的方向写。

成本统一口径（后文反复用，先立在这里，可核对、可替换）：

> **成本假设盒**
> - 一夜 = 8 小时；4 个 worker；三档有效工时：轻 2.5h/worker、中 5h/worker、重 8h/worker
> - 单 worker 每小时：输入 400K tokens（80% 命中 prompt cache 读，20% 新输入）+ 输出 30K tokens
> - 单价取 claude.com/pricing（2026-12-01）：**Opus 5.5** 输入 $4 / 输出 $20 / cache read $0.20 每 MTok；**Sonnet 5.5** 输入 $2 / 输出 $10 / cache read $0.10 每 MTok
> - 由此得单 worker-小时：**Opus 5.5 ≈ $0.98**，**Sonnet 5.5 ≈ $0.49**
> - 4 并行一夜：轻（10 worker-h）**$9.8 / $4.9**；中（20 worker-h）**$19.7 / $9.8**；重（32 worker-h）**$31.5 / $15.7**
>
> 这是**估算**，不是厂商报价。换模型、换任务规模，套同一个公式即可复算。

---

### 3.1 Cursor Cloud Agents

**解决什么**：把"agent 跑在云端 VM 里、你不开电脑它也在跑"做成了默认体验。多仓 workspace（前端+后端+共享库一起改）、Slack/Teams/Jira/Linear 多人 steer 同一个 agent、产出带 artifact 的 PR、可以远程桌面进去操作被改过的软件。Cursor 自己管 VM 供给、隔离、快照、启动、artifact、容量。

**不解决什么**：① 你的代码要进他们的云（私有仓也要连 GitHub/GitLab/Bitbucket/Azure DevOps）；② 不能换 harness，只能用 Cursor 的 agent；③ 没有文件级白名单——它能限制**出网域名**，但不会因为 agent 改了 `src/billing/` 就丢掉这个分支；④ 不能设"这个 worker 最多花 $12"。

**真实成本**：cloud agents 从 **Premium $30/月** 起（不含税，月付）。4 并行一晚：不额外收 VM 费（文档没写 VM 计费），但会消耗"included requests"，超出后按第三方模型 **API list price** 计费；超额单价 `[未能核实]`。用上面假设盒换成"4 并行中档"，纯 token 成本 **$9.8–$19.7**，实际账单取决于请求额度是否够。

**什么时候该选它而不是 shift**：
- 你的机器要合盖带走，或者你人在外面用 iPad 想看进度 → 只有云端产品能给你这个。
- 任务跨多个仓库（前端+后端+infra 一次改完）→ shift 的 worktree 模型在单仓里最顺，多仓要么开多份 shift 要么手工对齐，Cursor 的多仓 workspace 更省事。
- 你要"同事能一起 steer 同一个 agent" → shift 没有多人协作，这是硬缺口。
- 你团队已经在用 Cursor，走采购比装一个 CLI 快。

---

### 3.2 Devin

**解决什么**：最像"外包一个工程师"的产品形态：给它任务，它自己在云 VM 里规划、执行、开 PR。2026 年的定价页已经把它做成订阅制（Pro $20 / Max $200 / Teams $80），并且明确"超额按 API 价购买 usage"，同时提供 3 档 cost controls。

**不解决什么**：① 代码在他们的云；② 只用自家 agent；③ 并发随档位（Free 模式 2 会话/人，付费档最高到 unlimited，但 unlimited 是指**不限制会话数**，不是不限制花费）；④ 没有文件级越界处置。

**真实成本**：Pro **$20/月**、Max **$200/月**、Teams **$80/月**（"Shared on-demand credits for up to 100 members"）。税 `[未能核实]`。额度按日/周刷新，用超了买 extra usage 按 API 价。4 并行一晚：**不额外收费，但按比例吃额度**；一晚 4 个 worker 大约相当于单人 4 倍消耗，中档规模下很可能触发 extra usage——具体换算比例官方未公布 `[未能核实]`。

**什么时候该选它而不是 shift**：
- 你要的是"派活给一个不认识的远程工程师"这种交付形态，而不是"我自己有 4 个工位"。
- 你团队没人愿意读 diff，只想看 PR 结果 → Devin 的定位就是尽量把中间过程藏起来；shift 的整个卖点是"给你看 4 个工位的越界记录"，方向相反。
- 你需要采购、发票、SSO、审计 → shift 一样都没有。

---

### 3.3 OpenAI Codex Cloud

**解决什么**：把 Codex 的 task 搬到云上，每个 task 一个独立 workspace，你的电脑睡了它还在跑；可以"start with or without a repository"；环境可发布复用；network secrets 用来限制环境能访问哪些 HTTPS 服务；可以从 CLI 起云任务。

**不解决什么**：① 代码在云；② 只用 Codex；③ 并发数官方文档未给数字；④ 没有文件白名单（只有网络目的地白名单）；⑤ 没有美元熔断。

**真实成本**：走 ChatGPT 订阅额度，**订阅价本次未抓到（chatgpt.com/pricing 为 JS 渲染，抓取结果为导航骨架）→ `[未能核实]`**。4 并行一晚：按额度消耗，无独立计价。按假设盒换成 token 口径，中档 **$9.8–$19.7** 可作为数量级参考。

**什么时候该选它而不是 shift**：
- 你的主力模型是 GPT 系，且已经在付 ChatGPT 订阅——直接用，边际成本为零。
- 你需要"任务从一个可复用的已发布环境启动"（依赖预装、service 凭证预置）→ shift 用的是你本地环境，本地脏了就是脏了。
- 你要在手机上看进度。

---

### 3.4 Google Jules

**解决什么**：最便宜的"异步 agent"入口。选 repo+分支、写 prompt、它在 Cloud VM 里 clone 下来、出计划、改文件、给 diff、开 PR；可以用 issue 上的 `jules` 标签直接派活。并发是**明码标价的**：Free 3 / Pro 15 / Ultra 60，每日任务 15/100/300。

**不解决什么**：① 只有 Gemini；② 代码进 Google Cloud VM；③ 计费单位是"任务数"不是"钱"，所以你没有"这个任务最多花 $2"的旋钮；④ 没有越界拦截；⑤ 付费档目前只对 `@gmail.com` 个人账号开放（官方原话："currently available only for individual Google Accounts (ending in @gmail.com)"）——这一条对企业用户是硬门槛。

**真实成本**：Free **$0**（15 任务/日、3 并发）。付费通过 Google AI Pro / Ultra 订阅，**订阅价本次未取得数字 → `[未能核实]`**。4 并行一晚 = 4 个任务，Free 档一天 15 个任务，**跑 3 轮都够**。这是全场"4 并行一晚"最便宜的方案（如果任务粒度合适）。

**什么时候该选它而不是 shift**：
- 你的任务能被"一个任务 = 一次 PR"整齐切分，且不需要人守着 → Jules 的任务额度模型比 shift 的 worker 模型更贴合。
- 你要 60 路并发但不想管机器 → shift 跑 60 个 worktree 会先把你的笔记本打死。
- 你只用 Gemini / 预算极紧。

---

### 3.5 GitHub Copilot coding agent

**解决什么**：把 agent 塞进 GitHub 本身。三种执行环境（cloud sandbox / GitHub Actions runner / 自建 remote），可以在 issue 里 `@copilot` 派活，产出一个分支一个 PR；Agent Merge 会盯着失败的 workflow 和 merge conflict 自己修；Agentic Workflows 让你用 Markdown 定义任务、跑成 GitHub Actions。**而且是反向跨 harness 的**：Copilot 可以调用第三方 agent（Claude Code、Codex）。

**不解决什么**：① 代码在 GitHub 的 runner/沙箱里；② Actions 型会话**硬上限 59 分钟**（官方："This limit cannot be extended or bypassed"）；③ 一次只能一个分支、一个任务一个 PR——**没有"N 个 agent 并行改同一批文件再挑一个"的模型**；④ 没有文件白名单；⑤ 计费是 credits，不是美元上限（但管理员可以设限额，等价于组织级预算闸门）。

**真实成本**：Free $0 / Pro **$10/人/月**（含 $15 credits：base $10 + flex $5）/ Pro+ **$39**（含 $70）/ Max **$100**（含 $200）。**1 AI credit = $0.01 USD**（官方明示）。Business / Enterprise 单价 `[未能核实]`（文档用 liquid 变量渲染，抓不到数字）。4 并行一晚：按 credit 扣，单个 agent 会话消耗多少 credit 官方未公布 `[未能核实]`；可以确定的是 Pro 档 $15/月的额度撑不住长期 4 并行。

**什么时候该选它而不是 shift**：
- 你的闸门已经在 GitHub 上（branch protection + required checks + CODEOWNERS）→ 你不需要 shift 的 merge 闸门，GitHub 就是闸门。
- 你要"agent 修 CI 失败/解冲突"这种常驻行为 → Agent Merge 是原生的，shift 不做常驻。
- 你要组织级的花费管控 + SSO + 审计 → 只有平台方能给你。

---

### 3.6 Anthropic Claude Code 云会话（claude.ai/code）

**解决什么**：把 Claude Code 搬到 Anthropic 管理的 VM。合盖不停、任意设备 steer、可以从终端 `claude --cloud` 发过去、`--teleport` 拉回本地、`/autofix-pr` 让它在 PR 上自动修 CI 和 review 意见。**云 VM 不单独收费**（官方原话："there's no separate charge for the cloud VM"）。

**不解决什么**：① 代码要在 GitHub 上（或打包上传 <100MB 的 bundle，且 bundle 推不回非 GitHub remote）；② 只用 Claude；③ 没有文件白名单；④ 会话闲置会被回收（"Cloud sessions stop after a period of inactivity and the session's VM is reclaimed"），被回收时 shell 命令和部分 subagent 不恢复——这一点和 shift 的痛点同源，值得记下来。

**真实成本**：包含在 Claude 订阅里：Pro **$17/月**（年付，$200 预付）或 **$20** 月付；Max **$100/月**；Ultra **$200/月**（无 5 小时限制，10x Pro 周额度）；Team Standard **$20/seat/月**（年付）/ $25 月付；Team Premium **$100/seat/月**（年付）/ $125 月付；Enterprise **$20/seat/月**（年付，20 seat 起）+ API 用量。不含税（页面未声明含税）。4 并行一晚：**不额外收钱，但按比例烧同一个额度池**——官方原话就在文档里，这是订阅制并行的真相。

**什么时候该选它而不是 shift**：
- 你只用 Claude，且已经在付 Max/Ultra → 你已经有 worktree 并行 + agent view + `/batch`，shift 的隔离层对你没有增量。
- 你要合盖继续跑。
- 你要"从手机上看它卡在哪"，shift 没有远程。

---

### 3.7 Anthropic Claude Code 本地并行（`--worktree` + `claude agents` + `/batch` + agent teams）

**解决什么**：这是 shift 最直接的对手，而且是免费的（订阅内含）。`claude --worktree feature-auth` 起一个隔离会话；`claude agents` 一屏看所有后台会话、哪个在等你；`/batch` 把大改动拆 5–30 个 worktree subagent；agent teams（实验、默认关）给 lead + teammates 共享任务列表 + 互相发消息；cross-session messaging 让会话之间传结论。**而且它会拦"命令跑出 worktree"**，官方明说这个检查关不掉。

**不解决什么**：① 只服务 Claude；② 没有文件级白名单（它保证"不出 worktree"，不保证"不碰 `src/billing/`"）；③ 没有美元上限（只有额度池）；④ agent teams 明确"**不**在 worktree 里隔离 teammate"，官方建议你"partition the work so each teammate owns a different set of files"——**这句话正好是 shift 的白名单在做的事，Anthropic 把它留给了用户**；⑤ agent view 是 research preview，agent teams 是 experimental + 默认关闭，稳定性不承诺。

**真实成本**：$0 增量（订阅内含）；纯 token 口径按假设盒：4 并行中档 **$9.8–$19.7**，但这笔钱已经含在订阅里。

**什么时候该选它而不是 shift**：
- 你只跑 Claude → **直接用这个，别装 shift**。这是全场最诚实的建议。
- 你要"agent 自己拆任务" → `/batch` 和 agent teams 已经在做，shift 第一版明确不做任务拆解。
- 你要 Anthropic 官方支持的路径（出问题有 issue 可提）→ shift 是一个人维护的。

---

### 3.8 Paradev（原 Superset）— 最像 shift 的那个

**解决什么**：MIT 开源的桌面应用 + CLI，每个任务一个 **worktree + 分支 + 终端**，跑你自己的 Claude Code / Codex / OpenCode / Gemini / Cursor Agent（"on the plans and API keys you already have"）；带 diff viewer、行内评论、PR 合并、内置浏览器预览、手机/网页端、MCP server 让 agent 反过来驱动它；**本地、云、远程机三种跑法**，官方明说"Closing your laptop doesn't kill your agents"。

**不解决什么**（相对 shift）：① 没有文件白名单——worktree 隔离了文件，但 agent 在自己的 worktree 里改了不该改的目录，Paradev 不会因此丢掉这个分支；② 没有美元硬熔断（文档未见 `[未能核实]`）；③ 云 workspace 按 seat-hour 计费，不是"关掉就停"；④ 需要装 GUI（虽然也有 CLI）。

**真实成本**：Free **$0**（1 用户，本地 workspace，桌面+CLI）；Pro **$20/月**（年付 **$16/月**，$192/年）；Team **$60/月**（年付 $54，$648/年，含 **150 云小时/seat/月**）；Ultra **$200/月**（500 云小时/seat/月）。年付省约 20%。**本地跑 4 并行一晚：$0 边际成本 + 你自己的 token 钱**（按假设盒 $9.8–$19.7 中档）。云跑 4 并行 × 8h = **32 seat-hours**，Team 档 150h/月 → 一晚吃掉 **21%** 的月额度，约 **4.7 晚/月** 就见底——这是可以直接算出来的硬约束。

**什么时候该选它而不是 shift**：
- **大部分时候。** 说真的：如果你要的是"多个 agent 并行 + 看 diff + 合并"，Paradev 的功能面比 shift 大得多，而且免费档就够。
- 你要 GUI、手机、云端继续跑、Slack/Linear 集成。
- 你要 agent 反过来编排 agent（它有 MCP + skills + CLI）。
- 你团队里有人不写终端。

**shift 唯一还能说的**：Paradev 是"更好的工位"，shift 是"带考勤和辞退制度的工位"。这句话要么你认，要么这个项目不该做。

---

### 3.9 Claude Squad（`cs`）

**解决什么**：一个终端程序，用 tmux + 独立 git workspace 同时管多个 agent 实例（Claude Code / Codex / Gemini / Aider），支持 yolo/auto-accept、提交前 review、应用前 checkout。安装是 `brew install claude-squad`。

**不解决什么**：无白名单、无预算、无任务切分建议、无报告；tmux 依赖；**License 是 AGPL-3.0**（不是 MIT/Apache），把它嵌进闭源产品或内部服务时与 shift/Paradev 不是同一类授权；HN 热度极低（5 分 / 1 评论，2025-04-03）——意味着社区很小，出问题没人接。

**真实成本**：$0 + 你自己的 token（$4.9–$31.5）。

**什么时候该选它而不是 shift**：你已经活在 tmux 里，只要"一个窗口管 4 个 agent"，不需要 shift 的白名单/预算/报告。它是 shift 的极简替代品。

---

### 3.10 Conductor

**解决什么**：Mac 上的并行 Claude Code workspace（每个任务一个 worktree）。Paradev 的文档里专门有 "Migrate from Conductor" 和 "Migrate from Conductor Cloud" 两页——这本身就是它存在且被抢用户的证据。

**不解决什么**：① 站点对本次抓取返回 403，价格与并发策略 `[未能核实]`；② 主要面向 Claude Code 系；③ 闭源。

**真实成本**：`[未能核实]`。

**什么时候该选它而不是 shift**：你是 Mac 用户、只用 Claude Code、想要一个比终端好看的窗口，且不介意闭源。前提是你能自己核到价格。

---

### 3.11 OpenHands（Agent Canvas / 自托管）

**解决什么**：**跨 harness 这条线上最像 shift 的对手，而且比 shift 大一圈**。自托管控制台，跑 OpenHands 自己的 agent，也能跑 Claude Code / Codex / Gemini / Pi / OpenCode（ACP）；后端可以在本地、Docker、VM、公司内网之间切；有 automations（定时/webhook 触发，接 Slack/GitHub/Linear）；**用你自己的 LLM key**；**Teams 档有 Budgeting controls**。

**不解决什么**：① 没有文件白名单，越界不丢弃分支；② 它是"控制台/服务端"，不是"给一夜班次排班的 CLI"——没有"hire 4 个 worker 然后早上 merge"这个动作；③ 自托管要你运维（README 自己写 "see SELF_HOSTING.md, especially with respect to security hardening"）；④ 重。

**真实成本**：自托管（MIT）**$0** 软件费 + 你的 token（$4.9–$31.5）+ 机器；Teams **$500/月**（含 10 用户，+$50/seat/月），Enterprise 定制。这是全场最贵的"预算闸门"——为了一个 budgeting control 付 $500/月。

**什么时候该选它而不是 shift**：
- 你要"团队共用一个 agent 后端 + 定时任务 + Slack 集成" → 这是平台，shift 是工具。
- 你要预算闸门同时又要团队 RBAC/SSO → OpenHands Teams 直接给。
- 你要在 Docker/VM 里跑（隔离比 worktree 更硬）→ shift 的 worktree 不隔离进程，OpenHands 的容器会。

---

### 3.12 Aider

**解决什么**：终端里的 AI pair programming，repo map + 精确的 edit 格式，最省 token 的那一类工具。Apache-2.0。

**不解决什么**：单会话、无隔离、无并发、无预算、无白名单。它就是"一个很强的单 agent"。

**真实成本**：$0 + token（$4.9–$31.5）。

**什么时候该选它而不是 shift**：任务是一个连续的重构、需要人盯着一步步改；或者你想用最便宜的 token 路径。shift 反而不适合——shift 的价值在"4 个并行 + 早上合并"，一个任务的时候它是纯开销。

---

### 3.13 Cline

**解决什么**：VS Code 里的 agent，plan/act 分离，用 shadow git 做 checkpoint（可以回滚到任意一步），BYO key。Apache-2.0。HN 上讨论量很大（"Cline" 检索 26,165 条命中，头部帖子 198 分）。

**不解决什么**：一个编辑器窗口一个会话；checkpoint 不是隔离（是同一份工作区上的快照）；无白名单、无预算、无并行调度。

**真实成本**：$0 + token。

**什么时候该选它而不是 shift**：你在 IDE 里工作、要"随时回滚到上一步"的手感。shift 的回滚粒度是"整个分支丢掉"，比 Cline 粗。

---

### 3.14 Roo Code

**解决什么**：Cline 的分叉，加了 Modes（Code/Architect/Ask/Debug/自定义）和 **Boomerang Tasks**：Orchestrator 模式把大任务拆成子任务、每个子任务在**独立上下文**里跑、结果用摘要回传。Apache-2.0。

**不解决什么**：Boomerang 是**上下文隔离**，不是文件隔离——所有子任务在同一个工作区里改文件；默认每个子任务要你手动批准（串行）；无并发、无白名单、无预算。**另外：团队主线已转向 Roomote（云端，"unlimited parallel tasks"），`roocode.com` 现在就是 Roomote 的站**，本地插件线的维护状态 `[未能核实]`。

**真实成本**：$0 + token。

**什么时候该选它而不是 shift**：你要"一个 agent 自己拆任务、按角色分工"，且能接受串行与手动批准。这正是 shift 第一版明确不做的能力。

---

### 3.15 Goose

**解决什么**：Block 起家、现在挂在 Linux Foundation 的 Agentic AI Foundation 下的通用 agent（桌面 + CLI），85+ provider、可直接加载本地模型、MCP 原生、可以把 oi-kit 当库用（Rust，含 Python/Kotlin binding）。Apache-2.0。

**不解决什么**：单会话、无隔离、无并发调度、无预算、无白名单。它是"agent 运行时"，不是"排班器"。

**真实成本**：$0 + token（本地模型则 ≈ 电费）。

**什么时候该选它而不是 shift**：你要一个能跑本地模型、能被自己的应用嵌进去当后端的 agent。shift 显式不做 agent 框架。

---

### 3.16 SWE-agent

**解决什么**：Princeton/Stanford 的研究型 agent，SWE-bench 上的开源标杆，配置文件驱动、可 hack。README 自己说主力已转向 mini-swe-agent（100 行 Python，SWE-bench verified 65%）。MIT。

**不解决什么**：为 benchmark 而生，batch 模式是顺序跑多个实例；无并发调度、无白名单、无预算；不是给日常开发用的产品。

**真实成本**：$0 + token。

**什么时候该选它而不是 shift**：你在做研究/评测，需要可复现的 agent 实现。shift 是产品，不是研究框架。

---

### 3.17 编排层小结：有没有"专门的 multi-agent CLI"？

**有，而且非常多。** 这一节回答 brief 里那个问号，直接给清单（全部为本地、HN 可查）：

| 项目 | 形态 | 隔离 | HN 热度（points/comments，日期） |
|---|---|---|---|
| Paradev（Superset） | 桌面+CLI | worktree | Launch HN 108/135（2026-05-22）；Show HN 96/90（2025-12-23） |
| Claude Squad | TUI CLI | git workspace + tmux | 5/1（2025-04-03） |
| Vibe Kanban | Web 看板 | workspace（分支+终端+dev server） | 195/132（2025-07-11）——**2026-04-10 停运，转社区** |
| jmux | tmux 环境 | tmux 会话 | 10/10（2026-04-05） |
| Batty | tmux + 测试门禁 | tmux | 2/0（2026-02-02 前后） |
| Relaymux | tmux meta-harness | tmux | 9/0（2026-06-17） |
| Thurbox | tmux TUI + CLI | tmux | 4/0（2026-09-16） |
| Conductor | Mac App | worktree | 无高分帖（本次未检索到） |
| Crystal | worktree 管理器 | worktree | 3/0（2025-09-25） |
| Argus | VS Code 扩展 | worktree | 3/0（2026-07-26） |
| T3 Code / Orca | 编辑器/应用 | worktree（据 Paradev 迁移页） | 未检索到 |
| "Parallel coding agents with tmux and Markdown specs" | 方法论文章 | tmux | 189/131（2026-03-02） |
| "Embracing the parallel coding agent lifestyle" | 方法论文章 | — | 174/138（2025-10-06） |
| "LLM codegen go brrr – Parallelization with Git worktrees and tmux" | 方法论文章 | worktree+tmux | 156/73（2025-05-28） |

**结论**：`tmux + worktree + 多 agent` 已经是 2025–2026 的一个**成型套路**，有一篇 156 分的文章、一篇 174 分、一篇 189 分在教人这么做。shift 不能声称发明了这个模式；只能声称"把它做成有制度的工具"。

---

## 4. shift 的真实劣势

按"杀伤力"排序。每条给：**是什么 / 什么用户会因此不选**。

### 4.1 没有云端：合盖就停

笔记本合上、进程被杀、网络断了——你的夜班就结束了。竞品这边：Cursor（云 VM）、Codex Cloud、Jules、Copilot、Claude Code 云会话、Devin、Paradev Team/Ultra（云 workspace）全部能"关电脑继续跑"。
**谁因此不选**：笔记本用户（绝大多数人）；出差/通勤的人；把开发机当移动设备的人；以及所有"晚上要把电脑带回家"的人——这直接砍掉了 shift 最核心的"通宵跑"叙事的一半。

### 4.2 不卖模型，所以你必须先有一份订阅或 key

shift 不代理请求、不提供额度。你得自己有 Claude 订阅 / OpenAI key / Gemini key / 本地模型。
**谁因此不选**：公司不报销 API、只想刷一张卡的人；不想管 token 账单的人；企业采购要求"一家供应商一张发票"的场景（shift 是 $0，根本没有发票可开）。

### 4.3 不自动拆任务（第一版明确不做）

你得自己写 N 个 prompt。而 Claude Code 有 `/batch`（5–30 个 worktree subagent）和 agent teams，Roo 有 Orchestrator/Boomerang，OpenHands 有 automations 会把 issue 拆成任务。
**谁因此不选**：想让 agent 自己规划 20 步的人；不会拆任务的新手；以及所有被"autonomous"叙事吸引来的人——他们看到"你自己写 4 个 prompt"就走了。

### 4.4 没有 Web UI / 手机端

只有 TUI。Paradev、Vibe Kanban、Cursor、Copilot、Jules、Claude Code 全都有网页或手机端。
**谁因此不选**：不写终端的 PM/设计师；想在床上用手机看进度的人；要截图给别人看的团队；以及所有"要演示给老板看"的采购场景。

### 4.5 没有团队协作

不能多人 steer 同一个 worker，没有共享看板，没有 SSO/RBAC/审计日志，没有 Slack/Jira/Linear 集成。
**谁因此不选**：任何 3 人以上的团队；任何要走 IT 审批的组织。这一条决定了 shift 的天花板是"个人开发者工具"，不是"团队平台"。

### 4.6 一个人维护，没有 SLA

竞品背后是 Anthropic / OpenAI / Google / GitHub / Cursor / All Hands（融资公司）。shift 是一个人 + MIT。
**谁因此不选**：任何需要"出问题有人接"的商业用户；任何法务会问"谁负责"的采购。

### 4.7 worktree 模型有边界：非 git、子模块、LFS、稀疏检出都会挡路

Claude Code 的 worktree 文档把坑列得很清楚（git-lfs 内容缺失、`--separate-git-dir`、reftable、稀疏检出、submodule 布局不支持等）。shift 用同一套底层，会撞同一批坑，而 shift 没有 Anthropic 的工程量去逐个填。
**谁因此不选**：monorepo 边缘布局、用 LFS 存大资产、或用非 git（P4/SVN）的团队。

### 4.8 worktree 不隔离进程

两个 worker 各自的 worktree 里跑测试，可能抢同一个端口、同一个本地数据库、同一个 Docker daemon。竞品的 VM/容器方案在这一点上是真的更硬。
**谁因此不选**：需要真实服务依赖（Postgres/Redis/端口固定）的团队——他们会发现"隔离了文件但没隔离环境"，然后回去用云 VM 或 OpenHands 的容器。

### 4.9 越界"辞退"会误杀

白名单是按目录/文件写的。一个合法但跨界的改动（比如加了个 shared util）会被整条分支丢掉，用户会觉得很冤枉。竞品选择"警告 + 让人决定"不是懒，是因为丢弃用户的工作是很痛的 UX 决策。
**谁因此不选**：做跨切面重构的人；不信任"自动丢弃"的人；以及第一次被误杀之后的所有人。

---

## 5. 差异化一句话矩阵

八个"如果…那么…"。每条都以"为什么不直接用 X"结尾。

1. **如果你只跑 Claude，且已经在付 Max/Ultra** → 那么别装 shift，直接用 `claude --worktree` + `claude agents`，Anthropic 已经给你 worktree 隔离和一屏会话管理。shift 对你唯一还有用的东西是"美元硬上限"和"越界丢弃"，如果你不需要这两个，就不需要 shift。

2. **如果你要合盖继续跑、或者在手机上盯进度** → 那么选 Paradev（云 workspace）、Cursor Cloud Agents、Codex Cloud、Jules 或 Claude Code 云会话。shift 没有云端，这条没有替代方案。

3. **如果你要 agent 自己把任务拆成 30 步** → 那么选 Claude Code `/batch` / agent teams、Roo Boomerang、OpenHands automations。shift 第一版让你自己写 N 个 prompt，这是设计选择不是缺陷，但对你就是不能用。

4. **如果你的任务都在同一个文件里** → 那么用单会话（Aider / Cline），别用 shift。shift 会告诉你"切不开"，而且这是它故意的——一个能诚实说"这活只能 1 个 agent 干"的工具，比一个硬拆然后互相覆盖的工具更值得信任。

5. **如果你要"预算 $12 到点冻结"，而不是"额度用完降速"** → 那么用 shift。全场只有它把预算做成美元硬上限；OpenHands Teams 有 budgeting controls 但要 $500/月起；订阅制产品的"额度"不是钱，你没法对一个 worker 说"你只有 $3"。

6. **如果你要审计"哪个 worker 改了白名单外的文件、被怎么处置了"** → 那么用 shift。竞品要么不拦（Cursor/Devin/Jules/Copilot/Paradev），要么只拦到目录级（Claude Code 拦"跑出 worktree"，不拦 worktree 内的越界）。

7. **如果你要在 CI 里跑，或者要 agent 常驻修 CI/解冲突** → 那么用 GitHub Copilot coding agent / Agentic Workflows。shift 是本地夜班工具，不是常驻服务。

8. **如果你要 MIT、零运行时依赖、能 `git clone` 完就塞进自己的脚本或 CI** → 那么用 shift 或 Paradev（两者都是 MIT）。三者都开源，但授权不同：shift / Paradev 是 MIT，Claude Squad 是 AGPL-3.0。shift 的差异是"零依赖 + 单二进制式体验 + 制度层（白名单/预算/报告）"，Paradev 的差异是"功能面大 + 有 GUI/云"。

---

## 6. 威胁时间线

问的是：Cursor / Anthropic / OpenAI 什么时候会原生支持多 agent 并行？它们做了之后 shift 还剩什么？

**先说结论**：Anthropic 已经做了（本地并行 + worktree + agent view + `/batch`），只是还没做成默认；Cursor 和 OpenAI 在"云并行"上已经做了，缺的是"本地多工位"。所以真正的倒计时不是"会不会做"，而是"**什么时候做成默认 + 什么时候加上闸门**"。

| 时间窗 | 谁 | 会发生什么 | 推理依据（可核对） | 可证伪的观察点 |
|---|---|---|---|---|
| **已发生** | Anthropic | worktree 并行 + agent view + `/batch` + agent teams（实验）+ cross-session messaging | `code.claude.com/docs/en/worktrees`、`/agents`、`/sub-agents` 三页都在线；`/batch` 官方描述"5 to 30 worktree-isolated subagents" | — |
| **已发生** | GitHub | Copilot 可调用第三方 agent；Agentic Workflows 可用"Copilot 或另一个受支持的 coding agent" | `copilot/get-started/plans.md`：Pro 档含 "Access to 3rd party agents (Claude Code and Codex)" | — |
| **0–6 个月**（2026-12 → 2027-06） | Anthropic | agent view 从 research preview 转 GA；agent teams 从"experimental + 默认关"转为默认开 | 两个功能都已上线但都标着"预览/实验"，这是典型的"等稳定性数据"阶段；一旦 GA，多会话并行成为 Claude Code 的默认世界 | 看到 `agent-teams` 文档去掉 "Experimental and disabled by default" 字样，就是它 |
| **0–6 个月** | Anthropic | 会话级/worker 级花费上限 | 已有 `/cost`、usage limits、Team/Enterprise 的 spend limits（管理台），缺的只是"单会话美元上限"这一层薄封装 | 看到 `--max-cost` 或 settings 里出现 per-session budget 键 |
| **3–9 个月** | Cursor | "N 个 agent 跑同一任务，挑最好的"（race）成为产品功能 | Cursor 已有 cloud agents + 多仓 + snapshot + 远程桌面，工程上只差一个 fan-out 编排层；且 Paradev 已把 "Race Agents on One Task" 写成 recipe，需求被验证 | Cursor changelog 出现 "parallel/race/best-of-n" |
| **3–9 个月** | OpenAI | Codex 本地多会话并行（worktree）+ 任务扇出 | Codex Cloud 已有"每 task 独立 workspace"的抽象，本地 CLI 有 workspace-write 沙箱；把同一抽象搬到本地是顺路 | Codex CLI 出现 `--worktree` 或 `codex agents` |
| **6–12 个月** | GitHub | 一次派发 N 个 agent、按 required checks 自动挑一个合并 | GitHub 已经拥有最强的合并闸门（branch protection + required checks + CodeQL），Agentic Workflows 已经能编排多个 agent；"多 agent 扇出 + 测试挑winner"对它是产品化收尾而非新技术 | Agentic Workflows 文档出现 fan-out/parallel 关键词 |
| **不确定** | 任何一家 | 文件级白名单 + 越界丢弃 | **这是它们结构性不愿做的**：丢弃用户的工作 = 差评；限制花费 = 压缩收入。两家都不会主动做"把用户干了两小时的分支删掉"这个动作 | 若某家做了，shift 的核心机制被正面覆盖 |

**它们做了之后，shift 还剩什么**（按"还剩多久"排序）：

1. **跨 harness 的中立性**（最长）。Cursor/Anthropic/OpenAI 永远不会帮你调度对手的 agent。GitHub 已经反向做到了（Copilot 能调 Claude Code/Codex），所以这条的护城河在"本地 + 不经过 GitHub"这一侧。
2. **美元硬熔断**。卖订阅的公司没有动机给用户一个"到这个数就停"的开关。OpenHands 做了，但它 $500/月起，且是平台不是夜班工具。
3. **越界即丢弃**。同上，是 UX 取舍问题，不是技术问题。
4. **本地 / 无账号 / 离线**。合规敏感团队、气隙环境、以及"我不想让任何公司知道我 repo 长什么样"的人。
5. **报告与实验数据（Autonomy Cliff）**。这是唯一**不可被功能覆盖**的东西——竞品可以抄机制，抄不走 30 个夜晚的日志。但它只在"数据先公开、且被引用"之后才成立。
6. **MIT + 零依赖**。可以被别人嵌进 CI、被 fork 成内部工具。这是分发策略，不是产品力。

**时间线对项目的硬含义**：shift 的窗口不是"等竞品追上来之前赶紧发"，而是"**在 Anthropic 把 agent view 转正之前，把 Autonomy Cliff 的数据拿到手并公开**"。功能会被追平，数据和定义权不会。

---

## 7. 数据来源清单

全部查询日期：**2026-12-01**。凡标 ⚠ 的为抓取失败或页面为 JS 渲染未取到数字。

### 官方定价页
| 来源 | URL | 取到什么 |
|---|---|---|
| Cursor Pricing | https://cursor.com/pricing | Free $0 / Plus $8 / Premium $30 / Super $100 / Ultra $200 / Teams $30+/user / Enterprise custom；"Prices shown do not include applicable taxes or fees (e.g. VAT)" |
| Devin Pricing | https://devin.ai/pricing | Free $0 / Pro $20 / Max $200 / Teams $80（最多 100 成员共享 on-demand credits）/ Enterprise；并发表 Up to 10 / Up to 10 / Unlimited / Unlimited；Free 模式 2 会话/人 |
| GitHub Copilot Plans | https://github.com/features/copilot/plans | Free $0 / Pro $10（$15 credits：base $10 + flex $5）/ Pro+ $39（$70）/ Max $100（$200）；"1 AI credit = $0.01 USD" |
| GitHub Copilot 计划（文档源） | https://raw.githubusercontent.com/github/docs/main/content/copilot/get-started/plans.md | 档位结构与 agent 权限（Pro 含第三方 agent）；金额为 liquid 变量，未渲染 |
| Claude 定价 | https://claude.com/pricing | Pro $17/mo（年付，$200 预付）或 $20 月付；Max $100；Ultra $200；Team Standard $20/$25；Team Premium $100/$125；Enterprise $20/seat/mo（年付，20 seat 起）+ API 用量；API：Opus 5.5 $4/$20、Sonnet 5.5 $2/$10、Haiku 5.5 $0.10/$0.50 每 MTok |
| Jules 官网 | https://jules.google/ | Free 15 任务/日、3 并发；Pro 100/日、15 并发；Ultra 300/日、60 并发；Gemini 2.5 Pro → 3 Pro |
| Jules 文档 · 限额 | https://jules.google/docs/usage-limits | 同上表格；付费档仅对 @gmail.com 开放；额度不共享 |
| Paradev 定价 | https://paradev.com/pricing | Free $0（1 用户/本地）/ Pro $20（年付 $16，$192/年）/ Team $60（年付 $54，$648/年，150 云小时/seat）/ Ultra $200（500 小时）/ Enterprise |
| OpenHands 定价 | https://www.openhands.dev/pricing | 开源自托管 Free（MIT，BYO LLM key，任意 agent）/ Teams $500/mo（10 用户，+$50/seat，含 Budgeting controls、SSO/SAML）/ Enterprise custom |
| ChatGPT 定价 ⚠ | https://chatgpt.com/pricing | 仅导航骨架，未取到金额 |
| OpenAI ChatGPT Pricing ⚠ | https://openai.com/chatgpt/pricing/ | 未取到金额 |
| Google One AI 计划 ⚠ | https://one.google.com/about/plans、https://one.google.com/about/ai-premium、https://store.google.com/product/google_ai_pro、https://support.google.com/googleone/answer/14534406 | 均未取到订阅金额（JS 渲染/无价格文本） |
| Conductor ⚠ | https://conductor.build、https://www.conductor.build/、https://docs.conductor.build/ | 403 / Cloudflare 拦截，价格未取到 |

### 官方文档
| 来源 | URL | 取到什么 |
|---|---|---|
| Cursor Cloud Agents | https://cursor.com/docs/cloud-agent | "isolated VMs in the cloud"；"run as many agents as you want in parallel"；多仓；secrets / 出网域名限制 / Tailscale；"asked to set a spend limit" |
| Codex Cloud | https://developers.openai.com/codex/cloud（.md 版本） | "Each task has its own workspace…while your computer is asleep"；环境可发布复用；network secrets 限制目的地 |
| Copilot coding agent | https://docs.github.com/en/copilot/concepts/agents/coding-agent/about-coding-agent | 三种环境（cloud sandbox / Actions / remote）；Actions 会话 59 分钟上限；一次一分支一 PR |
| Claude Code 云会话 | https://code.claude.com/docs/en/claude-code-on-the-web.md | 隔离 Anthropic VM；网络默认受限；"no separate charge for the cloud VM"；"Running multiple tasks in parallel consumes more rate limits proportionately"；bundle <100MB；闲置回收 |
| Claude Code 并行总览 | https://code.claude.com/docs/en/agents.md | subagents / agent view / agent teams / projects / dynamic workflows 五种方式对比 |
| Claude Code worktrees | https://code.claude.com/docs/en/worktrees.md | `--worktree`、`.claude/worktrees/<name>/`、`worktree-<name>`、`.worktreeinclude`、强制隔离检查（不可关闭）、subagent `isolation: worktree`、清理与锁 |
| Claude Code subagents | https://code.claude.com/docs/en/sub-agents.md | subagent 定义、worktree 隔离、resume |
| git worktree 官方文档 | https://git-scm.com/docs/git-worktree | `add/list/remove/lock/prune/move/repair`；共享 object DB；`locked`/`prunable` 状态 |
| Roo Boomerang Tasks | https://docs.roocode.com/features/boomerang-tasks | Orchestrator 模式、子任务独立上下文、默认每个子任务要批准、**不在 worktree 隔离** |
| Vibe Kanban 关停公告 | https://www.vibekanban.com/blog/shutdown | 2026-04-10 关停 bloop；项目转社区；远程服务 30 天后移除 |
| Roomote（Roo 团队新站） | https://roocode.com | 主站已指向 Roomote 云端 agent（"unlimited parallel tasks"） |
| Paradev 文档 | https://docs.paradev.com/、https://docs.paradev.com/workspaces | 本地 worktree / 云 clone；"Migrate from Conductor / Conductor Cloud / T3 Code / Orca"；recipes 含 "Race Agents on One Task" |

### 开源仓库（README + LICENSE 实读）
| 项目 | README | License（实读首行） |
|---|---|---|
| OpenHands | https://raw.githubusercontent.com/All-Hands-AI/OpenHands/HEAD/README.md | MIT（"The MIT License (MIT) Copyright © 2025 OpenHands contributors"） |
| SWE-agent | https://raw.githubusercontent.com/SWE-agent/SWE-agent/HEAD/README.md | MIT |
| Aider | https://raw.githubusercontent.com/Aider-AI/aider/HEAD/README.md | Apache-2.0 |
| Cline | https://raw.githubusercontent.com/cline/cline/HEAD/README.md | Apache-2.0 |
| Roo Code | https://raw.githubusercontent.com/RooCodeInc/Roo-Code/HEAD/README.md | Apache-2.0 |
| Goose | https://raw.githubusercontent.com/aaif-goose/goose/HEAD/README.md | Apache-2.0 |
| Paradev（原 Superset） | https://raw.githubusercontent.com/superset-sh/superset/HEAD/README.md | MIT（`LICENSE.md` 首行 "MIT License"；仓库已改名 paradevai/paradev） |
| Claude Squad | https://raw.githubusercontent.com/smtg-ai/claude-squad/HEAD/README.md | **AGPL-3.0**（`LICENSE.md` 首行 "GNU AFFERO GENERAL PUBLIC LICENSE"） |
| Vibe Kanban | https://raw.githubusercontent.com/BloopAI/vibe-kanban/HEAD/README.md | Apache-2.0（`LICENSE` 首行 "Apache License"；项目已转社区维护） |

### HN 讨论热度（Algolia API，`hn.algolia.com/api/v1/search`）
| 关键词 | nbHits | 头部帖子（points/comments，日期） |
|---|---|---|
| Cursor | 4,439 | 1,511/606 "Cursor IDE support hallucinates lockout policy, causes user cancellations"（2025-04-14）；1,215/195 "Cursor Camp"（2026-04-29） |
| Devin（Cognition 精确查询） | 89 | 502/435 "Cognition (Devin AI) to Acquire Windsurf"（2025-07-14）；155/132 "Devin is now generally available"（2024-12-10）；24/12 "Cognition (Devin) raises $2B at $48B valuation"（2026-09-08） |
| Codex（OpenAI Codex） | 2,364 | 516/289 "OpenAI Codex CLI"（2025-04-16）；11/10 "Codex Cloud TUI Can't Spawn Jobs"（2026-10-16） |
| Codex Cloud（精确） | 3,203 | 头部为 2011 年同名无关项目；2026 年条目均 <15 分 |
| Google Jules | 821 | 无 100 分以上主帖；最高相关 6/0（2025-05-24）、5/0（2025-10-02） |
| Copilot coding agent | 190 | 564/357 "GitHub Copilot Coding Agent"（2025-05-19） |
| Claude Code | 10,280 | 2,445/750 "Claude Code is steganographically marking requests"（2026-06-30）；2,127/963 "Claude 3.7 Sonnet and Claude Code"（2025-02-24）；2,095/1,022 "Claude Code's source code has been leaked…"（2026-03-31） |
| Claude Code on the web | 102 | 578/390 "Claude Code on the web"（2025-10-20） |
| Claude Code subagents | 214 | 288/128 "How to use Claude Code subagents to parallelize development"（2025-09-09） |
| OpenHands | 44 | 70/10 "OpenHands"（2022-06-19）；11/1 "Show HN: OpenHands, an open source alternative to Devin, Codex, and Jules"（2025-05-21） |
| SWE-agent | 46 | 307/143 "Princeton group open sources SWE-agent…"（2024-04-02） |
| Aider | 8,684 | 432/156 "Aider: AI pair programming in your terminal"（2024-04-10） |
| Cline | 26,165 | 198/91 "Using AI for Coding: My Journey with Cline and LLMs"（2025-01-26）；178/124 "Why Cline doesn't index your codebase"（2025-05-27） |
| Roo Code | 120 | 28/2 "Roo code shuts down, Team will focus on roomote agent"（2026-04-21） |
| Goose | 61 | 249/68 "Goose: An open-source, extensible AI agent…"（2025-01-30） |
| git worktree | 352 | 156/73 "LLM codegen go brrr – Parallelization with Git worktrees and tmux"（2025-05-28）；147/52 "Working with Git Worktrees in Magit"（2026-09-08） |
| parallel coding agents | 274 | 189/131 "Parallel coding agents with tmux and Markdown specs"（2026-03-02）；174/138 "Embracing the parallel coding agent lifestyle"（2025-10-06）；96/90 "Show HN: Superset – Terminal to run 10 parallel coding agents"（2025-12-23） |
| Superset / Paradev | 3 | 108/135 "Launch HN: Superset (YC P26) – IDE for the agents era"（2026-05-22）；24/3 "Show HN: Superset – Run 10 parallel coding agents on your machine"（2025-12-01） |
| Vibe Kanban | 22 | 195/132 "Show HN: Vibe Kanban – Kanban board to manage your AI coding agents"（2025-07-11） |
| Claude Squad | 60 | 5/1 "Claude Squad – A terminal app that manages multiple Claude Code instances"（2025-04-03） |
| Boomerang / orchestration CLI | 124 | 4/0 "Show HN: Thurbox – tmux-based TUI and CLI for local AI agent orchestration"（2026-09-16） |

### 本次抓取失败清单（供后来者补）
- ChatGPT / Google AI 订阅金额：页面为客户端渲染，HTML 内无价格文本。
- GitHub Copilot Business / Enterprise 每席位价格：文档用 `{% data variables %}` 渲染，需登录或另一入口。
- Conductor 价格：403（Cloudflare）。
- Devin ACU 单价：定价页已改为订阅+额度模型，ACU 概念不再出现。
- Cursor 超额请求单价 / Copilot 单次 agent 会话的 credit 数：官方未公布。
- Paradev 是否有美元级预算熔断：文档未提及，`[未能核实]`。

---

## 附：这份文档里 shift 唯一敢说自己"没人做"的三件事

1. **美元硬熔断**（`--budget 12` 到点冻结）——OpenHands Teams 有 budgeting controls，但起点 $500/月且是平台；订阅制产品结构上不做美元上限。
2. **文件白名单 + 越界丢弃分支**——没有任何一家做这个动作。Anthropic 拦"跑出 worktree"（目录级），Paradev 靠 worktree 隔离但不判定越界。
3. **跨 harness 且中立**（不卖模型 → 不偏向模型）——Paradev/OpenHands/Claude Squad 也跨 harness，但 shift 是唯一明确"不调用模型 API、不代理请求"的。

其余一切（worktree 隔离、多会话看板、并行、开源、免费）都已被至少一个产品覆盖。写作时不要碰这三条以外的"独有"宣称。

---

*文档版本：2026-12-01 · 数据查询日期同日 · 作者：shift 文档第 11 号*
