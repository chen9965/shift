# Shift v6 阅读记录与规划判断

2026 年 12 月 3 日。依据是用户提供的 `shift-package-v6.zip`。包中有 65 个 Markdown 文件和 2 个实验 JSON，共 1,389,590 字节解压正文，按 UTF-8 文本计 20,706 行。归档 SHA-256 为 `1fb0b435355662bf36468595c03f490685e3ec78461e22d980a96b5d2088b878`。下表的路径和行数均指压缩包里的版本。两份工作任务书在开发仓库中可能另有修订。

## 哪些结论决定本轮计划

| 问题 | 材料和判断 |
| --- | --- |
| 用户打开 Shift 要做什么 | 总任务书第 14–24 行给出了两个独立价值。用户能直接向一个或一队代理交代目标，也能继续使用原有 Harness，从 Shift 获得统计、漏改修复、复核和工作报告。 |
| Git 用在哪里 | 团队用 Git 管理 Shift 的源码、规划与版本。第 36 号文档第 65 行曾给具体任务契约设定必填仓库，Git 差异与 worktree 确实需要它。我在第 47 号评审稿里误把那条约束当成了产品的统一入口。现行稿允许直接提需求、在普通目录产出文件，以及在已有 Git 项目里审阅改动。 |
| 日常辅助有哪些可用信息 | 第 25 号文档第 106 行举了工具活动、子代理动作及已完成 2/5 项的待办例子。用户还明确点名生成速度。前端应能取得有来源的输出 token 数、生成区间、计划项状态和工具回执。已完成步骤数与最终任务是否验收通过分别记录。 |
| 哪些是设计参考 | 包内 41 份参考包括 11 份 DSH、17 份 Emil、7 份 Google AX、5 份 LobeHub、1 份 Onlook。DSH 说明人与代理怎样交互，Google AX Studio 提供工作台视觉参考，Emil 等材料具体解释响应速度、可中断性、信息层级和细节。Gemini 根据任务运用这些材料。 |
| 应当采用哪版桌面决策 | 第 36 号选择过浏览器优先，第 37 号调整为桌面优先，第 40 号取代 Tauri 方案并选定 Electron。前端仍采用 Vue 3，后端使用 Node。 |
| 两个市场亮点怎样理解 | “让名人当员工”是采用公开专业方法、能交付真实工作的技能角色。低价模型团队挑战强模型由项目方做市场研究并承担对照组开销。八模型 JSON 只覆盖一个缺陷，两个输出被标记为与修复相关。夜班 JSON 记录十二项已合入的工作。包内两份数据均没有同题强模型对照，尚不能给出优于强模型的结论。 |

## DeepSeek Harness 实物核对

在本机运行官方 `@deepseek-ai/dsh@0.2.2-rc.5` Web 版，以独立数据目录和一个普通空目录启动。关闭首次账号提示后，页面已有“默认工作区”“新会话”和中央输入框。直接输入目标后，发送按钮启用。整个过程没有手工选择工作目录，也没有连接 GitHub。已展开标准模式的预设菜单、访问权限和右侧工具栏。右侧可以按需打开工作区文件和终端。此次操作止于输入，未登录、选用计费模型或取得模型回复。[同版本官方首用场景](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.2-rc.5/apps/web/tests/default-workspace.e2e.ts)

同一标签的中文入门指南仍写首次需要手选目录。本机界面和维护者的首用测试均显示会建立默认工作区。待办面板源码根据已完成、进行中和待办项计数。它能作为 Shift 进度数据的参考，此次没有把它当作真实模型运行时的观测结果。[同版中文指南](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.2-rc.5/docs/user/guide/index.zh.md) · [待办面板实现](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.2-rc.5/packages/client/ui-conversation/src/client/skeleton/TodoPanel.tsx)

## 规划修正与已确认的分工

第 47 号原评审稿把一个适合测试 Git 的修复案例定为所有人的第一步，遗漏了总任务书的主要使用方式。Gemini 的早期文案也沿用了我给它的这个前提。现行计划已把 Git 的适用范围落实到相应的代码任务，并加入普通目录、新需求和外部工具辅助的独立验收。

用户确认由 Codex 负责总规划和全部后端，Gemini Carbon High 负责全部前端、市场调研与主要文案。开发期复用已有调研，优先把 Gemini 额度留给前端实现。宣传从实际可用的产品开始，项目方出资的模型对照按真实实验结果发布。[现行开发计划](47-DEVELOPMENT-PLAN.md)

## 根目录任务书及 README

