# shift — 热度资产清单（三个必须造的东西）

> 依据：`docs/39-HEAT-SOURCES.md`（36.9 KB，2,046 个 2026 年新建仓库 + 60 组 HN 查询实测）。
> **核心发现：star ≠ 热度。mattpocock/skills 337,377★ 对应 HN 只有 43 分。**

---

## 零、必须先纠正的认知

| 项目 | Star | HN 表现 |
|---|---|---|
| mattpocock/skills | **337,377** | **43 分** |
| ECC | 314,779 | 3 分（自发帖） |
| orca | 150,245 | **0 条命中** |
| VoiceStudio | 121,555 | 0 条命中 |
| **DeepInfer** | **27,235** | **2,355 分 / 892 评论**（全样本最高） |

**结论：高 star 不等于高热度。HN 分 → star 转化率差 100 倍（1.6 到 175.6）。**

### 2026 年的发布基数

- Show HN 总数：**509,551 条**
- \>100 分：**748 条（0.147%）**
- \>300 分：**163 条（0.032%）**

**一次发布是赌博。必须准备 3 次不同角度。**

---

## 一、热度的 5 个真实来源（全部有原话证据）

| # | 来源 | 案例 | 数据 |
|---|---|---|---|
| 1 | **品牌势能** | DeepSeek Harness | 官方帖 747 分 + 桌面版单独 417 分 |
| 2 | **一句可复述的梗** | caveman | 904 分，靠 "why use many token when few token do trick" |
| 3 | **可验证数字惊喜** | Strata | 940 分，发帖人自测 `124 tok/s on 4090` |
| 4 | **零摩擦安装** | rea | "把这段粘给你的 agent" —— 不需要装任何东西 |
| 5 | **争议张力** | photocraft | 144 分，"clean-room 复刻 Adobe"，首评 `What's the catch?` |

**shift 能用的：2（钩子已有）、3（缺）、4（缺）、5（有潜力）**

---

## 二、shift 的三个必须造的东西（按 ROI 排序）

### 资产 1（最高 ROI）：可复现的「夜班报告」数字

**这是 shift 天生该有、但还没造的东西。**

格式照抄 Strata（分母 + 美元 + 分钟）：

```
4 个 agent 跑 8 小时，预算 $12：
  ├── 产出 11 个候选改动
  ├── 4 个通过自测 → 可合并
  ├── 7 个被自动丢弃（其中 3 个是同一个错误的重复尝试）
  ├── 合并后测试通过率 100%
  ├── 人工 review 时间 14 分钟
  └── 单次合并成本 $3.00（对比人工写同样 4 个改动的 6 小时）
```

**四个硬要求：**

| 要求 | 为什么 |
|---|---|
| **必须有分母** | "11 个候选里 4 个活下来"比"4 个 PR"有说服力 10 倍 |
| **必须有成本** | 美元 + 分钟。caveman 的 904 分就是 `$1.21 vs $1.52` 这种格式 |
| **必须可复现** | 仓库里放 `bench/night-shift.sh`，任何人能跑出自己的数字 |
| **数字要反常识** | "7/11 被丢掉"不是缺点，是卖点 —— 证明系统真在做筛选 |

**HN 标题（可直接用）：**

> **`4 agents, 8 hours, $12: 7 of 11 changes were thrown away — and that's the point`**

---

### 资产 1.5（我已经有，但没用起来）：模型实测数字

**这是不需要造 bench 就能发的真实数据。**

我之前实测过（`experiments/runs/model-compare-01.json`）：

| 模型 | 耗时 | 结果 |
|---|---|---|
| **glm-5.3-flash** | **5.1s** | ✅ 正确修复 |
| glm-5.4 | 5.6s | ✅ 正确修复 |
| kimi-k3.1-pro | 24.2s | ❌ 错误 |
| deepseek-v4-pro | — | ⬜ 返回空 |
| step-5 | — | ⬜ 返回空 |

**钩子（极强的"数字惊喜"）：**

> **`Same bug. 5 models. The cheapest one fixed it in 5.1 seconds. The most expensive returned nothing.`**

或：

> **`I gave 5 AI models the same bug. The $0.02 model beat the $5 model by 4.7x — and two models returned empty.`**

