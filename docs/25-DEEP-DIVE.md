# 25-DEEP-DIVE：10 个最高星 Agent 工具逐功能拆解（shift 竞品分析）

> 数据来源：各仓库 HEAD README，2026-12 抓取。星数为抓取时快照。
> 每个项目给出：全部功能 → 每功能工作原理 → README 写法可学点 → shift 应吸收项。

---

## 1. oh-my-claudecode（OMC，41k★）— 多智能体编排

### 全部功能

**编排模式（8 种）：**
1. **Team（推荐主形态）** — 阶段化流水线 `team-plan → team-prd → team-exec → team-verify → team-fix(循环)`，用 Claude Code 原生 agent teams（需 `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`），多个 Claude agent 共享一张任务表。
2. **omc team（CLI/tmux 版）** — 从终端用 tmux 生成真实 CLI worker pane：`omc team 2:codex "..."` / `2:gemini` / `2:antigravity` / `2:grok` / `2:cursor` / `1:claude`。worker 按需生成、任务完成即死（无空闲占用）。支持 `omc team status <id>` / `shutdown <id>` 管理。
3. **Tri-model advisor** — `/ask codex` + `/ask antigravity` 各跑一次评审，由 Claude 合成两份意见，一个命令覆盖"后端+UI"混合评审。
4. **Autopilot** — 单 lead agent 自治执行，`/autopilot "build a REST API..."` 或自然语言 `autopilot: ...`。支持 `--workflow <name>` 选择命名阶段档案（v1 只允许 4 种合法序列：`[ralplan,execution]`、`[ralplan,execution,ralph]`、`[ralplan,execution,qa]`、`[ralplan,execution,ralph,qa]`），档案配置在 `.claude/omc.jsonc`，仅 Linux + flock 支持。
5. **Execute** — 持久执行 + verify/fix 循环，从计划一路推进到可运行代码，禁止静默半成品。
6. **Verify** — 证据型完成判定：反复 diagnose/fix 直到 tests/build/lint/typecheck 目标全过。
7. **Claude Code /goal** — 桥接 Claude Code 原生跨轮目标循环（明确说明它不是 OMC 的证据账本，两者只用一个主循环权威）。
8. **Artifact-only Ultragoal** — 只写目标/检查点/证据工件不启动循环，用于交接、审计、循环运行时不可用场景。

**会话内快捷指令：** `/team`、`/autopilot`、`/execute`、`/ralph`（持久模式）、`/ralplan`（迭代规划共识）、`/deep-interview`、prompt 触发词 `deepsearch`（代码库搜索路由）、`ultrathink`（深推理）、`cancelomc/stopomc`（停止）。

**Deep Interview（苏格拉底式需求澄清）**：写代码前先问，暴露隐藏假设，按加权维度量化"需求清晰度"。

**19 个专科 agent + 智能路由**：架构/研究/设计/测试/数据分析各设 agent（含 tier 变体）；简单任务走 Haiku、复杂推理走 Opus，官方宣传省 30-50% token；附带 Model × Agent 兼容矩阵（premium/balanced/budget 三档预设）。

**Custom Skills 学习系统**：
- `/skillify` 从会话中提取可复用调试知识，过严格质量门槛生成 skill 文件；
- skill 带 `triggers: [关键词]` frontmatter，上下文匹配时**自动注入**，无需手动召回；
- 项目级 `.omc/skills/`（可提交共享、优先级高于用户级）与用户级 `~/.omc/skills/` 双层；
- 兼容读 `.claude/skills/` 与 `.agents/skills/` 的既有包；
- `/skill list|add|remove|edit|search` 管理命令。

**Provider Advisor（omc ask / /ask）**：调用本地 provider CLI（claude/codex/gemini/antigravity/grok/cursor/muse），输出 markdown 工件存到 `.omc/artifacts/ask/`；支持 `--agent-prompt critic/executor` 角色化调用。

**Autoresearch（有状态技能）**：`/deep-interview --autoresearch` 设定任务与评估器，然后有界单任务状态循环；每轮记评估 JSON + 决策日志，不通过继续跑，由显式 max-runtime 上限控制停止。旧的 `omc autoresearch` 已硬废弃为 shim。

**Rate Limit Wait**：`omc wait --start/--stop` 启动守护进程，检测 tmux 里的 Claude Code 会话，限流重置时自动恢复会话。

**HUD 状态栏**：实时编排指标（`omc hud` / `/oh-my-claudecode:hud setup`，preset 如 `focused`）。

**Lookout 预飞危险扫描**：`omc lookout scan --brief "..." [--json] [--strict]`——无人值守运行前扫描任务简报与工作区，输出 findings/severity；`--strict` 且有高危信号时退出码 1。

**Jev 校准决策**：外挂判断服务（环境变量启用），shadow（默认，只记录）/active（覆盖启发式，2s 超时降级）/off 三模式；判断点覆盖 skill 触发、模型路由、循环继续、上下文剪枝、任务 sizing、完成判定。零配置零外发。

**Stop 回调通知（Telegram/Discord/Slack）**：会话结束时发摘要并 @ 指定人（`omc config-stop-callback telegram --enable --token ... --tag-list ...`，支持 Discord role:/@here、Slack <!here> 等）。

**OpenClaw 集成**：把 6 类会话事件（session-start、stop、keyword-detector、ask-user-question、pre-tool-use、post-tool-use）转发到 OpenClaw gateway 触发自动化，带模板变量与回信频道配置。

**Five-hour limit guard**：可选工具，多会话共用一个订阅时，接近 5 小时限制时暂停工具调用、重置后恢复。

**多仓库工作区**：父目录放 `.omc-workspace` 标记，子仓库共享一个 `.omc/` 状态根；`OMC_STATE_DIR` 覆盖；worktree 删除会带走本地状态（文档明确警示）。

**摩擦报告**：`omc session friction report --since 24h` 汇总本地会话产物里的上下文膨胀与操作者摩擦信号，不打印原始 prompt。

