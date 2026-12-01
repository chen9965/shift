# 产品定位决策 —— 从「编排工具」到「代码安全带」

> 这份文档是产品定位的最终决策。基于三轮市场调研（docs/17、18、本文）的全部实测数据。
> **决策日期：2026-12-01。在代码实现开始（12/05）之前，这是唯一有效的产品定义。**

---

## 一、三轮调研的核心发现汇总

### 第一轮（docs/17-MARKET-SURVEY.md）
- openclaw 395k star 的爆火机制：认知冲击 + 改名剧情 + 安全事件 + 衍生生态
- 并行编排赛道已拥挤（Paradev 17k / cc-haha 15.6k / worktrunk 12.8k）
- 用户原话锁定三大痛点：review 带宽崩塌、agent 产出不透明、agent 间传话头痛

### 第二轮（docs/18-MARKET-SURVEY-II.md）
- 2026 年 star 增速最快的是「人格分身仓库」（star = 人格订阅）
- claude-octopus（4522★）已经在做跨模型共识验证 —— 但它只是 Claude Code 的 plugin
- 简历信号：AI slop 时代，"多年持续维护 + 真实用户 + 公开协作"是最不可伪造的三元组

### 第三轮（本文）
- **OpenClaw 留存的秘密**：不是能力强，是**被动触发** —— 用户设定一次，它每天自动做事
- **agent 产出信任是每天发生的痛点**：HN 原话 *"My current strategy is to not read any of the code written by my agents"*（id=49076149）
- **跨模型交叉验证没人自动化**：用户 [48084834] 手动让 GPT 写代码、Opus review，但"没有工具让我把两个放进同一个 loop"（id=48196003）

---

## 二、产品形态分析：三个可能的 shift

| 形态 | 用户频率 | 有用吗 | 会火吗 | 对标 |
|---|---|---|---|---|
| **A: 主动 CLI**（hire/run） | 一周 1-2 次 | 大任务有用 | ❌ 低频需求不值得装 CLI | worktrunk 12.8k/11mo |
| **B: 共识验证 CLI**（verify） | 每天 3-10 次 | 每次 agent 产出都用 | ⚠️ 可能，但 Claude 的 /review 有什么区别？ | claude-octopus 4.5k/11mo |
| **C: 被动 daemon** | **每天、完全无感** | 用户不改变习惯 | **✅ 本地+实时+跨模型+自动触发 = 没人做过** | 无直接竞品 |

---

## 三、最终决策：形态 C —— 被动 daemon

### 3.1 为什么 OpenClaw "真的有些用"

| HN id | 用户原话 | 机制 |
|---|---|---|
| 47242797 | "I have it making tickets when certain emails come in" | **被动触发** |
| 47506424 | "I got two use cases working easily: 1. When I get a weekly Scan..." | **设定一次，自动跑** |
| 49796524 | "log into her school information system and collate the homeworks" | **每天的生活痛点** |
| 47728579 | "it really isn't much useful beyond maybe a daily news summary" | 连批评者也承认**每天的新闻摘要**有价值 |

**共性：用户不需要主动想起来用它。它住在你已有的工作流里，有事自动处理。**

### 3.2 shift 要做到同样的"被动有用"

**shift daemon 在后台运行，监听 git commit。**

```
用户正常用 Claude Code 写代码
  → Claude commit 了一个改动
  → shift daemon 检测到新 commit
  → shift 自动向 2-3 个不同模型的 agent 发起 review（用 Claude Code/Codex 的 CLI）
  → review 结果通过系统通知告诉用户：
     🟢 3/3 OK — 可以 push
     🟡 1/3 发现问题 — 看一眼 review 结果
     🔴 2/3 发现 race condition — 不要 push
```

**用户不需要改变任何习惯。shift 是你的代码安全带 —— 上车时自动扣上。**

### 3.3 为什么没人做过

| 现有方案 | 为什么不是这个 |
|---|---|
| CodeRabbit/Graphite | **云端服务**，需要主动提交 PR 才触发，不走本地 git hook |
| Claude Code /review | **同一个模型 review 自己** —— 偏见内建 |
| claude-octopus | 只是 Claude Code plugin，**不是独立 daemon**，需要手动跑 /octo:review |
| secondmate | 7★，Claude Code plugin，不是 daemon |
| git hooks + CI | 只有 lint/test，**没有跨模型 review** |

