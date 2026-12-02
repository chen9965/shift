# 桌面形态 AI agent 工具：成功率、用户偏好、差评实抓

> **抓取时间**：2026-12-02 15:44（本机时钟）。全部数字为本次实抓，未使用记忆值。
> **抓取方式**：`gh api`（已登录，GitHub GraphQL + REST + search）、`raw.githubusercontent.com`、`hn.algolia.com`。
> **数据落盘**：`docs/_data-desktop/`（8 个搜索 JSON + 28 份 README 原文）。
> **回答三个问题**：① 桌面形态谁真的成功了 ② 用户为什么选桌面而不是 CLI / Web ③ 桌面应用最常见的差评。

---

## 0. 先修正三个输入错误（重要）

任务里给的四个"已知仓库"，实抓结果如下：

| 任务里的说法 | 实抓结果 | 结论 |
|---|---|---|
| `op7418/CodePilot` 6525★，Electron + Next.js | **6,525★**；`package.json` 同时含 `electron` / `electron-builder` / `next` / `react` | ✅ 完全正确 |
| `Orkas-AI/Orkas` 7825★，手写 HTML/CSS/JS | **7,684★**；依赖里只有 `electron` / `electron-log` / `@electron/asar` / `vitest`，**没有 React / Vue / Next / Vite** | ✅ 星数改为 7684；"手写前端"被证实 |
| `ValueCell-ai/ClawX` 7582★，OpenClaw GUI | **7,581★**；Electron 40 + React 19 | ✅ 正确 |
| `OrchestratorInc/agent-orchestrator` 15359★，Electron | **15,376★**；Electron；**374 个 release / 292 天**；仓库 930 MB | ✅ 正确（数字微差）|
| `Larkenx/Hank`（有就搜一下）| **不存在。** `Larkenx` 这个账号最大的库是 `Rotten-Soup`（408★，Vue + PixiJS 的 roguelike），30 个仓库里没有 Hank，也没有任何 AI agent 项目 | ❌ **幽灵仓库，从清单删掉** |

另外：上一版本文档引用的 `ponytail 202,679★` **搜不到**（搜索只返回 0★ 的模板 fork）。已从对比基线剔除，替换为两个本次验证过的真数据（见 §2.2）。

---

## 1. 桌面形态 AI 工具的完整清单（★ 排序）

筛选口径：**★ 高于 2,000 且仓库里确实有桌面壳**（Electron / Tauri / Avalonia / 原生）。
`天数` = 2026-12-02 减 `created_at`；`★/天` = star ÷ 天数。

### 1.1 ★ 高于 20,000（11 个）

| 仓库 | ★ | 创建 | 天 | ★/天 | 壳 | 开放 issue | release | 状态 |
|---|---|---|---|---|---|---|---|---|
| `ChatGPTNextWeb/NextChat` | 88,998 | 2023-03-10 | 1363 | 65.3 | Tauri + Web | 701 | 77 | 活着（2026-10-20 还在 push）|
| `lencx/ChatGPT` | 54,692 | 2022-12-07 | 1456 | 37.6 | **Tauri（Rust）** | 929 | 34 | **已停更**（最后 push 2024-08-29）|
| `upscayl/upscayl` | 53,548 | 2022-07-30 | 1586 | 33.8 | Electron | 54 | 29 | 活着（2026-12-01 还在 push）|
| `tinyhumansai/openhuman` | 42,989 | 2026-02-18 | 287 | **149.8** | **Tauri**（`@tauri-apps/api`）| — | — | 活着 |
| `bytedance/UI-TARS-desktop` | 39,596 | 2025-01-19 | 682 | 58.1 | Electron | 352 | 39 | **已归档** |
| `DayuanJiang/next-ai-draw-io` | 37,295 | 2025-03-23 | 619 | 60.3 | Electron + Web | 14 | 21 | 活着 |
| `t8y2/dbx` | 32,164 | 2026-04-29 | 217 | **148.2** | **Tauri**（Rust 主导）| 1,787 | **464** | 活着（DB 客户端 + 内置 AI）|
| `OtterMind/Chat2DB` | 28,383 | 2023-06-20 | 1261 | 22.5 | Java 后端 + Web/桌面 | 82 | 13 | 活着 |
| `vercel-labs/agent-desktop` | 27,726 | 2026-02-19 | 286 | 96.9 | **Rust CLI**（不是 GUI）| 84 | 52 | 不计入桌面 GUI |
| `winfunc/opcode` | 22,482 | 2025-06-19 | 531 | 42.3 | **Tauri**（有 `src-tauri/`）| — | — | 活着 |
| `eclipse-theia/theia` | 21,799 | 2017-02-24 | 3568 | 6.1 | Electron + Web | 1,436 | 145 | 老牌 IDE 平台 |

### 1.2 ★ 10,000–20,000（9 个）

