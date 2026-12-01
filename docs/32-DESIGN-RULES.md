# shift — 设计准则（给 Gemini）

> **这两份规则不是我们编的，是从两个高星项目的生产规范里搬来的：**
> - `emilkowalski/skills`（**61,766★**）— 作者在 **Vercel 和 Linear** 工作，18 个可执行 skill
> - `lobehub/lobehub`（**86,302★**）— 开源圈唯一把"好看"写成可 lint 规则的项目
>
> 原文全文在 `docs/_ui-ref/`（304 KB，15 个文件）。**开工前先读。**
> 这份文档只做提炼，不替代原文。

---

## 一、动效决策框架（Emil，来自 Vercel + Linear）

### 第 1 步：该不该动画？（按频率决定，不是按喜好）

| 频率 | 决策 |
|---|---|
| **100+ 次/天**（快捷键、命令面板开关） | **完全不动画。永远。到此停止。** |
| **几十次/天**（hover、列表导航） | 只能"快到不可感知"，否则不做 |
| **偶尔**（modal、drawer、toast） | 标准动画 |
| **罕见/首次**（onboarding、成功、庆祝） | 这里是"惊喜预算"能用完的地方 |

> **键盘触发的动作是取消资格，不是判断题。** Raycast 没有开关动画 —— 这对一天开几百次的东西是正确的。

### 第 2 步：目的是什么？（必须能用一个词说出来）

- **Feedback** — 确认界面听到了用户
- **Spatial consistency** — 显示东西从哪来、到哪去
- **State indication** — 让状态变化可读
- **Preventing a jarring change** — 桥接本来会突兀的内容切换
- **Explanation** — 演示怎么工作（**仅营销/onboarding**）
- **Delight** — **只在罕见/首次时允许**

**说不出来就不做。** "看起来酷"用在高频元素上是停下来的理由。

**还要检查功能**：用户正在读或操作的数据，不能为了风格而动。装饰性的鼠标跟随效果属于营销页，不属于银行 app 里的图表。

### 第 3 步：用什么工具？（最便宜的能用的）

| 需要 | 工具 |
|---|---|
| hover / press / 颜色 / 可以用 class 控制的状态切换 | **CSS transition** |
| 挂载时入场，无 JS 状态 | **CSS `@starting-style`** |
| 预定义动画，页面加载时必须流畅 | **CSS animation**（`transform`/`opacity` 走合成器） |
| 需要程序控制但要 CSS 性能 | **WAAPI**（`element.animate()`） |
| Spring / 布局动画 / 退出动画 / 手势驱动 | **Motion** |

**CSS animation 在负载下打赢 JS** —— 在 `transform`/`opacity` 上它们走合成器，而基于 `requestAnimationFrame` 的动画在浏览器加载、执行脚本或绘制时掉帧。

### 第 4 步：动什么属性？

- **只动 `transform` 和 `opacity`。** 它们跳过 layout 和 paint，走 GPU。
- `width`/`height`/`margin`/`padding`/`top`/`left` 触发全部三个（layout + paint + composite）。
- **`clip-path` 是第四个被批准的** —— 见 RECIPES。
- `height` 只在手风琴里容忍（没有 transform 等价物）。
- **永远不用 `scale(0)`。** 从 `scale(0.9–0.97)` + `opacity: 0` 开始。现实世界没有东西从虚无中出现。
- popover / dropdown / menu / tooltip 的 `transform-origin` **锚定在触发器**上（`var(--transform-origin)`）。**Modal 是例外** —— 它不锚定触发器，保持居中。
- `translate()` 里的**百分比是相对元素自身尺寸**，`translateY(100%)` 按自身高度移动。优于硬编码像素。
- **永远不要从父级的 CSS 变量驱动子元素的 transform** —— 它会为每个子元素重算样式。直接在元素上写 `transform`。

### 第 5 步：缓动和时长

**缓动（按决策顺序）：**

| 场景 | 缓动 |
|---|---|
| 进入/退出 | `ease-out` |
| 屏幕上移动/变形 | `ease-in-out` |
| hover / 颜色变化 | `ease` |
| 持续运动（marquee、progress） | `linear` |
| 默认 | `ease-out` |

> **永远不在 UI 上用 `ease-in`。** 它起步慢，延迟了用户正在盯着看的那一刻。`ease-out` 在 200ms **感觉**比 `ease-in` 在 200ms 更快。

**内置 CSS 缓动太弱。用这三个：**

```css
--ease-out: cubic-bezier(0.23, 1, 0.32, 1);        /* UI 强 ease-out */
--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);    /* 屏上移动强 ease-in-out */
--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);     /* iOS 风格抽屉曲线 */
```

**时长：**

| 元素 | 时长 |
|---|---|
| 按钮按下反馈 | 100–160ms |
| Tooltip、小 popover | 125–200ms |
| Dropdown、select | 150–250ms |
| Modal、drawer | 200–500ms |
| 营销/解释性 | 可以更长 |

