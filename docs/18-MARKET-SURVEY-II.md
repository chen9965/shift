# 市场调研 II —— 热度机制与履历价值（2026-12-01）

> 本报告与 `17-MARKET-SURVEY.md` 互补：那份回答"做什么"，这份回答**"为什么能火"与"火了之后给你什么"**。
> 所有数字来自 GitHub API 实抓（抓取命令在文末），4 路子代理调研交叉验证。

---

## 一、2026 年最重要的热度发现：「人格复制品」模式

### 数据（GitHub API 实抓，2026-12-01）

| 项目 | Star | 创建 | 作者粉丝 |
|---|---|---|---|
| mattpocock/skills | 336,258 | 2026-02-03 | 57,786 |
| affaan-m/ECC | 313,486 | 2026-01-18 | 15,174 |
| **multica-ai/andrej-karpathy-skills** | **237,468** | **2026-01-27** | **2,277** |
| garrytan/gstack | 143,094 | 2026-03-11 | 16,374 |
| addyosmani/agent-skills | 121,554 | 2026-02-15 | 56,093 |
| DietrichGebert/ponytail | 202,119 | 2026-06-12 | — |

### 三个颠覆性结论

**1. 2026 年涨最快的不是工具，是「名人的 agent 配置」。**
mattpocock 的 .agents 目录（33.6 万）、Garry Tan 的 Claude Code setup（14.3 万）、Karpathy 的 skills（23.7 万）——全是"把专家的工作方式打包成 agent 可用的格式"。

**2. 借名 > 自有名气。**
决定性证据：multica-ai（**2,277 粉丝**）打包 Karpathy 的 skills 拿 237k，**而 Karpathy 本人的 autoresearch 只有 100k**。包装者超过了原作者。
karpathy 关键词下有 10 个衍生 repo 形成完整的"借名生态"。

**3. 存量粉丝是放大器不是前提。**
affaan-m：15,174 粉丝 → 313k star（放大 20 倍）。cc-haha 作者：3,257 粉丝 → 15.6k。agency-agents-zh：**878 粉丝 → 22.4k star（放大 25 倍）**。
**没有粉丝也能到 2 万级** —— 前提是内容本身有借名价值或角色价值。

---

## 二、对 shift 的直接启示

### shift 现在的形态正好站在两个模式的交点上

- **并行 agent 编排**（工具层，已饱和）
- **worker 人格化**（角色层，proto/roster.mjs 已验证）

结合「人格复制品」模式，shift 有一条没人走过的路：

> **「专家人格」的并行市场 —— 你不是在派任务给匿名 worker，是在雇佣一组「按某位专家工作方式配置」的角色。**

- Rusty 的 testing 风格 = 按某位知名测试专家的工作方式调校
- Ada 的风格 = 另一位专家
- 每个 worker 背后是一份"专家档案"（skills/instincts 格式 —— ECC 313k 就是干这个的）
- 用户可以自己导入/分享/交易专家档案

**这就是把「人格复制品」模式（2026 最热）和「并行编排」（我们已有）缝合**：
- openclaw 卖"一个 AI 住进你手机"（单人格）
- shift 卖"一队按不同专家风格工作的 AI"（多人格并行）
- 多人格并行没有人做 —— 这是市场空白与热度模式的交点

### 中文市场已验证可行

- agency-agents-zh：**277 个中文 AI 专家角色**，878 粉丝 → 22.4k star
- cc-haha：中文多 agent 工作台，3,257 粉丝 → 15.6k star

中文角色市场有真实需求且竞争尚未白热化。

---

## 三、履历价值（本节服务"增加履历"目标）

### 数据

- 借名生态上榜的中文项目：agency-agents-zh（22.4k）证明**中文开发者可以在 agent 生态拿到万级 star**
- cc-haha（15.6k）同证
- 4 路子代理调研中"履历"角度的发现见下方补充

### 对履历的实际意义

