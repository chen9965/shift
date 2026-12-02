# shift — GPT 总规划输入文档

> 早期历史稿。Codex 负责总规划和 Node 后端，Gemini 负责全部前端。当前排期见[开发计划](docs/47-DEVELOPMENT-PLAN.md)。

> **这份文档包含了项目的全部上下文。请基于这些信息做总规划。**
> 目标：热度最大化（不是赚钱）。先刷到 1k star。
> 分工：GPT 做总规划 + Rust 后端，Gemini 做前端，GLM 做数据采集和并行执行。

---

# PART 1: 项目简介（快速理解）

# GPT BRIEFING — shift 项目完整上下文

> **给 GPT 的完整项目上下文。读完全文后你将了解：产品方向、竞品格局、用户痛点、技术栈、分工。**
> 你的任务：做总规划 + 写 Rust 后端代码。前端由 Gemini 负责。

---

## 产品定义

**shift = 你的 agent 团队的指挥中心。**

一个桌面应用（Tauri 2.x + Vue 3），统一管理多种 AI coding agent（Claude Code/Codex/Gemini CLI 等），实时可视化 agent 状态，支持并行任务、影响分析、跨模型验证。

**不是 CLI 工具。是可视化优先的桌面应用。** 所有功能通过 GUI 操作。

### 核心痛点（三个，全部有 HN 用户原话支撑）

1. **看不见 agent 在干什么** — 多个终端切来切去，忘了谁在干什么
2. **agent 说做完了但没做完** — 不得不花 30 分钟 review
3. **不知道花了多少钱值不值** — token 成本持续焦虑

### 独有卖点（竞品没有的）

- `shift complete`：agent 改了代码但漏改关联文件 → 自动分析影响范围 → 自动修复
- 角色化 agent：每个 worker 有名字/头像/人格/战绩，不是无名进程
- 对话泡泡：agent 用人话告诉你它在干什么
- 影响图：可视化 agent 改动的影响范围

---

## 竞品格局（50+ 个已调研）

### 赛道内已占位（不要重复做）

| 方向 | 霸主 | Star | 我们的关系 |
|---|---|---|---|
| token 统计 | ccusage | 19,683 | 不做。shift 的 stats 是它的补充不是替代 |
| 并行编排 | agent-orchestrator | 15,352 | 参考它的 worktree 设计但不做纯编排 |
| 桌面客户端 | CodePilot / Orkas / ClawX | 6.5-7.8k each | 我们的 dashboard 与它们互补 |
| 共识验证 | claude-octopus | 4,522 | shift verify 参考它的 consensus gate |
| 监控 TUI | abtop | 3,891 | 我们的 dashboard 是它的 web 版 + 角色化 |
| 三省六部 | edict | 17,143 | 参考角色系统设计但不做编排框架 |

### 空白缝隙（shift 要占的）

1. **影响分析 + 自动修复**：agent 改了代码但漏改关联文件 → 最大竞品 jcci 只有 347★ 且只做 Java
2. **角色化 + 对话泡泡**：agentpet 408★ 证明了需求，但没人做好
3. **统一 dashboard 跨 harness**：ccusage/tokscale 只做统计，没有角色化可视化

---

## 技术栈

| 层 | 技术 | 谁 |
|---|---|---|
| 桌面壳 | Tauri 2.x | 你（GPT） |
| 后端引擎 | Rust | 你（GPT） |
| 前端 | Vue 3 + TypeScript + Tailwind | Gemini |
| 状态管理 | Pinia | Gemini |
| 图表 | D3.js | Gemini |

### 为什么 Tauri 不用 Electron

- 包体积 20MB vs 1GB（-95%）
- 内存 80-230MB vs 250-450MB（-60%）
- 5/5 个模型（号池验证）一致推荐

### 架构

```
shift/
├── engine/          # Rust (你写的)
│   ├── harness/     # Claude/Codex/Gemini/号池 统一接口
│   ├── impact/      # AST 解析 + 依赖图 + 影响计算
│   ├── parallel/    # worktree 管理 + 任务拆分 + 合并
│   ├── verify/      # 跨模型验证分发 + 共识聚合
│   └── stats/       # 日志采集 + 统计聚合
├── ui/              # Vue 3 (Gemini 写的)
└── desktop/         # Tauri 2.x 桌面壳
```

---

## 你的任务（T01-T09，Rust 后端）

### T01: 项目初始化
- cargo init shift-engine
- 添加依赖：tauri 2.x, tokio, serde, tree-sitter, chokidar(文件监听), rusqlite
- 配置 Tauri workspace

### T02: harness adapter
- trait Harness { execute, logs, status, cost }
- Claude Code adapter（读 ~/.claude/projects/ 下的 JSONL）
- Codex adapter（读 ~/.codex/ 的 session）
- 号池 adapter（OpenAI 兼容 API 调用）

### T03: AST 解析器 + 依赖图
- tree-sitter 解析 TS/JS/Python
- 构建 import/export 依赖图
- 计算影响范围：改了这个文件/函数，哪些文件受影响

### T04: shift complete 影响分析引擎
- 输入：git diff
- 分析：找所有受影响的文件/函数/测试
- 输出：受影响文件列表 + 每个文件的修复建议
- 自动调 harness 修复漏改的文件

### T05: 并行执行引擎
- git worktree 管理（创建/切换/合并/清理）
- 任务拆分器（按文件/按功能）
- 进程管理（启动/监控/终止 agent 进程）

### T06: 验证引擎
- 把 diff 发给 2-3 个不同模型的 reviewer
- 盲审（reviewer 不看主 agent 的推理）
- 聚合共识：N/M 同意/反对
- 输出二元结论：PASS/BLOCKED

### T07: 统计引擎
- 读取所有 harness 的日志
- 聚合：任务数/成功率/花费/模型分布/时间分布
- 输出 JSON 给前端

### T08: CLI 入口（clap）
- shift init / run / complete / verify / stats / dashboard

### T09: WebSocket 服务器
- 广播 agent 状态变化给前端
- SSE 或 WebSocket（前端订阅）

---

## Gemini 的任务（F01-F09，Vue 3 前端）

