# 39 — 2026 年 AI 工具的热度到底从哪来

> 数据采集时间：**2026-12-02**（全部数字是当天的快照）
> 采集方式：`gh api search/repositories`（GitHub 官方 Search API，已认证）+ `hn.algolia.com/api/v1`
> 相关文档：`37-DESKTOP-FIRST.md`（桌面优先）、`40-ELECTRON-DECISION.md`（Electron 决策）、`27-README-MASTERY.md`（README 写法）、`24-HYPE-SYSTEM.md`（热度机制）

---

## 0. 方法与样本（先说清可信度）

| 项 | 值 |
|---|---|
| GitHub 查询 | 4 组：`created:>2026-01-01 stars:>10000`（411 个命中）、`created:>2026-09-01 stars:>1000`（862）、`created:>2026-10-15 stars:>500`（743）、`created:>2026-11-20 stars:>200` |
| 合并后原始行 | 2,516 行 → **去重 2,046 个 2026 年新建仓库** |
| star/天 计算 | `stargazers_count ÷ (2026-12-02 − created_at)`，按天取整，最小 1 天 |
| star/天 > 500 | **46 个** |
| star/天 > 1000 | **10 个** |
| HN 数据 | Algolia search（story 维度）+ `/items/<id>`（取正文与首屏评论） |
| 2026 年 Show HN 基数 | 509,551 条；其中 >100 分 748 条（**0.147%**）、>300 分 163 条（**0.032%**）、>50 分 1,319 条 |
| 2026 年 story 总量 | 2,672,956 条 |

**已知偏差，读表时必须扣掉：**

1. **1–4 天的新仓库 star/天 无意义**（`ebti` 1161/d、`nvdriver` 1151/d 都属此类，后者连 description 都是空的）。下文排行榜标了「有效期」列。
2. **AI/非 AI 的分类是关键词启发式**（name + description + topics 匹配 `ai|agent|llm|gpt|claude|...`），会误判（例：`cleanyourtv` 被 topics 里的词带进了 AI 组）。我在正文里逐个手工纠正。
3. star 数在采集窗口内有 1–2 的抖动（同一仓库多页重复出现时数值差 1~3）。
4. HN 的标题匹配是**手工核对**过的：Algolia 的模糊匹配会把 `rea` 匹配到 "read"、把 `skills` 匹配到 "software skills"、把 `orca` 匹配到 "OrcaSlicer"。凡是标题里没出现项目名的，我一律丢弃。

---

## 1. 2026 年 star/天 排行榜（前 20）

按 star/天 降序。「类型」是从 README 与 homepage 实证判定的（有没有 `.dmg` / `brew --cask` / `winget` / `npx` / `curl | sh`）。

| # | 项目 | ★ | 创建 | 天数 | ★/天 | 类型 | 一句话卖点 |
|---|---|---|---|---|---|---|---|
| 1 | deepseek-ai/deepseek-harness | 289,903 | 08-13 | 110 | **2,635.5** | CLI + Web + 官方桌面版 | DeepSeek Harness：一切皆插件 |
| 2 | morluto/rea | 486,484 | 04-14 | 232 | **2,096.9** | CLI/MCP + 桌面壳 | 用 agent 逆向任何东西，从 app 行为到原生二进制 |
| 3 | storytold/craft-anything | 47,127 | 10-31 | 31 | **1,520.2** | 桌面（Electron/dmg） | 看懂任何软件怎么实现，然后自己做一遍 |
| 4 | Ebony-Vinyl/dsh-our-free-model | 92,487 | 09-24 | 68 | **1,360.1** | 插件（dsh plugin） | 装上就能白嫖 DeepSeek V4.1 Flash / Kimi K3，免登录免 Key |
| 5 | Gathin23/cleanyourtv | 62,483 | 10-17 | 46 | **1,358.3** | CLI + 本地 Web UI | 通过 Wi-Fi 给任何 Android/Google TV 去膨胀，变成 Apple TV 那种主页 |
| 6 | storytold/photocraft | 82,579 | 09-30 | 62 | **1,331.9** | 桌面（dmg） | 纯 Rust 从零写的开源 Photoshop（干净室复刻） |
| 7 | DietrichGebert/ponytail | 203,186 | 06-12 | 173 | **1,174.5** | Skill/Prompt | 让你的 agent 像屋里最懒的资深工程师那样思考 |
| 8 | mattpocock/skills | 337,377 | 02-03 | 302 | **1,117.1** | Skill 集合 | 给真工程师用的 skills，直接抄我的 `.agents` 目录 |
| 9 | affaan-m/ECC | 314,779 | 01-18 | 318 | **989.9** | CLI（npx）+ 配置库 | agent harness 的性能优化系统：skills/记忆/安全/研究流 |
| 10 | ccch1mneyyy/dsh-Go | 36,509 | 10-25 | 38 | **960.8** | 移动 App（iOS/Android） | 把 DeepSeek Harness 装进口袋，手机本机跑，也能遥控电脑 |
| 11 | eternity4719/HowToLiveBetter | 78,249 | 09-07 | 86 | **909.9** | 文档仓库 | 高性价比人生指南（非 AI，纯内容仓库） |
| 12 | erkamyaman/rust-anything | 12,836 | 11-16 | 16 | **802.2** | Skill/CLI | 别整个重写，一块一块换成 Rust，每步都对原版做等价校验 |
| 13 | ultraworkers/claw-code | 194,678 | 03-31 | 246 | **791.4** | 桌面/Rust 应用 | 一个由 agent 自主维护的「博物馆展品」 |
| 14 | deepseek-ai/dsh-superagent-prototype | 25,011 | 10-31 | 32 | **781.6** | 原型/库 | 走向更自主的 agent 系统 |
| 15 | multica-ai/andrej-karpathy-skills | 237,906 | 01-27 | 309 | **769.9** | Skill（单文件） | 一个 CLAUDE.md，来自 Karpathy 对 LLM 写码坑的观察 |
| 16 | heydamir/unslop | 24,945 | 10-29 | 33 | **755.9** | Skill | 把「vibe 味」的 AI 界面改成有设计感的界面 |
| 17 | Niko1221/Strata | 49,919 | 09-24 | 68 | **734.1** | 桌面（一键安装） | 在任何消费级硬件上跑 Qwen3.8-Flash-Next，localhost 出 OpenAI/Anthropic API |
| 18 | yetone/magpie | 44,598 | 09-23 | 69 | **646.3** | CLI/本地代理 + 菜单栏 | 把你付过钱的订阅池化，任何 agent 都能用，一个用完下一个接上 |
| 19 | Graphify-Labs/graphify | 156,013 | 04-03 | 242 | **644.7** | Skill/库 | 把任何代码库（含文档/DDL/PDF）变成可查询知识图谱，不用向量库 |
| 20 | deepseek-ai/DeepInfer | 27,235 | 10-16 | 47 | **579.5** | 服务/库 | DeepSeek 模型的高性能大规模推理框架 |

