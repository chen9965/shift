# shift · 42 秒主片分镜规格（DEMO SPEC）

> **上游唯一事实来源**：`_CORE-BRIEF.md`。本文与 brief 冲突，以 brief 为准。
> **叙事口径**：`README.md`（定稿）。**实测事实**：`15-FIELD-NOTES.md`。**CLI 输出形状**：`02-TECH-SPEC.md §3`。
> **产物**：一个 42.000 秒的主片 + 5 个衍生形态 + 一套可重跑的 `.tape`。不是"宣传片"，是**一份可被执行的分镜脚本**。

## 核实状态（先读这一行，它决定下面哪些数字能直接用）

| 项 | 状态 | 依据 |
|---|---|---|
| `vhs` 命令语法、`Set` 全部键名、`Type/Sleep/Hide/Show/Screenshot/Wait/Require/Output` | **已核实** | 本次用 `pwsh Invoke-WebRequest` 抓取 `raw.githubusercontent.com/charmbracelet/vhs/HEAD/README.md`（26,327 字节）逐条比对 |
| vhs 的输出形态（gif / mp4 / webm / PNG 帧目录 / ascii） | **已核实** | 同上，`### Output` 节 |
| vhs 依赖 `ttyd` + `ffmpeg` 在 `PATH` 上 | **已核实** | 同上，安装节 NOTE |
| vhs 0.12.1 版本号 | **已核实（仓库内）** | `15-FIELD-NOTES.md §九` |
| GIF ≤ 5MB 目标 / > 10MB 拦截 / 两遍调色板参数 | **已核实（仓库内）** | `05-MARKETING-PIPELINE.md §4.4`、`F7`、工具表 |
| ffmpeg 滤镜语法（`trim/concat/scale/pad/drawbox/subtitles/loudnorm/palettegen/paletteuse/xstack/vstack`） | `[未能核实]` | 本次只抓了 vhs README，未抓 ffmpeg 文档；全部命令按 ffmpeg 6.x/7.x 通用语法书写，**首次执行前先过 §10.1 的环境校验与 §12.4 的 25 项自检**，并单独跑一条最小命令验证滤镜存在（见 §10.5 末尾"滤镜冒烟测试"） |
| 画面里出现的所有数字（7h42m / $6.17 / 42%→63.8% / 214 pass / 3 strays） | **不在本文创造** | 全部来自 README 与 `02-TECH-SPEC §3` 的样例；拍摄夜必须以真实输出覆盖，见 §12.2 |
| `prompt.md` 的逐字标题 | `[以 buildPrompt 实现为准]` | 文档只钉死内容要求（任务 + 白名单 + locked + NOTES.md），未钉死标题文字；S2 的屏幕文字按 §4.2 的**必含四块**取，不自造 |

---

## 0. 一分钟版

| 秒 | 你看到 | 它证明什么 |
|---|---|---|
| 0–3 | 满屏看板，4 个 worker 在跑，字节数在涨，时钟 22:47 | 这活已经在发生（没有开场白） |
| 3–6 | 一份真实的 `prompt.md`：一句话任务 + 一串文件白名单 | 派活是具体的，不是"AI 帮我写代码" |
| 6–12 | 一张 todo 在打勾，时间戳在跳（23:14 → 01:22） | 它在推进，而且**勾是 git log 本身** |
| 12–21 | 三个终端叠成三条，**速度明显不同** | 多个工位**同时**在动，不是一屏聊天 |
| 21–30 | 文件树在长，一条 `now:` 行在换 | 变化发生在文件系统里，不在对话里 |
| 30–33.4 | `git branch` 多出 **4** 条 `shift/…/worker-*` | 交付物是 branch，是 git 对象 |
| 33.4–38 | merge 表：3 个 merged，`w-3 refused (branch discarded)`；再数一次 branch = **3** | 它是真的会拒绝、真的会少一条 |
| 38–42 | 黑底白字 `3.5` | 唯一一个留在脑子里的数字 |

---

## 1. 传播力公式

> **传播力 = 一眼可懂度 × 结果外化度 × (1 / 过程可疑度) × 可复述性**

### 1.1 四项怎么量（不是形容词，是四个可判定的问题）

| 因子 | 定义 | 判定问题（打不出分就是 0） | 本片的手段 |
|---|---|---|---|
| **一眼可懂度 A** | 一个没装过任何 agent 工具的人，看完前 3 秒能不能说出"这里有好几个东西同时在干活" | 把第 1 秒截成静帧给 5 个人看，≥4 人能说出"多个任务并行" | 冷开场就是 4 行 worker + 进度条 + 涨的数字，零解释 |
| **结果外化度 B** | 结果有没有跑到**终端之外**的、可以被第三方核对的地方（git 对象、文件、branch、磁盘目录） | 关掉这个视频，观众能不能自己去 `git branch` 复现出那个数字 | 4 条 branch、3 条 merge commit、`w-3 refused`、文件树多出的文件 |
| **过程可疑度 C** | 观众怀疑"这是加速/剪出来的/手打的假输出"的程度 | 静帧里能不能找到一个时间戳 + 一个 hash + 一处没被抹掉的失败 | 每段都有可见时钟；all 1x 或明示跳切；一把真 hash；一个被辞退的 worker |
| **可复述性 D** | 关掉视频 30 分钟后，能不能用一句话讲给别人听，且那句话里带一个数字 | 做 10 人回忆测试，≥6 人能复述出"3.5"或"一个被辞退" | 收束卡只有一个数：`3.5`；故事只有一句：3 个合进来，1 个被辞退 |

### 1.2 乘法的后果（这是全套规则真正的来源）

因为四项是**相乘**，不是相加：

- **A = 0 ⇒ 全片 = 0。** 前 3 秒上了 logo、上了标题、上了"什么是 shift"，后面 39 秒再好也归零。这就是"冷开场不许有 logo"不是风格偏好而是数学。
- **C 在分母 ⇒ 可疑度翻倍，传播力直接减半。** 一次 `setpts=0.5` 加速，能抵掉前面所有精心设计。这就是为什么 §11 里"加速"排在第一位。
- **B 是唯一能被别人替你验证的因子。** A 和 D 靠观众主观，C 靠观众的怀疑，只有 B 是"你自己去跑一下就知道"。所以 B 必须在片子里出现**至少三个 git 层面的事实**。
- **D 靠删，不靠加。** 42 秒里只能留一个数字。留了两个（3.5 和 2.2×）就记不住了。

### 1.3 本片评分（拍完自己打，不及格就重拍）

| 因子 | 目标分 | 不及格的样子 |
|---|---|---|
| A | 4/5 | 第 1 秒是一行命令在打字 |
| B | 5/5 | 只有一张 report 截图，没有 `git branch` |
| C | 5/5（即 1/C = 0.2 之外的额外惩罚为 0） | 出现任何一处无法核对的时间戳 |
| D | 4/5 | 结尾出现了网址 / QR / "Star us" |

---

## 2. 一句 logline 与时间轴总表

**logline（对外唯一说法）**

> 22:00 派 4 个 agent 上夜班，07:12 起来看：3 个合进来，1 个被辞退。

**总表**（这是剪辑的 source of truth，`scripts/segments.tsv` 逐字照抄）

| 段 | 起 | 止 | 时长 | 素材 | 采集层 |
|---|---|---|---|---|---|
| S1 | 0.000 | 3.000 | 3.000 | `s1-board.mp4` | L2 真命令重放（拍摄夜 22:00 现场） |
| S2 | 3.000 | 6.000 | 3.000 | `s2-brief.mp4` | L2（`head` 一个真实 prompt.md） |
| S3 | 6.000 | 12.000 | 6.000 | `s3-todo.mp4` | L2（勾来自真实 `git log`） |
| S4a | 12.000 | 21.000 | 9.000 | `s4-strips.mp4`（3×vhs 拼） | L2（三条只读循环） |
| S4b | 21.000 | 30.000 | 9.000 | `s4-tree.mp4` | L2（`find` + 真实 log 末行） |
| S5 | 30.000 | 38.000 | 8.000 | `s5-result.mp4`（4 段拼） | **L1/L2 混合，全 1x，只许剪不许提速** |
| S6 | 38.000 | 42.000 | 4.000 | `s6-card.mp4` | L2（终端打的 `3.5`） |
|  |  |  | **42.000** |  |  |

**证据分层（照 `05-MARKETING-PIPELINE §4.4` 的红线执行）**

> 原文红线：「用 vhs 演真实数据是造假，用 asciinema 演功能演示是自找难堪。」

| 层 | 定义 | 本片哪里用 | 允许 | 禁止 |
|---|---|---|---|---|
| **L1 录的** | asciinema cast / OBS 真录 | B 轨全部；S5 的 merge 与 report 建议用 L1 | 真跑、真延迟、真失败 | 后期改速 |
| **L2 真命令重放** | vhs tape 里跑**只读命令**，输出由程序产生 | S1/S2/S3/S4/S6 | `cat`/`head`/`git log`/`git branch`/`shift ls`/`shift report` | 任何 `echo` 出来的数字、任何手写进 tape 的输出 |
| **L3 手打假输出** | 把结果手写进 tape 或旁白 | **零** | — | 全片 |

判据一句话：**tape 里出现的每一个数字，都必须是某条命令当场打印的。** 打字（`Type`）只允许用于命令本身，不允许用于数据。

---

## 3. 42 秒分镜表（主表）

> 列定义：**画面**＝拍什么（不是"想表达什么"）；**屏幕文字**＝这一秒帧内真实存在的文字；**技术参数**＝分辨率 / 字体 / 裁切点。

