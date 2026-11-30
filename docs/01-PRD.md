# shift · 产品需求文档（PRD）

| 字段 | 值 |
|---|---|
| 文档编号 | 01 |
| 版本 | v1.0 · 2026-12-01 |
| 上游唯一事实来源 | `_CORE-BRIEF.md`（本文与之冲突时以母版为准） |
| 实现权威 | `02-TECH-SPEC.md`（本文只定义"要什么"，不复述"怎么写"） |
| 事实校验源 | `15-FIELD-NOTES.md`（实测）+ `11-COMPETITORS.md`（竞品，查询日 2026-12-01） |
| 读者 | 12/05 开始写代码的人（GPT）、跑实验的人、发布的人 |
| 状态 | 待评审（评审通过后冻结需求 ID，冻结后只允许追加、不再改写） |

---

## 0. 怎么读这份文档

### 0.1 三条硬规矩

1. **每条需求都能追到一个母版小节。** 本文所有 `FR-*` / `NFR-*` / `MR-*` 条目末尾都带 `→` 追溯标记，附录 A 有全量矩阵。追溯不到母版的条目，一律视为**新增提案**，必须由 YG 单独批准，不许静默混入。
2. **每条需求都能被判真假。** 判定形式只有四种：命令 + 期望输出、测试用例、文档字符串存在性检查、人工计数。**"提升体验""更顺手""更优雅"不是需求**；出现即删。
3. **数字分三类，不许混用。**
   - `[实测]` —— 本机跑过或抓过（`15-FIELD-NOTES.md` 或本文附录 B 的抓取记录）
   - `[目标]` —— 我们定的目标值，D+30 复盘时会被打脸或兑现
   - `[未能核实]` —— 抓不到的一手数字，一律不填猜测值（`11-COMPETITORS.md` 同口径）

### 0.2 追溯标记图例

| 标记 | 指向 | 说明 |
|---|---|---|
| `B§2.4` | `_CORE-BRIEF.md` §2.4 | 母版，最高优先级 |
| `B§3.2` | 同上 | 不做的事 |
| `C§4.8` | `11-COMPETITORS.md` §4.8 | 竞品与劣势 |
| `F§1.1` | `15-FIELD-NOTES.md` §1.1 | 实测事实 |
| `T§4.4` | `02-TECH-SPEC.md` §4.4 | 实现权威 |
| `Q§Q30` | `10-FAQ.md` | 已知质疑的既定回答 |

### 0.3 术语

严格用母版 §7 的词：**shift**（一次运行）、**worker**（一个 agent 实例）、**工位**（worktree）、**班次**（时间跨度）、**辞退**（越界导致丢弃 branch）、**越界**、**自主性悬崖**、**合并**。
代码标识符、命令、日志、错误消息一律英文；本文其余部分中文。

---

## 1. 定位

### 1.1 一句话

> **shift 是唯一一个把"什么时候停"做成产品的 agent 调度器：别人的 CLI 帮你同时跑更多 agent，shift 告诉你这一晚该跑几个、跑几小时、花几块钱——然后在该停的地方真的停下来。**

`→ B§2.4, B§5.4`

这句话有三个不可替换的成分，缺一个就不是 shift：

| 成分 | 具体指 | 去掉之后变成 |
|---|---|---|
| **停止条件** | `--budget` 美元硬熔断 + `--limit` 墙钟 + `autonomyCeilingHours` 3.5 | 又一个并行编排器（Paradev / Claude Squad / Conductor 那一格） |
| **真的** | 到点冻结、越界丢分支，不是告警、不是降速 | 一个更漂亮的日志查看器 |
| **该停在哪** | 3.5h 这个数字 + `shift report` 里的 2.2× 对比 | 一个凭感觉的默认值 |

### 1.2 30 秒电梯陈述

（口播稿，约 150 字，语速 5 字/秒 ≈ 30 秒。可直接背。）

> 本地的并行 agent 编排器现在有十几个：Paradev 最完整，Anthropic 自己也有 `claude --worktree` 和 `/batch`。它们全在解同一个问题——怎么跑更多。
>
> 没人解第二个问题：什么时候该停。
>
> 我跑了 8 个 agent、30 个夜晚。merge rate 爬到第 3.5 小时就掉头，穿过 revert rate 之后再也不回来。所以 shift 出货的不是功能，是一个数：3.5 小时。
>
> 它给每个 agent 一个工位、一份文件白名单、一条美元上限。越界的当场辞退，到预算立刻冻结。早上你读一份员工绩效表，决定先看谁。
>
> 一个 CLI，MIT，零依赖，用你自己的 key。

`→ B§2.4, B§4.2, B§4.3, B§5.4`

### 1.3 定位的可证伪形式（写在这里，防止以后自己骗自己）

定位要能被推翻，否则它只是口号。三条断言，每条给出证伪方式与到期日：

| # | 断言 | 若不成立，产品变成什么 | 怎么证伪 | 到期 |
|---|---|---|---|---|
| **A1** | 加 worker 不等于加产出；自主小时数存在拐点 | 一个纯工具（预算 + 丢弃 + 报告仍有价值，但"停止条件"这张牌作废） | 30 晚实验：若 merge rate 随自主小时**单调上升**且第 4 小时后仍高于 revert rate，则 3.5 不许作为默认值上线（`B§4.2` 已允许"曲线是平的"这种结果，但那时主打必须换成另外两条） | D-0 |
| **A2** | 美元上限必须是硬的；订阅额度不是钱 | 差异化只剩"越界丢弃 + 报告"两条，`C§5.2` 的三行变两行 | 竞品 6 个月内出现按 worker/session 的美元上限（可证伪观察点：Claude Code settings 出现 per-session budget 键，或 `--max-cost`） | 发布后 6 个月 |
| **A3** | "越界即丢弃"是可接受的取舍，误杀率能忍 | guard 会被用户关掉，`C§4.9` 的预测成真，差异化只剩预算 | 公开数据里出现 `stray` 的 shift 占比 > 30%，或 issue 里"误杀"类报告成为第一大类别 | 发布后 90 天 |

`→ B§2.4, B§4.2, C§4.9, C§5.2`

### 1.4 一句话说清我们不是谁

- 不是 Paradev 的挑战者。**大部分场景 Paradev 更好**（`B§5.1`、`C§3.8` 原话："大部分时候。"）
- 不是 `claude --worktree` 的替代品。**只跑 Claude 的人直接用那个**（`C§3.7`）
- 不是一个生意。MIT 工具 + 一个公开实验（`B§5.5` 第三问答）

---

## 2. 目标用户

三类人。每类给四件事：**现在怎么干活 → 痛点 → 为什么 shift 对他有效 → 为什么他可能不选 shift**。第四项是这份文档的信用所在，不许删、不许软化。

### U1 · 独立开发者 / 单人全栈

| 维度 | 内容 |
|---|---|
| **画像** | 一个人负责一个生产仓库；有 Claude Pro/Max 或至少一个 API key；夜里 4–8 小时不碰键盘；机器是台式机或插电不动的笔记本 |
| **现在怎么干活** | 21:30 开 2–3 个终端分别跑 `claude` / `codex`，写三句 prompt，逐个 tab 看一眼，然后去睡；早上依次看每个 tab 的输出，手工判断哪个能留 |
| **痛点** | ① 早上不知道谁改了谁：五个 session 改同一批文件，最后写的人赢，且没人知道是谁（`R§Why not just open five terminals`）；② token 花到月底才知道，一次夜班 $200 是真实恐惧；③ 压缩之后 agent 认不出自己写的代码——Cursor 员工原话"rule text can drop out of context"（`B§2.1`），Claude Code 用户把后果命名为 "compaction amnesia"（issue #69905，同一节）；④ 早上要人工比对 4 份 diff 才能决定留哪个 |
| **为什么 shift 对他有效** | ① 一个动作排班：`hire 4` 自动切文件集，**同一文件碰撞在结构上不发生**（`B§3.4`）；② 默认 `budgetUsd: 12`，第一晚就有一个不会心疼的数（`T§2.1`）；③ 越界即辞退，早上不需要读 4 份 diff 才能发现有人改了 `package.json`（`B§3.4`）；④ `report` 一屏告诉他先看谁，星级 = 值不值得花 review 时间（`B§3.7`） |
| **为什么他可能不选** | ① **合盖就停**（`C§4.1`）：笔记本用户是大多数，"晚上把电脑带回家"直接砍掉通宵叙事的一半；② 没有云、没有手机端，人在外面时看不了进度（`C§4.4`）；③ 如果他只跑 Claude 且已在付 Max/Ultra，`claude --worktree` + `claude agents` 已经够（`C§3.7` 的原话是"直接用这个，别装 shift"）；④ 他要的是"随时回滚到上一步"（Cline 的 checkpoint 手感），shift 的回滚粒度是"整条分支丢掉"，更粗（`C§3.13`） |

`→ B§2.1, B§3.4, B§3.7, C§3.7, C§3.13, C§4.1, C§4.4`

> **U1 的产品含义（写进 NFR 的设计约束）**：shift 的班次必须是**有限批次**，不是常驻服务。跑完 8 小时 supervisor 就退出，所有产物落到 branch 与 `.shift/` 上——用户随后关机、合盖、出差都不影响交付。这一条把 `C§4.1` 的杀伤力从"致命"降到"限制了班次长度"，是本产品对自身最大劣势的唯一结构性应对。

### U2 · 开源 maintainer / 兼职项目负责人

| 维度 | 内容 |
|---|---|
| **画像** | 白天有正职，每周只有 1–2 个晚上能碰自己的仓库；backlog 是 30+ 条 issue；付得起一份订阅，付不起一个团队 |
| **现在怎么干活** | 攒着 issue 到周末批量做；或者把 issue 丢给 GitHub Copilot coding agent（`@copilot`），等它开 PR；单个 PR 一个分支，Actions 型会话硬上限 59 分钟（`C§3.5`） |
| **痛点** | ① 一批 issue 之间文件高度重叠（都在 `src/`），并行就会互相覆盖；② 一次只能推一条，周末 4 小时只能做 3 件事；③ 想让机器"干到用完为止"，但订阅制给的是额度不是钱，说不出"这周 $12"（`C§5.2` 第 1 行）；④ PR 全部排队等自己 review，而自己只有一个人 |
| **为什么 shift 对他有效** | ① `hire N` 把仓库切成互不重叠的文件集，切不开就当场说切不开（`B§3.4`）；② `--budget 12` 是**这周愿意花的钱**，到点冻结（`C§附录` 第 1 条）；③ `report` 输出星级，决定先看哪个 PR，把串行 review 变成有序 review（`B§3.7`）；④ 越界丢弃意味着不需要逐个核对每个 PR 有没有偷偷改 CI 配置 |
| **为什么他可能不选** | ① 他的闸门在 GitHub 上（branch protection + required checks + CODEOWNERS），Copilot 直接接进去，shift 要另起一套（`C§3.5`）；② 他没有"自己的机器整夜开着"这个前提（很多人用笔记本 + 云端 CI）；③ 他要的是 issue 标签直接派活（Jules 的 `jules` 标签），不是在自己的终端里写 prompt（`C§3.4`）；④ 他需要"agent 修 CI 失败"这种常驻行为，shift 明确不做（`C§3.5`） |

`→ B§3.4, B§3.7, C§3.4, C§3.5, C§5.2`

### U3 · 3–10 人小团队的技术负责人

| 维度 | 内容 |
|---|---|
| **画像** | 团队 3–10 人，自己是唯一或主要 reviewer；已经在给团队报销 Claude/Codex 订阅；关心的是"哪些改动值得我的 3 小时" |
| **现在怎么干活** | 白天 review 下属的 PR，晚上自己跑 agent 做覆盖率、重构、依赖升级；周末批量处理积压 |
| **痛点** | ① **review 带宽是真上限**：90 commits/天 ≈ 3 小时纯 review，加 worker 不加产出，因为 review 是串行的人类瓶颈（`B§3.7`）；② 不知道哪个 PR 值得先看，只能按时间顺序；③ 越界的 agent 改动要人工发现（改 `package.json`、改 CI 配置）；④ 花钱看不清：订阅额度池，没有"这晚花了多少"这个数 |
| **为什么 shift 对他有效** | ① 星级 = **review 优先级**，不是干得好不好——写 400 行只有 20 行值得看的 agent 拿一星（`B§3.7` 的核心论点）；② "这晚 $6.17、人均 $1.54"是可对账的数（`B§4.3`）；③ 越界是结构性驳回而不是事后告警，省掉逐 PR 核对（`C§附录` 第 2 条）；④ `--limit` 让夜班有时限，报告直接算给你超了几倍 |
| **为什么他可能不选** | ① **没有团队协作**：无共享看板、无 SSO/RBAC/审计日志、无 Slack/Jira/Linear（`C§4.5`）——这一条把天花板钉死在"个人开发者工具"；② 一个人维护，没有 SLA，法务会问"谁负责"（`C§4.6`）；③ 采购要发票、要一家供应商，shift 是 $0，没有发票可开（`C§4.2`）；④ 他要的是"同事一起 steer 同一个 agent"，shift 结构上没有这个动作（`C§3.1`） |

`→ B§3.7, B§4.3, C§3.1, C§4.2, C§4.5, C§4.6, C§附录`

> **U3 的产品含义**：U3 是 `report` 的存在理由，但**不是**团队功能的理由。U3 用 shift 的方式是"他自己一个人跑，然后把手挑出来的 PR 交给团队"。本文 §7 明确不做团队层。`→ B§3.2`

### U0 · 明确不服务的三类人（写出来是为了省掉售前）

