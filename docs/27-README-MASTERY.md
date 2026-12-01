# 27 · README Mastery — 2026 年爆款 README 逐个拆解

> 抓取时间：2026-12（raw.githubusercontent，`/HEAD/README.md`）
> 原始文件缓存：`docs/_rm1.md` ~ `_rm8.md`
> 结论直接服务 `README-NEW.md`（shift 的新版 README）

---

## 一、逐个分析

### 1. ponytail（202,679★ · 1178★/天）

| 维度 | 观察到的做法 |
|---|---|
| 第一屏 | 居中 logo（暗色自适应）→ 一行斜体人设话术 → trendshift 徽章 → 5 个黑白 shield → 一张 hero 图 → 一行粗体数字（-53% code · -41% time · -26% cost · -45% tokens）→ 多语言链接。全是 `align="center"` 的 HTML，零滚动就能看完卖点 |
| 核心一句话 | "He says nothing. He writes one line. It works." —— 用一个人设（the lazy senior dev）代替功能描述 |
| Logo | 有，双主题 PNG，宽 220，居中 |
| 安装 | 3 个代码块（Claude Code 2 行 / Codex 2 行 / 其他 agent 一段），最后一句话收尾："That was it. He'd be proud. He won't say it." |
| 截图/GIF | 880px 宽的 PNG 图（chart / beforeafter / review / audit / band），每张图都带超详细的 alt 文本 —— SEO + 无障碍 + 图挂了也能读 |
| 诚实部分 | 明确写 "The rule was never fewest tokens … never cut validation, error handling, security, or accessibility"；FAQ 里 "Does it scale?" 用幽默回答 |
| 结构 | Logo → 人设 → 徽章 → 数字 → 用例 → Before/After → 机制 → 安装 → 命令表 → FAQ → 赞助 → License → Star History |
| 学到 | **人设 + 数字合体**：整份 README 都在演同一个角色（懒但靠谱的资深工程师），每句都贴人设；同时第一屏就砸 4 个百分比数字。幽默不是散点，是贯穿 |

### 2. mattpocock/skills（336,883★）

| 维度 | 做法 |
|---|---|
| 第一屏 | banner 图（链接到 newsletter）→ H1 → skills.sh 徽章 → 两段话：定位（"real engineering – not vibe coding"）+ 与竞品（GSD/BMAD/Spec-Kit）的区别 → newsletter CTA。没有数字、没有 logo 大图，靠文字密度 |
| 核心一句话 | "My agent skills that I use every day to do real engineering - not vibe coding." 第一人称 + 反面定义 |
| Logo | banner 图即 logo，369px，暗色自适应，可点击 |
| 安装 | "Installation (30-second setup)"，`<details>` 折叠按 agent 分组，每家 1–2 条命令，3 步走完 |
| 截图 | 几乎没有 —— 纯文字项目用例（skills 库），靠"问题 → 引书 → The Problem → The Fix"的重复结构撑内容 |
| 诚实部分 | 每节末尾收窄预期："it is a survey, not a rescue: on a genuinely old codebase it will find real candidates, but it won't untangle the mud for you." |
| 结构 | Banner → 定位 → 安装(3步) → Why These Skills Exist（4 个失败模式，每个带名人引言）→ Summary → Reference（user-invoked / model-invoked 两栏清单） |
| 学到 | **用经典工程书背书**（Pragmatic Programmer、DDD、Ousterhout、Kent Beck）把个人经验升级为方法论；`<details>` 折叠是安装多 agent 支持的正确姿势 |

### 3. HowToLiveBetter（78,182★ · 中文非技术）

| 维度 | 做法 |
|---|---|
| 第一屏 | 一张大 OG 图（820px，图里直接写中文一句话）→ 标题 → 3 行极密摘要（讲什么/怎么写/证据分级）→ 一行免责（"不用全做……作者自己也没做到其中大部分"）→ 6 个中文 shield → 下载/查阅/自查/长文/交流/多语言的表格。第一屏完成：是什么、凭什么信、怎么拿 |
| 核心一句话 | "785 条建议，每条写明花掉什么、换回什么、证据有多硬" |
| Logo | OG 图代替，图内含全部定位文案 |
| 安装 | 无安装 —— 用"下载 PDF/EPUB/HTML/Anki + 在线检索页 + AI skill"代替，表格排布 |
| 截图 | 无截图，用目录表格（35 章问题 → 链接）代替视觉 |
| 诚实部分 | 极强："内容可能过时，也可能有错""作者自己也没做到其中大部分""以当地部门、医生和律师的说法为准" |
| 结构 | OG 图 → 摘要 → 免责 → shields → 资源表格 → 问题目录 → 怎么读 → 目录细节 |
| 学到 | **中文也能爆**：靠"数字密度（785 条 / 2678 条文献）+ 证据分级 badge + 自曝弱点"建立可信度；把"读者能立刻做什么"做成一屏表格。免责声明写在第一屏反而加分 |

### 4. caveman（124,154★）