| 时间段 | 画面 | 屏幕文字 | 音频 | 技术参数 |
|---|---|---|---|---|
| **0.000–3.000** | 4 行 worker 的 `shift ls` 快照，每 250ms 重绘一次：进度条在长、`cmts`/`files` 在涨、`$` 在涨。光标停在最后一行末尾。无 logo、无标题、无淡入。第 1 帧就已经在动。 | 顶行 `22:47:02` · `shift 2026-11-03-2200 · running · 0h 47m · $0.61` · 4 行 `w-1..w-4`（**全部 `run`，不许出现 stray**） | 底噪 drone 起手 −30 LUFS，无鼓，无音效 | 1920×1080 · 30fps · FontSize 24 · Width 1920/Height 1080 · Padding 0 · Margin 0 · 源 `s1-board.mp4` 裁 `-ss 1.20 -t 3.000` |
| **3.000–6.000** | 真实 `prompt.md` 的前 18 行铺满上半屏，滚动停在 `locked` 那一段。琥珀高亮框在 `files you may change` 上停 1.2s。 | `head -18 .shift/sessions/2026-11-03-2200/workers/worker-2/prompt.md` + 其真实输出（任务一行 / 白名单 / locked 14 globs） | drone 继续；3.000s 一声极轻的低频 hit（−24 LUFS，40ms attack） | 1920×1080 · FontSize 26 · 裁 `-ss 0.60 -t 3.000` |
| **6.000–12.000** | 一张 5 行 todo，`☐` 逐个变绿 `☑`；每次变化的左侧时间戳**跳变**（23:14 → 23:41 → 00:07 → 01:22 → 02:40）。5 次跳切，每次内部 1x。 | `worker-1 · shift/2026-11-03-2200/worker-1` · 每行 `HH:MM  ☑  <真实 commit subject>` · 底部 `commits N · $1.84`（N 从 `worker.json` 读） | drone 加一层 0.13Hz 的 tremolo 呼吸；**每次打勾不配音效**（配了就成了"合成点击声"） | 1920×1080 · FontSize 28 · 裁 `-ss 0.00 -t 6.000`；5 帧 × 1.2s |
| **12.000–21.000** | 三条**横条**叠满屏（各 360px）：上＝`shift logs worker-1 -f` 快滚；中＝`git status --short` + `git log --oneline -3` 每 700ms 刷新；下＝`find src/util` 文件树每 2.2s 刷新。三种节奏**天然不同**（8 行/秒 vs 1.4 行/秒 vs 1 次/2.2 秒）。 | 三条各自的真实输出；左侧 ffmpeg `drawtext` 常驻标签 `A · logs` / `B · worktree` / `C · tree` | drone；12.000s 进第二层 110Hz 泛音 | 3×1920×360 由 vhs 分别渲染后 `vstack`；FontSize 20；`-t 9.000` |
| **21.000–30.000** | 单屏全宽：worktree 文件树从 18 个文件长到 21 个，新增文件带绿 `+`；顶部常驻一行 `now:` 读取该 worker `log.txt` 的**最后一行**。9 秒内 2 次刷新（21.0 / 25.5）。 | 顶部 `now: [01:38:22] Edit src/util/env.ts (+44 −0)` · 树 · 底部 `21 files · 63 commits` | drone 下沉；25.5s 一声 −30 LUFS 的低频确认 | 1920×1080 · FontSize 26 · `-t 9.000` |
| **30.000–33.400** | 早晨。PS1 带真实时钟。`git log --oneline -3` 打出三行真 hash；接 `git branch --list 'shift/*'` 打出 **4 行**。 | `[07:12:04] $ git log --oneline -3` → `<hash> …` · `[07:12:11] $ git branch --list 'shift/*'` → 4 行 `shift/2026-11-03-2200/worker-1..4` | **静音**（只有 drone −34 LUFS）。这一刻不要音乐事件，让文字自己说话 | 1920×1080 · FontSize 26 · **1x** · 只允许跳切（时钟可见跳变） |
| **33.400–38.000** | `shift merge worker-1 worker-2 worker-4` 的表逐行出现：`w-1 merged / w-2 merged / w-3 refused (branch discarded) / w-4 merged`。停表 1.4s。紧接着 `git branch --list 'shift/*' | wc -l` → `3`。 | merge 表头 `shift merge · base main @ <hash>` + 四行 + 尾行 `main is now 3 commits ahead of origin/main`；再 `[07:14:52] $ … | wc -l` → `3` | 33.400s：**全片唯一一次低频下潜 + tape-stop**（表现"少了一条"）；其余静音 | 1920×1080 · FontSize 26 · **1x，禁 `setpts`/`PlaybackSpeed`** · merge 段录 ≥20s 后取尾部 2.8s |
| **38.000–42.000** | 黑底，白字，只有一个 `3.5`（左对齐，留白在右侧）。3.6s 后轻微呼吸（亮度 100%→97%→100%，仅此一处动效）。 | `3.5`（终端打的，FontSize 180）；`hours of autonomy` 由字幕层给，不由终端给 | 全静音 1.2s 后 drone 尾音收干 | 1920×1080 · FontSize 180 · Width 1920/Height 1080 · `-t 4.000` |

---

## 4. 逐段详解（精确拍什么 / 为什么必须在这 / `.tape` 片段）

### S1 · 0.000–3.000 冷开场

**精确拍什么。** 不是 TUI 全屏（`shift run` 的 4Hz 全屏重绘在录像里会闪），而是**用 250ms 一次的 `shift ls` 快照伪造出 TUI 的呼吸感**——因为它比真 TUI 更干净，而且每一帧都是真的。4 行全部 `run`，进度条在长，`$0.61 → $0.63`。光标不能藏（`Set CursorBlink true`），它是"这是活的终端"的第一个证据。

**为什么必须在这。** 公式的 A 在这一秒定生死。观众对"多个任务并行"的识别阈值是 **4 个视觉上重复的结构 + 一个在变的数字**；我们两样都给。反过来，任何 logo / 标题 / slogan 都会把这一秒从"已经在干活"降级成"一个产品广告"。

**`.tape` 片段**（完整文件见 §10.3）：

```elixir
Output out/raw/s1-board.mp4
Set Shell bash
Set FontFamily "JetBrains Mono"
Set FontSize 24
Set Width 1920
Set Height 1080
Set Padding 0
Set Margin 0
Set Framerate 30
Set PlaybackSpeed 1.0
Set CursorBlink true
Set TypingSpeed 45ms

Hide
Type "cd ~/demo/acme-api && clear"
Enter
Sleep 200ms
Show
Type "while :; do clear; echo $(date +%T) · shift ls; shift ls; sleep 0.25; done"
Enter
Sleep 6s
Ctrl+C
```

**必须守的三条**：① 这一条 tape **只能在真实 session 处于 `running` 时录**（拍摄夜 **22:47–23:00**，`run` 起于 22:00，此时已跑 47 分钟，看板显示的就是 `0h 47m`）；② 不许出现 `stray`/`fired` 字样（失败配额在 30s 之后，见 §6）；③ 不许 `Hide` 掉打字过程后补拍——命令必须可见地被执行过（观众看得到 `while` 循环被敲进去，这是 C 因子的第一个减项）。

---

### S2 · 3.000–6.000 任务与苦活锚点

**精确拍什么。** 一份**真的存在的文件**：`.shift/sessions/2026-11-03-2200/workers/worker-2/prompt.md`。取前 18 行，必须同时包含四块（缺一块就换 worker）：

1. 那一句人写的任务（v1 四个 worker 共享同一句）
2. `files you may change` + 具体文件/目录列表（≥ 15 行的那种长度）
3. `locked`（14 个 glob：`package.json`、`package-lock.json`、`tsconfig.json`、`.gitignore`…）
4. 让 agent 写 `NOTES.md` 的那一句

**为什么必须在这。** 观众在 3 秒内需要一个"苦"的锚点。这个"苦"不是"AI 好累"，而是**切分与白名单是手工劳动的替代品**：312 个文件切 4 份、14 个不能碰、每个工位 18–24 行白名单。这行信息的价值在于它把后面所有神奇效果都降级成"可执行的工程"，而不是魔法——这是给工程师看的片子里最省钱的一次可信度投资。

**不拍什么**：不拍 `shift hire --dry-run` 的四行摘要。摘要太漂亮，会被读成"产品宣传"；`prompt.md` 里的白名单长、密、不体面，正好。

**`.tape` 片段**：

```elixir
Output out/raw/s2-brief.mp4
Set Shell bash
Set FontFamily "JetBrains Mono"
Set FontSize 26
Set Width 1920
Set Height 1080
Set Padding 0
Set Margin 0
Set Framerate 30
Set CursorBlink true

Hide
Type "cd ~/demo/acme-api && clear"
Enter
Sleep 200ms
Show
Type@35ms "head -18 .shift/sessions/2026-11-03-2200/workers/worker-2/prompt.md"
Enter
Sleep 3s
```

裁 `-ss 0.60 -t 3.000`：留 0.6s 的 `$ head …` 命令行与 2.4s 的输出，让人看清"是这条命令打印的这堆东西"。

---

### S3 · 6.000–12.000 内心可视化（todo 打勾）

**精确拍什么。** 一张 5 行的 todo，勾从左往右逐个亮起，每亮一次左侧时间戳跳一次。**关键设计：这张 todo 不是画的，是 `git log` 本身。**

`tools/derive-todo.sh` 在拍摄前跑一次，把 worker-1 的真实 commit 历史导出成 todo 文本：

```bash
git -C ~/demo/.shift-worktrees/worker-1 log --reverse --no-merges \
  --format='%ad%x09%s' --date=format:%H:%M \
  > .shift/sessions/2026-11-03-2200/workers/worker-1/todo.txt
```

于是每一行 `☑` 的左边是**那个 commit 的真实时间**，右边是**那个 commit 的真实 subject**。底部 `commits N` 由 `node` 现场读 `worker.json`，不是写死的。

**为什么必须在这。** 这是全片唯一一处"内心"。没有它，前面是机器、后面是机器，观众无法把自己代入"我睡觉时它在想什么"。有了它，观众第一次获得"代理感"——而代理感正是"hire agents, not sessions"这句话要卖的东西。另外它是 C 因子的关键减项：一旦有人问"勾是你们画上去的吧"，答案是"不是，勾是 `git log --reverse` 的行序"。

**时间压缩必须被看见。** 真实事件跨 3.5 小时，这里压成 6 秒。合法做法是**跳切**（每次时间戳跳一下），非法做法是加速（时间戳连续流动）。这条区分是整份文档里最容易被违反、也最容易被抓的一条。

**`.tape` 片段**：

```elixir
Output out/raw/s3-todo.mp4
Set Shell bash
Set FontFamily "JetBrains Mono"
Set FontSize 28
Set Width 1920
Set Height 1080
Set Padding 0
Set Margin 0
Set Framerate 30
Set CursorBlink true

Hide
Type "cd ~/demo/acme-api && clear"
Enter
Sleep 150ms
Type "for n in 1 2 3 4 5; do clear; tools/todo.sh $n; sleep 1.2; done"
Enter
Sleep 150ms
Show
Sleep 7s
Ctrl+C
```

`tools/todo.sh`（放在 demo repo 根，`chmod +x`）：

```bash
#!/usr/bin/env bash
set -euo pipefail
N=${1:-0}
SID=2026-11-03-2200
W=.shift/sessions/$SID/workers/worker-1
printf '\n  worker-1 · shift/%s/worker-1\n\n' "$SID"
i=0
while IFS=$'\t' read -r t msg; do
  i=$((i+1))
  if [ "$i" -le "$N" ]; then
    printf '  %s  \033[32m☑\033[0m  %s\n' "$t" "$msg"
  else
    printf '  %s  ☐  %s\n' "$t" "$msg"
  fi
done < "$W/todo.txt"
printf '\n  commits %s · %s\n' \
  "$(node -e 'console.log(require("./'"$W"'/worker.json").commits)')" \
  "$(node -e 'console.log("$"+require("./'"$W"'/worker.json").costUsd.toFixed(2))')"
```

---

### S4a · 12.000–21.000 三个终端同屏（速度必须不同）