**本地 + 实时监听 + 跨模型 + 自动触发 = 四个条件的交集 = 空白。**

---

## 四、产品定位（最终版）

### 一句话

> **shift 是你的 agent 产出的安全带。装一次，忘掉它的存在。每次 agent commit 代码，它在后台让其他模型的 agent 验证，结果以通知的形式出现。**

### 三层叙事（更新版）

| 层 | 受众 | 一句话 | 场景 |
|---|---|---|---|
| **大众层** | 不懂 agent 的人 | **Your AI writes code. Three other AIs check it. You just push.** | X / B 站 |
| **半懂层** | 用 agent 但没交叉验证 | **Shift watches your agent commits. Other models review. You get a notification.** | README / Reddit |
| **专业层** | HN 会拆的人 | **Local daemon. Git hook. Cross-model review. Zero workflow change.** | HN 首评 |

### 噱头

> **"Your AI agent says 'done'. Three other AI agents disagree."**
>
> 或正面版：
> **"shift watched 1,000 agent commits last month. 847 passed. 153 had bugs the agent didn't know about."**

后者更强的原因：**它承诺了一个你可以验证的数字**。

### 与 OpenClaw 的类比

| | OpenClaw | shift |
|---|---|---|
| 住在哪里 | 你的 WhatsApp/Telegram | 你的 git workflow |
| 触发方式 | 收到消息 → 自动处理 | agent commit → 自动 review |
| 用户需要做什么 | 什么都不用做 | 什么都不用做 |
| 产出去哪 | 消息 app 里的回复 | 系统通知 |
| 装完之后 | 忘掉它存在 | 忘掉它存在 |

---

## 五、产品架构（daemon 优先）

```
shift daemon                    ← 核心。后台监听 git commit
  ├── git hook (post-commit)   ← 触发点
  ├── diff extractor           ← 提取改动的 diff
  ├── reviewer dispatcher      ← 把 diff 发给 2-3 个不同模型的 agent
  ├── consensus engine         ← 聚合 review 结果
  ├── notifier                 ← 系统通知（toast / terminal badge / Telegram）
  └── config                   ← 哪些模型做 review、通知偏好

shift verify                   ← 手动触发（daemon 的手动版）
shift hire/run                 ← 高级模式（分工并行 + 通宵跑）
shift watch                    ← 实时看板（噱头层）
```

**`shift daemon` 是 T01。hire/run 降到 T08。**

---

## 六、风险与对策

| 风险 | 对策 |
|---|---|
| daemon 消耗太多 token | 默认只 review >10 行的 diff；用便宜模型（flash tier）做初筛 |
| review 结果太吵 | 只在发现问题或全票通过时通知；中间状态静默 |
| 用户没有多个模型 | 最小配置：1 个本地模型（Ollama）+ 1 个云端模型 |
| OpenClaw 式安全问题 | shift daemon **只读 diff，不执行代码**，攻击面远小于 OpenClaw |
| Claude Code /review 竞争 | Anthropic 只能用自己的模型 review。shift 的核心价值是**跨模型** |

---

## 七、热度最大化策略（最终版）

### 7.1 病毒机制

> **每天 agent commit 代码 → shift 自动 review → 通知出现 → 用户截图通知发到 X**
>
> 通知本身是内容："Claude wrote it, GPT found a race condition, Gemini approved. shift caught it in 30 seconds."
>
> 这不需要用户刻意分享 —— 通知本身就有故事性（"AI 找到了 AI 的 bug"）。

### 7.2 发布策略

| 时点 | 动作 |
|---|---|
| D-30 | 开始在 X 上发布"agent 产出的 bug 统计"（用 shift daemon 收集的真实数据） |
| D-14 | 发 launch video |
| D-0 | Show HN + GitHub repo |
| D+2 | 中文社区 |
| D+7 | 如果有 traction，发 "First 1000 agent commits reviewed: 15% had bugs the agent didn't report" |

### 7.3 履历

shift daemon 采集的数据 = 不可伪造的真实使用证据。"My tool reviewed 10,000 agent commits and found 15% had bugs the agent didn't self-report" 是一份任何面试官都会记住的履历。

---

## 七.5 子代理调研回填（2026-12-01）

### 7.5.1 OpenClaw 留存机制（HN 实抓，3325 条 cron 相关评论）

**留存公式 = Claude Code + 持久记忆 + cron job**（HN id 48587000，最高赞）

