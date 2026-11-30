# shift · 运维手册（OPS RUNBOOK）

> 上游唯一事实来源：`docs/_CORE-BRIEF.md`。本文与 brief 冲突时以 brief 为准。
> 本文只讲一件事：**怎么把一次真实的夜间 shift 跑完，并且第二天早上还能合并。**
>
> 所有 `[实测]` 标记的事实来自 `docs/15-FIELD-NOTES.md`，不要重新猜。
> 所有 `[未能核实]` 标记的条目说明本次未能联网确认，按该条执行前先自己验一次。

---

## 0. 读之前必须知道的三件事

### 0.1 本文的命令是「契约」，不是「现状」

`docs/02-TECH-SPEC.md` §3 定义了 6 个命令 + 4 个辅助命令的完整行为。
当前仓库里只有 `src/core/*` 与 `src/util/*`，`src/cli.ts` 尚未落地（见 `HANDOFF.md`：代码从 12/05 起由 GPT 按 `06-GPT-TASKS.md` 写）。

所以：

- 命令报 `unknown command` / `Unknown option` → **是构建落后于规格，不是你的用法错**。
- 命令报 `not a shift repository` → 先 `shift init`。
- 命令行为与本文不符 → 以本文（= 规格）为准，记一条 issue，不要改自己的用法去迁就实现。

### 0.2 三个不变式（整晚都靠它们成立）

| # | 不变式 | 破坏了会怎样 |
|---|---|---|
| 1 | `session.baseCommit` 写入后不再变化 | 所有 diff / 越界判定 / 遥测全部失去基线，report 变成噪音 |
| 2 | supervisor 是 `.shift/sessions/<id>/` 的唯一写入者 | 两个人同时写 `worker.json` → 成本/状态错乱，且不知道怎么错的 |
| 3 | agent 的 cwd 永远是它自己的 worktree | agent 走出 cwd 去改主仓，等于绕过了整个隔离模型 |

### 0.3 本文的路径约定

```
<repo>/                       仓库根
<repo>/.shift/                只有 supervisor 写；纯 JSON；可 cat / tar / 人肉修
<repo>/.shift-worktrees/<w>/  每个 worker 的 checkout；agent 的 cwd
```

> ⚠️ **已知不一致（必须知道，否则命令会打空）**：母版 §3.6 要求 worktree **默认放仓库同级**（`../.shift-worktrees/`），理由是 Windows 路径预算 + 主仓 grep 会扫到兄弟工位；而规格 §2.4 与参考实现放在 `<repo>/.shift-worktrees/`。
> 本文所有命令**不硬编码 worktree 路径**，一律用 `git worktree list --porcelain` 定位 —— 两种布局都能用。
> 落地时用一个配置项钉死它，不要靠文档记忆。

---

## 1. 第一次运行（保姆级）

目标：从一台干净的机器，到 `shift ls` 里出现 4 个 `done`。
每一步都给：命令 → 预期输出 → 输出不对怎么办。

### 1.0 先确认你不是在别人的机器上跑

```bash
git --version
node -v
npm -v
```

预期：

```
git version 2.45.2          # 必须 ≥ 2.20（worktree list --porcelain 的起点）
v20.11.0                    # 必须 ≥ 18.17（package.json engines）
10.2.4
```

**不对怎么办**

| 看到 | 处理 |
|---|---|
| `git version 2.17` / 2.19 | 升级 git。`git worktree list --porcelain` 在 2.20 才落地，E-GIT-2 |
| `v18.16.0` | 升 Node。macOS/Linux：`nvm install 20 && nvm use 20`；Windows：`winget upgrade OpenJS.NodeJS.LTS` |
| `node: command not found` | 见 1.1 |

### 1.1 装 Node

**macOS**

```bash
# 推荐 nvm（不污染系统 Node，也不需要 sudo）
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
exec "$SHELL" -l
nvm install 20
node -v
```

**Linux**

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
exec "$SHELL" -l
nvm install 20 && nvm alias default 20
node -v
```

**Windows（PowerShell）**

```powershell
winget install --id OpenJS.NodeJS.LTS -e
# 新开一个 PowerShell 窗口（PATH 才会刷新）
node -v
npm -v
```

预期：`v20.x` 或 `v22.x`。

**不对怎么办**

| 看到 | 处理 |
|---|---|
| `npm WARN EACCES` / `Permission denied` 装全局包时 | 不要用 `sudo npm`。改用 nvm（上面），或 `npm config set prefix "$HOME/.npm-global"` 并把 `$HOME/.npm-global/bin` 加进 `PATH` |
| Windows `node` 能跑但 `npm` 报 `因为在此系统上禁止运行脚本`（PowerShell 执行策略错误） | `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| Windows 装完 `node -v` 仍是旧版 | 关掉所有终端重开；`Get-Command node` 看是不是命中了 `C:\Program Files\nodejs\node.exe` 之外的旧路径 |

### 1.2 装一个 agent CLI（shift 自己不调用模型 API）

> **shift 不带 key、不代理请求、不联网。** 它只是 shell out 到你已有的 harness。
> 所以这一步等于「确认你本来就有的那个订阅能无人值守跑」。

四选一，装一个就够：

**Claude Code**（成本最准，因为它吐 `total_cost_usd`）

```bash
npm i -g @anthropic-ai/claude-code
claude --version
```

**OpenAI Codex**

```bash
npm i -g @openai/codex
codex --version
```

**aider**

```bash
python -m pip install aider-install && aider-install
# 或：pipx install aider-chat
aider --version
```

**Gemini CLI**

```bash
npm i -g @google/gemini-cli
gemini --version
```

预期：一行版本号。
`[实测·2026-12]` 当时最新：claude-code `2.1.332`、codex `0.172.0`、aider-chat `0.86.2`、gemini-cli `0.71.1`。

**然后必须做一步：验证它真的能无人值守跑完。**

这是 `shift doctor` 的第 9 项（规格 §3.9），也是全年最容易翻车的一项 —— harness 的非交互旗标**年年改**。

```bash
# 造一个一次性探针仓库
mkdir -p /tmp/shift-probe && cd /tmp/shift-probe && git init -q

# claude
echo 'Reply with exactly: SHIFT_OK' | timeout 120 claude -p 'Reply with exactly: SHIFT_OK' \
  --permission-mode bypassPermissions --output-format json | tail -c 400

# codex
timeout 120 codex exec --ask-for-approval never --sandbox workspace-write --json \
  'Reply with exactly: SHIFT_OK' | tail -c 400

# aider
timeout 120 aider --yes-always --message 'Reply with exactly: SHIFT_OK' | tail -c 400

# gemini
timeout 120 gemini -p 'Reply with exactly: SHIFT_OK' --approval-mode yolo | tail -c 400
```

Windows 上把 `timeout 120` 换成 `powershell -c "$p=Start-Process -PassThru …"` 太啰嗦，直接用：

```powershell
cd $env:TEMP; New-Item -ItemType Directory -Force shift-probe | Out-Null; cd shift-probe; git init -q
claude -p 'Reply with exactly: SHIFT_OK' --permission-mode bypassPermissions --output-format json
```

预期：输出里出现 `SHIFT_OK`，且**没有卡住等输入**。

**不对怎么办**

| 看到 | 根因 | 处理 |
|---|---|---|
| 120 秒无任何输出，进程不退出 | 它在等权限确认，而 `-p` 模式下没人能应答（E-AG-3） | 加满权限旗标：claude `--permission-mode bypassPermissions`；codex `--ask-for-approval never --sandbox workspace-write`；aider `--yes-always`。都没用 → 看 F-15 |
| `error: unexpected argument '--full-auto'` | codex 的 `--full-auto` 已被移除 `[实测]`（FIELD-NOTES §3.2） | 换 `--ask-for-approval never --sandbox workspace-write` |
| `unrecognized arguments: --yes` | aider 源码里只有 `--yes-always`，官方文档写的 `--yes` 是文档错 `[实测]` | 用 `--yes-always` |
| 需要登录 / `Please run /login` | 这个 CLI 从没在这台机器的这个用户下登录过 | 先手动跑一次交互式登录，再回来跑无人值守探针 |

### 1.3 建仓库（base 分支必须是真实存在的本地分支）

```bash
cd /path/to/your-project
git rev-parse --is-inside-work-tree        # → true
git rev-parse --abbrev-ref HEAD            # → main（须为具名分支；detached HEAD 会失败）
git status --porcelain                     # → 必须为空
```

**不对怎么办**

| 看到 | 处理 |
|---|---|
| `fatal: not a git repository` | `git init && git add -A && git commit -m "init"` |
| `HEAD`（detached） | `git switch -c main` 或 `git checkout main` |
| `main` 不存在（只有 `master`） | `git branch -M main`，或 `shift init --base master` |
| `git status` 有输出 | 先 commit 或 stash。`hire` 与 `merge` 都会因脏树退出 `3`（E-GIT-3） |

### 1.4 `shift init`

```bash
npm i -g @shift-run/cli
shift --version
shift init
```

> **绝不使用 `npx shift`** —— 那个包名被别人占了（`shift@0.1.8`，"Template framework"），`[实测]` 见 FIELD-NOTES §11.5。
> README 的 Quickstart 已在 2026-12-01 修正为 `npm i -g @shift-run/cli && shift init`。

预期输出（规格 §3.1）：

```
┌──────────────────────────────────────────────────────────┐
│  shift init                                              │
├──────────────────────────────────────────────────────────┤
│  repo        /Users/me/code/acme-api                     │
│  base        main @ 4f2c1ab                              │
│  agent       claude   (/opt/homebrew/bin/claude)         │
│  git         2.45.2        worktree ✓   longpaths ✓      │
│  budget      $12.00 / shift · 480 min · concurrency 4    │
│  locked      14 globs (package.json, tsconfig.json, …)   │
│  roots       src, lib, app, packages, test, tests, spec  │
├──────────────────────────────────────────────────────────┤
│  next        shift hire 4 --task "…"                     │
└──────────────────────────────────────────────────────────┘
```

**初始化后必须亲手做的 4 件事**（`init` 不会替你做）：

```bash
# ① 确认 .gitignore 真的覆盖了两个目录
git check-ignore -v .shift .shift-worktrees

# ② Windows：确认长路径开关与 git 侧配置
git config --get core.longpaths            # → true

# ③ 确认 rerere 开着（merge 反复重跑靠它省人力）
git config --get rerere.enabled            # → true

# ④ 确认 locked 里有你仓库的锁文件（Rust/Go/Python 项目默认表可能不够）
node -e "console.log(JSON.stringify(require('./.shift/config.json').locked,null,2))"
```

**不对怎么办**

| 看到 | 根因 | 处理 |
|---|---|---|
| `shift: no coding agent found on PATH`（退出码仍是 0） | PATH 上没有 claude/codex/aider/gemini | 装一个（1.2），或 `shift init --force --agent custom --agent-bin ./scripts/my-agent.sh`。**退出码 0 是设计**：允许先 init 再装工具 |
| `git check-ignore` 无输出（退出码 1） | `.gitignore` 没写这两行 | `printf '.shift/\n.shift-worktrees/\n' >> .gitignore`。**这条漏了，第二天 `merge` 会因脏树直接退出 3** |
| `shift: base branch \`main\` does not exist` | 你只有 master | `shift init --force --base master` |
| `core.longpaths` 为空 | Windows 首次 init 没写成功 | `git config core.longpaths true`；再不行看 F-01 |
| `cannot parse .shift/config.json` | JSON 里出现单个反斜杠（Windows 路径） | 看 F-14 |

### 1.5 `hire --dry-run`（**这一步不许跳**）

```bash
shift hire 4 --task "raise coverage on the auth module" --dry-run
```

预期：一张切分计划表，**磁盘零改动**（规格 §3.2：`--dry-run` 只打印，不建 worktree、不动磁盘）。

```
┌──────────────────────────────────────────────────────────┐
│  shift hire 4 · 2026-11-03-1422                          │
├──────────────────────────────────────────────────────────┤
│  task    "raise coverage on the auth module"             │
│  base    main @ 4f2c1ab                                  │
│  scanned 312 files → 312 assignable, 14 locked           │
├──────┬───────┬───────────────────────────────────────────┤
│  #   │ files │ owns                                      │
├──────┼───────┼───────────────────────────────────────────┤
│  1   │  79   │ src/auth/**, src/session/token.ts         │
│  2   │  78   │ src/http/**, src/middleware/rate.ts       │
│  3   │  78   │ src/billing/**, src/crypto/**             │
│  4   │  77   │ src/util/**, src/db/**                   │
└──────┴───────┴───────────────────────────────────────────┘
```

**只看三个数就够**：

1. `files` 四列之间的差 **< 30%** —— 差太多说明某个 4000 行的文件被当 1 个文件算了（规格已用字节权重修这个问题，但配置错就白搭）。
2. `owns` 里有没有 **两个 worker 指向同一目录** —— 有就是切分要出错，早上一定冲突。
3 `scanned` 与 `assignable` 的差 ≈ `locked` 的数量 —— 差得离谱说明 `roots` 扫偏了。

**不对怎么办**

| 看到 | 含义 | 处理 |
|---|---|---|
| `shift: this task cannot be parallelised`（退出 3） | 不可分：`too-few-files` / `single-dir` / `dominated-group` / `one-unit` | 这是**功能**，不是 bug（F-23）。三条正规出路：`shift hire 1`、`shift hire 4 --only src/auth --only src/http --only src/billing --only src/util`、或放宽 `.shift/config.json` 的 `roots` |
| `scanned 0 files` | `roots` 里的目录一个都不存在 | 改 `roots`；或临时 `shift hire 4 --roots . --dry-run` |
| `assignable` 少得离奇 | `.gitignore` 之外的构建产物被 `SKIP_DIRS` 跳过，或文件 > 2MB 被丢 | 正常。真需要就把源码放到 `roots` 里 |
| 计划每次都不一样 | 文件系统返回顺序变了（规格要求显式排序） | 实现 bug，记 issue；临时靠 `--only` 钉死范围 |

### 1.6 真 hire

```bash
shift hire 4 --task "raise coverage on the auth module"
```

预期：与 dry-run 同表 + 三行尾巴：

```
│  branch  shift/2026-11-03-1422/worker-{1..4}             │
│  next    shift run                                       │
```

磁盘上现在应该有：

```bash
git worktree list                      # 4 个新条目 + 主仓
git branch --list 'shift/*'            # 4 个分支
ls .shift/sessions/*/workers/          # worker-1 … worker-4
```

**不对怎么办**

| 看到 | 处理 |
|---|---|
| `shift: worktree path is too long for Windows` | F-01 |
| `a branch named 'shift/…/worker-1' already exists`（退出码 **255**） | F-02 |
| `is a missing but already registered worktree` | F-03 |
| `could not create worktree for worker-2` + `rolled back 1 worktree(s)` | E-WT-6。回滚是自动的，磁盘干净；按上面任一原因修完重跑 hire |

### 1.7 工位准备（缺了这节，真实项目上跑不起来）

`git worktree` **不带** `node_modules`、**不带** `.env`。这是工位不是环境（母版 §3.5）。

```bash
WT=.shift-worktrees

# ① 依赖：macOS / Linux 用符号链接，Windows 用 junction（因为 core.symlinks 常为 false）
for w in 1 2 3 4; do
  ln -s "$PWD/node_modules" "$WT/worker-$w/node_modules" 2>/dev/null || true
done

# ② 环境变量：从主仓复制（并确认它在 .gitignore 里）
git check-ignore -v .env          # 有输出才安全
for w in 1 2 3 4; do cp .env "$WT/worker-$w/.env"; done
```

**Windows（PowerShell）**

```powershell
$wt = '.shift-worktrees'
1..4 | ForEach-Object {
  cmd /c mklink /J "$wt\worker-$_\node_modules" "$PWD\node_modules"
  Copy-Item .env "$wt\worker-$_\env"
}

# 确认它是真的可用的链接（不是空目录）
Test-Path "$wt\worker-1\node_modules\.bin"
```

**验证依赖真的能跑**（这一步比复制更重要）：

