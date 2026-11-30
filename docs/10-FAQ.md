# shift · FAQ（预判 30 问）

> **用途**：HN / Reddit / X 发布当天的应答手册。每条回答都是一次可以被截图的公开表态。
> **事实来源**：`docs/_CORE-BRIEF.md`（母版）+ 本仓库 `src/` + `docs/02-TECH-SPEC.md` + HN 真实评论。三类都没有的写 `[未能核实]`，不许估。
> **语气纪律**（违反即重写）：先承认对方对的部分（"是的，而且…"）；给数字；不防御；不出现 `更好 / 更强大 / 更灵活 / blazingly fast / seamless / revolutionary / 颠覆 / 王炸 / 封神`。
> **概率标记**：高 = 首发 24 小时内一定被问；中 = 会在评论区出现两三次；低 = 只在有人刻意找茬时出现。

---

## 如果只有一个问题，读这一条

**Q1 · "这不就是 git worktree 加几个 shell 脚本吗？我 20 行就能拼出来。"**

是的，而且 worktree 是 git 自带的一条命令，隔离这件事不是 shift 发明的。如果你只在一个下午并行改两个目录，写脚本是对的。

但 20 行脚本里真正写不完的是三件事：切分失败时**明确拒绝**（`not enough assignable files: 3 file(s) for 4 workers`，`src/core/split.ts`）；合并前把每条 diff 逐文件对照白名单，越界**整条分支丢弃**（`changed 3 file(s) outside assignment`，`src/core/guard.ts`）；以及到点**冻结**（`--budget 12`、`limitMinutes 480`）。脚本能开四个 worktree；它不会回答"谁越界了、这条要不要留、昨晚花了多少"。

如果你只能再读一条，读 **Q6**——那是这套隔离真正漏的地方，也是我们最不想被问到的一条。

---

## 组 1 · "这不就是…吗"

> **共同焦虑**：这东西是不是一个我半小时就能拼出来的薄壳，值不值得占用我的注意力。

### Q1 · 这不就是 git worktree 加几个 shell 脚本吗？（置顶，完整答案在本文件开头）

**被问到的概率：高**

完整回答见本文件开头"如果只有一个问题"：三条脚本写不完的事——拒绝切分、按白名单丢弃整条分支、到点冻结。

### Q2 · 这不就是 tmux 开四个终端吗？

**被问到的概率：高**

是，终端层没做得比 tmux 多：不接管 TUI、不做 multiplex、日志就是磁盘上的文本。差别全部出现在你不在场的那六小时。HN 上有人问得更直接（Conductor 发布帖）：*"Looks cool, but I don't quite get it? What happens if I just open a new terminal window and start Claude in that?"*（`item?id=44627533`）。tmux 里没人回答"worker-3 在改哪个文件"，shift 有 `.shift/sessions/<id>/workers/worker-3/worker.json`；tmux 不会在 03:40 因为钱到顶而停手；也不会在早上告诉你 worker-3 越界三次、已被辞退。如果你整晚都在屏幕前，tmux 够用。

### Q3 · 这不就是 Cursor Background Agents / Codex cloud 吗？

**被问到的概率：高**

重叠的部分是"你睡觉时有人写代码"，这不是差异。差异有三条，都可以查：代码留在你的磁盘上（他们在 VM 里）、用你已有的 key 和订阅（他们计自己的费）、MIT 且零运行时依赖（`src/` 共 1,322 行 TypeScript；`grep -rnE 'https?://|fetch\(|node:(net|http|https)' src/` 返回空——全目录里唯一带网络意味的词是注释里的 `telemetry`）。还有一条更实际：Cursor 的 agent 只在 Cursor 里跑；shift 同一晚可以驱动 `claude`、`codex`、`aider`、`gemini` 里任意一个，`agent.kind` 改一行。反过来说清楚：需要云端并行五十个、需要手机上看进度，shift 不是那个东西。

→ 详见 `docs/11-COMPETITORS.md`

### Q4 · 这不就是 Anthropic 的 subagents 吗？

**被问到的概率：高**

