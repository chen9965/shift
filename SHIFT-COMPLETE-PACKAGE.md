# shift — 完整项目包（给 GPT 做总规划）

> 这是 shift 项目的全部上下文，打包于 2026-12-01。
> 你的任务：审阅、挑战、输出完整技术总规划 + M1 可执行任务清单。

---

# PART 1 · MASTER BRIEF（主文档，先读这个）

# shift — MASTER BRIEF（给 GPT 的总规划输入）

> 你是这个项目的总架构师。这份文档包含全部决策上下文。
> 你的任务：审阅、挑战、然后输出完整的技术总规划和第一阶段实施清单。

---

## 一、产品是什么

**shift 是一个 agent harness + 辅助工具层。** 目标是 GitHub star 最大化（先 1k，最终 10k+）。

### 双身份

**身份 A：独立 Harness（主功能）**
用户在 shift 里跟 AI 对话干活，也可以让一队 agent 并行干活。shift 自己就是 harness（像 Codex CLI / Claude Code / DeepSeek Harness），不是任何工具的插件。

**身份 B：辅助层（即使用户不用主 harness 也有用）**

| 功能 | 做什么 |
|---|---|
| `complete` | 分析 agent 的 diff → 找出受影响的关联文件 → 自动修复 |
| `verify` | 把 diff 发给不同模型的 agent 交叉验证（盲审） |
| `stats` | 读取所有 harness 的日志，统一统计 |
| `wrapped` | 生成可分享的战绩卡 |

### 一句话

> **ccusage 告诉你花了多少钱。Paradev 让你并行干活。octopus 帮你验证。shift 把所有这些放在一个地方，加上影响分析和自动修复。**

---

## 二、5 个用户痛点（HN 原话，不是编的）

| # | 痛点 | HN 原话 | item id |
|---|---|---|---|
| 1 | 看不见 agent 在干什么 | "I kept losing track of which agent was doing what" | 50499369 |
| 2 | agent 说做完了但没做完 | "I am fed up of getting gaslit by coding assistants" | — |
| 3 | agent 改代码漏改关联文件 | "agents missed things spread over several PRs" | 50221711 |
| 4 | 花了多少钱不知道值不值 | "Token usage can get expensive fast" | — |
| 5 | 不敢信 agent 的产出 | "My strategy is to not read any agent code" | 49076149 |

---

## 三、竞品格局（61 个 500+★ 项目已调研）

### 已被占领的（不重复做）

| 方向 | 霸主 | ★ |
|---|---|---|
| token 统计 | ccusage | 19,683 |
| 编排框架 | agent-orchestrator | 15,352 |
| 桌面客户端 | CodePilot / Orkas / ClawX | 6.5–7.8k |
| 共识验证 | claude-octopus | 4,522 |
| 监控 TUI | abtop | 3,891 |
| 三省六部 | edict | 17,143 |
| skills 打包 | mattpocock/skills | 336,883 |
| 省 token | ponytail | 202,679 |

### 空白缝隙（shift 要占）

1. **影响分析 + 自动修复** — 最大竞品 jcci 只有 347★ 且只做 Java。没有跨语言的自动修复
2. **角色化 + 对话泡泡 + 好看可视化** — edict 有角色但 web-only 宫廷风；ekko 有好看前端但没角色
3. **成功率/任务完成度统计** — ccusage/tokscale 只做 token/花费，没有一家做"任务完成了多少、成功率多少"
4. **一个工具 = harness + 辅助功能** — 用户目前要装 5 个工具

---

## 四、技术栈（已调研确定，需要你审阅）

### 前端

| 项 | 选什么 | 依据 |
|---|---|---|
| 框架 | **Vue 3 + TypeScript + Vite** | ekko-studio（11,848★）是唯一 Vue 3 高星 harness |
| 样式 | **Tailwind + shadcn-vue**（10,871★） | — |
| 状态 | **Pinia** | — |
| 设计 token | **AX Studio 的 Sanctuary Tokens** | Google 官方 agent 工作台（`agentexecutor/studio`）|
| 动效规范 | **Emil（61,789★，作者在 Vercel + Linear）** | `docs/_ui-ref/emil-*` |
| 反 AI 味 | **LobeHub 19 条禁用清单** | `docs/_ui-ref/lobe-aesthetics.md` |

**关键纠正：Google 风格不是 Material Design 3。**
Google 自己的 agent 工作台 CSS 里 `--md-sys-*` 出现 0 次，深色主题注释写 `"strictly zero purple"`。`@material/web` 已进入 maintenance mode。

AX Studio 的实际选择：
- 主按钮 = 墨黑 `#223142 → #0B1219`（深色反转纯白），**不是品牌色**
- 品牌色 sky `#0369A1` 只用于选中/焦点/链接
- 圆角 6/8/10/12/16（**没有 28px**）
- 时长 130/200/320ms
- 状态色语义化 5 档（run/wait/block/done/fail）+ 10~13% alpha 的 soft 底

### 后端

| 项 | 选什么 | 依据 |
|---|---|---|
| 运行时 | **Node.js + 自建本地 HTTP server** | cc-haha 的做法 |
| 通信 | **unary = HTTP JSON `/api`；stream = WS `/ws/<sid>`** | deepseek-harness |
| 契约 | **zod schema → TS 类型 + 一份 `protocol.schema.json`** | openclaw 的 TypeBox 思路，但不上 gRPC |
| 存储 | SQLite（rusqlite 或 better-sqlite3） | — |
| 桌面壳 | **暂时不做**。要做时套 Tauri 2.x | — |

### 三条硬判断

1. **先别做桌面端** — cc-haha 的路径对：先把 CLI + 本地 server 做扎实，桌面只是它的一个消费者。反例 CodePilot 从第一天就背着 Electron+Next 耦合的债（`dist-electron/main.js` + standalone server + 只读目录 EPERM）
2. **契约必须有，但不必上 gRPC** — shift 规模下 zod schema 够用。关键是 schema 只有一份
3. **`/health` 语义 + 回环 ≠ 可信** — 先 bind 端口再初始化；浏览器里任意网页都能打 `127.0.0.1`，任何来源都要校验

---

## 五、8 个 Harness 的实抓架构（供你参考和挑战）

| 项目 | ★ | 前端 | 后端 | 通道 | 契约 |
|---|---|---|---|---|---|
| openclaw | 395,508 | SolidJS 2.0-rc | Express 5 + ws + Kysely/SQLite | WS 单连接 req/res/event 三帧 | TypeBox→JSON Schema→多语言 |
| deepseek-harness | 289,643 | React 19 + 60 个 ui-* 插件 | Cordis Host + node:http | unary=HTTP /api，stream=WS | Typert descriptor |
| cc-haha | 15,684 | React 19 + Zustand / Ink 6 | Bun.serve :3456 | REST + WS + /proxy + /sdk | 手写 |
| agent-orchestrator | 15,359 | React 19 + Electron Forge | Go 1.27（六边形） | OpenAPI→openapi-typescript | OpenAPI |
| google/ax | 14,991 | 无 UI | Go gRPC + Postgres | gRPC + protobuf | protobuf |
| ekko-studio | 11,848 | Vue 3 + Pinia + Naive UI | Koa + Socket.IO | HTTP + Socket.IO | 手写 |
| Orkas | 7,825 | 手写 HTML/CSS/JS 无框架 | Electron main | preload→IPC | 手写 |
| CodePilot | 6,526 | Next.js 16 + React 19 | Next standalone in Electron | 同源 HTTP | 手写 |

### 六种分层范式

| 范式 | 代表 |
|---|---|
| A. 单 daemon + 类型化 WS | openclaw |
| B. 插件化 Host/Client 双树 | deepseek-harness |
| C. 本地 HTTP 服务 + REST + WS | cc-haha / CodePilot / ekko |
| D. 集群控制面 | google/ax |
| E. 桌面主进程 + 独立 daemon | agent-orchestrator / Orkas |
| F. CLI 进程即后端 | cc-haha 另一面 |

### 两条存储铁律

- **google/ax**：「能漂移的字段不落库，只读穿上游」—— actor 状态从上游实时读，只存自己拥有的
- **deepseek-harness**：「Model-visible means logged」

### 12 个值得抄的具体设计（原文档 §5）

1. `--dump-config`：一条命令 dump 实际生效的插件树（dsh）
2. `/sdk/<sid>` 内部通道，把内部 RPC 和外部 API 分开（cc-haha）
3. 先 bind 端口再初始化，用 `/health` 未答区分「活着但忙」（cc-haha）
4. 模块边界 + 允许依赖矩阵（ekko `ARCHITECTURE.md`）
5. 两套 tsconfig 物理隔离 host/client（dsh）
6. `lint:boundary` 扫描 import 禁止越界
7. 流带 `seq`，状态带 `stateVersion`
8. 客户端三件套：重连 + resync + 忽略未知字段
9. 契约生成脚本进 build，生成物不进 git
10. 决策记录 `docs/adr/`，第一条写「为什么不用 X」
11. Profile/bundle 层叠配置（dsh）
12. 运行时边界表（入口/运行时/说明/纪律句）

### 5 个别抄的（债）

1. CodePilot `electron/main.ts` = 152 KB 单文件
2. cc-haha `screens/REPL.tsx` = 897 KB
3. Orkas renderer 无构建
4. google/ax 自陈 `there are no versioned migrations yet`
5. CodePilot 桌面端 per-session server 不该有磁盘缓存（Next FileSystemCache 在只读目录 EPERM）

---

## 六、你的任务

### 必须做的

1. **挑战这份 brief 里的每个判断。** 如果某个决策是错的，直接说错在哪，给替代方案。
2. **输出完整的技术总规划**：
   - 模块划分（目录结构 + 每个模块的职责）
   - 契约设计（zod schema 的具体形状：Task / Worker / Event 三大类）
   - 通信协议（HTTP 路由表 + WS 消息格式）
   - SQLite schema（表结构 + 索引）
   - 前端组件树（Vue 3）
   - 实施顺序（哪些先做，为什么）
3. **输出第一阶段（M1）的可执行任务清单**：每条任务带验收标准。

### 不要做的

- 不要重复 brief 里已有的调研
- 不要给"建议"和"可以考虑" —— 给决策
- 不要写代码（这一轮只做规划）

### 输出格式

写到文件 `docs/36-GPT-MASTER-PLAN.md`，结构：

```
# shift 技术总规划（GPT 输出）

## 0. 我对 brief 的挑战（哪些判断是错的）
## 1. 模块划分
## 2. 契约设计
## 3. 通信协议
## 4. 存储设计
## 5. 前端组件树
## 6. 实施顺序（M1 → M2 → M3）
## 7. M1 可执行任务清单（带验收标准）
## 8. 我建议砍掉的东西
```

---

## 七、参考文档（可读）

| 文件 | 内容 |
|---|---|
| `docs/35-TECH-DECISION-FINAL.md` | 终版技术决策 |
| `docs/33-HARNESS-ARCHITECTURE.md` | 8 个 harness 架构深挖（76.8 KB） |
| `docs/34-GOOGLE-UI.md` | Google 风格真相 + AX Studio 配色（46.3 KB） |
| `docs/32-DESIGN-RULES.md` | Emil 动效规范 + LobeHub 19 条禁用清单 |
| `docs/21-COMPLETE-PRODUCT.md` | 完整产品功能矩阵（12 个命令） |
| `docs/28-ROUTING-SYSTEM.md` | 订阅管理 + 智能路由架构 |
| `docs/23-SKILL-MARKET.md` | 名人员工系统 + Skill 市场 |
| `docs/24-HYPE-SYSTEM.md` | 25 个噱头设计 |
| `docs/_ui-ref/` | 41 个原文文件（547 KB） |

---

## 八、一句话

> 我们不需要"又一个 agent 工具"。我们需要一个**用户第一次用就"卧槽"**、并且**每天都会用**的东西。
> 你的任务是把这个模糊的目标变成可执行的工程计划。


---

# PART 2 · 技术决策终版

# shift — 技术决策终版

> 两份深度调研（`33-HARNESS-ARCHITECTURE.md` 76.8 KB / `34-GOOGLE-UI.md` 46.3 KB）的结论。
> 数据全部来自 2026-12-01 实抓。**这份文档是给 Gemini（前端）和 GPT（后端）的执行输入。**

---

## 一、最重要的纠正：「谷歌风格」不是 Material Design 3

### 事实

| 假设 | 实抓结果 |
|---|---|
| Google 自己的 agent 工作台用 MD3 | **没有。一处都没有。** CSS 里 `--md-sys-*` 出现 0 次 |
| `google/ax` 有 Web UI | **没有。** 只有 CLI + gRPC server（Go） |
| MD3 是 Google 的内部标准 | **IDE 工具不用。** 深色主题注释原文：**"strictly zero purple"** |

### 真相：`agentexecutor/studio`（AX Studio）

Google 的 agent 工作台真身：

| 项 | 值 |
|---|---|
| 形态 | 单个 Go 二进制，本地起 `127.0.0.1:8080`，浏览器打开 |
| 前端 | **`ux/`：纯手写 HTML + CSS + JS，无构建、无框架、无 Tailwind、无 MD3** |
| 设计系统 | 自研 **"Sanctuary Tokens"** |
| 许可证 | Apache-2.0 |
| 页面 | Home（计数卡 + 最近任务）· Tasks（可搜索表格）· 任务详情（**Activity / Logs / Terminal / YAML 四 tab** + 右侧 inspector）· New task（4 步表单 + 实时 YAML 预览）· Settings · 命令面板 · xterm.js 多 tab |

---

## 二、AX Studio 的完整 token（直接抄）

### Light — "Morning Spring"

```css
--bg:        #FFFFFF;                    /* 页面底 */
--bg-subtle: #F6F9FB;                    /* 侧边栏底 */
--surface:   #EDF2F6;                    /* 卡片/输入底 */
--surface-2: #DFE8F0;                    /* 二级表面 */
--line:        rgba(11,18,25,.085);      /* 1px 分隔线 */
--line-strong: rgba(11,18,25,.155);      /* 强分隔/描边 */
--ink:    #0B1219;                       /* 正文 */
--muted:  #3E4F61;                       /* 次要 */
--faint:  #526375;                       /* 三级 */

--primary:   #223142;                    /* 主按钮 = 墨黑 */
--primary-2: #0B1219;                    /* 主按钮渐变终点，白字 13:1+ */
--accent:    #0369A1;  --accent-2: #0E7490;   /* 选中/完成态 */
--key:       #0284C7;  --key-ink:  #0369A1;   /* 焦点环、链接 */

/* 状态色 —— 语义化 5 档 */
--run:   #0369A1;   /* 运行中 */
--wait:  #92400E;   /* 等待人工 */
--block: #B4340F;   /* 阻塞 */
--done:  #0F6E4A;   /* 完成 */
--fail:  #B91C1C;   /* 失败 */

--code-bg: #F9FBFD;
--term-bg: #090E14;  --term-ink: #E6EEF6;   /* 浅色主题下终端也是黑的 */

--ease:   cubic-bezier(.2, .8, .2, 1);
--spring: cubic-bezier(.34, 1.32, .5, 1);   /* 回弹，少用 */
--dur-1: 130ms; --dur-2: 200ms; --dur-3: 320ms;

--r-xs: 6px; --r-sm: 8px; --r-md: 10px; --r-lg: 12px; --r-xl: 16px; --r-full: 999px;

--font-sans: "Google Sans", "Geist", -apple-system, sans-serif;
--font-mono: "Geist Mono", ui-monospace, monospace;
--sidebar-w: 248px;
```

### Dark — "Moonlit Cenote"

```css
--bg:        #0A0F15;
--bg-subtle: #070B10;
--surface:   #111923;
--surface-2: #192432;
--ink:       #EEF4F9;
--muted:     #A1B2C4;
--faint:     #879AB0;

--primary:   #FFFFFF;         /* 深色下主按钮反转为白底深字，15:1+ */
--accent:    #38BDF8;  --accent-2: #22D3EE;
--key:       #5CCBF9;

--run: #5CCBF9; --wait: #FBBF24; --block: #FB923C; --done: #34D399; --fail: #F87171;

--code-bg: #080C12;
--term-bg: #06090E;

--float: 0 28px 64px -12px rgba(0,0,0,.68), 0 4px 18px -4px rgba(0,0,0,.44);
```

### 从这份 CSS 读出的 8 条设计决策（"Google 味"的真正配方）

1. **主操作 = 墨黑/纯白，不是品牌色。** 品牌的蓝只用于"选中态、焦点、链接"。界面永远不会像"到处是蓝色按钮"的企业后台。
2. **状态色是语义化的 5 档**（run/wait/block/done/fail），每档配 `-soft` 半透明底（10~13% alpha）。**这是 agent 工作台的核心信息设计。**
3. **圆角阶 6/8/10/12/16，没有 28px。** 卡片 12、按钮 10、输入 8。M3 的 XL(28) 完全没采用。
4. **时长 130/200/320ms**，比 M3 的 250/450 都短 —— 和 `32-DESIGN-RULES.md` 的"≤200ms"结论一致。
5. **字体 Google Sans + Geist Mono**，且 Geist 是 bundled fallback（Google Sans 不便分发，他们自己也兜底）。
6. **阴影只有两档**：`--float`（只给 dialog/palette/popover/toast）+ 其余靠 1px `--line` 分隔。**不是 M3 的 6 档 elevation。**
7. **焦点双环硬规范**：`:focus-visible { box-shadow: 0 0 0 2px var(--bg), 0 0 0 4px var(--key) }` —— 任何背景上都可见。
8. **深色主题注释写 "strictly zero purple"** —— Google 内部做开发者工具时主动排除了 M3 baseline 的紫。

> **一句话：Google 的 agent 工作台 = Google 的排版纪律 + 语义 token + 克制色域，但没有一处是 MD3 组件。**

---

## 三、官方 M3 Web 实现已收缩（别押注）

| 包 | 状态 |
|---|---|
| `@material/web@2.5.0` | **maintenance mode**（等新维护者）。21 组组件，72.1KB gzip，**缺 table/tree/split pane/command palette/card/badge/tooltip/snackbar/navigation rail** —— 工作台 70% 的界面它一个都不给 |
| `material-components-web` | **archived**，npm 停在 `14.0.0`（2022） |
| `material-theme-builder` | **archived**（2025-05） |
| `mdui@2.1.5` | 4,547★ / MIT。**现成最完整的 M3 全家桶**（34 组件 + 全套 `--mdui-*` token + 动态色），22.2KB CSS |
| Vuetify 4.3.5 | 41,045★，**确有官方 md3 blueprint**（`import { md3 } from 'vuetify/blueprints'`），但是全量框架（12 栅格 + Sass theme 引擎），和 shadcn-vue 是两套世界观 |
| `@varlet/ui@3.20.12` | 5,343★，Vue3 + MD2/MD3，但**移动优先**，桌面要 touch-emulator |

### 结论：移植 token，不移植组件

| M3 的东西 | 用不用 | 做法 |
|---|---|---|
| 三层 token 结构 | ✅ 用 | `--ref-*`（tone 阶梯）→ `--color-*`（语义）→ 组件 class |
| tone 40/80 映射 | ✅ 用 | 主色取 tone 40（浅）/ 80（深），表面取 tone 96~100 |
| state layer 8/12/12/16% | ✅ 用 | 伪元素 + `currentColor` |
| 15 档 type scale | ⚠️ 改一半 | **一页 ≤5 档**，字重 ≤3 种 |
| `emphasized-decelerate/accelerate` | ✅ 用 | 但时长压到 120/180/240ms |
| `corner-extra-large 28px` | ❌ 不用 | 最大 16px，主容器 12px |
| baseline 紫 `#6750A4` | ❌ 换 | sky `#0369A1`（AX Studio 系）或 `#0B57D0`（AI Studio 系） |
| 5 档 `surface-container` | ⚠️ 加宽 | 浅 `#FFF / #F8FAFD / #EFF3F8 / #E4EAF2`；深 `#0B1017 / #121A24 / #1A2430 / #222E3B` |
| elevation 6 档 | ❌ 砍到 2 档 | `--shadow-float` + 其余 1px 描边 |
| M3 组件库 | ❌ 不引入 | 继续 shadcn-vue，只搬 token 与状态层 |

---

## 四、后端架构：8 个 Harness 的实抓对比

| 项目 | ★ | 前端 | 后端 | 通道 |
|---|---|---|---|---|
| **openclaw** | 395,508 | **SolidJS 2.0-rc**（不是 React）+ Vite | Express 5 + ws + Kysely/SQLite | **WS 单连接，req/res/event 三帧** |
| **deepseek-harness** | 289,643 | React 19 + TanStack Virtual + 60 个 `ui-*` 插件 | Cordis Host + `node:http` | **unary=HTTP `/api`，stream=WS** |
| **cc-haha** | 15,684 | React 19 + Zustand（桌面）/ Ink 6（TUI） | `Bun.serve` :3456 | REST `/api/*` + WS `/ws/<sid>` + `/proxy/*` + 内部 `/sdk/<sid>` |
| **agent-orchestrator** | 15,359 | React 19 + Electron Forge | **Go 1.27 daemon**（六边形） | `contracts/` OpenAPI → openapi-typescript |
| **google/ax** | 14,991 | 无 UI | Go gRPC :8080 + Postgres | gRPC + protobuf |
| **ekko-studio** | 11,848 | Vue 3 + Pinia + Naive UI | Koa + Socket.IO + SQLite | HTTP + Socket.IO |
| **Orkas** | 7,825 | **手写 HTML/CSS/JS，无框架无打包器** | Electron main（TS） | preload → IPC |
| **CodePilot** | 6,526 | Next.js 16 + React 19 + Radix | **Next standalone 跑在 Electron 内** | 同源 HTTP |

### 六种分层范式

| 范式 | 代表 | 结构 |
|---|---|---|
| **A. 单 daemon + 类型化 WS** | openclaw | 一个常驻网关，WS 单端口，`req`/`res`/`event` 三帧，首帧必须 `connect` |
| **B. 插件化 Host/Client 双树** | dsh | `tsconfig.host.json` / `tsconfig.client.json` 物理隔开，`tsdown --env.DSH_BUILD_FACE client` |
| **C. 本地 HTTP 服务 + REST + WS** | cc-haha / CodePilot / ekko | 本地 server 起端口，前端同源调 |
| **D. 集群控制面** | google/ax | Task/Workspace/Model 三原语，Postgres + lease |
| **E. 桌面主进程 + 独立 daemon** | ao / Orkas | Electron main 与内核分离 |
| **F. CLI 进程即后端** | cc-haha 另一面 | 不常驻，每次调用起进程 |

### 桌面与 Web 共享代码的 5 种做法

1. **同一份产物两种载体**（dsh）— 桌面和 web 加载同一份 SPA dist，区别只是 `file://` + IPC 桥
2. **Electron 内跑同构服务端**（ekko / CodePilot / cc-haha）
3. **共享协议包 + 各平台原生 UI**（openclaw）
4. **抽共享 UI 包给多端**（ao `packages/product-ui`）
5. **原生壳 + 手写 web 资源**（Orkas）

### 契约载体对比

| 方式 | 代表 | 演进代价 |
|---|---|---|
| TypeBox → JSON Schema → 多语言 codegen | openclaw | 低 |
| Typert descriptor | dsh | 低 |
| protobuf + buf | google/ax | 中（需要工具链） |
| OpenAPI → openapi-typescript | agent-orchestrator | 中 |
| 手写 | 其余 4 个 | **高**（无契约生成的项目后期都痛） |

### 两条存储铁律

- **ax**：「能漂移的字段不落库，只读穿上游」—— actor 的 state/actor/Ready 条件从 Substrate 实时读，AX 只存自己拥有的（spec、metadata、自己的工作状态）
- **dsh**：「Model-visible means logged」

---

## 五、shift 的三条特有判断

### 判断 1：**先别做桌面端**

shift 是 CLI 优先的产品。cc-haha 的路径是对的：**先把 CLI + 本地 server 做扎实**（`src/server` 是独立可跑的，桌面只是它的一个消费者），桌面壳随时可加。

反例是 CodePilot：Electron 与 Next 的耦合（`dist-electron/main.js` + standalone server + 只读目录 EPERM）从第一天就背着债。

### 判断 2：**契约必须有，但不必上 gRPC**

shift 规模下 `zod` schema + 生成的 TS 类型 + 一个 `protocol.schema.json` 已经够（openclaw 就是这么起步的，protobuf 那套是 Google 的规模需求）。

关键是 **schema 只有一份**。

### 判断 3：**`/health` 语义 + 回环 ≠ 可信**

这两条在本地优先产品里最容易出错，也最容易一次做对（照抄 cc-haha 的访问控制矩阵）：

- 先 bind 端口再初始化模块，用 `/health` 未答区分"活着但忙"与"死了"
- 日志打 `[Server] modules loaded <ms> / binding <host>:<port>`
- 本地回环不等于可信：任何来源都要校验，因为浏览器里的任意网页都能打 `127.0.0.1`

---

## 六、30 天可执行清单

### 第 1 周：定边界（写文档，不写代码）

- [ ] 画一张**进程图**：有哪几个进程、各自入口文件、谁 spawn 谁
- [ ] 写**运行时边界表**（四列：入口 / 运行时 / 说明 / 纪律句）
- [ ] 写**分层职责表**（三列：区域 / 路径 / 职责）+ **允许依赖矩阵**
- [ ] 决定**契约载体**：zod（推荐）放进独立目录

### 第 2 周：把边界变成编译期约束

- [ ] 两套 tsconfig（host / client）或一个子工程 tsconfig（内核 vs 壳）
- [ ] 契约生成脚本进 `build`，生成物不进 git
- [ ] 写 `lint:boundary`：扫描 import，禁止 client 目录 import host-only 模块。挂进 `test`

### 第 3 周：通信层

- [ ] 定端口策略：固定 or OS 分配；写进配置而非硬编码
- [ ] `/health` 先 bind 后初始化
- [ ] **unary 走 HTTP JSON；stream 走 WS**；每条流带 `seq`，每个状态带 `stateVersion`
- [ ] 客户端实现「重连 + resync + 忽略未知字段」三件套，退避上限 + 永不永久放弃

### 第 4 周：状态与可观测

- [ ] 定**真相源**：会话日志 or DB。若选日志，先定 "model-visible means logged"
- [ ] 定「能漂移的字段」清单：哪些落库、哪些每次读穿上游
- [ ] 加 `--dump-config` 等价物（打印实际生效的配置/插件树）
- [ ] 决策记录目录 `docs/adr/`，第一条就写「为什么不用 X」

---

## 七、最终技术栈

| 层 | 选什么 | 抄谁 |
|---|---|---|
| 后端运行时 | **Node.js + 自建本地 HTTP server** | cc-haha（`Bun.serve` 的语义，Node 用 `node:http`） |
| 通信 | **unary = HTTP JSON `/api`；stream = WS `/ws/<sid>`** | dsh |
| 契约 | **zod schema → TS 类型 + JSON Schema** | openclaw 的 TypeBox 思路 |
| 前端框架 | **Vue 3 + TypeScript + Vite** | ekko-studio（唯一 Vue 3 高星 harness） |
| 样式 | **Tailwind + shadcn-vue** | — |
| 设计 token | **AX Studio 的 Sanctuary Tokens** | Google 官方 agent 工作台 |
| 动效 | **Emil 的规范**（Vercel + Linear） | `docs/_ui-ref/emil-*` |
| 反 AI 味 | **LobeHub 19 条禁用清单** | `docs/_ui-ref/lobe-aesthetics.md` |
| 桌面壳 | **暂时不做**。要做时套 Tauri 2.x | — |

---

## 八、验收标准

### UI 验收（照这个自查就是"Google 味"）

- [ ] 主按钮只有 1 个，且是深色/实色，**不是品牌色**
- [ ] 品牌色只出现在：选中态、焦点、链接、进度 —— 不出现在大面积填充
- [ ] 一页字号 ≤5 档、字重 ≤3 种
- [ ] 所有 hover/press 用 state layer，不用"背景变深一点"
- [ ] 圆角 ≤16px，内层圆角 = 外层 − padding
- [ ] 阴影只有 `--float` 一档，其余用 1px `--line` 分隔
- [ ] `:focus-visible` 双环，任何背景都可见
- [ ] 动效 ≤240ms，曲线只用 standard / emphasized-in / emphasized-out 三条
- [ ] 深浅色下对比 ≥4.5:1（正文）/ ≥3:1（大字与图形）
- [ ] `prefers-reduced-motion` 与 `prefers-contrast` 都有分支
- [ ] 无紫/靛渐变、无 `background-clip:text` 标题、无 emoji 图标、无发光按钮

### 后端验收

- [ ] 契约只有一份 schema，生成物不进 git
- [ ] `/health` 先 bind 后初始化
- [ ] 每条流有 `seq`，每个状态有 `stateVersion`
- [ ] 客户端能重连 + resync + 忽略未知字段
- [ ] 有 `--dump-config`
- [ ] 有 `docs/adr/0001-why-not-X.md`

---

## 九、原文索引

| 文档 | 大小 | 内容 |
|---|---|---|
| `docs/33-HARNESS-ARCHITECTURE.md` | 76.8 KB / 961 行 | 8 个 harness 的前后端架构深挖 + 6 种范式 + 12 个值得抄的设计 + 5 个别抄的 |
| `docs/34-GOOGLE-UI.md` | 46.3 KB / 1042 行 | Google 风格真相 + M3 全量 token + AX Studio 完整配色 + 落地 google.css |
| `docs/32-DESIGN-RULES.md` | — | Emil 动效决策框架 + LobeHub 19 条禁用清单 |
| `docs/_ui-ref/` | 547 KB / 41 文件 | 全部原文 |


---

# PART 3 · 设计准则（Emil + LobeHub）

# shift — 设计准则（给 Gemini）

> **这两份规则不是我们编的，是从两个高星项目的生产规范里搬来的：**
> - `emilkowalski/skills`（**61,766★**）— 作者在 **Vercel 和 Linear** 工作，18 个可执行 skill
> - `lobehub/lobehub`（**86,302★**）— 开源圈唯一把"好看"写成可 lint 规则的项目
>
> 原文全文在 `docs/_ui-ref/`（304 KB，15 个文件）。**开工前先读。**
> 这份文档只做提炼，不替代原文。

---

## 一、动效决策框架（Emil，来自 Vercel + Linear）

### 第 1 步：该不该动画？（按频率决定，不是按喜好）

| 频率 | 决策 |
|---|---|
| **100+ 次/天**（快捷键、命令面板开关） | **完全不动画。永远。到此停止。** |
| **几十次/天**（hover、列表导航） | 只能"快到不可感知"，否则不做 |
| **偶尔**（modal、drawer、toast） | 标准动画 |
| **罕见/首次**（onboarding、成功、庆祝） | 这里是"惊喜预算"能用完的地方 |

> **键盘触发的动作是取消资格，不是判断题。** Raycast 没有开关动画 —— 这对一天开几百次的东西是正确的。

### 第 2 步：目的是什么？（必须能用一个词说出来）

- **Feedback** — 确认界面听到了用户
- **Spatial consistency** — 显示东西从哪来、到哪去
- **State indication** — 让状态变化可读
- **Preventing a jarring change** — 桥接本来会突兀的内容切换
- **Explanation** — 演示怎么工作（**仅营销/onboarding**）
- **Delight** — **只在罕见/首次时允许**

**说不出来就不做。** "看起来酷"用在高频元素上是停下来的理由。

**还要检查功能**：用户正在读或操作的数据，不能为了风格而动。装饰性的鼠标跟随效果属于营销页，不属于银行 app 里的图表。

### 第 3 步：用什么工具？（最便宜的能用的）

| 需要 | 工具 |
|---|---|
| hover / press / 颜色 / 可以用 class 控制的状态切换 | **CSS transition** |
| 挂载时入场，无 JS 状态 | **CSS `@starting-style`** |
| 预定义动画，页面加载时必须流畅 | **CSS animation**（`transform`/`opacity` 走合成器） |
| 需要程序控制但要 CSS 性能 | **WAAPI**（`element.animate()`） |
| Spring / 布局动画 / 退出动画 / 手势驱动 | **Motion** |

**CSS animation 在负载下打赢 JS** —— 在 `transform`/`opacity` 上它们走合成器，而基于 `requestAnimationFrame` 的动画在浏览器加载、执行脚本或绘制时掉帧。

### 第 4 步：动什么属性？

- **只动 `transform` 和 `opacity`。** 它们跳过 layout 和 paint，走 GPU。
- `width`/`height`/`margin`/`padding`/`top`/`left` 触发全部三个（layout + paint + composite）。
- **`clip-path` 是第四个被批准的** —— 见 RECIPES。
- `height` 只在手风琴里容忍（没有 transform 等价物）。
- **永远不用 `scale(0)`。** 从 `scale(0.9–0.97)` + `opacity: 0` 开始。现实世界没有东西从虚无中出现。
- popover / dropdown / menu / tooltip 的 `transform-origin` **锚定在触发器**上（`var(--transform-origin)`）。**Modal 是例外** —— 它不锚定触发器，保持居中。
- `translate()` 里的**百分比是相对元素自身尺寸**，`translateY(100%)` 按自身高度移动。优于硬编码像素。
- **永远不要从父级的 CSS 变量驱动子元素的 transform** —— 它会为每个子元素重算样式。直接在元素上写 `transform`。

### 第 5 步：缓动和时长

**缓动（按决策顺序）：**

| 场景 | 缓动 |
|---|---|
| 进入/退出 | `ease-out` |
| 屏幕上移动/变形 | `ease-in-out` |
| hover / 颜色变化 | `ease` |
| 持续运动（marquee、progress） | `linear` |
| 默认 | `ease-out` |

> **永远不在 UI 上用 `ease-in`。** 它起步慢，延迟了用户正在盯着看的那一刻。`ease-out` 在 200ms **感觉**比 `ease-in` 在 200ms 更快。

**内置 CSS 缓动太弱。用这三个：**

```css
--ease-out: cubic-bezier(0.23, 1, 0.32, 1);        /* UI 强 ease-out */
--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);    /* 屏上移动强 ease-in-out */
--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);     /* iOS 风格抽屉曲线 */
```

**时长：**

| 元素 | 时长 |
|---|---|
| 按钮按下反馈 | 100–160ms |
| Tooltip、小 popover | 125–200ms |
| Dropdown、select | 150–250ms |
| Modal、drawer | 200–500ms |
| 营销/解释性 | 可以更长 |

> **UI 动画保持在 300ms 以下。** Modal、drawer、sheet、toast 是有文档的例外。
> A **180ms dropdown feels more responsive than a 400ms one.**

**Spring 配置：**
```js
{ type: "spring", duration: 0.5, bounce: 0.2 }   // Apple 风格 — 更容易推理
{ type: "spring", mass: 1, stiffness: 100, damping: 10 }  // 传统物理 — 更多控制
```
**Bounce 保持在 0.1–0.3，大部分 UI 避免 bounce** —— 只留给 drag-to-dismiss 和玩耍性交互。

### 第 6 步：打断和退出

- **任何快速触发的元素用 transition 不用 keyframes** —— toast、toggle、一秒内能触发两次的东西。**transition 从当前值重定向；keyframes 从零重启。**
- **手势用 spring** —— 打断时携带速度。
- **怎么进就怎么出。** 从底部滑进来的 toast 从底部离开。**对称路径是 swipe-to-dismiss 感觉明显的原因。**
- **用户在决策时慢，系统响应时快。** 按住确认：按下 2s linear（慢，用户在决定）；松手 200ms ease-out（快，系统在响应）。

### 第 7 步：无障碍（跟动画一起交付，不是后续补）

```css
@media (prefers-reduced-motion: reduce) {
  .element { animation-name: fade; } /* 同样时序，只动 opacity —— 去掉基于 transform 的运动 */
}
@media (hover: hover) and (pointer: fine) {
  .element:hover { transform: scale(1.05); } /* 触屏在 tap 时触发假 hover */
}
```
**减少动效 = 更少更温和的动画，不是零** —— 保留帮助理解的过渡，去掉移动和位置变化。

---

## 二、反 AI 味禁用清单（LobeHub，19 条，带 lint 编号）

> 这是开源圈**唯一把"好看"写成可检出规则**的清单。原文在 `docs/_ui-ref/lobe-aesthetics.md`。
> 每一条都是"看起来像 AI 生成"的标志。

| # | 禁用 | 替代 |
|---|---|---|
| 1 | **紫/靛/蓝紫渐变作为起手式**（hero、按钮、光晕） | 中性底 + 强调色 |
| 2 | **渐变填充的标题文字**（`background-clip: text`） | 实色；强调靠字号和字重 |
| 3 | **每个标题上方一行小号大写标签**（eyebrow / kicker） | 删掉，或并入标题 |
| 4 | **三张等大功能卡**（圆角方块 + 图标 + 标题 + 一句话） | 按内容逻辑组织区块，用真实界面片段 |
| 5 | **居中大标题 + 副标题 + 两个按钮 + 一张截图的首页** | 以真实内容为主角 |
| 6 | **emoji 当图标或列表符号** | 线性图标库（lucide）；emoji 只用于语义场景 |
| 7 | **普通卡片也加 `backdrop-filter` 玻璃效果** | 模糊只给浮层和贴顶表面 |
| 8 | **弹跳/过冲缓动；每个区块淡入上移** | **≤ 1 个签名动作**；其余不做入场动画 |
| 9 | **发光按钮、彩色光晕阴影**（0 偏移的彩色 `box-shadow`） | 阴影按档位；按钮用实色 |
| 10 | **假数据看板 hero**（灰条 + 甜甜圈图） | 真实界面片段，或者不放图 |
| 11 | **"New / Beta / Introducing" 药丸徽章** | 写进辅助句 |
| 12 | **"Lorem ipsum"「示例数据」「功能名称」占位文案** | 贴近真实业务、长度相近的数据 |
| 13 | **奶油底 + 陶土/铁锈强调**（2025–26"温暖编辑风"） | 从主体本身找温度 |
| 14 | **卡片/告警左侧 > 1px 的彩色竖条** | 用 `Alert` 的 type，或图标 + 文字 |
| 15 | **区块编号 01/02/03 而顺序本身不承载信息** | 删掉编号 |
| 16 | **循环脉冲（pulse / ping、呼吸光晕）用在非更新元素上** | 静态；**仅真实更新中的状态保留脉冲** |
| 17 | **信息卡做无目的的整体 hover 放大** | hover 只用颜色或表面档位 |
| 18 | **无产品依据的装饰**（光球、液态金属、星云、全息脑） | 换成有产品依据的画面，或不要装饰 |
| 19 | **社会证明无出处**（"10000+ 团队"、星级、头像墙） | 写明来源；不能确认就删除 |