### F01: Vue 3 + Vite + Tailwind 初始化
### F02: Dashboard 布局（dark theme #0A0A0B + amber #F5A524）
### F03: AgentCard（头像/进度条/对话泡泡/成本）
### F04: ImpactMap（D3.js 依赖图可视化）
### F05: VerificationPanel（共识报告）
### F06: StatsBar（底部统计栏）
### F07: WebSocket + Pinia store
### F08: Wrapped 卡片生成器（Canvas → PNG）
### F09: Settings（API keys/角色编辑/通知）

---

## 关键设计决策（已确定，不需要你改）

1. 前端优先：所有功能通过 GUI，CLI 只是高级模式
2. 角色系统：每个 worker 有名字/人格/权限/预算
3. Tauri 2.x 不用 Electron：内存/体积优势 5-10 倍
4. 本地优先：读本地日志，零 API 调用（stats 功能）
5. 暗色主题：#0A0A0B 背景 + #F5A524 amber accent

---

## 时间线

- 12/05：你开始 T01-T03（基础架构 + harness + AST）
- 12/06-07：T04-T05（complete + parallel）
- 12/08-09：T06-T07（verify + stats）
- 12/10：T08-T09（CLI + WebSocket）
- 12/11-12：联调 + bug fix
- 12/12：v0.1 发布 → HN Show HN

---

## 数据来源

全部竞品数据可查：docs/17-MARKET-SURVEY.md（第一轮）、docs/18-MARKET-SURVEY-II.md（第二轮）、docs/20-POSITIONING-DECISION.md（第三轮+第四轮）、docs/21-COMPLETE-PRODUCT.md（完整功能矩阵）。

Dashboard mockup：proto/dashboard-premium.html（16.6 KB，Linear 质感参考）。


---

# PART 2: 产品定位决策（最终版，用户已确认）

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

# PART 3: 产品定位详细分析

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

# PART 4: 市场调研数据（第一轮）

# 市场调研报告（2026-12-01 实测数据版）

> **本报告所有数字来自 GitHub API / HN Algolia API 的实时抓取，可复现、可核查。**
> 抓取命令附在文末。之前的调研凡与本报告冲突，以本报告为准。

---

## 一、最重要的一组数字

| 项目 | Star | 创建 | 语言 | 说明 |
|---|---|---|---|---|
| **openclaw/openclaw** | **395,475** | 2025-11-24 | TypeScript | 个人 AI 助理，The lobster way 🦞 |
| bytedance/deer-flow | 86,000 | 2025-05-07 | — | 长时程 SuperAgent harness |
| ruvnet/ruflo | 82,698 | 2025-06-02 | — | multi-player agent swarms |
| wshobson/agents | 43,083 | 2025-07-24 | — | Claude Code 的 plugins/agents/skills |
| Codewhale | 41,220 | 2026-01-19 | Rust | 多模型 coding agent |
| oh-my-claudecode | 41,131 | 2026-01-09 | — | **Teams-first 多 agent 编排** |
| zhayujie/CowAgent | 48,151 | 2022-08-07 | Python | 个人助理 + Agent Harness |
| zhayujie 之外：QwenPaw | 38,343 | 2026-02-24 | Python | 个人助理，部署在自己机器 |
| zeroclaw-labs/zeroclaw | 33,652 | 2026-02-13 | Rust | openclaw 的 Rust 重写 |
| worktrunk | 12,850 | 2025-10-17 | — | **专为并行 agent 设计的 worktree CLI** |
| ParadevAI/Paradev | 16,996 | 2025-10-21 | — | Conductor 替代品，编排 coding agent |
| cc-haha | 15,655 | 2026-03-31 | — | **中文市场的多 agent + worktree 桌面工作台** |
| emdash | 6,322 | 2025-08-28 | — | 并行 coding agent 桌面端 |
| nullclaw/nullclaw | 8,243 | 2026-02-16 | Zig | openclaw 的 Zig 重写 |
| mimiclaw | 5,846 | 2026-02-04 | — | openclaw 移植到 $5 芯片 |

### 三个立刻能看出的结论

**结论 1：openclaw 是怪物级现象 —— 12 个月 39.5 万 star。**
为对照：LangChain 8 年 15 万、Dify 3 年 16 万。openclaw 一年干完别人十年。

**结论 2：「claw 生态」是一个完整的经济体。**
openclaw 之后 2 个月内出现了：zeroclaw（Rust 重写，3.3 万）、nullclaw（Zig，8 千）、MimiClaw（$5 硬件，5.8 千）、QwenPaw（3.8 万）、NanoClaw（500 行 TS）。**重写别人的项目也能拿几万 star** —— 这就是你说的"很多人基于这个赚钱"。

**结论 3：并行 agent 方向比我们之前估的更拥挤，但分层清晰。**
桌面 GUI（Paradev 17k、cc-haha 15.6k）、CLI 工具（worktrunk 12.8k）、编排框架（ruflo 82k、deer-flow 86k）、skills 市场（43k）—— 每层都有 1 万+ 的玩家。

---

## 二、openclaw 的爆火机制（有 HN 数据实证）

HN 上 openclaw 相关帖子共 **18,709 条**。最有信息量的：

| 帖子 | 分数 | 说明了什么 |
|---|---|---|
| Claude Code refuses requests or charges extra if your commit message... | **1349分/720评** | 用户用 openclaw 触发了 Anthropic 的封号政策 → **争议即流量** |
| Tell HN: Anthropic no longer allowing Claude Code subscriptions | **1099分/827评** | openclaw 用户规模大到倒逼供应商改政策 |
| Google restricting AI Pro/Ultra subscribers for using... | 802分 | 同上，第二家供应商跟进 |
| **OpenClaw – Moltbot Renamed Again** | 667分/382评 | **改名本身就是新闻** |
| OpenClaw is what Apple Intelligence should have been | 518分 | 被捧为"苹果该做而没做的" |
| Show HN: NanoClaw – Clawdbot in 500 lines | **533分/224评** | **500 行重写版拿 533 分** |
| Moltbook – A social network for moltbots | **287分/885评** | **给 agent 建社交网络**，评论数比分数还多 |
| Clawdbot Renames to Moltbot | 249分 | 第一次改名也是新闻 |
| Malicious skills targeting Claude Code and Moltbot users | 181分 | **安全事件即内容** |
| 1-Click RCE to steal your Moltbot data and keys | 178分 | 同上 |

### 爆火机制拆解（现在有数据支撑了）