**再往下（21–30，增速仍 >500/天）：** `nexu-io/opengame`(674) · `alesha-pro/llm.asm`(663) · `wheresryan22/anatomy`(547) · `garrytan/gstack`(540) · `stablyai/orca`(578) · `EL4CTEO/fast-anything`(537) · `BaaRai/ARTEX`(536) · `VoltAgent/awesome-design-md`(532) · `odysseus-dev/odysseus`(522) · `debpalash/VoiceStudio`(515) · `JuliusBrussee/caveman`(514) · `nexu-io/open-design`(508)

### 这张表里 4 个立刻能用的结论

1. **前 20 里有 5 个是桌面/本地应用**（craft-anything、photocraft、Strata、magpie、claw-code），再把官方带桌面版的 deepseek-harness 和移动端的 dsh-Go 算上就是 7 个（orca、open-design 落在 21–30 名区间）。「桌面」不挡路。
2. **前 20 里有 6 个的交付物是「Skill / CLAUDE.md / 一个文件」**（ponytail、skills、karpathy-skills、unslop、rust-anything、dsh-our-free-model）。这类仓库的 star 门槛极低（README 本身就能用），所以 star/天 天然高 —— **这是通胀区，不可直接类比**。
3. **DeepSeek 一家官方仓库占了前 20 的 3 席**（deepseek-harness、dsh-superagent-prototype、DeepInfer），其中至少 2 个是「模型/生态品牌 > 产品力」的直接结果 —— 同一家公司的周边仓库都能进前 20，这是品牌势能的量级参照。
4. **最猛的非 AI 项目是「干净室复刻经典软件」**（photocraft/craft-anything），增速 1,332 / 1,520 天，且是同一个作者（storytold）在两周内连开两个仓 —— 这是一个可复制的叙事模板，见 §5。

---

## 2. 增长率最高的 5 个 AI 项目拆解

按「有效 star/天」（排除 1–4 天的噪声仓）取前 5 的 AI 工具。每个都抓了 README，回答四问。

### 2.1 deepseek-ai/deepseek-harness — 289,903★ / 2,635.5 天 / 110 天

- **第一屏**：只有三行字 + 一个警告。
  > `# DeepSeek Harness`
  > `DeepSeek Harness (dsh) is an open-source agent harness developed by DeepSeek AI.`
  > `It is built on an everything-is-a-plugin architecture ...`
  > `## Developer preview` — **THERE WILL BE COMPATIBILITY-BREAKING CHANGES.**
- **安装**：`npx @deepseek-ai/dsh web`（一行，跑 Web）；仓库语义：`git clone` + `pnpm install`。
- **Demo 素材**：**README 里 0 张图、0 个 gif、0 个视频**。全部素材在 `deepseek.com/harness` 落地页和 `deepseek-harness.github.io` 文档站。
- **钩子**：不是「更好的 agent」，而是**「DeepSeek 官方出的 harness」+「一切皆插件」**。HN 首屏评论直接暴露了这一点：`if it's not better than omp im not trying it`、`Yet another harness...`。
- **热度事实**：`DeepSeek Harness developer preview` = **747 分 / 314 评论**（2026-08-13，**和仓库创建同一天**，提交者 `bjin`，链接指向官网而非 GitHub）。8 周后又单独发了一次 `DeepSeek Harness Desktop for macOS and Windows` = **417 分 / 228 评论**。
- **学到的**：**品牌势能可以直接兑换成 star，README 质量与它无关。** 同一时间 HN 上讨论的还有一篇 832 分的 `Improving 15 LLMs at Coding in One Afternoon. Only the Harness Changed` —— 「harness」这个词在 2026 年 2 月就已经是公共话题，DeepSeek 是踩在这个词上发布的。

### 2.2 morluto/rea — 486,484★ / 2,096.9 天 / 232 天