| 留存场景 | HN id | 频率 |
|---|---|---|
| 房源监控（Exa+Firecrawl+Playwright 扫 Zillow/Redfin 每日推送） | 47147736 | 每天，$0.30/day |
| Obsidian 每日笔记 → 周报月报汇总 | 47786020 | 每周 |
| NPM 新版本监控 → 自动 PR | 49516474 | 每次发版（跑了 5 个月） |
| 家庭网络 nmap 扫描 → SimpleX 推送摘要 | 49506134 | 每周 |
| 邮件 → 自动建 ticket | 47242797 | 被动触发 |

**主动使用场景全军覆没**：*"for home stuff, I struggle to think of useful tasks for agents"*（49506134）

**留存者画像**：隔离部署（Docker VPS / 防火墙 VM）+ 高风险容忍 + 自建 cron 管道（迁移成本极高）

**对 shift 的启示**：
1. 留存锚点放在"后台常驻自动化"，上线即引导配置 set-and-forget 触发
2. 价值通过已有通道被动送达（通知/消息），弱化产品 UI
3. 用户自建管道 = 迁移壁垒 = 资产化

### 7.5.2 共识验证市场验证（GitHub + HN 实抓）

**判断：已跑完 PMF 半程 —— 需求被验证（octopus 4522★），供给碎片化（全部 <900★ 插件），无独立产品。**

竞品 watch list：
| 竞品 | Star | 形态 | 差异 |
|---|---|---|---|
| claude-octopus | 4,522 | Claude Code plugin | 363 issues, shell 脚本堆, 工程债重 |
| claude-forge | 888 | Claude Code plugin | 盲审隔离， 16 agents |
| fable-harness | 206 | Claude Code plugin | multi-party adversarial |
| adversarial-review | 52 | Claude+Codex 辩论 | 最小可用 |
| secondmate | 7 | Claude Code plugin | maker-checker 最纯粹 |

**全部是 Claude Code 插件形态。无 CLI/CI/服务/daemon。无独立产品。**

**用户原话（需求已验证）**：
- *"I would personally love it if I could trust my agent when it says it's done"* 
- *"I am fed up of getting gaslit by coding assistants"*
- *"Claude is very good at getting the test suite to pass. But it cheats. It'll disable a test."*
- *"the bottleneck always was getting the damn code reviewed so I can merge it"*
- *"no tool lets me put two of them in the same loop"*（id=48196003）

**shift 的差异化路径**：
1. **CLI/CI-first**，不做 Claude Code 插件 —— 一条命令出共识报告，接 GitHub Actions/PR gate
2. **共识报告 = 可签名审计工件**（模型指纹 + prompt hash + timestamp）
3. **盲审隔离** —— reviewer 不看主 agent 的推理（社区已公认）
4. **打击"agent 说做完"** —— 共识 gate 绑定完成证据
5. **Provider 广度** —— octopus 用户最痛的点（#16/#493/#198），API-key 即插即用
6. **daemon 模式** —— 被动监听 commit，自动触发，用户无感

## 七.6 daemon 竞品调研（最后一轮子代理回填）

### 关键发现：roborev（1833★）—— 最直接的先例

**wesm/roborev**："Continuous background code review database for agents"，监听 Git commits 用 Codex/Claude Code 做 review。

| | roborev | shift daemon |
|---|---|---|
| 核心定位 | 问责数据库（存证据） | **守门人（给放行结论 + 通知）** |
| 跨模型共识 | ❌ 未做 | ✅ 核心功能 |
| 系统通知 | ❌ 未做 | ✅ 核心功能 |
| 二元结论（push/hold） | ❌ 只有数据 | ✅ "3/3 OK 可以 push" |
| 用户体验 | 需要查数据库 | **被动通知，零操作** |

**roborev 只差"跨模型共识 + 系统通知"两步就能变成 shift daemon。窗口很窄。**

### 云端竞品（已成熟变现但形态不同）

| 服务 | 数据 | 形态 | shift 的差异 |
|---|---|---|---|
| CodeRabbit | $100M ARR / $1.5B 估值 | 云端 PR review | **本地**，diff 不上传，直击隐私痛点 |
| Copilot | 已超越 CodeRabbit 成为最大 AI reviewer | IDE 集成 | **跨模型**（Copilot 只用 OpenAI） |
| Graphite | Anthropic 投资，B 轮 | 云端 PR stack | **被动**（不需要主动提 PR） |

