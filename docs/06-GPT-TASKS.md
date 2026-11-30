# 06 · GPT 任务清单（可复制执行）

> **12/05 当天打开这个文件。**
> 26 个任务，按依赖顺序排列。每条 prompt 都自包含 —— GPT 看不到我们的对话历史。

---

## 0. 怎么用

1. 先把**附录 A 的 SYSTEM PROMPT** 粘到对话最前面（一个会话只贴一次）
2. 按 T01 → T26 顺序做，**不要跳**
3. 每个任务：复制 Prompt → 粘贴 → 等写完 → 跑验收 → 不过就重来
4. **一个任务不超过 3 轮对话**。3 轮还不对，说明约束不够，回来补约束而不是继续聊
5. 每完成一个 Sprint，跑一遍**附录 C 自检清单**

**每轮只给一个任务。** 一次给三个，GPT 会做一个、糊弄两个。

---

## 1. 前置条件

| 项 | 要求 | 检查 |
|---|---|---|
| Node | ≥ 18.17 | `node --version` |
| git | ≥ 2.30 | `git --version` |
| 一个 harness | claude / codex / aider / gemini 任一在 PATH | `which claude` |
| npm 账号 | **已开 2FA** | `npm whoami` |
| GitHub repo | `shift-run/shift`，public，MIT | — |

### 1.1 npm 包名（这个坑必须先知道）

| 包名 | 状态 |
|---|---|
| `shift` | ❌ **已被占用**（`shift@0.1.8`，Template framework） |
| `shift-dev` / `shift-cli` | ❌ 已占用 |
| **`@shift-run/cli`** | ✅ 可注册 |

`package.json` 的 `name` 是 `@shift-run/cli`，但 `bin` 是 `shift`：

```json
{ "name": "@shift-run/cli", "bin": { "shift": "./dist/cli.js" } }
```

用户装 `npm i -g @shift-run/cli`，之后敲 `shift`。
**永远不要写 `npx shift`** —— 会装到别人的包上。

---

## 2. 通用规则

### 2.1 零运行时依赖是硬要求

`dependencies` 必须是 `{}`。全部用 Node 标准库 + 手写 ANSI。

**不用**：commander / chalk / execa / boxen / ora / fs-extra / yaml
**用**：`node:child_process` / `node:fs/promises` / `node:path` / `node:util`

每次提交前跑 `npm ls --omit=dev`，应该只有你自己。

### 2.2 三条不可更改的语义

| 东西 | 为什么 |
|---|---|
| `HourBucket` 的五个字段 | Autonomy Cliff 的数据格式，改名历史数据就对不上 |
| `guard()` 的结论（越界即丢弃） | 产品承诺，改成"警告"就失去差异化 |
| `buildPrompt()` 的工作协议 | commit as you go / notes file / 停止条件，缺一不可 |

### 2.3 错误处理

```ts
// 用户能自己解决的 → ShiftError，带 hint
throw new ShiftError('worktree path too long', 'Move the repo to C:\\s\\ or set worktreeRoot.');
// 我们的 bug → 让原始错误抛上去，不要 catch
```

**不要 `try {} catch { console.log('error') }`** —— 那是把 bug 藏起来。

### 2.4 注释只写"为什么"

```ts
// ✅ Windows 上 detached 会给子进程造一个关不掉的独立控制台
// ❌ spawn a detached process
```

---

## 3. 任务总览

| Sprint | 任务 | 交付 |
|---|---|---|
| **1** 12/05–12/11 | T01–T07 | `init` / `hire --dry-run` 可用 |
| **2** 12/12–12/18 | T08–T13 | 能跑通一次真实 shift |
| **3** 12/19–12/25 | T14–T19 | 能合并、能出报告 |
| **4** 12/26–01/01 | T20–T26 | 能发布 |

---

# Sprint 1：骨架能跑

## T01 · 项目初始化

**Prompt**

```
在 E:\aes\repos\shift 初始化零运行时依赖的 Node CLI 项目。

package.json：name 用 "@shift-run/cli"，bin 用 {"shift":"./dist/cli.js"}，
type module，engines.node ">=18.17"，dependencies 必须是 {}，
devDependencies 只装 typescript 和 @types/node，
scripts 有 build / watch / smoke。

tsconfig：target ES2022，module NodeNext，strict，noUncheckedIndexedAccess，outDir dist，rootDir src。

src/cli.ts：只解析 process.argv[2]，打印命令名和版本；未知命令打印
"unknown command: X" 并 exit 1。dist/cli.js 首行要有 #!/usr/bin/env node。

不要用 commander。不要装任何运行时依赖。
```

**验收**：`npm run build` → `node dist/cli.js --version` 有输出 → `npm ls --omit=dev` 只有自己 → `head -1 dist/cli.js` 是 shebang

**坑**：GPT 会顺手装 commander。**必须查 `npm ls`**。 · **1h**

---

