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
  <a href="https://github.com/chen9965/shift/releases/tag/v0.4.1-preview.15"><img src="https://img.shields.io/badge/preview-v0.4.1--preview.15-365ABA?style=flat-square" alt="Preview v0.4.1-preview.15" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-1F2937?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/platforms-macOS%20%7C%20Linux%20%7C%20Windows-4B5563?style=flat-square" alt="macOS | Linux | Windows" />
  <a href="#benchmarks"><img src="https://img.shields.io/badge/HARD--51%20%281017%29-48%2F51%20historical-16A34A?style=flat-square" alt="历史评测 Flash 1017 · HARD-51 48/51" /></a>
</p>

<p align="center">
  <strong><a href="https://github.com/chen9965/shift/releases/download/v0.4.1-preview.15/Shift-Setup-0.4.1-preview.15-x64.exe">下载 Windows x64 预览版</a></strong> · <a href="https://github.com/chen9965/shift/releases/tag/v0.4.1-preview.15">v0.4.1-preview.15 发布页</a> · <a href="#mcp-and-skills">CLI / MCP</a><br />
  <a href="README.md">English</a> · <strong>简体中文</strong> · <a href="#快速开始">快速开始</a> · <a href="#architecture">独特架构</a> · <a href="#skill-market">Skill 市场</a> · <a href="#benchmarks">实测基准</a>
</p>

**缓存有效期设为 0，重启后却变成了 60 秒。** 两个补丁都能处理未设置和正常值。一个写成 `ttl || 60`，另一个写成 `ttl ?? 60`。只要有人在看补丁前先写下“传入 0 应该得到 0”，差别就出来了。