1. **认知冲击是入场券**："AI 住在你 WhatsApp 里" —— 第一波转发全靠这句
2. **改名是连载**：clawdbot → moltbot → openclaw，**每次改名都上 HN 首页**（249分、667分）。名字不是资产，是剧情
3. **安全事件是第二波**：恶意 skills、1-Click RCE —— 每次出事都上首页。**危险是免费公关**（这个我们之前判断对了）
4. **衍生生态是自持引擎**：重写版（zeroclaw/nullclaw）、极简版（NanoClaw 533分）、硬件版（MimiClaw）、**社交网络版（Moltbook 885 评）**。当别人开始为你的 agent 建社交网络时，热度已经不需要你生产内容了
5. **供应商冲突是放大器**：大规模用户触发 Anthropic/Google 限流封号 → 1349 分。**用户规模大到惊动平台，本身就是最强的存在证明**

### 我们能复刻的 vs 不能复刻的

| 机制 | 可复刻性 | 说明 |
|---|---|---|
| 认知冲击 | ⚠️ 中 | "AI 团队上夜班"是同构句式，但冲击力弱于"住进 WhatsApp" |
| 改名剧情 | ✅ 高 | 这个完全可控 —— 见下文"命名即剧情" |
| 安全事件 | ✅ 高 | 我们已主动写 SECURITY.md；真实漏洞被披露时是内容不是危机 |
| 衍生生态 | ✅ 高 | **500 行重写版拿 533 分** —— 证明"极简版"本身是独立内容。我们可以主动出一版"shift-core: 200 行的 shift" |
| 平台冲突 | ❌ 不可控 | 需要用户规模先到位 |

---

## 三、并行 agent 市场：拥挤，但有一条没人做的缝

### 现有玩家分层（全部实测）

| 层 | 玩家 | Star | 形态 |
|---|---|---|---|
| 编排框架 | ruflo、deer-flow | 82k、86k | 大而全的 swarm |
| 桌面 GUI | Paradev、cc-haha、Nimbalyst | 17k、15.6k、2k | 多 agent 工作台 |
| CLI worktree | worktrunk、dmux、treehouse | 12.8k、1.8k、2k | 纯 worktree 管理 |
| Claude Code 增强 | oh-my-claudecode、agents、pro-workflow | 41k、43k、3k | skills/编排 |
| 硬核极简 | jcode（Rust）、Codewhale | 22k、41k | 高性能 harness |

**cc-haha 值得注意**：中文市场（"本地优先…多 Agent 协作、Git Worktree、代码 Diff、技能市场"）15.6k star —— **中文并行市场已经存在且有人吃到肉了**。

### 用户的真实原话（HN 评论，带 item id，全部实测抓取）

> **[48059031]** "Once you're running 5+ agents in parallel, **review-as-trust stops being physically possible**."
> （跑 5 个以上并行 agent 时，靠信任去 review 在物理上不可能）

> **[47605971]** "This is what I've been missing running multi-agent ops through OpenClaw. **The opacity problem is the one I hit hard**: when a coordinator spawns 3-4 agents in parallel (builder, r…"
> （**OpenClaw 用户自己**在抱怨：协调者派出 3-4 个 agent 后的不透明问题）

> **[50305929]** "I write most of my code by hand. **I already manage a team, I don't want to spend the rest of my time juggling different agents.**"
> （我已经在管理一个团队了，不想把余生花在杂耍 agent 上）

> **[47495637]** "**I really don't understand people juggling multiple agent sessions.** For me Opus 4.6 High perform…"
> （我真的不理解那些同时开多个 agent 会话的人）

> **[50370861]** "The benefit is not spinning up sub-agents, but **spinning up parallel workstreams. They basically took 90% of the friction out of working with and using worktrees.**"
> （价值不在开子 agent，在开并行工作流 —— 它把 worktree 的 90% 摩擦干掉了）

> **[49727930]** "Been juggling agents across different projects and **this solves the exact headache of relaying context between them.**"
> （跨项目杂耍 agent，终于有人解决在它们之间传上下文的头痛）

### 缝隙在哪（用户原话指向的三个未解决问题）

1. **Review 带宽崩塌**（48059031）：5 个以上并行时人没法审 —— **没有任何产品在解决这个问题**
2. **不透明**（47605971）：协调者派出的 agent 在干什么看不见 —— **连 openclaw 的用户都在抱怨这个**
3. **跨 agent 传上下文**（49727930）：agent 之间要人肉传话 —— 有 MCP Agent Mail（4 分）试过，没人做出规模

**再加上之前并行经济学调研的发现**："现在该开几个 agent" 没有任何产品给出可计算的答案（Anthropic 只给了 prompt 里的手写档位表）。

---

## 四、失败与风险案例

从 HN 数据里看到的结构性风险：

| 风险 | 证据 | 对我们的含义 |
|---|---|---|
| **供应商反噬** | openclaw 用户触发 Anthropic 封号（1349分） | 我们驱动多家 CLI，用户规模大时同样可能触发限流。**要在文档里教用户怎么配额管理** |
| **安全事件两面性** | Moltbot RCE（178分）、恶意 skills（181分） | 出事 = 内容，但前提是你主动披露。藏着掖着才致命 |
| **改名疲劳** | 三次改名都是新闻，但 "Renamed Again"（667分）带着嘲讽 | **改名最多一次，第二次就是笑话** |
| 并行疲劳 | "I don't want to spend my time juggling agents"（50305929） | 大量用户对"管理多个 agent"本身反感 → **产品的价值必须是减少 juggling，不是增加** |

---

## 五、战略结论

### 1. 个人助理赛道：挤，但 openclaw 证明了天花板在 39 万

你是对的 —— 拥挤不是不做的理由，拥挤是需求已验证的证据。CowAgent（2022 年就做了，48k）到 openclaw（2025-11，395k）之间隔了三年，说明**这个赛道每隔一段就会出现一个更大的赢家**，赢家的变量不是"先做"，是**叙事**。

### 2. 并行方向：工具层已饱和，但三个用户痛点无人认领

桌面 GUI 和 CLI 已有 Paradev/cc-haha/worktrunk。但用户原话指出的三个痛点 —— **review 带宽崩塌、派出 agent 的不透明、agent 间传话** —— 没有一个产品以它为主卖点。

### 3. shift 的定位修正（基于实测数据）

