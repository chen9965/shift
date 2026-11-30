# 实测笔记（FIELD NOTES）

> 这份文件记录**已被实际验证过**的事实。每一条都标了验证方式。
> 用途：GPT 写代码时、发布时、被质疑时，直接查这里，不要重新猜。
>
> 标记约定：`[实测]` 本会话真的跑过/抓过 · `[文档]` 官方文档明确写着 · `[统计]` 从公开数据算出 · `[待核实]` 只知道大概

---

## 一、git worktree 的硬限制

### 1.1 Windows 路径天花板（两次独立实测，结论一致：**不是安全区，必须预检**）

| 环境 | 路径长度 | 结果 |
|---|---|---|
| 环境 A | 131 字符 | exit 0 |
| 环境 A | 212 字符 | exit 0 |
| 环境 A | 216 字符 | `fatal: '$GIT_DIR' too big` |
| 环境 B（git 2.45.2.windows.1，`core.longpaths` 未设、`core.autocrlf=true`、`core.symlinks=false`） | 131 字符 | exit 0 |
| 环境 B | **271 字符** | **exit=128 失败** |
| 环境 B | 4 个 worktree 并发创建 | 全部 exit 0 |

**结论：阈值随环境变化（`core.longpaths` 是否开启、git 版本、盘符），不能用固定数字判断。必须做运行时预检。**

原因：worktree 的 `.git` 是一个**内容为绝对路径的文本文件**，不是目录。所以 `core.longpaths=true` 常常救不了。

**shift 自己的路径还要多套一层**：`<repo>/.shift/worktrees/<worker>/` —— 这会把长路径项目直接推到天花板以上。

**产品后果**：

