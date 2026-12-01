# shift — Design System（给 Gemini 4 Neon 的前端规范）

> **这是唯一的设计真相。所有页面、组件、状态都从这里取值。**
> 目标：Linear 的精密 + Gemini 的呼吸感 + 游戏的信息密度。
> 不是"科技感"，不是"赛博朋克"，是**安静的昂贵感**。

---

## 1. 设计原则（先读这个）

| 原则 | 含义 | 反例 |
|---|---|---|
| **留白优先** | 组件之间宁大勿小。密度靠层级，不靠堆叠 | 塞满的仪表盘 |
| **一个强调色** | 全站只有一个 amber。所有其他颜色都是中性灰 | 每条线都有颜色 |
| **动效克制** | 只有状态变化才动。没有装饰性动画 | 呼吸光、扫描线、粒子 |
| **字体分职** | 数字用 mono，文案用 sans。绝不在正文用 mono | 全文等宽字体 |
| **边界靠明度** | 不用投影分层，用背景明度差 2-4% | 重阴影卡片 |
| **深色唯一** | 没有浅色主题。夜班是这个产品的身份 | 白天模式 |

---

## 2. Design Tokens

### 2.1 色板（只有这些，不许新增）

```css
:root {
  /* 背景层级 —— 明度差极小，靠感知不靠对比 */
  --bg-base:      #0B0B0C;   /* 页面底 */
  --bg-raised:    #131315;   /* 卡片 */
  --bg-overlay:   #1A1A1D;   /* 弹层 / 气泡 */
  --bg-inset:     #08080A;   /* 代码块 / 输入框 */

  /* 边框 —— 极细，靠 alpha 而非实色 */
  --border-subtle:  rgba(255,255,255,0.05);
  --border-default: rgba(255,255,255,0.09);
  --border-strong:  rgba(255,255,255,0.14);

  /* 文字 —— 四级，不要发明第五级 */
  --text-primary:   #EDEDEF;
  --text-secondary: #9A9AA0;
  --text-tertiary:  #6A6A72;
  --text-disabled:  #45454C;

  /* 强调 —— 唯一彩色 */
  --accent:         #F5A524;
  --accent-hover:   #FFB63D;
  --accent-dim:     rgba(245,165,36,0.12);
  --accent-glow:    rgba(245,165,36,0.20);

  /* 语义 —— 只在状态里用，不做装饰 */
  --success:        #3FB950;
  --success-dim:    rgba(63,185,80,0.12);
  --warning:        #D29922;
  --warning-dim:    rgba(210,153,34,0.12);
  --danger:         #F85149;
  --danger-dim:     rgba(248,81,73,0.12);
  --info:           #58A6FF;
  --info-dim:       rgba(88,166,255,0.12);
}
```

### 2.2 字体

```css
--font-sans: "Inter", -apple-system, "Segoe UI", system-ui, sans-serif;
--font-mono: "JetBrains Mono", "SF Mono", "Cascadia Code", monospace;

/* 字号 —— 只有这 7 级 */
--text-xs:   11px;  /* 标签、角标 */
--text-sm:   12px;  /* 次要信息、表格 */
--text-base: 13px;  /* 正文默认 */
--text-md:   15px;  /* 强调正文 */
--text-lg:   19px;  /* 卡片标题 */
--text-xl:   26px;  /* 页面标题 */
--text-2xl:  40px;  /* 大数字 */

/* 行高 */
--leading-tight:  1.25;
--leading-normal: 1.5;
--leading-loose:  1.7;

/* 字重 —— 只用这三个 */
--weight-normal: 400;
--weight-medium: 500;
--weight-bold:   600;
```

**规则**：所有数字（成本、token、时间、百分比）用 `--font-mono` + `font-variant-numeric: tabular-nums`。所有文案用 `--font-sans`。

### 2.3 间距（8 的倍数，除了 4）

```css
--space-1:  4px;
--space-2:  8px;
--space-3:  12px;
--space-4:  16px;
--space-5:  20px;
--space-6:  24px;
--space-8:  32px;
--space-10: 40px;
--space-12: 48px;
--space-16: 64px;
```

### 2.4 圆角

```css
--radius-sm:  6px;   /* 按钮、输入框、标签 */
--radius-md:  10px;  /* 卡片 */
--radius-lg:  14px;  /* 大面板、弹层 */
--radius-full: 9999px; /* 头像、pill */
```

### 2.5 动效

```css
--ease-out:    cubic-bezier(0.16, 1, 0.3, 1);   /* 进场 */
--ease-in-out: cubic-bezier(0.65, 0, 0.35, 1);  /* 状态切换 */
--duration-fast:   120ms;
--duration-normal: 200ms;
--duration-slow:   320ms;
```