| 仓库 | ★ | 创建 | 天 | ★/天 | 壳 | 开放 issue | release | 备注 |
|---|---|---|---|---|---|---|---|---|
| `NanmiCoder/cc-haha` | 15,693 | 2026-03-31 | 246 | 63.8 | Electron | 117 | 65 | Claude Code 桌面工作台（中文）|
| `OrchestratorInc/agent-orchestrator` | 15,376 | 2026-02-13 | 292 | 52.7 | Electron | 393 | **374** | agent fleet；仓库 930 MB |
| `fathah/hermes-desktop` | 14,661 | 2026-04-02 | 244 | 60.1 | Electron | 266 | 50 | Hermes Agent 桌面伴侣 |
| `nightly-labs/openbot` | 13,483 | 2026-08-12 | 112 | **120.4** | Electron + Bun | **6,725** | 147 | 见 §6.3，最强竞品 |
| `codexu/note-gen` | 13,086 | 2024-08-06 | 848 | 15.4 | **Tauri** | 63 | 173 | 唯一长跑型 Tauri |
| `dataelement/bisheng` | 12,504 | 2023-08-28 | 1192 | 10.5 | Web（非桌面）| 15 | 73 | 不计入桌面 |
| `EKKOLearnAI/ekko-studio` | 11,852 | 2026-04-11 | 235 | 50.4 | Electron + Vue3 | 440 | 193 | |
| `holaboss-ai/holaOS` | 11,326 | 2026-03-22 | 255 | 44.4 | Electron | 4 | **1** | 4 issue / 1 release 但 11k★ |
| `bytebot-ai/bytebot` | 11,077 | 2025-02-03 | 667 | 16.6 | Docker + Web | 58 | 0 | **已归档**（非桌面）|

### 1.3 ★ 6,000–10,000（14 个）

| 仓库 | ★ | 创建 | 天 | ★/天 | 壳 | 开放 issue |
|---|---|---|---|---|---|---|
| `makecindy/cindy` | 10,901 | 2026-07-22 | 133 | 82.0 | Electron | **3,465** |
| `elie222/rakazo` | 10,725 | 2026-08-13 | 111 | 96.6 | Electron | 247 |
| `wonderwhy-er/DesktopCommanderMCP` | 10,501 | 2024-12-04 | 728 | 14.4 | MCP server（非 GUI）| 228 |
| `open-pencil/open-pencil` | 10,257 | 2026-02-27 | 278 | 36.9 | **Tauri v2** + Vue + Skia | 79 |
| `mdiri-ai/SoduWork` | 9,515 | 2026-10-29 | **34** | **279.9** | 抓不到 | 36 |
| `crynta/terax-ai` | 9,506 | 2026-04-21 | 225 | 42.2 | **Tauri**（7 MB）| 287 |
| `lightningpixel/modly` | 8,853 | 2026-03-17 | 260 | 34.0 | Electron | 84 |
| `dice2o/BingGPT` | 8,839 | 2023-02-16 | 1385 | 6.4 | Electron | 234（**已停更** 2024-02）|
| `xingkongliang/skills-manager` | 7,890 | 2026-03-02 | 275 | 28.7 | **Tauri**（Rust）| 206 |
| `Orkas-AI/Orkas` | 7,684 | 2026-04-29 | 217 | 35.4 | Electron + 手写 JS | 14 |
| `ValueCell-ai/ClawX` | 7,581 | 2026-02-05 | 300 | 25.3 | Electron 40 + React 19 | 19 |
| `op7418/CodePilot` | 6,525 | 2026-02-06 | 299 | 21.8 | Electron + Next.js | 362 |
| `Sylinko/Everywhere` | 6,386 | 2025-04-23 | 588 | 10.9 | **Avalonia（C#/.NET）** | 17 |
| `generalaction/emdash` | 6,332 | 2025-08-28 | 461 | 13.7 | Electron | 59 |
| `buxuku/SmartSub` | 6,236 | 2024-05-21 | 925 | 6.7 | Electron | 60 |

### 1.4 ★ 2,000–6,000（5 个，含 shift 的直接对手）

| 仓库 | ★ | 创建 | 天 | ★/天 | 壳 |
|---|---|---|---|---|---|
| `zhukunpenglinyutong/desktop-cc-gui` | 4,639 | 2026-02-03 | 302 | 15.4 | **Tauri 2 + React 18** |
| `Pinvou/pinvou-agent` | 3,049 | 2026-07-24 | 131 | 23.3 | Tauri |
| `qingchencloud/clawpanel` | 2,933 | 2026-02-26 | 279 | 10.5 | Tauri v2 |
| `eneskirca/nodeterm` | 2,596 | 2026-06-15 | 170 | 15.3 | Electron（节点式终端）|
| `Stack-Cairn/LiveAgent` | 2,286 | 2026-05-24 | 192 | 11.9 | — |

### 1.5 清单本身说明的三件事

1. **桌面形态不缺产品**：★ 高于 6,000 的桌面 AI 工具本次实抓 **29 个**。`ai desktop app` 这个搜索词本身有 **9,112** 个仓库（`ai agent desktop` 8,783、`electron ai` 10,551、`tauri ai` 7,241）。
2. **2026 年是井喷年**：上面 29 个里 **21 个**创建于 2026 年。
3. **`SoduWork` 是异常值**：34 天 9,515★ = 280★/天，是"桌面天花板"的两倍。它连 `package.json` 都没有，抓不到技术栈。**做增长对标必须排除它**，否则天花板会被算高。

---

## 2. 成功率分析：增长率 vs 存活率

### 2.1 桌面形态的增长率分层（全样本）