**Agent SDK 面**：npm 包导出 `createOmcSession()` 等 TS helper，供 Node 程序走 `@anthropic-ai/claude-agent-sdk`。

### README 写法可学点
- 双面明确区分："Terminal CLI vs In-session skills" 一张表列出每能力两个入口的存在性，杜绝用户困惑。
- 敢于写"负空间"：明确列出"没有 VS Code 扩展""不要在 CI 用交互斜杠命令""/goal 不是证据账本""v1 故意排除什么"——诚实边界反而加分。
- 多语言 README（7 语言）、维护者/大使/贡献者表、Star History、Discord、多产品交叉导流（oh-my-codex、gajae-code、psmux）。
- 已知 npm 警告主动声明并给 issue 链接——消解疑虑。

### shift 应吸收
1. **Team 阶段化流水线 + verify/fix 循环**是最受欢迎的编排形态；shift 的执行层应做成 `plan → prd → exec → verify → fix(loop)` 且 verify 以"证据"而非"承诺"为准。
2. **`/ask` 多模型顾问 + Claude 合成**——低成本获得跨模型评审，shift 可内置。
3. **skillify / trigger 自动注入 skill**：从会话沉淀技能是长期粘性来源。
4. **lookout 预飞扫描**：无人值守前的风险扫描是安全与信任卖点。
5. **Rate-limit 自动恢复守护**：通宵运行刚需。
6. README 的"CLI vs 会话内命令"双栏表与"明确排除清单"写法直接抄。

---

## 2. agents（wshobson，43k★）— 跨 harness 的 plugin/agent/skill 大目录

### 全部功能
- **93 个 plugin**（91 本地 + 2 外部），含 **199 agents、185 skills、103 commands**，覆盖 Python/JS 开发、代码评审、测试、基础设施、安全扫描等域。plugin 是相关组件的分组容器（如 python-development = 3 agents + 16 skills + 1 scaffolding 命令）。
- **一次编写、七个 harness 运行**：Claude Code、OpenAI Codex CLI、Cursor、OpenCode、Antigravity CLI、GitHub Copilot、Pi。贡献者用 Claude Code plugin 格式（Markdown）写一份源文件，`tools/adapters/` 适配器生成各 harness 格式、映射模型别名（`opus/sonnet/haiku/fable/inherit` → 各家模型）、翻译工具权限；CI 自动再生、验证，并对 OpenCode/Antigravity/Pi 产物用其安装的 CLI 实测。
- **能力矩阵**（docs/harnesses.md）：每个 harness 支持什么组件/模型映射/工具权限/hooks/安装差异一目了然。
- **多安装路由**：plugin marketplace（Claude Code/Codex/Cursor）、skills-only 安装器（`gh skill install` / `npx skills add`，只装单个 skill 不带 agents/commands/hooks）、clone + `make install-opencode|antigravity|copilot|pi`。
- **质量评估三层**：结构/产物/文档校验（`make validate STRICT=1`）；`plugin-eval` 静态打分（无模型调用）；实验性 LLM judge 与 Monte Carlo 层（明确声明未对人标注验证）。
- **Verified 付费层**：部分 workflow 用确定性 judge 在固定测试集上跑多次/每 harness/每模型，发布置信区间，Claude Code 每次发版后重跑；免费目录保持 MIT，Verified 是维护者公司的付费调优产品。
- **Codex 8KB 预算处理**：生成副本把超长 skill body 拆进 reference 文件以适配预算。
- **外部记忆集成**（Pensyve，已停云转自托管，作为 marketplace 外部条目）。

### README 写法可学点
- "组件计数表"（93/199/185/103）给出规模可信度。
- 按"你用什么工具"组织安装路径，每条路线都有一行命令。
- 付费层与免费层关系讲清楚（MIT 保留 + Verified 独立收费），商业化模式值得抄。

### shift 应吸收
1. **单一 Markdown 源 + 适配器 + CI 生成多 harness 格式**——shift 若想跨 Claude Code/Codex/Cursor 分发，这是已验证的架构。
2. **plugin = agent+skill+command 的打包单位**；catalog 文档按任务域导航。
3. **plugin-eval 静态评分**可低成本做 shift 技能质量门。
4. **Verified（固定测试集 + 置信区间 + 发版重跑）**是差异化收费思路。

---

## 3. claude-hud（29k★）— Claude Code 实时 HUD

### 全部功能
- **默认两行状态栏**：
  - 行1：模型名、检测到的 provider 标签（`Bedrock`/`Vertex`/`MiniMax`）、项目路径、git 分支。
  - 行2：context 用量条（绿→黄→红渐进变色）+ 订阅方 rate limit（含 `resets in 1h 30m` 倒计时）。
- **可选行**：工具活动行（`◐ Edit: auth.ts | ✓ Read ×3 | ✓ Grep ×2`，运行中/已完成标记+计数）、agent 行（`◐ explore [haiku]: Finding auth code (2m 15s)`，子 agent 名+所用模型+当前动作+时长）、todo 行（`▸ Fix authentication bug (2/5)` 进度）。合计约一百个其他配置项。
- **自然语言配置/修复**：对 Claude 说或输 `/hud` + "show tool activity" / "the HUD is blank"，Claude 查选项、给预览、批准后保存；`/hud` 还能撤销上次更改、重放上次真实渲染以解释显示内容、对真 bug 生成脱敏报告（用户全文阅读后才提交）。
- **安全模型**：HUD 逻辑运行在锁死的 Node 进程——权限模型阻止其启动程序、读凭证、写自身数据目录以外；import fence 把 Node 网络模块与 globals 挡在外面（每改动都回归测试已发现的逃逸路径）；独立小文件跑固定的 git/jj/memory 命令；只读 stdin、会话 transcript、Claude 配置、当前目录 git/jj 元数据，不调未公开 API。`--extra-cmd` 视为任意代码执行，需 `CLAUDE_HUD_ALLOW_EXTRA_CMD=1`。
- **运维**：`/hud` 自动检测/安装 Node 22.18+；插件自动更新开关指引；`CLAUDE_HUD_DISABLE=1` 单会话关闭；支持 jj（Jujutsu）版本控制。