**动效白名单**（只有这些允许）：
- 进度条 `width` 变化 → `--duration-slow` + `--ease-out`
- 卡片 hover `translateY(-1px)` + 边框变亮 → `--duration-fast`
- 新消息淡入 `opacity 0→1` + `translateY(4px→0)` → `--duration-normal`
- 数字变化 → 用 `transition: all` 但只改 `color`
- 状态点 pulse → 2s infinite，只对 `running` 状态

**动效黑名单**：扫描线、呼吸光、粒子、3D 翻转、渐变位移、无限旋转（除非 loading）、霓虹。

---

## 3. 组件规范

### 3.1 AgentCard（核心组件）

```
┌─────────────────────────────────────────┐
│  [🔧]  Rusty                     ● running│   ← 48px 高
│        claude-sonnet · $1.84              │
├─────────────────────────────────────────┤
│  ████████████░░░░░░░░  62%                │   ← 4px 进度条
├─────────────────────────────────────────┤
│  Refactoring auth/session.ts             │   ← 当前动作，13px secondary
│                                          │
│  ┌────────────────────────────────────┐ │
│  │ 这个 session 管理有点恶心，我用  │ │   ← 对话泡泡，--bg-overlay
│  │ decorator 重写                     │ │
│  └────────────────────────────────────┘ │
├─────────────────────────────────────────┤
│  3 commits · 12m elapsed · 0 stray       │   ← 12px mono tertiary
└─────────────────────────────────────────┘
```

**规格**：
- 卡片：`--bg-raised` + `--border-default` 1px + `--radius-md` + `--space-4` padding
- 头像：36px 圆，`--bg-overlay` 底 + emoji 18px 居中
- 名字：`--text-md` / `--weight-medium` / `--text-primary`
- 状态点：8px 圆
  - running：`--accent` + pulse 动画
  - done：`--success` 静态
  - warning：`--warning` 静态
  - fired：`--danger` 静态
  - idle：`--text-disabled` 静态
- 进度条：高 4px，`--radius-full`，轨道 `rgba(255,255,255,0.06)`，填充 `--accent`
- 对话泡泡：`--bg-overlay` + `--radius-sm` + `--space-3` padding + `--text-sm` + `--text-secondary`，左侧 3px `--accent-dim` 竖线
- 底部元信息：`--text-xs` / mono / `--text-tertiary`

**状态变体**：
- `fired`：卡片边框变 `--danger-dim`，进度条变灰，整卡 `opacity: 0.6`
- `done`：进度条填满 `--success`，右上角显示 ✓

### 3.2 StatusBar（底部统计栏）

```
┌─────────────────────────────────────────────────────────────────┐
│  4 agents │ 12/15 tasks │ $6.17 of $12.00 │ 2h 47m │ ⛰ 0h 11m │
└─────────────────────────────────────────────────────────────────┘
```

- 高 44px，`--bg-raised` 顶部 1px 边框
- 每项：`--text-sm` mono，数字 `--text-primary`，标签 `--text-tertiary`
- 分隔符：`│` 用 `--text-disabled`
- 悬崖倒计时 < 30min 时：数字变 `--danger` + pulse
- 预算消耗 > 80% 时：数字变 `--warning`

### 3.3 ImpactMap（影响图）

```
      src/auth/session.ts
              │
      ┌───────┼────────┐
      ▼       ▼        ▼
  api/users  api/orders  tests/auth
   🟢 已改    🟡 待改     🔴 漏改
```

- 用 SVG 渲染，不用 Canvas
- 节点：`--radius-sm` 矩形，`--bg-overlay` 底，1px 边框
- 状态色：`--success` / `--warning` / `--danger`
- 连线：1.5px，`--border-strong`，`stroke-dasharray` 用于"待处理"
- 布局：dagre 算法（Gemini 可用 `@dagrejs/dagre`）

### 3.4 SpeechBubble（对话泡泡）

- 最大宽度 320px
- `--bg-overlay` + `--radius-sm` + `--space-3` padding
- 左侧 3px 竖线（`--accent-dim`）
- 文字 `--text-sm` / `--text-secondary` / `--leading-normal`
- 出现动画：`opacity 0→1` + `translateY(4px→0)`，`--duration-normal`
- 最多显示 3 条，最新的在底部，旧的淡出

### 3.5 Button

```css
/* Primary */
background: var(--accent);
color: #0B0B0C;
height: 32px;
padding: 0 var(--space-4);
border-radius: var(--radius-sm);
font-size: var(--text-sm);
font-weight: var(--weight-medium);

/* Secondary */
background: transparent;
border: 1px solid var(--border-default);
color: var(--text-primary);

/* Ghost */
background: transparent;
color: var(--text-secondary);

/* Danger */
background: var(--danger-dim);
color: var(--danger);
border: 1px solid rgba(248,81,73,0.25);
```