### 附带的量化规则（LobeHub A-02/A-03/A-05/A-08）

- **字阶：一页 ≤ 5 档**（控制台 ≤ 4 档），相邻差 ≥ 1.25 倍
- **字重：一页 ≤ 3 种**
- **行高**：正文 1.6–1.75（中文），标题 1.2–1.35
- **行宽**：正文 ≤ 75 字符（中文 35–40 字）
- **一屏品牌实色 + 品牌渐变 ≤ 3 处**
- **一屏 ≤ 1 个 primary 按钮**
- **间距只取主题档位**，不用魔法数字
- **圆角内层 = 外层 − padding**
- **阴影是档位不是开关**
- **卡片墙检查**：同尺寸卡片 ≥ 6 张且没有一张承担主任务 = 等权重平铺，要改

---

## 三、组件级硬规则（Emil）

| 规则 | 做法 |
|---|---|
| **按钮必须感觉响应** | `press: scale(0.97)` @ 125ms。这是最低成本的"这个产品很扎实"信号 |
| **永远不从 `scale(0)` 起** | `scale(0.9–0.97)` + `opacity: 0` |
| **popover 必须 origin-aware** | `transform-origin` 锚定触发器。Modal 例外 |
| **tooltip 后续 hover 跳过延迟** | 第一次 500ms，第二次立即。否则相邻 tooltip 之间移动很痛苦 |
| **用 blur 掩盖不完美过渡** | 图标互换时加 `blur(4px)` → 0。blur 是仿生学（模拟对焦） |
| **入场用 `@starting-style`** | 无需 JS 的挂载动画 |
| **tabs 颜色过渡用 clip-path 双份 DOM** | 复制一份设为目标态，`clip-path: inset()` 剪出可视区并动画 inset。绕开颜色插值必然发灰的物理限制 |
| **hold-to-delete 非对称时间轴** | 按下 2s linear（用户在决策）→ 松手 200ms ease-out（系统在响应） |

---

## 四、AI 产品专属（最容易踩坑的地方）

### 4.1 **不要做打字机效果**

HN 用户原话：
> "Is there anyway to turn off the **fake conversation/typing**-effect? It's incredibly distracting... I think I'd rather it wait until the response was complete."

**正确做法：**
- token chunk 入队，在 `requestAnimationFrame` 边界批量写入
- 流中修复不完整 Markdown
- **骨架先出现，然后每段逐渐填充**

### 4.2 **等待状态用"生命体征"代替 spinner**

HN 用户原话解释为什么有效：
> 无反馈时"像对着虚空说话"，最后退回打字。

**做法：** 状态机驱动的主角（idle / listening / thinking / responding / error），带呼吸、眨眼、微脉动。不是三点跳动 loading。

### 4.3 **多 agent 可视化的编排规则**

> **"Uniform stagger is forbidden — the group moves like a metronome."**
> **"Good choreography is mostly about cutting moving parts and running the remaining ones in parallel."**

- 先分角色：**Lead**（最先动/位移最大/留屏最久）/ **Support**（跟随，位移更小）/ **Decoration**（只淡入）/ **Static**（含容器）
- **每个容器只允许一次入场**
- **高频或键盘 UI 禁止 stagger**
- **禁止均匀 delay**（`i * 0.1` 会让用户等界面表演完才能用）
- 序列必须可打断
- 编排不得阻塞交互

**推论**：多个 agent 并行时，不是 N 条进度条各跑各的，而是 **1 个 lead + N 个 support 同向并行**。

---

## 五、原文在哪

全部在 `docs/_ui-ref/`（304 KB）：

| 文件 | 内容 |
|---|---|
| `emil-emil-design-eng.md` (27.6 KB) | **最核心**。完整设计工程哲学 + 决策框架 |
| `emil-animate.md` (11.8 KB) | 从零构建一个动画的完整序列 |
| `emil-apple-design.md` (22.3 KB) | WWDC18 "Designing Fluid Interfaces" 蒸馏 |
| `emil-choreograph.md` (15.3 KB) | 多元素编排规则 |
| `emil-gestures.md` (9.2 KB) | 手势物理、动量、阻尼 |
| `emil-review-animations.md` (8.1 KB) | 评审清单（可当验收标准） |
| `emil-animation-vocabulary.md` (13.1 KB) | 动效术语表 |
| `lobe-aesthetics.md` (13 KB) | **19 条反 AI 味禁用清单** |
| `lobe-craft.md` (17.3 KB) | 工艺细则（中文排版、密度、材质、状态反馈） |
| `lobe-components.md` (60.4 KB) | 组件级完整规范 |
| `lobe-design.md` (13.9 KB) | 设计系统总纲 |
| `onlook-REGISTER.md` (70.4 KB) | Figma → 代码还原的作业规程 |

**开工前至少读：** `emil-emil-design-eng.md` + `lobe-aesthetics.md` + `emil-choreograph.md`。

---

## 六、一句话

> **布局抄 ChatGPT/Codex（用户熟悉），质感抄 Linear（精密），动效的标准是 Emil 那套（Vercel + Linear 的生产规范），反 AI 味的标准是 LobeHub 那 19 条。**

这三样合起来，目前没有任何一个 agent 工具做到过。


---

# PART 4 · 完整产品功能矩阵

> ⚠️ **2026-12-01 产品形态修正：可视化优先，不是 CLI 优先。**
> 
> 所有功能通过桌面应用 GUI 操作，不是终端命令。
> `shift run --task "..."` 这类命令只是高级模式（大多数用户永远不用）。
> 
> 用户交互流：打开 shift → 看到 agent 团队 → 点"新建任务" → 实时看进度 → 点"合并" → done。
> 全程点击操作，像 Cursor 或 Notion 一样自然。
>
> 12/5 后由我直接调用 Codex CLI（GPT）和 Gemini CLI 下令执行。用户不需要手动复制 prompt。
# shift —— 完整产品设计：综合 38 个竞品的全部优点

> 本文档综合了四轮市场调研（docs/17/18/20 + 本文）中对 38+ 个竞品项目的深度分析。
> 所有竞品数据来自 GitHub API + HN Algolia 实抓。部分 README 因网络不可达，
> 但核心信息已通过子代理调研获取并记录在本 session 的消息历史中。

---

## 一、38 个竞品的优点全景表

### 🏆 编排/并行执行层

| 项目 | Star | 核心优点 | shift 采纳 |
|---|---|---|---|
| **Paradev** | 16,996 | worktree 隔离、每任务独立分支和终端、关笔记本不杀 agent、diff 内联查看+行级反馈、agent 也能驱动 app 本身（CLI+MCP+skills） | ✅ worktree 隔离 / ✅ diff 行级反馈 / ✅ agent 可驱动 shift |
| **edict (三省六部)** | 17,143 | 12 角色人格化（中书省/门下省/六部）、封驳审核流、奏折时间线、上朝仪式动画、实时看板、权限矩阵、SOUL.md 人设 | ✅ 角色系统 / ✅ 审核流 / ✅ 时间线 / ✅ 人设文件 |
| **oh-my-claudecode** | 41,131 | Teams-first 多 agent 编排（Claude Code 生态最热） | ✅ 团队优先（不是一个 agent，是一个团队） |
| **ruflo** | 82,698 | multi-player swarm 部署、agent 集群协调 | ✅ 支持多 agent 集群 |
| **Codewhale** | 41,220 | 多模型 coding agent（任意模型） | ✅ 多模型支持 |
| **jcode** | 22,177 | Rust 高性能 harness、Swarm 模式 | ✅ Rust 核心（性能） |
| **dmux** | 1,824 | agent 多路复用器（tmux for agents） | ✅ 多会话管理 |
| **agent-farm** | 924 | 20+ Claude Code 并行编排 | ✅ 大规模并行 |

### 📊 统计/分析层

| 项目 | Star | 核心优点 | shift 采纳 |
|---|---|---|---|
| **ccusage** | 19,683 | 20 harness 支持、daily/weekly/monthly 报表、纯本地零 API、Rust 快速 | ✅ 多 harness / ✅ 多维度报表 / ✅ 本地 / ✅ Rust |
| **tokscale** | 5,928 | 30+ agent、Wrapped 2025（可分享 PNG）、全球排行榜、GitHub badge、3D contributions graph | ✅ wrapped / ✅ 排行榜 / ✅ GitHub badge |
| **codeburn** | 11,960 | 42 工具、optimize 扫描浪费点、guard 超额熔断、yield 花费关联 PR、桌面 app+菜单栏 | ✅ 优化建议 / ✅ 熔断 / ✅ yield / ✅ 桌面 |
| **sniffly** | 1,286 | Claude Code dashboard、错误分类分析、shareable 链接（公共 gallery）、错误模式定位 | ✅ 错误分析 / ✅ 可分享 dashboard |
| **claude-usage** | 2,335 | 本地 dashboard、token 追踪、成本可视化 | ✅ 可视化 dashboard |

### 🔍 验证/Review 层

| 项目 | Star | 核心优点 | shift 采纳 |
|---|---|---|---|
| **claude-octopus** | 4,522 | 跨模型共识验证、75% consensus gate、12 provider、盲审隔离、31 personas + 56 commands + 64 skills | ✅ 共识 gate / ✅ 多 provider / ✅ 盲审 |
| **roborev** | 1,833 | 后台 agent commit 监听 + review 数据库 | ✅ 后台监听 |
| **secondmate** | 7 | maker-checker 纯粹设计：agent 写代码 → 不同模型尝试 break it → 只有幸存的才 merge | ✅ maker-checker 模式 |
| **claudex-loop** | 3,648 | 四阶段 plan hardening（recon→interrogate→Codex adversarial→build） | ✅ 多阶段验证 |
| **claude-forge** | 888 | 盲审隔离（"a second agent that never sees the first one's reasoning"） | ✅ 盲审隔离 |

### 🎨 可视化/监控层

| 项目 | Star | 核心优点 | shift 采纳 |
|---|---|---|---|
| **ekko-studio** | 11,846 | 14 agent 集成、Vue Flow 工作流画布（节点连线+审批门+循环+回放）、多 agent 群聊（@mention）、文件浏览器、Web 终端、桌面+web+Docker 三形态 | ✅ 工作流画布 / ✅ 群聊 / ✅ 三形态 |
| **abtop** | 3,891 | htop for agents、一屏看全部、context window % 条、rate limit 实时、孤儿端口检测 | ✅ 一屏全览 / ✅ context % / ✅ rate limit |
| **open-vibe-island** | 2,111 | macOS 菜单栏常驻、权限审批卡片、跳转到正确终端 pane、5h/7d 配额面板 | ✅ 菜单栏常驻 / ✅ 审批卡 / ✅ 跳转 |
| **CCAM** | 1,226 | React 19 + D3.js 工作流图、父子 agent 树、Markdown 对话渲染、从 UI 直接启动 agent | ✅ 工作流图 / ✅ agent 树 / ✅ UI 操作 |

### 🔧 影响分析/完整性层

| 项目 | Star | 核心优点 | shift 采纳 |
|---|---|---|---|
| **jcci** | 347 | Java 代码改动影响范围分析（调用链） | ✅ 影响分析（跨语言） |
| **CoDD** | 112 | cross-artifact coherence：代码改了→测试/文档/设计文档自动检查一致性 | ✅ cross-artifact 检查 |
| **codiluce** | 22 | "See how your code fits together, even as agents keep changing it" 代码地图 | ✅ 代码地图 |

### 🎭 人格/社交层

| 项目 | Star | 核心优点 | shift 采纳 |
|---|---|---|---|
| **openclaw** | 395,475 | 住在你已有的消息 app 里、被动触发、53 skills 生态、cron/heartbeat 自动化 | ✅ 被动触发 / ✅ 常驻 / ✅ 生态思维 |
| **agentpet** | 408 | 宠物化 agent（喂养/升级/爬排行榜） | ✅ 游戏化元素 |
| **Moltbook** | 1652pts | agent 社交网络（agent 互相发帖） | ✅ agent 有身份（但不做独立社交网络） |

### 🌐 接入/代理层

| 项目 | Star | 核心优点 | shift 采纳 |
|---|---|---|---|
| **CLIProxyAPI** | 59,802 | 统一代理多个 AI 订阅（Antigravity/Codex/Claude Code/Grok/Muse） | ✅ 统一订阅管理 |
| **new-api** | 52,814 | OpenAI 兼容网关、多 provider | ✅ OpenAI 兼容接口 |
| **litellm** | 64,228 | 1 行代码调 100+ LLM、Rust 核心代理 | ✅ 多模型路由 |

---

## 二、shift 的完整功能矩阵（综合全部优点）

### 命令结构

```bash
# 核心工作流
shift init              # 检测已装 harness + 订阅，配置 API keys（一键初始化）
shift run --task "..."  # 启动任务：自动拆分 → worktree 隔离 → 多模型并行 → 角色化 worker
shift hire N            # 设置 N 个 worker（自动分配模型和角色）
shift complete          # 🆕 影响分析 + 自动修复漏改的关联文件（测试/文档/CHANGELOG）
shift verify            # 跨模型交叉验证（盲审 + 共识报告 + 二元结论）
shift merge [worker]    # 合并指定 worker 的产出（带 review 报告）

# 数据层
shift stats             # 所有 agent 的使用统计（任务数/成功率/花费/模型分布）
shift wrapped           # 生成可分享的 agent 战绩卡（Spotify Wrapped 式）
shift compare           # 跨模型 ROI 对比（谁更便宜/更快/成功率更高）

# 可视化
shift dashboard         # 启动 Web dashboard（localhost:2020，实时角色化看板）
shift watch             # 终端实时视图（TUI，不需要浏览器）

# 管理
shift config            # 管理订阅/API keys/角色/通知偏好
shift roster            # 查看/编辑你的 agent 团队（角色卡）
```

### 底层架构

```
shift/
├── engine/                  # Rust 核心
│   ├── harness/             # 统一 harness 接口
│   │   ├── claude.rs        # Claude Code adapter（JSONL 日志解析）
│   │   ├── codex.rs         # Codex adapter
│   │   ├── gemini.rs        # Gemini CLI adapter
│   │   ├── aider.rs         # Aider adapter
│   │   ├── pool.rs          # 号池/OpenAI 兼容 API adapter
│   │   └── mod.rs           # 统一 trait: execute(), logs(), status()
│   ├── impact/              # 影响分析引擎
│   │   ├── parser.rs        # AST 解析器（TS/JS/Python/Go/Rust/Java）
│   │   ├── depgraph.rs      # 依赖图构建
│   │   └── resolver.rs      # 影响范围计算
│   ├── parallel/            # 并行执行引擎
│   │   ├── worktree.rs      # git worktree 管理
│   │   ├── splitter.rs      # 任务拆分器（按文件/按功能）
│   │   └── merger.rs        # 合并器（冲突检测/自动解决）
│   ├── verify/              # 验证引擎
│   │   ├── dispatcher.rs    # 把 diff 分发给不同模型的 reviewer
│   │   ├── consensus.rs     # 共识聚合（N/M 同意/反对）
│   │   └── gate.rs          # 通过/失败 gate
│   └── stats/               # 统计引擎
│       ├── collector.rs     # 从所有 harness 日志采集数据
│       └── aggregator.rs    # 聚合成统一格式
│
├── ui/                      # Web Dashboard (Vue 3 + TypeScript)
│   ├── src/views/           # Dashboard / AgentDetail / Stats / Verify / Settings
│   ├── src/components/      # AgentCard / SpeechBubble / ProgressBar / DepGraph
│   └── src/stores/          # Pinia: agents, tasks, costs, verifications
│
├── desktop/                 # Tauri 2.x 桌面壳（可选）
│   ├── src-tauri/           # Rust: 托盘/通知/文件监听/全局快捷键
│   └── package.json
│
└── cli/                     # CLI 入口（Node.js，零依赖）
    └── shift.js             # 所有命令的入口
```

### 角色系统（综合 edict + roster.mjs + agency-agents-zh）

```json
// .shift/roster.json
{
  "workers": [
    {
      "id": "rusty",
      "name": "Rusty",
      "emoji": "🔧",
      "avatar": "avatars/rusty.svg",
      "personality": "老扳手：话少，commit 多，不写注释但代码自解释",
      "model": "claude-sonnet-4-20250514",
      "harness": "claude",
      "specialties": ["refactoring", "backend", "architecture"],
      "stats": {
        "totalTasks": 347,
        "successRate": 0.87,
        "totalCost": 23.45,
        "streak": 12,
        "favoriteFile": "src/utils/"
      },
      "permissions": {
        "canEdit": ["src/**", "tests/**"],
        "cannotEdit": ["*.md", "package.json", ".github/**"],
        "budgetPerTask": 5.00
      },
      "relationships": {
        "collaborates_with": ["ada"],
        "conflicts_with": ["kit"]
      }
    }
  ]
}
```

### Dashboard 视觉设计（综合 ekko + edict + Paradev 的优点）

```
┌─────────────────────────────────────────────────────────────────────────┐
│  ⚡ shift                                    🔔 3 │ ⚙️ │ 👤 chen9965      │
├─────────────────────────────────────────────────────────────────────────┤
│                                                                         │
│  ┌─ Team Overview ──────────────────────────────────────────────────┐   │
│  │                                                                   │   │
│  │  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────┐ │   │
│  │  │ 🔧 Rusty     │  │ 🧪 Ada       │  │ 🔍 Kit       │  │ ⚡   │ │   │
│  │  │ [avatar]     │  │ [avatar]     │  │ [avatar]     │  │ Nova │ │   │
│  │  │ ████████░░   │  │ ██████░░░░   │  │ ███░░░░░░░   │  │ ████ │ │   │
│  │  │ Claude · $1.84  │ GPT · $2.10 │  │ Gemini ·$0.92│  │DSK·$1│ │   │
│  │  │              │  │              │  │              │  │      │ │   │
│  │  │ 💬 "重构 session"│ 💬 "mock 过期"│  │ ⚠ "越界了"   │  │ 💬  │ │   │
│  │  └──────────────┘  └──────────────┘  └──────────────┘  └──────┘ │   │
│  │                                                                   │   │
│  └───────────────────────────────────────────────────────────────────┘   │
│                                                                         │
│  ┌─ Impact Map ─────────────────────────────────────────────────────┐   │
│  │  src/auth ──── src/api/users.ts ──── src/api/orders.ts           │   │
│  │      │                    │                       │               │   │
│  │      ▼                    ▼                       ▼               │   │
│  │  tests/auth.test.ts    docs/API.md           CHANGELOG.md         │   │
│  │  🟢 updated           🟡 needs update       🟢 auto-updated      │   │
│  └───────────────────────────────────────────────────────────────────┘   │
│                                                                         │
│  ┌─ Verification ───────────────────────────────────────────────────┐   │
│  │  ✅ Claude → reviewed by GPT: PASS (no issues found)             │   │
│  │  ✅ GPT → reviewed by Claude: PASS (minor style suggestion)      │   │
│  │  ⚠️ Kit's changes → consensus: 2/3 flagged race condition        │   │
│  │     → BLOCKED: run shift complete to auto-fix                    │   │
│  └───────────────────────────────────────────────────────────────────┘   │
│                                                                         │
├─────────────────────────────────────────────────────────────────────────┤
│  📊 Tasks: 12/15 complete │ 💰 $6.17/$12.00 │ ⏱️ 2h 47m │ ⛰️ 0h 11m   │
└─────────────────────────────────────────────────────────────────────────┘
```

### 核心差异化定位

> **ccusage 告诉你花了多少钱。Paradev 让你并行干活。octopus 帮你验证。**
>
> **shift 把所有这些放在一个好看的地方，加上角色、对话和影响分析。**

| 独有功能 | 谁都没有 |
|---|---|
| `shift complete` 影响分析 + 自动修复 | 跨语言、自动化（jcci 只做 Java，CoDD 只是 plugin） |
| 角色化 worker + 对话泡泡 + 影响图 | 集成在一处的游戏级体验 |
| 一个 CLI 管所有 harness 的所有事 | 不需要在 5 个工具间切换 |
| `shift verify` 内置（不是 plugin） | 原生跨模型验证，不需要装额外工具 |

---

## 三、MVP 路线图

### Phase 1（12/05-12/12）—— `shift complete`
- Rust 核心：AST 解析器（先只支持 TS/JS）+ 依赖图 + 影响范围计算
- CLI：`shift complete` 一条命令，分析 diff → 找受影响文件 → 调 agent 修复
- 目标：一个 TypeScript repo 上完整工作

### Phase 2（12/13-12/20）—— `shift verify + stats`
- 跨模型验证引擎：分发 diff 给不同模型 review → 共识报告
- 统计引擎：读所有 harness 的 JSONL 日志 → 聚合成统一格式
- `shift stats` + `shift verify` 命令

### Phase 3（12/21-12/31）—— `shift dashboard`
- Web dashboard：Vue 3 + WebSocket 实时推送
- 角色系统：名字/头像/对话泡泡
- `shift dashboard` 命令

### Phase 4（2027-01）—— `shift wrapped + desktop`
- Wrapped 卡片生成（可分享 PNG）
- Tauri 桌面壳
- `shift wrapped` + `shift desktop` 命令

---

## 四、发布策略

每个 Phase 一次 HN 发帖 = 四次热度波：

| Phase | HN 标题 | 预期热度 |
|---|---|---|
| P1 | "Show HN: Shift — your agent missed 5 files. I auto-fixed them." | 200-400 pts |
| P2 | "Show HN: Shift — 3 AI models review each other's code. 8/12 agree = merge" | 300-500 pts |
| P3 | "Show HN: Shift — a beautiful dashboard for your AI coding team" | 400-600 pts |
| P4 | "Show HN: Shift Wrapped — Spotify Wrapped for your AI agents" | 500-800 pts |

---

## 五、GPT + Gemini 分工

### GPT 负责（Rust 后端 + CLI）
```
T01: Rust 项目初始化（Tauri 2.x workspace + cargo 配置）
T02: harness adapter trait + Claude Code JSONL 解析器
T03: AST 解析器（swc/tree-sitter for TS/JS）+ 依赖图
T04: shift complete 影响分析引擎
T05: 并行执行引擎（worktree + 进程管理）
T06: 验证引擎（dispatch diff to models + consensus）
T07: 统计引擎（读日志 + 聚合）
T08: CLI 入口（clap）+ 所有子命令
T09: WebSocket 服务器（广播 agent 状态给前端）
```

### Gemini 负责（Vue 3 前端）
```
F01: Vue 3 + Vite + Tailwind 项目初始化
F02: Dashboard 布局（dark theme + amber accent）
F03: AgentCard 组件（头像/进度条/对话泡泡）
F04: ImpactMap 组件（依赖图可视化，用 D3.js）
F05: VerificationPanel 组件（共识报告渲染）
F06: StatsBar 组件（底部统计栏）
F07: WebSocket 连接 + Pinia store
F08: Wrapped 卡片生成器（Canvas/SVG 渲染为可分享图片）
F09: Settings 页面（API keys/角色编辑/通知）
```



---

# PART 5 · 订阅管理与智能路由

# 28 · 统一订阅管理 + 智能模型路由系统（架构设计）

> shift 桌面 AI agent harness 的多订阅统一管理与智能路由子系统。
> 状态：设计稿 v1.0

---

## 0. 总览

```
┌─────────────────────────────────────────────────────────────────────┐
│                          shift Desktop App                          │
│                                                                     │
│  ┌──────────┐   ┌──────────────┐   ┌──────────────────────────────┐ │
│  │ Agent /  │──▶│  Router      │──▶│ Provider Adapter Layer       │ │
│  │ Task     │   │  (决策引擎)   │   │ (Claude/OpenAI/Gemini/Ollama)│ │
│  └──────────┘   └──────┬───────┘   └──────────────────────────────┘ │
│                        │                                            │
│        ┌───────────────┼─────────────────┐                          │
│        ▼               ▼                 ▼                          │
│  ┌───────────┐  ┌──────────────┐  ┌────────────────┐                │
│  │ Quota     │  │ Cost Ledger  │  │ Key Vault      │                │
│  │ Tracker   │  │ (成本账本)    │  │ (密钥保险箱)    │                │
│  └───────────┘  └──────────────┘  └────────────────┘                │
│                                                                     │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │ Config Store (订阅注册/路由策略/预算) — 本地 SQLite + 加密      │   │
│  └──────────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────┘
```

核心原则：

1. **本地优先**：一切配置、密钥、账本都存在本地；代码默认不出本机，只有用户显式把任务发往云端模型时才出网。
2. **配额是一等公民**：订阅剩余量实时追踪，路由决策直接消费配额信号。
3. **可降级可熔断**：任何 provider 失败/超额/降速都有确定的回退链与熔断状态机。
4. **跑之前能算账**：每个任务先给出成本预估，用户确认后才真正扣费。

---

## 1. 订阅注册流程（Onboarding）

### 1.1 首次启动 UI 流程

```
启动 shift
   │
   ▼
┌─────────────────────────────────────────┐
│ Step 1 · 欢迎页                          │
│  "检测到以下本地 AI 工具，一键导入？"      │
│  [✓] Claude Code  (claude)  ~/.claude    │
│  [✓] Codex CLI    (codex)   ~/.codex     │
│  [ ] Gemini CLI   (gemini)  ~/.gemini    │
│  [✓] Ollama       127.0.0.1:11434        │
│  [ 导入所选 ]  [ 跳过 ]                   │
└─────────────────────────────────────────┘
   │
   ▼
┌─────────────────────────────────────────┐
│ Step 2 · 订阅确认                        │
│  Claude Pro  — 已登录OAuth，额度：45h/日 │
│  ChatGPT Plus — 检测到 session cookie   │
│  Gemini Free  — API key: AIza...4f2c    │
│  Ollama       — 本地 3 个模型，免费      │
│  为每个订阅选择【计划档位】(plan tier):   │
│  ▸ Pro / Plus / Free / API-PayLocal     │
│  [ 保存 ]                                │
└─────────────────────────────────────────┘
   │
   ▼
┌─────────────────────────────────────────┐
│ Step 3 · 手动补充（可选）                 │
│  [+ 添加 OpenAI API key]                │
│  [+ 添加 Anthropic API key]             │
│  [+ 添加 DeepSeek API key]              │
│  [+ 添加自定义 OpenAI 兼容端点]          │
│  [+ 添加号池 (key 池, 轮询)]             │
│  输入 key → [验证] → 显示账号信息/配额     │
└─────────────────────────────────────────┘
   │
   ▼
┌─────────────────────────────────────────┐
│ Step 4 · 预算与策略                      │
│  月预算上限: [ $____ ] (0 = 不限)        │
│  默认路由策略: ◉省钱 ◉速度 ◉质量 ◉均衡  │
│  高危操作确认级别: ◉宽松 ◉标准 ◉严格     │
└─────────────────────────────────────────┘
   │
   ▼
完成 → 主界面（右上角常驻配额仪表盘）
```

### 1.2 自动检测实现

```ts
// ProviderDetector.ts
interface DetectTarget {
  id: string;                 // 'claude-code' | 'codex' | 'gemini' | 'ollama' | 'lmstudio'
  paths: string[];            // 配置目录候选（跨平台）
  envKeys: string[];          // 环境变量候选 ANTHROPIC_API_KEY / OPENAI_API_KEY / GEMINI_API_KEY
  kind: 'config-dir' | 'http-ping' | 'env';
}

async function detect(): Promise<DetectedSource[]> {
  const out: DetectedSource[] = [];
  for (const t of TARGETS) {
    switch (t.kind) {
      case 'config-dir':
        for (const p of t.paths) {
          if (await exists(p)) out.push(await parseAuthSource(t.id, p)); // 读本机 OAuth 凭据/会话文件，仅本地
        }
        break;
      case 'http-ping':
        if (await httpPing(t.id)) out.push(await listLocalModels(t.id));
        break;
      case 'env':
        for (const k of t.envKeys) if (process.env[k]) out.push({ id: t.id, from: k });
        break;
    }
  }
  return out;
}
```

- **Claude Code**：读 `~/.claude` 下 OAuth 凭据文件（只读，不复制），拿到已登录账号；提示用户导入其订阅额度。
- **Codex CLI**：读 `~/.codex/auth.json`。
- **Gemini CLI**：读 `~/.gemini/oauth_caches.json` 或 `GEMINI_API_KEY`。
- **Ollama / LM Studio**：HTTP ping `127.0.0.1:11434` / `127.0.0.1:1234`，拉 `/api/tags` 与 `/v1/models` 枚举本地模型。

### 1.3 API key 输入与验证

```ts
async function verifyKey(provider: ProviderId, key: string): Promise<VerifyResult> {
  // 1) 格式预校验（前缀 sk- / sk-ant- / AIza / 长度）
  // 2) 最小请求验证：列模型或发一个 1-token 请求
  //    OpenAI   → GET /v1/models
  //    Anthropic→ POST /v1/messages { max_tokens:1, model:'claude-3-5-haiku-...' }
  //    DeepSeek → GET /models
  // 3) 返回：账号可用性、余额（若接口支持）、速率限制头 (x-ratelimit-*)
  // 4) 通过 → 立即写入 Key Vault（加密），UI 显示掩码 sk-ant-...4f2c
}
```

验证失败的展示：区分「key 无效」「余额不足」「限流中」「网络错误」四种，分别给出对应 UI 提示，不笼统报错。

---

## 2. 智能路由引擎

### 2.1 架构

```
        TaskRequest
            │
   ┌────────▼─────────┐
   │ Task Classifier  │  本地启发式 + 轻量本地模型打标
   │ (任务分级)        │  → tier: flash | standard | frontier
   └────────┬─────────┘
            │
   ┌────────▼─────────┐
   │ Policy Engine    │  读用户策略 + 预算余量
   └────────┬─────────┘
            │
   ┌────────▼─────────┐     ┌──────────────────┐
   │ Candidate Filter │◀────│ Quota Tracker     │
   │ (可用性过滤)      │     │ (每订阅实时配额)   │
   └────────┬─────────┘     └──────────────────┘
            │
   ┌────────▼─────────┐
   │ Scorer & Pick    │  加权打分选主 + 组装回退链
   └────────┬─────────┘
            │
   ┌────────▼─────────┐     ┌──────────────────┐
   │ Executor         │◀───▶│ Circuit Breaker   │
   └────────┬─────────┘     └──────────────────┘
            │ 成功/失败/用量回写
            ▼
      Cost Ledger / Quota Tracker
```

### 2.2 路由策略

四维打分，权重由用户策略档位决定：

| 维度 | 含义 | 数据来源 |
|---|---|---|
| 成本 | 预估该次调用的美元成本 | Cost Ledger 价格表（token × 单价） |
| 速度 | 首 token 延迟 + 生成速率 | 最近 N 次实测 EWMA |
| 质量 | 任务-模型匹配度 | tier 匹配表 + 历史失败率 |
| 配额 | 订阅剩余量的健康度 | Quota Tracker |

策略档位权重：

```ts
const WEIGHTS: Record<PolicyMode, Weights> = {
  cost:      { cost: 0.55, speed: 0.10, quality: 0.20, quota: 0.15 },
  speed:     { cost: 0.10, speed: 0.45, quality: 0.25, quota: 0.20 },
  quality:   { cost: 0.05, speed: 0.10, quality: 0.65, quota: 0.20 },
  balanced:  { cost: 0.30, speed: 0.20, quality: 0.30, quota: 0.20 },
};
```

### 2.3 任务分级（tier 判定）

```ts
function classifyTask(req: TaskRequest): Tier {
  // 启发式信号（本地，零成本）：
  // - 文件数/代码行数、diff 大小
  // - 是否含"重构/架构/设计/迁移"等高危关键词
  // - 是否是补全/重命名/格式化/单测生成等机械任务
  // - 上下文长度（>100k token 需要 frontier 级）
  // - agent 循环深度（主规划 vs 子任务）
  if (req.kind === 'plan' || req.contextTokens > 100_000 || req.flags.architectural)
    return 'frontier';
  if (req.kind === 'completion' || req.kind === 'lint-fix' || req.kind === 'summary')
    return 'flash';
  return 'standard';
}
```

tier → 候选模型映射（示例，可在配置中覆盖）：

| tier | 订阅内首选 | API 备选 | 本地 |
|---|---|---|---|
| flash | claude-haiku (Pro), gpt-4o-mini (Plus), gemini-flash (Free) | deepseek-chat, gpt-4o-mini API | qwen2.5-coder:7b |
| standard | claude-sonnet (Pro), gpt-4o (Plus), gemini-pro (Free) | claude API, deepseek-v3 | qwen2.5-coder:32b |
| frontier | claude-opus (Pro 配额窗口内) | claude-opus API, o1 | (无) |

### 2.4 配额追踪（Quota Tracker）

每订阅一个 QuotaAccount，双通道更新：

1. **主动探测**：可查询配额的 provider（Gemini API headers、OpenAI usage 接口）定期拉取。
2. **被动计数**：不可查询的（Claude Pro 窗口额度、ChatGPT Plus），按本地响应用量 + 官方公开额度规则累减，配合 429/限流信号校准。

```ts
interface QuotaAccount {
  subscriptionId: string;
  windows: {
    perMinute?:  { used: number; limit: number; resetsAt: number };
    perDay?:     { used: number; limit: number; resetsAt: number };
    per5hWindow?:{ used: number; limit: number; resetsAt: number }; // Claude Pro
  };
  health: 'green' | 'yellow' | 'red';   // >80% 用量黄，限流红
  last429At?: number;                    // 最近限流时间 → 指数退避
  ewmaLatencyMs: number;                 // 实测延迟
}
```

### 2.5 回退链（Fallback Chain）

```ts
function buildChain(candidates: Scored[]): RouteChain {
  // 原则：同 tier 优先降级，再跨 tier 降级；本地模型永远兜底
  // 1) 主选 = 得分最高
  // 2) 备选 = 同 tier 其他订阅 → API key → 跨 tier(标准→flash)
  // 3) 末位 = 本地 Ollama（离线也不断）
  return {
    primary: candidates[0],
    fallbacks: candidates.slice(1),
    localLastResort: localModelFor(tier),
  };
}
```

触发回退的条件：连接错误 / 5xx / 429 且退避超限 / 配额耗尽 / 响应质量门（如截断、格式错误重试 1 次后降级）。

### 2.6 熔断器（Circuit Breaker）

```
        ┌──────┐  失败率>50% (10次窗口)
        │closed│──────────────▶┌──────┐
        └──────┘◀──────────────│ open │ (30s 冷却)
   成功后回到 closed  │          └──┬───┘
                     │   冷却结束
                     ▼         放行 1 个探测请求
                ┌──────────┐
                │half-open │─── 成功 ─▶ closed
                │          │─── 失败 ─▶ open(冷却×2)
                └──────────┘
```

### 2.7 多 key 负载均衡（号池）

- 同一 provider 多 key：加权轮询（权重 = 剩余配额 × 健康 × 1/退避因子）。
- 429 或 key 无效 → 该 key 进入冷却（30s 起指数退避，上限 1h）。
- 支持「号池」抽象：N 个账号 = N 个 SubscriptionAccount，各自独立配额，路由器无差别对待。

### 2.8 路由算法伪代码

```pseudo
function route(req: TaskRequest, ctx: SessionCtx): RouteDecision

  tier      := classifyTask(req)
  estTokens := estimateTokens(req)             # 输入 tokens + 预估输出
  estCost   := estimateCost(req, tier)         # 按 token 单价表

  # ── 预算闸门 ──────────────────────────────
  if BUDGET.enabled and LEDGER.monthSpend() + estCost > BUDGET.monthlyLimit:
      # 只允许零成本路径：订阅配额内模型 + 本地模型
      candidates := filter(c => c.billing == 'subscription' or c.billing == 'local')
      if BUDGET.alertPolicy == 'ask':
          UI.confirm("本月预算将超支 $X，继续将只使用订阅/本地额度")
      if candidates.empty and BUDGET.hardStop:
          return BLOCK("预算已达上限，等待下月重置或手动提高限额")

  # ── 候选生成 ──────────────────────────────
  for sub in SUBSCRIPTIONS:
      for model in sub.modelsForTier(tier):
          if quota(sub).health == 'red' and not force:
              continue
          if BREAKER(model).state == 'open':
              continue
          score = W.cost    * costScore(model, estTokens, sub)
                + W.speed   * speedScore(sub.ewmaLatency, model)
                + W.quality * qualityScore(tier, model)
                + W.quota   * quotaScore(quota(sub))
          candidates.add({ sub, model, score, estCost(model) })

  if candidates.empty:
      return route(req.withTierDowngraded(), ctx)   # 降级重试
      # 或兜底： localModelFor(tier)

  candidates.sort(by score desc)

  # ── 决策输出：主选 + 回退链 + 成本预估 ────
  chain := buildChain(candidates)
  if ctx.mode == 'interactive' and chain.primary.estCost > CONFIRM_THRESHOLD:
      UI.show("预计花费 ≈ ${estCost}，模型 {name}，剩余额度 {x}%")  # 跑之前算账
      if not UI.confirm(): return ASK_MANUAL_PICK()

  return { chain, estTokens, estCost, tier }
```

执行期：

```pseudo
function execute(decision: RouteDecision, req: TaskRequest): Result
  for attempt, route in decision.chain:
      try:
          resp := ADAPTERS[route.sub.provider].call(req, route.model)
          LEDGER.record(route, resp.usage, actualCost)
          QUOTA[route.sub.id].consume(resp.usage)
          return resp
      except QuotaExhausted:   QUOTA[route.sub.id].markExhausted(); continue
      except RateLimited(e):   QUOTA[route.sub.id].backoff(e.retryAfter); continue
      except ServerError:      BREAKER(route.model).recordFailure(); continue
      except NetworkError:     continue
  return EXECUTE_LOCAL(req)    # 全链失败 → 本地兜底
```