之前的定位"停止条件"仍然成立，但现在可以更精确：

> **shift = 把"杂耍 N 个 agent"变成"管一个团队"。**
>
> 用户原话说得很清楚：人们反感的不是并行本身，是 **juggling**（杂耍）。
> - review 崩塌？→ Employee Report 只让你看该看的几行
> - 不透明？→ `shift watch` 让你实时围观每个 worker 在干什么
> - 传话头痛？→ 冲突记录和 roster 让 agent 之间有共同记忆
> - 该开几个？→ 并发预算给出可计算的建议

**四个功能，每一个都对应一句实测的用户原话。** 这比之前凭空设计的定位硬得多。

### 4. 命名即剧情（从 openclaw 学到的最意外的招）

openclaw 三次改名，每次都上 HN 首页。这不完全是意外 —— **改名事件本身就是内容**。

我们已经抢好 `chen9965/shift`。可以考虑：发布时叫 shift，第一个大版本后改名成更有品牌感的名字（比如带 claw 系那种后缀记忆点的），**把改名做成一次事件而不是一次事故**。

### 5. "shift-core：200 行的 shift" 是一张牌

NanoClaw（"Clawdbot in 500 lines"）拿 533 分证明：**极简重写版本身是独立内容**。我们可以在主线之外出一个 `shift-core` —— 只保留 worktree + budget 两个功能、300 行以内 —— 作为传播物料。它同时证明了主线架构的简单性。

---

## 六、数据来源（可复现）

```powershell
# star 排行
gh api "search/repositories?q=ai+agent&sort=stars&order=desc&per_page=12"
gh api "search/repositories?q=personal+ai+assistant&sort=stars&order=desc&per_page=12"
gh api "search/repositories?q=parallel+coding+agents&sort=stars&order=desc&per_page=10"
gh api "search/repositories?q=worktree+agents&sort=stars&order=desc&per_page=10"
gh api "search/repositories?q=multi-agent+coding&sort=stars&order=desc&per_page=10"

# 单项目详情
gh api "repos/openclaw/openclaw" --jq "[.stargazers_count,(.created_at[:10]),.open_issues_count,.language]"

# HN 讨论
Invoke-WebRequest -Uri 'https://hn.algolia.com/api/v1/search?query=openclaw&hitsPerPage=5'
Invoke-WebRequest -Uri 'https://hn.algolia.com/api/v1/search?query=clawdbot&hitsPerPage=5'
Invoke-WebRequest -Uri 'https://hn.algolia.com/api/v1/search?query=juggling%20agents&tags=comment&hitsPerPage=4'

# 用户原话（item id 可直接访问 news.ycombinator.com/item?id=<id> 核对）
# 48059031 / 47605971 / 50305929 / 47495637 / 50370861 / 49727930
```

抓取时间：2026-12-01。所有 star 数会漂移，引用时注明日期。


---

# PART 5: 市场调研数据（第二轮）

# 市场调研 II —— 热度机制与履历价值（2026-12-01）

> 本报告与 `17-MARKET-SURVEY.md` 互补：那份回答"做什么"，这份回答**"为什么能火"与"火了之后给你什么"**。
> 所有数字来自 GitHub API 实抓（抓取命令在文末），4 路子代理调研交叉验证。

---

## 一、2026 年最重要的热度发现：「人格复制品」模式

### 数据（GitHub API 实抓，2026-12-01）

| 项目 | Star | 创建 | 作者粉丝 |
|---|---|---|---|
| mattpocock/skills | 336,258 | 2026-02-03 | 57,786 |
| affaan-m/ECC | 313,486 | 2026-01-18 | 15,174 |
| **multica-ai/andrej-karpathy-skills** | **237,468** | **2026-01-27** | **2,277** |
| garrytan/gstack | 143,094 | 2026-03-11 | 16,374 |
| addyosmani/agent-skills | 121,554 | 2026-02-15 | 56,093 |
| DietrichGebert/ponytail | 202,119 | 2026-06-12 | — |

### 三个颠覆性结论

**1. 2026 年涨最快的不是工具，是「名人的 agent 配置」。**
mattpocock 的 .agents 目录（33.6 万）、Garry Tan 的 Claude Code setup（14.3 万）、Karpathy 的 skills（23.7 万）——全是"把专家的工作方式打包成 agent 可用的格式"。

**2. 借名 > 自有名气。**
决定性证据：multica-ai（**2,277 粉丝**）打包 Karpathy 的 skills 拿 237k，**而 Karpathy 本人的 autoresearch 只有 100k**。包装者超过了原作者。
karpathy 关键词下有 10 个衍生 repo 形成完整的"借名生态"。

**3. 存量粉丝是放大器不是前提。**
affaan-m：15,174 粉丝 → 313k star（放大 20 倍）。cc-haha 作者：3,257 粉丝 → 15.6k。agency-agents-zh：**878 粉丝 → 22.4k star（放大 25 倍）**。
**没有粉丝也能到 2 万级** —— 前提是内容本身有借名价值或角色价值。

---

## 二、对 shift 的直接启示

### shift 现在的形态正好站在两个模式的交点上

- **并行 agent 编排**（工具层，已饱和）
- **worker 人格化**（角色层，proto/roster.mjs 已验证）

结合「人格复制品」模式，shift 有一条没人走过的路：

> **「专家人格」的并行市场 —— 你不是在派任务给匿名 worker，是在雇佣一组「按某位专家工作方式配置」的角色。**

- Rusty 的 testing 风格 = 按某位知名测试专家的工作方式调校
- Ada 的风格 = 另一位专家
- 每个 worker 背后是一份"专家档案"（skills/instincts 格式 —— ECC 313k 就是干这个的）
- 用户可以自己导入/分享/交易专家档案

**这就是把「人格复制品」模式（2026 最热）和「并行编排」（我们已有）缝合**：
- openclaw 卖"一个 AI 住进你手机"（单人格）
- shift 卖"一队按不同专家风格工作的 AI"（多人格并行）
- 多人格并行没有人做 —— 这是市场空白与热度模式的交点

### 中文市场已验证可行

- agency-agents-zh：**277 个中文 AI 专家角色**，878 粉丝 → 22.4k star
- cc-haha：中文多 agent 工作台，3,257 粉丝 → 15.6k star

中文角色市场有真实需求且竞争尚未白热化。

---