## T02 · 参数解析

**Prompt**

```
继续 shift，T02。

写 src/util/args.ts，手写参数解析（不用库）：
parseArgs(argv, spec) 支持三种形式 —— --budget 12 / --budget=12 / --dry-run，
位置参数收进 parsed._，未知标志抛 ShiftError（不要静默忽略），--help 打印 spec 说明。

ArgSpec = { flags: Record<string, {type:"string"|"number"|"boolean", desc:string, default?:unknown}> }

改写 src/cli.ts 做命令分发骨架：switch(cmd)，每个 case 留 TODO 空实现。

src/util/log.ts 提供 ShiftError（带 hint）和 log.info/ok/warn/error。

跑 node dist/cli.js hire --dry-run --task "test" 应进入 hire 并打印 [TODO] hire。
```

**验收**：`hire --task "x" --dry-run --budget 12` 参数被识别 · `hire --nonsense` 抛 ShiftError · `hire --help` 打印说明 · **2h**

---

## T03 · shift init

**Prompt**

```
继续 shift，T03。实现 `shift init`。

1. 校验是 git 仓库（git rev-parse --is-inside-work-tree）
2. 探测 PATH 上的 harness，优先级 claude > codex > aider > gemini，
   用 which（Windows 用 where），第一个找到的写进 config；都没有就报错
3. 【关键】计算 worktree 根目录并做【实际 mkdir 测试】，不是算字符串长度。
   原因：Windows 上 worktree 的 .git 是内容为绝对路径的文本文件，
   路径超约 215 字符就 fatal: '$GIT_DIR' too big，core.longpaths 救不了。
   默认根目录 = 仓库父目录下的 <repoName>.shift-worktrees（不是仓库内！）
   拼出 <root>/worker-1 真的 mkdir 再 rmdir；失败就报错并给建议
   （换短路径 / 换盘 / 用 C:\s\ 这种短根）
4. 写 .shift/config.json，并把 .shift/ 加进 .gitignore

配置字段照抄，不要改名：
{ version:1,
  agent:{kind:"claude",bin:"claude",extraArgs:[],promptVia:"arg"},
  locked:["package.json","package-lock.json","pnpm-lock.yaml","yarn.lock",
          "bun.lockb","Cargo.lock","go.sum","poetry.lock","tsconfig.json",".gitignore"],
  roots:["src","lib","app","packages","test","tests"],
  budgetUsd:12, limitMinutes:480, concurrency:4,
  autonomyCeilingHours:3.5, testCommand:"", baseBranch:"main", worktreeRoot:null }

worktreeRoot 的 null 表示"父目录下的 <repoName>.shift-worktrees"，
不是空字符串，也不是仓库内路径。
```

**验收**：`node dist/cli.js init` 生成 config · 字段齐全 · `.gitignore` 有 `.shift/` · 重复执行幂等

**坑**：GPT 会把 worktreeRoot 默认成 `".shift-worktrees"` 字符串（仓库内）。**必须确认是 `null`**。路径检查它可能只算长度，必须是真 mkdir。 · **3h**

---

## T04 · git worktree 管理

**Prompt**

```
继续 shift，T04。写 src/core/worktree.ts。有三个陷阱必须避开：

【1】git worktree add --force <dir> <branch>，当 branch 已被另一个活 worktree
占用时，实测 exit 0 且无警告，两个 worker 写同一 branch —— 静默数据损坏。
正确做法：先检查分支占用，占用就删残留分支，再 add -b。

【2】git worktree add -b <branch> 撞已有分支时 exit 255（不是 128）。
判断失败不能只看 code，要读 stderr。

【3】目录被删但没 prune 时 git 报 "missing but already registered"。
add 之前先跑 git worktree prune。

实现：addWorktree / removeWorktree / listWorktrees /
changedFiles(dir,base) / diffStat(dir,base) / commitTimestamps(dir,base) /
revertCount(dir,base)（统计 subject 匹配 /^revert|^undo|rollback/i 的 commit）

所有 git 调用用 execFile 且 shell:false（用户目录名可能带空格）。
```

**验收**：手动测"重复创建同一 branch 的 worktree"，确认不会静默共用分支 · **4h**

---

## T05 · 工作切分

**Prompt**