- **第一屏**：9 种语言的 README 切换条 + logo + 一句定位 + 一句场景。
  > `### One MCP for reverse engineering across binaries, applications, and runtime behavior.`
  > `**See a feature you like. Understand how it works, down to the binary level.**`
- **安装**：`npx rea-agents setup`；或**把一段话粘进你的 coding agent**（这是它真正的分发方式）：
  > `Copy this into your coding agent: Install REA and connect it to this coding agent using npx rea-agents@latest setup. Show me the setup plan for approval, then verify the installation.`
- **Demo 素材**：README 内嵌 9 张图 / 7 个媒体资源（截图 + 动图）。
- **钩子**：**「看到别人做了个功能，想知道它到底怎么实现的 —— 到二进制级」**。这是一个所有人都有的、说不出口的小欲望。
- **热度事实**：`REA Reverse – Engineer Anything` = **814 分 / 340 评论**（2026-10-10，`modinfo` 提交，链接指向 `rea.tools` 而不是 GitHub）；后续 `Reverse engineer anything with agents...` 101 分；第三方贴 `Hermes and REA and GLM 5.3 = 逆向 TikTok 花不到 $20` 19 分。**三次上首页，一次比一次具体**。
- **评论里的真实反弹**（同样是热度）：
  > `How exactly is this better than telling Claude "install and set up a full RE environment including Ghidra" on my local system?`
  > `We have achieved the next evolution of installation by curl | bash`
- **学到的**：**「零摩擦安装 = 把安装提示词本身做成产品」**。另外：首帖发落地页（`rea.tools`）而不是 GitHub，转化路径更长但更容易被当成「产品」而非「仓库」。

### 2.3 Ebony-Vinyl/dsh-our-free-model — 92,487★ / 1,360.1 天 / 68 天

- **第一屏**：图标 + 中英双语 + **一排「零成本」徽章**：
  > `零依赖` / `无构建步骤` / `适配内核 dsh 0.1.5–0.2.2-rc.5`
  > `在 dsh 里装上这个插件即可，无需登录、注册或填 API Key，就能使用包括 DeepSeek V4.1 Flash、Kimi K3 在内的前沿模型——完全免费，不限量。`
- **安装**：插件式（装进 dsh），README 里没有独立的 `brew`/`npm` 全局安装命令。
- **Demo 素材**：3 个媒体（`icon.svg` + 徽章），无演示视频。
- **钩子**：**「前沿模型 + 免费 + 不限量 + 不填 Key」** —— 四个词全是硬收益，零抽象。
- **热度事实**：**HN 上查不到。** 标题匹配 `dsh free model` 命中 0 条。star 92,487 全部来自 dsh 生态内部导流（插件市场 / 中文社区）。
- **学到的**：**寄生式增长**。宿主有 289,903★，插件 68 天拿 92,487★ = 宿主的 32%。生态位置 > 独立产品冷启动。这条对 shift 的直接含义：**能否成为某个大生态里「第一个缺的插件」**，比自己做全栈更快。

### 2.4 DietrichGebert/ponytail — 203,186★ / 1,174.5 天 / 173 天

- **第一屏**：logo + 名字 + 一句人设：
  > `Makes your AI agent think like the laziest senior dev in the room. The best code is the code you never wrote.`
- **安装**：**README 首屏没有安装命令**（本质是一段 prompt/skill），靠复制粘贴。
- **Demo 素材**：8 个媒体资源，但都是 logo/示意图，**没有「跑起来」的录屏**。
- **钩子**：**「最懒的资深工程师」这个人设**。它是一个可以被转述的角色，而不是一个功能。
- **热度事实**：`Ponytail – make your AI agent think like the laziest senior dev in the room` = **98 分 / 17 评论**（2026-06-14）。**203,186★ 对应 98 分 —— 全样本里 star/热度比最离谱的一个。**
- **评论原话**（说明它引发的是"共鸣"不是"讨论"）：
  > `You ask for a date picker → <input type="date"> wow... this is me`
  > `Oh the irony of this giant repo for a prompt. Is this the new leftpad?`
- **学到的**：**star 测的是「我想成为这种人」，HN 分测的是「我有话要说」。** 前者可以脱离 HN 单独完成（X/Twitter 转发一条就够）。同时注意第二条评论：**「一个 prompt 而已，仓库却巨大」会招来嘲讽** —— 仓库体积与交付物不匹配是负资产。

### 2.5 mattpocock/skills — 337,377★ / 1,117.1 天 / 302 天

- **第一屏**：一张 banner 图，**链到他自己的 newsletter**（`aihero.dev/s/skills-newsletter`），然后才是内容。
- **安装**：`npx skills@latest add mattpocock/skills -a <agent>`（一行，且把 agent 名做成参数）。
- **Demo 素材**：1 张 banner，无演示。
- **钩子**：**「这是我的 `.agents` 目录，直接抄」** —— 作者身份 + 可复制性。
- **热度事实**：`AI Coding Agent Skills for Real Engineers` = **43 分 / 14 评论**（2026-09-01，提交者 `gurjeet`，不是作者本人）。33.7 万 star 对 43 分。
- **评论原话**：
  > `If I had a nickel for every dev who has written a "productivity suite" of skills...`
  > `it seems like all this could be one moderately-sized AGENTS.md/CLAUDE.md`
- **学到的**：**个人 audience 是独立于 HN 的第二条通路**（Matt Pocock 有 newsletter + YouTube + TypeScript 教学品牌）。这类 star 是「订阅关系」而不是「产品采用」。