```bash
cd .shift-worktrees/worker-1 && npx tsc --version && cd ../..
```

预期：打印你项目里那个 TypeScript 版本。

**不对怎么办**

| 看到 | 根因 | 处理 |
|---|---|---|
| `node_modules` 目录存在但里面空的 | Windows 上没权限建 junction | 用管理员 PowerShell，或开 Developer Mode；退路：每个 worktree 单独 `npm ci --prefer-offline`（磁盘 × 4，看 R-5） |
| `Cannot find module` / `command not found: tsc` | 链接建在了错误层级（worktree 里又套了一层） | `ls -la .shift-worktrees/worker-1 \| head`，确认 `node_modules` 是链接而非目录 |
| agent 连不上数据库 | `.env` 没复制进去，或变量被 shell 覆盖 | `cat .shift-worktrees/worker-1/.env \| head -3` |
| 4 个 worker 抢同一个数据库连接数 | 共享服务没外置 | 看 F-20 |

端口与共享服务：shift 注入 `PORT_OFFSET = <workerIndex> * 100`（母版 §3.6），所以 worker-1 用 `3000+100`。你的 dev server 必须读这个变量，否则 4 个 worker 会撞同一个端口（F-20）。

### 1.8 `run`（第一次建议前台，不要 `--detach`）

```bash
shift run --budget 12 --limit 480 --concurrency 4
```

预期：TUI 每 250ms 重绘，4 行 worker 从 `queued` → `run`，`cost` 从 `$0.00` 涨起来。

```
shift 2026-11-03-1422 · 1h 42m · $4.83/$12.00 · 自主性 1.7h / 3.5h
┌──────┬──────────────────────────────┬────────┬────────┬──────────┬────────┐
│ w    │ progress                     │ cmts   │ files  │ cost     │ status │
├──────┼──────────────────────────────┼────────┼────────┼──────────┼────────┤
│ w-1  │ ██████████░░░░░░░░░░░░  43%  │     11 │     18 │    $1.84 │ done   │
```

**三个必须盯住的早期信号**（前 15 分钟就能看出来，别等天亮）：

| 信号 | 好 | 坏 | 坏的时候 |
|---|---|---|---|
| `cost` 是否在涨 | `$0.00` → `$0.3+` 在 15 分钟内 | 40 分钟还是 `$0.00` 或 `n/a` | 成本不可得，熔断是瞎的 → F-07，**立刻停** |
| `cmts` 是否在涨 | 每 20–40 分钟 +1 | 90 分钟还是 0 | agent 在探索不提交，或权限被拒 → `shift logs 1` |
| `status` | `run 1h` | 一个 worker 立刻 `stray` | 白名单/locked 配错 → F-11 / F-12 |

**Ctrl-C 的语义**（规格 §3.2）：向所有 worker 发 kill，然后 `exit 130`。**branch 和 worktree 都保留**，可以 `shift run --resume` 接着跑。

**过夜请用 `--detach`**（规格 §3.3）：

```bash
shift run --detach
```

它 re-spawn 自己，父进程立刻退出；stdout/stderr 进 `.shift/sessions/<id>/supervisor.log`。

```bash
# 确认后台 supervisor 真的活着
cat .shift/supervisor.pid
# macOS / Linux
ps -p "$(cat .shift/supervisor.pid)" -o pid,etime,command
# Windows
Get-Process -Id (Get-Content .shift\supervisor.pid)
```

**不对怎么办**

| 看到 | 根因 | 处理 |
|---|---|---|
| `shift: another supervisor is running (pid …)` | 上一次没退干净（E-ST-3） | 先确认那个 pid 是不是真 node，再决定删 pid 文件；F-21 |
| `shift: no such session` | 没 hire 就 run | `shift hire …` 先 |
| 立刻 `exit 4` | 预算已耗尽（可能上次的 session 被 resume） | `shift ls` 看 spent；F-07 |
| worker 全 `failed` 且 `exitCode 1` | harness 参数 / 认证 / 网络 | F-15、F-18 |
| TUI 花屏 / 宽度截断 | 终端 < 80 列 | 拉宽窗口，或 `shift run --no-tui` |

### 1.9 第一晚的推荐节奏

| 时间 | 做什么 |
|---|---|
| 白天 | 1.1 → 1.7 全部做完，`shift doctor` 全绿 |
| 睡前 2h | 跑一次 **30 分钟的单工位** `shift run --budget 1 --limit 30 --concurrency 1`，确认：成本可见、能 commit、能 merge。**不要拿第一晚当试验品** |
| 睡前 1h | 按 §2 十项清单逐条打勾 |
| 睡前 10min | `shift run --detach` + 看 3 分钟日志 + 开休眠抑制（§2.6） |
| 早上 | §3 分诊 |

---

## 2. 睡前检查清单（10 项）

> 逐条打勾。**任何一条靠"应该没事"跳过的，早上都会以退出码 3 的形式回来找你。**

### 2.1 工作树干净

```bash
git status --porcelain
```

预期：**零输出**。
非空 → `hire`/`merge` 都会退出 `3`（E-GIT-3）。`git stash -u` 或 commit。

### 2.2 基线 commit 已记录

```bash
git rev-parse HEAD
git log -1 --oneline
```

把 SHA 抄进今天的笔记（或 `echo "$(git rev-parse HEAD)" > /tmp/shift-base.txt`）。
理由：这是 `session.baseCommit` 的唯一来源，也是 R-3 彻底回滚的落点。

### 2.3 预算与时限都写了数字

```bash
node -e "const c=require('./.shift/config.json');console.log('budget',c.budgetUsd,'limit',c.limitMinutes,'conc',c.concurrency,'agent',c.agent.kind)"
```

预期：`budget 12 limit 480 conc 4 agent claude`。

- `budget 0` = **关闭熔断**，等于没有上限 → 改回正数。
- 上一晚的超支比例 ≥ 80% → 今晚预算至少 ×1.5，否则会被熔断在半夜。

### 2.4 测试命令真的能跑

```bash
node -e "console.log(require('./.shift/config.json').testCommand)"
# 空串会跳过 merge 后的测试 —— 那是你最不想要的"顺利"
```

把打印出来的命令**现在跑一遍**（在干净的主仓上）：

```bash
npm test -- --runInBand        # 换成你打印出来的那一条
```

预期：退出码 `0`。
不 0 → 明早 `merge` 会把红测试算到 agent 头上（E-MG-4）。先修测试或 `shift merge --no-test`。

### 2.5 磁盘空间

```bash
# macOS / Linux
df -h .
du -sh .shift .shift-worktrees 2>/dev/null
```

```powershell
# Windows
Get-PSDrive (Get-Item .).PSDrive.Name | Select-Object Name,@{n='FreeGB';e={[math]::Round($_.Free/1GB,1)}}
'{0:N1} GB' -f ((Get-ChildItem -Recurse -File .shift-worktrees -EA SilentlyContinue | Measure-Object Length -Sum).Sum/1GB)
```

**门槛**：剩余 **≥ 5 × worktree 大小**（4 个工位 + 日志爆掉 + agent 装依赖，都是 3–10 GB 量级）。
低于 10 GB 就不要跑 8 个工位（F-06）。

### 2.6 笔记本休眠抑制（三平台写法不同，全部已验证语法）

> 这一项的失败形态最安静：机器睡了 → TCP 断 → agent 的 HTTP 请求超时 → 早上看到 4 个 `failed` 且 `killReason=orphan`。
> 便宜的保险是先跑「小规模真测一次」，再信任它。

**macOS —— `caffeinate`**

```bash
# A. 包住整个前台 run（推荐第一次用）
caffeinate -dims shift run --budget 12 --limit 480

# B. run 已经 detach 了，只想保住机器不睡：跑满 9 小时
caffeinate -dims -t 32400 &

# C. 最精确：跟住 supervisor 的 pid，它退了你也就放了
caffeinate -dims -w "$(cat .shift/supervisor.pid)" &

# 验证 assertion 真的挂上了
pmset -g assertions | grep -iE 'caffeinate|PreventUserIdleSystemSleep'
```

- `-d` 防显示器睡、`-i` 防系统 idle 睡、`-m` 防磁盘睡、`-s` 防系统睡（**仅接电源时有效**）。
- `-t` 指定秒数；**但当它包住一个命令时 `-t` 会被忽略**（man 明确写了），所以 A 式不要加 `-t`。
- 合盖仍然会让没有外接显示器的 Mac 进入 clamshell sleep —— 硬件行为，`caffeinate` 管不了。**过夜请接电源并保持开盖，或外接一台显示器**。
  `sudo pmset -a disablesleep 1` 可能可以完全禁用睡眠，但本次 `[未能核实]` 该键在你机型的 pmset 上是否存在，用前先 `pmset -g custom` 看有没有这个键。

**Linux —— `systemd-inhibit`**

```bash
# 包住 run；同时抑制 sleep / idle / 合盖
systemd-inhibit \
  --what=sleep:idle:handle-lid-switch \
  --who="shift" --why="overnight shift run" --mode=block \
  shift run --budget 12 --limit 480

# run 已 detach：单独拿一个锁，一直挂到早上
systemd-inhibit --what=sleep:idle:handle-lid-switch --who="shift" --why="overnight shift" \
  --mode=block sleep 32400 &

# 验证锁真的在
systemd-inhibit --list --no-pager | grep -i shift
```

- `--what` 的合法值（freedesktop 文档原文）：`shutdown` `sleep` `idle` `handle-power-key` `handle-reboot-key` `handle-suspend-key` `handle-hibernate-key` **`handle-lid-switch`**；省略时默认 `idle:sleep:shutdown`。
- `--mode=block` 才会硬拒；`delay` 只能拖一小会儿（时长由 `logind.conf` 决定），**不够用**。
- 无 systemd 的发行版：退路是 `xset s off -dpms`（只防 X 屏保）+ 改 `/etc/systemd/logind.conf` 的 `HandleLidSwitch=ignore`。

**Windows —— `powercfg`（三件事都要做）**

```powershell
# ① 关掉睡眠/休眠/磁盘/显示的超时（插电状态）
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
powercfg /change disk-timeout-ac 0
powercfg /change monitor-timeout-ac 0

# ② 给 node 进程挂 System 电源请求（否则某些"现代待机"机型仍会睡）
powercfg /requestsoverride process node.exe System Awaymode

# ③ 验证：现在有谁在拦着睡眠
powercfg /requests
```

- 恢复原状：先 `powercfg /query SCHEME_CURRENT SUB_SLEEP` 记下原值，早上用 `powercfg /change standby-timeout-ac <原值分钟>` 改回去。
- 解除 override：`powercfg /requestsoverride process node.exe`（不带请求类型 = 清空该进程的 override）。
- **合盖**：Windows 的「合盖动作」是独立设置，`powercfg /change` 改不到。用 `powercfg /query SCHEME_CURRENT SUB_BUTTONS` 先看清当前值，再决定要不要改成「不采取任何操作」；具体 GUID 别名随版本不同，本次 `[未能核实]` 一个通用写法，**不要照抄网上流传的 GUID**。
- 笔记本在电池上过夜：现代待机的机型即使 `standby-timeout-ac 0` 也可能进 Connected Standby。最稳的是**插电 + 不合盖**。

### 2.7 网络（不许写"检查网络"，照抄这两条）

```bash
# ① harness 的 API 端点可达（401/403/400 都算"通"，只有 000/timeout 才算不通）
curl -sS -o /dev/null -w 'anthropic %{http_code} %{time_total}s\n' https://api.anthropic.com/v1/messages
curl -sS -o /dev/null -w 'openai    %{http_code} %{time_total}s\n' https://api.openai.com/v1/models

# ② 远端可写（早上要 push 的那条路现在就要通）
git ls-remote --exit-code origin HEAD >/dev/null && echo "remote ok"
```

**判据**：

| 输出 | 含义 | 处理 |
|---|---|---|
| `anthropic 401 0.31s` | 通（没带 key 当然 401） | 好 |
| `anthropic 000` + `Could not resolve host` | DNS 挂了 / 断网 | 修网络再跑 |
| `anthropic 000` + `Operation timed out` | 被墙或被代理吞了 | 检查 `HTTPS_PROXY`；`curl -x` 试代理 |
| `time_total` > 3s | 高延迟，通宵会累积成大量超时 | 换节点；把 `--concurrency` 降到 2 |

### 2.8 进程残留：上一班的尸体清干净

```bash
# macOS / Linux：有没有 agent 还挂在上一次的工位里
ps -eo pid,etime,command | grep -F '.shift-worktrees' | grep -v grep
pgrep -af '__supervise'

# Windows
Get-CimInstance Win32_Process |
  Where-Object { $_.CommandLine -like '*shift-worktrees*' -or $_.CommandLine -like '*__supervise*' } |
  Select-Object ProcessId,ParentProcessId,Name
```

预期：**零输出**（或只有你刚刚起的那个）。

有残留 → 按平台杀干净（Windows 必须 `/T`）：

```bash
kill -TERM -<pgid>        # macOS/Linux，负号 = 整个进程组
```
```powershell
taskkill /PID <pid> /T /F  # Windows，/T 杀整棵树
```

### 2.9 worktree 目录已 gitignore

```bash
git check-ignore -v .shift-worktrees/worker-1 .shift/sessions/x
```

预期：两行，各自命中 `.gitignore` 的规则。

没有 → 立刻补：

```bash
printf '.shift/\n.shift-worktrees/\n' >> .gitignore
git add .gitignore && git commit -m "chore: ignore shift state"
```

**为什么这条最容易被忽略又最致命**：漏了它，`git status` 在主仓会显示一堆 `?? .shift-worktrees/` → 早上 `shift merge` 第 1 步「base 必须干净」直接退出 `3`，**整夜白跑**，而且错误信息只写「working tree is dirty」，不会告诉你是因为 worktree 目录。

### 2.10 分支已推远端

```bash
git rev-parse --abbrev-ref HEAD          # → main
git push -u origin main                  # 基线先上云
git ls-remote --exit-code origin main >/dev/null && echo "main is on the remote"
```

理由：早上你会 `git merge --no-ff` 一堆分支到 `main`。如果 `main` 从没推过，或者本地 `main` 领先远端 200 个 commit，那"合并后回滚"这件事就没有第二份副本可对账（R-3）。

### 2.11 十项汇总（打印出来贴屏幕）

```
[ ] 1  git status --porcelain 零输出
[ ] 2  git rev-parse HEAD 记下来了
[ ] 3  budget/limit 是正数，且 ≥ 上一晚实际花费 × 1.2
[ ] 4  testCommand 现在跑是绿的
[ ] 5  磁盘剩余 ≥ 5 × worktree 大小，且 > 10 GB
[ ] 6  休眠抑制已开：caffeinate / systemd-inhibit / powercfg，并已验证
[ ] 7  API 端点 %{http_code} 非 000；git ls-remote 通过
[ ] 8  ps/Get-CimInstance 里没有上一班的残留进程
[ ] 9  git check-ignore 命中 .shift-worktrees/
[ ] 10 git push 过，远端有 main
```

---

## 3. 早间分诊决策树

```
$ shift ls
  │
  ├── 先读顶部一行：session · status · 时长 · 总花费
  │     └── 时长明显小于 limitMinutes 且 status=aborted → 熔断或中断，先看 exit code
  │
  ├──(A) 有 done
  │     ├── 只有 done，没有 stray → shift merge --all
  │     ├── 混着 stray → merge 默认只合 done，跳过 stray（安全）
  │     ├── merge 冲突 → F-09（U 为空 = 其实已成功）/ F-10（U 非空 = 真冲突）
  │     └── 测试红 → F-24
  │
  ├──(B) 有 stray（越界 / 未提交 / 触碰 locked）—— 三查，顺序不可颠倒
  │     ├── ① 触碰 locked → 辞退，不救（F-11）
  │     ├── ② 改了同目录里别人的既有文件 → 切分切错了（F-12）
  │     └── ③ 只是没 commit → 进工位自己 commit（F-13）
  │
  ├──(C) 有 failed（退出码 ≠ 0 / 崩 / harness 报 error）
  │     ├── 日志里有 permission / approve → F-15
  │     ├── ENOENT / command not found → F-16
  │     ├── 429 / rate_limit / quota → F-18
  │     ├── killReason=orphan → 机器睡了或 supervisor 死了 → F-17 / F-21
  │     └── diff 完好但进程失败 → 可救：shift merge <w> --no-test（branch 保留）
  │
  └──(D) 全 failed / 全 killed / 0 done —— 先怀疑环境，不要怀疑 agent
        ├── supervisor.pid 存在但进程是僵尸 → kill 后 --resume（F-21）
        ├── 磁盘满（E-ST-4）→ F-06
        ├── 预算熔断（exit 4）→ grep budget .shift/sessions/<id>/events.ndjson
        ├── agent 全在同一秒失败 → 认证或网络（F-18）
        └── 以上都不是 → 重跑 1.2 的 harness 探针
```