| 不服务 | 理由（带出处） |
|---|---|
| 只跑 Claude 且已付 Max/Ultra 的人 | `C§3.7`：Anthropic 已经给了 worktree 隔离 + 一屏会话管理 |
| 要合盖继续跑 / 要在手机上看进度的人 | `C§4.1`：没有云端，这条没有替代方案 |
| 要 agent 自己把任务拆成 30 步的人 | `C§4.3`：v1 不拆任务，这是设计选择不是缺陷 |

---

## 3. 核心场景

三个场景按"一夜 → 一班 → 一天"排列。每个场景给出小时级时间线、真实命令、真实输出形状、以及**这个场景会在哪里失败**。失败点比成功点重要：它们是需求来源。

### 3.1 场景 S1 · 周五晚上派活，周一早上合并

**前提**：U1，仓库 312 个可分配源文件，台式工作站（不合盖），`claude` 在 PATH 上，Sonnet 5.5 档位。

```
周五 21:40   shift doctor
周五 21:47   shift hire 4 --task-file tasks/auth-night.md --dry-run
周五 21:52   shift hire 4 --task-file tasks/auth-night.md
周五 22:00   shift run --detach          （人离开，不关机）
周六 05:42   全部 worker 结束，supervisor 退出
周一 08:02   shift ls --session 2026-10-30-2200
周一 08:09   shift merge --dry-run
周一 08:15   shift merge worker-1 worker-2 worker-4
周一 08:28   shift report
```

**时间线（小时级，全部带机制出处）**

| 时刻 | 动作 | 发生了什么 | 机制 |
|---|---|---|---|
| 21:40 | `shift doctor` | 13 项检查；第 4 项打印 `worktree path budget: 45 + 2 + 8 = 55 / 200`；第 9 项用一次性临时 repo 真的跑一次 harness，回 `SHIFT_OK` | `T§3.9`、`F§1.1` |
| 21:47 | `hire --dry-run` | 打印 4 个 bin 的文件数与归属，**不落盘**；`imbalance` 0.06 | `T§4.1.4` |
| 21:52 | `hire 4` | 串行建 4 个 worktree；写 `prompt.md` + `worker.json`；branch `shift/2026-10-30-2200/worker-{1..4}` | `T§3.2`、`T§8.7`（串行建，Windows 上是硬要求） |
| 22:00 | `run --detach` | 自己 re-spawn 成后台 supervisor，父进程立刻退出（不用 `detached` 标志，Windows 上会开出不可撤销的控制台窗口） | `T§3.3`、`F§2.1` |
| 22:41 | worker-2 第 3 次改 `src/http/client.ts` | `repeatedEdits++`（同小时内反复碰同一文件 = 在转圈） | `T§4.5.3` |
| 23:58 | worker-3 `git add .git/config` | 命中 `locked`，判 `stray`，branch 保留但 merge 会驳回 | `T§4.2` 规则 1 |
| 00:12 | worker-3 继续跑完 | 退出码 0，但 `guard().ok === false` → `stray`；**不杀它**，让它跑完（杀它等于替它决定时间不值钱） | `T§6.2` T3 |
| 03:30 | 总花费 $4.90 | `shouldStopDispatch()` 未触发（< 90%） | `T§4.4.3` |
| 05:42 | 最后一个 worker `done` | session `finished`；`report.json` / `report.md` 落盘；supervisor 退出，`supervisor.pid` 删掉 | `T§2.4` |
| 08:02 | `shift ls` | 4 行表格：3 个 done、1 个 stray；`w-3 stray: src/auth/index.ts, .git/config` | `T§3.4` |
| 08:09 | `merge --dry-run` | `git merge-tree --write-tree` 预演：w-4 与 base 在 `src/util/env.ts` 冲突 | `T§4.6` 步 2 |
| 08:15 | `merge w-1 w-2 w-4` | w-1、w-2 合入（每个合完在 base 上跑一次 `testCommand`，214 pass）；w-3 被 guard 驳回（退出码 6 的条件）；w-4 冲突 → **默认停在 mid-merge**，把树留给人看 | `T§4.6`、`T§3.6` |
| 08:24 | 人工处置 | `git merge --abort`；今天不处理 w-4，branch 留着（它是交付物） | `T§3.10` 设计理由 |
| 08:28 | `shift report` | 7h 42m · $6.17 · 人均 $1.54；42% → 63.8%；`autonomy: 7h42m = 2.2× the 3.5h recommended cap` | `B§4.3` |

**这一夜的关键数字**：7h 42m 班次、$6.17、4 个 worker、3 条 branch 合入、1 个被辞退、1 个待人工处理。
（与 `B§4.3` / `R§The report` 的样例同源；日期按"周五夜班"改写，其余数值一致。）

**这个场景在哪里失败，以及产品怎么应对**

| 失败点 | 现象 | 应对（需求出处） |
|---|---|---|
| 用户合盖带走 | 进程被杀，班次结束 | 22:00 到 05:42 是**有限批次**；之后没有进程在跑。**这正是产品对 `C§4.1` 的结构性回答**：夜班跑完就可以带走机器 |
| 早上发现 base 被推了 3 个 commit | 所有 worker 的测试结果不再代表合并后的树 | `merge` 检测 tip ≠ `session.baseCommit` → 报 `main moved since this shift started`，退出 3，要求 `--allow-base-drift`（`T§4.6` 步 0、`T§7` E-GIT-5） |
| 4 个 worker 抢同一个 dev server 端口 | 3 个测试失败，agent 把失败当"代码坏了"去改代码（最坏的连锁，`T§8.2(c)`） | **v0.1 不做端口隔离**；`doctor` 必须警告，`report` 里把这 3 次失败标成环境问题而不是代码问题（见 §4.9 FR-9 边界、附录 D 决策 D-3） |
| worktree 里没有 `node_modules` | agent 连 `pnpm test` 都跑不起来，整夜在"探索"上烧钱 | `B§3.6` 要求 shareDeps；`T§5.9`/`Q§Q13` 明确说没有。**本文裁决见 FR-9 边界条件与决策 D-2** |

`→ B§3.4, B§3.6, B§4.3, T§3.2, T§3.3, T§3.9, T§4.4, T§4.5, T§4.6, T§6.2, C§4.1`

### 3.2 场景 S2 · 给 4 个 agent 派 4 个互不重叠的测试任务

**前提**：U1 或 U2，周三白天，2.5 小时短班，目标是把覆盖率从 42% 拉到可交的水平。

**这里的第一个产品决策（必须写清，否则会被当成 bug）**：
v0.1 的一次 shift 只吃**一句任务**（`hire 4 --task "…"`），切分算法把仓库切成 4 个互不重叠的**文件集**，每个 worker 拿到的 brief 是"这句任务 + 你只能改这些文件"。
所以"4 个互不重叠的测试任务"在 v0.1 里的确切含义是：**4 个互不重叠的工作单元**，不是 4 句不同的 prompt。要 4 句不同 prompt，路径是 4 次 `hire 1`（4 个 session、4 条预算线）——这是已知摩擦，见 FR-2 边界条件与决策 D-1。
`→ B§3.2（第一版让人自己写 N 个 prompt）、T§3.2（`--task` 是单个字符串）`

**时间线**

| 时刻 | 动作 | 输出/结果 |
|---|---|---|
| 09:40 | `shift hire 4 --task "raise coverage on auth, http, billing, util to 80%" --dry-run` | `scanned 312 files → 312 assignable, 14 locked`；4 行：79 / 78 / 78 / 77 files；`owns: src/auth/**, src/session/token.ts` … |
| 09:44 | `shift hire 4 --task …` | 4 个工位串行建好，总耗时 < 3s（`T§9.1` 的软目标） |
| 09:46 | `shift run --budget 6 --limit 150` | TUI 4Hz；进度列写的是 `progress`（时间进度）不是 `done`——`43%` 只代表过了 43% 的时间，不代表还剩 57% 的活（`T§3.3` 明确要求） |
| 10:31 | worker-4 第一个小时只碰了 3 个文件 | `HourBucket{hour:0, commits:2, filesTouched:3, addedLines:41}` —— 它在"没事找事"，这是最贵的失败（`T§4.1.4` 决策 3） |
| 11:58 | 4 个 worker 全部 `done` | 时长 2h 12m，花费 $3.84 |
| 12:05 | `shift merge --all` | 4 个都合并；每个合完跑 `testCommand`，`test.log` 落在各自 worker 目录 |
| 12:09 | `shift report` | 见下表 |
| 12:30 | 人工 review 12 分钟 | 只读了 w-1 与 w-2 的 diff；w-4 一星，跳过 |

**12:09 的 report（这就是"值不值得看"的判据）**

```
┌──────────────────────────────────────────────────────────┐
│  SHIFT REPORT · 2026-10-28 · day shift · 2h 12m          │
│  4 workers · $3.84 · $0.96 per worker                    │
├──────────────────────────────────────────────────────────┤
│  worker-1  ★★★★☆  +18% cov  $0.92  clean    merge        │
│  worker-2  ★★★★☆  +11% cov  $0.88  clean    merge        │
│  worker-3  ★★★☆☆   +4% cov  $1.02  clean    merge        │
│  worker-4  ★☆☆☆☆   +1% cov  $1.02  clean    merge        │
├──────────────────────────────────────────────────────────┤
│  team: 42% → 58.4%   best of the night: worker-1         │
│  note: worker-4 wrote 412 lines; 21 touched covered code │
│  autonomy: 2h12m = 0.63× the 3.5h recommended cap        │
└──────────────────────────────────────────────────────────┘
```

**w-4 拿一星，而且它没有任何越界、没有任何失败、merge 也是干净的。** 这正是 `B§3.7` 要求的语义：星级衡量的是**它消耗了你的 review 带宽却只给出 21 行可用东西**，不是"它没干好"。星级公式是确定性的、可单测的（`T§3.8`）：

```
score  = min(2, coveragePct/10)       // 覆盖 +20% ⇒ 2 分
       + (violations === 0 ? 2 : 0)   // 无越界 ⇒ 2 分
       + (commits >= 10 ? 1 : 0)      // 有实质产出 ⇒ 1 分
stars  = clamp(round(score), 0, 5)
```

**这个场景在哪里失败**

| 失败点 | 现象 | 应对 |
|---|---|---|
| `coveragePct` 拿不到 | `aider` / `gemini` / `custom` 不吐成本、也不吐覆盖率 | 显示 `—`，**不许猜**（`T§3.8`）。report 里 `cost unavailable` 同理，不许显示 `$0.00`（`T§7` E-BG-3：那会让人以为免费） |
| 4 个 worker 都去做同一件事 | 任务词只命中一个 bin，另外 3 个"探索"烧钱 | `planSplit` 步骤 5 的相关度再平衡：只在"只有一个 bin 命中任务"时触发，把相关度最低的一半搬到最空的 bin（`T§4.1.4`） |
| 覆盖率是 `testCommand` 的输出 | 解析规则随测试框架漂移 | v0.1 只认显式 `coveragePct` 字段；解析失败 → `—`（`T§4.4`） |

`→ B§3.4, B§3.7, T§3.3, T§3.8, T§4.1.4, T§7`

### 3.3 场景 S3 · 一个人的"团队"：同时推进 3 条独立功能线

**前提**：U1 进阶用法，周四 09:30–18:00。三条线用**三个不同的 harness**（这场景只有 shift 能演，因为 `claude --worktree` 只服务 Claude，`C§3.7`）。

```
线 A  搜索重构      claude     hire 3   --budget 6   --only src/search --only src/index
线 B  支付重试      codex      hire 2   --budget 4   --only src/billing --only src/queue
线 C  文档站点      gemini     hire 2   --budget 2   --only docs --only site
```

| 时刻 | 动作 | 结果 |
|---|---|---|
| 09:30 | 写 3 份 prompt（每份 5–15 行）+ 圈 6 个目录 | 这是用户当天唯一的"创作"时间 |
| 09:44 | 3 次 `hire`（A 3 个、B 2 个、C 2 个工位） | 7 个 worktree；A 的 `--only` 收窄到 2 个目录后仍是 3 个 bin，可切；三个 session 在同一分钟开 → id 自动加后缀 `2026-10-29-0944` / `-0944-2` / `-0944-3`（`T§2.2`） |
| 09:52 | 3 次 `run --detach`（三条独立预算线） | 3 个 supervisor 进程；`shift ls --all` 一屏看全，三行 session id 靠后缀区分 |
| 10:20 | 线 C 的 `gemini` 不支持无人值守旗标 | `doctor` 的第 9 项探针**在 hire 之前**就会失败（这是它存在的唯一理由：`claude`/`codex` 的旗标年年改，`codex --full-auto` 已经不存在了，`F§3.2`） |
| 11:05 | 线 B 的第 2 个 worker 改 `src/queue/schema.ts`（不在白名单） | 判 `stray`，branch 保留，晚上 merge 会驳回 |
| 13:10 | 线 B 累计 $4.00 | 熔断：先停派遣（90% 时已经开始拦），到点 kill 在跑 worker，`killReason='budget'`，**branch 全部保留**，session `aborted`，退出码 4（`T§4.4.3`） |
| 13:12 | 用户看到 `shift: budget exhausted — $4.00 of $4.00` | 他知道线 B 花了多少钱、停在哪、已完成的 commit 一个没丢 |
| 15:00 | `shift merge worker-1 worker-2 --session 2026-10-29-0944`（线 A） | 第 2 个冲突在 `src/search/rank.ts` → 停在 mid-merge，列出 2 个 unmerged 文件。**注意 `--session` 在这里是必须的**：三条线的 worker id 都叫 `worker-1`，缺省"最新 session"会合错线（这是已知摩擦，见附录 C 决策 D-7） |
| 15:22 | 人工解冲突（22 分钟） | 这是当天唯一的"手工活" |
| 16:40 | 线 B `merge`（1 个驳回、1 个合入） | 退出码 6 的语义是"有 worker 被 guard 驳回"，不是"命令坏了"（`T§3.0` 退出码表） |
| 17:40 | 三条线收工；全天花费 $11.20，产出 62 条 commit | 若按 90 commits ≈ 3 小时纯 review（`B§3.7`），62 条 ≈ 2 小时；实际他花了 1 小时 52 分，因为 report 让他跳过了 3 个一星 worker |
| 18:00 | 他没写一行代码 | 他写了 3 份 prompt、6 个目录边界、解了 1 次冲突 —— 这就是"一个人的团队"的确切含义 |