| 压缩包内文件 | 行数 | 内容与用途 |
| --- | ---: | --- |
| `GPT-MASTER-BRIEF.md` | 241 | 第 14–24 行给出双重定位。主 Harness 里可以直接与 AI 工作，辅助层包含 complete、verify、stats 和 wrapped。第 63 行明确提到任务完成度。 |
| `GEMINI-BRIEF.md` | 460 | 开头把对话、实时任务卡和输入框交给 Gemini 设计。后半先写浏览器、再写 Tauri，末节改为 Electron，并要求长列表虚拟化。 |
| `README.md` | 200 | 记录早期 CLI 夜班工具的首页、命令、报表和 3.5 小时说法。它与桌面决策及两份原始记录对照阅读。 |

## 根目录汇编

| 压缩包内文件 | 行数 | 内容与用途 |
| --- | ---: | --- |
| `SHIFT-COMPLETE-PACKAGE.md` | 5160 | 由 12 个部分组成的汇编。定位、路由、技能、热度、架构和 Google UI 在分册也出现，单独比对后不把重印当新证据。 |

## 20 份产品与工程专题

| 压缩包内文件 | 行数 | 内容与用途 |
| --- | ---: | --- |
| `docs/20-POSITIONING-DECISION.md` | 407 | 前半论证 Git hook 和被动审阅，后半改为拥有自有 Harness 的代理团队工作台。保留一次提交触发审阅作为辅助用途。 |
| `docs/21-COMPLETE-PRODUCT.md` | 311 | 38 个项目按用量、审阅、工作区等能力归类。列出单人或团队工作、代理角色、可视进度、订阅连接和交叉复核。 |
| `docs/22-COMPETITOR-SYNTHESIS.md` | 166 | 将 61 个竞品归到 12 个能力方向，单列影响分析、漏改修复、完成率和跨工具统计，补充核心 Harness 的日常用途。 |
| `docs/23-SKILL-MARKET.md` | 268 | 角色结合公开技能、语气与决策方式。员工卡、雇用、派活、记忆、成本和绩效都指向真实任务及方法来源。 |
| `docs/24-HYPE-SYSTEM.md` | 368 | 列出 25 个传播设想，例如失败回放、述职和心跳图标。它们各有数据或事件依赖，构成候选清单。 |
| `docs/25-DEEP-DIVE.md` | 359 | 逐项拆了十个项目。Claude HUD 一节把工具、子代理活动和待办分成可观察行，说明每天使用的辅助功能该呈现什么。 |
| `docs/26-WRAPPED-GAMIFICATION.md` | 253 | 规定 Wrapped 的周期、数据、卡片、排行、成就和分享。记录成功率等指标的分母、参与范围与隐私选择。 |
| `docs/27-README-MASTERY.md` | 152 | 逐个比较八个项目的 README，强调首屏演示、短安装路径，以及给数字配样本和复现方法。 |
| `docs/28-ROUTING-SYSTEM.md` | 550 | 描述连接登记、配额、路由、预算、回退和费用账本。具体订阅渠道按官方授权能力落地，缺失的额度保留为未知。 |
| `docs/31-UI-REFERENCES.md` | 128 | 把熟悉的对话与会话操作、桌面产品的精细度和动效参考分别列出，提醒先看同类产品的实际操作。 |
| `docs/32-DESIGN-RULES.md` | 243 | 给 Gemini 的动效与视觉规则。高频键盘操作、状态反馈、中断、减少动态效果以及流式文本各有不同处理。 |
| `docs/33-HARNESS-ARCHITECTURE.md` | 961 | 对照八个项目的分层、调用和持久化。DSH 的即时模型片段与持久会话事件、宿主与客户端边界是后端参考。 |
| `docs/34-GOOGLE-UI.md` | 1042 | 比较 Material 3、AX Studio 与 Gemini CLI 的实际实现。对桌面工作台有用的是主题、状态层和组件取舍。 |
| `docs/35-TECH-DECISION-FINAL.md` | 293 | 汇总 Google AX Studio 的 Sanctuary 视觉规则和本地后端通信方案。桌面形态的结论随后经第 37、40 号修订。 |
| `docs/36-GPT-MASTER-PLAN.md` | 209 | 提供任务、执行器、事件、SQLite、取消恢复与采纳契约。第 65 行把 workspaceId 绑定已登记仓库，末段曾建议砍名人相关功能。 |
| `docs/37-DESKTOP-FIRST.md` | 324 | 把首发形态改为可双击启动的桌面应用，讨论托盘、通知、普通交互和大列表。文件开头已标明 Tauri 被后续决策替换。 |
| `docs/38-DESKTOP-MARKET.md` | 503 | 按发行包、活跃度、问题反馈和技术栈研究桌面产品。明确内存等关键词检索存在歧义，下载量与部分产品归类仍有缺口。 |
| `docs/39-HEAT-SOURCES.md` | 482 | 比较仓库增长、社区讨论、可复述钩子、安装摩擦和可验证数字，区分不同平台的热度信号。 |
| `docs/40-ELECTRON-DECISION.md` | 196 | 明确选 Electron、Node、Vue 和 electron-builder。对话、日志与差异等长列表使用虚拟滚动，包体是工程目标。 |
| `docs/41-HEAT-ASSETS.md` | 232 | 列出可复现夜班报告、桌面安装、传播主张与对照数字。将文案数字逐项回查两个实验文件。 |

