# Shift 前端任务书（Gemini Carbon）

> Codex 负责项目总规划与全部后端。Gemini 负责前端的交互、视觉、实现与修订。以下是工程需求、实物参考与验收场景。

工作台上的文字取自操作、用户输入和实际运行状态。本文中的产品定位、验收任务和宣传素材仅供开发使用。首次打开的交付截图从安装包和全新的数据目录取得。历史任务和并行回放各自标明来源。

---

## 一、产品是什么

**Shift 是与 Antigravity、Codex、DeepSeek Harness 同类的开源桌面 Agent Harness。** 用户可以直接向一个或多个代理交代目标、追问和改方向。任务用到文件时可关联普通目录或已有项目。涉及 Git 时可审阅工作树、分支和补丁。

验收覆盖从零提出想法、在普通文件夹生成文件、在已有仓库修复问题三种情况。继续使用外部 Codex 或 Claude Code 的人也能查看其连接支持的生成速度、任务进度和用量。审阅代码时可以再关联仓库。名人 Skill 可在任务中选用。用户操作方式由 Gemini 参照实物和 v6 中的交互 skills 设计。

用户的模型连接服务于本人委托的任务。低成本团队与强模型的对照由项目方用独立研究账户和预算完成，交付物为市场研究报告。现行里程碑见[开发计划](docs/47-DEVELOPMENT-PLAN.md)。复用已有市场调研，将 Gemini Carbon High 的开发额度优先用于前端。产品可用之后，再请 Gemini 根据实际功能制作宣传文案。Shift 开发由 F 盘现有 Git 仓库管理，项目临时文件与交付物也放在 F 盘。

本机交付时，草稿直接写入 `F:\CodexWorkspaces\shift-gemini\drafts`，成稿写入本次指定的 F 盘项目路径。每完成一份先保存再继续。若 CLI 等待超时，调度端先用回执的 `conversation_id` 核对已有文件、会话中的写入记录和仍在执行的请求，找回已生成的版本。

两个身份：
1. **主应用**：像 Codex CLI / ChatGPT 那样的对话式工作台，但能同时调度多个 agent
2. **辅助层**：即使用户用自己的 Claude Code / Codex，shift 也能提供影响分析、跨模型验证、统计

---

## 二、要做哪些界面

| 界面 | 核心内容 |
|---|---|
| **主工作台** | 交代目标或继续工作、追问与纠正、观察代理进度及工具结果、查看生成速度。文件任务可查看实际产物，Git 项目可审阅差异与采纳。 |
| **Agent 团队** | 你的 agent 列表，每个有名字/头像/模型/战绩/权限，可雇佣/解雇/编辑 |
| **Skill 市场** | 名人 skill（Karpathy、mattpocock、Garry Tan…），可浏览/安装/评价 |
| **影响图** | 代码改动的依赖可视化：改了 A → B/C/D 受影响 → 哪些已修复/待处理/漏了 |
| **验证面板** | 用户对具体补丁发起独立复核时选择模型与连接，可查看每个审阅者的行级依据、分歧和未完成项 |
| **统计** | 花费趋势、成功率、模型分布、时间分布 |
| **Wrapped** | 可分享的战绩卡（类似 Spotify Wrapped），截图发社交平台 |
| **设置** | 订阅管理（多个 AI 订阅的配额和路由）、API keys、通知偏好 |

---

## 三、参考谁

**主要参考（Harness 类）**

- **DeepSeek Harness** 给出已经实看的对话入口、代理预设、权限及按需打开的文件与终端工具。[首用体验记录](docs/48-V6-SOURCE-REVIEW.md)
- **ChatGPT / Codex** — 对话流布局、侧边栏会话列表、底部输入框
- **Gemini** — 留白节奏、圆角处理、呼吸感
- **Cursor** — agent 状态呈现、diff 视图
- **Claude Code** — 终端美学、任务进度

**次要参考（非 Harness 但值得学）：**
- **Linear** — 精密感、边框处理、数据密度
- **Raycast** — 深色下层次、快捷键提示

**核心要求：主布局必须让用户一眼认出"这是个 agent 工作台"。** 不要发明全新的交互范式。

---

## 四、必须做到的

### 4.1 极简

