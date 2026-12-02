# Shift 同类产品优势与实现清单

2026 年 12 月 2 日。本文把已有产品的做法转成 Shift 的用户能力与验收条件。第 44 号文档可按方向查当日发现的项目及维护方来源。用户指定的 T3 Code 和 DeepSeek Harness 是重要样本。终端工具、编辑器、独立 Harness、编排器、审阅工具、统计、角色技能、云代理与商业产品都有可吸收的做法。

## 首发开发体验

用户打开 Shift 就可以向 AI 交代目标并继续追问。普通目录可用来交付第一份文件，已有 Git 项目可用来定位问题和审阅补丁。工具的输出、错误与产物留在原会话，用户可以中途纠正方向。继续用原生 Codex 或 Claude Code 的人也可以查看其执行器提供的活动、用量与进度。[首版验收用例](47-DEVELOPMENT-PLAN.md)

### 让名人 Skill 成为可以派活的员工

员工名册为当前任务提供可选的工作方法。比如用 Garry Tan 的 gstack 做产品评审，或用 Matt Pocock 的 TDD 方法实现功能。每张卡都显示 AI 岗位、方法作者、来源、版本、许可证、模型、权限与订阅。[Garry Tan 的 gstack](https://github.com/garrytan/gstack) · [Matt Pocock 的 Skills](https://github.com/mattpocock/skills)

聘用后能把当前任务或其中一个步骤交给该员工。员工档案按开发任务显示补丁、采纳、返工与实际用量。用户解绑员工后仍可查到过去的交付。首版提供精选员工及导入来源，后续支持作者发布、团队共享和用户选择展示的贡献记录。

## 逐项进入产品的能力

M0 为契约与真实样例，M1 为 Windows 首个可用版本，M2 为并行和深入验证，M3 为跨工具扩展与团队协作，M4 为公开生态运营。每一行描述产品要做出的行为。一个方向有多种合理做法时，让用户选适合自己项目的做法。

| 方向 | 从维护方资料中吸收的长处 | Shift 的落点与验收 | 排期 |
| --- | --- | --- | --- |
| 自有 Harness | DSH 分开代理接口、模型循环、持久会话与工具事件。Pi 将模型、工具、上下文和扩展组合起来。[DSH Agent](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/core/agent/README.md) · [Pi](https://github.com/earendil-works/pi) | 用户一句话启动任务，模型读文件、提交补丁、报告工具失败。重启后能从持久事件重建记录。 | M0–M1 |
| 订阅与多种执行器 | T3 为不同 provider 提供能力描述，OpenCode 有连接选择和本地 Claude Agent 接入。Codex 能通过协议报告账号与可见额度。[T3 接口](https://github.com/pingdotgg/t3code/blob/main/packages/provider-core/src/server/ProviderAdapter.ts) · [OpenCode](https://opencode.ai/docs/providers/) | 用户为员工指定执行通道，派活前看清用哪个账户、何种计费方式，何时重置。额度变化后保留上下文，用户选下一步。 | M1–M2 |
| 已有工具旁的助手 | T3 对支持的 ACP provider 可导入原生会话。Codex 可只读会话信息，roborev 可按提交连续审阅。[T3 ACP](https://github.com/pingdotgg/t3code/blob/main/docs/user/providers-acp.md) · [Codex](https://developers.openai.com/codex/app-server/) · [roborev](https://www.roborev.io/docs/) | 继续在原工具操作，Shift 汇总 Git、获授权的官方事件和检查。只有 Git 证据时仅标仓库改动。外部已经落地的提交可标“已审”，独立候选补丁可“应用”，不会把同一补丁应用两次。 | M1–M2 |
| 任务、计划与验收 | Spec Kit、OpenSpec 把需求、方案、任务和变更联系起来。Orkas 在项目内保存目标与待办。[Spec Kit](https://github.com/github/spec-kit) · [OpenSpec](https://github.com/Fission-AI/OpenSpec) · [Orkas](https://github.com/Orkas-AI/Orkas) | 一个目标可拆成带验收条件的任务，派给员工并保留父任务。需求修改后能定位哪份实现和哪些检查需要复核。 | M1–M2 |
| 并行与任务依赖 | Emdash、Paradev、Claude Squad 分开工作区。Agent Orchestrator 把 CI 与评审意见交回任务，Gas Town 保留交接状态。[Emdash](https://github.com/generalaction/emdash) · [Paradev](https://github.com/ParadevAI/Paradev) · [Claude Squad](https://github.com/smtg-ai/claude-squad) · [Agent Orchestrator](https://github.com/OrchestratorInc/agent-orchestrator) · [Gas Town](https://github.com/gastownhall/gastown) | 支持单人、并行、前后依赖与接力。两人同时改同一文件时列出双方补丁，一份合入后重算另一份的基线。 | M1 独立工作区，M2 并行编排 |
| 多人设与可视工作流 | Ekko Studio 的多代理对话与可视流程、oh-my-claudecode 的团队编排、edict 的角色分工各解决一个环节。[Ekko Studio](https://github.com/EKKOLearnAI/ekko-studio) · [oh-my-claudecode](https://github.com/Yeachan-Heo/oh-my-claudecode) · [edict](https://github.com/cft0808/edict) | 员工可担任规划、实现或复核岗位。一条真实任务可查看交接、审批、重试及产物。工作流编辑后保留旧运行所用版本。 | M1 员工，M2 协作，M3 工作流编辑 |
| 会话、回放与接手 | DeepSeek Harness 的持久记录、LangGraph 的检查点、agent-deck 的会话分叉提供不同恢复方式。[DSH 包结构](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/README.md) · [LangGraph](https://github.com/langchain-ai/langgraph) · [agent-deck](https://github.com/asheshgoplani/agent-deck) | 关窗后重开可还原时间线。从已选节点分叉后能追到原运行，手动终止和服务异常有各自状态。 | M1 恢复，M2 分叉与回放 |
| 代码地图与影响修复 | Aider 按符号和引用组织仓库上下文。Serena、GitNexus 和 jcci 提供不同粒度的语言与依赖分析。[Aider 仓库地图](https://aider.chat/docs/repomap.html) · [Serena](https://github.com/oraios/serena) · [GitNexus](https://github.com/abhigyanpatwari/GitNexus) · [jcci](https://github.com/baikaishuipp/jcci) | 选择变更符号后显示受影响调用、证据路径、语言覆盖与未知项。用户可派发“修复这个漏改”，新补丁独立审阅。 | M2 先做 TS/JS，M3 扩语言 |
| 跨模型复核与合并 | roborev 跟踪开放问题，Hunk 以差异为中心，Daintree 保留上次阅读位置，阿里 open-code-review 将规则与模型审阅组合。[roborev](https://www.roborev.io/docs/) · [Hunk](https://github.com/modem-dev/hunk) · [Daintree](https://github.com/daintreehq/daintree) · [open-code-review](https://github.com/alibaba/open-code-review) | 同一补丁可发给独立审阅者，意见关联具体行、验证结果与反例。分歧、未完成、无发现各有状态，负责人保留采纳权。 | M1 真实差异，M2 独立复核 |
| 编辑、预览与交付 | Cline 把工具操作与人的授权放在同一流程。Zed 提供编辑器工作区，Emdash 提供差异、提交与 PR。Playwright 支持把真实应用行为作为验证材料。[Cline](https://github.com/cline/cline) · [Zed](https://github.com/zed-industries/zed) · [Emdash 差异页](https://emdash.com/docs/diff-view) · [Playwright](https://github.com/microsoft/playwright) | 可以从文件或浏览器预览指出具体问题，交回任务。报告分别列出模型声称完成、已运行检查、人工验收与 PR 状态。 | M1 文件差异，M2–M3 预览和 PR |
| 上下文、长期记忆与花费 | RepoMix 支持把仓库内容整理为模型输入，OpenViking 管理项目知识、资源与技能，Aider 做上下文选择。[RepoMix](https://github.com/yamadashy/repomix) · [OpenViking](https://github.com/volcengine/OpenViking) · [Aider](https://aider.chat/docs/repomap.html) | 用户可看本次带了哪些文件、何时压缩、哪些项目规则仍生效。记忆可追到原始决定、按项目编辑或删除。 | M1 发送范围，M2–M3 记忆与压缩 |
| 技能与工具生态 | Agent Skills 有可移植包规范，MCP Registry 提供工具发现机制。Matt Pocock、gstack 和 cc-haha 提供作者工作流或市场实例。[Agent Skills](https://agentskills.io/specification) · [MCP Registry](https://github.com/modelcontextprotocol/registry) · [cc-haha](https://github.com/NanmiCoder/cc-haha) | 从来源聘用员工，查看权限、版本与修改内容。升级后可回退，旧任务仍引用当时版本。可自行发布工作方法并注明作者。 | M1 精选与聘用，M3 扩展，M4 作者市场 |
| 运行环境与边界 | Git 工作区便于隔离补丁。OpenHands、Daytona、E2B 提供沙箱运行环境，Cline 让用户审阅高影响操作。[OpenHands](https://github.com/OpenHands/OpenHands) · [Daytona](https://github.com/daytonaio/daytona) · [E2B](https://github.com/e2b-dev/E2B) | 启动前说明文件与网络权限、执行位置。单任务取消只停止自己的工作，越界或冲突仍可查看证据。远程或容器运行按支持能力选择。 | M1 受限工具，M2–M3 可选环境 |
| 费用、健康与路由 | ccusage 按时段聚合用量，Codeburn 关联工具与项目，Claude HUD 展示原工具当前活动，CodexBar 提供额度窗口的呈现参考。[ccusage](https://ccusage.com/) · [Codeburn](https://github.com/getagentseal/codeburn) · [Claude HUD](https://github.com/jarrodwatts/claude-hud) · [CodexBar](https://github.com/steipete/CodexBar) | 用实际输出 token 数及对应生成用时计算 token/s，按待办事件显示各项状态与完成数。费用能追到员工、复核、重试和缓存。每个指标保留来源，按连接实际能力展示。 | M1 速度、任务进度与费用依据，M2 路由，M3 跨项目分析 |
| 运行工具与迭代调试 | DSH 为工具定义参数、输出和取消行为，Codex 把运行事件交给客户端呈现。[DSH 工具接口](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/core/tools/README.md) · [Codex app-server](https://developers.openai.com/codex/app-server/) | 用户可查看在什么目录运行了什么命令，看到实际输出与退出状态，随时中止。若检查失败，可以在同一会话依照错误继续修复，再查看更新后的差异。 | M1 |
| 桌面、键盘与通知 | T3、DSH、Google Antigravity、AX Studio、LobeHub 与用户提供的 DSH、Emil skills 共同作为实现参考。[Google 侧栏](https://antigravity.google/docs/side-panel) · [AX Studio](https://github.com/agentexecutor/studio) · [LobeHub](https://github.com/lobehub/lobehub) · [Emil 的 skills](https://github.com/emilkowalski/skills) | Gemini 负责前端。点一个工具事件就在旁边定位差异，键盘能完整操作，大列表保持行位置。托盘通知能跳回具体任务。 | M1 主工作台，M2 托盘和多任务 |
| 手机、远程与团队 | Paseo、Happy 让开发者离开主机后继续操作，Paradev 和 Orca 展示桌面与远端工作区，GitHub Copilot 支持在仓库工作流里跟踪代理。[Paseo](https://github.com/getpaseo/paseo) · [Happy](https://github.com/slopus/happy) · [Orca](https://github.com/stablyai/orca) · [GitHub 官方文档](https://docs.github.com/en/copilot/responsible-use/agents) | 手机查状态、看证据、批准或退回，桌面随后看到同一决定。明确显示运行在哪台主机，设备可单独撤销授权。 | M2 集成，M3 移动和远程 |
| 开发记录与分享 | Tokscale 提供用量统计与分享参考。[Tokscale](https://github.com/junhoyeo/tokscale) | 查看实际任务的用量、修改和采纳历史。后续从日常工作记录生成员工履历、团队 Wrapped 与可选分享，导出前可预览和隐去私有信息。 | M1 任务记录，M2 履历，M4 公共生态 |

## 承接 v6 中的其他成熟做法

- **团队监控。** 把桌面侧栏、菜单栏、HUD、终端跳转、全局搜索和多项目导航落在同一任务索引上。对应附件中的 abtop、open-vibe-island、CCAM、agent-deck、ccmanager、nodeterm、sheprd 与 tuios。验收时从系统通知进入一个任务，可以继续打开其原始工作区。
- **角色与创作者。** 对应附件中的 agency-agents、gstack、mattpocock/skills、设计类技能和中文专家角色包。员工既能在本产品内派工，也能导出可移植的技能配置。作者身份、技能来源、版本和可用权限分别记录。
- **编排与协作。** 对应附件中的 Orkas、Ekko Studio、Crystal、supacode、agent-farm、ruflo 与 oh-my-claudecode。覆盖看板、顺序或并行依赖、群组讨论、独立复核、审批、回放和定时任务。先让技能员工完成实战，之后开放通用流程编辑。
- **兼容、路由与成本。** 把附件中多入口、按任务选模型、上下文节省、状态栏与成本分析的用户价值落到官方连接器、项目配置和可解释的分配规则。套餐消耗、按量收费和估算分别呈现，用户能检查每次派工实际选择了什么。
- **影响修复与绩效。** 从文件或符号关联出发，列出可能的漏改，能把具体候选交给员工修复。按采纳、返工、回退、实际花费分析员工表现。计划中的夜班报告、周报和 Wrapped 都来自这些日常开发记录。

第 44 号文档中的长尾项目用来发现遗漏。新增一项优势时登记维护方出处、用户动作、适用执行器、实现版本与可检验的结果。遇到不同产品对同一问题有相反取舍时，保留两种可选能力并记录场景，例如在原工具继续工作或交给 Shift 执行、本地工作区或远端沙箱、按计划推进或每步人工批准。
