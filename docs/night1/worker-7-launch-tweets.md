# Worker-7 · 发布日三条推文（三层叙事，每层一条）

依据：`_CORE-BRIEF.md` §4.0（三层叙事）与 §4.7（发布格式硬规则）。
改进自 `04-LAUNCH-COPY.md` A1/A2：A1 是 10 条 thread，A2 是单条试水（带外链做首发，违反硬规则 2）。
本文件是**单条首发**的正确版本：三条各站一层叙事，只有第 3 条带链接，全部无破折号。

---

## Tweet 1 · 大众层（无链接，无术语）

```
Give your AI a night shift.

You go to sleep. Four agents work in your repo.
One finishes clean. One touches files it wasn't supposed to touch.
At 7am you read a report. One says: delete my work, I broke the rules.

Nobody cleaned up. It asked to be fired.
```

字符数：256 ✓

- **目标受众**：不写代码、只知道"AI 能干活"的大众。口口相传的第一入口。
- **预期情绪**：寒意 + 荒诞（恐惧做钩子，"它主动请求被辞退"做荒诞记忆点）。触发定律一："某人的位置变了"——从"我监督 AI"变成"AI 自己请求被辞退"。
- **为什么不用破折号**：§4.7 规则 1，词法统计里含 `–` 的标题是 0.92× 负收益。破折号后的小句会被读成"产品简介"，高分的写法是叙事。全部用句号断句，让每句自己站住。
- **不带链接的原因**：§4.7 规则 2，带 URL 的发帖成本 13.3 倍且降权。链接只出现在 Tweet 3。

---

## Tweet 2 · 半懂层（带数字，无链接）

```
Ran 4 agents overnight on one repo.

3 finished clean and merged. 1 touched files outside its own lane: branch discarded, work gone, $0.92 spent.

Total for the night: $6.17. I merged 3 branches over one coffee.

4 is the sweet spot. 8 is a disaster.
```

字符数：250 ✓

- **目标受众**：知道 agent 是什么、已经在单终端跑 Claude/Codex、但没并行过的人。README / Reddit / 掘金读者。
- **预期情绪**：贪婪（"睡 8 小时起来 3 个 PR"）+ 被数字说服的冷静（$6.17 / $0.92 / 3+1 结构）。"4 是甜点，8 是灾难"给一个立刻能执行的动作。
- **为什么不用破折号**：同规则 1。这一层最容易写成"机制清单：worktree + allowlist + budget"，破折号会把它变成规格表。改用句号推进：每个数字一句话，读起来是叙事不是配置项。
- **不出现术语的原因**：§4.0 大众层禁词表对半懂层同样收紧到"机制词不留"：说"its own lane / discarded"而不是 worktree / allowlist。

---

## Tweet 3 · 专业层（带链接，唯一一条）

```
Every agent gets its own git worktree: same repo, separate HEAD, no file races possible.

File allowlist per worker. One stray edit and the branch is structurally discarded, not warned.

--budget is a hard ceiling in USD, not a dashboard.

npm i -g @shift-run/cli && shift init
```

字符数：277 ✓

- **目标受众**：HN 首评会当场拆机制的人，以及在并行跑多个 CLI agent 的工程师。
- **预期情绪**：信服。三个差异化卖点（§5.2 三行）各占一句，最后一条给可跑命令——§4.7 规则 5：HN 首评的真正杀伤点是"装不起来"，所以发布日文案末尾就是安装命令本身。
- **为什么不用破折号**：这一层的破折号最诱人也最危险（`Mechanism 1 — ...` 正是 A1 里被统计拖累的格式）。全部换成冒号：冒号定义，句号陈述，符合"叙事优先于规格"的词法结论。
- **带链接且带命令的原因**：这是三层里唯一允许 URL 的一条（规则 2），且命令行同时充当可信度锚：`npm i -g @shift-run/cli` 避开被占用的 `shift` 包名（§4.7 警告块），命令仍是 `shift`。

---

## 发布节奏备注

三条对齐 §4.7 规则 3：发布窗口 6 小时衰减减半。建议顺序 Tweet 1 → 间隔 2h → Tweet 2 → 间隔 2h → Tweet 3，错峰而非连发，让每条各自吃满自己的衰减曲线；链接集中在最后一条，前两条的截图转发（Tweet 1 的"请把我删了"）承担传播。