- 只保留必要信息。任何不能帮用户做决定的东西都删掉
- 一个强调色。其他全是中性灰
- 留白优先于密度。需要密度的地方靠层级，不靠堆叠

### 4.2 动画（这是差异化重点）

按 Emil 的方法判断一次变化是否需要动效。用户应能立即得到操作反馈，继续输入或中断之前的动作。影响图、状态变化和数字更新只呈现实际数据。高频键盘操作、长时间阅读和降低动态效果设置均需单独检查。

### 4.3 交互

- 所有操作反馈在 16ms 内出现
- 动画可中断，不阻塞用户操作
- 遵循 `prefers-reduced-motion`

---

## 五、禁区

| ❌ |
|---|
| 赛博朋克 / 霓虹 / 玻璃拟态 / 新拟态 |
| 紫蓝渐变（"AI 感"） |
| 装饰性动画（扫描线、粒子、呼吸光） |
| 用 emoji 当 UI 图标（agent 头像除外） |
| 到处都是圆角 |
| 用 box-shadow 堆层次（用边框 + 背景明度） |
| 纯黑 #000 / 纯白 #fff |
| 超过 3 级字号嵌套 |

---

## 六、验收标准

| 标准 | 怎么判断 |
|---|---|
| **一眼认出** | 用户截图发出去，别人能看出这是 agent 工具 |
| **不廉价** | 和 Linear / Vercel / Raycast 放一起，不显土 |
| **顺** | 连续操作 10 次，没有一次感觉卡顿或跳跃 |
| **想分享** | 用户会主动截图（尤其是 Wrapped 和完成时的画面） |
| **看得懂** | 新用户 30 秒内知道"这里是干什么的" |

---

## 七、技术栈

- **Vue 3** + TypeScript + Vite
- **Tailwind CSS**（或你更熟悉的方式）
- **Pinia** 状态管理
- **D3.js / dagre** 影响图
- **Canvas** Wrapped 卡片导出
- **WebSocket** 实时推送

桌面使用 Electron 的 Chromium。Native 窗口功能通过窄 IPC 接口提供，本机业务请求与事件使用后端契约。

---

## 八、后端提供的数据

| 数据 | 前端用它呈现什么 |
| --- | --- |
| 会话、轮次和可选的文件上下文 | 当前任务可以从一句话开始，也可以使用普通文件夹或已存在的项目。 |
| 带序号的文本、工具及状态事件 | 显示真实活动、输出、失败和等待原因，重开或重连时可以续上。 |
| 待办项、状态与验收记录 | 展示已完成、正在进行和待处理的具体项。展示工具回执与用户验收结果。 |
| 输出 token 计数、生成时段和用量来源 | 数据足够时显示 token/s。套餐、API 费用、观察到的额度与更新时间分别展示。 |
| 文件产物、Git 基线、补丁及应用结果 | 普通目录可打开产物。Git 项目可检查差异、冲突及实际采纳结果。 |

Codex 提供契约及错误语义，Gemini 用同一接口实现桌面。

## 九、优先级

| 阶段 | 做什么 |
|---|---|
| **M0** | 从想法开始或接手续做中的工作，查看代理活动和结果，继续指示。覆盖没有仓库、普通目录和已有 Git 项目的场景。 |
| **M1** | 接入真实工具、取消与恢复、订阅、速度与进度，以及首批专家 Skill。 |
| **M2 及后续** | 按契约接入多代理、影响分析、跨模型复核及扩展能力。完整范围见[工程里程碑](docs/47-DEVELOPMENT-PLAN.md)。 |

## 十、交付

Gemini 提交可运行的前端改动和对应的操作路径。开发阶段从已交付调研中选用与当前交互相关的原文。需要修订时沿用已有设计和同一任务的结果。

## 十一、具体该抄谁（调研结论）

### 三个层次

| 层次 | 抄谁 | 学什么 |
|---|---|---|
| **布局** | ChatGPT / Codex | 对话流、侧边栏会话列表、底部圆角输入框。用户最熟悉的 agent 范式 |
| **质感** | Linear / Raycast | 精密感、边框处理、深色层次、动效克制 |
| **动效** | Magic UI (23.8k★) | "UI Library for Design Engineers" — 会动的 UI 的标杆 |

### 必看的六个站点