hover：primary → `--accent-hover`；secondary → 边框 `--border-strong` + 背景 `rgba(255,255,255,0.03)`

### 3.6 TaskInput（新建任务）

```
┌──────────────────────────────────────────────────────────────┐
│  给 auth 模块加错误处理和重试逻辑                            │
│                                                              │
│  ─────────────────────────────────────────────────────────  │
│  [🔧 Rusty ×] [🧪 Ada ×] [+ 雇佣]      预算 $12  ⏱ 3.5h  [→] │
└──────────────────────────────────────────────────────────────┘
```

- 输入区：`--bg-inset` + 无边框 + `--text-md`
- 底部工具行：已选 agent 显示为 pill（可删除）
- 右侧：预算输入 + 时间上限 + 提交按钮

---

## 4. 页面清单

| 页面 | 路由 | 核心内容 |
|---|---|---|
| **Dashboard** | `/` | 4 个 AgentCard + StatusBar + 快捷新建任务 |
| **Task Detail** | `/task/:id` | 单个任务的完整时间线 + 每个 worker 的产出 + diff |
| **Impact Map** | `/impact` | 全屏依赖图，可点击节点看影响链 |
| **Verify** | `/verify` | 跨模型共识报告 + 每个 reviewer 的意见 |
| **Stats** | `/stats` | 图表（花费趋势/成功率/模型分布）+ Wrapped 入口 |
| **Wrapped** | `/wrapped` | 可分享的战绩卡（Canvas 渲染 → PNG） |
| **Roster** | `/roster` | 你的 agent 团队管理（雇佣/解雇/编辑角色） |
| **Skill Market** | `/market` | 名人 skill 市场（浏览/安装/评价） |
| **Settings** | `/settings` | 订阅管理 + API keys + 通知偏好 |

---

## 5. 布局骨架

```
┌─────────────────────────────────────────────────────────────────┐
│  ⚡ shift          Night Shift · 02:47        🔔 3   ⚙   👤       │  56px
├──────┬──────────────────────────────────────────────────────────┤
│      │                                                          │
│  ⌂   │                                                          │
│  ▤   │                    主内容区                              │
│  ◈   │                  (max-width 1200px)                      │
│  ◇   │                                                          │
│  ⚙   │                                                          │
│      │                                                          │
├──────┴──────────────────────────────────────────────────────────┤
│  4 agents │ 12/15 │ $6.17/$12.00 │ 2h 47m │ ⛰ 0h 11m          │  44px
└─────────────────────────────────────────────────────────────────┘
  56px
```

- **顶栏** 56px：logo + 模式指示 + 通知/设置/头像
- **侧栏** 56px（icon only，hover 展开到 200px）：导航
- **主区**：`max-width: 1200px`，居中，`--space-8` padding
- **底栏** 44px：全局统计

---

## 6. Vue 3 组件树

```
App.vue
├── AppShell.vue                 # 布局骨架（顶栏+侧栏+底栏）
│   ├── TopBar.vue
│   ├── SideNav.vue
│   └── StatusBar.vue
├── views/
│   ├── DashboardView.vue
│   │   ├── TaskInput.vue
│   │   ├── AgentGrid.vue
│   │   │   └── AgentCard.vue
│   │   │       ├── AgentAvatar.vue
│   │   │       ├── ProgressBar.vue
│   │   │       ├── SpeechBubble.vue
│   │   │       └── StatusDot.vue
│   │   └── QuickActions.vue
│   ├── TaskDetailView.vue
│   │   ├── Timeline.vue
│   │   ├── DiffViewer.vue
│   │   └── WorkerOutputTabs.vue
│   ├── ImpactView.vue
│   │   └── ImpactGraph.vue      # D3 / dagre
│   ├── VerifyView.vue
│   │   ├── ConsensusCard.vue
│   │   └── ReviewerList.vue
│   ├── StatsView.vue
│   │   ├── CostChart.vue
│   │   ├── SuccessRateChart.vue
│   │   └── ModelBreakdown.vue
│   ├── WrappedView.vue
│   │   └── WrappedCanvas.vue    # Canvas → PNG
│   ├── RosterView.vue
│   │   ├── RosterGrid.vue
│   │   └── PersonaEditor.vue
│   ├── MarketView.vue
│   │   ├── PersonaCard.vue
│   │   └── InstallDialog.vue
│   └── SettingsView.vue
│       ├── SubscriptionManager.vue
│       ├── ApiKeyVault.vue
│       └── NotificationPrefs.vue
└── components/
    ├── ui/                       # 基础原子
    │   ├── Button.vue
    │   ├── Input.vue
    │   ├── Select.vue
    │   ├── Dialog.vue
    │   ├── Tooltip.vue
    │   ├── Pill.vue
    │   ├── Toast.vue
    │   └── EmptyState.vue
    └── charts/
        └── Sparkline.vue
```

