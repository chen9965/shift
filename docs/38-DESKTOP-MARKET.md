# 桌面 AI 工具市场调研（实抓数据）

> 抓取时间：2026-12-02。全部数据来自 GitHub API 实测。
> **核心问题：桌面形态的 AI 工具，增长天花板在哪？**

---

## 一、桌面 AI 工具的完整增长率排名

按 ★/天 排序（全部是桌面应用）：

| 项目 | ★ | 天数 | ★/天 | 技术栈 | 定位 |
|---|---|---|---|---|---|
| **openhuman** | 42,988 | 287 | **150** | **Rust + Tauri** | "Run 500 agents on a $10 VPS" |
| agent-orchestrator | 15,376 | 292 | 53 | Electron | agent fleet 管理 |
| ekko-studio | 11,852 | 235 | 50 | Vue3 + Electron | AI 工作台全家桶 |
| terax-ai | 9,506 | 225 | 42 | **Tauri（7MB）** | 轻量终端优先 dev workspace |
| opcode | 22,482 | 531 | 42 | **Tauri** | Claude Code 的 GUI |
| open-pencil | 10,257 | 278 | 37 | **Tauri** | AI 原生设计编辑器 |
| Orkas | 7,684 | 217 | 35 | 手写 HTML/CSS/JS | 桌面对 AI 团队 |
| skills-manager | 7,890 | 275 | 29 | **Tauri（Rust）** | agent skills 管理 |
| ClawX | 7,581 | 300 | 25 | TypeScript | OpenClaw 的 GUI |
| pinvou-agent | 3,049 | 131 | 23 | **Tauri** | 桌面 AI agent |
| CodePilot | 6,525 | 299 | 22 | Electron + Next | 多模型桌面客户端 |
| desktop-cc-gui | 4,639 | 302 | 15 | **Tauri 2 + React 18** | 多引擎 coding 桌面客户端 |
| nodeterm | 2,596 | 170 | 15 | TypeScript | 节点式终端管理 |
| LiveAgent | 2,286 | 192 | 12 | — | AI Agent 桌面客户端 |
| clawpanel | 2,933 | 279 | 11 | — | OpenClaw 多引擎面板 |
| claude-usage | 2,335 | 239 | 10 | Python | Claude 用量看板 |
| agent-deck | 1,345 | 364 | 4 | Go | 终端 session 管理 |

### 对比：非桌面的爆款

| 项目 | ★ | 天数 | ★/天 | 形态 |
|---|---|---|---|---|
| dsh-our-free-model | 92,024 | 68 | **1,353** | 插件 |
| ponytail | 202,679 | 172 | **1,178** | CLAUDE.md 文件 |
| HowToLiveBetter | 78,182 | 85 | **920** | 纯文档 |

---

## 二、关键结论

### 2.1 桌面形态的天花板：约 150 ★/天

- **天花板**：openhuman 150★/天（Rust + Tauri，有 Product Hunt #1）
- **优秀**：40–55★/天（agent-orchestrator / ekko / terax / opcode / open-pencil）
- **中位**：20–35★/天（Orkas / skills-manager / ClawX / CodePilot）
- **低**：10–15★/天（desktop-cc-gui / nodeterm / LiveAgent）

**爆款（非桌面）是 900–1,350★/天。桌面形态慢 6–9 倍。**

### 2.2 但 1k star 完全可达

| 按 150★/天 | 7 天 |
|---|---|
| 按 50★/天 | 20 天 |
| 按 30★/天 | 33 天 |
| 按 15★/天 | 67 天 |

**只要下限不低于 15★/天，1k star 在 2 个月内必然到达。**

### 2.3 Tauri 明显优于 Electron（数据支持）

高增长率的桌面项目里，**Tauri 占 7 个**（openhuman / terax / opcode / open-pencil / skills-manager / pinvou / desktop-cc-gui），Electron 只有 2 个（agent-orchestrator / ekko）。

而且最快的 openhuman 用的是 **Rust + Tauri**。

---

## 三、openhuman 的 6 个成功要素（最值得抄）

| 要素 | 原文 |
|---|---|
| **1. 一句话带具体数字** | "The fastest, cheapest, most efficient open-source agent harness. **Run more than 500 agents on a $10 VPS.**" |
| **2. 双形态** | "**A desktop app for people. A Rust library for developers.**" |
| **3. demo.gif 在第一屏** | `<img src="./docs/demo.gif" alt="A walkthrough of the OpenHuman desktop app" />` |
| **4. Product Hunt #1** | 两个徽章：**daily #1** + **weekly #1** |
| **5. 公开 benchmark** | 独立仓库 `openhuman-benchmarks`，badge 写着 "Public benchmarks" |
| **6. 六个社交渠道** | Docs / Rust quickstart / Benchmarks / Discussions / Discord / Reddit / X |