**精确拍什么。** 三条 1920×360 的横条，从 vhs 各自单独渲染，`vstack` 拼成 1080p。速度差**来自三条命令本身的信息密度**，不来自后期：

| 条 | 命令 | 自然节奏 | 一帧里能看到什么 |
|---|---|---|---|
| A `logs` | `shift logs worker-1 -f --tail 40` | ≈8 行/秒 | 工具调用在刷：`Edit` / `Bash: pnpm test → 18 passed` / `git commit` |
| B `worktree` | `while :; do clear; git status --short; git log --oneline -3; sleep 0.7; done` | ≈1.4 行/秒 | 未提交文件在减少，commit 在增加 |
| C `tree` | `while :; do clear; find src/util -name '*.ts' \| sort; sleep 2.2; done` | 1 次/2.2 秒 | 文件清单几乎不动，偶尔多一行 |

**为什么必须在这。** 这是全片的"手指证据"：**同时性**。前 12 秒说的都是"它在干活"，从 12 秒起必须证明"是几个东西在**同时**干活"。三条速度不同的轨道是**同一帧内的并行证明**——任何单一镜头（哪怕是 TUI 看板）都只能证明"有多个状态"，不能证明"多个进程同时在写"。这也是唯一一张最可能被截图转发的帧（见 §9 截图 2）。

**为什么速度差必须是真的。** 如果三条同速，观众的大脑会读成"一个画面复制了三份"或"一个循环 GIF"，可信度直接崩。三条同速是最常见的失败，见 §11 第 7 条。

**`.tape` 片段（三份，只有命令不同）**：

```elixir
Output out/raw/s4-pane-a.mp4
Set Shell bash
Set FontFamily "JetBrains Mono"
Set FontSize 20
Set Width 1920
Set Height 360
Set Padding 0
Set Margin 0
Set Framerate 30
Set CursorBlink true

Hide
Type "cd ~/demo/acme-api && clear"
Enter
Sleep 150ms
Show
Type@25ms "shift logs worker-1 -f --tail 40"
Enter
Sleep 9.5s
Ctrl+C
```

```elixir
Output out/raw/s4-pane-b.mp4
# …同上 prelude…
Hide
Type "cd ~/demo/acme-api && clear"
Enter
Sleep 150ms
Type "while :; do clear; git -C ../.shift-worktrees/worker-2 status --short; git -C ../.shift-worktrees/worker-2 log --oneline -3; sleep 0.7; done"
Enter
Sleep 150ms
Show
Sleep 9.5s
Ctrl+C
```

```elixir
Output out/raw/s4-pane-c.mp4
# …同上 prelude…
Hide
Type "cd ~/demo/.shift-worktrees/worker-4 && clear"
Enter
Sleep 150ms
Type "while :; do clear; find src -name '*.ts' | sort; sleep 2.2; done"
Enter
Sleep 150ms
Show
Sleep 9.5s
Ctrl+C
```

拼接命令见 §10.5 `strips()`。

---

### S4b · 21.000–30.000 文件树变化 + 一行现在时 thought

**精确拍什么。** 单屏全宽。顶部一行 `now:`（`tail -1` 读该 worker 的 `log.txt`，**最后一行**，天然现在时）；主体是 worktree 的文件树，**新增文件带绿色 `+`**（`git log --since=45.minutes -- <path>` 非空则加 `+`）；底部两个真实计数（文件数、commit 数）。

**为什么必须在这。** S4a 证明"同时在动"，S4b 证明"动出来的东西落在磁盘上"。这是 B 因子（结果外化）的第一次兑现，也是把观众的注意力从"日志"迁移到"文件"的必要一步——否则 30 秒的 `git branch` 会来得太突然，观众不知道 branch 里装的是什么。

**`now:` 行的规则**：只允许来自 `tail -1 log.txt`、只允许一条、只允许现在时。**不许**写"正在思考…"这类拟人旁白（§11 第 10 条）。

**`.tape` 片段**：

```elixir
Output out/raw/s4-tree.mp4
Set Shell bash
Set FontFamily "JetBrains Mono"
Set FontSize 26
Set Width 1920
Set Height 1080
Set Padding 0
Set Margin 0
Set Framerate 30
Set CursorBlink true

Hide
Type "cd ~/demo/acme-api && clear"
Enter
Sleep 150ms
Type "while :; do clear; tools/tree.sh; sleep 4.5; done"
Enter
Sleep 150ms
Show
Sleep 9.5s
Ctrl+C
```

`tools/tree.sh`（demo repo 根）：

```bash
#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.shift-worktrees/worker-4"
SID=2026-11-03-2200
LOG="../../acme-api/.shift/sessions/$SID/workers/worker-4/log.txt"
printf '\n  now: %s\n\n' "$(tail -1 "$LOG")"
while IFS= read -r f; do
  if [ -n "$(git log -1 --format=%h --since=45.minutes -- "$f")" ]; then
    printf '  \033[32m+\033[0m %s\n' "$f"
  else
    printf '    %s\n' "$f"
  fi
done < <(find src -type f -name '*.ts' | sort)
printf '\n  %s files · %s commits\n' \
  "$(find src -type f -name '*.ts' | wc -l | tr -d ' ')" \
  "$(git log --oneline | wc -l | tr -d ' ')"
```

---

### S5 · 30.000–38.000 结果外化（**全片唯一的 1x 硬承诺**）

**精确拍什么。四个镜头，串起来是一个因果链：**

| 起 | 止 | 命令 | 观众该看到 |
|---|---|---|---|
| 30.000 | 31.600 | `git log --oneline -3` | 三行**真 hash**（可被任何人 `git show` 核对） |
| 31.600 | 33.400 | `git branch --list 'shift/*'` | **4 行** branch，编号 1–4 |
| 33.400 | 36.200 | `shift merge worker-1 worker-2 worker-4` | 表逐行出现；第 3 行 `refused (branch discarded)` |
| 36.200 | 38.000 | `git branch --list 'shift/*' \| wc -l` | `3` |

**为什么必须在这。** 这是 B 因子从"4"跳到"5"的地方：**branch 数量从 4 变成 3**。这一个数字变化同时完成了三件事：证明交付物是 git 对象、证明它真的会拒绝、证明"辞退"不是修辞而是 `branch -D`。42 秒里只有一个这样的机会，必须放在最后 8 秒——它要作为结尾的落点。

**1x 怎么自证（这是 C 因子的全部）。** 三条硬规则：

1. **PS1 带真实时钟**：`PS1='$(date +%T) $ '`。每一次 prompt 前面都有 `[07:12:04]` 这样的时间戳，跳切时它会跳（`07:12:11 → 07:13:51`），加速时它会连续流动。观众不需要相信我们，只需要看时钟。
2. **`merge` 段录 ≥20 秒真跑，只取尾部 2.8 秒**（`trimtail` = `-sseof -2.8`）。测试是真的跑了（表里的 `214 pass` 就是它跑出来的），剪掉的只是"等测试"的空白。
3. **禁止 `setpts`、禁止 `Set PlaybackSpeed` ≠ 1.0**。全片只有 `PlaybackSpeed 1.0` 一个值，写死在每个 tape 里。

**`.tape` 片段（4 份）**。四份共用一个 prelude（逐字相同，不许各写各的）；下面给出 **s5c 的完整文件**，另外三份只列"prelude 之后的那两行"。

```elixir
# tapes/s5c-merge.tape  ← 完整文件，可直接 `vhs tapes/s5c-merge.tape`
Output out/raw/s5c-merge.mp4
Set Shell bash
Set FontFamily "JetBrains Mono"
Set FontSize 26
Set Width 1920
Set Height 1080
Set Padding 0
Set Margin 0
Set Framerate 30
Set PlaybackSpeed 1.0
Set CursorBlink true

Hide
Type "cd ~/demo/acme-api && clear && PS1='$(date +%T) $ '"
Enter
Sleep 200ms
Show
Type@28ms "shift merge worker-1 worker-2 worker-4"
Enter
Sleep 4s
```

| tape | prelude 之后的两行 | 录到的总长约 | 取哪一段 |
|---|---|---|---|
| `s5a-log.tape` | `Type@30ms "git log --oneline -3"` / `Enter` / `Sleep 2.2s` | 2.4s | `trim 0.00 1.600` |
| `s5b-branches.tape` | `Type@30ms "git branch --list 'shift/*'"` / `Enter` / `Sleep 2.4s` | 2.6s | `trim 0.00 1.800` |
| `s5c-merge.tape` | 见上方完整文件 | 20–40s（真跑测试） | `trimtail 2.800` |
| `s5d-count.tape` | `Type@30ms "git branch --list 'shift/*' \| wc -l"` / `Enter` / `Sleep 2.2s` | 2.4s | `trim 0.00 1.800` |

拼接见 §10.5 `concat4()`；四段硬裁 1.6 / 1.8 / 2.8 / 1.8 秒，合计 **8.000**。

---

### S6 · 38.000–42.000 数字收束卡

**精确拍什么。** 黑底（`#0D0D0D`）、白字（`#FFFFFF`）、一个 `3.5`，左对齐、垂直居中、右侧留大片空。**不要**副标题、不要 logo、不要 `shift.dev`、不要 QR。`hours of autonomy` 这一句交给字幕层（见 §8.3），因为字幕可以被关掉，而关了字幕画面仍然是一个干净的数字。

**为什么必须在这。** D 因子。3.5 之前出现过 0 次，只在 README 里出现过——这不是疏忽，是策略：**一个数字只有在结尾第一次出现时才可被记住**。如果中途说了 3.5，或者同时说 2.2×，观众记下的会是"很多数字"。

**`.tape` 片段**：

```elixir
Output out/raw/s6-card.mp4
Set Shell bash
Set FontFamily "JetBrains Mono"
Set FontSize 180
Set Width 1920
Set Height 1080
Set Padding 0
Set Margin 0
Set Framerate 30
Set CursorBlink false
Set Theme { "name": "shift-void", "black": "#000000", "red": "#000000", "green": "#000000", "yellow": "#000000", "blue": "#000000", "magenta": "#000000", "cyan": "#000000", "white": "#FFFFFF", "brightBlack": "#000000", "brightRed": "#000000", "brightGreen": "#000000", "brightYellow": "#000000", "brightBlue": "#000000", "brightMagenta": "#000000", "brightCyan": "#000000", "brightWhite": "#FFFFFF", "background": "#000000", "foreground": "#FFFFFF", "selection": "#000000", "cursor": "#000000" }

Hide
Type "clear"
Enter
Sleep 200ms
# 关键：命令本身必须被 clear 擦掉，否则 FontSize 180 下 `$ echo …` 会占满两行、
# 并且 bash 会在 3.5 下面立刻回一个硕大的提示符。用 `clear; …; sleep 30`，
# 让可见窗口内只有那一个数字、没有提示符，也没有 ^C。
Hide
Type@40ms "clear; echo; echo; echo '   3.5'; sleep 30"
Enter
Sleep 400ms
Show
Sleep 4.2s
Ctrl+C
```