| 维度 | 做法 |
|---|---|
| 第一屏 | 先一个 "New: Caveman Code" 产品公告 + 2 格对比数字表 → logo banner → H1 "why many token when few do trick" → 粗体副标题 → shields → 4 格数字表 → 外部背书行（Adobe/JetBrains/Elastic + HN #1 + Primeagen 引用）→ 锚点导航条 |
| 核心一句话 | "Caveman make your AI agent say less and read less. Code stay exact. Brain still big." —— 语法故意的坏 |
| Logo | banner PNG 720px |
| 安装 | 一条命令 `npx @caveman-ai/cli@latest`，然后一小段"它会自己找 agent"，折叠块收杂项 |
| 截图 | 用 token 对比表（63 vs 20）代替截图 —— 对比本身就是视觉 |
| 诚实部分 | 大量：\"Nothing rounded up. Red rows stay red."、"n=10, not a claim"、单独的 HONEST-NUMBERS.md、"Every case where caveman loses" |
| 结构 | 新品公告 → logo → 人设标题 → 数字 → 背书 → 导航 → 对比示例 → 安装 → 六个功能表 → Proof（第三方实验室）→ 语音规则 → …… |
| 学到 | **幽默即语法**：整份 README 保持"caveman voice"但关键处用全句英文切换正式（"Knows when to stop: security warnings … get full sentences"）。第三方背书行 + 承认 n=10 的坦白，可信度拉满 |

### 5. taste-skill（123,975★）

| 维度 | 做法 |
|---|---|
| 第一屏 | wordmark 图 → 4 个 shield → 大横幅（TasteCode 新品，链接）→ 赞助表格 → 一段 200+ 词的长定义（把抽象的"taste"拆成可数的具体规则清单：plain copy、one design system、one section per screen、equal left and right edges…）→ 4 张成品截图 2×2 |
| 核心一句话 | "makes coding agents build professional company websites at the figma.com and x.ai level instead of assembling a generic landing page" |
| Logo | wordmark PNG 340px |
| 安装 | 一条 `npx skills add` + `<details>` 折叠各 agent 插件路径 |
| 截图 | 4 张真实成品 webp，最直观的"证据就是作品" |
| 诚实部分 | 明确写依赖与限制：Node 22+、需要浏览器、可选 ffmpeg、"installs nothing and needs no API keys" |
| 结构 | wordmark → shields → 新品横幅 → 赞助 → 长定义 → 成品图 → Install → 依赖说明 → 各 agent 折叠 |
| 学到 | **抽象概念的具象化 = 可数规则清单**：不解释什么是 taste，直接列 12 条可验收的规则 + 4 张截图。赞助区放在第一屏内（有收入才养得起项目） |

### 6. gstack（143,170★ · Garry Tan）

| 维度 | 做法 |
|---|---|
| 第一屏 | 无 logo 无图！H1 → 一段粗体定位（含"deletes the skills that lose"）→ 一段角色比喻（partner / reviewer / QA lead / release engineer）→ **背书写在正文第三句**："Built by Garry Tan, President & CEO of Y Combinator, who uses it every day." → "Read next" 三链接 |
| 核心一句话 | "gstack: ship agent-written code you can trust." |
| Logo | 没有。名人即品牌，省掉视觉开销 |
| 安装 | "Install — about 30 seconds"，一条 git clone + 依赖声明 + 一段 CLAUDE.md 配置 |
| 截图 | hero-loop GIF（64 秒完整流程）+ SVG 流程图 + 示例 session 文本对话（纯文本也能当演示） |
| 诚实部分 | "Measured" 一节每条数字都带 Caveats 子句；"We delete what loses" 公开删功能；"The plan reviews have not shown a measured gain yet" |
| 结构 | H1 → 定位 → 背书 → Read next → Measured(带 caveat) → How it works → Install → 4 个起步技能 → 其余技能 → 并行 → Troubleshooting → Privacy → Docs → 招聘 → License |
| 学到 | **背书的正确写法 = 第三句 + 使用频率**："Built by X, who uses it every day" 比 banner 招牌有效；每条实测数字必须自带 Caveats，否则被拆穿 |

### 7. ECC（314,183★）

| 维度 | 做法 |
|---|---|
| 第一屏 | 全宽 hero 图 → 两个 trendshift 徽章 → **17 种语言切换行** → 4 个彩色 shield → 2 个 npm 下载 shield → 7 个语言 logo shield → WARNING 官方渠道警告 → Install 直达行 → 3 格 CTA 表（Pro / Sponsor / Discord）→ OSS 免费声明 → 赞助 logo 墙 |
| 核心一句话 | "Your agent can write code, but ECC gives it a coordinated engineering system and toolbox" + `plan -> test -> implement -> review -> verify -> remember -> improve` 流水线文本 |
| Logo | hero 图 100% 宽 |
| 安装 | 第一屏就给"Jump to install ↓"，正文有大节，但第一屏的 WARNING + 直达链接是关键 |
| 截图 | hero 图 + 后文大量表格（72 agents / 328 skills 数量表） |
| 诚实部分 | "See the support status matrix before assuming feature parity"；OSS 免费 / Pro 收费的边界一行说清 |
| 结构 | Hero → 徽章 → 多语言 → shields → 安全警告 → CTA → 赞助 → # ECC → 定位 → 数量表 → 安装 → 平台矩阵 → ……（2224 行巨型 README） |
| 学到 | **规模感本身就是卖点**：数量表格（72/328/99）让产品显得是基础设施而非玩具；WARNING 反仿冒块是信任投资 |