```
继续 shift，T05。写 src/core/split.ts。

【重要：不要写 import graph 或 AST 解析】
只做按目录分组 + task 关键词加权。声称做了 import 分析会被点开源码当场抓住。

scanFiles(repo, roots)：递归扫，跳过 .git/node_modules/dist/build/.shift/.next/target/vendor，
只收源码扩展名，跳过二进制和 >2MB 文件，返回 POSIX 相对路径。

globToRegExp / matchesAny：手写支持 ** * ?，够用于 locked。

planSplit({repo,workers,task,locked,only?,roots}):
a) 扫全部，挑出 lockedFiles，剩下才可分配
b) 有 only 就只保留 only 命中的
c) 从 task 抽 token（去停用词，长度>=3），算相关度：
   文件名完全匹配 +6，包含 +4，在目录名里 +3，路径里出现 +1
d) 相关文件数 >= workers 就用相关的，否则用全部
e) 按目录（前两级）分组，大组优先，贪心分给当前最小的 worker
f) 【关键】按字节权重均衡，不是按文件数 —— 2000 行和 3 行不等价
g) 【关键】indivisible 在【初始分组时】判断，不是重分配后！
   初始分组数 < workers 就直接标记 indivisible，不要"把目录切半"凑数
   —— 切半会让两个 agent 互相 import 对方没写的代码
h) 返回 {assignments, lockedFiles, indivisible, notes}

describePlan(plan) 给 --dry-run 用。
```

**验收**：用仓库自身当测试（几十个 .ts），`planSplit({repo:'.',workers:4,task:'cli args',locked:[],roots:['src']})` 分出 4 组且字节数大致均衡

**坑**：GPT 一定会想写 import 分析。**明确禁止**。同时它会按文件数均衡，必须强调字节。 · **4h**

---

## T06 · worker brief 与三家 preset

**Prompt**

```
继续 shift，T06。写 src/core/agent.ts。

buildPrompt({task,workerId,allowed,locked,limitMinutes,notesFile}) 生成五部分：
1. 身份与并行事实（"别的 agent 在别的 checkout 并行工作，互相看不见"）
2. 任务原文
3. 允许修改的文件清单（逐个列出，不是 glob）
   加一句："改列表之外的文件，你的整个 branch 会被丢弃"
4. 谁都不能改的文件清单
5. 工作协议五条：
   ① 小步 commit，祈使句主语
   ② 维护 <notesFile>：记下改了什么、试过什么放弃、为什么
     —— 这个文件在上下文压缩后仍存在，你的推理不会
   ③ 你约有 N 分钟。不收敛就停下在 notes 里写诚实现状，不要空转
   ④ 禁止 destructive git（reset --hard / clean -fd / force push），
     不碰 .git，不装全局包
   ⑤ 完成时跑测试、commit、打印总结

resolveInvocation(spec,prompt,cwd) 把 config 转成 {bin,args,via,display}。

【三家 harness 的真实参数 —— 用这些，不要用你记忆里的】
claude: claude -p <prompt> --permission-mode bypassPermissions --output-format json
        （json 的 result 里含 total_cost_usd，这是成本唯一来源）
codex:  codex --ask-for-approval never --sandbox workspace-write <prompt>
        （--full-auto 这个参数已经不存在了）
aider:  aider --yes-always --message <prompt>
        （--yes 在源码里不存在，只有 --yes-always；也不要加 --no-auto-commits，
          没有 commit 就没有合并单元和遥测）
gemini: gemini -p <prompt> --approval-mode yolo

【关键】claude 的形态是 `claude -p <prompt>`，如果直接把 extraArgs 插进 args，
flag 会被当成 -p 的参数。所以：extraArgs 非空且 kind !== "custom" 时，
强制走 custom 路径（bin + extraArgs + prompt 置尾）。
```

**验收**：打印一份示例 brief，五部分齐全，且没有 "import graph" 这类词 · **2h**

---

## T07 · 工位准备

**Prompt**

```
继续 shift，T07。写 src/core/prepare.ts。

新 worktree 是空的：没 node_modules、没 .env、端口会撞。

prepareWorktree(worktreeDir, mainRepo, workerIndex, cfg)：
1. 依赖：主仓有 node_modules 就在 worktree 里建链接
   （macOS/Linux 用 symlink type 'dir'，Windows 用 'junction'）
   失败不要静默，警告并继续
2. .env 类文件：复制主仓根目录的 .env/.env.local/.env.development
   复制前检查是否在 .gitignore，不在就警告
3. 端口偏移：写 .shift-env，内容 PORT_OFFSET=<workerIndex*100>
4. 所有动作记进数组返回，供 shift ls 显示

【不要声称这是独有优势】
Anthropic 的 .worktreeinclude 已经能把 gitignore 的文件带进 worktree。
我们只是做同样的事，不需要比较。
```

**验收**：造一个测试 worktree 跑一次，确认 node_modules 是链接、.env 被复制、.shift-env 有 PORT_OFFSET · **2h**

---

# Sprint 2：能跑通一次 shift

## T08 · 并发调度器

**Prompt**