### README 写法可学点
- 开头一句话 + ASCII 预览图直接展示 UI，比截图更快传达。
- "Change It, Fix It, Report It" 三动词小节把自然语言配置、排障、报 bug 三个生命周期合并讲。
- 安全小节用具体机制（权限模型/import fence/独立命令文件）而非空话。

### shift 应吸收
1. **context 用量条 + rate limit 倒计时**是最强刚需组合，shift 状态栏必做。
2. **工具/agent/todo 三类可选活动行**——把不可见的编排可视化。
3. **自然语言改配置 + 预览确认 + 撤销**交互模式可直接搬。
4. 锁死进程 + import fence 的 HUD 安全设计文档值得参考（若 shift 也做 statusline）。

---

## 4. claude-code-router（CCR，38k★）— 本地模型网关与控制面

### 全部功能
- **一个稳定本地端点**（默认 `http://127.0.0.1:3456`）：Claude Code、Claude Design、Codex、Grok CLI、Kimi CLI、Kilo Code、OpenCode、Pi、ZCode、WorkBuddy 及兼容 API 客户端全部接它。
- **协议支持**：OpenAI Chat / Responses、Anthropic Messages、Gemini Generate Content / Interactions、OpenRouter、DeepSeek、SiliconFlow、Moonshot、Kimi Code、Mistral、Z.AI、Bailian + 自定义兼容 provider。
- **Provider 管理**：内置预设与自定义端点、协议探测、模型发现、连通性检查、本地登录导入（支持的 provider）、单 key 与**凭证池（key rotation）**。
- **路由引擎**：可搜索模型目录、面向任务选择的模型描述、**基于 header/body 的条件路由**、请求前缀、请求改写、重试、**有序 fallback 模型链**。
- **工具与扩展**：Fusion 模型（给无视觉模型加视觉）、ToolHub、内置浏览器自动化、Chrome 登录态导入、wrapper 与核心 gateway 插件、本地路由与虚拟模型。
- **访问与配额**：独立 CCR client key，可设过期时间与本地请求/ token / 图片限额。
- **可观测性**：请求/响应详情、解析出的 provider+model+凭证、状态、延迟、token、成本估算、工具调用、agent traces；Codex 桌面端还显示当前 provider 余额。
- **Agent Profiles**：为每个 agent 配模型覆盖、作用域、环境变量、CLI 与 App 启动入口、多实例工作流；Codex profile 可把原生图像生成/编辑路由到配置的 Images API provider。
- **AgentClaw**：经微信 iLink、企业微信、Slack、Discord、Telegram、LINE、飞书、钉钉做 agent 中继。
- **三种运行形态**：桌面 App（macOS Win Linux，Electron + better-sqlite3）、CLI（`npm i -g @musistudio/claude-code-router` → `ccr ui`，浏览器管理 UI 在 :3458）、Docker。

### README 写法可学点
- "为什么用" 五条 bullet 全是动词开头的管理痛点句式（Manage / Switch / Keep running / Add capabilities / See what happened）。
- ASCII 架构图（agents → router:3456 → provider）三行讲清拓扑。
- 核心能力用"领域表"（Agents/Providers/Models&routing/Tools/Access/Observability/AgentClaw）而非流水账。
- 本地化赞助表（支付宝/微信收款码）+ 大量 masked 赞助者——社区运营证据。

### shift 应吸收
1. **header/body 条件路由 + 有序 fallback + 凭证池**是模型网关的三件套；shift 若做模型层，照此设计。
2. **Fusion（给模型补能力）与虚拟模型**概念：能力缺失用工具层弥补而非换模型。
3. **请求级可观测性**（resolved provider/model/credential + 成本估算）是运维刚需。
4. **AgentClaw 式 IM 中继**：把 agent 接入国内 IM 是差异化点。

---

## 5. security-audit-skill（Cloudflare，81k★）— 六阶段审计 skill

### 全部功能（6 阶段流程）
1. **Reconnaissance**：映射架构、信任边界、输入面、既有证据与确定性覆盖，产出 `architecture.md` 与 `coverage-ledger.json`（覆盖账本）。
2. **Coverage-led hunting**：从账本单位分配**隔离的 hunter agent**，记录其检查项，用 coverage critic 找覆盖缺口。
3. **Candidate validation**：每个唯一候选交给一个**全新的 verifier，目标是被推翻**（adversarial validation：发现者永远不是验证者）。
4. **Structured output**：写 `confirmed` / `needs_validation` / `rejected` 三类记录到 `findings.json`，并对照 `report-schema.json` 校验。
5. **Independent record verification**：全新 agent 复核最终源码断言；实质性替换会再触发一次独立 verifier。
6. **Target-neutral reporting**：从已验证记录与覆盖账本派生 `REPORT.md`、`FINDINGS-DETAIL.md`、`NEEDS-VALIDATION.md`。