**这个场景证明的三件事**

1. **跨 harness 且中立**是结构性的：三个 harness 三种输出格式（`claude` 给 `total_cost_usd`；`codex` 给 token usage 要乘单价表；`gemini` 什么都没有），shift 把它们归一成同一个 `Worker` 记录（`T§4.4.1`）。卖订阅的公司没有动机做这件事。
2. **预算是按班次记的**，不是按账号额度：三条线三条上限，线 B 用完不影响 A 和 C。这条在订阅制产品上无从表达（`C§5.2`）。
3. **review 带宽是硬上限**：这一天真正的瓶颈是 15:00–17:40 那 2 小时 40 分，不是 agent 的产出速度。

`→ B§3.7, B§5.2, C§3.7, C§5.2, F§3.2, T§4.4, T§3.0`

---

## 4. 功能需求

九个功能：6 个核心命令（`init` / `hire` / `run` / `ls` / `logs` / `merge`）+ `report`（母版把它列在六命令里，本文单列为 FR-7，因为它是病毒物）+ 3 个辅助（`kill` / `doctor` / `clean`）。
每条给五段：**用户意图 / 输入 / 输出 / 边界条件 / 失败模式**，外加**验收**与**追溯**。

> 共同约定（全命令适用，不再重复）：退出码表见 `T§3.0`（0/1/2/3/4/5/6/7/130，不许自定义）；stdout 只出人类可读结果，进度与警告走 stderr；`--json` 时 stdout 是恰好一个 JSON 文档（`run` 例外：NDJSON）；非 TTY 自动降级无 ANSI。`→ T§3.0`

---

### FR-1 `shift init`

| 项 | 内容 |
|---|---|
| **用户意图** | "在我这个仓库上把 shift 配好，并且现在就知道哪里会出问题——不要等到早上七点。" |
| **输入** | `--agent <kind>`、`--agent-bin <path>`、`--budget <usd>`（默认 12）、`--limit <minutes>`（默认 480）、`--concurrency <n>`（默认 4）、`--base <branch>`（默认 main）、`--force`、`--no-gitignore` |
| **输出** | `.shift/config.json`、`.shift/baseline.json`、`.shift/sessions/`；`.gitignore` 追加 `.shift/` 与 `.shift-worktrees/`（幂等）；stdout 一张 8 行摘要（repo / base / agent / git+worktree+longpaths / budget+limit+concurrency / locked 条数 / roots / next） |
| **边界条件** | ① 幂等：重复跑只更新 config，`sessions/` 保留；② `--force` 也是保留 `sessions/`；③ **PATH 上没有 harness 仍退出 0**（只打提示 + 写出 config）——理由：允许"先 init 再装工具"（`T§3.1`）；④ `locked` 默认 14 条 glob，含 `.shift/**`（agent 不许改自己的账本）与 `.github/**`；⑤ 不做 symlink / core.symlinks 的修改，只探测 |
| **失败模式** | E-GIT-1 非 git 仓库（退 3）· E-GIT-2 git < 2.20（退 3）· E-GIT-4 base 分支不存在（退 3，并列出这里有什么分支）· E-WT-1 Windows 路径预算超限（**建目录之前**就失败，不留下半成品） |
| **验收** | ① 干净机器上 `init` → `hire` → `run` → `merge` 全链跑通；② macOS / Linux / Windows 三平台 smoke 各一条；③ `init` 在已有 config 上重跑，config 内容变化 = 只变被覆盖的键，`sessions/` 文件数不变；④ git < 2.20 的环境（可用容器固定版本）报 E-GIT-2，消息含实测版本号 |
| **追溯** | `B§3.3`、`B§3.6`（doctor 必须在 hire 之前检查）、`F§1.1`、`T§2.1`、`T§3.1` |

---

### FR-2 `shift hire <n> --task "…"`

| 项 | 内容 |
|---|---|
| **用户意图** | "把这件事切成 N 份互不重叠的活，给每个人一个工位和一份说明。" |
| **输入** | `<n>`（整数 ≥1）、`--task <text>` 或 `--task-file <path>`（二选一）、`--only <path>`（可重复）、`--roots <dir>`（可重复）、`--dry-run`、`--allow-dirty` |
| **输出** | `.shift/sessions/<sid>/plan.json`（原样落盘的切分结果，可复现）、`session.json`（`status: planning`）、每个 worker 的 `prompt.md` + `worker.json`；`n` 个 worktree 与 `n` 条 branch `shift/<sid>/worker-k`；stdout 一张表（scanned / assignable / locked / 每 bin 的文件数与 owns 摘要 / branch / next） |
| **边界条件** | ① **切分算法就是目录边界 + 任务词加权**：扫描 → 任务关键词打分 → 按前两级目录聚合 → 贪心均衡 → 不可分检测。**当前没有解析 AST 或 import 图**，不许在任何对外文字里写成 import graph（`B§3.4` 的括号、`Q§` 弱点 2）；② 四种"切不开"，每种有自己的原因码与文案：`too-few-files` / `single-dir` / `dominated-group` / `one-unit`（`T§4.1.5`）；③ **不可分时退出 3 且不建任何 worktree，没有 fallback，不偷偷降级成 1 个 worker**；④ `locked` 与 `--only` 共用同一个 glob 集，`locked` 优先；⑤ 新增文件只豁免到 `newFileDirDepth = 1`，且**仓库根不算"某人的目录"**（否则等于给了整棵子树，`T§4.2` 规则 5）；⑥ **一次 shift 只吃一句任务**，N 份 brief = 同一句话 + 各自的文件白名单；要 N 句不同 prompt 就 N 次 `hire 1`（摩擦，见决策 D-1）；⑦ worktree 建在**仓库同级**的 `.shift-worktrees/`，不在仓库内（同时解决"agent 在主仓 grep 到兄弟工位"和 Windows 路径长度，`B§3.6`）；⑧ `hire` 串行建 worktree |
| **失败模式** | E-SP-1/2/3 三种切不开（退 3，文案不许软化）· E-WT-1/2 路径过长（退 3）· E-WT-3 分支被活 worktree 占用（自动 remove → prune → `branch -D` → 重试）· E-WT-4/5 目录存在/注册残留（自动清理后重试一次）· E-WT-6 第 k 个 worktree 建失败（回滚已建的，退 1，"nothing was written"）· E-GIT-3 脏树（退 3，最多列 5 行改动） |
| **验收** | ① `planSplit` 表驱动测试全过：`assignments` 展平后无重复、每个 bin 内部已排序、同一输入两次调用 `deepEqual`、`indivisible === false` 时 `imbalance < 0.35`；② 四种不可分原因码各有一条测试与一段逐字文案；③ 312 文件仓库 `hire 8` < 3s（含 8 次 worktree add）；④ `--dry-run` 建完后 `.shift/sessions/` 下无新目录、`git worktree list` 无新条目；⑤ 对 `add` **禁用 `--force`**（`F§1.2`：`--force` 在分支被占用时 exit 0 且静默共用 branch = 数据损坏），并有测试断言代码里不存在这个调用 |
| **追溯** | `B§3.4`（切分 + 诚实驳回）、`B§3.6`（工位位置）、`F§1.2`、`T§2.1`、`T§3.2`、`T§4.1`、`T§8.3` |

---

### FR-3 `shift run [--detach]`

| 项 | 内容 |
|---|---|
| **用户意图** | "让这批人开始干活，我要去睡了。到点或到钱就停，别问我。" |
| **输入** | `--detach`、`--resume`、`--concurrency <n>`（本次覆盖，不回写 config）、`--budget <usd>`、`--limit <min>`、`--no-tui`、`--only <w>...`、`--json` |
| **输出** | TUI（4Hz，6 列表格：worker / progress / commits / files / cost / status）；`events.ndjson`（追加写：状态迁移、熔断、越界）；每 worker 的 `log.txt`（原始字节）、`result.json`、`churn.json`；`control/` 下的标记文件；`--json` 时 stdout 是 NDJSON；退出码 0 / 1 / 4 / 130 / 3 |
| **边界条件** | ① **进度列必须写 `progress`，不是 `done`**——没人能预知 agent 何时收敛，43% 只是"过了 43% 的时间"（`T§3.3`，给假信号比不给更糟）；② `--detach` 不用 `detached` 标志（Windows 上会开出独立且不可撤销的控制台），改为 re-spawn 自己 + `windowsHide`（`F§2.1`）；③ 预算熔断：先停派遣（90% 时开始拦），到 100% kill 在跑 worker 但 **branch 一律保留**；④ 超预算属于"资源问题"，处理方式是停手；越界属于"信任问题"，处理方式是丢 branch——两种处置不许混（`T§4.4.3`）；⑤ 单 worker 无输出超过 `idleTimeoutMs`(180s) → 判"大概在等权限提示"，kill 并在 report 单列（`T§7` E-AG-3）；⑥ 日志：`stdout.pipe(logStream)` + 手写背压，**内存不随日志增长** |
| **失败模式** | E-BG-1 预算到点（退 4，消息含 `$12.00 of $12.00` 与"branches are kept"）· E-BG-2 单 worker 超时（杀它，继续）· E-BG-3 成本不可得（记 `unavailable`，**不许当 0**）· E-AG-2 spawn ENOENT（该 worker 判 failed，其他继续）· E-AG-3 卡在权限提示 · E-AG-4 退出码非零但 diff 完好（`failed`，**branch 保留可救援**，消息给出救援命令）· E-ST-3 已有 supervisor 在跑（校验 pid 存活 + cmdline）· E-ST-4 磁盘写满（停派遣 + 杀在跑，不留半写文件） |
| **验收** | ① 假 agent 集成测试：`FAKE_*` 环境变量控制退出码/输出量/越界行为，测到信号、退出码、日志落盘、进程树被杀（**不 mock `spawn`**）；② 熔断测试：`--budget 1` + 必然超支的假 agent → 退出码 4，`events.ndjson` 有 `budget.tripped`，branch 数不变；③ 日志测试：假 agent 吐 200MB，supervisor RSS 增长 < 40MB，`log.txt` > 190MB；④ 8 worker 常驻 RSS < 120MB；⑤ Ctrl-C 后 `run --resume` 按迁移表 6 行全部行为正确；⑥ `--detach` 后父进程退出码 0 且 `supervisor.pid` 存在、进程活着 |
| **追溯** | `B§3.4`（硬熔断）、`B§3.3`、`B§3.6`、`F§2.1`、`T§3.3`、`T§4.4`、`T§6`、`T§9.3` |

---

### FR-4 `shift ls [--all] [-v]`

| 项 | 内容 |
|---|---|
| **用户意图** | "现在谁在干什么、昨晚到底发生了什么？"——这是这个工具存在的理由，所以它必须**快到可以随手敲**。 |
| **输入** | `--all`（列所有 session）、`-v`（每 worker 多 2 行：白名单前 3 项 / 越界文件 / 错误）、`--json`、`--session <id>` |
| **输出** | 表格（worker / status / commits / +− / files / cost / owns）+ 底部一行关键告警（`w-3 stray: …`、`w-4 killed: budget (spent $12.00 of $12.00)`）；`--json` 形状是**稳定契约**，字段名不许改 |
| **边界条件** | ① `ls` **不是断言工具**：无 session 时打印提示并退出 0；② 读盘用一次 `readdir` + `Promise.all`，不许串行 `for await`；③ 损坏的 `worker.json` 视为"不存在"，`ls` 继续列其他 worker（`T§7` E-ST-1）；④ 100 个 worker 时 < 100ms（热缓存），这一条是硬指标，超了算 bug；⑤ 只读 `session.json` + 懒加载 worker 是允许的快路径 |
| **失败模式** | E-ST-1 worker.json 半写/损坏（跳过 + stderr 一行）· E-ST-2 session 不存在（退 3，提示 `ls --all`） |
| **验收** | ① `hyperfine --warmup 3 'shift ls'` 在 100 worker fixture 上 < 100ms；② `shift ls --json \| jq -e .` 通过，且 stdout 里无 ANSI、无其他字节；③ 手工把一个 `worker.json` 截断成半个 JSON，`ls` 仍正常列出其余 worker；④ 状态含义与 `T§6.1` 状态机一致（6 种状态各自有 fixture） |
| **追溯** | `B§3.3`、`T§3.0`、`T§3.4`、`T§9.1`、`T§9.2` |

---

### FR-5 `shift logs <worker>`