> FontSize 180 / 1920 宽 ≈ 17 列；纵向 1080 / (180×1.2) = 5 行。两个空行把 `3.5` 压到第 3 行，即视觉垂直中心。若渲染出来偏高，用 §10.5 的 `nudge()` 做 `pad` 微调，**不要**改 FontSize（FontSize 是跨形态的统一参数）。

---

## 5. 六个视觉原子

> 定义：**原子 = 在任意一个 3 秒窗口里都必须至少出现两个的东西。** 它们是"这是活的"的语法，不是装饰。

| # | 原子 | 定义（可判定） | 实现方式 | 出现在 | 判失败 |
|---|---|---|---|---|---|
| 1 | **会动光标** | 帧序列里能看到块状光标位置变化，或至少 2 帧/秒的闪烁 | `Set CursorBlink true`；命令用 `Type@25ms`–`Type@45ms` 让光标可见地走完 | S1（末尾）、S2、S5 全部 | 光标被 `tput civis` 藏掉；或整段没有任何打字 |
| 2 | **高亮框** | 一个 2px `#F5A524` 实线框，只框**一行**，停留 0.8–1.5s | ffmpeg `drawbox`（命令见 §10.5 `hi()`） | S2（白名单首行，1.2s）、S5c（`w-3 refused` 行，1.4s） | 框住多行；用箭头/圈/手绘；全片超过 6 次 |
| 3 | **打勾 todo** | 勾的**左侧时间戳**来自真实 commit 时间 | S3 的 `derive-todo.sh` → 真实 `git log` | S3 | 勾是手写在 tape 里的静态文本 |
| 4 | **一行现在时 thought** | 画面顶部**恰好一行**、现在时、可回溯到某条日志的末行 | `tail -1 log.txt` | S4b（常驻）、可选 S1 底行 | "正在分析…"这类拟人旁白；两行以上 |
| 5 | **终端绿 OK** | 绿必须是**程序自己打的 ANSI**（`22C55E`），不是后期上色 | 用 `grep --color` 或 CLI 自带色；**禁止**后期 `chromakey`/手绘绿块 | S1（`run` 状态）、S3（`☑`）、S4b（`+`）、S5c（`merged`） | 我们把某一行手动染绿去"强调" |
| 6 | **屏幕外变化** | 变化发生在**终端之外**、可被第三方在文件系统/git 里复查 | `git branch` 4→3；`.shift-worktrees/` 4 个目录；`ls` 文件数 18→21 | S4b、S5 | 全片只有终端内部的文字变化 |

**为什么是这六个。** 前五个是"活着的证据"（光标/框/勾/thought/绿），第六个是"真实发生过的证据"。缺前五个，片子像截图集；缺第六个，片子像动画。

**上限（防过载）**：高亮框 ≤6 次；光标之外的任何"动效"总数 ≤2（本片只用了一次 3.6s 的亮度呼吸，在 S6）。

---

## 6. 失败配额

**配额：2–3 次。** 本片实拍 **1 次主失败（worker-3 被辞退）+ 2 次微失败**（写在画面里、不占镜头时间）：

| 次 | 位置 | 失败 | 出现形式 |
|---|---|---|---|
| 主 | 33.4–36.2s | worker-3 `refused (branch discarded)` | merge 表第 3 行 + report 里的 `★☆☆☆☆ … 3 strays fired`（B 轨追加） |
| 微 1 | S2 的 `locked` 段 | 14 个文件被锁死，等于告诉观众"有 14 处不能碰" | 画面文字，不额外占时 |
| 微 2 | S4b 树里的 `+` | 只有 3 个新增文件（18→21），不是一次漂亮的 40 文件大改 | 画面文字 |

**四条硬约束**

1. **压到 3–6 秒**：主失败从"表里出现那一行"到"branch 数变成 3"，实测 33.4→38.0 = 4.6 秒。够看清，不够解释。
2. **必须是"我看到了什么 → 我改了什么"**：片子里只给"我看到了什么"（`refused (branch discarded)`）；"我改了什么"给在 **B 轨** 与 README：`note: worker-3 task needs a human to re-split it`。主片里**不许**加一句"所以我们建议…"——那是解释，不是证据。
3. **不得在前 30 秒**：0–30s 任何一帧不许出现 `stray` / `fired` / 红字 / `refused`。S1 的看板必须 4 行全 `run`。这一条如果破了，A 因子（一眼可懂）会被偷换成"一个会失败的工具"，观众的注意力从"并行"跑到"靠不靠谱"。
4. **对 shift 最有说服力的失败 = worker-3 被辞退。** 不是测试红、不是预算熔断、不是冲突——那三个都是"环境问题"或"参数问题"，观众会归因于外部。**只有"被辞退"是产品主动做的、有代价的决定**：它扔掉了一个已经花了 $0.92、写了 9 个 commit 的分支。一个愿意扔掉自己成果的工具，比一个只会展示成果的工具可信一个数量级。

**为什么不是 0 次失败。** 零失败的 demo 在工程师眼里等于"没跑过真实任务"。为什么不是 4 次：超过 3 次，观众的结论从"它敢扔东西"变成"它老出错"。

---

## 7. 双轨制

| | **A 轨 · 42 秒** | **B 轨 · 完整 1x 未剪辑** |
|---|---|---|
| 时长 | 42.000s | **9–14 分钟**（分章节，不做成 8 小时） |
| 目的 | 传播（X / HN 首屏 / README） | 可信度（有人质疑时丢这一条） |
| 任务 | **同一个**（`tasks/auth-night.md`，同一份 312 文件 repo，同一夜） | 同左 |
| 剪法 | 跳切 + 尾部裁切 | **不剪**（除了把 8 小时压成 timelapse，且标注压缩比） |
| 素材层 | L2 为主 | **L1 为主**（asciinema cast / OBS 真录） |

### B 轨章节表（发布在 YouTube / B 站，标题带 `raw`）

| # | 章节 | 时长 | 必须包含 |
|---|---|---|---|
| 1 | `22:00 · hire + run --detach` | 2:10 | 完整 `shift doctor` 13 项、`hire 4` 的 4 次串行 `worktree add`（**不剪**，包括 1.8 秒的等待） |
| 2 | **8 小时 timelapse** | 0:05 | **真实 8 小时、4 个终端同屏**、左上角常驻 `5760x speed · 22:00 → 06:00`（= 28800s / 5s，`full()` 里给出算术）、右下角跑真实时钟 |
| 3 | `01:38 · 四个终端 1x` | 3:20 | 4 个终端**各自 1x 连续 50 秒**，中间不切（证明确实同时） |
| 4 | `05:42 · 全部结束` | 0:40 | supervisor 退出、`supervisor.pid` 被删、`session.json` 变 `finished` |
| 5 | `07:12 · merge` | 4:30 | **完整、1x、不剪**：含 3 次 `pnpm smoke`（每次 ~6 秒）与 `w-3 refused` 那一刻 |
| 6 | `07:2x · report` | 1:10 | 完整 report 落屏，含 churn 行 |

### B 轨的三条硬要求

1. **8 小时 timelapse 必须是真的 8 小时。** 采集方式：OBS 以 1 fps 录整夜（或 `ffmpeg -f gdigrab -framerate 1 -i desktop` 定时抓帧），后处理压缩。屏幕上必须打出 **`5760x speed`**（算术见 §10.5 `full()`；换了时长就重算，不许照抄），不许含糊成"一整夜"。
2. **必须出现 4 个终端。** 不是 4 个窗口截图，是 4 个**同时在动**的终端。布局见 §10.4。这一条是 A 轨 S4a 的"完整版证据"——A 轨只有 3 条，因为 3 条能看清；B 轨给 4 条，因为 4 条能核对。
3. **B 轨的 BGM 为零。** 只有真实环境音与键盘声（如果录到了）。B 轨的可信度来自"没有一处是为镜头服务的"。

---

## 8. 音频

### 8.1 配乐类型与音量

| 项 | 规格 |
|---|---|
| 类型 | analog night drone + 极简 sub pulse；**无人声、无鼓、无旋律记忆点**（42 秒里出现旋律会抢 3.5） |
| BPM | 等效 72–78（只是 tremolo 呼吸频率，不是节拍） |
| 频段 | 主力 40–160Hz；2kHz 以上刻意衰减（避免与终端文字视觉竞争） |
| 首拍 | **3.000s**（不是 0.000s）。前 3 秒只有 −30 LUFS 底噪，让观众先"听见机房" |
| 母版 | **−16 LUFS integrated** · true peak ≤ **−1.5 dBTP** · LRA ≤ 11 |
| 音乐电平 | 相对母版 **−23 LUFS**；30.0–38.0s 自动 duck 到 **−34 LUFS**（让文字说话） |
| 单声道兼容 | 必须检查：`-ac 1` 折叠后不得有相位抵消（drone 用单声道源 + 轻微 stereo 延时） |

**兜底方案（无版权风险、字节可复现）**——直接合成 42 秒床：

```bash
ffmpeg -y \
 -f lavfi -i "sine=f=55:d=42" \
 -f lavfi -i "sine=f=110:d=42" \
 -f lavfi -i "anoisesrc=c=pink:a=0.02:d=42" \
 -filter_complex "[0]volume=0.50[a];[1]volume=0.16,tremolo=f=0.13:d=0.6[b];[2]lowpass=f=1200[c];[a][b][c]amix=inputs=3:normalize=0,afade=t=in:st=0:d=1.2,afade=t=out:st=40.4:d=1.6,alimiter=limit=0.7[out]" \
 -map "[out]" -ar 48000 -ac 2 out/audio/bed.wav
```

### 8.2 关键音效点（只有 3 个，多一个都毁）

| 时间 | 事件 | 做法 | 电平 |
|---|---|---|---|
| 3.000 | 首拍 / 任务落屏 | 40ms attack 的低频 hit（`sine=f=48:d=0.35` + `afade=t=out:st=0.05:d=0.3`） | −24 LUFS |
| 33.400 | **worker-3 被辞退** | 全片唯一一次下潜 + tape-stop：`sine=f=38:d=0.7` + `asetrate` 末段降 6%，然后 120ms 全静音 | −18 LUFS，然后 −∞ |
| 40.400 | 收尾 | bed 的 `afade out` 自然收干 | — |

**禁止**：键盘敲击声（合成的 click）、UI 提示音、"叮"、whoosh、任何在真实终端里不会出现的声音。**一次假音效的可疑度成本，等于一次 `setpts` 加速。**

### 8.3 静音可读字幕策略（这是硬指标，不是加分项）

**目标：把声音全关，任意取一帧，帧内自洽可读。** 三条规则：