**这个是现成的，今天就能发。**

---

### 资产 2：安装方式改成「桌面 + 一行」

**现状与桌面优先自相矛盾：**

| 现在 | 问题 |
|---|---|
| `npm i -g @shift-run/cli && shift init` | 桌面优先的产品给 CLI 安装 |

**参照 VoiceStudio 的三件套：**

```bash
# macOS
brew install --cask shift

# Windows
winget install shift

# 或：下载 dmg / msi / AppImage 双击
```

**README 第一屏必须有这三行。**

---

### 资产 3：一句「可被反对」的话

**photocraft 的 144 分靠首评 `What's the catch?`。**

**shift 的钩子现状：**

| 已有 | 评价 |
|---|---|
| `Hire agents, not sessions.` | ✅ 7 个词、有对比、有反常识。**保留** |
| `Give your AI a night shift.` | ✅ 有画面 |

**缺一句能让人反驳的话。候选：**

| 候选 | 可辩论点 |
|---|---|
| **`Throwing away 60% of your agent's output is cheaper than reviewing 100% of it.`** | 直接刺激"浪费"直觉 |
| **`Your agent should not be allowed to edit files without asking.`** | 直接刺激 openbot 用户 |
| **`If you can't review it, you shouldn't ship it.`** | 刺激"vibe coding"拥护者 |

**推荐第三个的变体**（因为它和 openbot 的对比直接相关）：

> **`13,483 people starred an app that lets agents edit files without asking. shift asks. Every time.`**

---

## 三、发布策略（必须 3 次，不是 1 次）

### 为什么是 3 次

- Show HN >100 分只有 **0.147%**
- >300 分只有 **0.032%**
- shift 的目标 1k star 需要：**一次 100+ 分前页（600–3,000★）+ 一次被转发的数字帖（200–1,500★）**

### 三次发布的角度（必须不同）

| 次 | 角度 | 标题 | 素材 |
|---|---|---|---|
| **第 1 次** | **数字惊喜**（最容易中） | `Same bug. 5 models. The cheapest fixed it in 5.1s. The most expensive returned nothing.` | 已有实测数据 |
| **第 2 次** | **争议张力** | `13,483 people starred an app that lets agents edit files without asking. shift asks. Every time.` | openbot 对比 |
| **第 3 次** | **可复现报告** | `4 agents, 8 hours, $12: 7 of 11 changes were thrown away — and that's the point` | `bench/night-shift.sh` 产出 |

### 渠道矩阵

| 渠道 | 期望 |
|---|---|
| HN Show HN | 600–3,000★（如果进前页） |
| Product Hunt | openhuman 拿到 daily + weekly #1 |
| X / Twitter | 数字帖最容易被转发 |
| Reddit r/LocalLLaMA / r/ClaudeAI | 200–400★ |
| 中文社区（V2EX / 即刻） | 100–300★ |
| Trendshift badge | 社会证明 |

---

## 四、反模式（全部来自反向案例）

| ❌ 不要 | 案例 |
|---|---|
| 一个 prompt 配巨型 repo | ponytail 被嘲 "the new leftpad" |
| 首屏挂 trending / star 徽章 | claw-code 被嘲 clout-chasing |
| 用 fork 换 star | claw-code 的 fork/star = 55%，一眼可辨 |
| 靠 star 数证明产品好 | mattpocock 337k★ 但 HN 43 分 |
| 只发一次就等 | Show HN 命中率 0.147% |

---

## 五、本周就能做的三件事

| 优先级 | 动作 | 依赖 |
|---|---|---|
| **P0** | 把已有的模型实测数据写成推文 + README 顶部 | 无（数据已有） |
| **P0** | 设计 `bench/night-shift.sh` 的接口和输出格式 | 无（纯设计） |
| **P1** | 规划安装三件套（brew / winget / dmg） | 需要 M1 打包完成 |
| **P1** | 写那句「可被反对」的话 | 无 |

---

## 六、一句话

> **shift 不缺产品定义，不缺技术方案，不缺设计规范。**
> **缺的是：一个别人能自己跑出来的数字，和一个别人愿意反驳的说法。**
