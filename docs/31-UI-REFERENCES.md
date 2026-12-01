# UI 参考调研 — 应该模仿哪些项目

> 调研目标：给 Gemini 一份"值得抄谁"的清单。
> 不规定具体设计，只提供**可验证的参考对象**和**它们值得学的点**。
> 数据来自 GitHub API + HN Algolia 实抓（2026-12-01）。

---

## 一、三个层次的参考

### 层次 1：设计系统（学结构，不学皮肤）

| 项目 | Star | 为什么值得看 |
|---|---|---|
| **meta/astryx** | 34,266 | Meta 内部用了 8 年的设计系统，支撑 13,000+ 应用。**定位和我们惊人相似："built for how we build now: by people and the agents working alongside them"**。150+ 组件 + CLI + 主题系统。这是"给 AI agent 时代设计系统"最权威的样本 |
| **heroui-inc/heroui** | 31,344 | 前 NextUI。"Beautiful, fast and modern"。动效和过渡做得很细 |
| **unovue/shadcn-vue** | 10,871 | Vue 版 shadcn。**技术栈完全匹配**（Vue 3 + Tailwind）。是 Vue 生态里最成熟的无样式组件基础 |
| **radix-ui/primitives** | 19,720 | 无样式但无障碍完备。shadcn 的底层 |

**结论**：Gemini 应该用 **shadcn-vue** 作为组件基础（因为技术栈匹配），参考 **astryx** 的"agent-ready design system"理念。

---

### 层次 2：动效组件（学手法，这是差异化关键）

| 项目 | Star | 核心价值 |
|---|---|---|
| **magicuidesign/magicui** | 23,767 | **"UI Library for Design Engineers"** —— 这个定位说明了它的目标用户就是"懂设计的工程师"。它的组件不是普通 UI，是"会动的 UI"。第一屏是一张 GIF（bento-grid.gif），直接展示效果 |
| **barvian/number-flow** | 7,856 | **专做数字滚动动画**，支持 React/Vue/Svelte。正好对应我们需要的"成本数字变化""任务数增长"。这是现成可用的方案 |
| **ibelick/motion-primitives** | 7,077 | 基于 framer-motion 的组件库。动效原语的集合 |
| **DavidHDev/canvas-ui** | 5,738 | **WebGL 创意组件**。如果要做"惊艳"效果，这是参考 |
| **unovue/inspira-ui** | 5,131 | **Vue 版 Magic UI + Aceternity UI**。技术栈匹配，直接可用 |
| **DavidHDev/vue-bits** | 4,683 | Vue 的"animated, interactive & fully customizable"组件集 |
| **selemondev/spark-ui** | 633 | "Experience The Magic Of Animated Components"（Vue） |
| **mojs/mojs** | 18,955 | 动效图形工具带。适合做"别出心裁"的效果 |

**结论**：Gemini 应该重点看 **magicui**（手法标杆）、**inspira-ui**（Vue 实现）、**number-flow**（数字动画现成方案）。

---

### 层次 3：Harness 布局（学交互范式）

| 产品 | 学什么 |
|---|---|
| **ChatGPT / Codex** | 对话流布局、侧边栏会话列表、底部圆角输入框、消息分组。**这是用户最熟悉的 agent 交互范式** |
| **Gemini** | 留白节奏、大圆角、呼吸感。Google 的排版功底 |
| **Cursor** | agent 状态呈现、diff 内联展示、tab 式多任务 |
| **Claude Code** | 终端美学、任务进度呈现、工具调用可视化 |
| **Raycast** | 深色下的层次、命令面板、快捷键提示 |
| **Linear** | 精密感、边框处理、数据密度、动效克制 |

**结论**：主布局必须是 **ChatGPT/Codex 范式**（用户一眼认出），细节质感参考 **Linear + Raycast**。

---

## 二、HN 上关于"UI 为什么感觉好"的原话

> **[id=6695469]** "One trick to make the UI feel good and snappy is to **make the animations fast**. For example in this form the security question help fades in way too slow, making the whole form feel slow and brittle."

**这是最重要的一条**：**动画快 = 感觉灵敏**。慢动画会让整个界面显得"脆弱"。

推论：
- 大部分过渡应该 ≤ 200ms
- 只有仪式感场景（完成、切换）才用 300-500ms
- 任何超过 500ms 的动画都会被感知为"卡"

---

## 三、竞品 UI 的现状（我们的机会在哪）

| 竞品 | UI 水平 | 弱点 |
|---|---|---|
| **Paradev** (17k★) | IDE 风格桌面 app | 信息密度高但视觉平庸，动效基本没有 |
| **edict** (17k★) | 宫廷风 web 看板 | 角色化做得好，但字体/间距/配色都粗糙 |
| **ekko-studio** (11.8k★) | 功能堆栈 | 功能多但视觉混乱，没有设计语言 |
| **abtop** (3.9k★) | 终端 TUI | 受限于终端，表达力天花板低 |
| **open-vibe-island** (2.1k★) | macOS 菜单栏 | 原生质感好但只做监控 |
| **CCAM** (1.2k★) | DevOps 仪表盘 | 灰暗、信息堆砌、零动效 |
| **agentpet** (408★) | 宠物化 | 概念有趣但实现粗糙 |

**共性弱点：所有竞品的动效都是"基础 fade/slide"，没有一家做出物理感、仪式感的交互。**

**这就是 shift 的机会：同样的功能，动画水平高一个档次，就足以拉开差距。**

---

## 四、给 Gemini 的具体参考清单

### 必看（按优先级）

1. **magicui.design** — 看它的组件展示页，理解"什么叫会动的 UI"
2. **inspira-ui.com** — Vue 版的同类实现，直接可用的代码
3. **number-flow.barvian.me** — 数字滚动动画的标准做法
4. **astryx.atmeta.com/storybook** — Meta 的 agent-ready 设计系统长什么样
5. **linear.app** — 质感标杆
6. **raycast.com** — 深色层次标杆

### 技术选型建议

| 需求 | 建议 |
|---|---|
| 组件基础 | shadcn-vue（Vue 3 + Tailwind） |
| 动效库 | motion-v（Vue 版 framer-motion）或原生 CSS |
| 数字动画 | number-flow（有 Vue 支持） |
| 图标 | lucide-vue-next |
| 图表 | 轻量方案（不用重型图表库） |
| 影响图 | dagre 布局 + SVG |
| Wrapped 导出 | Canvas → PNG |

---

## 五、必须做到的"感觉"

从上面的调研提炼：

1. **快** — 大部分过渡 ≤ 200ms。这是"snappy"的唯一秘诀
2. **物理** — 用 spring 曲线，不用 linear。有惯性、有回弹
3. **克制** — 只动必要的东西。静止的部分保持静止
4. **仪式** — 关键节点（agent 完成、任务合并）值得一个 300-500ms 的"表演"
5. **一致** — 同样的交互永远用同样的曲线和时长

---

## 六、一句话总结

> **布局抄 ChatGPT/Codex（用户熟悉），质感抄 Linear（精密），动效抄 Magic UI（有生命）。**

这三者的交集，目前没有任何一个 agent 工具做到过。