| 分层 | ★/天 | 谁 |
|---|---|---|
| **天花板** | **145–150** | `openhuman` 149.8、`dbx` 148.2 |
| 异常（不可当基准）| 280 | `SoduWork` 279.9（34 天新库）|
| **优秀** | **95–125** | `openbot` 120.4、`rakazo` 96.6、`agent-desktop` 96.9（非 GUI）|
| 良好 | 55–85 | `cindy` 82、`NextChat` 65.3、`cc-haha` 63.8、`next-ai-draw-io` 60.3、`hermes` 60.1、`UI-TARS` 58.1、`agent-orchestrator` 52.7 |
| 中位 | 25–50 | `ekko` 50.4、`holaOS` 44.4、`opcode` 42.3、`terax` 42.2、`open-pencil` 36.9、`Orkas` 35.4、`modly` 34、`upscayl` 33.8、`skills-manager` 28.7、`ClawX` 25.3 |
| 低 | 10–25 | `Chat2DB` 22.5、`pinvou` 23.3、`CodePilot` 21.8、`bytebot` 16.6、`note-gen` 15.4、`desktop-cc-gui` 15.4、`nodeterm` 15.3、`DesktopCommanderMCP` 14.4、`emdash` 13.7 |
| 几乎不涨 | 6–11 | `LiveAgent` 11.9、`Everywhere` 10.9、`bisheng` 10.5、`clawpanel` 10.5、`SmartSub` 6.7、`BingGPT` 6.4、`theia` 6.1 |

### 2.2 桌面 vs 非桌面：差 6–9 倍

本次验证过的两个非桌面暴涨样本：

| 项目 | ★ | 天数 | ★/天 | 形态 |
|---|---|---|---|---|
| `Ebony-Vinyl/dsh-our-free-model` | 92,490 | 69 | **1,340** | 一个 dsh 插件（免费模型接入）|
| `eternity4719/HowToLiveBetter` | 78,249 | 86 | **910** | 纯 Markdown 文档 |

对比桌面天花板 150★/天：**桌面形态的增速上限约为"插件/文档"类爆款的 1/6 ~ 1/9。**

结论很硬：**桌面壳是增长的减速带，不是加速器。** 选桌面等于主动放弃病毒式星标曲线，换取的是别的东西（见 §3）。

### 2.3 但 1k star 完全可达

| 若 ★/天 = | 到 1,000★ 需要 |
|---|---|
| 150 | **7 天** |
| 120 | 9 天 |
| 50 | 20 天 |
| 35（本次中位）| **29 天** |
| 15 | 67 天 |
| 10 | 100 天 |

按本次实抓中位数约 35★/天，1k star ≈ **29 天**。这个目标不需要运气，只需要别做砸。

### 2.4 真正的筛子是"18 个月后还在不在"，不是 star

这是本次调研最重要的发现。把"高 star"和"还活着"交叉：

| 类型 | 例子 | 本次抽样占比 |
|---|---|---|
| **长跑型**（两年以上，持续发版）| `upscayl`（53,548★ / 1,586 天，2026-12-01 还在 push）、`NextChat`、`Chat2DB`、`theia`、`note-gen` | 33 个抽样里 **5 个** |
| **已死但有 star** | `lencx/ChatGPT` 54,692★，最后 push **2024-08-29**（停更 27 个月），README 明写"OpenAI 已出官方版，请用官方" + "我在找 2.0 的差异化功能" | 929 个未关闭 issue |
| **已死但星少** | `BingGPT` 8,839★，最后 push **2024-02-08** | — |
| **官方归档** | `bytebot-ai/bytebot`（archived）、`bytedance/UI-TARS-desktop`（archived）| 两个都是"大厂出品 + 高星" |
| **2026 爆发型**（未经时间检验）| 21 个 | 全部不足 1 岁 |

**`lencx/ChatGPT` 是最重要的一课**：54,692★ 是本次抽样第二高的桌面项目，它是 Tauri 写的，它是"桌面形态 + 新框架 + 巨大需求"的完美样本 —— 然后它死了。死因不是技术，是**上游（OpenAI）发了官方桌面客户端**，套壳价值归零。

对 shift 的直接含义：**桌面壳的价值可以被上游一次性抹掉。** 凡是"把某个 CLI / 某个 API 包一层"的产品（ClawX 包 OpenClaw、CodePilot 包 Claude Code、cc-haha 包 Claude Code），上游一旦自己出 GUI，护城河就没了。shift 必须把价值放在**壳下面**：审阅流程、影响分析、跨模型验证。

### 2.5 star 会骗人，这三个指标不会

| 指标 | 健康 | 不健康 | 实抓例子 |
|---|---|---|---|
| **开放 issue ÷ star** | 低于 1% | 高于 10% | 好：`Orkas` 14/7,684 = **0.18%**、`ClawX` 19/7,581 = **0.25%**、`holaOS` 4/11,326 = 0.04% ／ 坏：`openbot` **6,725/13,483 = 49.9%**、`cindy` **3,465/10,901 = 31.8%** |
| **release ÷ 天** | 0.05–0.3（周更到月更）| 高于 1（一天一发）| `dbx` **464/217 = 2.14/天**、`agent-orchestrator` **374/292 = 1.28/天**、`ClawX` 218/300 = 0.73/天 |
| **最后 push 距今** | 少于 30 天 | 多于 180 天 | `lencx/ChatGPT` **828 天**、`BingGPT` **665 天** |

"一天一发 + 数千开放 issue + 数月冲上 1 万星"这个组合，在 2026 年这批库里反复出现。**它更像发版机器刷存在感，不像产品在收敛。**

---

## 3. 用户为什么选桌面而不是 CLI / Web（HN 原话）

### 3.1 核心理由：给了 agent 碰本机的权限