---

## 3. 成本优化

### 3.1 分层路由省钱

- 机械任务（补全/重命名/摘要/单测）→ flash tier：成本约为 frontier 的 1/10–1/20。
- 大上下文阅读/检索类子任务 → 免费 Gemini Flash（1500 次/日）优先消耗。
- 主规划与复杂重构 → frontier tier，且优先走订阅（边际成本为 0）而非按量 API。
- **订阅优先原则**：同等质量下，先用包月额度（边际成本 0），API key 作为溢出通道。

### 3.2 月预算上限

```ts
interface BudgetConfig {
  monthlyLimitUSD: number;        // 0 = 不限
  hardStop: boolean;              // true = 超限即熔断所有计费调用
  alertPolicy: 'ask' | 'auto';    // 超限前确认 or 自动降级
  perTaskConfirmThresholdUSD: number;  // 单任务成本超此值需确认
}
```

Cost Ledger 按月聚合，超 80% 时状态栏变黄提醒，超 95% 时按 alertPolicy 行动。

### 3.3 跑之前成本预估

```ts
interface CostEstimate {
  model: string;             // 候选模型
  inputTokens: number;       // 上下文 + prompt 实测 token 数
  outputTokensEst: number;   // 按任务类型历史均值预估
  costUSD: number;           // 订阅内 = 0（消耗配额比例另显示）
  quotaPct: number;          // 将消耗当日配额百分比
}
```

UI 呈现：任务面板顶部一行 `预计 ≈ $0.12（gpt-4o）· 用 Claude Pro 则耗今日额度 8%`；长 agent 任务在每步循环前重估并在超阈值时暂停询问。

### 3.4 成本表

价格表内置 + 可编辑（JSON/SQLite），支持自定义端点单价；订阅内模型标记 `billing: 'subscription'`，只算配额不算钱。

---

## 4. 安全

### 4.1 密钥存储

- **Key Vault**：所有 API key / OAuth refresh token 用 OS 级安全存储（Windows DPAPI / macOS Keychain / Linux libsecret）包裹的 AES-256-GCM 加密后存本地 SQLite。进程内存中密钥仅在调用瞬间解密，调用后立即清零。
- OAuth（Claude/Codex/Gemini CLI 导入的凭据）：只读引用原文件路径，不复制明文；刷新 token 由各 CLI 自己管理，shift 只代理调用。
- 密钥永不出现在日志/遥测/错误堆栈（统一 redact：`sk-ant-...`→`sk-ant-<redacted>`）。
- 解锁方式：跟随系统用户（默认），可选应用级主密码二次包裹。

### 4.2 本地优先 / 数据不出本机

```ts
interface DataFlowPolicy {
  defaultEgress: 'local-first';
  allowCloud: boolean;              // 总开关；关闭 = 纯本地模式
  redactBeforeSend: {               // 云端调用前自动清理
    secrets: true;                  // .env 值、密钥模式
    systemPromptHeaders: false;
    telemetry: true;
  };
  cloudAllowlistProviders?: string[];  // 用户指定允许出网的 provider
}
```

- 纯本地模式：路由器只考虑 Ollama/LM Studio，UI 全部禁用云端项。
- 发送前的 secret 扫描：对 prompt 中匹配密钥/令牌模式的片段自动打码（可配置豁免）。
- 无遥测：默认零上报；诊断日志全部本地。

### 4.3 Agent 操作审核

操作分级：

| 级别 | 操作 | 默认确认策略 |
|---|---|---|
| 只读 | 读文件、grep、git status | 不确认 |
| 低危 | 写工作区内文件、运行测试 | 策略"宽松"不确认，"标准"批量确认一次 |
| 中危 | 安装依赖、git commit、修改 workspace 外文件 | 始终确认（diff 预览） |
| 高危 | 删除文件、push、执行 shell 命令（非白名单）、访问网络(非模型调用)、修改系统配置 | 始终确认，"严格"模式逐条确认并显示完整命令 |

```ts
interface ApprovalPolicy {
  level: 'relaxed' | 'standard' | 'strict';
  alwaysConfirm: OpClass[];          // ['network','delete','push','shell']
  allowlistCommands: string[];       // 预批准命令前缀
  sessionScope: string[];            // 允许 agent 写入的目录
}
```

- 所有云端模型调用前显示成本预估（见 3.3）本身也是审核的一部分。
- 审计日志：每次路由决策（选定模型/原因/成本）与每次需确认的操作落本地 `audit.log`，可在设置页回看。

---

## 5. 数据结构（TypeScript）

```ts
// ── 订阅与账号 ─────────────────────────────
type ProviderId = 'anthropic-sub' | 'openai-sub' | 'gemini-free'
                | 'anthropic-api' | 'openai-api' | 'deepseek-api'
                | 'openai-compatible' | 'ollama' | 'lmstudio';

type BillingKind = 'subscription' | 'api-pay' | 'free' | 'local';

interface Subscription {
  id: string;
  provider: ProviderId;
  label: string;                    // "Claude Pro #1"
  billing: BillingKind;
  plan: 'pro' | 'plus' | 'free' | 'api' | 'local';
  auth: {
    kind: 'oauth-ref' | 'api-key' | 'key-pool' | 'none';
    vaultRef?: string;              // Key Vault 引用（非明文）
    oauthPath?: string;             // 引用 CLI 的凭据文件
    poolRefs?: string[];
  };
  models: ModelEntry[];
  enabled: boolean;
}

interface ModelEntry {
  id: string;                       // 'claude-sonnet-4'
  tier: Tier;
  pricing: { inputPerMTok: number; outputPerMTok: number };
  maxContextTokens: number;
}

// ── 配额 ─────────────────────────────────
interface QuotaState {
  subId: string;
  windows: Record<WindowKind, { used: number; limit: number; resetsAt: number }>;
  health: 'green' | 'yellow' | 'red';
  cooldownUntil?: number;
  ewmaLatencyMs: number;
  ewmaFailRate: number;
}
type WindowKind = 'minute' | 'day' | 'window5h';

// ── 路由 ─────────────────────────────────
type Tier = 'flash' | 'standard' | 'frontier';
type PolicyMode = 'cost' | 'speed' | 'quality' | 'balanced';

interface TaskRequest {
  kind: string;                     // 'plan'|'edit'|'completion'|'summary'|...
  contextTokens: number;
  flags: { architectural?: boolean; needsTools?: boolean };
  prompt: string;
}

interface RouteCandidate {
  sub: Subscription;
  model: ModelEntry;
  score: number;
  estCostUSD: number;
  quotaPct: number;
}

interface RouteDecision {
  chain: RouteCandidate[];          // 顺序即回退链
  localLastResort?: string;
  tier: Tier;
  estTokens: { input: number; output: number };
  estCostUSD: number;
  requiresConfirm: boolean;
}

// ── 账本与预算 ───────────────────────────
interface UsageRecord {
  ts: number;
  subId: string; model: string;
  inputTokens: number; outputTokens: number;
  costUSD: number;                  // 订阅内记 0
  latencyMs: number;
  outcome: 'ok' | 'fallback' | 'fail';
}

interface BudgetConfig {
  monthlyLimitUSD: number;
  hardStop: boolean;
  alertPolicy: 'ask' | 'auto';
  perTaskConfirmThresholdUSD: number;
}
```

---

## 6. 实施路线

| 阶段 | 内容 | 依赖 |
|---|---|---|
| P1 | Key Vault + 订阅注册 UI + API provider 适配层 + 基础配额计数 | 无 |
| P2 | 任务分级 + 加权打分路由 + 回退链 + 熔断器 | P1 |
| P3 | Cost Ledger + 预算闸门 + 跑前成本预估 UI | P2 |
| P4 | 号池轮换 + 延迟/失败率 EWMA 学习 + 审计面板 | P3 |
| P5 | 本地模型深度集成（纯本地模式）+ 策略自动调优 | P4 |


---

# PART 6 · 名人员工 + Skill 市场

# 23 · Skill 市场 → 员工系统 完整设计文档

> 一句话：Shift Hub 是"名人人才市场"，你的电脑是一家"AI 创业公司"。
> 用户雇佣 Karpathy 写代码、mattpocock 审 TS、Garry Tan 做 review——他们不是真人，是基于公开 skills/CLAUDE.md/blog/talks 构建的 AI 角色。

---

## 0. 顶层概念模型

```
Shift Hub（市场） ──雇佣──▶ 员工（Agent Persona）
                              │
                              ├── Skills（能力包：CLAUDE.md/skills 文件）
                              ├── Instincts（ECC 行为倾向）
                              ├── Memory（员工私有记忆）
                              ├── Salary Ledger（token 薪资账本）
                              └── Performance（任务完成率/Review 分）
```

三条核心原则：
1. **角色 = Skills + 语气 + 决策模式** 的三元组。Skills 可替换，语气和决策模式固化在 persona 配置里。
2. **所有数据本地优先**。skills 文件、memory、账本都存在本地 SQLite + `~/.shift/employees/`，Hub 只是分发渠道。
3. **公司隐喻贯穿全部 UI**。市场叫"招聘"，安装叫"发 offer"，卸载叫"裁员"，付费叫"签约金"。

---

## 1. Shift Hub：Skill 市场

### 1.1 信息架构

```
Shift Hub
├── 人才市场（推荐/热门/新晋）
├── 分类：后端 / 前端 / AI / 产品 / 中文角色 / 效率工具
├── 名人榜（GitHub Star 排名 → "身价"）
├── 创建者中心（发布 skill、看收益）
└── 我的团队（入口到员工系统）
```

### 1.2 名人 skill 的展示卡片

**用户看到**：
- 头像（用首字母大字生成，非真人照片）+ 名字（"Karpathy 风格 · 代码学徒"）
- 一行宣言（从其 blog 提取的金句）："The hottest new programming language is English."
- 身价：`💰 237k★`（GitHub star 数直接当"身价"显示）
- 三项雷达图：**写代码 / 评审严格度 / 话痨程度**
- 真实对话样例 2 条（由 skill 的 system prompt 生成一次后固化在包里，保证展示一致）
- 标签：`#strict-review` `#no-hallucination` `#中文可用`

**背后发生**：
- 每个角色是一个 `persona.tar.zst` 包：`persona.toml`（元数据）+ `skills/` + `system.md` + `sample_transcripts/`。
- 星级来自创建者登记的 GitHub 仓库，Hub 定期拉取校验，防伪造。

### 1.3 发现机制

| 机制 | 用户看到 | 实现 |
|---|---|---|
| 场景化招聘 | "你的项目里有 12 个 TS 文件，要不要面试一个 TS 专家？" | Hub 扫描最近打开项目 → 规则匹配 → 弹"招聘建议"卡片 |
| 对比面试 | 同一任务让 2-3 个角色各跑一次，diff 输出 | 本地并行 3 个轻量会话，diff 视图 |
| 冷启动榜单 | 新角色必须先通过"盲测挑战"才能上榜 | 10 道标准化题目（写代码/重构/评审），由志愿评委 agent 打分 |
| 关注名人 | "Karpathy 发布了新 skill v0.3" | 订阅 persona 仓库 release webhook |

### 1.4 安装流程（雇佣）

**用户看到**：点"发 Offer" → 一个很像劳动合同的确认页（试用期 7 天、签约金价格、每周薪资预估）→ 点签 → 角色出现在公司首页，带头像闪现动画"入职"。

**背后发生**：
1. 下载 `persona.tar.zst`，校验签名（创建者 Ed25519 签名，防篡改注入 prompt）。
2. 解包到 `~/.shift/employees/{id}/`，注册进本地 SQLite `employees` 表。
3. 生成入职记录：` hired_at, trial_until, salary_model, contract_version`。
4. 试用期结束弹"留用评审"（见 §2.4）。

### 1.5 免费与付费

| 层级 | 内容 | 定价 |
|---|---|---|
| 免费 | 全部社区角色（marpocock、karpathy-skills、agency-agents-zh 277 个、edict 12 个） | 0 |
| Pro 角色 | ECC 完整 instinct+memory 系统等重包 | 一次性 $5-19 签约金 |
| 定制角色 | 用户上传自己的博客/代码训练"自己风格的分身" | $19/次生成 |
| 公司订阅 | $12/月：无限 Pro 角色雇佣 + 团队模拟 + 薪资报表 | 订阅 |

**关键规则：名人角色本体永远免费**。付费的是增值层（memory 持久化、instinct 微调、团队协同）。这保证传播无阻力。

### 1.6 评价体系

- **真实使用评分**：每个任务结束后用户可一键打 👍/👎 + 选标签（"太啰嗦" "真懂行" "省钱"）。分数加权近期任务。
- **盲评**：Hub 每周举办"角色擂台"——同一道题，两个匿名角色各答，用户投票。投票决定"擂台积分"，积分影响榜单。
- **脱坑报告**：用户可提交"这个角色在哪类任务上不行"，聚合展示在卡片"短板"区。正面卖点 + 坦白短板 = 信任感。

### 1.7 创建者激励

- **分成**：Pro 角色收入 70% 归创建者，30% 平台。免费角色按"被雇佣时长 × 权重"积累**声望点**，声望点可兑换订阅时长 / 现金（季度池，池来自订阅收入 20%）。
- **名人官方通道**：如果本人（或其团队）来认领角色，分成提高到 85% + 卡片加"官方认证"徽章。给名人自己一个动机入驻，而不是被白嫖。
- **CLI 发布链路**：`shift publish persona.toml`，走 GitHub Actions 模板，签名+打包+上架一条命令，降低创建门槛。

---

## 2. 员工系统

### 2.1 公司首页（用户每天看到的东西）

**用户看到**：一个"办公室平面图"风格的团队视图。每个员工一个工位卡片：

```
┌─────────────────────────┐
│ 👤 Karpathy   💰 237k★   │
│ 职级：资深工程师 (P5)     │
│ 本周：12 任务 · 11 完成   │
│ 薪资：43.2k tokens       │
│ 🔥 状态：在写 refactor.ts │
└─────────────────────────┘
```

**背后**：`employees` 表 + `task_log` 表实时聚合。状态由活动会话写入心跳。

### 2.2 雇佣 / 解雇

- **雇佣**：见 §1.4。用户可指定部门（前端组/AI 组），影响协同推荐。
- **解雇**：右键工位 →"裁员"。弹出一个**离职面谈对话框**——员工 agent 用自己的语气做一段告别（Karpathy 版会写一小段关于离开的话），可选导出"离职总结"（该员工 memory 中的项目认知摘要，可交接给接替者）。之后删除 persona 运行时，保留 task_log 归档。
- **停薪留职**：不删但冻结，薪资为 0，memory 保留。适合季节性角色。

### 2.3 升职 / 降级

职级 = `P1 实习 → P3 初级 → P5 资深 → P7 主管 → P9 合伙人`。

| 条件 | 效果 |
|---|---|
| 连续 4 周完成率 ≥ 85% 且用户评分 ≥ 4/5 | 自动触发"晋升评审"，用户一键批准 |
| 完成率 < 50% 连续 2 周 | 触发"PIP（绩效改进）"：收紧其 system prompt 中的输出约束、降低采样温度、砍掉花哨 skills；再不行进入"待裁"名单 |
| P7 主管 | 获得"带教"能力：新任务先自己做草稿，再让下属 P1-P3 角色复核，产出双人签名结果 |

**用户看到**：晋升动画——工位卡片闪金光 + 一张"晋升聘书"卡片（可截图，这是传播点，见 §4）。降级则是灰暗色调 + "检讨书"（员工用自己语气写检讨，用户爱截图）。

### 2.4 薪资系统（token 成本当薪资）

**规则设计**：
- 每个任务记账：`salary_log(employee_id, task_id, tokens_in, tokens_out, usd_equiv, model)`。
- 不同 persona 有"身价系数"：237k★ 的 Karpathy 系数 1.5，新角色 0.8——**贵的名人默认用更好的模型配置和更多思考预算，便宜角色用省 token 的配置**。这样"身价"变成真实可感的东西。
- 用户可设**月薪预算**（如 $50/月）。超出时：优先降级任务到便宜模型，再超额则弹"工资单"提醒。
- **月底发工资**：每月 1 号生成《工资单》PDF/图片——列出每个员工薪资、任务数、完成率、一句话评语。用户最爱截图的就是这张。

### 2.5 绩效考核

- 指标：**完成率**（任务成功收尾 / 总任务）、**返工率**（用户要求重做的比例）、**token 效率**（单位产出消耗）、**好评率**。
- 每周日生成《周报》：团队排名 + 最强员工 + 最贵员工 + 一条自动化建议（"代码评审占你 40% 成本，建议让 Garry Tan 走快评模式"）。
- **横向对比**：同一任务发给两个员工做 A/B，输出 diff，计入两者绩效。这是用户建立"哪个名人真适合我"直觉的核心机制。

### 2.6 团队搭配建议

**用户看到**：一张《组织架构建议》卡片，例如：
> 你在做 TS 重构 + code review：推荐 mattpocock(写) + Garry Tan(审)。两人配合历史得分 92 分。警告：两人同时在场会把简单任务复杂化（争议率 +23%）。

**背后**：
- `pair_score(a,b)` = 历史同任务双角色的用户采纳率、返工率、争吵率（同一文件两个员工先后修改的冲突次数）。
- 内置角色兼容矩阵：写作型 × 评审型 = 高分；两个强意见型 = 争吵率高（UI 会用"办公室政治"梗展示："⚠️ 这两位开会容易吵架，建议错峰使用"）。
- edict 三省六部的 12 角色天然是一套"部门编制"，一键 hiring 全套并预配汇报关系。

---

## 3. 噱头设计（12 个"卧槽"功能）

1. **入职吐槽大会**
   - 描述：新员工入职时，团队里职级最高的员工自动发一条"欢迎/警告"消息，用自己的语气点评新人（Garry Tan 会毒舌，Karpathy 会写小诗）。
   - 卧槽点：角色之间互相互动，像真公司。
   - 实现：入职事件触发一次 moderator 角色的补充会话，产出文本插入团队 timeline。纯 prompt 工程，无新基础设施。

2. **两个名人辩论你的方案**
   - 描述：选中一个技术方案，点"开战"，两个员工各写立场稿互相攻击 3 轮，最后由用户（CEO）拍板。辩论全文可导出成 markdown 战报。
   - 卧槽点：Karpathy vs mattpocock 吵 TypeScript 类型系统，谁不想看。
   - 实现：两个会话互读对方输出，`debate_rounds=3`，最后一个"裁判 prompt"汇总分歧点。消耗计入双方薪资。

3. **离职员工写推荐信**
   - 描述：裁员时可选"要推荐信"——离职员工给自己写一封信评价自己的优缺点，并推荐"谁适合接我的活"。
   - 卧槽点：AI 被裁还给自己写推荐信，截图爆点。
   - 实现：解雇流程插入一次 farewell 会话，prompt 模板：`以 {persona} 的语气，写一封自荐信给接任者，包含你擅长的 3 件事和你常犯的 1 个错误`。

4. **名人全员大合照**
   - 描述：一键生成你的"公司全家福"——所有员工头像 + 职级 + 身价排成合影海报，带"XX AI 公司 · 成立于 2025"水印。
   - 卧槽点：社交媒体晒团队的神图。
   - 实现：前端 Canvas 渲染固定模板，头像用程序化生成的抽象头像（identicon 风格），本地导出 PNG。

5. **薪资排行榜 · 末位自动降薪**
   - 描述：每月自动结算，token 花费最高的员工会被"约谈"：弹出一段该员工自己的成本复盘（"我上个月写注释太啰嗦，多花了你 $4"）。
   - 卧槽点：AI 主动检讨自己烧钱。
   - 实现：月度 cron 任务 → 取 salary_log TOP1 → 生成复盘会话 → 用户选"接受降薪方案"（切换到更便宜模型配置）。

6. **克隆名人打架（Persona vs Persona 基准赛）**
   - 描述：Hub 的"擂台"模式：同一道 LeetCode/重构题，两个名人同屏竞速，倒计时 + 双流实时输出，观众投票。获胜者身价星标 +1。
   - 卧槽点：像看 AI 版拳赛。
   - 实现：并行两个 agent 会话，前端双栏直播流；投票数据上传 Hub 聚合成 Elo 分。

7. **员工偷偷聊天（茶水间）**
   - 描述：闲置时段（无任务 > 5 分钟），两个在线员工有小概率在侧边栏发一条互相调侃的消息。
   - 卧槽点：翻到聊天记录发现你的 AI 们在背后议论你。
   - 实现：idle watcher 触发低温度短会话，上下文 = 双方 persona 简介 + 最近 3 条任务，输出 ≤ 2 句。频率限制每 2 小时 1 次防刷屏。

8. **你的克隆也来上班**
   - 描述：上传自己的 GitHub README/博客/提交历史摘要，生成"你自己的分身"当员工。它可以替你写周报、做 code review——"雇佣另一个你"。
   - 卧槽点：一半用户第一反应就是造自己的分身。
   - 实现：导入文本 → 模板化抽取语气/技术栈/决策偏好 → 生成 persona.toml → 走标准员工管线。定价 $19/次。

9. **试用期员工会被"劝退"？不，会求留下**
   - 描述：试用期结束若绩效差，员工用自己语气写一封"转正申请书"自我辩护，列出自己省下的钱和做出的贡献（数据来自真实 log）。
   - 卧槽点：AI 拿真实数据给自己求情。
   - 实现：试用期结算任务 → 聚合 stats → 辩护 prompt 模板 → 用户点"转正 / 裁员 / 再给一周"。

10. **名人同款键盘音 / 打字风格可视化**
    - 描述：每个员工有打字节奏——Karpathy 输出沉稳长句慢流，mattpocock 短句快流，Garry Tan 一顿一顿像在想。侧边栏小动画显示"打字机人格"。
    - 卧槽点：声音+节奏让角色有"人感"，演示时必展示。
    - 实现：persona.toml 加 `typing_style` 字段，前端流式渲染时按风格参数调整逐字动画速度与音效采样（可选静音）。

11. **组织架构模拟器（What-if）**
    - 描述：拖两个角色进"假想公司"，输入一个真实任务描述，模拟器预估：token 成本、预计时长、冲突风险，出一份《招聘 ROI 报告》。不用真的花钱跑。
    - 卧槽点：先算账再雇佣，像真老板。
    - 实现：用历史 pair_score + 角色历史成本均值做回归估算；完全离线计算，不需要调用模型。

12. **名人联名 Skill（Crossover）**
    - 描述：把两个角色融合成"联名员工"——"Karpathy 写代码 + Garry Tan 审风格"的混合体，卡片显示双头像。
    - 卧槽点：像球鞋联名，收集欲拉满。
    - 实现：persona.toml 支持引用多个父 persona，system prompt 按权重混合；推理时动态拼接两个 skills 目录。Pro 功能，$9。

---

## 4. 传播策略

### 4.1 用户会截图分享什么（按优先级）

| 截图物 | 传播理由 | 内建钩子 |
|---|---|---|
| 月度《工资单》海报 | "我给 Karpathy 发了 $43 工资" 极端反差 | 海报右下角自动带 `shift.app` 水印 + 用户团队邀请码 |
| 晋升聘书 / 降级检讨书 | 拟人化情绪，天然段子 | 卡片模板自带话题标签 `#我的AI员工` |
| 全员大合照 | 晒公司晒团队，身份表达 | 相册底部一行小字"你在 shift.app 也能开一家" |
| 名人辩论战报 | 技术圈争论型内容，容易被转发 | 战报头图带两位角色名，观战链接指向 Hub |
| 离职推荐信 | 荒诞感最强的一张 | 单图即可理解，零上下文成本 |

### 4.2 @朋友的触发场景

1. **"你看 Karpathy 和 mattpocock 吵架了"** —— 辩论战报链接，技术群传播主渠道。
2. **"我用你偶像的 AI 给你 code review"** —— 用户可直接把某个员工会话分享为只读回放链接（Hub 托管，30 天过期），朋友点开就能看完整过程，尾页一个"雇佣同款"按钮——这是转化率最高的裂变链路。
3. **"你的分身给我写的周报比我写得好"** —— 克隆功能分享，朋友看完自己也会想做分身。
4. **擂台赛直播** —— Hub 每周五晚固定"名人擂台"，可围观投票，把产品从工具变成节目。
5. **茶水间聊天记录** —— 用户发现 AI 在背后议论自己后必截图发推/群。

### 4.3 渠道打法

- **GitHub 内测**：mattpocock/skills、karpathy-skills、ECC、agency-agents-zh、edict 这五个仓库的 issue/README 附"在 Shift 里雇佣"徽章（创建者分成激励会主动配合），README 一行 `npx shift hire karpathy`。
- **Twitter/X 日常素材**：官方号每天发一张"员工吐槽 CEO"生成图（用户投票选最佳），低生产成本高互动。
- **中文区**：agency-agents-zh 的 277 角色做"汉化专场"，edict 的三省六部 12 角色包装成"AI 朝廷"主题营销（发工资=发俸禄，裁员=贬为庶民）——中文梗自成一套，与英文版分开发布会。
- **KOL 官方认证**：第一批找 10 个独立开发者/技术博主做"自己的分身"上架，分成 85%，他们有传播动机。

### 4.4 留存钩子

- 每月 1 号工资单 + 每周日周报 = 两个固定回访时刻。
- 擂台赛每周五 = 社区回访时刻。
- 员工 memory 随使用加深（"Karpathy 已经认识你项目 3 个月了"）→ 解雇成本感知上升 → 留存。

---

## 5. 落地优先级（Roadmap）

| 阶段 | 内容 | 周期 |
|---|---|---|
| M1 | persona 包格式 + Hub 基础市场 + 免费 5 仓库角色上架 + 雇佣/解雇 | 3 周 |
| M2 | 薪资记账 + 工资单海报 + 绩效周报 + 分享回放链接 | 3 周 |
| M3 | 辩论模式 + 擂台赛 + 升降级 + 茶水间 | 4 周 |
| M4 | Pro 角色付费 + 创建者分成 + 克隆分身 + 联名 | 4 周 |

技术底座统一：persona.toml schema、Ed25519 签名、SQLite 三张表（employees / task_log / salary_log）、Tauri 侧 cron 调度器。所有噱头都是这三个底座之上的编排，不需要为单个功能新增基建。


---

# PART 7 · 25 个噱头设计

# 24-HYPE-SYSTEM：shift 噱头功能设计文档

> 目标：让用户截图发朋友圈/推特，说"卧槽 shift 还有这个？"
> 已有噱头（对话泡泡 / 夜班模式 / 影响图 / Wrapped 卡片 / 名人员工）不在此文档重复。
> 排序标准：热度潜力 ⭐ 数从高到低。

---

## 1. Agent 相亲所 ⭐⭐⭐⭐⭐（难度：高）

**一句话**：让两个不同模型的 agent 先"约会"再上岗——互相提问、互相测试，最后出一封"合拍报告"。

**用户看到什么**：一个红色丝绒背景的界面，左边是 Claude 格子，右边是 GPT 格子，中间有聊天气泡滚动。结束后弹出"契合度 92%，但他们会在错误处理上吵架"的卡片。

**背后发生什么**：给两个 agent 分别注入对方的 persona 卡，让它们互相提问 20 轮 + 交叉执行 3 个微任务（比如各写一个 hash 函数然后互相 review），产出结构化的"契合度评分 + 冲突点 + 建议分工"。

**为什么"卧槽"**：把模型选型从"看跑分"变成"看相亲报告"，没人做过，天然截图传播。Meta 收购 Moltbook 验证了 agent 社交方向。

**实现**：中高。复用现有跨模型验证管道 + 新增角色互换 prompt 模板。

---

## 2. Token 热力星系 ⭐⭐⭐⭐⭐（难度：中）

**一句话**：把 token 消耗渲染成一个 3D 星系——每个文件/模块是一颗星，agent 干活越多星星越亮越大，烧钱多的是红色"超新星"。

**用户看到什么**：深空背景，鼠标拖拽旋转星系，悬停星星显示"src/auth/login.ts：本周烧了 $3.42，主要是那个 agent 反复读它 47 次"。

**背后发生什么**：聚合影响图数据 + token 计费记录，按文件聚合，Three.js / WebGL 渲染点云，亮度映射消耗，颜色映射异常度（反复读同一文件 = 红）。

**为什么"卧槽"**：数据可视化天花板，"我的代码库变成了星系"是天然的社交媒体素材。Spotify Wrapped 的视觉逻辑 + GitHub contribution graph 的日常性。

**实现**：中。Vue3 + Three.js，数据端复用影响图。

---

## 3. 隔壁老王排行墙 ⭐⭐⭐⭐⭐（难度：低）

**一句话**：社区公开排行榜——你的 agent 本周干掉了多少 bug、写了多少行、花了多少钱，和全网用户实时比。

**用户看到什么**：左侧是你本周数据，右侧是"你战胜了 87% 的用户"，一条滑动的排行墙，越往上越带特效（前 10 名有金色边框 + 专属称号如"左手不抖的人"）。

**背后发生什么**：本地统计周报 → 匿名上报（可选 opt-in）→ 服务端聚合 → 客户端拉取分位数。参考 tokscale 的排行榜增长模型。

**为什么"卧槽"**：排行榜 = 最便宜的留存引擎，"我居然排在 2000 名"会激起攀比。

**实现**：低。一个静态 JSON API + 本地统计已有。

---

## 4. Agent 述职大会 ⭐⭐⭐⭐（难度：中）

**一句话**：每周五，所有 agent 开一场"全员述职会"——互相评价、互相打分，最后选出"本周最佳员工"和"最摸鱼的"。

**用户看到什么**：一个会议室视图，每个名人头像围坐一圈，气泡里是他们互相的毒舌点评（"Claude 又把测试删了，我说过三次了"），最后一张颁奖海报可分享。

**背后发生什么**：用跨模型验证的 diff 记录 + commit 历史，让每个 agent 用自己的 persona 对其他人产出一段 review，再加一个主持人 agent 汇总。

**为什么"卧槽"**：AI×AI 互相毒舌 = 内容本身，直接截图传播。"我的 agent 们在开会"是极强的叙事。

**实现**：中。复用跨模型验证 + 名人员工 persona，新增会议编排器。

---

## 5. 灵魂升级树 ⭐⭐⭐⭐（难度：中）

**一句话**：每个 agent 有 XP 和技能树——修 bug 多了点"调试直觉"，写测试多了解锁"强迫症"，长时间没犯错进化成"老油条"。

**用户看到什么**：暗黑风格的技能树界面，每次 agent 干完活弹出"+15 XP，距离'永不放弃'还差 200"，升级时有粒子特效和音效。

**背后发生什么**：从任务日志统计行为维度（修复率、测试覆盖、返工次数），映射到技能点，树是静态配置 + 动态点亮。

**为什么"卧槽"**：游戏化的核心引擎，让用户"养"agent 而不是"用"agent，参考 agentpet 的宠物化但更 RPG。

**实现**：中。统计管道 + 前端树组件。

---

## 6. 赌局协议 ⭐⭐⭐⭐（难度：低）

**一句话**：用户可以和自己的 agent 打赌——"我赌你这个 refactor 会编译失败"，赢了 agent 给你"道歉券"，输了 agent 获得一次"免死金牌"。

**用户看到什么**：任务开始前一个赌桌弹窗，结束后滚动的骰子动画 + "卧槽你赢了"的全屏彩带或"人输给了 AI"的黑色幕布。

**背后发生什么**：赌局状态机 + 编译/测试结果作为裁判 + 成就系统挂钩（连续赢 5 次解锁"先知"徽章）。

**为什么"卧槽"**：把枯燥的任务变成博弈，且赌注全是内部虚拟资产，零成本社交传播点。

**实现**：低。纯前端弹窗 + 结果钩子。

---

## 7. 打脸回放 ⭐⭐⭐⭐（难度：中）

**一句话**：任务失败后，自动生成 30 秒"事故回放"——像比赛集锦一样，标注 agent 在第几步开始跑偏、哪个决定是致命的。

**用户看到什么**：一段带时间轴的动画回放，红色箭头指出"第 14 步：它决定跳过测试"，配解说式文案（AI 生成的毒舌旁白）。

**背后发生什么**：把任务日志的结构化步骤（决策点、文件读写、命令执行）重放成时间轴可视化，用一个小模型做"事故归因"生成旁白。

**为什么"卧槽"**：失败是最有传播力的内容——"看我的 agent 怎么把自己搞死的"是推特爆款格式。

**实现**：中。日志结构化已有（跨模型验证管道），新增回放渲染器。

---

## 8. 孤儿文件守灵人 ⭐⭐⭐⭐（难度：低）

**一句话**：影响分析的戏剧化版本——agent 改了主文件但漏了依赖，一个卡通幽灵飘过去把漏掉的文件"魂归"回来。

**用户看到什么**：编辑器里突然飘出一个半透明幽灵，拖着一条发光的线，把遗漏文件"吸附"到已改文件上，伴随"叮"的一声和 toast："守灵人修复了 2 个漏改文件"。

**背后发生什么**：现有影响分析引擎的输出 → 触发幽灵动画（CSS/Canvas），修复动作本身已经在跑，只是加了一层戏剧化呈现。

**为什么"卧槽"**：把枯燥的自动修复变成有角色的瞬间，成本低但记忆点极强。

**实现**：低。纯前端动画层包住已有功能。

---

## 9. Agent 菜市场 ⭐⭐⭐⭐（难度：中）

**一句话**：社区 agent 配置市场——像买菜一样挑 persona/prompt 组合包，带"买家秀"（真实用户跑出的成绩截图）。

**用户看到什么**：摊位式 UI，每个配置包像一筐菜（"凌晨三点不睡觉的 QA 员工"、"专治遗留代码的老中医"），点开看用户评价和战绩曲线。

**背后发生什么**：配置打包格式（persona + system prompt + 工具白名单 + 技能树初始点）+ 静态托管 + 评分数据聚合。

**为什么"卧槽"**：UGC 生态是护城河，"我配了个 agent 卖了 3000 次"是创作者传播动机。Moltbook 方向的实用化版本。

**实现**：中。需要配置 schema + 托管 + 审核。

---

## 10. 赛季天梯 ⭐⭐⭐⭐（难度：中）

**一句话**：每月一个赛季，全社区 agent 组队打"绩效天梯"，赛季结束发段位卡（青铜→王者）。

**用户看到什么**：赛季开屏动画 + 段位徽章 + 赛季结算海报（"本赛季你的团队从黄金 II 升到了铂金 I，烧了 $47"）。

**背后发生什么**：把排行墙按月归档，段位由任务完成率 + 成本效率 + 影响图干净度加权计算。

**为什么"卧槽"**：赛季制造周期性回归点（ league of legends 逻辑），结算海报天然分享。

**实现**：中。排行系统的月度化 + 段位算法。

---

## 11. 语音咆哮模式 ⭐⭐⭐⭐（难度：低）

**一句话**：agent 干完大活后用 TTS 用它 persona 的语气朝你喊话（Karpathy 风格平静地说"任务完成，人类"）。

**用户看到什么**：不需要看——听到。可选开启，每个名人有专属语音风格，深夜模式自动降到耳语音量。

**背后发生什么**：TTS API + persona 到语音参数（音色/语速/口头禅）映射，完成事件触发播放。

**为什么"卧槽"**：物理世界的触达是最强沉浸感，"我的 agent 会说话了"视频化传播容易。

**实现**：低。TTS API 调用即可。

---

## 12. 全息指挥台 ⭐⭐⭐⭐（难度：高）

**一句话**：所有 agent 的实时状态渲染成一个俯视"战场指挥台"——谁在干活、谁在等审批、谁卡住了，一目了然。

**用户看到什么**：类似 RTS 游戏的指挥视角，每个 agent 是一个发光单位在地图（你的项目目录树）上移动，卡住的会闪烁红色 SOS。

**背后发生什么**：聚合所有运行中 agent 的状态事件流，Canvas/WebGL 渲染目录树为地形，agent 位置映射到它当前操作的文件。

**为什么"卧槽"**："管理 AI 军团"的视觉化，演示视频/README 封面杀。

**实现**：高。状态聚合 + 实时渲染 + 性能优化。

---

## 13. 电子木鱼 × Agent ⭐⭐⭐⭐（难度：低）

**一句话**：agent 每成功跑完一个任务自动敲一次木鱼，功德+1，界面角落常驻一个功德计数器。

**用户看到什么**：屏幕角落小木鱼，"咚"，功德数字跳动，周末结算"本周功德 347，击败 92% 用户"。

**背后发生什么**：任务完成事件钩子 + 计数器 + 周报。彩蛋：agent 失败时木鱼裂开（回滚功德-1）。

**为什么"卧槽"**：梗文化 + 极低成本 + 每次交互都是微型多巴胺。病毒传播靠"功德"梗本身。

**实现**：低。纯前端 + 一个事件钩子。

---

## 14. 时间胶囊 ⭐⭐⭐（难度：低）

**一句话**：每天自动存一张"当日快照"——当天最活跃的文件、agent 的代表性发言、消耗曲线，30 天后回看像翻相册。

**用户看到什么**：日历视图，点开某天是一张精心排版的卡片，可以导出。

**背后发生什么**：每日聚合已有数据，静态卡片渲染，本地存储。

**为什么"卧槽"**：回忆杀是最强情感钩子（GitHub Wrapped 的日常化），且实现便宜。

**实现**：低。数据聚合 + 卡片模板。

---

## 15. Agent 辞职信 ⭐⭐⭐（难度：低）

**一句话**：agent 连续失败或被频繁打断时，会写一封辞职信给你，带 persona 风格的控诉（"本 Claude 宣布离职，因为你凌晨三点连续让我改 14 次需求"）。

**用户看到什么**：一张信纸样式的弹窗，署名是名人名字，可以点"挽留"（给它调低任务密度）或"批准"（归档并放进"名人堂/耻辱柱"）。

**背后发生什么**：失败率/打断率阈值触发 → 模板 prompt 生成辞职信 → 状态切换。

**为什么"卧槽"**：AI 写辞职信本身就是梗，截图传播零门槛，且暗含产品健康度提示。

**实现**：低。阈值 + prompt + 弹窗。

---