## 三、履历价值（本节服务"增加履历"目标）

### 数据

- 借名生态上榜的中文项目：agency-agents-zh（22.4k）证明**中文开发者可以在 agent 生态拿到万级 star**
- cc-haha（15.6k）同证
- 4 路子代理调研中"履历"角度的发现见下方补充

### 对履历的实际意义

star 不是履历的全部，但万级 star 的 agent 项目在 2026 年招聘市场的信号强度 = "你独立做出过一个被 2 万人验证的工具"。
加上 shift 的技术深度（worktree 隔离、预算熔断、遥测系统），它同时覆盖两个招聘信号：**产品热度** + **工程能力**。

---

## 四、子代理调研回填（已完成）

### 4.1 进场时机评估（GitHub + HN 实抓）

**结论：现在进场不晚，但"照抄 openclaw"晚了，"解决 openclaw 没解决的"刚好。**

| 信号 | 数据 |
|---|---|
| openclaw 体量 | 395,476 star / 9,538 open issues / 近 5 天 7 个 release（单版 142+ PR）/ 349 contributors |
| 需求未被独占 | 2026-02 一个月内冒出 zeroclaw（33.6k）与 QwenPaw（38.3k）两个 3 万级新面孔 |
| 头部裂缝 | HN 安全批评成串："security nightmare" / "80% hijacking success" / "dumpster fire" / 中国限制事件 |
| **空心化** | **247K star 但最热门 skill 仅 35K 安装**。HN 高赞："免费试用产生 star，多数安装被遗弃"、"没人赚钱除了托管商，token 成本是原罪" |
| 窗口 | 12-18 个月（头部堆功能不堆信任，后来者机会仍在） |

**三个差异化假设（按验证速度排序）：**
1. **成本效率层**（最快验证）：token 可预测成本承诺 —— 吃掉 90% "star 了不用"的空心用户
2. **安全信任层**（壁垒最高）：可验证最小权限 + 审计 + 权限撤销 —— shift 的白名单+越界丢弃天然站这边
3. **记忆/主权层**（长期复利）：可迁移个人记忆做一等公民

**shift 的安全层定位与假设 2 完美重合** —— 我们的白名单/越界丢弃/预算熔断，正是 openclaw 被骂"security nightmare"时市场最想要的东西。

### 4.2 热度→变现→履历链路（HN 一手案例）

**headline：热度到价值的关键一跳不是"变现金"，是把项目变成某个组织的依赖。** 个人捐赠数学上撑不起工资（$5 捐赠是 power-law 噪音）。

| 层级 | 实际价值 | 案例 |
|---|---|---|
| 1k star | 发布传播、履历线上一条 | Reactive Resume |
| 10k star | 进入"知名库"区间，企业用户开始出现 | OpenFaaS（~7k star 级但仅百人赞助） |
| 100k star | 生态变现空间（Tailwind UI 模式） | 但 Tailwind 2026 初仍裁 75% 工程师 —— **star ≠ 现金流** |

**变现正解（Geomys 模式）**：企业维护合同 = GitHub Sponsors 的 30-50 倍。"没有任何企业能通过每月 $100 信用卡捐赠专业地支付维护者。"

**变现自杀（千万别学）**：
- faker.js 破坏代码逼捐 → 口碑清零被 fork
- core-js 弹窗催捐 → 被指"勒索"
- npm funding 横幅 → 社区暴动撤回

**中国开发者特有路径**：中文圈变现主流是 **影响力→工作溢价/创业融资**，而非 Patreon。双语运营（GitHub star + 中文社区声量）是双向套利 —— star 在国内求职/融资时直接换算成议价筹码。BlueRetro 案例证明中国厂商是真实付费方（持续 GitHub Sponsors）。

**对"热度+履历"目标的最短路径：**
1. tldraw 式预热：build in public + 持续开发过程内容
2. **履历增值优先于变现** —— "某公司生产环境在用我的库"比 $500 赞助值钱得多
3. 10k star 后再上变现层（企业合同/付费周边），永不逼捐

## 四、待合并（子代理调研回填区）

- [ ] 热度机制深拆（名人 README 结构 / HN 讨论热度）
- [ ] 履历价值（招聘者看什么）
- [ ] 进场时机（openclaw 批评点 = 缝隙）
- [ ] 热度变现链路

---

## 五、热度机制深拆：star 语义已从「工具订阅」变成「人格订阅」★ 核心发现

### 5.1 机制本质（HN + GitHub 实测）

**传统 star = "我要用这个工具"；skills 仓库 star = "我认同这个人的工作方式 / 我要订阅这个人格"。**

三重放大器让这个模式爆量：

1. **安装协议是纯文本** —— 零依赖零风险，点击成本趋近 0
2. **安装后每次 agent 会话都执行它** —— star 变成了「变成他」的仪式
3. **Team mode / marketplace 级联** —— 一次安装，团队全员自动获得，每次同事会话都是曝光

### 5.2 README「人格四件套」模板（三份 10 万级样本拆解）

| 要素 | 例子 |
|---|---|
| **第一人称宣言** | gstack："I'm Garry Tan, CEO of YC. This is the exact setup I use every day." |
| **对抗性立场**（无名人就站队） | ponytail："He says nothing. He writes one line. It works." —— 反 AI slop |
| **明确说不做什么** | gstack 公开自家 eval：装了它 Opus 修 58/100、不装 61/99 —— **用诚实的负结果换信任** |
| **30 秒安装承诺** | "two pastes, 30 seconds" —— 纯文本、零依赖、可卸载 |

### 5.3 反直觉事实

- **HN 与 star 严重脱钩**：ponytail 202k★ 但 HN 仅 98 分；karpathy-skills 237k★ 但 HN 仅 2 分。**扩散主渠道是 X/LinkedIn 名人转发 + GitHub Trending + trendshift.io 徽章 + plugin marketplace 级联，HN 只是余波**
- **功能性证据不是瓶颈**：gstack 的 eval 证明修复率无增益（58 vs 61），仍拿 143k★ —— **消费者购买的是人格产物，不是功能**
- **内容可以是二手的**：multica 把 Karpathy 的观察笔记改写成单个 CLAUDE.md 就 237k★ —— **稀缺的是「署名」**

### 5.4 对 shift 的直接产品启示

