# HANDOFF —— 一页纸交接说明

> 给 YG。这份文件是入口，看完它你就知道现在到哪了、下一步干什么。
> 所有文档的**唯一事实来源**是 `docs/_CORE-BRIEF.md`，与它冲突的一律以它为准。

---

## 30 秒版本

项目名 **shift**，一句话：**Hire agents, not sessions.**

给 coding agent 排班：分工位（git worktree）、派活（带文件白名单）、通宵跑、早上合并、出一份员工绩效报告。

它靠一个数据资产撬动传播：

**The Autonomy Cliff** —— 第 4 小时 agent 开始删自己写的东西（3.5 小时是建议上限）。

只做一个、做深。原因很简单：它只需要你自己的 repo + 你自己的 agent 订阅 + 30 个夜晚，完全可复现、完全干净。任何需要"我们内部有某某资源"才能成立的卖点，一律不做。

目标不是 10k，是 openclaw 那一档。

---

## 现在的状态

| 类别 | 状态 |
|---|---|
| **文字与策略** | ✅ 已产出 11 份文档（见下方导航），共约 60 万字符 |
| **代码** | ⏸ 全部留给 12/05 的 GPT；任务清单已拆到 T01–T26 |
| **视觉资产**（logo / 视频 / 截图） | ⏸ 不由我产出，需要你或设计工具做 |
| **真实实验数据** | ⏸ 必须你亲自跑出来，任何模拟数据都会毁掉整个项目 |
| **对外发布** | ⏸ 必须你本人发（HN 官方明令禁止自动化发帖） |

### 一个必须知道的事实修正

调研过程中推翻了最初的三个假设，母版已同步修正：

1. **这不是空白市场。** 本地并行编排已有十几个实现，最强的是 **Paradev**（原 Superset，YC P26，MIT），它比 shift 更完整。诚实结论：大部分场景下它是更好的选择。
2. **Anthropic 已原生支持** `claude --worktree`、`claude agents`（agent view）、`/batch`。窗口不是"我们发明了什么"，而是"在他们转正之前拿到数据"。
3. **worktree 不是安全边界**，只是「变更」边界 —— 所有 worktree 共享同一个 `.git`，agent 可以写 `.git/hooks/pre-commit`，而我们的 guard 看不见。README 已改成诚实版本。

**这三个修正没有削弱项目，反而让它有了唯一的定位：整个赛道在优化产出，shift 优化停止条件。**

---

## 关于时间预期（这条会让你少走很多弯路）

调研实测了 9 个项目的「创建日 → 10k star」天数（Wayback 快照 + 页面内 stargazerCount）：

| 项目 | 天数 |
|---|---|
| openclaw | ≤ 67 |
| browser-use | 70 |
| ollama | 124 |
| cline | ≤ 124 |
| open-webui | 168 |
| uv | 186 |
| dify | 218 |
| aider | 383 |
| bun | ≤ 452 |

**中位数 = 168 天。前 25% 分位 ≈ 124 天。没有一个在 30 天内到 10k。**

所以正确的目标设定是：

```
D+30   = 1.5k star + 300 个真实用户
D+120  = 10k 的第一个可能落点
D+180  = 10k 的中位落点
```

把 10k 当成 30 天目标，会在第 31 天因为"没达成"而放弃一个其实健康的项目。

---

## 三条不能违反的纪律

1. **所有数字必须真测。** 这是整个方案的信用基础。一次"我跑了你的脚本，是 1.3× 不是 10×"会跟你三年。
2. **主动报坏消息。** 峰值结论之外必须同时公布 p99、冷启动、以及**我们自己产品哪一段是负收益**。
3. **永不实施你嘲笑过的东西。** 打了"刷榜"就永远不提交 SWE-bench；说了"1M 上下文是自我欺骗"就永远不把"支持 1M"写成卖点。**这是唯一会一夜崩塌的动作。**

---

## 执行顺序（现在就开始，不用等 12/05）

```
第 0 步  今晚：打开 BOOTSTRAP-EXPERIMENT.md，手工开跑 NIGHT 1
         ← 这一步不需要任何代码。15 分钟。
         30 夜是唯一不可压缩的关键路径，晚一天就晚一天发布。

第 1 步  12/05：打开 docs/06-GPT-TASKS.md，从 T01 开始喂 GPT
         和实验并行，互不阻塞。

第 2 步  每完成一个 Sprint，用文档里的自检清单验收

第 3 步  每晚 15 分钟：跑实验 + 发一条带数字的推文
         这是连载，不是任务。断更一天比少一个功能严重。

第 4 步  12/31：手上应该有 30 夜数据 + 可用的 shift
         然后按 docs/04-LAUNCH-COPY.md 发第一波
```

**为什么第 0 步在代码之前**：

实验要的东西 shift 一样都不缺 —— 四个 `git worktree`、四个 agent、`git log --format=%ct`。产品只是把这 5 条命令自动化。

等产品做好再跑实验，等于把 30 夜的连载推迟一个月。**而连载是热度唯一的来源。**

**别做的事**：不要等到"产品能用了"才开跑。那时候你已经晚了一个月，而且是白等的一个月。

---

## 上线前必补（按这个顺序，缺一个就破功）