### 8. impeccable（120,064★）

| 维度 | 做法 |
|---|---|
| 第一屏 | 无 logo 图！H1 → 一行定位（`polish`/`bolder`/`critique`/`audit` 四个词直接亮相）→ 安装两行 → 支持的 20 个工具 → **Without/With 双图对比表** → 对比解释段 |
| 核心一句话 | "The design vocabulary for your coding agent. Steer with polish and bolder, review with critique and audit, and catch AI slop before it ships." |
| Logo | 无独立 logo，wordmark 在 H1 |
| 安装 | 前两屏就完成：`npx impeccable install` + reload + `/impeccable init` |
| 截图 | 一张双列对比图（同 brief 同模型，without/with），一图顶千字 |
| 诚实部分 | "It builds new pages too; see … for how to get the most out of that harder mode" —— 主动承认自己最擅长的场景是已有界面；live mode 的沙箱限制写满一段 |
| 结构 | 定位 → 安装 → 对比图 → Why（AI slop 具体化）→ How it works → 24 命令表 → Live mode → 三种 detector 运行方式 → Installation 细节 → …… |
| 学到 | **把抽象变成命令词汇表**：24 个动词命令表就是产品说明书，每个词都可以在 agent 里打出来验证；安装位置极度靠前（第 2 段） |

---

## 二、跨项目规律（README 爆款语法）

1. **第一屏只有 5 件事**：logo/定位 → 一句核心 → 数字或对比图 → 安装一条命令 → 信任徽章。没有一家的第一屏讲架构。
2. **安装永远 ≤ 3 步，且出现极早**。impeccable 把它放在第 2 段。
3. **数字是第一通货**：百分比、金额、token 数、运行次数。且 **caveat 必须跟着数字走**（gstack、caveman）。
4. **诚实是结构性的，不是点缀**：专属小节（"不做的事" / HONEST-NUMBERS / Caveats / 支持矩阵）。项目越大，诚实部分越显眼。
5. **幽默要成体系**：ponytail 的人设贯穿、caveman 的语法贯穿、ECC 的"员工/辞退"贯穿。散点段子无用，贯穿的角色才有传播力。
6. **视觉 = 证据**：before/after 对比图、成品截图、GIF、SVG 流程图。alt 文本写满（ponytail）。
7. **对比图（Without/With）是最高性价比的视觉资产**：impeccable、caveman、ponytail 都用。shift 已有 demo.gif，可再加一张 Without/With。
8. **安装方式折叠**：`<details>` 按工具分组（mattpocock、caveman、impeccable）。
9. **外部背书行**：第三方实验室/媒体引用一行流（caveman）；名人背书写使用频率（gstack）。
10. **语言切换行 + shield 是国际化标配**（ECC 17 语言、ponytail 4 语言、HowToLiveBetter 8 语言）。

## 三、shift 应采用的 10 条决策

| # | 决策 | 来源 |
|---|---|---|
| 1 | 第一行用母版定稿：**"Hire agents, not sessions."**，副标题 "Give coding agents a shift, close your laptop, wake up to merged work." | _CORE-BRIEF §1 |
| 2 | 第一屏砸两个数字：**hour 3.5**（Autonomy Cliff）+ **one $ budget**；demo GIF 放第一屏 | ponytail / impeccable |
| 3 | 安装 `npx shift@latest` 一条命令放第 2 段 | impeccable |
| 4 | 写一节 **"What shift is not"**：不调 API、不是沙箱（.git 共享风险明说）、不做云 | _CORE-BRIEF §3.5、所有 8 家的诚实节 |
| 5 | Employee Report ASCII 图直接进 README（员工绩效表 + "已辞退/Fired"） | _CORE-BRIEF §4.3 |
| 6 | Caveat 纪律：实验数字引用时附 n 与方法论链接；未测数字标 `[target]` | gstack / caveman |
| 7 | 人设贯穿：shift = **管一个班组**（hire / fired / night shift / shift report），全篇一致，不做散点段子 | ponytail / caveman |
| 8 | 支持 agent 折叠列表（`<details>`） | mattpocock |
| 9 | 主动对比十几个竞品但收窄说法："十几个工具解决了并行，没人同时做这三件事" | _CORE-BRIEF §2.4 |
| 10 | README 结尾给 Star History + 许可证一句话 | ponytail / gstack |

---

## 四、已知缺口（写 README 前必须补的资产）

- [ ] logo（双主题 PNG，`assets/logo.png` + `logo-dark.png`）—— 尚缺
- [ ] Without/With 对比图（可选，demo.gif 已在 `assets/out/`）
- [ ] 3.5h 曲线图（实验数据出来后替换占位）
- [ ] i18n 行（首版给 简体中文 + English 两行即可）
