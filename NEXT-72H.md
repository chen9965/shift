# 未来 72 小时（12/01 – 12/04）

> 12/05 才能开始写代码。这 3 天不是空档期 —— **有两件事现在不做就来不及了**。
> 按顺序做，做完划掉。

---

## 优先级 0：现在不做就会丢的东西

### ① 抢 npm scope（30 分钟）

`@shift-run` 这个 scope 现在可用（已实测）。**别人可以注册它。**

```bash
npm login
npm org create @shift-run          # 或者直接在 npmjs.com 建 org
# 立刻发一个 0.0.1 占位包，把 scope 和包名锁住
mkdir -p /tmp/hold && cd /tmp/hold
cat > package.json <<'EOF'
{ "name": "@shift-run/cli", "version": "0.0.1", "description": "Placeholder. Real package ships 2027-01.", "license": "MIT" }
EOF
npm publish --access public
```

**为什么急**：一旦被抢注，你所有的文档、README、发布文案全要改。

### ② 抢域名（15 分钟）

| 优先级 | 域名 | 用途 |
|---|---|---|
| 1 | `shift.dev` | 主站 |
| 2 | `shift.run` | 备选 |
| 3 | `getshift.dev` | 兜底 |

**现在就查、现在就买。** 一个 5 字符的英文单词 .dev 域名，在你发布后会涨 10 倍。

### ③ 抢 GitHub org 与 X handle（10 分钟）

- GitHub org：`shift-run`（**已实测完全可用** —— `shift-dev` 和 `shifthq` 都被 user 占了，org 用不了）
- X handle：`@shift_dev`（被占就 `@shiftrun`）
- **同名检查**：`shiftwork` 已经存在（2026-05），别用带 shiftwork 的名字

### ④ 建一个空的 GitHub repo

`shift-run/shift`，public，MIT，**description 先写**：

```
Hire agents, not sessions.
```

**先建空仓的价值**：占住 repo 名，而且你可以立刻把 social preview 传上去（等 Lib TV 出图）。

---

## 优先级 1：Lib TV 积分（3 天过期）

打开 **`assets/AI-GEN-BRIEF.md`**，按顺序做前两个：

```
[ ] 1. Social card（1280×640）—— 60 积分预算
[ ] 2. Org 头像（460×460）—— 40 积分预算
```

这两个是**破图级**问题 —— README 现在引用的 `assets/logo.svg` 和 `assets/out/demo.gif` 都不存在。

前两个做完，如果还有积分和时间，继续做概念图 A/B 和 B 站封面。

**做不完不要紧**，但前两个必须做。**1000 积分过期作废，不产生任何价值。**

---

## 优先级 2：为实验结果准备弹药（这 3 天唯一能"生产"的东西）

### ⑤ 选实验 repo（1 小时）

Autonomy Cliff 需要一个真实的 repo 跑 30 夜。现在选，不要拖到 12/05。

**选择标准**：

| 条件 | 为什么 |
|---|---|
| 你自己写的 / 你能公开谈论 | 数据要能公开 |
| ≥ 200 个可分配源文件 | 少于这个拆不出 4 份 |
| 有测试 | 否则"有效产出"没法判断 |
| 目录边界清楚（有 `packages/` 或清晰分层） | 切分算法才能工作 |
| 不是 monorepo 地狱 | 第一个实验别选最难的 |

选定后，**打一个 tag**：`git tag exp-baseline-2026-12`。30 夜都从这个 tag 出发。

### ⑥ 开跑 NIGHT 1（今晚，2 小时 —— 这是最值钱的一件事）

**不是"演练"，是正式开始。** 完整流程见 **`BOOTSTRAP-EXPERIMENT.md`**，这里只给最短路径：

```bash
cd <你选定的实验 repo>
git tag exp-baseline                      # 30 夜都从这出发
mkdir -p experiments/runs experiments/raw

for i in 1 2 3 4; do
  git worktree add ../w$i -b exp-night1-w$i exp-baseline
done
# 四个终端各进一个，各跑一个 agent
```

**⚠️ 一旦发了 Night 1/30，连载就开始了。** 所以这一晚最关键的不是数据，是**你会不会把第二天也跑下去**。

如果觉得自己可能坚持不下来 —— 那么今晚先跑，但**不要发**。等连续跑了 3 晚确认能撑住，再从 Night 3 开始发。

