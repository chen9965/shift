# Google 风格（Material Design 3）开源实现与参考

> 调研目标：用户说"想要**谷歌那种 UI 方式**"，我们要判定这句话到底指什么、能不能直接拿开源实现、以及在 shift 的 Vue 3 栈里怎么落地。
> 数据全部实抓自 GitHub API / raw.githubusercontent.com / npm registry（2026-12-01）。抓取命令见文末 §7，可复现。
> 与 `31-UI-REFERENCES.md`、`32-DESIGN-RULES.md` 配套阅读：本文只回答"Google 那一套是什么、能用什么"。

---

## 0. 结论先行

| 问题 | 结论 | 依据 |
|---|---|---|
| `@material/web` 能用吗？ | **能跑，但官方已进入"等新维护者"的维护模式**，且缺一整套应用级组件（表格/树/分栏/命令面板） | README 原文 + `docs/size.md` 组件清单 |
| 老 MDC-Web 能用吗？ | **不要碰**。仓库已 archived，npm 停在 `14.0.0`（2022-04-28） | `material-components-web` `archived=true` |
| 想"开箱即 Google"最省事的是什么？ | **mdui 2.1.5**（34 个组件 + 全套 `--mdui-*` token + `setColorScheme` 动态色，MIT，22.2 KB CSS） | 已下载 npm tarball 校验 |
| Vue 3 想直接上 M3 组件库？ | **Vuetify 4 + `blueprint: md3`**（官方 md3 blueprint 源码已验证）或 **Varlet**（Vue3 + MD2/MD3 双规范） | 源码级验证 |
| Google 自己的 agent 工作台长什么样？ | **AX Studio**：纯手写 HTML/CSS/JS，自研 "Sanctuary" token 体系，**完全不用 MD3**；主色是墨黑，强调色是 sky 蓝，字体 Google Sans + Geist Mono | `agentexecutor/studio/ux/styles.css` |
| "Google 那种 UI 方式"该抄什么？ | **抄设计纪律，不抄皮肤**：语义 token 分层（ref→sys→comp）、state layer、15 档字阶、emphasized 曲线、可访问性硬规范。**不要抄 baseline 紫色 + tonal 表面 + 28px 大圆角**，否则就是安卓 App | 见 §5 |
| 对 shift 的建议 | **不引入 M3 组件库**，把 M3 的 token 语义 + 曲线 + 字阶移植到现有 Tailwind/shadcn-vue 上（§6 给了可直接粘的 CSS） | — |

一句话：**Google 风格 = 一套"把设计约束写成 token"的工程方法**。M3 是实现这套方法的一个具体皮肤，而 Google 自家最新的 agent 产品恰好放弃了那个皮肤、保留了那套方法。

---

## 1. 官方开源实现盘点

### 1.1 `@material/web`（Material Web Components，M3 官方 Web Components）

| 项 | 值 |
|---|---|
| 仓库 | `material-components/material-web` |
| Star / Fork | 11,496 / 1,174 |
| 最近 push | 2026-12-01（仍有机器人/维护提交） |
| 许可证 | Apache-2.0 |
| npm | `@material/web@2.5.0`（2026-07-15 发布），nightly 通道 `2.5.1-nightly.*` |
| 技术栈 | Lit + TypeScript + SCSS，Shadow DOM，ESM-only |

**关键状态（原文引用 README）**：

