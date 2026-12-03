# Shift 桌面首版的视觉与并行工作参考

## 本机发行物

| 发行物 | 可重复定位的渲染范围 |
| --- | --- |
| Antigravity 2.37.0 | Electron 的 app.asar SHA-256 为 7781b2aa00300902a2a3e2e5f6722eedc32216c290f426b47b767c7ce8c08e5f。工作台随 resources/bin/language_server.exe 分发，SHA-256 为 777e6d1cce5c93a9802d6dd47d708e330bbe1526cbc0b6a57db2b3cc0bf3023c。内嵌 ZIP 位于十进制字节区间 [189077534,195379319)，含 548 项。以下 CSS 行号对应 compiled_tailwind.css（fdcd95784ac0bf289fe1cbf8c722e83e40fdfe726bf840471b566c57a52c242b），JS 字节对应 main.js（110e74988a8684d678b77d2bdea5ac2c49da0759a1cf051761ad05000af613a6）。REA 壳层分析 ID 为 ev_76f62124fdc4bab2c2cad27918725493e6e67d966b2f17f76891ac0f0eb9fc9f。 |
| Gemini Windows 1.21.1 | 正式版 resources/app.asar SHA-256 为 81f441b2d7e9272c758f1cf160bce13983a513b05352757f8fc4044d0967e138。逐项检查了 13 份本地 HTML、348 条 CSS 规则、24 个内联 SVG 和七份字体。设置、顶栏、搜索和语音胶囊由本地资源渲染，主聊天区加载线上页面。REA 记录 ev_45596f19d463bfda4388701e1d10430e9ed4806bb758f1230a210651965ede23 保留了一个解包原生模块的完整性差异，视觉参数取自直接解出的对应成员。 |

| 研究对象 | 安装包中的实现 | Shift 首版可采用的做法 |
| --- | --- | --- |
| 字体 | Antigravity 在 CSS 12307 附近提供系统、Inter、Google Sans 三种模式。Google Sans Flex 正文字重 350/450/550/650，宽轴 92，标题宽轴 100。代码走独立字族。Gemini 的 assets/fonts/fonts.css 有 Google Sans 400/500/600/700 与 Text 400/500/700，七份文件都缺“中、对、话、任、务”等字。 | 用可分发的拉丁字族和明确的中文回落。Windows 可用 Microsoft YaHei UI，文件名、差异和计量使用等宽数字。用真实中文字串检查截断与基线。 |
| 图标 | Antigravity 的图标解析器在 JS 字节 2901404，currentColor SVG 默认 16px，标题工具 18px，模型箭头等 14px。侧栏随 aria-expanded 切换实心与轮廓。Gemini 顶栏 18px 图形置于 28px 热区，搜索 20px 图形置于 32px 热区，2px 焦点环。 | 按层级分图形尺寸与命中面积。状态变化同时改变轮廓或显式文字。Shift 使用自有标识和许可明确的图标。 |
| 输入与材质 | Antigravity 的 data-visible 浮动输入栏，JS 10341036、CSS 13610 起，底部中心为原点，入场位移 10px 和缩放 .95，透明度 200ms、变换 240ms，退场 100/120ms，曲线 cubic-bezier(.23,1,.32,1)。CSS 13581 为输入卡关闭背景滤镜，同色 4px 外沿外再加细边、内高光和双层柔影。 | 让编辑区保持稳定和清晰。短距离位移服务于出现与收回，光标、输入和流式文字优先。 |
| 菜单与面板 | Antigravity 模型菜单 150ms、8px 定向偏移、单轴 .95，曲线 cubic-bezier(.16,1,.3,1)。浮层按场景用 blur(20px) saturate(1.6)，快速选择器为 40px/1.8。概览面板 400ms，部分侧面板 500ms，拖拽时取消过渡。Gemini 的 settings.html 底幕 8px 模糊和 150ms 淡入，卡片 250ms 从 .96、下方 6px 进入，圆角 28px。 | 把透明材质放在临时浮层，保留不透明配色。模型选择以锚点弹出、Esc 关闭并恢复焦点。减少动态设置最终覆盖动画。 |
| 特殊后处理 | Antigravity 迎新 canvas 做两遍 WebGL，包括低分辨率噪声、7 CSS px 半调及颗粒，限制 DPR≤2。语音边缘渐隐由麦克风或扬声器音量驱动。Gemini 180×52 语音胶囊声明 28px 背景模糊，最终透底表现还依赖窗口合成。 | 给有实际状态的控件分配局部反馈。聊天阅读区与差异区以清晰文本为主，等待态只在工作实际进行时活动。 |

本机交互也核对了两项。Antigravity 的 Ctrl+/ 打开当前模型选择菜单，Esc 关闭并保留原选择。Gemini 收起和展开侧栏期间，上传与工具及当前对话操作持续可用。时长取自安装包声明，操作记录能证明控件状态转换。

## 首屏与并行工作

本机运行 DeepSeek Harness 0.2.2-rc.5，在 1240×820 的窗口关闭预览说明和账号提示后，新会话编辑区的顶部在 y=411，宽 708 像素。编辑器位于对话列中央。维护方的布局让同一个编辑器在开始对话后停靠底部，工作区和工具通过旁边的控件选择。Shift 的首屏验收从空数据目录启动，在编辑器输入并发送第一条消息，检查焦点和位置变化。[同版会话布局](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.2-rc.5/packages/client/ui-conversation/src/client/skeleton/ConversationRoot.module.css)