| 项 | 内容 |
|---|---|
| **用户意图** | "这一个到底干了什么？"——逐行看，不卡、不爆内存。 |
| **输入** | `<worker>`（`worker-1` 或简写 `1`）、`--follow/-f`、`--tail <n>`（默认 200，0 = 全部）、`--raw`（不剥 ANSI、不加行号）、`--json` |
| **输出** | 头部一行元信息（worker / branch / 日志体积 / 显示最后几行）+ 正文；`--json` 给 `{worker, bytes, lines}` |
| **边界条件** | ① `--tail` **必须从文件尾部反向读块**（64KB 块向前找换行），不许 `readFile()` 全量载入；② `--follow` 用 `fs.watch` + `read(stream, pos)` 增量读，维护 `pos`，watch 丢事件时 500ms 兜底轮询 size；③ 41MB 日志属于正常情况（一晚一个 worker 就可能这么大） |
| **失败模式** | worker 不存在 → 退 2 |
| **验收** | ① 41MB 日志 `logs --tail 200` 在 100ms 量级返回且 RSS 增长 < 5MB；② `-f` 期间追加 10MB，进程不 OOM 且新行可见；③ `--raw` 输出与原文件字节一致 |
| **追溯** | `B§3.3`、`T§3.5`、`T§9.3` |

---

### FR-6 `shift merge [<worker>…]`

| 项 | 内容 |
|---|---|
| **用户意图** | "把值得合的合进去，把越界的挡在外面，测试红了让我看见。" |
| **输入** | `<worker>...`（缺省 = 所有 `done`，**不含 `stray`**）、`--all`、`--no-test`、`--abort-on-conflict`、`--squash`（不推荐）、`--revert-on-red`、`--dry-run`、`--json` |
| **输出** | 结果表（worker / guard / merge / test / result）；merge commit sha 追加进 `session.mergeCommitShas`；每 worker 的 `test.log`；stdout 末尾给出 `git push` 与 `shift report` 的下一步提示；退出码 0/3/5/6/7 |
| **边界条件** | ① **base 漂移检查**：tip ≠ `session.baseCommit` → 退 3 并要求 `--allow-base-drift`（所有 worker 的测试结果是"基于那个树"成立的）；② **guard 在 merge 时重算**，不信 `worker.json` 里的旧判定，且用 `hire` 时冻结的 `lockedSnapshot`（用户中途改 config 不该让 agent 变成"越界"）；③ 脏 worktree 直接驳回（未提交的改动既不在 branch 上也不在 guard 里，合并它等于绕过守卫）；④ **测试在 base 上跑，不在 worker 的 worktree 里跑**——worker 里绿不代表合进 base 后绿；⑤ 默认"第一个冲突就停"，把 mid-merge 的树留给人（中间态只有一个，下一个 merge 会把它盖掉）；⑥ `--revert-on-red` 默认关（测试红经常是测试本身 flaky，自动 revert 会让好代码消失）；⑦ `--squash` 会丢 commit 时间线 = 丢逐小时遥测，所以默认不用 |
| **失败模式** | E-GIT-5 base 漂移（退 3）· E-MG-1 冲突（退 5，**必须列出 unmerged 文件**，不许只说 "conflict"）· E-MG-2 rerere 已解决但 `git merge` 仍 exit 1、而 `diff-filter=U` 已空 → **视为成功并 `git commit --no-edit`**（照退出码 abort 会把已成功的合并丢掉，`F§1.3`）· E-MG-3 脏 worktree（驳回该 worker，继续下一个）· E-MG-4 测试红（退 7，输出末 4 行 + 回滚命令）· E-MG-5 越界（退 6，branch 保留） |
| **验收** | ① 冲突时 stdout 含 `git diff --name-only --diff-filter=U` 与 `git merge --abort` 两条可复制命令；② rerere 双趟测试：同一冲突第二次出现时 merge 成功且 base 上多一个 commit，不许出现"未完成的 merge 状态"；③ `--dry-run` 不动工作区（`git status` 前后一致）；④ 合并顺序按 `endedAt` 升序（先完成的先落地，冲突面更小）；⑤ 一个 `stray` worker 默认不在合并集合里，且表格里明确标成"驳回 · branch discarded"，不留含糊空间 |
| **追溯** | `B§3.4`（越界丢弃）、`B§3.3`、`F§1.3`、`T§4.2`、`T§4.6`、`T§5.5` |

---

### FR-7 `shift report`（病毒物，字段与文案不许改）

| 项 | 内容 |
|---|---|
| **用户意图** | "我该先看谁？"——不是"发生了什么"，是"值不值得花我的时间"。 |
| **输入** | `--session <id>`、`--all`、`--json`、`--md <path>`（写一份可截图的 markdown）、`--no-color` |
| **输出** | 员工绩效表（每人一行：星级 / 覆盖率增量 / 花费 / 越界次数 / 可合并状态）+ 团队行（覆盖 before→after、今日最佳）+ 建议行（如"worker-3 的任务需要人类重新拆解"）+ **自主性行**（`这个班次 7h42m，超出建议上限 3.5h 的 2.2 倍`）+ churn sparkline；`report.json`（机器读）与 `report.md`（人读 + 截图） |
| **边界条件** | ① **星级 = review 优先级，不是质量分**，公式确定性可单测（见 §3.2）；② `coverageDeltaPct` 是**该 worker 白名单内文件**的覆盖率变化，不是全仓（团队行才是全仓）；③ 拿不到覆盖率显示 `—`，拿不到成本显示 `cost unavailable`，**都不许猜、不许显示 0**；④ 用词必须是"辞退 / fired"，不是"终止 / terminated"（`B§4.3` 的关键细节：一个 agent 被"辞退"比被"终止"传播力高一个数量级）；⑤ 输出宽度 ≤ 100 列，非 TTY 无 ANSI——它得能被截图、被粘进 issue；⑥ 同一 session 两次 `report` 输出**字节一致**（除时间戳），否则 `gen/` 的 git diff 没有意义 |
| **失败模式** | 无 session → 退 3；`report.json` 缺失 → 从 `session.json` + 各 `worker.json` 重算并标记 `recomputed` |
| **验收** | ① 星级公式 4 个边界用例（覆盖 20%/0%/无数据/越界）逐位断言；② 同一 fixture 两次 `report` 的 SHA-256 相同；③ 截图测试：把 `report.md` 渲染成固定宽度文本，断言列对齐（CJK 宽字符算 2 格）；④ `report --json \| jq '.autonomy.ratio'` 返回 2.2 量级；⑤ 全员无越界时建议行不出现；出现越界时建议行指向**任务**而不是 agent（"worker-3 的任务需要人类重新拆解"） |
| **追溯** | `B§3.7`（review 带宽）、`B§4.3`（员工绩效 + 已辞退）、`B§3.3`、`T§3.8`、`T§3.0` |

---

### FR-8 `shift kill <worker>…`（辅助）

| 项 | 内容 |
|---|---|
| **用户意图** | "我半夜醒了，看到 worker-2 在乱来，现在停掉它。" |
| **输入** | `<worker>...`、`--all`、`--reason <text>`、`--keep-branch`（默认保留）、`--prune-branch`（不可逆，需二次确认）、`--yes` |
| **输出** | 一行一 worker：`killed worker-2 (user) pid 48312 · process tree terminated` + branch 处置说明 |
| **边界条件** | ① 跨进程通信**只走控制文件**（`.shift/sessions/<id>/control/kill.<worker>`，原子写）+ 可选 `SIGUSR2` 唤醒 supervisor——因为 `kill` 可能在另一个终端、另一个 shell、SSH 里执行，而 supervisor 可能已 detach；文件是唯一可靠且断电后可解释的通道；② supervisor 已死时，CLI 直接把状态改成 `killed` 并记 `killReason='orphan'`；③ Windows 上杀进程树必须 `taskkill /PID <pid> /T /F`（`/T` 杀整棵树），**没有 POSIX 信号可用**；④ branch 默认保留（交付物）|
| **失败模式** | worker 不存在 → 退 2；worker 不在 `running` → 退 3；`--prune-branch` 未加 `--yes` → 交互确认，非 TTY 时直接退 2 |
| **验收** | ① 在另一个终端 `kill` 一个 detach 中的 supervisor 下的 worker，5s 内 state 变 `killed`；② 造一个三层进程链（agent → shell → tool）在 Windows 上验证 `/T` 真能杀干净（`F§11` 待核实第 7 项，这是发布前必须解决的）；③ supervisor 不在时 `kill` 仍能改状态且 branch 保持原样 |
| **追溯** | `B§3.3`、`F§2.1`、`T§3.7`、`T§8.7` |

---

### FR-9 `shift doctor`（辅助，但它是产品能否活过一年的关键）

| 项 | 内容 |
|---|---|
| **用户意图** | "在我 hire 之前，告诉我哪里会翻车。" |
| **输入** | `--fix`（只做可自动修的那几项）、`--json` |
| **输出** | 13 行检查表（`#` / check / status / note），失败项给可行动的话；末尾一行汇总（`1 warning · shift will run, but the TUI will truncate columns`）；退出码 0（全 ok 或仅 warn）/ 1（任一 fail） |
| **边界条件** | ① 13 项检查逐项独立，失败不中断：git 版本 ≥2.20 / `core.longpaths` 受支持 / `core.longpaths` 生效 / **Windows 路径预算 ≤200** / `.gitignore` 覆盖 / 无孤儿 worktree / 无残留 supervisor / PATH 上有 harness / **harness 真能无人值守跑完** / `.shift-worktrees` 可写 / 剩余磁盘 >200MB / 终端宽度 ≥80 / rerere 状态；② 第 9 项是**真的跑一次**：临时 git repo + 一句 `Reply with exactly: SHIFT_OK`，120s 超时，命中 `permission\|approve\|interactive\|tty` 就给旗标提示；③ `--fix` 只允许动第 3、5、6、7、13 项（改 git config / 追加 gitignore / prune / 删 pid / 开 rerere），**不许动第 4 项**（移动仓库是人的决定）；④ **必须在 `hire` 之前跑**——`hire` 自己也要复检第 4 项（路径预算）作为早期失败 |
| **失败模式** | 任一 fail → 退 1，且每项 fail 的消息第二行给"怎么办"（`T§7` 错误消息三条硬规则：第一行说发生了什么，第二行说怎么办，不许用 `Error:` 开头，能给具体路径/数字的必须给） |
| **验收** | ① 人为制造 13 种故障各一次（旧 git / longpaths 关 / 路径 216 字符 / gitignore 缺行 / 孤儿 worktree / 死 pid / 无 harness / harness 要权限 / 只读目录 / 磁盘 <200MB / 72 列终端 / rerere 关），每种都有对应的 fail 或 warn；② 第 9 项对需要权限确认的 harness 必须 fail 并给出 `--permission-mode` / `--ask-for-approval` 提示；③ `--fix` 后重跑全 ok（除非该项本身不可修） |
| **追溯** | `B§3.6`（"doctor 必须在 hire 之前检查这些，而不是让用户早上才发现"）、`F§1.1`、`F§3.2`、`T§3.9`、`T§8.2` |

> **FR-9 的一处母版冲突，本文裁决**：母版 §3.6 要求"工位准备"包含 `shareDeps`（依赖符号链接）、`.env` 复制、`PORT_OFFSET` 端口偏移。技术规格（`T§2.1` 无对应字段）与 FAQ（`Q§Q13`：工位不含 `node_modules`/`.env`，端口冲突 shift 不管）都明确不做。
> **裁决**：v0.1 在 doctor 里补齐 **可检测、可行动** 的子集，不做自动符号链接：第 14 项 `worktree deps`（检测主仓有 `node_modules` 且配置要链接 → 提示 `--link-deps` 命令）、第 15 项 `env files`（检测 `.env*` 是否在 `.gitignore` 里，给"复制到工位"的显式命令）、第 16 项 `port conflicts`（检测 `dev`/`serve` 脚本里硬编码端口的个数，给 `PORT_OFFSET` 建议）。**理由**：母版说"缺了这节，产品在真实项目上跑不起来"；而自动 junction/符号链接在 Windows 需要额外权限，属于 v0.2。详细见决策 D-2、D-3。

---

### FR-10 `shift clean`（辅助）

| 项 | 内容 |
|---|---|
| **用户意图** | "把垃圾清掉，但别碰我的交付物和证据。" |
| **输入** | `--worktrees`（**默认 on**）、`--branches`、`--sessions`、`--all`、`--dry-run`、`--yes` |
| **输出** | 一段 4 行摘要（worktrees 删了几个 / branches 保留或删了哪几个 / sessions / 释放了多少空间） |
| **边界条件** | ① 三档分离是核心设计：**worktree 是垃圾**（可重建）、**branch 是交付物**（重建不了，里面有 agent 的 commit）、**session 目录是证据**（报告、日志、成本）——所以默认只删 worktree，让"清理"这个动作不可能造成不可逆损失；② worktree 已失效（仓库被移动过，`.git` 里 `gitdir:` 指向旧路径）时，`rm -rf` + `prune` 兜底也要能工作；③ Windows 上文件被 Defender/编辑器占用 → 重试 3 次（间隔 200ms），仍失败则记为"待清理"并退出 0（不阻塞用户） |
| **失败模式** | 文件占用 → 降级 `rm -rf`，仍失败走 E-CL-1（退 0 + 记待清理） |
| **验收** | ① `--dry-run` 打印会删什么且零副作用；② 默认跑一次，`git branch` 列表不变、`sessions/*/report.json` 仍在、`.shift-worktrees/` 空；③ 移动仓库目录后 `clean` 仍能清掉旧 worktree |
| **追溯** | `B§3.3`、`T§3.10`、`T§5.6`、`T§7` E-CL-1 |

---

### 4.11 功能需求总览