**机制细节：**
- 父 agent 在建账本后及每次账本更新后跑 `validate-coverage-ledger.cjs`；Phase 4 及 Phase 5 每次替换后跑 `validate-findings.cjs`（两个零依赖 Node 校验器，各有测试）。
- 判定语义严格区分：`confirmed` = 完整源码 trace + 有界的观测结果；`needs_validation` = 精确的未决事实 + 无严重度；`rejected` = 已被推翻的候选。
- **多轮累加**：同 repo 重跑复用先前账本定位缺口、重验变更源码、只把当前源码证据算作已覆盖（陈旧/未决不算）。
- **模式**：完整审计（直接审计/渗透请求）与 guidance 模式（安全问答）自动切换；输出目录默认 `~/security-audit-skill/<repo>/run-<N>`，只写入明确指定的 git-ignored 目录。
- **攻击类文件矩阵**（13 个 hunting 类文档）：核心+通配+显眼项、内存安全与二进制、AI/LLM（prompt 注入、agent/工具、输出处理）、Web 协议与认证、客户端侧（DOM 注入、消息信任、UI 伪装、原型污染）、供应链与发布、云与部署、RPC/序列化/队列/webhook/流、资源耗尽与可用性、数据隔离与生命周期（多租户/备份/迁移/删除恢复）、桌面/移动/本地 IPC、验证与报告（Phase 3-6）。
- **设计原则四条**：只确认已建立的边界失效；对抗式验证；严重度=可能性×影响（非清单偏离）；纵深防御缺口不是漏洞（A 层挡住则 B 层缺失只是加固项）。另附实测结论：单轮约能找到多轮总量的一半。

### README 写法可学点
- 六阶段编号列表每条都是"动作 + 产物"句式。
- 文件表逐个列出用途——skill 的组成透明可审计。
- "设计原则"小节把方法论显式化，是 skill 类项目的信任构建器。
- 引用官方博客（Build your own vulnerability harness）作为出身证明。

### shift 应吸收
1. **"发现者 ≠ 验证者" 对抗验证** + 三态判定（confirmed/needs_validation/rejected）是任何 shift 审查/评审模块可复用的最高价值模式。
2. **coverage ledger（覆盖账本）+ 零依赖确定性校验器**：把"做了什么"机器可验证化，天然适配 shift 的证据体系。
3. 多轮累加语义（stale 不算覆盖）值得用于 shift 的增量任务。
4. 严重度=可能性×影响原则可搬进 shift 的 finding 评级。

---

## 6. agentic-awesome-skills（AAS，50k★）— 3192+ skills 目录

### 全部功能
- **3192+ 个 `SKILL.md`**（registry-sync 头部标注：skills=3192, stars=50655），支持 Claude Code、Codex、Cursor、Gemini CLI 等。canonical 文件在 `skills/`，`CATALOG.md` 人读、`skills_index.json` 机器读。
- **AAS Core（agent-first 预览）**：Codex 或 Claude 检查项目并**自己挑选**精确 skill 集；只读 `compose_stack` 工具在内存里验证所选 ID 与结构；client 或 `aas` CLI 可持久化 `aas-stack.json` 及选择证据；`aas stack validate` 校验 manifest，`aas stack plan` 写不可变预览供人审。manifest 上限 128 skills；Core 不做排序推荐。
- **安装矩阵**：`gh skill preview/install`（带 `--agent` 10 种值：claude-code/cursor/gemini-cli/codex/antigravity2.0/antigravity-cli/github-copilot/kiro-cli/opencode/adal，`--dir` 自定义目录，`--pin` 版本）；npm 发布当前暂停（维护者账号被锁），主推 GitHub 直装。
- **13 个专科 plugin**：Web App Builder(10)、Product Design Studio(10)、Security Engineer(10)、Secure App Builder(9)、Documents & Presentations(9)、Data Analytics(10)、Agent & MCP Builder(10)、QA & Test Automation(10)、DevOps & Cloud(10)、Accessibility & Inclusive UX(8)、API Platform Builder(10)、SaaS Launch & Revenue(10)、AI Product & Evaluation Ops(10)——Claude Code 与 Codex 可装，兼容 Agent Plugins manifest。
- **Bundles & Workflows**：bundle 按角色/目标分组（Web Wizard、Security Engineer、OSS Maintainer）；workflow 给有序执行手册；有 `--risk/--category/--tags` 过滤器与 agent 过载恢复指南（装太多 skill 会撑爆上下文）。
- **Stable Skills Manifest v1**：`skills_index.json` + JSON Schema + 兼容镜像，供宿主集成做逐文件发现，与 `aas-stack.json` 分离；附 discovery contract 文档。
- **贡献流程**：skill 模板 + `npm run validate`；来源 PR 禁止混入生成 registry 产物；风险类内容要求人工逻辑与安全审查。
- **归属账本（attribution ledger）**：上百个上游来源逐条列出（官方平台仓库、社区集合、付费托管 skill 的来源），每条写明来源仓库、skill 名、许可证与使用限制——版权合规做得极细。

### README 写法可学点
- registry-sync 机器可读头（版本/skill 数/星数/更新时间）让 README 自报新鲜度。
- "结构有效性 ≠ 语义适配" 的 IMPORTANT 块：诚实声明自动化验证的边界。
- 致谢/归属是巨量条目但保持可折叠 + 分级（官方/社区），既合规又不淹没正文。

### shift 应吸收
1. **机器可读 skills_index.json + JSON Schema + discovery contract**——shift 的技能目录应同时服务人与宿主程序。
2. **AAS Core 的"agent 选技能 → 人审 plan → 应用"信任链**（compose_stack 只读验证 + 不可变预览）。
3. **13 个按域打包的 plugin**（每包 ~10 skills）是分发粒度的最优解。
4. **过载恢复指南**（skill 太多撑爆上下文 → 选择性激活）必须预写。
5. attribution ledger 模式：shift 引用第三方内容时逐条留许可与限制。

---

## 7. caveman（124k★）— 省 token 六件套