### 五项目横向对比

| 项目 | ★/天 | README 图片数 | 安装摩擦 | HN 最高分 | star 的真实来源 |
|---|---|---|---|---|---|
| deepseek-harness | 2,635 | **0** | 一行 npx | 747 + 417（两次） | 品牌 |
| rea | 2,097 | 9 | npx / 粘一段话给 agent | 814（+101，+19） | 场景 + 零摩擦安装 |
| dsh-our-free-model | 1,360 | 3（徽章） | 装插件 | **查不到** | 宿主生态导流 |
| ponytail | 1,175 | 8（无录屏） | 复制 prompt | 98 | 人设共鸣 + 社交转发 |
| mattpocock/skills | 1,117 | 1 | 一行 npx | 43 | 作者 audience |

**一句话：这 5 个项目里，只有 1 个（rea）是「靠 HN 打出来的」，2 个靠品牌/生态，2 个完全不靠 HN。**

---

## 3. 热度的 5 个真实来源（带证据）

### 来源 1：品牌与大名字势能（最猛，且不可复制）

| 证据 | 数字 |
|---|---|
| `DeepSeek Harness developer preview`（仓库创建当天发布，链接到官网） | **747 分 / 314 评论** |
| `DeepSeek Harness Desktop for macOS and Windows`（8 周后，**单独发一次桌面版**） | **417 分 / 228 评论** |
| `DeepInfer: High-performance inference framework for DeepSeek models` | **2,355 分 / 892 评论**（全样本最高分，仓库才 27,235★） |
| `Odysseus – self-hosted AI workspace`（首评：「PewDiePie build a self hosted AI workspace」） | 245 分 / 106 评论 |
| `garrytan/gstack`（YC 合伙人本人仓库，265 天 143,215★） | HN 仅 **15 分** |
| `multica-ai/andrej-karpathy-skills`（蹭 Karpathy 名字，309 天 237,906★） | HN 无对应热帖 |

**要点**：`DeepInfer` 说明一件事 —— **大厂 + 一个可验证的性能数字 = HN 最高分档（2000+）**，而 star 只有 27k。反向说明 star 与 HN 分是两条曲线。

### 来源 2：一句话可复述的人设 / 梗（最便宜，最适合 shift）

| 项目 | 那句话 | 结果 |
|---|---|---|
| caveman | `why use many token when few token do trick` | **904 分 / 366 评论**，124,297★ |
| ponytail | `像屋里最懒的资深工程师` | 98 分，但 **203,186★** |
| unslop | `把 vibe 味的 AI 界面改成有设计感的界面` | 24,945★，HN 无热帖 |

caveman 的评论区是最直接的证明 —— 大家在讨论"这句话"，不是在讨论代码：
> `So it's a prompt to turn Jarvis into Hulk!`
> `he has combined the best of Slavic and Germanic culture into one :)`

**要点**：梗的成本是 0，收益是「陌生人愿意替你转述」。它必须能压进一句不超 12 个词的话。

### 来源 3：可验证的数字惊喜（最能自我复制）

**这是唯一一个「用户会主动帮你发帖」的机制。**

`Strata` 的 940 分帖子标题是 `Run Qwen 3.8 Flash Next (125B) on consumer hardware (RTX 4090) at 100T/s`，提交者（`snehesht`）第一句就是自测数据：
> `I tried it and it worked surprisingly well. On my machine (Nvidia 4090, 128GB DDR5, Ryzen 7950x3d) I'm getting 124 tokens per sec`

`caveman` 的 README 首屏把数字写成了表格：`21% cheaper than Codex / Terminal-Bench 4, per solved task, GPT-6.1 Sol: $1.21 vs $1.52, 90 of 192 runs solved`。

**要点**：数字必须 ① 别人能复现 ② 有一个「不该这么快/这么便宜」的反差 ③ 写在标题里就能懂。**这三个项目都不是靠官方发帖拿到的分。**

### 来源 4：零摩擦安装（决定「评论」还是「跳过」）

| 项目 | 安装形态 |
|---|---|
| rea | `npx rea-agents setup`，或**把一整段话粘给 agent 让它自己装** |
| caveman | `npx @caveman-ai/cli@latest` / `npx skills add ...` / `curl \| bash` |
| magpie | `curl -fsSL https://usemagpie.ai/install.sh \| sh` |
| Strata | `irm ... \| iex`（Windows）/ `curl ... \| sh`（macOS） |
| VoiceStudio | `brew install --cask` + DMG + `curl \| sh`（三种都给） |
| dsh-our-free-model | 装插件，**免登录免 API Key** |

HN 对安装方式的嘲讽本身就是热度的一部分（`We have achieved the next evolution of installation by curl | bash`），但**嘲讽发生在点开之后**。没有一行命令的人，连被嘲讽的机会都没有。

### 来源 5：争议与合法性张力（最高杠杆，最高风险）

| 案例 | 张力 | 结果 |
|---|---|---|
| photocraft | 「干净室复刻 Adobe Photoshop，纯 Rust」 | `Adobe Creative Suite Cleanroom Port to Rust` **144 分 / 91 评论**，首评就问 `What's the catch?`；62 天 82,579★ |
| claw-code | 「1 天 10 万 star」+ Claude Code 泄漏风波 | `Claw code reaches 100k stars on GitHub in 1 day` 13 分，但评论一针见血：`clout-chasing was the whole point, as evidenced by the GitHub repo front page going on about "star counts"`；仓库 194,678★ / **106,946 fork（fork/star = 55%，异常）** |
| rea | 「谁都能逆向任何软件了」 | 814 分，评论区在吵「这不就是让 Claude 装 Ghidra 吗」 |