不是同一层，方向甚至是相反的。subagent 是"一个会话内部"派活：共享一份上下文、一个 checkout、一个 compaction 事件。Claude Code 的用户把后果命名为 "compaction amnesia"——issue #69905 里写着压缩后它把自己早先的改动读成 *"someone else's work"*。shift 的 worker 是独立进程、独立 worktree、独立分支，上下文不共享，所以一次压缩不会污染另一个工位的判断；代价是它们互相不知道对方存在，这正是文件白名单必须存在的原因。一句话：subagent 解决"上下文太挤"，shift 解决"会话之外没人调度"。

→ 详见 `docs/01-PRD.md` §1

### Q5 · 这不就是 CI 并行跑测试吗？

**被问到的概率：中**

CI 并行的是"同一份代码的多个检查"，所有 job 看同一个 commit，产出是 pass/fail，job 从不写回仓库——所以 CI 世界里根本没有"越界"这个概念。shift 并行的是多份互相冲突的候选改动，产出是"要不要合并的分支"。真正重叠的只有最后一步闸门：`shift merge` 会先跑你的 `testCommand` 再 `git merge --no-ff`，这一步和 CI 是同一个机制，我们不假装它不同。区别在于顺序：CI 是"合进去之后验证"，shift 是"验证通过才允许合"。

---

## 组 2 · 安全与信任

> **共同焦虑**：我把一个能在无人值守状态下执行的进程放进了我的仓库。它到底是"帮我干活"还是"持有我的写权限"。

### Q6 · 它会删我代码吗？

**被问到的概率：高**（本文件最难的一条）

会，两处。第一，无人值守要放开权限：`claude` 用 `--permission-mode bypassPermissions`、`gemini` 用 `--approval-mode yolo`，`git reset --hard` 只靠 brief 第 4 条口头禁止。第二，工位共享同一个 `.git`，agent 可以写 `.git/hooks/pre-commit`，你下次在主仓 commit 时它以**你**的身份执行；而 guard 比对的是 `git diff --name-only`，`.git` 永不进 diff。HN 上有人把这条写全了：*"…drop a file in the .git it can already write to. Next time you commit, that runs on your machine as you."*（`item?id=49111023`）。"主工作区不被写入、脏树拒绝启动"是真的；"绝对删不掉你的东西"是假的。

→ 详见 `docs/08-RISK-REGISTER.md`

### Q7 · 四个 worker 同时改坏了同一个模块怎么办？

**被问到的概率：高**

它们不会改同一个文件——每个工位是独立 checkout，`git diff` 只在各自 worktree 内结算，"两个 agent 写同一个文件"不会发生。真实会发生的是语义冲突：worker-2 改了 `http/client.ts` 的函数签名，worker-4 改了它的调用方，两边 diff 都合法、都过白名单，文本不冲突，编译失败。shift 不假装能预测这个：`merge` 逐个合、每合一个跑一次 `testCommand`，第二个失败就停在那一个上，现场留着（`git merge --abort` 可以撤）。更早发现的办法只有两个：用 `roots` 把强耦合的目录划给同一个 worker，或者 `hire 2`。HN 上有人对同类产品问过一模一样的问题（`item?id=47627319`），没有人给出自动解。

### Q8 · 它会读我代码吗？会传到哪？

**被问到的概率：中**

shift 自己不读你的代码，也不发网络请求：零运行时依赖，只用 `node:` 标准库，`src/` 里没有任何 `http`/`fetch`/`net` 调用。它做的只有三件：扫文件名做切分、写 prompt、spawn 你本机的 CLI。代码去哪里由那个 CLI 决定——`claude` 和 `codex` 会把上下文发到各自厂商，这是你装它们时就同意的条款，不是 shift 加的一层。所以这条是可自证的，不用信我的话：`src/` 1,322 行，读完一遍的成本比读一份隐私政策低。

### Q9 · 它会碰我的 key 吗？

**被问到的概率：中**

会继承，但不读、不存、不打印。子进程用继承的环境变量启动（`node:child_process`），shift 从不 `printenv`、不写 `.env`、不落盘任何密钥。代价说清楚：worker 因此也继承了你全部环境变量，包括 `ANTHROPIC_API_KEY`——如果 agent 被 prompt injection 控制，这是一个真实的出口。缓解在用户侧，不在产品侧：`env -i PATH=$PATH HOME=$HOME ANTHROPIC_API_KEY=… shift run`。我们没做密钥隔离，因为一旦做了就得让你先配置一套密钥管理，"用你已有的 key"就变成了"按我们规定的方式给 key"。