1. **信息不重复。** 字幕只补画面**没有**的信息。S5 的画面已经有 `refused (branch discarded)`，字幕就写"三个合进来，一个被辞退"，不逐行读表。
2. **一屏一句，≤16 字，在画面下 1/6 区，纯黑描边（`BorderStyle=3`, `Outline=1`, `Shadow=0`）。** 不许放在画面中上部（会压住 `now:` 行与 merge 表）。
3. **允许 4 秒内无字幕**（S1 的 0–3s 无字幕），但**不许有 4 秒内无信息**。

`subs/zh.srt`（可直接用）：

```srt
1
00:00:00,000 --> 00:00:03,000
四个 agent 上夜班

2
00:00:03,000 --> 00:00:06,000
一句话派活，附一份文件白名单

3
00:00:06,000 --> 00:00:12,000
清单自己在推进

4
00:00:12,000 --> 00:00:21,000
三个工位，三个速度，同一条时间轴

5
00:00:21,000 --> 00:00:30,000
文件是真的多出来的

6
00:00:30,000 --> 00:00:33,400
早上 07:12，多出四个 branch

7
00:00:33,400 --> 00:00:38,000
三个合进来，一个被辞退

8
00:00:38,000 --> 00:00:42,000
建议上限 3.5 小时 · 这一班跑了 7 小时 42 分
```

---

## 9. 物料矩阵（6 形态）

> **铁律：每个形态单独渲染。禁止从 A 轨裁切/缩放得到任何其他形态。**（裁出来的字在高 DPI 屏上一定糊，且字宽比会变——`gate-visual` 应该拦这一类。）

| # | 形态 | 分辨率 | fps | 编码 / 码率 | 大小上限 | 时长 | 生成命令 |
|---|---|---|---|---|---|---|---|
| M1 | **42s 横版主片** | 1920×1080 | 30 | H.264 High@4.1，`crf 18`，`maxrate 12M bufsize 24M`，AAC 192k/48k | **24 MB**（实测预期 4–9 MB） | 42.000s | §10.5 `master()` |
| M2 | **30s 竖版 9:16** | 1080×1920 | 30 | H.264 High@**4.2**，`crf 20`，`maxrate 8M bufsize 16M`，AAC 160k | **20 MB** | 30.000s | §10.5 `vmix()` → `vertical()`（**竖版单独 tape**，非裁切） |
| M3 | **6s GIF** | 1080×1080 | 15 | GIF，两遍调色板，`max_colors=128`，`dither=sierra2_4a` | **≤5 MB（目标 2–3 MB）**，硬拦 10 MB | 6.000s | §10.5 `gif()` |
| M4 | **未剪辑 1x 版** | 1920×1080 | 30 | H.264 High@4.1，`crf 20`，`maxrate 10M`，AAC 192k | **≤320 MB** | 9–14 min | §10.5 `full()` |
| M5 | **可复现入口** | — | — | `tar --zstd` + `git bundle` + `repro.sh` | **≤40 MB** | — | §10.5 `repro()` |
| M6 | **截图 ×3** | 1920×1080 + **3840×2160（2× 几何重渲染，非放大）** | — | PNG | 每张 ≤1.2 MB / 2× ≤4 MB | — | §10.5 `shot()` |

**M3 的内容（单独排版，不复用主片帧）**：0.0–1.4s 敲 `shift report --session 2026-11-03-2200`；1.4–2.2s report 框落屏（59 列，90 列终端里居中偏左）；2.2–4.4s 停住，琥珀框只框 `worker-3 … 3 strays fired` 那一行；4.4–6.0s 停住。**首帧必须是完整 report 框**——很多客户端不自动播放，也不 hover。

`tapes/m3-gif.tape`（原生 1080×1080，不做任何缩放；`gif()` 里的 `scale=1080:-1` 在这条上是空操作）：

```elixir
Output out/raw/m3-report.mp4
Set Shell bash
Set FontFamily "JetBrains Mono"
Set FontSize 20
Set Width 1080
Set Height 1080
Set Padding 0
Set Margin 0
Set Framerate 30
Set PlaybackSpeed 1.0
Set CursorBlink true
Set Theme { "name": "shift-night", "black": "#1A1A1A", "red": "#EF4444", "green": "#22C55E", "yellow": "#F5A524", "blue": "#60A5FA", "magenta": "#C084FC", "cyan": "#22D3EE", "white": "#E6E6E6", "brightBlack": "#6B6B6B", "brightRed": "#F87171", "brightGreen": "#4ADE80", "brightYellow": "#FBBF24", "brightBlue": "#93C5FD", "brightMagenta": "#D8B4FE", "brightCyan": "#67E8F9", "brightWhite": "#FFFFFF", "background": "#0D0D0D", "foreground": "#E6E6E6", "selection": "#2A2A2A", "cursor": "#F5A524" }

Hide
Type "cd ~/demo/acme-api && clear"
Enter
Sleep 200ms
Show
Type@32ms "shift report --session 2026-11-03-2200"
Enter
Sleep 6s
```

高亮由 `gif()` 之前的一步 `hi` 加（同 §10.5，`y` 先量后填）：

```bash
ffmpeg -y -ss 2.9 -i out/raw/m3-report.mp4 -frames:v 1 out/check-report.png   # 看图定 y
hi out/raw/m3-report.mp4 out/raw/m3-hi.mp4 260 2.20 4.40
```

**M6 三张截图的选题**（决定别人转发时的信息密度）：

1. **report 框**（`SHIFT REPORT · … · 7h 42m` + `3 strays fired`）——从 `m3-report.mp4` 取 2.60s，42s 主片里没有这一刻（report 在 GIF 与 B 轨第 6 章）
2. **S4a 的三条速度不同**帧（从 42s 主片 15.0s 取）
3. **`3.5` 收束卡**（从 42s 主片 40.0s 取）

**路径约定**：README 第 20 行引用的是 `assets/out/demo.gif`。`05-MARKETING-PIPELINE §4.4` 规定候选产物落在 `gen/assets-candidate/`、由人 copy 进 `assets/`。**两者冲突，以 README 为准**：最终文件必须出现在 `assets/out/demo.gif`，候选产物留在 `gen/assets-candidate/`。

---

## 10. 录制方案

### 10.1 环境（WSL2 里录，不在 Windows 原生里录）

理由：`vhs` 依赖真 PTY + `ttyd`，Windows 原生路径是已知坑（容器/非真 PTY 环境常出空帧，见 `05-MARKETING-PIPELINE` 关于 GIF 不进 CI 的同一条判断）。被拍的产品是跨平台 Node CLI，在 WSL 里跑没有差异。

```bash
# === WSL2 · Ubuntu 24.04 ===
sudo apt update && sudo apt install -y ffmpeg fontconfig ttyd curl gpg

# vhs 0.12.1
curl -fsSL https://repo.charm.sh/apt/gpg.key | sudo gpg --dearmor -o /etc/apt/keyrings/charm.gpg
echo "deb [signed-by=/etc/apt/keyrings/charm.gpg] https://repo.charm.sh/apt/ * *" | sudo tee /etc/apt/sources.list.d/charm.list
sudo apt update && sudo apt install -y vhs

# 校验（三个都必须有输出）
vhs --version          # 期望 vhs 0.12.1
ttyd --version         # 期望 1.7.x
ffmpeg -version | head -1

# 字体：必须和 README 里的图同源
mkdir -p ~/.local/share/fonts
cp /mnt/e/aes/repos/shift/assets/fonts/JetBrainsMono-Regular.ttf ~/.local/share/fonts/
fc-cache -f && fc-list | grep -i "jetbrains mono"
```

### 10.2 目录

```
~/demo/                                  # 仓库同级，短路径（避开 Windows 260 字符天花板）
├── acme-api/                            # 被拍的 demo repo（312 个可分配文件）
│   ├── .shift/sessions/2026-11-03-2200/
│   └── tools/{todo.sh,tree.sh,derive-todo.sh}
└── .shift-worktrees/worker-{1,2,3,4}/   # shift 的默认布局：仓库同级，不在仓库内

repos/shift/shoot/                       # 拍摄工程（进 git，字节可复现）
├── tapes/{s1-board,s2-brief,s3-todo,s4-pane-a,s4-pane-b,s4-pane-c,s4-tree,s5a-log,s5b-branches,s5c-merge,s5d-count,s6-card}.tape
├── subs/zh.srt
├── out/{raw,seg,audio}/
└── scripts/{build.sh,segments.tsv,strips.sh}

repos/shift/assets/out/demo.gif          # README 引用的最终文件
```

### 10.3 多窗口布局（B 轨的 4 终端 / A 轨的 3 条）

**A 轨 S4a（3 条，vhs 分别渲染后拼）**——布局是"三条等高铁轨"，不是"三栏"：

```
┌──────────────────────────────────────────────────────────────┐
│ A · logs            shift logs worker-1 -f  (≈8 行/秒)       │  360px
├──────────────────────────────────────────────────────────────┤
│ B · worktree        git status / log        (≈1.4 行/秒)     │  360px
├──────────────────────────────────────────────────────────────┤
│ C · tree            find src/util           (1 次/2.2 秒)    │  360px
└──────────────────────────────────────────────────────────────┘
                        1920 × 1080
```

为什么是横条而不是三栏：三栏 → 每栏 640px → 字被压到 6px/字符，手机上完全不可读；横条保留 1920 全宽（160 列），**速度差反而更容易看出来**（同宽的轨道上，滚动速率的差异是横向对比）。

**B 轨（4 个真终端，2×2）**——用 Windows Terminal / tmux 的固定 pane 布局：

```bash
# tmux 4 pane，等分 2×2，每个 pane 一个 worker
tmux new-session -d -s shoot -x 240 -y 60
tmux split-window -h -t shoot
tmux split-window -v -t shoot:0.0
tmux split-window -v -t shoot:0.1
tmux select-layout -t shoot tiled
# 四个 pane 分别：
#   p0: shift logs worker-1 -f
#   p1: shift logs worker-2 -f
#   p2: shift logs worker-3 -f
#   p3: while :; do clear; shift ls; sleep 1; done
tmux attach -t shoot
```

### 10.4 `segments.tsv`（剪辑的唯一真相）

```tsv
seg	start	dur	src	ss
01	0.000	3.000	out/raw/s1-board.mp4	1.20
02	3.000	3.000	out/raw/s2-brief.mp4	0.60
03	6.000	6.000	out/raw/s3-todo.mp4	0.00
04	12.000	9.000	out/raw/s4-strips.mp4	0.00
05	21.000	9.000	out/raw/s4-tree.mp4	0.00
06	30.000	8.000	out/raw/s5-result.mp4	0.00
07	38.000	4.000	out/raw/s6-card.mp4	0.00
```

### 10.5 ffmpeg 后处理（每条都可直接粘贴；PowerShell 用户建议 `wsl` 进去跑）

