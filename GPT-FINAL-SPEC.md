# shift — FINAL PRODUCT SPEC（给 GPT 的完整规划输入）

> 历史规格原稿。当前采用 Electron、Node 和 Vue，产品范围、责任分工与排期见[开发总计划](docs/47-DEVELOPMENT-PLAN.md)。

> **你是这个项目的总架构师。请基于以下信息做完整的总规划，包括：功能优先级、模块划分、API 设计、数据库 schema、前端组件树、技术细节、以及你的搜索验证。**
>
> 产品名：shift
> 目标：GitHub star 最大化（先 1k，最终超越 10k）
> 团队：GPT（Rust 后端 + 总规划）、Gemini（Vue 3 前端）、GLM（数据采集 + 辅助）

---

## 1. 产品定义（不可修改）

**shift 是一个桌面 Agent Harness + 辅助工具层。**

### 身份 A：独立 Harness（主功能）

用户直接在 shift 里跟 AI 对话干活。shift 自己就是 harness（像 Codex CLI / Claude Code / DeepSeek Harness 一样），不是任何已有工具的插件。

核心体验：
- 打开 shift → 看到你的 agent 团队（4 个角色卡片，实时进度/对话/花费）
- 点"新建任务" → 输入描述 → shift 自动拆分 → 分配给不同模型的 worker → 并行执行
- 实时看进度 → 对话泡泡（agent 用人话告诉你它在干什么）→ 影响图
- 完成后点"合并" → complete 自动修复漏改 → verify 交叉验证 → done
- 夜班模式 → 晚上跑 agent，早上看报告

### 身份 B：辅助层（独立有用的功能）

即使用户用自己的 Codex/Claude Code 干活（不用 shift 的主 harness），shift 的辅助功能也独立有用：

| 辅助功能 | 做什么 | 为什么有用 |
|---|---|---|
| `complete` | 分析 agent 的 diff → 找出受影响的关联文件 → 自动修复 | agent 改代码漏改测试/文档是每天发生的痛点，最大竞品 jcci 只有 347★ 且只做 Java |
| `verify` | 把 diff 发给不同模型的 agent 交叉验证（盲审） | agent 自己验证自己 = 偏见。跨模型验证 = 客观 |
| `stats` | 读取所有 harness 的日志，统一统计 | 用户现在需要在每个工具里分别看数据 |
| `wrapped` | 生成可分享的 agent 战绩卡 | 类似 Spotify Wrapped / GitHub Wrapped，社交传播 |

### 核心卖点（一句话）

> **ccusage 告诉你花了多少钱。Paradev 让你并行干活。octopus 帮你验证。**
> **shift 把所有这些放在一个好看的地方，加上角色、对话、影响分析和自动修复。**

---

## 2. 用户痛点（HN 原话支撑，不是编造的）

| # | 痛点 | HN 原话 | item id |
|---|---|---|---|
| 1 | 看不见 agent 在干什么 | "I kept losing track of which agent was doing what" | 50499369 |
| 2 | agent 说做完了但没做完 | "I am fed up of getting gaslit by coding assistants" | - |
| 3 | agent 改代码漏改关联文件 | "agents missed things spread over several PRs" | 50221711 |
| 4 | 花了多少钱不知道值不值 | "Token usage can get expensive fast" | - |
| 5 | 不敢信 agent 的产出 | "My strategy is to not read any agent code" | 49076149 |

---

## 3. 竞品格局（61 个 500+★ 项目已调研）

### 已被占领的（shift 不重复做）

| 方向 | 霸主 | Star | shift 的关系 |
|---|---|---|---|
| token 统计 | ccusage | 19,683 | shift stats 包含它但不做纯统计 |
| 编排框架 | agent-orchestrator | 15,352 | 参考设计但不做编排 DSL |
| 桌面客户端 | CodePilot / Orkas / ClawX | 6.5-7.8k | shift 有自己的 harness + 可视化 |
| 共识验证 | claude-octopus | 4,522 | shift verify 参考它的 consensus gate 但内置 |
| 监控 TUI | abtop | 3,891 | shift dashboard 是 web 版 + 角色化 |
| 三省六部 | edict | 17,143 | 参考角色系统设计但不做编排框架 |
| skills 打包 | mattpocock/skills | 336,883 | 参考 README 设计但不是纯 skills |
| 省token | ponytail | 202,679 | 参考人格化设计 |

### 空白缝隙（shift 要占的）

1. **影响分析 + 自动修复** — 最大竞品 jcci 只有 347★ 且只做 Java。没有人做跨语言的自动修复。
2. **角色化 + 对话泡泡 + 好看可视化** — edict 有角色但 UI 是宫廷风 web-only。ekko 有好看前端但没角色。agentpet 有宠物但只有文字。shift 同时做。
3. **成功率/任务完成度统计** — ccusage/tokscale 只做 token/花费。没有一家做"任务完成了多少、成功率多少"。
4. **一个工具 = harness + 辅助功能** — 用户目前需要装 Codex + ccusage + octopus + abtop + jcci = 5 个工具。shift 一个全包。

---

## 4. 技术栈（已确定）