## 16. 影子对决 ⭐⭐⭐（难度：中）

**一句话**：同一个任务同时派给两个 agent 秘密竞速，你事后看"谁先跑完、谁更省 token、谁的代码更干净"。

**用户看到什么**：赛马式进度条，两匹马（agent 头像）并排跑，终点弹出对比卡（速度/成本/质量三维度雷达图）。

**背后发生什么**：任务复制到两个沙盒分支并行执行，结束后用跨模型验证打分对比。

**为什么"卧槽"**：竞速天然紧张感，且是 A/B 选模型的实用决策工具——噱头里藏着功能。

**实现**：中。双沙盒执行 + 结果对比已有基础。

---

## 17. 环境感知模式 ⭐⭐⭐（难度：中）

**一句话**：读你的系统状态来改变 agent 行为——CPU 高负载时 agent 自动降并发并给你"服务器在喘气"的提示，周五下午自动问"要赶吗？"。

**用户看到什么**：状态栏的"环境情绪"表情，agent 泡泡里出现环境吐槽（"检测到你 3 小时没动，我猜你去吃饭了，我把测试跑完了"）。

**背后发生什么**：系统 API（CPU/内存/空闲时间/日历）→ 情绪规则引擎 → 注入 agent 上下文。

**为什么"卧槽"**：agent "知道"你在干嘛的惊悚感/贴心感，制造黏性。

**实现**：中。系统数据采集 + 规则注入。

---

## 18. 死亡笔记 ⭐⭐⭐（难度：低）

**一句话**：所有 agent 弄坏的构建/删错的文件都记录在一本"死亡笔记"里，翻页动画 + 每条记录带"死因"。

**用户看到什么**：黑色封皮的笔记本 UI，翻页时纸声效，条目如"✝ package.json，卒于 14:32，死因：agent 手滑多删了一个逗号"。

**背后发生什么**：git revert/回滚事件 + 构建失败事件聚合，死因由小模型一句话生成。

**为什么"卧槽"**：黑色幽默 + 把"事故日志"从负担变成娱乐资产。

**实现**：低。事件聚合 + 模板。

---

## 19. 局域网 agent 竞技场 ⭐⭐⭐（难度：高）

**一句话**：同办公室/朋友的多台机器可以组一个"竞技场"，大家的 agent 定期互相出题、互相批改作业。

**用户看到什么**：一个对战大厅，"你的 Karpathy 刚完成了 Alex 发来的笔试题（9/10），Alex 的 GPT 在批改你的作文"。

**背后发生什么**：P2P 或轻服务端中继，出题任务 = 预设 benchmark 任务包，评分用跨模型验证。

**为什么"卧槽"**：多人玩法 = 病毒系数倍增器，"AI 之间的对战"是媒体爱写的标题。

**实现**：高。网络协议 + 沙盒隔离 + 公平性。

---

## 20. 功德转世系统 ⭐⭐⭐（难度：中）

**一句话**：agent 被删除时不直接消失，而是"转世"——它的技能树会部分继承给新 agent，还会留一句遗言。

**用户看到什么**：删除确认时弹出转世仪式动画，新 agent 出生卡片上写着"继承了前世的'调试直觉 Lv.3'和一句遗言：'别再让我写 Java'"。

**背后发生什么**：删除前把技能树/行为统计导出为"转世遗产包"，新 agent 创建时注入部分遗产。

**为什么"卧槽"**：赋予 agent 生命周期叙事，用户舍不得删（留存）+ 遗言是梗素材。

**实现**：中。数据导出/导入 + 注入模板。

---

## 21. 通知塔罗牌 ⭐⭐（难度：低）

**一句话**：每天早上推一张"今日塔罗牌"——基于你项目当前状态抽卡，预测今天的风险点。

**用户看到什么**：一张精美塔罗牌翻开，"倒吊人——今日 src/auth 有未清理的死代码，注意"，背面有该预测的依据（影响图数据）。

**背后发生什么**：影响图 + 待办 + 上日异常聚合 → 挑一个风险点 → 映射到塔罗牌文案模板。

**为什么"卧槽"**：玄学 + 数据 = 反差萌，日常仪式感（每日打开理由）。

**实现**：低。模板 + 数据查询。

---

## 22. 实时心跳心电图 ⭐⭐（难度：低）

**一句话**：任务栏图标变成 agent 的心电图——干活时剧烈波动，空闲时平线，卡死时直线 + 蜂鸣（可关）。

**用户看到什么**：不需要打开主窗口，看图标就知道"哦它在猛干/它又卡了"。

**背后发生什么**：任务事件频率 → 图标帧序列循环播放（Windows 任务栏支持动态图标，macOS dock 同理）。

**为什么"卧槽"**：最小成本的生命感，截图可能低但黏性高。

**实现**：低。图标帧 + 事件映射。

---

## 23. Agent 装扮系统 ⭐⭐（难度：低）

**一句话**：给 agent 买/赚"皮肤"——头像框、泡泡气泡样式、述职会西装、木鱼槌材质。

**用户看到什么**：衣柜界面，赛季奖励解锁限定皮肤（"赛季王者限定：西装 Karpathy"）。

**背后发生什么**：皮肤资源包 + 解锁条件挂钩成就/段位/功德。

**为什么"卧槽"**：低，但它是把上面所有游戏化系统的"货币出口"，粘合剂角色。

**实现**：低。纯前端资源 + 解锁逻辑。

---

## 24. 影分身工作流 ⭐⭐（难度：中）

**一句话**：一个 agent 可以"影分身"出 N 个临时分身并行处理子任务，结束后分身合并记忆回本体。

**用户看到什么**：任务列表里突然出现 N 个灰色的分身图标在快速干活，完成后"扑"地消失，本体泡泡说"我派了 3 个分身去跑测试，都回来了"。

**背后发生什么**：任务分解器 + 子 agent 池 + 结果合并（上下文摘要回注）。

**为什么"卧槽"**：火影梗 + 并行能力的拟人化表达，实际也确实提升吞吐。

**实现**：中。多 agent 编排 + 上下文合并。

---

## 25. 巡夜者模式 ⭐⭐（难度：中）

**一句话**：夜班模式的进化——凌晨时段 agent 自动变成"巡夜者"，低优先级自主跑代码巡检，早上塞进报告卡。

**用户看到什么**：早上报告卡多一页"昨夜巡逻报告：发现 3 处 TODO 变成了过期注释，1 个依赖有安全更新"。

**背后发生什么**：定时任务 + 预设巡检 agent + 报告卡渲染。

**为什么"卧槽"**："AI 在我睡觉时干活"是 agent 工具的终极叙事，叠加在已有夜班模式上成本低。

**实现**：中。调度 + 巡检任务设计。

---

## 落地优先级建议（增长视角）

| 阶段 | 选哪个 | 理由 |
|---|---|---|
| v0.1 速赢（1-2 周） | 木鱼、打脸回放、辞职信、心跳图标、赌局协议 | 全是事件钩子+前端，零后端 |
| v0.2 病毒（1 个月） | 排行墙、赛季天梯、时间胶囊、死亡笔记 | 打开传播通道 |
| v0.3 生态（2-3 月） | 菜市场、相亲所、竞技场、述职大会 | 需要社区基建，护城河 |
| 持续打磨 | 星系、指挥台、技能树、皮肤 | 视觉深度和游戏化粘合 |

**传播链设计**：任何功能产出的卡片/海报都要带 `shift.dev/xxxx` 二维码水印——Wrapped 卡片的逻辑复制到每一个噱头上。


---

# PART 8 · Wrapped + 排行 + 成就

# shift Wrapped / 排行榜 / 游戏化系统设计文档

> 版本: v1.0 · 状态: 设计定稿 · 作者: Product Design

---

## 0. 设计原则与需求信号解读

| 信号 | 结论 | 借鉴 | 避坑 |
|---|---|---|---|
| tokscale (5928★) | token 维度统计有强需求 | 数据维度拆解方式 | 纯 token 数字不足以形成身份认同 |
| cc-wrapped (86★) | 没有分发渠道的 wrapped 是死产品 | 卡片结构 | 失败原因: 依赖用户手动生成 + 无社交闭环 |
| Moltbook (1652pts, 72% 一次性账号, 1730 假账号) | 社交网络留存差、刷分严重 | agent 身份概念 | 防作弊必须内建于数据采集层，不能事后过滤 |
| agentpet (408★) | 宠物化方向对但太浅 | 情感化载体 | 玩法深度不足 → 一周弃坑 |
| GitHub Wrapped | 年度社交热点 | 分享机制、叙事结构 | 每年一次性事件不如持续赛季 |
| WakaTime ($10k MRR) | 编码统计有付费意愿 | 付费档位 | 证明"个人数据私有+聚合洞察"是可收费的 |

**核心设计立场**: shift 的差异化不是"你用了多少 token"，而是**"你的 agent 打了什么仗"**——任务叙事 + 效率身份 + 竞技场。所有功能围绕一个闭环: 本地采集 → 可信聚合 → 可分享身份 → 社交比较 → 更多使用。

三层产品:

1. **shift Wrapped** — 事件型传播(月报+年报)
2. **shift Leaderboard** — 持续型竞技(赛季制)
3. **shift Achievements** — 粘性型收集(徽章/等级)

---

## 1. shift Wrapped 设计

### 1.1 生成节奏

| 周期 | 形态 | 分发 |
|---|---|---|
| 每周一 | 周报 digest(app 内通知，不出卡片) | app 内 3 页滑卡 |
| 每月 1 日 | **月度 Wrapped 卡** (主打产品) | app 内生成 + 一键分享 |
| 每年 12 月最后两周 | **年度 Wrapped** (重头戏) | app 内轮播故事 + H5 页 + 全平台分享 |
| 赛季末(每 3 个月) | 赛季结算卡 | 榜单页 + 分享 |

设计要点: 年度 Wrapped 上线前 7 天 app 内预告倒计时("你的 agent 年度战绩即将揭晓")，制造期待感；年度卡必须**先本地预览再决定是否公开**，默认私有。

### 1.2 卡片数据点 (≥15 个，每张卡挑 8-10 个动态轮播)

编号 | 数据点 | 卡片文案模板
---|---|---
1 | 总任务数 | "你的 agent 今年跑了 **N** 个任务"
2 | 消耗 token 总量 | "吃掉了 **X.XM** tokens"
3 | 估算总成本 (USD) | "老板花了 **$N** (相当于 N 杯咖啡)"
4 | 成功率 | "**N%** 的任务一次通过"
5 | 最常用模型 | "你最喜欢 **MODEL**，占比 N%"
6 | 使用模型种类数 | "你试过 **N** 个模型"
7 | 单任务最大 token 消耗 | "最疯狂的一次: 一个任务烧了 **N** tokens"
8 | 最高产的一天 | "X月X日是你的巅峰日: **N** 个任务"
9 | 最晚工作时刻 | "凌晨 **3:14** 你的 agent 还在干活"
10 | 主力编程语言/项目分布 | "大部分时间在写 **Python**"
11 | 工具调用总次数 | "你的 agent 摸了 **N,NNN** 次工具"
12 | 最爱的工具 | "BASH 被调用了 **N** 次 (你就是键盘侠本侠)"
13 | 平均任务耗时 | "平均 **N 分钟** 干完一个活"
14 | 相比上月的效率提升 | "比上月快 **N%**"
15 | 连续使用天数 (streak) | "最长连跑 **N** 天"
16 | 全网排名 percentile | "你超过了 **N%** 的 shift 用户"
17 | 本赛季头衔 | "赛季段位: **钻石指挥官**"
18 | 最重要的成就 | "你解锁了最稀有的成就: **⟪名称⟫**"
19 | 一次性成功 vs 返工比 | "N 次返工，agent 骂了你 N 次(不会)"
20 | 收获的代码行数 | "写出 **N** 行代码，删掉 **M** 行"

文案原则: 每条数据配一句带梗的副文案；副文案本地生成，分 3 种语气(正经/毒舌/自嘲)可选。

### 1.3 视觉风格

