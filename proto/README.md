# proto/ —— 探索性原型（不是产品代码）

> **这里的代码写出来是为了验证想法，最终实现会参考这里的逻辑但大概率重写。**
> 正式实现依据：`docs/02-TECH-SPEC.md`（规格）与 `docs/16-THE-CAST.md`（人格化设计）。

## 三个原型

| 文件 | 验证什么 | 运行 |
|---|---|---|
| `roster.mjs` | worker 人格系统：24 角色池、稳定分配、履历累计、点将推荐、带人名的 Employee Report | `node roster.mjs` |
| `watch.mjs` | 实时看板：8 小时反馈周期压缩成可见过程 + 悬崖倒计时 | `node watch.mjs`（单帧）/ `node watch.mjs --demo`（15s 动画） |
| `relations.mjs` | 冲突关系：agent 之间"抱怨"与"花絮"生成 —— 每一句都由真实数据条件触发 | `node relations.mjs` |

## 它们共同回答的问题

> **把「杂耍 N 个 agent」变成「管一个团队」，产品长什么样？**

依据 `docs/17-MARKET-SURVEY.md` 的用户原话：
- review 带宽崩塌 [48059031] → report 只让你看该看的
- 派出 agent 的不透明 [47605971] → watch 让你围观
- 该开几个全靠拍脑袋 → recommend 用历史战绩点将

## 纪律

**人格必须来自真实数据。** 模板只是转述事实，不编造。
Jester 的 100% 成功率必须是真的跑出来的 —— 编一次，整个项目变营销玩具。