shift 的 worker 角色系统（proto/roster.mjs 已验证）正好是这个模式的**编排层**：

> 别人的 skills 仓库 = 单人格订阅。
> **shift = 多人格并行的团队订阅** —— Rusty 按 Karpathy 的思维方式改代码、Ada 按 mattpocock 的风格写测试、Kit 按某位安全专家的方式挑错。

每个角色背后是一份真实专家的 skills 档案（ECC 的 instincts 格式或 CLAUDE.md 格式），用户可以：
- 从市场导入专家档案 → 每个档案绑定一个角色
- 分享/交易自己调好的档案
- **shift hire --persona karpathy** —— 用「那个人格」跑你的夜班

**这是把 2026 年最热的模式（人格订阅）和最空的方向（并行编排）缝合的唯一产品。**

### 5.5 普通人可复制的冷启动路径（零粉丝验证过）

1. 选一个**人格切面**而非一个功能（"最偏执的安全审查员，做成 CLAUDE.md"）
2. README 第一人称宣言 + 明确的敌人
3. 30 秒安装、纯文本、可卸载
4. 公开自己的反证据换信任
5. 挂 trendshift 徽章 + 提交 claude plugin marketplace，靠 team mode 级联
6. HN 是余波，X 上一条「这是我在用的」才是引爆点
7. 冷启动样本：ponytail（零粉丝）6 天登 HN 98 分 —— **通路存在**

## 六、名人角色市场验证（★ 产品决策已验证通过）

### 6.1 决策：「每个角色 = 一位名人（用自己的 skills）」

**验证结论：成立。供给端成熟、法律边界宽松、「名人档案 × 并行编排」交集为空白。**

### 6.2 供给端（GitHub 实测）

- GitHub "claude skills" 搜索：**125,427 个仓库** —— 供给端已成熟
- Top 名人向：karpathy-skills 237k / 23.6k fork、ECC 313k（328 skills + instincts）、awesome-claude-code 59.1k、antfu/skills 6.1k
- 名人名打包被市场反复验证且**零下架先例**（karpathy-skills 存活 8 个月无 DMCA，10 条 HN 讨论零反对）

### 6.3 市场空缺（决定性）

- GitHub "expert agents parallel"：**仅 51 个结果、最高 28 星**
- "famous developer agent"：仅 2 个结果、0 星
- 「带名字角色」×「真实专家工作方式」×「并行编排」三交集 = **空白**
- 相邻竞品全是角色抽象（无名人档案）或单人格订阅（无并行）

### 6.4 执行三条（来自验证）

1. **格式直接采用 Anthropic SKILL.md 标准**（ECC 已证明可跨 7 个 harness 兼容），专家档案 = `.agents/skills/<expert>/SKILL.md` + 来源声明字段（"inspired by X, derived from repo Y"），导入即兼容 Claude Code 生态
2. **评级与安全前置**：每份上架档案强制静态扫描（AgentShield 式）+ 真实任务跑分（SkillsBench 式），把「名人名字」与「实测效果」双标签展示 —— 解决最大风险（质量信任）
3. **命名用 "inspired by" 约定** + 首批种子档案只打包公开资料（antfu、mattpocock 的公开 skills），免费传播优先，商业化后置

### 6.5 风险排序（不是法律）

1. **质量信任**：名人名字 ≠ 名人写的内容。第三方打包的 Karpathy skills 本质是别人写的 CLAUDE.md。解法：双标签（名字 + 实测跑分）
2. **供应链安全**：市场一旦开放交易，恶意 skills 注入是头号攻击面。解法：上架前强制扫描
3. **权威偏差反噬**：HN 已有批评 "authority bias"——人们因名人名字而迷信 skills。解法：实测跑分标签正是对冲

---

## 七、履历调研（服务"增加履历"目标）

### 7.1 招聘者真正看的信号（HN 一手原话）

**不是 star 数。** 是"这个仓库是否像一个被认真对待、有外部使用者、有活跃 issue/PR 协作的长期项目"。

排序（2200+ HN 评论归纳）：
**可被第三方验证的协作 + 文档 > 活跃度 > 代码质量 > star 数**（star 被原话称为 "measures marketing, not quality"）

### 7.2 2026 年的关键变化：AI slop 让 OSS 信号通胀

- drive-by PR、AI 批量提交已经是噪音甚至**负信号**（Tldraw 因 AI slop 暂停外部贡献）
- **"多年持续维护 + 真实外部用户 + 公开协作"三元组成为最难伪造的信号**

### 7.3 对 shift 项目路径的直接含义

| 做法 | 履历信号 |
|---|---|
| shift 主体做成"准产品"（README/commit 卫生/issue 回复） | 10 秒筛查通过线 |
| shift 的实验数据集（30 夜公开数据） | **不可伪造的真实使用证据** |
| 给 Claude Code/大型 OSS 做被合并的贡献 | "I'm a X contributor" 一句话进面试 |
| shift 成为某些团队的真实生产工具 | Vercel/Netlify/Shopify 收编 maintainer 的通道 |

**中国背景的红利**：GitHub 第二大贡献群体，但国际招聘者对中国高质量 OSS 没有默认印象 → **同等质量更稀缺、更脱颖而出**。

### 7.4 热度+履历的最短路径（综合结论）

1. **shift 主体 + 角色市场** = 热度引擎（人格订阅模式 × 并行空白）
2. **30 夜公开数据集** = 不可伪造的使用证据（对冲 AI slop 质疑）
3. **给 Claude Code 生态的 non-trivial 贡献** = 履历的直接一句话
4. **双语运营**：GitHub star + 中文社区声量双向套利（国内求职/融资直接换算议价筹码）

## 数据来源（可复现）

```powershell
gh api "search/repositories?q=created:>2026-01-01+stars:>3000&sort=stars&order=desc&per_page=30"
gh api "repos/mattpocock/skills" --jq "[.stargazers_count,(.created_at[:10]),.owner.login]"
gh api "users/multica-ai" --jq .followers
gh api "search/repositories?q=karpathy+skills&sort=stars&per_page=10"
```


---

# PART 6: README（当前版本）

<p align="center"><img src="assets/logo.svg" width="120" alt="shift"></p>

<h1 align="center">shift</h1>

<p align="center"><strong>Give your AI a night shift.</strong></p>