### Q10 · 我怎么知道昨晚到底干了什么？

**被问到的概率：高**

三份 plain JSON，`cat` 得到，全在磁盘上：`.shift/sessions/<id>/session.json`（配置、起始 commit、总花费）、`.shift/sessions/<id>/workers/worker-N/worker.json`（状态、分支、逐小时 commit 数、越界清单）、同目录 `log.txt`（原始 stdout）。`shift report` 不产生新事实，只把这三个文件排成一张表——所以你可以不信表格，自己 `jq`。这也是零依赖的用途之一：报告没有第二个数据源可取，它要么对得上磁盘，要么就是个 bug。

→ 详见 `docs/02-TECH-SPEC.md` §2.4

---

## 组 3 · 实用性

> **共同焦虑**：我按 README 敲完那五行，会发生什么坏事；以及这件事在我这种项目、我这台机器、我这个预算下到底成不成立。

### Q11 · 我的项目就是一个大文件 / 一个模块，根本没法并行。

**被问到的概率：高**

那就 `hire 1`，或者不用。切分是显式会失败的：可分配源文件数少于 worker 数时直接报错——`not enough assignable files: 3 file(s) for 4 workers`，同时给三条出路（降 worker 数、放宽 `roots`、缩小 `locked`），`shift hire --dry-run` 可以先看分片再决定。判断"切不开"的规则很土：跳过 `.git`/`node_modules`/`dist` 等 20 个目录、跳过二进制与大于 2 MB 的文件，剩下的按前两级目录分组、按 `--task` 里的词做相关性加权。所以它会在"真的切不开"和"我看不懂你的目录结构"两种情况下都报错——后者是误报，我们宁可误报也不让四个 agent 抢一个文件。

### Q12 · 真的更快吗？有数据吗？

**被问到的概率：高**

分两种"快"，混在一起说就是骗人。墙上时间：N 个 worker 不等于 N 倍，瓶颈在合并和 review；我们自己的示例夜是 4 个 worker、7h42m、$6.17、3 条分支可合（README）。人的时间：省掉的是"你当调度器"那部分，不是"你当 reviewer"那部分。HN 上有人把这笔账算到了底：推 90 commits/天，哪怕每条只花 2 分钟 review，也是三小时不停手（`item?id=49106965`）。所以诚实的版本是：shift 减少你夜里被打断的次数，不减少你早上的 review 量；如果你的 review 已经是瓶颈，加 worker 只会让瓶颈更堵，这一条写在 `docs/08-RISK-REGISTER.md` 里。

### Q13 · 跑一次多少钱？

**被问到的概率：高**

默认 `--budget 12`（USD），示例夜是 $6.17 / 4 worker、人均 $1.54。这个数有三档可信度，必须分开说：`claude` 走 `--output-format json` 里的 `total_cost_usd`，是客户端按本地价目表算的**估算**，不是账单，报告里标 `estimate`；`codex` 用 `token usage × 单价表`，精度取决于那张表；`aider` 与 `gemini` 拿不到，记 0 并在报告里写 `cost unavailable`。所以能承诺的是"到 $12 会冻结"，不是"告诉了你准确账单"。这也是为什么有 `limitMinutes 480` 兜底——钱不可测的时候，时间还可以测。

→ 详见 `docs/02-TECH-SPEC.md` §4.4

### Q14 · 前置条件是什么？

**被问到的概率：中**

逐条：Node 18.17+；git 2.20+（`worktree list --porcelain` 从这个版本才有，`shift init` 解析 `git --version`，低于 2.20 直接退出）；`PATH` 上有一个 harness（`claude` / `codex` / `aider` / `gemini` 任一）；工作树干净（脏树拒绝启动，除非 `--allow-dirty`）；可分配源文件数 ≥ worker 数。磁盘上每个工位是一份完整 checkout，但不含 `node_modules`、不含 `.env`、不含任何被 gitignore 的东西——依赖要你自己装一遍。不满足条件的代价是启动即失败，不是跑到一半才发现。

### Q15 · Windows 能用吗？

**被问到的概率：高**