**CodeRabbit 2025 年被爆 PR→RCE 漏洞**（HN 687 分）—— 云端审查服务的隐私信任痛点被公开验证。shift 的本地 daemon 直接解决这个。

### 最终判断

**"本地 daemon + 跨模型共识 + 被动零工作流"三合一组合目前无人完整做出品。**

窗口真实但很窄 —— roborev 只差两步。shift 应在 6 个月内把"push 前守门人 + 本地隐私 + 二元通知"的心智占住。

**技术选型**：优先用 Claude Code / Codex 的原生 hooks（PostToolUse/Stop）+ git post-commit hook 双通道触发，而不是文件系统轮询。

**噪音控制**：只对 >10 行的 diff 或敏感文件触发 review；聚合通知（不每次 commit 都弹）。

---

## ★★★ 最终版产品定义（2026-12-01 用户确认）★★★

### 产品：shift = 你的 agent 团队的指挥中心

三层架构：

**第一层：前端（脸面）— Gemini 写**
- 漂亮的 Web dashboard（localhost 起一个 Web 服务器）
- 实时 agent 状态：进度条、头像、当前动作
- 每个 agent 有角色（名字/emoji/人格/历史战绩）
- 对话泡泡：agent 干活时弹出"人话"描述（从日志提取关键动作）
- 夜班模式：晚上跑 agent 时切换深色主题 + zZ 气泡
- 底部团队统计 + 今日花费

**第二层：引擎（底层能力）— GPT 写**
- 统一订阅管理：管理 Claude Pro/ChatGPT Plus/Gemini 等多个订阅的配额
- 统一接入层：shift 自己的 harness（不依赖 Claude Code CLI），直接调底层模型
- 并行引擎：自己的 worktree 管理、任务拆分、并行执行、合并
- 日志采集器：读取所有 agent 的 JSONL 日志

**第三层：噱头（传播层）**
- 本身噱头："你的 AI 团队的指挥中心"（好看 + 人格化 + 实时）
- 对话泡泡：agent 干活时说"人话"（像看群聊一样看它们工作）
- 夜班模式：名字来源，深色主题 + 早上生成"夜班报告"（可分享卡片）

### 核心命令

```bash
shift init          # 检测已装的模型/订阅，配置 API keys
shift dashboard     # 启动 Web dashboard（默认 http://localhost:2020）
shift run --task    # 启动一个任务（自动拆分/并行/合并）
shift hire 4        # 设置 4 个并行 worker
shift stats         # 查看 agent 战绩（任务数/成功率/花费）
shift wrapped       # 生成可分享的 agent 战绩卡
```

### 一句话

> **shift 是你的 AI 团队的指挥中心。你看着它们干活，它们为你通宵。**

### 用户看到什么

打开 localhost:2020，看到：

```
┌─────────────────────────────────────────────────────────────────┐
│  shift · NIGHT SHIFT · 02:47 AM                                 │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  🔧 Rusty  ●●●●●○○○  重构 auth/session.ts  $1.84  💬            │
│     "这个 session 管理有点恶心，我用 decorator 重写"             │
│                                                                 │
│  🧪 Ada    ●●●●○○○○  跑测试中 · 第 3 次失败  $2.10              │
│     "不是我的代码的问题 —— mock 过期了"                          │
│                                                                 │
│  🔍 Kit    ●●●○○○○○  ⚠ 越界：读了 package.json  $0.92           │
│     "我发现了一个 2024 年的 TODO..."                             │
│                                                                 │
│  ⚡ Nova   ●●●●●●●●●  ✅ 提交了 7 commits  $1.31                │
│     "全部通过了。你可以 merge 了。"                              │
│                                                                 │
├─────────────────────────────────────────────────────────────────┤
│  团队：42% → 63.8% 覆盖率 · $6.17 total · 悬崖还有 0h 11m       │
└─────────────────────────────────────────────────────────────────┘
```

这个画面本身就是内容 —— 人们会截图发 X。

### 竞品差异化