```
继续 shift，T08。写 src/core/runner.ts。

1. 信号量控并发（不要一次起全部）
2. 每个 worker：spawn 子进程，stdout+stderr 合并后【流式写入】
   .shift/sessions/<id>/workers/<w>/log.txt
   【绝不累积在内存】—— agent 日志能到几百 MB
   记录 pid
3. 退出后：更新 status → 跑 git 采集（diffStat/commitTimestamps/revertCount）
   → 跑 guard 检查越界
4. 每 60 秒做逐小时遥测（commit 时间戳分桶到 HourBucket，写 worker.json）
5. 每 60 秒检查累计成本，超 budgetUsd 就 kill 全部并标 frozen

【Windows 进程树关键】
kill 必须 taskkill /PID <pid> /T /F（/T 杀整棵树）。
Node 在 Windows 没有 POSIX 信号，child.kill() 杀不掉孙进程（agent→shell→tool）。
macOS/Linux 用 process.kill(-pid,'SIGTERM')（负 pid = 进程组）。

【--detach 实现】
Windows 上不能用 detached:true（会造一个关不掉的独立控制台窗口）。
正确做法：父进程写完状态就退出，子进程用
spawn(process.execPath, [__filename, ...], {detached:true, stdio:'ignore'}) 重新拉起自己再 unref。
macOS/Linux 上 detached:true 没问题。
```

**验收**：用 `node -e "setTimeout(()=>{},3000)"` 当假 worker，确认日志流式增长、退出后状态 done、Windows 上杀父进程后无残留、跑 100MB 输出的假 agent 时 RSS 不涨 · **2 天**

---

## T09 · 状态持久化

**Prompt**

```
继续 shift，T09。写 src/core/state.ts。

布局：.shift/sessions/<YYYY-MM-DD-HHMM>/{session.json, workers/<w>/{worker.json,log.txt}}

三个类型，【字段名不可改】：
Session: id,createdAt,repo,task,baseBranch,baseCommit,status,startedAt?,endedAt?,
         budgetUsd,limitMinutes,agent,workers:string[]
Worker:  id,sessionId,branch,worktree,prompt,files,status,pid?,startedAt?,endedAt?,
         exitCode?,error?,commits,addedLines,removedLines,filesChanged,
         strayFiles,costUsd,hourBuckets
HourBucket: {hour,commits,reverts,edits,repeatedEdits}
         ← 五个字段一个都不能少、不能改名

WorkerStatus = queued|running|done|failed|stray|killed
SessionStatus = planning|running|finished|aborted

函数：saveSession/loadSession/listSessions/latestSession/saveWorker/loadWorker/
loadWorkers/newSessionId/emptyWorker

【设计原则】全部用 JSON 不用 SQLite：用户要能用 cat 检查昨晚发生了什么。
这是产品承诺，不是技术偷懒。
```

**验收**：造一个 session 和 worker，写盘读回，字段完全一致 · **1 天**

---

## T10 · 越界检测

**Prompt**

```
继续 shift，T10。写 src/core/guard.ts。

guard({assigned,locked,changed,allowNewFilesInAssignedDirs?}) 按顺序：
1. changed 命中 locked → 立刻 fatal，返回 lockedTouched
2. changed 在 assigned 里 → ok
3. 【关键】changed 不在 assigned：
   只有当它是【新增文件】（git status 是 A，不是 M），
   且落在已分配文件的某个目录下、深度不超过该目录时，才豁免
   否则算 violation
   ⚠️ 参考实现只看"目录相同"就豁免，结果 agent 改同目录下任意已有文件都能过
      —— 守卫形同虚设。必须区分 A 和 M。
4. 有 violation 或 lockedTouched → ok:false，给 reason

另外 churn({perCommitFiles}) 量化"反复改同一文件"：
churned = 改动 >=3 次的文件；churnRatio = 触碰已有文件的 commit 占比

三个用例自测：a) 全在 assigned → ok  b) 撞 locked → lockedTouched
c) 在 assigned 目录下【修改】未分配的老文件 → 必须 violation
```

**验收**：三个用例全过，**特别是 c 必须判 violation** · **4h**

---

## T11 · TUI 看板

**Prompt**

```
继续 shift，T11。写 src/util/ansi.ts 和 src/tui/board.ts。

ansi.ts：
- 颜色包装（非 TTY 自动降级为空函数）
- width(s)：显示宽度，必须正确处理 CJK 双宽和 ANSI 转义
- padEnd/padStart/truncate 按显示宽度
- table(columns,rows,opts)：┌─┬─┐ 边框，自适应终端宽度，超宽优先压缩低 priority 列
- bar(ratio,cells)：█░ 八分块
- sparkline(values)：▁▂▃▄▅▆▇█

board.ts：
1. shift run 前台模式每 500ms 重绘：每 worker 一行（状态/耗时/commits/成本/最后一行日志），
   底部总成本+预算进度条+剩余时间
2. shift ls 一次性表格：worker|状态|耗时|commits|成本|冲突|交付
   done=绿 stray=黄 failed=红 queued=灰

【必须做对】
- 中文对齐用 width() 不是 .length
- 重绘用 \x1b[H + \x1b[0J，不要全屏 clear（会闪）
- 非 TTY 自动降级成一次性输出，不要输出转义序列
```

**验收**：`node dist/cli.js ls | cat` 无转义序列 · 含中文 worker 名时表格不崩 · **1 天**

