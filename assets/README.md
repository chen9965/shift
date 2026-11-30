# assets/

> **当前状态：这个目录几乎是空的。** README 里已经引用了两个还不存在的文件 —— 这是在占位，但**上线前必须补齐**，否则 GitHub 会显示破图。

## 必须在上线前存在的文件

| 文件 | README 引用位置 | 用途 | 谁做 |
|---|---|---|---|
| `assets/logo.svg` | 第 1 行，120px | README 首屏、org 头像、npm 图标 | 设计工具 / 图片生成 |
| `assets/out/demo.gif` | 第 20 行，820px | 首屏 6 秒无声循环 | `vhs` / Playwright 录制 |

**这两个缺任何一个，首日体验就有破图。** 优先级高于任何文字工作。

## 完整的资产生成清单

见 **`assets/AI-GEN-BRIEF.md`** —— 里面是 6 个资产的逐条 prompt、尺寸、积分预算、负面 prompt。用 Lib TV 的 1000 积分按那个顺序做。

## 目录约定

| 路径 | 内容 | 进 git？ |
|---|---|---|
| `assets/*.svg` `assets/*.png` | 交付用的静态资产 | ✅ 是 |
| `assets/out/` | 最终产物（demo.gif、曲线图、report 截图） | ✅ **是** —— README 直接引用 |
| `assets/raw/` | 录制原始素材 | ❌ 否 |
| `assets/frames/` | 抽帧（用于 vision 复核） | ❌ 否 |

`.gitignore` 已按上表配置。**注意 `assets/out/` 是提交的**，别把它加进忽略规则。

## 明确不用 AI 生成的（重要边界）

| 资产 | 必须用真实渲染 | 理由 |
|---|---|---|
| 终端截图 | 真跑 `shift ls` 后截屏 | AI 生成的终端一眼假，字是乱的 |
| Autonomy Cliff 曲线 | `matplotlib` + 真实 data | 数据图必须可复现，AI 画的数字是错的 |
| Employee Report | 真实数据渲染 | 同上 |
| 42 秒 demo 录屏 | `vhs` / Playwright | 必须真实 |
| Logo 的几何部分 | SVG 手写或设计工具 | AI 做不出 16px 可辨认的图标 |

**AI 只负责「氛围」，不负责「证据」。** 这个分工乱了，整个项目的可信度就没了。

## 还需要但不在 README 里的

| 文件 | 用途 | 规格 |
|---|---|---|
| `assets/social-card.png` | GitHub Social preview、X 卡片 | 1280×640 |
| `assets/org-avatar.png` | org 头像 | 460×460，16px 下可辨认 |
| `assets/bilibili-cover.png` | B 站封面 | 1920×1080，左上留空放标题 |
| `assets/concept-night.png` | 博客头图 | 1600×900 |
| `assets/concept-cliff.png` | 悬崖概念图 | 1600×900 |

前三张是发布必需的，后两张是加分项。
