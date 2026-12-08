<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/images/logo-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/images/logo-light.svg" />
    <img src="assets/images/logo-light.svg" alt="Shift" height="48" />
  </picture>
</p>

<p align="center">
  <strong>开源多 Agent 并行编程工作台</strong><br />
  独特的并行编排架构 + 独创的「招名人为 AI 员工」Skill 市场机制 — 又便宜又好用，支持 macOS / Linux / Windows 本地运行。
</p>

<p align="center">
  <a href="https://github.com/chen9965/shift/releases/tag/v0.2.1"><img src="https://img.shields.io/badge/release-v0.2.1-365ABA?style=flat-square" alt="Release v0.2.1" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-1F2937?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/platforms-macOS%20%7C%20Linux%20%7C%20Windows-4B5563?style=flat-square" alt="macOS | Linux | Windows" />
  <a href="#benchmarks"><img src="https://img.shields.io/badge/HARD--51-94.12%25%20%C2%B7%20%240.38%2Ftask-16A34A?style=flat-square" alt="SWE-bench Pro HARD-51 94.12%" /></a>
</p>

<p align="center">
  <a href="README.md">English</a> · <strong>简体中文</strong> · <a href="#快速开始">快速开始</a> · <a href="#architecture">独特架构</a> · <a href="#skill-market">Skill 市场</a> · <a href="#benchmarks">实测基准</a>
</p>

<br />

<p align="center">
  <img src="assets/images/ui-diff.png" alt="Shift 并行任务与隔离 Git Worktree 统一 Diff 审阅" width="100%" />
</p>

```text
给 Shift 一个目标
  ├─ 独特并行架构：依赖感知 DAG 自动拆解任务，独立分支同时开工
  ├─ 名人专家员工：从内置 Skill 市场一键「录用」行业大佬方法论并编入团队
  ├─ 隔离安全交付：每个分支在独立 Git Worktree 修改跑测，不污染主分支，高危操作硬拦截
  └─ 统一一屏审阅：子会话进度、交互式报告与 +/- Diff 汇回同一对话 → 一键采纳
```

Shift 围绕两大核心优势打造，让日常 AI 编程真正做到**又便宜又好用**：一是**独特的并行协作架构**（依赖 DAG 调度 + 作用域交接 + 隔离 Git Worktree + 自动校验回滚），让平价模型也能跑出旗舰级稳定性；二是独创的**「招名人为 AI 员工」Skill 机制与内置 Skill 市场**，把行业大佬的方法论一键录用进你的团队花名册。支持 **macOS / Linux / Windows** 本地运行。

---

## 快速开始

### 1. macOS / Linux / Windows · 一行命令启动本地 Web 工作台（免克隆、免下 Electron）

需要 Node.js 24+ 与 Git，在任意项目目录直接执行即可：

```bash
npx -y https://github.com/chen9965/shift/releases/download/v0.2.1/shift-run-cli-0.2.1.tgz
```

或从源码本地构建启动：

```bash
git clone https://github.com/chen9965/shift.git
cd shift
npm ci
ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm --prefix desktop ci
npm run build:web
npm run web -- --workspace /path/to/your-repo
```

启动后自动绑定本机回环地址 `127.0.0.1`、预授权当前代码目录并在默认浏览器打开完整工作台。原生订阅（`claude`、`codex`、`opencode`、`agy`）、Ollama / LM Studio 以及通过环境变量提供的 API 密钥（如 `DEEPSEEK_API_KEY`、`OPENAI_API_KEY`）均可开箱即用。支持 `--workspace <目录>`、`--port <端口>` 与 `--no-open`（远程 SSH 转发）。

### 2. Windows x64 · 原生桌面安装包

- **让现有 AI Agent 自动安装**：直接把下面这句话贴给 Claude Code、Codex 或 OpenCode：
  ```text
  阅读 https://github.com/chen9965/shift/blob/main/AGENTS.md，下载最新 GitHub Release 并校验 SHA256SUMS，安装 Shift 并接入我当前的模型。
  ```