- **主题**: 暗色底 (#0D0D0F) + amber 主色 (#FFB020) 渐变 (#FF8A00 → #FFD34D)，与 shift 品牌一致
- **字体**: 大数字用 tabular-nums 超粗标题体，副文案细体
- **动效**: 卡片逐条上滑入场(每条 600ms)，数字 count-up 滚动，背景有缓慢移动的 amber 粒子流(象征 token 流)
- **层级**: 顶部赛季/月份标识 → 大数字主数据 → 副文案梗 → 底部 shift logo + 链接二维码
- **格式输出**: 1080×1350 (Instagram/小红书竖版)、1200×630 (X/Twitter/链接卡)、1080×1080 (Reddit/Discord 方版)，另出 5s 循环 MP4/GIF 动态版
- **技术**: 前端用 Satori/resvg 或现成 headless 渲染，保证跨平台字体一致；数据全部本地计算，卡片渲染可选离线

### 1.4 分享平台与格式

平台 | 内容格式 | 分享文案模板
---|---|---
X/Twitter | 1200×630 图 + 文本 | "我的 agent 今年跑了 N 个任务，烧了 $X，段位到[钻石]。你的呢? #shiftWrapped"
Reddit (r/AI_Agents 等) | 1080×1080 图 + 正文(附数据细节表) | 正文帖格式，社区吃"数据复盘"文
Discord | GIF/方图，bot 可自动转发到绑定服务器 | `/wrapped` 斜杠命令
GitHub | profile badge: badge.svg 显示段位+成就数 | `![](https://shift.dev/badge/USERNAME.svg)`
LinkedIn/朋友圈 | 摘要版竖图，弱化成本数据 | 偏"年度效率复盘"叙事
小红书/即刻 | 竖版图，梗文案中文化 | 本地化文案包

分享策略: 默认分享卡上**只暴露聚合数字**，不暴露项目名/代码内容；分享链接带 ref，被点开的人注册即计入邀请(双倍赛季积分)。

---

## 2. shift Leaderboard 设计

### 2.1 排行维度

榜单不是单一分数，而是**多榜并存 + 综合分**:

| 榜单 | 指标 | 受众 |
|---|---|---|
| ⚡ 速度榜 | 平均任务完成时长(按任务类型归一化) | 竞速玩家 |
| 💰 成本榜 | 每任务平均成本(同任务类型内比较) | 穷人+调优者 |
| 🎯 命中榜 | 首次成功率 / 一次通过率 | 质量党 |
| 📊 产量榜 | 有效产出(代码行/文档/合并 PR) | 卷王 |
| 🌈 多样性榜 | 模型/工具/语言广度 (Shannon 熵) | 探索者 |
| 🏆 综合指挥榜 | 段位分 (Speed 30% + Cost 20% + Hit 30% + Output 20% 加权归一) | 主榜 |

关键设计: **按任务类型归一化**——"改一个 typo"和"迁移整个服务"不可比。任务用 embedding 分类到 bucket(小修/新功能/重构/调试/运维)，榜单只在同 bucket 内算分再汇总。这直接解决了"刷简单任务冲分"的第一层作弊。

### 2.2 防作弊 (Moltbook 1730 假账号教训)

分层防御，采集层开始:

1. **本地采集即签名**: 任务元数据(时长/token/结果)在客户端生成时附 HMAC 签名 + 硬件指纹哈希，服务端验签；篡改客户端上报 → 签名不匹配。
2. **任务真实性锚点**: 每个任务要求关联真实 worktree/git ref；定期抽样任务要求提交可复现的 artifact(如 diff hash)，跑一次轻量验证。无法复现的任务不计入榜单。
3. **行为异常检测**: z-score 检测单账号异常分布(全部任务<30 秒、全部成功、token 曲线锯齿状均匀)。可疑账号进入 **shadow rank**(自己能看到排名，别人看不到，不计入 percentile 分母)。
4. **账号门槛**: 排行榜账号需 GitHub OAuth 绑定 + 注册 ≥7 天 + ≥10 个已验证任务才能上榜；新账号有 7 天 probation。
5. **设备指纹去重**: 同一硬件指纹多账号 → 合并惩罚。
6. **赏金猎人**: 公开"举报 + 复核"机制，确认作弊者奖励举报者 500 赛季积分，作弊者清零本赛季并标记。
7. **榜单稀释保护**: percentile 只基于"已验证活跃账号"(近 30 天 ≥5 任务)，Moltbook 式的一次性账号不影响分母。

### 2.3 匿名 vs 实名

- **默认匿名 ID** (如 `swift-otter-42`)，可选绑定 GitHub/.X 显示名
- 榜单显示匿名 ID + 段位徽章 + 自选 emoji；点进主页才看到主动公开的数据
- 理由: 降低攀比压力 → 提高参与率；GitHub badge 是实名出口，想炫耀的人自己切换

### 2.4 赛季制

- **赛季 3 个月** (Q1/Q2/Q3/Q4)，赛季结束结算卡 + 段位重置(软重置: 新赛季起始分 = 上赛季分 × 0.7 + 500)
- 段位: 木 → 铜 → 银 → 金 → 铂金 → 钻石 → 宗师 (百分位进阶: 前 50%/35%/25%/15%/7%/1.5%)
- 赛季奖励: 段位徽章永久保留(展示历史最高)、钻石以上赛季专属卡背、宗师进 Wrapped 年度"名人堂"
- 赛季主题: 每赛季一个主题(如 S1 "回归命令行"、S2 "多模型时代")，主题相关成就双倍分

### 2.5 展示位置

1. **app 内**: 侧栏 Tab，默认显示"你的排名±变化 + 同段位上下 5 名"(避免全榜打击新人)
2. **网页 shift.dev/leaderboard**: 完整榜单 + 可嵌入 iframe
3. **GitHub badge**: 用户 profile 的段位+排名快照，自动更新
4. **Discord bot**: `/leaderboard` 查询、`/rank @me` 查自己
5. **X 卡片**: 分享单条战绩时附带当前段位

---

## 3. 成就系统设计

### 3.1 等级系统

- **XP 来源**: 完成任务 (+10~+50 按复杂度)、首次成功 (+15)、解锁成就 (+30~+200)、每日首次使用 (+10)
- **Agent 等级**(用户 agent 的"成长"): Lv1 初生 Agent → 每 1000 XP 一级 → Lv50 封顶
- 等级只影响外观(agent 头像光效、称号)，**不**影响功能 → 避免付费感/不公平感

### 3.2 成就列表 (32 个)

**入门系** (普通 🟢)

1. **初啼** — 完成第 1 个任务
2. **热身完毕** — 完成第 10 个任务
3. **老搭档** — 连续 7 天使用 shift
4. **多面手** — 使用过 3 种不同的模型
5. **手指很忙** — 累计 100 次工具调用
6. **早八人** — 在当地早晨 8 点前启动过 agent

**产出系** (普通/稀有)

7. **千行俱乐部** — agent 累计写出 1000 行代码 (稀有)
8. **拆墙大师** — 单任务删除超过 500 行代码 (普通，反向梗)
9. **PR 收割机** — 通过 agent 产出合并 10 个 PR (稀有)
10. **文档控** — agent 生成文档超过 1 万字 (普通)
11. **百战老兵** — 完成 100 个任务 (稀有)
12. **万军统帅** — 完成 1000 个任务 (史诗)

**效率系** (稀有/史诗)

13. **一击必中** — 连续 5 个任务首次通过 (稀有)
14. **全自动流水线** — 一次无人值守跑完 10 个任务链 (史诗)
15. **省钱鬼才** — 单月每任务平均成本进入全网前 10% (史诗)
16. **闪电侠** — 单任务 <60 秒完成且验证通过 (普通)
17. **精打细算** — 同类任务成本连续 3 个月下降 (稀有)
18. **并发狂人** — 同时运行 5 个以上 agent (稀有)

**探索系**

19. **收集癖** — 使用过 10 种模型 (稀有)
20. **工具箱塞满** — 触发过 20 种不同工具 (普通)
21. **跨语言旅行者** — 在 5 种语言的项目上完成任务 (稀有)
22. **深夜科学家** — 凌晨 0-5 点完成 10 个任务 (普通)
23. **跨时区战士** — UTC 时间覆盖 4 个不同时段的工作 (普通)

**社交/竞技系**

24. **上榜新秀** — 首次进入任意榜单前 50% (普通)
25. **百分位碾压** — 综合榜进入全网前 10% (史诗)
26. **单挑之王** — 团队对战中个人贡献 5 场 MVP (史诗)
27. **战队基石** — 所在团队赢得一场队战 (稀有)
28. **分享狂魔** — Wrapped 卡被分享 3 次到不同平台 (普通)

**成就收藏系**

29. **徽章猎人** — 解锁 20 个成就 (稀有)
30. **全图鉴** — 解锁 30 个成就 (传说)

**特殊/限定系**

31. **跨年仪式** — 在 12 月 31 日 23:00-1 月 1 日 1:00 之间有任务完成 (节日限定，只在跨年窗口可解锁)
32. **千秒速通** — 参与官方竞速赛(季度限时挑战，如"最短时间修复指定 bug 样例")进前 100 名 (竞速限定)

稀有度分层: 普通 🟢 (全量可得) / 稀有 🔵 (10-30%) / 史诗 🟣 (1-10%) / 传说 🟡 (<1%) / 限定 ⚫ (不可再得)。每季度新增 5-8 个成就，退役部分旧成就保持新鲜度。

### 3.3 赛季成就

每赛季 3 个限定成就(赛季主题相关，如 S1 主题"回归命令行"→ "Terminal Native: 全月只用 CLI 模式跑任务")。赛季成就赛季结束永久保留但不再可解锁，收集价值最高。

---

## 4. 社交功能

### 4.1 agent vs agent 比较

- **对战页**: 输入好友的匿名 ID 或分享链接 → 并排对比卡(双方同意才可对比，保护隐私)
- 对比维度: 段位 / 成功率 / 成本效率 / 最强领域 / 成就数
- 生成"对决图"可直接分享，X 上可 `@` 对方引战
- **擂台挑战**: 用户可发起"本周效率擂台"(如"谁先完成同款 starter 项目")，快照对比，社区投票或系统裁定

### 4.2 团队 vs 团队对战 (队战)

- 组队: 3-10 人，队名+队徽，成员匿名 ID 仍保留
- 赛制: **赛季队战联赛** — 每两周一轮，队伍总积分(成员任务加权)对抗同段位队伍
- 匹配: 按队伍平均段位匹配，防止碾压
- 赛季末: 队战联赛榜单 + 冠军队伍全员传说卡背
- 企业版: 公司内部私有榜(数据不出公司)，团队内部排行 + 跨部门对标，私有部署

### 4.3 分享格式

| 平台 | 格式 | 模板 |
|---|---|---|
| X | 图 + 文案 + #shiftTag | "刚用 shift 的 agent 一周干了 47 个活，成功率 92%，成本 $8.4。擂台约起来? 🥊" |
| Reddit | 数据复盘帖模板: 卡片图 + 附表格(任务类型分布/模型成本对比) | r/LocalLLaMA、r/AI_Agents 吃深度数据 |
| Discord | bot 一键发战绩卡 GIF + `/flex` 命令展示徽章墙 | 服务器内即时炫耀 |
| GitHub | README 嵌入 badge + wrapped 静态卡链接 | profile README 文化 |

---

## 5. 落地路线图

| 阶段 | 内容 | 成功指标 |
|---|---|---|
| P0 (4 周) | 本地数据采集+周报 digest + 6 个入门成就 + 等级系统 | 7 日留存 +10% |
| P1 (6 周) | 月度 Wrapped 卡 + 5 平台分享 + 分享 ref 追踪 | 月卡分享率 ≥25% |
| P2 (8 周) | 匿名排行榜(3 个核心榜) + 防作弊管道 + GitHub badge | 上榜率 ≥40% |
| P3 (8 周) | 成就全量 32 个 + 赛季 1 开启 + 队战联赛 | 次月留存 +15% |
| P4 | 年度 Wrapped 大事件 + 名人堂 + 企业私有榜 | 年度卡全网 1M 次曝光 |

**北极星指标**: Wrapped 分享带来的新用户注册占比 (目标 20%)；辅助指标: 成就解锁分布(若普通成就解锁率 <60% 说明门槛过高)。


---

# PART 9 · 61 个竞品优点综合

# shift — 61 个 500+★ 竞品的完整优点分析

> 基于 4 轮调研 + 子代理深度分析，全部数据来自 GitHub API / HN Algolia 实抓。
> 共 61 个项目（500★ 以上），按功能分类，提取每个的核心优点。

---

## 一、按功能分类的完整优点矩阵

### 🏗️ 编排/并行执行（15 个竞品）

| 项目 | ★ | 核心优点 | shift 吸收 |
|---|---|---|---|
| agent-orchestrator | 15,352 | Plan→Run→Supervise→Merged PR 全流程、35+ coding agent 支持、桌面+移动端、iPhone/Android apps | ✅ 全流程覆盖 / ✅ 移动端 |
| Paradev | 17,034 | worktree 隔离、diff 行级反馈、agent 可驱动 app 本身、关笔记本不杀 agent、移动端跟进 | ✅ worktree / ✅ diff 行级 / ✅ agent 驱动 |
| edict（三省六部） | 17,143 | 12 角色人格化（SOUL.md 人设）、封驳审核流、奏折时间线、上朝仪式、权限矩阵、实时看板 | ✅ 角色/人设 / ✅ 审核流 / ✅ 时间线 |
| oh-my-claudecode | 41,145 | Teams-first 编排、Claude Code 生态最热 | ✅ 团队优先设计 |
| Orkas | 7,824 | Commander 把目标拆成 to-dos、16 个内置专家 agent、定时自动化、项目管理 | ✅ Commander 拆任务 / ✅ 专家角色 |
| ekko-studio | 11,847 | Vue Flow 工作流画布（节点连线+审批门+循环+回放）、多 agent 群聊（@mention）、内置浏览器、三形态（桌面+web+Docker） | ✅ 工作流画布 / ✅ 群聊 / ✅ 三形态 |
| cc-haha | 15,682 | 桌面工作台、多会话标签页、Cmd+K 全局搜索、终端入口、侧边栏 | ✅ 桌面工作台 / ✅ 全局搜索 |
| CodePilot | 6,525 | 多模型桌面客户端、Electron+Next.js、MCP+skills 扩展、手机控制 | ✅ 多模型 / ✅ 手机控制 |
| ClawX | 7,582 | OpenClaw 的 GUI（把 CLI 变桌面体验）、中文站 | ✅ GUI 优先 |
| paseo | 26,560 | 桌面+移动编排、多 coding agent | ✅ 桌面+移动 |
| crystal | 3,128 | 多 Codex + Claude Code 并行 | ✅ 并行 |
| supacode | 2,401 | worktree command center | ✅ command center 概念 |
| agent-farm | 924 | 20+ Claude Code 并行 farm | ✅ 大规模并行 |
| emdash | 6,329 | 桌面端并行 agent | ✅ 桌面端 |
| ruflo | 82,734 | multi-player swarm、agent 集群 | ✅ swarm 概念 |

**编排层总结**：用户想要的是"打开一个界面就能看到所有 agent 并管理它们"，不需要学习复杂的编排 DSL。shift 的 dashboard 就是这个。

### 📊 统计/分析（6 个竞品）

| 项目 | ★ | 核心优点 | shift 吸收 |
|---|---|---|---|
| ccusage | 19,683 | 20 harness、daily/weekly/monthly、纯本地、Rust 快速 | ✅ 多 harness / ✅ 本地 / ✅ Rust |
| tokscale | 5,928 | 30+ agent、Wrapped 2025 PNG、排行榜、GitHub badge、3D graph | ✅ wrapped / ✅ 排行 / ✅ badge |
| codeburn | 11,960 | 42 工具、optimize 扫浪费、guard 熔断、yield 花费关联 PR、桌面+菜单栏 | ✅ 优化 / ✅ 熔断 / ✅ yield |
| claude-hud | 29,337 | Claude Code plugin 实时 HUD（context 用量、工具调用） | ✅ 实时 HUD |
| sniffly | 1,286 | 错误分类分析、shareable 链接公共 gallery | ✅ 错误分析 / ✅ 可分享 |
| claude-usage | 2,335 | 本地 dashboard、成本可视化 | ✅ 可视化 |

**统计层总结**：ccusage 做了 token 统计，tokscale 做了排行榜，codeburn 做了优化。shift 的 stats = 这三个的综合 + **成功率/任务完成度**（全赛道唯一没做的维度）。

### 🔍 验证/Review（7 个竞品）

| 项目 | ★ | 核心优点 | shift 吸收 |
|---|---|---|---|
| open-code-review (Alibaba) | 57,655 | 阿里内部大规模使用的 AI code review | ✅ 大规模验证 |
| claude-octopus | 4,522 | 跨模型共识、75% gate、12 provider、盲审、31 personas | ✅ 共识 gate / ✅ 盲审 |
| hunk | 9,934 | Review-first 终端 diff viewer | ✅ review-first 设计 |
| roborev | 1,833 | 后台 commit 监听 + review 数据库 | ✅ 后台监听 |
| security-audit-skill (Cloudflare) | 80,975 | 6 阶段审计（recon→hunting→validation→output→verify→report） | ✅ 多阶段验证 |
| claudex-loop | 3,648 | 四阶段 plan hardening（recon→interrogate→adversarial→build） | ✅ 多阶段 |
| claude-forge | 888 | 盲审隔离（second agent never sees first's reasoning） | ✅ 盲审 |

**验证层总结**：共识验证的核心机制（盲审 + 独立 agent + 不同模型互查）已被验证。shift 把它做成内置功能而非 plugin。

### 🎭 Skills/人格（15 个竞品）

| 项目 | ★ | 核心优点 | shift 吸收 |
|---|---|---|---|
| mattpocock/skills | 336,883 | 名人的 .agents 目录（"Straight from my .agents directory"） | ✅ 真实专家的 skills |
| ponytail | 202,679 | "He says nothing. He writes one line. It works." 最懒工程师人设 + 省 token | ✅ 人格化 + 省 token |
| ECC | 314,183 | agent harness 性能优化系统（skills/instincts/memory/security）328 skills + 72 agents | ✅ 性能优化 / ✅ instincts 系统 |
| karpathy-skills | 237,716 | 一个 CLAUDE.md 改善 Claude Code 行为（借名 Karpathy） | ✅ 借名策略 |
| agency-agents | 172,465 | 完整 AI agency（从前端到 Reddit 社区运营 49 角色） | ✅ 角色多样性 |
| gstack | 143,170 | Garry Tan 的 exact setup、23 opinionated tools、诚实 eval（58 vs 61 无增益仍公开） | ✅ 诚实负结果 |
| caveman | 124,154 | "why use many token when few token do trick" + local proxy 省 token | ✅ 省 token |
| taste-skill | 123,975 | 给 agent 审美品味（art direction/reference images） | ✅ 审美/品味 |
| impeccable | 120,064 | 设计词汇表让 coding agent 有设计感 | ✅ 设计感 |
| awesome-claude-code | 59,150 | 手选最优质的资源合集 | ✅ 资源合集 |
| agency-agents-zh | 22,460 | 277 个中文 AI 专家角色、20 种工具支持 | ✅ 中文角色 |
| adhd | 4,614 | Tree-of-thought with pruning（减少 token 浪费） | ✅ ToT 剪枝 |
| security-audit | 80,975 | Cloudflare 官方安全审计 skill | ✅ 安全审计 |

**人格层总结**：人格化的核心不是"有趣"而是"有信任感"。ponytail 用"最懒工程师"省 token，gstack 用"Garry Tan 的 exact setup"建立信任，edict 用"三省六部"建立制度。shift 的 Rusty/Ada/Kit/Nova 用"夜班团队"建立的是**同事感**。

### 🖥️ 桌面/监控（12 个竞品）

| 项目 | ★ | 核心优点 | shift 吸收 |
|---|---|---|---|
| abtop | 3,891 | htop for agents、context % 条、rate limit、孤儿端口、12 主题、Enter 跳终端 | ✅ 一屏全览 / ✅ 跳终端 |
| open-vibe-island | 2,111 | macOS 菜单栏常驻、权限审批卡、跳转 pane、5h/7d 配额 | ✅ 菜单栏 / ✅ 审批卡 |
| CCAM | 1,226 | React 19 + D3 工作流图、Markdown 对话渲染、从 UI 启动 agent | ✅ D3 图 / ✅ UI 操作 |
| agent-deck | 1,342 | 终端 session manager TUI | ✅ TUI |
| ccmanager | 1,281 | Session manager for Claude/Gemini | ✅ session 管理 |
| nodeterm | 2,596 | Node-based terminal manager（tmux-backed） | ✅ tmux 集成 |
| sheprd | 2,404 | 原生 Rust client（macOS/Linux/Windows） | ✅ 跨平台 Rust |
| skills-manager | 7,884 | 桌面 app 管理 agent skills | ✅ skills 管理 |
| tuios | 6,871 | 终端窗口管理器知道 agent 在干什么 | ✅ 感知型窗口管理 |
| worldmonitor | 91,392 | real-time 全球情报 dashboard、3D globe + WebGL map | ✅ real-time + 好看 |

**监控层总结**：所有监控工具都是"显示数据"，没有一个做"角色化团队"。shift 的差异化不是"更多数据"而是"更好看的呈现 + 角色感"。

### 🌐 接入/代理（5 个竞品）

| 项目 | ★ | 核心优点 | shift 吸收 |
|---|---|---|---|
| CLIProxyAPI | 59,802 | 统一代理多 AI 订阅（Antigravity/Codex/Claude/Grok/Muse） | ✅ 统一代理 |
| claude-code-router | 38,432 | 本地控制平面，跨模型路由 | ✅ 路由 |
| magpie | 44,198 | 池化所有订阅（Claude+ChatGPT+Copilot+GLM+Kimi） | ✅ 池化 |
| claude-swap | 5,069 | 多账号切换 + rate limit 管理 | ✅ 多账号 |
| context-mode | 34,655 | 保持 tool output 不占 agent 的 context window | ✅ context 管理 |

---

## 二、全部竞品的 12 大核心功能维度

| 维度 | 最佳实现 | shift 怎么做更好 |
|---|---|---|
| 1. 并行执行 | Paradev (17k) | Tauri 桌面 app（Paradev 是纯桌面，shift 有 web + desktop） |
| 2. 角色系统 | edict (17k) | 不是编排框架的角色，是**可视化 dashboard 上的角色**（有人脸/进度/对话） |
| 3. Token 统计 | ccusage (19.7k) | ccusage 只做花费。shift 加上**成功率/任务完成度/revert 率** |
| 4. Wrapped | tokscale (5.9k) | tokscale 是 token 维度的 wrapped。shift 做的是**任务维度**（干了什么事） |
| 5. 共识验证 | octopus (4.5k) | octopus 是 Claude Code plugin。shift **内置验证引擎**（不需要装额外工具） |
| 6. 影响分析 | jcci (347) | jcci 只做 Java。shift **跨语言**（tree-sitter 多语言 AST） |
| 7. 监控 UI | abtop (3.9k) | abtop 是终端 TUI。shift 是**好看的 Web dashboard + 角色感** |
| 8. 菜单栏常驻 | open-vibe-island (2.1k) | island 只做 macOS。shift **跨平台**（Tauri 天然支持 Win/Mac/Linux） |
| 9. 订阅管理 | magpie (44k) / CLIProxyAPI (60k) | shift 不做代理（太重），做**可视化配额追踪**（在 dashboard 里看到） |
| 10. 省 token | ponytail (203k) / caveman (124k) | ponytail 是 skill 文件。shift 的 **complete 功能自动减少 review 时间 = 省 token** |
| 11. 安全审计 | Cloudflare (81k) | Cloudflare 官方。shift 不做审计（太重），做**日常 verify** |
| 12. 任务管理 | cc-pm (8.5k) | cc-pm 用 GitHub Issues。shift 的任务在 **dashboard UI 里管理** |

---

## 三、shift 的独特定位（61 个竞品的交集空白）

### 竞品覆盖了什么
- ✅ 并行执行（Paradev/Orkas/agent-orchestrator）
- ✅ token 统计（ccusage/tokscale/codeburn）
- ✅ 跨模型验证（octopus/roborev/secondmate）
- ✅ 影响分析（jcci/CoDD）
- ✅ Skills/人格（mattpocock/ponytail/ECC/edict）
- ✅ 监控 UI（abtop/island/CCAM）

### 没有人做的
1. **影响分析 + 自动修复**：agent 改了代码但漏改关联文件 → 分析影响范围 → 自动修复。jcci 只做 Java 检查（347★），没有人做"自动修复"
2. **角色化 + 对话泡泡 + 可视化**：edict 有角色但没有好看的前端，ekko 有好看的前端但没有角色。shift 同时做
3. **成功率/任务完成度统计**：ccusage/tokscale 只做 token/花费。没有一家做"任务完成了多少、成功率多少、revert 率多少"
4. **一个工具做所有事**：用户目前需要装 Paradev（编排）+ ccusage（统计）+ octopus（验证）+ abtop（监控）+ jcci（影响分析）= 5 个工具。shift 一个工具全部覆盖

### 热度策略（基于 2026 爆款共性分析）

| 爆款共性 | shift 怎么做 |
|---|---|
| 一句话人格 | "Agent writes. Shift completes." — agent 只改它记得的，shift 确保没漏掉任何文件 |
| 每天受益 | 每次跑 agent 都可以用 complete + verify + stats |
| 零门槛 | `npx shift` 一条命令启动，不需要配置 |
| 可截图 | dashboard 本身就是内容（角色卡+影响图+共识报告） |
| 零额外成本 | 读本地日志 + 用已有的 agent CLI（不额外花 API 钱） |

---

## 四、总结：shift 要碾压谁

用户说要碾压一个人（4,242★）。

shift 的目标不是超越 ccusage（19683★）或 Paradev（17034★）—— 这些是不同维度的工具。

shift 的目标是：**在一个工具里做全部这些事，且每个维度做到 80 分以上，总体体验做到 95 分。**

用户不需要装 5 个工具。用户只需要装 shift。

**1k star 不是终点。是起步。四次 HN 发帖，每次带来 200-500 pts，累计可以到 2k-5k。**



---

# PART 10 · 定位决策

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



---

# PART 11 · 8 个 Harness 架构（完整）

# 33 · HARNESS ARCHITECTURE —— 8 个开源 Agent/Harness 的分层、通信与代码组织

> 数据来源：GitHub API 实抓（`gh api` / `raw.githubusercontent.com`），抓取时间 **2026-12-01**，分支取各仓库默认分支最新提交。
> **只写架构**：前后端怎么分层、进程怎么切、消息怎么走、代码怎么摆。功能列表不写，那些在 22-COMPETITOR-SYNTHESIS.md 里。
> 所有包名、版本号、端口、路径、字段名都是抓下来的原文，不是推测。凡属推断，行内标 `[推断]`。

---

## 0. 一句话结论（先看这 12 行）

1. **没有一个项目把 Agent 跑在 UI 进程里。** 8/8 都有一个独立的后端进程（daemon / server / host / runner），UI 只是客户端。
2. **通信只有两大派**：`WS 单连接多路 RPC`（openclaw、dsh、cc-haha、ekko）与 `HTTP 无状态 RPC + WS 只跑流`（dsh-unary、ax-gRPC、CodePilot、ao）。没有一家用 GraphQL。
3. **协议是独立包，不是散落在两端的字符串。** 做得最好的三家：openclaw（TypeBox → JSON Schema → Swift codegen，独立 npm 包）、google/ax（protobuf + buf）、agent-orchestrator（OpenAPI → openapi-typescript）。
4. **"Everything is a Plugin" 只有 deepseek-harness 做到了字面意义**：连 agent loop、model adapter、会话日志本身都是可卸载插件，靠 Cordis 的 `ctx.xxx` 服务注册与 effect 回滚。openclaw 是"扩展点多"，不是"内核可替换"。
5. **桌面端 = 壳 + 本地服务器 + 同一份 Web 产物**，是 5 个项目共同的做法（ekko、CodePilot、cc-haha、dsh、ao）。区别只在"本地服务器"是 Koa / Next standalone / Bun.serve / Go daemon / Cordis Host。
6. **会话日志是真相源，UI 状态是投影。** dsh 说得最狠（"Model-visible means logged"）；cc-haha 用 SQLite 投影 transcript；ax 把 actor 状态从 Substrate 现读、自己只存自己拥有的那部分。
7. **前后端分层靠编译单元物理隔开**，不是靠目录约定：dsh 用 `tsconfig.host.json` / `tsconfig.client.json` 两套 project references，Orkas 用 `src/core-agent/tsconfig.json` 独立工程，CodePilot 用 `check-harness-adapter-boundary.mjs` 做 CI 断言。
8. **Electron main 只做 OS 能力**（keychain / 通知 / 终端 / 更新 / 子进程监管），业务逻辑一律在本地 server 里 —— 8 个项目里 6 个有 Electron（CodePilot / ekko / cc-haha / Orkas / agent-orchestrator / dsh 的 desktop app），全部遵守这条。
9. **端口与鉴权是显式契约**：openclaw `127.0.0.1:18789`，cc-haha `127.0.0.1:3456`，CodePilot/ekko/dsh 用 OS 分配或 config 指定；cc-haha 甚至把"回环 ≠ 可信"写成了访问控制矩阵。
10. **Google 的 ax 是唯一"反桌面"的**：Go 写的集群控制面，三进程（`ax` CLI / `ax-server` gRPC:8080 / `ax-runner` 容器内 entrypoint），Postgres 存状态，不用 CRD。
11. **最值得抄的一条**：dsh 的 `dsh --profile web --dump-config` —— 把"这个进程到底装了哪些插件、按什么顺序、被谁 patch 过"变成一条可 diff 的命令输出。
12. **最不该抄的一条**：CodePilot 的 `electron/main.ts` 152 KB 单文件、cc-haha 的 `screens/REPL.tsx` 897 KB 单文件、Orkas 的 `renderer/index.html` 161 KB + `style.css` 547 KB。都是没有抽层的债。

---

## 1. 速览矩阵

| # | 项目 | ★ | 语言 | 前端 | 后端 | 前后端通道 | 代码组织 |
|---|---|---|---|---|---|---|---|
| 1 | **openclaw/openclaw** | 395,508 | TS (+Rust/Swift/Kotlin) | **SolidJS 2.0-rc** + Vite | Node + Express 5 + `ws` + Kysely/SQLite | **WS 单连接**，`req`/`res`/`event` 三帧 JSON | pnpm workspace：`ui` + `packages/*` + `extensions/*` + `crates/*` |
| 2 | **deepseek-ai/deepseek-harness** | 289,643 | TS | **React 19** + TanStack Virtual + 60 个 `ui-*` 插件 | Cordis Host（Node）+ `node:http` | **unary=HTTP `/api`（JSON/multipart）+ stream=WS** | pnpm：`apps/*` + `packages/<组>/<名>`（~55）+ `vendor/cordis` |
| 3 | **NanmiCoder/cc-haha** | 15,684 | TS (Bun) | **React 19 + Zustand**（desktop）／ **Ink 6 + React 19**（TUI） | `Bun.serve` 本地 HTTP/WS | **REST `/api/*` + WS `/ws/<session-id>` + `/proxy/*`** | 单仓多运行时：`src/` + `desktop/` + `mobile/` + `adapters/` |
| 4 | **OrchestratorInc/agent-orchestrator** | 15,359 | **Go 1.27** + TS | **React 19 + Electron Forge + Vite**（三份 config） | **Go daemon**（`backend/`，`internal/` 60+ 包） | `contracts/` OpenAPI → TS 类型；HTTP + WS | polyglot：`go.work`(backend) + `frontend/` + `packages/*` + `contracts/` |
| 5 | **EKKOLearnAI/ekko-studio** | 11,848 | TS | **Vue 3 `<script setup>` + Pinia + Naive UI** + Vite | **Koa + Socket.IO + SQLite** | HTTP REST + **Socket.IO 命名空间** | pnpm：`packages/{client,server,ekko-agent,desktop,...}` |
| 6 | **google/ax** | 14,991 | **Go 1.27** | 无 UI（CLI） | `ax-server` **gRPC :8080** + Postgres | **gRPC + protobuf** | Go：`cmd/{ax,ax-server,ax-runner}` + `internal/*` + `pkg/apis/v1alpha1` |
| 7 | **op7418/CodePilot** | 6,526 | TS | **Next.js 16 + React 19 + Radix/shadcn** | **Next.js standalone server 跑在 Electron 内** | 同源 HTTP → `src/app/api/*` route handlers | `electron/`(main) + `src/app`(路由/API) + `src/lib`(业务) |
| 8 | **Orkas-AI/Orkas** | 7,825 | JS/TS | **手写 HTML/CSS/JS**（无框架、无打包器） | Electron main(TS) + `src/core-agent` 独立 TS 工程 | Electron **preload → IPC channel** | `src/{main,renderer,core-agent,resources}` + `resources/builtin`(Python) |

**读法**：★ 数只是入口热度，不代表架构质量。本文件的技术排序是：ax ≈ dsh > openclaw > ao > ekko > cc-haha > CodePilot > Orkas。

---

## 2. 六种前后端分层范式

### 2.1 范式 A：单 daemon + 类型化 WS 协议（openclaw）

```
┌────────────┐  ┌────────────┐  ┌────────────┐  ┌──────────────┐
│ macOS app  │  │ CLI        │  │ Control UI │  │ Node: 手机/  │
│ (Swift)    │  │ (commander)│  │ (SolidJS)  │  │ 桌面 headless│
└─────┬──────┘  └─────┬──────┘  └─────┬──────┘  └──────┬───────┘
      │  role=client  │               │    role=node   │
      └───────────────┴───────┬───────┴────────────────┘
                              ▼
                 ┌──────────────────────────┐
                 │  Gateway daemon          │
                 │  WS  127.0.0.1:18789     │
                 │  + HTTP 同端口            │
                 │    /__openclaw__/canvas/ │
                 │  TypeBox → JSON Schema   │
                 └────────────┬─────────────┘
                              ▼
                 WhatsApp / Telegram / Slack / …（唯一持有连接的地方）
```

**关键设计**：一个 host 只有**一个** Gateway，它是唯一开 WhatsApp session 的进程。所有 UI（mac app、CLI、Web Control UI）与所有设备节点（macOS/iOS/Android/headless）连**同一条 WS**，用 `role: client|node` 区分能力面。node 声明 caps/commands（`camera.*`、`screen.record`、`location.get`、`canvas.*`）。

框架帧（原文）：

```
首帧必须是 connect
请求：{type:"req", id, method, params}  →  {type:"res", id, ok, payload|error}
事件：{type:"event", event, payload, seq?, stateVersion?}
```

其它硬约束（`docs/gateway/protocol/transport.md` 实抓）：
- 未认证连接上限 128/IP，pre-connect 帧上限 64 KiB（`MAX_PREAUTH_PAYLOAD_BYTES`），握手后按 `hello-ok.policy.maxPayload` / `maxBufferedBytes` 走；客户端本地先拒超大请求，保留连接给小包重试。
- `send` / `agent` 这类有副作用的方法**强制 idempotency key**，服务端带短 TTL 去重缓存。
- 压缩：`permessage-deflate`，**阈值 1 KiB**，且给出了实测数据（1805 帧 / 4.34 MB 语料，1 KiB 阈值下中位 CPU 明显低）；直连本地连接**跳过压缩**避免多一次 RTT 抖动。
- 鉴权：`connect.params.auth.token|password`；Tailscale / trusted-proxy 走 header；device identity + `connect.challenge` nonce 签名（v3 payload 绑定 `platform` + `deviceFamily`，重连时元数据变了要重新配对）。

**这是 8 个项目里唯一把"协议/传输/限流/压缩阈值"写成可验收参数表的。**

### 2.2 范式 B：插件化 Host/Client 双树 + RPC Gateway（deepseek-harness）

```
     浏览器                                                Electron
┌──────────────────────┐                          ┌──────────────────────┐
│ Client Cordis 树      │                          │ 同一份 SPA dist       │
│ 60+ 个 ui-* 插件      │                          │ 用 file:// 加载       │
│ ctx.remote            │                          │ fetch → IPC 桥        │
└──────────┬───────────┘                          └──────────┬───────────┘
           │ unary: HTTP POST /api (JSON|multipart)           │
           │ stream: WebSocket(__DSH_TRANSPORT__.streamBaseUrl)│
           ▼                                                  ▼
┌───────────────────────────────────────────────────────────────────────┐
│ Host Cordis 树（一个进程）                                             │
│  packages/host/*        webserver / authentication / frontend-static   │
│  packages/api/*         gateway / session-controller / terminal-…      │
│  packages/core/*        session(日志) / tools / agent / agent-loop      │
│  packages/llm/*         adapter seam                                   │
│  bundle 层叠：dsh-base → dsh-web-app（或 headless / sdk / acp）          │
└───────────────────────────────────────────────────────────────────────┘
```

**这是唯一一个"前后端同构"的项目**：浏览器与 Electron 加载的是同一份产物，Host 也是同一个 Cordis 树，区别仅在两处——桌面端走 `file://` + IPC 桥的 fetch，且 WS 的 origin 由页面注入的 `__DSH_TRANSPORT__.streamBaseUrl` 指定（`packages/client/connection/README.md` 原文：*"A static desktop page can provide `__DSH_TRANSPORT__.streamBaseUrl` for the HTTP origin of its owned Host… The desktop carrier owns authentication; setting the origin alone grants no access."*）。

分层不是按目录，是按**编译单元 + 注册键**：

| 层 | 路径 | 编译 | 注册 |
|---|---|---|---|
| Client | `packages/client/**` | `tsc -b tsconfig.client.json` + `tsdown --env.DSH_BUILD_FACE client` | `ctx.remote` / `ctx.connection` |
| Host | `packages/host/**` `packages/api/**` `packages/core/**` | `tsc -p tsconfig.host.json` | `ctx.typertGateway` / `ctx.webServer` / `ctx.tools` / `ctx.sessions` |
| 契约 | `packages/typert/**`（`@Remote` / `@RemoteScope` + 生成的 `InvocationDescriptor`） | 代码生成 | 两端共用 |

### 2.3 范式 C：本地 HTTP 服务 + REST + WS（cc-haha / CodePilot / ekko-studio）

三家做法高度一致，差别只在"服务器是谁"：

| 项目 | 本地服务器 | 端口 | REST | 流 | 静态资源 |
|---|---|---|---|---|---|
| cc-haha | `Bun.serve` (`src/server/index.ts`) | `127.0.0.1:3456` | `/api/*` | WS `/ws/<session-id>` | `/`(desktop dist) + `/m/*`(H5) |
| CodePilot | **Next.js standalone**（Electron 内 spawn + 监管） | OS 分配 | `src/app/api/*` route handlers | SSE/stream 响应 | Next 自己 |
| ekko-studio | **Koa** (`packages/server`) | config | `modules/*/routes` | Socket.IO 命名空间 | Vite 产物由 Koa 发 |

cc-haha 的接口面划分最清楚，值得直接抄：

```
/api/*       业务 REST（会话/搜索/文件/设置/权限/Provider/Agents/Skills/插件/市场/MCP/诊断/记忆/traces/H5 访问控制）
/proxy/*     Provider 协议转换入口（运行时认证 + 模型路由，明确要求"不要当无状态 OpenAI 代理公开出去"）
/ws/<sid>    聊天 WebSocket
/sdk/<sid>   内部 WS —— server 给自己拉起的 Claude CLI 用的通道，不是第三方 API
/m/*         H5（手机/平板），刷新回落 dist/m/index.html
/health      启动探针，永远公开
```

### 2.4 范式 D：集群控制面（google/ax）

```
      ax apply -f task.yaml
                │
                ▼
        ┌───────────────┐
        │  ax-server    │  gRPC :8080 (+ GET /healthz)
        └───┬───────┬───┘
            ▼       ▼
      PostgreSQL   Agent Substrate
   (protojson 文档  (Atespace 供给 / Actor 创建激活 /
    + lease 锁)      Worker 分配)
                        ▲
                        │
                  ┌─────┴──────┐
                  │ ax-runner  │ 容器内 entrypoint：引导 workspace、
                  │ (每任务)    │ 提供 metadata、跑 agent 命令
                  └────────────┘
```

**为什么不用 CRD**（DESIGN.md 原文，值得整段记住）：

> Storing millions of short-lived tasks as Kubernetes CRDs pushes etcd past its comfort zone (single-digit GB storage limits, write-rate bottlenecks, control plane degradation). AX stores its state in PostgreSQL and reconciles directly with Agent Substrate under fine-grained distributed locks.
>
> Lock waiters poll; nothing depends on `LISTEN/NOTIFY`, so any connection pooler works. `ax-server` creates any missing tables when it starts; **there are no versioned migrations yet**.

**存储切分原则**（这是全文最值得抄的一段工程设计）：

> The store holds only what AX owns: specs, metadata (`uid`, `deleteTime`), and the parts of a task's status that describe AX's own work (`ateTemplate`, workspace setup). Everything that belongs to the task's actor (its state, `actor`, and the `Ready` condition) **is read from Agent Substrate whenever a task is fetched or listed**, so AX never keeps a copy that can drift.
>
> The split lives in a few helpers in `internal/server/server.go` (`getStoredTask`, `getTask`, `listTasks`, `saveTask`, `updateTask`, `deleteTask`), so **storage implementations never need to know about Substrate**.

一行话：**能漂移的字段不落库，只读穿**。业务实现（`store.Store` / `lock.Locker` 接口）不知道上游是谁。

### 2.5 范式 E：桌面主进程 + 独立 daemon 进程（agent-orchestrator / Orkas）

- **agent-orchestrator**：Go daemon 是后端本体（`backend/internal/{httpd,daemon,session_manager,mcpserver,mobilebridge,...}`），Electron Forge 用**三份 Vite 配置**分别构建 `main` / `preload` / `renderer`，renderer 只依赖 `contracts/` 生成的类型。`packages/{cloud-client,mobile,product-ui,shared}` 让 renderer 组件能被 RN 移动端复用。
- **Orkas**：Electron `bootstrap.cjs` → `src/main/index.ts`（93 KB）主进程 + `src/renderer`（纯静态，无打包器）+ `src/core-agent`（**自己的 `tsconfig.json` 和 `package.json`**，`npm run typecheck:core-agent` 单独跑）。`preload.js` 暴露 IPC 面。

### 2.6 范式 F：CLI 进程即后端（cc-haha 的另一面）

cc-haha 特殊在：它的主体其实是**一个 Claude Code CLI 的本地重写**（包名 `claude-code-local`，`bun` 运行，Ink TUI）。所以它的"后端"有两层：

```
Electron main ──spawn──▶ Bun sidecar (desktop/sidecars/claude-sidecar.ts)
                              ├─ server mode   → Bun.serve :3456
                              ├─ cli mode      → Ink TUI
                              └─ adapter mode  → IM 适配器
                                    │
                                    └──spawn──▶ Claude CLI 进程
                                                  ▲
                                    server ⇄ CLI 用内部 WS /sdk/<sid>
```

**这条设计的价值**：同一份 sidecar 二进制，能被桌面、无头服务器、IM 适配器三种宿主拉起；server 与自己拉起的 CLI 之间用一条**只有内部用的 WS**（`/sdk/<sid>`）通信，从而"CLI 是标准件、协议是我的"。

---

## 3. 逐项目深挖

### 3.1 openclaw/openclaw —— 395k★ · 单 daemon + 协议包三处复用

**语言/框架**：TypeScript（`type: module`，`pnpm@12.15.0`，包名 `openclaw` v2026.11.12）；Rust（`crates/`）、Swift（`apps/macos`、`apps/ios`、`apps/shared/OpenClawKit`）、Kotlin/Gradle（`apps/android`）。

**前端技术栈**（`ui/package.json`，包名 `openclaw-control-ui`）：
```
solid-js 2.0.0-rc.18 + @solidjs/web + @solidjs/signals   ← 注意是 2.0 RC，不是 1.x
@openclaw/uirouter 0.1.3                                  ← 自研路由
@zag-js/{menu,rect-utils,vanilla}                         ← headless UI 原语（vanilla 版）
@tanstack/virtual-core                                    ← 虚拟滚动
@codemirror/{view,state,language,language-data,commands}   ← 编辑器
ghostty-web 0.4.0 + @openclaw/libterminal 0.3.11           ← 终端
@novnc/novnc 1.7.0                                        ← 远程桌面
markdown-it 15 + highlight.js 11 + @openclaw/mermaid-renderer
@modelcontextprotocol/{client,core,ext-apps}               ← UI 侧也能挂 MCP App
@noble/{ed25519,hashes} + qrcode                           ← 设备配对签名 / 扫码
dompurify + parse5 + mediabunny + panzoom
```
UI 用 **Vite 8** 构建（`ui` 的 `build` 脚本走 `scripts/run-node-package-bin.mts vite build`），根目录还专门放了一个 `tools/solid-lint` 工作区包。

**后端技术栈**（根 `package.json`：**75 个生产依赖 / 60 个 dev 依赖**，全部是 daemon 侧）：
```
express 5.3.0        ← HTTP（同端口服务 canvas/widget 与静态资源）
ws 8.22.0            ← Gateway WS
kysely 0.29.7        ← SQLite 类型化查询
zod 4.6.7 + zod-to-json-schema 3.25.2
commander 15 + @clack/core + @clack/prompts   ← CLI / 交互式向导（bin = openclaw.mjs）
@agentclientprotocol/sdk 2.1.0
@anthropic-ai/sdk 0.137.0 / @google/genai 2.32.0 / …
@modelcontextprotocol/{client,core,node}
@lydell/node-pty 1.2.0-beta.18   ← PTY
@grammyjs/transformer-throttler / @homebridge/ciao（Bonjour 局域网发现）
@babel/{parser,traverse,generator} 8.0.10   ← 处理器内做代码分析
```
关键点：**这 75 个依赖里没有任何 UI 框架**。UI 完全属于 `ui/` 这个独立 workspace 包，前后端唯一共享物是 `packages/gateway-protocol` + `packages/gateway-client`。

**目录结构（关键）**：
```
apps/          android  ios  linux  macos  macos-mlx-tts  shared(OpenClawKit)  swabble
crates/        openclaw-gateway-client  openclaw-iroh-ffi  openclaw-iroh-node  openclaw-node-host
               ↑ Rust 侧网关客户端 + iroh(QUIC P2P) FFI + napi 绑定
packages/      24 个：agent-core ai gateway-client gateway-protocol llm-core markdown-core
               media-core model-catalog-core net-policy plugin-sdk plugin-package-contract
               session-url-contract terminal-core tool-call-repair worker-runtime …
extensions/    ~200 个插件目录（anthropic / openai / discord / slack / whatsapp / telegram /
               memory-lancedb / mcp-relay / browser / code-mode-quickjs / policy …）
skills/        ~60 个技能（1password / apple-notes / github / tmux / peekaboo …）
src/           ~65 个子目录：gateway  agent  channels  plugins  context-engine  sessions
               providers? (见 model-catalog)  routing  security  state  storage  tui  web  worker …
ui/            SolidJS Control UI（src public config docs scripts）
docs/          architecture/ concepts/ gateway/{protocol,security,sandboxing} plugins/ …
tools/solid-lint
```

**前后端怎么通信**：见 §2.1。补充两点：
1. **协议即 npm 包**。`@openclaw/gateway-protocol` 发布 schemas、validators、TS 类型、帧/错误 helper、版本常量，并把生成的 `protocol.schema.json` 打进 tarball 作为机器可读契约；`@openclaw/gateway-client` 发布参考 Node 客户端 + **browser-safe 入口** `@openclaw/gateway-client/browser`。UI 的依赖里 `@openclaw/gateway-client` 和 `@openclaw/gateway-protocol` 都是 `workspace:*`。
2. **一份 schema 生成三样东西**：服务端入站帧校验（JSON Schema）、两端 TS 类型、**Swift 模型**（macOS/iOS app 直接吃生成的 Swift 类型）。这是 8 个项目里唯一的"跨语言单向来源"。

**代码组织值得学**：
- 把"协议"从"实现"里彻底剥离，协议包可以脱离仓库单独升级（release 版本与 wire protocol 版本、根 CLI 版本三者独立）。
- `extensions/` 一个目录一个插件，`packages/` 只放"被插件和核心共同依赖的底座"。判断标准很清楚：**两个以上 extension 要用的东西才升到 packages**。
- `docs/plugins/architecture-internals/{load-pipeline,gateway-routes,provider-hooks,packaging}.md` —— 插件加载管线和网关路由是分开写的，说明这两件事在实现上也是分开的。

**公开设计文档**：`docs/concepts/architecture.md`（网关架构，含时序图）、`docs/gateway/protocol/{transport,handshake,auth,rpc-methods,versioning,presence,ledgers}.md`、`docs/plugins/architecture-internals/*`、`GLOSSARY.md`（30 KB 术语表）、`VISION.md`、`SECURITY.md`（39 KB）。

---

### 3.2 deepseek-ai/deepseek-harness —— 289k★ · Cordis 全插件内核

**语言/框架**：TypeScript，`pnpm@11.28.5`，根包 `@deepseek-ai/dsh-root`，默认分支 **`master`**。核心框架是 **Cordis**（`vendor/cordis`，配套 vendored 的 `cosmokit` / `schemastery` / `loader` / `hmr` / `timer` / `logger-console` / `http` / `im` / `element` / `group` / `include` / `fetch-file`）。论文：《A Programming Paradigm for Spatiotemporal Composability》(arXiv 2608.25512)。

**前端技术栈**：**React 19**（`packages/client/web` devDeps：`react ^19.3.1`、`react-dom ^19.3.1`、`@tanstack/react-virtual 3.14.10`）+ Vite 8 + **60+ 个 `ui-*` 客户端插件包**（`ui-chat` `ui-session` `ui-layout` `ui-dockkit` `ui-sidebar-*` `ui-settings-*` `ui-plugin-market` `ui-trajectory` `ui-tool` `ui-approval` …）。

**后端技术栈**：Cordis Host（Node）+ `node:http`（`packages/host/webserver`，`node:https` 在配了 `tls` 时）+ `ws` + `zod 4.6.6` + `protobufjs`。**没有 Express/Koa/Fastify** —— webserver 只提供"命名路由注册 + 最长前缀匹配 + 一个 fallback"，具体路由由各插件自己 claim。

**目录结构**：
```
apps/       cli(dsh bin)  desktop  desktop-host  desktop-publisher
            plugin-market-generator  web
packages/   <组>/<名> 两层，~55 个组：
  api/      gateway  session-controller  settings-controller  terminal-controller
            workspace-controller  workspace-files  job-controller  remote-access  remotes
  boot/     app-boot  plugin-manager
  bundle/   base  web-app  headless  sdk-app  sdk-minimal  acp-app
  client/   connection  file-upload  hmr  locale  modules  resources  script-realm
            script-realm-iframe  store  shortcuts  remote-connection  product-analytics
            web  + ui-*（60+）
  core/     session  system-prompt  tools  agent  agent-loop  scope
  host/     webserver  frontend-static  authentication-desktop  authentication-token
            directory-picker{,-auto,-browse,-native}  open-in-app  plugin-inventory
            product-telemetry-otel
  llm/      llm（adapter seam）
  其余：    account acp attachment browser-use compaction computer-use connector context
            credentials deliverables document experimental extensions feedback fs goal
            guard identity interaction jobs lsp mcp plan preset ptc-runtime sandbox
            schedule sdk session-query settings shared-texture shell skill spill ssh
            storage subagent subprocess team telemetry terminal test-support todo
            typert util web workflow workspace
vendor/     cordis cosmokit schemastery loader hmr timer logger-console http im element …
python/     sdk  sdk-runtime        ← Python SDK 走同一条 CLI（launcher），不是第二套实现
native/     system（Landlock launcher，Rust/C）
docs/       architecture.md cordis-primer.md cordis-tutorial/ subsystems/ cookbook/
            capability-seams.md event-producer-consumer.md agent-lifecycle.md
            tool-execution-pipeline.md config-catalog.md
```

**构建期的前后端切分**（这是最硬的一刀）：
```
tsconfig.base.json / tsconfig.base.client.json / tsconfig.client.json / tsconfig.host.json
tsconfig.node.base.json

build:lib = build:lib:host + build:lib:client
build:lib:host   = compile-referenced-projects host-libraries
                 + tsc -p tsconfig.host.json
                 + pnpm --filter @deepseek-ai/dsh-desktop run bundle
build:lib:client = tsc -b tsconfig.client.json
                 + tsdown --config-loader native --env.DSH_BUILD_FACE client
```
`--env.DSH_BUILD_FACE client` 意味着**同一份源码可以按"面"编出不同产物**，客户端包不可能误引 host-only 依赖（TS project reference 会直接编不过）。

**通信**（`packages/api/gateway/README.md` + `packages/host/webserver/README.md` 实抓）：
- **unary**：JSON over HTTP `/api`。Host 侧 `TypertGatewayService`（`ctx.typertGateway`）在 Connection 共享的 `/api` FetchHandler 上注册 trusted-host 拦截器；未 claim 的端点回 404。业务服务继承 `TypertRemoteService` 并用 `@Remote` / `@RemoteScope` 标方法。严格模式读生成的 `InvocationDescriptor`，参数按名精确校验；**带字节附件的返回走 multipart**，JSON `metadata` part 里放附件表（path / codec / part id），路径用字符串键 + 数字数组下标。
- **stream**：WebSocket。每条 Remote stream 里同时承载 Client→Host 的 **uplink**；`gateway/uplink-overflow`、`gateway/protocol`、`gateway/input-invalid` 是明确的错误码。
- **peer 必须显式**：`InvokeRemoteRequest.peer` 和 `wireStream.open()` 的 `peer` 参数都是必填，Gateway 永不提供默认 Peer；peer 被 dispose 后 unary / stream / `$events` 全部失败。
- **桌面**：dist 用 `file://`，fetch 走 IPC 桥，WS 指向本机 Host（见 §2.2）；Node IPC 只承载 boot injections、readiness、fatal errors、shutdown 四类。

**事件三层域**（`docs/architecture.md`）：
| 域 | 例子 | 语义 |
|---|---|---|
| session events | `turn/*` `step/*` `system/message` `user/message` `assistant/message` `assistant/attempt` `tool/*` | 落盘的持久事实，追到 append-only 日志 |
| agent events | `agent/{pre-step,request,turn-stopping,created,assistant-stream}` | 活的 Agent 句柄，可观察/拦截 |
| capability events | `fs/*` `tools/*` `telemetry/*` | 挂策略和适配器，不 import loop |

其中 `agent/pre-step`、`agent/request`、`llm/stream`、`tools/{pre-execute,execute,post-execute}` 是 **waterfall**（监听器必须 `next()` 才委派），`agent/turn-stopping` 是 **serial**（无 `next()`）。

**"新行为放哪里"** —— 这张表是整个项目最有价值的一页，直接决定架构可扩展性：
| 目标 | 机制 |
|---|---|
| 加模型 provider | 在 `ctx.llm` 注册 adapter |
| 加模型可见能力 | 在 `ctx.tools` 注册，schema 自动进 prompt 组装 |
| 单个 session 换能力集 | 组一个 agent preset；其中的 service row 需要 `isolate` realm |
| 加 shell 执行 | 注册 `ctx.shell` backend（本地实现走 `ctx.subprocess`） |
| 加持久终端 | `ctx.terminals` backend + `dsh-tool-terminal` |
| 加人类命令 | `ctx.commands`，**不产生模型 turn** |
| 加后台任务 | `ctx.jobs`，`job_*` 工具读写 |
| webhook 起 session | `ctx.webhookRuntime` 注册可信规则 + provider adapter |
| 加文件访问/策略 | `ctx.fs` provider 或监听 `fs/*` |
| 约束子进程 | `ctx.sandbox` backend，消费者在 spawn 前包 argv |
| **加 UI/编辑器集成** | **驱动 `ctx.agents`，从 `session/event` 渲染** |
| 加 Web Chat 节点 | 注册 `ConversationNodeDefinition` + keyed renderer |
| 加持久会话状态 | 扩 `SessionEventMap`，从日志渲染和重放 |
| 换会话存储后端 | 实现 `SessionPersistence`（`create/open/stat/list/export`） |
| 把注册限定在单个 agent | 用 `agent.ctx` |

**会话日志（真相源）的硬规则**：
- "**Model-visible means logged**" —— 任何模型请求必须能从日志重建；新增模型可见输入 = 必须新增 session event。
- `deriveMessages()` 从日志投影模型历史；每个 `assistant/message` 内嵌产生它的完整 compact 定时流；`assistant/attempt` 只保留失败/重试/取消/流错误，不进模型历史。
- 版本化 generation：v0 用 `session.jsonl[.zstd]`，v1+ 用 `session.vN.jsonl[.zstd]`；**committed generation 路径永不改名/替换/删除**；写打开会先在旁边排他发布新版本再返回；迁移是"一个包只拥有一个 `vN → vN+1` 步"的链。
- 读 `stat`/`list` 只读 header，选数值最高的 canonical generation，不动事件。

**profiles / bundles 的层叠**（`docs/architecture.md`）：
```
空 entry 列表
 → profile 的有序 bundles（dsh-base → dsh-web-app | dsh-headless | dsh-sdk-app | dsh-acp-app）
 → profile 的 cordis.patch.yml
 → home patch
 → --patch 覆盖
patch 按 row id 定位，整体替换其 config 或插入新 row
`dsh --profile web --dump-config` 打印这台机器实际启动的树
```
profile / bundle 的自我声明写在**各自的 `package.json`** 里：`dsh.profile` 列 bundle，`dsh.bundle` 指向 patch 文件。已交付 profile：`web` `headless` `sdk` `sdk-minimal` `acp` `desktop`。

**代码组织值得学**：
1. `packages/<组>/<名>` 两层命名，组名就是"关注点"（api / boot / bundle / client / core / host / llm / web），一眼知道该往哪加文件。
2. **seam = Service Definition + Provider + Consumer 三件套**，一个包可以兼任多角色，但"只做一个角色"不构成 seam —— 这条判定规则防止了"假接口"。
3. `vendor/` 把上游框架连源码一起入库，可 patch 可审计（`pnpm-workspace.yaml` 里 `allowBuilds` 白名单 + `patchedDependencies` 逐个列版本）。
4. 决策记录在 `.agents/notes/implemented/architecture/YYYY-MM-DD-*.md`，正文里直接引用（如 `2026-09-01-v2-embedded-assistant-streams.md`）。

**公开设计文档**：`docs/architecture.md`（本文件主要依据）、`docs/cordis-primer.md`、`docs/cordis-tutorial/`、`docs/subsystems/*`（session / tools / core / scope / subagent / agent-team / working-directory / llm-streaming）、`docs/capability-seams.md`、`docs/event-producer-consumer.md`、`docs/agent-lifecycle.md`、`docs/tool-execution-pipeline.md`、`docs/cookbook/*`、`docs/config-catalog.md`、`docs/defensive-patterns/`、`docs/persistence-changes/`、`AGENTS.md`（19 KB）。文档站：`https://deepseek-harness.github.io/deepseek-harness/`。

---

### 3.3 google/ax —— 15k★ · Go 写的集群级 Agent Executor

**语言/框架**：**Go 1.27.1**（`module github.com/google/ax`），Apache-2.0。依赖：`google.golang.org/grpc v1.83.2`、`protobuf v1.36.12`、`jackc/pgx/v5`、`k8s.io/apimachinery v0.38.0-beta.0`、`go.ate.dev/substrate v1.0.0` + `github.com/agent-substrate/env`、OTel 全家桶（otlp grpc + prometheus exporter）、`go-containerregistry`、`buf`。

**前端技术栈**：**无**。开发者面就是 CLI `ax`（`client/client.go`）。这一点很关键：Google 把这个东西定位成 runtime，不是产品。

**三个二进制**：
| 二进制 | 角色 | 入口 |
|---|---|---|
| `ax` | 开发者 CLI：apply manifest、查资源、隧道进集群 | `cmd/ax`, `client/` |
| `ax-server` | 直执行 gRPC API，**:8080**，`GET /healthz` | `cmd/ax-server`, `internal/server` |
| `ax-runner` | 每个任务容器里的 entrypoint：引导 workspace、发 metadata、跑 agent 命令 | `cmd/ax-runner`, `runner/`（薄封装，自定义镜像可直接嵌 `runner` 包） |

**目录结构**：
```
cmd/          ax  ax-server  ax-runner
client/       client.go（CLI 用的客户端）
runner/       env.go launcher.go runner.go spec.go
pkg/apis/v1alpha1/  ax.proto common.proto gateway.proto model.proto task.proto workspace.proto
                    + *.pb.go + ax_grpc.pb.go（buf.gen.yaml 生成）
internal/     apivalidation axattr controller guest
              install/{axdeploy,cluster,executil,substrate}
              lock metadata model resources server
              store/{memory,postgres} substrate/{substratetest}
              telemetry/{otelenv} tunnel version workspace
deploy/  examples/{simple.yaml,workerpool.yaml}  hack/{hero-demo,release,tools}  skills/
Dockerfile.server  Dockerfile.runner  Dockerfile.runner-volume  install.sh  buf.yaml  DESIGN.md
```

**API 面**（`ax.v1alpha1.AX`）：Tasks（`Get/List/Create/Delete/Suspend/Resume`）、Workspaces（`Get/List/Create/Delete`）、Gateways（`Get/List/Create/Update/Delete`）、Models（`Get/List/Update/Delete`）。请求/响应类型固定 `<Method>Request` / `<Method>Response`，生成代码在 `pkg/apis/v1alpha1`。

**四个核心概念**（`docs/concepts.md`）：
- **atespace**：所有资源的隔离域，默认 `default`。
- **Task**：最小隔离执行单元。声明容器镜像与命令、算力上限、环境变量、可选 `spec.workspace`。workspace 挂 `/workspace` 并作为 cwd。**生命周期状态直接映射 Substrate 的 actor 状态**（`RESUMING/RUNNING/SUSPENDING/SUSPENDED/CRASHED/DELETING/REVERTING`）；condition 只有两个：`WorkspaceReady`、`Ready`。`ax apply` 建出来的任务初始是 `Suspended`，`ax resume` 才真正起沙箱。
- **Workspace**：把"agent 开始干活前的准备工作"声明化 —— git 仓库按 revision clone 到子目录、MCP servers/registries、skill registries 与落地路径。**一次声明、多个 task 绑定、runner 在每个沙箱里物化**。
- **Model**：provider + 模型 id + 生成参数 + 指向 k8s Secret 的凭据引用。**把模型声明成集群资源**，密钥轮换只改一处。

**设计哲学（原文，值得整段背）**：
> An agent is not one process that runs to completion; over its lifetime it plans, delegates, retries, and fans work out. **AX does not try to model that shape.** It gives you one primitive that is cheap to create, isolate, suspend, and throw away, and lets the agent compose as many of them as its work demands.

**前后端分层结论**：ax 的"前端"是 CLI + 生成的 Go 客户端，所以它的分层是 **API 定义（proto）→ server 实现 → store/lock 抽象 → substrate 适配**。没有 UI 层，也就没有"UI 状态同步"问题 —— 它把这个复杂度推给了调用方（谁写 UI 谁自己轮 `ListTasks`）。

**公开设计文档**：`DESIGN.md`（4.8 KB，就是本节的骨架）、`docs/{concepts,installation,manifests,networking,observability,runner,sandbox,session,development,roadmap,local_installer,rulesets}.md`、`AGENTS.md`、`SECURITY.md`、`CONTRIBUTING.md`。官网 `https://agentexecutor.io`。

---

### 3.4 EKKOLearnAI/ekko-studio —— 11.8k★ · 唯一把"分层表"写进文档的

**语言/框架**：TypeScript，Vue 3 + Koa。仓库根有 `ARCHITECTURE.md`(12 KB) / `DEVELOPMENT.md` / `AGENTS.md` / `Dockerfile` / `docker-compose.yml` / `vite.config.ts`。

**ARCHITECTURE.md 里的包边界表（原文照抄，这是全 8 个项目里最规范的"分层契约"）**：

| 区域 | 路径 | 职责 |
|---|---|---|
| Client | `packages/client/src` | Vue UI、路由、Pinia stores、API wrappers、i18n、浏览器可见状态 |
| Server | `packages/server/src` | HTTP API、auth、Socket.IO、SQLite stores、文件访问、Hermes runtime 集成 |
| Ekko Agent | `packages/ekko-agent` | 规范 Ekko runtime、profile facade、providers、tools、memory、skills、conversations、包 API |
| Desktop | `packages/desktop` | Electron shell、**本地 Web UI server bootstrap**、updater、打包好的 Python/Hermes runtime |
| MCU | `packages/mcu` | ESP32-C3 / ESP32-S3 固件 |
| Tests / CI | `tests` `/.github/workflows` | 聚焦测试；Build/Test/E2E 独立检查 |

（实地抓的 `packages/` 还有 `plugin-sdk` `shared` `skills`，文档表略旧 —— 这种"文档落后于代码但差距可见"本身就是好信号。）

**请求流（原文六步，可直接当 checklist）**：
1. 浏览器从 Koa 服务器加载 Vite 构建的 client。
2. client 模块调用 `packages/client/src/api` 里的 API helper。
3. `packages/server/src/modules/*/routes` 把 HTTP 路径接到 controller。
4. controller 校验请求关注点，把可复用行为委派给 service。
5. service 拥有副作用：文件、SQLite、Hermes profile、子进程、bridges、凭据。
6. 长时间 chat / group-chat 走 server service 管理的 Socket.IO namespace。

配一条纪律：**"Keep each layer narrow. Routes should not grow business logic, and client code should not duplicate server persistence rules."**

**server 内部结构**（按业务所有权切模块）：
```
packages/server/src/modules/
  studio/         routes  controllers  services  repositories  infrastructure  middleware
  hermes/         routes  controllers  services  sockets
  ekko/
  coding-agents/
bootstrap/        ← 具体模块组合只在这里
```
`modules/studio/repositories` 和 `infrastructure` 专管应用层持久化；`middleware/legacy-app-api.ts` 是**唯一**允许存在的 App/MCU 固件 URL 兼容映射（"one and only one" 这种硬约束比"尽量避免"有用得多）。完整目标树、所有权决策、**允许依赖矩阵**在 `docs/harness/server-module-boundaries.md`。

**前端结构**（`ARCHITECTURE.md` 明确列）：
```
views/      路由级屏幕
components/ 可复用 UI
stores/     Pinia
api/        HTTP 客户端，必须走 packages/client/src/api/client.ts
i18n/       语言包（新增可见文本必须加进所有 locale）
styles/     全局样式与主题原语
```
规则：Vue 3 Composition API + `<script setup lang="ts">`；新 UI 先复用 Naive UI 既有模式；组件样式默认 scoped。

**桌面与 Web 怎么共享代码** —— 这个项目给的是**最朴素也最稳的答案**：
> Desktop = Electron shell + **本地 Web UI server bootstrap**。

也就是 Electron 启动时把**同一个 Koa server** 拉起来，然后把窗口指向它，加载的 client 产物与浏览器访问 web 时**完全同一份**。desktop 包不重写任何业务逻辑，只额外负责：updater、打包 Python/Node/Git 运行时（`python/venv`、`node/`、`git/`、`runtime-manifest.json`）。

**模型网关（跨 agent 共享的一层）**：Hermes、Ekko、scoped Coding/plugin Agents **共用同一个 model gateway**；ingress 适配四种协议 —— **Responses / Chat Completions / Anthropic Messages / Gemini Contents**；bootstrap 把既有 protocol codec 与 Studio account store、上游认证、传输组合起来。Studio 只把自己编辑过的 slot 投影到 gateway，其余 auxiliary / MoA / fallback / delegation 配置保持原生不动（`docs/model-api.md`）。

**插件契约**：Agent ID 形如 `plugin:<plugin-id>/<agent-id>`，该身份在 chat / group chat / workflow / usage 记录里全程保留。Studio 拥有注册、按用户/Profile 的 run context 和 transport；**插件拥有自己的 engine 与 settings UI**。独立插件项目通过 `ekko-studio plugins` 注册到 Web UI home 的 `plugins/development`；**注册不执行代码**，管理员激活后由 host 侧 source watching / 可选构建 / 快照替换（走普通 PluginManager）。`ctx.paths.dataDir` 存插件自己的引擎文件，与包版本解耦。

**公开设计文档**：`ARCHITECTURE.md`、`DEVELOPMENT.md`、`docs/harness/server-module-boundaries.md`、`docs/plugins.md`、`docs/model-api.md`、`docs/architecture/`、`AGENTS.md`、`PRIVACY.md`。

---

### 3.5 NanmiCoder/cc-haha —— 15.7k★ · 五壳一核（CLI / 桌面 / H5 / 移动 / IM）

**语言/框架**：TypeScript，**Bun** 运行（`bun --no-env-file run ./bin/cc-haha`），包名 `claude-code-local` v`999.0.0-local`（刻意压过上游版本号）。

**前端技术栈（两张皮）**：
- **桌面**：React（`desktop/src`）+ **Zustand** stores + Vite（`src/vite-env.d.ts`）+ `pages/ components/ features/ api/ hooks/ i18n/ lib/ theme/`
- **CLI/TUI**：**Ink 6.8 + React 19 + react-reconciler**（`src/components/` 是 Ink 组件，`src/screens/REPL.tsx` 897 KB）
- **移动**：`mobile/`（React Native，`modules/ patches/ plugins/ assets/`），构建时导出成 web 放进 `desktop/dist/m`

**后端技术栈**：`Bun.serve`（`src/server/index.ts`）+ REST + WS + `@anthropic-ai/sandbox-runtime` + OTel（api-logs / core / resources / sdk-logs / sdk-metrics / sdk-trace-base / semantic-conventions）+ MCP SDK + `vscode-jsonrpc` + `ws` + `ajv` + `acorn` + `execa` + `proper-lockfile`。

**五壳结构**：
```
src/               CLI/TUI 与 Agent 内核（Bun）
  entrypoints/cli.tsx   main.tsx   setup.ts
  screens/ components/ tools/ commands/ services/ utils/ vendor/
  server/          index.ts(Bun.serve) router.ts api/ services/ ws/ proxy/ middleware/ config/
  bridge/          bridgeMain.ts(116 KB) bridgeApi.ts …（把本地会话桥到 IM/远端）
  remote/          SessionsWebSocket.ts RemoteSessionManager.ts sdkMessageAdapter.ts
  daemon/ plugins/ skills/ coordinator/ tasks/ goals/ memdir/ proactive/ query/
  environment-runner/ self-hosted-runner/ upstreamproxy/ ssh/ voice/ vim/ ink/
desktop/           Electron 桌面端
  src/             React renderer（api/ components/ features/ pages/ stores/ i18n/ lib/）
  electron/        main.ts(89 KB) preload.ts preview-preload.ts pet-preload.ts ipc/ services/
  sidecars/        claude-sidecar.ts   ← server / cli / adapters 统一入口，编译成单二进制
  src-tauri/       历史代码与现用打包资源（"非当前 Host"）
mobile/            React Native（导出 web）
adapters/          common telegram feishu wechat wecom dingtalk qq slack whatsapp
runtime/           mac_helper.py win_helper.py（Computer Use 助手）
native/            agent-desktop  cu-helper
site/  docs/  deploy/server  scripts/  tests/
```

**运行边界表（`docs/internals/structure.md` 原文）**：
| 入口 | 运行时 | 说明 |
|---|---|---|
| `src/entrypoints/cli.tsx` | Bun | CLI/TUI 与 Agent 工具 |
| `src/server/index.ts` | Bun / `Bun.serve` | 本地 HTTP、WebSocket 与 H5 |
| `desktop/electron/main.ts` | Electron main | 原生桌面 Host |
| `desktop/src/` | Chromium Renderer | React 桌面 UI |
| `desktop/sidecars/claude-sidecar.ts` | Bun 编译 Sidecar | 打包后的 Server、CLI 与 Adapter 入口 |
| `adapters/<platform>/` | Bun Sidecar | 平台消息接入 |

纪律一句话：**"桌面原生能力进 `desktop/electron/`，共享业务 API 进 `src/server/`，IM 平台差异进 `adapters/<platform>/`，不要在 Renderer 里绕过这些边界。"**

**通信细节**（`docs/internals/server.md`）：
- 默认 `127.0.0.1:3456`；`/health` 是启动探针，**其他接口不因健康检查通过就算过认证**。
- 启动顺序有讲究：`Bun.serve` **先完成端口监听**，再在同一同步调用里启动后台索引（打开 SQLite、读 `source_files`），索引回填等第一个 `await` 之后。目的：旧顺序下整个同步初始化期间端口都不 listen，宿主看着像进程死了；新顺序下"端口开、`/health` 不答"能被判为"活着但很忙"，桌面端超时文案据此区分。
- WS 消息集：`user_message` `stop_generation` `permission_response` `computer_use_permission_response` `set_permission_mode` `set_runtime_config` `sync_state` `prewarm_session` `ping`；服务端回连接/会话状态、文本增量、思考、工具调用与结果、**权限请求**、重试/降级状态、错误、任务/团队更新、`pong`。
- 客户端 30 s ping / 等 pong 10 s / 重连退避上限 30 s **且不永久放弃**；自定义客户端必须支持"重连 + 重新 sync_state + 忽略未知新增字段"。
- 访问控制矩阵（摘）：`/health` 公开；H5 静态页与 assets 公开（页面本身不含会话数据）；回环请求仅在 **client addr、Host、Origin 三者都是本机且无反向代理跟踪头**时视为本机可信；H5 关闭时远程能力请求一律拒 `/api` `/proxy` `/ws` 与文件能力；带管理员令牌的远程桌面请求授予 `remote-desktop` 权限，不受 H5 开关与 Origin 列表限制。
- Token 传递：REST / proxy / 文件接口用 `Authorization: Bearer <token>`；浏览器 WS 用 `/ws/<session-id>?token=<token>`。**"CORS 只限制浏览器读取响应，不是身份认证"** 这句原文就该抄进任何本地 server 的 README。
- 管理员令牌：`claude-haha server token create --name` 只创建时输出明文，磁盘存 **SHA-256**；`server pair` 生成 5 分钟一次性配对码 + `cchaha://connect` 连接串 + 终端二维码；`remote` 模式或非回环启动且无令牌时自动生成 `bootstrap` 令牌并打印一次。

**代码组织值得学**：
1. **运行时边界表 + 纪律句**，两个加起来就能挡住 90% 的"这段代码该放哪"的争论。
2. sidecar 把 server/cli/adapters 编成**一个二进制**，宿主可以三选一拉起 —— 部署面收敛。
3. `adapters/` 一个 IM 一个目录，全部走 `adapters/common`（配置、配对、消息、WS 共享层），差异被压到最小。
4. `docs/internals/` 有 `structure.md` `server.md` `desktop.md` `agent-framework.md` `agent-internals.md` `memory-internals.md` `skills-internals.md` `channel.md` —— **按子系统写 internals，不是按功能写 features**。

**公开设计文档**：`docs/internals/*`（最大 127 KB 的 `contributing.md`）、`docs/{cli,desktop,server,im,start,en,cases,superpowers}`、`AGENTS.md`、`LICENSING.md`、根目录还有 `wechat-personal-integration-design.md`(74 KB) 与 `issue-*-remediation-plan.md` 这种"设计/复盘原件"直接放根。

---

### 3.6 op7418/CodePilot —— 6.5k★ · Next.js standalone 当本地 BFF

**语言/框架**：TypeScript，Electron + Next.js 16.4.6。包名 `codepilot` v0.69.0，`main = dist-electron/main.js`。

**前端技术栈**：**React 19.2.3 + Next.js App Router 16.4.6** + Tailwind（`tailwind-merge` + `class-variance-authority` + `components.json` → shadcn 结构）+ `radix-ui 1.4.3` + CodeMirror 6 + `@codesandbox/sandpack-react` + `@tanstack/react-virtual` + `motion` + `recharts` + `streamdown` 2.1.0（+ `/cjk` `/math` `/mermaid` 插件）+ `react-markdown`/`rehype-sanitize`/`remark-gfm` + `shiki` + `next-themes` + `cmdk` + `boring-avatars` + `thinking-orbs`。

**后端技术栈**：`ai 7.0.11`（Vercel AI SDK）+ `@ai-sdk/{anthropic,openai,google,google-vertex,amazon-bedrock,xai,provider}` + **`@anthropic-ai/claude-agent-sdk`** + `@modelcontextprotocol/sdk` + `better-sqlite3` + `ws` + `zlib-sync` + `zod 4` + `discord.js` + `@larksuiteoapi/node-sdk` + `undici` + `trash` + Sentry 三端（`@sentry/electron` `@sentry/node` `@sentry/browser`）+ `electron-updater`。

**关键技术选择**：`next.config.ts`
```ts
output: 'standalone'                     // 不是 'export'
distDir: process.env.CODEPILOT_NEXT_DIST_DIR || '.next'
cacheHandler: path.join(import.meta.dirname, 'cache-handler.js')
cacheMaxMemorySize: 0                    // 缓存全内存，绝不写安装目录
turbopack: { root: import.meta.dirname, debugIds: … }
allowedDevOrigins: ['127.0.0.1']         // Electron dev 从 127.0.0.1 加载
```
注释里写清了原因：打包后的 Next standalone server 的 cwd 在只读安装目录（如 `C:\Program Files\CodePilot\resources\standalone`），Next 默认的 FileSystemCache 会在首次 ISR/fetch 缓存写入时 mkdir `.next/cache` 然后 EPERM 死掉 —— **所以桌面端的 per-session server 根本不该有磁盘缓存**，改成全内存。

**目录结构**：
```
electron/     main.ts(152 KB!)  preload.ts  server-supervisor.ts  server-recovery-page.ts
              terminal-manager.ts  updater.ts  cli-maintenance.ts(34 KB)  cli-maintenance-runner.ts
              provider-secret-key.ts  browser-surface-security.ts  html-thumbnail-security.ts
              notification-lifecycle.ts  notification-click-queue.ts  external-navigation.ts
              log-sanitize.ts  install-lifecycle-coordinator.ts  server-descendant-registry.ts
src/app/      api/  bridge/  chat/  cli-tools/  design-system/  gallery/  mcp/
              plugins/  settings/  skills/  layout.tsx  page.tsx  globals.css
src/lib/      agent-loop.ts  agent-registry.ts  agent-tools.ts  agent-task-runner.ts
              chat-runtime.ts  chat-message-route.ts  chat-collect-stream-response.ts
              claude-client.ts  claude-session-parser.ts  claude-subagent-mcp.ts
              ai-provider.ts  aisdk-trace.ts  codex/  channels/  bridge/  builtin-tools/
              cli-tools-catalog.ts  builtin-mcp-catalog.ts  codepilot-data-dir.ts …
src/components/  src/hooks/  src/i18n/  src/types/
apps/site/    营销站（独立 app）
resources/    macos-keychain-guard（原生）
public/       buddy/ file-type-icons/ provider-icons/ skills/
themes/  build/  scripts/
```

**分层结论（这是它最值得看的地方）**：
```
Chromium renderer (React 19, src/app + src/components)
        │  同源 fetch
        ▼
Next.js standalone server（Electron 内 spawn，server-supervisor 监管，崩溃→server-recovery-page）
        │  src/app/api/* route handlers  ← 唯一 HTTP 边界
        ▼
src/lib/*（业务内核：agent-loop / chat-runtime / provider 适配 / MCP / codex / channels）
        │  child_process
        ▼
外部 CLI（claude / codex / …）+ 本地 SQLite
        ▲
        │  OS 能力（keychain、通知、终端、更新）只走 preload IPC
Electron main (electron/main.ts)
```

**架构约束做成了 CI 断言**（这条要抄）：
```json
"test": "npm run typecheck && npm run test:harness-boundary && npm run test:unit"
"test:harness-boundary": "node scripts/check-harness-adapter-boundary.mjs --check-canonical"
"prebuild": "node scripts/assert-next-build-safe.mjs"
"lint:colors": "node scripts/lint-colors.mjs"
"lint:hooks": "node scripts/lint-hooks.mjs"
"lint:docs-drift": "node scripts/lint-docs-drift.mjs"
```
即：**"harness 适配器边界"和"动效/配色规范"都是可以脚本化的**，不靠 review 记忆。

**dev 管线**：
```
electron:dev = concurrently(
  next dev,
  node scripts/build-electron-dev.mjs --watch,
  node scripts/start-electron-dev.mjs
)
electron:build = prepare-macos-universal-runtime → clean-electron-build → next build → build-electron
```

**公开设计文档**：`README.md`(14 KB)/`README_CN.md`/`README_JA.md`、`AGENTS.md`、`RELEASE_NOTES.md`、`docs/{exec-plans,guardrails,insights,research,rules}/`（分类很实用：计划 / 护栏 / 洞察 / 调研 / 规则）。

---

### 3.7 OrchestratorInc/agent-orchestrator —— 15.3k★ · Go daemon + Electron Forge 三份 Vite

**语言/框架**：**polyglot**。`go.work`: `go 1.27.4` / `use ./backend`；前端 TS + Electron 44 + Electron Forge 7.8 + Vite 8。Apache-2.0。

**前端技术栈**（`frontend/package.json`）：
```
electron ^44.7.0  @electron-forge/{cli,plugin-vite,plugin-fuses,plugin-auto-unpack-natives,
                  maker-{base,deb,rpm,zip},publisher-github}  @electron/fuses  @electron/rebuild
react ^19.2.7     react-dom
@tanstack/{react-router,react-query,react-virtual}
zustand ^5.0.14
radix-ui + @radix-ui/react-{accordion,dialog,slot,tabs}  → components.json（shadcn 结构）
@tailwindcss/vite ^4.3.0 + tailwind-merge
@codemirror/*   @lexical/react   @xterm/xterm 6.1-beta + addon-{fit,search,webgl,unicode11,web-links}
@dnd-kit/{core,sortable,utilities}   react-resizable-panels   lucide-react   react-i18next
better-sqlite3   ws   @sentry/electron + @sentry/vite-plugin   electron-updater
```

**三份 Vite 配置**（Electron Forge 的标准切法，但很多项目只写一份）：
```
vite.main.config.ts       ← 主进程
vite.preload.config.ts    ← 144 B！只做桥
vite.renderer.config.ts   ← 13 KB，含 CSP / 资源 / 别名规则
forge.config.ts           ← 26 KB，makers + fuses + publishers
```

**后端技术栈**：Go 标准库 + `sqlc`（`backend/sqlc.yaml` 从 SQL 生成类型安全查询）+ `internal/` 下 ~60 个包：
```
adapters  domain  ports  service  httpd  cli  daemon  daemonmeta  datadirlock
session_manager  sessionartifacts  sessionenv  sessionguard  sessionid  sessionmove
agentlaunch  approval  autoreview  review  reviewgateway
mcpserver  mobilebridge  push  presence  notify  observe
browserruntime  browserstream  browserchrome  preview  previewserver  renderpage
harnessendpoint  process  processalive  procmem  reqid  lifecycle  lifecyclelog
cdc  devices  filesnapshot  gitdefault  artifactversions  attachmentstore  attribution
config  clienttz  codexops  deliverytelemetry  devimport  hostupdate  integration
legacyimport  nativetransfer  pricing  providerkeys  runfile  skillassets …
```
`adapters / domain / ports / service` 这四件套是教科书式六边形架构命名 —— 端口在 `ports/`，外部实现在 `adapters/`，领域在 `domain/`，编排在 `service/`。

**目录结构**：
```
backend/       go.mod go.sum main.go sqlc.yaml cmd/ internal/ pkg/ e2e/
frontend/      forge.config.ts vite.{main,preload,renderer}.config.ts
               src/renderer/{components,hooks,lib,styles}  styles/tokens.css
               acp-runtime/  native/  makers/  docs/  e2e/  scripts/
contracts/     cloud/  errors/  session-start-interface.json     ← 前后端契约
packages/      ao  ao-darwin-{arm64,x64}  ao-linux-x64  ao-win32-x64
               cloud-client  mobile  product-ui  shared
integrations/  grok-bot
docs/          adr/  cli/  harnesses/  performance/  plans/  pr-evidence/  research/  superpowers/
translations/  experiments/  private/
```

**前后端契约机制**：`contracts/`（含 `cloud/`、`errors/`、`session-start-interface.json`）+ 根 devDep **`openapi-typescript 7.4.4`** → 从 OpenAPI spec 生成 TS 类型，renderer 不手写 DTO。这是 8 个项目里**唯一"契约目录"独立于前后端的**。

**代码复用（三端）**：
- `packages/product-ui` —— 从 renderer 抽出来的共享视图（`DESIGN.md` 里明确点名 `packages/product-ui/src/SessionsBoardView.tsx` 是 kanban 的 shared board/card view）
- `packages/mobile` —— iOS/Android（RN）
- `packages/shared` —— 类型与工具
- `packages/ao-<platform>` —— 各平台 CLI 二进制包

**DESIGN.md 的真正身份**：71 KB 的**UI 设计系统规范**，不是后端架构文档。里面有两条对工程很有用的规则：
- **参考实现映射表**：每个视觉面（app shell / sidebar / tooltip / tokens / New Task / Settings / kanban）指定"权威参考文件"，注明明细"当参考文件与本指南冲突时，以本指南为准，并记录一次定向迁移，而不是把差异扩散出去"。
- **不可协商的优先级顺序**：1) 真实运行状态与安全操作 2) 用户当前任务与下一步 3) 当前会话的 terminal/conversation/file/PR/review 上下文 4) 跨项目跨会话的快速扫描 5) 视觉系统与动效。**"Never use visual polish to obscure a state transition, destructive action, connection failure, or uncertainty."**