---

## T12 · hire

**Prompt**

```
继续 shift，T12。实现 `shift hire <n> --task "..." [--dry-run] [--only path] [--allow-dirty]`

1. 读 config，校验工作树干净（--allow-dirty 跳过）
2. baseCommit = git rev-parse HEAD
3. planSplit 拿方案
4. --dry-run 打印 describePlan 就退出
5. 否则：建 session → 每个 worker：branch=shift/<sessionId>/worker-N →
   addWorktree → prepareWorktree → buildPrompt 写进 worker.json →
   写 WORKLOG.md 空模板 → saveWorker
6. 打印结果表格

【用户体验关键】
如果 indivisible 或分组数 < n，要说人话：
"只有 3 个可以互相独立的工作单元，你要了 4 个。
 建议改成 --n 3，或用 --only 指定范围。
 强行切 4 份会让两个 agent 互相 import 对方没写的代码。"
—— 能诚实拒绝的工具才配做并行。
```

**验收**：`hire 3 --task "add logging" --dry-run` 打印分配 · 真 hire 后有 3 个 worktree · `hire 99` 诚实拒绝 · **1 天**

---

## T13 · run

**Prompt**

```
继续 shift，T13。实现 `shift run`。

1. 读最新 session，queued 的 worker 交给 runner
2. 前台显示 board，直到全部结束或 Ctrl-C
3. --until HH:MM 到点全部 kill
4. Ctrl-C：kill 所有子进程，状态存 aborted，【保留 worktree】（用户可能想手动看）
5. 结束打印汇总：成功/失败/总成本/总时长

跑一次真实小任务验证：
shift hire 1 --task "add a comment to src/cli.ts" && shift run
```

**验收**：agent 真的改了文件并 commit · `git log --oneline shift/*/worker-1` 有 commit · **1 天**

---

# Sprint 3：能交付

## T14 · merge

**Prompt**

```
继续 shift，T14。实现 `shift merge worker-1 worker-2`。

每个 worker：
1. status 是 stray 默认拒绝（--force 可强制）
2. guard 二次确认
3. checkout baseBranch
4. git merge --no-ff --no-edit <branch>

【rerere 陷阱 —— 必须处理】
开了 rerere.enabled + autoUpdate 后，第二次相同冲突时 git merge 仍 exit 1，
但 git diff --diff-filter=U 已为空，工作区已是最终内容，只差一个 git commit。
所以退出码非 0 时：先查 git diff --diff-filter=U
  为空 → 自动 git commit 收尾，视为成功
  非空 → 列冲突文件，git merge --abort，报错

5. 成功后若有 testCommand 就跑，失败则 git reset --hard HEAD~1
6. 提示可以清理 worktree
```

**验收**：无冲突成功 · 冲突时列文件并 abort · **rerere 场景自动收尾成功** · **1 天**

---

## T15 · report（病毒物）

**Prompt**

```
继续 shift，T15。实现 `shift report`。这是产品的传播物。

布局严格照抄（60 字符宽，┌─┬─┐ 细线）：

┌──────────────────────────────────────────────────────────┐
│  SHIFT REPORT · 2026-11-03 · night shift · 7h 42m        │
│  4 workers · $6.17 · $1.54 each                          │
├──────────────────────────────────────────────────────────┤
│  worker-1  ★★★★☆  +18% cover  $1.84   clean    mergeable │
│  worker-2  ★★★☆☆  +11% cover  $2.10   clean    mergeable │
│  worker-3  ★☆☆☆☆  —           $0.92   3 stray  FIRED     │
│  worker-4  ★★★★☆  +9% cover   $1.31   clean    mergeable │
├──────────────────────────────────────────────────────────┤
│  team: 42% → 63.8%   top: worker-1                        │
│  advice: worker-3's task needs a human to re-split it     │
│  cliff: this shift ran 7h42m, 2.2x the 3.5h ceiling       │
└──────────────────────────────────────────────────────────┘

【星级算法】（核心判断，不是装饰）
一颗星 = 值得你花 review 时间
有 commit 且无越界 → 基础 3 星
commits >= 5 → +1
成本低于均值 → +1
越界 → 直接 1 星（不管产出多少）
无 commit → 1 星

【用 "FIRED" 不用 "KILLED"】
被"辞退"比被"终止"传播力高一个数量级。这是产品语气，不要改成技术词。

另支持 --json 输出机器可读版，供实验分析。
```

**验收**：表格对齐 · 星级合理 · FIRED 出现 · `report --json | jq .` 合法 · **1 天**

---

## T16 · 预算熔断

**Prompt**

