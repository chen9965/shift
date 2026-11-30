# Lib TV 生成清单（1000 积分 / 3 天过期）

> **紧急**：额度 3 天后清零，按下面的顺序做，做完一个划掉一个。
> 全部 prompt 可直接复制粘贴。

---

## 0. 先定风格（这决定所有图长什么样）

**一句话风格定义：**

> 深夜的工地摄影，不是科幻电影。
> 有灰尘、有噪点、有真实的金属划痕。
> 光只有一个来源（台灯/屏幕/警示灯），其余全暗。
> 琥珀色是唯一的彩色，其他都是灰。

**绝对不要出现的元素（AI 一定会加，必须写进负面 prompt）：**

```
glowing circuit board, neon blue, hologram, robot, humanoid, cyborg,
futuristic HUD, digital rain, matrix code, floating UI panels,
3D render, octane render, unreal engine, cartoon, anime,
corporate stock photo, handshake, diverse team smiling at laptop
```

**理由**：一旦有这些，就变成"又一个 AI 项目宣传图"。我们要的是**像纪录片截图**。

---

## 1. 优先级排序（照这个顺序做）

| # | 资产 | 积分预算 | 为什么排这个位置 |
|---|---|---|---|
| 1 | Social card（1280×640） | 60 | **所有分享链接都用它**，GitHub/Twitter/Discord 的缩略图。回报率最高 |
| 2 | Org 头像（460×460） | 40 | 出现在每个 star、每条通知里 |
| 3 | 概念图 A：夜班（1600×900） | 80 | 博客、HN 帖、README banner 都用 |
| 4 | 概念图 B：悬崖（1600×900） | 80 | Autonomy Cliff 的视觉化，可做曲线图的底图 |
| 5 | B 站封面（16:9） | 60 | 中文第二波的必要物料 |
| 6 | 6 秒概念动画（16:9） | 400 | 最贵，放最后，做不出来也不影响 |
| — | **预留** | 280 | 试错 + 重做 |

**规则**：每个资产最多试 3 次。3 次不成，跳过，用纯排版替代。

---

## 2. 逐资产 prompt

### 2.1 Social card（1280×640）—— 最先做

**用途**：GitHub repo 的 Social preview、X 卡片、Discord 预览

**Prompt（可直接粘贴）**：

```
Extreme wide shot of an empty industrial workshop at 3am, four workbenches
in a row receding into darkness. Each bench has a single warm amber desk lamp
and a dark terminal screen. Papers and tools scattered. Dust in the air caught
by lamplight. Wet concrete floor reflecting the lamps. No people.
Shot on 35mm film, shallow depth of field, heavy film grain, desaturated
except the amber lamps. Documentary photography, not cinematic.
```

**负面 prompt**：
```
glowing circuit board, neon, hologram, robot, humanoid, futuristic HUD,
3D render, cartoon, anime, stock photo, text, watermark, logo
```

**构图要求**（生成后自己检查）：
- 左边留 40% 空白（要放 tagline 文字）
- 四个工作台要能数清（这是"四个 worker"的隐喻）
- 整体亮度偏低，但文字区域要够暗

**验收**：缩小到 200px 宽，还能看出"一排亮着的工位" → 过。

---

### 2.2 Org 头像（460×460）

**用途**：GitHub org 头像、X 头像、npm 图标

**Prompt**：

```
Macro shot of a worn brass worker badge pinned to dark canvas fabric.
The badge is rectangular with rounded corners and three horizontal embossed
grooves. One groove is polished bright, the other two are tarnished.
Extreme close-up, only the badge and a little fabric visible.
Single warm light from upper left. Film grain, slight dust.
Museum object photography.
```

**负面**：
```
text, letters, numbers, logo, glowing, neon, 3D render, plastic, shiny new
```

**验收**（关键）：
- 缩到 **16×16** 还能看出"一个亮条"
- 如果是纯色块 → 不行，重做或改用纯几何

**备选方案**（如果 AI 三次都做不好 16px 可辨认的形状）：
直接用一个琥珀色的圆角方块 + 三条横线，用任意图片工具画，5 分钟。
**AI 做不好图标是正常的，别浪费积分。**

---

### 2.3 概念图 A：夜班（1600×900）

**用途**：博客头图、HN 帖配图、README banner

**Prompt**：

```
Wide angle interior of a dark workshop at night, seen from a doorway.
Four separate workstations visible at different depths, each lit only by
its own small lamp. The nearest workstation is abandoned — chair pushed back,
coffee cup cold, papers scattered. The farthest one is still lit.
Long exposure, slight motion blur on the far lamp. Dust motes.
Muted palette: charcoal, concrete grey, one amber light source per bench.
35mm film photograph, documentary style, natural grain.
```