1. **magicui.design** — 理解"什么叫会动的 UI"
2. **inspira-ui.com** — Vue 版的同类实现，代码可直接用
3. **number-flow.barvian.me** — 数字滚动动画的标准做法（成本/任务数变化需要）
4. **astryx.atmeta.com/storybook** — Meta 的 agent-ready 设计系统（34k★，内部用了 8 年，支撑 13000+ 应用）
5. **linear.app** — 质感标杆
6. **raycast.com** — 深色层次标杆

### 技术选型建议

| 需求 | 建议 |
|---|---|
| 组件基础 | shadcn-vue（Vue 3 + Tailwind，10.9k★） |
| 动效库 | motion-v 或原生 CSS |
| 数字动画 | number-flow（有 Vue 支持） |
| 图标 | lucide-vue-next |
| 影响图 | dagre 布局 + SVG |
| Wrapped 导出 | Canvas → PNG |

### 最重要的一条洞察（HN 原话）

> "One trick to make the UI feel good and snappy is to **make the animations fast**."
> — HN id=6695469

**动画快 = 感觉灵敏。** 大部分过渡应该 ≤ 200ms。只有仪式感场景（完成、切换）才用 300-500ms。超过 500ms 就会被感知为"卡"。

### 竞品的共同弱点（我们的机会）

所有 agent 工具的动效都是"基础 fade/slide"，没有一家做出物理感、仪式感的交互。

同样的功能，动画水平高一个档次，就足以拉开差距。

### 一句话

> **布局抄 ChatGPT/Codex（用户熟悉），质感抄 Linear（精密），动效抄 Magic UI（有生命）。**

这三者的交集，目前没有任何一个 agent 工具做到过。

---

## 十二、设计准则与原始 skills

### 来源（不是我们编的）

| 来源 | Star | 是什么 |
|---|---|---|
| **emilkowalski/skills** | **61,766** | 作者在 **Vercel 和 Linear** 工作。18 个可执行动效 skill |
| **lobehub/lobehub** | **86,302** | 开源圈唯一把"好看"写成可 lint 规则的项目 |

### 完整规范：`docs/32-DESIGN-RULES.md`

里面有三块硬规则：

**1. 动效决策框架**（来自 Emil / Vercel + Linear）
- 100+ 次/天 → 完全不动画（快捷键、命令面板）
- 几十次/天 → 只能"快到不可感知"
- 偶尔（modal/drawer/toast）→ 标准动画
- 罕见/首次 → 惊喜预算能用在这
- **键盘触发的动作是取消资格，不是判断题**
- 必须能用一个词说出目的（Feedback / Spatial / State / Bridge / Explain / Delight）
- 只动 `transform` 和 `opacity`（`clip-path` 是第四个被批准的）
- **永远不用 `scale(0)`**，从 `scale(0.9–0.97)` 起
- **永远不用 `ease-in`**（起步慢，延迟了用户正在看的时刻）
- UI 动画 < 300ms（modal/drawer 例外）

**2. 反 AI 味禁用清单**（来自 LobeHub，19 条带 lint 编号）
- 紫/靛渐变起手式
- `background-clip: text` 渐变标题
- eyebrow 小号大写标签
- 三张等大功能卡
- 居中大标题 + 两按钮 + 截图首页
- emoji 当图标
- 普通卡片加玻璃效果
- 弹跳/过冲缓动；每个区块淡入上移
- 发光按钮、彩色光晕
- 假数据看板 hero
- "New/Beta" 药丸徽章
- Lorem ipsum
- 奶油底 + 陶土风
- 卡片左侧彩色竖条
- 无意义的 01/02/03 编号
- **循环脉冲用在非更新元素上**
- 无目的的整体 hover 放大
- 无产品依据的装饰（光球、液态金属、星云）
- 社会证明无出处

**3. AI 产品专属**（最容易踩坑）
- **不要做打字机效果** —— HN 用户明确说"incredibly distracting"
- 正确做法：token 在 rAF 边界批量写入 + 骨架先现逐段填充
- **等待状态用"生命体征"代替 spinner**（呼吸、眨眼、微脉动）
- **多 agent 编排：1 lead + N support 并行，禁均匀 stagger**

### 原文位置

`docs/_ui-ref/`（304 KB，15 个文件）