> **UI 动画保持在 300ms 以下。** Modal、drawer、sheet、toast 是有文档的例外。
> A **180ms dropdown feels more responsive than a 400ms one.**

**Spring 配置：**
```js
{ type: "spring", duration: 0.5, bounce: 0.2 }   // Apple 风格 — 更容易推理
{ type: "spring", mass: 1, stiffness: 100, damping: 10 }  // 传统物理 — 更多控制
```
**Bounce 保持在 0.1–0.3，大部分 UI 避免 bounce** —— 只留给 drag-to-dismiss 和玩耍性交互。

### 第 6 步：打断和退出

- **任何快速触发的元素用 transition 不用 keyframes** —— toast、toggle、一秒内能触发两次的东西。**transition 从当前值重定向；keyframes 从零重启。**
- **手势用 spring** —— 打断时携带速度。
- **怎么进就怎么出。** 从底部滑进来的 toast 从底部离开。**对称路径是 swipe-to-dismiss 感觉明显的原因。**
- **用户在决策时慢，系统响应时快。** 按住确认：按下 2s linear（慢，用户在决定）；松手 200ms ease-out（快，系统在响应）。

### 第 7 步：无障碍（跟动画一起交付，不是后续补）

```css
@media (prefers-reduced-motion: reduce) {
  .element { animation-name: fade; } /* 同样时序，只动 opacity —— 去掉基于 transform 的运动 */
}
@media (hover: hover) and (pointer: fine) {
  .element:hover { transform: scale(1.05); } /* 触屏在 tap 时触发假 hover */
}
```
**减少动效 = 更少更温和的动画，不是零** —— 保留帮助理解的过渡，去掉移动和位置变化。

---

## 二、反 AI 味禁用清单（LobeHub，19 条，带 lint 编号）

> 这是开源圈**唯一把"好看"写成可检出规则**的清单。原文在 `docs/_ui-ref/lobe-aesthetics.md`。
> 每一条都是"看起来像 AI 生成"的标志。

| # | 禁用 | 替代 |
|---|---|---|
| 1 | **紫/靛/蓝紫渐变作为起手式**（hero、按钮、光晕） | 中性底 + 强调色 |
| 2 | **渐变填充的标题文字**（`background-clip: text`） | 实色；强调靠字号和字重 |
| 3 | **每个标题上方一行小号大写标签**（eyebrow / kicker） | 删掉，或并入标题 |
| 4 | **三张等大功能卡**（圆角方块 + 图标 + 标题 + 一句话） | 按内容逻辑组织区块，用真实界面片段 |
| 5 | **居中大标题 + 副标题 + 两个按钮 + 一张截图的首页** | 以真实内容为主角 |
| 6 | **emoji 当图标或列表符号** | 线性图标库（lucide）；emoji 只用于语义场景 |
| 7 | **普通卡片也加 `backdrop-filter` 玻璃效果** | 模糊只给浮层和贴顶表面 |
| 8 | **弹跳/过冲缓动；每个区块淡入上移** | **≤ 1 个签名动作**；其余不做入场动画 |
| 9 | **发光按钮、彩色光晕阴影**（0 偏移的彩色 `box-shadow`） | 阴影按档位；按钮用实色 |
| 10 | **假数据看板 hero**（灰条 + 甜甜圈图） | 真实界面片段，或者不放图 |
| 11 | **"New / Beta / Introducing" 药丸徽章** | 写进辅助句 |
| 12 | **"Lorem ipsum"「示例数据」「功能名称」占位文案** | 贴近真实业务、长度相近的数据 |
| 13 | **奶油底 + 陶土/铁锈强调**（2025–26"温暖编辑风"） | 从主体本身找温度 |
| 14 | **卡片/告警左侧 > 1px 的彩色竖条** | 用 `Alert` 的 type，或图标 + 文字 |
| 15 | **区块编号 01/02/03 而顺序本身不承载信息** | 删掉编号 |
| 16 | **循环脉冲（pulse / ping、呼吸光晕）用在非更新元素上** | 静态；**仅真实更新中的状态保留脉冲** |
| 17 | **信息卡做无目的的整体 hover 放大** | hover 只用颜色或表面档位 |
| 18 | **无产品依据的装饰**（光球、液态金属、星云、全息脑） | 换成有产品依据的画面，或不要装饰 |
| 19 | **社会证明无出处**（"10000+ 团队"、星级、头像墙） | 写明来源；不能确认就删除 |

### 附带的量化规则（LobeHub A-02/A-03/A-05/A-08）