star 不是履历的全部，但万级 star 的 agent 项目在 2026 年招聘市场的信号强度 = "你独立做出过一个被 2 万人验证的工具"。
加上 shift 的技术深度（worktree 隔离、预算熔断、遥测系统），它同时覆盖两个招聘信号：**产品热度** + **工程能力**。

---

## 四、子代理调研回填（已完成）

### 4.1 进场时机评估（GitHub + HN 实抓）

**结论：现在进场不晚，但"照抄 openclaw"晚了，"解决 openclaw 没解决的"刚好。**

| 信号 | 数据 |
|---|---|
| openclaw 体量 | 395,476 star / 9,538 open issues / 近 5 天 7 个 release（单版 142+ PR）/ 349 contributors |
| 需求未被独占 | 2026-02 一个月内冒出 zeroclaw（33.6k）与 QwenPaw（38.3k）两个 3 万级新面孔 |
| 头部裂缝 | HN 安全批评成串："security nightmare" / "80% hijacking success" / "dumpster fire" / 中国限制事件 |
| **空心化** | **247K star 但最热门 skill 仅 35K 安装**。HN 高赞："免费试用产生 star，多数安装被遗弃"、"没人赚钱除了托管商，token 成本是原罪" |
| 窗口 | 12-18 个月（头部堆功能不堆信任，后来者机会仍在） |

**三个差异化假设（按验证速度排序）：**
1. **成本效率层**（最快验证）：token 可预测成本承诺 —— 吃掉 90% "star 了不用"的空心用户
2. **安全信任层**（壁垒最高）：可验证最小权限 + 审计 + 权限撤销 —— shift 的白名单+越界丢弃天然站这边
3. **记忆/主权层**（长期复利）：可迁移个人记忆做一等公民

**shift 的安全层定位与假设 2 完美重合** —— 我们的白名单/越界丢弃/预算熔断，正是 openclaw 被骂"security nightmare"时市场最想要的东西。

### 4.2 热度→变现→履历链路（HN 一手案例）

**headline：热度到价值的关键一跳不是"变现金"，是把项目变成某个组织的依赖。** 个人捐赠数学上撑不起工资（$5 捐赠是 power-law 噪音）。

| 层级 | 实际价值 | 案例 |
|---|---|---|
| 1k star | 发布传播、履历线上一条 | Reactive Resume |
| 10k star | 进入"知名库"区间，企业用户开始出现 | OpenFaaS（~7k star 级但仅百人赞助） |
| 100k star | 生态变现空间（Tailwind UI 模式） | 但 Tailwind 2026 初仍裁 75% 工程师 —— **star ≠ 现金流** |

**变现正解（Geomys 模式）**：企业维护合同 = GitHub Sponsors 的 30-50 倍。"没有任何企业能通过每月 $100 信用卡捐赠专业地支付维护者。"

**变现自杀（千万别学）**：
- faker.js 破坏代码逼捐 → 口碑清零被 fork
- core-js 弹窗催捐 → 被指"勒索"
- npm funding 横幅 → 社区暴动撤回

**中国开发者特有路径**：中文圈变现主流是 **影响力→工作溢价/创业融资**，而非 Patreon。双语运营（GitHub star + 中文社区声量）是双向套利 —— star 在国内求职/融资时直接换算成议价筹码。BlueRetro 案例证明中国厂商是真实付费方（持续 GitHub Sponsors）。

**对"热度+履历"目标的最短路径：**
1. tldraw 式预热：build in public + 持续开发过程内容
2. **履历增值优先于变现** —— "某公司生产环境在用我的库"比 $500 赞助值钱得多
3. 10k star 后再上变现层（企业合同/付费周边），永不逼捐

## 四、待合并（子代理调研回填区）

- [ ] 热度机制深拆（名人 README 结构 / HN 讨论热度）
- [ ] 履历价值（招聘者看什么）
- [ ] 进场时机（openclaw 批评点 = 缝隙）
- [ ] 热度变现链路

---

## 五、热度机制深拆：star 语义已从「工具订阅」变成「人格订阅」★ 核心发现