> **Note: MWC is in maintenance mode pending new maintainers** (discussion #5642)

也就是说：能装能用、无破坏性变更风险，但**不会再有新组件、不会修非关键 bug**。这对"要长期演进的 agent 工作台"是一个明确的减分项。

**组件清单（来自 `docs/size.md`，全部 21 组）**：

```
Button(elevated/filled/filled-tonal/outlined/text) · Checkbox · Chips(assist/filter/input/suggestion/chip-set)
Dialog · Divider · Elevation · Fab · Field(filled/outlined) · Focus ring · Icon · Icon button(4 variant)
List / List item · Menu / Menu item / Sub menu · Progress(linear/circular) · Radio · Ripple
Select(filled/outlined) + Select option · Slider · Switch · Tabs(primary/secondary) · Text field(filled/outlined)
```

**它没有的东西（对工作台是致命的）**：

- 没有 data table / 虚拟滚动
- 没有 tree view（文件树、任务树）
- 没有 split pane / 可拖拽分栏
- 没有 command palette
- 没有 navigation rail / drawer 的成品（M3 规范里有，这套实现里没有）
- 没有 date picker、没有 autocomplete/combobox（M3 有，Web 实现没跟上）
- 没有 tooltip、snackbar、badge、card
- 没有代码高亮、没有 diff 视图

**体积（官方追踪数据，2025-08-20）**：

| Bundle | gzip | minified | CSS 占比 |
|---|---|---|---|
| `@material/web/all.js` | **72.1 KB** | 455.5 KB | 64% |
| `common.js` | 53.7 KB | 287.6 KB | 52% |
| `filled-button.js` | 7.0 KB | 28.9 KB | 47% |
| `outlined-text-field.js` | 11.7 KB | 64.6 KB | 61% |
| `outlined-select.js` | 19.0 KB | 94.1 KB | 47% |
| `dialog.js` | 5.0 KB | 17.1 KB | 27% |

> Select 一个组件就 19 KB gzip（因为内建了浮层定位 + 键盘导航）。全量 72 KB gzip 换来 21 组组件 + 一套 token 系统，性价比其实不差——问题在覆盖面，不在体积。

**用法（buildless，可直接验证）**：

```html
<link href="https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;700&display=swap" rel="stylesheet">
<script type="importmap">
{ "imports": { "@material/web/": "https://esm.run/@material/web/" } }
</script>
<script type="module">
  import '@material/web/all.js';
  import {styles as typescaleStyles} from '@material/web/typography/md-typescale-styles.js';
  document.adoptedStyleSheets.push(typescaleStyles.styleSheet);
</script>

<h1 class="md-typescale-display-medium">Hello Material!</h1>
<md-outlined-text-field label="Favorite color" value="Purple"></md-outlined-text-field>
<md-filled-button>Next</md-filled-button>
```

生产构建：`npm i @material/web` + Rollup `@rollup/plugin-node-resolve`（bare specifier 必须打包，或上 import map）。

**主题注入机制（这是它最值钱的部分）**：`tokens/_md-sys-color.scss` 里每个 token 都被包成
`var(--md-sys-color-<name>, <fallback>)`，所以只要在 `:root` 覆盖 CSS 变量就能整套换肤：

```css
:root {
  --md-sys-color-primary: #0b57d0;
  --md-sys-color-on-primary: #ffffff;
  --md-sys-color-surface: #fef7ff;
  --md-sys-shape-corner-large: 16px;
}
```

注意一个坑：**shape 有 CSS var，state layer 的 4 个透明度没有**（`_md-sys-state.scss` 直接返回数字，不包 `var()`），所以 hover/press 的 8%/12% 是写死的。

### 1.2 `material-components-web`（MDC-Web，M2 时代）

| 项 | 值 |
|---|---|
| Star / Fork | 17,022 / 2,119 |
| 状态 | **archived**（2025-01 起冻结） |
| 许可证 | MIT |
| npm | `material-components-web@14.0.0`（**2022-04-28** 之后无新版） |
| 同系列 | `@material/theme@14.0.0`、`@material/tokens@14.0.0`、`@material/circular-progress@14.0.0` — 全部停在 14.0.0 |

README 原文：

> This project is no longer actively maintained. […] For Angular users, our friends at Angular Material moved away from this library…

**结论**：只用它当"M2 参考实现"读源码（它的 `mdc-typography`、`mdc-ripple`、`mdc-elevation` 仍是教科书级），不要引入依赖。

### 1.3 `mdui` —— 事实上的"M3 全家桶"（中国人维护，MIT）

| 项 | 值 |
|---|---|
| 仓库 | `zdhxiong/mdui`（文档 `mdui.org`） |
| Star | 4,547 |
| 最近 push | 2026-07-21 |
| npm | `mdui@2.1.5`（2026-07-14） |
| 许可证 | MIT |
| 技术栈 | Web Components（框架无关）+ 全套 CSS 变量 token |
| 体积 | `mdui.css` **22.2 KB**，`mdui.esm.js` 350.2 KB（未压缩 ESM） |

README 原文：`A Material Design 3 (Material You) library of Web Components.`，并且作者正在按 **M3 Expressive** 规范做 v3。

**组件清单（34 组，比 `@material/web` 更偏"应用外壳"）**：

```
avatar · badge · bottom-app-bar · button · button-icon · card · checkbox · chip
circular-progress · collapse(+item) · dialog · divider · dropdown · fab · icon
layout(+item/main) · linear-progress · list(+item/subheader) · menu(+item)
navigation-bar(+item) · navigation-drawer · navigation-rail(+item) · radio(+group)
range-slider · ripple · segmented-button(+group) · select · slider · snackbar
switch · tabs(+tab/tab-panel) · text-field · tooltip · top-app-bar(+title)
```

> 注意上面出现了 `layout`、`navigation-rail`、`navigation-drawer`、`top-app-bar`、`snackbar`、`tooltip`、`card`、`badge`、`segmented-button`、`collapse` —— **这些正是 `@material/web` 缺的、而 agent 工作台必须用的**。

**token 变量全家桶（实测从 `mdui.css` 提取，全部可覆盖）**：

```
--mdui-color-<role>-light / -dark      primary, on-primary, primary-container, on-primary-container,
                                       secondary…, tertiary…, surface, surface-dim, surface-bright,
                                       surface-container-lowest/low/(base)/high/highest,
                                       surface-variant, on-surface, on-surface-variant,
                                       inverse-surface, inverse-on-surface, inverse-primary,
                                       background, on-background, error…, outline, outline-variant,
                                       shadow, scrim, surface-tint-color
--mdui-shape-corner-{none,extra-small,small,medium,large,extra-large,full}
--mdui-motion-easing-{linear,standard,standard-accelerate,standard-decelerate,
                      emphasized,emphasized-accelerate,emphasized-decelerate}
--mdui-motion-duration-{short1..4,medium1..4,long1..4,extra-long1..4}
--mdui-state-layer-{hover,focus,pressed,dragged}
--mdui-elevation-level0..5
--mdui-typescale-<style>-{size,line-height,tracking,weight}   （15 档全覆盖）
--mdui-breakpoint-{xs,sm,md,lg,xl,xxl}
```

**动态色（Material You）是内建的**，`mdui` 的 `functions/` 里有：

```
setColorScheme.js / removeColorScheme.js / getColorFromImage.js / getTheme.js / setTheme.js
alert · confirm · prompt · snackbar · dialog · breakpoint · observeResize · throttle · locale
```

即：**从一张图抽 seed 色 → 生成整套明暗方案**这件事，mdui 已经写好了，不用自己接 `material-color-utilities`。

**在 Vue 3 里怎么用**：custom elements 直接写标签即可，Vue 3 编译器对含 `-` 的标签默认按原生元素处理（无需额外配置）；需要 v-model 时用 `:value` + `@change` 手工绑。

### 1.4 其他 M3 实现（了解即可）

| 项目 | Star | 说明 |
|---|---|---|
| `matraic/m3e` | 352 | Material 3 **Expressive** 规范的单仓 Web Components，自带 CEM(custom-elements-manifest)、Trusted Types / 强 CSP 支持；非 Google 官方，README 有免责声明 |
| `vollowx/seele` | 25 | "Standard Extensible Elements"，严格按 APG pattern 做可访问性，同时提供 **Material You Expressive** 和 Windows 98 两套皮肤；用了很新的 Web 特性，兼容性一般 |
| `grayhatdevelopers/material-web-components-react` | 48 | `@material/web` 的 React 包装，2024-12 后没动 |
| `miralm-ltd/sober` | 244 | "Material You Design Web Component UI Library"，社区项目 |

### 1.5 `material-color-utilities`（动态色的算法核心，必装）

| 项 | 值 |
|---|---|
| 仓库 | `material-foundation/material-color-utilities` |
| npm | `@material/material-color-utilities@0.4.0`（2026-01-21） |
| 许可证 | Apache-2.0 |
| 语言 | TypeScript / Dart / Java / Swift / C++ / Kotlin 多语言同源 |

**导出模块（实测 `typescript/index.ts` 全量导出）**：

```
blend · contrast · dislike · dynamiccolor(dynamic_color, dynamic_scheme, material_dynamic_colors, variant)
hct(cam16, hct, viewing_conditions) · palettes(core_palette, tonal_palette)
quantize(celebi, map, wsmeans, wu) · score · temperature
scheme(scheme, scheme_android, scheme_cmf, scheme_content, scheme_expressive, scheme_fidelity,
        scheme_fruit_salad, scheme_monochrome, scheme_neutral, scheme_rainbow,
        scheme_tonal_spot, scheme_vibrant)
utils(color_utils, math_utils, string_utils, image_utils, theme_utils)
```

**这就是"13 种动态配色变体"的官方来源**。用 TS 生成一套方案：

```ts
import {
  Hct, argbFromHex, hexFromArgb,
  SchemeTonalSpot, SchemeExpressive, SchemeVibrant,
  MaterialDynamicColors, DynamicScheme,
} from '@material/material-color-utilities';

const seed = Hct.fromInt(argbFromHex('#0B57D0'));
const scheme: DynamicScheme = new SchemeTonalSpot(seed, /* isDark */ false, /* contrastLevel */ 0);

const primary    = hexFromArgb(MaterialDynamicColors.primary.getArgb(scheme));
const onPrimary  = hexFromArgb(MaterialDynamicColors.onPrimary.getArgb(scheme));
const surface    = hexFromArgb(MaterialDynamicColors.surface.getArgb(scheme));
const container  = hexFromArgb(MaterialDynamicColors.surfaceContainerHigh.getArgb(scheme));
// …共 40+ 角色，全部是 DynamicColor，支持 .getArgb/.getHct
```

要点：
- **HCT = hue + chroma + tone**（CAM16 × L\*），tone 是感知亮度，所以"同 tone 互换"天然保证对比度。
- `contrastLevel` 参数（-1 … 1）是官方的"高对比 / 无障碍"旋钮，可以直接接系统的 `prefers-contrast`。
- 变体选择：`SchemeTonalSpot`(默认/M3 baseline) · `SchemeExpressive`(M3 Expressive) · `SchemeVibrant` · `SchemeFidelity`(保留 seed 原色) · `SchemeContent`(从壁纸内容取色) · `SchemeMonochrome`(纯灰，**最适合开发者工具**) · `SchemeNeutral` · `SchemeRainbow` · `SchemeFruitSalad` · `SchemeCMF` · `SchemeAndroid`。

### 1.6 `material-theme-builder`（设计侧工具，已停更）

| 项 | 值 |
|---|---|
| 仓库 | `material-foundation/material-theme-builder` |
| Star | 594 |
| 状态 | **archived**（最后 push 2025-05-21） |

网页版仍可访问（`material-foundation.github.io/material-theme-builder`），Figma 插件仍在维护。它的作用就是上一节那段代码的可视化：丢一个 seed 色 → 导出 JSON/CSS token。已于 2025 年归档，说明 Google 官方在收缩这块的投入。

---

## 2. Google 自家产品的 UI 实况（这部分最能回答"谷歌那种"）

### 2.1 `google/ax`：Agent Executor **没有 Web UI**

实抓 `google/ax@main/README.md`（10,761 B）：AX 是一个 **声明式、kubectl 形状的 CLI + CRD**（`Task` / `Workspace` / `Model` / `Gateway`，`apiVersion: ax.io/v1alpha1`），跑在 Kubernetes + Agent Substrate 上。

```bash
ax apply -f task.yaml
ax resume task test
ax describe task test
ax ssh test -- ls -al /workspace
```

README 自己说：

> Prefer a UI? See **AX Studio** … to set up AX on your computer and start tasks from a local app instead of using the CLI.

**所以：要找 Google 的 agent 工作台 UI，答案不是 `google/ax`，而是 `agentexecutor/studio`。**

### 2.2 AX Studio —— Google 风格 agent 工作台的真身（★ 最高价值参考）

| 项 | 值 |
|---|---|
| 仓库 | `agentexecutor/studio` |
| 形态 | 单个 Go 二进制（`ax-studio`），本地起 `127.0.0.1:8080`，浏览器打开 |
| 前端 | `ux/`：**纯手写 HTML + CSS + JS，无构建步骤**（没 React、没 Vue、没 Tailwind、没 MD3） |
| 许可证 | Apache-2.0 |
| 页面 | Home（运行/待处理/挂起计数卡 + 最近任务）· Tasks（可搜索过滤的表格：Suspend/Resume/日志/Shell/Delete + Workspaces/Gateways 分页）· 任务详情（**Activity / Logs / Terminal / YAML 四个 tab** + 右侧 inspector）· New task（4 步表单 + 旁边实时 YAML 预览 + 底部 sticky commit bar）· Settings · 命令面板 · xterm.js 多 tab 终端 |

它的设计系统叫 **"Sanctuary Tokens"**，`ux/styles.css` 里第一段就是完整 token 表。**下面是我实抓的原文值**（这就是 Google 眼里的"agent 工作台配色"）：

**Light（"Morning Spring"）**

| Token | 值 | 用途 |
|---|---|---|
| `--bg` | `#FFFFFF` | 页面底 |
| `--bg-subtle` | `#F6F9FB` | 侧边栏底 |
| `--surface` | `#EDF2F6` | 卡片/输入底 |
| `--surface-2` | `#DFE8F0` | 二级表面 |
| `--line` | `rgba(11,18,25,.085)` | 1px 分隔线 |
| `--line-strong` | `rgba(11,18,25,.155)` | 强分隔/描边 |
| `--ink` | `#0B1219` | 正文 |
| `--muted` | `#3E4F61` | 次要文字 |
| `--faint` | `#526375` | 三级文字 |
| `--primary` | `#223142` → `--primary-2` `#0B1219` | **主按钮是墨黑渐变，白字（对比 13:1+）** |
| `--accent` | `#0369A1` → `#0E7490` | "选中/完成"态用 spring water 蓝 |
| `--key` | `#0284C7` | 焦点环、链接（`--key-ink` `#0369A1`） |
| `--run` | `#0369A1` | 运行中 |
| `--wait` | `#92400E` | 等待人工 |
| `--block` | `#B4340F` | 阻塞 |
| `--done` | `#0F6E4A` | 完成 |
| `--fail` | `#B91C1C` | 失败 |
| `--code-bg` | `#F9FBFD` | 代码块 |
| `--term-bg` | `#090E14` | 终端（**深色底 + `--term-ink` `#E6EEF6`，即使浅色主题下终端也是黑的**） |
| `--ease` | `cubic-bezier(.2,.8,.2,1)` | 通用 |
| `--spring` | `cubic-bezier(.34,1.32,.5,1)` | 回弹（少见） |
| `--dur-1/2/3` | `130ms / 200ms / 320ms` | 三档时长 |
| `--r-xs…xl` | `6 / 8 / 10 / 12 / 16px`，`--r-full: 999px` | 圆角阶 |
| 字体 | `--font-sans: "Google Sans","Geist",-apple-system,…`；`--font-mono: "Geist Mono",ui-monospace,…` | UI 用 Google Sans，代码用 Geist Mono |
| `--sidebar-w` | `248px` | 侧边栏 |

**Dark（"Moonlit Cenote"，注释里明写"strictly zero purple"）**

| Token | 值 |
|---|---|
| `--bg` | `#0A0F15` |
| `--bg-subtle` | `#070B10` |
| `--surface` | `#111923` |
| `--surface-2` | `#192432` |
| `--ink` | `#EEF4F9` |
| `--muted` / `--faint` | `#A1B2C4` / `#879AB0` |
| `--primary` | `#FFFFFF`（**深色下主按钮反转为白底深字，15:1+**） |
| `--accent` | `#38BDF8` → `#22D3EE` |
| `--key` | `#5CCBF9` |
| `--run/wait/block/done/fail` | `#5CCBF9` / `#FBBF24` / `#FB923C` / `#34D399` / `#F87171` |
| `--code-bg` / `--term-bg` | `#080C12` / `#06090E` |
| `--float` | `0 28px 64px -12px rgba(0,0,0,.68), 0 4px 18px -4px rgba(0,0,0,.44)` |

**从这份 CSS 能读出的设计决策（这是"Google 味"的真正配方）**：

1. **主操作 = 墨黑/纯白，不是品牌色**。品牌的蓝只用于"选中态、焦点、链接"。这样界面永远不像企业后台那种"到处是蓝色按钮"。
2. **状态色是语义化的 5 档**（run/wait/block/done/fail），每档配一个 `-soft` 半透明底（10~13% alpha）。这是 agent 工作台的核心信息设计。
3. **半径阶：6/8/10/12/16**，没有 28px；卡片 12px、按钮 10px、输入 8px。**M3 的 XL(28) 完全没被采用**。
4. **时长 130/200/320ms**，比 M3 的 medium(250)/long(450) 都短 —— 和 `32-DESIGN-RULES.md` 的"≤200ms"结论一致。
5. **字体是 Google Sans + Geist Mono**，且注释说明 Geist 是 bundled fallback（说明 Google Sans 不方便分发，他们自己也要兜底）。
6. **阴影只有两档**：`--float`（只给 dialog/palette/popover/toast）和没有阴影（其余靠 1px `--line` 分隔）。**不是 M3 的 6 档 elevation**。
7. **焦点可见性硬规范**：`:focus-visible { box-shadow: 0 0 0 2px var(--bg), 0 0 0 4px var(--key) }` —— 双环，任何背景上都可见。
8. **深色主题的注释直接写 "strictly zero purple"** —— Google 内部做开发者工具时，主动排除了 M3 baseline 的紫。

> 一句话：**Google 的 agent 工作台 = Google 的排版纪律 + 语义 token + 克制色域，但没有一处是 MD3 组件。**

### 2.3 Gemini CLI 的 TUI（终端形态）

`google-gemini/gemini-cli`：109,495★，Apache-2.0，TypeScript，Ink（React for terminal）+ 自研主题系统。

**主题清单（`docs/cli/themes.md` 原文）**：
- Dark：`ANSI` `Atom One` `Ayu` `Default` `Dracula` `GitHub` `Holiday` `Shades Of Purple` `Solarized Dark` `Tokyo Night`
- Light：`ANSI Light` `Ayu Light` `Default Light` `GitHub Light` **`Google Code`** `Solarized Light` `Xcode`

**默认主题的实抓色值（`packages/cli/src/ui/themes/theme.ts`）**：

```ts
export const lightTheme: ColorsTheme = {
  Background: '#FFFFFF', InputBackground: '#E4E4E4', MessageBackground: '#FAFAFA',
  FocusBackground: '#D7FFD7',
  GradientColors: ['#4796E4', '#847ACE', '#C3677F'],   // 蓝→紫→玫瑰，Google 四色的终端版
  // + Foreground / Gray / DarkGray / Accent{Red,Green,Yellow,Blue,Purple,Cyan} / Diff{Added,Removed}
};
export const darkTheme: ColorsTheme = {
  Background: '#000000', InputBackground: '#5F5F5F', MessageBackground: '#5F5F5F',
  FocusBackground: '#005F00',
  GradientColors: ['#4796E4', '#847ACE', '#C3677F'],
};
```

**更值得抄的是它的 token 分层（`semantic-tokens.ts`），这是 Google 的"两段式"做法**：

```ts
interface SemanticColors {
  text:       { primary; secondary; link; accent; response }
  background: { primary; message; input; focus; diff: { added; removed } }
  border:     { default }
  ui:         { comment; symbol; active; dark; focus; gradient? }
  status:     { error; success; warning }
}
```

即：**底层是 20 来个 raw 颜色（Foreground/Gray/AccentXxx/DiffXxx），上层是 5 组语义角色。组件只准用语义角色。** 这正是 §1.1 里 M3 的 `ref palette → sys color → component token` 三段结构在终端里的等价物。**shift 应该直接照这个结构写自己的 token 文件。**

### 2.4 Google AI Studio / NotebookLM：闭源，且没有可信的开源复刻

| 搜索 | 结果 |
|---|---|
| `google ai studio clone` | `Vaishursm/Google-Ai-Studio-Clone`（1★，React+Tailwind，只做外观）、`GourangaDasSamrat/Gemini-Clone`（21★，HTML/CSS/JS 接免费 API key）—— 都是练手项目，**没有可抄的工程价值** |
| `gemini ui clone` | 前几名全是无关项目（MacOS 克隆、Safari 克隆），`melaku2402/Gemini-Clone`（8★，React+Vite+Gemini API）质量一般 |
| `notebooklm clone` | `vinay3254/notebooklm`（8~12★，"Pixel-perfect full-stack clone of Google NotebookLM (**Material Design 3 warm-sage UI**)"）—— **唯一明确声称按 M3 复刻 NotebookLM 的项目**，可看它的配色；`smol-ai/pod`（44★，"make your own NotebookLM clone"）、`ChatGPT3a01/open-notebookllm`（29★，多 provider） |
| `material 3 ai chat` | **搜索结果被刷星仓库污染**（前 5 名 4 个是政治/无关仓库），说明这个关键词下**没有真实存在的"Material 3 AI chat"组件或产品** |

**结论**：Google 三个 AI 产品（AI Studio / Gemini / NotebookLM）的 Web UI 全部闭源，没有可复用的开源实现。想"像 Google 的 AI 产品"，只能靠 §2.2 AX Studio（真·Google 出品）+ §3 的 token 规范自己搭。

---

## 3. Material Design 3 的核心特征（可直接用的 token 值）

以下所有数值均实抓自 `material-components/material-web@main/tokens/` 的生成文件（`Design system version: v0.192`，`Audience: 3P`，`Platform: Web`，`Scheme: Dynamic`）。

### 3.1 颜色系统

**结构（三段式，这是 M3 最核心的工程思想）**：

```
ref palette（原始色阶，13 个 tone × N 个 palette）
   ↓ 语义映射（一次性、由算法完成）
sys color（40+ 个角色：primary / on-primary / surface-container-high / outline-variant …）
   ↓ 组件引用
component token（filled-button.container.color → var(--md-sys-color-primary)）
```

**5 组 palette + error**：`primary`（品牌）、`secondary`（次要，低 chroma）、`tertiary`（强调对比）、`neutral`（表面）、`neutral-variant`（表面变体/描边）、`error`。
**tone = 感知亮度 0(黑)→100(白)**，light 主题用 tone 40 做主色、dark 用 tone 80，**这是"M3 为什么天生对比度合格"的原因**。

**baseline 参考色阶（实抓 hex）**：

| tone | primary | secondary | tertiary | neutral | neutral-variant | error |
|---|---|---|---|---|---|---|
| 0 | `#000000` | `#000000` | `#000000` | `#000000` | `#000000` | `#000000` |
| 4 | — | — | — | `#0F0D13` | — | — |
| 6 | — | — | — | `#141218` | — | — |
| 10 | `#21005D` | `#1D192B` | `#31111D` | `#1D1B20` | `#1D1A22` | `#410E0B` |
| 12 | — | — | — | `#211F26` | — | — |
| 17 | — | — | — | `#2B2930` | — | — |
| 20 | `#381E72` | `#332D41` | `#492532` | `#322F35` | `#322F37` | `#601410` |
| 22 | — | — | — | `#36343B` | — | — |
| 24 | — | — | — | `#3B383E` | — | — |
| 30 | `#4F378B` | `#4A4458` | `#633B48` | `#48464C` | `#49454F` | `#8C1D18` |
| 40 | `#6750A4` | `#625B71` | `#7D5260` | `#605D64` | `#605D66` | `#B3261E` |
| 50 | `#7F67BE` | `#7A7289` | `#986977` | `#79767D` | `#79747E` | `#DC362E` |
| 60 | `#9A82DB` | `#958DA5` | `#B58392` | `#938F96` | `#938F99` | `#E46962` |
| 70 | `#B69DF8` | `#B0A7C0` | `#D29DAC` | `#AEA9B1` | `#AEA9B4` | `#EC928E` |
| 80 | `#D0BCFF` | `#CCC2DC` | `#EFB8C8` | `#CAC5CD` | `#CAC4D0` | `#F2B8B5` |
| 87 | — | — | — | `#DED8E1` | — | — |
| 90 | `#EADDFF` | `#E8DEF8` | `#FFD8E4` | `#E6E0E9` | `#E7E0EC` | `#F9DEDC` |
| 92 | — | — | — | `#ECE6F0` | — | — |
| 94 | — | — | — | `#F3EDF7` | — | — |
| 95 | `#F6EDFF` | `#F6EDFF` | `#FFECF1` | `#F5EFF7` | `#F5EEFA` | `#FCEEEE` |
| 96 | — | — | — | `#F7F2FA` | — | — |
| 98 | — | — | — | `#FEF7FF` | — | — |
| 99 | `#FFFBFE` | `#FFFBFE` | `#FFFBFA` | `#FFFBFF` | `#FFFBFE` | `#FFFBF9` |
| 100 | `#FFFFFF` | `#FFFFFF` | `#FFFFFF` | `#FFFFFF` | `#FFFFFF` | `#FFFFFF` |

> 上表 99 档的细微差异（`#FFFBFE` / `#FFFBFA` / `#FFFBFF` / `#FFFBF9`）是 Google 生成器按色相微调的结果，肉眼不可辨；工程上可以统一成 `#FFFBFE`。

**sys color 完整映射（light / dark 两列，可直接抄成 CSS）**：

| sys token | light | dark |
|---|---|---|
| `primary` | `#6750A4` (P40) | `#D0BCFF` (P80) |
| `on-primary` | `#FFFFFF` (P100) | `#381E72` (P20) |
| `primary-container` | `#EADDFF` (P90) | `#4F378B` (P30) |
| `on-primary-container` | `#21005D` (P10) | `#EADDFF` (P90) |
| `primary-fixed` | `#EADDFF` (P90) | `#EADDFF` (P90) |
| `primary-fixed-dim` | `#D0BCFF` (P80) | `#D0BCFF` (P80) |
| `on-primary-fixed` | `#21005D` (P10) | `#21005D` (P10) |
| `on-primary-fixed-variant` | `#4F378B` (P30) | `#4F378B` (P30) |
| `secondary` | `#625B71` (S40) | `#CCC2DC` (S80) |
| `on-secondary` | `#FFFFFF` | `#332D41` (S20) |
| `secondary-container` | `#E8DEF8` (S90) | `#4A4458` (S30) |
| `on-secondary-container` | `#1D192B` (S10) | `#E8DEF8` (S90) |
| `tertiary` | `#7D5260` (T40) | `#EFB8C8` (T80) |
| `on-tertiary` | `#FFFFFF` | `#492532` (T20) |
| `tertiary-container` | `#FFD8E4` (T90) | `#633B48` (T30) |
| `on-tertiary-container` | `#31111D` (T10) | `#FFD8E4` (T90) |
| `error` | `#B3261E` (E40) | `#F2B8B5` (E80) |
| `on-error` | `#FFFFFF` (E100) | `#601410` (E20) |
| `error-container` | `#F9DEDC` (E90) | `#8C1D18` (E30) |
| `on-error-container` | `#410E0B` (E10) | `#F9DEDC` (E90) |
| `surface` | `#FEF7FF` (N98) | `#141218` (N6) |
| `on-surface` | `#1D1B20` (N10) | `#E6E0E9` (N90) |
| `surface-dim` | `#DED8E1` (N87) | `#141218` (N6) |
| `surface-bright` | `#FEF7FF` (N98) | `#3B383E` (N24) |
| `surface-container-lowest` | `#FFFFFF` (N100) | `#0F0D13` (N4) |
| `surface-container-low` | `#F7F2FA` (N96) | `#1D1B20` (N10) |
| `surface-container` | `#F3EDF7` (N94) | `#211F26` (N12) |
| `surface-container-high` | `#ECE6F0` (N92) | `#2B2930` (N17) |
| `surface-container-highest` | `#E6E0E9` (N90) | `#36343B` (N22) |
| `surface-variant` | `#E7E0EC` (NV90) | `#49454F` (NV30) |
| `on-surface-variant` | `#49454F` (NV30) | `#CAC4D0` (NV80) |
| `surface-tint` | `#6750A4` (P40) | `#D0BCFF` (P80) |
| `outline` | `#79747E` (NV50) | `#938F99` (NV60) |
| `outline-variant` | `#CAC4D0` (NV80) | `#49454F` (NV30) |
| `inverse-surface` | `#322F35` (N20) | `#E6E0E9` (N90) |
| `inverse-on-surface` | `#F5EFF7` (N95) | `#322F35` (N20) |
| `inverse-primary` | `#D0BCFF` (P80) | `#6750A4` (P40) |
| `scrim` / `shadow` | `#000000` | `#000000` |
| `background` / `on-background` | `#FEF7FF` / `#1D1B20` | `#141218` / `#E6E0E9` |

**动态色（dynamic color）机制**：seed 色 → `CorePalette`（5 组 tonal palette）→ `DynamicScheme`（按变体 + 明暗 + 对比度生成 40+ 角色）→ `MaterialDynamicColors`（取 ARGB）。Wallpaper-based 动态取色（Android 13+）就是"从壁纸图 quantize 出 seed，再走同一条链"。

### 3.2 形状系统（shape scale）

| token | 值 | 典型用途 |
|---|---|---|
| `corner-none` | `0` | 全宽分割线、沉浸区 |
| `corner-extra-small` | **`4px`** | 菜单项、chip 内嵌、小标签 |
| `corner-small` | **`8px`** | 输入框、列表项、卡片内小容器 |
| `corner-medium` | **`12px`** | 卡片、dialog 内区块 |
| `corner-large` | **`16px`** | FAB、主卡片、sheet |
| `corner-extra-large` | **`28px`** | **大容器/dialog/bottom sheet —— 这是 M3 最"安卓"的一档** |
| `corner-full` | **`9999px`** | 全圆 pill、头像、开关 |

另有单向变体（实抓值）：`corner-extra-small-top 4px 4px 0 0`、`corner-large-top 16px 16px 0 0`、`corner-extra-large-top 28px 28px 0 0`、`corner-large-start 16px 0 0 16px`、`corner-large-end 0 16px 16px 0`。
> 注意：这些多角 token **不是真 CSS 变量**（源码注释明确说没有 `--md-sys-shape-corner-extra-large-top` 这个自定义属性），只是 SCSS 层的简写。

### 3.3 动效规范（easing + duration tokens）

**16 档 duration（实抓）**：

| token | 值 | token | 值 |
|---|---|---|---|
| `short1` | **50ms** | `long1` | **450ms** |
| `short2` | **100ms** | `long2` | **500ms** |
| `short3` | **150ms** | `long3` | **550ms** |
| `short4` | **200ms** | `long4` | **600ms** |
| `medium1` | **250ms** | `extra-long1` | **700ms** |
| `medium2` | **300ms** | `extra-long2` | **800ms** |
| `medium3` | **350ms** | `extra-long3` | **900ms** |
| `medium4` | **400ms** | `extra-long4` | **1000ms** |

**11 条 easing（实抓，注意与官方文档的差异）**：

| token | cubic-bezier |
|---|---|
| `easing-linear` | `(0, 0, 1, 1)` |
| `easing-standard` | `(0.2, 0, 0, 1)` |
| `easing-standard-accelerate` | `(0.3, 0, 1, 1)` |
| `easing-standard-decelerate` | `(0, 0, 0, 1)` |
| `easing-emphasized` | `(0.2, 0, 0, 1)` ← **与 standard 相同** |
| `easing-emphasized-accelerate` | `(0.3, 0, 0.8, 0.15)` |
| `easing-emphasized-decelerate` | `(0.05, 0.7, 0.1, 1)` |
| `easing-legacy` | `(0.4, 0, 0.2, 1)`（= M2 的 standard） |
| `easing-legacy-accelerate` | `(0.4, 0, 1, 1)` |
| `easing-legacy-decelerate` | `(0, 0, 0.2, 1)` |
| `easing-linear` | `(0, 0, 1, 1)` |

> ⚠️ **重要发现**：Web token 文件里 `easing-emphasized` 与 `easing-standard` 是同一个曲线 `(0.2,0,0,1)`。M3 设计文档里那个"两段式 emphasized"（加速段 + 减速段）没有落到 Web token 上。m3.material.io 讲的 emphasized 是 `cubic-bezier(0.05, 0.7, 0.1, 1)` 类的长尾曲线 —— **这就是 `emphasized-decelerate`**。
> 实用结论：**要 M3 的"优雅感"就用 `emphasized-decelerate (0.05,0.7,0.1,1)` 进入 + `emphasized-accelerate (0.3,0,0.8,0.15)` 退出**，别用 `easing-emphasized`（它等于标准曲线，没有 emphasized 味）。
> 参考：`motion_path` 类型在 Web token 里**不支持**（生成文件写 `null`），路径动画得自己写。

### 3.4 排版（type scale，15 档）

`font: brand/plain = Roboto`；`weight: regular 400 / medium 500 / bold 700`。Web 里 `1rem = 16px`。

| style | size (rem/px) | line-height (rem/px) | tracking (rem/px) | weight | 字体 |
|---|---|---|---|---|---|
| `display-large` | 3.5625 / **57** | 4 / **64** | -0.015625 / **-0.25** | 400 | brand |
| `display-medium` | 2.8125 / **45** | 3.25 / **52** | 0 / 0 | 400 | brand |
| `display-small` | 2.25 / **36** | 2.75 / **44** | 0 / 0 | 400 | brand |
| `headline-large` | 2 / **32** | 2.5 / **40** | 0 / 0 | 400 | brand |
| `headline-medium` | 1.75 / **28** | 2.25 / **36** | 0 / 0 | 400 | brand |
| `headline-small` | 1.5 / **24** | 2 / **32** | 0 / 0 | 400 | brand |
| `title-large` | 1.375 / **22** | 1.75 / **28** | 0 / 0 | 400 | brand |
| `title-medium` | 1 / **16** | 1.5 / **24** | 0.009375 / **0.15** | 500 | plain |
| `title-small` | 0.875 / **14** | 1.25 / **20** | 0.00625 / **0.1** | 500 | plain |
| `body-large` | 1 / **16** | 1.5 / **24** | 0.03125 / **0.5** | 400 | plain |
| `body-medium` | 0.875 / **14** | 1.25 / **20** | 0.015625 / **0.25** | 400 | plain |
| `body-small` | 0.75 / **12** | 1 / **16** | 0.025 / **0.4** | 400 | plain |
| `label-large` | 0.875 / **14** | 1.25 / **20** | 0.00625 / **0.1** | 500（prominent 700） | plain |
| `label-medium` | 0.75 / **12** | 1 / **16** | 0.03125 / **0.5** | 500 | plain |
| `label-small` | 0.6875 / **11** | 1 / **16** | 0.03125 / **0.5** | 500 | plain |

配套 CSS class（`@material/web` 自带）：`md-typescale-display-medium`、`md-typescale-body-medium`…通过 `adoptedStyleSheets.push(typescaleStyles.styleSheet)` 注入。

> 对 shift 的启示：**M3 的 label 档只有 11/12/14px 三档，且大量用 500 权重 + 正 tracking**。这正是 Google 界面"小而清晰"的来源；正文 14px/20 行高、表格用 `body-medium`，是开发者工具的安全起点。

### 3.5 状态层（state layer）与高度

**state layer 是 M3 交互反馈的唯一手法**（不是改背景色、不是改透明度）。实抓值：

| 状态 | 覆盖层不透明度 |
|---|---|
| hover | **0.08** |
| focus | **0.12** |
| pressed | **0.12** |
| dragged | **0.16** |

实现方式：在组件上叠一个 `background: currentColor; opacity: var(--state)` 的伪元素，**颜色跟随 `on-surface`/`on-primary`**，所以深浅色主题自动正确。这是 M3 最值得直接抄的一条工程规范。

**elevation（6 档，level → dp）**：

| level | 0 | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|
| dp | 0 | 1 | 3 | 6 | 8 | 12 |

> 源码注释原文：`Elevation levels on web should use the level number, not the dp value.` 也就是说 **M3 在 Web 上倾向用 level 编号做语义（再映射成 box-shadow），而不是直接用 dp**。另有 `_md-sys-elevation.scss` 直接把 level0..5 映射成 0/1/2/3/4/5（未完成迁移）。

---

## 4. 用 Material 3 做的开源 AI 工具（现状：几乎没有）

| 候选 | 结果 |
|---|---|
| `material 3 ai chat` | GitHub 搜索结果被刷星仓库污染，**无真实项目** |
| `material design llm interface` | 无高星结果 |
| `material you chat app` | 只有通用 demo，无 AI 场景 |
| `vinay3254/notebooklm` | 8~12★，唯一明确"MD3 warm-sage UI 复刻 NotebookLM"，可看配色，工程价值有限 |
| AX Studio（`agentexecutor/studio`） | **Google 自家 agent UI，但不是 M3**（见 §2.2） |

**判断**：**"Material 3 + AI 聊天/agent"这个组合在开源世界基本是空白**。原因不难理解——M3 的组件清单里连"表格/树/分栏"都没有，做不出工作台；做纯聊天又会被 ChatGPT 范式碾压。**这既是风险（没有可抄的成品），也是机会（做出来就是唯一）。**

---

## 5. Vue 3 的 Material 3 实现

### 5.1 Vuetify 4 —— 有官方 md3 blueprint（源码级验证）

| 项 | 值 |
|---|---|
| 仓库 | `vuetifyjs/vuetify` |
| Star / Fork | **41,045** / 7,105（open issues 320） |
| 最近 push | 2026-12-01 |
| 许可证 | MIT |
| npm | `vuetify@4.3.5`（2026-11-26） |

**M3 支持方式：`blueprint` 机制**（`packages/docs/src/pages/en/features/blueprints.md`）：

```js
import { createVuetify } from 'vuetify'
import { md1 } from 'vuetify/blueprints'   // 或 md2 / md3
export default createVuetify({ blueprint: md3 })
```

文档里的可用列表明确写着三档全部 ✅ Available：`Material Design 1 (2014)`、`Material Design 2 (2017)`、**`Material Design 3 (2022)` ✅**。文档同时警告：

> Blueprints require the use of utility classes to properly function.（blueprint 依赖 utility class 才完整生效）

**`packages/vuetify/src/blueprints/md3.ts` 实抓内容（关键 defaults）**：

```ts
export const md3: Blueprint = {
  defaults: {
    VAppBar:            { flat: true },
    VBtn:               { color: 'primary', rounded: 'xl' },     // 按钮走 xl 圆角
    VBtnGroup:          { rounded: 'xl', VBtn: { rounded: null } },
    VCard:              { rounded: 'lg' },
    VCheckbox:          { color: 'secondary', inset: true, indentDetails: true },
    VChip:              { rounded: 'sm' },
    VBottomSheet:       { contentClass: 'rounded-t-xl overflow-hidden' },
    VTextField:         { variant: 'outlined' },                 // 输入类默认 outlined
    VSelect/VAutocomplete/VCombobox/VTextarea/VFileInput/VNumberInput/VDateInput: { variant: 'outlined' },
    VProgressLinear:    { rounded: true, roundedBar: true, stopIndicator: true, variant: 'split' },
    VProgressCircular:  { rounded: true, variant: 'split' },
    VSlider:            { color: 'primary', indentDetails: true },
    VTabs:              { color: 'primary', sliderVariant: 'primary' },
    VTab:               { rounded: 0 },
    VList:              { prependGap: 16 },
    VDatePicker:        { controlHeight: 48, color: 'primary', divided: true, elevation: 1, rounded: 'xl' },
  },
  icons: { defaultSet: 'mdi', sets: { mdi } },
  theme: {
    themes: { light: { colors: {
      primary: '#6750a4', secondary: '#b4b0bb', tertiary: '#7d5260',
      error: '#b3261e', surface: '#fffbfe',
    }}},
  },
}
```

> 注意它给的 `secondary: '#b4b0bb'` 不是 M3 baseline 的 `#625b71`，是作者手调的灰紫。也就是说 **Vuertify 的 md3 blueprint 是"形状/变体对齐 M3"，颜色只放了 5 个 baseline 近似值**，没有 surface-container 五档、没有 state layer、没有 fixed 角色。

**评价**：如果你**从零开始**做 Vue + Google 味，Vuetify 4 + `md3` 是最省事的一条路（41k★、组件全、grid 全、a11y 基本到位）。
但对 shift：**Vuetify 是全量组件框架（自带 12 栅格 + Sass 变量系统 + 自己的 theme 引擎）**，和 `31-UI-REFERENCES.md` 定的 `shadcn-vue + Tailwind` 是两套世界观，混用等于两个设计系统打架。**不建议换。**

### 5.2 Varlet —— Vue3 + MD2/MD3 双规范（中文生态）

| 项 | 值 |
|---|---|
| 仓库 | `varletjs/varlet` |
| Star | 5,343 |
| 最近 push | 2026-12-01 |
| npm | `@varlet/ui@3.20.12`（2026-11-22） |
| 许可证 | MIT |

README 原文：`A Vue3 component library based on Material Design 2 and 3, supporting mobile and desktop.`
特性：70+ 组件、⚠️ **移动优先**（桌面要加 `@varlet/touch-emulator`）、支持暗色、SSR/Nuxt、单元测试覆盖 >90%、有官方 `varlet-theme-builder`（专门生成 M3 主题变量）、有 UnoCSS/Tailwind preset、有 VSCode 插件。

**评价**：移动端 H5 首选；**桌面工作台不建议**（touch-emulator 那层抽象会跟鼠标/键盘交互打架，命令面板、右键菜单、拖拽分栏这类桌面习惯它不覆盖）。

### 5.3 mdui 在 Vue 3 里用（推荐试的一条）

```bash
npm i mdui
```
```ts
// main.ts
import 'mdui/mdui.css';
import 'mdui';                    // 注册全部 custom elements
// 或按需：import 'mdui/components/button.js';
```
```vue
<template>
  <mdui-top-app-bar>
    <mdui-top-app-bar-title>shift</mdui-top-app-bar-title>
  </mdui-top-app-bar>
  <mdui-layout>
    <mdui-navigation-rail>
      <mdui-navigation-rail-item icon="dashboard">任务</mdui-navigation-rail-item>
    </mdui-navigation-rail>
    <mdui-layout-main>
      <mdui-card variant="filled">…</mdui-card>
      <mdui-button variant="filled">运行</mdui-button>
      <mdui-snackbar>已保存</mdui-snackbar>
    </mdui-layout-main>
  </mdui-layout>
</template>
```
动态色（Material You）：
```ts
import { setColorScheme, getColorFromImage } from 'mdui/functions';
// setColorScheme('#0B57D0');                       // 从 seed 生成整套明暗方案
// const colors = await getColorFromImage(imgEl);   // 从图片取色再 setColorScheme
```

**评价**：**覆盖面最全、token 最完整、最"M3 原生"**。代价是必须接受它的视觉（大圆角 + tonal 表面 + 紫色默认），以及 Web Components 在 Vue 里的 v-model/SSR 摩擦。

---

## 6. 关键判断：Google 风格适合做 agent 工作台吗？

### 6.1 M3 的强项（这些应该直接拿走）

| 强项 | 为什么对 agent 工作台重要 | 怎么拿 |
|---|---|---|
| **三层 token 结构**（ref → sys → comp） | 5 个 agent 状态 × 2 主题 × 3 对比度等级 = 30 套颜色，只有 token 化才管得住 | 照抄结构，公式见 §2.3 Gemini CLI 的 `SemanticColors` |
| **state layer 8/12/12/16%** | hover/press 反馈统一、深浅色自动正确、无障碍不靠"变深一点" | 一行伪元素规则，见 §6.4 |
| **tone 40/80 映射** | 天生满足 WCAG AA（light 主色 tone40 on tone98，dark tone80 on tone6） | 直接用 §3.1 的表 |
| **15 档 type scale + 500 权重 + 正 tracking** | 小字号清晰，是"Google 感"最大来源 | 直接用 §3.4 的表 |
| **focus-visible 双环** | 键盘用户的命门（命令面板、快捷键驱动的工作台必须） | AX Studio 的 `--ring` 写法 |
| **`prefers-contrast` 的 `contrastLevel` 开关** | 企业客户合规要求 | `material-color-utilities` 的 `DynamicScheme(seed, dark, contrastLevel)` |
| **dynamic color 一条链**（图 → seed → 整套方案） | "跟着用户的壁纸变"是 Google 的签名能力，做 demo 极有效 | mdui `getColorFromImage` 或 `@material/color-utilities` |

### 6.2 M3 的弱项（这些必须改）

| 弱项 | 具体证据 | 对 agent 工作台的后果 |
|---|---|---|
| **视觉身份 = Android App** | baseline `primary #6750A4` + `corner-extra-large 28px` + 5 档 tonal 表面 | 用户说"谷歌那种"很可能想要"Google 的克制"，结果交付一个"安卓 App"，一眼不是开发者工具 |
| **缺密集信息原语** | §1.1 的组件清单里没有 table / tree / split pane / command palette / 虚拟列表 / 代码块 | 工作台 70% 的界面是这些，M3 一个都没给，最后还是自己写，那引入 M3 只剩壳子 |
| **tonal 表面层次太弱** | light: `#FEF7FF → #F7F2FA → #F3EDF7 → #ECE6F0 → #E6E0E9`，最亮到最暗只差 **24 级明度**；dark: `#141218 → #211F26 → #2B2930 → #36343B` 同样窄 | 三栏工作台需要"侧栏 / 主区 / 面板"明显分层，M3 的 surface-container 五档撑不起来（AX Studio 用的是 `#FFFFFF / #F6F9FB / #EDF2F6 / #DFE8F0`，跨度是 M3 的两倍多） |
| **动效时长偏慢** | `medium1 250 / long1 450 / extra-long1 700~1000ms` | 直接违反 `32-DESIGN-RULES.md`「UI 动画 ≤300ms、高频交互不动画」 |
| **生态风险** | `@material/web` = maintenance mode；`material-components-web` = archived；`material-theme-builder` = archived | 押注这套 = 押注一个 Google 已经收缩投入的栈 |
| **紫色起手** | `primary #6750A4` | 撞 `32-DESIGN-RULES.md` 反 AI 味第 1 条（紫/靛/蓝紫渐变起手） |

### 6.3 有人用 M3 做开发者工具吗？——**Google 自己都没用**

这是本文最硬的证据链：

1. **AX Studio**（Google 官方的 agent 工作台，`agentexecutor/studio`）：自研 "Sanctuary Tokens"，**CSS 里一次都没出现 `--md-sys-*`**，主色是墨黑 `#223142`，强调色是 sky `#0369A1`，圆角最大 16px，深色主题注释写 **"strictly zero purple"**。
2. **Gemini CLI**：终端 UI，用一套 `Foreground/Gray/Accent*/Diff*` + 5 组语义角色，也不是 M3（终端也用不了 tonal 表面）。
3. **Material Web 自己的首页示例**：`<md-filled-button>` + Roboto + `md-typescale-*` —— 这是"组件演示页"，不是任何真实产品。
4. **GitHub 上找不到任何 M3 的开发者工具/AI 工作台**（§4）。

**结论**：
> **Google 的 agent 产品用的是"Google 的设计纪律"，不是"Material Design 3 的皮肤"。**
> "谷歌那种 UI 方式" = 语义 token 分层 + state layer + 强 a11y + Google Sans/克制的字号字重 + 极窄色域 + 快动效。
> 把 M3 皮肤整套贴上，得到的恰恰是 Google 自己都不在开发者工具里用的东西。

### 6.4 给 shift 的落地方案：**移植 token，不移植组件**

目标：在现有 `Vue 3 + Tailwind + shadcn-vue` 上，拿到"Google 味"，且不和 `32-DESIGN-RULES.md` 冲突。

**决策表**：

| M3 的东西 | 用不用 | shift 里的做法 |
|---|---|---|
| 三层 token 结构 | ✅ **用** | `--color-ref-*` → `--color-*`（语义）→ 组件 class |
| tone 40/80 映射规律 | ✅ **用** | 主色取 tone 40（浅）/ 80（深），表面取 tone 96~100 |
| state layer 8/12/12/16% | ✅ **用** | §6.5 的伪元素规则 |
| 15 档 type scale | ✅ **改一半** | 只保留 `title-medium(16/24/500)` `body-large(16/24)` `body-medium(14/20)` `label-large(14/20/500)` `label-small(11/16/500)` + `headline-small(24/32)`；**一页 ≤5 档**（32 号规则） |
| `emphasized-decelerate/accelerate` 曲线 | ✅ **用** | 但时长换成 120/180/240ms，不用 M3 的 250~1000 |
| `corner-extra-large 28px` | ❌ **不用** | 最大 16px（同 AX Studio）；主容器 12px |
| baseline 紫 `#6750A4` | ❌ **换 seed** | 用 Google Blue `#0B57D0`（AI Studio 系）或 sky `#0369A1`（AX Studio 系） |
| 5 档 `surface-container` | ⚠️ **加宽** | 浅色：`#FFFFFF / #F8FAFD / #EFF3F8 / #E4EAF2`；深色：`#0B1017 / #121A24 / #1A2430 / #222E3B` |
| elevation 6 档 | ❌ **砍到 2 档** | `--shadow-float`（只给 dialog/popover/toast）+ 其余用 1px 描边 |
| M3 组件库（@material/web / mdui / Vuetify） | ❌ **不引入** | 继续 shadcn-vue；只把 token 与状态层规范搬过来 |

**可直接粘的 token 文件（`src/styles/google.css`）**：

```css
/* shift · Google-flavored tokens
   ref palette 用 tone 命名，sys 层只用语义名；组件只准用语义名。 */
:root {
  color-scheme: light;

  /* ── ref: primary（seed #0B57D0，tone 阶梯） ── */
  --ref-p10: #001945; --ref-p20: #002e6b; --ref-p30: #004494;
  --ref-p40: #0b57d0; --ref-p80: #b1c5ff; --ref-p90: #dae2ff;
  --ref-p95: #eef0ff; --ref-p99: #fdfbff; --ref-p100: #ffffff;

  /* ── ref: neutral（表面阶梯，比 M3 更宽，供三栏工作台分层） ── */
  --ref-n0: #000000;  --ref-n6: #0e1116;  --ref-n10: #191c20;
  --ref-n20: #2e3135; --ref-n30: #44474e; --ref-n40: #5e6168;
  --ref-n50: #787b82; --ref-n60: #92959c; --ref-n70: #adb0b7;
  --ref-n80: #c9ccd3; --ref-n90: #e2e3e8; --ref-n94: #eff3f8;
  --ref-n96: #f8fafd; --ref-n98: #fdfbff; --ref-n100: #ffffff;

  /* ── ref: 状态（语义化 5 档 + soft 底，抄 AX Studio 的做法） ── */
  --ref-run: #0369a1;  --ref-run-soft: rgba(2,132,199,.10);
  --ref-wait: #92400e; --ref-wait-soft: rgba(217,119,6,.11);
  --ref-block: #b4340f;--ref-block-soft: rgba(234,88,12,.10);
  --ref-done: #0f6e4a; --ref-done-soft: rgba(16,158,102,.10);
  --ref-fail: #b91c1c; --ref-fail-soft: rgba(220,38,38,.09);
}

/* ── sys: 浅色 ── */
:root {
  --color-primary:            var(--ref-p40);
  --color-on-primary:         #ffffff;
  --color-primary-container:  var(--ref-p90);
  --color-on-primary-container: var(--ref-p10);

  --color-surface:            #ffffff;      /* 主区底（最亮） */
  --color-surface-container-low:  var(--ref-n96);   /* 面板 */
  --color-surface-container:      var(--ref-n94);   /* 侧栏/卡片的凹面 */
  --color-surface-container-high: var(--ref-n90);   /* 悬浮/选中行 */

  --color-on-surface:         var(--ref-n10);
  --color-on-surface-variant: var(--ref-n30);
  --color-outline:            var(--ref-n50);
  --color-outline-variant:    var(--ref-n80);

  --color-run: var(--ref-run);   --color-run-soft: var(--ref-run-soft);
  --color-wait: var(--ref-wait); --color-wait-soft: var(--ref-wait-soft);
  --color-block: var(--ref-block); --color-block-soft: var(--ref-block-soft);
  --color-done: var(--ref-done); --color-done-soft: var(--ref-done-soft);
  --color-fail: var(--ref-fail); --color-fail-soft: var(--ref-fail-soft);

  /* ── shape：最大 16，不用 M3 的 28 ── */
  --radius-xs: 4px; --radius-sm: 8px; --radius-md: 10px;
  --radius-lg: 12px; --radius-xl: 16px; --radius-full: 999px;

  /* ── motion：曲线用 M3，时长用 shift ── */
  --ease-standard:      cubic-bezier(.2, 0, 0, 1);
  --ease-emphasized-in: cubic-bezier(.05, .7, .1, 1);   /* M3 emphasized-decelerate */
  --ease-emphasized-out:cubic-bezier(.3, 0, .8, .15);   /* M3 emphasized-accelerate */
  --dur-1: 120ms;  --dur-2: 180ms;  --dur-3: 240ms;

  /* ── state layer（M3 原值） ── */
  --state-hover: .08; --state-focus: .12; --state-pressed: .12; --state-dragged: .16;

  /* ── 焦点双环（AX Studio 写法） ── */
  --ring: 0 0 0 2px var(--color-surface), 0 0 0 4px var(--color-primary);
  --shadow-float: 0 24px 56px -12px rgba(11,18,25,.20), 0 4px 16px -4px rgba(11,18,25,.08);

  /* ── 字体：Google Sans 不便分发 → 首选 Roboto Flex / Inter，代码 Geist Mono ── */
  --font-sans: "Roboto Flex", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  --font-mono: "Geist Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace;

  /* ── type scale（只留 6 档） ── */
  --ts-headline-sm: 600 24px/32px var(--font-sans);
  --ts-title-md:    500 16px/24px var(--font-sans);
  --ts-body-lg:     400 16px/24px var(--font-sans);
  --ts-body-md:     400 14px/20px var(--font-sans);
  --ts-label-lg:    500 14px/20px var(--font-sans);
  --ts-label-sm:    500 11px/16px var(--font-sans);
}

/* ── sys: 深色 ── */
.dark {
  color-scheme: dark;
  --color-primary: #b1c5ff;               /* tone 80 */
  --color-on-primary: #002e6b;            /* tone 20 */
  --color-primary-container: #004494;     /* tone 30 */
  --color-on-primary-container: #dae2ff;  /* tone 90 */

  --color-surface: #0e1116;               /* n6 */
  --color-surface-container-low: #191c20; /* n10 */
  --color-surface-container: #22262c;
  --color-surface-container-high: #2e3135;/* n20 */

  --color-on-surface: #e2e3e8;            /* n90 */
  --color-on-surface-variant: #c9ccd3;    /* n80 */
  --color-outline: #92959c;               /* n60 */
  --color-outline-variant: #44474e;       /* n30 */

  --color-run: #5ccbf9; --color-run-soft: rgba(56,189,248,.13);
  --color-wait: #fbbf24; --color-wait-soft: rgba(251,191,36,.13);
  --color-block: #fb923c; --color-block-soft: rgba(251,146,60,.13);
  --color-done: #34d399; --color-done-soft: rgba(52,211,153,.12);
  --color-fail: #f87171; --color-fail-soft: rgba(248,113,113,.13);

  --ring: 0 0 0 2px var(--color-surface), 0 0 0 4px var(--color-primary);
  --shadow-float: 0 28px 64px -12px rgba(0,0,0,.68), 0 4px 18px -4px rgba(0,0,0,.44);
}
```

**state layer 的唯一实现（组件层只需要这一条规范）**：

```css
.interactive { position: relative; isolation: isolate; }
.interactive::after {
  content: ""; position: absolute; inset: 0; border-radius: inherit;
  background: currentColor; opacity: 0; pointer-events: none;
  transition: opacity var(--dur-2) var(--ease-standard);
}
@media (hover: hover) { .interactive:hover::after  { opacity: var(--state-hover); } }
.interactive:focus-visible::after                  { opacity: var(--state-focus); }
.interactive:active::after                         { opacity: var(--state-pressed); }
@media (prefers-reduced-motion: reduce) {
  .interactive::after { transition-duration: 1ms; }
}
```

**Tailwind 映射（`tailwind.config.ts` 片段）**：

```ts
theme: {
  extend: {
    colors: {
      primary: 'var(--color-primary)',
      'on-primary': 'var(--color-on-primary)',
      surface: 'var(--color-surface)',
      'surface-low': 'var(--color-surface-container-low)',
      'surface-container': 'var(--color-surface-container)',
      'surface-high': 'var(--color-surface-container-high)',
      'on-surface': 'var(--color-on-surface)',
      'on-surface-variant': 'var(--color-on-surface-variant)',
      outline: 'var(--color-outline)',
      'outline-variant': 'var(--color-outline-variant)',
      run: 'var(--color-run)', wait: 'var(--color-wait)', block: 'var(--color-block)',
      done: 'var(--color-done)', fail: 'var(--color-fail)',
    },
    borderRadius: { xs:'4px', sm:'8px', md:'10px', lg:'12px', xl:'16px' },
    transitionTimingFunction: {
      standard: 'cubic-bezier(.2,0,0,1)',
      'emph-in': 'cubic-bezier(.05,.7,.1,1)',
      'emph-out': 'cubic-bezier(.3,0,.8,.15)',
    },
    transitionDuration: { 1:'120ms', 2:'180ms', 3:'240ms' },
  }
}
```

**验收清单（照这个自查就是"Google 味"）**：

- [ ] 主按钮只有 1 个，且是深色/实色，不是品牌色（AX Studio + 32 号规则）
- [ ] 品牌色只出现在：选中态、焦点、链接、进度 —— 不出现在大面积填充
- [ ] 一页字号 ≤5 档、字重 ≤3 种（M3 也只给 400/500/700）
- [ ] 所有 hover/press 用 state layer，不用"背景变深一点"
- [ ] 圆角 ≤16px，内层圆角 = 外层 − padding（32 号规则）
- [ ] 阴影只有 `--shadow-float` 一档，其余用 1px `--outline-variant` 分隔
- [ ] `:focus-visible` 双环，任何背景都可见
- [ ] 动效 ≤240ms，曲线只用 standard / emphasized-in / emphasized-out 三条
- [ ] 深浅色主题下所有前景/背景对比 ≥4.5:1（正文）/ ≥3:1（大字与图形）
- [ ] `prefers-reduced-motion` 与 `prefers-contrast` 都有分支

### 6.5 如果客户就是要"看起来像 Google 产品"

按"像哪个 Google 产品"分三种，做法完全不同：

| 客户想要的感觉 | 参考对象 | 关键做法 |
|---|---|---|
| 像 **Gemini / AI Studio**（圆润、留白大、浅色为主） | Gemini Web、`vinay3254/notebooklm` 的 warm-sage 配色 | 大留白（48~64px 区块间距）、卡片 16px 圆角、几乎无描边、背景用 tone 96~98、正文 16/24 |
| 像 **Google 内部工具 / AX Studio**（克制、致密、黑白为主） | `agentexecutor/studio/ux/styles.css` | 墨黑主按钮、sky 强调、6/8/12/16 圆角、1px 描边分层、130/200/320ms、状态色 5 档 |
| 像 **Android App**（M3 皮肤本体） | mdui / `@material/web` demo | 紫色 #6750A4、28px 大圆角、5 档 tonal 表面、`.filled-button` + ripple。**只有客户明确要"移动端 M3"时才走这条** |

---

## 7. 复现方式（实抓命令）

```powershell
# 1) 仓库元数据
Invoke-RestMethod "https://api.github.com/repos/material-components/material-web" -Headers @{'User-Agent'='x'}

# 2) M3 token 真值（无需 API，无速率限制）
#    shape:    tokens/versions/v0_192/_md-sys-shape.scss      → 4/8/12/16/28/9999
#    motion:   tokens/versions/v0_192/_md-sys-motion.scss     → 16 duration + 11 easing
#    typescale:tokens/versions/v0_192/_md-sys-typescale.scss  → 15 档
#    state:    tokens/versions/v0_192/_md-sys-state.scss      → .08/.12/.12/.16
#    palette:  tokens/versions/v0_192/_md-ref-palette.scss    → 全 tone hex
#    mapping:  tokens/versions/v0_192/_md-sys-color.scss      → sys→ref light/dark
#    typeface: tokens/versions/v0_192/_md-ref-typeface.scss   → Roboto / 400 500 700
(Invoke-WebRequest "https://raw.githubusercontent.com/material-components/material-web/main/tokens/versions/v0_192/_md-sys-motion.scss" -UseBasicParsing).Content

# 3) 组件清单与体积（判断覆盖面）
(Invoke-WebRequest "https://raw.githubusercontent.com/material-components/material-web/main/docs/size.md" -UseBasicParsing).Content

# 4) npm 上与 M3 相关的包版本/时间
foreach($p in @('@material/web','@material/material-color-utilities','vuetify','@varlet/ui','mdui')){
  $d = Invoke-RestMethod "https://registry.npmjs.org/$([uri]::EscapeDataString($p))";
  "$p $($d.'dist-tags'.latest) $($d.time.($d.'dist-tags'.latest))"
}

# 5) AX Studio 的设计 token（Google 自家 agent 工作台的全部配色）
(Invoke-WebRequest "https://raw.githubusercontent.com/agentexecutor/studio/main/ux/styles.css" -UseBasicParsing).Content -split "`n" | Select-Object -First 200

# 6) Gemini CLI 主题与语义 token
(Invoke-WebRequest "https://raw.githubusercontent.com/google-gemini/gemini-cli/main/packages/cli/src/ui/themes/theme.ts" -UseBasicParsing).Content
(Invoke-WebRequest "https://raw.githubusercontent.com/google-gemini/gemini-cli/main/packages/cli/src/ui/themes/semantic-tokens.ts" -UseBasicParsing).Content

# 7) Vuetify md3 blueprint 源码
(Invoke-WebRequest "https://raw.githubusercontent.com/vuetifyjs/vuetify/master/packages/vuetify/src/blueprints/md3.ts" -UseBasicParsing).Content

# 8) mdui 全部 CSS token（也可直接 npm pack 后 grep）
npm pack mdui@2.1.5 ; tar -xzf mdui-2.1.5.tgz
Select-String -Path package\mdui.css -Pattern '--mdui-[a-z]+-[a-z0-9-]+' -AllMatches
```

> 抓取限制：GitHub core API 未认证只有 **60 次/小时**（本次抓取中途被第三个仓库打满），search API **10 次/分钟**且结果会被刷星仓库污染。所以本文的 token 数值全部走 `raw.githubusercontent.com`（无速率限制），元数据才走 API。

---

## 8. 未确认 / 待验证

1. **Google AI Studio 的真实前端栈**：闭源，无可靠公开分析。无法确认它是否用 Angular Material / MDC。
2. **`@material/web` 的实际生产采用率**：npm 未提供下载量分解，无法判断"维护模式"的社区反应规模。README 只说"pending new maintainers"。
3. **mdui v3（M3 Expressive）**：作者在 GitHub Projects 里推进，本次未取到时间表；mdui 2.x 会继续修 bug。
4. **`seele` / `m3e` 的成熟度**：只有 star 与 README 层面的观察，未做组件级评估。
5. **`vinay3254/notebooklm` 的 "MD3 warm-sage" 是否真按 token 做**：只读了描述，未读源码。
6. **M3 emphasized 曲线的官方两段式定义**：Web token 里 `emphasized == standard`，与 m3.material.io 的描述不一致，本文按"用 `emphasized-decelerate` 当进入曲线"处理，属工程折中，非官方等价。

---

## 9. 一页备忘

```
@material/web 2.5.0     21 组组件 · 维护模式 · 72KB gzip 全量 · --md-sys-color-* 可覆盖 · 缺 table/tree/split/palette
material-components-web 已 archived · 停在 14.0.0 (2022)
mdui 2.1.5              34 组 · MIT · 全 token(--mdui-*) · setColorScheme/getColorFromImage · 想开箱即 M3 选它
@material/color-utilities 0.4.0  HCT + 13 种 scheme 变体 + contrastLevel · 动态色算法核心
vuetify 4.3.5           blueprints: md1/md2/md3 · md3 源码已验 · 41k★ · 但与 shadcn-vue 栈冲突
@varlet/ui 3.20.12      Vue3 MD2+MD3 · 70+ 组件 · 移动优先(桌面需 touch-emulator)
material-theme-builder  已 archived (2025-05)

Google 自家 agent UI 真相：
  google/ax          → 只有 CLI + CRD，无 Web UI
  agentexecutor/studio (AX Studio) → 纯手写 HTML/CSS/JS，自研 Sanctuary token，
                                     墨黑主按钮 #223142、sky 强调 #0369A1、Google Sans + Geist Mono、
                                     圆角 6/8/12/16、130/200/320ms、深色注释"strictly zero purple"
                                     ★ 完全不用 MD3 ★
  gemini-cli         → Ink TUI，17 套主题，raw 颜色 + 5 组语义 token

M3 关键数值：
  color    primary 浅#6750A4 / 深#D0BCFF；surface 浅#FEF7FF / 深#141218；surface-container 5 档
  shape    0 / 4 / 8 / 12 / 16 / 28 / 9999
  motion   short1..extra-long4 = 50…1000ms；easing-emphasized 在 Web token 里等于 standard
           emphasized-decelerate = (0.05,0.7,0.1,1) ← 真正有"Google 味"的那条
  type     15 档，display-L 57/64，body-M 14/20，label-S 11/16
  state    hover .08 / focus .12 / pressed .12 / dragged .16
  elevation level0..5 = 0/1/3/6/8/12 dp

shift 的结论：移植 token 与状态层规范，不引入 M3 组件库；
             主色换 seed（#0B57D0 或 #0369A1），圆角封顶 16，时长封顶 240ms。
```