- **手动下载安装包**：前往 [GitHub Releases](https://github.com/chen9965/shift/releases) 获取 `Shift-Setup-<版本>-x64.exe`、`Install-Shift.ps1`、`Connect-Shift.ps1` 与 `SHA256SUMS`。

### 3. 从源码启动原生 Electron 桌面版（macOS / Linux / Windows）

```bash
git clone https://github.com/chen9965/shift.git
cd shift
npm ci
npm --prefix desktop ci
npm run build:desktop
npm run desktop
```

桌面版额外提供系统级加密凭据库（DPAPI / Keychain）与托盘提醒。如需构建 Windows NSIS 安装包与验签清单，运行 `npm run package:win`（产物输出至 `desktop/release/<版本>/publish/`）。

---

## 核心优势

<a id="architecture"></a>
### 独特的并行编排架构

不同于单线程聊天框，也不只是多开几个终端窗口——Shift 从底层设计了一套为真实仓库与平价模型而生的并行协作架构：

- **依赖感知 DAG 调度**：自动把大目标拆解并校验为任务依赖图，无前置依赖的分支立即并发开工；席位紧张时优先调度关键路径最长的分支。
- **作用域上下文交接（更稳更省钱）**：每个子代理只接收自己的任务说明、相关上游结论与文件回执，不把整段冗长历史重复塞给模型，既降 Token 消耗又防上下文干扰。
- **隔离 Git Worktree 与统一 Diff 交付**：并行分支各自在独立 Worktree 内改代码、跑测试，绝不污染主分支；完成后顶部汇总变更数，支持一屏审阅带 `+/-` 符号的统一 Diff 后一键采纳。
- **多候选验证与单调回滚引擎**：内置并行侦察、盲测规约、差分校验与单调回滚机制，让 DeepSeek 这类平价模型也能稳稳交出顶级旗舰水准的修复方案。
- **内联交互式报告与会话导入**：单文件 HTML / SVG 诊断报告在对话内直接渲染交互，并支持导入已有 Claude Code / Codex 终端会话审阅活动与 Diff。

<table>
  <tr>
    <td width="50%"><img src="assets/images/ui-dag.png" alt="并行依赖关系 DAG 看板" /></td>
    <td width="50%"><img src="assets/images/ui-artifact.png" alt="内联交互式 HTML 交付预览" /></td>
  </tr>
  <tr>
    <td align="center"><sub>并行看板 · 实时依赖拓扑与子代理状态</sub></td>
    <td align="center"><sub>对话内直出可交互 HTML 诊断与回归报告</sub></td>
  </tr>
</table>

<a id="skill-market"></a>
### 把行业名人招成 AI 员工 · 内置 Skill 市场

不用每次聊天都手动复制粘贴一堆提示词——Shift 独创了**把 Skill 录用为长期 AI 员工**的机制，并内置完整的 **Skill 市场**：

- **把大佬方法论直接“招进团队”**：每一项 Skill 录用（`Hire`）后都会成为你团队花名册里的一名专属 **AI 员工**，拥有独立像素工牌头像、可自定义岗位名称以及可追溯的真实工作记录。
- **开箱内置行业名人方法论**：默认预置 **Garry Tan（YC CEO · `gstack` 产品评审方法）** 与 **Matt Pocock（TDD 红绿重构方法）**，随时派他们帮你先审产品范围、再按红绿重构交付测试与实现。
- **内置 Skill 市场一键发现与录用**：直接在 Shift 内浏览、搜索并一键录用来自 **skills.sh**、**任意 GitHub 技能仓库** 或 **本地目录** 的专家 Skill，自动锁定 Commit / 内容哈希，更新清晰可控。
- **把多名“专家员工”编进同一个并行团队**：可以直接把产品评审、TDD 专家、业务开发等多名录用员工编入同一张并行 DAG 里协同作战，也可以随时单独委派任意专家。

<table>
  <tr>
    <td width="50%"><img src="assets/images/ui-skill-market.png" alt="内置 Skill 市场：Garry Tan、Matt Pocock 与 Obra 专家技能" /></td>
    <td width="50%"><img src="assets/images/ui-employees.png" alt="已录用的名人员工花名册与 Shift Arena 并行编排配置" /></td>
  </tr>
  <tr>
    <td align="center"><sub>内置 Skill 市场 · 发现、锁定版本并一键招录专家方法论</sub></td>
    <td align="center"><sub>专属 AI 员工花名册 · 像素工牌头像，一键编入并行团队</sub></td>
  </tr>
</table>

### 原生订阅直连与多协议模型池

| 连接方式 | 开箱能力 |
| :--- | :--- |
| **本机原生订阅** | 直接复用已登录的 **Claude Code、Codex、OpenCode、Google Antigravity**（兼容 Opus 5.5 / Fable 5.2 / GPT-6.2），免二次 API 付费。 |
| **Models.dev 280+ 与四协议网关** | 原生支持 `openai-compatible`、`openai-responses`、`anthropic-messages`、`google-generative`；桌面端凭据存入系统加密库（DPAPI / Keychain），Web 模式读取环境变量，绝不明文落盘。 |
| **本地推理网关** | 零密钥直连 **Ollama**、**LM Studio** 与 **Magpie**。 |
| **多账户 `0ms` 故障转移** | 同一模型可编排有序账户池，首字节前遇 `429 / 502 / 503 / 504 / 529` 瞬切至下一健康节点，全程记入会话轨迹。 |

### 键盘交互与规则级审批

执行交互与权限引擎在单会话、目标模式、隔离 Worktree 与多 Agent 并行间自动继承：

- **顺手的肌肉记忆**：输入栏 `Shift+Tab` 切换执行 / 只读规划、`Esc` 全层级通用急停、`/` 快捷指令菜单、`Ctrl+N` 继承当前项目目录、跨服务商全局搜模型。
- **只读零打扰 + 前缀一键「始终允许」**：`git status` / `git diff` / `rg` / `docker ps` 等只读检查在所有模式下静默放行；审批弹窗自动提取安全命令前缀（如 `run_command(npm run dev *)`）记住到项目或全局规则。
- **严格 `拦截 > 询问 > 允许` 规则引擎**：支持命令前缀与路径通配符，内置安全包装器剥离与复合命令（`&&` / `|`）逐段校验；拒绝时可附纠偏说明直接回传模型。
- **全模式不可绕过红线**：即便在 `auto` 模式下，`rm -rf`、`git reset --hard`、`git push --force`、`sudo`、**`.env` / 私钥文件写入**以及越界写盘均强制人工确认，并在子进程执行前自动剥离 API Key 环境变量。

<table>
  <tr>
    <td width="50%"><img src="assets/images/ui-connections.png" alt="原生订阅与 280+ API 连接管理" /></td>
    <td width="50%"><img src="assets/images/ui-approval.png" alt="分级审批策略与前缀规则管理" /></td>
  </tr>
  <tr>
    <td align="center"><sub>本机订阅客户端、本地网关与 280+ API 目录</sub></td>
    <td align="center"><sub>分级审批策略与声明式前缀规则（拦截 > 询问 > 允许）</sub></td>
  </tr>
</table>

<details>
<summary>常用快捷键与内置斜杠指令</summary>

| 快捷键 / 指令 | 作用 |
| :--- | :--- |
| `Shift+Tab` | 在输入栏快速切换 **执行任务** / **只读规划** |
| `Ctrl+Shift+A` | 打开审批策略菜单（`逐项确认` / `自动编辑` / `全自动`） |
| `Esc` | 逐层关闭浮层、预览、弹窗、侧栏，运行中作为通用急停 |
| `Ctrl+N` | 新建会话（自动继承当前工作目录） |
| `Ctrl+,` | 打开设置（执行与审批 / 模型与连接） |
| `/plan` · `/goal` · `/swarm` · `/diff` · `/new` | 快速切规划模式、目标模式、并行模式、Diff 视图或新会话 |

</details>

---

<a id="benchmarks"></a>
## 实测基准 · 平价模型，旗舰级交付

只用平价模型 **`DeepSeek V4.1 Flash`**，在离线官方容器下跑完 **SWE-bench Pro V2（HARD-51）** 全部 51 道高难度真仓题：

- **通过率 `94.12%`（`48/51`）**：同一颗模型单跑为 `88.2%`（`45/51`），靠多 Agent 并行编排与自动校验净提升 **`+5.92%`**。
- **单题不到 3 块钱**：51 题总账仅 **`$19.52`**（均摊约 `$0.38`/题，不到闭源旗舰的二十分之一），并行提速 **`2.18×`**。
- 全部 51 题补丁哈希、账单与复现脚本已公开在 [完整评测报告](experiments/swebench-pro/README.md)。

<p align="center">
  <img src="assets/images/benchmark-leaderboard.png" alt="SWE-bench Pro V2 HARD-51 公开榜对比" width="100%" />
</p>

| # | 模型 / 系统 | Harness | HARD-51 | 对比单体 V4.1 Flash |
| :---: | :--- | :--- | :---: | :---: |
| 1 | Claude Opus 5 | Claude Code · `xhigh` | `98.0%` | `+9.8%` |
| **2** | **Shift Arena v5 · DeepSeek V4.1 Flash** | **12-Agent 洁净室对抗** | **`94.12%` (48/51)** | **`+5.92%`** |
| 3 | Claude Fable 5.1 | Claude Code · `high` | `92.2%` | `+4.0%` |
| 4 | Gemini 4 Argon | mini-swe-agent · `high` | `92.16%` | `+3.96%` |
| 5 | GPT-6 Astra | Codex · `high` | `90.2%` | `+2.0%` |
| 6 | Claude Sonnet 5 | Claude Code · `xhigh` | `88.2%` | `0.0%` |
| 7 | DeepSeek-V4.1-Flash-1017 | Single Agent 基线 | `88.2%` (45/51) | 基线 |
| 8 | GPT-5.6 Terra | Codex · `high` | `86.3%` | `-1.9%` |

<sub>说明（2026-12 核验）：外部参照分数来自 Scale Labs SWE-bench Pro V2 HARD-51 公开榜已收录的 18 款模型及公开单体基线。2026 年末新发布的 Claude Opus 5.5、Claude Fable 5.2、GPT-6.2 Astra、Gemini 4 Neon 暂未收录于该公开子榜——而 Shift 同样支持直接接入这些最新模型。</sub>

<details>
<summary>Shift Arena v5 · 四波次洁净室对抗流程</summary>

| 波次 | 角色与机制 |
| :--- | :--- |
| **Wave 1 · 并行只读侦察** | `scout-code` / `scout-tests` / `scout-edge` 并发扫描调用链、离线测试入口与回归雷区。 |
| **Wave 2 · 三分支竞速 + 盲测规约** | 3 名候选者在隔离 Worktree 并行求解（`minimal-patch` / `spec-first` / `edge-safety`）；`spec-tester` 在不看实现代码的前提下独立编写规格断言交叉测试。 |
| **Wave 3 · 差分对抗 + 独立审计** | `diff-tester` 针对候选分歧点构造对抗用例；3 位全新上下文的只读 `verifier` 独立复核 Diff 与测试结果。 |
| **Wave 4 · 仲裁 + 单调回滚 + 备选兜底** | `patch-judge` 选出最优解；**单调回滚护栏**自动撤销破坏旧测的精修；**备选兜底**在首选失手时自动提拔洁净室已通过的对手补丁。 |

</details>

<details>
<summary>成本账单、11 个真实仓库明细、3 次护栏救场与 3 道诚实失败题</summary>

<p align="center">
  <img src="assets/images/cost-ledger.png" alt="Shift Arena v5 成本、并行加速与缓存账单" width="100%" />
</p>

- **`100.0%` 全通过（8 仓库）**：`internetarchive/openlibrary` (`8/8`)、`gravitational/teleport` (`6/6`)、`protonmail/webclients` (`5/5`)、`element-hq/element` (`4/4`)、`future-architect/vuls` (`4/4`)、`navidrome/navidrome` (`3/3`)、`NodeBB/NodeBB` (`1/1`)、`tutao/tutanota` (`1/1`)。
- **其余 3 仓库（全部 3 道失败题公开披露）**：`ansible/ansible` (`7/8`，失败 `ansible-de58`)、`flipt-io/flipt` (`6/7`，失败 `flipt-cd18`)、`qutebrowser/qutebrowser` (`3/4`，失败 `qutebrowser-c09e`)。
- **护栏实测救回 3 题（`+5.88%`）**：`navidrome-874b`（单调回滚护栏）、`flipt-524f` 与 `openlibrary-6302`（备选兜底晋级）。

完整日志与 SHA-256 清单见 [`experiments/swebench-pro/README.md`](experiments/swebench-pro/README.md)。

</details>

<details>
<summary>▶ 52 秒演示片预览（GIF / 1080p MP4）</summary>

<p align="center">
  <img src="assets/out/demo.gif" alt="Shift v0.2.0 演示预览" width="100%" />
</p>

- 完整 1080p 含配乐母片：[`assets/out/shift-launch-v0.2.0.mp4`](assets/out/shift-launch-v0.2.0.mp4)
- 成本与性能对比总览图：[`assets/images/deepseek-vs-flagships.png`](assets/images/deepseek-vs-flagships.png)

</details>

---

## 代码结构与开发

| 路径 | 职责 |
| :--- | :--- |
| [`src/cli.ts`](src/cli.ts) 与 [`src/core/native-ui.ts`](src/core/native-ui.ts) | 跨平台本地 Web 入口、默认数据目录解析与原生目录选择器 |
| [`src/server`](src/server) | 本地编排服务、团队调度（`teams.ts` / `team-plan.ts`）、规则审批与红线护栏（`approval-policy.ts`）、四协议模型路由 |
| [`src/shared/team.ts`](src/shared/team.ts) | 并行任务拓扑、交接与审批共享类型定义 |
| [`desktop/src`](desktop/src) | Vue 3 工作台前端（极简工作区、并行看板、统一 Diff、模型池与规则管理） |
| [`desktop/electron`](desktop/electron) | Electron 桌面壳层、系统加密凭据库集成与 Windows 安装接入 |
| [`experiments/swebench-pro`](experiments/swebench-pro/README.md) | HARD-51 离线评测脚本、51 题补丁 SHA-256 账本与验收报告 |

- **本机数据隔离**：所有会话、事件与交付默认留在本地，可通过 `SHIFT_DATA_DIR`、`SHIFT_DESKTOP_USER_DATA`、`SHIFT_DESKTOP_CACHE_DIR` 指定数据盘目录，详见 [SECURITY.md](SECURITY.md)。
- **参与贡献**：欢迎查阅 [CONTRIBUTING.md](CONTRIBUTING.md) 或通过 [Issues](https://github.com/chen9965/shift/issues) 反馈问题与复现结果。

## 许可证

Shift 源码采用 **MIT 许可证**（[LICENSE](LICENSE)）。随包分发的字体、图标与第三方组件保留各自许可，详见 [licenses](licenses) 与 [scripts/distribution-notices.mjs](scripts/distribution-notices.mjs)。
