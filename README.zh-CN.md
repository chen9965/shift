<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/images/logo-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/images/logo-light.svg" />
    <img src="assets/images/logo-light.svg" alt="Shift" height="48" />
  </picture>
</p>

<p align="center">
  <strong>Shift · 让同一个模型并行修 Bug，再用反例挑出更可靠的补丁</strong><br />
  开源编程 Agent Harness，可从 Claude Code、Codex、终端或本地工作台使用。
</p>

<p align="center">
  <a href="https://github.com/chen9965/shift/releases/tag/v0.4.0"><img src="https://img.shields.io/badge/release-v0.4.0-365ABA?style=flat-square" alt="Release v0.4.0" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-1F2937?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/platforms-macOS%20%7C%20Linux%20%7C%20Windows-4B5563?style=flat-square" alt="macOS | Linux | Windows" />
  <a href="#benchmarks"><img src="https://img.shields.io/badge/HARD--51%20%281017%29-48%2F51%20historical-16A34A?style=flat-square" alt="历史评测 Flash 1017 · HARD-51 48/51" /></a>
</p>

<p align="center">
  <strong><a href="https://github.com/chen9965/shift/releases/download/v0.4.0/Shift-Setup-0.4.0-x64.exe">下载 Windows x64 版</a></strong> · <a href="https://github.com/chen9965/shift/releases/tag/v0.4.0">v0.4.0 发布页</a> · <a href="#mcp-and-skills">CLI / MCP</a><br />
  <a href="README.md">English</a> · <strong>简体中文</strong> · <a href="#快速开始">快速开始</a> · <a href="#architecture">独特架构</a> · <a href="#skill-market">Skill 市场</a> · <a href="#benchmarks">实测基准</a>
</p>

**缓存有效期设为 0，重启后却变成了 60 秒。** 两个补丁都能处理未设置和正常值。一个写成 `ttl || 60`，另一个写成 `ttl ?? 60`。只要有人在看补丁前先写下“传入 0 应该得到 0”，差别就出来了。