| 层 | 技术 | 谁写 |
|---|---|---|
| 桌面壳 | Tauri 2.x | GPT |
| 后端引擎 | Rust | GPT |
| 前端 | Vue 3 + TypeScript + Tailwind CSS | Gemini |
| 状态管理 | Pinia | Gemini |
| 图表 | D3.js | Gemini |
| 数据库 | SQLite (rusqlite) | GPT |
| 实时通信 | WebSocket (tokio-tungstenite) | GPT |

### 为什么 Tauri 不用 Electron

- 包体积 20MB vs 1GB（-95%）
- 内存 80-230MB vs 250-450MB（-60%）
- 5/5 模型（号池验证）一致推荐
- 但第一版先用 localhost web dashboard 起步（更快的 MVP），桌面壳后续加

---

## 5. 底层引擎（Rust 模块设计参考）

```
shift/
├── src-tauri/                # Rust 核心
│   ├── harness/              # 统一 harness 接口
│   │   ├── mod.rs            # trait Harness { execute(), logs(), status(), cost() }
│   │   ├── claude.rs         # Claude Code adapter
│   │   ├── codex.rs          # Codex adapter
│   │   ├── gemini.rs         # Gemini CLI adapter
│   │   ├── openai_compat.rs  # OpenAI 兼容 API（号池/自定义 endpoint）
│   │   └── router.rs         # 智能路由：按配额/成本/能力自动选择模型
│   ├── impact/               # 影响分析引擎
│   │   ├── parser.rs         # tree-sitter 多语言 AST 解析
│   │   ├── depgraph.rs       # import/export 依赖图
│   │   └── fixer.rs          # 自动修复：调 agent 修复漏改的文件
│   ├── parallel/             # 并行引擎
│   │   ├── worktree.rs       # git worktree 管理
│   │   ├── splitter.rs       # 任务拆分
│   │   └── merger.rs         # 合并（冲突检测/自动解决）
│   ├── verify/               # 验证引擎
│   │   ├── dispatch.rs       # 把 diff 发给不同模型
│   │   ├── consensus.rs      # 共识聚合
│   │   └── gate.rs           # PASS/BLOCKED gate
│   ├── stats/                # 统计引擎
│   ├── ws/                   # WebSocket 服务器
│   └── tray.rs               # 系统托盘
├── ui/                       # Vue 3 前端
│   ├── views/                # Dashboard/AgentDetail/Stats/Settings
│   ├── components/           # AgentCard/SpeechBubble/ImpactMap/...
│   └── stores/               # Pinia
└── cli/                      # Node.js CLI 入口（npx shift 启动 web）
```

---

## 6. 角色系统设计

```json
// .shift/roster.json
{
  "workers": [
    {
      "id": "rusty",
      "name": "Rusty",
      "emoji": "🔧",
      "personality": "老扳手：话少，commit 多",
      "model": "claude-sonnet-4",
      "harness": "claude",
      "specialties": ["refactoring", "backend"],
      "permissions": { "canEdit": ["src/**"], "cannotEdit": ["*.md"] },
      "budgetPerTask": 5.00,
      "stats": { "tasks": 347, "successRate": 0.87, "totalCost": 23.45 }
    },
    {
      "id": "ada",
      "name": "Ada",
      "emoji": "🧪",
      "personality": "测试狂：没测试覆盖的代码不认",
      "model": "gpt-4o",
      "harness": "codex",
      "specialties": ["testing", "quality"],
      ...
    }
  ]
}
```

---

## 7. Dashboard 视觉设计

参考：Linear.app 的质感 + Gemini 的排版 + 游戏的信息密度

- 暗色主题：#0A0A0B 背景 + #F5A524 amber accent
- 4 个 agent 卡片（2x2 grid）：头像/进度条/当前动作/对话泡泡/成本
- 影响图：D3.js 依赖图（改了这个文件 → 哪些文件受影响 → 修复状态颜色）
- 验证面板：共识报告（N/M 同意 → PASS/BLOCKED）
- 底部统计栏：任务数/成功率/花费/悬崖倒计时
- 夜班模式：深色加剧 + zzZ 气泡 + 早上报告卡

参考文件：`proto/dashboard-premium.html`（16.6 KB，已生成的 HTML mockup）

---

## 8. 你的搜索验证任务

请搜索以下内容来验证我的判断：

1. 搜索 "agent complete" / "impact analysis auto fix" / "agent completeness" — 确认没有大竞品在做影响分析+自动修复
2. 搜索 "agent harness desktop" / "agent IDE" / "coding agent desktop app" — 确认桌面 harness 的竞争格局
3. 搜索 "agent persona dashboard" / "agent role visualization" — 确认角色化可视化没人做好
4. 搜索 "Tauri agent" / "Tauri desktop AI" — 看有没有人在用 Tauri 做 agent 工具

如果搜索结果推翻了我的任何判断，请指出并调整方案。

---

## 9. 你的输出（总规划）

请输出：

1. **功能优先级矩阵**：哪些功能是 v0.1 必须的，哪些是 v0.2/v0.3
2. **模块划分**：Rust crate 结构和每个模块的 API 设计
3. **数据库 schema**：SQLite 表结构
4. **IPC 协议**：Tauri 前后端通信的事件定义
5. **前端组件树**：Vue 3 组件层级
6. **时间线**：每个模块的预估工作量
7. **风险清单**：你认为最大的技术/产品风险
8. **搜索补充**：你联网搜索发现的额外竞品/机会