**分诊三句话**：

1. **`done` 的数量决定今天有没有活干；`stray` 的数量决定你的切分配置对不对；`failed` 的数量决定环境还成不成立。**
2. **先合 `done`，再处理 `failed`，最后才看 `stray`** —— 因为 `stray` 的分支还在，随时能救；而 `failed` 的 branch 里可能有 12 个 commit 值得 cherry-pick。
3. **不要因为一个 `stray` 就重跑整晚。** 那是把 $12 再烧一次，用来换一条你已经知道原因的失败。

---

## 4. 故障排查手册（26 个）

> 每条都能直接复制。先设好四个变量，后面的命令都不用改。
>
> **macOS / Linux**
> ```bash
> REPO=/Users/me/code/acme
> cd "$REPO"
> SID=$(ls -1t .shift/sessions | head -1); echo "SID=$SID"
> WT=$(git worktree list --porcelain | awk '/^worktree /{print $2}' | grep -v "^$REPO$" | head -1); echo "WT=$WT"
> ```
> **Windows（PowerShell）**
> ```powershell
> $REPO='D:\code\acme'; Set-Location $REPO
> $SID=(Get-ChildItem .shift\sessions | Sort-Object LastWriteTime -Desc | Select-Object -First 1).Name; "SID=$SID"
> $WT=(git worktree list --porcelain | Select-String '^worktree ' | ForEach-Object { $_.Line.Substring(9) } |
>       Where-Object { $_ -ne $REPO } | Select-Object -First 1); "WT=$WT"
> ```

### 索引

| 症状一句话 | 编号 |
|---|---|
| Windows 上 worktree 建不出来，报 `$GIT_DIR too big` / `Filename too long` | F-01 |
| `a branch named … already exists`（退出码 255），或两个工位共用一个分支 | F-02 |
| `missing but already registered worktree` | F-03 |
| 目录已存在但不是 worktree / 移动过仓库后全部失效 | F-04 |
| agent 不输出也不退出，kill 了还有孙进程在写文件 | F-05 |
| `log.txt` 长到几十 GB / 磁盘满 | F-06 |
| 预算超了但进程还在跑 | F-07 |
| `fatal: Unable to create '.git/index.lock'` | F-08 |
| `git merge` 退出 1 但 `--diff-filter=U` 是空的 | F-09 |
| 真冲突：`U` 非空 | F-10 |
| worker 被判 stray，因为它改了 `package.json` / `.shift/config.json` | F-11 |
| worker 改了同目录里别人的文件被判 stray | F-12 |
| worker 干完了但没 commit → stray | F-13 |
| Windows 上所有文件都被判越界 / `cannot parse config.json` | F-14 |
| `unexpected argument`、`unrecognized arguments`（harness 参数变了） | F-15 |
| `ENOENT` / `no coding agent found on PATH` | F-16 |
| 早上看到 `killReason=orphan`，日志半夜断掉 | F-17 |
| `429` / `rate_limit` / `quota exceeded` | F-18 |
| 工位里 `Cannot find module` / 连不上数据库 | F-19 |
| `EADDRINUSE` / 4 个 dev server 抢一个端口 | F-20 |
| 两个 supervisor 同时在跑 | F-21 |
| `working tree is dirty` 导致 hire/merge 退出 3；base 被推动 | F-22 |
| `this task cannot be parallelised`（退出 3） | F-23 |
| 合并后测试红 | F-24 |
| `clean` 时文件被占用 / symlink 被检出成文本 | F-25 |
| `worker.json` 损坏 / session 找不到 / resume 误判孤儿 | F-26 |

---

### F-01 · worktree 路径过长（Windows）

**症状**：`hire` 在 worker-1 就失败，或前 2 个成功第 3 个失败。stderr 三者之一：

```
fatal: '$GIT_DIR' too big
fatal: could not create directory of '.git/worktrees/worker-1': Invalid argument
fatal: could not create leading directories of '…\.git': Filename too long
```

**诊断**

```powershell
# ① 目标路径到底多长
("$REPO\.shift-worktrees\worker-1").Length

# ② 系统长路径开关
Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem' -Name LongPathsEnabled

# ③ git 侧开关（和注册表是两件事）
git config --get core.longpaths

# ④ 真造一个再删掉 —— 这是唯一可信的判定（规格 02-TECH-SPEC §8.2 要求 doctor 也这么做）
git worktree add --detach .shift-worktrees\_probe HEAD
git worktree remove --force .shift-worktrees\_probe
```

**根因**（`[实测]`，两次独立测量，结论一致）

| 路径长度 | `core.longpaths=false` | `core.longpaths=true` |
|---|---|---|
| 148 / 198 | ok | ok |
| 200 / 212 | — | ok |
| **216** | — | **`'$GIT_DIR' too big`** |
| 271 | — | **exit 128** |
| 398 | — | `could not create directory of '.git/worktrees/<basename>'` |
| 480 | `Filename too long` | `'$GIT_DIR' too big` |

worktree 的 `.git` 是一个**文本文件**，内容是绝对路径（跨盘也是绝对路径）。Git for Windows 把 `$GIT_DIR` 塞进环境时有自己的上限，所以 `core.longpaths=true` 救不了 215 字符以上。**而且报错完全不提路径长度**。

**修复**

```powershell
# 短根 + 短名，最快的解
mkdir C:\s
git clone <remote> C:\s\acme
cd C:\s\acme
git config core.longpaths true
git config rerere.enabled true; git config rerere.autoUpdate true
shift init --force
```

**预防**

- 仓库根路径 **≥ 45 字符就别在这台机器上跑 shift**（45 是规格实测环境的值，留出 155 字符余量）。
- 在 `shift doctor` 里看第 4 项：算式会写成 `repoLen + 2 + maxWorkerIdLen = 55 / 200`。
- 不要尝试 `\\?\` 前缀绕过：会让 worktree 的绝对路径和 git 记的路径不一致，后续 `remove`/`prune` 全对不上。

---

### F-02 · `-b` 撞已有分支（exit 255）/ `-B` 无效 / `--force` 静默共用分支

**症状**

| 输出 | exit |
|---|---|
| `fatal: a branch named 'shift/…/worker-1' already exists` | **255**（不是 128，也不是 1） |
| `fatal: '…' is already used by worktree at '…'` | 128 |
| `-B` 用在被活 worktree 占用的分支上 → 同上 | 128 |
| `--force` 用在被占用的分支上 → **成功**，无警告 | 0 ← 最危险 |

**诊断**

```bash
git branch --list 'shift/*'
git worktree list --porcelain
# 找同一个分支是否被两个路径登记（--force 的后遗症）
git worktree list --porcelain | grep '^branch ' | sort | uniq -d
```

**根因**（`[实测]`，规格 02-TECH-SPEC §8.3 的 T1–T7 七条）

1. `-b` 对"分支已存在"是**硬失败 exit 255** —— 任何"128 才叫冲突"的判断都会漏。
2. `-B` 只能重置**没人签出**的分支，对"被活 worktree 占用"无效。
3. **`--force` 会让两个活 worktree 指向同一分支，退出码 0、零警告。** 两个 agent 提交到同一分支时会互相 rebase 掉对方，`worker.json` 里的 commits/addedLines 全是假的，merge 拿到一个"混合体"。这是静默数据损坏。

**修复**

```bash
# 正确顺序：先找出占用者并移除，再 prune，再删分支，最后 add -b
git worktree list --porcelain | awk '/^worktree /{p=$2} /^branch /{if ($2=="refs/heads/shift/<SID>/worker-1") print p}' \
  | while read -r p; do git worktree remove --force "$p"; done
git worktree prune
git branch -D 'shift/<SID>/worker-1'
git worktree add -b 'shift/<SID>/worker-1' .shift-worktrees/worker-1 "$(git rev-parse HEAD)"
```

Windows 一行版：

```powershell
git worktree list --porcelain | Select-String 'refs/heads/shift/<SID>/worker-1' -Context 3,0
# 手工读出上面的 worktree 路径，然后：
git worktree remove --force 'D:\code\acme\.shift-worktrees\worker-1'
git worktree prune; git branch -D 'shift/<SID>/worker-1'
```

**预防**

- **永不**对 `git worktree add` 使用 `--force`（规格 02-TECH-SPEC §5.2 已写死）。发现实现里用了，记 issue。
- 每次 `hire` 前跑一次：`git worktree list --porcelain | grep '^branch ' | sort | uniq -d` —— 有输出就说明已经有共享分支的损坏。

---

### F-03 · `missing but already registered worktree`

**症状**

```
fatal: '…/.shift-worktrees/worker-1' is a missing but already registered worktree;
use 'add -f' to override, or 'prune' or 'remove' to clear
```

**诊断**

```bash
git worktree list --porcelain | grep -A2 -F '.shift-worktrees/worker-1'
ls -d .shift-worktrees/worker-1 2>&1        # 目录是不是已经不存在
```

**根因**：目录被 `rm -rf`/杀软/中断删了，但 `.git/worktrees/worker-1/` 的登记还在。**命令本身给了错误建议**（`add -f`）。

**修复**

```bash
# 顺序不可颠倒：先 prune，再 add。先 add -f 会把"不存在的路径"重新登记成 worktree，状态更乱
git worktree prune -n -v            # 先干跑看一眼要清什么
git worktree prune
git worktree add -b 'shift/<SID>/worker-1' .shift-worktrees/worker-1 <baseCommit>
```

**预防**

- 删 worktree 目录**只用** `git worktree remove --force`（内部会 `prune`），不要 `rm -rf`。
- `shift doctor` 第 6 项就是查这个；每晚睡前跑一次 `shift doctor`。
- 注意 `prune` 只清"路径不存在"的登记，**不释放分支** —— 分支要 `git branch -D` 单独清。

---

### F-04 · 目录已存在但不是 worktree / 移动过仓库后全部失效

**症状 A**：`fatal: '.shift-worktrees/worker-1' already exists`
**症状 B**：昨天好好的，今天每个工位 `git status` 都报 `fatal: not a git repository: …`（你移动或重命名了仓库目录）

**诊断**

```bash
ls -la .shift-worktrees/worker-1 | head -3
cat .shift-worktrees/worker-1/.git          # 应该是一行 `gitdir: <绝对路径>`
# 若上面那行指向的路径不存在 → 就是移动过仓库
```

**根因**：`core.symlinks` 无关。worktree 的 `.git` 存的是**绝对路径**，仓库一改名全部失效（`[实测]`：跨盘也是绝对路径，跨盘本身没问题）。

**修复 A（目录占位）**

```bash
rm -rf .shift-worktrees/worker-1     # 里面没有你的交付物，只有 checkout
git worktree prune
```

**修复 B（移动过仓库）**

```bash
# 首选：让 git 自己修指针（git ≥ 2.30）
git worktree repair
git worktree list                     # 确认 4 条都在
```

`repair` 不行就重建（branch 里的 commit 一个都不会丢）：

```bash
git worktree list --porcelain | awk '/^worktree /{print $2}' | grep -F '.shift-worktrees' \
  | while read -r p; do git worktree remove --force "$p" 2>/dev/null; rm -rf "$p"; done
git worktree prune -v
git worktree list                     # 只剩主仓
git branch --list 'shift/*'           # 分支和 commit 都还在 ← 这是关键
```

再 `shift hire` 之前记得清掉同名分支（否则 F-02 的 exit 255）。

**预防**

- **移动/重命名仓库之前先 `shift clean`**（母版与规格都强调这条）。
- 把仓库路径当成不可变的基础设施：`C:\s\acme`、`~/code/acme`。
- 晚上跑之前 `git worktree list` 确认 4 条都在，耗时 0.1 秒。

---

### F-05 · agent 进程僵死（无输出 / 等权限 / 孙进程不退出）

**症状**

- `shift logs <w> -f` 半分钟一个新字节都没有。
- `ps` 里 agent 进程还在，但 `log.txt` 的 mtime 是 40 分钟前。
- 你 `shift kill` 了，但 CPU 还在跑、文件还在被写、端口还占着。

**诊断**

```bash
# ① 它到底还在不在输出（看 mtime，不看内容）
ls -l --time-style=full-iso .shift/sessions/$SID/workers/worker-2/log.txt
#    macOS: stat -f '%Sm %N' -t '%F %T' ...

# ② 进程树（macOS/Linux）
ps -eo pid,ppid,pgid,etime,args --forest | grep -A5 -F "$WT"
#    macOS 没有 --forest：ps -Ao pid,ppid,pgid,etime,command | grep -F "$WT"

# ③ Windows：整棵树 + 命令行（tasklist 拿不到命令行，必须用 CIM）
Get-CimInstance Win32_Process |
  Where-Object { $_.CommandLine -like "*$WT*" -or $_.ParentProcessId -eq <agentPid> } |
  Select-Object ProcessId,ParentProcessId,Name

# ④ 它是不是在等一个没人能应答的提示
tail -c 2000 .shift/sessions/$SID/workers/worker-2/log.txt | tr -d '\r'
```

**根因**

1. harness 弹了权限确认，而 `-p`/`exec` 模式下没有 host 能应答 → 永久挂起（E-AG-3 的 `idleTimeoutMs` 默认 180s 是唯一防线）。
2 agent 是 node/python，它自己又 spawn 了编译器、测试跑、LSP。**杀 agent 不会杀它们** —— 孙进程继续写文件、占端口（`[实测]` FIELD-NOTES §2.1）。
3 Windows **没有 POSIX 信号**：`SIGTERM` 等同强杀，`child.kill()` 只杀直接子进程。

**修复**

```bash
# macOS / Linux：先礼后兵，打整个进程组（负号！）
kill -TERM -<pgid>          # 3 秒宽限，让 agent flush NOTES.md
sleep 3
kill -KILL -<pgid>

# 单个 pid 找不到 pgid 时：
pgrep -f "$WT" | xargs -r kill -TERM
sleep 3
pgrep -f "$WT" | xargs -r kill -KILL
```

```powershell
# Windows：必须 /T，否则孙进程留下来
taskkill /PID <pid> /T /F

# 复核：真的干净了吗
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like "*$WT*" } |
  Select-Object ProcessId,Name
```

**兜底（Windows 上 `taskkill /T` 也可能漏掉已脱离父子链的孙进程 `[待核实]`）**

```powershell
# 按"命令行里含这个工位路径"全量找，不依赖父子链
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*\.shift-worktrees\*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
```

**修复后必须做的事**：`kill` 不等于状态正确。

```bash
shift ls                                   # 状态应变成 killed
shift run --resume                         # 把 running 的按 T7 迁成 failed(orphan)，再继续派 queued
```

**预防**

- 睡前确认 preset 带满无人值守旗标（1.2 的探针就是干这个的）。
- `TERM=dumb`、`CI=1`、`NONINTERACTIVE=1`（规格 §4.3.3 强制注入）—— 少了它们 log 会塞满 `\r` 和光标控制序列，体积涨 5–10 倍。
- 每晚睡前跑一次 §2.8 的残留检查，别让上一班的尸体污染今晚。

---

### F-06 · 日志爆掉 / 磁盘满

**症状**

- `.shift/sessions/*/workers/*/log.txt` 单个 > 5 GB。
- `shift` 报 `disk full while writing worker-3 state`（E-ST-4），所有 worker 变 `aborted`。
- `git worktree add` 报 `No space left on device`；磁盘满时 **`hire` 会留下半成品**。

**诊断**

```bash
# macOS / Linux：谁最胖
du -sh .shift .shift-worktrees
find .shift/sessions -name log.txt -size +200M -exec ls -lh {} + | sort -k5 -h | tail -5
df -h .
```

```powershell
# Windows
Get-ChildItem -Recurse .shift\sessions -Filter log.txt |
  Where-Object { $_.Length -gt 200MB } |
  Sort-Object Length -Desc | Select-Object -First 5 @{n='MB';e={[int]($_.Length/1MB)}},FullName