```bash
cd ~/repos/shift/shoot
mkdir -p out/seg out/audio assets

# 版本前提：-fps_mode / -sseof 需要 ffmpeg >= 5.1（推荐 6.x/7.x）。
# ffmpeg 4.x 请把 -fps_mode cfr 全部替换为 -vsync cfr，并把 -sseof -2.8 改成 -ss <?>（见 concat4 注释）。

# ---------- 通用编码参数（所有段必须完全一致，否则 concat 会失败） ----------
# ENC = -c:v libx264 -preset slow -crf 18 -profile:v high -level:v 4.1 -pix_fmt yuv420p -r 30 -fps_mode cfr -an

# 1) 单段裁切（-ss 在 -i 前 = 快速且精确；-fps_mode cfr 保证 CFR）
trim() { ffmpeg -y -ss "$3" -t "$4" -i "$1" -c:v libx264 -preset slow -crf 18 \
  -profile:v high -level:v 4.1 -pix_fmt yuv420p -r 30 -fps_mode cfr -an \
  -movflags +faststart "$2"; }

# 1b) 取尾部 N 秒（用于 merge 段：录了 20 多秒，只要表已完成的最后 2.8 秒）
trimtail() { ffmpeg -y -sseof "-$3" -i "$1" -t "$3" -c:v libx264 -preset slow -crf 18 \
  -profile:v high -level:v 4.1 -pix_fmt yuv420p -r 30 -fps_mode cfr -an \
  -movflags +faststart "$2"; }

# 2) 三条横条 → 1080p（先统一尺寸，避免 vstack 因 1px 差异失败）
strips() {
  ffmpeg -y -i out/raw/s4-pane-a.mp4 -i out/raw/s4-pane-b.mp4 -i out/raw/s4-pane-c.mp4 \
   -filter_complex "\
[0:v]trim=0:9,setpts=PTS-STARTPTS,scale=1920:360:flags=lanczos,setsar=1,drawtext=fontfile=$HOME/.local/share/fonts/JetBrainsMono-Regular.ttf:text='A · logs':x=24:y=12:fontsize=20:fontcolor=0xF5A524[a];\
[1:v]trim=0:9,setpts=PTS-STARTPTS,scale=1920:360:flags=lanczos,setsar=1,drawtext=fontfile=$HOME/.local/share/fonts/JetBrainsMono-Regular.ttf:text='B · worktree':x=24:y=12:fontsize=20:fontcolor=0xF5A524[b];\
[2:v]trim=0:9,setpts=PTS-STARTPTS,scale=1920:360:flags=lanczos,setsar=1,drawtext=fontfile=$HOME/.local/share/fonts/JetBrainsMono-Regular.ttf:text='C · tree':x=24:y=12:fontsize=20:fontcolor=0xF5A524[c];\
[a][b][c]vstack=inputs=3[v]" \
   -map "[v]" -t 9 -c:v libx264 -preset slow -crf 18 -profile:v high -level:v 4.1 \
   -pix_fmt yuv420p -r 30 -fps_mode cfr -an out/raw/s4-strips.mp4
}

# 3) S5 四段拼接（1.6 + 1.8 + 2.8 + 1.8 = 8.000；merge 段取尾部 2.8s = 表已完成的时刻）
#    四段全部重编码（不混用 -c copy：copy 的 GOP/时间基不一致，concat 会错位或黑帧）
concat4() {
  trim out/raw/s5a-log.mp4      out/seg/s5a.mp4 0.00 1.600
  trim out/raw/s5b-branches.mp4 out/seg/s5b.mp4 0.00 1.800
  trimtail out/raw/s5c-merge.mp4 out/seg/s5c.mp4 2.800      # 取尾部 2.8s
  trim out/raw/s5d-count.mp4    out/seg/s5d.mp4 0.00 1.800
  printf "file 'out/seg/s5a.mp4'\nfile 'out/seg/s5b.mp4'\nfile 'out/seg/s5c.mp4'\nfile 'out/seg/s5d.mp4'\n" > out/seg/s5.txt
  ffmpeg -y -f concat -safe 0 -i out/seg/s5.txt -c:v libx264 -preset slow -crf 18 \
    -profile:v high -level:v 4.1 -pix_fmt yuv420p -r 30 -fps_mode cfr -an \
    out/raw/s5-result.mp4
}
# 尾部取法（ffmpeg < 5.1 时手工版）：先 ffprobe 拿时长 D，再 -ss $(echo "$D-2.8" | bc)
#   D=$(ffprobe -v error -show_entries format=duration -of csv=p=0 out/raw/s5c-merge.mp4)
#   trim out/raw/s5c-merge.mp4 out/seg/s5c.mp4 $(echo "$D-2.8" | bc) 2.800

# 4) 高亮框（`hi` = 一个 2px 琥珀框只框一行，用于 S2 与 S5c）
#    参数：输入 输出 y坐标 起 止
hi() { ffmpeg -y -i "$1" -vf "drawbox=x=32:y=$3:w=1856:h=40:color=0xF5A524@1.0:t=2:enable='between(t,$4,$5)'" \
  -c:v libx264 -preset slow -crf 18 -profile:v high -level:v 4.1 -pix_fmt yuv420p -r 30 -an "$2"; }

# 5) S6 微调（只在垂直位置偏高时用）
nudge() { ffmpeg -y -i "$1" -vf "crop=1920:1080:0:0,pad=1920:1080:0:-40:color=black" -c:v libx264 \
  -preset slow -crf 18 -pix_fmt yuv420p -r 30 -an "$2"; }

# 6) 42s 主片：逐段裁切 → concat → 挂音轨
#    注意：02 与 06 读的是「已加高亮框」的 *-final.mp4（见 build.sh 里的 hi 两步），
#    不是 raw 原件——高亮必须在裁切之前烘进画面，否则时间码对不上。
master() {
  trim out/raw/s1-board.mp4   out/seg/01.mp4 1.20 3.000
  trim out/raw/s2-final.mp4   out/seg/02.mp4 0.60 3.000
  trim out/raw/s3-todo.mp4    out/seg/03.mp4 0.00 6.000
  trim out/raw/s4-strips.mp4  out/seg/04.mp4 0.00 9.000
  trim out/raw/s4-tree.mp4    out/seg/05.mp4 0.00 9.000
  trim out/raw/s5-final.mp4   out/seg/06.mp4 0.00 8.000
  trim out/raw/s6-card.mp4    out/seg/07.mp4 0.00 4.000
  : > out/seg/list.txt
  for f in out/seg/0[1-7].mp4; do echo "file 'out/seg/$(basename "$f")'" >> out/seg/list.txt; done
  ffmpeg -y -f concat -safe 0 -i out/seg/list.txt \
    -i out/audio/bed.wav \
    -filter_complex "[1:a]loudnorm=I=-23:TP=-1.5:LRA=11[m];[m]loudnorm=I=-16:TP=-1.5:LRA=11[a]" \
    -map 0:v -map "[a]" -c:v copy -c:a aac -b:a 192k -ar 48000 -ac 2 \
    -t 42.000 -movflags +faststart out/shift-42s.mp4
  ffprobe -v error -show_entries format=duration,size -show_entries stream=codec_name,width,height,r_frame_rate,bit_rate \
    -of default=noprint_wrappers=1 out/shift-42s.mp4
}
# 若已把三个音效点烘进 bed.wav（推荐：在 §8.2 里用 amix 合成一条 42.000s 的 mix.wav），
# 就把上面改成单音轨：-i out/audio/mix.wav -map 0:v -map 1:a -c:a aac …（更省事，少一个滤镜链出错点）。

# 7) 字幕烧录（注意：Windows 下 subtitles 滤镜的 C\: 转义是全流程最常见的失败点。
#    解法：cd 到 subs/ 的父目录，用相对路径，绝不用绝对 Windows 路径）
burn() { ffmpeg -y -i out/shift-42s.mp4 -vf "subtitles=subs/zh.srt:force_style='FontName=Noto Sans CJK SC,FontSize=22,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=3,Outline=1,Shadow=0,MarginV=54,Alignment=2'" \
  -c:v libx264 -preset slow -crf 18 -profile:v high -level:v 4.1 -pix_fmt yuv420p \
  -c:a copy -movflags +faststart out/shift-42s-zh.mp4; }

# 8) 竖版：单独 tape 重排（Set Width 1080 / Height 1400 / FontSize 26 / Columns 75 → pad 到 1920 高）
#    五个竖版 tape 全是 A 轨同名段的竖排版，只有几何不同，命令一字不改（同一条只读命令，不重跑逻辑）：
#      v-s1.tape  Width 1080 Height 1400 FontSize 24   → v-s1.mp4    (3.000)
#      v-s3.tape  Width 1080 Height 1400 FontSize 26   → v-s3.mp4    (6.000)
#      v-s4.tape  三条 1080×330 横条 vstack（FontSize 18）→ v-s4.mp4  (6.000)
#      v-s5.tape  Width 1080 Height 1400 FontSize 24   → v-s5.mp4    (8.000，四段 1.6/1.8/2.8/1.8)
#      v-s6.tape  Width 1080 Height 1400 FontSize 150  → v-s6.mp4    (4.000)
#      m3-gif.tape Width 1080 Height 1080 FontSize 20 → m3-report.mp4 (6.000，report 框)
vmix() {   # 3 + 3 + 6 + 6 + 8 + 4 = 30.000
  trim out/raw/v-s1.mp4 out/seg/v1.mp4 0.00 3.000
  trim out/raw/s2-brief.mp4 out/seg/v2.mp4 0.60 3.000   # 竖版 S2 复用横版（单栏内容，可缩放）
  trim out/raw/v-s3.mp4 out/seg/v3.mp4 0.00 6.000
  trim out/raw/v-s4.mp4 out/seg/v4.mp4 0.00 6.000
  trim out/raw/v-s5.mp4 out/seg/v5.mp4 0.00 8.000
  trim out/raw/v-s6.mp4 out/seg/v6.mp4 0.00 4.000
  : > out/seg/vlist.txt
  for f in out/seg/v[1-6].mp4; do echo "file 'out/seg/$(basename "$f")'" >> out/seg/vlist.txt; done
  ffmpeg -y -f concat -safe 0 -i out/seg/vlist.txt -c:v libx264 -preset slow -crf 20 \
    -profile:v high -level:v 4.2 -pix_fmt yuv420p -r 30 -fps_mode cfr -an \
    -vf "scale=1080:-2:flags=lanczos,pad=1080:1920:0:0:color=0x0D0D0D,setsar=1" \
    out/raw/v-master.mp4
}
vertical() {
  ffmpeg -y -i out/raw/v-master.mp4 -vf "scale=1080:-2:flags=lanczos,pad=1080:1920:0:0:color=0x0D0D0D,setsar=1" \
    -c:v libx264 -preset slow -crf 20 -profile:v high -level:v 4.2 \
    -maxrate 8M -bufsize 16M -pix_fmt yuv420p -r 30 -fps_mode cfr \
    -c:a aac -b:a 160k -ar 48000 -ac 2 -t 30.000 -movflags +faststart out/shift-30s-vertical.mp4; }

# 9) GIF（两遍调色板，与 05-MARKETING-PIPELINE 完全一致；源已是原生 1080×1080，scale 为空操作）
gif() {
  ffmpeg -y -ss 0 -t 6 -i out/raw/m3-hi.mp4 -vf \
   "fps=15,scale=1080:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a:diff_mode=rectangle" \
   -loop 0 assets/out/demo.gif
  du -h assets/out/demo.gif    # 目标 ≤5MB；>10MB 直接判失败
  ffprobe -v error -show_entries stream=width,height,nb_frames -of default=nw=1 assets/out/demo.gif
}

# 10) 截图（3 张；1920×1080。2× 版不是把这张放大，而是同一 tape 用 2× 几何重渲染一次：
#     Set Width 3840 / Set Height 2160 / FontSize ×2 → 出 shot-*-2x.png。放大出来的字是糊的，gate-visual 该拦。）
shot() {
  ffmpeg -y -ss 2.60 -i out/raw/m3-report.mp4   -frames:v 1 assets/out/shot-report.png   # report 框
  ffmpeg -y -ss 15.0 -i out/shift-42s-zh.mp4    -frames:v 1 assets/out/shot-strips.png   # 三条三速
  ffmpeg -y -ss 40.0 -i out/shift-42s-zh.mp4    -frames:v 1 assets/out/shot-35.png       # 3.5
  ls -lh assets/out/*.png; }

# 11) 可复现入口
repro() {
  git -C ~/demo/acme-api bundle create out/repro/acme-api.bundle --all
  tar --zstd -cf out/repro/session.tar.zst -C ~/demo/acme-api .shift/sessions/2026-11-03-2200
  tar --zstd -cf out/repro/shoot.tar.zst -C . tapes subs scripts
  ls -lh out/repro/    # 三个包合计 ≤40MB
}

# 12) B 轨完整版（M4）：L1 素材拼接，只做三件事——拼章、压 8 小时 timelapse、补一章标题卡
#     输入是 OBS 的真录屏（1080p30，中间文件用 -crf 14 保质量）与 timelapse 帧序列
full() {
  # 12a) 8 小时 timelapse = 5.000 秒 → 压缩比 28800/5 = 5760×
  #      采集：1 fps 抓帧，整夜 = 8×3600 = 28800 帧
  #      抽帧：每 192 帧取 1 帧 → 150 帧；按 30fps 播放 = 5.000s
  #      校验：192 真实秒/输出帧 × 30 输出帧/秒 = 5760×（屏幕上的数字必须是这个）
  ffmpeg -y -framerate 1 -i out/raw/timelapse/%06d.png -vf \
    "select='not(mod(n\,192))',setpts=N/30/TB,scale=1920:1080:flags=lanczos,drawtext=fontfile=$HOME/.local/share/fonts/JetBrainsMono-Regular.ttf:text='5760x speed  ·  22:00 to 06:00':x=48:y=48:fontsize=28:fontcolor=0xF5A524,setsar=1" \
    -r 30 -c:v libx264 -preset slow -crf 20 -profile:v high -level:v 4.1 -pix_fmt yuv420p \
    out/seg/ch2-timelapse.mp4
  ffprobe -v error -show_entries format=duration -of csv=p=0 out/seg/ch2-timelapse.mp4   # 必须 ≈5.000
  # 12b) 五章真录像原样入列（不剪、不调色、不提速）
  printf "file 'out/seg/ch1.mp4'\nfile 'out/seg/ch2-timelapse.mp4'\nfile 'out/seg/ch3.mp4'\nfile 'out/seg/ch4.mp4'\nfile 'out/seg/ch5.mp4'\nfile 'out/seg/ch6.mp4'\n" > out/seg/full.txt
  ffmpeg -y -f concat -safe 0 -i out/seg/full.txt -i out/audio/room.wav \
    -c:v libx264 -preset slow -crf 20 -profile:v high -level:v 4.1 \
    -maxrate 10M -bufsize 20M -pix_fmt yuv420p -r 30 -fps_mode cfr \
    -c:a aac -b:a 192k -ar 48000 -ac 2 -movflags +faststart out/shift-raw-full.mp4
  ffprobe -v error -show_entries format=duration,size -of default=nw=1 out/shift-raw-full.mp4
}
```