## DeepSeek Harness 原始参考

| 压缩包内文件 | 行数 | 内容与用途 |
| --- | ---: | --- |
| `docs/_ui-ref/dsh-agent-lifecycle.md` | 93 | 按 turn 和 step 串起用户输入、模型消息、工具与取消。说明即时通知和进入会话历史的事实怎样区分。 |
| `docs/_ui-ref/dsh-architecture.md` | 178 | 描述 Cordis、profiles、启动、能力接口和会话日志。模型能看到的请求内容应可由持久记录还原。 |
| `docs/_ui-ref/dsh-skill-agent-experience.md` | 7 | 模型工具名、说明、参数和技能发现的入口。正文指向随安装版发放的 tool-design.md。 |
| `docs/_ui-ref/dsh-skill-cordis-styling-nitpicking.md` | 66 | Cordis 插件审查沿资源所属和释放顺序定位问题，重点检查进程单例、未撤销副作用和清理依赖提前释放。 |
| `docs/_ui-ref/dsh-skill-dsh-client-ui-ux.md` | 120 | 先找到布局、图标、组件几何与反馈各自的现有规则，再在整个页面检查对齐、焦点和平台窗口适配。 |
| `docs/_ui-ref/dsh-skill-dsh-official-plugin-artwork.md` | 31 | 官方插件图标与可选功能预览分开制作。首选已有设计资产，成品需要在实际尺寸及背景下检查。 |
| `docs/_ui-ref/dsh-skill-dsh-responsive-ui.md` | 62 | 窄屏先调整分配和换行，再决定省略或图标化，兼顾键盘、不同指针能力以及触屏提示的触发方式。 |
| `docs/_ui-ref/dsh-tool-execution-pipeline.md` | 67 | 梳理批量工具的解析、调度、授权、执行、取消和结果记录。界面卡片与模型看到的结果均可追溯。 |
| `docs/_ui-ref/dsh-ui-design-review-cases.md` | 446 | 用完整页面和模态框审查对齐、空间分组、密度、层级、控件状态、图标视觉中心及内外几何。 |
| `docs/_ui-ref/dsh-ui-radius.md` | 120 | 按控件身份选圆角，核对父子曲线、内边距、悬停层。菜单外缘和菜单项的半径有具体对照。 |
| `docs/_ui-ref/dsh-web-styling.md` | 61 | 说明主题、共享原语、语义色、指针能力和设置卡片的归属与复用方式，避免局部样式各自漂移。 |

## Emil 设计工程资料

| 压缩包内文件 | 行数 | 内容与用途 |
| --- | ---: | --- |
| `docs/_ui-ref/emil-animate.md` | 210 | 先判断是否需要动效，再确定目的、属性、时序和退出。可连续触发的交互要允许重定向。 |
| `docs/_ui-ref/emil-animation-performance.md` | 223 | 从帧预算区分布局、绘制、合成及主线程拥塞，并分析继承 CSS 变量与按帧更新组件状态的开销。 |
| `docs/_ui-ref/emil-animation-vocabulary.md` | 180 | 把模糊的动效描述对应到进入、退出、缓动、过渡与物理反馈术语，供评审交流。 |
| `docs/_ui-ref/emil-apple-design.md` | 288 | 从手指跟踪、速度交接、连续响应和可中断性解释手感，还覆盖降动效与排版。 |
| `docs/_ui-ref/emil-ask-emil.md` | 73 | Emil 技能的导航表。根据打样、实现、组间编排、性能诊断或复审选择相应方法。 |
| `docs/_ui-ref/emil-break-ui.md` | 178 | 利用长名称、缺失内容、极端数字和窄视口暴露真实布局问题，核对正常数据与压力数据。 |
| `docs/_ui-ref/emil-choreograph.md` | 171 | 按元素之间的关系安排并行、重叠与结束点，控制总时长，避免整页排队播放。 |
| `docs/_ui-ref/emil-emil-design-eng.md` | 685 | 从交互频率、弹簧、弹层原点、拖动、多指、可访问性和性能讲设计工程的实现判断。 |
| `docs/_ui-ref/emil-find-animation-opportunities.md` | 140 | 按触发频率和反馈作用寻找值得增加的动效，键盘高频操作与正在阅读的内容应保持稳定。 |
| `docs/_ui-ref/emil-gestures.md` | 114 | 拖动阶段跟随指针，释放后承接速度。按距离或速度决定收起，中途允许重新抓取。 |
| `docs/_ui-ref/emil-improve-animations.md` | 114 | 把现有动效的问题按影响排序，以源码位置和实际表现为依据形成修改计划。 |
| `docs/_ui-ref/emil-learn-taste.md` | 158 | 从用户的具体审美纠正归纳带原因、适用范围和项目取值的规则，并记录其依据。 |
| `docs/_ui-ref/emil-mobile-native.md` | 315 | 覆盖点击高亮、滚动、手势冲突、软键盘和系统安全区，按设备输入能力处理。 |
| `docs/_ui-ref/emil-pick-ui-library.md` | 87 | 按命令菜单、抽屉、通知、图表、数字变化与列表等任务选工具，所列库的框架兼容性需要另行核对。 |
| `docs/_ui-ref/emil-prototype.md` | 101 | 为同一交互准备有实质差异的选项，通过可切换的原型比较操作手感和代价。 |
| `docs/_ui-ref/emil-remove-animations.md` | 167 | 找出缺乏目的或妨碍操作的动效。删改时同时处理等待旧动效完成的依赖。 |
| `docs/_ui-ref/emil-review-animations.md` | 114 | 按用途、频率、时长、缓动、中断、合成与降动效等标准评审，并给出影响程度。 |