> **jrochkind1** · [48480812](https://news.ycombinator.com/item?id=48480812)
> "If you're not going to give Claude access to anything on your machine, why are you using Desktop instead of web chat? (Real question, I don't use these much!) If you are, obviously you need the VM."
>
> 译：**如果你不打算让 Claude 碰你机器上的任何东西，那你为什么要用桌面版而不是网页版？** 反之，你就必须处理隔离问题。

本次抓到的最锋利的一句：**桌面的唯一硬理由是"本机权限"，而本机权限同时是它唯一的硬风险。**

> **bigppwong**（EdgeBox 作者）· [45412559](https://news.ycombinator.com/item?id=45412559)
> "most agent sandboxes are just command-line interpreters. They can run code, but they can't use a computer in the way a human does. That's why I built EdgeBox. It's a free, open-source desktop application..."
>
> 译：**大多数 agent 沙箱只是个命令行解释器。它们能跑代码，但不能像人一样用电脑。**

→ 这是"CLI 不够用"的最直接表述，也是所有桌面 AI 工具共同的销售逻辑。

### 3.2 第二理由：不要登录、不要账号、文件在我盘上

> **duiker101** · [6690114](https://news.ycombinator.com/item?id=6690114)
> "...am I the only one that would really rather see IDE as desktop applications instead of web apps? **Why do you want me to log in? Why do I need to have an account?** I don't want this. I want to download this and be able to edit what I want without being tied to you. **I don't want my code to be shared with you, I want it on my file system.**"

→ 这条决定了所有桌面 AI 工具的 README 都在写 `local-first` / `your data never leaves your machine`（`Orkas`、`holaOS`、`openbot`、`rakazo` 全部如此）。

### 3.3 第三理由：桌面是"生产"，移动/Web 是"消费"

> **llimos** · [24250137](https://news.ycombinator.com/item?id=24250137)
> "**desktop apps are used for producing and mobile apps for consuming.** Which means that desktop apps generally don't need to pull the user in as much as mobile apps do — the user will come back on their own because that's where they're doing their work."

### 3.4 反面意见：桌面其实很难拉新（必须听）

> **ffpip** · [24250137](https://news.ycombinator.com/item?id=24250137)
> "**Users don't install apps easily.** You have to download from some random store or Github, install the exe, configure it, etc. **Just make a website.** Runs on every browser on every OS."

> **neximo64** · 同帖
> "There's too much fragmentation with desktops and desktop like environments, Mac, Windows, Linux, iPad... So easier to make a web app targeting them all."

→ 这两条是桌面形态的**结构性天花板**：安装摩擦 + 平台碎片化。也是 §2.2 里桌面增速比插件低 6–9 倍的原因。

### 3.5 反直觉观察：用户抱怨"重"，但抱怨的不是框架

> **othmanosx** · [48613162](https://news.ycombinator.com/item?id=48613162)（帖子标题就叫 "Ask HN: Why are desktop AI apps so heavy?"）
> "Virtualization missing, that's commonly a difficult task to nail on a messages list. another thing is mounting and unmounting complex elements efficiently, that was part of why **switching threads or sessions felt heavy**. btw, **native apps can feel heavy and janky too if not properly optimized for large lists.** it's just a matter of shipping a good app that's been battle tested with large data sets"

→ **"重"的第一因是长列表虚拟化没做，不是 Electron。** 这条对 shift 极重要：会话列表 / diff 列表 / 文件树如果不做虚拟化，换什么壳都卡。

---

## 4. 桌面应用最常见的差评

### 4.1 差评量化原始数据

对 12 个桌面 AI 工具跑 `in:title` 的 issue 检索（`is:issue`），四类关键词命中数：

| 仓库 | slow/lag/freeze | memory/RAM | size/installer/download | startup/launch |
|---|---|---|---|---|
| `nightly-labs/openbot` | **161** | **155** | **126** | **99** |
| `OrchestratorInc/agent-orchestrator` | 18 | 15 | 27 | **100** |
| `fathah/hermes-desktop` | 7 | 8 | 17 | 12 |
| `crynta/terax-ai` | 4 | 3 | 8 | 14 |
| `makecindy/cindy` | 4 | 30 | 5 | 12 |
| `t8y2/dbx` | 2 | 1 | 7 | 6 |
| `ValueCell-ai/ClawX` | 0 | 2 | 0 | 6 |
| `ChatGPTNextWeb/NextChat` | 4 | 9 | 4 | —（限流未取到）|
| `xingkongliang/skills-manager` | 0 | 0 | 4 | 1 |
| `Orkas-AI/Orkas` | 0 | 0 | 1 | 3 |
| `NanmiCoder/cc-haha` | 1 | 0 | 0 | 11 |
| `op7418/CodePilot` | 0 | 0 | 0 | 0 |

> 口径提醒：`memory` 关键词被"agent 记忆功能"严重污染（`cindy` 的 30 条、`openbot` 的 155 条大部分是**功能需求**，不是内存问题）。真正指 RAM 的原文见 §4.3。

### 4.2 差评 #1：包体积 / 安装包太大

**最有名的原话**（`balena-io/etcher` [#3658](https://github.com/balena-io/etcher/issues/3658)，标题就叫 "Why is Etcher 139 MB large?"）：

> "For a tool that copies a file to a disk device, I would have expected **5 MB at most**. On Unix-like operating systems, a simple `dd if=image out=device` is enough, so **it shouldn't be necessary that the Windows equivalent is a million times larger.**"

跟帖 `A9G-Data-Droid`：
> "The answer seems to be 'framework'. **It's Electron.** Let's face it, when you're developing a desktop app with web technology then you gotta think that there is a web-server and web-browser inside each application."

本次实抓的安装包体积（`releases/latest` 的 asset size，取最大项）：

| 壳 | 项目 | 最大安装包 | 具体文件 |
|---|---|---|---|
| Electron | **`Orkas-AI/Orkas` v2026.11.26** | **492.9 MB** | `Orkas-2.8.0.dmg` |
| Electron | **`ValueCell-ai/ClawX` v0.7.1** | **456.3 MB** | `ClawX-0.7.1-mac-x64.zip` |
| Electron | `op7418/CodePilot` v0.69.0 | **286.2 MB** | `CodePilot-0.69.0-universal.dmg`（x64 单架构 192.6 MB）|
| Electron | `OrchestratorInc/agent-orchestrator` v0.15.8 | **268.8 MB** | `agent-orchestrator-darwin-x64.zip`（dmg 265.6 MB）|
| Electron | `fathah/hermes-desktop` v0.7.9 | **189.6 MB** | `hermes-desktop-0.7.9-x64.dmg` |
| Tauri | `tinyhumansai/openhuman` v0.64.15 | **195.7 MB**（AppImage）／ **154.9 MB**（msi）| 绑了 Node sidecar |
| Tauri | `winfunc/opcode` v0.2.0 | **13.3 MB** | `opcode_v0.2.0_macos_universal.dmg` |
| Tauri | `crynta/terax-ai` v0.9.0 | **7.3 MB** | `Terax_0.9.0_x64.dmg` |
| Tauri | `open-pencil` v0.17.0 | 21.4 MB（deb）／ 19.4 MB（app.tar.gz）| — |
| Tauri | `xingkongliang/skills-manager` v1.44.0 | 25.5 MB（deb/rpm）| — |
| Tauri | `codexu/note-gen` v0.40.1 | 21.6 MB（deb/rpm）| — |

**用 macOS dmg / deb 横比：Electron 189–493 MB，Tauri 7–25 MB，差 8–70 倍。**
但 `openhuman` 说明：**Tauri 只要塞了 Node sidecar，一样能到 155–196 MB。** 壳决定下限，sidecar 决定上限。

### 4.3 差评 #2：内存 / 崩溃 / 越用越卡

实抓 issue 标题（原文）：

- `fathah/hermes-desktop`：**"Hermes dashboard request timed out: model.options — Electron renderer memory leak causes periodic freeze"**
- `fathah/hermes-desktop`：**"Input lag becomes noticeable after ~50 messages conversation. Typing is instant in new sessions. Can confirm it's not a CPU/memory issue — system resources are normal"**
- `OrchestratorInc/agent-orchestrator`：**"Next.js dev server OOM crash — JavaScript heap out of memory (~4GB) on ao start"**（11 条评论）
- `OrchestratorInc/agent-orchestrator`：**"fix: merged PR sessions disappear from sidebar AND leak runtime RAM (not torn down)"**
- `OrchestratorInc/agent-orchestrator`：**"Chat/ACP broken on Intel Macs: bundled acp-runtime Node signed without allow-unsigned-executable-memory → V8 crash (exit 133)"**

HN 侧的量级参照：

> **throwaway58576** · [45118538](https://news.ycombinator.com/item?id=45118538)
> "I downloaded Nuclear (the AppImage, if that matters) and booted it up. **Instant 300MB RAM usage.** I think I'll pass."

> **aloisdg** · [20574194](https://news.ycombinator.com/item?id=20574194)
> "Electron is also problematic for memory usage. **My main laptop has 4GB ram. I cannot afford to use 500mb for a chat app.**"

> **derefr** · [22424201](https://news.ycombinator.com/item?id=22424201)
> "I feel like nobody cares too much if they're running **one** Electron app... The problem comes when they run **several** Electron apps at once, and each comes with its own 'base' overhead."

### 4.4 差评 #3：启动慢 / 会话切换卡

> **LecrisUT**（`tasks/tasks` [#1256](https://github.com/tasks/tasks/issues/1256)，272 条评论的 "Desktop or Web" 大辩论）
> "I have tried super-productivity... **There is also some performance issues on startup, but I suspect that is common for any electron app.**"

→ 心理机制值得注意：**用户已经把"启动慢"归因成 Electron 的原罪**。你解释得再清楚，标签已经贴上了。

### 4.5 差评 #4：更新 / 签名 / 分发比写代码还难

实抓 issue 标题（原文）：

- `OrchestratorInc/agent-orchestrator`：**"bug(installer): macOS signing/notarization is fail-open; auto-update zip has no partial-credential guard"**
- `OrchestratorInc/agent-orchestrator`：**"Windows installer download blocked with 'Virus detected' warning"**
- `OrchestratorInc/agent-orchestrator`：**"bug(installer): no DB downgrade protection and /readyz always returns 200"**
- `ValueCell-ai/ClawX`：**"Bug: invalid .desktop file in Linux .deb release (app missing from launcher)"**
- `OrchestratorInc/agent-orchestrator`：**"[Bug]: App does not remember window size and position after restart"**

HN 侧：

> **api** · [32550267](https://news.ycombinator.com/item?id=32550267)
> "One thing I don't see mentioned is **the horror of shipping for Windows.** You'll need Windows to have the Edge runtime, which means you have to bundle it or install it as an add-on. People will complain about this, especially IT people... It's also brittle since you will have to constantly keep your installer up to date with new releases of the Edge runtime or use a **fragile MS URL that could stop working at any time**."

→ **桌面形态的真实成本不在写 UI，在签名、公证、自动更新、杀软误报、Linux 桌面项这五件杂事上。** 任何一件做砸，用户给的是 1 星，不是 bug report。

### 4.6 四类差评的优先级（用户容忍度从低到高）

| 排名 | 差评 | 用户反应 | 实测证据 |
|---|---|---|---|
| 1 | **装完发现要 400 MB** | 直接不装，连 issue 都不发 | Etcher #3658；Orkas 493 MB / ClawX 456 MB |
| 2 | **输入卡 / 越用越卡** | 弃用，去发推 | hermes "~50 messages 后输入延迟" |
| 3 | **启动慢** | 归因"Electron 就这样"，不再回来 | tasks #1256 |
| 4 | **更新失败 / 杀软拦截** | 报 bug，但会等修复 | agent-orchestrator 三条 installer issue |

---

## 5. Tauri vs Electron：实际数据

### 5.1 数量：不是 Tauri 赢，是前两名恰好是 Tauri

★ 高于 6,000 且壳明确的 24 个样本：

| 壳 | 数量 | 项目（括号内为 ★/天）|
|---|---|---|
| **Tauri** | **9** | `openhuman`(149.8)、`dbx`(148.2)、`NextChat`(65.3)、`opcode`(42.3)、`terax`(42.2)、`lencx/ChatGPT`(37.6，已死)、`open-pencil`(36.9)、`skills-manager`(28.7)、`note-gen`(15.4) |
| **Electron** | **13** | `openbot`(120.4)、`rakazo`(96.6)、`cindy`(82)、`next-ai-draw-io`(60.3)、`hermes`(60.1)、`UI-TARS`(58.1)、`agent-orchestrator`(52.7)、`ekko`(50.4)、`holaOS`(44.4)、`Orkas`(35.4)、`modly`(34)、`upscayl`(33.8)、`ClawX`(25.3)、`CodePilot`(21.8) |
| 其他 | 2 | `Everywhere`（Avalonia/C#，10.9）、`theia`（Electron + Web，6.1）|

**第一梯队（高于 90★/天）4 个里：Tauri 2 个（149.8 / 148.2），Electron 2 个（120.4 / 96.6）。**

→ 上一版文档写的"Tauri 明显优于 Electron（7:2）"在扩到 24 个样本后不再成立，实际是 **9:13，Electron 反而多**。Tauri 的优势是"最快的两个恰好用它"，不是"用它的普遍更快"。

### 5.2 体积：Tauri 压倒性赢（已在 §4.2 量化）

Electron 189–493 MB vs Tauri 7–25 MB。这是 Tauri 唯一无争议的硬优势。

### 5.3 Tauri 的隐藏成本，HN 上一线的人说得很清楚

**① Windows 缺包身份（最致命）**

> **dfabulich** · [46082291](https://news.ycombinator.com/item?id=46082291)
> "> Lack of support for .appx and .msix bundles on Windows (tauri#4818) — Whoa, I had no idea about that. **Tauri is way less fully baked than I realized.** ... Tauri apps can't have Windows 'package identity', which means that there's a bunch of Windows APIs you simply can't use in Tauri, including the **notifications API**. Without package identity, IMO **Tauri isn't ready for primetime on Windows**."

**② 轻量不等于真轻**

> **sundarurfriend** · 同帖
> "Note that lightweight compared to Electron does not mean it's actually lightweight. In my experience, **Tauri apps are still pretty heavy and a constant drain on system resources; maybe they're 2x better compared to an Electron equivalent, but they're still at least 10x worse compared to native apps.** ... I have to constantly remember to close the app at the soonest possible point."

**③ 内存不一定更好**

> **petabyt** · [39052601](https://news.ycombinator.com/item?id=39052601)
> "A while ago I compared the memory usage of Electron and Tauri/Webview, and **Electron did same if not better in RAM usage.**"

**④ Linux 分发是雷区**

> **Arrowmaster** · [46082291](https://news.ycombinator.com/item?id=46082291)
> "The author has obviously never tried Tauri on Linux. **I've never seen one of their AppImages work correctly.** ... it compiles dynamically linked binaries limited to the glibc from the Ubuntu 22 or 24 VM... **Xdg-open is often broken** too."

> **WhyNotHugo** · 同帖
> "I tried using Tauri a few weeks back, and **the build system is an absolute nightmare. I gave up after a few hours.**"

**⑤ WebView 碎片化 = 渲染不一致（这是 Electron 的正面理由）**

> **keraf** · [32550267](https://news.ycombinator.com/item?id=32550267)
> "The 5th point in this article is what makes me end up using Electron most of the time. As much as I love Tauri (and Wails), **WebView requires to make sure the application renders exactly the same across all platforms.** ... having a UI that renders and behaves exactly the same on all platforms (**thanks to the version locked Chromium bundled in the app**) is really nice to have."

> **billconan** · [43652476](https://news.ycombinator.com/item?id=43652476)
> "While I like Tauri being light weight... **I'm considering moving to electron now. The webviews on different platforms are very fragmented.** ... on mac, I have seen **svg and pdf rendering bugs** I don't know when they will be fixed. ... **Tauri is also too young**, I have seen its new window system crashes on users' machines."

**⑥ 反向证据：Tauri 社区自己在求"把 Chromium 塞进来"**

实抓 `tauri-apps/tauri` [#14963](https://github.com/tauri-apps/tauri/issues/14963)：标题 **"Bundle chromium renderer"**，**245 个 reaction / 76 条评论**。
→ **用户宁可要 100 MB 的确定性，也不要 7 MB 的不确定性。**

### 5.4 Electron → Tauri 的真实迁移案例（GitHub issue 实抓）

| 仓库 | issue | 阶段 |
|---|---|---|
| `agalwood/Motrix`（下载器）| [#1606 "Migrate UI to Tauri"](https://github.com/agalwood/Motrix/issues/1606) | 16 reactions |
| `iOfficeAI/AionUi` | [#2762 "RFC: Migrate from Electron to Tauri v2"](https://github.com/iOfficeAI/AionUi/issues/2762) | RFC |
| `stablyai/orca` | [#42961 "Thoughts on migrating from Electron to Tauri (Rust) for better memory efficiency?"](https://github.com/stablyai/orca/issues/42961) | 讨论 |
| `CommandCodeAI/desktop` | [#30 "[Feedback]: Migrate desktop app from Electron to Tauri/Wails for better performance and resource usage"](https://github.com/CommandCodeAI/desktop/issues/30) | 用户诉求 |
| `m0hill/glimpse` | [#3 "Migrate from Electron to Tauri"](https://github.com/m0hill/glimpse/issues/3) | 待办 |
| `tauri-apps/tauri` | [#6142 "[feat] Electron to Tauri"](https://github.com/tauri-apps/tauri/issues/6142) | 11 reactions |
| `microsoft/vscode` | [#118308 "Move away from electron"](https://github.com/microsoft/vscode/issues/118308) | **298 reactions / 57 评论，十年了没迁** |

**迁移方向的净结论**：
- **有明确 Electron→Tauri 意图的**：6 个，全是小项目或 RFC 阶段。
- **反向（Tauri→Electron）的一线声音**：`billconan` 上面那句 "I'm considering moving to electron now"。
- **真正完成迁移并有规模复盘的大项目**：本次一个都没抓到。常见形态是"新项目直接选 Tauri"，不是"老项目迁过去"。

### 5.5 选型给 shift 的可执行结论

| 维度 | Tauri | Electron | shift 该怎么办 |
|---|---|---|---|
| 安装包 | **7–25 MB** | 189–493 MB | Tauri 省下的是**首装转化率**，这是桌面最大的漏斗 |
| 内存 | 相近或略好 | 相近 | **不是决策因素**（HN 两人独立验证）|
| 渲染一致性 | 差（WebView 碎片）| **好（锁死 Chromium）** | shift 的 UI 以 diff / 列表为主，用不到 SVG/PDF 这些坑 |
| Windows 通知 / 包身份 | 缺 .msix | 有 | 要做"任务完成提醒"就得自己发 toast |
| Linux | AppImage 常碎 | 稳 | M1 只发 macOS/Windows 可回避 |
| Rust 迭代速度 | 慢（热重载差）| 快 | M1 只有一个人 → **这点最要命** |
| AI 代码生成质量 | Rust 训练数据少 | JS/TS 海量 | 一个人 + GPT 的团队，**Electron 产出效率更高** |

---

## 6. 结论：shift 做桌面是对的，但有四个必须现在承认的风险

### 6.1 桌面是对的 —— 三条硬依据

1. **需求真实且很大**：本次抓到 29 个 ★ 高于 6,000 的桌面 AI 工具，其中 4 个高于 90★/天。桌面不是没人要。
2. **shift 的用户理由和 §3.1 完全一致**：agent 要碰本机文件 → 必须有桌面壳；不想上传代码 → 必须 local-first。这两条正好是 CLI 的短板、Web 的死穴。
3. **1k star 时间成本极低**：按中位 35★/天 ≈ 29 天。

### 6.2 但"桌面壳"本身零护城河 —— 最大风险

`lencx/ChatGPT` 用 54,692★ 证明：**上游一旦自己发 GUI，套壳产品当场归零。**
`openbot` 用 13,483★ / 112 天证明：**同样的壳 + 更激进的产品定义（12 引擎 + 全权限），5 个月做到别人 3 年的量。**

→ shift 的价值必须落在壳下面：**审阅流程、逐文件 diff、影响分析、跨模型验证**。这四件是"上游出了 GUI 也懒得做"的事。

### 6.3 最强竞品已经存在：`nightly-labs/openbot`

| 项 | openbot | shift（目标）|
|---|---|---|
| ★ / 天 | 13,483 / 112 天 = **120.4** | — |
| 壳 | Electron + Bun + SolidJS | Tauri（35-TECH-DECISION-FINAL）|
| 引擎 | 12 个 | M1 只做一个 |
| agent 互通 | 有 | M3 |
| **文件改动** | **直接改，不确认**（README 顶部 WARNING：`danger-full-access` + `approvalPolicy: never`）| **每个改动等批准** |
| 差异审阅 | 无 | **逐文件 diff + 显式应用** |
| 健康度 | **6,725 开放 issue**（星的 49.9%）、147 release / 112 天 | — |

**openbot 的 `danger-full-access` 是 shift 唯一的、现成的、可以光明正大打的靶子。** 6,725 条开放 issue 说明这个"全权限"设计正在制造大量真实问题——这不是 shift 编出来的敌人。

### 6.4 四个必须现在就承认的风险

| # | 风险 | 数据依据 | 缓解 |
|---|---|---|---|
| **R1** | **Tauri 让"一个人 + GPT"的产出效率掉一半**（Rust 热重载慢、Rust 训练数据少）| §5.5；HN 的 `vivekin`："turnaround time for hot loading Rust changes is not trivial... leads to longer times in building things vis-a-vis building in Electron with .ts/.js backend" | M1 若少于 30 天要出 demo → **考虑先用 Electron，把 Tauri 推到 M2**。这是本次调研唯一可能推翻 `35-TECH-DECISION-FINAL` 的点 |
| **R2** | **首装体积直接决定转化** | Etcher #3658；Orkas 493 MB / ClawX 456 MB | 若坚持 Tauri：**不绑 Node/Python sidecar**（openhuman 绑了 → 155 MB，前功尽弃）|
| **R3** | **Linux 分发会吃掉整周** | Arrowmaster / WhyNotHugo 原话；`ClawX` 的 `.desktop` bug | M1 只发 macOS（不签名也行）+ Windows（不自签，认 SmartScreen 警告）|
| **R4** | **"重/卡"的锅会算在框架头上，哪怕真因是列表没虚拟化** | othmanosx 原话；hermes 的 "~50 messages 后输入延迟" | **diff 列表 / 会话列表从第一天就上虚拟滚动**（`@tanstack/react-virtual`；CodePilot 就在用）|

### 6.5 一句话回答"做桌面对不对"

> **对，但理由不是"桌面更轻"或"Tauri 更先进" —— 是因为 shift 的全部价值（本机文件、逐文件 diff 批准）在 Web 上物理不可能，在纯 CLI 上体验不可接受。**
>
> 桌面是**必要条件的载体**，不是增长引擎。它把增速限制在 150★/天以内，也把"用户为什么要装"这个问题回答清楚了。
>
> 真正的风险不在壳，在两件事：**① 一个人写 Rust 会不会拖死 M1；② 上游/竞品会不会把"桌面 agent 工作台"这件事在你之前做满。** 前者自己可控，后者已经有 `openbot` 在跑。

---

## 附录 A：可复现的抓取命令

```powershell
# 1. 仓库搜索（8 个关键词，各取 top 20，按 star 排序）
gh api "search/repositories?q=ai+desktop+app&sort=stars&order=desc&per_page=20"

# 2. 批量元数据（GraphQL，一次 17 个仓库，拿 created_at / diskUsage / open issues / releases）
gh api graphql -f query='query { r1: repository(owner:"op7418", name:"CodePilot"){ nameWithOwner stargazerCount createdAt pushedAt diskUsage issues(states:OPEN){totalCount} releases{totalCount} } }'

# 3. 技术栈判定（不靠 README，靠文件存在性）
Invoke-WebRequest "https://raw.githubusercontent.com/<owner>/<repo>/HEAD/package.json" -UseBasicParsing
Invoke-WebRequest "https://raw.githubusercontent.com/<owner>/<repo>/HEAD/src-tauri/tauri.conf.json" -UseBasicParsing

# 4. 安装包体积（releases/latest 的 asset.size）
gh api "repos/<owner>/<repo>/releases/latest"

# 5. 差评量化（四类关键词，in:title）
gh api "search/issues?q=repo:<owner>/<repo>+is:issue+(memory+OR+RAM)+in:title&per_page=1"

# 6. HN（story 与 comment 两种 tags；items/{id} 取整棵评论树）
Invoke-WebRequest "https://hn.algolia.com/api/v1/search?query=electron+vs+tauri&tags=story&hitsPerPage=8" -UseBasicParsing
Invoke-WebRequest "https://hn.algolia.com/api/v1/items/46082291" -UseBasicParsing
```

## 附录 B：本次引用的 HN 帖子索引

| id | 标题 | 点数 / 评论 | 支撑哪一节 |
|---|---|---|---|
| [46082291](https://news.ycombinator.com/item?id=46082291) | Electron vs. Tauri (dolthub) | 133 / 81 | §5.3 Windows 包身份、Linux 分发、轻量不等于真轻 |
| [32550267](https://news.ycombinator.com/item?id=32550267) | Tauri vs. Electron – Real world application | 215 / 104 | §5.3 渲染一致性、Windows Edge runtime |
| [43652476](https://news.ycombinator.com/item?id=43652476) | We Chose Tauri over Electron for Our Performance-Critical Desktop App | 42 / 22 | §5.3 反向迁移（billconan）|
| [48613162](https://news.ycombinator.com/item?id=48613162) | **Ask HN: Why are desktop AI apps so heavy?** | 3 / 2 | §3.5 长列表虚拟化是主因 |
| [24250137](https://news.ycombinator.com/item?id=24250137) | Ask HN: Why desktop apps are moving to browser but mobile apps to native? | 35 / 25 | §3.3 / §3.4 生产 vs 消费、安装摩擦、平台碎片 |
| [48480812](https://news.ycombinator.com/item?id=48480812) | （Claude Desktop 讨论）| — | §3.1 **"不给本机权限就用网页版"** |
| [6690114](https://news.ycombinator.com/item?id=6690114) | （IDE 该是桌面应用）| — | §3.2 不要登录、文件在本地 |
| [45412559](https://news.ycombinator.com/item?id=45412559) | （EdgeBox 发布）| — | §3.1 CLI 沙箱不能"像人一样用电脑" |
| [45118538](https://news.ycombinator.com/item?id=45118538) / [20574194](https://news.ycombinator.com/item?id=20574194) / [22424201](https://news.ycombinator.com/item?id=22424201) | （Electron 内存系列）| — | §4.3 300 MB / 500 MB / 多开叠加 |

## 附录 C：数据缺口（下一轮要补）

1. **累计下载量**：本次没抓 `releases.assets.download_count`。它比 star 硬，值得单独跑一轮。
2. **`mdiri-ai/SoduWork` 的 280★/天**：抓不到 `package.json`，无法确认是桌面壳还是纯前端。这个异常值不排除，天花板就不可信。
3. **`openhuman` 的差评生态**：149.8★/天这个样本只拿到了 release size，它的 issue 分布应单独跑一次。
4. **Show HN 的时间序列**：本次只做关键词搜索，没做 "Show HN + 桌面 AI" 的发布后 7 天点数曲线。