**校验（拍完必须跑）**：

```bash
# 0) 滤镜冒烟测试（10 秒内确认本机 ffmpeg 有本规格用到的每一个滤镜）
for f in trim concat scale pad drawbox subtitles loudnorm palettegen paletteuse vstack; do
  ffmpeg -hide_banner -filters 2>/dev/null | grep -q " $f " && echo "ok   $f" || echo "MISS $f"
done

# 时长必须是 42.000 ± 0.010
ffprobe -v error -select_streams v:0 -show_entries stream=width,height,r_frame_rate,nb_frames -show_entries format=duration -of default=nw=1 out/shift-42s.mp4

# 全片不能有 >1.1 的 PTS 跳跃（跳切是允许的，跳帧 30fps 以上不允许）
ffmpeg -v error -i out/shift-42s.mp4 -vf "select='gt(scene,0.4)',showinfo" -f null - 2>&1 | grep -c showinfo

# 静音测试：抽出 6 帧，人工确认帧内自洽
for t in 1.0 4.5 9.0 16.0 34.0 40.0; do
  ffmpeg -y -ss $t -i out/shift-42s-zh.mp4 -frames:v 1 out/check-$t.png; done
```

### 10.6 一键 `scripts/build.sh`（可复制运行）

```bash
#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p out/raw out/seg out/audio out/repro assets/out

# 0) 前置：session 必须是 finished 且数字已冻结（见 §12.2）
[ -f ~/demo/acme-api/.shift/sessions/2026-11-03-2200/session.json ] || { echo "no session"; exit 1; }
command -v vhs >/dev/null && command -v ffmpeg >/dev/null && command -v ttyd >/dev/null

# 1) 渲染所有 tape（S1 必须在 run 期间单独录，见 §4.1；v-* 是竖版专用重排 tape）
for t in tapes/s2-brief.tape tapes/s3-todo.tape tapes/s4-pane-a.tape tapes/s4-pane-b.tape \
         tapes/s4-pane-c.tape tapes/s4-tree.tape tapes/s5a-log.tape tapes/s5b-branches.tape \
         tapes/s5c-merge.tape tapes/s5d-count.tape tapes/s6-card.tape tapes/m3-gif.tape \
         tapes/v-s1.tape tapes/v-s3.tape tapes/v-s4.tape tapes/v-s5.tape tapes/v-s6.tape; do
  echo "== $t"; vhs "$t"
done

# 2) 合成
source scripts/filters.sh     # 上面 §10.5 的 11 个函数
strips
concat4
# 高亮框要在裁切前烘进画面；y 值必须量出来，不能猜：
#   ffmpeg -y -ss 4.5 -i out/raw/s5-result.mp4 -frames:v 1 out/check-merge.png   → 看图定 y
hi out/raw/s2-brief.mp4  out/raw/s2-final.mp4 120 0.90 2.10
hi out/raw/s5-result.mp4 out/raw/s5-final.mp4 470 4.00 5.40
master
burn

# 3) 六个形态
vmix; vertical; gif; shot; repro     # vmix = 把 v-s1..v-s6 拼成 30.000s 的 v-master.mp4
# full                               # B 轨单独构建：只在今晚的 OBS 素材到位后跑（见 §7 / §10.5 第 12 条）

# 4) 自检
ffprobe -v error -show_entries format=duration,size -of default=nw=1 out/shift-42s.mp4
du -h assets/out/demo.gif out/shift-30s-vertical.mp4
```

---

## 11. 劝退清单（18 条，每条附反面例子）

| # | 不要 | 反面例子（它会具体长什么样） | 为什么毁片 |
|---|---|---|---|
| 1 | **不要任何形式的加速** | `setpts=0.5*PTS`、`Set PlaybackSpeed 2.0`、录 60fps 播 30fps、或把 6 秒的 `pnpm test` 剪成 0.4 秒连续播放 | C 因子是除数。一处加速被识破，全片归零，观众会默认"其他也是假的" |
| 2 | **不要在 tape 里手打输出** | `Type "echo 'worker-3  ★☆☆☆☆  3 strays fired'"` | 这是 L3，等于伪造。观众只要 `shift report` 跑一次就知道真格式 |
| 3 | **不要 logo / 片头 / 淡入** | 0–2s 一个琥珀色工牌 Logo 旋转出现，配 3 秒 whoosh | 前 3 秒是 A 因子的全部预算。片头 = 把最贵的位置卖给品牌 |
| 4 | **不要出镜、不要手** | 一个人坐桌前敲键盘的 B-roll，桌上放咖啡 | 把"工具的自主性"降级成"人的勤快"，与 logline 直接矛盾 |
| 5 | **不要旁白讲架构** | "shift 基于 git worktree 实现变更隔离，每个 worker 独享…" | 42 秒里任何一句解释都会砍掉一次打勾。架构属于 README 第 76 行，不属于主片 |
| 6 | **一条片子只讲一个新概念** | 同一支片里讲 worktree、硬熔断、越界丢弃、review 带宽 | D 因子（可复述）只需要一句话："3 个合进来，1 个被辞退"。四个概念 = 零个 |
| 7 | **不要三条轨道同速** | 三条 pane 都用 `sleep 0.7` 刷新，看起来像同一画面复制三份 | 同速会读成"循环 GIF"，S4a 的证据价值归零。速度差必须来自**命令本身** |
| 8 | **不要零失败** | 4 个 worker 全部 `merged`，report 全 4 星 | 工程师的默认解释是"没跑真实任务"。有 1 次被辞退，其他结果才可信 |
| 9 | **不要在 30 秒前泄露失败** | 冷开场的看板里 worker-3 是黄色 `stray` | 前 30 秒的任务是"建立并行"，一旦出现异常色，观众的注意力永久转向"靠不靠谱" |
| 10 | **不要在失败处道歉或解释** | "这里 worker-3 是因为演示环境的路径问题所以…" | 一解释，主动决定就变成意外。B 轨与 README 负责解释（`note: … needs a human to re-split it`），主片只给事实 |
| 11 | **不要拟人旁白** | 屏幕上出现 `thinking about the best approach…` 或 `I'm on it!` | 假内心活动是最好抓的一种造假（它不可能出现在任何 harness 的 stdout 里） |
| 12 | **不要合成音效** | 打字机 click、`叮`、whoosh、UI 音 | 一次假音效 ≈ 一次加速的可疑度成本 |
| 13 | **不要风格化终端** | Dracula/Nord 主题、圆角窗口、macOS 三点、投影、3D 倾斜、外发光 | 品牌色只有三个：`#F5A524` / `#1A1A1A` / `#22C55E`。装饰越多，越像"产品宣传片" |
| 14 | **不要字幕复读画面** | 画面 already 有 `refused (branch discarded)`，字幕再逐行读 report 的五行 | 静音可读 ≠ 全量转写。重复会让观众读两遍同一句话，等于浪费一半时间 |
| 15 | **不要在结尾放 CTA** | `3.5` 之后接 Logo + `shift.dev` + GitHub 星星动画 + QR 码 | 结尾唯一的作用是留下那个数字。放了三样东西，一个都记不住 |
| 16 | **不要跨形态裁切** | 从 1920×1080 裁出 1080×1080 的 GIF，字被压到 6px/字符 | 竖版与 GIF 必须单独排版；裁切后的字宽比错，`gate-visual` 该拦 |
| 17 | **不要把某行手动染绿去强调** | 后期给 `merged` 加一个绿色高亮块 | 绿色必须是程序自己打的 ANSI。一旦观众发现绿色是加的，"绿=成功"这套语义就失效（原子 5） |
| 18 | **不要超过 42 秒** | 1:47 的"完整功能演示"当主片发 X | 前 3 秒决定 90% 的滑走；长度超过 60 秒，完播率会把算法推荐吃掉 |