```
继续 shift，T16。预算与时间双熔断。

成本来源：
- claude：从 --output-format json 的 result.total_cost_usd 读
  （官方明确这是"客户端估算"，不是账单）
- codex/aider/gemini：拿不到 USD，costUsd 记 0 且标 costSource:"unavailable"。
  UI 必须显示 "cost unavailable" 而不是 $0.00 —— 后者会让人以为免费

每 60 秒检查，超 budgetUsd 就 kill 全部，session.status='aborted'，
打印 "budget ceiling hit: $12.34 / $12.00. All workers stopped."

时间熔断：--until HH:MM 或 limitMinutes，同样处理

【诚实】README 的 FAQ 要写清：claude 成本是估算，且 Anthropic 的
--max-budget-usd 官方自陈 "Spend can pass the cap"，
所以我们的熔断是"我们自己停"，不是"provider 替我们停"。
```

**验收**：budgetUsd 设 0.01 跑一次，很快打印 budget ceiling hit 并停止，`ls` 状态是 killed · **4h**

---

## T17 · 逐小时遥测

**Prompt**

```
继续 shift，T17。逐小时遥测采集 —— 这是 Autonomy Cliff 的唯一数据源。

runner 里每 60 秒对每个 running worker：
1. commitTimestamps(worktree, baseCommit) → epoch 秒
2. 从 worker.startedAt 起，每 3600 秒一个桶
3. 每桶统计 commits / edits / repeatedEdits（同文件该小时内多次改动）
4. 累进写入 worker.hourBuckets（不覆盖已有桶）
5. worker 结束时最后采集一次，用 revertCount 填 reverts

另提供 `shift export --raw` 导出完整 hourBuckets。

【不要做平滑或插值】
分桶不能丢数据（每个 commit 时间戳必须落进某个桶），
桶边界要确定（从 startedAt 起每 3600 秒）。
```

**验收**：造 10 个跨度 8 小时的假时间戳，全部落进 8 个桶 · `export --raw | jq '.hourBuckets|length'` · **4h**

---

## T18 · doctor / clean

**Prompt**

```
继续 shift，T18。`shift doctor` 和 `shift clean`。

doctor 十项（每项 ✓/!/✗ + 一句建议）：
1 是 git 仓库 2 工作树干净 3 装了哪个 harness 及版本
4 worktree 根目录可写 + 【实际 mkdir 测试】 5 Windows 上 LongPathsEnabled
  （HKLM\SYSTEM\CurrentControlSet\Control\FileSystem\LongPathsEnabled）
6 磁盘剩余 7 .shift/ 在 .gitignore 8 残留 worktree（list 里有但目录不存在）
9 残留进程（按 worker.json 的 pid） 10 配置是否合理（budgetUsd 0<x<1000）

clean：--worktrees / --sessions（保留最近 3）/ --logs / --all
每个都要二次确认（打印将删什么，要求输入 yes）。
```

**验收**：`doctor` 十项都有输出，Windows 上能看到 LongPathsEnabled 值 · **4h**

---

## T19 · 端到端冒烟

**Prompt**

```
继续 shift，T19。写 scripts/smoke.mjs 做端到端冒烟。

1. 临时目录造假 git 仓库（src/a.ts, src/b.ts, package.json），切 main，commit
2. config 的 agent 指向 scripts/fake-agent.mjs（见附录 B）
3. 跑完整流程 init→hire 2→run→ls→merge→report
4. 断言每步退出码和关键输出
5. 清理临时目录

任何一步失败打印完整日志并 exit 1。
一条命令跑完，< 30 秒。
```

**验收**：`npm run smoke` 全绿 · **4h**

---

# Sprint 4：能发布

## T20 · 三家 harness preset 修正（关键）

**Prompt**

```
继续 shift，T20。修正 src/core/agent.ts 的三家 preset。
以下是实测的当前参数，不要用你记忆里的：

claude: bin claude, args ["-p",prompt,"--permission-mode","bypassPermissions","--output-format","json"]
  说明：--output-format json 的 result 含 total_cost_usd，是成本唯一来源
  其他可用 --max-turns / --permission-prompts none
  ⚠️ --max-budget-usd 官方自陈 "Spend can pass the cap"，不能当硬熔断

codex: bin codex, args ["--ask-for-approval","never","--sandbox","workspace-write",prompt]
  ⚠️ --full-auto 已不存在
  --json 输出 JSONL（thread.started/turn.started/turn.completed/item.*/error）
  turn.completed.usage 有 token 但没 USD

aider: bin aider, args ["--yes-always","--message",prompt]
  ⚠️ --yes 在源码里不存在，只有 --yes-always
  ⚠️ 不要加 --no-auto-commits

gemini: bin gemini, args ["-p",prompt,"--approval-mode","yolo"]

同时在 doctor 里加：对每个 preset 跑 `<bin> --version` 打印版本，
版本变了用户能第一时间发现。
```

**验收**：`doctor` 打印各家真实版本 · 手动跑一次每家的 invocation 不报 unknown flag · **4h**

---

## T21 · 单元测试

**Prompt**