Get-PSDrive (Get-Item .).PSDrive.Name | Select-Object @{n='FreeGB';e={[math]::Round($_.Free/1GB,1)}}
```

**根因**

1 harness 输出无上限（尤其 `TERM` 不是 `dumb` 时，ANSI 重绘会让体积涨 5–10 倍）。
2 `maxLogBytes` 未配或配得太大（规格默认 256 MB/worker）。
3 worktree 里 agent 自己装了依赖（每个 `npm ci` 几百 MB × N）。

**修复（按安全顺序，先做最不痛的）**

```bash
# ① 先停，再清。日志被 supervisor 打开时截断会打架
shift kill --all --reason "disk"

# ② 截断而不是删除（保留审计与 report 的入参）
: > .shift/sessions/$SID/workers/worker-2/log.txt          # macOS / Linux
```
```powershell
Clear-Content .shift\sessions\$SID\workers\worker-2\log.txt  # Windows（必须先 kill）
```

```bash
# ③ 回收 worktree（最安全的一层：可以重建）
shift clean --worktrees                # 默认就只做这个

# ④ 实在不够，再动分支（危险：交付物，重建不了）
git branch --list 'shift/*'            # 先看清有什么
#   真要删：shift clean --branches --yes

# ⑤ session 目录是证据，最后才动
du -sh .shift/sessions/*               # 看清再决定
```

**预防**

- `.shift/config.json` 里给 `maxLogBytes` 设个上限（256 MB），并且**睡前算一遍**：`4 worker × 8h × 256MB` 是理论上限，实际按经验约 1/10。
- 睡前磁盘门槛：**≥ 5 × worktree 大小 且 > 10 GB**（§2.5）。
- 关掉 harness 的彩色输出（`TERM=dumb` + `NO_COLOR=1`）。
- 别在同一个盘上放 docker 的 image 目录。

---

### F-07 · 预算超了但进程没停（这是本工具最该防的失败）

**症状**：`shift ls` 显示 `$18.40 / $12.00`，但 4 个 worker 还在 `run`。或者 `cost` 一直显示 `n/a` / `$0.00`，而你知道它烧了钱。

**诊断**

```bash
# ① 成本来源是什么（三种：harness / tokens / none）
node -e "
const fs=require('fs'),p='.shift/sessions/$SID/workers';
for (const w of fs.readdirSync(p)) {
  const f=p+'/'+w+'/result.json';
  if (!fs.existsSync(f)) { console.log(w,'no result.json'); continue; }
  const j=JSON.parse(fs.readFileSync(f,'utf8'));
  console.log(w, 'costSource=', j.costSource ?? '(missing)',
              'total_cost_usd=', j.total_cost_usd ?? '-',
              'usage=', j.usage ? 'yes':'no');
}"

# ② harness 到底吐没吐成本
grep -o '"total_cost_usd":[0-9.]*' .shift/sessions/$SID/workers/*/result.json

# ③ 熔断有没有被触发过
grep -c 'budget.tripped' .shift/sessions/$SID/events.ndjson
tail -3 .shift/sessions/$SID/events.ndjson
```

**根因**（按实际概率排序）

1. **`costSource: none`** —— preset 没让 harness 吐成本。`claude` 必须带 `--output-format json` 才有 `total_cost_usd`；`codex` 根本没有 USD 字段，只有 token `[实测]`。没有成本 → 熔断是个瞎的看门狗。
   参考实现的 claude preset **正好缺这个 flag**（附录 A 第 7 条），这是当前最可能踩的坑。
2. **成本只在进程退出时写**：`result.json` 是子进程结束时产出的，所以杀进程那一刻的 `total_cost_usd` 可能不存在（E4 `[待核实]`）。
3 `budgetSoftStop: true` —— 软停只是不派新活，**不杀在跑的**。而"熔断"的定义是到点冻结。
4 轮询间隔 + 读不到 `result.json`：`budgetPollMs` 5s 一次，每次都读 N 个 `result.json`，读不到就只能用估算。

**修复**

```bash
# ① 立刻止血
shift kill --all --reason "budget"
touch .shift/sessions/$SID/control/stop        # 让 supervisor 不再派新活
shift ls                                       # 确认全部 killed，且 branch 还在

# ② 把成本变成可见的（claude）
```

`.shift/config.json` 里改成 custom 形态（**必须这样写**，见下面的坑）：

```json
{
  "agent": {
    "kind": "custom",
    "bin": "claude",
    "extraArgs": ["-p", "--permission-mode", "bypassPermissions", "--output-format", "json"],
    "promptVia": "arg"
  }
}
```

> ⚠️ **坑**：`extraArgs` 会被插在 **prompt 之前**（`resolveInvocation` 的实现）。对 `claude -p <prompt>` 这种「`-p` 后面紧跟 prompt」的形态，插进去会变成 `-p --output-format json "<prompt>"` —— `-p` 把 `--output-format` 当成自己的值，直接坏掉。
> 所以要么用上面这种 `custom` + prompt 置尾的写法，要么改实现。**不要**往 `claude` preset 的 `extraArgs` 里塞。

```json
// codex：没有 USD，必须给单价表，否则 cost 只能是 none（E-BG-3 不许当 0 显示）
{
  "agent": {
    "kind": "custom", "bin": "codex",
    "extraArgs": ["exec", "--ask-for-approval", "never", "--sandbox", "workspace-write", "--json"],
    "promptVia": "arg"
  }
}
```

**预防**

- 睡前必查一项：**`cost` 在头 15 分钟有没有动**（§1.8）。不动就不要睡。
- 用 `--budget` 时相信它之前，先跑一次 `--budget 1 --limit 30 --concurrency 1`，看它是不是真的在 `$1` 附近停。
- 记住这条分界线：**`claude` 的成本是客户端估算，不是账单**（官方明确写了会漂移）；`--max-budget-usd` 官方自陈 "Spend can pass the cap"。所以硬熔断只能由 shift 自己做，而它依赖 `result.json`。

---

### F-08 · `.git/index.lock` 残留

**症状**

```
fatal: Unable to create '…/.git/index.lock': File exists.
Another git process seems to be running in this repository
```

`hire` 卡住，或 `git status` 直接失败 → 所有 worker 的 guard 判定全变成"数据不可得"。

**诊断**

```bash
ls -l .git/index.lock
# macOS / Linux：谁持有它
lsof .git/index.lock 2>/dev/null
ps -eo pid,etime,command | grep -E '\bgit\b' | grep -v grep
```

```powershell
Get-Item .git\index.lock | Select-Object FullName,Length,LastWriteTime
Get-Process git -ErrorAction SilentlyContinue | Select-Object Id,StartTime
Get-CimInstance Win32_Process -Filter "Name='git.exe'" | Select-Object ProcessId,CommandLine
```

**根因**

1 上一次 `git` 被 Ctrl-C / 被杀 / 断电，锁没删。
2 有活着的 git 进程真的在跑（大 `git add`、LFS、杀软在扫）。
3 Windows 上杀软扫描刚写的索引文件，句柄没释放 → 表现为"锁一直存在"。

**修复**

```bash
# 只有在①上面确认没有任何活 git 进程之后，才删
rm -f .git/index.lock
git status                                  # 能跑就说明好了
```

```powershell
Remove-Item .git\index.lock -Force
git status
```

若 `Remove-Item` 报占用：

```powershell
# 临时把仓库目录加进 Defender 排除（需要管理员）
Add-MpPreference -ExclusionPath $REPO
```

**预防**

- 不要在 shift 跑的同一分钟里手工 `git add -A` / `git commit`（你会和 supervisor 抢索引）。
- Windows 上把仓库目录加进 Defender 排除 —— 顺带解决 `worktree remove` 的 EPERM（F-25）。
- 早上发现锁时，先看时间戳：和昨夜 3:47 对得上，就是那次中断留下的。

---

### F-09 · `git merge` 退出 1，但 `--diff-filter=U` 是空的（rerere 骗了你）

**症状**

```
Auto-merging f.txt
CONFLICT (content): Merge conflict in f.txt
Automatic merge failed; fix conflicts and then commit the result.
Staged 'f.txt' using previous resolution.
```

`shift merge` 报冲突（退出 `5`），但你去查发现**没有未解决的路径**，`f.txt` 内容是最终版。

**诊断**

```bash
git diff --name-only --diff-filter=U        # 关键：空 = 已经解决完了
git status --short | head
cat f.txt
```

**根因**（`[实测]`，规格 02-TECH-SPEC §5.5.1）

开了 `rerere.enabled=true` + `rerere.autoUpdate=true` 之后，第二次遇到**完全相同的**冲突：
- `git merge` **仍然 exit 1**；
- 但索引里已经**没有 unmerged 路径**，工作区已经是上次的解；
- 只差一个 `git commit`。

**任何"看退出码就 abort"的合并逻辑，会把一次已经成功的合并丢掉。**

**修复**

```bash
# 判定必须看索引，不看退出码
if [ -z "$(git diff --name-only --diff-filter=U)" ]; then
  git commit --no-edit
  git log -1 --oneline          # 这就是那个 merge commit
fi
```

**预防**

- `shift merge` 必须实现 E-MG-2 的双趟逻辑（附录 A 第 3 条：参考实现只看退出码，是错的）。
- 记住 rerere 的能力边界：只重放**内容完全相同**的冲突块；第一次冲突永远要人解决；`rr-cache` 在 `.git/` 里，**不随仓库分发**，换机器就没了。
- rerere 会重放你上次的解法 —— 而这次上下文可能不同。所以 `revertOnRed` / merge 后的测试是必须的补偿手段，不是可选项。

---

### F-10 · 真冲突（`U` 非空）

**症状**：`shift merge` 退出 `5`，输出里列出 2 个文件（规格 §3.6 要求必须列文件，不许只说 "conflict"）。

**诊断**

```bash
git status --short | grep '^UU\|^AA\|^DD'
git diff --name-only --diff-filter=U
git log --oneline -3 --left-right HEAD...MERGE_HEAD     # 哪边改了什么
```

**根因**：两个 worker 改了同一段（切分切错了），或某个 worker 动了共享文件（locked 没锁住）。

**修复**

```bash
# A. 认了：手工解
git status                       # 按提示 edit → git add → git commit
#    解完再跑一次测试，别信"看起来对"

# B. 放弃这一次合并，保留 mid-merge 状态去看
git merge --abort
git diff <base>..shift/<SID>/worker-4      # 直接在 branch 上看

# C. 让 shift 自己处理（重跑同样一批，rerere 会接管第二次）
shift merge worker-4 --abort-on-conflict
```

**预防**

- `hire --dry-run` 时看 `owns` 列：**两个 worker 指向同一目录就是未来的冲突**。
- 共享文件（`package.json`、`tsconfig.json`、`.github/**`、`.shift/**`）必须进 `locked`。默认表已经有了，别手删。
- `merge --squash` 不要用：丢掉 commit 时间线 = 丢掉遥测（规格 §3.6）。

---

### F-11 · 越界改了 locked 文件

**症状**：`shift ls` 里 `stray`，`strayFiles` 或 `lockedTouched` 里出现 `package.json` / `tsconfig.json` / `.shift/config.json` / `.gitignore`。`merge` 报 `refused (branch discarded)`、退出 `6`。

**诊断**

```bash
node -e "
const j=require('./.shift/sessions/$SID/workers/worker-3/worker.json');
console.log('status      ', j.status);
console.log('lockedTouched', j.lockedTouched);
console.log('strayFiles  ', j.strayFiles);
"

# 自己复核一遍（不信缓存）
git -C "$WT" diff --name-status "$(node -e "console.log(require('./.shift/sessions/$SID/session.json').baseCommit)")"..HEAD
```

**根因**：agent 的 prompt 里白名单说得很清楚，但它仍然"顺手"改了 —— 装依赖改 lockfile、跑 formatter 改 `.gitignore`、写测试改 `tsconfig.json`。这是**最常见的越界形态**，也是最不需要同情的（母版：越界即丢弃，不是警告）。

**修复（两条路，选一条，不要混合）**

```bash
# A. 辞退（默认，也是推荐）：把 locked 的改动从 branch 上摘掉再抢救
git -C "$WT" checkout "$(git -C "$WT" rev-parse HEAD)" -- package.json   # 恢复 locked 文件
git -C "$WT" commit -m "chore: restore locked file (was modified by worker-3)"
shift merge worker-3

# B. 直接丢掉整个 branch（locked 被改往往意味着它真的在乱来）
git branch -D 'shift/<SID>/worker-3'
shift clean --worktrees
```

**预防**

- 别只靠默认 `locked`：**把你的锁文件补全**（`Cargo.lock`、`go.sum`、`uv.lock`、`pnpm-lock.yaml`、`bun.lockb`、`.npmrc`）。
- 记住：`locked` 是 `hire` 时的**快照**（`lockedSnapshot`）。跑到一半改 `config.json` 不影响这一班 —— 这是有意的（否则人类改配置就能把 agent 判成越界）。

---

### F-12 · 越界改了同目录里别人的文件（切分切错了）

**症状**：`strayFiles` 里是 `src/auth/index.ts` 这种"看起来在它目录里、但没分给它"的既有文件。

**诊断**

```bash
# 它到底被分配了哪些文件
node -e "console.log(require('./.shift/sessions/$SID/workers/worker-3/worker.json').files.slice(0,20))"
# 计划里每个 bin 的边界
node -e "console.log(JSON.stringify(require('./.shift/sessions/$SID/plan.json'),null,2))" | head -40
```

**根因**

1 `newFileDirDepth` 的豁免只对**新建**文件（`status==='A'`）生效；改既有文件一定在被分配集合里。
2 切分按**两级目录**聚合。`src/auth/*` 给了 w-1，但 `src/auth/legacy.ts` 因为字节权重被挪去了 w-4 → 两个 worker 都认为自己拥有 `src/auth`。
3 你的任务文本点名的模块全落在一个 bin（相关度再平衡只在"只有一个 bin 命中"时触发）。

**修复**

```bash
# 先看 diff 有多大，值得救就救
git -C "$WT" diff --stat "$(node -e "console.log(require('./.shift/sessions/$SID/session.json').baseCommit)")"..HEAD

# 救：把越界文件的改动摘掉后重跑 guard
git -C "$WT" checkout <baseCommit> -- src/http/unassigned.ts
git -C "$WT" commit -m "revert: drop change outside assignment"
shift merge worker-3

# 不救：明晚用 --only 把边界钉死
shift hire 4 --only src/auth --only src/http --only src/billing --only src/util --task "…"
```

**预防**

- `--dry-run` 的表里 `owns` 必须是**互不相交**的目录前缀。看到 `src/auth/**` 和 `src/auth/legacy.ts` 分属两人，就别开工。
- 一个目录 > 70% 权重时 `hire` 会诚实地说切不开（`dominated-group`）。别用 `--roots .` 硬闯。

---

### F-13 · worker 干完了但没 commit → 被判 stray

**症状**：`status=stray`，但 `strayFiles` 是空的，`diffFiles` 也是空的。日志里明明改了文件。

**诊断**

```bash
git -C "$WT" status --porcelain          # 有输出 = 未提交
git -C "$WT" diff --stat                 # 工作区改动
git -C "$WT" log --oneline -3            # branch 上有没有 commit
```

**根因**：规格 §6.3 的判定顺序里，第 3 条是「有未提交改动 → stray」。理由：未提交 = 不可合并 = **交付失败**。它没崩，只是没走完最后一厘米。（这一点对 aider 尤其重要：**不要**给 aider 加 `--no-auto-commits`，否则它天然产出 stray。）

**修复**

```bash
# 认可它的工作：进工位自己补 commit
cd "$WT"
git add -A && git commit -m "wip: commit worker-3's uncommitted work"
cd "$REPO"
shift merge worker-3

# 不认可：丢掉
git -C "$WT" reset --hard && git -C "$WT" clean -fd
```

**预防**

- prompt 里已经明确要求"commit as you go"（`buildPrompt` 第 1 条），但它会被上下文压缩吃掉 —— 这就是为什么 `shift` 要在**每轮 brief 里重述**白名单与交付要求。
- aider：保留 `--auto-commits`（默认 True）。
- 早上分诊时把"未提交"和"越界"分开看：前者能救，后者通常不值得救。

---

### F-14 · Windows 反斜杠（glob 不匹配 / JSON 解析失败）

**症状 A**：`hire` 报 `every assignable file lives under …` 或 `--only matched 0 files`，而路径明明存在。
**症状 B**：`shift init` / 任何命令报 `cannot parse .shift/config.json`。
**症状 C**：每个 worker 都 `stray`，且 `strayFiles` 里是**斜杠形式**的路径。

**诊断**

```powershell
# ① config 里有没有反斜杠（JSON 里合法反斜杠必须写成 \\）
Select-String -Path .shift\config.json -Pattern '\\\\' -AllMatches

# ② 你传给 --only 的是什么
#    错：--only src\auth        对：--only src/auth

# ③ git 永远吐 posix 路径，用它做基准
git -C $WT diff --name-only <baseCommit>..HEAD | Select-Object -First 5
```

**根因**

1 内部一律 posix 分隔符（规格 02-TECH-SPEC §8.1），`--only src\auth` 会被编译成 `src\auth/**`，永远不匹配 `src/auth/x.ts`。
2 `config.json` 里手写 `"src\\auth\\**"` 是合法 JSON（两个字符），但手写 `"src\auth\**"` 是**非法 JSON**（`\a` 不是合法转义）→ 整个文件解析失败。
3 Windows 上 `path.join` 产出反斜杠，如果它进了 glob 或 guard 的比较，就等于永远不匹配。

**修复**

```powershell
# 把所有反斜杠 glob 换成斜杠（配置文件里用 JSON 转义：\\ → /）
notepad .shift\config.json
#   "locked": ["package.json", "src/**/*.lock"]
#   "roots":  ["src", "test"]