---

## 7. 状态管理（Pinia）

```ts
// stores/agents.ts
interface AgentState {
  id: string;
  name: string;
  emoji: string;
  model: string;
  harness: string;
  status: 'idle' | 'running' | 'done' | 'warning' | 'fired';
  progress: number;          // 0-100
  currentAction: string;
  bubbles: SpeechBubble[];   // 最近 3 条
  cost: number;
  commits: number;
  elapsedMs: number;
  strayFiles: number;
}

// stores/session.ts
interface SessionState {
  taskId: string | null;
  taskDescription: string;
  budgetLimit: number;
  budgetUsed: number;
  timeLimitMs: number;
  elapsedMs: number;
  agents: AgentState[];
}

// stores/subscriptions.ts
interface SubscriptionState {
  providers: Provider[];
  quotas: Record<string, QuotaState>;
  totalSpendThisMonth: number;
}

// stores/verify.ts
interface VerifyState {
  consensus: 'pass' | 'blocked' | 'pending';
  reviewers: ReviewerResult[];
  blockedReasons: string[];
}
```

---

## 8. 实时通信

```ts
// WebSocket 事件（后端 → 前端）
type WsEvent =
  | { type: 'agent:update';      agentId: string; patch: Partial<AgentState> }
  | { type: 'agent:bubble';      agentId: string; text: string; ts: number }
  | { type: 'agent:status';      agentId: string; status: AgentState['status'] }
  | { type: 'session:stats';     budgetUsed: number; commits: number; elapsedMs: number }
  | { type: 'impact:update';     nodes: ImpactNode[]; edges: ImpactEdge[] }
  | { type: 'verify:result';     result: VerifyState }
  | { type: 'cliff:warning';     remainingMs: number };

// 前端 → 后端
type WsCommand =
  | { type: 'task:create';   description: string; agentIds: string[]; budget: number; timeLimit: number }
  | { type: 'agent:pause';   agentId: string }
  | { type: 'agent:resume';  agentId: string }
  | { type: 'agent:fire';    agentId: string }
  | { type: 'task:merge';    agentId: string };
```

---

## 9. 实现顺序（给 Gemini 4 Neon）

| 阶段 | 组件 | 优先级 |
|---|---|---|
| **P0** | AppShell + TopBar + StatusBar + AgentCard + ProgressBar | 骨架 |
| **P1** | DashboardView + TaskInput + AgentGrid | 主界面 |
| **P2** | SpeechBubble + 动效 + 状态变体 | 灵魂 |
| **P3** | TaskDetailView + Timeline + DiffViewer | 详情 |
| **P4** | VerifyView + StatsView | 辅助 |
| **P5** | ImpactView（D3）+ WrappedView（Canvas） | 亮点 |
| **P6** | RosterView + MarketView + SettingsView | 管理 |

---

## 10. 反模式清单（Gemini 千万别做）

| ❌ 不要 | ✅ 应该 |
|---|---|
| 用 `box-shadow` 做卡片浮起 | 用 `--border-default` + 背景明度差 |
| 用渐变做背景 | 纯色 `--bg-raised` |
| 给每个元素加圆角 | 只有卡片 10px，按钮 6px，其余直角 |
| 用 emoji 做图标（除 agent 头像） | 用 lucide-vue-next 线性图标 |
| 用纯黑 `#000` | `--bg-base: #0B0B0C` |
| 用纯白 `#fff` 文字 | `--text-primary: #EDEDEF` |
| 加 loading spinner 旋转 | 用进度条或 skeleton |
| 用彩色图标 | 图标一律 `--text-secondary` |
| 超过 3 级字号嵌套 | 最多 3 级：标题/正文/标签 |
| 装饰性动画 | 只有状态变化才动 |

---

## 11. 参考（视觉锚点）

- **Linear.app** — 整体精密感、边框处理、字号层级
- **Vercel Dashboard** — 极简布局、数据密度
- **Cursor** — agent 状态呈现
- **Gemini 网页版** — 圆角呼吸感、留白节奏
- **Raycast** — 深色下的层次、快捷键提示

**不是**：Cyberpunk UI、Glassmorphism、Neumorphism、任何"AI 感"的紫蓝渐变。

---

*这份规范是给 Gemini 4 Neon 的唯一设计输入。所有颜色/间距/字号必须从这里取，不得自创。*