---

## 12. 拍摄前准备清单

### 12.1 demo repo 该长什么样（拍不成，90% 是 repo 的问题不是镜头的问题）

| 项 | 要求 | 为什么 |
|---|---|---|
| 规模 | **312 个可分配源文件**（与 `01-PRD §3.1` 的 U1 一致） | 4 个 worker 各 78 个左右，`head -18 prompt.md` 才有足够长的白名单 |
| 目录结构 | `src/{auth,http,billing,util}` + `test/`，前两级目录之间文件数均衡（`imbalance < 0.35`） | 否则 `hire` 会报 `single-dir` / `dominated-group` 拒绝切分 |
| locked | 恰好 **14 个 glob**：`package.json`、`package-lock.json`、`tsconfig.json`、`.gitignore`、`.shift/**` 等 | S2 的画面里要看到"14 个不能碰"，这个数字和 `init` 输出对得上 |
| 测试 | `testCommand` = `npm run smoke`，**214 个断言，实测 < 6 秒**（`hyperfine --warmup 3`） | merge 表里的 `214 pass` 必须是真跑的；超过 8 秒会把 S5 的剪接点拉太长 |
| 覆盖率 | 起始 **42%**，跑完 **63.8%**（用真实 `c8`/`nyc` 输出） | report 的团队行就是这两个数 |
| 依赖 | `node_modules` 从主仓**符号链接**进 worktree（`shareDeps: true`）；`.env` 存在且在 `.gitignore` 里 | worktree 里没依赖，agent 整夜在"探索"上烧钱，拍出来全是 `not found` |
| 网络 | 全程离线可跑（`npm ci --offline` 可用；测试不碰网） | 拍摄夜不能因为 npm 抖动毁掉 |
| 确定性 | 测试不随机、不依赖时间戳；`git config rerere.enabled true` | 重拍一次必须得到同样的 `214 pass` |
| 分支保护 | `main` 干净、`origin/main` 不 ahead；拍摄夜不许有人推 `main` | `merge` 会检查 `tip ≠ session.baseCommit` 并退出 3 |
| 路径 | `/home/<u>/demo/acme-api`（**短路径**） | worktree 在 `~/demo/.shift-worktrees/`，规避 Windows 260 字符与 `.git` 文本文件陷阱 |
| 磁盘 | ≥ 16 GB 空闲 | 4 个 worktree + 日志（`shift logs` 头部显示 `41.2 MB` 是正常量级） |

### 12.2 数据 prep 到什么程度（三张冻结表，缺一张不许开拍）

**表 1 · 事实冻结（拍摄夜 06:30 之后不许再变）**

| fact | 值 | 来源 | 用在哪 |
|---|---|---|---|
| session id | `2026-11-03-2200` | `session.json` | 每一段 |
| 班次时长 | `7h 42m` | `session.json` | S6 字幕、report |
| 总花费 | `$6.17` / 人均 `$1.54` | `worker.json` 求和 | report、S1 的 `$` 列末值 |
| 覆盖率 | `42% → 63.8%` | `testCommand` 输出 | report 团队行 |
| worker-3 | `3 strays` · `$0.92` · `fired` | `worker.json.guard` | S5c 的 `refused` 行 |
| branch 数 | hire 后 **4** → merge 后 **3** | `git branch --list 'shift/*'` | S5b / S5d |

> **铁律：数字服从拍摄，不服从文案。** 如果拍摄夜跑出 `6h 51m` / `$5.44`，就改 README 的样例框，**不要**去改片子或手打数字。README 与片子必须是同一夜。

**表 2 · 时间戳表**（S3 的 5 个跳切点、S5 的 4 个 prompt 时间）

```bash
# 拍摄前生成，写进 scripts/timestamps.tsv
git -C ~/demo/.shift-worktrees/worker-1 log --reverse --no-merges --format='%ad%x09%s' --date=format:%H:%M
date +%T   # 每个 S5 镜头开拍时记一次
```

**表 3 · 画面对齐表**（防"文案说 3 个、画面是 4 个"这类事故）

| 断言 | 画面上能在哪一帧核对 |
|---|---|
| 4 个 worker | S1 的第 1 帧 |
| 4 条 branch | S5b 的最后一帧 |
| 3 条 branch | S5d 的最后一帧 |
| `3 strays` | S5c 表的第 3 行 |
| `3.5` | S6 全帧 |

### 12.3 时间预算（一个人也能拍完；机器跑一夜，人不熬夜）

| 时点 | 工作 | 人工 | 机器 |
|---|---|---|---|
| T-10 天 | 建 demo repo（312 文件 / 214 测试 / 覆盖率 42%），跑通 `init → hire → run → merge → report` | 4 h | — |
| T-3 天 | 干跑一次完整夜班（不求好看，只求没有意外）；量 `npm run smoke` 耗时；校准 locked 到 14 个 | 2 h | 一夜 |
| T-1 天 | 装 WSL 环境、字体、vhs/ttyd/ffmpeg；跑一遍全部 tape 的空镜（对着假 session）；写 `todo.txt`/`tree.sh`/`hire` 参数 | 3 h | — |
| **T-0 21:30** | `shift doctor` → `hire 4` → `run --detach`；**22:47–23:05 录 S1 与 S2**（唯一必须人在场的 18 分钟：一个跑在看板 + 一个 `head prompt.md`） | 0.5 h | 起跑 |
| T-0 22:10 | 开 OBS 1fps 整夜录（B 轨 timelapse 与 4 终端 1x 的素材） | 0.1 h | 8 h |
| **T+1 06:30** | 冻结数字（表 1）；`git branch` 确认 4 条；录 S3/S4/S5/S6（全部只读 + 一次 merge） | 3 h | — |
| T+1 14:00 | 剪辑：`build.sh` → 6 形态 → 静音测试 → 三张截图 | 5 h | — |
| T+2 | 复核：hash 可 `git show`、时长 42.000、GIF ≤5MB、竖版单独排版 | 1.5 h | — |
| **合计** |  | **≈19 h 人工 + 1 夜机器** |  |

### 12.4 开拍前 25 项自检（逐项打勾，缺一项不开机）

- [ ] `vhs --version` = 0.12.1；`ttyd` / `ffmpeg` 都在 `PATH`
- [ ] `fc-list | grep -i jetbrains` 有输出
- [ ] demo repo 在工作树根，`git status` 干净
- [ ] `shift doctor` 13 项全绿，记录第 4 项的路径预算数字
- [ ] `shift hire 4 --dry-run` 输出 4 行、`imbalance < 0.35`、**不落盘**
- [ ] `npm run smoke` 实测 < 6 秒，且断言数 = 214
- [ ] 覆盖率起始值 = 42%（`c8 report` 截图存档）
- [ ] `.shift-worktrees/` 在**仓库同级**，不在仓库内
- [ ] `node_modules` 在 worktree 里可用（`test -d ../.shift-worktrees/worker-1/node_modules`）
- [ ] `.env` 存在且被 ignore
- [ ] 4 个 worktree 里都没人开着编辑器（Windows 上会锁文件）
- [ ] `.shift/sessions/<sid>/workers/*/prompt.md` 存在且 ≥ 40 行
- [ ] `tools/derive-todo.sh` 已跑，`todo.txt` 有 5 行
- [ ] `tools/todo.sh 3` 手跑一次，勾的颜色与时间戳正确
- [ ] `tools/tree.sh` 手跑一次，`+` 出现在 ≥3 个文件上
- [ ] `PS1='$(date +%T) $ '` 在 WSL 里生效（S5 用）
- [ ] 时区固定：`timedatectl` / `TZ=Asia/Shanghai`，否则 report 的时间戳会漂
- [ ] 屏幕分辨率 1920×1080、缩放 100%（VHS 不受影响，但 OBS/B 轨受影响）
- [ ] OBS 场景就绪：1080p30、1fps timelapse 配置、4 pane 的 tmux 会话名
- [ ] `scripts/segments.tsv` 已写，合计数 = 42.000
- [ ] `subs/zh.srt` 已写，8 条，时间码与 `segments.tsv` 对齐
- [ ] `out/{raw,seg,audio}` 目录存在，磁盘 ≥ 30 GB
- [ ] 三个音效点的 wav 已生成（`bed.wav` / hit / sub）
- [ ] 关掉所有桌面通知、输入法悬浮窗、屏保、自动更新
- [ ] 有一个人独立核对过"数字服从拍摄"这条：表 1 与 README 样例框一致

---

## 13. 验收（拍完怎么知道成了）

| # | 检查 | 通过条件 |
|---|---|---|
| 1 | 时长 | `ffprobe` 报 `42.000 ± 0.010` |
| 2 | 静音测试 | 关闭声音看两遍，能完整讲出 logline；任意抽 6 帧，帧内自洽 |
| 3 | 一秒测试 | 把第 1 秒静帧给 5 个人看，≥4 人说"好几个任务在同时跑" |
| 4 | 可核对 | 片中的每个 hash 都能 `git show`；每个 branch 名都能 `git branch` 现形 |
| 5 | 无加速 | 全片只有 `PlaybackSpeed 1.0`；`grep -r "setpts" shoot/tapes/` 无结果 |
| 6 | 失败配额 | 0–30s 内 `grep -c 'stray\|fired\|refused'` = 0；30–38s 内 ≥ 2 |
| 7 | 三速可辨 | 把 15.0s 静帧的 A/B/C 三条各裁出来，人眼能说出快→慢 |
| 8 | 体积 | M1 ≤24 MB、M2 ≤20 MB、M3 ≤5 MB、M4 ≤320 MB |
| 9 | 竖版独立 | `md5sum` 竖版与横版裁切结果不同；竖版每个字在手机上可读 |
| 10 | 复现 | 第三个人拿着 `out/repro/*.tar.zst` 能在自己机器上跑出同一个 `shift report` |

---

**本文件结束。改动任何时间码，必须同步改 `scripts/segments.tsv`、`subs/zh.srt`、§3 主表三处。**