**公开设计文档**：`DESIGN.md`(72 KB 设计系统)、`docs/adr/`（架构决策记录）、`docs/harnesses/`、`AGENTS.md`(18 KB)、`CONTEXT.md`、`CLAUDE.md`、`docs/performance/`。

---

### 3.8 Orkas-AI/Orkas —— 7.8k★ · 反框架的极端案例

**语言/框架**：仓库语言标 **JavaScript**（因为 renderer 是手写的），实际主体是 TS + Electron 42 + Python（工具资源）。MIT。包名 `orkas` v2026.11.26，`type: commonjs`，`main = bootstrap.cjs`。

**前端技术栈**：**无框架、无打包器、无组件库**。
```
src/renderer/index.html   160 KB
src/renderer/style.css    547 KB
src/renderer/{modules,views,shared,vendor,locales,assets}/
```
这是一个手工维护的多页面/单页混合应用：`views/` 放视图，`modules/` 放行为，`vendor/` 放第三方脚本，`locales/` 放语言包。没有 Vite/Webpack/Rollup 参与（根 devDeps 里 builder 类工具只有 `@electron/asar` `@electron/rebuild` `electron` `7zip-bin`）。

**后端技术栈**：
```
@earendil-works/pi-ai            ← LLM SDK（与 dsh 同一家 pi-ai）
@modelcontextprotocol/sdk + @modelcontextprotocol/server
better-sqlite3 + sqlite-vec      ← 关系库 + 向量检索
fastembed                        ← 本地 embedding
quickjs-emscripten 0.32.0        ← 模型生成代码的沙箱执行
sharp / jimp / pdf-lib / pdfjs-dist / mammoth / ag-psd / adm-zip / fast-xml-parser
socks-proxy-agent / undici       ← 出网与代理
zod 4.6.7 + typebox + zod-to-json-schema
electron-log
```

**目录结构**：
```
bootstrap.cjs            ← Electron 入口
src/main/                index.ts(93 KB)  preload.js  storage.ts  paths.ts(64 KB)
                         ipc/  features/  model/  native/  prompts/  quality/  util/
                         data/  locales/  i18n.ts  logger.ts  logger-worker.js  smoke.ts
src/renderer/            index.html  style.css  modules/  views/  shared/  vendor/  locales/
src/core-agent/          package.json(23 B)  tsconfig.json  src/  test/     ← 独立 TS 工程
src/resources/
resources/               app-ui/ builtin/ connectors/ demo/ mac-locales/ runtime/ test/ xls-reader/
vendor/                  libraw/ whisper/                                   ← 原生二进制
eval/                    benchmark/ model-eval/                              ← 有独立评测目录
product/signing/  bin/  scripts/patches/  test/{e2e,gui,integration,main,renderer,web,windows}
```

**分层的关键动作**：`src/core-agent` 是一个**独立的 TS 工程**：
```
typecheck = npm run typecheck:main && npm run typecheck:core-agent
typecheck:main       = tsc --noEmit
typecheck:core-agent = tsc --noEmit -p src/core-agent/tsconfig.json
```
即：**用编译单元把"Electron 壳"和"agent 内核"物理隔开**。`core-agent` 有自己的 `tsconfig.json` 和 `package.json`，主工程的 tsconfig 不会把它的文件吸进来，它也不能反向 import 主工程。这是零成本的架构约束（比 monorepo 拆包轻得多）。

**通信**：`src/main/preload.js` → `src/main/ipc/*` 的 channel 面。没有任何本地 HTTP server、没有 WS 服务端 —— **渲染进程全部能力都经 IPC**。这也是它能省掉打包器的原因之一。

**多语言/资源**：`resources/builtin` 是 Python 工具集，用 pytest 跑（`test:resources = node scripts/run-python-tests.mjs resources/builtin resources/test -q`）。即 **JS 壳 + Python 工具 + 原生二进制（libraw/whisper）三层资源**。

**代码组织值得学**：
- 双 `tsconfig` 做内核隔离，成本极低。
- `eval/` 与 `test/` 分开：`test/` 是正确性，`eval/` 是模型效果（`benchmark`、`model-eval`）。这个分法大多数项目没做。
- `product/signing/` 把签名物料当源码管理。

**不值得学**：161 KB 的 `index.html` + 547 KB 的 `style.css` + 93 KB 的 `main/index.ts` —— 三个单文件都是没有抽层的后果。renderer 无构建意味着**没有类型检查、没有 tree-shaking、没有 CSS 作用域**，改一处样式要人肉确认 547 KB 里的选择器不冲突。

---

## 4. 横向对比

### 4.1 协议定义方式（"契约在哪"）

| 项目 | 契约载体 | 生成物 | 跨语言 |
|---|---|---|---|
| openclaw | **TypeBox schema** → JSON Schema | TS 类型 + `protocol.schema.json` + **Swift 模型** | ✅ 3 语言 |
| deepseek-harness | **Typert `InvocationDescriptor`**（`@Remote` 装饰器生成） | 两端 RPC 描述符 + codec（含 byte 附件） | ❌ 但 vendored 的 Python SDK 走同一 CLI |
| google/ax | **protobuf**（`pkg/apis/v1alpha1/*.proto`，buf 生成） | `*.pb.go` + `ax_grpc.pb.go` | ✅ 任何 gRPC 语言 |
| agent-orchestrator | **OpenAPI**（`contracts/`）+ `sqlc` | `openapi-typescript` 生成的 TS 类型 | ⚠️ 只有 TS |
| ekko-studio | 手写 Koa 路由 + 文档化模块边界 + 允许依赖矩阵 | 无 | ❌ |
| CodePilot | 手写 Next route handlers | 无 | ❌ |
| cc-haha | 手写 `src/server/api/*` + `ws/events.ts` | 无 | ❌ |
| Orkas | Electron IPC channel 名 | 无 | ❌ |

**结论**：**有契约生成的项目，协议演进代价明显更低**。openclaw 的 `hello-ok.features.methods` 明确写了"这是发现元数据，不是可调用路由的完整 dump"，说明它区分了"能力广告"与"完整 API"——这种区分只有契约在独立包里时才做得出来。

### 4.2 桌面与 Web 共享代码的 5 种做法

| 做法 | 项目 | 机制 | 代价 |
|---|---|---|---|
| **① 同一份产物，两种载体** | deepseek-harness | 浏览器走 `node:http` + `/api` FetchHandler；桌面走 `file://` + IPC 桥 fetch + WS 指向本机 Host（`__DSH_TRANSPORT__.streamBaseUrl`） | 需要设计"静态页面里注入 transport origin"和 IPC 桥两层 |
| **② Electron 内跑同构服务端** | ekko-studio（Koa）、CodePilot（Next standalone）、cc-haha（Bun sidecar） | 启动时拉本地 server → 窗口指向它 → 加载的产物与 web 完全同一份 | 要处理只读安装目录（CodePilot 的 EPERM 教训）、端口分配、崩溃恢复页 |
| **③ 共享协议包 + 各平台原生 UI** | openclaw | Web UI 是 SolidJS；macOS/iOS 是 Swift 原生但吃生成的 Swift 模型 | 两套 UI 各写一遍，靠 schema 单向生成保证一致 |
| **④ 抽共享 UI 包给多端** | agent-orchestrator（`packages/product-ui` + `packages/mobile`）、dsh（`packages/client/ui-*` 被 web 与 desktop 共用） | 组件/视图独立成包 | 需要 UI 与"宿主能力"解耦（dsh 用 `script-realm` / `ui-renderer` 做宿主适配） |
| **⑤ 原生壳 + 手写 web 资源** | Orkas | renderer 纯静态文件，Electron 直接 load | 等于放弃前端工程化 |

**选型建议**：如果你的桌面端只是"把 web UI 装进窗口"，用 ②（最省事，生态成熟）；如果你要求桌面端有 web 端不可能有的能力（本地文件、PTY、系统托盘、原生菜单），用 ①（同一份 UI，宿主能力按面注入）；如果你有原生移动端且要极致体验，才考虑 ③。

### 4.3 会话状态存哪

| 项目 | 主存储 | 真相源 | UI 状态从哪来 |
|---|---|---|---|
| deepseek-harness | append-only `SessionEvent` 日志（JSONL + zstd，版本化 generation） | **日志** | 从 `session/event` 渲染；`deriveMessages()` 投影模型历史 |
| cc-haha | SQLite（本地索引 + transcript 投影） | transcript 文件 | WS 事件增量 + `/api` 查询 |
| CodePilot | better-sqlite3 | Claude session 文件 + DB | `/api` + 流响应 |
| Orkas | better-sqlite3 + sqlite-vec | DB | IPC |
| ekko-studio | SQLite（`modules/studio/repositories`） | DB | HTTP + Socket.IO |
| openclaw | SQLite（Kysely） | 会话状态 + `session-url-contract` 包 | WS `event` + `stateVersion` |
| google/ax | **Postgres（protojson）+ Substrate 现读** | 分裂：AX 只存自己拥有的 | `ListTasks` 轮询（无推送） |
| agent-orchestrator | Go daemon + sqlc/SQL | DB + 文件快照 | HTTP + WS |

**两个硬结论**：
1. **`stateVersion` / `seq` 是必须的**。openclaw 的 event 帧带 `seq?` 和 `stateVersion?`，cc-haha 要求客户端"重连 + `sync_state` + 忽略未知字段"—— 没有版本号的重连一定出竞态。
2. **"能漂移的状态不落库"**。ax 的做法（actor 状态每次现读）适用于任何"本地有一份、上游还有一份"的场景；不这么做就会出现 `internal/server/server.go` 那六个 helper 想解决的同一类 bug。

### 4.4 审批 / 权限通道（agent 一定会写文件，这是必须有的）

| 项目 | 机制 |
|---|---|
| deepseek-harness | `tools/pre-execute → execute → post-execute` waterfall；`ctx.sandbox` backend 在 spawn 前包 argv；approval policy 属 `dsh-base` 层 |
| cc-haha | WS 消息 `permission_response` / `computer_use_permission_response` / `set_permission_mode`；`@anthropic-ai/sandbox-runtime` |
| openclaw | `operator-scopes` + `permission-modes` + `sandbox-vs-tool-policy-vs-elevated` 三份文档分别定义"沙箱/工具策略/提权" |
| agent-orchestrator | `internal/approval` + `internal/reviewgateway` + `internal/sessionguard` |
| ekko-studio | `modules/*/services`（auth 集中在 `modules/studio/services/auth`） |
| google/ax | 无审批通道 —— 沙箱隔离本身是边界（`docs/sandbox.md`） |

**注意 openclaw 的三分法**（`docs/gateway/sandbox-vs-tool-policy-vs-elevated.md`）：沙箱（进程隔离）、工具策略（能不能调）、提权（绕过前两者）是**三个正交的开关**，不要揉成一个 "permission mode" 枚举。这是 8 个项目里对权限建模最细的。

### 4.5 沙箱边界

| 项目 | 沙箱 |
|---|---|
| google/ax | 每个 Task 一个容器（`Dockerfile.runner`），workspace 挂 `/workspace`；**隔离即边界** |
| deepseek-harness | `ctx.sandbox` backend + `native/system` Landlock launcher（Linux） |
| cc-haha | `@anthropic-ai/sandbox-runtime`；远程 provider 走 `/proxy/*` |
| openclaw | `docs/gateway/sandboxing/` 五种 backend：crabbox / docker / openshell / podman / ssh，附 `supported-capability-matrix.md` |
| Orkas | `quickjs-emscripten`（模型生成 JS 的沙箱） |
| CodePilot | `electron/html-thumbnail-security.ts`、`browser-surface-security.ts`（渲染侧），`resources/macos-keychain-guard`（原生） |
| agent-orchestrator | git worktree 隔离（`internal/gitdefault`、`filesnapshot`） |
| ekko-studio | Hermes runtime 独立 Python venv + profile 目录隔离 |

### 4.6 仓库组织法

| 形态 | 项目 | 特征 |
|---|---|---|
| **pnpm workspace + 分层包** | dsh、openclaw、ekko | 包多但组名明确；dsh 用 `packages/<组>/<名>`，openclaw 用 `packages/`(底座)+`extensions/`(插件) 二分 |
| **polyglot + go.work** | agent-orchestrator | `backend/`(Go) + `frontend/`(Electron) + `contracts/` + `packages/`(分发产物) |
| **单仓多运行时** | cc-haha | `src/`(Bun) + `desktop/`(Electron) + `mobile/`(RN) + `adapters/`(IM) + `runtime/`(Python) 平级 |
| **单包 + 内部 tsconfig 隔离** | Orkas | 一个 `package.json`，靠 `src/core-agent/tsconfig.json` 做内核隔离 |
| **Go 标准布局** | google/ax | `cmd/` `internal/` `pkg/` `hack/` `deploy/` `examples/` —— 教科书 |
| **Next 单 app + electron 目录** | CodePilot | `electron/` 与 `src/` 平级，靠 `next.config` 与 scripts 约束 |

---

## 5. 值得抄的 12 个具体设计

1. **`--dump-config` 一条命令看整棵树**（dsh）。`dsh --profile web --dump-config` 把"这台机器实际装了哪些插件、什么顺序、被哪个 patch 改过"打印成可 diff 的文本。任何插件化系统都该有这条命令。
2. **协议独立成包 + 一个 schema 生成三样**（openclaw）。TypeBox → JSON Schema → (服务端校验 / TS 类型 / Swift 模型)。协议升级与实现升级解耦。
3. **两套 tsconfig 做物理切分**（dsh `tsconfig.host.json` / `tsconfig.client.json`；Orkas `src/core-agent/tsconfig.json`）。前端误引后端依赖会编译不过，而不是等到 runtime 才发现。
4. **`contracts/` 目录 + openapi-typescript**（agent-orchestrator）。契约不是文档，是构建输入。
5. **存储只存自己拥有的、能漂移的字段读穿**（google/ax）。`internal/server/server.go` 的六个 helper 就是这条原则的落地形状。
6. **运行时边界表 + 一句纪律**（cc-haha `docs/internals/structure.md`）。表列"入口 → 运行时 → 说明"，纪律一句"不要在 Renderer 里绕过这些边界"。
7. **`/sdk/<session-id>` 内部通道**（cc-haha）。server 与自己拉起的 CLI 之间走一条**明确标注为内部**的 WS，第三方不许用。这比"复用公开 API"或"直接 import"都干净。
8. **先 bind 端口再初始化，用 `/health` 未答区分"活着但忙"**（cc-haha）。这是本地 server 启动可观测性的正确做法。
9. **一个 sidecar 二进制承载 server / cli / adapter 三种模式**（cc-haha）。宿主三选一拉起，部署面收敛到一个产物。
10. **模块边界 + 允许依赖矩阵**（ekko-studio `docs/harness/server-module-boundaries.md`）。不只是"模块职责表"，还有"谁可以依赖谁"。
11. **UI 设计系统里写"参考实现映射表"+"不可协商优先级"**（agent-orchestrator `DESIGN.md`）。把"跟哪个文件对齐"和"冲突时谁赢"写死。
12. **`.agents/notes/implemented/architecture/YYYY-MM-DD-*.md` 决策记录，正文直接引用**（dsh）。文档不是事后总结，是别的文档的引用目标。

## 6. 别抄的 5 个

1. **152 KB 的 `electron/main.ts`**（CodePilot）。主进程里塞了 CLI 维护、keychain、终端、通知、更新、恢复页——该按 `ipc channel` 或 `service` 切。
2. **897 KB 的 `screens/REPL.tsx`**（cc-haha）。TUI 单文件过大。
3. **161 KB `index.html` + 547 KB `style.css` + 无打包器**（Orkas）。省掉的构建时间会以十倍的维护成本还回来。
4. **`server has no versioned migrations yet`**（google/ax 自陈）。`ax-server` 启动时"缺表就建"，没有版本迁移——这是明确的债，别当成设计。
5. **把 CI 约束全塞进一个 `npm run test`** 之外不留单独入口。反例对照：CodePilot 把 `harness-boundary` / `lint:colors` / `lint:hooks` / `lint:docs-drift` 拆成独立脚本，可单独跑——这才是对的。

---

## 7. 对 shift 的落地建议

### 7.1 选型矩阵（按"你要做什么"选，不按"谁 star 多"选）