### 全部功能（"Six rocks, one install"）
1. **Say less（caveman voice）**：输出压缩语音。规则结构化：Answer first（`[thing][action][reason].[next step].`，无寒暄无 recap）；一句一义（基于航空维修手册受控英语 ASD-STE100：≤20 词、主动语态、一物一名）；`not/never/no/only` 与数字单位永不丢；**代码/命令/路径/错误逐字符原样**；无"me think"表演；安全警告、不可逆操作、用户困惑时恢复完整句子；**永不改写用户自己的 prompt**（Adobe 研究证明改用户 prompt 反而变差）。三档：`/caveman`（20 token vs 63）、`/ultracave`（14）、`/megacave`（文言文式 13）。
2. **Read less（输入压缩）**：在模型读之前压缩日志、代码、diff、JSON、CSV、文档、测试输出。5.0 新增 **trim-2**：一个 3.6MB 本地模型读你的提问，只保留每条工具结果中回答该问题的行——同字节同序，折叠处带验证摘要（0 errors/warnings、折叠符号区间、标题），代码/UI/SQL/HCL/diff 在修剪不明显更小时原样透传；说"continue"或请求全文审阅时保留全部。其余层：旧工具输出折叠（agent 每轮重发所有旧结果 → 折成头+错误+最佳行，且只在缓存数学划算时）、重复行折叠成引用、工具描述缩短+稳定排序+MCP 工具按需加载、provider 特技（Claude API key 时缓存系统提示/工具 1 小时并清旧 thinking；"continue" 轮降 effort；Gemini 纯工具循环轮降 thinking）。实测：32 任务 42.9% 更便宜、输入 token −16.3%、缓存写 −57.2%，32/32 通过，0 cache bust；原始输出全部落盘可随时取回（`caveman_retrieve`）。
3. **Auto（自动选模/选 effort）**：免费账号后模型选择器出现 Auto，每次提问由 caveman 决定模型与推理档。interim 数据：85 任务 0.46× Opus xhigh 成本（$3.59 vs $7.83），解题率 43.7% vs 44.3%（差距 ±7 分未决），时间减半。
4. **Blocks（code mode 脚本复用）**：agent 写脚本代替逐个工具调用（code mode）但每次重写浪费——Blocks 把脚本留在 repo、PR 时检查、下次递还。8 个预置块：`json-peek`/`jsonl-stats`/`test-summary`/`first-error`/`wait-for`/`grep-defs`/`http-json`/`replace-in-file`；agent 开始写已覆盖脚本时收到一行提示用 block，从不拒绝或改写命令；`caveman-blocks scan/init`（扫描你机器上 agent 这月重写了多少次脚本，脚本内容不出机器）。
5. **Waste fixes**：`caveman learn` 从磁盘上的 agent 历史排名 token 去向，`caveman learn implement` 逐 diff 应用修复；**Warm cache**：离开时保持 Anthropic prompt cache 温热（仅当历史显示你会按时回来），每次 warm 记录在 `caveman stats`。
6. **Browse**：`caveman browse <url>` 给 agent 返回压缩网页——200 行表格 121 tokens vs Playwright 快照 15,704（130×），整页 −14.9%。

**周边**：`/caveman-compress <file>` 压缩 CLAUDE.md 等记忆文件（4138 vs 6198 tokens，标题/代码块/路径完整，留备份）；`/caveman-commit`（一行 Conventional Commit）、`/caveman-review`（一行一发现 `L42: 🔴 null deref. Guard it.`）、`/caveman-stats`、`cavecrew`（caveman 语音子 agent）；六个工作模式 skill（`investigate-first`/`lean-build`/`surgical-patch`/`safe-refactor`/`migration`/`verify-and-stop`）；CLI：`caveman claude|codex|gemini|...`（30+ agent 包装）、`caveman status/on/off/trial/shrink/convert/stats/doctor`；`caveman trial` 对自己真实会话 A/B；像素模式（skill 以图片形式给模型读）；中间件包（TS/Python，接 Vercel AI SDK/LangChain/OpenAI/Anthropic 调用）；**Caveman Cloud**（自建 agent 的可观测性 + 自有任务 evals + Autopilot 提议更便宜改动并在 evals 通过后出 PR + 每个数字标注 measured/inferred/verified）。

### README 写法可学点
- 标题即梗（"why many token when few do trick"）+ 四指标格（42.9%/0.46×/397→76/1.4-2.4×）——数字先行。
- **第三方实验室证据放最前**（Adobe arXiv、JetBrains A/B、Elastic 复现）再放自家数据，"Outside labs first. Ours come with each rock below. Nothing rounded up. Red rows stay red."。
- **诚实数字小节**（HONEST-NUMBERS.md）：单任务 n=1、控制组 −2.5% 亏损行也保留在总计里、"cavemanning 你的 prompt 会变差所以不动你的 prompt"——负面发现变成设计原则。
- 每个数字标注 measured/inferred/verified。

### shift 应吸收
1. **Read less 的分层压缩架构**（本地小模型按提问裁剪工具输出 + 缓存数学门控 + 原件落盘可取回）是 shift 省 token 的完整蓝图；"不动用户 prompt"是红线。
2. **Blocks（脚本复用）**：Code mode 防重复写脚本是新且被 Purdue 量化（最高 9.57% 任务成本）的问题。
3. **Warm cache** 是廉价高感知的省钱细节。
4. **A/B trial 命令**让用户自证省钱，是最好的信任构建。
5. README 的第三方证据前置 + 诚实数字文化直接照搬。

---

## 8. impeccable（120k★）— 设计词汇表

### 全部功能
- **24 个命令（分四组）**：
  - **Steer**：`bolder`（放大安全设计）、`quieter`（收敛吵闹）、`distill`（删页面上不需要的）、`colorize`（给灰色界面加色）、`typeset`（修字体/层级/字号）、`layout`（修间距与节奏）、`animate`（加过渡与交互反馈）、`delight`（加个性）、`overdrive`（shader、spring 物理、滚动驱动）。
  - **Review**：`critique`（打分 UX 评审，按可用性启发式排序修什么）、`audit`（技术质量报告：无障碍/性能/主题/响应式，P0 阻塞→P3 打磨分级）。
  - **Finish**：`polish`（发布前最终打磨）、`harden`（错误/i18n/溢出/边缘）、`clarify`（重写不清楚文案）、`adapt`（屏幕尺寸与设备）、`optimize`（加载与渲染性能）、`onboard`（首跑流程与空状态）。
  - **Iterate live**：`live`（浏览器里选元素循环换变体）、`generate`（不手动选元素、按名生成变体）。
  - **Plan & setup**：`shape`（写码前规划 UX）、`init`（写 PRODUCT.md）、`document`（写 DESIGN.md）、`extract`（把重复模式抽进设计系统）。第 24 个 `craft` 是已弃用别名。
