# shift — MASTER BRIEF（给 GPT 的总规划输入）

> 这是 v6 原始规划输入。桌面采用 Electron，仓库上下文按需关联。当前职责和验收以[开发总计划](docs/47-DEVELOPMENT-PLAN.md)为准。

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

## 三点五、⚠️ 形态调整（用户明确要求）

**用户平时不用 CLI 开发，主要用桌面程序。**

所以第一形态是 **Tauri 2.x 桌面应用 + Node sidecar**，不是"浏览器第一客户端 + CLI 启动"。

- Tauri 壳（Rust，15 MB）：主窗口 + 系统托盘 + 原生通知 + 全局快捷键 + spawn sidecar
- Node sidecar（~50 MB）：HTTP /api + WS /ws + SQLite + harness
- 端口由 OS 分配，sidecar 通过 stdout 告知壳，壳注入 webview

**你原规划里的全部工程严谨性保留**（15 条判断纠正、Zod 契约、状态机、seq 重放、无假数据、12 个 M1 任务）。

唯一改动：这些实现在一个双击就能用的桌面应用里。

完整方案见 `docs/37-DESKTOP-FIRST.md`。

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
