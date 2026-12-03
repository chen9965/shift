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

## 并行模式与主程序对照（2026 年 12 月 3 日）

用户可以只交代一个目标。进入团队配置后，可以分别给总规划和各执行席位选具体模型，也可以直接把已经分好的工作交给不同模型。岗位、工作方法、模型和付费连接是四个不同的选择。一项任务可以由使用同一模型的多名员工承担，也可以由连接不同订阅或 API 的员工接力。此前以“打开仓库”起笔的研究示例只适用于已有项目。空白对话、普通目录和 Git 项目都有各自的入口。桌面主程序优先，项目方的公开基准对照和宣传沿用原有排期。[v6 产品定义](../GPT-MASTER-BRIEF.md) · [原有路由设计](28-ROUTING-SYSTEM.md) · [Gemini 研究](45-MARKET-RESEARCH.md) · [现行开发计划](47-DEVELOPMENT-PLAN.md)

### 调研覆盖

核对了用户提供的 v6 原包，内有 65 份 Markdown 和两份 JSON。附件与 F 盘副本的 SHA-256 一致。沿用第 44 号索引的 20 类、574 个唯一仓库，对 573 份原始 README 做了全文检索，又从维护者仓库补取了原索引缺少的 `davila7/claude-code-templates` README。两个直接相关分类共有 153 项，会话与并行 89 项、编排与任务流 64 项。跨分类另查模型路由、上下文、费用、审阅、技能及可视化。索引另列的 47 个产品主页也按原地址检查过，40 个取得页面标题，7 个收到访问限制、服务错误或未取得响应。另外复查原索引待核实的 16 个标识，从其中 12 个原仓库补取了提交和 README。Wit 的符号冲突预报与 agentdiff 的改动归属，分别补上派工前和合并后的证据。目录检索用于找线索，下表的行为以维护方源码、官方文档和已有运行记录为依据。[原始目录及范围](44-ECOSYSTEM-INDEX.md) · [补取的 README](https://github.com/davila7/claude-code-templates/blob/5b57a764fbbe0314fadfc33834c4e4df62b764a4/README.md) · [v6 逐文件记录](48-V6-SOURCE-REVIEW.md)

### 一个目标怎样变成一组能执行的任务

| 用户实际会遇到的事 | 在成熟实现中查到的做法 | Shift 应承接的操作 |
| --- | --- | --- |
| 给总规划一个目标，或者自己指定几个人及分工 | Orkas 的规划器一次请求返回负责人、子任务与前置任务。宿主校验负责人属于候选集合，依赖只能指向更早的任务，再写入任务板。Aider 把 architect 的方案交给可单选模型的 editor；oh-my-claudecode 有按岗位绑定模型的配置。 | 用户选择规划模型和自己愿意使用的执行模型。指名分工时直接派发。委托拆解时，显示拆出了什么、谁负责、先等什么；用户可修改。单项工作能直接交付时按单项执行。 [Orkas 规划器源码](https://github.com/Orkas-AI/Orkas/blob/737fd684ac385aede89d07434bf4c8a2c2ae0df1/src/main/features/group_chat/dispatch_planner.ts) · [Aider 模型交接源码](https://github.com/Aider-AI/aider/blob/5dc9490bb35f9729ef2c95d00a19ccd30c26339c/aider/coders/architect_coder.py) · [按岗位选模型](https://github.com/Yeachan-Heo/oh-my-claudecode/blob/a1ae209c28689111e35f71886a04f4ebf61d3188/README.md) |
| 选了同一家服务的两个模型，或同一模型有两个账户 | T3 的适配器把模型选择带入创建会话和发起回合，执行器另行报告能力、恢复及中断。OpenCode 的主代理与子代理有各自的模型、上下文及工具范围。 | 团队内各岗位显示连接名称和模型 ID。手动绑定保留在该次运行。选择自动分配时限定可用账户和模型，排队、换账户、切换按量计费是用户能够辨认的决定。 [T3 接口源码](https://github.com/pingdotgg/t3code/blob/3fa429150c7666e342d5b687df09b5f54dbaf652/packages/provider-core/src/server/ProviderAdapter.ts) · [OpenCode Agents](https://opencode.ai/docs/agents/) |
| 两人能同时开始，第三人要拿到前两人的结果 | Claude Code 团队使用共享任务清单，前置任务完成后解除阻塞，每个成员有自己的上下文。Daintree 把统筹者和独立工作树上的执行者分开。Ekko 的流程能明确表示交接和人工审批。 | 并行独立的分支，下游只接收需要的上游产物和验收要求。规划依赖和实际派发分别记录。批准、失败、取消和重试要归到对应节点，已交付的分支可继续复用。 [Claude Code 团队](https://code.claude.com/docs/en/agent-teams) · [Daintree](https://github.com/daintreehq/daintree) · [Ekko Studio](https://github.com/EKKOLearnAI/ekko-studio) · [LangGraph 持久化](https://docs.langchain.com/oss/python/langgraph/persistence) |
| 两个执行者都需要动代码 | Paradev 把并行修改分在独立工作树与分支，还能按具体代码行交回修改意见。独立工作树允许同时编辑，最终仍可能改到同一处。 | 对话和只读工作可以直接跑。写 Git 项目时从可追溯基线隔离，收回每人的补丁和检查。接受一份后重算其余候选，冲突交回具体作者；普通目录的重叠写入也要协调。 [Paradev](https://github.com/ParadevAI/Paradev) · [Claude Squad](https://github.com/smtg-ai/claude-squad) |
| 同时跑很多任务，只想知道哪里需要我 | Daintree 把需要注意的事项集中展示。Vibe Kanban 按执行进程过滤流。Pixel Agents 把真正发生的工具调用映射成角色动作。Claude HUD 展示工具、子代理和真实待办。 | 总览从目标进入，点一个人能看任务、具体模型、最近工具、进度和产物；等待用户的项直接打开相应审批。分支线来自真实派发或明确依赖。有人没上报进度时只显示已知状态。 [Daintree](https://github.com/daintreehq/daintree) · [Vibe Kanban 执行流](https://github.com/BloopAI/vibe-kanban/blob/85f224ca8c2b5789f9f0c3a0e0478407a143dad7/packages/web-core/src/shared/hooks/useExecutionProcesses.ts) · [Pixel Agents 事件解析](https://github.com/pixel-agents-hq/pixel-agents/blob/4dd14d612fd37d89ffbbc977959f572395c4eec8/server/src/transcriptParser.ts) · [Claude HUD](https://github.com/jarrodwatts/claude-hud) |
| 用小模型做大部分工作，同时关心交付质量和总耗时 | Aider 的编辑器接收架构师指令，并清空编辑器旧对话；RepoMap 用 token 预算选择相关定义与引用。ccusage 区分缓存读取、写入和模型用量。Git 与规则可以先做确定性检查，独立审阅器再处理候选改动。 | 每个执行者只拿目标、自己负责的范围、必要依赖和定位线索，可按需补读。先用 Git、类型检查、已有测试等取得证据；需要模型复核时才派给另一席位。按整项交付统计输入输出、缓存、失败返工、墙钟耗时和最终验收，保留计量来源。 [Aider 仓库地图](https://aider.chat/docs/repomap.html) · [ccusage](https://github.com/ccusage/ccusage) · [OpenCodeReview](https://github.com/alibaba/open-code-review) |
| 用户留在原来的 Codex 或 Claude Code，或者想聘一个有出处的员工 | DSH 保留可重放的会话记录，技能规范按需加载方法和资源。gstack、Matt Pocock Skills 给出了可检查的评审与 TDD 工序。roborev 将审阅发现带回开发过程。 | 同一条任务记录可以接回原工具的事件。已发生的外部变更能标记已审；Shift 的候选改动可以单独采纳。员工绑定方法作者、版本与实际执行模型，工作记录回到对应结果。 [DSH Agent](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/core/agent/README.md) · [Agent Skills 规范](https://agentskills.io/specification) · [gstack](https://github.com/garrytan/gstack) · [Matt Pocock Skills](https://github.com/mattpocock/skills) · [roborev](https://www.roborev.io/docs/) |

### 对照当前可运行的 Shift

核对基线为 Git 提交 `a65e969` 的桌面端、后端及安装包回执。读源码能确认入口和数据走向，原生窗口回执能确认特定操作是否走通。这两种证据各自保留。[桌面协议](49-DESKTOP-PROTOCOL.md) · [原生运行记录](51-PREVIEW-RECORD.md)

| 项目 | 已找到的实现或记录 | 还差什么 |
| --- | --- | --- |
| 独立工作台与外部辅助 | 空目录选择可跳过，已有无仓库两轮对话、普通目录文件、隔离补丁、外部会话导入与 Git 已审记录。当前模型选择器能将每轮的连接和模型 ID 送到相应端点。 | 两轮换模型的受控协议回执只证明路由。外部 Codex 与 Google 各有真实调用记录，Claude Code 的账户真实推理在既有预览记录中仍待验收。 [工作台入口](../desktop/src/App.vue) · [模型执行](../src/server/engine.ts) · [预览记录](51-PREVIEW-RECORD.md) |
| 组队、调度与恢复 | 并行页能启动一条会话，也能呈现运行器上报的子线程。已记录的两个子代理产生三个节点、两条派发边。SQLite 保存有序事件，单会话消息有请求去重。 | 需要持久保存同一目标下的规划席、执行席、依赖与产物；还要有真正派发、阻塞解除、取消单支和只重跑失败分支的桌面入口。旧 CLI 里的拆文件函数没有接入这条产品链路。 [桌面发送](../desktop/src/App.vue) · [会话运行器](../src/server/engine.ts) · [活动关系](../src/server/activity.ts) · [旧拆分原型](../src/core/split.ts) |
| 速度、完成度、费用 | 已能记录部分通道的 token、速率来源、实际计划项和账户额度。引擎收到执行结束就写入会话完成，应用补丁有独立记录。 | 团队看板需要区分执行结束、检查通过和用户采纳。任务总账应累加规划、执行、复核、失败重试及可取得的缓存用量。套餐窗口与按量货币分别计量，供应方缺报时保留未知。 [模型用量事件](../src/server/api-model.ts) · [技能工作记录](../src/server/market.ts) · [额度](../src/server/account.ts) |
| 上下文与本机性能 | API 适配器每轮重新构造已有对话和工具结果，历史工具输出每条最多取 10,000 个字符。并行页打开时桌面每 2.6 秒读取一次活动快照；后端已有活动变更通知。 | 子任务需要按职责供给上下文并复用已有产物，避免相同大段历史乘上工作人数。界面可以订阅已有活动事件，合并刷新，在重连时补快照。前一项影响模型输入成本，后一项影响本机 CPU、磁盘和刷新延迟，各自测量。 [请求历史](../src/server/api-model.ts) · [活动查询](../src/server/activity.ts) · [活动订阅](../src/server/index.ts) · [桌面刷新](../desktop/src/App.vue) |
| 审阅、员工与视觉 | 已有 Git 基线复查、应用回执、注册真实 GitHub 或本地技能的接口，以及两种作者方法交付的记录。DSH 空编辑器和插件发现路径、Google 窗口及可视化样本已有实物核对。 | 还缺跨员工的文件重叠提示、符号影响修补、团队独立复核和合并后复查。字体、图标、排版以最终 Windows 实拍验收。开放的技能源在用户选择后安装和派活。 [Git 与补丁](../src/server/git.ts) · [技能市场](../src/server/market.ts) · [桌面实物参考](50-DESKTOP-VISUAL-REFERENCES.md) |

原清单中的需求与规格、项目记忆、MCP、远端沙箱、手机审批、CI 回写、员工履历和可分享记录继续沿用上表之前的 18 个能力方向及其排期。当前主程序的并行验收用同一个目标贯穿：用户亲自选规划和执行模型，两项独立工作同时实际执行，一项依赖工作等到指定产物才启动；中途改派或失败重试能保住其他成果。最终可从总目标追到各次请求、耗时、用量与采纳记录。实际质量与交付成本从这些回执计算。[完整能力清单](43-ECOSYSTEM-CAPABILITIES.md) · [开发里程碑](47-DEVELOPMENT-PLAN.md) · [原有路由与成本口径](28-ROUTING-SYSTEM.md)