**要点**：争议提供的是「可辩论性」，不是「可信度」。photocraft 的 `What's the catch?` 是**好**评论（有人认真在评估），claw-code 的 `who cares?` 是**坏**评论（大家在鄙视 star 数）。分界线是：**争议针对「做法是否可行/是否越界」，而不是针对「你是不是在刷 star」。**

### 附：第 6 个来源不是内容，是渠道机器

README 里能直接看到的分发装置：
- `affaan-m/ECC`：`star-history.com` 的 **"GitHub Trending Repository of the Day"** 徽章（图片直链 `api.star-history.com/badge?repo=...&type=trending`）
- `debpalash/VoiceStudio`：`trendshift.io/repositories/28176` 徽章
- `nexu-io/open-design`：README 第一行就是 `✨ Celebrating 100K GitHub stars with OpenDesign Go — Go credits are doubled: $8 for your first month`

这些是**结果**（上榜之后才有的徽章），但也说明：**star 是会被「榜单 → 更多 star」正反馈放大的**。上榜一次，后续 star 曲线会变形。

---

## 4. 反向案例：为什么高 star 没热度

判定标准：GitHub star ≥ 1 万，但 HN 上**标题里带项目名的帖子最高分 < 50**（手工核对，剔除同名误匹配）。

| 项目 | ★ | ★/天 | HN 最高分 | fork/star | 判断 |
|---|---|---|---|---|---|
| mattpocock/skills | 337,377 | 1,117 | 43 分 / 14 评论 | 8.4% | 个人 audience 型 |
| affaan-m/ECC | 314,779 | 990 | 3 分（自发帖） | 14.7% | 榜单/社群型 |
| multica-ai/andrej-karpathy-skills | 237,906 | 770 | 无对应热帖 | 9.9% | 蹭名 + 单文件 |
| ultraworkers/claw-code | 194,678 | 791 | 13 分 | **55.0%** | star 通胀嫌疑 |
| stablyai/orca | 150,245 | 578 | **0 条** | 6.4% | 桌面产品，无内容分发 |
| debpalash/VoiceStudio | 121,555 | 515 | 6 分 / 0 评论 | 11.2% | 桌面产品，无内容分发 |
| storytold/craft-anything | 47,127 | 1,520 | 6 分 / 3 评论 | 19.7% | 同作者光环 |
| ccch1mneyyy/dsh-Go | 36,509 | 961 | 0 条 | 4.8% | 宿主生态导流 |
| heydamir/unslop | 24,945 | 756 | 0 条（同名是另一个比赛） | 6.4% | 作者 X 账号导流 |
| anefzaoui/misterdownloadmanager | 20,499 | 603 | **0 条** | 8.6% | 桌面产品，无内容分发 |
| erkamyaman/rust-anything | 12,836 | 802 | 0 条 | 8.3% | 同赛道第二发 |

### 三个结构性原因

**原因 1：star 与「讨论欲」测的是两种东西。**
star = 「我以后可能会用 / 我想成为这种人 / 收藏一下」；HN 分 = 「我现在有话要说」。
一个工具如果**没有可辩论的取舍**，就不会有评论。`orca`（跑一队 bot）和 `VoiceStudio`（本地 ElevenLabs 替代）都太"顺"了 —— 没人反对，也就没人说话。

**原因 2：分发渠道决定了 star 的形状，而不是内容质量。**
- `mattpocock/skills`：newsletter + YouTube + TS 教学品牌 → 33.7 万 star，HN 43 分
- `heydamir/unslop`：作者在 X 有系列帖（README 第一行就写 `Created by Damir Sokolovsky (@heydamir), who started the Unslopping series`）
- `dsh-Go` / `dsh-our-free-model`：寄生在 dsh 生态（宿主 289,903★）
- `ECC`：README 挂着 trending 徽章，走的是「榜单 → 更多 star」正反馈

**原因 3：交付物越轻，star 门槛越低 → 通胀。**
一个 prompt、一个 CLAUDE.md、一个 skill 集合，用户「star 一下」的成本几乎为 0，「用起来」的成本也几乎为 0，所以它同时获得了**高 star 和低讨论**。
对照：`ponytail` 203,186★ / 98 分，评论区最高赞是在嘲笑它 `this giant repo for a prompt`。

### 一条可用的公式

```
star ≈ 可复述性(0–1) × 分发面(人数) × 收藏冲动(0–1) ÷ 使用门槛
HN 分 ≈ 可辩论性 × 话题时机 × 标题可读性
```

两者**只共享「可复述性」这一项**。所以：**想在 HN 拿分，优化「可辩论性」；想拿 star，优化「分发面 ÷ 门槛」。**

---

## 5. 桌面应用发布的历史成败

### 5.1 2026 年 HN 上「桌面类」Show HN 的表现（≥150 分，41 条命中 desktop/local/native 关键词的帖子）

成功档（≥300 分）：