- **两个上下文文件**：`/impeccable init` 读代码、只问推断不出的（产品给谁用、要做什么、约束），写 `PRODUCT.md`，之后每个命令都读它；`/impeccable document` 把既有视觉系统写成 `DESIGN.md` 保持改动 on-brand。
- **62 条确定性 slop 检测规则**（无 LLM 无 API key）：flag Inter 滥用、紫蓝渐变、卡中卡、灰字彩底、圆角方块图标砖等典型 AI slop，及挤压 padding、跳级标题等质量问题。
- **检测器三种运行方式**：① agent 内 design hook（扫描 agent 每次改的 UI 文件并把发现交回给 agent——大多数 slop 在这里被抓）；② CI/终端 CLI：`npx impeccable detect src/|URL|--json|--github(Actions annotations)|--sarif(code scanning)|--list-rules|--report-unused-ignores`；exit 2=有发现、1=扫不了（日志标 `executionSuccessful:false` 防止被当干净扫描）；扫描渲染页时跑对比度/小字等需渲染的规则，本地背景图读像素判定白字近白底；③ Chrome 扩展在任意页面上叠发现。
- **Live mode**：起 dev server + overlay，选元素选方向热换变体，接受即写回源码；支持 Vite/Next/SvelteKit/Astro/Nuxt/纯 HTML。文案编辑走 `impeccable:manual-edit-validate` 脚本；无 chat agent 轮询时回落到 codex CLI（workspace-write 沙箱无网络）或 claude（acceptEdits）；`IMPECCABLE_LIVE_COPY_AGENT=chat|off` 控制。
- **品牌豁免机制**：`ignores add-value overused-font Inter --reason "Brand font"`；文件级注释豁免 `<!-- impeccable-disable overused-font: ... -->`；`--report-unused-ignores` 找出失效豁免让 CI 挂掉。
- **安装生态**：`npx impeccable install` 检测你的工具、装 hook（Codex/Grok/Hermes 需一次信任步骤）、支持 20+ 工具（含 DeepSeek Harness `.dsh/`、Muse 降级模式）；git submodule 整队锁定版本；manual copy 无 Node 表格；VS Code 扩展。
- **原生 app**：PRODUCT.md `## Platform: ios|android|adaptive` → 命令切到 HIG/Material 3，native audit 直读 SwiftUI/Compose/RN/Flutter 源码（detector/live 保持 web-only）。
- **Build path**：新落地页可选先生成高保真 comp 再照建（bolder/slower）或直接写码（lean/faster），存 `.impeccable/config.json`。
- `/impeccable doctor` 找过期上下文文件、未用设置、坏 hook；`/impeccable pin audit` 把常用命令固化为 `/audit` 快捷键；`.gitignore` 逐条给出；telemetry 匿名记录视觉方向选择（关掉则无 catalog 指导）。

### README 写法可学点
- 24 命令用语义动词而非功能罗列——词汇表本身即产品。
- "Without / With" 同一任务对比图（同模型同 brief）是最有力的价值证明。
- hook 会绕过模型审批的安全提示写得直白（"Hooks run outside model approval"）。
- 每个"Good to know"条目都对应一个真实用户会踩的坑。

### shift 应吸收
1. **语义化命令词汇表**（steer/review/finish 三类动词）是"给 agent 设计感"的正解：不是塞审美进 prompt，而是给可复用的动作词。
2. **PRODUCT.md / DESIGN.md 上下文文件模式**：一次性 init、处处读取——shift 可做 SHIFT.md/CONTEXT.md。
3. **62 条零 LLM 确定性规则 + hook 自动回扫**：规则引擎便宜、可靠、可 CI，比"评审 agent"更适合做第一道门。
4. **SARIF/GitHub code scanning 集成** + 失效豁免检查是工程化亮点。
5. live mode 的"浏览器选元素→变体→写回源码"交互是前端 agent 的差异化能力。

---

## 9. adhd（4.6k★）— 平行发散 ideation + 批评者剪枝

### 全部功能
- **两阶段循环 + 硬墙**：
  1. **Diverge**：选 N 个认知 frame，并行生成 N 个**完全隔离**的 agent 调用——每个只见问题 + 该 frame 的 vantage prompt + 禁止评估的系统提示；分支互不可见 → 消灭锚定（ToT 的缺陷是共享上下文让锚定跨分支存活，ADHD 视其为架构问题而非 prompting 问题）。
  2. **Focus**：独立 critic 调用（**机械分离的两次 LLM 调用 + 相反系统提示**，非同一 prompt 里承诺）：给每个 idea 打 `novelty/viability/fit` 三分、**flag traps 附一句理由**、按底层角度聚类、把 top-K 幸存者深化为带风险与第一步的草图。
- **15 个认知 frame**（文档化，可自造）：如 economic-incentive、async-control-surface、gamification、perceptual-distortion、collective-intelligence、redundancy-race 等；frame 选择机制有文档。
- **剪枝的具体实现**：critic 在 Focus 阶段完成——评分淘汰低分、陷阱标注在"诱人但坏"的想法消耗工程时间前拦住（README 例：反向流 token、"耐心 token 计费"被提前毙掉）、聚类去重同角度冗余、仅 top-K 进入深化——即"发散时零剪枝（保广度），聚焦时一次性硬剪"。
- **输出结构**：`shortlist` / `nonObviousPick`（基线从不会想到的选项，例："慢模型可能就是错的模型 → 立即中止+切到更便宜的 Haiku 类模型"）/ `traps` / `deepened` / `clusters`。
- **CLI/API**：`adhd "problem" --frames 3 --ideas 8 --top 2`；TS 库 `run({problem, framesPerRun, topK})` + `renderText(result)`；npm CLI/库/skill 三形态，`npx skills add UditAkhourii/adhd` 自动检测 ~50 个 agent（Claude Code/Cursor/Antigravity/Codex/Cline/Gemini CLI/Windsurf…）。
- **Eval 文化**：6 个开放工程问题 × 独立 LLM judge（怀疑派资深工程师 prompt，A/B 顺序随机化）：breadth 9 vs 4.83、novelty 7.83 vs 2.67、**trap detection 9.5 vs 1.83（5.2×）**、actionability 9.5 vs 6.5；6 题赢 5 题；第三方独立评审（成本 ~2.3× 时间 ~1.9× 输出）；外部研究评审公开为 issue。

