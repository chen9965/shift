# shift — 项目包（精简版）

你是这个项目的总架构师。读完全部内容后：
1. 挑战其中的错误判断
2. 输出完整技术总规划（模块划分/契约/通信/存储/组件树/实施顺序）
3. 输出 M1 可执行任务清单（每条带验收标准）

---

## 一、主 Brief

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

## 二、技术决策终版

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

## 三、设计准则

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