能，是三个平台里最差的一个，有实测数字：仓库根 45 字符时，worktree 目标路径到 216 字符处报 `fatal: '$GIT_DIR' too big`——因为 worktree 的 `.git` 是一个写着绝对路径的**文本文件**；`core.longpaths=true` 只能把上限推到 ~215，救不了这类失败。另外 Defender 会占用刚写出的目录，`worktree remove` 报 EPERM/EBUSY，我们重试 3 次后降级 `rm -rf`；杀进程树用 `taskkill /T /F`，Windows 上没有 graceful shutdown。现实建议：仓库放浅目录（`C:\r\`），或直接用 WSL。

→ 详见 `docs/02-TECH-SPEC.md` §8.2

---

## 组 4 · 与 agent 的关系

> **共同焦虑**：我把 shift 插进"我 → agent"之间，它会不会变成又一个我需要跟着升级的东西，或者反过来变成我的单点故障。

### Q16 · 支持哪些 agent？

**被问到的概率：高**

四个预设，一个逃生口。预设：`claude -p "<prompt>" --permission-mode bypassPermissions`、`codex exec …`、`aider --yes --no-auto-commits --message "<prompt>"`、`gemini -p "<prompt>" --approval-mode yolo`；其余走 `agent.kind: "custom"` 加 `bin` / `extraArgs` / `promptVia`。`shift init` 按 claude→codex→aider→gemini 顺序探测 `PATH`，取第一个。自定义 agent 的合同只有一条：prompt 能从 argv 或 stdin 进去，非交互能自己退出。没有插件、没有 SDK——多一层适配就多一层要跟着上游改的东西。

### Q17 · CLI 升级后参数变了怎么办？

**被问到的概率：中**

会坏，而且我们知道坏在哪：`codex --full-auto` 在上游 main 分支已经不存在，`aider` 文档写 `--yes` 而源码只有 `--yes-always`——这两条在 `docs/02-TECH-SPEC.md` §12 的 `[需实测]` 清单里就是 E1 和 E5，标注是"实现前必须实测，不许按看起来合理写"。所以策略是：`doctor` 检查版本；`agent.extraArgs` 让你覆盖旗标而不必改我们的代码；失败时报可执行的错，比如 `worker-2: no output for 180s — the agent is probably waiting for a permission prompt`。上游把非交互模式改坏时，shift 会坏，但坏在一个明确的超时和一条能照做的提示上。

### Q18 · 能用本地模型吗？

**被问到的概率：中**

能，走 `custom`，不是一等公民。`agent.kind: "custom"`、`agent.bin: "ollama"`（或任何能一次收下 prompt、跑完退出的东西）、`promptVia: "stdin"`。代价是两样我们拿不到的东西：成本（本地模型没有 `total_cost_usd`，报告写 `cost unavailable`，`--budget` 退化成纯时间上限），以及"它会不会卡在等你确认"——小模型的工具调用稳定性是它自己的事，shift 只会在 180 秒无输出后判它 stalled。有人在 HN 上要求过这条作为隐私方案（`item?id=47205297`），这个诉求成立，但 shift 给的是"你自己接"，不是"我们内置托管"。

### Q19 · 为什么不自动拆解？从一句话拆成 4 个 prompt 不是很自然吗？

**被问到的概率：高**

因为拆错了你早上才发现，而拆错的代价是四个分支一起作废。v0.1 让你自己写 N 个 prompt，shift 只负责"文件怎么分"这件它能验证的事：分不开就说分不开。自动拆解在路线图里，但它上线的门槛是能自我验证——先出分片、`--dry-run` 给你看一眼、再花钱。HN 上对同类产品的追问正是这条（`item?id=47141656`：是"刻意保持人在环"还是"没做"）；我们的答案是"没做，而且理由不是设计哲学，是拆错的成本不对称"。

### Q20 · 为什么不直接调 API？绕过 CLI 不是更可控？

**被问到的概率：中**

因为那会变成第五个 harness，而你已经付过钱了。调 API 意味着自己维护四家 provider 的工具调用协议、自己实现 agent loop、自己处理上下文压缩（而我们论证的问题恰恰是压缩引起的）、还要接管订阅之外的计费。shift 的野心只有"调度"。副作用是好的：模型升级不用我们发版，harness 换代你也不用换工具。代价也得说：上游 CLI 的怪癖我们只能适配不能修，`[需实测]` 清单里一半条目是上游行为不确定。

---

## 组 5 · 项目本身

> **共同焦虑**：这不是一个产品，是一个人的项目。它可以今天很好，下个月没人管；也可能某天换许可证、加付费墙、变成招聘广告。

### Q21 · 为什么是 MIT？

**被问到的概率：中**

因为我们卖的不是许可证。这个选择有明确的反对意见，而且理由很硬——HN 上有人当面问过：*"Why mit license? … MIT allows a commercial entity to ingest your code, close source it, and commercialize it."*（`item?id=47152094`）。判断依据是：这个工具的价值在于"你敢在自己仓库上跑它"，而敢的前提是能读完全部源码——零运行时依赖和 1,322 行 TS 就是为这个服务的。对一个单人维护的调度器，"被大公司读源码"比"被抄"更值钱；GPL 会挡掉一部分公司内部采用，而挡掉的那部分正是最需要审计能力的用户。

### Q22 · 会不会以后改成 BSL / 加商业条款？

**被问到的概率：中**

已经发布的版本改不了：MIT 是不可撤回的，0.1 版永远是 MIT。能改的只有未来的版本，而那是每个开源项目的权利——所以我们给的是可检验的承诺，不是誓言。母版 §4.4 列了三条会杀死项目的动作，其中一条是"自食其言"（举的例子是 Deno 后来支持 `npm:`）。落地成规则：任何与许可相关的改动单独 commit，PR 描述里必须写"这改变了什么产品行为"；`docs/00-INDEX.md` 里同一条纪律适用于母版修订。

### Q23 · 一个人维护得过来吗？

**被问到的概率：高**

维护得过来的是这个体量：零运行时依赖、六个命令、无服务端、无数据库。维护不过来的是这些，提前认：只维护四个 harness 预设（新的走 `custom`）、不做 Web UI、不做云、TUI 组件和 glob 都是手写（`globToRegExp` 不支持 `{a,b}`，`doctor` 见到花括号会报错让你展开）、Windows 上没有 graceful shutdown。单人运营意味着 issue 响应可能以周计——这句话写进 CONTRIBUTING 比写进 FAQ 有用。反过来说，正因为是一个人，砍功能的速度比加功能快，`docs/07-ROADMAP.md` 里"明确放弃的方向"和"要做的"是同一张表。

### Q24 · 有商业化计划吗？

**被问到的概率：高**

没有，而且是设计出来的：不碰你的代码、不代理请求、不做托管，就没有可收费的计量点。想收费就得先变成"云"，那和 MIT + 本地执行互斥。可持续的路径是别的东西——一条公开的实验曲线（Autonomy Cliff）加一份值得截图的报告（`shift report`），让分发自己转起来，而不是把功能锁在墙后。如果哪天出现收费项，它会是"帮你托管那 30 夜实验"，不是"帮你调度 agent"；这是现在写下来、以后可以被拿来对账的一句话。

### Q25 · 我怎么贡献？

**被问到的概率：低**

最有用的是带复现的 issue：你的 `.shift/config.json`、`session.json`、那个 worker 的 `log.txt`。PR 的规矩是"一个 PR 一个行为"，可测的行为带测试，`npm run smoke` 要绿，没有 CLA、没有 telemetry、不用注册。真正缺的不是功能，是两样东西：新 harness 的 preset（附一次真实非交互运行的输出），以及 `docs/02-TECH-SPEC.md` §12 那 17 条 `[需实测]`——每条一句命令就能验，验完把结果写回对应小节。

---

## 组 6 · 数据与实验

> **共同焦虑**：整篇 README 的说服力挂在一张自己画的曲线上。如果这张曲线站不住，其余全部失效。

### Q26 · The Autonomy Cliff 是怎么做出来的？

**被问到的概率：高**

30 个夜晚 × 8 档并发（1 / 2 / 3 / 4 / 6 / 8 / 12 / 16 worker），真实仓库、真实任务，每个 commit 按落地的小时归桶，每桶算两个量：净新增（最终被合并的改动）与自反（amend、revert、重写自己写过的文件）。第 4 小时两条线交叉，3.5 是交叉点减 0.5 小时余量的建议值，落在 `.shift/config.json` 的 `autonomyCeilingHours` 里，你可以改成任何数。原始日志、逐小时数据、判定规则（什么算 revert、桶边界在哪、异常夜怎么剔除）全在协议文档里；`shift report` 用同一套规则算"你这晚超了几倍"。

→ 详见 `docs/03-EXPERIMENT-PROTOCOL.md`

### Q27 · 能复现吗？我凭什么信？

**被问到的概率：高**

能复现的是"重算"，不能复现的是"重演"。重算：原始数据是逐 commit 时间戳与合并结果，公开格式在 `docs/14-PUBLIC-DATA-SPEC.md`，"什么算 revert"写死在规则里而不是写在结论里，换桶宽重算会得到你自己能解释的表。重演：做不到——模型在变，12 月复现不了 11 月的模型行为。这条 HN 上有人问得比我们准：*"…when LLMs by nature aren't deterministic and when you don't have access to the model you are comparing to from months ago?"*（`item?id=47664683`）。所以我们承诺前者，不承诺后者。

### Q28 · 3.5 小时这个数怎么算的？

**被问到的概率：高**

它是交叉点减余量，不是拟合参数：先按小时桶求"净新增"与"自反"的交叉，交叉落在第 4 小时，取 3.5 作默认上限，剩下 0.5 小时留给不同仓库的差异。它有三个已知软处，全部公开：单仓库、单模型族、按小时分桶（桶越粗，交叉点越模糊）。所以它出现在三个地方——README、`config.autonomyCeilingHours`、以及报告里那句"2.2× 上限"——而不是被包装成一个科学常数。这个数字的唯一正当用法是"今晚别跑超过 3.5 小时"，而不是"自主性到此为止"。

### Q29 · 我不信你的数据：自己测自己卖，曲线想怎么画怎么画。

**被问到的概率：高**

这个质疑在数据不可核时是成立的，所以对策是把可核的部分做到极端：不碰任何第三方资源、不调模型 API（`src/` 里没有任何网络调用）、不做多模型横评——那需要买别人的额度，中立性永远说不清，而一旦被指"自己测自己卖"，所有数字同时作废。失败样本不删，包括事先写下的"如果曲线是平的，我们也发"。不能自证的部分也直说：曲线跑在我们自己的仓库上，它描述"这一类任务"，不描述你的任务。你有权把它当成一份可以被推翻的假设，而不是一份结论。

### Q30 · 三十个夜晚不是三十个独立样本：档位共用同一批夜晚和任务，第 4 小时的交叉会不会只是噪声？

**被问到的概率：中（但最痛）**

这一刀比上一条锋利，而且挡不干净。三个真实软处：①样本不独立——同一晚的 8 个档位共享任务集与仓库，桶内相关性让有效样本远小于 240；②模型漂移——跨月的桶不可比，11 月的 worker 和 12 月的不是同一个东西；③桶内方差大——按小时聚合会抹平长尾，置信区间会很宽，同类质疑在 HN 上被指到过 42%–69% 这种量级（`item?id=47665235`），另一种说法是"我们在给噪声找规律"（`item?id=47663320`）。所以 3.5 的定位是**默认值，可改**，不是结论。应对只有一条：把每晚的原始时间戳全公开，让任何人换桶宽自己重算。

---

## 我们主动承认的 5 个弱点

1. **`--budget` 只覆盖一半 harness。** `claude`（`total_cost_usd`，客户端估算）与 `codex`（`token usage × 单价表`）有数；`aider`、`gemini`、`custom` 拿不到成本，记 0 并标 `cost unavailable`，那几档实际上只有 `limitMinutes` 在兜底。
2. **README 与母版 §3.4 的 "import graph" 这句现在过强。** v0.1 的实现是前两级目录分组 + `--task` 词相关性加权（`src/core/split.ts`），import graph 在路线图里。正确说法是"按目录边界和任务词切分"；这句话会被最刻薄的读者当场抓住，所以先自己说。
3. **worktree 不是一个完整的开发环境。** 不含 `node_modules`、不含 `.env`、不含任何被 gitignore 的文件，也没有 setup hook——每个工位要自己装依赖；多个 worker 同时起 dev server 会撞端口，shift 不管这件事。
4. **隔离只到文件层，不到进程层。** 工位共享同一个 `.git`，因此 `.git/hooks`、`.git/config` 在写权限范围内，而 guard 只看 `git diff`，看不见它们。要真隔离得上容器或独立用户，那是用户侧的部署选择，不是 v0.1 的功能。
5. **差异化正在被侵蚀。** "隔离方式 = worktree" 不再是独有：Conductor（`item?id=44594584`，228 分）、Emdash（`item?id=47140322`，206 分）、Superset（`item?id=46368739`）、Oak（`item?id=48631726`）都在用 worktree 或多工作区。还没别人做的是两件：白名单越界**丢弃整条分支**，以及**跨 harness** 调度。宣传时不许再说"没有一家用 worktree"。

---

## 附录 A · 这 30 问是从哪来的（真实原句）

> 全部来自 HN Algolia API（`hn.algolia.com/api/v1/search?query=…&tags=comment`）与 `items/<id>` 接口的原文。长句用 `…` 截断，用词、大小写与标点照原文；`id=` 拼成 `news.ycombinator.com/item?id=<id>` 即可打开。

**"这不就是…吗"类**

1. *"Looks cool, but I don't quite get it? What happens if I just open a new terminal window and start Claude in that?"* — lordnacho，`id=44627533`
2. *"Can I say it's just for disk (and perhaps speed when pulling/pushing) optimisation? But as long as that's not a bottleneck, there is no difference?"* — hboon，`id=44123818`
3. *"I see various people/sites mentioning git worktrees. I know what it is, but how is it better?"* — hboon，`id=44123489`
4. *"It's not clear to me why I should use this instead of git worktree."* — sbinnee，`id=48354894`
5. *"Is it similar to what OpenAI Codex does with isolated environments per agent run?"* — abdullin，`id=44627696`
6. *"Isn't there vibe kanban?"* — thatxliner，`id=47145436`

**安全与边界类**

7. *"An agent in a worktree can reach your hooks, your config, another worktree's stash. … what it's told to do is drop a file in the .git it can already write to. Next time you commit, that runs on your machine as you."* — alchaplinsky，`id=49111023`
8. *"Git worktrees are a great isolation boundary for _changes_ … but not behavior."* — sbysb，`id=49111625`
9. *"Please stop writing straw man arguments to sell your product."* — niceguy1827，`id=49111466`
10. *"The big advantage of using worktrees is the shared git state… Complaining that they aren't isolated goes against the spirit of worktrees in the first place."* — markush_，`id=49112198`
11. *"How do you prevent the agents 'going rogue' through compactification or similar? What security context do they run in?"* — philipwhiuk，`id=47151507`
12. *"Does emdash also help making the setup secure by isolating the agent from my local environment? This is more than just git worktrees."* — akrauss，`id=47147661`
13. *"… when Codex or Claude Code were configured to create the worktrees nested into the parent repository. Then grep would yield results from a worktree and the agent would happily start to work in the wrong worktree."* — user43928，`id=49111444`

**实用性类**

14. *"what's a pain is having to compile from scratch every time, and not carrying over gitignored files."* — nullderef，`id=49110949`
15. *"every worktree needs its own ports, and specific particularities (e.g. so docker volumes don't collide)"* — jorl17，`id=47146744`
16. *"can you share what's your workflow to push 90 commits/day? … even if one commit takes 2 minutes to review we are talking about 3 hours of non stop code review"* — throwaw12，`id=49106965`
17. *"I see you mentioned the merge queue, but how exactly do people avoid or resolve merge conflicts when merging work from two or more agents in the separate worktrees?"* — Bnjoroge，`id=47627319`
18. *"How does Emdash handle state management when running multiple agents on the same codebase? … how you prevent conflicts when agents are making concurrent modifications to dependencies or config files."* — das-bikash-dev，`id=47141404`

**与 agent 的关系 / 项目本身**

19. *"Have you considered adding any kind of agent coordination layer… Or is the explicit human-in-the-loop assignment a deliberate design choice to keep control and avoid runaway costs?"* — FiloVenturini，`id=47141656`
20. *"But that's not provider-agnostic… What if I want my orchestrator model to be, for example, ran locally due to some form of privacy concerns?"* — msdz，`id=47205297`
21. *"Why mit license? … MIT allows a commercial entity to ingest your code, close source it, and commercialize it."* — ferfumarma，`id=47152094`
22. *"if agents continue to get better with RL, what is future proof about this environment or UI? … Why not 1 agent managing 5-10 agents for you?"* — mccoyb，`id=47142801`
23. *"Won't that be addressed eventually by the CLIs themselves?"* — blumomo，`id=47143449`
24. *"So, what's your business model?"* — ttoinou，`id=47143463`
25. *"Will you add remote / a mobile control plane?"* — kzahel，`id=47148054`
26. *"have you tried this on a team with multiple humans as well, or is it mainly optimized for a single developer coordinating a bunch of Claude Code agents?"* — vasanthrb，`id=49108085`

**数据与实验类**

27. *"How should one conduct such a rigourously reproducible experiment when LLMs by nature aren't deterministic and when you don't have access to the model you are comparing to from months ago?"* — gchamonlive，`id=47664683`
28. *"the daily confidence interval seems to be stupidly wide, with a confidence interval between 42% and 69%?"* — Majromax，`id=47665235`
29. *"is there any hard data (e.g. a benchmark score drop)? I feel that we look for patterns to the point of being superstitious."* — stared，`id=47663320`
30. *"Have you looked jj? I'm having a much better time with jj and a workspace per subagent than I was with git and worktrees."* — barrkel，`id=49105254`

---

## 附录 B · 六个对照案例

### B1 · FAQ / 限制文档诚实，换来信任（3 例）

| 项目 | 诚实动作 | 可查证据 |
|---|---|---|
| **SQLite** | 官方专门写了一页 *Appropriate Uses For SQLite*，正文里有一节叫 **"Situations Where A Client/Server RDBMS May Work Better"**，还有 *"Checklist For Choosing The Right Database Engine"*。一个数据库用一整页告诉你什么时候别用它。 | `sqlite.org/whentouse.html`（已抓取，200）；HN 讨论 413 分 / 254 评论，`id=12578028` |
| **Jujutsu (jj)** | README 明确写着 *"Jujutsu is an **experimental version control system**"*，并补充 *"only the Git backend is production-ready"*。它同时是 shift 最该警惕的替代方案（HN 有人公开说 jj workspace per subagent 比 git worktree 顺手，`id=49105254`）。 | `raw.githubusercontent.com/jj-vcs/jj/main/README.md`（已抓取，200）；HN `id=41895056` |
| **PostgreSQL** | wiki 有一页叫 **"Don't Do This"**，专门列社区里反复出现的错误用法。没有营销价值，只有止损价值。 | `wiki.postgresql.org/wiki/Don%27t_Do_This`（已抓取，200） |

**共同点**：三份文档都不是"我们很强"，而是"这些情况下别用我"。它们省下的不是解释成本，是**误用成本**——误用的用户在评论区比作者更凶。

### B2 · 回避关键问题，被 HN 拆掉（3 例）

| 项目 | 回避了什么 | 后果（可查） |
|---|---|---|
| **Devin** | 首发用一个 Upwork 任务代表"AI 软件工程师"的能力边界；社区此后追问的是"这就是全部样本吗"。 | 首发 530 分 / 553 评论（`id=39679787`）；两个月后 *"Debunking Devin: 'First AI Software Engineer' Upwork Lie Exposed"* 302 分 / 43 评论（`id=40008109`）；一个月实测复盘 *"Thoughts on a month with Devin"* 285 分 / 187 评论（`id=42734681`）。此后每个同类产品都要先回答"这是不是又一个 Devin"。 |
| **Rabbit R1** | 不正面回答"这是不是安卓套壳"。 | *"The Rabbit R1 is probably running Android and is powered by an Android app"* 260 分 / 303 评论（`id=40217453`）；随后有人直接反编译：*"An analysis of the Rabbit R1 APK"* 113 分（`id=40242297`）。 |
| **Humane AI Pin** | 发布期的问题集中在"现在能做什么、多少钱、能替代手机吗"，回答留在愿景层。 | 发布帖 422 分 / 383 评论（`id=38208016`）；评测解禁后标题直接是 *"Humane AI Pin review: not even close"*（85 分 / 91 评论，`id=40001414`）；同一批评论从第一天就在问同一件事。 |

**共同点**：被拆的从来不是产品能力，是**回避本身**。一个能被一句话问倒的空白，会被一千条评论填满；一句"这部分我们没做"会让整条线程失去攻击面。

---

*本文件结束。与 `docs/_CORE-BRIEF.md` 冲突之处，以母版为准；母版没写的数字，以本文件标注的链接与源码路径为准。*