## Google AX 资料

| 压缩包内文件 | 行数 | 内容与用途 |
| --- | ---: | --- |
| `docs/_ui-ref/google-ax-AGENTS.md` | 77 | Google AX 自身的仓库协作说明。记录 Task、Workspace、Model、Gateway 和构建分层，作为参考材料。 |
| `docs/_ui-ref/google-ax-concepts.md` | 37 | 将 Task 定义为隔离执行单元，Workspace 提供复用的文件与工具配置，Model 独立描述提供方。 |
| `docs/_ui-ref/google-ax-DESIGN.md` | 81 | Google AX 控制面设计，描述 gRPC、PostgreSQL 文档与租约、按上游读取状态及不可变工作区。 |
| `docs/_ui-ref/google-ax-networking.md` | 33 | 集群用 atenet 路由和目标 actor 标头分发请求。此处描述 Google AX 的部署环境。 |
| `docs/_ui-ref/google-ax-observability.md` | 176 | 区分结构化日志、事件、指标、调用链与采样，避免把高基数任务 ID 当作指标标签。 |
| `docs/_ui-ref/google-ax-sandbox.md` | 60 | 说明来宾进程、探针、任务元数据、调试服务及出口凭据的边界，适用于理解隔离执行。 |
| `docs/_ui-ref/google-ax-session.md` | 35 | 会话 ID 把多次任务关联起来。历史与状态由使用它的应用保存，便于判断 Shift 需要自己持久化哪些内容。 |

## LobeHub 资料

| 压缩包内文件 | 行数 | 内容与用途 |
| --- | ---: | --- |
| `docs/_ui-ref/lobe-aesthetics.md` | 138 | 写明字号层级、视觉密度、强调色和常见模板化装饰的检查方式，关注每屏有意义的动作。 |
| `docs/_ui-ref/lobe-components.md` | 460 | 列出对话、表格、列表、控制台、菜单、确认、就地编辑等组件选型，并单独核对无障碍名称和窄屏滚动。 |
| `docs/_ui-ref/lobe-copy.md` | 61 | 动作、标题、空态、错误、确认文案应告诉用户能做什么。缺少数据和可恢复错误要有下一步。 |
| `docs/_ui-ref/lobe-craft.md` | 174 | 用排版、反馈、可访问性、图表和对比口径检验界面。数值差异需配可核实的基准与样本。 |
| `docs/_ui-ref/lobe-design.md` | 234 | 把视觉角色映射到主题 token，明确密度、状态色、暗色主题和缺失 token 的处理。 |

## Onlook 资料

| 压缩包内文件 | 行数 | 内容与用途 |
| --- | ---: | --- |
| `docs/_ui-ref/onlook-REGISTER.md` | 894 | 记录设计稿没有规定或平台有偏差时如何测量并登记选择。覆盖字体、半径、框选手柄、页签和聊天面板。 |

## 实验原始记录

| 压缩包内文件 | 行数 | 内容与用途 |
| --- | ---: | --- |
| `experiments/runs/model-compare-01.json` | 16 | 一个 debounce 缺陷的八条模型记录。两项 fix_relevant 为真，两项输出长度为零，token 含约六千系统提示基础量。 |
| `experiments/runs/night-01.json` | 153 | 一晚十二个 worker 的记录，十二项标记 merged。任务含指南、架构笔记、发布素材等，按该记录解读。 |