**为什么要跑这一晚**（就算不发）：

- 你会亲眼看到 4 个 agent 改同一个文件
- 你会花 20 分钟搞不清哪个在干什么
- 你会意识到 review 才是真正的瓶颈

**这一刻的感受是你写文章、发推、答 HN 首评时唯一无法伪造的素材。**

> 示例：「我在 4 个终端之间切换了 23 分钟，才意识到 t2 和 t3 在改同一个文件，t3 已经把 t2 的覆盖了。我没有办法知道谁是对的。」

**这段话比任何 benchmark 数字都值钱。**

## 优先级 3：准备好回答质疑（3 小时）

### ⑦ 把 FAQ 读一遍，挑 10 条背下来

`docs/10-FAQ.md` 有 30 问。**不用全背，但下面这 5 条必须能脱口而出**：

1. 这不就是 git worktree 吗？
2. 这不就是 Paradev 吗？
3. Anthropic 已经有 `claude --worktree` 了
4. worktree 不是安全边界（`.git/hooks` 那条）
5. 你的数据是编的吧

### ⑧ 写 HN 首评初稿

`docs/04-LAUNCH-COPY.md` 的 B2 有成品，但**你必须自己改一遍** —— 因为首评要带你自己的语气。

改写要点：
- 第三段必须给出可跑命令和**它会打印什么**
- 必须主动暴露 3 个缺陷
- 必须有一句"我们哪一段是负收益"

### ⑨ 建 Discord + 拉 20 个人

不用推广，只是**在发布前先有地方落地**。

拉人的话术（发给已经在用 Claude Code 的人）：

```
问你个事：你同时开过几个 Claude Code 会话？
我最近在试 4 个并行，出了点事，想收集一下别人的情况。
（不是推销，我做了个工具但还没发）
```

**目的不是拉人，是拿到 5 条真实的翻车故事。** 那些故事是你 README 第一段的引文来源。

---

## 72 小时清单

```
今天
[ ] npm scope @shift-run + 占位包          30 min   ← 不抢就没了
[ ] 买域名 shift.dev                       15 min   ← 发布后涨 10 倍
[ ] 建 GitHub org + 空 repo                10 min
[ ] 抢 X handle @shift_dev                 5 min
[ ] Lib TV: social card                    60 min   ← 3 天过期
[ ] Lib TV: org 头像                       40 min   ← 破图级
[ ] 选实验 repo + 打 exp-baseline tag       60 min

今晚
[ ] 开跑 NIGHT 1（4 worktree × 4 agent）    120 min  ← 最关键的一步
[ ] 明早 node bootstrap/night.mjs collect 1  5 min
[ ] 决定发不发第一条播报                      ——

明天
[ ] 写下来那一刻的具体感受                  30 min
[ ] FAQ 背 5 条                            60 min
[ ] 建 Discord                            20 min

后天
[ ] HN 首评初稿（改成自己的语气）           90 min
[ ] 私聊 20 个人收集翻车故事                60 min
[ ] NIGHT 2、NIGHT 3                       各 30 min
```

**注意顺序**：抢坑位（30 分钟内能全部做完）→ Lib TV（会过期）→ 开跑 NIGHT 1。

前两项是"不做就丢"，第三项是"不做就晚一个月"。**FAQ 和首评可以等等，这三件不能等。**

---

## 不要做的事

| 别做 | 为什么 |
|---|---|
| 别提前写代码 | 12/05 的 GPT 比现在的手写快十倍，现在写是浪费 |
| 别改产品名 | 所有文档都已经围绕 `shift` 建好了，改名成本是重写 24 份文档 |
| 别买任何付费工具 | 现在不需要，等真跑起来再说 |
| 别做完整 demo 视频 | 12 天录一次就够了，现在录要重录 |
| 别追 10k 的数字 | 中位数是 168 天。现在做的是把地基打对 |

---

## 判断这 3 天是否成功的标准

不是"做了多少事"，而是：

> **12/05 早上你打开 `docs/06-GPT-TASKS.md` 时，能不能直接开始 T01，而不需要先解决任何前置条件。**

如果能 → 这 3 天成功。
如果要先"哦我还得去注册个包名" → 现在就去做。