**开工前至少读三个：**
1. `emil-emil-design-eng.md` (27.6 KB) — 完整设计工程哲学
2. `lobe-aesthetics.md` (13 KB) — 19 条反 AI 味清单
3. `emil-choreograph.md` (15.3 KB) — 多元素编排规则

---

## 十三、⚠️ 重大纠正：Google 风格不是 Material Design 3

**实抓结果（2026-12-01）：**

1. **Google 自己的 agent 工作台 `agentexecutor/studio` 完全不用 MD3。** CSS 里 `--md-sys-*` 出现 0 次。深色主题注释原文：**"strictly zero purple"**。
2. **`google/ax` 没有 Web UI**，只有 CLI + gRPC（Go）。
3. **`@material/web` 已进入 maintenance mode**，缺 table/tree/split pane/command palette/card/tooltip/snackbar/navigation rail —— 工作台 70% 的界面它一个都不给。
4. **`material-components-web` 和 `material-theme-builder` 都已 archived。**

### 正确的抄法：抄 AX Studio 的 Sanctuary Tokens

| 项 | AX Studio 的选择 |
|---|---|
| 主按钮 | **墨黑** `#223142 → #0B1219`（深色主题反转纯白 `#FFFFFF`），白字 13:1+ |
| 品牌色 | sky `#0369A1`，**只用于选中态/焦点/链接，不做大面积填充** |
| 强调 | `#0284C7`（焦点环、链接） |
| 字体 | `"Google Sans", "Geist"` + `"Geist Mono"` |
| 圆角 | **6 / 8 / 10 / 12 / 16px，没有 28px** |
| 时长 | **130 / 200 / 320ms** |
| 曲线 | `cubic-bezier(.2, .8, .2, 1)` |
| 状态色 | **语义化 5 档**：run `#0369A1` / wait `#92400E` / block `#B4340F` / done `#0F6E4A` / fail `#B91C1C`，每档配 10~13% alpha 的 `-soft` 底 |
| 阴影 | **只有两档**：`--float`（dialog/popover/toast）+ 其余靠 1px `--line` |
| 焦点 | 双环 `0 0 0 2px var(--bg), 0 0 0 4px var(--key)` |
| 侧边栏 | 248px |

**深色主题的完整值：**
```css
--bg: #0A0F15; --bg-subtle: #070B10; --surface: #111923; --surface-2: #192432;
--ink: #EEF4F9; --muted: #A1B2C4; --faint: #879AB0;
--primary: #FFFFFF;  /* 深色下主按钮反转 */
--accent: #38BDF8; --key: #5CCBF9;
--run: #5CCBF9; --wait: #FBBF24; --block: #FB923C; --done: #34D399; --fail: #F87171;
--code-bg: #080C12; --term-bg: #06090E;
```

### 页面范式（AX Studio 的，直接抄）

- **Home** — 计数卡（运行/待处理/挂起）+ 最近任务列表
- **Tasks** — 可搜索过滤的表格（操作列：Suspend/Resume/日志/Shell/Delete）
- **任务详情** — **Activity / Logs / Terminal / YAML 四个 tab** + 右侧 inspector
- **New task** — 4 步表单 + 旁边实时 YAML 预览 + 底部 sticky commit bar
- **命令面板** + **xterm.js 多 tab 终端**

### 完整规范

`docs/35-TECH-DECISION-FINAL.md`（终版决策）+ `docs/34-GOOGLE-UI.md`（46 KB 完整调研）

---

## 十四、桌面与后端联调

首发形态为 Windows Electron 桌面应用，渲染层使用 Vue 3、TypeScript、Vite 和 Pinia。Codex 提供 Node 本机服务、SQLite 和模型工具循环，Gemini 实现桌面窗口、渲染层及客户端调用桥。[桌面技术决策](docs/40-ELECTRON-DECISION.md)

侧栏、对话、工具结果和文件可以按任务需要组合。托盘及通知应能回到相应任务，活动、日志和差异等长列表采用虚拟滚动并保留阅读位置。普通目录、已有 Git 仓库和直接输入目标都各有验收场景。[开发计划](docs/47-DEVELOPMENT-PLAN.md) · [设计资料索引](docs/48-V6-SOURCE-REVIEW.md)