[Fast 模式](src/server/team-plan.ts)让同一模型分头做三件事。两路分别尝试最小改动和边界保护，第三路只根据需求设计测试。最后，裁判对照测试证据和代码差异给出修复。上面是示例，实际案例见[逐题记录](experiments/swebench-pro/README.md#task-ledger)。

**历史评测** · DeepSeek V4.1 Flash **1017** 在 SWE-bench Pro V2 的 HARD-51 子集通过 **48/51**。平均每题折合 **$0.38 的 OpenCode Go 额度**，按当时 API 标价估算为 **$0.64**。v0.4.1-preview.15 尚未复测这组题。[查看逐题记录与计算方法](#benchmarks)

**v0.4.1-preview.15** · [试用 Arena Adaptive](#adaptive) · [稳定版 v0.4.0](https://github.com/chen9965/shift/releases/tag/v0.4.0) · [查看并行调度源码](src/server/teams.ts)

![Shift 并行任务的代码差异审阅](assets/images/ui-diff.png)

---

## 快速开始

**Windows x64** 可直接[下载并安装 Shift](https://github.com/chen9965/shift/releases/download/v0.4.1-preview.15/Shift-Setup-0.4.1-preview.15-x64.exe)。在「设置」中连接模型，回到输入框确认模型名称。模型调用会消耗对应服务商的额度。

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
# 从仓库安装便携技能。如需固定在 v0.4.1-preview.15，请改用下方 setup 命令。
npx skills add chen9965/shift

# 在当前项目注册 MCP（macOS、Linux 或 WSL）。原生 Windows 请使用下方 JSON。
claude mcp add shift -- npx -y https://github.com/chen9965/shift/releases/download/v0.4.1-preview.15/shift-run-cli-0.4.1-preview.15.tgz mcp

# 安装本预览版的随附技能，保留已有同名目录
npx -y https://github.com/chen9965/shift/releases/download/v0.4.1-preview.15/shift-run-cli-0.4.1-preview.15.tgz setup --install-skills

# 在干净的 Git 项目根目录运行 Arena Fast，按实际问题修改引号内的目标
npx -y https://github.com/chen9965/shift/releases/download/v0.4.1-preview.15/shift-run-cli-0.4.1-preview.15.tgz arena "修复重试退避的边界 bug" --tier fast
```

#### Windows 11 接入 Claude Code

确保 PATH 中有 Node.js 24+ 和 `npx`。将下面的 `shift` 项合并到 `%USERPROFILE%\.claude.json` 顶层的 `mcpServers`，保留其他配置。这会对[所有项目](https://code.claude.com/docs/en/mcp#user-scope)生效，与上面的注册命令二选一。

```json
{
  "mcpServers": {
    "shift": {
      "command": "cmd.exe",
      "args": ["/d", "/c", "npx", "-y", "https://github.com/chen9965/shift/releases/download/v0.4.1-preview.15/shift-run-cli-0.4.1-preview.15.tgz", "mcp"],
      "env": {}
    }
  }
}
```

重启 Claude Code，在 PowerShell 运行 `claude mcp get shift`，确认状态为 `Connected`。在 Claude Code 输入 `/mcp`，检查是否有 `shift_connections`、`shift_arena_solve`、`shift_parallel_run` 和 `shift_run_status`。开始任务前可调用 `shift_connections` 查看可用模型。

可复用已登录的原生 CLI，或在启动 Claude Code 的环境中设置服务商密钥。请勿把密钥写入 JSON。[v0.4.1-preview.15](src/mcp/runtime.ts) 自动识别 `DEEPSEEK_API_KEY`、`OPENROUTER_API_KEY`、`OPENAI_API_KEY`、`ANTHROPIC_API_KEY`、`GEMINI_API_KEY` 和 `AIMLAPI_API_KEY`。感谢 [@NikolayAIML](https://github.com/NikolayAIML) 在 [PR #5](https://github.com/chen9965/shift/pull/5) 中加入 AI/ML API 环境变量支持，并将其列入常用服务商。

#### MCP 数据流 (v0.4.1-preview.15)

- **模型服务商**收到各[子代理](https://github.com/chen9965/shift/blob/v0.4.1-preview.15/src/server/team-plan.ts)的目标、分工和相关技能指令。请求还可包含上游结果、文件引用或节选、该 Shift 会话的历史消息，以及[工具返回](https://github.com/chen9965/shift/blob/v0.4.1-preview.15/src/server/api-model.ts)的文件内容、代码差异与测试输出。审核模型还可能收到补丁检查结果和代码片段。
- **MCP 客户端**收到的[运行结果](https://github.com/chen9965/shift/blob/v0.4.1-preview.15/src/mcp/server.ts)可包含工作目录、摘要、用量和补丁。Arena 可返回全部候选的差异，其他模式最多返回四个任务的差异。客户端可能将这些内容转给自己的模型。调用 `shift_run_status` 时设置 `includeDiff: false` 仅省略该次回复中单列的补丁。
- **本机存储**包括 Git 工作树和会话、事件数据库（Windows 默认路径为 `%APPDATA%\Shift\data\mcp-runtime\shift.sqlite`）。Shift 不会自动上传整个仓库或数据库。请勿在代理可读的文件和日志中保留密钥。下载软件包、使用原生 CLI 和运行测试时可能另有网络请求。

<a id="resume-arena"></a>
#### 恢复中断的 Arena 任务

在桌面版或 Web 版打开原会话的并行任务，选择「继续未完成的分工」。从 CLI 启动的任务，请等原进程退出后把下方 `RUN_ID` 替换为启动时输出的 `Arena runId`。首次指定过 `--data-dir` 的，请在命令末尾加上相同参数和目录。

```bash
npx -y https://github.com/chen9965/shift/releases/download/v0.4.1-preview.15/shift-run-cli-0.4.1-preview.15.tgz arena --resume RUN_ID
```

可以恢复已暂停的 Fast、Full 和 Adaptive 任务。已完成的分支、原模型和审批设置会保留。中断的步骤从头执行，继续消耗额度。写入任务要求原项目仍在同一提交、工作区干净，且已完成的候选工作树与快照一致。缺少快照的旧写入任务无法验证。

**在本预览版中验收结果**

- 从主对话查看交付进度、峰值并行数和模型返回的用量。中断请求可能没有用量，界面会标注部分计量。选择「比较候选」查看各路答案。
- 写入任务请保留原分支和原提交。点「查看选中改动」核对差异。候选改动或原分支变化后，旧的验收结果会失效。未经完整验收的版本需要手动确认。
- 「应用改动」把补丁暂存到原工作区，提交由你决定。如果已撤销这份补丁，切回干净的原分支并刷新差异，再选择「重新应用」。普通重试不会把已撤销的改动写回来。

### 2. macOS / Linux / Windows · 一行命令启动本地 Web 工作台（免克隆、免下 Electron）

需要 Node.js 24+ 与 Git，在任意项目目录直接执行即可：

```bash
npx -y https://github.com/chen9965/shift/releases/download/v0.4.1-preview.15/shift-run-cli-0.4.1-preview.15.tgz
```

或从源码本地构建启动：

```bash
git clone --branch v0.4.1-preview.15 --depth 1 https://github.com/chen9965/shift.git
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
  阅读 https://github.com/chen9965/shift/blob/v0.4.1-preview.15/AGENTS.md，从 https://github.com/chen9965/shift/releases/tag/v0.4.1-preview.15 下载 Windows x64 安装程序和两个 PowerShell 脚本，按 SHA256SUMS 逐个校验，安装 Shift 并接入我当前的模型。
  ```
- **手动安装**可从 [v0.4.1-preview.15 发布页](https://github.com/chen9965/shift/releases/tag/v0.4.1-preview.15) 获取 `Shift-Setup-0.4.1-preview.15-x64.exe` 和 `SHA256SUMS`。自动化脚本 `Install-Shift.ps1` 和 `Connect-Shift.ps1` 可选。

### 4. 从源码启动原生 Electron 桌面版（macOS / Linux / Windows）

```bash
git clone --branch v0.4.1-preview.15 --depth 1 https://github.com/chen9965/shift.git
cd shift
npm ci
npm --prefix desktop ci
npm run build:desktop
npm run desktop
```

桌面版额外提供系统级加密凭据库（DPAPI / Keychain）与托盘提醒。如需构建 Windows NSIS 安装包与 SHA-256 校验清单，运行 `npm run package:win`（产物输出至 `desktop/release/<版本>/publish/`）。整理发布文件前，脚本会从源码重新生成服务，直接核对安装包里的后端和 `app.asar`。发布流程在 `npm pack` 之后还会逐一核对 CLI 的运行文件。在对应的构建目录中，可用 `node scripts/release-assets.mjs --local --verify` 只读复核预览包。

---

## 核心优势

<a id="architecture"></a>
### 并行怎么选

| 场景 | 做法 |
| --- | --- |
| 同一个 Bug，有两种合理修法 | `--tier fast` 让两路分别实现，独立测试角色先写验收条件，裁判再检查两个补丁。 |
| 多个补丁都过了现有测试 | `--tier full` 增加第三路实现和差分测试，专门寻找让候选行为不一致的输入。 |
| 其中一路可能卡住，或需要按反例修正 | 预览版的 `--tier adaptive` 单独封存两份候选，按进展分配调用。交叉检查发现问题或测试证据不足时，加派一个隔离的修复任务。 |
| 多个子任务互相依赖 | 用 MCP 的 `shift_parallel_run` 编排依赖图。就绪的任务可以同时开始，下游按职责接收上游结论和文件记录。 |

[隔离条件](src/server/git.ts)满足时，并发写入可以放到不同的 Git 工作树。合入前请核对代码差异和测试结果。简单的单行修改通常不需要多轮模型调用，优先把并行留给容易遗漏边界条件的任务。

<a id="adaptive"></a>

#### 试用 Arena Adaptive

在「并行 → 配置分工」选择 **Arena Adaptive**，或使用下面的命令。MCP 可向 `shift_arena_solve` 传入 `tier="adaptive"`。默认仍为 Fast。

连接模型并安装 Node.js 24 或更高版本后，在干净的 Git 仓库根目录运行以下命令。各候选会消耗模型额度。

```sh
npx -y https://github.com/chen9965/shift/releases/download/v0.4.1-preview.15/shift-run-cli-0.4.1-preview.15.tgz arena "修复事务中断后重复写入的问题，验证重试不会重复提交" --tier adaptive -w "."
```

- A、B 各写一份，独立测试角色提供反例。交叉检查发现可复现的问题，或没有完整验证记录时，才会派 C 修复。系统优先选择有当前测试证据的完整候选，再参考审查意见。文件类型和权限允许时，C 的独立工作树接续整份已封存的改动。它必须自己重新验证。未找到完整候选、文件策略不允许自动写入或涉及删除、改名等操作时，C 从原始版本开始。终审只比较可核对的改动，可以弃权。未完成的候选只能标为待复核。没有自动合入。
- 支持专用工具的审查会话可按文件偏移读取大补丁的后续内容。仅允许读取当前任务已核对过的候选。写入候选检查原项目能否接收这些文件，权限预检不改变文件权限，也不能替代实际应用时的复核。
- 内置 API 候选准备交卷时，如果改动无法交付、缺少验证或测试已过期，且至少还剩两步，Shift 会返回一次具体原因。修正和复测从当前额度中扣除。同一条测试只看最后一次结果。通过、失败、结果过期和无法确认分别记录。系统不会自动执行其他候选提供的命令。
- 使用 Responses 接口时，交叉检查和终审的单次输出从 16,384 个 token 起算。若模型报告输出截断，下一次可用量翻倍，最多两次。截断产生的用量保留，残缺的选择不生效。单模型和写入候选不使用这项设置。
- 适用于内置 API 候选执行器。第 40 步检查一次实际改动。有新文件树时最多再分配 16 步，只有新测试记录时最多再分配 8 步。单个候选最多追加 64 步，所有候选共用 96 步追加额度。重复读取和直接继承的文件本身不延长。传输重试可能增加实际请求数，调用步数不能代替费用上限。其他模式与外部命令行客户端保持各自的限制。
- 可供审查的补丁副本保存在 Shift 数据目录的 `arena-patches/`，可能包含项目代码。保留该目录和工作树供本地核对，勿提交这些数据。重新审查仍会验证实际工作树、原分支和版本。只读模式仅对比方案，不写入候选或追加修复。
- 第 16、28 步在已有调用窗口内检查交付风险。终审保留独立反例、封存补丁和实际测试结果，按补丁摘要排列，去掉作者自评和前序推荐。候选字母不变。

#### 可选的 Linux 命令写入保护

Git 工作树为每名作者提供独立的文件。子进程仍可能通过绝对路径写回原项目。在支持 [Landlock ABI 3](https://docs.kernel.org/6.8/userspace-api/landlock.html) 的 Linux 主机上，可以在 Shift 源码或解包目录里使用以下命令。编译需要相应的 Linux 头文件。成功后从同一个终端启动 Shift。保护程序须位于项目之外。只配置自己构建并信任的程序。

```sh
guard_dir=$(mktemp -d) &&
cc -std=c11 -O2 -fstack-protector-strong -D_FORTIFY_SOURCE=2 native/shift-write-guard.c -o "$guard_dir/shift-guard" &&
chmod 0500 "$guard_dir/shift-guard" &&
export SHIFT_LINUX_WRITE_GUARD="$(realpath "$guard_dir/shift-guard")"
```

启用后，内置隔离会话的外部命令和后代进程只获准写候选目录、本轮私有临时目录和 `/dev/null`。只读验证的命令只能写临时目录和 `/dev/null`。脚本请读取 `TMPDIR`。本轮结束即清理该临时目录，正式成果应写入候选。配置的保护程序无法启动或内核不支持时，命令不会无保护地执行。未配置的环境和 Windows 仍按原审批和工作树机制工作。

这层限制针对文件内容及目录项的写入，不限制读取、网络和部分元数据操作，也不覆盖独立的第三方 CLI。运行不受信任的代码应使用隔离容器，并在交付前检查原始工作树。

#### 预览版的模型与审批

使用 Chat Completions 或 Responses 接口时，模型在同一条回复里连续要求读取多个文件，Shift 可以同时处理最多 8 个只读操作。会话记录和发回模型的结果都保留原顺序。写文件、执行命令和派工会等前面的读取结束。这个数量只约束单条回复里的读取，子代理数量由分工决定。

默认配置下，新候选工作树保存在 Shift 数据目录的 `worktrees/` 中，不会出现在项目的 `git status` 里。验收前请保留该目录。旧会话仍使用原路径。

窄窗口中，点左上角打开会话侧栏，按 **Esc** 收起，或用 **Ctrl+B** 切换。拉宽窗口后，侧栏会恢复原来的展开或收起状态。

在主对话展开**比较候选**，可以直接查看每份改动。同名文件按候选区分，查看差异后返回可继续比较。候选文字标明为模型自述。重新打开会话时，Shift 会核对原工作区和旧版验收记录。如果旧版把全部跳过的 Python 测试判成通过，这条命令会标为未确认，应用补丁前需要复核。其他候选保留各自的结果。复查在本地完成，保留原始记录，不会重新调用模型。相同命令使用同一编号，命令相同也要核对测试覆盖范围。若裁判选中的补丁测试失败，Shift 会保留失败原因和待复核的差异，不会自动切换或应用补丁。

1. 在新会话中选择**并行**，直接输入目标。自动分工可以直接回答无需协作、文件或工具的简单问题。需要独立核对时，写清楚要分别检查什么。
2. 想让不同的模型分工，打开**配置分工**。主模型负责规划和汇总，执行模型负责子任务。执行模型默认跟随主模型，也可单独选连接及型号。Arena 由执行模型生成候选和独立检查，主模型终审。
3. 在原会话查看结果，点子任务可看各自过程。展开用量查看请求次数（含重试）、峰值并行和各模型用量。部分记录会标出。OpenAI 返回截断或失败时，已报告的用量仍会计入本轮。缺失费用不能按零计算。[OpenCode 的额度消耗、余额扣款和标价](https://opencode.ai/docs/console/api/inference/#cost)单独列出，不能相加。

普通并行任务会把子会话、输入和分工一起保存。正在排队时可以停止，收紧审批权限也会在首次请求前生效。一个子任务登记失败时，已就绪的其他子任务仍可继续。打开主会话就能看到完成回执。如果回执保存失败，任务会标为失败，子会话保留已收到的回答和用量。Arena 仍会单独核对候选工作树和验收记录。

子代理请求审批时，主会话通知和子会话请求一同保存。只有审批结果写入成功，等待中的操作才会继续。保存工作区权限规则需要已选定的工作区。

在源码目录构建后，可直接运行以下命令。请把模型和连接替换成实际 ID。两个模型来自同一连接时可省略 `--worker-connection`。

```bash
node dist/cli.js setup --mcp-json
node dist/cli.js connections --json
node dist/cli.js arena "检查重试边界与失败恢复" --tier fast --read-only --connection MAIN_ACCOUNT_ID --model MAIN_ID --worker-connection ACCOUNT_ID --worker-model WORKER_ID --json
```

- `setup --mcp-json` 输出当前安装的本地启动配置。保留安装目录，把 `shift` 一项合并到支持 `mcpServers` 的客户端。需要访问项目时，在工具调用中指定工作目录。每个同时运行的服务可通过 `--data-dir` 指定独立目录。
- MCP 的 `shift_parallel_run` 与 `shift_arena_solve` 支持 `workerModel`、`workerConnectionId` 和 `taskSkillId`。在 Arena 中，`--task-skill SKILL_ID` 只给候选方案使用本机已安装的技能。恢复已有任务时使用原配置，`--resume` 只可附加 `--data-dir` 或 `--json`。

用 `node dist/cli.js connections --json` 查看账号 ID，对应 MCP 的 `shift_connections`。查询和执行时使用同一个 `--data-dir`。有已保存的选择或只有一个已配置账号时可以直接运行。有多个账号且没有默认选择时，用 `--connection` 指定哪个账号接收任务并计费。仅填模型名无法区分账号。迁移自定义网关后，请一起设置 `SHIFT_BASE_URL` 和 `SHIFT_API_KEY`，并指定模型。原有任务保留原连接。

Arena 验收会核对候选当时的 Git 快照。删除测试或将其移出可识别的测试路径，需要人工复核。Python unittest 只有跳过或预期失败时不算通过。Node 以 TAP 或 spec 的最终通过数为准，日志里提到的旧成绩不计入。标注 `[no tests to run]` 的 Go 包不提供通过证据。重开任务时，Shift 会在本地复核旧记录，撤回缺少证据的推荐。超过 12 MiB 的补丁需手动核对。MCP 会隐藏命中敏感内容规则的差异，其他候选仍可查看。分享前请自行核对内容。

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
### 技能市场与常用代理

在侧栏或输入框的 **+** 中打开技能市场。预览版支持按累计安装量查看技能，也可以按趋势浏览，或粘贴 GitHub 链接。先核对来源、版本、许可、说明和附带文件。

- **用于本次并行**会保留草稿。**仅安装**把技能留在本机，之后需要时再选。已安装技能按需查找和加载。
- **设为团队常用**可以把产品评审、测试设计等工作方法保存为常用代理，在分工时指定各自的模型和职责。公开方法的作者不会参与任务。实际执行者是你选择的模型。
- 预览版 CLI 的 `setup --install-skills` 会跳过已有同名目录，保留你修改过的内容。

<table>
  <tr>
    <td width="50%"><img src="assets/images/ui-skill-market.png" alt="内置 Skill 市场：Garry Tan、Matt Pocock 与 Obra 专家技能" /></td>
    <td width="50%"><img src="assets/images/ui-employees.png" alt="已保存的常用代理和并行编排配置" /></td>
  </tr>
  <tr>
    <td align="center"><sub>技能市场 · 查看来源与版本</sub></td>
    <td align="center"><sub>常用代理 · 为团队分配技能和模型</sub></td>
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

这是 Shift Arena v5 在 11 个仓库上的一次历史记录，采用独立容器评测。v0.4.1-preview.15 尚未按同一条件复测，以下分数和费用仅对应当次运行。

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

V7 研究版通过 **2/3**，与原版 V5 持平。历史单 Flash 为 **0/3**。两版并行都多过了 WAL 恢复和 MVCC 压缩，三组都没解决会话窗口问题。三组运行预算不同。此结果仅适用于这三个选定任务，不能代表桌面版 v0.4.1-preview.15 或完整榜单。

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