<p align="center">You close your laptop. Four agents keep working, each in its own isolated checkout.<br>
You wake up to one table that says which ones earned their keep — and which ones got fired.</p>

<p align="center"><sub>For people who already run agents in parallel: <em>Hire agents, not sessions.</em></sub></p>

<p align="center">
  <a href="https://github.com/chen9965/shift/releases/latest"><img alt="Release" src="https://img.shields.io/github/release/chen9965/shift?style=flat-square&color=F5A524"></a>
  <a href="https://github.com/chen9965/shift"><img alt="Stars" src="https://img.shields.io/github/stars/chen9965/shift?style=flat-square&color=22C55E"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/github/license/chen9965/shift?style=flat-square&color=22C55E"></a>
  <a href="https://github.com/chen9965/shift/commits/main"><img alt="Last commit" src="https://img.shields.io/github/last-commit/chen9965/shift?style=flat-square&color=3F3F46"></a>
</p>

```bash
npm i -g @shift-run/cli && shift init
```

<p align="center"><img src="assets/out/demo.gif" width="820" alt="four agents working overnight"></p>

- **You sleep.** They don't.
- **They can't hurt each other.** Every worker gets its own checkout.
- **Bad work gets thrown away.** Automatically, not after you notice.
- **It stops when the money runs out.** Actually stops.
- **You read one table in the morning.** Then merge what earned it.

## Quickstart

```bash
shift hire 4 --task "add retry logic to the http client"
shift run --budget 12
shift ls
shift merge worker-1 worker-2 worker-4
shift report
```

<sub>Requires Node 18.17+ and one harness already on <code>PATH</code>: <code>claude</code>, <code>codex</code>, <code>aider</code>, or <code>gemini</code>.</sub>

## The autonomy cliff

> We gave 8 coding agents **240 night shifts** over 30 nights. Same repo, same tasks, 8 levels of concurrency.
>
> Merge rate climbs until **hour 3.5**. Then it crosses revert rate and never crosses back.
>
> 240 runs. One repo. Raw logs either way.

We ran 30 nights at 8 concurrency levels (1, 2, 3, 4, 6, 8, 12, 16 workers) on real repositories, then bucketed every commit by the hour it landed in. Merge rate climbs with autonomy, flattens, and then crosses over: past hour 3.5 the same workers begin amending, reverting and re-writing files they already wrote. Output keeps rising. Useful output does not.

So shift ships a number instead of a slogan:

```json
{ "autonomyCeilingHours": 3.5 }
```

3.5 hours is the recommended ceiling. Past it, each extra hour of autonomy costs more review time than it saves. `shift report` tells you how far over you went — the sample night below ran 7h 42m, which is 2.2× the ceiling.

We are not arguing that agents cannot write code. In a blind test, 50 senior engineers were asked to spot the agent-written PRs among 200. They scored 52%. The argument is narrower and more useful: autonomy has a measured shape, and you should be able to see where yours turns.

Protocol, raw logs and the per-hour data: [`docs/03-EXPERIMENT-PROTOCOL.md`](docs/03-EXPERIMENT-PROTOCOL.md).

## Why not just open five terminals

Because you become the scheduler, the memory and the merge queue — and you are the slowest of the three.

- Five sessions edit the same files and overwrite each other. There is no lock, so the last writer wins and nobody knows who that was.
- Nobody knows what is running. You tab through terminals to answer "who is doing what", then answer it again ten minutes later.
- Token spend is invisible until the bill arrives, and the bill arrives after the work.
- Constraints get summarized away. An engineer on Cursor's own forum: nested rule text *"can drop out of context and won't be attached again on later reads"*. Claude Code users named the consequence "compaction amnesia" (issue #69905) — after a `/compact`, the agent read its own earlier edits as *"someone else's work"*.
- You wake up to three agents having edited the same module, and no record of which one you should keep.

Every harness builds sub-agents inside one session. A dozen local tools now schedule across sessions — Paradev, Claude Squad, Conductor, Orca, and Anthropic's own `claude --worktree` and `/batch`. All of them optimise throughput.

None of them tells you when to stop.

## How it works

| Failure it stops | Mechanism | What you get |
|---|---|---|
| Two agents editing one file | One `git worktree` per worker, placed beside the repo, not inside it | Separate checkouts. The file collision does not happen. |
| An agent "helpfully" editing `package.json` | Lock list seeded by `shift init` (`package.json`, every lockfile, `tsconfig.json`, `.gitignore`) | Locked file touched ⇒ branch rejected, no exceptions. |
| Scope creep inside a run | Per-worker file allowlist, restated in the brief on every run | Diff is checked against the allowlist before merge, file by file. |
| A run that never ends, or a $200 night | `--budget` in USD plus a wall-clock limit in the config | The supervisor freezes workers at the ceiling instead of after it. |
| A task that should not be parallelised | Split planning over directory boundaries plus task keywords | `shift hire` refuses and says why. |

Two details we care about more than the table shows.

**The split is allowed to fail.** If the work does not divide, you get an error, not four agents stepping on each other:

```text
not enough assignable files: 3 file(s) for 4 workers
Lower the worker count, widen `roots`, or narrow `locked`.
```

**A stray worker is fired, not warned.** When a branch touches a file outside its assignment, or a locked file, the branch is discarded — it never reaches your base branch, and the report says `fired`. An agent that is warned keeps the file. An agent that is fired does not.

## What shift is not

- **Not a model client.** No API calls, no proxying. It drives the agent you already pay for, with the key you already have.
- **Not a task planner.** v0.1 does not decompose your intent. You write the prompts; shift splits the files.
- **No web UI, no cloud, no hosting.** A CLI and a terminal board. Your repository never leaves the machine.
- **Not an agent framework.** No MCP server, no prompt marketplace, no plugin runtime to learn.
- **Not a benchmark entry.** SWE-bench measures how well a harness fits a test set. We do not submit to it.

If you need any of those, this is the wrong tool, and we would rather you find out here than at 7am.

## shift vs alternatives

The honest version. A dozen local orchestrators already exist. The strongest is **Paradev** (formerly Superset): per-task worktree, branch, terminal, runs Claude Code / Codex / OpenCode / Gemini / Cursor Agent, plus cloud, mobile, diff viewer and PR merge. It is more complete than shift, and in most situations it is the better choice.

