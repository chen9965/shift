# shift — 前端任务书（给 Gemini）

> **这不是设计规范。这是需求 + 参考 + 验收标准。**
> 设计由你决定。我们对审美的判断不如你。你只需要知道：产品是什么、要有哪些界面、参考谁、必须做到什么。

---

## 一、产品是什么

**shift 是一个桌面 AI agent harness。** 用户在里面跟 AI 对话干活，也可以让一队 agent 并行干活。

两个身份：
1. **主应用**：像 Codex CLI / ChatGPT 那样的对话式工作台，但能同时调度多个 agent
2. **辅助层**：即使用户用自己的 Claude Code / Codex，shift 也能提供影响分析、跨模型验证、统计

---

## 二、要做哪些界面

| 界面 | 核心内容 |
|---|---|
| **主工作台** | 对话流 + 任务卡片（嵌入在对话里，显示多个 agent 的实时进度）+ 底部输入框 |
| **Agent 团队** | 你的 agent 列表，每个有名字/头像/模型/战绩/权限，可雇佣/解雇/编辑 |
| **Skill 市场** | 名人 skill（Karpathy、mattpocock、Garry Tan…），可浏览/安装/评价 |
| **影响图** | 代码改动的依赖可视化：改了 A → B/C/D 受影响 → 哪些已修复/待处理/漏了 |
| **验证面板** | 跨模型共识报告：N 个模型 review → M 个同意 → PASS / BLOCKED，每个 reviewer 的完整意见 |
| **统计** | 花费趋势、成功率、模型分布、时间分布 |
| **Wrapped** | 可分享的战绩卡（类似 Spotify Wrapped），截图发社交平台 |
| **设置** | 订阅管理（多个 AI 订阅的配额和路由）、API keys、通知偏好 |

---

## 三、参考谁

**主要参考（Harness 类）：**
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

竞品的动画都很平庸。这是我们能拉开差距的地方。

**要求：**
- 所有交互都有反馈，且是**物理感**的（惯性、阻尼、弹性），不是线性匀速
- 状态变化有**仪式感**（agent 从 running → done 不是简单变个颜色）
- 别出心裁但不抢戏 —— 用户看完会觉得"顺"，而不是"花哨"
- **性能优先**：只动 transform/opacity，60fps

**具体做什么由你决定。** 但下面这些场景必须有动画：
- 进度条变化
- agent 状态切换（运行→完成→被辞退）
- 对话泡泡出现
- 影响图加载（连线生长）
- 页面切换
- 数字变化（成本、任务数）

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

如果 Tauri 桌面壳的 WebView 有兼容问题，用 CSS 特性探测降级。

---

## 八、数据结构（后端会给你这些）

```ts
// Agent 状态
interface Agent {
  id: string
  name: string
  emoji: string
  model: string
  harness: string
  status: 'idle' | 'running' | 'done' | 'warning' | 'fired'
  progress: number          // 0-100
  currentAction: string
  bubbles: string[]         // 最近的对话泡泡
  cost: number
  commits: number
  elapsedMs: number
  strayFiles: number
}

// WebSocket 事件
type WsEvent =
  | { type: 'agent:update'; agentId: string; patch: Partial<Agent> }
  | { type: 'agent:bubble'; agentId: string; text: string }
  | { type: 'session:stats'; budgetUsed: number; commits: number }
  | { type: 'impact:update'; nodes: ImpactNode[]; edges: ImpactEdge[] }
  | { type: 'verify:result'; consensus: 'pass' | 'blocked'; reviewers: Reviewer[] }
```

---

## 九、优先级

| 阶段 | 做什么 |
|---|---|
| **P0** | 主工作台（对话流 + 任务卡片 + 输入框） |
| **P1** | Agent 团队 + 动画系统 |
| **P2** | 影响图 + 验证面板 |
| **P3** | Skill 市场 + 统计 |
| **P4** | Wrapped + 设置 |

---

## 十、最后一句话

我们不需要"又一个好看的 dashboard"。我们需要一个**用户第一次打开就"卧槽"**的东西。

这个"卧槽"来自哪里，由你判断。

*产品定义、功能清单、后端接口在 docs/21-COMPLETE-PRODUCT.md 和 GPT-FINAL-SPEC.md。*

---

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

## 十二、设计准则（必读，原文在 docs/_ui-ref/ 304 KB）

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