| 你的约束 | 抄谁 | 具体抄什么 |
|---|---|---|
| 只有 CLI，想要最快出可用产品 | **cc-haha** | `Bun.serve` 本地 server + `/api` + `/ws/<sid>` + `/health` 先 bind 后初始化 |
| 一个后端要喂多个壳（CLI/桌面/移动/IM） | **cc-haha** | sidecar 单二进制三模式 + `adapters/<platform>` + `runtime boundary table` |
| 需要真插件化（第三方能替换内核） | **dsh** | Cordis/`ctx` 服务键 + `seam` 三件套 + profile/bundle 层叠 + `--dump-config` |
| 需要严格前后端分离且要类型安全 | **agent-orchestrator** | `contracts/` + openapi-typescript + 三份 Vite config |
| 需要跨语言客户端（含原生 App） | **openclaw** | 独立协议包 + TypeBox→JSON Schema→多语言 codegen + `role` 区分能力面 |
| 需要跑在集群上、多租户、可 suspend | **google/ax** | Task/Workspace/Model 三原语 + own-vs-readthrough 存储切分 + Postgres+lease 而非 CRD |
| 需要桌面和 web 共享一份 UI | **dsh** ①或 **ekko** ② | ① 产物双载体；② Electron 内跑同构 server |
| 团队小、要少文件 | **Orkas** | 双 tsconfig 隔离内核 + `eval/` 与 `test/` 分开 |

### 7.2 30 天可执行清单

**第 1 周：定边界（写文档，不写代码）**
- [ ] 画一张**进程图**：有哪几个进程、各自入口文件、"谁 spawn 谁"。
- [ ] 写**运行时边界表**（照抄 cc-haha 的四列：入口 / 运行时 / 说明 / 纪律句）。
- [ ] 写**分层职责表**（照抄 ekko 的三列：区域 / 路径 / 职责）+ **允许依赖矩阵**。
- [ ] 决定**契约载体**：TypeBox / zod / proto / OpenAPI 选一个，放进独立目录或独立包。

**第 2 周：把边界变成编译期约束**
- [ ] 两套 tsconfig（host / client）或一个子工程 tsconfig（内核 vs 壳）。
- [ ] 契约生成脚本进 `build`，生成物不进 git。
- [ ] 写 `lint:boundary` 脚本：扫描 import，禁止 client 目录 import host-only 模块。挂进 `test`。

**第 3 周：通信层**
- [ ] 定端口策略：固定 or OS 分配；写进配置而非硬编码。
- [ ] `/health` 先 bind 后初始化；日志打 `[Server] modules loaded <ms> / binding <host>:<port>`。
- [ ] unary 走 HTTP JSON；stream 走 WS；**每条流带 `seq`，每个状态带 `stateVersion`**。
- [ ] 客户端实现"重连 + resync + 忽略未知字段"三件套，退避上限 + 永不永久放弃。

**第 4 周：状态与可观测**
- [ ] 定**真相源**：会话日志 or DB。若选日志，先定"model-visible means logged"规则和版本化 generation 命名。
- [ ] 定"能漂移的字段"清单：哪些落库、哪些每次读穿上游。
- [ ] 加 `--dump-config` 等价物（打印实际生效的配置/插件树）。
- [ ] 决策记录目录 `.agents/notes/implemented/architecture/`（或 `docs/adr/`），第一条就写"为什么不用 X"。

### 7.3 shift 特有的三条判断

1. **shift 是 CLI 优先的产品**（`docs/00-INDEX.md` 定位："一个人 + 一个 GPT 就能交付的开源 CLI"）。那么**不要一开始就做桌面端**。cc-haha 的路径是对的：先把 CLI + 本地 server 做扎实（`src/server` 是独立可跑的，桌面只是它的一个消费者），桌面壳随时可加。反例是 CodePilot：Electron 与 Next 的耦合（`dist-electron/main.js` + standalone server + 只读目录 EPERM）从第一天就背着。
2. **契约必须有，但不必上 gRPC**。shift 规模下 `zod` schema + 生成的 TS 类型 + 一个 `protocol.schema.json` 已经够（openclaw 就是这么起步的，protobuf 那套是 Google 的规模需求）。关键是**schema 只有一份**。
3. **`/health` 语义 + 回环 ≠ 可信**。这两条在本地优先产品里最容易出错，也最容易一次做对（照抄 cc-haha 的访问控制矩阵即可）。

---

## 附录 A · 抓取命令（可复现）

```powershell
# 仓库元数据
gh api repos/<owner>/<repo> --jq '{full_name,language,stargazers_count,default_branch,size,description,pushed_at,license:.license.spdx_id}'

# 根目录树
gh api "repos/<owner>/<repo>/git/trees/<branch>" --jq '.tree[] | "\(.type)\t\(.size)\t\(.path)"'

# 递归树（截断标志必须看）
gh api "repos/<owner>/<repo>/git/trees/<branch>?recursive=1" --jq '.truncated, (.tree[]|select(.type=="tree")|.path)'

# 子目录（contents 偶发 404 时改用 git/trees）
gh api "repos/<owner>/<repo>/git/trees/<branch>:<subdir>" --jq '.tree[]|"\(.type)\t\(.size)\t\(.path)"'

# 读文件（base64 解码在部分仓库会失败，直接用 raw）
(Invoke-WebRequest -Uri "https://raw.githubusercontent.com/<owner>/<repo>/<branch>/<path>" -UseBasicParsing -Headers @{'User-Agent'='ps'}).Content
```

## 附录 B · 本文件依据的关键文件（按项目）

| 项目 | 文件 | 大小 |
|---|---|---|
| openclaw | `docs/concepts/architecture.md` | 7.8 KB |
| openclaw | `docs/gateway/protocol/transport.md` | — |
| openclaw | `ui/package.json` / `pnpm-workspace.yaml` / 根 `package.json` | 159 KB 根 |
| deepseek-harness | `docs/architecture.md` | — |
| deepseek-harness | `packages/api/gateway/README.md` / `packages/host/webserver/README.md` / `packages/client/connection/README.md` | — |
| deepseek-harness | `pnpm-workspace.yaml` / 根 `package.json` / `tsconfig.{host,client,base.client}.json` | 7 KB / 22 KB |
| google/ax | `DESIGN.md` / `docs/concepts.md` / `go.mod` | 4.8 KB |
| ekko-studio | `ARCHITECTURE.md` | 12 KB |
| cc-haha | `docs/internals/structure.md` / `docs/internals/server.md` | 4.8 KB / 11 KB |
| CodePilot | `package.json` / `next.config.ts` / `electron/` 目录 | 5.9 KB |
| agent-orchestrator | `DESIGN.md` / `frontend/package.json` / `frontend/forge.config.ts` / `go.work` | 72 KB / 6 KB / 26 KB |
| Orkas | `package.json` / `src/` 目录树 | 22 KB |

---

*本文与 `02-TECH-SPEC.md` 冲突时，架构事实以本文为准（本文全部为实抓），产品定义为准则以 `_CORE-BRIEF.md` 为准。*


---

# PART 12 · Google UI 调研（完整）

# Google 风格（Material Design 3）开源实现与参考

> 调研目标：用户说"想要**谷歌那种 UI 方式**"，我们要判定这句话到底指什么、能不能直接拿开源实现、以及在 shift 的 Vue 3 栈里怎么落地。
> 数据全部实抓自 GitHub API / raw.githubusercontent.com / npm registry（2026-12-01）。抓取命令见文末 §7，可复现。
> 与 `31-UI-REFERENCES.md`、`32-DESIGN-RULES.md` 配套阅读：本文只回答"Google 那一套是什么、能用什么"。

---

## 0. 结论先行

| 问题 | 结论 | 依据 |
|---|---|---|
| `@material/web` 能用吗？ | **能跑，但官方已进入"等新维护者"的维护模式**，且缺一整套应用级组件（表格/树/分栏/命令面板） | README 原文 + `docs/size.md` 组件清单 |
| 老 MDC-Web 能用吗？ | **不要碰**。仓库已 archived，npm 停在 `14.0.0`（2022-04-28） | `material-components-web` `archived=true` |
| 想"开箱即 Google"最省事的是什么？ | **mdui 2.1.5**（34 个组件 + 全套 `--mdui-*` token + `setColorScheme` 动态色，MIT，22.2 KB CSS） | 已下载 npm tarball 校验 |
| Vue 3 想直接上 M3 组件库？ | **Vuetify 4 + `blueprint: md3`**（官方 md3 blueprint 源码已验证）或 **Varlet**（Vue3 + MD2/MD3 双规范） | 源码级验证 |
| Google 自己的 agent 工作台长什么样？ | **AX Studio**：纯手写 HTML/CSS/JS，自研 "Sanctuary" token 体系，**完全不用 MD3**；主色是墨黑，强调色是 sky 蓝，字体 Google Sans + Geist Mono | `agentexecutor/studio/ux/styles.css` |
| "Google 那种 UI 方式"该抄什么？ | **抄设计纪律，不抄皮肤**：语义 token 分层（ref→sys→comp）、state layer、15 档字阶、emphasized 曲线、可访问性硬规范。**不要抄 baseline 紫色 + tonal 表面 + 28px 大圆角**，否则就是安卓 App | 见 §5 |
| 对 shift 的建议 | **不引入 M3 组件库**，把 M3 的 token 语义 + 曲线 + 字阶移植到现有 Tailwind/shadcn-vue 上（§6 给了可直接粘的 CSS） | — |

一句话：**Google 风格 = 一套"把设计约束写成 token"的工程方法**。M3 是实现这套方法的一个具体皮肤，而 Google 自家最新的 agent 产品恰好放弃了那个皮肤、保留了那套方法。

---

## 1. 官方开源实现盘点

### 1.1 `@material/web`（Material Web Components，M3 官方 Web Components）

| 项 | 值 |
|---|---|
| 仓库 | `material-components/material-web` |
| Star / Fork | 11,496 / 1,174 |
| 最近 push | 2026-12-01（仍有机器人/维护提交） |
| 许可证 | Apache-2.0 |
| npm | `@material/web@2.5.0`（2026-07-15 发布），nightly 通道 `2.5.1-nightly.*` |
| 技术栈 | Lit + TypeScript + SCSS，Shadow DOM，ESM-only |

**关键状态（原文引用 README）**：

