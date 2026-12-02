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