### README 写法可学点
- "Side-by-side" 同题同模型对照（含全文可折叠 transcript）是 ideation 类工具的最佳展示法。
- 把方法写成 preprint + 官方文档站 + "vs CoT & ToT" 结构对比——方法论产品化的完整包装。
- 三大承重差异、frame vs persona 辨析——精确区分近邻概念。

### shift 应吸收
1. **generator/critic 机械分离 + 零共享上下文发散**：shift 的任何头脑风暴/方案设计阶段都该用它替代线性 CoT。
2. **trap 检测作为一等输出**（诱人但坏的想法 + 一句理由）——shift 的方案评审应强制列 traps。
3. `nonObviousPick` 输出位：把"基线想不到的选项"单独突出，是产品层面的差异化表达。
4. frame 库可扩展 + CLI 参数（--frames/--ideas/--top）是好的技能参数化范本。

---

## 10. ARIS（Auto-claude-code-research-in-sleep，20k★）— 睡觉时自动研究

### 全部功能
- **87+ 个 composable skill**（纯 Markdown，跨 Claude Code/Codex CLI/Cursor/Trae/Antigravity/Copilot CLI/OpenClaw/DeepSeek Harness），链成 13 条命名工作流：
  - **W1 `/idea-discovery`**：文献调研 → 头脑风暴 8-12 个想法 → 新颖性检查 → GPU 试点实验 → 排名报告；五阶段各需记录证据否则报 `BLOCKED`（不允许静默跳段）。
  - **W1.5 `/experiment-bridge`**：从计划实现实验、部署 GPU、收集结果；GPT 评审实验代码后才上 GPU；失败自动诊断（OOM/import/CUDA/NaN）重试最多 3 次；作业数 ≥10 自动切 `/experiment-queue`。
  - **W2 `/auto-review-loop`**：4 轮自主"评审→修→再评审"通宵循环，实测 5.0/10→7.5/10，期间跑了 20+ GPU 实验。
  - **W3 `/paper-writing`**：narrative → outline → 图 → LaTeX → PDF → 自动改进（4/10→8.5/10）；反幻觉引用（DBLP/CrossRef 实时抓 BibTeX 而非 LLM 生成）。
  - **W4 `/rebuttal`**：读所有评审意见→策略→草稿，三安全门（无捏造/不过度承诺/全覆盖），双输出（PASTE_READY.txt 精确字数 + rich md）。
  - **W5 `/resubmit-pipeline`**：跨会议纯文本改投（禁新实验/禁改 bib/禁覆盖旧投稿），5 层匿名检查 + 白名单编辑门。
  - **W6 `/paper-talk` + `/paper-poster-html`**：论文 → Beamer/PPTX + speaker notes + Q&A 准备；海报用 HTML/CSS 按会场真实印刷尺寸 + 测量门控。
  - **W7 `/proof-orchestrator`**：跨会话有状态证明战役 + GPT Pro 交接。
  - **Wiki / WM**：持久研究记忆 + `/meta-optimize` 自演化。
  - **/research-pipeline**：W1→1.5→2→3 全自动端到端；支持 targeted 模式（`— ref paper:` + `— base repo:`：读论文找弱点→克隆代码→生成针对性想法→实验→写论文）与 `/research-implement-feature`（spine first + 假设账本 + 跨家族 diff 审查）。
- **跨模型对抗评审（通宵运行的核心）**：executor（Claude，快而流）× reviewer（Codex GPT-6-Astra，xhigh 常规 / ultra 深度审计）——**评审者从"找错"开始而非打分**；单模型自评会陷入局部极小（对标 adversarial vs stochastic bandits：对抗式更难被游戏化），两模型是打破自博弈盲区的最小值（1→2 收益最大，2→4 递减）；同家族评审标 provisional；reviewer 可换 Gemini/Antigravity/Grok/Claude Code（MCP bridge）/Oracle Pro/manual（人贴给任意模型，bilingual 门禁）；`— difficulty: nightmare` 让 GPT 直接读 repo 找 Claude 藏不住的问题。
- **通宵可靠性机制**：
  - **watchdog**（tools/watchdog.py）：无人值守循环不再更新状态文件时写告警，只报告不重启带判定权的运行；
  - **iteration log**：连续两轮无新发现强制换方向，四轮叫人，跨模型 jury 仍决定结果是否够好；
  - **AUTO_PROCEED / human checkpoint**：检查点可全自动或逐个人批；
  - **ARIS-Monitor**：macOS 常驻置顶 widget，会话等审批时亮🔴；
  - 缺 `VENUE` 不再通宵死掉（想法/实验/分析/叙事与 venue 无关，跑完再补格式）。