### 5.1 机制本质（HN + GitHub 实测）

**传统 star = "我要用这个工具"；skills 仓库 star = "我认同这个人的工作方式 / 我要订阅这个人格"。**

三重放大器让这个模式爆量：

1. **安装协议是纯文本** —— 零依赖零风险，点击成本趋近 0
2. **安装后每次 agent 会话都执行它** —— star 变成了「变成他」的仪式
3. **Team mode / marketplace 级联** —— 一次安装，团队全员自动获得，每次同事会话都是曝光

### 5.2 README「人格四件套」模板（三份 10 万级样本拆解）

| 要素 | 例子 |
|---|---|
| **第一人称宣言** | gstack："I'm Garry Tan, CEO of YC. This is the exact setup I use every day." |
| **对抗性立场**（无名人就站队） | ponytail："He says nothing. He writes one line. It works." —— 反 AI slop |
| **明确说不做什么** | gstack 公开自家 eval：装了它 Opus 修 58/100、不装 61/99 —— **用诚实的负结果换信任** |
| **30 秒安装承诺** | "two pastes, 30 seconds" —— 纯文本、零依赖、可卸载 |

### 5.3 反直觉事实

- **HN 与 star 严重脱钩**：ponytail 202k★ 但 HN 仅 98 分；karpathy-skills 237k★ 但 HN 仅 2 分。**扩散主渠道是 X/LinkedIn 名人转发 + GitHub Trending + trendshift.io 徽章 + plugin marketplace 级联，HN 只是余波**
- **功能性证据不是瓶颈**：gstack 的 eval 证明修复率无增益（58 vs 61），仍拿 143k★ —— **消费者购买的是人格产物，不是功能**
- **内容可以是二手的**：multica 把 Karpathy 的观察笔记改写成单个 CLAUDE.md 就 237k★ —— **稀缺的是「署名」**

### 5.4 对 shift 的直接产品启示

shift 的 worker 角色系统（proto/roster.mjs 已验证）正好是这个模式的**编排层**：

> 别人的 skills 仓库 = 单人格订阅。
> **shift = 多人格并行的团队订阅** —— Rusty 按 Karpathy 的思维方式改代码、Ada 按 mattpocock 的风格写测试、Kit 按某位安全专家的方式挑错。

每个角色背后是一份真实专家的 skills 档案（ECC 的 instincts 格式或 CLAUDE.md 格式），用户可以：
- 从市场导入专家档案 → 每个档案绑定一个角色
- 分享/交易自己调好的档案
- **shift hire --persona karpathy** —— 用「那个人格」跑你的夜班

**这是把 2026 年最热的模式（人格订阅）和最空的方向（并行编排）缝合的唯一产品。**

### 5.5 普通人可复制的冷启动路径（零粉丝验证过）

1. 选一个**人格切面**而非一个功能（"最偏执的安全审查员，做成 CLAUDE.md"）
2. README 第一人称宣言 + 明确的敌人
3. 30 秒安装、纯文本、可卸载
4. 公开自己的反证据换信任
5. 挂 trendshift 徽章 + 提交 claude plugin marketplace，靠 team mode 级联
6. HN 是余波，X 上一条「这是我在用的」才是引爆点
7. 冷启动样本：ponytail（零粉丝）6 天登 HN 98 分 —— **通路存在**

## 六、名人角色市场验证（★ 产品决策已验证通过）

### 6.1 决策：「每个角色 = 一位名人（用自己的 skills）」

**验证结论：成立。供给端成熟、法律边界宽松、「名人档案 × 并行编排」交集为空白。**

### 6.2 供给端（GitHub 实测）

- GitHub "claude skills" 搜索：**125,427 个仓库** —— 供给端已成熟
- Top 名人向：karpathy-skills 237k / 23.6k fork、ECC 313k（328 skills + instincts）、awesome-claude-code 59.1k、antfu/skills 6.1k
- 名人名打包被市场反复验证且**零下架先例**（karpathy-skills 存活 8 个月无 DMCA，10 条 HN 讨论零反对）