1. `.shift/worktrees/` 默认放**仓库同级**的短路径，而非仓库内
2. `shift init` / `shift doctor` 做**实际创建测试**（造一个目录再删掉），不是测字符串长度
3. Windows 上硬检查 `HKLM\SYSTEM\CurrentControlSet\Control\FileSystem\LongPathsEnabled`
4. 提供 `--isolation=copy` 降级模式（直接复制工作区，不用 worktree）
5. 超限时给出可执行建议：`C:\s\` 这种短根目录、符号链接、换盘
6. 跨盘**可以**（实测 C: 仓库 → E: worktree，exit 0，`.git` 里是绝对 gitdir）

### 1.2 `--force` 会让两个 worktree 共用同一 branch `[实测]`

`git worktree add --force <dir> <branch>` 在分支已被另一活 worktree 占用时 **exit 0 且无警告**。
结果是两个 worker 写同一个 branch —— **静默数据损坏**。

其他边界：

- `-b` 撞已有分支 → exit **255**（不是 128）
- `-B` 对被占用分支**无效**
- 目录被删但未 prune → `missing but already registered`

### 1.3 rerere 的退出码陷阱 `[实测]`

开启 `rerere.enabled + autoUpdate` 后，第二次遇到相同冲突：

- `git merge` **仍 exit 1**
- 但 `git diff --diff-filter=U` 已为空
- 工作区已是最终内容
- 只差一个 `git commit`

**所以任何"看退出码就 abort"的合并逻辑会把已成功的合并丢掉。**

---

## 二、进程管理

### 2.1 Windows 杀进程树 `[文档]`

- Node 在 Windows **无 POSIX 信号**，`SIGTERM` 等同强杀
- `detached: true` 在 Windows 会让子进程获得**独立控制台窗口且不可撤销**
- 正确做法：`taskkill /PID <pid> /T /F`（`/T` 杀整棵树）
- 所以 `--detach` **不能用 `detached` 标志**，只能重新 spawn 自己

---

## 三、三家 harness CLI 的真实参数

### 3.1 Claude Code `[文档]`

```bash
claude -p "<prompt>" --permission-mode bypassPermissions --output-format json
```

| 参数 | 说明 |
|---|---|
| `--output-format json` | result 里含 **`total_cost_usd`**。官方明确是**客户端估算、非账单** |
| `--permission-mode` | `default` \| `acceptEdits` \| `plan` \| `auto` \| `dontAsk` \| `bypassPermissions` \| `manual` |
| `--dangerously-skip-permissions` | 等价于 `bypassPermissions` |
| `--max-budget-usd` | 官方自陈 "Spend can pass the cap" —— **不能当硬熔断** |
| `--max-turns` | 有用 |
| `--permission-prompts none` | 有用 |

### 3.2 OpenAI Codex `[实测]`

**`codex exec --full-auto` 已经不存在了。**（查 `codex-rs/exec/src/cli.rs` 确认）

现役：

```bash
codex --ask-for-approval never --sandbox workspace-write "<prompt>"
# 或者
codex --dangerously-bypass-approvals-and-sandbox "<prompt>"
```

`--json` 输出 JSONL 事件：`thread.started` / `turn.started` / `turn.completed` / `item.*` / `error`。
`turn.completed.usage` 有 token 字段，但**没有 USD** —— 成本必须自己按单价算。

### 3.3 aider `[实测]`

**`--yes` 这个参数在源码里不存在。** `aider/args.py` 里只有 `--yes-always`（`grep -i yes` 仅一处命中）。
官方 scripting 文档仍写 `--yes` —— **是官方文档错**。

```bash
aider --yes-always --message "<prompt>"
```

**另外：不要加 `--no-auto-commits`。** 没有 commit 就没有合并单元、没有逐小时遥测、没有 Autonomy Cliff 的数据。

---

## 四、X / Twitter 平台规则

### 4.1 计价已改为 pay-per-usage `[实测]`

2026-02-06 上线，Legacy Free 档已终止。

| 动作 | 单价 |
|---|---|
| `Post: Create` | **$0.015** |
| `Post: Create (with URL)` | **$0.200**（13.3×） |
| `(summoned)` | $0.010 |

限流：10,000 / 24h（per app）、100 / 15min（per user）。

**产品后果**：**X 帖子里绝不放链接。** 链接只放最后一条或 bio。这一条决定月成本是 $1.6 还是 $12。

### 4.2 程序化回复受限 `[实测 / 待实测豁免范围]`

2026-02-23 起：*"Programmatic replies via POST /2/tweets are now only permitted when the original Post's author has summoned the replier"*，自助档生效。

**自建 thread 是否豁免未知** —— 必须用测试号 15 分钟实测（发 A，再用 `in_reply_to_tweet_id=A` 发 B）。

这是全案最高风险项。降级路线：Typefully 排期 / 单条长帖。

### 4.3 排序算法与可见度 `[统计/文档]`

- Grok heavy ranker
- **可见度每 6 小时减半**
- 富媒体加权，Premium 加权
- For You 为默认流

**产品后果**：发布窗口只有 6 小时。

---

## 五、Hacker News 规则

### 5.1 官方明令 `[文档]`

- **禁止生成文本**（"don't put generated text in HN posts"）
- **禁止自动化发帖**
- 禁止 delete + repost
- 禁止求票

**产品后果**：HN 渠道在自动化流水线里**只出「5 条标题候选 + 可用数字清单」**，正文与首评必须人手写。

### 5.2 标题词法统计 `[统计 · 1000 条高分 Show HN]`

| 特征 | 相对得分 |
|---|---|
| 含**时间跨度**（"4 years" / "30 nights"） | **1.35×** ← 最强信号 |
| 含金额 | 1.26× |
| 含对比词（replaced / without / but） | 1.18× |
| 第一人称 "I" | 1.13× |
| 含 `open-source` | **0.96×** ← 负收益 |
| 含破折号 `–` | **0.92×** ← 负收益 |

**产品后果**：标题用叙事型，**不要用 `Show HN: X – 一句话` 这个格式**。

定稿标题（75 字符）：
```
Show HN: I ran 8 coding agents for 30 nights to find when they stop working
```

### 5.3 HN 首评的真实杀伤点是"装不起来" `[实测]`

抓到的真实评论：

- **NanoClaw（533 分）第三条评论**：*"Quick Start `git clone` 的 repo 不存在。Is this a hallucination?"*
- **Clawdbot（405 分）首评**：直接贴 npm deprecation 报错，不带任何评论

**产品后果**：首评第三段必须给出可跑命令和**它会打印什么**。`zero runtime deps` 从"卖点"降格为"对 npm 报错刷屏的防守"。

### 5.4 分发不经过 HN `[实测]`

**bolt.new 的 Show HN 只有 61 分 / 16 评论。** 它后来是 $105.5M 的 B 轮。

**产品后果**：HN 是放大器，不是发射器。不要把它当唯一渠道。

---

## 六、Reddit 三家规则 `[实测 · 经 Wayback + 规则聚合站取得]`

| Sub | 硬规则 |
|---|---|
| **r/ClaudeAI** | 必须用 Claude 构建 · free to try · minimal promotional language · **OP post karma > 100**（硬门槛） |
| **r/ChatGPTCoding** | 必须进周更 self-promo 帖。官方判据原文：***"Delete the link: if nothing is left, it's an ad"*** |
| **r/LocalLLaMA** | **1/10 规则**（每 10 条内容最多 1 条自推广）· 必须披露 affiliation · 明确禁止 "saying you just found a great tool when it is your own product" |

**产品后果**：

- r/ChatGPTCoding 的帖子必须写成"删掉链接后仍是完整内容"的实测评测
- r/LocalLLaMA 的第一句必须是 disclosure
- r/ClaudeAI 需要先把账号 karma 养到 100 以上

---

## 七、中文社区

### 7.1 掘金爆款结构 `[实测 · 带真实阅读量]`

`Cursor 转 Codex 大半个月，聊聊我的真实感受` = **156,567 阅读**

句式 = 跨工具迁移 + 时间跨度 + 真实感受。

---

## 八、GitHub 与 CI

### 8.1 Actions 计费 `[文档]`

- **公共仓库的 standard runner 完全免费**（shift 是 MIT 公共仓库 → Actions $0）
- 但**公共仓库 60 天无活动会自动禁用 schedule** → 必须配 watchdog

### 8.2 schedule 的坑 `[文档]`

- 最短间隔 5 分钟
- 默认 UTC
- **整点会延迟甚至丢 job** → cron 设成 `01:17` 这种非整点

### 8.3 安全架构决策

**CI 里不放任何发布凭据。** 只有 `OPENROUTER_API_KEY`（给文案生成）+ `GITHUB_TOKEN`（开 PR）。
pipeline **只开 PR，从不发请求** —— 于是"密钥泄露导致乱发帖"这个失败模式在架构上不存在。

---

## 九、工具版本 pin（本轮 latest，2026-11）

| 工具 | 版本 |
|---|---|
| `vhs` | 0.12.1 |
| `agg` | 1.9.0 |
| `asciinema` | 3.2.1 |
| `playwright` | 1.65.1 |
| `matplotlib` | 3.11.2 |
| `Pillow` | 13.0.0 |
| `duckdb` | 2.0.1 |
| `actions/checkout` | v7 |
| `setup-uv` | v10 |
| `create-pull-request` | v8 |
| `PRAW` | 8.0.3 |
| `biliup` | PyPI 1.3.6（已重写为 Rust workspace：`crates/biliup` 投稿+凭据，`biliup-cli` CLI+REST） |

---

## 十、渲染的确定性

**静态图用 Pillow 渲染，不用 Playwright 截 TUI。**

理由：截图 = 不可复现的像素；Pillow + 固定字体 = 字节级可复现，`gen/` 的 git diff 才有意义。

**GIF 不进 CI。** `vhs` 需要真 PTY，容器里常出空帧。走本地 `make gif`，人工 copy 进 `assets/`。这一条把 CI 失败面砍掉一半。

---

## 十一点五、命名与分发坑（2026-12-01 实测）

### npm 包名已被占用

| 包名 | 状态 |
|---|---|
| `shift` | ❌ 已占用（`shift@0.1.8`，description "Template framework"） |
| `shift-dev` | ❌ 已占用（`shift-dev@0.0.1`） |
| `shift-cli` | ❌ 已占用（`shift-cli@0.2.4`） |
| `@shift-run/cli` | ✅ registry 404，**可注册** |
| `shifthq` | ✅ registry 404，可注册 |

**决定**：包名 `@shift-run/cli`，命令仍是 `shift`。

```bash
npm i -g @shift-run/cli && shift init
```

**绝不要写 `npx shift`** —— 那会装到别人的 Template framework 上。

### 同名项目

**`shiftwork@0.3.0`**（2026-05-10）—— 定位 *"autonomous agents working in shifts — a fresh context per ticket, model handoff on budgets and provider limits"*。
同名意象 + 同一预算叙事。发布时加一句区分说明，不要回避。

### Anthropic 已覆盖「工位准备」的一部分

`.worktreeinclude` —— 把 `.gitignore` 里的文件（如 `.env`）带进每个新 worktree。
**所以「`.env` 不进工位」不是 shift 独有优势。** 禁止声称独有。

### Paradev 定价（2026-12-01 当日页面）

| 档位 | 价格 |
|---|---|
| Free | $0 |
| Pro | $20 / 月（年付 $16，$192/年） |
| Team | $60 / 月（年付 $54） |
| Ultra | $200 |

云容量按 **$0.06 / GB-hour** 计；环境数 5 / 10 / Custom。

> `11-COMPETITORS.md` §3.8 里写的"150 云小时/seat"与此口径不一致，已标 `[待核实]`，发布前重核。

---

## 十一、待核实清单（发布前必须解决）

| # | 事项 | 怎么验 |
|---|---|---|
| 1 | 自建 X thread 是否豁免 2026-02-23 的程序化回复限制 | 测试号发 A，再 `in_reply_to_tweet_id=A` 发 B |
| 2 | Reddit API 当前定价 | support.reddithelp.com 对无登录抓取 403，需登录查 |
| 3 | B 站 SESSDATA 有效期 | 无官方数字，投稿前探测登录态 |
| 4 | `shift.dev` 域名可用性 | 占坑前先查 |
| 5 | npm `shift` 包名是否被占 | `npm view shift` |
| 6 | X `@shift_dev` handle 可用性 | 直接访问 |
| 7 | Windows 上 `taskkill /T` 能否杀掉 agent → shell → tool 三层树 | 造一个三层进程链实测 |
| 8 | Claude Code `--max-budget-usd` 超支的实际幅度 | 设 $1 跑一个必然超支的任务 |

---

*本文件会随实验推进持续追加。任何条目从 `[待核实]` 变成 `[实测]` 时，把验证方式一起写上。*