| ID | 命令 | 一句话 | 追溯 |
|---|---|---|---|
| FR-1 | `init` | 建立基线与工位前提 | `B§3.3`、`T§3.1` |
| FR-2 | `hire` | 切分（会诚实失败）+ 建工位 + 生成 brief | `B§3.4`、`B§3.6` |
| FR-3 | `run` | 并发执行 + 硬熔断 + 实时看板 | `B§3.4`、`B§3.3` |
| FR-4 | `ls` | 30 秒回答"谁在干什么" | `B§3.3`、`T§9.2` |
| FR-5 | `logs` | 逐行看一个 worker，不爆内存 | `B§3.3`、`T§9.3` |
| FR-6 | `merge` | 越界驳回 + 测试闸门 + 冲突留给人 | `B§3.4` |
| FR-7 | `report` | review 优先级（病毒物） | `B§3.7`、`B§4.3` |
| FR-8 | `kill` | 跨终端停一个人 | `B§3.3`、`F§2.1` |
| FR-9 | `doctor` | hire 之前把坑挖出来 | `B§3.6`、`T§3.9` |
| FR-10 | `clean` | 分档清理，不可能造成不可逆损失 | `T§3.10` |

---

## 5. 非功能需求

### NFR-1 零运行时依赖（这是硬要求，不是优化）

**定义（可检查）**：`package.json` 的 `dependencies` 必须是 `{}`，CI 有一条断言脚本，非空即 fail（`T§11.1`）。`devDependencies` 可以有（typescript / @types/node / 测试框架）。

**为什么是硬要求，三条，每条都能被验证**

| # | 理由 | 验证方式 |
|---|---|---|
| 1 | **HN 首评的真实杀伤点是"装不起来"，不是"不好用"。** NanoClaw（533 分）第三条评论是 *"Quick Start 的 repo 不存在。Is this a hallucination?"*；Clawdbot（405 分）首评直接贴 npm deprecation 报错、不带任何评论（`F§5.3`）。零依赖 = 把 npm 报错这个失败面从架构上砍掉 | 在干净容器（`node:18.17-slim` / `node:20-slim` / Windows runner）里 `npm i -g` 后 `npm ls --prod --all` 只输出自身 |
| 2 | **冷启动 < 200ms 的必要条件。** `commander` 的 require 链吃 15–30ms，`ink` 拉进 React 直接 +400ms（`T§11.3`），任何一个都顶破 NFR-2 | 移除任意一个依赖后冷启动数字的变化可测 |
| 3 | **信任模型的一部分。** shift 的卖点是"你能审计昨晚在你机器上跑过什么"；一个 200KB 的 CLI 可以被读完全部源码，一个带 40 个传递依赖的 CLI 不行（`T§11.5` 原话："零依赖不是性能优化，是信任模型的一部分"） | 发布包的 `npm ls --all` 树深度 = 1 |

**代价必须诚实记录（三条，写进 README 或 FAQ）**：① 没有现成 TUI 组件，表格/进度条/sparkline 全部自己写（`util/ansi.ts`）；换来的收益是输出**逐字节确定**，能进 CI 快照、能截图当文档。② 自写 glob 不支持 `{a,b}` 与 `[abc]`，`locked` 里出现花括号要报错提示展开。③ 跨平台进程管理自己测，且 Windows 分支"graceful shutdown 做不到"这个事实要写进文档。

`→ B§1（零运行时依赖）、B§4.7 规则 5、F§5.3、T§9.2、T§11`

### NFR-2 冷启动 < 200ms

| 指标 | 目标 | 测量方式 | 违反后果 |
|---|---|---|---|
| `shift --version`（冷启动） | **< 200ms** | `node dist/cli.js --version` wall time，三平台各测 | 视为 bug，不许进 release |
| `shift ls`（100 worker，热缓存） | **< 100ms** | `hyperfine --warmup 3` | 视为 bug |
| `shift ls`（100 worker，冷缓存） | < 250ms | 清 page cache 后测 | 软目标 |
| `shift report`（100 worker） | < 400ms | — | 软目标 |

**为什么 200ms 是产品决策而不是性能洁癖**：shift 的对手是"直接开一个终端跑 claude"。如果 `shift ls` 要 1 秒，用户就不会在"我现在有几个 worker 在跑"这种问题上用它——而那正是这个工具存在的理由（`T§9.2`）。`npx` 的安装体验依赖同一个数字。

**实现约束（五条硬要求，`T§9.2`）**：零依赖 → 无 `require` 解析开销；`tsc` 输出普通 ESM，不用 `ts-node`；顶层不做 IO（`--help`/`--version` 不许 `readFile`）；命令用动态 `import()` 按需加载（`ls` 不加载 `split.ts`）；不许 `existsSync` 链（一次 `readdir` 拿全部信息）。

`→ T§9.1、T§9.2`

### NFR-3 跨平台，Windows 是重点

**平台矩阵（必须全绿）**

| 维度 | macOS | Linux | Windows | 需求 |
|---|---|---|---|---|
| smoke 测试 | ✓ | ✓ | ✓ | 三平台 CI 全跑 `init→hire→run→merge` |
| 路径长度 | 1024 | 4096 | **≈215 字符天花板** | 建目录前检查，超限早期失败 |
| 杀进程树 | `kill(-pid)` | `kill(-pid)` | `taskkill /PID /T /F` | 两条分支都要测 |
| 符号链接 | 原生 | 原生 | 需 Developer Mode/管理员 | 只探测不修改，doctor 警告 |
| 大小写 | 默认不敏感 | 敏感 | 不敏感 | 切分时对 assigned 做小写唯一性检查 |

**Windows 为什么是重点（三条理由，第一条是硬的）**

