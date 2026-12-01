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