| 项目 | 分 / 评论 | 形态 | GitHub ★ |
|---|---|---|---|
| Files.md（Obsidian 替代） | **730 / 356** | 桌面 | 4,197 |
| Kage（把网站影子成单个二进制离线看） | **712 / 141** | CLI/桌面 | 3,567 |
| WhatCable（USB-C 线材检测菜单栏小工具） | **566 / 168** | 菜单栏 App | 9,472 |
| boringBar（macOS 任务栏式 dock 替代） | **520 / 308** | 桌面 | — |
| Ghost Pepper（本地按住说话转写） | **467 / 200** | 菜单栏 App | 3,242 |
| OpenKnowledge（AI-first Obsidian/Notion 替代） | **381 / 173** | 桌面 | 4,950 |
| LocalGPT（Rust 本地 AI 助手） | **331 / 153** | 桌面 | 1,133 |
| Tolaria（macOS Markdown 知识库） | **318 / 142** | 桌面 | 20,661 |
| Yogurt（Granola 的开源替代） | **308 / 119** | 桌面 | 4,031 |

中等档（150–300 分，节选）：`WhichLLM` 283、`freeflow` 277、`Ferrite` 241、`openwork` 231、`Rowboat` 219、`Sonar` 204、`Palmier Pro` 191、`hob` 180。

**关键观察：桌面/菜单栏 app 在 HN 完全不吃亏。** 一个 USB-C 线材检测器拿了 566 分，比大多数 AI agent 工具高。

### 5.2 但「HN 分 → star」的转化率差异极大

| 项目 | HN 分 | ★ | ★/分 |
|---|---|---|---|
| trycua/cua | 192 | 33,714 | **175.6** |
| openwork | 231 | 24,650 | 106.7 |
| Rowboat | 219 | 18,342 | 83.8 |
| Palmier Pro | 191 | 14,831 | 77.6 |
| Tolaria | 318 | 20,661 | 65.0 |
| WhatCable | 566 | 9,472 | 16.7 |
| Ghost Pepper | 467 | 3,242 | 6.9 |
| Files.md | 730 | 4,197 | **5.7** |
| Kage | 712 | 3,567 | 5.0 |
| hob | 180 | 634 | 3.5 |
| 一个 HN 客户端（SwiftUI） | 265 | 431 | 1.6 |

**中位数：一次进前页的桌面 Show HN ≈ 3,567★；★/分 中位数 ≈ 11（23 个样本，最高 176，最低 1.2）。**

三种截然不同的结局，原因很清楚：
- **高转化（77–175×）**：`cua`/`openwork`/`Rowboat`/`Palmier` 都是**「能替你把活干完」**的类别（computer-use、agent 工作台、AI 剪辑），star 是「我明天就要用」。
- **低转化（1.6–6.9×）**：`Files.md`（730 分只换 4,197★）、`Kage`、`hob`、HN 客户端 —— 都是**「很好玩，但我已经有一个了」**的类别（笔记、离线工具、客户端）。
- **中间（16.7×）**：`WhatCable` —— 极窄场景（谁没事查 USB-C 线？）+ 极高完播率，star 是一次性好奇。

### 5.3 桌面的三个历史结论（有数据）

1. **「桌面」本身既不加分也不减分。** 2026 年 HN 前页上桌面 app 的密度不低；`DeepSeek Harness Desktop` 甚至能作为一次独立发布拿 417 分。
2. **桌面形态的真正优势是「可以截图/录屏一个别人做不到的瞬间」**：`boringBar` 520 分靠的是"我的任务栏长这样"的视觉冲击；`WhatCable` 靠"插上线就告诉我这线是不是 60W"的一句话。**桌面 = 可被录制的连续性**，这是 CLI 没有的资产。
3. **桌面形态的真正劣势是「安装摩擦」**：`hob` 180 分只换 634★，因为它是 `.dmg` 下载；同期的 `npx`/`curl | bash` 类项目转化高一档。**DMG 不是问题，DMG + 没有一行命令才是问题**（VoiceStudio 的解法：`brew --cask` + DMG + `curl | sh` 三件套同时给）。

### 5.4 必须知道的基数

> 2026 年 Show HN 共 **509,551** 条。
> 过 100 分：**748** 条（0.147%）
> 过 300 分：**163** 条（0.032%）

也就是说，**一次发布进"100 分档"的概率是 1/680**。任何"我们发一次 Show HN 就起来了"的计划都是在赌 0.15%。**结论：发布必须是可以重复的（≥3 次不同角度的帖子），而不是一次性事件。**

---

## 6. 结论：shift 要怎么做才能 1k star

### 6.1 先把 1k star 的数学算清楚

按 §5.2 的转化率：

| 路径 | 需要什么 | 期望 star |
|---|---|---|
| 一次 HN 前页（100–300 分） | 标题能懂 + 有数字 + 有争议点 | 600 – 3,000 |
| 一次 HN 边缘（30–80 分） | 同上但时机差 | 150 – 500 |
| 一次「数据惊喜」帖被别人转发 | 别人替你发 | 200 – 1,500 |
| 3 个中等渠道 × 200–400 | newsletter / X / 中文社区 / Reddit | 600 – 1,200 |
| 寄生一个大生态（如 dsh 插件） | 宿主 10 万+ star | 宿主 star 的 20–30% |

**1k star 的现实组合：一次 100+ 分的 HN 前页 + 一次被转发的数字帖。或者：两次独立发布各拿 400–600。**
只做一次 43 分的 HN 帖（= mattpocock/skills 的 HN 表现），靠 HN 只能拿 100–300★。

### 6.2 shift 现在有什么、缺什么

对照 §2 的 5 个样本，逐项打分：