# 传参也用斜杠
shift hire 4 --only src/auth --only src/http --task "…"
```

**预防**

- 在 Windows 上**手打路径时一律用 `/`**。git、Node、shift 都接受。
- 提交前校验：`node -e "JSON.parse(require('fs').readFileSync('.shift/config.json','utf8'))"` 不报错才算过。
- 只从 `git diff --name-only` / `--name-status -z` 取路径 —— 它永远给 posix。

---

### F-15 · agent CLI 参数变了（`--full-auto` 没了、`--yes` 不存在）

**症状**：所有 worker 在同一秒 `failed`，`exitCode 1` 或 `2`，日志开头就是参数错误：

```
error: unexpected argument '--full-auto' found
unrecognized arguments: --yes
```

**诊断**

```bash
# 直接把那条命令手工跑一遍（用 --dry-run 打印出来的命令行）
grep -m1 'cmd' .shift/sessions/$SID/events.ndjson
head -20 .shift/sessions/$SID/workers/worker-1/log.txt

# 看当前版本到底支持什么
codex exec --help | grep -iE 'approval|sandbox|json|cd'
aider --help | grep -iE 'yes|message|auto-commit'
claude --help | grep -iE 'permission-mode|output-format|max-budget'
gemini --help | grep -i approval
```

**根因**（全部 `[实测]`，FIELD-NOTES §3）

| harness | 已经不存在 / 从未存在 | 现役写法 |
|---|---|---|
| codex | `codex exec --full-auto` | `codex exec --ask-for-approval never --sandbox workspace-write --json "<prompt>"` |
| aider | `--yes`（官方文档写错，源码里只有 `--yes-always`） | `aider --yes-always --message "<prompt>"` |
| claude | — | `claude -p "<prompt>" --permission-mode bypassPermissions --output-format json` |
| gemini | — | `gemini -p "<prompt>" --approval-mode yolo` |

顺带两条：`--max-budget-usd` 官方自陈 "Spend can pass the cap"，**不可当硬熔断**；`--permission-prompts none`（v2.1.259+）让没人应答时一律 deny 而不是挂起。

**修复**

`.shift/config.json` 改成 custom 形态（prompt 必须留在最后）：

```json
{
  "agent": {
    "kind": "custom",
    "bin": "codex",
    "extraArgs": ["exec", "--ask-for-approval", "never", "--sandbox", "workspace-write", "--json"],
    "promptVia": "arg"
  }
}
```

```json
{
  "agent": {
    "kind": "custom",
    "bin": "aider",
    "extraArgs": ["--yes-always", "--message"],
    "promptVia": "arg"
  }
}
```

改完必须用 1.2 的探针验一遍（要看到 `SHIFT_OK`），再 `hire` 一次新的 session。

**预防**

- **每次升级 harness 之前，先跑 1.2 的探针**（`shift doctor` 第 9 项）。这一项如果跳过，代价是一整夜。
- doctor 的探针判据是 `退出码 0 && stdout 含 SHIFT_OK`；stderr 里出现 `permission|approve|interactive|tty` 时要给出提示"harness asked for permission"。
- 把 harness 版本 pin 进 `session.json`（`agent` 字段已经存了 kind；版本要另外抄进笔记）。

---

### F-16 · `ENOENT` / `no coding agent found on PATH`

**症状**：`shift: cannot run \`claude\`: ENOENT`，或 `shift run` 每个 worker 立刻 failed，`error` 里是 spawn 错误。

**诊断**

```bash
which claude codex aider gemini       # macOS / Linux
```
```powershell
where.exe claude; where.exe codex    # Windows
```

```bash
# shift 看到的 PATH 和你 shell 里的可能不是同一个（尤其是 --detach 之后）
node -e "console.log(process.env.PATH.split(require('path').delimiter).join('\n'))" | head -20
```

**根因**

1 harness 装在 nvm / pyenv / conda 的**当前 shell** 里，`--detach` 出去的 supervisor 走的是登录环境，PATH 不同。
2 Windows 上装完没重开终端。
3 GUI/计划任务启动的进程，PATH 里没有用户级 bin。

**修复**

```bash
# 用绝对路径钉死，最省事
node -e "console.log(require('child_process').execSync('which claude').toString().trim())"
```
```json
{ "agent": { "kind": "custom", "bin": "/Users/me/.nvm/versions/node/v20.11.0/bin/claude",
             "extraArgs": ["-p", "--permission-mode", "bypassPermissions", "--output-format", "json"],
             "promptVia": "arg" } }
```

**预防**

- `--detach` 模式必须能独立找到 harness：用绝对路径，或在启动脚本里先 `export PATH`。
- `/etc/paths.d`、`~/.zprofile`、Windows 用户环境变量 —— 三处只要有一处没同步，深夜就会以 ENOENT 的形式出现。

---

### F-17 · 笔记本休眠断连（早上看到 `killReason=orphan`）

**症状**

- `shift ls` 里若干 worker `failed`，`error` 含 `orphan: supervisor died`。
- `log.txt` 在某一行**戛然而止**（没有总结、没有 commit）。
- `events.ndjson` 里有明显的时间空洞，或者 `endedAt - startedAt` 远小于实际经过时间。
- 有时候连 `supervisor.pid` 都没了。

**诊断**

```bash
# ① 状态与原因
node -e "
const w=require('./.shift/sessions/$SID/workers/worker-2/worker.json');
console.log(w.status, w.killReason, w.error, w.exitCode, w.exitSignal);
"
grep -c orphan .shift/sessions/$SID/events.ndjson

# ② 机器昨晚有没有睡（macOS：看最近的睡眠/唤醒）
pmset -g log | grep -E 'Sleep|Wake' | tail -10
```
```bash
# Linux
journalctl -b -u systemd-logind | grep -iE 'sleep|suspend|wake' | tail -10
```
```powershell
# Windows：看昨晚有没有进入睡眠
powercfg /sleepstudy /duration 1    # 生成 HTML 报告
wevtutil qe System /q:"*[System[(EventID=42)]]" /c:5 /rd:true /f:text    # 42 = 进入睡眠
```

**根因**：合盖/待机 → TCP 断 → agent 的请求挂死 → 你的 supervisor 或 agent 被 OS 冻住/杀掉。**这是"机器睡了"而不是"shift 挂了"**，所以日志里没有任何 Python/Node 异常。

**修复**

```bash
# 1) 把已经成孤儿的标出来（--resume 会把 running 按 T7 迁成 failed）
shift run --resume

# 2) 判断哪些还能救：branch 上有 commit 就值得看
for w in 1 2 3 4; do
  echo "== worker-$w"; git log --oneline "$(git merge-base HEAD 'shift/'$SID'/worker-'$w)".."shift/$SID/worker-$w" 2>/dev/null | head -3
done

# 3) 能救的直接合（跳过测试的风险自己承担）
shift merge worker-1 worker-4 --no-test
```

**预防（§2.6 是操作步骤，这里给判据）**

- **插电 + 不合盖**是唯一 100% 可靠的方案；三平台的抑制命令都是"尽力而为"。
- macOS：`caffeinate -dims`（`-s` 只在接电源时有效）。合盖进入 clamshell sleep 时 `caffeinate` 无效。
- Linux：`systemd-inhibit --what=sleep:idle:handle-lid-switch --mode=block`（`handle-lid-switch` 是合法 `--what` 值，已核对 freedesktop 文档）。
- Windows：`powercfg /change standby-timeout-ac 0` + `powercfg /requestsoverride process node.exe System Awaymode`，并用 `powercfg /requests` 复核。
- 如果这台机器注定要被合盖：把实验搬到不睡的机器/服务器上，而不是跟电源管理打架。

---

### F-18 · API rate limit / 配额耗尽

**症状**：worker `failed`，`exitCode` 非零，日志里（或 `result.json` 的 `error`）出现 `429`、`rate_limit_error`、`quota`、`insufficient_quota`、`overloaded`。

**诊断**

```bash
grep -inE '429|rate.?limit|quota|overloaded|insufficient' \
  .shift/sessions/$SID/workers/*/log.txt | head -20

# 多个 worker 是不是在同一分钟内一起挂（那就是配额级，不是单 worker 级）
grep -h 'startedAt\|endedAt' .shift/sessions/$SID/workers/*/worker.json | head -20
```

**根因**

1 `concurrency` 太高，同一分钟打出 4 个并发请求。
2 订阅档位的用量窗口被昨晚用完。
3 代理 / 中转层限流（不是 provider）。

**修复**

```bash
# 降并发重跑失败的（不要重跑已经 done 的）
shift run --resume --only worker-2 --concurrency 1

# 或者隔一段时间再派
shift hire 2 --task "…" --concurrency 2      # 新 session，规模减半
```

**预防**

- 第一次跑就按 `concurrency 2` 起步，稳住再加。
- 预算与本 Rate limit 是两件事：**熔断管钱，并发管限流**。
- 记住 shift 不代理请求（母版 §3.2），所以限流永远是"你的 key 的限流"，换 provider 才能换额度。

---

### F-19 · worktree 里没有 `node_modules` / 没有 `.env`

**症状**：agent 日志里 `Cannot find module 'typescript'`、`command not found: pytest`、`ECONNREFUSED`（连不上数据库）。agent 会把这个当成"代码坏了"然后去改代码 —— 这是最坏的连锁。

**诊断**

```bash
ls -la "$WT" | grep -E 'node_modules|\.env'
readlink "$WT/node_modules"        # 应指向主仓的 node_modules
```
```powershell
Get-Item "$WT\node_modules" | Select-Object Name,LinkType,Target
Test-Path "$WT\node_modules\.bin"
```

**根因**：`git worktree` 只 checkout **被跟踪的文件**。`node_modules`、`.env`、`.venv`、`target/` 全部不在里面。这是工位不是环境。

**修复**

```bash
# macOS / Linux：符号链接（省磁盘）
ln -s "$PWD/node_modules" "$WT/node_modules"
cp .env "$WT/.env"

# 全量安装（慢、占磁盘，但最不挑环境）
(cd "$WT" && npm ci --prefer-offline --no-audit)
```

```powershell
# Windows：junction（不需要管理员，不受 core.symlinks=false 影响）
cmd /c mklink /J "$WT\node_modules" "$PWD\node_modules"
Copy-Item .env "$WT\.env"
```

**预防**

- `shareDeps: true`（母版 §3.6）应该在 `hire` 时自动做，并让 `doctor` 在 hire **之前**检查 —— 而不是让你早上发现。
- `.env` 必须在 `.gitignore` 里（`git check-ignore -v .env` 有输出），否则 agent 会把它 commit 进 branch，然后你在 diff 里看到数据库密码。
- 4 个 worktree 各自 `npm ci` = 磁盘 × 4；先算 §2.5 的空间。

---

### F-20 · 端口冲突 / 共享服务互相踩

**症状**：`EADDRINUSE :::3000`；4 个 worker 的测试同时崩在同一行；或者更糟 —— **测试全绿但数据是串的**（4 个 worker 改同一个数据库）。

**诊断**

```bash
# macOS / Linux
lsof -nP -iTCP:3000 -sTCP:LISTEN
ss -lntp | grep -E ':3000|:5173|:5432'
```
```powershell
Get-NetTCPConnection -State Listen | Where-Object LocalPort -in 3000,5173,5432 |
  Select-Object LocalPort,OwningProcess
```

```bash
# worker 有没有真的用上 PORT_OFFSET
grep -o 'PORT[_A-Z]*=[0-9]*' .shift/sessions/$SID/workers/*/log.txt | sort -u
```

**根因**

1 你的 dev server 硬编码端口，不读 `PORT`/`PORT_OFFSET`。
2 4 个 worker 共享一个 Postgres/Redis 容器，改同一个 schema。
3 上一次的僵尸进程还占着端口（F-05）。

**修复**

```bash
# ① 释放端口
kill -TERM <pid>            # macOS / Linux
```
```powershell
taskkill /PID <pid> /T /F   # Windows
```

```bash
# ② 让代码读 offset（这是唯一的结构性修法）
PORT=$((3000 + WORKER_INDEX * 100)) npm run dev
```

**预防**

- 共享服务（数据库、Redis、docker compose）必须在 `locked` 里锁死，或**外部化**（每个 worker 一个 schema/namespace）。
- 睡前做个断言：`grep -R "3000" --include=*.ts src | head` —— 硬编码端口就是明早的 4 个 stray。

---

### F-21 · 多个 shift 同时跑（两个 supervisor）

**症状**：`shift: another supervisor is running (pid …)`；或者更隐蔽 —— 两个 supervisor 都活着，互相覆盖 `worker.json`、抢同一个 branch。

**诊断**

```bash
cat .shift/supervisor.pid
# macOS / Linux
ps -eo pid,etime,command | grep '__supervise' | grep -v grep
pgrep -af 'shift.*__supervise'
```
```powershell
Get-Content .shift\supervisor.pid
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*__supervise*' } |
  Select-Object ProcessId,CreationDate,CommandLine
```

**根因**

1 上一次 `--detach` 的 supervisor 没死（Ctrl-C 只杀了前台壳），你又起了一个。
2 两个终端/两台机器同时在一个仓库上 `shift run`。
3 `supervisor.pid` 是残留（E-ST-3），但进程号已被 OS 复用给别人。

**修复**

```bash
# ① 只留一个：杀掉后起的那个（看 CreationDate / etime）
kill -TERM <pid>
```
```powershell
taskkill /PID <pid> /T /F
```