**最关键的两条：**
1. **数字化的承诺**（"500 agents on a $10 VPS"）—— 具体、可验证、有对比
2. **Product Hunt 是桌面应用的主渠道**，不是 HN

---

## 四、⚠️ 直接竞品：desktop-cc-gui（4,639★）

它的定位和我们几乎一样：

> **ccgui** is an open-source **multi-engine AI coding desktop client**. In plain words: it brings command-line AI coding runtimes — **Claude Code, Codex CLI, Kimi CLI, Grok CLI, Pi CLI, OMP CLI, DeepSeek Harness (DSH), Antigravity, OpenCode, Qoder, MiniMax Code** — into one graphical interface.
>
> **No more staring at a black terminal.**

- 技术栈：**Tauri 2 + React 18 + TypeScript + Rust**
- 支持 11 个引擎
- 有 Trendshift badge + AtomGit 徽章

**它已经做了 shift 想做的"统一多个 CLI 的桌面客户端"。**

但它只有 4,639★ / 302天 = **15★/天**。说明：
- 方向可行，但"统一多引擎"本身不足以爆
- shift 必须差异化：**不是"聊天 + 看终端输出"，是"派任务 + 审阅差异"**

---

## 五、Terax 的两个低成本技巧

**Terax（9,506★ / 42★/天，7MB）**

| 技巧 | 说明 |
|---|---|
| **12 种语言的 README** | 中文/西/德/法/日/韩/葡/波/俄/印尼/印地 —— 极低成本的国际化 |
| **downloads badge** | 显示真实下载量，是社会证明 |

---

## 六、对 shift 的判断

### 6.1 桌面形态是对的，但必须知道上限

- 用户明确要桌面程序 → 符合
- 桌面天花板 150★/天 → 1k star 需要 7–67 天
- **不能指望桌面形态带来爆款级增长**

### 6.2 必须做的三件事

| # | 做什么 | 依据 |
|---|---|---|
| 1 | **一句话带具体数字** | openhuman 的 "500 agents on a $10 VPS"。shift 需要类似的可验证承诺 |
| 2 | **Product Hunt 发布** | 桌面应用的主渠道。openhuman 拿到 daily + weekly #1 |
| 3 | **双形态** | "desktop app for people + CLI/library for developers" |

### 6.3 shift 的差异化定位（避开 desktop-cc-gui）

| | desktop-cc-gui | shift |
|---|---|---|
| 交互 | 和 AI 聊天 | **派任务给团队** |
| 输出 | 看终端流式输出 | **审阅逐文件差异** |
| 核心 | 统一 11 个引擎 | **统一 + 任务闭环 + 影响分析** |
| 一句话 | "No more staring at a black terminal" | **待定，需要比这个更强的承诺** |

### 6.4 一句话定位的候选（需要带数字）

参考 openhuman 的结构 "Run more than 500 agents on a $10 VPS"：

| 候选 | 问题 |
|---|---|
| "Ship agent code you actually reviewed — every diff, every file, in one desktop app" | 没有数字 |
| "Your agent team, on your desktop. Every change reviewed before it lands." | 没有数字 |
| **"See every file your agent touched. Approve each one. In one desktop app."** | 没有数字 |
| **"One desktop app. Your agent team. 100% of your diffs reviewed."** | 有数字但可能做不到 |

**这个问题需要单独解决 —— 定位还没有定下来。**

---

## 七、下一步

1. **定位必须先定**（带数字、可验证、和 desktop-cc-gui 不同）
2. Product Hunt 发布是必须的渠道
3. Tauri 技术选型被数据支持（7/9 高增长桌面项目用 Tauri）
4. demo.gif 必须在第一屏

---

## 八、★★★ 关键发现：openbot（最直接的竞品 + 最大的机会）

### 数据

| 项 | 值 |
|---|---|
| 仓库 | `nightly-labs/openbot` |
| Star | **13,483** |
| 创建 | 2026-08（113 天） |
| **增长率** | **120 ★/天**（桌面形态第二名） |
| 许可 | PolyForm Noncommercial 1.0.0（**非商业**） |
| 定位 | "A local-first desktop workspace for **persistent AI teammates**" |

### 它已经做了 shift 想要的一切