**负面**：同上

**用途说明**：这张图要传达"四个工人，有的还在干，有的已经走了"—— 正好对应 report 里 `worker-3 fired` 的叙事。

---

### 2.4 概念图 B：悬崖（1600×900）

**用途**：Autonomy Cliff 文章的配图、曲线图的底图

**Prompt**：

```
Abstract topographic view of a cliff edge from directly above.
The plateau is smooth grey concrete with faint tire tracks leading toward
the edge. At the edge the surface fractures into darkness. One thin amber
line runs along the edge, like a warning stripe worn down by traffic.
No horizon, no sky — pure top-down. Overcast flat light.
Aerial survey photography, desaturated, high detail in the concrete texture.
```

**负面**：
```
person, climber, dramatic sky, sunset, mountain landscape, snow, illustration
```

**为什么这个方向对**：它不画"曲线"，画"边缘"。曲线图本身要用真实数据渲染（`matplotlib`），但这张图可以做它的背景层或文章头图。

---

### 2.5 B 站封面（16:9，1920×1080）

**用途**：中文第二波视频封面

**Prompt**：

```
Dark workshop bench seen from a low three-quarter angle, a single amber lamp
lighting a corner of the frame. In the foreground a printed shift schedule
lies on the bench, partially crumpled, with grid lines but no readable text.
Behind it, out of focus, four small terminals glow faintly.
High contrast, deep shadows, only the upper-left third is lit.
Documentary still life photography, film grain.
```

**B 站封面特别要求**：
- **左上角留空**（要放大字标题）
- 整体要够暗，白色大字才压得住
- 不要居中构图（B 站封面文字通常在左或右三分之一）

**文字建议**（后期加，不要让 AI 生成文字）：
```
主标题：我给 4 个 AI 排了 30 个夜班
副标题：第 3.5 小时，它们开始删自己写的代码
```

---

### 2.6 6 秒概念动画（16:9）—— 最后做，可放弃

**用途**：X 发布帖的置顶视频、落地页 hero

**Prompt**：

```
Slow dolly forward through a dark workshop at night, past four workstations.
Each station's lamp flickers on as the camera passes, then holds steady.
The fourth lamp flickers once and goes out.
Continuous single take, no cuts. Film grain, shallow depth of field.
Muted amber and charcoal palette.
```

**为什么是"第四个灯灭了"**：这正是 `worker-3 fired` 的视觉隐喻。**6 秒讲完整个产品**。

**时长**：6 秒。超过 6 秒就不能做无声循环了。

**验收**：
- 无声播放时，能看出"一个灯灭了"
- 能无缝循环（首尾帧接近）

---

## 3. 明确不用 AI 生成的东西

这条边界必须守住，否则整个项目显得假：

| 不用 AI 做 | 必须用真实渲染 | 理由 |
|---|---|---|
| 终端截图 | 真跑 `shift ls` 后截屏 | AI 生成的终端一眼假，字是乱的 |
| 曲线图 | `matplotlib` + 真实 data | 数据图必须可复现，AI 画的数字是错的 |
| Employee Report | 真实数据渲染 | 同上 |
| 42 秒 demo 录屏 | `vhs` / Playwright | 必须真实 |
| Logo（几何图形） | SVG 手写或设计工具 | AI 做不出 16px 可辨认的图标 |

**AI 只负责"氛围"，不负责"证据"。** 这个分工不能乱。

---

## 4. 执行清单

```
[ ] 1. Social card     试 3 次 → 选一张 → 缩到 200px 检查 → 存 assets/social-card.png
[ ] 2. Org 头像        试 3 次 → 缩到 16px 检查 → 不行就用纯几何 → 存 assets/org-avatar.png
[ ] 3. 概念图 A        试 3 次 → 存 assets/concept-night.png
[ ] 4. 概念图 B        试 3 次 → 存 assets/concept-cliff.png
[ ] 5. B 站封面        试 3 次 → 存 assets/bilibili-cover.png
[ ] 6. 动画（可选）    试 5 次 → 不行就放弃，用静态图代替
```

**积分追踪**（每做一张填一次）：

| 资产 | 已用 | 剩余 |
|---|---|---|
| 起始 | 0 | 1000 |
| | | |

---

## 5. 做完之后

1. 全部文件放进 `E:\aes\repos\shift\assets\`
2. 更新 `assets/README.md` 的状态列
3. GitHub repo 设置里上传 `social-card.png` 作为 Social preview
4. 告诉我做完了几张，我把它们接进 README 和发布物料

---

*这份清单的每一张图都对应一个具体用途。不要为了"好看"多生成 —— 积分只有 1000，3 天后清零。*