[Fast 模式](src/server/team-plan.ts)让同一模型分头做三件事。两路分别尝试最小改动和边界保护，第三路只根据需求设计测试。最后，裁判对照测试证据和代码差异给出修复。上面是示例，实际案例见[逐题记录](experiments/swebench-pro/README.md#task-ledger)。

**历史评测** · DeepSeek V4.1 Flash **1017** 在 SWE-bench Pro V2 的 HARD-51 子集通过 **48/51**。平均每题折合 **$0.38 的 OpenCode Go 额度**，按当时 API 标价估算为 **$0.64**。v0.4.0 尚未复测这组题。[查看逐题记录与计算方法](#benchmarks)

**v0.4.0** · [继续中断的 Arena 任务](#resume-arena) · [查看候选验收逻辑](src/server/team-arena.ts) · [查看并行调度源码](src/server/teams.ts)

![Shift 并行任务的代码差异审阅](assets/images/ui-diff.png)

---

## 快速开始

**Windows x64** 可直接[下载并安装 Shift](https://github.com/chen9965/shift/releases/download/v0.4.0/Shift-Setup-0.4.0-x64.exe)。在「设置」中连接模型，回到输入框确认模型名称。模型调用会消耗对应服务商的额度。

| 你想做什么 | 怎么开始 |
| --- | --- |
| 问问题，或处理一个明确的改动 | 选「对话」。普通问答不需要仓库，涉及本地文件时再选文件夹。 |
| 把一个目标拆给多个子代理 | 选「并行」，输入目标后直接发送，默认自动分工。已有会话可从输入框的「＋」进入并行，也可输入 `/swarm`。 |
| 为同一问题比较不同补丁 | 选「并行 → 配置分工」，用 **Arena Fast** 比较两个候选，或用 **Arena** 比较三个候选并交叉检查。 |

**让 Arena 写代码**时请选择原项目的 [Git 仓库根目录](src/server/git.ts)，当前分支须已有提交，且工作区干净。可先运行 `git status --short` 确认没有待处理的改动。各候选在独立工作树修改，核对差异和测试记录后再决定是否应用。只想讨论方案时可切换到「只读规划」。

**CLI 和 Web** 需要 Node.js 24+。Web 版可复用已登录的原生客户端，或在启动服务前设置服务商环境变量，在设置中填写变量名即可。

<a id="mcp-and-skills"></a>
### 1. 通过 Skill、MCP 或 CLI 使用

按需选择下面的一条命令。`arena` 与 `mcp` 默认共用 `mcp-runtime`，同一目录同时只能由一个进程使用。切换前等 CLI 结束，或退出启动 Shift 的 MCP 客户端。需要同时运行时，在各自命令末尾用 `--data-dir` 指定不同的绝对路径。

```bash
# 从仓库安装便携技能。如需固定在 v0.4.0，请改用下方 setup 命令。
npx skills add chen9965/shift

# 在当前项目注册 MCP（macOS、Linux 或 WSL）。原生 Windows 请使用下方 JSON。
claude mcp add shift -- npx -y https://github.com/chen9965/shift/releases/download/v0.4.0/shift-run-cli-0.4.0.tgz mcp

# 安装 v0.4.0 随附技能，会覆盖同名技能文件
npx -y https://github.com/chen9965/shift/releases/download/v0.4.0/shift-run-cli-0.4.0.tgz setup --install-skills

# 在干净的 Git 项目根目录运行 Arena Fast，按实际问题修改引号内的目标
npx -y https://github.com/chen9965/shift/releases/download/v0.4.0/shift-run-cli-0.4.0.tgz arena "修复重试退避的边界 bug" --tier fast
```

#### Windows 11 接入 Claude Code

确保 PATH 中有 Node.js 24+ 和 `npx`。将下面的 `shift` 项合并到 `%USERPROFILE%\.claude.json` 顶层的 `mcpServers`，保留其他配置。这会对[所有项目](https://code.claude.com/docs/en/mcp#user-scope)生效，与上面的注册命令二选一。

```json
{
  "mcpServers": {
    "shift": {
      "command": "cmd.exe",
      "args": ["/d", "/c", "npx", "-y", "https://github.com/chen9965/shift/releases/download/v0.4.0/shift-run-cli-0.4.0.tgz", "mcp"],
      "env": {}
    }
  }
}
```

重启 Claude Code，在 PowerShell 运行 `claude mcp get shift`，确认状态为 `Connected`。在 Claude Code 输入 `/mcp`，检查是否有 `shift_connections`、`shift_arena_solve`、`shift_parallel_run` 和 `shift_run_status`。开始任务前可调用 `shift_connections` 查看可用模型。

可复用已登录的原生 CLI，或在启动 Claude Code 的环境中设置服务商密钥。请勿把密钥写入 JSON。[v0.4.0](https://github.com/chen9965/shift/blob/v0.4.0/src/mcp/runtime.ts) 自动识别 `DEEPSEEK_API_KEY`、`OPENROUTER_API_KEY`、`OPENAI_API_KEY`、`ANTHROPIC_API_KEY`、`GEMINI_API_KEY` 和 `AIMLAPI_API_KEY`。感谢 [@NikolayAIML](https://github.com/NikolayAIML) 在 [PR #5](https://github.com/chen9965/shift/pull/5) 中加入 AI/ML API 环境变量支持，并将其列入常用服务商。

**v0.4.0 之后的源码构建** · 开始前请调用 `shift_connections`。OpenRouter、AI/ML API、[MartLLM](https://martllm.com)（`MARTLLM_API_KEY`）和新增中转预设需要明确指定连接 ID、唯一名称或已保存的默认连接。只有一条连接或账户组含有此类连接时也适用。可在 `shift arena` 中传入 `--connection "OpenRouter (env)"`，或将 MCP 的 `connectionId` 设为 `shift_connections` 返回的 ID。请使用同一数据目录。若 `recommended` 为空，请先选择连接。

无界面运行优先使用明确指定的连接，其次使用已保存的默认连接。默认连接不可用时需重新选择。两者均未指定时，依次考虑符合条件且使用 `SHIFT_API_KEY` 的自定义连接、DeepSeek、OpenAI、Anthropic、Gemini 直连预设、其他已配置 API、账户组及已有模型的原生客户端。同级并列需明确选择，仅覆盖模型名不会改变连接。详见[服务商准入规范](docs/provider-policy.md#中文)。

#### MCP 数据流 (v0.4.0)

- **模型服务商**收到各[子代理](https://github.com/chen9965/shift/blob/v0.4.0/src/server/team-plan.ts)的目标、分工和相关技能指令。请求还可包含上游结果、文件引用或节选、该 Shift 会话的历史消息，以及[工具返回](https://github.com/chen9965/shift/blob/v0.4.0/src/server/api-model.ts)的文件内容、代码差异与测试输出。审核模型还可能收到补丁检查结果和代码片段。
- **MCP 客户端**收到的[运行结果](https://github.com/chen9965/shift/blob/v0.4.0/src/mcp/server.ts)可包含工作目录、摘要、用量和补丁。Arena 可返回全部候选的差异，其他模式最多返回四个任务的差异。客户端可能将这些内容转给自己的模型。调用 `shift_run_status` 时设置 `includeDiff: false` 仅省略该次回复中单列的补丁。
- **本机存储**包括 Git 工作树和会话、事件数据库（Windows 默认路径为 `%APPDATA%\Shift\data\mcp-runtime\shift.sqlite`）。Shift 不会自动上传整个仓库或数据库。请勿在代理可读的文件和日志中保留密钥。下载软件包、使用原生 CLI 和运行测试时可能另有网络请求。

<a id="resume-arena"></a>
#### 恢复中断的 Arena 任务

在桌面版或 Web 版打开原会话的并行任务，选择「继续未完成的分工」。从 CLI 启动的任务，请等原进程退出后把下方 `RUN_ID` 替换为启动时输出的 `Arena runId`。首次指定过 `--data-dir` 的，请在命令末尾加上相同参数和目录。

```bash
npx -y https://github.com/chen9965/shift/releases/download/v0.4.0/shift-run-cli-0.4.0.tgz arena --resume RUN_ID
```

仅支持已暂停的 Arena Fast 和 Arena。已完成的分支、原模型和审批设置会保留。中断的步骤从头执行，继续消耗额度。写入任务要求原项目仍在同一提交、工作区干净，且已完成的候选工作树与快照一致。缺少快照的旧写入任务无法验证。

### 2. macOS / Linux / Windows · 一行命令启动本地 Web 工作台（免克隆、免下 Electron）

需要 Node.js 24+ 与 Git，在任意项目目录直接执行即可：

```bash
npx -y https://github.com/chen9965/shift/releases/download/v0.4.0/shift-run-cli-0.4.0.tgz
```

或从源码本地构建启动：

```bash
git clone --branch v0.4.0 --depth 1 https://github.com/chen9965/shift.git
cd shift
npm ci
npm --prefix desktop ci
npm run build:web
npm run web -- --no-workspace
```

Web 服务监听 `127.0.0.1`。单行命令会授权访问当前目录，源码示例启动时不预先授权任何目录。需要指定项目时可用 `--workspace` 加目录路径。远程运行可加 `--no-open`。在启动服务的终端按 `Ctrl+C` 即可停止本机服务。

### 3. Windows x64 · 原生桌面安装包

- **让现有 AI Agent 自动安装**：直接把下面这句话贴给 Claude Code、Codex 或 OpenCode：
  ```text
  阅读 https://github.com/chen9965/shift/blob/v0.4.0/AGENTS.md，从 https://github.com/chen9965/shift/releases/tag/v0.4.0 下载 Windows x64 安装程序和两个 PowerShell 脚本，按 SHA256SUMS 逐个校验，安装 Shift 并接入我当前的模型。
  ```
- **手动安装**可从 [v0.4.0 发布页](https://github.com/chen9965/shift/releases/tag/v0.4.0) 获取 `Shift-Setup-0.4.0-x64.exe` 和 `SHA256SUMS`。自动化脚本 `Install-Shift.ps1` 和 `Connect-Shift.ps1` 可选。

### 4. 从源码启动原生 Electron 桌面版（macOS / Linux / Windows）

```bash
git clone --branch v0.4.0 --depth 1 https://github.com/chen9965/shift.git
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
### 并行怎么选

| 场景 | 做法 |
| --- | --- |
| 同一个 Bug，有两种合理修法 | `--tier fast` 让两路分别实现，独立测试角色先写验收条件，裁判再检查两个补丁。 |
| 多个补丁都过了现有测试 | `--tier full` 增加第三路实现和差分测试，专门寻找让候选行为不一致的输入。 |
| 多个子任务互相依赖 | 用 MCP 的 `shift_parallel_run` 编排依赖图。就绪的任务可以同时开始，下游按职责接收上游结论和文件记录。 |

[隔离条件](src/server/git.ts)满足时，并发写入可以放到不同的 Git 工作树。合入前请核对代码差异和测试结果。简单的单行修改通常不需要多轮模型调用，优先把并行留给容易遗漏边界条件的任务。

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
| **本机原生订阅** | 复用已登录的 Claude Code、Codex、OpenCode 和 Antigravity。可用模型与额度取决于提供商。 |
| **Models.dev 280+ 与四协议网关** | 原生支持 `openai-compatible`、`openai-responses`、`anthropic-messages`、`google-generative`；桌面端凭据存入系统加密库（DPAPI / Keychain），Web 模式读取环境变量，绝不明文落盘。 |
| **本地推理网关** | 零密钥直连 **Ollama**、**LM Studio** 与 **Magpie**。 |
| **多账户故障转移** | 同一模型可编排有序账户池，首字节前遇 `429 / 502 / 503 / 504 / 529` 可切换至下一健康节点，全程记入会话轨迹。 |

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
## HARD-51 历史评测（Flash 1017）

这是 Shift Arena v5 在 11 个仓库上的一次历史记录，采用独立容器评测。v0.4.0 尚未按同一条件复测，以下分数和费用仅对应当次运行。

| 公开记录 | 结果 |
| --- | --- |
| DeepSeek V4.1 Flash **1017** | 48/51 通过（94.12%），失败题为 #7、#18、#48 |
| OpenCode Go 额度折算 | 共 $19.52，含失败题平均每题 $0.38 |
| 当时 API 标价估算 | 共 $32.53，含失败题平均每题 $0.64 |

**版本说明** · 这次使用的是 1017。仓库保存的[单 Agent 参考值](experiments/swebench-pro/runner.mjs#L47)为 **45/51（88.24%）**，与 Shift 的 48/51 相差 3 题（5.88 个百分点）。[DeepSeek 于 12 月 14 日发布了 1214](https://api-docs.deepseek.com/updates/)，HARD-51 尚未使用 1214 复测。

两种价格对应同一次运行，不相加，均未计入运行容器的费用。Flipt 第 15 题和 Open Library 第 33 题记录了改用候选 C，Navidrome 第 39 题记录了回滚。公开资料没有同条件的单模型逐题对照，无法据此断言并行净增了几题。

在源码根目录执行 `node experiments/swebench-pro/ledger.mjs` 即可离线复算表格。原始补丁和评测日志未随仓库发布。复算只检查表格，独立复评需要重新运行评测。

[提交一个补丁分歧案例](https://github.com/chen9965/shift/issues/new?template=arena-case.md) · [逐题记录和重跑方法](experiments/swebench-pro/README.md) · [评测代码](experiments/swebench-pro/agents.mjs) · [v0.3.0 演示](assets/out/shift-v0.3.0-launch.mp4)

---

## Terminal-Bench 4.1 三题实测（Flash 1214）

V7 研究版通过 **2/3**，与原版 V5 持平。历史单 Flash 为 **0/3**。两版并行都多过了 WAL 恢复和 MVCC 压缩，三组都没解决会话窗口问题。三组运行预算不同。此结果仅适用于这三个选定任务，不能代表桌面版 v0.4.0 或完整榜单。

[查看各候选的得分、费用与限制](experiments/terminal-bench-4.1/README.md)。在仓库根目录执行 `node experiments/terminal-bench-4.1/recount.mjs` 即可离线复算。

---

## 代码结构与开发

| 路径 | 职责 |
| :--- | :--- |
| [`src/cli.ts`](src/cli.ts) 与 [`src/core/native-ui.ts`](src/core/native-ui.ts) | CLI 入口（`shift` / `shift mcp` / `shift arena` / `shift setup`）、本地 Web 启动与系统目录集成 |
| [`src/mcp`](src/mcp) 与 [`skills/shift-arena`](skills/shift-arena/SKILL.md) | 零依赖 stdio MCP 服务端、无头并行调度运行时与标准 `skills.sh` 便携技能包 |
| [`src/server`](src/server) | 本地编排服务、自适应 Arena 团队调度（`teams.ts` / `team-plan.ts`）、规则审批护栏（`approval-policy.ts`）、四协议模型路由 |
| [`src/shared`](src/shared) | 并行任务拓扑、交接、裁决卡与审批共享类型定义 |
| [`desktop/src`](desktop/src) | 中英双语（`EN / 中文`）Vue 3 工作台前端（像素办公室、可导出 PNG 裁决卡、并行看板、统一 Diff、Skill 市场与规则管理） |
| [`desktop/electron`](desktop/electron) | Electron 桌面壳层、系统加密凭据库集成与 Windows 安装接入 |
| [`experiments/swebench-pro`](experiments/swebench-pro/README.md) | HARD-51 离线评测脚本、51 题记录与成本报告 |

- **本机存储路径**可通过 `SHIFT_DATA_DIR`、`SHIFT_DESKTOP_USER_DATA`、`SHIFT_DESKTOP_CACHE_DIR` 指定。详见 [MCP 数据流](#mcp-数据流-v040) 和 [SECURITY.md](SECURITY.md)。
- **参与贡献**：欢迎查阅 [CONTRIBUTING.md](CONTRIBUTING.md) 或通过 [Issues](https://github.com/chen9965/shift/issues) 反馈问题与复现结果。

## 许可证

Shift 源码采用 **MIT 许可证**（[LICENSE](LICENSE)）。随包分发的字体、图标与第三方组件保留各自许可，详见 [licenses](licenses) 与 [scripts/distribution-notices.mjs](scripts/distribution-notices.mjs)。