| 维度 | shift 现状 | 数据参照 | 判断 |
|---|---|---|---|
| 一句话钩子 | `Give your AI a night shift.` / `Hire agents, not sessions.` | caveman 904 分靠一句话；ponytail 靠一个人设 | ✅ **有了，且质量在线**。`Hire agents, not sessions` 是候选主句 —— 它有对比、有反常识、7 个词 |
| 场景具体性 | 「关掉笔记本，四个 agent 继续干，早上看一张表」 | rea 的「看到别人做了个功能，想知道怎么实现」 | ✅ 具体、有画面 |
| 可验证数字 | **缺** | Strata 940 分全靠 `124 tok/s on 4090`；caveman 首屏是 `21% cheaper` 表 | ❌ **最大缺口** |
| 安装摩擦 | `npm i -g @shift-run/cli && shift init` | 桌面优先的产品却给 CLI 安装 ⇒ 与 `37-DESKTOP-FIRST.md` 自相矛盾 | ❌ **第二缺口** |
| Demo 素材 | README 已有 `assets/out/demo.gif` | deepseek-harness（0 图）也能 2,635★/天，但那是品牌 | ✅ 有，但要确认"3 秒内看懂" |
| 可辩论性 | 「并行 agent 会不会互相污染 / 该不该自动丢弃」 | photocraft 的 `What's the catch?` | ⚠️ 有潜力，没被写出来 |
| 分发面 | 个人 GitHub（chen9965） | mattpocock 有 newsletter；ECC 有 trending 徽章 | ❌ **零渠道** |

### 6.3 三个必须造的资产（按 ROI 排序）

#### 资产 1（最高 ROI）：一个别人能复现的「夜班报告」数字

这是 shift 天生该有、但还没造的东西。格式照抄 Strata：

```
4 个 agent 跑 8 小时，预算 $12：
- 产出 11 个候选改动，4 个通过自测 → 可合并
- 7 个被自动丢弃（其中 3 个是同一个错误的重复尝试）
- 合并 4 个 PR 后测试通过率 100%，人工 review 时间 14 分钟
- 单次合并成本 = $3.00，对比人工写同样 4 个改动的 6 小时
```

要求：
- **必须有分母**（"11 个候选里 4 个活下来"比"4 个 PR"有说服力 10 倍）
- **必须有成本**（美元 + 分钟），因为 `caveman` 的 904 分就是 `$1.21 vs $1.52` 这种格式
- **必须可复现**：仓库里放 `bench/night-shift.sh`，任何人能跑出自己的数字 → 这才是 Strata 那种"用户自己发帖"的机制
- **数字要反常识**：「7/11 被丢掉」不是缺点，是卖点 —— 它证明系统真的在做筛选，不是无脑堆产出

> 一句话版本（可直接当 HN 标题）：**`4 agents, 8 hours, $12: 7 of 11 changes were thrown away — and that's the point`**

#### 资产 2：把安装改成「桌面 + 一行」

现状与 `37-DESKTOP-FIRST.md` 冲突。参照 `VoiceStudio` 的三件套：

```
brew install --cask chen9965/shift/shift      # macOS
winget install shift                                          # Windows
# 或：下载 dmg/msi 双击
```

然后在 README 第二屏给「无 UI 也能跑」的开发者路径（`npx @shift-run/cli hire 4`），但**第一屏必须是「下载 → 双击 → 看到四个格子」**。
理由：`hob`（DMG，180 分 → 634★）与 `Tolaria`（桌面，318 分 → 20,661★）的差别不在形态，在**「有没有一个能立刻跑起来的两分钟路径」**。

#### 资产 3：一句可辩论的话

现在 README 的 bullet 全是"优点"（`They can't hurt each other.`），没有"取舍"。HN 需要的是**可以被反对的句子**：

- 弱（无人反对）：`Bad work gets thrown away automatically.`
- 强（有人会来吵）：**`自动丢弃 60% 的产出，比让你 review 100% 更省钱。`**
- 更强（带数字 + 立场）：**`我们故意让 agent 之间有信息隔离 —— 并行更快，但会重复劳动，我们选择浪费 token 而不是浪费你的注意力。`**

参照 `photocraft` 的 `What's the catch?`：那条评论带来了 91 条讨论。**能引出 catch 的句子就是好句子。**

### 6.4 发布编排（4 周，每周一个可验证指标）

| 周 | 动作 | 渠道 | 目标指标 |
|---|---|---|---|
| T-14 | 造 `bench/night-shift.sh`，跑 3 组不同 repo 的夜班，把数字写进 `docs/` | 仓库内 | 3 组可复现数字 |
| T-7 | 发**纯数据帖**（不带产品链接）：`I let 4 agents work overnight on my repo for $12. Here's what survived.` | HN（Ask/Show 之外的普通贴）+ r/LocalLLaMA | 30+ 分即为成功，重点是拿到评论里的反对意见 |
| T-0 | Show HN：标题用**数字 + 反差**，不用产品名开头 | HN（美西 8–10 点，周二~周四） | 100 分 = 及格；300 分 = 中彩票 |
| T+1 | 跟进帖：`What 300 HN comments taught me about parallel agents`（把反对意见变成内容） | HN + 博客 | 二次曝光 |
| T+7 | 复盘帖：`The 60% of agent work I throw away`（把"丢弃"做成方法论） | 博客 + X thread + 中文社区 | 转载数 |
| T+14 | 桌面版单独发一次（照 `DeepSeek Harness Desktop` 的做法：**桌面版值得独立一次发布**） | HN Show HN | 第二次 100+ 分 |