- **字阶：一页 ≤ 5 档**（控制台 ≤ 4 档），相邻差 ≥ 1.25 倍
- **字重：一页 ≤ 3 种**
- **行高**：正文 1.6–1.75（中文），标题 1.2–1.35
- **行宽**：正文 ≤ 75 字符（中文 35–40 字）
- **一屏品牌实色 + 品牌渐变 ≤ 3 处**
- **一屏 ≤ 1 个 primary 按钮**
- **间距只取主题档位**，不用魔法数字
- **圆角内层 = 外层 − padding**
- **阴影是档位不是开关**
- **卡片墙检查**：同尺寸卡片 ≥ 6 张且没有一张承担主任务 = 等权重平铺，要改

---

## 三、组件级硬规则（Emil）

| 规则 | 做法 |
|---|---|
| **按钮必须感觉响应** | `press: scale(0.97)` @ 125ms。这是最低成本的"这个产品很扎实"信号 |
| **永远不从 `scale(0)` 起** | `scale(0.9–0.97)` + `opacity: 0` |
| **popover 必须 origin-aware** | `transform-origin` 锚定触发器。Modal 例外 |
| **tooltip 后续 hover 跳过延迟** | 第一次 500ms，第二次立即。否则相邻 tooltip 之间移动很痛苦 |
| **用 blur 掩盖不完美过渡** | 图标互换时加 `blur(4px)` → 0。blur 是仿生学（模拟对焦） |
| **入场用 `@starting-style`** | 无需 JS 的挂载动画 |
| **tabs 颜色过渡用 clip-path 双份 DOM** | 复制一份设为目标态，`clip-path: inset()` 剪出可视区并动画 inset。绕开颜色插值必然发灰的物理限制 |
| **hold-to-delete 非对称时间轴** | 按下 2s linear（用户在决策）→ 松手 200ms ease-out（系统在响应） |

---

## 四、AI 产品专属（最容易踩坑的地方）

### 4.1 **不要做打字机效果**

HN 用户原话：
> "Is there anyway to turn off the **fake conversation/typing**-effect? It's incredibly distracting... I think I'd rather it wait until the response was complete."

**正确做法：**
- token chunk 入队，在 `requestAnimationFrame` 边界批量写入
- 流中修复不完整 Markdown
- **骨架先出现，然后每段逐渐填充**

### 4.2 **等待状态用"生命体征"代替 spinner**

HN 用户原话解释为什么有效：
> 无反馈时"像对着虚空说话"，最后退回打字。

**做法：** 状态机驱动的主角（idle / listening / thinking / responding / error），带呼吸、眨眼、微脉动。不是三点跳动 loading。

### 4.3 **多 agent 可视化的编排规则**

> **"Uniform stagger is forbidden — the group moves like a metronome."**
> **"Good choreography is mostly about cutting moving parts and running the remaining ones in parallel."**

- 先分角色：**Lead**（最先动/位移最大/留屏最久）/ **Support**（跟随，位移更小）/ **Decoration**（只淡入）/ **Static**（含容器）
- **每个容器只允许一次入场**
- **高频或键盘 UI 禁止 stagger**
- **禁止均匀 delay**（`i * 0.1` 会让用户等界面表演完才能用）
- 序列必须可打断
- 编排不得阻塞交互

**推论**：多个 agent 并行时，不是 N 条进度条各跑各的，而是 **1 个 lead + N 个 support 同向并行**。

---

## 五、原文在哪

全部在 `docs/_ui-ref/`（304 KB）：

| 文件 | 内容 |
|---|---|
| `emil-emil-design-eng.md` (27.6 KB) | **最核心**。完整设计工程哲学 + 决策框架 |
| `emil-animate.md` (11.8 KB) | 从零构建一个动画的完整序列 |
| `emil-apple-design.md` (22.3 KB) | WWDC18 "Designing Fluid Interfaces" 蒸馏 |
| `emil-choreograph.md` (15.3 KB) | 多元素编排规则 |
| `emil-gestures.md` (9.2 KB) | 手势物理、动量、阻尼 |
| `emil-review-animations.md` (8.1 KB) | 评审清单（可当验收标准） |
| `emil-animation-vocabulary.md` (13.1 KB) | 动效术语表 |
| `lobe-aesthetics.md` (13 KB) | **19 条反 AI 味禁用清单** |
| `lobe-craft.md` (17.3 KB) | 工艺细则（中文排版、密度、材质、状态反馈） |
| `lobe-components.md` (60.4 KB) | 组件级完整规范 |
| `lobe-design.md` (13.9 KB) | 设计系统总纲 |
| `onlook-REGISTER.md` (70.4 KB) | Figma → 代码还原的作业规程 |

**开工前至少读：** `emil-emil-design-eng.md` + `lobe-aesthetics.md` + `emil-choreograph.md`。

---

## 六、一句话

> **布局抄 ChatGPT/Codex（用户熟悉），质感抄 Linear（精密），动效的标准是 Emil 那套（Vercel + Linear 的生产规范），反 AI 味的标准是 LobeHub 那 19 条。**

这三样合起来，目前没有任何一个 agent 工具做到过。