1. **215 字符是实测出来的硬天花板，而且 `core.longpaths=true` 救不了。** 实测数据（`F§1.1`、`T§8.2(a)`）：212 字符 ok，216 字符 `fatal: '$GIT_DIR' too big`。原因是 worktree 的 `.git` 是一个**文本文件**、内容为绝对路径，不是目录。
   产品后果（每条都要实现）：① `.shift-worktrees/` 默认放**仓库同级**，不进仓库内（同时解决"agent 在主仓 grep 到兄弟工位"）；② `init` 与 `hire` 在**建目录之前**调用 `checkPathBudget`，`≤200` 放行（留 12 字符余量），否则给可行动消息（`268 chars (limit ~215)` + "把仓库移浅一点，如 `C:\code\<repo>`"）；③ `doctor` 第 4 项打印算式 `repoLen + 2 + maxWorkerIdLen = 55 / 200`；④ **不用 `\\?\` 前缀绕过**——那会让 worktree 的绝对路径与 git 记录的路径不一致，后续 `remove`/`prune` 全部对不上，等于把一个清晰错误换成一堆诡异错误。
2. **Windows 的进程管理没有 POSIX 信号**：`detached: true` 会让子进程获得独立且不可撤销的控制台窗口；正确的 `--detach` 是 re-spawn 自己 + `windowsHide`（`F§2.1`）。
3. **这是一个别人不做的市场**：至少三个本地编排器把 Windows 当作"能跑就行"。把 Windows 做成一等目标，是一处不需要喊就成立的差异——只要 `doctor` 的路径预算是真的。

`→ B§3.6、F§1.1、F§2.1、F§1.2、T§8.1、T§8.2、T§8.7`

### NFR-4 状态可被 `cat` 检查

| 契约 | 内容 |
|---|---|
| **全部状态是文本** | `.shift/` 下只有 JSON / NDJSON / 纯文本日志。**没有 SQLite，没有二进制，没有锁文件**（`T§2.5`） |
| **为什么** | 卖点是"你能审计昨晚在你机器上跑过什么"。一个需要专用工具才能读的状态存储，直接违背这个卖点。数据量（100 worker × ~4KB = 400KB）比 SQLite 的启动成本还小，用数据库是纯负债 |
| **可审计的具体动作** | `cat .shift/sessions/*/workers/*/worker.json` 能读；`grep budget.tripped .shift/sessions/*/events.ndjson` 能查到熔断；`tar czf night.tgz .shift/sessions/<sid>` 就是一份完整可回放的证据；用编辑器改一行 `config.json` 立刻生效 |
| **崩溃安全** | 原子写：写 `.tmp-<pid>-<rand>` → `fsync` → `rename`（同卷 rename 原子）。读者容错：`JSON.parse` 失败就当文件不存在，绝不把坏 JSON 抛给 UI（`T§2.6`） |
| **为什么不用文件锁** | 零依赖下没有可靠的跨平台 advisory lock；`open('wx')` 做 lockfile 会在 Ctrl-C 时留下死锁文件，需要额外心跳清理——复杂度换不来正确性。替代方案是"单写入者 + 原子 rename + 读者容错"（`T§2.6`） |

**验收**：① 把任一 session 目录 tar 走后解到另一台机器，`shift ls --session <id>` 与 `report --md` 都能工作；② 手工把一个 `worker.json` 写成非法 JSON，`ls` 正常工作并跳过它；③ 仓库里 `find .shift -name '*.db' -o -name '*.sqlite'` 为空；④ `grep -c '"t":"budget.tripped"' events.ndjson` 在熔断测试里 ≥1。
`→ T§2.5、T§2.6、T§7 E-ST-1`

### NFR-5 诚实边界：它不是沙箱，所有 worktree 共享同一个 `.git`

**这是本文最不许被"优化"掉的一条。** 它同时是产品承诺的收窄和信任的来源（`B§3.5`）。

**shift 只承诺两句话**

1. agent 不会在**代码层面**互相覆盖（每个 worker 一个 worktree，同一文件碰撞在结构上不发生）；
2. 任何**越界改动**都会被丢弃（白名单 + 结构性驳回，不是事后告警）。

**shift 明确不承诺的三件事（每件都要有具体机制解释）**

| 不承诺 | 为什么（具体到机制） |
|---|---|
| **不是安全边界** | 所有 worktree 共享同一个 `.git` 目录。一个 agent 可以写 `.git/hooks/pre-commit`，你下次在主仓 commit 时它**以你的身份**执行。而 guard 比对的是 `git diff --name-only`——**`.git` 永不进 diff，所以结构上看不见**（`B§3.5`） |
| **不是完整开发环境** | 不带 `node_modules`、`.env`；多 worker 会撞端口和 docker；worktree 不隔离网络、不隔离文件系统、不隔离凭据（`B§3.5`、`Q§Q13`） |
| **不隔离进程** | 两个 worker 各自的 worktree 里跑测试，可能抢同一个端口、同一个本地数据库、同一个 Docker daemon。竞品的 VM/容器方案在这一点上是真的更硬（`C§4.8`） |

**这条需求的验收形式（文档字符串存在性 + 词表检查）**

1. README 的 `What worktree is not` 段落**逐字存在**，且含 `.git/hooks/pre-commit` 这个具体例子与"以你的身份执行"这句话；
2. 对外文案（README / 发布帖 / FAQ / 官网）里，**不得把 worktree 描述成 sandbox / 隔离环境 / 安全隔离**；允许的表述只有"变更隔离""工作单元隔离"。检查方式：发布前对 4 份文案做一次关键词扫描（`sandbox`、`安全隔离`、`isolated from your system` 作为卖点出现即驳回）；
3. FAQ 的"它会删我代码吗"必须给出明确答案且与本节一致；
4. `shift doctor` 在检测到 worktree 位置与主仓共享 `.git` 时，**不**打"隔离已启用"这类字眼。

**为什么这条是资产而不是负债**：在一个所有人都在吹"隔离"的市场里，说清"我隔离的到底是什么"，比多一个功能值钱得多（`B§3.5` 原话）。这条也是被 HN 拆掉/没被拆掉的分界线——`Q§附录 B2` 记了三个因为回避关键问题被拆的案例。
`→ B§3.5、C§4.8、C§4.9、Q§Q6、Q§Q7`

### NFR-6 资源与性能（附加，可测）

| 指标 | 目标 | 测量 | 违反 |
|---|---|---|---|
| supervisor 常驻 RSS（8 worker） | < 120MB | 每 60s 采样 `process.memoryUsage().rss` | 视为 bug |
| 日志写入 | **0 缓冲驻留**（200MB 日志 → RSS 增长 < 40MB） | 假 agent 吐 200MB | 视为 bug |
| supervisor CPU（8 worker） | < 3% | 4Hz 重绘 + 0.2Hz 采样 + 0.1Hz git 采样 | 超 5% 说明某个轮询在做 O(n²) |
| `hire 8`（300 文件） | < 3s（含 8 次 worktree add） | — | 软目标 |

`→ T§9.1、T§9.3、T§9.4`

---

## 6. 成功指标

### 6.0 先说一个结构性矛盾，以及我们的选择

README 承诺 **no telemetry, no sign-up**（`R§Contributing`）。这意味着**所有依赖"用户行为上报"的指标都测不了**。
本文的处理方式：只把**能被第三方独立复算**的东西写成指标；测不了的东西降级为"设计目标"（design goal），不许出现在对外数字里。

数据来源只有四种：
- **G** = GitHub 公开数据（releases 下载数、star、fork、issue/PR 文本）
- **P** = 用户自愿公开的运行记录（`14-PUBLIC-DATA-SPEC` 的格式，飞轮的燃料，`B§4.5`）
- **E** = 自己跑的实验数据（Autonomy Cliff，`B§4.2`）
- **W** = 全网可数的公开提及（HN / X / 掘金 / 博客 / 论文）

`→ B§4.5、B§4.8、R§Contributing`

### 6.1 产品指标（工具是否真的被用来完成一次夜班）

| ID | 指标 | 定义/口径 | 目标 `[目标]` | 来源 | 验证方式 | 失败阈值（触发复盘） |
|---|---|---|---|---|---|---|
| P1 | **完整链路完成数** | 有人在公开渠道贴出一次真实 `init→hire→run→merge` 的 `session.json` 或 report 截图 | D+30 ≥ 20 例 | P + W | 人工计数（每条要能指到 URL） | < 8 例 |
| P2 | **切分成功比** | 公开记录中 `hire` 成功 vs 因 `indivisible` 退出的比例 | 成功 ≥ 70% | P | `plan.json` 里 `indivisible` 字段 + 用户贴的终端输出 | < 50%（说明切分对人没用） |
| P3 | **越界率** | 公开记录里出现 `stray` 的 shift 占比 | ≤ 30% | P | `worker.json.strayFiles` 非空计数 | > 30%（触发定位 A3 的证伪） |
| P4 | **误杀报告数** | issue 里"我没越界但被辞退"类报告的累计数 | D+90 ≤ 3 | G | issue 标签 `guard-false-positive` | ≥ 8（说明 guard 判定规则错，要改的是规则不是文案） |
| P5 | **熔断被使用率** | 公开记录里显式传了 `--budget` 的比例 | ≥ 60% | P | 命令行回显 | < 30%（说明"美元上限"不是用户的痛点） |
| P6 | **班次时长分布** | 公开记录里班次时长的 p50 / p90 | p50 ≤ 4h；p90 ≤ 8h | P | `session.json` 的 `startedAt/endedAt` | p90 > 10h（说明用户在拿它当常驻服务用，叙事错位） |

> **P4 是这一组里最重要的指标。** `C§4.9` 已经预判了"越界辞退会误杀，用户会觉得很冤枉，竞品选择警告+让人决定不是懒"。如果 P4 打脸，要改的是白名单的默认粒度与豁免规则，不是把 `stray` 改名成 `warning`。

### 6.2 传播指标（有没有人替我们说）

| ID | 指标 | 定义/口径 | 基准 / 目标 | 来源 | 验证方式 |
|---|---|---|---|---|---|
| M1 | **D+30 star** | GitHub star | `[目标]` 10,000（`B§8`） | G | star 数 |
| M2 | **前 13 天占比** | 前 13 天 star ÷ 最终 star | 基准 27.8%（openless 实测，`B§4.8`）；我们 `[目标]` ≥ 25% | G | 每日 star 快照（发布前就要开始记） |
| M3 | **下载/star 比** | releases 下载 ÷ star | 基准 209:1（openless 实测，`B§4.8`）；`[目标]` 100:1–200:1 | G | releases 计数 |
| M4 | **48–72h 脉冲** | 发布日峰值 → 72h 后回落幅度 | 基准衰减 80%（`B§4.8`）；关键不是峰值，是 72h 后的日增斜率 | G | 每日快照 |
| M5 | **report 截图外流** | 非本账号发布的 `SHIFT REPORT` 截图/文本条数 | D+30 ≥ 15 条 | W | 手工检索（X 搜索 `SHIFT REPORT`、掘金、即刻、Reddit） |
| M6 | **3.5 被引用** | 别处出现 "3.5 hours" / "autonomy cliff" 并指向本项目 | D+90 ≥ 10 条 | W | 检索 + 反向链接 |
| M7 | **HN 首评质量** | 首条评论是否含"装不起来 / 命令不工作"类内容 | 目标：0 条（`F§5.3` 的失败模式） | W | 人工判读，二元结论 |
| M8 | **Show HN 分数** | points / comments | 参照：Paradev Launch HN 108/135、Superset Show HN 96/90、Vibe Kanban 195/132（`C§3.17` 表） | W | HN Algolia |

### 6.3 生态指标（有没有人接着做，这是唯一不会被功能覆盖的东西）

| ID | 指标 | 定义 | 目标 `[目标]` | 来源 | 验证 |
|---|---|---|---|---|---|
| E1 | **第三方 harness preset** | 非 claude/codex/aider/gemini 的 preset PR 合并数 | D+90 ≥ 3 | G | PR 列表 |
| E2 | **他人公开的运行记录** | 不是我们跑的、按 `14-PUBLIC-DATA-SPEC` 格式公开的 session 数 | D+90 ≥ 30 | P | 文件 + 提交者身份 |
| E3 | **被嵌入** | 有项目把 shift 写进自己的脚本/CI/内部工具（能指到 commit 或文件） | D+180 ≥ 2 | G + W | 反链与代码引用 |
| E4 | **数据被复算** | 有人用自己的 30 晚数据复算悬崖曲线并公开结论（不论结论是否支持我们） | D+180 ≥ 1 | W | 公开链接 |
| E5 | **fork 存活率** | fork 后 30 天内仍有 commit 的 fork 占比 | ≥ 5% | G | fork 列表 |

> **E4 是这套指标里唯一真正重要的。** `B§4.5` 的飞轮只有一个条件：用户愿意公开自己的失败数据。如果有人用自己的数据复算了曲线，飞轮就转起来了；如果没人复算，我们只有一堆自己的日志。

### 6.4 反指标（写在这里，防止拿噪声当成功）

| 反指标 | 为什么它是噪声 |
|---|---|
| worker 数上升 | 4 是甜点，8 是灾难（`B§4.1`）。用 16 个 worker 的人不是更好的用户，是更差的用户 |
| 总 token 消耗上升 | 它衡量的是花掉的钱，不是产出 |
| 发布日峰值 | 48–72h 衰减 80%（`B§4.8`）。峰值高只说明标题写得好 |
| star 增速 | 与"有没有人真跑过一整夜"无关。P1 比 M1 重要 |
| 总 merge 行数 | 大 diff 往往意味着 review 带宽被浪费 |

---

## 7. 明确不做的事

从母版 §3.2 扩展。每条给：**不做什么 → 理由 → 谁因此不选我们（可指到竞品）**。这一节的作用是在被问"为什么不加个 X"时有据可依，并且在写代码想加功能时先来这里撞一次墙。

| # | 不做 | 理由 | 谁因此不选 |
|---|---|---|---|
| D1 | **不调用模型 API，不代理请求** | 用你已有的 agent 和已有的 key。一旦代理，就要管计费、限流、provider 差异、隐私——变成另一个产品（`B§3.2`、`R§FAQ`） | 只想刷一张卡、不想管 token 账单的人（`C§4.2`） |
| D2 | **不做任务自动拆解** | v1 让人自己写 prompt。拆解需要知道"任务到底要干什么"，而切分算法只知道文件边界；两者混在一起会产生"看起来分好了但其实分错"的计划（`B§3.2`、`T§4.1.4` 决策 3） | 想让 agent 自己规划 20 步的人（`C§4.3`）：Claude Code `/batch`、Roo Boomerang、OpenHands automations 更合适 |
| D3 | **不做 Web UI / 云端 / 托管** | TUI 就够。云端意味着代码离开你的机器，也意味着要养服务器；一个人运营做不到（`B§3.2`、`B§8`） | 要在手机上看进度、要合盖继续跑的人（`C§4.1`、`C§4.4`） |
| D4 | **不做通用 agent 框架 / MCP server / prompt 市场** | 没有插件运行时、没有 marketplace、没有需要学习的新概念。增加一个扩展点就是增加一类 bug 与一类支持请求（`B§3.2`） | 要"agent 反过来编排 agent"的人（Paradev 有 MCP + skills，`C§3.8`） |
| D5 | **不做沙箱，也不宣称自己是沙箱** | worktree 是变更边界，不是安全边界；所有 worktree 共享同一个 `.git`（`B§3.5`，详见 NFR-5）。把隔离说清楚比多一个功能值钱 | 要真隔离（进程/网络/凭据）的团队：容器或 VM 才是答案（`C§4.8`） |
| D6 | **不做团队协作**（共享看板 / SSO / RBAC / 审计日志 / Slack / Jira / Linear） | 这些是平台功能，需要多用户、多租户、权限模型；一个人维护不了。做了也打不过 GitHub/Cursor/Paradev（`C§3.8`、`C§4.5`） | 任何 3 人以上的团队；任何要走 IT 审批的组织。这一条把天花板钉死在"个人开发者工具"（`C§4.5`） |
| D7 | **不做评测榜，不提交 SWE-bench** | SWE-bench 测的是 harness 对测试集的拟合度，不是工程能力。一旦打了"刷榜"就永远不提交（`B§4.4`、`B§4.4` 红线"自食其言"） | 想要"跑分高"作为采购依据的团队 |
| D8 | **不做遥测、不做账号、不做注册** | 见 §6.0：宁可指标残缺，也不装遥测。装了遥测，`P` 类数据就再也不可信——用户会怀疑我们公开的数据混了自己的上报（`B§4.5` 的"数据来源可以一字不差地交代"） | 需要"使用分析"来做采购决策的组织 |
| D9 | **不做常驻 / 不做 daemon / 不做"agent 自动修 CI"** | 班次是有限批次（见 U1 的产品含义）。常驻行为需要常驻进程、权限、告警、值班——那是另一个产品（`C§3.5`） | 要 agent 盯着失败的 workflow 自己修的人：GitHub Copilot Agent Merge 是原生的（`C§3.5`） |
| D10 | **不自动准备工位环境**（不自动 `npm i`、不自动复制 `.env`、不做 setup hook、不做容器） | 自动装依赖 = 在一个夜班里跑 8 次 `npm i`（磁盘 × 8、时间 × 8、还可能踩到私有 registry 凭据）。v0.1 只做**检测 + 给可执行命令**（FR-9 的 14–16 项），把决定权留给人 | 期望"一键完全就绪"的人：Copilot 的"已发布环境"、Codex Cloud 的 environment 更省事（`C§3.5`、`C§3.3`） |
| D11 | **不做多仓（一个 shift 一个仓库）** | worktree 模型天然是单仓的；多仓要么开多份 shift、要么手工对齐 base commit。做多仓等于自己实现一套跨仓原子合并，收益远小于风险（`C§3.1`） | 要"前端+后端+共享库一次改完"的人：Cursor 多仓 workspace 更省事（`C§3.1`） |
| D12 | **不做"降级为 1 个 worker 继续跑"** | 静默降级是这类工具最致命的失信方式：用户以为并行发生了。切不开就退出 3，并给三条出路（`T§3.2`） | 不想看错误信息的人（他们会在第一次 `indivisible` 时离开——我们接受） |

---

## 8. 风险与假设

按"假设不成立时产品死得多彻底"排序。每条给：**假设 → 若不成立会怎样 → 证伪方法 → kill criteria（什么情况下必须改方向而不是改文案）**。

### H1 · "加 worker 不等于加产出"成立，且拐点真实存在

- **假设内容**：自主小时数存在拐点；超过它以后，同样的 worker 开始改自己写过的东西（`B§2.4`、`B§4.2`）。
- **若不成立**：定位 A1（§1.3）作废。"停止条件"这张牌打不出去，只剩预算、丢弃、报告三条工具价值——那就只是一个功能更少的 Paradev。
- **证伪方法**：30 晚 × 8 档并发，按小时分桶算 merge rate / revert rate（`03-EXPERIMENT-PROTOCOL`）。
- **kill criteria**：曲线**单调上升**且第 4 小时后 merge rate 仍显著高于 revert rate。此时必须做的是：把 `autonomyCeilingHours` 从"默认 3.5"降级为"参考值"，对外主打换成"越界即丢弃 + 报告"，并公开说明"我们预期的拐点没有出现"。**不许**用不同的桶宽重切数据找出一个拐点（`Q§Q30` 已经把这条路堵死）。

### H2 · review 带宽是真正的瓶颈

- **假设内容**：加 worker 不加产出，因为 review 是串行的人类瓶颈；90 commits/天 ≈ 3 小时纯 review（`B§3.7`）。
- **若不成立**：`report` 的"星级 = review 优先级"就没有意义，只剩一个成绩单；B§3.7 的重新定义（"问题不是 agent 不行，是人不行"）传不出去。
- **证伪方法**：P1 记录里问一句"你实际花了多久 review"，或看公开记录里 report 的 `--md` 被使用的情况（`14-PUBLIC-DATA-SPEC` 可以带这个字段）。
- **kill criteria**：多数用户报告"我 20 分钟就看完了 4 个分支"。此时 report 的核心指标要从"值不值得看"改成"哪里需要人介入"。

### H3 · 用户手上已有"没在用的夜间算力"

- **假设内容**：用户已经有订阅或 key，shift 的边际成本是 0（`C§5.6` 第 4 条"本地/无账号/离线"也是同一假设）。
- **若不成立**：shift 变成"为了用它，我还要多买一份订阅"——转化率会塌，因为决策成本从"装一个 CLI"变成"再开一笔支出"。
- **证伪方法**：P1 记录里的 harness 分布；issue 里出现"我为了试 shift 开了个 API key"。
- **kill criteria**：D+30 的 P1 里有 > 50% 的人是从"没有订阅"变成"为此开了订阅"。此时必须把 README 的第一段改成"先确认你已有订阅"，并考虑 `doctor` 增加 subscription 检查。

### H4 · worktree 能干掉 90% 的失败场景

- **假设内容**：本地并行最主要的失败是"两个 agent 改同一文件互相覆盖"，worktree 从结构上消灭它（`B§3.5`）。
- **若不成立**（真实失败是环境冲突：端口、数据库、Docker、凭据）：shift 的实际效果接近零，用户会发现"文件隔离了但环境没隔离"然后回到云 VM 或 OpenHands 的容器（`C§4.8` 的预判）。
- **证伪方法**：issue 与公开记录里"跑不通"的归因分布；`F§11` 待核实第 7 项。
- **kill criteria**：P1 记录里 > 40% 的失败归因是环境（端口/DB/依赖缺失）而不是代码冲突。此时优先级要变：`doctor` 的 14–16 项（FR-9）从"检测"升级为"一键修复"，端口偏移必须真做。

### H5 · "越界即丢弃"的误杀率可以忍

- **假设内容**：用户愿意接受"一条合法但跨界的改动被整条丢掉"，因为换来的是不需要逐个核对 diff（`B§3.4`）。
- **若不成立**：用户会关掉 guard 或干脆不用 shift。`C§4.9` 的判断是"竞品选择警告+让人决定不是懒，是因为丢弃用户的工作是很痛的 UX 决策"。
- **证伪方法**：P3（越界率）、P4（误杀报告数）、issue 标签 `guard-false-positive`。
- **kill criteria**：P4 ≥ 8 或出现"被辞退的 branch 里有我真正想要的东西"这类报告 ≥ 3 次。此时要改的是**白名单粒度与豁免规则**（例如给"新建 shared util"一个显式豁免通道），并把 `--keep-branch` 的默认可见性提高。**不许**把 `stray` 改名叫 `warning` 糊过去。

### H6 · 名字与分发路径成立

- **假设内容**：`shift` 这个名字可以用，`npx shift init` 可以在发布当天真的执行到我们的代码。
- **已核实的事实（这条假设已经部分不成立）**：npm 上的 `shift` 包**已被占用**——`shift@0.1.8`，描述 "Template framework"（`[实测]` 2026-12-01 查询 npm registry）。也就是说用户敲 `npx shift init` 会装到另一个包。同时 `shiftwork@0.3.0`（2026-05-10 发布）的自我描述是 *"autonomous agents working in shifts — a fresh context per ticket, model handoff on budgets and provider limits (pi, Claude Code, Codex, OpenCode)"*——**同一个名字意象 + 同一个预算叙事**。
- **若不成立会怎样**：`F§5.3` 的死法（NanoClaw 533 分第三条评论 *"Quick Start 的 repo 不存在。Is this a hallucination?"*）会在我们的首评里重演；而且 HN 读者会先搜到 `shiftwork`。
- **处理（发布前必须闭合，见里程碑 M0）**：① 主命令改为 scope 包（`@shift-run/cli` 在 npm 上 404，可注册 `[实测]`），README 第一行改成 `npx @shift-run/cli init`；② 保留一个无 scope 的别名包做跳转（若抢得到）；③ 在 README 顶部一行说明与 `shiftwork` 无关；④ 域名与 GitHub org 同步占坑。
- **kill criteria**：若 `@shift-run` scope 也被占，则改名（母版 §1 已列备选 `flock` / `foreman` / `nightshift`，注意 `crew`/`swarm` 已被占）。

### H7 · 竞品窗口 ≥ 6 个月

- **假设内容**：Anthropic 的 `agent view` 在 0–6 个月内不会转正，也不会加"单会话美元上限"（`B§5.6`、`C§6`）。
- **已核实的部分**：`claude --worktree` 确实存在且很完整——默认落 `.claude/worktrees/<name>/`、分支名 `worktree-<name>`、有 `.worktreeinclude` 把 gitignore 的文件（例如 `.env`）带进每个新 worktree、有对"跑出 worktree"的强制检查（文档锚点 `how-claude-code-enforces-isolation`）、subagent 支持 `isolation: worktree`（`[实测]` 2026-12-01 抓取 `code.claude.com/docs/en/worktrees.md`）。**这意味着母版 §3.6 里"`.env` 不进工位"这条痛点，Anthropic 已经给了部分解药，shift 的工位准备不再独有。**
- **若不成立**（提前转正 + 加 per-session budget）：shift 只剩"跨 harness 中立 + 越界丢弃"两条，且第二条是它们结构性不愿做的（`C§6` 表格最后一行）。
- **证伪观察点**：`agent-teams` 文档去掉 "disabled by default" 字样；settings 出现 per-session budget 键。
- **kill criteria**：不是改文案，而是**提前发布**。数据资产不会被功能覆盖，但窗口关掉之后 3.5 这个数字就没人关心了。所以 D-30 的实验开跑日是不可协商的（见 §9）。

### H8 · 一个人 + 一个 GPT 能在 12/05 到 D-30 之间交付可跑的 v0.1

- **假设内容**：只有一个人运营（`B§8`），代码由 GPT 按 `06-GPT-TASKS.md` 写，v0.1 能在实验开跑前就绪。
- **若不成立**：实验窗口被压缩 → 30 个夜晚跑不完 → D-0 没有数据 → 发布变成"又一个并行编排器"，H7 的窗口也一起丢掉。
- **证伪方法**：里程碑 M1–M5 的退出条件（§9）逐条打勾；每周检查一次"还剩几个必须项"。
- **kill criteria**：M3（runner + 熔断）延期超过 7 天。此时必须砍范围：**先砍 `logs --follow`、`--resume`、`clean --sessions`，不许砍熔断、guard、report**（后三者是定位的全部）。

### H9 · 用户愿意公开自己的失败数据

- **假设内容**：飞轮只有一个条件——用户愿意把失败数据公开（`B§4.5`）。
- **若不成立**：不是一个闭环，只是一个工具；M5/M6 掉到 0，E2/E4 掉到 0，`report` 再好看也只是本地的一屏。
- **证伪方法**：E2（他人公开的运行记录条数）；发布后前 2 周的 issue 里有没有人贴 `session.json`。
- **kill criteria**：D+30 < 5 条他人公开记录。此时要改的是 `report --md` 的默认行为（让它默认产出一个"可以直接贴、已脱敏"的文件），而不是加一个新功能。

### H10 · Windows 用户占比值得优先

- **假设内容**：把 Windows 做成一等目标（NFR-3）的投入产出比是正的。
- **若不成立**：我们在一个没人做的市场上花了 20% 的工程预算，换来的是 3% 的用户。
- **证伪方法**：releases 下载的操作系统分布（GitHub 能按 asset 名字区分：如果我们发布 `shift-win-x64.zip` 就能数）；issue 里 Windows 相关标签的数量。
- **kill criteria**：D+90 下载里 Windows 占比 < 5%。此时 Windows 降级为"best effort"，但 `doctor` 的路径预算检查不许删——它是防止"跑到一半才发现"的最后一道闸。

### 8.1 一条不属于风险登记的红线（它是禁令，不是概率）

`B§4.4` 记了三条会死的红线：树敌数 > 交付速度（Rome）、指标被审计后撑不住（Bun）、自食其言（Deno 后来支持 `npm:`，唯一不可修复的损伤）。
对应到 shift 的三条具体禁令：
1. 一次只打一个靶，只打工具/架构/行为，永不点名个人；
2. 发布的所有数字必须能在用户自己的机器上复现，且必须同时公布 p99、冷启动、以及我们自己哪一段是负收益（`00-INDEX` 三条纪律之二）；
3. **打了"刷榜"就永远不提交 SWE-bench**（D7）。

---

## 9. 里程碑（对齐 2026-12-05）

### 9.1 时间轴

```
2026-12-01 ─── 12-04   M0  文档与命名冻结（本文 + 02 + 包名决策）
2026-12-05 ─── 12-11   M1  骨架可用：CLI / config / init / doctor
2026-12-12 ─── 12-20   M2  切分与守卫：split / guard / worktree / hire
2026-12-21 ─── 12-31   M3  执行与熔断：runner / telemetry / budget / kill / resume
2027-01-01 ─── 01-10   M4  交付物：merge / report / clean / TUI
2027-01-11 ─── 01-20   M5  Windows + 首跑体验 + 素材
        D-30           M6  Autonomy Cliff 开跑（30 个夜晚，每晚播报一条）
        D-0            M7  Show HN + GitHub 同日发
        D+30               10k star 目标
```

> 日期锚定在 **2026-12-05**（用户 GPT 订阅可用、代码实现开始，`B§8`）。D-30 / D-0 是相对日；M6 的**绝对日期由 M5 的退出条件决定**，不由日历决定——实验开跑的前提是 v0.1 能在真实仓库上跑完整夜班，跑不了就推迟 D-0，不许拿半成品去跑实验（数据一旦脏，`B§4.5` 的"可复现"承诺就作废）。

### 9.2 每个里程碑的退出条件（可打勾，不许"差不多"）

| # | 里程碑 | 交付物 | 退出条件（全部满足才进下一个） | 依赖/风险 |
|---|---|---|---|---|
| **M0** | 文档与命名冻结 | 本文冻结；`01`/`02` 冲突表；包名与 scope 决策 | ① 需求 ID 冻结（§4 的 FR-1..FR-10 + NFR-1..6）；② `@shift-run/cli` 已注册或已确认可用；③ README 第一行命令改成可执行的那一条（H6）；④ 域名/GitHub org 占坑 | H6 已经部分不成立，必须先解决 |
| **M1** | 骨架可用 | `cli.ts` + `parseArgs` 子命令分发 + `init` + `doctor`（13 项） | ① 干净机器 `init` 全绿并打印 8 行摘要；② `doctor` 13 项在三平台各有一次真实运行记录；③ 第 9 项探针能对"需要权限确认"的 harness 报 fail；④ `--version` 冷启动 < 200ms（NFR-2） | 探针是 M1 最难的一项，`F§3.2` 已证明旗标会变 |
| **M2** | 切分与守卫 | `split.ts` + `guard.ts` + `worktree.ts` + `hire` | ① `planSplit` 表驱动测试全过（含确定性 `deepEqual`、`imbalance < 0.35`）；② 四种 `indivisible` 原因码各一条测试 + 逐字文案；③ `guard` 的 11 条边界用例 100% 覆盖（含"改同目录未分配文件"这条参考实现会放过的 bug）；④ `hire 8` < 3s；⑤ 对 `add` 禁用 `--force` 有测试断言 | `F§1.2`：`--force` 会静默共用 branch = 数据损坏，这是本里程碑的头号地雷 |
| **M3** | 执行与熔断 | `runner.ts` + `Semaphore` + `telemetry.ts` + `BudgetFuse` + `kill` + `--resume` | ① 假 agent 集成测试（不 mock spawn）全过；② `--budget 1` 必然超支 → 退 4，`events.ndjson` 有 `budget.tripped`，branch 全留；③ 200MB 日志 → RSS 增长 < 40MB；④ 8 worker RSS < 120MB；⑤ Ctrl-C 后 resume 迁移表 6 行行为正确；⑥ Windows 三层进程链被 `/T /F` 杀干净 | H8 的最大风险在这：延期 > 7 天就砍范围（先砍 `logs -f`/`resume`） |
| **M4** | 交付物 | `merge` + `report` + `clean` + TUI | ① rerere 双趟测试通过（`F§1.3` 的退出码陷阱）；② 冲突输出含两条可复制命令；③ `report` 同 fixture 两次输出 SHA-256 相同；④ 星级公式 4 个边界用例；⑤ 默认 `clean` 后 branch 与 sessions 都在；⑥ TUI 在 72 列终端下的降级行为符合预期 | `report` 是病毒物，文案不许在这一阶段临时"优化"（FR-7 边界 4） |
| **M5** | Windows + 首跑 + 素材 | 三平台 smoke 全绿；干净机器首跑脚本；README/GIF/首评素材 | ① 三平台 `init→hire→run→merge` 各一次真实记录；② Windows 216 字符路径必须给 E-WT-2 的可行动消息（不是 git 原文）；③ **干净机器上首评里那一条命令真的能跑通，并打印出我们声称它打印的东西**（`B§4.7` 规则 5）；④ 42 秒 demo 的分镜脚本就位（`12-DEMO-SPEC`）| `F§5.3`：HN 首评的真实杀伤点是"装不起来"，这一条比任何文案重要 |
| **M6** | D-30 · 实验开跑 | 30 晚 × 8 档并发的原始日志；每晚一条播报 | ① M5 全绿；② 实验协议与统计方法**在开跑前**公开定稿（`B§4.2`、`Q§Q30`）；③ 桶宽、merge/revert 判定、任务集、仓库哈希全部冻结并公布；④ 第一晚数据落盘且可复算 | 开跑后中途改协议 = 数据作废；`Q§Q30` 已经点明"桶内相关、模型漂移、方差大"三个软处，唯一的应对是原始时间戳全公开 |
| **M7** | D-0 · 发布 | Show HN + GitHub 同日；04 全渠道文案 | ① 30 晚数据公开（不论结论）；② `14-PUBLIC-DATA-SPEC` 的脱敏格式可用；③ 发布窗口 6 小时内完成主帖（`F§4.3`）；④ X 主帖不含链接（`F§4.1`）；⑤ HN 正文与首评**人手写**（`F§5.1` 禁止生成文本） | `B§4.7` 八条硬规则逐条打勾 |

### 9.3 里程碑与需求的映射（哪些需求必须早到，哪些可以晚到）

| 需求 | 最晚里程碑 | 理由 |
|---|---|---|
| NFR-1 零依赖 | M1 | 后期再补 = 重写 CLI 层与 TUI |
| NFR-2 冷启动 | M1 | 同上，且它决定 `npx` 体验 |
| FR-1 `init` / FR-9 `doctor` | M1 | doctor 是"不让用户早上才发现"的唯一闸门 |
| FR-2 `hire` / FR-3 熔断 / FR-6 `merge` | M3 | 定位的三根柱子，一个都晚不得 |
| FR-7 `report` | M4 | 病毒物，但不阻塞实验（实验只需要 `report.json` 的字段） |
| NFR-3 Windows | M5 | 可以在功能冻结后集中打 |
| FR-5 `logs --follow` | M4 | 可砍（见 H8 kill criteria） |

---

## 附录 A · 追溯矩阵

| 需求 | 母版 | 补充出处 | 验证形式 |
|---|---|---|---|
| 定位一句话 / 电梯陈述 | `B§2.4`、`B§5.4` | `C§5.2` | 与母版原文逐句对照（不许出现"提升效率"类表述） |
| 定位可证伪 A1 | `B§2.4`、`B§4.2` | `Q§Q30` | 实验数据 |
| 定位可证伪 A2 | `C§5.2`、`C§6` | `F§3.1` | 竞品观察点 |
| 定位可证伪 A3 | `B§3.5`、`C§4.9` | — | P3 / P4 指标 |
| U1 独立开发者 | `B§2.1`、`B§3.4`、`B§3.7` | `C§3.7`、`C§4.1`、`C§4.4`、`C§3.13` | 用户访谈（3 人）+ P1 |
| U2 开源 maintainer | `B§3.4`、`B§3.7` | `C§3.4`、`C§3.5` | 同上 |
| U3 技术负责人 | `B§3.7`、`B§4.3` | `C§4.5`、`C§4.6` | 同上 |
| U0 不服务三类人 | `B§3.2` | `C§3.7`、`C§4.1`、`C§4.3` | 文档存在性 |
| S1 周五夜班 | `B§3.4`、`B§4.3` | `T§3`、`T§4.4`、`T§4.6`、`F§1.1`、`F§2.1` | 端到端集成测试 |
| S2 四个测试任务 | `B§3.4`、`B§3.7` | `T§3.8`、`T§4.1.4` | 集成 + report fixture |
| S3 一个人的团队 | `B§3.7`、`B§5.2` | `C§3.7`、`T§4.4` | 手工跑三次并留记录 |
| FR-1 `init` | `B§3.3`、`B§3.6` | `T§3.1` | 三平台 smoke |
| FR-2 `hire` | `B§3.4` | `T§4.1`、`T§8.3`、`F§1.2` | 表驱动 + 文案 |
| FR-3 `run` | `B§3.4`、`B§3.3` | `T§3.3`、`T§4.4`、`F§2.1` | 假 agent 集成 |
| FR-4 `ls` | `B§3.3` | `T§3.4`、`T§9.1` | hyperfine |
| FR-5 `logs` | `B§3.3` | `T§3.5`、`T§9.3` | 大日志测试 |
| FR-6 `merge` | `B§3.4` | `T§4.6`、`F§1.3` | rerere 双趟 |
| FR-7 `report` | `B§3.7`、`B§4.3` | `T§3.8` | 字节一致 + 星级单测 |
| FR-8 `kill` | `B§3.3` | `T§3.7`、`T§8.7`、`F§2.1` | 跨终端 + 三层进程链 |
| FR-9 `doctor` | `B§3.6` | `T§3.9`、`F§1.1`、`F§3.2` | 13+3 种故障注入 |
| FR-10 `clean` | `B§3.3` | `T§3.10` | 三档分离断言 |
| NFR-1 零依赖 | `B§1`、`B§4.7#5` | `T§11`、`F§5.3` | CI 断言 + `npm ls` |
| NFR-2 冷启动 | — | `T§9.1`、`T§9.2` | hyperfine |
| NFR-3 Windows | `B§3.6` | `F§1.1`、`F§2.1`、`T§8.1`、`T§8.2` | 三平台 smoke + 216 字符用例 |
| NFR-4 可 cat | `B§3.5`（信任来源） | `T§2.5`、`T§2.6` | tar 回放 + 损坏注入 |
| NFR-5 不是沙箱 | `B§3.5` | `C§4.8`、`Q§Q6`、`Q§Q7` | 文档存在性 + 词表扫描 |
| NFR-6 资源 | — | `T§9.1`、`T§9.3`、`T§9.4` | 采样 |
| 指标 P1–P6 | `B§3.7`、`B§4.5` | — | 见 §6.1 每行 |
| 指标 M1–M8 | `B§4.8`、`B§8` | `F§4`、`F§5`、`C§3.17` | 见 §6.2 每行 |
| 指标 E1–E5 | `B§4.5` | — | 见 §6.3 每行 |
| D1–D12 不做 | `B§3.2` | `C§4`、`C§5.5` | 逐条理由 |
| H1–H10 风险 | `B§2.4`、`B§4.2`、`B§4.4`、`B§5.6`、`B§8` | `C§4.9`、`C§6`、`F§5.3` | kill criteria |
| 里程碑 M0–M7 | `B§8` | `B§4.7`、`Q§Q30` | 退出条件 |

---

## 附录 B · 数据来源与抓取记录

### B.1 本文引用的竞品/官方数据（全部 2026-12-01）

| 事实 | 来源 | 取到什么 | 状态 |
|---|---|---|---|
| Paradev 定价：Free $0 / Pro $20（年付 $16，$192/年）/ Team $60（年付 $54，$648/年）/ Ultra $200 | `https://paradev.com/pricing` | 页面正文含 "Pro … $20 $16 per user/month $192 per user, billed yearly"、"Team … $60 $54"、"Ultra … $200 per user/month" | `[实测]` 今日抓取 |
| Paradev 云容量按 GB-hours 计费，$0.06/GB-hour | 同上 | "Extra GB-hours, bought as needed $0.06 per GB-hour"；环境数 5 / 10 / Custom | `[实测]` 今日抓取（**与 `11-COMPETITORS.md` §3.8 的"150 云小时/seat/月"口径不一致**，那一条标 `[待核实]`，发布前必须重核） |
| `claude --worktree`：默认 `.claude/worktrees/<name>/`、分支 `worktree-<name>`、`.worktreeinclude` 把 gitignore 的文件带进新 worktree、对"跑出 worktree"有强制检查（锚点 `how-claude-code-enforces-isolation`）、subagent `isolation: worktree` | `https://code.claude.com/docs/en/worktrees.md` | 文档正文（45,828 字节） | `[实测]` 今日抓取 |
| `--max-budget-usd` 官方自陈会超支 | `https://code.claude.com/docs/en/cli-reference.md` | "Stop the run once estimated spend on API calls reaches this amount (print mode only). Claude Code checks the cap against its client-side cost estimate … **Spend can pass the cap, so leave headroom**"；另注 "cap-enforcement behaviors require Claude Code v2.1.217 or later" | `[实测]` 今日抓取（**母版 `B§2.4` 的引用成立**） |
| npm 包名 `shift` 已被占用 | `https://registry.npmjs.org/shift` | `shift@0.1.8`，description "Template framework" | `[实测]` 今日查询 → **H6 已部分不成立** |
| npm 包名 `shift-dev` / `shift-cli` 已被占用；`@shift-run/cli` / `shifthq` 可用 | `https://registry.npmjs.org/<name>` | `shift-dev@0.0.1`（"Shift Bot"）、`shift-cli@0.2.4`（"ShiftJS CLI Tool"）、`@shift-run/cli` 404、`shifthq` 404 | `[实测]` 今日查询 → M0 的决策依据 |
| `shiftwork@0.3.0`（2026-05-10）存在且叙事重叠 | `https://registry.npmjs.org/shiftwork` | "autonomous agents working in shifts — a fresh context per ticket, model handoff on budgets and provider limits (pi, Claude Code, Codex, OpenCode)" | `[实测]` 今日查询 → 写进 H6 |
| 其余竞品数字（Cursor/Devin/Codex/Jules/Copilot/Claude/OpenHands/Aider/Cline/Roo/Goose/SWE-agent/Claude Squad/Conductor、HN 热度） | `11-COMPETITORS.md` §2 与 §7（同日查询，逐条带 URL） | 见该文件 | 沿用，未逐条重新抓取 |

### B.2 实测事实（来自 `15-FIELD-NOTES.md`，本文不重新验证）

| 事实 | 出处 |
|---|---|
| Windows worktree 路径：212 字符 ok，216 字符 `fatal: '$GIT_DIR' too big`，`core.longpaths=true` 无效 | `F§1.1`、`T§8.2(a)` |
| `git worktree add --force` 在分支被占用时 exit 0 且无警告 → 两个 worktree 共用一条 branch | `F§1.2` |
| rerere 已解决但 `git merge` 仍 exit 1，而 `diff-filter=U` 已空 | `F§1.3` |
| Windows 无 POSIX 信号；`detached: true` 会开出不可撤销的控制台；必须 `taskkill /PID /T /F` | `F§2.1` |
| `codex exec --full-auto` 已不存在 | `F§3.2` |
| `aider --yes` 在源码里不存在，只有 `--yes-always`；官方文档写错 | `F§3.3` |
| 1000 条高分 Show HN 词法统计：含时间跨度 1.35×、含金额 1.26×、破折号 0.92×、`open-source` 0.96× | `F§5.2` |
| HN 首评的真实杀伤点是"装不起来"（NanoClaw 533 分 / Clawdbot 405 分） | `F§5.3` |
| X `Post: Create` $0.015 vs `Post: Create (with URL)` $0.200（13.3×）；可见度每 6 小时减半 | `F§4.1`、`F§4.3` |
| 下载/star 209:1、前 13 天占 27.8%、48–72h 衰减 80%、盲测 52% | `B§4.8` |
| `f§11` 待核实第 7 项：Windows `taskkill /T` 能否杀掉 agent → shell → tool 三层树 | `F§11`（**M3 前必须解决**） |

### B.3 明确未核实的数字（不许在文案里出现）

| 数字 | 为什么没核实 |
|---|---|
| ChatGPT / Google AI 订阅金额 | 官方页为客户端渲染，HTML 内无价格文本（`11-COMPETITORS.md` §7 抓取失败清单） |
| Conductor 定价 | 站点 403（Cloudflare） |
| Paradev 是否有美元级预算熔断 | 文档未提及，`[未能核实]` |
| Cursor 超额请求单价 / Copilot 单次 agent 会话的 credit 数 | 官方未公布 |
| Paradev 云容量的"小时"口径 | 今日页面是 `$0.06/GB-hour`，与旧记录的时间口径不同（见 B.1 第 2 行） |

---

## 附录 C · 待决策清单（发布前必须闭合）

| ID | 决策 | 选项 | 建议 | 影响面 | 到期 |
|---|---|---|---|---|---|
| **D-0** | npm 包名与首行命令 | ① `npx @shift-run/cli init` ② 抢一个无 scope 别名做跳转 ③ 改名 | ①+② | README 第一行、所有发布文案、H6 | M0 |
| **D-1** | N 句独立 prompt 要不要进 v0.1 | ① 只支持单句（现状）② `--task-file` 支持 N 段用 `---` 分隔 | ①（v0.1），② 放 v0.2 并在此写清摩擦 | FR-2、S2 的叙事、母版 §3.2 的"N 个 prompt"表述 | M2 前 |
| **D-2** | `shareDeps` / `.env` / `PORT_OFFSET` 做多少 | ① 只做 doctor 检测（FR-9 的 14–16 项）② 做自动符号链接/junction ③ 完全不做 | ①（v0.1）；② 需先在 Windows 上实测 junction 权限 | 母版 §3.6 vs `T§5.9`/`Q§Q13` 的冲突、S1 的失败点 | M1（doctor 范围） |
| **D-3** | 端口冲突的定位 | ① 产品不管，只警告 ② 注入 `PORT_OFFSET` ③ 推荐 `locked` 外部化 | ①+③ | S1/S3 的失败叙事、H4 的 kill criteria | M2 |
| **D-4** | 是否公开 `report --md` 的默认脱敏产物 | ① 默认生成且默认脱敏 ② 需要显式 `--publish` | ①（`B§4.5` 的飞轮只有一个条件） | H9、E2、14-PUBLIC-DATA-SPEC | M4 |
| **D-5** | `autonomyCeilingHours` 默认 3.5 的依据强度 | ① 直接默认 3.5 ② 默认值写成 `null`，只在 report 里对比 ③ 实验前临时用 4 | 若 H1 的 kill criteria 触发，则改 ② | 定位 A1、report 的自主性行 | M6 之后复盘 |
| **D-6** | Windows 是否单独发 zip asset | ① 是（能数出 Windows 下载占比）② 只发 npm | ①（H10 需要这个数） | H10 的证伪方法 | M5 |
| **D-7** | 多个 session 并行时的寻址方式 | ① 维持现状（`--session` 必填/缺省最新）② `ls` 里给 session 短别名 ③ 允许 `--session` 接受前缀匹配 | ①（v0.1，配一条明确提示），② 放 v0.2 | S3 的 15:00 与 16:40 两步、`merge`/`kill`/`logs` 的可用性；三条线并行是 U1 的进阶用法，寻址摩擦会直接吃掉"一个人的团队"叙事 | M3（`merge` 之前） |

---

## 附录 D · 本 PRD 与上游文档的三处已知冲突及裁决

| # | 冲突 | 上游两方 | 本文裁决 | 依据 |
|---|---|---|---|---|
| 1 | 一次 shift 吃几句 prompt | `B§3.2`："第一版让人自己写 N 个 prompt" vs `T§3.2`：`--task` 是单个字符串 | v0.1 = 单句任务 + N 份特化 brief；N 句独立 prompt 列为 v0.2（决策 D-1）。**对外文案统一用"一句任务 + N 个互不重叠的工作单元"**，不用"N 个 prompt" | 实现权威优先，但要在文案上保持诚实（`B§3.6` 的语调） |
| 2 | 工位准备做多少 | `B§3.6` 要求 shareDeps / `.env` 复制 / `PORT_OFFSET` vs `T§2.1` 无字段、`Q§Q13` 与 `Q§弱点 3` 明确不做 | doctor 检测三项（FR-9 的 14–16），不做自动修复（决策 D-2、D-3） | 母版说"缺了这节跑不起来"，但自动 junction 需 Windows 实测；先保证"早上不会才发现" |
| 3 | `.env` 痛点是否仍独有 | `B§3.6` 把"`.env` 不进工位"当痛点 vs Anthropic 已有 `.worktreeinclude`（今日抓取核实） | 保留这条痛点，但**不许再声称是 shift 独有**；对外表述改为"shift 会检测并告诉你哪几个文件没带过来" | `B§5.2`：文案只能碰三条差异化，工位准备不在其中 |

---

*文档结束。任何子代理写 03/06/07/08/12/13/14 时，需求编号与本文保持一致；本文与母版冲突时以母版为准，并把冲突记进附录 D。*