```bash
# ② 确认 pid 文件是残留再删（先验 cmdline，别杀错人）
node -e "
const fs=require('fs');const pid=+fs.readFileSync('.shift/supervisor.pid','utf8');
try{console.log(process.kill(pid,0)?'alive':'?')}catch(e){console.log('dead:',e.code)}
"
rm -f .shift/supervisor.pid
```

**预防**

- 睡前 `§2.8` 的残留检查 + `cat .shift/supervisor.pid` 对照 `ps`。
- **同一个仓库一晚只跑一个 supervisor**。想跑两批活，用两个 session 但错开时间，并确认 `concurrency` 之和 ≤ 你的额度。
- `--force` 造成的共享分支（F-02）在这个场景里最容易发生，且**没有任何报错**。

---

### F-22 · `working tree is dirty`（hire/merge 退出 3）/ base 被推动

**症状 A**：`shift: working tree is dirty (7 files)` + 前 5 行脏文件。
**症状 B**：`shift: main moved since this shift started` / `shift base 4f2c1ab → now 9d3e770`。

**诊断**

```bash
git status --porcelain
git rev-parse HEAD
node -e "console.log(require('./.shift/sessions/$SID/session.json').baseCommit)"
```

**根因**

1 你的工作树不干净（最常见：**`.shift-worktrees/` 没进 `.gitignore`**，`git status` 里一堆 `??`）。
2 你在夜里手工 commit / rebase / pull 过 `main`。
3 `git stash` 没恢复干净。

**修复**

```bash
# A. 真的脏
git stash -u                      # 或 commit
shift merge worker-1 worker-2

# A'. 只是 worktree 目录没被 ignore
printf '.shift/\n.shift-worktrees/\n' >> .gitignore
git add .gitignore && git commit -m "chore: ignore shift state"

# B. base 被推动：把 merge 落到新 base 上（合并单元还在）
git log --oneline -1 "$(node -e "console.log(require('./.shift/sessions/$SID/session.json').baseCommit)")"
git merge --no-ff 'shift/'"$SID"'/worker-1'
```

**预防**

- §2.1 + §2.9 两项是这一条的疫苗，**两项都要打**。
- 夜里不要手工碰 `main`。要看代码就 `git switch -c look`。
- `--allow-dirty` 只在"我知道我在干什么"时用；它会把脏树写进 `events.ndjson` 并在 report 里标红。

---

### F-23 · `this task cannot be parallelised`（这是功能，不是 bug）

**症状**：`hire` 退出 `3`，打印一段"切不开"的说明，磁盘零改动。

```
shift: this task cannot be parallelised
  312 files scanned · 1 coherent unit · asked for 4
```

**诊断**

```bash
shift hire 4 --task "…" --dry-run --json    # 看 reason 字段
#   too-few-files | single-dir | dominated-group | one-unit
node -e "console.log(require('./.shift/sessions/'+process.argv[1]+'/plan.json').notes)" "$SID" 2>/dev/null
```

**根因**：四种不可分形态（规格 §4.1.5）

| reason | 触发 |
|---|---|
| `too-few-files` | 可分配文件 < worker 数（或 `--only` 命中 0） |
| `single-dir` | 全部文件在同一目录 |
| `dominated-group` | 最大目录占 > 70% 权重 |
| `one-unit` | 聚合后非空单元数 < worker 数 |

**修复**（三条正规出路，按顺序试）

```bash
shift hire 1 --task "…"                                       # ① 单工位跑
shift hire 4 --only src/auth --only src/http \
             --only src/billing --only src/util --task "…"     # ② 你自己划边界
# ③ 改 .shift/config.json 的 roots 后再 dry-run
```

**预防**

- **不要**指望它偷偷降级成 1 个 worker —— 静默降级会让你以为并行发生了（规格明令禁止）。
- 任务越具体越好切。"提高覆盖率"比"重构"好切 100 倍。

---

### F-24 · 合并后测试红

**症状**：`worker-1: tests red after merge (exit 1)`，退出码 `7`；`merge commit` 已经在 `main` 上。

**诊断**

```bash
git log --oneline -3
cat .shift/sessions/$SID/workers/worker-1/test.log | tail -40
# 单独复跑那条失败的用例
npm test -- -t "<失败的用例名>"
```

**根因**

1 两个 worker 的改动单独都绿、合起来红（语义冲突，git 看不出来）。
2 `testCommand` 在 `base` 上跑 —— 不是在这个 worker 的 worktree 里（规格 §3.6）。所以它测的是"合进来之后"，这正是你要的。
3 环境问题（端口、数据库、`.env`）伪装成测试失败。

**修复**

```bash
# A. 整体撤回这个 merge（因为它有 merge commit，所以可以精确撤回）
git revert -m 1 --no-edit <mergeSha>
git log --oneline -2

# B. 只修不撤（推荐）：在 main 上改到绿，然后 commit
#    注意：这等于你在替 agent 收尾，会消耗 review 带宽 —— 记进 report 的判断里

# C. 下次让它自己撤
#    .shift/config.json: "revertOnRed": true
```

**预防**

- `testCommand` 必须是**能在任意时刻跑绿**的命令（睡前先验一次，§2.4）。
- 想要"测试红自动撤"，配 `revertOnRed: true`；代价是它撤完你还要再看一遍为什么红。
- 星级算法里 `coveragePct` 来自 `testCommand` 的输出；解析不到就显示 `—`，**不许猜**（E-BG-3 的同款纪律）。

---

### F-25 · `clean` 时文件被占用 / symlink 被检出成文本

**症状 A**：`shift: could not remove .shift-worktrees/worker-2 (file in use)`，或 `git worktree remove` 报 `Permission denied`。
**症状 B**：含 symlink 的仓库在 Windows 上 checkout 出来是**普通文本文件**（内容是链接目标），测试全红，agent 以为代码坏了去改。

**诊断**

```bash
# A. 谁占着
lsof +D .shift-worktrees/worker-2 2>/dev/null | head
```
```powershell
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*worker-2*' } |
  Select-Object ProcessId,Name
# 杀软是不是在扫（顺带解决 remove 失败）
Get-MpPreference | Select-Object -ExpandProperty ExclusionPath
```

```bash
# B. 仓库里到底有没有 symlink
git ls-files -s | awk '$1=="120000"'            # macOS / Linux
```
```powershell
git ls-files -s | Select-String '^120000'       # Windows
git config --get core.symlinks                  # 通常 false
```

**根因**

- A：Windows 上杀软刚扫完的文件句柄没释放（`[实测]` 反复出现）；或者你自己的编辑器/终端 `cd` 在里面。
- B：`core.symlinks=false` 时 git 建不出真正的符号链接（需要 `SeCreateSymbolicLinkPrivilege`），退化成写一个文本文件。

**修复**

```bash
# A. 退路：rm -rf + prune（git 官方认可的恢复路径）
git worktree remove --force .shift-worktrees/worker-2 || rm -rf .shift-worktrees/worker-2
git worktree prune
```
```powershell
Add-MpPreference -ExclusionPath $REPO     # 需要管理员；一次性解决 remove/clean 的 EPERM
```

```bash
# B. 不要改 core.symlinks（没有权限时 checkout 会直接失败，是"帮倒忙"）
#    只在 doctor 里警告，并在 Windows 上换一台机器/用 WSL 跑
```

**预防**

- Windows 上把仓库目录加进 Defender 排除（睡前做，1 分钟）。
- `clean` 默认只删 worktree（可重建），分支与 session 默认不动 —— 这是有意的分层，别用 `--all` 图省事。
- 有 symlink 的仓库在 Windows 上跑 shift 之前先 `git ls-files -s | Select-String '^120000'`，有输出就别跑了。

---

### F-26 · 状态文件损坏 / session 找不到 / resume 误判孤儿

**症状**

- `shift: skipping corrupt state for worker-2`（E-ST-1）—— 通常是断电留下半写文件（理论上原子 rename 应该防住，但 `ENOSPC` 时会留下 `.tmp-*`）。
- `shift: no such session: 2026-11-03-1422`（E-ST-2）。
- `--resume` 把明明还活着的 worker 判成 `orphan`（pid 被 OS 复用，或 Windows 上拿不到 cmdline 做弱校验）。

**诊断**

```bash
ls -la .shift/sessions/$SID/workers/worker-2/
ls .shift/sessions/$SID/workers/*/.tmp-* 2>/dev/null      # 半写残留

# JSON 是否可 parse（失败即损坏）
for f in .shift/sessions/$SID/workers/*/worker.json; do
  node -e "JSON.parse(require('fs').readFileSync('$f','utf8'))" || echo "BAD $f"
done

# resume 判定的依据
node -e "
const w=require('./.shift/sessions/$SID/workers/worker-2/worker.json');
console.log('pid',w.pid,'status',w.status,'startedAt',w.startedAt,'attempts',w.attempts);
"
ps -p <pid> -o pid,etime,command 2>/dev/null       # pid 还在吗？命令行对得上吗？
```
```powershell
# Windows 上 pid 复用只能弱校验（拿不到 cmdline）
Get-CimInstance Win32_Process -Filter "ProcessId=<pid>" | Select-Object ProcessId,Name,CreationDate
```

**根因**

1 断电 / 强杀时 `writeJsonAtomic` 的 `.tmp-*` 留下，主文件可能还是旧的（可以接受），也可能是空的（不该发生，说明 `fsync`+rename 没做对）。
2 你在另一个目录 `shift ls --session <id>`：session id 是相对的，`--cwd` 指错就找不到。
3 pid 复用：POSIX 可用 `/proc/<pid>/cmdline` 或 `ps -o command=` 校验；**Windows 拿不到命令行，只能弱校验**，所以规格要求额外加一条"`startedAt` 距今 < `limitMinutes + 10min`"。

**修复**

```bash
# ① 清半写残留（它们不是状态，是垃圾）
find .shift/sessions -name '.tmp-*' -delete

# ② 让损坏文件重新生成：把该 worker 标成 killed，然后显式重跑
node -e "
const f='.shift/sessions/$SID/workers/worker-2/worker.json';
const fs=require('fs');
let w={}; try{w=JSON.parse(fs.readFileSync(f,'utf8'))}catch{}
w.id='worker-2'; w.sessionId='$SID'; w.status='killed'; w.killReason='user';
fs.writeFileSync(f, JSON.stringify(w,null,2));
"

# ③ 只重跑它，不重跑别人
shift run --resume --only worker-2

# ④ session 找不到时先把 cwd 摆正
shift --cwd "$REPO" ls --all
```

**预防**

- 断电/强制关机是状态损坏的唯一来源。要关机先 `shift kill --all` 再等 3 秒。
- 备份只需一条：`tar -czf shift-$SID.tgz .shift/sessions/$SID` —— 里面就是全部证据。
- Windows 上不要指望 `--resume` 能精确识别 pid 复用；宁可 `--only` 显式点名重跑。

---

## 5. 恢复剧本（5 个场景）

### R-1 · 跑到一半要加人

**先说清一件事**：v1 的 `hire` **不给运行中的 session 加 worker**。session 的 `workers[]` 在 `hire` 时冻结，`baseCommit` 也已固定。所以"加人"只有两条路：

**路线 A（推荐）：等这一班结束，明晚按新规模重开**

```bash
shift ls                                  # 等全部 done/stray/failed
shift report                              # 看清楚昨晚花了多少、谁的活值得留
shift merge --all                         # 先把能合的合掉，别攒
shift clean --worktrees
shift hire 6 --task "…" --dry-run          # 明晚 6 个
```

**路线 B（今晚就要更多产出）：起第二个 session 并行**

```bash
# ① 先确认预算够两份
node -e "const c=require('./.shift/config.json');console.log('per session',c.budgetUsd)"

# ② 第二个 session 有独立的 branch 前缀和 worktree 目录（sessionId 不同 → 不冲突）
shift hire 2 --task "<另一批可独立完成的活>" --dry-run --only src/docs --only src/cli
shift hire 2 --task "<另一批可独立完成的活>" --only src/docs --only src/cli

# ③ 关键：两个 session 各自跑，但先确认没有第二个 supervisor 在抢
cat .shift/supervisor.pid
shift run --session <新SID> --detach --budget 6 --concurrency 2

# ④ 检查
shift ls --all
git worktree list                         # 现在应该有 4 + 2 条
```

**红线**

- 两个 session 的 `concurrency` 之和不要超过你的额度与磁盘（`F-18`、`F-06`）。
- `git worktree list --porcelain | grep '^branch ' | sort | uniq -d` 必须为空 —— 有输出就是 `--force` 造成的共享分支（`F-02`），必须先修。
- 两个 session 的 `--only` 范围**不要重叠**，否则早上两条 branch 会撞同一批文件。

### R-2 · 中途要停（但保留一切可救的东西）

```bash
# ① 先礼：让 supervisor 自己收尾
touch .shift/sessions/$SID/control/stop     # 不再派新活
shift kill --all --reason "user"            # 杀在跑的（走控制文件，跨终端有效）

# ② 确认真的死了（Windows 必须看到进程树全没了）
```
```bash
ps -eo pid,command | grep -F '.shift-worktrees' | grep -v grep
```
```powershell
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*shift-worktrees*' } |
  Select-Object ProcessId,Name
```

```bash
# ③ 快照当前状态（成本/commit 都在这）
tar -czf shift-$SID.tgz .shift/sessions/$SID

# ④ 保住交付物
git branch --list 'shift/*'                 # 分支都在
shift ls                                    # 每个 worker 的状态与 commits

# ⑤ 明天接着跑（未派遣的 queued 会继续；running 的按 T7 迁成 failed(orphan)）
shift run --resume
# 只想重跑某几个：
shift run --resume --only worker-3 --only worker-4
```

**不要做**：`git branch -D` 任何 `shift/*` 分支、`shift clean --all`。停止 ≠ 清理。

### R-3 · 合并后发现是垃圾，怎么彻底回滚

**先分级，按爆炸半径从小到大选。**

**① 只撤一个 worker（它一定有一个 merge commit，因为 `--no-ff`）**

```bash
git log --merges --oneline -10                    # 找那个 merge
git log --merges --oneline --grep='worker-3'
git revert -m 1 --no-edit <mergeSha>              # -m 1 = 保留主干那一侧
git log --oneline -2
```

这一步**只删掉它的改动**，别人的工作不受影响。这也是为什么 `mergeNoFf: true` 是默认值。

**② 撤一整批（按相反顺序）**

```bash
# 从最新到最旧逐个 revert，顺序反了会叠加冲突
git log --merges --format='%H %s' -20 | grep 'shift/' | head -4
git revert -m 1 --no-edit <最晚的>
git revert -m 1 --no-edit <次晚的>
```

**③ 整体退回到今早的基线（**会连带干掉别人**，只在确认夜里没有其他 commit 时用）**

```bash
BASE=$(cat /tmp/shift-base.txt)        # §2.2 让你记的那个
git log --oneline "$BASE"..HEAD | wc -l   # 确认这段里全是 shift 的 merge
git reset --hard "$BASE"
```

> 如果有别人的 commit 混在里面，**不要** `reset --hard`。用 `git revert --no-commit` 批量反向再一次性 commit，或者 `git revert -m 1 <sha>` 逐个来。

**④ 清掉垃圾 branch 与工位**

```bash
shift clean --worktrees
git branch --list 'shift/*'
git branch -D 'shift/<SID>/worker-3'          # 只删确认没用的
git push --force-with-lease origin main        # 只有当 main 已经推过、且你确认要重写历史
```

**回滚之后要做的一件事**：把这班记进笔记（花费 / 为什么是垃圾 / 明天改什么 prompt）。`shift report` 的星级就是为这个存在的。

### R-4 · worktree 全乱了，怎么重建（branch 里的 commit 一个都不丢）