**三次不同角度的发布**，是因为 §5.4 的 0.147% 基数 —— 一次发布是赌博，三次是策略。而且每次的角度不同（数据 / 复盘 / 桌面），不会被视为 spam。

### 6.5 反模式清单（全部来自反向案例）

| 别做 | 证据 |
|---|---|
| 别把仓库做成「一个 prompt 配一个巨型 repo」 | ponytail 评论区：`Oh the irony of this giant repo for a prompt. Is this the new leftpad?` |
| 别在 README 首屏挂 star 徽章墙 / trending 徽章 | claw-code 评论区：`clout-chasing was the whole point` |
| 别用 fork 换 star | claw-code fork/star = **55%**（正常 5–15%），一眼可辨 |
| 别把 star 当 PMF | `mattpocock/skills` 337,377★ / HN 43 分；`orca` 150,245★ / HN 0 条 |
| 别指望「桌面」自己带热度 | §5.1：桌面 app 能上 566 分，但 §5.2：转化率从 1.6× 到 175× 都有，取决于「我明天会不会用」 |
| 别只发一次 | §5.4：0.147% 的进榜率 |

### 6.6 一句话总结

> **2026 年的 star 不来自"做得好"，来自三件事的可乘性：
> ① 一句陌生人愿意替你转述的话（caveman：`few token do trick`）
> ② 一个别人能自己跑出来的数字（Strata：`124 tok/s on a 4090`）
> ③ 一条两分钟内能跑起来的路（rea：把安装提示词直接粘给 agent）。
> shift 的 ① 已经有了（`Hire agents, not sessions`），② 和 ③ 是接下来两周唯一该做的事。
> 桌面形态不是劣势 —— 它是 ① 的载体（能被录屏）和 ③ 的敌人（DMG 摩擦），所以桌面必须配一行安装命令。**

---

## 附录 A：数据文件与复现命令

采集脚本（可直接重跑，注意 GitHub Search 未认证 10 次/分、认证 30 次/分）：

```powershell
# 1) 2026 年新建 + 高 star 的仓库
gh api "search/repositories?q=created:>2026-01-01+stars:>10000&sort=stars&order=desc&per_page=100&page=1"
# 2) 近期快增（star/天 高的都在这两个窗口里）
gh api "search/repositories?q=created:>2026-09-01+stars:>1000&sort=stars&order=desc&per_page=100&page=1"
gh api "search/repositories?q=created:>2026-10-15+stars:>500&sort=stars&order=desc&per_page=100&page=1"
# 3) 单仓元数据（subscribers/forks/topics/homepage）
gh api "repos/morluto/rea"
# 4) HN 检索（story 维度，标题匹配要人工核）
Invoke-RestMethod "https://hn.algolia.com/api/v1/search?query=REA+reverse+engineer&hitsPerPage=20&tags=story"
# 5) HN 单帖（含首屏评论）
Invoke-RestMethod "https://hn.algolia.com/api/v1/items/50028275"
# 6) Show HN 基数
Invoke-RestMethod "https://hn.algolia.com/api/v1/search?tags=show_hn&numericFilters=created_at_i%3E1767225600,points%3E100&hitsPerPage=1"
```

## 附录 B：本文引用的 HN 帖子（可直接打开）

| 帖子 | 分/评论 | 日期 | id |
|---|---|---|---|
| DeepInfer: High-performance inference framework for DeepSeek models | 2,355 / 892 | 2026-10-20 | 50163277 |
| Run Qwen 3.8 Flash Next (125B) on consumer hardware (RTX 4090) at 100T/s | 940 / 420 | 2026-10-04 | 49953495 |
| Caveman: Why use many token when few token do trick | 904 / 366 | 2026-04-05 | 47647455 |
| Improving 15 LLMs at Coding in One Afternoon. Only the Harness Changed | 832 / 295 | 2026-02-12 | — |
| REA Reverse – Engineer Anything | 814 / 340 | 2026-10-10 | 50028275 |
| DeepSeek Harness developer preview | 747 / 314 | 2026-08-13 | 49285244 |
| Show HN: Files.md – Open-source alternative to Obsidian | 730 / 356 | 2026-05-18 | — |
| Show HN: WhatCable, a tiny menu bar app for inspecting USB-C cables | 566 / 168 | 2026-05-01 | — |
| Show HN: boringBar – a taskbar-style dock replacement for macOS | 520 / 308 | 2026-04-12 | — |
| DeepSeek Harness Desktop for macOS and Windows | 417 / 228 | 2026-10-02 | 49929489 |
| Odysseus – self-hosted AI workspace | 245 / 106 | 2026-05-31 | 48346693 |
| Adobe Creative Suite Cleanroom Port to Rust | 144 / 91 | 2026-10-06 | 49981449 |
| Ponytail – make your AI agent think like the laziest senior dev in the room | 98 / 17 | 2026-06-14 | 48527946 |
| AI Coding Agent Skills for Real Engineers | 43 / 14 | 2026-09-01 | 49529329 |
| Claw code reaches 100k stars on GitHub in 1 day | 13 / 1 | 2026-04-01 | 47601010 |
| Show HN: layerShop – a love child of ComfyUI and PhotoCraft | 2 / 0 | 2026-10-29 | — |
| Ask HN: Is there still a place for native desktop apps? | 524 / 752 | 2020-05-17 | 23211851 |