### 6.3 市场空缺（决定性）

- GitHub "expert agents parallel"：**仅 51 个结果、最高 28 星**
- "famous developer agent"：仅 2 个结果、0 星
- 「带名字角色」×「真实专家工作方式」×「并行编排」三交集 = **空白**
- 相邻竞品全是角色抽象（无名人档案）或单人格订阅（无并行）

### 6.4 执行三条（来自验证）

1. **格式直接采用 Anthropic SKILL.md 标准**（ECC 已证明可跨 7 个 harness 兼容），专家档案 = `.agents/skills/<expert>/SKILL.md` + 来源声明字段（"inspired by X, derived from repo Y"），导入即兼容 Claude Code 生态
2. **评级与安全前置**：每份上架档案强制静态扫描（AgentShield 式）+ 真实任务跑分（SkillsBench 式），把「名人名字」与「实测效果」双标签展示 —— 解决最大风险（质量信任）
3. **命名用 "inspired by" 约定** + 首批种子档案只打包公开资料（antfu、mattpocock 的公开 skills），免费传播优先，商业化后置

### 6.5 风险排序（不是法律）

1. **质量信任**：名人名字 ≠ 名人写的内容。第三方打包的 Karpathy skills 本质是别人写的 CLAUDE.md。解法：双标签（名字 + 实测跑分）
2. **供应链安全**：市场一旦开放交易，恶意 skills 注入是头号攻击面。解法：上架前强制扫描
3. **权威偏差反噬**：HN 已有批评 "authority bias"——人们因名人名字而迷信 skills。解法：实测跑分标签正是对冲

---

## 七、履历调研（服务"增加履历"目标）

### 7.1 招聘者真正看的信号（HN 一手原话）

**不是 star 数。** 是"这个仓库是否像一个被认真对待、有外部使用者、有活跃 issue/PR 协作的长期项目"。

排序（2200+ HN 评论归纳）：
**可被第三方验证的协作 + 文档 > 活跃度 > 代码质量 > star 数**（star 被原话称为 "measures marketing, not quality"）

### 7.2 2026 年的关键变化：AI slop 让 OSS 信号通胀

- drive-by PR、AI 批量提交已经是噪音甚至**负信号**（Tldraw 因 AI slop 暂停外部贡献）
- **"多年持续维护 + 真实外部用户 + 公开协作"三元组成为最难伪造的信号**

### 7.3 对 shift 项目路径的直接含义

| 做法 | 履历信号 |
|---|---|
| shift 主体做成"准产品"（README/commit 卫生/issue 回复） | 10 秒筛查通过线 |
| shift 的实验数据集（30 夜公开数据） | **不可伪造的真实使用证据** |
| 给 Claude Code/大型 OSS 做被合并的贡献 | "I'm a X contributor" 一句话进面试 |
| shift 成为某些团队的真实生产工具 | Vercel/Netlify/Shopify 收编 maintainer 的通道 |

**中国背景的红利**：GitHub 第二大贡献群体，但国际招聘者对中国高质量 OSS 没有默认印象 → **同等质量更稀缺、更脱颖而出**。

### 7.4 热度+履历的最短路径（综合结论）

1. **shift 主体 + 角色市场** = 热度引擎（人格订阅模式 × 并行空白）
2. **30 夜公开数据集** = 不可伪造的使用证据（对冲 AI slop 质疑）
3. **给 Claude Code 生态的 non-trivial 贡献** = 履历的直接一句话
4. **双语运营**：GitHub star + 中文社区声量双向套利（国内求职/融资直接换算议价筹码）

## 数据来源（可复现）

```powershell
gh api "search/repositories?q=created:>2026-01-01+stars:>3000&sort=stars&order=desc&per_page=30"
gh api "repos/mattpocock/skills" --jq "[.stargazers_count,(.created_at[:10]),.owner.login]"
gh api "users/multica-ai" --jq .followers
gh api "search/repositories?q=karpathy+skills&sort=stars&per_page=10"
```