```bash
# ① 清点：谁还活着，谁是僵尸
git worktree list --porcelain
git worktree list --porcelain | grep '^branch ' | sort | uniq -d     # 必须为空

# ② 先保交付物（branch 才是交付物，worktree 只是 checkout）
git branch --list 'shift/*'
for b in $(git branch --format='%(refname:short)' --list 'shift/*'); do
  echo "== $b  $(git rev-list --count main..$b) commits"
done

# ③ 逐条移除登记（失败就 rm -rf 兜底）
git worktree list --porcelain | awk '/^worktree /{print $2}' \
  | grep -F '.shift-worktrees' \
  | while read -r p; do git worktree remove --force "$p" 2>/dev/null || rm -rf "$p"; done
git worktree prune -v

# ④ 确认干净
git worktree list                      # 只剩主仓
ls -d .shift-worktrees 2>/dev/null || echo "no worktree dir"

# ⑤ 重建（先删同名分支，否则 -b 会 exit 255）
for b in $(git branch --format='%(refname:short)' --list "shift/<新SID>/*"); do git branch -D "$b"; done
shift hire 4 --task "…" --dry-run
shift hire 4 --task "…"
```

**移动过仓库、只想修指针**（比重建便宜得多）：

```bash
git worktree repair
git worktree list
```

**Windows 注意**：重建前先确认路径预算（`F-01`），否则你会把一个"乱"的状态换成一个"建不出来"的状态。

### R-5 · 磁盘满，怎么安全清理

**原则：按"可重建性"从高到低删。worktree 是垃圾，branch 是交付物，session 是证据。**

```bash
# ① 先看谁最胖
df -h .
du -sh .shift .shift-worktrees
du -sh .shift/sessions/* | sort -h | tail -3
find .shift/sessions -name log.txt -size +200M -exec ls -lh {} + | sort -k5 -h | tail -5

# ② 停掉在跑的（否则截断会打架）
shift kill --all --reason "disk"
touch .shift/sessions/$SID/control/stop

# ③ 第一层：日志（保留文件，清空内容 —— 审计记录还在，report 还能跑）
: > .shift/sessions/$SID/workers/worker-2/log.txt
#    Windows: Clear-Content .shift\sessions\$SID\workers\worker-2\log.txt

# ④ 第二层：worktree（可重建，零风险）
shift clean --worktrees
rm -rf .shift-worktrees && git worktree prune

# ⑤ 第三层：旧的 session（是证据，先 tar 再删）
tar -czf /tmp/shift-2026-11-01.tgz .shift/sessions/2026-11-01-2200
rm -rf .shift/sessions/2026-11-01-2200

# ⑥ 第四层（最危险）：分支
git branch --list 'shift/*'              # 逐个确认是不是真的不要了
#    真要删才：git branch -D 'shift/<SID>/worker-4'

# ⑦ 复核
df -h . && du -sh .shift .shift-worktrees 2>/dev/null
```

**永远不要删**：`.git/`、`main` 上的 commit、`.shift/config.json`、`.shift/sessions/<当晚>/worker.json`（report 全靠它）。

---

## 6. 监控

### 6.1 一个 `watch` 命令

**Linux**

```bash
watch -n 60 'cd /path/to/repo && shift ls && echo "---" && df -h . | tail -1'
```

**macOS**（`watch` 不是标配）

```bash
while :; do clear; date '+%H:%M'; cd /path/to/repo && shift ls; df -h . | tail -1; sleep 60; done
```

**Windows（PowerShell）**

```powershell
while ($true) {
  Clear-Host; Get-Date -Format 'HH:mm'
  Set-Location D:\code\acme
  shift ls
  '{0:N1} GB free' -f ((Get-PSDrive D).Free/1GB)
  Start-Sleep -Seconds 60
}
```

### 6.2 什么频率看什么

| 频率 | 看什么 | 命令 | 为什么 |
|---|---|---|---|
| **每秒** | **不用看** | — | TUI 本身已经 4 Hz（每 250ms）。人眼看每秒变化只会误判"卡住了"。唯一有意义的高频信号是 `log.txt` 的 mtime，而它 60s 看一次就够 |
| **每分钟** | 4 个 worker 的 `status` / `cmts` / `cost`；`supervisor.pid` 是否还在；磁盘剩余 | 6.1 的 watch | 这三个数决定今晚是否成立：没有 commit = 没在干活；cost 不动 = 熔断是瞎的；pid 没了 = 全班孤儿 |
| **每小时** | ① `revert` 计数（自主性悬崖信号）② log 体积增速 ③ 成本速率外推 ④ `git worktree list` 完整性 | 见 6.3 | 这些都是"趋势"，一分钟看不出来，一小时刚好 |
| **不用看** | ① `log.txt` 的内容（明早 `shift logs` 再看）② `events.ndjson` 逐行 ③ agent 的中间输出 ④ report 的星级 | — | 夜里读日志只会让你想改 prompt，而改 prompt 对**已经跑起来的** worker 无效（brief 在 hire 时就写死了） |

### 6.3 每小时抽查（一条命令）

```bash
SID=$(ls -1t .shift/sessions | head -1)
echo "== $SID"
for w in .shift/sessions/$SID/workers/*/; do
  id=$(basename "$w")
  rev=$(git -C .shift-worktrees/$id log --format=%s "$(node -e "console.log(require('./.shift/sessions/$SID/session.json').baseCommit)")"..HEAD 2>/dev/null \
        | grep -ciE '\brevert\b|^undo|rollback' || echo 0)
  sz=$(du -m "$w/log.txt" 2>/dev/null | cut -f1)
  echo "$id  reverts=$rev  log=${sz}MB"
done
df -h . | tail -1
```

```powershell
$SID=(Get-ChildItem .shift\sessions | Sort LastWriteTime -Desc | Select -First 1).Name
Get-ChildItem ".shift\sessions\$SID\workers" -Directory | ForEach-Object {
  $rev = (git -C ".shift-worktrees\$($_.Name)" log --format=%s 2>$null | Select-String -Pattern 'revert|^undo|rollback' -CaseSensitive:$false).Count
  $mb  = [int]((Get-Item "$($_.FullName)\log.txt" -EA SilentlyContinue).Length/1MB)
  "{0}  reverts={1}  log={2}MB" -f $_.Name,$rev,$mb
}
```

### 6.4 什么阈值必须半夜起来

**只有六条。超过就是噪音（噪音会让你明天关掉监控）。**

| # | 阈值 | 判定命令 | 为什么必须起来 |
|---|---|---|---|
| 1 | 磁盘剩余 **< 5 GB** 或 **< 10%** | `df -h .` / `Get-PSDrive` | 磁盘满 → `ENOSPC` → 所有 worker `aborted`（E-ST-4），**这一夜全废**，而且 `hire` 会留半成品 |
| 2 | 剩余空间 **< 2 × worktree 总大小** | `du -sh .shift-worktrees` | 同上，只是提前 1 小时发现 |
| 3 | `cost` 60 分钟没动，或显示 `n/a` | `shift ls` | 熔断失效，你在盲飞。这一条最贵：可能早上看到 $80 |
| 4 | `supervisor.pid` 不存在，但 agent 进程还活着 | `cat .shift/supervisor.pid; ps` | 孤儿在写文件、占端口，而且**没人会收尾**，branch 状态不可信 |
| 5 | **≥ 2 个 worker 是 `stray`** | `shift ls` | 一半工位越界 = 切分/locked 配置错。继续跑等于拿钱买垃圾，明晚还会犯 |
| 6 | 全部 worker `failed` 且 0 `done`（前 30 分钟内） | `shift ls` | 环境级故障（harness 参数/认证/网络）。早停 1 小时 = 省 1 小时的钱 |

### 6.5 什么可以等早上

| 情况 | 为什么可以等 |
|---|---|
| 单个 worker `stray` / `failed` | branch 还在，随时能救；`failed` 的 commit 还能 cherry-pick |
| 成本略超预算（< 1.2×） | 熔断会兜底；超一点不影响结论 |
| merge 冲突 / 测试红 | 那是**早上**的活，夜里解决冲突=用最差的精力做最需要判断的事 |
| 日志很大但磁盘够 | 早上 `shift clean` 一条命令 |
| TUI 卡死但 `log.txt` 还在涨 | 前台界面挂了不影响 worker；`shift ls` 从磁盘读，照样准 |
| report 星级很低 / `—` 覆盖 | 星级是**读到的东西**，不是要你半夜优化的指标 |
| 某个 worker 的 `commits=0` 但成本在涨 | 它在探索。给它到早上（这正是 Autonomy Cliff 想测的东西） |

---

## 7. 成本控制

### 7.1 估算公式

**精确路径（claude）**：直接读 `result.json`。

```bash
node -e "
const fs=require('fs');let sum=0;
for (const w of fs.readdirSync('.shift/sessions/$SID/workers')) {
  const f='.shift/sessions/$SID/workers/'+w+'/result.json';
  const c=fs.existsSync(f)?JSON.parse(fs.readFileSync(f,'utf8')).total_cost_usd:null;
  console.log(w, c===null?'no cost':('$'+c.toFixed(2))); sum+=c||0;
}
console.log('total  $'+sum.toFixed(2));"
```

**估算路径（codex / aider / 任何只吐 token 的）**：

```
单 worker 成本 = (input_tokens     / 1e6) × price.inputPerM
               + (cached_input_tok / 1e6) × price.cachedInputPerM
               + (output_tokens    / 1e6) × price.outputPerM

一场 shift 成本 = Σ worker × 上述
```

`.shift/config.json` 里必须给单价（否则 `costSource: none`，见 F-07）：

```json
{ "agent": { "kind": "custom", "bin": "codex",
  "extraArgs": ["exec","--ask-for-approval","never","--sandbox","workspace-write","--json"],
  "promptVia": "arg",
  "price": { "inputPerM": 1.25, "cachedInputPerM": 0.125, "outputPerM": 10.0 } } }
```

> 上面的单价是**占位值**，必须按你所用模型当天的官方 pricing 页替换，并把抓取日期写进注释。
> **纪律**：所有数字必须真测。第一晚跑完，用实际 `total_cost_usd` 反推你自己的「每 worker-小时成本」，从那以后只用你自己的数。

**开工前的 30 秒粗算**：

```
预算 ≈ worker 数 × 计划小时数 × 每 worker-小时成本 × 1.5（安全系数）
```

`每 worker-小时成本` 在你没测过之前不要猜 —— **先跑 1 个 worker × 1 小时，用结果当基准**（成本 $1 以内）。

### 7.2 三个场景的建议预算值

| 场景 | 规模 | budgetUsd | limitMinutes | concurrency | 说明 |
|---|---|---|---|---|---|
| **A · 试探夜**（第一次 / 改了 prompt 之后） | 1–2 worker | **$3** | 240 | 1 | 目的不是产出，是验证：成本可见、能 commit、能 merge。$3 足够暴露全部环境问题 |
| **B · 标准夜**（推荐日常） | 4 worker | **$12** | 480 | 4 | 规格默认值。`$12` 是"一夜没人管也不会心疼"的量级（母版 §3.4） |
| **C · 悬崖实验夜**（Autonomy Cliff 数据） | 8 worker | **$30** | 480 | 8 | 只有在**成本可见**（`costSource != none`）时才允许跑。否则先降到 4 worker |

> 这三个数字都是**起点**，不是结论。跑满三晚之后，用 `report` 里的实际花费替换它们。
> 若某个场景的实际花费连续两晚 ≥ 预算的 80%，把预算上调 1.5× —— 否则你会被熔断在第 4 小时，而那正是悬崖的起点。

### 7.3 从日志看实际花费（四个位置，从粗到细）

```bash
# ① 一行总账
shift ls --json | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s);console.log(j.session.totalCostUsd)})"
#    有 jq 的话：shift ls --json | jq '.session.totalCostUsd'

# ② 逐 worker
shift ls --json | jq '.workers[] | {id, costUsd, commits, status}'

# ③ 逐 worker 的原始 harness 结果（claude 有 USD，codex 只有 token）
jq -r '"\(input_filename) \(.total_cost_usd // "n/a")"' .shift/sessions/$SID/workers/*/result.json
jq -r '.usage' .shift/sessions/$SID/workers/worker-1/result.json     # codex 的 token

# ④ 熔断有没有响过（这是唯一能证明"钱被拦住"的凭据）
grep 'budget' .shift/sessions/$SID/events.ndjson
```

**读数纪律**

- `costSource: none` 时 **TUI 显示 `n/a`、report 显示 `cost unavailable`** —— **不许**当成 $0.00 显示。把不可得写成免费，是会让人做错决定的那种谎（E-BG-3）。
- claude 的 `total_cost_usd` 是**客户端估算，不是账单**。对账时以 provider 后台为准，差异 5–20% 属正常 `[待核实]` 具体幅度。

### 7.4 超预算止血（按顺序，每步都可逆）

```bash
# ① 停派 + 杀在跑的（branch 全部保留）
shift kill --all --reason "budget"
touch .shift/sessions/$SID/control/stop

# ② 确认停住了（这一步不可跳过，Windows 尤其）
shift ls
ps -eo pid,command | grep -F '.shift-worktrees' | grep -v grep     # 应为空
```
```powershell
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*shift-worktrees*' } |
  Select-Object ProcessId,Name                                     # 应为空
```

```bash
# ③ 救回已经做出来的东西（不花钱）
shift merge worker-1 worker-2 --no-test
git worktree list && git branch --list 'shift/*'

# ④ 记账
shift report > ~/shift-$SID-report.txt
grep -c 'budget.tripped' .shift/sessions/$SID/events.ndjson

# ⑤ 想接着跑：先把预算调到你算得出的数
shift run --resume --budget 4 --concurrency 1
```

**绝对不要做的**：把 `budgetUsd` 设成 `0`（那是**关闭**熔断，不是"零预算"）。`0 = 关闭`，请牢牢记住。

---

## 8. 数据与隐私

### 8.1 shift 写进磁盘的完整清单

| 路径 | 内容 | 敏感度 | 谁写 |
|---|---|---|---|
| `.shift/config.json` | 配置（agent、locked、budget…） | 🟡 会暴露工具链与预算 | 你 + `init` |
| `.shift/baseline.json` | init 时的仓库指纹（git 版本、longpaths、remote） | 🟡 含 remote URL | `init` |
| `.shift/supervisor.pid` | 运行中的 pid | 🟢 | supervisor |
| `.shift/sessions/<id>/session.json` | **repo 绝对路径**、任务原文 `task`、baseCommit | 🔴 路径 + 任务原文 | supervisor |
| `.shift/sessions/<id>/plan.json` | 切分计划：**逐文件路径** | 🔴 完整文件树 | `hire` |
| `.shift/sessions/<id>/events.ndjson` | 状态迁移、熔断、越界事件 | 🟡 含文件名 | supervisor |
| `.shift/sessions/<id>/supervisor.log` | `--detach` 的 stdout/stderr | 🟡 | supervisor |
| `.shift/sessions/<id>/report.{json,md}` | 员工绩效 + 逐小时遥测 | 🟡 含成本、文件名 | supervisor |
| `.shift/sessions/<id>/control/*` | kill/pause/stop 标记文件 | 🟢 | 你 |
| `workers/<w>/worker.json` | 白名单 `files[]`、`diffFiles`、`strayFiles`、成本 | 🔴 完整文件路径 | supervisor |
| `workers/<w>/prompt.md` | **完整 brief**，含任务原文 + 白名单 | 🔴 | `hire` |
| `workers/<w>/log.txt` | **agent 的全部动作**：读了哪些文件、跑了哪些命令、代码片段、可能的 key | 🔴 **最危险的一个** | agent → WriteStream |
| `workers/<w>/result.json` | harness 结果：成本、tokens、结构化输出 | 🟡 | harness |
| `workers/<w>/guard.json` / `churn.json` / `test.log` | 越界判定、遥测、测试输出 | 🟡 | supervisor |
| `workers/<w>/notes.md` | agent 的 scratchpad（**它自己的话**） | 🟡 可能含业务判断 | agent |
| `.shift-worktrees/<w>/**` | 完整 checkout（含 agent 写的一切） | 🔴 代码 | git |
| `.git/worktrees/<w>/**` | worktree 登记 | 🟢 | git |
| `.git/rr-cache/**` | rerere 记录的冲突与解法 | 🟡 含代码片段 | git |
| `refs/heads/shift/<sid>/<w>` | 各 worker 的分支 | 🔴 代码 | agent |
| **`~/.claude/projects/**`、`~/.codex/sessions/**`** | harness 自己的会话记录（**repo 之外**） | 🔴 完整对话 | harness `[待核实]` 具体命名随版本变化 |
| `<worktree>/.aider.chat.history.md` | aider 的对话历史（**在工位里**） | 🔴 | aider（官方文档有） |