| | shift | Paradev | Claude Code `--worktree` | Cursor BG Agents | Devin |
|---|---|---|---|---|---|
| Where the code runs | **your machine** | local + cloud | your machine | their cloud | their cloud |
| Whose key is used | **yours** | yours | your subscription | their subscription | theirs |
| Change isolation | worktree | worktree | worktree | VM | VM |
| **USD hard breaker** | **yes** | unverified | documented to overshoot | credit-based | credit-based |
| **Stray edit ⇒ discard** | **yes** | no | no | no | no |
| **Review-priority report** | **yes** | no | no | no | no |
| Cross-harness, neutral | yes | **yes** | Claude only | own only | own only |
| Open source | MIT | MIT | partial | no | no |
| Starting price | free | free | in subscription | $20+ | subscription |

Three things we do that nobody else does: a budget ceiling that actually holds, a stray-edit gate that discards instead of warns, and a report ranked by *what deserves your review time* rather than by what was produced.

If you do not need those three, use Paradev. It is further along.

**Yes, `claude --worktree` exists now, and it is good.** It runs Claude. shift is for the night you run Claude *and* Codex, and for when the budget has to be a number, not a hope.

**What worktree is not.** Every worktree shares the same `.git` directory. An agent can write `.git/hooks/pre-commit`, and it will run as you on your next commit — our guard diffs tracked files, so `.git` is structurally invisible to it. shift does not claim to be a sandbox. It claims two narrower things: agents cannot overwrite each other's *code*, and anything outside the allowlist is *discarded*. For real isolation, use a container.

## Commands

| Command | What it does |
|---|---|
| `shift init` | Detects your harness on `PATH`, seeds the lock list, writes `.shift/config.json`. |
| `shift hire <n> --task "…"` | Plans the split, creates `n` worktrees and `n` worker briefs. Add `--dry-run` to see the split first. |
| `shift run [--detach]` | Starts workers up to `concurrency`, opens the terminal board, enforces the clock and the budget. |
| `shift ls` / `shift logs <worker>` | Worker state and streamed logs, read straight from `.shift/sessions/<id>/`. |
| `shift merge <worker…>` | Guard check → your `testCommand` → `git merge --no-ff` into `baseBranch`. |
| `shift report` | The night's bill, each worker's outcome, and how far past the ceiling you ran. |

Helpers: `shift kill <worker>`, `shift doctor`, `shift clean`. All state is plain JSON on disk — `cat` it, diff it, or reproduce a shift without shift.

## The report

This is what you read with coffee. Not a log — a shift review.

```text
┌──────────────────────────────────────────────────────────┐
│  SHIFT REPORT · 2026-11-03 · night shift · 7h 42m        │
│  4 workers · $6.17 · $1.54 per worker                    │
├──────────────────────────────────────────────────────────┤
│  worker-1  ★★★★☆  +18% cov  $1.84  clean    merge        │
│  worker-2  ★★★☆☆  +11% cov  $2.10  clean    merge        │
│  worker-3  ★☆☆☆☆  —         $0.92  3 strays fired        │
│  worker-4  ★★★★☆  +9%  cov  $1.31  clean    merge        │
├──────────────────────────────────────────────────────────┤
│  team: 42% → 63.8%   best of the night: worker-1         │
│  note: worker-3 task needs a human to re-split it        │
│  autonomy: 7h42m = 2.2× the 3.5h recommended cap         │
└──────────────────────────────────────────────────────────┘
```

Three of four branches merge for $6.17. The fourth cost $0.92 and was fired for going outside its files, and the report tells you the task — not the agent — is what needs fixing. A tool that only shows you wins is not telling you anything.

## FAQ

**Does shift call any model API?**
No. It shells out to `claude -p`, `codex`, `aider --yes-always` or `gemini -p` inside a worktree, in whatever non-interactive mode your harness exposes. Your key, your quota, your provider, your rate limits. If a harness changes its flags, you fix one preset in `.shift/config.json`.

**What happens when a worker edits a file it does not own?**
The post-run diff is checked against its allowlist. One file outside the list, or one locked file, discards the entire branch. The worker is fired, not warned.

**Can I use it on a repository that cannot be split?**
`shift hire` will stop and tell you: `not enough assignable files: 3 file(s) for 4 workers`. Four agents sharing one file is worse than one agent owning it.

**How many workers should I run?**
Four is the default. We tested 1 through 16; merge rate stops climbing well before the top, and autonomy reverses around hour 4 regardless of worker count.

**Which harnesses are supported?**
`claude`, `codex`, `aider`, `gemini` out of the box. Anything else through `agent.kind: "custom"` with `agent.bin`, `agent.extraArgs` and `agent.promptVia` in `.shift/config.json`.

## Contributing

Issues are most useful with a reproduction: your `.shift/config.json`, the `session.json`, and the worker log. PRs: one behavior per PR, tests where the behavior is testable, `npm run smoke` green. No CLA, no telemetry, no sign-up.

See [CONTRIBUTING.md](CONTRIBUTING.md) for what we will and will not merge. The short version: no runtime dependencies, no web UI, no model API calls.

## Security

shift hands coding agents full filesystem permissions and lets them run overnight. Read [SECURITY.md](SECURITY.md) before pointing it at a repository you care about.

The short version: **worktree is a change boundary, not a security boundary.** Every worktree shares the same `.git`, so an agent can write `.git/hooks` — and our guard diffs tracked files, which means `.git` is structurally invisible to it. shift guarantees two narrower things: agents cannot overwrite each other's code, and anything outside the allowlist is discarded. For real isolation, use a container.

## License

MIT — see [LICENSE](LICENSE).


---

## 你的任务

基于以上全部信息：

1. **做总规划**：决定 shift 应该做什么、不做什么、先做什么后做什么
2. **定义核心功能**：哪些是 MVP 必须的、哪些是 v2/v3
3. **设计架构**：Rust 后端的模块划分和 API 设计
4. **写前端 spec**：给 Gemini 的精确前端任务清单
5. **搜索验证**：你联网搜索确认竞品分析和市场判断是否准确

你不需要读完所有文件的每一个字。重点看：
- PART 1 的产品定义（快速理解）
- PART 2 的竞品差异化表格（知道谁做了什么）
- PART 2 的 MVP 路线图（确认顺序是否合理）
- 用户最关心的是"热度"而不是"赚钱"
- 用户说"解决不同的痛点为主"