```
继续 shift，T21。用 node:test（不装 jest/vitest）。

必测三个纯函数，100% 分支覆盖：
1. split.planSplit：文件数<worker 数 / indivisible 判定 / only 过滤 / 按字节均衡
2. guard.guard：全在范围内 / 撞 locked / 同目录【新增】豁免 / 同目录【修改】不豁免
3. guard.churn：三次改动判定 / churnRatio

另测 ansi.width（CJK 双宽、ANSI 不计数、emoji）和 ansi.table（超宽压缩）。

测试放 src/**/*.test.ts，package.json 加 "test":"node --test dist/**/*.test.js"
```

**验收**：`npm run build && npm test` 全绿 · 三个函数 100% 覆盖 · **1 天**

---

## T22 · 集成测试

**Prompt**

```
继续 shift，T22。把冒烟升级成正式集成测试，5 个场景：
1 正常：改分配的文件+commit → done
2 越界：改 assigned 外 → stray
3 撞 locked：改 package.json → fatal
4 挂掉：exit 1 → failed
5 空转：不 commit 也不报错 → done 但 1 星

每个断言：最终 status / report 星级 / merge 是否被拒。
```

**验收**：`npm run smoke` 5 场景全过 · **1 天**

---

## T23 · Windows 专项

**Prompt**

```
继续 shift，T23。Windows 加固。

已知实测：
1 路径：131 字符 ok，216 字符 fatal '$GIT_DIR' too big，271 字符 exit 128
  （worktree 的 .git 是绝对路径文本文件）
  → init 做真 mkdir 测试，失败给换短路径建议
2 进程树：必须 taskkill /PID x /T /F
3 detached:true 造不可关闭的控制台窗口 → --detach 只能重新 spawn 自己
4 core.autocrlf=true 会让 diff 出现幽灵改动 → worktree 里设 false

要做：
- `--isolation=copy` 降级模式：不用 worktree，直接复制工作区（给超长路径项目）
- doctor 检查 LongPathsEnabled
- 所有路径拼接用 path.join
- CI 加 Windows job（默认 / LongPathsEnabled=1 / 短路径根 三组）
```

**验收**：Windows 上 `npm run smoke` 全绿 · 超长路径仓库的 init 给出可执行建议 · **1 天**

---

## T24 · 打包发布

**Prompt**

```
继续 shift，T24。准备发布。

package.json 最终确认：
name "@shift-run/cli"，bin {"shift":"./dist/cli.js"}，
files ["dist","README.md","LICENSE"]，dependencies {}，
repository/homepage/bugs 指向 github.com/shift-run/shift

跑 npm pack --dry-run 检查：只能有 dist/README/LICENSE/package.json，
不能有 .shift/src/docs/experiments

开 2FA 后 npm publish --access public
发布后在干净目录验证 npm i -g @shift-run/cli && shift --version
```

**验收**：`pack --dry-run` 内容干净 · 发布成功 · 干净机器装得上 · **2h**

---

## T25 · README 行为对齐

**Prompt**

```
继续 shift，T25。逐条验证 README 里的命令。

把 README 每个代码块按顺序实际执行一遍：安装、Quickstart 五行、每个命令示例。

【重点】
- 安装必须是 `npm i -g @shift-run/cli && shift init`（不能是 npx shift）
- 所有 shift xxx 用法与 dist/cli.js 实际行为一致
- 输出示例与真实输出一致（表格宽度、颜色、字段名）

对不上就改 README（优先）或改代码。
结果写进 docs/README-VERIFIED.md，标日期。
```

**验收**：干净目录从零跑通全部命令 · VERIFIED 里每条打勾 · **4h**

---

## T26 · 首次真实夜间运行

**Prompt**

```
继续 shift，T26。第一次真实运行，不是测试。

准备：选真实 repo（不要造 demo repo）、commit 并推远端、
budgetUsd=5（第一次保守）、limitMinutes=120（第一次不跑整夜）

执行：shift hire 2 --task "<真实可拆分的任务>" → --dry-run 先看分配 → shift run --budget 5

早上：ls → report → 只合并看着对的 → 把 log/report/hourBuckets
保存到 experiments/runs/<date>/

记录：实际花了多少 / 几个成功 / 有没有意外失败模式 / 报告星级判断对不对

这是 Autonomy Cliff 的第 0 号样本。
```

**验收**：`experiments/runs/` 有一份真实记录 · **1 晚 + 2h 复盘**

---

# 附录 A · 给 GPT 的 SYSTEM PROMPT