| 竞品 | 它做的 | shift 做的它没有的 |
|---|---|---|
| ccusage (19683★) | token 用量统计（终端文本） | **好看的可视化** + **人格化** + **任务成功率** |
| tokscale (5928★) | 排行榜 + wrapped | **实时看 agent 干活** + **角色头像/对话** |
| codeburn (11960★) | 成本优化 + yield | **好看的可视化** + **人格化** |
| Paradev (17k) | 并行编排（IDE 风格） | **好看** + **角色感** + **对话泡泡** |
| edict (17143★) | 三省六部编排框架 | **好看** + **夜班叙事** + **零门槛（不需要懂编排）** |
| abtop (3891★) | htop 式终端监控 | **Web** + **好看** + **角色** |
| octopus (4522★) | 跨模型共识（Claude Code plugin） | **独立** + **好看** + **可视化** |
| roborev (1833★) | 后台 review 数据库 | **实时可视化** + **二元通知** + **好看** |

**shift 的核心差异 = 第一个把 agent 可视化做得好看的产品。**

就像 Vercel 之于 deployment（功能不是新的，但 UI 是最好的），shift 之于 agent 管理是 UI/UX 的碾压。

## 七.7 桌面应用技术选型（子代理调研结论）

### 技术栈最终决定

| 层 | 技术栈 | 谁 | 理由 |
|---|---|---|---|
| 桌面壳 | **Tauri 2.x** | GPT | 包体积 20MB（vs Electron 1GB），内存 -80%，2026 生产案例充分 |
| 后端引擎 | **Rust**（Tauri backend） | GPT | agent 进程发现、文件系统监控、托盘/通知、WebSocket 广播 |
| 前端 | **Vue 3 + TypeScript + Vite + Tailwind** | Gemini | 直接参照 ekko-studio（11846★）的仪表盘模式 |
| 状态层 | **Pinia** | Gemini | agent 状态实时更新走 WebSocket + Pinia store |
| 备选前端 | Svelte 5 runes | — | 如果 Vue 太重可切（Whispering 已验证 Tauri+Svelte5 = 22MB 全平台） |

### 分层架构（ekko-studio 同款策略）

```
shift
├── engine/          ← Rust (Tauri backend)
│   ├── watcher      监听 ~/.claude + ~/.codex + ~/.gemini 的 JSONL 日志
│   ├── process      发现活跃 agent 进程
│   ├── tray         系统托盘（常驻 + 通知）
│   └── ws_bridge    WebSocket 服务器 → 前端实时推送
├── ui/              ← Vue 3 + TypeScript (Tauri frontend)
│   ├── views/       Dashboard / AgentDetail / Stats / Settings
│   ├── components/  AgentCard / SpeechBubble / ProgressBar / StatsBar
│   └── stores/      Pinia: agents, sessions, costs, notifications
└── cli/             ← Node.js CLI（shift init / run / hire）
```

### 产品形态策略

**两条腿走路**（ekko-studio / codeburn 同款策略）：
- `npx shift dashboard` → 起 localhost Web dashboard（零安装门槛）
- `shift desktop` → Tauri 桌面 app（常驻托盘 + 系统通知 + 菜单栏）

### 竞品 UI 差异化总结

| 竞品 | UI 风格 | 有角色？ | shift 碾压点 |
|---|---|---|---|
| edict 17143★ | 宫廷暗色 web 看板（React） | ✅ 12 官僚角色 | **桌面级**（edict 只是 web）+ **不绑 OpenClaw** + **更简洁** |
| ekko-studio 11846★ | 功能堆栈（Vue3 + Electron） | ❌ | **有角色** + **有叙事** + **不复杂** |
| Paradev 16996★ | IDE 风格桌面 | ❌ agent 无名 | **有角色** + **好看** + **免费** |
| abtop 3891★ | 终端 TUI | ❌ | **Web UI** + **好看** + **有角色** |
| CCAM 1226★ | DevOps 仪表盘 | ❌ | **有角色** + **简单** + **好看** |

**shift 碾压公式** = edict 的戏剧人格 + Paradev 的执行力 + Open Island 的常驻性 + 第一个"好看"的前端

---

## 八、下一步

| 时点 | 做什么 |
|---|---|
| 现在 | 更新 docs/06-GPT-TASKS.md：T01 改为 `shift daemon` 最小可用版 |
| 现在 | 更新 README：定位改为 "safety belt for AI-generated code" |
| 12/5 | GPT 开始执行新的 T01 |
| 12/6 | 在真 repo 上 daemon 跑起来，开始收集数据 |
| 12/7 | 第一条推文："shift watched my agent commit 47 times yesterday. Found 3 bugs the agent didn't report." |