```
[ ] 1. assets/logo.svg              现在不存在，README 第 1 行会显示破图
[ ] 2. assets/out/demo.gif          现在不存在，README 第 20 行会显示破图
[ ] 3. assets/social-card.png       GitHub Social preview（1280×640）
[ ] 4. 真实数据的报告截图            跑一次真 shift，截 report 的图
[ ] 5. Autonomy Cliff 曲线图         matplotlib + 真实数据，不能用 AI 生成
```

前两个是**破图级**问题，优先级高于任何文字工作。
第 1–3 项用 `assets/AI-GEN-BRIEF.md` 里的 prompt；第 4–5 项必须真实渲染。

---

## 文件导航

| 文件 | 什么时候读 |
|---|---|
| `docs/_CORE-BRIEF.md` | **先读这个**。所有决策的源头 |
| `NEXT-72H.md` | **今天就看这个**。12/05 之前有 4 个坑位现在不抢就没了 |
| `LAUNCH-MATERIALS.md` | **宣传什么、需要哪些东西**。渠道顺序 + 31 项物料按时间排 |
| `BOOTSTRAP-EXPERIMENT.md` | **今晚就开始跑 30 夜**。完整流程 + 已测过的采集脚本 `bootstrap/night.mjs`，不需要任何代码 |
| `README.md` | 项目对外的脸，已可直接发布（缺 demo.gif） |
| `docs/01-PRD.md` | 想知道"到底做什么、不做什么" |
| `docs/02-TECH-SPEC.md` | 交给 GPT 写代码前，先看规格 |
| `docs/03-EXPERIMENT-PROTOCOL.md` | 开始跑 Autonomy Cliff 之前 |
| `docs/04-LAUNCH-COPY.md` | 发布当天，所有文案在这 |
| `docs/05-MARKETING-PIPELINE.md` | 想自动化宣传 |
| `docs/06-GPT-TASKS.md` | **12/05 当天就打开这个** |
| `docs/07-ROADMAP.md` | 想知道半年怎么走 |
| `docs/08-RISK-REGISTER.md` | 想知道什么会杀死这个项目 |
| `docs/09-NAMING-AND-VOICE.md` | 写任何对外文字前 |
| `docs/10-FAQ.md` | HN 发布前，背下来 |
| `docs/11-COMPETITORS.md` | 有人说"这不就是 X 吗"的时候 |
| `docs/12-DEMO-SPEC.md` | 录 demo 之前 |
| `docs/13-OPS-RUNBOOK.md` | 第一次通宵跑之前 |
| `docs/14-PUBLIC-DATA-SPEC.md` | 想把运行记录公开时（这是飞轮的燃料条款） |
| `docs/15-FIELD-NOTES.md` | **所有实测过的事实都在这**，写代码/发布/被质疑时先查这里 |
| `docs/16-THE-CAST.md` | **对 openclaw 的正面复刻**：把 worker 做成角色、把 8 小时做成可围观的过程 |
| `docs/17-MARKET-SURVEY.md` | **实测市场调研**（GitHub/HN API 实抓）：openclaw 395k、并行市场分层、6 句用户原话、定位终版 |
| `docs/18-MARKET-SURVEY-II.md` | **热度机制 + 履历价值调研**：人格订阅模式、角色市场验证通过、简历信号三元组 |
| `docs/19-STAR-FARMING-INVESTIGATION.md` | star 刷量生态调查（4.5M 假 star 学术研究）+ 为什么绝不碰 + 合法放大器 |
| `docs/20-POSITIONING-DECISION.md` | **★ 产品定位最终决策**：从编排工具到代码安全带（被动 daemon）|
| `docs/REFERENCE-IMPL.md` | 想知道某些设计决策为什么这么定，以及 7 处**已被证明是错的**做法 |
| `SECURITY.md` | **上线前必读**。列清了 5 个已知攻击面，包括 `.git/hooks` 那条防不住的 |
| `CONTRIBUTING.md` | 什么 PR 会被拒、为什么拒。第一条就是"不加运行时依赖" |

---

## 需要你拍板的 5 件事

| # | 决策 | 我的建议 | 不定的后果 |
|---|---|---|---|
| 1 | 名字最终定为 `shift`？ | 是 | 所有文档都要改名 |
| 2 | 域名买 `shift.dev` 还是备选？ | 先查可用性，`shift.dev` 优先 | 品牌资产无法沉淀 |
| 3 | GitHub org 名 | `shift-run` | ✅ 已实测可用（`shift-dev` 被 user 占用，org 用不了） |
| 4 | 第一个实验用哪个 repo？ | 你自己的一个真实项目，不要造 demo repo | 数据不可信 |
| 5 | 愿意为 30 夜实验花多少钱？ | 先设 $300 上限，按 `--budget` 熔断 | 失控 |

---

## 如果你只有一小时

按这个顺序读三份，其余全部跳过：

1. `docs/_CORE-BRIEF.md` 的 **第 4 节**（噱头策略）
2. `docs/06-GPT-TASKS.md` 的 **开篇 + T01**
3. `README.md` 的 **前 40 行**

---

*本文件由编排者产出。任何与 `docs/_CORE-BRIEF.md` 冲突之处，以 CORE BRIEF 为准。*
