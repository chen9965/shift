# reference-impl —— 参考实现说明（**代码由 GPT 重写，这里只保留设计决策**）

这些 TypeScript 文件是编排者在等 GPT 订阅期间留下的。**它们不是交付代码，是设计决策的载体，而且其中有 7 处已被实测证明是错的。**

交给 GPT 时，正确用法是：

```
1. 先读 docs/02-TECH-SPEC.md   ← 权威规格
2. 再读本文件的「已知缺陷」节   ← 不要照抄参考实现
3. 参考实现只用来理解"意图"，不要用来理解"做法"
```

---

## 文件与它承载的决策

| 文件 | 承载的决策 | 是否可信 |
|---|---|---|
| `util/ansi.ts` | 零依赖做 TUI 是可行的：CJK 宽度、八分块进度条、sparkline 都能手写 | ✅ 可用 |
| `util/log.ts` | 错误分两类：可修复的（`ShiftError` + hint）与不可修复的 | ✅ 可用 |
| `core/shell.ts` | 不用 execa 也够用；`shell:false` 是硬要求（用户目录名可能带空格） | ⚠️ 见缺陷 ⑥ |
| `core/config.ts` | 配置模型与默认值（`autonomyCeilingHours: 3.5` 定在这里） | ✅ 可用 |
| `core/state.ts` | 磁盘状态模型。**`HourBucket` 是 Autonomy Cliff 的数据源，字段不可改** | ✅ 可用 |
| `core/worktree.ts` | worktree 封装 + per-hour commit 采集 + revert 计数 | ❌ 见缺陷 ①②③ |
| `core/split.ts` | 切分算法：打分 → 目录聚合 → 贪心均衡 | ⚠️ 见缺陷 ④⑤ |
| `core/guard.ts` | 越界检测 + churn 计算（"undoing itself" 的量化） | ❌ 见缺陷 ② |
| `core/agent.ts` | 跨 harness 适配器 + worker brief 模板 | ❌ 见缺陷 ⑦ |

**不可更改语义的三处**（下游依赖）：

1. `HourBucket` 的字段（实验数据格式）
2. `guard()` 的判定结论（越界即丢弃）
3. `buildPrompt()` 里的工作协议（commit as you go / notes file / 停止条件）

---

## 已知缺陷（由 `02-TECH-SPEC` 的实测得出，**重写时必须修**）

### ① `worktree.ts`：`--force` 复用分支 → 静默数据损坏

`git worktree add --force <dir> <branch>` 在分支已被另一活 worktree 占用时**实测 exit 0 且无警告**，结果是两个 worker 写同一个 branch。

**正确做法**：先删残留分支，再 `add -b`。注意：

- `-b` 撞已有分支时 exit **255**（不是 128）
- `-B` 对被占用分支**无效**
- 目录被删但未 prune 时报 `missing but already registered`

### ② `guard.ts`：同目录任意未分配文件都豁免 → 守卫形同虚设

参考实现允许"落在已分配目录里的新文件"通过，但没区分 `status` 是 `A`（新增）还是 `M`（修改已有）。

**正确做法**：只豁免 `status === 'A'`，且限制深度（不超过已分配文件的最深公共目录）。

### ③ `worktree.ts`：`mergeBranch` 只看退出码 → rerere 场景误判

开启 `rerere.enabled + autoUpdate` 后，第二次相同冲突时 **`git merge` 仍 exit 1**，但 `git diff --diff-filter=U` 已为空、工作区已是最终内容，只差一个 `git commit`。

**正确做法**：退出码非 0 时先查 `git diff --diff-filter=U`；为空则自动 `git commit` 收尾，**不要 abort**。任何"看退出码就 abort"的逻辑会把已成功的合并丢掉。

### ④ `split.ts`：按文件数均衡 → 负载严重不均

一个 2000 行的文件和 3 行的文件等价。

**正确做法**：按字节权重（或 AST 节点数）均衡，文件数只作辅助。

### ⑤ `split.ts`：`indivisible` 在重分配后计算 + "切半补救" → 拆散同一目录的 import

为了凑够 worker 数量，会把一个内聚目录硬拆成两半，导致两个 agent 互相 import 对方没写的代码。

**正确做法**：`indivisible` 在**初始分组时**计算；宁可返回 `2 workers` 而不是硬凑 `4`。
**诚实拒绝是产品的一部分** —— 这是 README 里那句 "If your task can't be split, shift tells you so" 的技术根据。

### ⑥ `shell.ts`：Windows 上杀不掉孙进程

Node 在 Windows 无 POSIX 信号，`SIGTERM` 等同强杀；且 `detached: true` 在 Windows 会让子进程获得**独立控制台窗口且不可撤销**。

**正确做法**：

- Windows 分支用 `taskkill /PID <pid> /T /F`（`/T` 杀整棵树）
- `--detach` **不能用 `detached` 标志**，只能重新 spawn 自己

### ⑦ `agent.ts`：三个 preset 的参数全部过时或错误

| harness | 参考实现写的 | 实际现役 |
|---|---|---|
| **codex** | `exec --full-auto` | **`--full-auto` 已不存在**。现役：`--ask-for-approval <never\|on-request\|on-failure\|untrusted>` + `--sandbox <read-only\|workspace-write\|danger-full-access>`，或 `--dangerously-bypass-approvals-and-sandbox`。`--json` 输出 JSONL（`thread.started` / `turn.started` / `turn.completed` / `item.*` / `error`），`turn.completed.usage` 有 token 字段但**没有 USD** |
| **aider** | `--yes --no-auto-commits` | **`--yes` 在源码里不存在**，只有 `--yes-always`（官方 scripting 文档仍写 `--yes`，是文档错）。且 `--no-auto-commits` **必须去掉** —— 没有 commit 就没有合并单元和逐小时遥测 |
| **claude** | 缺 `--output-format json` | 必须加上。`-p --output-format json` 的 result 含 `total_cost_usd`（官方明确是**客户端估算、非账单**）。另有 `--max-budget-usd`（官方自陈 "Spend can pass the cap"）、`--max-turns`、`--permission-prompts none` |

**顺带**：claude 的 `--permission-mode` 取值是 `default|acceptEdits|plan|auto|dontAsk|bypassPermissions|manual`；`--dangerously-skip-permissions` 等价于 `bypassPermissions`。

---

## 平台天花板（必须进 README 的 FAQ）

**Windows worktree 路径约 215 字符即死，`core.longpaths=true` 救不了。**

实测：212 字符 ok / 216 字符报 `fatal: '$GIT_DIR' too big`（默认 `core.longpaths=false` 时更早死于 `Filename too long`）。
原因是 worktree 的 `.git` 是一个内容为绝对路径的**文本文件**，不是目录。

跨盘**可以**（实测 C: 仓库 → E: worktree，exit 0，`.git` 里是绝对 gitdir）。

**产品含义**：

1. 默认把 `.shift-worktrees/` 放在**仓库同级**而不是仓库内
2. `shift init` 时检查路径长度，超限直接给可执行建议（换短路径 / 符号链接 / 换盘）
3. 这条要写进 FAQ 组 3 的 "Windows 能用吗"

---

## 已知缺口（这些完全没写，全在 `docs/06-GPT-TASKS.md` 里）

- CLI 命令层（`cli.ts`、`commands/*`）
- 并发调度器（`runner.ts`）
- TUI 看板（`board.ts`）
- 报告渲染（`report.ts`）
- 合并流程（`merge.ts`）
- 单元测试 / 集成测试
- 打包与发布