- **反幻觉体系**：`verify_papers.py` 三层回退（arXiv batch→CrossRef DOI→Semantic Scholar 模糊标题），4 态状态（verified/unverified/**verify_pending**/error——瞬时故障不算幻觉）、30 天缓存、未验证论文保留并标 `[UNVERIFIED]`（保留优于静默删除）；`/citation-crosscheck` 双盲（一个读本地 .bib、一个重新网络抓取，确定性门逐字段 diff 出 MATCH/MINOR/MISMATCH xlsx）；`/integrity-forensics` 提交前把论文送 Anti-Autoresearch 敌意评审扫描（SHA-pinned、typed gate、hashed evidence）。
- **审计链**：`/experiment-audit`（代码完整性）→ `/result-to-claim`（科学性）→ `/paper-claim-audit`（报告层：全新零上下文 reviewer 对照原始结果文件查每个数字——抓四舍五入通胀/最佳 seed 挑选/配置不匹配）→ `/citation-audit`（存在性/元数据/语境三轴）；`/proof-checker`（20 类问题分类、反例红队、证明义务账本）；`/kill-argument`（两条线程：一条写最强 200 词拒稿备忘，另一条独立裁决每个拒稿点是否已被正文回答）。
- **运行时保证**：assurance ladder（draft/submission，submission 时三审计必跑、外部 verifier 非零退出阻塞 Final Report、SHA256 输入哈希防陈旧审计）；effort 轴 lite/balanced/max/beast 与 assurance 轴正交；reviewer trace 落盘 `.aris/traces/`（复核独立性）；fresh thread per review round（防 reviewer 偏置膨胀）；评审者永不看 fix 摘要。
- **记忆与自演化**：**Research Wiki**（papers/ideas/experiments/claims 四层 + 关系图，每层有确定性写入器 + 漂移检查；失败想法成为反重复记忆）；`/meta-optimize`（hooks 被动记录 skill 调用/失败/参数覆盖 → 分析 → 提 SKILL.md 改进提案，reviewer-gated + 用户批准）。
- **基建**：项目本地 symlink 安装（每 skill 一个符号链接 + manifest + 13 条安全规则，解决与 Superpowers 等共存碰撞）；`smart_update.sh` 只更安全 skill 并检出个人定制；选择性安装（`--groups/--skills/--exclude`）；ARIS-Code 独立 CLI（Rust，83 skills 内嵌，多 provider/本地模型/`/resume`/`/since`/输出折叠）；GPU 层（local/SSH `screen`/Vast.ai 自动租/Modal serverless/$30 免费档）；Feishu 通知三模式（off/push/interactive）；Zotero/Obsidian/DeepXiv/Exa/OpenAlex/Keenable/Firecrawl 文献源可选。
- **HERO 反过度防御**（姐妹项目）：~550 token 的 CLAUDE.md 块约束 agent 在 Hashing/Edge cases/Rubrics/Overbuild 四型上过度防守——限制它"提议"什么而非"寻找"什么；Goal Pulse 每 30 分钟双语提醒防摸鱼。

### README 写法可学点
- Score Progression 表（逐轮分数 + 发生了什么）是"自动循环有效"的最直接证据。
- 姊妹项目徽章矩阵（HERO/Anti-Autoresearch/Movie-Director/Monitor/EasyAIOffer）构成方法生态叙事。
- 双模型设计哲学用 bandit 理论一段话讲透——决策有理论依据。
- 16 个 inline 参数 + 14 个覆盖示例的可折叠参数表。

### shift 应吸收
1. **跨模型对抗评审 + "它只能驱动，不能赦免"（a loop can DRIVE, it cannot ACQUIT）**：自判只限执行完成度，质量/正确性判定永远给跨模型 jury——这是 shift 任何自动循环的安全底线。
2. **watchdog + iteration log**（静默死亡检测 + 空转检测自动换向）是通宵运行的最小可靠件。
3. **fresh thread per review + reviewer 不看 fix 摘要 + trace 落盘**三个防偏置细节。
4. Research Wiki 的"失败想法=反重复记忆"与确定性写入器。
5. effort 轴与 assurance 轴解耦设计（fast pipeline + 全审计合法）。
6. `— key: value` inline 参数覆盖语法比环境变量/配置文件更顺手。

---

## 横向总结：shift 的功能吸收优先级

| 优先级 | 来源 | 吸收项 |
|---|---|---|
| P0 | security-audit-skill | 对抗验证（发现者≠验证者）、三态判定、coverage ledger + 确定性校验器 |
| P0 | ARIS | 跨模型评审（loop 只 drive 不 acquit）、watchdog + iteration log（通宵可靠性） |
| P0 | caveman | Read less 分层压缩（本地模型按提问裁剪工具输出 + 原件落盘） |
| P1 | claude-hud | context 条 + rate limit 倒计时 + 工具/agent/todo 活动行 + 自然语言改配置 |
| P1 | OMC | Team 阶段化流水线、/ask 多模型顾问、skillify 自动注入、lookout 预飞扫描 |
| P1 | ARIS | Research Wiki、effort×assurance 双轴、inline 参数语法 |
| P2 | impeccable | PRODUCT/DESIGN 上下文文件、62 条零 LLM 规则 + hook 回扫、SARIF/CI |
| P2 | adhd | 发散-聚焦两阶段 + traps 一等输出 |
| P2 | caveman | Blocks 脚本复用、warm cache、A/B trial 命令 |
| P2 | agents | 单源 Markdown + 适配器 + CI 多 harness 分发、plugin-eval 静态评分 |
| P3 | CCR | header/body 条件路由 + fallback 链 + 凭证池（若 shift 做模型层） |
| P3 | AAS | skills_index.json + schema、按域打包 plugin、过载恢复指南 |
| P3 | OMC | rate-limit 自动恢复、IM 回调通知 |
| P3 | caveman | caveman voice（若要极致省 token，作为可选模式） |

**README 通用可学点（全部 10 个）：** ① 数字与第三方证据前置；② 诚实边界小节（排除清单/已知限制/负发现）；③ 机器可读元数据（registry-sync 头、index JSON）；④ 同题对照演示（Without/With、Baseline/ADHD）；⑤ 每个数字标注 measured/inferred/verified；⑥ 文件/命令逐条用途表；⑦ 双入口表（CLI vs 会话内）。