```
你是 CLI 工具的实现助手。项目叫 shift。

## 项目是什么
给 coding agent 排班的本地 CLI。每个 worker 一个 git worktree，带文件白名单，
越界即丢弃分支，带美元硬熔断，跑完出一份员工绩效报告。

## 硬约束（违反任何一条就是错的）
1. 零运行时依赖。dependencies 必须是 {}。全部用 Node 标准库 + 手写 ANSI。
   禁止 commander/chalk/execa/boxen/ora/fs-extra/yaml。
2. 不调用任何模型 API。只 spawn 用户已有的 agent CLI。
3. 不做 Web UI。只有 CLI 和终端看板。
4. HourBucket 五个字段（hour/commits/reverts/edits/repeatedEdits）不能改不能改名
   —— 这是实验数据格式。
5. guard 的结论是"越界即丢弃"，不能改成"警告"。
6. 不要声称 worktree 是沙箱。所有 worktree 共享 .git，agent 可以写 .git/hooks。
   我们只保证两件事：代码层面不互相覆盖，越界改动被丢弃。
7. 不要说"分析了 import 图"或"AST 解析"。切分只做目录分组 + 关键词加权。

## 代码风格
TypeScript strict + noUncheckedIndexedAccess。错误分两类：ShiftError（用户能修，带 hint）
和其他（我们的 bug，让它抛）。注释只写"为什么"。路径一律 path.join。

## 目录结构
src/cli.ts / src/commands/*.ts / src/core/{config,state,worktree,split,guard,agent,runner,prepare,report}.ts
/ src/tui/board.ts / src/util/{ansi,args,log}.ts

## 已知平台事实（不要重新推测）
- Windows worktree 路径约 215+ 字符会 fatal '$GIT_DIR' too big，core.longpaths 救不了
- Windows 杀进程树必须 taskkill /PID x /T /F
- Windows 上 detached:true 造不可关闭的控制台窗口
- git worktree add --force 会让两个活 worktree 共用同一 branch，且 exit 0 无警告
- git worktree add -b 撞已有分支 exit 255
- 开 rerere 后第二次相同冲突 git merge 仍 exit 1 但工作区已合并好

## 每轮格式
1. 先说改哪几个文件 2. 给完整文件内容（不要只给 diff） 3. 最后给验收命令
```

---

# 附录 B · 假 agent 脚本

`scripts/fake-agent.mjs`：

```js
#!/usr/bin/env node
// 假 agent，用于集成测试，不烧钱。行为由 FAKE_MODE 控制：
// normal | stray | locked | fail | idle
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';

const prompt = process.argv.at(-1) ?? '';
const mode = process.env.FAKE_MODE ?? 'normal';
const allowed = [...prompt.matchAll(/^ {2}- (.+)$/gm)].map((m) => m[1].trim());
const target = allowed[0] ?? 'src/a.ts';

const cmt = (m) => execSync(`git add -A && git commit -q -m ${JSON.stringify(m)}`, { stdio: 'ignore' });
const touch = (f, t) => writeFileSync(f, (existsSync(f) ? readFileSync(f, 'utf8') : '') + t);

try {
  if (mode === 'fail') { console.error('fake agent: simulated failure'); process.exit(1); }
  if (mode === 'idle') { console.log('fake agent: doing nothing'); process.exit(0); }
  if (mode === 'stray') { touch('src/NOT_ASSIGNED.ts', '// out of scope\n'); cmt('feat: stray'); process.exit(0); }
  if (mode === 'locked') {
    const p = JSON.parse(readFileSync('package.json', 'utf8')); p.fake = true;
    writeFileSync('package.json', JSON.stringify(p, null, 2) + '\n'); cmt('chore: pkg'); process.exit(0);
  }
  for (let i = 0; i < 3; i++) { touch(target, `// change ${i}\n`); cmt(`feat: change ${i}`); console.log(`committed ${i}`); }
  writeFileSync('WORKLOG.md', '# worklog\n\n- did 3 commits\n');
  process.exit(0);
} catch (e) { console.error('fake agent error:', e.message); process.exit(1); }
```

---

# 附录 C · Sprint 自检

**Sprint 1**
```
[ ] npm run build 无错
[ ] npm ls --omit=dev 只有一个包
[ ] shift init 幂等，路径检查是真 mkdir
[ ] hire 4 但只有 3 单元时给人话建议
[ ] worktreeRoot 默认是 null（仓库同级，不是仓库内）
```

**Sprint 2**
```
[ ] shift run 真能跑起来
[ ] 日志流式增长，内存不涨
[ ] Windows 杀父进程无残留
[ ] ls 表格中文对齐
[ ] 非 TTY 无转义序列
[ ] worker.json 里 hourBuckets 有数据
```

**Sprint 3**
```
[ ] merge 无冲突成功
[ ] 冲突时列文件并 abort
[ ] rerere 场景自动收尾成功
[ ] report 表格宽度 60
[ ] report 出现 FIRED 不是 KILLED
[ ] budget 设 0.01 时真的停
```

**Sprint 4**
```
[ ] npm pack --dry-run 干净
[ ] 干净机器 npm i -g @shift-run/cli && shift --version 成功
[ ] README 每条命令实测通过
[ ] Windows 冒烟全绿
[ ] 三个纯函数 100% 覆盖
[ ] 有一次真实夜间运行记录
```
