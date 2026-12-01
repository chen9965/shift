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