主对话的分工链接和页头按钮展开右侧并行面板。看板显示按时间排列的任务分配和交付，成员页保留真实模型及当前会话，任务详情显示当前工具和待审批动作。选中一个代理应回到对应会话。仅当运行器报告父子调用或交接时才绘制对应的连接。单人、已结束和首次空白状态各自可以使用。

2026 年 12 月 3 日核对维护方仓库及源码。星数为该次 GitHub API 读取值。

| 参考项目 | 可复用的经验及源码 |
| --- | --- |
| Pixel Agents，10,512 星，MIT | 将实际工具事件映射到角色正在使用的工具与等待审批气泡。角色、岗位或员工头像可以增强辨识度。用量、动作和等待状态由后端事实驱动。[会话事件解析](https://github.com/pixel-agents-hq/pixel-agents/blob/4dd14d612fd37d89ffbbc977959f572395c4eec8/server/src/transcriptParser.ts) · [角色状态和气泡](https://github.com/pixel-agents-hq/pixel-agents/blob/4dd14d612fd37d89ffbbc977959f572395c4eec8/webview-ui/src/office/engine/officeState.ts) |
| Vibe Kanban，28,891 星，Apache-2.0 | 每个会话订阅自己的执行进程，切换到另一个会话时过滤滞留帧。Shift 的订阅以 sessionId 和持久化 seq 为准。[执行流实现](https://github.com/BloopAI/vibe-kanban/blob/85f224ca8c2b5789f9f0c3a0e0478407a143dad7/packages/web-core/src/shared/hooks/useExecutionProcesses.ts) |
| Emdash，6,333 星，Apache-2.0 | 侧栏以任务为单位揭示代理状态及相对时间。状态需要就近关联到工作本身。[任务栏 Agent 状态](https://github.com/generalaction/emdash/blob/b04d6b0f0c0b3488dc56cb24eabbd4e5723cd251/apps/emdash-desktop/src/core/features/workbench/browser/sidebar/task-sidebar-agent-status.tsx) |
| xyflow，39,244 星，MIT | Vue 的节点与连线独立渲染。任务关系确实复杂时可复用其视口与边渲染机制。首版需要真实可点的参与者、状态和连接。[Vue 边渲染器](https://github.com/xyflow/xyflow/blob/510a0c407862637b4ee4e8c43ef17174e770fce0/packages/vue/src/container/EdgeRenderer/EdgeRenderer.vue) |

官方产品的字体、图标与原代码留在原安装位置或本机取证目录。Shift 以原创实现、已获许可的组件和第三方声明交付。

## 浏览、安装和使用技能

在 DeepSeek Harness 0.2.2-rc.5 的独立空配置中，从侧栏进入“插件”可以查看管理页、刷新和打开“添加插件”。添加对话框接受包名、GitHub 仓库或本地目录。在详情启用“自定义插件索引”并返回后，实机出现“已安装”和“发现”两个标签。首次打开“发现”显示“还没有插件索引”和“添加索引源”。维护说明还记录了有索引后如何查看版本、检查来源并确认安装。[DeepSeek Harness 同版插件市场设计记录](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.2-rc.5/.agents/notes/implemented/feature/2026-10-02-plugin-market-discover.zh.md)

在 Shift 中，用户可在编辑区直接开始工作，需要雇员工时再打开技能市场。搜索作者或技能，或者粘贴公开仓库地址，在详情查看方法、作者、源文件、版本和许可证，再决定是否安装。安装和派任务各自需要用户动作。已安装列表能停用、移除和查看工作记录。恢复历史会话时使用其原先绑定的版本。搜索结果展示上游给出的度量和来源，履历只列本机实际任务。

## 可随桌面包分发的 Google 字体与图标

Google Fonts 公开发布了 Google Sans Flex。项目的 `assets/fonts/google-sans-flex-latin.woff2` 取自 Google Fonts CSS2 返回的拉丁子集，368,704 字节，SHA-256 为 `a498006025b8f4b9ef40bba8ffc21865d156aae516b10d67a75f3fa97823c22d`。请求的光学字号轴为 9–72，宽度轴为 92–100，字重轴为 100–900。官方 OFL 1.1 许可保存在 `licenses/google-sans-flex-OFL.txt`。中文字形由设备上的中文界面字体提供。[Google Fonts 发行文件](https://github.com/google/fonts/tree/fa826bb2a3e26df8c1bee99351fc0d039aeed7d2/ofl/googlesansflex)

同目录的 `material-symbols-rounded-shift.woff2` 来自 Google Fonts 官方 Material Symbols Rounded 子集服务，光学尺寸 20，字重 400，填充轴范围 0–1。该文件 3,832 字节，SHA-256 为 `e44e738b32c3f52bd912243786862163c6a4d90b2c2137f5784f75741adc08b9`。Apache 2.0 许可保存在 `licenses/material-symbols-Apache-2.0.txt`。[Material Symbols 官方说明](https://developers.google.com/fonts/docs/material_symbols)


本轮使用 Craft Anything 0.6.1 的 core-text-read 读取安装包前端样式（CSS 13573–13600），并用 runtime-ui-read 读取本机 Antigravity 窗口的控件层级。并行运行中的主对话与侧面板位置对照 [Google 官方 Swarm 桌面截图](https://antigravity.google/assets/image/docs/swarm/swarm-app-board-v4.png)。