- 支持 **12 个引擎**：Codex App Server / Claude Code / Grok CLI / OpenCode / Gemini / Cursor CLI / Cline CLI / Kimi Code CLI / Devin CLI / GitHub Copilot CLI / Mistral Vibe / Hermes
- 每个 agent 独立工作区和会话
- **agent 到 agent 消息**、回复、反应、图片、文件传输
- 共享桌面频道聊天（一个任务所有者、显式委派、共享历史、Stop/Resume/Reassign/Archive/Restore）
- **持久内嵌浏览器**（agent 能打开、检查、控制）
- FIFO 消息队列（暂停/恢复/取消/崩溃安全持久化）
- 每 agent 上下文监控 + 自动压缩
- Per-agent 模型/推理/配置文件/通知/浏览器/面板状态
- 每天发版

### ★ 但它有一个写明在 README 顶部的致命弱点

原文（README 的 WARNING 块）：

> **Agents run with `danger-full-access` and `approvalPolicy: never`. They can read and modify files, run commands, use the network, and control the embedded browser without per-action confirmations after the explicit first-launch consent.**
>
> **Run only agents and tasks you trust, keep backups.**

**翻译：所有 agent 全权限运行，从不请求批准。它们可以读、改你的文件，跑命令，访问网络，控制浏览器 —— 只要首次启动时同意一次。**

### 这就是 shift 的全部机会

| | openbot | shift |
|---|---|---|
| 引擎 | 12 个 ✓ | 少而精（M1 一个） |
| 持久 agent | ✓ | ✓ |
| agent 互通 | ✓ | M3 |
| 内嵌浏览器 | ✓ | 不做 |
| **文件改动** | **直接改，不确认** | **每个改动等用户批准** |
| **差异审阅** | 无 | **逐文件 diff + 显式应用** |
| **影响分析** | 无 | M2 |
| **跨模型验证** | 无 | M3 |
| 安全模型 | "只跑你信任的" | **技术上强制** |

### 定位（这是目前最强的候选）

> **openbot: agents run with full access, no confirmations.**
> **shift: every file change waits for your approval.**

或更短：

> **Your AI teammates. Every change approved by you.**

或带数字（学 openhuman 的结构）：

> **13,483 people starred a desktop app that lets agents edit files without asking. shift asks. Every time.**

**最后这个极强** —— 它直接引用了竞品的真实 star 数，制造对比和话题性。

### 为什么这个定位能火

1. **有明确的敌人**（openbot 的 danger-full-access）
2. **有具体的行为差异**（每个改动要批准）
3. **有安全感**（不是"信任"，是"技术上强制"）
4. **可验证**（用户可以自己对比）
5. **HN 会讨论** —— 安全 vs 便利是这个圈子永恒的话题

---

## 九、修正后的桌面形态天花板

我之前的判断（150★/天）低估了。补充数据：

| 项目 | ★ | 天数 | ★/天 | 定位 |
|---|---|---|---|---|
| **openhuman** | 42,988 | 287 | **150** | "500 agents on a $10 VPS" |
| **openbot** | 13,483 | 113 | **120** | "persistent AI teammates" |
| **vercel-labs/agent-desktop** | 27,727 | 286 | **97** | Vercel 官方，computer use |
| bytedance/UI-TARS-desktop | 39,596 | 682 | 58 | 字节官方，多模态 agent |
| agent-orchestrator | 15,376 | 292 | 53 | agent fleet 管理 |
| ekko-studio | 11,852 | 235 | 50 | AI 工作台 |
| holaOS | 11,326 | 255 | 44 | agentic workspace |
| terax-ai | 9,506 | 225 | 42 | 7MB 终端优先 |
| opcode | 22,482 | 531 | 42 | Claude Code GUI |
| open-pencil | 10,257 | 278 | 37 | AI 设计编辑器 |

**修正结论：桌面形态有 4 个项目超过 90★/天，天花板约 150★/天。**

1k star 的时间：
- 按 120★/天：**8 天**
- 按 90★/天：**11 天**
- 按 50★/天：20 天
- 按 20★/天：50 天

**桌面形态完全够用。**

---

## 十、最终判断

### 桌面是对的 ✓

- 有 4 个项目证明 >90★/天 可达
- Tauri 被数据支持（7/9 高增长项目用 Tauri）

### 但必须有一个明确的敌人

openbot 是现成的靶子：**"persistent AI teammates, full access, no confirmations"**

shift = **同样的能力，但每个改动等你批准。**

这是产品差异化 + 热度来源 + 安全叙事的三合一。