**最容易忘的两处**：agent 的 scratchpad 与 **harness 自己在 `$HOME` 下的会话记录**。后者不在仓库里，`git status` 看不见，`shift clean` 也不会清。

### 8.2 不该提交什么

```bash
# 这三类进了 git 就等于公开
git check-ignore -v .shift .shift-worktrees .env
```

必须在 `.gitignore` 里（`shift init` 会追加，但你要复核）：

```gitignore
.shift/
.shift-worktrees/
.env
.env.*
*.share.json
NOTES.md
.aider.chat.history.md
```

**永远不要提交**：

- `workers/*/log.txt`（agent 的动作记录，含代码与命令，可能含 token 的回显）
- `session.json`（含 repo 绝对路径与任务原文）
- `plan.json`（完整文件树）
- 任何 `.env` / `*.pem` / `id_*`
- `*.share.json` 的**未脱敏**版本

### 8.3 跑前脱敏（10 分钟，值得）

```bash
# ① 仓库里有没有被跟踪的凭据（agent 会读到它们，也会被你 commit）
git grep -n -I -E 'sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----' \
  -- . ':!*.lock' | head -20

# ② locked 里加上不该被改的敏感清单
node -e "
const f='.shift/config.json';const c=require('./'+f);
c.locked=[...new Set([...c.locked, '**/*.pem','**/*.key','**/.env','**/.env.*'])];
require('fs').writeFileSync(f, JSON.stringify(c,null,2)+'\n');"

# ③ 确认 .env 真的被 ignore（否则 agent 会把它 commit 进 branch）
git check-ignore -v .env

# ④ 有 symlink 的仓库在 Windows 上先别跑（会把链接检出成文本 → 测试全红 → agent 改错东西）
git ls-files -s | grep '^120000' && echo "有 symlink，Windows 上慎跑"
```

**跑之前问自己一句**：如果这份 `log.txt` 明天出现在我的 PR 评论里，我能接受吗？答案是否定，就先脱敏。

### 8.4 怎么安全分享运行记录

**shift 本身不联网、不上传任何东西**（`14-PUBLIC-DATA-SPEC.md` §1.2）。分享必须由你手动执行并肉眼确认。

```bash
# ① 先只看，不落盘
shift export --share --redact-preview

# ② 零风险档：只导纯数字与枚举，跳过所有"可能泄漏内部信息"的字段
shift export --share --minimal

# ③ 高级：自己再看一遍最终文件里到底有哪些字段名
jq -r 'paths(scalars) | join(".")' .shift/exports/<runId>.share.json | sort -u
```

**必须逐条确认的清单**（`14-PUBLIC-DATA-SPEC.md` §3.2 的规则）：

| 检查 | 通过判据 |
|---|---|
| 没有源码 / diff | `grep -cE '^\+\+\+|^---' *.share.json` → 0 |
| 没有完整文件路径 | `grep -cE '/src/|\\\\src' *.share.json` → 0 |
| 没有 commit message 正文 | 只应有 `feat\|fix\|test\|refactor\|chore\|other` |
| 没有仓库名 / remote URL | `grep -ci 'github.com\|gitlab\|@' *.share.json` → 0 |
| 没有任务原文 | 只应有 `lengthBuckets` 与 `kind` |
| 没有成本可反推团队规模 | 单人项目无所谓；团队要谨慎（见 14-PUBLIC-DATA-SPEC §8.1） |

**误发之后**（撤不干净，只能在发之前尽量少发）：

1. 立刻删文件（GitHub 会保留在 reflog 与缓存里，需要联系支持）
2. 假设它已经被索引、被 clone 过
3. 在上游数据集的 `manifest.json` 里请求移除
4. 记一条到 `08-RISK-REGISTER.md`

**分享的最小可用集**（如果你想现在就发一条有价值的东西）：`runId` + `workersTotal/Merged/Fired/Failed` + `wallClockMinutes` + `costUsd` + `hourBuckets[]`。这些就够画悬崖曲线了，一个路径都不含。

---

## 9. 术语表

| 中文 | 英文 | 定义 | 首次出现在哪个命令 |
|---|---|---|---|
| 班次 / 一次 shift | shift / session | 一次通宵运行，有唯一 id（`2026-11-03-1422`，本地时间到分钟） | `shift hire` |
| 工位 | worktree | 一个 worker 的 git checkout + 独立分支；**agent 的 cwd** | `shift hire` |
| 员工 / 工位工人 | worker | 一个 agent 实例（`worker-1`…），一个分支 | `shift hire <n>` |
| 班次时长 | shift window | `limitMinutes` 定义的墙钟上限（默认 480 = 8h） | `shift run` |
| 白名单 / 分配集 | allowlist / assigned | `hire` 切给某个 worker 的文件集合，写进 `worker.json.files` | `shift hire --dry-run` 的 `owns` 列 |
| 越界 | stray / violation | 改了白名单外的文件，或触碰 locked 文件 | `shift ls` 的 `stray` 状态 |
| 辞退 | fired | 越界导致 branch 被丢弃（**不是警告**） | `shift merge` / `shift report` |
| 锁定文件 | locked | 任何 worker 都不得修改的 glob（`package.json`、lockfile、`tsconfig.json`、`.shift/**`） | `shift init` |
| 合并 | merge | `--no-ff` 把 worker 分支并入 base，产生可整体撤回的 merge commit | `shift merge` |
| 基线 commit | baseCommit | shift 开始那一刻的 HEAD，**固定不变**；所有 diff 与遥测以它为基线 | `shift hire` |
| 硬熔断 | budget fuse / budget | 美元上限，到点**冻结**（不是告警、不是节流） | `shift run --budget` |
| 软停 | soft stop | `budgetSoftStop`：只停派新活，不杀在跑的 | `.shift/config.json` |
| 自主性悬崖 | the autonomy cliff | 第 3.5 小时后 merge rate 被 revert rate 反超的那个点 | `shift report` |
| 重复编辑率 | churn | 同一文件在 N 个 commit 里被反复改（`churnThreshold` 默认 3） | `shift report` |
| 逐小时桶 | hourBucket | 每小时的 commits/reverts/增删行，悬崖曲线的原始材料 | `shift report --json` |
| 孤儿 | orphan | supervisor 死了但 worker 还在（或已被冻死），`--resume` 会把它迁成 `failed` | `shift run --resume` |
| 残留 | stale | 目录没了但 git 还记着的 worktree 登记，或死掉的 `supervisor.pid` | `shift doctor` |
| 冲突重放 | rerere | 记录并重放**完全相同**的冲突解法；注意它退出码仍是 1 | `shift merge` |
| 依赖共享 | shareDeps | 从主仓把 `node_modules` 链接/联接进每个工位 | `shift init` |
| 端口偏移 | PORT_OFFSET | 注入给 worker 的端口基数（`workerIndex × 100`），防 4 个 dev server 撞车 | `shift run` |
| 结算宽限 | settleMs | worker 退出后等它写完最后几个文件的毫秒数（默认 1500） | `shift run` |
| 分诊 | triage | 早上按 `done/stray/failed/全挂` 四条路走的决策流程 | 本文 §3 |
| 检测探针 | harness probe | `doctor` 第 9 项：用一次性仓库验证 harness 真的能无人值守跑完 | `shift doctor` |

---

## 10. 一页纸命令速查卡

```bash
# ── 安装 ────────────────────────────────────────────────────────────────
npm i -g @shift-run/cli                 # 绝不用 npx shift（那个包名是别人的）
shift --version

# ── 初始化（每个仓库一次）───────────────────────────────────────────────
shift init
git check-ignore -v .shift .shift-worktrees      # 必须有输出
git config core.longpaths true                   # Windows
shift doctor                                     # 13 项，全绿再往下

# ── 排班 ────────────────────────────────────────────────────────────────
shift hire 4 --task "…" --dry-run        # 先看切分，磁盘零改动
shift hire 4 --task "…"

# ── 工位准备（每个新 session 一次）───────────────────────────────────────
ln -s "$PWD/node_modules" .shift-worktrees/worker-1/node_modules   # macOS/Linux
cmd /c mklink /J ".shift-worktrees\worker-1\node_modules" "%CD%\node_modules"   # Windows
cp .env .shift-worktrees/worker-1/.env

# ── 跑 ──────────────────────────────────────────────────────────────────
shift run --budget 12 --limit 480 --concurrency 4      # 前台（第一次用这个）
shift run --detach                                     # 过夜
caffeinate -dims shift run --budget 12                 # macOS 防睡
systemd-inhibit --what=sleep:idle:handle-lid-switch --mode=block --who=shift --why="overnight" shift run   # Linux
powercfg /change standby-timeout-ac 0                  # Windows

# ── 看一眼 ──────────────────────────────────────────────────────────────
shift ls
shift ls --json | jq '.workers[] | {id,status,costUsd,commits}'
shift logs worker-2 --tail 200
shift logs worker-2 --follow

# ── 停 / 杀 ─────────────────────────────────────────────────────────────
shift kill worker-2 --reason "user"
shift kill --all
touch .shift/sessions/$SID/control/stop
taskkill /PID <pid> /T /F                # Windows，/T 必须
kill -TERM -<pgid>                       # macOS/Linux，负号必须

# ── 接上 / 重跑 ─────────────────────────────────────────────────────────
shift run --resume
shift run --resume --only worker-2

# ── 合并 ────────────────────────────────────────────────────────────────
shift merge --all
shift merge worker-1 --no-test
git diff --name-only --diff-filter=U     # 空 = rerere 已解，只差 commit
git commit --no-edit                     # 补上那个 merge commit

# ── 回滚 ────────────────────────────────────────────────────────────────
git log --merges --oneline --grep='shift/'
git revert -m 1 --no-edit <mergeSha>     # 只撤一个 worker
git revert -m 1 --no-edit <mergeSha>     # 一个一个来，顺序从新到旧

# ── 诊断（按出现频率排序）────────────────────────────────────────────────
git worktree list --porcelain
git worktree list --porcelain | grep '^branch ' | sort | uniq -d      # 有输出 = 共享分支损坏
git worktree prune -n -v
git worktree repair
git branch --list 'shift/*'
git -C <worktree> status --porcelain
git -C <worktree> diff --name-status <baseCommit>..HEAD
ls -l .git/index.lock                    # 有 → 确认没活 git 后 rm
grep 'budget' .shift/sessions/$SID/events.ndjson
head -30 .shift/sessions/$SID/workers/worker-1/log.txt

# ── 清理 ────────────────────────────────────────────────────────────────
shift clean --worktrees                  # 安全：可重建
shift clean --branches --yes             # 危险：交付物
shift clean --sessions                   # 证据
: > .shift/sessions/$SID/workers/worker-2/log.txt      # 截断日志（先 kill）

# ── 报告与分享 ──────────────────────────────────────────────────────────
shift report
shift report --json
shift export --share --redact-preview
shift export --share --minimal

# ── 健康检查 / 联网 ─────────────────────────────────────────────────────
shift doctor
curl -sS -o /dev/null -w '%{http_code} %{time_total}s\n' https://api.anthropic.com/v1/messages
curl -sS -o /dev/null -w '%{http_code} %{time_total}s\n' https://api.openai.com/v1/models
git ls-remote --exit-code origin HEAD >/dev/null && echo "remote ok"
df -h .                                  # Windows: Get-PSDrive D
```

**退出码速查**

| code | 含义 | 早上看到它的意思 |
|---|---|---|
| 0 | 成功 | 有活可干 |
| 1 | 运行期失败 | 看 log 末 20 行 |
| 2 | 用法错 | 参数写错了（`--only` 用了反斜杠？） |
| 3 | 前置条件不满足 | 脏树 / 不可分 / 分支不存在 / 没 init |
| 4 | **预算熔断** | 钱花到上限了，branch 都还在 |
| 5 | 合并冲突未解决 | 先查 `--diff-filter=U` 是不是空的（F-09） |
| 6 | 越界不放行 | 有人被辞退了 |
| 7 | 测试红 | 先 `git revert -m 1`，再查为什么 |
| 130 | Ctrl-C | 你停的，不是它挂的 |

---

## 附录 A · 已知文档冲突与未落地项（写在这里，别在半夜发现）

| # | 冲突 | 现状 | 怎么处理 |
|---|---|---|---|
| 1 | ~~README Quickstart 用 `npx shift`~~ | **已修（2026-12-01）**：README 与包名均为 `@shift-run/cli`，命令仍是 `shift` | 复查：`grep -rn "npx shift" README.md` 应为 0 |
| 2 | **worktree 放哪里** | 母版 §3.6 要求仓库同级；规格 §2.4 与实现放 `<repo>/.shift-worktrees/` | 用配置项钉死；本文所有命令用 `git worktree list` 定位，不硬编码 |
| 3 | **`src/cli.ts` 不存在** | 只有 `core/*` 与 `util/*` | 命令报 `unknown command` 是构建落后，不是用法错 |
| 4 | 参考实现 `split.ts` 用文件数均衡 | 规格要求字节权重 | 见 `02-TECH-SPEC.md` 附录 A 第 4 条 |
| 5 | 参考实现 `guard.ts` 放过同目录所有未分配文件 | 规格只豁免 `status==='A'` 且深度受限 | 规格附录 A 第 2 条。这条不修，F-12 永远不会被发现 |
| 6 | 参考实现 `mergeBranch` 只看退出码 | rerere 已解决时退出码仍是 1 | 规格附录 A 第 3 条 = F-09 |
| 7 | 参考实现 claude preset 缺 `--output-format json` | 拿不到 `total_cost_usd` → 熔断瞎 | 规格附录 A 第 7 条 = F-07。**上过夜之前必须修** |
| 8 | 参考实现 aider preset 用 `--yes --no-auto-commits` | 两处都错（`--yes` 不存在；`--no-auto-commits` 会让产出没法合并） | 改 `--yes-always`，保留 auto-commit |
| 9 | 参考实现 `spawnStreaming` 在 Windows 走 `child.kill` | 杀不掉孙进程 | 规格附录 A 第 6 条 = F-05 |
| 10 | 参考实现 `addWorktree` 对已存在分支用 `--force` | 两个活 worktree 共用分支（静默数据损坏） | 规格附录 A 第 1 条 = F-02。**最危险的一条** |

### 未核实清单（本文中出现过的 `[未能核实]`）

| 条目 | 为什么没核 | 自己怎么验 |
|---|---|---|
| `pmset -a disablesleep` 是否存在于你的机型 | 本次未能取得 pmset 完整键表 | `pmset -g custom \| grep -i disablesleep` |
| Windows 合盖动作的通用 powercfg 别名/GUID | 别名随版本变化，网上流传的 GUID 不可靠 | `powercfg /query SCHEME_CURRENT SUB_BUTTONS` 先读 |
| `taskkill /T` 能否杀掉已脱离父子链的孙进程 | 需构造竞态实测（E15） | 假 agent 用 `cmd /c start` 起进程再 kill，看有无残留 |
| claude 被 SIGKILL 时是否仍写部分 `result.json` | 需长跑中途 kill（E4） | 跑 30 分钟任务，中途 killTree，看目录里有没有文件 |
| `~/.claude/projects`、`~/.codex/sessions` 的确切命名 | 随版本变化 | `ls -la ~/.claude ~/.codex` 自己看 |
| claude `total_cost_usd` 与账单的偏差幅度 | 需要真实账单对账 | 连跑 3 晚，和 provider 后台比 |

---

*本文件只讲怎么安全跑一整夜。产品定义、实验协议、对外文案分别见 `_CORE-BRIEF.md`、`03-EXPERIMENT-PROTOCOL.md`、`04-LAUNCH-COPY.md`。*