> **Note: MWC is in maintenance mode pending new maintainers** (discussion #5642)

也就是说：能装能用、无破坏性变更风险，但**不会再有新组件、不会修非关键 bug**。这对"要长期演进的 agent 工作台"是一个明确的减分项。

**组件清单（来自 `docs/size.md`，全部 21 组）**：

```
Button(elevated/filled/filled-tonal/outlined/text) · Checkbox · Chips(assist/filter/input/suggestion/chip-set)
Dialog · Divider · Elevation · Fab · Field(filled/outlined) · Focus ring · Icon · Icon button(4 variant)
List / List item · Menu / Menu item / Sub menu · Progress(linear/circular) · Radio · Ripple
Select(filled/outlined) + Select option · Slider · Switch · Tabs(primary/secondary) · Text field(filled/outlined)
```

**它没有的东西（对工作台是致命的）**：

- 没有 data table / 虚拟滚动
- 没有 tree view（文件树、任务树）
- 没有 split pane / 可拖拽分栏
- 没有 command palette
- 没有 navigation rail / drawer 的成品（M3 规范里有，这套实现里没有）
- 没有 date picker、没有 autocomplete/combobox（M3 有，Web 实现没跟上）
- 没有 tooltip、snackbar、badge、card
- 没有代码高亮、没有 diff 视图

**体积（官方追踪数据，2025-08-20）**：

| Bundle | gzip | minified | CSS 占比 |
|---|---|---|---|
| `@material/web/all.js` | **72.1 KB** | 455.5 KB | 64% |
| `common.js` | 53.7 KB | 287.6 KB | 52% |
| `filled-button.js` | 7.0 KB | 28.9 KB | 47% |
| `outlined-text-field.js` | 11.7 KB | 64.6 KB | 61% |
| `outlined-select.js` | 19.0 KB | 94.1 KB | 47% |
| `dialog.js` | 5.0 KB | 17.1 KB | 27% |

> Select 一个组件就 19 KB gzip（因为内建了浮层定位 + 键盘导航）。全量 72 KB gzip 换来 21 组组件 + 一套 token 系统，性价比其实不差——问题在覆盖面，不在体积。

**用法（buildless，可直接验证）**：

```html
<link href="https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;700&display=swap" rel="stylesheet">
<script type="importmap">
{ "imports": { "@material/web/": "https://esm.run/@material/web/" } }
</script>
<script type="module">
  import '@material/web/all.js';
  import {styles as typescaleStyles} from '@material/web/typography/md-typescale-styles.js';
  document.adoptedStyleSheets.push(typescaleStyles.styleSheet);
</script>

<h1 class="md-typescale-display-medium">Hello Material!</h1>
<md-outlined-text-field label="Favorite color" value="Purple"></md-outlined-text-field>
<md-filled-button>Next</md-filled-button>
```

生产构建：`npm i @material/web` + Rollup `@rollup/plugin-node-resolve`（bare specifier 必须打包，或上 import map）。

**主题注入机制（这是它最值钱的部分）**：`tokens/_md-sys-color.scss` 里每个 token 都被包成
`var(--md-sys-color-<name>, <fallback>)`，所以只要在 `:root` 覆盖 CSS 变量就能整套换肤：

```css
:root {
  --md-sys-color-primary: #0b57d0;
  --md-sys-color-on-primary: #ffffff;
  --md-sys-color-surface: #fef7ff;
  --md-sys-shape-corner-large: 16px;
}
```

注意一个坑：**shape 有 CSS var，state layer 的 4 个透明度没有**（`_md-sys-state.scss` 直接返回数字，不包 `var()`），所以 hover/press 的 8%/12% 是写死的。

### 1.2 `material-components-web`（MDC-Web，M2 时代）

| 项 | 值 |
|---|---|
| Star / Fork | 17,022 / 2,119 |
| 状态 | **archived**（2025-01 起冻结） |
| 许可证 | MIT |
| npm | `material-components-web@14.0.0`（**2022-04-28** 之后无新版） |
| 同系列 | `@material/theme@14.0.0`、`@material/tokens@14.0.0`、`@material/circular-progress@14.0.0` — 全部停在 14.0.0 |

README 原文：

> This project is no longer actively maintained. […] For Angular users, our friends at Angular Material moved away from this library…

**结论**：只用它当"M2 参考实现"读源码（它的 `mdc-typography`、`mdc-ripple`、`mdc-elevation` 仍是教科书级），不要引入依赖。

### 1.3 `mdui` —— 事实上的"M3 全家桶"（中国人维护，MIT）

| 项 | 值 |
|---|---|
| 仓库 | `zdhxiong/mdui`（文档 `mdui.org`） |
| Star | 4,547 |
| 最近 push | 2026-07-21 |
| npm | `mdui@2.1.5`（2026-07-14） |
| 许可证 | MIT |
| 技术栈 | Web Components（框架无关）+ 全套 CSS 变量 token |
| 体积 | `mdui.css` **22.2 KB**，`mdui.esm.js` 350.2 KB（未压缩 ESM） |

README 原文：`A Material Design 3 (Material You) library of Web Components.`，并且作者正在按 **M3 Expressive** 规范做 v3。

**组件清单（34 组，比 `@material/web` 更偏"应用外壳"）**：

```
avatar · badge · bottom-app-bar · button · button-icon · card · checkbox · chip
circular-progress · collapse(+item) · dialog · divider · dropdown · fab · icon
layout(+item/main) · linear-progress · list(+item/subheader) · menu(+item)
navigation-bar(+item) · navigation-drawer · navigation-rail(+item) · radio(+group)
range-slider · ripple · segmented-button(+group) · select · slider · snackbar
switch · tabs(+tab/tab-panel) · text-field · tooltip · top-app-bar(+title)
```

> 注意上面出现了 `layout`、`navigation-rail`、`navigation-drawer`、`top-app-bar`、`snackbar`、`tooltip`、`card`、`badge`、`segmented-button`、`collapse` —— **这些正是 `@material/web` 缺的、而 agent 工作台必须用的**。

**token 变量全家桶（实测从 `mdui.css` 提取，全部可覆盖）**：

```
--mdui-color-<role>-light / -dark      primary, on-primary, primary-container, on-primary-container,
                                       secondary…, tertiary…, surface, surface-dim, surface-bright,
                                       surface-container-lowest/low/(base)/high/highest,
                                       surface-variant, on-surface, on-surface-variant,
                                       inverse-surface, inverse-on-surface, inverse-primary,
                                       background, on-background, error…, outline, outline-variant,
                                       shadow, scrim, surface-tint-color
--mdui-shape-corner-{none,extra-small,small,medium,large,extra-large,full}
--mdui-motion-easing-{linear,standard,standard-accelerate,standard-decelerate,
                      emphasized,emphasized-accelerate,emphasized-decelerate}
--mdui-motion-duration-{short1..4,medium1..4,long1..4,extra-long1..4}
--mdui-state-layer-{hover,focus,pressed,dragged}
--mdui-elevation-level0..5
--mdui-typescale-<style>-{size,line-height,tracking,weight}   （15 档全覆盖）
--mdui-breakpoint-{xs,sm,md,lg,xl,xxl}
```

**动态色（Material You）是内建的**，`mdui` 的 `functions/` 里有：

```
setColorScheme.js / removeColorScheme.js / getColorFromImage.js / getTheme.js / setTheme.js
alert · confirm · prompt · snackbar · dialog · breakpoint · observeResize · throttle · locale
```

即：**从一张图抽 seed 色 → 生成整套明暗方案**这件事，mdui 已经写好了，不用自己接 `material-color-utilities`。

**在 Vue 3 里怎么用**：custom elements 直接写标签即可，Vue 3 编译器对含 `-` 的标签默认按原生元素处理（无需额外配置）；需要 v-model 时用 `:value` + `@change` 手工绑。

### 1.4 其他 M3 实现（了解即可）

| 项目 | Star | 说明 |
|---|---|---|
| `matraic/m3e` | 352 | Material 3 **Expressive** 规范的单仓 Web Components，自带 CEM(custom-elements-manifest)、Trusted Types / 强 CSP 支持；非 Google 官方，README 有免责声明 |
| `vollowx/seele` | 25 | "Standard Extensible Elements"，严格按 APG pattern 做可访问性，同时提供 **Material You Expressive** 和 Windows 98 两套皮肤；用了很新的 Web 特性，兼容性一般 |
| `grayhatdevelopers/material-web-components-react` | 48 | `@material/web` 的 React 包装，2024-12 后没动 |
| `miralm-ltd/sober` | 244 | "Material You Design Web Component UI Library"，社区项目 |

### 1.5 `material-color-utilities`（动态色的算法核心，必装）

| 项 | 值 |
|---|---|
| 仓库 | `material-foundation/material-color-utilities` |
| npm | `@material/material-color-utilities@0.4.0`（2026-01-21） |
| 许可证 | Apache-2.0 |
| 语言 | TypeScript / Dart / Java / Swift / C++ / Kotlin 多语言同源 |

**导出模块（实测 `typescript/index.ts` 全量导出）**：

```
blend · contrast · dislike · dynamiccolor(dynamic_color, dynamic_scheme, material_dynamic_colors, variant)
hct(cam16, hct, viewing_conditions) · palettes(core_palette, tonal_palette)
quantize(celebi, map, wsmeans, wu) · score · temperature
scheme(scheme, scheme_android, scheme_cmf, scheme_content, scheme_expressive, scheme_fidelity,
        scheme_fruit_salad, scheme_monochrome, scheme_neutral, scheme_rainbow,
        scheme_tonal_spot, scheme_vibrant)
utils(color_utils, math_utils, string_utils, image_utils, theme_utils)
```

**这就是"13 种动态配色变体"的官方来源**。用 TS 生成一套方案：

```ts
import {
  Hct, argbFromHex, hexFromArgb,
  SchemeTonalSpot, SchemeExpressive, SchemeVibrant,
  MaterialDynamicColors, DynamicScheme,
} from '@material/material-color-utilities';

const seed = Hct.fromInt(argbFromHex('#0B57D0'));
const scheme: DynamicScheme = new SchemeTonalSpot(seed, /* isDark */ false, /* contrastLevel */ 0);

const primary    = hexFromArgb(MaterialDynamicColors.primary.getArgb(scheme));
const onPrimary  = hexFromArgb(MaterialDynamicColors.onPrimary.getArgb(scheme));
const surface    = hexFromArgb(MaterialDynamicColors.surface.getArgb(scheme));
const container  = hexFromArgb(MaterialDynamicColors.surfaceContainerHigh.getArgb(scheme));
// …共 40+ 角色，全部是 DynamicColor，支持 .getArgb/.getHct
```

要点：
- **HCT = hue + chroma + tone**（CAM16 × L\*），tone 是感知亮度，所以"同 tone 互换"天然保证对比度。
- `contrastLevel` 参数（-1 … 1）是官方的"高对比 / 无障碍"旋钮，可以直接接系统的 `prefers-contrast`。
- 变体选择：`SchemeTonalSpot`(默认/M3 baseline) · `SchemeExpressive`(M3 Expressive) · `SchemeVibrant` · `SchemeFidelity`(保留 seed 原色) · `SchemeContent`(从壁纸内容取色) · `SchemeMonochrome`(纯灰，**最适合开发者工具**) · `SchemeNeutral` · `SchemeRainbow` · `SchemeFruitSalad` · `SchemeCMF` · `SchemeAndroid`。

### 1.6 `material-theme-builder`（设计侧工具，已停更）

| 项 | 值 |
|---|---|
| 仓库 | `material-foundation/material-theme-builder` |
| Star | 594 |
| 状态 | **archived**（最后 push 2025-05-21） |

网页版仍可访问（`material-foundation.github.io/material-theme-builder`），Figma 插件仍在维护。它的作用就是上一节那段代码的可视化：丢一个 seed 色 → 导出 JSON/CSS token。已于 2025 年归档，说明 Google 官方在收缩这块的投入。

---

## 2. Google 自家产品的 UI 实况（这部分最能回答"谷歌那种"）

### 2.1 `google/ax`：Agent Executor **没有 Web UI**

实抓 `google/ax@main/README.md`（10,761 B）：AX 是一个 **声明式、kubectl 形状的 CLI + CRD**（`Task` / `Workspace` / `Model` / `Gateway`，`apiVersion: ax.io/v1alpha1`），跑在 Kubernetes + Agent Substrate 上。

```bash
ax apply -f task.yaml
ax resume task test
ax describe task test
ax ssh test -- ls -al /workspace
```

README 自己说：

> Prefer a UI? See **AX Studio** … to set up AX on your computer and start tasks from a local app instead of using the CLI.

**所以：要找 Google 的 agent 工作台 UI，答案不是 `google/ax`，而是 `agentexecutor/studio`。**

### 2.2 AX Studio —— Google 风格 agent 工作台的真身（★ 最高价值参考）

| 项 | 值 |
|---|---|
| 仓库 | `agentexecutor/studio` |
| 形态 | 单个 Go 二进制（`ax-studio`），本地起 `127.0.0.1:8080`，浏览器打开 |
| 前端 | `ux/`：**纯手写 HTML + CSS + JS，无构建步骤**（没 React、没 Vue、没 Tailwind、没 MD3） |
| 许可证 | Apache-2.0 |
| 页面 | Home（运行/待处理/挂起计数卡 + 最近任务）· Tasks（可搜索过滤的表格：Suspend/Resume/日志/Shell/Delete + Workspaces/Gateways 分页）· 任务详情（**Activity / Logs / Terminal / YAML 四个 tab** + 右侧 inspector）· New task（4 步表单 + 旁边实时 YAML 预览 + 底部 sticky commit bar）· Settings · 命令面板 · xterm.js 多 tab 终端 |

它的设计系统叫 **"Sanctuary Tokens"**，`ux/styles.css` 里第一段就是完整 token 表。**下面是我实抓的原文值**（这就是 Google 眼里的"agent 工作台配色"）：

**Light（"Morning Spring"）**

| Token | 值 | 用途 |
|---|---|---|
| `--bg` | `#FFFFFF` | 页面底 |
| `--bg-subtle` | `#F6F9FB` | 侧边栏底 |
| `--surface` | `#EDF2F6` | 卡片/输入底 |
| `--surface-2` | `#DFE8F0` | 二级表面 |
| `--line` | `rgba(11,18,25,.085)` | 1px 分隔线 |
| `--line-strong` | `rgba(11,18,25,.155)` | 强分隔/描边 |
| `--ink` | `#0B1219` | 正文 |
| `--muted` | `#3E4F61` | 次要文字 |
| `--faint` | `#526375` | 三级文字 |
| `--primary` | `#223142` → `--primary-2` `#0B1219` | **主按钮是墨黑渐变，白字（对比 13:1+）** |
| `--accent` | `#0369A1` → `#0E7490` | "选中/完成"态用 spring water 蓝 |
| `--key` | `#0284C7` | 焦点环、链接（`--key-ink` `#0369A1`） |
| `--run` | `#0369A1` | 运行中 |
| `--wait` | `#92400E` | 等待人工 |
| `--block` | `#B4340F` | 阻塞 |
| `--done` | `#0F6E4A` | 完成 |
| `--fail` | `#B91C1C` | 失败 |
| `--code-bg` | `#F9FBFD` | 代码块 |
| `--term-bg` | `#090E14` | 终端（**深色底 + `--term-ink` `#E6EEF6`，即使浅色主题下终端也是黑的**） |
| `--ease` | `cubic-bezier(.2,.8,.2,1)` | 通用 |
| `--spring` | `cubic-bezier(.34,1.32,.5,1)` | 回弹（少见） |
| `--dur-1/2/3` | `130ms / 200ms / 320ms` | 三档时长 |
| `--r-xs…xl` | `6 / 8 / 10 / 12 / 16px`，`--r-full: 999px` | 圆角阶 |
| 字体 | `--font-sans: "Google Sans","Geist",-apple-system,…`；`--font-mono: "Geist Mono",ui-monospace,…` | UI 用 Google Sans，代码用 Geist Mono |
| `--sidebar-w` | `248px` | 侧边栏 |

**Dark（"Moonlit Cenote"，注释里明写"strictly zero purple"）**

| Token | 值 |
|---|---|
| `--bg` | `#0A0F15` |
| `--bg-subtle` | `#070B10` |
| `--surface` | `#111923` |
| `--surface-2` | `#192432` |
| `--ink` | `#EEF4F9` |
| `--muted` / `--faint` | `#A1B2C4` / `#879AB0` |
| `--primary` | `#FFFFFF`（**深色下主按钮反转为白底深字，15:1+**） |
| `--accent` | `#38BDF8` → `#22D3EE` |
| `--key` | `#5CCBF9` |
| `--run/wait/block/done/fail` | `#5CCBF9` / `#FBBF24` / `#FB923C` / `#34D399` / `#F87171` |
| `--code-bg` / `--term-bg` | `#080C12` / `#06090E` |
| `--float` | `0 28px 64px -12px rgba(0,0,0,.68), 0 4px 18px -4px rgba(0,0,0,.44)` |

**从这份 CSS 能读出的设计决策（这是"Google 味"的真正配方）**：

1. **主操作 = 墨黑/纯白，不是品牌色**。品牌的蓝只用于"选中态、焦点、链接"。这样界面永远不像企业后台那种"到处是蓝色按钮"。
2. **状态色是语义化的 5 档**（run/wait/block/done/fail），每档配一个 `-soft` 半透明底（10~13% alpha）。这是 agent 工作台的核心信息设计。
3. **半径阶：6/8/10/12/16**，没有 28px；卡片 12px、按钮 10px、输入 8px。**M3 的 XL(28) 完全没被采用**。
4. **时长 130/200/320ms**，比 M3 的 medium(250)/long(450) 都短 —— 和 `32-DESIGN-RULES.md` 的"≤200ms"结论一致。
5. **字体是 Google Sans + Geist Mono**，且注释说明 Geist 是 bundled fallback（说明 Google Sans 不方便分发，他们自己也要兜底）。
6. **阴影只有两档**：`--float`（只给 dialog/palette/popover/toast）和没有阴影（其余靠 1px `--line` 分隔）。**不是 M3 的 6 档 elevation**。
7. **焦点可见性硬规范**：`:focus-visible { box-shadow: 0 0 0 2px var(--bg), 0 0 0 4px var(--key) }` —— 双环，任何背景上都可见。
8. **深色主题的注释直接写 "strictly zero purple"** —— Google 内部做开发者工具时，主动排除了 M3 baseline 的紫。

> 一句话：**Google 的 agent 工作台 = Google 的排版纪律 + 语义 token + 克制色域，但没有一处是 MD3 组件。**

### 2.3 Gemini CLI 的 TUI（终端形态）

`google-gemini/gemini-cli`：109,495★，Apache-2.0，TypeScript，Ink（React for terminal）+ 自研主题系统。

**主题清单（`docs/cli/themes.md` 原文）**：
- Dark：`ANSI` `Atom One` `Ayu` `Default` `Dracula` `GitHub` `Holiday` `Shades Of Purple` `Solarized Dark` `Tokyo Night`
- Light：`ANSI Light` `Ayu Light` `Default Light` `GitHub Light` **`Google Code`** `Solarized Light` `Xcode`

**默认主题的实抓色值（`packages/cli/src/ui/themes/theme.ts`）**：

```ts
export const lightTheme: ColorsTheme = {
  Background: '#FFFFFF', InputBackground: '#E4E4E4', MessageBackground: '#FAFAFA',
  FocusBackground: '#D7FFD7',
  GradientColors: ['#4796E4', '#847ACE', '#C3677F'],   // 蓝→紫→玫瑰，Google 四色的终端版
  // + Foreground / Gray / DarkGray / Accent{Red,Green,Yellow,Blue,Purple,Cyan} / Diff{Added,Removed}
};
export const darkTheme: ColorsTheme = {
  Background: '#000000', InputBackground: '#5F5F5F', MessageBackground: '#5F5F5F',
  FocusBackground: '#005F00',
  GradientColors: ['#4796E4', '#847ACE', '#C3677F'],
};
```

**更值得抄的是它的 token 分层（`semantic-tokens.ts`），这是 Google 的"两段式"做法**：

```ts
interface SemanticColors {
  text:       { primary; secondary; link; accent; response }
  background: { primary; message; input; focus; diff: { added; removed } }
  border:     { default }
  ui:         { comment; symbol; active; dark; focus; gradient? }
  status:     { error; success; warning }
}
```

即：**底层是 20 来个 raw 颜色（Foreground/Gray/AccentXxx/DiffXxx），上层是 5 组语义角色。组件只准用语义角色。** 这正是 §1.1 里 M3 的 `ref palette → sys color → component token` 三段结构在终端里的等价物。**shift 应该直接照这个结构写自己的 token 文件。**

### 2.4 Google AI Studio / NotebookLM：闭源，且没有可信的开源复刻

| 搜索 | 结果 |
|---|---|
| `google ai studio clone` | `Vaishursm/Google-Ai-Studio-Clone`（1★，React+Tailwind，只做外观）、`GourangaDasSamrat/Gemini-Clone`（21★，HTML/CSS/JS 接免费 API key）—— 都是练手项目，**没有可抄的工程价值** |
| `gemini ui clone` | 前几名全是无关项目（MacOS 克隆、Safari 克隆），`melaku2402/Gemini-Clone`（8★，React+Vite+Gemini API）质量一般 |
| `notebooklm clone` | `vinay3254/notebooklm`（8~12★，"Pixel-perfect full-stack clone of Google NotebookLM (**Material Design 3 warm-sage UI**)"）—— **唯一明确声称按 M3 复刻 NotebookLM 的项目**，可看它的配色；`smol-ai/pod`（44★，"make your own NotebookLM clone"）、`ChatGPT3a01/open-notebookllm`（29★，多 provider） |
| `material 3 ai chat` | **搜索结果被刷星仓库污染**（前 5 名 4 个是政治/无关仓库），说明这个关键词下**没有真实存在的"Material 3 AI chat"组件或产品** |

**结论**：Google 三个 AI 产品（AI Studio / Gemini / NotebookLM）的 Web UI 全部闭源，没有可复用的开源实现。想"像 Google 的 AI 产品"，只能靠 §2.2 AX Studio（真·Google 出品）+ §3 的 token 规范自己搭。

---

## 3. Material Design 3 的核心特征（可直接用的 token 值）

以下所有数值均实抓自 `material-components/material-web@main/tokens/` 的生成文件（`Design system version: v0.192`，`Audience: 3P`，`Platform: Web`，`Scheme: Dynamic`）。

### 3.1 颜色系统

**结构（三段式，这是 M3 最核心的工程思想）**：

```
ref palette（原始色阶，13 个 tone × N 个 palette）
   ↓ 语义映射（一次性、由算法完成）
sys color（40+ 个角色：primary / on-primary / surface-container-high / outline-variant …）
   ↓ 组件引用
component token（filled-button.container.color → var(--md-sys-color-primary)）
```

**5 组 palette + error**：`primary`（品牌）、`secondary`（次要，低 chroma）、`tertiary`（强调对比）、`neutral`（表面）、`neutral-variant`（表面变体/描边）、`error`。
**tone = 感知亮度 0(黑)→100(白)**，light 主题用 tone 40 做主色、dark 用 tone 80，**这是"M3 为什么天生对比度合格"的原因**。

**baseline 参考色阶（实抓 hex）**：

| tone | primary | secondary | tertiary | neutral | neutral-variant | error |
|---|---|---|---|---|---|---|
| 0 | `#000000` | `#000000` | `#000000` | `#000000` | `#000000` | `#000000` |
| 4 | — | — | — | `#0F0D13` | — | — |
| 6 | — | — | — | `#141218` | — | — |
| 10 | `#21005D` | `#1D192B` | `#31111D` | `#1D1B20` | `#1D1A22` | `#410E0B` |
| 12 | — | — | — | `#211F26` | — | — |
| 17 | — | — | — | `#2B2930` | — | — |
| 20 | `#381E72` | `#332D41` | `#492532` | `#322F35` | `#322F37` | `#601410` |
| 22 | — | — | — | `#36343B` | — | — |
| 24 | — | — | — | `#3B383E` | — | — |
| 30 | `#4F378B` | `#4A4458` | `#633B48` | `#48464C` | `#49454F` | `#8C1D18` |
| 40 | `#6750A4` | `#625B71` | `#7D5260` | `#605D64` | `#605D66` | `#B3261E` |
| 50 | `#7F67BE` | `#7A7289` | `#986977` | `#79767D` | `#79747E` | `#DC362E` |
| 60 | `#9A82DB` | `#958DA5` | `#B58392` | `#938F96` | `#938F99` | `#E46962` |
| 70 | `#B69DF8` | `#B0A7C0` | `#D29DAC` | `#AEA9B1` | `#AEA9B4` | `#EC928E` |
| 80 | `#D0BCFF` | `#CCC2DC` | `#EFB8C8` | `#CAC5CD` | `#CAC4D0` | `#F2B8B5` |
| 87 | — | — | — | `#DED8E1` | — | — |
| 90 | `#EADDFF` | `#E8DEF8` | `#FFD8E4` | `#E6E0E9` | `#E7E0EC` | `#F9DEDC` |
| 92 | — | — | — | `#ECE6F0` | — | — |
| 94 | — | — | — | `#F3EDF7` | — | — |
| 95 | `#F6EDFF` | `#F6EDFF` | `#FFECF1` | `#F5EFF7` | `#F5EEFA` | `#FCEEEE` |
| 96 | — | — | — | `#F7F2FA` | — | — |
| 98 | — | — | — | `#FEF7FF` | — | — |
| 99 | `#FFFBFE` | `#FFFBFE` | `#FFFBFA` | `#FFFBFF` | `#FFFBFE` | `#FFFBF9` |
| 100 | `#FFFFFF` | `#FFFFFF` | `#FFFFFF` | `#FFFFFF` | `#FFFFFF` | `#FFFFFF` |

> 上表 99 档的细微差异（`#FFFBFE` / `#FFFBFA` / `#FFFBFF` / `#FFFBF9`）是 Google 生成器按色相微调的结果，肉眼不可辨；工程上可以统一成 `#FFFBFE`。

**sys color 完整映射（light / dark 两列，可直接抄成 CSS）**：

| sys token | light | dark |
|---|---|---|
| `primary` | `#6750A4` (P40) | `#D0BCFF` (P80) |
| `on-primary` | `#FFFFFF` (P100) | `#381E72` (P20) |
| `primary-container` | `#EADDFF` (P90) | `#4F378B` (P30) |
| `on-primary-container` | `#21005D` (P10) | `#EADDFF` (P90) |
| `primary-fixed` | `#EADDFF` (P90) | `#EADDFF` (P90) |
| `primary-fixed-dim` | `#D0BCFF` (P80) | `#D0BCFF` (P80) |
| `on-primary-fixed` | `#21005D` (P10) | `#21005D` (P10) |
| `on-primary-fixed-variant` | `#4F378B` (P30) | `#4F378B` (P30) |
| `secondary` | `#625B71` (S40) | `#CCC2DC` (S80) |
| `on-secondary` | `#FFFFFF` | `#332D41` (S20) |
| `secondary-container` | `#E8DEF8` (S90) | `#4A4458` (S30) |
| `on-secondary-container` | `#1D192B` (S10) | `#E8DEF8` (S90) |
| `tertiary` | `#7D5260` (T40) | `#EFB8C8` (T80) |
| `on-tertiary` | `#FFFFFF` | `#492532` (T20) |
| `tertiary-container` | `#FFD8E4` (T90) | `#633B48` (T30) |
| `on-tertiary-container` | `#31111D` (T10) | `#FFD8E4` (T90) |
| `error` | `#B3261E` (E40) | `#F2B8B5` (E80) |
| `on-error` | `#FFFFFF` (E100) | `#601410` (E20) |
| `error-container` | `#F9DEDC` (E90) | `#8C1D18` (E30) |
| `on-error-container` | `#410E0B` (E10) | `#F9DEDC` (E90) |
| `surface` | `#FEF7FF` (N98) | `#141218` (N6) |
| `on-surface` | `#1D1B20` (N10) | `#E6E0E9` (N90) |
| `surface-dim` | `#DED8E1` (N87) | `#141218` (N6) |
| `surface-bright` | `#FEF7FF` (N98) | `#3B383E` (N24) |
| `surface-container-lowest` | `#FFFFFF` (N100) | `#0F0D13` (N4) |
| `surface-container-low` | `#F7F2FA` (N96) | `#1D1B20` (N10) |
| `surface-container` | `#F3EDF7` (N94) | `#211F26` (N12) |
| `surface-container-high` | `#ECE6F0` (N92) | `#2B2930` (N17) |
| `surface-container-highest` | `#E6E0E9` (N90) | `#36343B` (N22) |
| `surface-variant` | `#E7E0EC` (NV90) | `#49454F` (NV30) |
| `on-surface-variant` | `#49454F` (NV30) | `#CAC4D0` (NV80) |
| `surface-tint` | `#6750A4` (P40) | `#D0BCFF` (P80) |
| `outline` | `#79747E` (NV50) | `#938F99` (NV60) |
| `outline-variant` | `#CAC4D0` (NV80) | `#49454F` (NV30) |
| `inverse-surface` | `#322F35` (N20) | `#E6E0E9` (N90) |
| `inverse-on-surface` | `#F5EFF7` (N95) | `#322F35` (N20) |
| `inverse-primary` | `#D0BCFF` (P80) | `#6750A4` (P40) |
| `scrim` / `shadow` | `#000000` | `#000000` |
| `background` / `on-background` | `#FEF7FF` / `#1D1B20` | `#141218` / `#E6E0E9` |

**动态色（dynamic color）机制**：seed 色 → `CorePalette`（5 组 tonal palette）→ `DynamicScheme`（按变体 + 明暗 + 对比度生成 40+ 角色）→ `MaterialDynamicColors`（取 ARGB）。Wallpaper-based 动态取色（Android 13+）就是"从壁纸图 quantize 出 seed，再走同一条链"。

### 3.2 形状系统（shape scale）

| token | 值 | 典型用途 |
|---|---|---|
| `corner-none` | `0` | 全宽分割线、沉浸区 |
| `corner-extra-small` | **`4px`** | 菜单项、chip 内嵌、小标签 |
| `corner-small` | **`8px`** | 输入框、列表项、卡片内小容器 |
| `corner-medium` | **`12px`** | 卡片、dialog 内区块 |
| `corner-large` | **`16px`** | FAB、主卡片、sheet |
| `corner-extra-large` | **`28px`** | **大容器/dialog/bottom sheet —— 这是 M3 最"安卓"的一档** |
| `corner-full` | **`9999px`** | 全圆 pill、头像、开关 |

另有单向变体（实抓值）：`corner-extra-small-top 4px 4px 0 0`、`corner-large-top 16px 16px 0 0`、`corner-extra-large-top 28px 28px 0 0`、`corner-large-start 16px 0 0 16px`、`corner-large-end 0 16px 16px 0`。
> 注意：这些多角 token **不是真 CSS 变量**（源码注释明确说没有 `--md-sys-shape-corner-extra-large-top` 这个自定义属性），只是 SCSS 层的简写。

### 3.3 动效规范（easing + duration tokens）

**16 档 duration（实抓）**：

| token | 值 | token | 值 |
|---|---|---|---|
| `short1` | **50ms** | `long1` | **450ms** |
| `short2` | **100ms** | `long2` | **500ms** |
| `short3` | **150ms** | `long3` | **550ms** |
| `short4` | **200ms** | `long4` | **600ms** |
| `medium1` | **250ms** | `extra-long1` | **700ms** |
| `medium2` | **300ms** | `extra-long2` | **800ms** |
| `medium3` | **350ms** | `extra-long3` | **900ms** |
| `medium4` | **400ms** | `extra-long4` | **1000ms** |

**11 条 easing（实抓，注意与官方文档的差异）**：

| token | cubic-bezier |
|---|---|
| `easing-linear` | `(0, 0, 1, 1)` |
| `easing-standard` | `(0.2, 0, 0, 1)` |
| `easing-standard-accelerate` | `(0.3, 0, 1, 1)` |
| `easing-standard-decelerate` | `(0, 0, 0, 1)` |
| `easing-emphasized` | `(0.2, 0, 0, 1)` ← **与 standard 相同** |
| `easing-emphasized-accelerate` | `(0.3, 0, 0.8, 0.15)` |
| `easing-emphasized-decelerate` | `(0.05, 0.7, 0.1, 1)` |
| `easing-legacy` | `(0.4, 0, 0.2, 1)`（= M2 的 standard） |
| `easing-legacy-accelerate` | `(0.4, 0, 1, 1)` |
| `easing-legacy-decelerate` | `(0, 0, 0.2, 1)` |
| `easing-linear` | `(0, 0, 1, 1)` |

> ⚠️ **重要发现**：Web token 文件里 `easing-emphasized` 与 `easing-standard` 是同一个曲线 `(0.2,0,0,1)`。M3 设计文档里那个"两段式 emphasized"（加速段 + 减速段）没有落到 Web token 上。m3.material.io 讲的 emphasized 是 `cubic-bezier(0.05, 0.7, 0.1, 1)` 类的长尾曲线 —— **这就是 `emphasized-decelerate`**。
> 实用结论：**要 M3 的"优雅感"就用 `emphasized-decelerate (0.05,0.7,0.1,1)` 进入 + `emphasized-accelerate (0.3,0,0.8,0.15)` 退出**，别用 `easing-emphasized`（它等于标准曲线，没有 emphasized 味）。
> 参考：`motion_path` 类型在 Web token 里**不支持**（生成文件写 `null`），路径动画得自己写。

### 3.4 排版（type scale，15 档）

`font: brand/plain = Roboto`；`weight: regular 400 / medium 500 / bold 700`。Web 里 `1rem = 16px`。

| style | size (rem/px) | line-height (rem/px) | tracking (rem/px) | weight | 字体 |
|---|---|---|---|---|---|
| `display-large` | 3.5625 / **57** | 4 / **64** | -0.015625 / **-0.25** | 400 | brand |
| `display-medium` | 2.8125 / **45** | 3.25 / **52** | 0 / 0 | 400 | brand |
| `display-small` | 2.25 / **36** | 2.75 / **44** | 0 / 0 | 400 | brand |
| `headline-large` | 2 / **32** | 2.5 / **40** | 0 / 0 | 400 | brand |
| `headline-medium` | 1.75 / **28** | 2.25 / **36** | 0 / 0 | 400 | brand |
| `headline-small` | 1.5 / **24** | 2 / **32** | 0 / 0 | 400 | brand |
| `title-large` | 1.375 / **22** | 1.75 / **28** | 0 / 0 | 400 | brand |
| `title-medium` | 1 / **16** | 1.5 / **24** | 0.009375 / **0.15** | 500 | plain |
| `title-small` | 0.875 / **14** | 1.25 / **20** | 0.00625 / **0.1** | 500 | plain |
| `body-large` | 1 / **16** | 1.5 / **24** | 0.03125 / **0.5** | 400 | plain |
| `body-medium` | 0.875 / **14** | 1.25 / **20** | 0.015625 / **0.25** | 400 | plain |
| `body-small` | 0.75 / **12** | 1 / **16** | 0.025 / **0.4** | 400 | plain |
| `label-large` | 0.875 / **14** | 1.25 / **20** | 0.00625 / **0.1** | 500（prominent 700） | plain |
| `label-medium` | 0.75 / **12** | 1 / **16** | 0.03125 / **0.5** | 500 | plain |
| `label-small` | 0.6875 / **11** | 1 / **16** | 0.03125 / **0.5** | 500 | plain |

配套 CSS class（`@material/web` 自带）：`md-typescale-display-medium`、`md-typescale-body-medium`…通过 `adoptedStyleSheets.push(typescaleStyles.styleSheet)` 注入。

> 对 shift 的启示：**M3 的 label 档只有 11/12/14px 三档，且大量用 500 权重 + 正 tracking**。这正是 Google 界面"小而清晰"的来源；正文 14px/20 行高、表格用 `body-medium`，是开发者工具的安全起点。

### 3.5 状态层（state layer）与高度

**state layer 是 M3 交互反馈的唯一手法**（不是改背景色、不是改透明度）。实抓值：

| 状态 | 覆盖层不透明度 |
|---|---|
| hover | **0.08** |
| focus | **0.12** |
| pressed | **0.12** |
| dragged | **0.16** |

实现方式：在组件上叠一个 `background: currentColor; opacity: var(--state)` 的伪元素，**颜色跟随 `on-surface`/`on-primary`**，所以深浅色主题自动正确。这是 M3 最值得直接抄的一条工程规范。

**elevation（6 档，level → dp）**：

| level | 0 | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|
| dp | 0 | 1 | 3 | 6 | 8 | 12 |

> 源码注释原文：`Elevation levels on web should use the level number, not the dp value.` 也就是说 **M3 在 Web 上倾向用 level 编号做语义（再映射成 box-shadow），而不是直接用 dp**。另有 `_md-sys-elevation.scss` 直接把 level0..5 映射成 0/1/2/3/4/5（未完成迁移）。

---

## 4. 用 Material 3 做的开源 AI 工具（现状：几乎没有）

| 候选 | 结果 |
|---|---|
| `material 3 ai chat` | GitHub 搜索结果被刷星仓库污染，**无真实项目** |
| `material design llm interface` | 无高星结果 |
| `material you chat app` | 只有通用 demo，无 AI 场景 |
| `vinay3254/notebooklm` | 8~12★，唯一明确"MD3 warm-sage UI 复刻 NotebookLM"，可看配色，工程价值有限 |
| AX Studio（`agentexecutor/studio`） | **Google 自家 agent UI，但不是 M3**（见 §2.2） |

**判断**：**"Material 3 + AI 聊天/agent"这个组合在开源世界基本是空白**。原因不难理解——M3 的组件清单里连"表格/树/分栏"都没有，做不出工作台；做纯聊天又会被 ChatGPT 范式碾压。**这既是风险（没有可抄的成品），也是机会（做出来就是唯一）。**

---

## 5. Vue 3 的 Material 3 实现

### 5.1 Vuetify 4 —— 有官方 md3 blueprint（源码级验证）

| 项 | 值 |
|---|---|
| 仓库 | `vuetifyjs/vuetify` |
| Star / Fork | **41,045** / 7,105（open issues 320） |
| 最近 push | 2026-12-01 |
| 许可证 | MIT |
| npm | `vuetify@4.3.5`（2026-11-26） |

**M3 支持方式：`blueprint` 机制**（`packages/docs/src/pages/en/features/blueprints.md`）：

```js
import { createVuetify } from 'vuetify'
import { md1 } from 'vuetify/blueprints'   // 或 md2 / md3
export default createVuetify({ blueprint: md3 })
```

文档里的可用列表明确写着三档全部 ✅ Available：`Material Design 1 (2014)`、`Material Design 2 (2017)`、**`Material Design 3 (2022)` ✅**。文档同时警告：

> Blueprints require the use of utility classes to properly function.（blueprint 依赖 utility class 才完整生效）

**`packages/vuetify/src/blueprints/md3.ts` 实抓内容（关键 defaults）**：

```ts
export const md3: Blueprint = {
  defaults: {
    VAppBar:            { flat: true },
    VBtn:               { color: 'primary', rounded: 'xl' },     // 按钮走 xl 圆角
    VBtnGroup:          { rounded: 'xl', VBtn: { rounded: null } },
    VCard:              { rounded: 'lg' },
    VCheckbox:          { color: 'secondary', inset: true, indentDetails: true },
    VChip:              { rounded: 'sm' },
    VBottomSheet:       { contentClass: 'rounded-t-xl overflow-hidden' },
    VTextField:         { variant: 'outlined' },                 // 输入类默认 outlined
    VSelect/VAutocomplete/VCombobox/VTextarea/VFileInput/VNumberInput/VDateInput: { variant: 'outlined' },
    VProgressLinear:    { rounded: true, roundedBar: true, stopIndicator: true, variant: 'split' },
    VProgressCircular:  { rounded: true, variant: 'split' },
    VSlider:            { color: 'primary', indentDetails: true },
    VTabs:              { color: 'primary', sliderVariant: 'primary' },
    VTab:               { rounded: 0 },
    VList:              { prependGap: 16 },
    VDatePicker:        { controlHeight: 48, color: 'primary', divided: true, elevation: 1, rounded: 'xl' },
  },
  icons: { defaultSet: 'mdi', sets: { mdi } },
  theme: {
    themes: { light: { colors: {
      primary: '#6750a4', secondary: '#b4b0bb', tertiary: '#7d5260',
      error: '#b3261e', surface: '#fffbfe',
    }}},
  },
}
```

> 注意它给的 `secondary: '#b4b0bb'` 不是 M3 baseline 的 `#625b71`，是作者手调的灰紫。也就是说 **Vuertify 的 md3 blueprint 是"形状/变体对齐 M3"，颜色只放了 5 个 baseline 近似值**，没有 surface-container 五档、没有 state layer、没有 fixed 角色。

**评价**：如果你**从零开始**做 Vue + Google 味，Vuetify 4 + `md3` 是最省事的一条路（41k★、组件全、grid 全、a11y 基本到位）。
但对 shift：**Vuetify 是全量组件框架（自带 12 栅格 + Sass 变量系统 + 自己的 theme 引擎）**，和 `31-UI-REFERENCES.md` 定的 `shadcn-vue + Tailwind` 是两套世界观，混用等于两个设计系统打架。**不建议换。**

### 5.2 Varlet —— Vue3 + MD2/MD3 双规范（中文生态）

| 项 | 值 |
|---|---|
| 仓库 | `varletjs/varlet` |
| Star | 5,343 |
| 最近 push | 2026-12-01 |
| npm | `@varlet/ui@3.20.12`（2026-11-22） |
| 许可证 | MIT |

README 原文：`A Vue3 component library based on Material Design 2 and 3, supporting mobile and desktop.`
特性：70+ 组件、⚠️ **移动优先**（桌面要加 `@varlet/touch-emulator`）、支持暗色、SSR/Nuxt、单元测试覆盖 >90%、有官方 `varlet-theme-builder`（专门生成 M3 主题变量）、有 UnoCSS/Tailwind preset、有 VSCode 插件。

**评价**：移动端 H5 首选；**桌面工作台不建议**（touch-emulator 那层抽象会跟鼠标/键盘交互打架，命令面板、右键菜单、拖拽分栏这类桌面习惯它不覆盖）。

### 5.3 mdui 在 Vue 3 里用（推荐试的一条）

```bash
npm i mdui
```
```ts
// main.ts
import 'mdui/mdui.css';
import 'mdui';                    // 注册全部 custom elements
// 或按需：import 'mdui/components/button.js';
```
```vue
<template>
  <mdui-top-app-bar>
    <mdui-top-app-bar-title>shift</mdui-top-app-bar-title>
  </mdui-top-app-bar>
  <mdui-layout>
    <mdui-navigation-rail>
      <mdui-navigation-rail-item icon="dashboard">任务</mdui-navigation-rail-item>
    </mdui-navigation-rail>
    <mdui-layout-main>
      <mdui-card variant="filled">…</mdui-card>
      <mdui-button variant="filled">运行</mdui-button>
      <mdui-snackbar>已保存</mdui-snackbar>
    </mdui-layout-main>
  </mdui-layout>
</template>
```
动态色（Material You）：
```ts
import { setColorScheme, getColorFromImage } from 'mdui/functions';
// setColorScheme('#0B57D0');                       // 从 seed 生成整套明暗方案
// const colors = await getColorFromImage(imgEl);   // 从图片取色再 setColorScheme
```

**评价**：**覆盖面最全、token 最完整、最"M3 原生"**。代价是必须接受它的视觉（大圆角 + tonal 表面 + 紫色默认），以及 Web Components 在 Vue 里的 v-model/SSR 摩擦。

---

## 6. 关键判断：Google 风格适合做 agent 工作台吗？

### 6.1 M3 的强项（这些应该直接拿走）

| 强项 | 为什么对 agent 工作台重要 | 怎么拿 |
|---|---|---|
| **三层 token 结构**（ref → sys → comp） | 5 个 agent 状态 × 2 主题 × 3 对比度等级 = 30 套颜色，只有 token 化才管得住 | 照抄结构，公式见 §2.3 Gemini CLI 的 `SemanticColors` |
| **state layer 8/12/12/16%** | hover/press 反馈统一、深浅色自动正确、无障碍不靠"变深一点" | 一行伪元素规则，见 §6.4 |
| **tone 40/80 映射** | 天生满足 WCAG AA（light 主色 tone40 on tone98，dark tone80 on tone6） | 直接用 §3.1 的表 |
| **15 档 type scale + 500 权重 + 正 tracking** | 小字号清晰，是"Google 感"最大来源 | 直接用 §3.4 的表 |
| **focus-visible 双环** | 键盘用户的命门（命令面板、快捷键驱动的工作台必须） | AX Studio 的 `--ring` 写法 |
| **`prefers-contrast` 的 `contrastLevel` 开关** | 企业客户合规要求 | `material-color-utilities` 的 `DynamicScheme(seed, dark, contrastLevel)` |
| **dynamic color 一条链**（图 → seed → 整套方案） | "跟着用户的壁纸变"是 Google 的签名能力，做 demo 极有效 | mdui `getColorFromImage` 或 `@material/color-utilities` |

### 6.2 M3 的弱项（这些必须改）

| 弱项 | 具体证据 | 对 agent 工作台的后果 |
|---|---|---|
| **视觉身份 = Android App** | baseline `primary #6750A4` + `corner-extra-large 28px` + 5 档 tonal 表面 | 用户说"谷歌那种"很可能想要"Google 的克制"，结果交付一个"安卓 App"，一眼不是开发者工具 |
| **缺密集信息原语** | §1.1 的组件清单里没有 table / tree / split pane / command palette / 虚拟列表 / 代码块 | 工作台 70% 的界面是这些，M3 一个都没给，最后还是自己写，那引入 M3 只剩壳子 |
| **tonal 表面层次太弱** | light: `#FEF7FF → #F7F2FA → #F3EDF7 → #ECE6F0 → #E6E0E9`，最亮到最暗只差 **24 级明度**；dark: `#141218 → #211F26 → #2B2930 → #36343B` 同样窄 | 三栏工作台需要"侧栏 / 主区 / 面板"明显分层，M3 的 surface-container 五档撑不起来（AX Studio 用的是 `#FFFFFF / #F6F9FB / #EDF2F6 / #DFE8F0`，跨度是 M3 的两倍多） |
| **动效时长偏慢** | `medium1 250 / long1 450 / extra-long1 700~1000ms` | 直接违反 `32-DESIGN-RULES.md`「UI 动画 ≤300ms、高频交互不动画」 |
| **生态风险** | `@material/web` = maintenance mode；`material-components-web` = archived；`material-theme-builder` = archived | 押注这套 = 押注一个 Google 已经收缩投入的栈 |
| **紫色起手** | `primary #6750A4` | 撞 `32-DESIGN-RULES.md` 反 AI 味第 1 条（紫/靛/蓝紫渐变起手） |

### 6.3 有人用 M3 做开发者工具吗？——**Google 自己都没用**

这是本文最硬的证据链：

1. **AX Studio**（Google 官方的 agent 工作台，`agentexecutor/studio`）：自研 "Sanctuary Tokens"，**CSS 里一次都没出现 `--md-sys-*`**，主色是墨黑 `#223142`，强调色是 sky `#0369A1`，圆角最大 16px，深色主题注释写 **"strictly zero purple"**。
2. **Gemini CLI**：终端 UI，用一套 `Foreground/Gray/Accent*/Diff*` + 5 组语义角色，也不是 M3（终端也用不了 tonal 表面）。
3. **Material Web 自己的首页示例**：`<md-filled-button>` + Roboto + `md-typescale-*` —— 这是"组件演示页"，不是任何真实产品。
4. **GitHub 上找不到任何 M3 的开发者工具/AI 工作台**（§4）。

**结论**：
> **Google 的 agent 产品用的是"Google 的设计纪律"，不是"Material Design 3 的皮肤"。**
> "谷歌那种 UI 方式" = 语义 token 分层 + state layer + 强 a11y + Google Sans/克制的字号字重 + 极窄色域 + 快动效。
> 把 M3 皮肤整套贴上，得到的恰恰是 Google 自己都不在开发者工具里用的东西。

### 6.4 给 shift 的落地方案：**移植 token，不移植组件**

目标：在现有 `Vue 3 + Tailwind + shadcn-vue` 上，拿到"Google 味"，且不和 `32-DESIGN-RULES.md` 冲突。

**决策表**：

| M3 的东西 | 用不用 | shift 里的做法 |
|---|---|---|
| 三层 token 结构 | ✅ **用** | `--color-ref-*` → `--color-*`（语义）→ 组件 class |
| tone 40/80 映射规律 | ✅ **用** | 主色取 tone 40（浅）/ 80（深），表面取 tone 96~100 |
| state layer 8/12/12/16% | ✅ **用** | §6.5 的伪元素规则 |
| 15 档 type scale | ✅ **改一半** | 只保留 `title-medium(16/24/500)` `body-large(16/24)` `body-medium(14/20)` `label-large(14/20/500)` `label-small(11/16/500)` + `headline-small(24/32)`；**一页 ≤5 档**（32 号规则） |
| `emphasized-decelerate/accelerate` 曲线 | ✅ **用** | 但时长换成 120/180/240ms，不用 M3 的 250~1000 |
| `corner-extra-large 28px` | ❌ **不用** | 最大 16px（同 AX Studio）；主容器 12px |
| baseline 紫 `#6750A4` | ❌ **换 seed** | 用 Google Blue `#0B57D0`（AI Studio 系）或 sky `#0369A1`（AX Studio 系） |
| 5 档 `surface-container` | ⚠️ **加宽** | 浅色：`#FFFFFF / #F8FAFD / #EFF3F8 / #E4EAF2`；深色：`#0B1017 / #121A24 / #1A2430 / #222E3B` |
| elevation 6 档 | ❌ **砍到 2 档** | `--shadow-float`（只给 dialog/popover/toast）+ 其余用 1px 描边 |
| M3 组件库（@material/web / mdui / Vuetify） | ❌ **不引入** | 继续 shadcn-vue；只把 token 与状态层规范搬过来 |

**可直接粘的 token 文件（`src/styles/google.css`）**：

```css
/* shift · Google-flavored tokens
   ref palette 用 tone 命名，sys 层只用语义名；组件只准用语义名。 */
:root {
  color-scheme: light;

  /* ── ref: primary（seed #0B57D0，tone 阶梯） ── */
  --ref-p10: #001945; --ref-p20: #002e6b; --ref-p30: #004494;
  --ref-p40: #0b57d0; --ref-p80: #b1c5ff; --ref-p90: #dae2ff;
  --ref-p95: #eef0ff; --ref-p99: #fdfbff; --ref-p100: #ffffff;

  /* ── ref: neutral（表面阶梯，比 M3 更宽，供三栏工作台分层） ── */
  --ref-n0: #000000;  --ref-n6: #0e1116;  --ref-n10: #191c20;
  --ref-n20: #2e3135; --ref-n30: #44474e; --ref-n40: #5e6168;
  --ref-n50: #787b82; --ref-n60: #92959c; --ref-n70: #adb0b7;
  --ref-n80: #c9ccd3; --ref-n90: #e2e3e8; --ref-n94: #eff3f8;
  --ref-n96: #f8fafd; --ref-n98: #fdfbff; --ref-n100: #ffffff;

  /* ── ref: 状态（语义化 5 档 + soft 底，抄 AX Studio 的做法） ── */
  --ref-run: #0369a1;  --ref-run-soft: rgba(2,132,199,.10);
  --ref-wait: #92400e; --ref-wait-soft: rgba(217,119,6,.11);
  --ref-block: #b4340f;--ref-block-soft: rgba(234,88,12,.10);
  --ref-done: #0f6e4a; --ref-done-soft: rgba(16,158,102,.10);
  --ref-fail: #b91c1c; --ref-fail-soft: rgba(220,38,38,.09);
}

/* ── sys: 浅色 ── */
:root {
  --color-primary:            var(--ref-p40);
  --color-on-primary:         #ffffff;
  --color-primary-container:  var(--ref-p90);
  --color-on-primary-container: var(--ref-p10);

  --color-surface:            #ffffff;      /* 主区底（最亮） */
  --color-surface-container-low:  var(--ref-n96);   /* 面板 */
  --color-surface-container:      var(--ref-n94);   /* 侧栏/卡片的凹面 */
  --color-surface-container-high: var(--ref-n90);   /* 悬浮/选中行 */

  --color-on-surface:         var(--ref-n10);
  --color-on-surface-variant: var(--ref-n30);
  --color-outline:            var(--ref-n50);
  --color-outline-variant:    var(--ref-n80);

  --color-run: var(--ref-run);   --color-run-soft: var(--ref-run-soft);
  --color-wait: var(--ref-wait); --color-wait-soft: var(--ref-wait-soft);
  --color-block: var(--ref-block); --color-block-soft: var(--ref-block-soft);
  --color-done: var(--ref-done); --color-done-soft: var(--ref-done-soft);
  --color-fail: var(--ref-fail); --color-fail-soft: var(--ref-fail-soft);

  /* ── shape：最大 16，不用 M3 的 28 ── */
  --radius-xs: 4px; --radius-sm: 8px; --radius-md: 10px;
  --radius-lg: 12px; --radius-xl: 16px; --radius-full: 999px;

  /* ── motion：曲线用 M3，时长用 shift ── */
  --ease-standard:      cubic-bezier(.2, 0, 0, 1);
  --ease-emphasized-in: cubic-bezier(.05, .7, .1, 1);   /* M3 emphasized-decelerate */
  --ease-emphasized-out:cubic-bezier(.3, 0, .8, .15);   /* M3 emphasized-accelerate */
  --dur-1: 120ms;  --dur-2: 180ms;  --dur-3: 240ms;

  /* ── state layer（M3 原值） ── */
  --state-hover: .08; --state-focus: .12; --state-pressed: .12; --state-dragged: .16;

  /* ── 焦点双环（AX Studio 写法） ── */
  --ring: 0 0 0 2px var(--color-surface), 0 0 0 4px var(--color-primary);
  --shadow-float: 0 24px 56px -12px rgba(11,18,25,.20), 0 4px 16px -4px rgba(11,18,25,.08);

  /* ── 字体：Google Sans 不便分发 → 首选 Roboto Flex / Inter，代码 Geist Mono ── */
  --font-sans: "Roboto Flex", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  --font-mono: "Geist Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace;

  /* ── type scale（只留 6 档） ── */
  --ts-headline-sm: 600 24px/32px var(--font-sans);
  --ts-title-md:    500 16px/24px var(--font-sans);
  --ts-body-lg:     400 16px/24px var(--font-sans);
  --ts-body-md:     400 14px/20px var(--font-sans);
  --ts-label-lg:    500 14px/20px var(--font-sans);
  --ts-label-sm:    500 11px/16px var(--font-sans);
}

/* ── sys: 深色 ── */
.dark {
  color-scheme: dark;
  --color-primary: #b1c5ff;               /* tone 80 */
  --color-on-primary: #002e6b;            /* tone 20 */
  --color-primary-container: #004494;     /* tone 30 */
  --color-on-primary-container: #dae2ff;  /* tone 90 */

  --color-surface: #0e1116;               /* n6 */
  --color-surface-container-low: #191c20; /* n10 */
  --color-surface-container: #22262c;
  --color-surface-container-high: #2e3135;/* n20 */

  --color-on-surface: #e2e3e8;            /* n90 */
  --color-on-surface-variant: #c9ccd3;    /* n80 */
  --color-outline: #92959c;               /* n60 */
  --color-outline-variant: #44474e;       /* n30 */

  --color-run: #5ccbf9; --color-run-soft: rgba(56,189,248,.13);
  --color-wait: #fbbf24; --color-wait-soft: rgba(251,191,36,.13);
  --color-block: #fb923c; --color-block-soft: rgba(251,146,60,.13);
  --color-done: #34d399; --color-done-soft: rgba(52,211,153,.12);
  --color-fail: #f87171; --color-fail-soft: rgba(248,113,113,.13);

  --ring: 0 0 0 2px var(--color-surface), 0 0 0 4px var(--color-primary);
  --shadow-float: 0 28px 64px -12px rgba(0,0,0,.68), 0 4px 18px -4px rgba(0,0,0,.44);
}
```

**state layer 的唯一实现（组件层只需要这一条规范）**：

```css
.interactive { position: relative; isolation: isolate; }
.interactive::after {
  content: ""; position: absolute; inset: 0; border-radius: inherit;
  background: currentColor; opacity: 0; pointer-events: none;
  transition: opacity var(--dur-2) var(--ease-standard);
}
@media (hover: hover) { .interactive:hover::after  { opacity: var(--state-hover); } }
.interactive:focus-visible::after                  { opacity: var(--state-focus); }
.interactive:active::after                         { opacity: var(--state-pressed); }
@media (prefers-reduced-motion: reduce) {
  .interactive::after { transition-duration: 1ms; }
}
```

**Tailwind 映射（`tailwind.config.ts` 片段）**：

```ts
theme: {
  extend: {
    colors: {
      primary: 'var(--color-primary)',
      'on-primary': 'var(--color-on-primary)',
      surface: 'var(--color-surface)',
      'surface-low': 'var(--color-surface-container-low)',
      'surface-container': 'var(--color-surface-container)',
      'surface-high': 'var(--color-surface-container-high)',
      'on-surface': 'var(--color-on-surface)',
      'on-surface-variant': 'var(--color-on-surface-variant)',
      outline: 'var(--color-outline)',
      'outline-variant': 'var(--color-outline-variant)',
      run: 'var(--color-run)', wait: 'var(--color-wait)', block: 'var(--color-block)',
      done: 'var(--color-done)', fail: 'var(--color-fail)',
    },
    borderRadius: { xs:'4px', sm:'8px', md:'10px', lg:'12px', xl:'16px' },
    transitionTimingFunction: {
      standard: 'cubic-bezier(.2,0,0,1)',
      'emph-in': 'cubic-bezier(.05,.7,.1,1)',
      'emph-out': 'cubic-bezier(.3,0,.8,.15)',
    },
    transitionDuration: { 1:'120ms', 2:'180ms', 3:'240ms' },
  }
}
```

**验收清单（照这个自查就是"Google 味"）**：

- [ ] 主按钮只有 1 个，且是深色/实色，不是品牌色（AX Studio + 32 号规则）
- [ ] 品牌色只出现在：选中态、焦点、链接、进度 —— 不出现在大面积填充
- [ ] 一页字号 ≤5 档、字重 ≤3 种（M3 也只给 400/500/700）
- [ ] 所有 hover/press 用 state layer，不用"背景变深一点"
- [ ] 圆角 ≤16px，内层圆角 = 外层 − padding（32 号规则）
- [ ] 阴影只有 `--shadow-float` 一档，其余用 1px `--outline-variant` 分隔
- [ ] `:focus-visible` 双环，任何背景都可见
- [ ] 动效 ≤240ms，曲线只用 standard / emphasized-in / emphasized-out 三条
- [ ] 深浅色主题下所有前景/背景对比 ≥4.5:1（正文）/ ≥3:1（大字与图形）
- [ ] `prefers-reduced-motion` 与 `prefers-contrast` 都有分支

### 6.5 如果客户就是要"看起来像 Google 产品"

按"像哪个 Google 产品"分三种，做法完全不同：

| 客户想要的感觉 | 参考对象 | 关键做法 |
|---|---|---|
| 像 **Gemini / AI Studio**（圆润、留白大、浅色为主） | Gemini Web、`vinay3254/notebooklm` 的 warm-sage 配色 | 大留白（48~64px 区块间距）、卡片 16px 圆角、几乎无描边、背景用 tone 96~98、正文 16/24 |
| 像 **Google 内部工具 / AX Studio**（克制、致密、黑白为主） | `agentexecutor/studio/ux/styles.css` | 墨黑主按钮、sky 强调、6/8/12/16 圆角、1px 描边分层、130/200/320ms、状态色 5 档 |
| 像 **Android App**（M3 皮肤本体） | mdui / `@material/web` demo | 紫色 #6750A4、28px 大圆角、5 档 tonal 表面、`.filled-button` + ripple。**只有客户明确要"移动端 M3"时才走这条** |

---

## 7. 复现方式（实抓命令）

```powershell
# 1) 仓库元数据
Invoke-RestMethod "https://api.github.com/repos/material-components/material-web" -Headers @{'User-Agent'='x'}

# 2) M3 token 真值（无需 API，无速率限制）
#    shape:    tokens/versions/v0_192/_md-sys-shape.scss      → 4/8/12/16/28/9999
#    motion:   tokens/versions/v0_192/_md-sys-motion.scss     → 16 duration + 11 easing
#    typescale:tokens/versions/v0_192/_md-sys-typescale.scss  → 15 档
#    state:    tokens/versions/v0_192/_md-sys-state.scss      → .08/.12/.12/.16
#    palette:  tokens/versions/v0_192/_md-ref-palette.scss    → 全 tone hex
#    mapping:  tokens/versions/v0_192/_md-sys-color.scss      → sys→ref light/dark
#    typeface: tokens/versions/v0_192/_md-ref-typeface.scss   → Roboto / 400 500 700
(Invoke-WebRequest "https://raw.githubusercontent.com/material-components/material-web/main/tokens/versions/v0_192/_md-sys-motion.scss" -UseBasicParsing).Content

# 3) 组件清单与体积（判断覆盖面）
(Invoke-WebRequest "https://raw.githubusercontent.com/material-components/material-web/main/docs/size.md" -UseBasicParsing).Content

# 4) npm 上与 M3 相关的包版本/时间
foreach($p in @('@material/web','@material/material-color-utilities','vuetify','@varlet/ui','mdui')){
  $d = Invoke-RestMethod "https://registry.npmjs.org/$([uri]::EscapeDataString($p))";
  "$p $($d.'dist-tags'.latest) $($d.time.($d.'dist-tags'.latest))"
}

# 5) AX Studio 的设计 token（Google 自家 agent 工作台的全部配色）
(Invoke-WebRequest "https://raw.githubusercontent.com/agentexecutor/studio/main/ux/styles.css" -UseBasicParsing).Content -split "`n" | Select-Object -First 200

# 6) Gemini CLI 主题与语义 token
(Invoke-WebRequest "https://raw.githubusercontent.com/google-gemini/gemini-cli/main/packages/cli/src/ui/themes/theme.ts" -UseBasicParsing).Content
(Invoke-WebRequest "https://raw.githubusercontent.com/google-gemini/gemini-cli/main/packages/cli/src/ui/themes/semantic-tokens.ts" -UseBasicParsing).Content

# 7) Vuetify md3 blueprint 源码
(Invoke-WebRequest "https://raw.githubusercontent.com/vuetifyjs/vuetify/master/packages/vuetify/src/blueprints/md3.ts" -UseBasicParsing).Content

# 8) mdui 全部 CSS token（也可直接 npm pack 后 grep）
npm pack mdui@2.1.5 ; tar -xzf mdui-2.1.5.tgz
Select-String -Path package\mdui.css -Pattern '--mdui-[a-z]+-[a-z0-9-]+' -AllMatches
```

> 抓取限制：GitHub core API 未认证只有 **60 次/小时**（本次抓取中途被第三个仓库打满），search API **10 次/分钟**且结果会被刷星仓库污染。所以本文的 token 数值全部走 `raw.githubusercontent.com`（无速率限制），元数据才走 API。

---

## 8. 未确认 / 待验证

1. **Google AI Studio 的真实前端栈**：闭源，无可靠公开分析。无法确认它是否用 Angular Material / MDC。
2. **`@material/web` 的实际生产采用率**：npm 未提供下载量分解，无法判断"维护模式"的社区反应规模。README 只说"pending new maintainers"。
3. **mdui v3（M3 Expressive）**：作者在 GitHub Projects 里推进，本次未取到时间表；mdui 2.x 会继续修 bug。
4. **`seele` / `m3e` 的成熟度**：只有 star 与 README 层面的观察，未做组件级评估。
5. **`vinay3254/notebooklm` 的 "MD3 warm-sage" 是否真按 token 做**：只读了描述，未读源码。
6. **M3 emphasized 曲线的官方两段式定义**：Web token 里 `emphasized == standard`，与 m3.material.io 的描述不一致，本文按"用 `emphasized-decelerate` 当进入曲线"处理，属工程折中，非官方等价。

---

## 9. 一页备忘

```
@material/web 2.5.0     21 组组件 · 维护模式 · 72KB gzip 全量 · --md-sys-color-* 可覆盖 · 缺 table/tree/split/palette
material-components-web 已 archived · 停在 14.0.0 (2022)
mdui 2.1.5              34 组 · MIT · 全 token(--mdui-*) · setColorScheme/getColorFromImage · 想开箱即 M3 选它
@material/color-utilities 0.4.0  HCT + 13 种 scheme 变体 + contrastLevel · 动态色算法核心
vuetify 4.3.5           blueprints: md1/md2/md3 · md3 源码已验 · 41k★ · 但与 shadcn-vue 栈冲突
@varlet/ui 3.20.12      Vue3 MD2+MD3 · 70+ 组件 · 移动优先(桌面需 touch-emulator)
material-theme-builder  已 archived (2025-05)

Google 自家 agent UI 真相：
  google/ax          → 只有 CLI + CRD，无 Web UI
  agentexecutor/studio (AX Studio) → 纯手写 HTML/CSS/JS，自研 Sanctuary token，
                                     墨黑主按钮 #223142、sky 强调 #0369A1、Google Sans + Geist Mono、
                                     圆角 6/8/12/16、130/200/320ms、深色注释"strictly zero purple"
                                     ★ 完全不用 MD3 ★
  gemini-cli         → Ink TUI，17 套主题，raw 颜色 + 5 组语义 token

M3 关键数值：
  color    primary 浅#6750A4 / 深#D0BCFF；surface 浅#FEF7FF / 深#141218；surface-container 5 档
  shape    0 / 4 / 8 / 12 / 16 / 28 / 9999
  motion   short1..extra-long4 = 50…1000ms；easing-emphasized 在 Web token 里等于 standard
           emphasized-decelerate = (0.05,0.7,0.1,1) ← 真正有"Google 味"的那条
  type     15 档，display-L 57/64，body-M 14/20，label-S 11/16
  state    hover .08 / focus .12 / pressed .12 / dragged .16
  elevation level0..5 = 0/1/3/6/8/12 dp

shift 的结论：移植 token 与状态层规范，不引入 M3 组件库；
             主色换 seed（#0B57D0 或 #0369A1），圆角封顶 16，时长封顶 240ms。
```

