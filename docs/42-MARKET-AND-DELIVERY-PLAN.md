# Shift 产品、市场与开发计划

2026 年 12 月 2 日 · 项目规划 · Windows 桌面首发

## 我们要做的产品

Shift 是一款与 Antigravity、Codex、DeepSeek Harness 同类的开源桌面 Agent Harness。用户可以直接把目标交给 AI，在会话里追问、改方向、要求返工或查看结果。需要处理文件时，可以使用普通目录，也可以关联一个已有 Git 项目。Shift 自身的代码和版本在 F 盘项目仓库中用 Git 管理。当前工程计划见[开发总计划评审稿](47-DEVELOPMENT-PLAN.md)。

例如，用户说“修好设置保存后重启丢失的问题”。Shift 可以找到配置读写逻辑，给出并实施修复，在用户选择运行回归检查时显示实际输出。用户检查补丁后若发现旧配置也要兼容，可以在原会话接着改。开发者可接入自己的订阅，让一个或多个代理做实际开发。继续用外部 Codex、Claude Code 等工具时，Shift 也能为该仓库提供差异、影响分析、复核和用量统计。

## 工作台里的专家 Skill

**让名人 Skill 成为你的 AI 员工。** 开发者可以直接开始编程，也可以在实际任务里聘用采用 Garry Tan 的 gstack 做产品评审的员工，或采用 Matt Pocock 的 TDD 方法做实现的员工。每张员工卡标明作者、Skill 来源与版本、实际执行模型和过往交付，选好后回到当前开发会话。[gstack](https://github.com/garrytan/gstack) · [Matt Pocock 的 Skills](https://github.com/mattpocock/skills)

## 市场与参考范围

调研从 v6 的项目与能力矩阵出发，并对照 Awesome ADE、Awesome CLI Coding Agents、Awesome Agent Product 三个公开目录，补充中文桌面产品、各模型服务商文档和公开的商业产品。有独特功能的小项目与热门项目同样纳入。第 43 号文档整理各方向已找到的优势、实现阶段和验收案例，第 44 号文档保留逐项目索引及证据深度。新增项目如有不同的能力，进入同一份产品路线。[Awesome ADE](https://github.com/kyrolabs/awesome-ade) · [Awesome CLI Coding Agents](https://github.com/bradAGI/awesome-cli-coding-agents) · [Awesome Agent Product](https://github.com/iamdin/awesome-agent-product)

本次发现 620 个 GitHub 仓库标识。归并更名、筛选领域并回查后，索引保留 20 个方向的 574 个仓库，其中 573 个取得维护方 README。另列 47 个带主页的产品线索，部分与仓库重合。索引里的长尾功能是检索线索，重点能力另行核对原始实现或官方产品文档。

T3 Code 当日约 8.7 万 GitHub 星。它把已有订阅、多个代理、可恢复的会话、工作区和从差异到 PR 的操作放在同一处。DeepSeek Harness 当日约 29 万星，其会话、模型循环、工具执行与持久事件各有清晰接口。T3 的 ProviderAdapter 将提供方能力和会话操作显式建模，DSH 会区分即时显示的模型片段与可以重放的持久记录。前者帮助 Shift 接入不同订阅和外部执行器，后者帮助 Shift 写好自己的执行内核。[T3 Code](https://github.com/pingdotgg/t3code) · [T3 适配接口](https://github.com/pingdotgg/t3code/blob/main/packages/provider-core/src/server/ProviderAdapter.ts) · [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) · [DSH Agent 设计](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/core/agent/README.md)

在桌面编排上，Emdash、Paradev、Daintree 和 cc-haha 已有成熟工作流。Daintree 会优先展示需要处理的任务，cc-haha 已把团队、差异、技能市场和远程访问放进一个产品。Shift 值得验证的体验是同一项任务能否跨执行器接手和审阅，并始终说清谁做了什么、用了哪份订阅、哪些改动最后进入了仓库。[Emdash](https://github.com/generalaction/emdash) · [Paradev](https://github.com/ParadevAI/Paradev) · [Daintree](https://github.com/daintreehq/daintree) · [cc-haha](https://github.com/NanmiCoder/cc-haha)

一项针对 203 名编码代理用户的研究记录了监督负担。问到什么能让他们授予更多自主权时，超过一半的回答涉及限定范围、看清过程或可以撤销。Vibe Kanban 有用户报告，目标分支删除后，差异视图反复重试。研究为产品方向提供需求线索，具体报告可以直接转成“基线消失时如何恢复”的验收案例。[研究原文](https://arxiv.org/abs/2611.10058) · [Vibe Kanban 用户报告](https://github.com/BloopAI/vibe-kanban/issues/2459)

### 项目方做的低成本模型对照研究

研究要回答的是，在什么开发任务上，多个便宜模型协作能以更低总成本达到或超过 GPT-5.5、Claude Fable 5.2 的结果。由项目团队用自己的研究账户和预算承担两边调用。研究选定相同仓库基线、任务、工具与验收口径，记录两边的补丁、通过情况、耗时以及包含重试和复核的完整费用。研究产物是对照报告，有实测依据的结论可用于市场传播。研究目前处于规划阶段。[GPT-5.5](https://developers.openai.com/api/docs/models/gpt-5.5) · [Claude Fable 5.2](https://platform.claude.com/docs/en/models/fable-5-2/whats-new-fable-5-2)

## 用户已有的订阅怎么接入

账户、套餐、凭据类型、执行方式、可用模型及可见用量分别记录。用户在 Shift 里可以给任务指定连接，并保存按角色或任务类型选连接的规则。服务商给出剩余额度、重置时间或实际用量时，附上来源和更新时间。接口没有返回的字段显示“未提供”。切换会改变服务商、数据接收方或计费方式时展示新选择，原任务和补丁保留。

| 用户的连接 | 在 Shift 里怎样用 | 接入依据 |
| --- | --- | --- |
| ChatGPT 个人订阅 | 首选面向开源应用的 Sign in with ChatGPT。合资格的 Plus/Pro 用户单独授权计划用量后，自有 Harness 可向受支持的 Responses API 发请求。已有 Codex 工作流另接官方 app-server。在本机生成的协议中已核对账号、额度、会话读取和任务中断方法。 | [开源应用接入实例](https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt) · [预览范围](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations) · [Codex app-server](https://developers.openai.com/codex/app-server/) |
| Google AI 订阅或 Gemini API | 订阅用户通过 Google 官方执行器登录，Shift 可作为 ACP 客户端启动轻量的 `agy acp`。如果用户为 Shift 配置已开通的 Gemini API，则走自有模型循环。派活时展示实际模型与思考档。Carbon 的官方 API 标识为 `gemini-4-carbon`，高思考为 `HIGH`。 | [Google ACP](https://antigravity.google/docs/ide/extensions/acp) · [Carbon 接入范围](https://blog.google/innovation-and-ai/technology/developers-tools/gemini-4-carbon-developers/) · [模型参数](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/start/get-started-with-gemini-4) |
| Claude 订阅或 Anthropic API | 用户自己登录原版 Claude Code，Shift 用官方执行器承接它的任务和结果。Shift 自有循环使用用户的 Anthropic API 或受支持云凭据。两种执行方式在连接页和派活时始终可见。 | [Anthropic 集成与认证说明](https://code.claude.com/docs/en/legal-and-compliance) · [OpenCode 的同类接入实例](https://opencode.ai/docs/providers/) |
| 其他服务与本地模型 | 连接器声明能力与认证方式，逐家验证。支持的官方 API 可进入原生循环，支持 ACP 的执行器通过协议进入编排。连接测试需返回真实模型与一项实际操作，服务商变化后可独立更新连接器。 | [Agent Client Protocol](https://agentclientprotocol.com/) · [T3 的 ACP 工作流](https://github.com/pingdotgg/t3code/blob/main/docs/user/providers-acp.md) |

开发 Shift 使用的 Google 账号与开源用户的授权是两项独立工作。本轮通过官方轻量命令行，实际以 `gemini-4-carbon-high` 和 `--effort high` 取得三份成功的前端规划回复。前一次短超时后沿原会话恢复。沿用现有账户额度，思考档只作用于模型请求。[Google 命令行模型选择](https://antigravity.google/docs/cli/headless/) · [思考档设置](https://antigravity.google/docs/cli/commands/effort)

## 项目分工

Gemini 已交付[市场调研与产品设计映射](45-MARKET-RESEARCH.md)、[首发优先级与对照实验设计](46-MARKET-PRIORITIES.md)和一份以现有仓库修复为例的[早期中文文案](../marketing/copy/shift-overview.zh-CN.md)。该文案使用了旧任务书的入口设定，后续发布稿由 Gemini 按当前产品定位重写。调研中的对照实验仍待项目方出资实施。

**Codex 负责纯后端。** 范围包括本地服务、SQLite、模型与订阅连接器、外部会话采集、Git 工作区、任务调度、影响分析和复核执行。Codex 维护后端接口及事件契约，记录任务来源、执行账户、执行器、计费类型、事件序号、补丁基线、验证结果和人工决定。本机开发根目录为 `F:\aes\repos\shift`，项目依赖、临时文件与交付物均使用 F 盘。

**Gemini 4 Carbon High 负责市场调研、主要产品文案和全部前端。** 桌面界面的原型、Vue 3 渲染层、组件、视觉、动效、键盘操作、可访问性和前端修复都由 Gemini 交付。Gemini 使用 v6 原包、其中的前端简报与 skills，以及 DSH、LobeHub、Emil 和 AX Studio 的参考资料。Google 官方产品参考采用 Antigravity 的同屏侧栏及产物审阅。[Google 侧栏与概览](https://antigravity.google/docs/side-panel) · [Google 产物审阅](https://antigravity.google/docs/artifact-review) · [AX Studio](https://github.com/agentexecutor/studio)

Gemini 的前期提案给出了代码审阅的交互建议，包括点选事件定位差异，断连恢复后保留草稿、行位置与键盘焦点。后端确认补丁成功应用后才显示“已采纳”。这份提案适用于需要审阅代码的任务。后端 Git 工作区模块已开始实现任务恢复与改动识别，桌面端完整流程待联调。

当前前端任务书同时覆盖从零交代目标、处理普通文件和审阅已有 Git 项目。用户可在任务中选用 Skill。继续用外部 Harness 的人也可查看受支持的用量、生成速度和任务进度。对已写入分支的改动可以留下审阅记录，独立候选补丁可选择应用。

## 当前工程起点

v6 压缩包有 67 个条目，以规划、设计参考和两份实验 JSON 为主。初次盘点时核对了五份核心材料，当时与仓库副本一致。现行前端需求以仓库中的 `GEMINI-BRIEF.md` 为准。仓库有 MIT 许可证和 TypeScript 原型，包括 Git 工作区、范围检查、文件分配、代理调用构造和会话文件。此次源码检查没有找到可启动的 Electron/Vue 入口，也没有找到包配置所指的构建产物 `dist/cli.js`。

首批后端修正包括完整处理未跟踪新增文件、改名、删除及二进制改动。现有 `changedFiles` 在 Git 出错时返回空数组。服务将分别表示“读取失败”“确无改动”和“发现新增文件”。README 中的 240 次运行及 3.5 小时结论需要可复现的原始记录，现有 v6 两份实验 JSON 不足以支持对外使用这些数字。

## 开发顺序与可交付结果

首轮 Windows 试制估算为四至六周，按正式开工时间计算。首版验收覆盖直接对话、普通目录交付和已有 Git 项目审阅。桌面关闭、进程退出、设备休眠和远端执行分别记录。本地夜班需要主机保持唤醒。

| 阶段 | 用户得到什么 | 验收 |
| --- | --- | --- |
| M0 · 第一周 | Codex 定义会话、可选文件上下文、模型连接和工具事件。Gemini 建立桌面会话交互。 | 从没有仓库的新想法开始交互并继续追问，能得到真实模型回复。普通文件夹可用于创建文件，Git 项目可用于审阅差异。 |
| M1 · 第二至六周，首个可用桌面版 | 自有执行循环能读写文件、调用工具、处理失败与后续指令，支持中止和恢复。接入用户选定的订阅，提供可选的名人 Skill 员工和外部工具辅助。优先接通 ChatGPT 授权与 Google 运行器，Claude 外部辅助纳入同版兼容检查。 | 从零做出一个可继续修改的产物，也能在已有仓库中修复问题、审阅补丁。关闭重开可找到原会话和工具结果。继续用原工具时可按其公开能力取得用量与任务进度。 |
| M2 · 多代理与代码审阅 | 让 2–4 个角色按计划与技能协作，每项有独立工作区与预算。补齐各首批服务商的可用连接方式、外部会话导入和回链，交付任务依赖、跨分支重叠、TS/JS 影响清单、第二模型复核、PR/CI 与次晨报告。 | 同一晚有正常、越界和基线变化三份结果。每个提示可定位到文件、符号、日志或检查结果。应用第一份后重新核对其他任务。 |
| M3 · 扩展、工作流与多端协作 | 交付版本化 Skills/MCP、角色预设、项目记忆、更多语言、可视化流程、远端运行、桌面通知与移动接手。支持把修复建议交回原任务。 | 更换执行器后仍保留任务、角色、权限和证据。丢失设备可撤销连接，重复通知不导致同一操作执行两次。 |
| M4 · 开放生态与团队运营 | 开放技能发布、来源与版本、团队共享、可配置路由、使用与采纳统计、Wrapped、可选择的分享和排行。 | 下载源码可运行核心流程。能解释每个统计的分母和数据来源，导出前可预览并移除私密内容。 |

## 首轮验证与开源发布

计划邀请 6 名开发者各带一个真实目标，观察从提出需求到交付的实际操作，覆盖没有现成项目及已有项目的情况。记录能否得到可用产物、在原会话继续修改，以及 14 天内是否主动把第二个任务交给 Shift。选择专家 Skill 的用户另记录所用方法和实际交付物。仍使用外部编码工具的用户另行验证用量、进度、影响提示和差异审阅。这些是试用安排，尚未取得试用结果。

首个开源预览沿用 MIT，随源码提供 Windows 安装包、可重现的示例仓库、真实运行录像、模型接入说明及第三方材料署名。复用源码、字体、图标或技能前逐项核对许可。用户资料、账号标识与私有仓库内容由用户决定是否分享。
