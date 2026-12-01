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
