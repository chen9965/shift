# GPT BRIEFING — shift 项目完整上下文

> 早期历史稿。Node 后端、Electron 桌面和现行责任分工见[开发计划](docs/47-DEVELOPMENT-PLAN.md)。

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
