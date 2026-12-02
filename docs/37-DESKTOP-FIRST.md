> ⚠️ **本文档的 Tauri 方案已被 `docs/40-ELECTRON-DECISION.md` 推翻。**
> 原因：实测 openhuman（Tauri + Node sidecar）= dmg 99.4 MB / msi 154.9 MB，
> 体积优势和 Electron 269–493 MB 同一量级，但复杂度高得多。
> **最终决策：Electron + Node。**
> 本文档保留的只有「桌面优先」这个结论和「桌面比浏览器多出的五个热度资产」。

---
# shift — 产品形态调整：桌面优先

> 基于用户明确要求：**平时不用 CLI 开发，主要用桌面程序。**
> 本文档调整 `docs/36-GPT-MASTER-PLAN.md` 的第一形态，**保留其全部工程严谨性**。

---

## 一、调整了什么，保留了什么

### 调整（第一形态）

| GPT 的规划 | 调整后 |
|---|---|
| M1 交付 "浏览器是第一客户端，CLI 负责启动" | **M1 交付 Tauri 桌面应用。双击图标就用。** CLI 是内部组件，用户不需要碰 |
| 桌面壳 "延后" | **桌面壳是 M1 的一部分**，但做得很薄（见下） |
| 无后台常驻 | **保留**（M1 不做 daemon，但做托盘常驻） |

### 保留（GPT 的全部工程严谨性）

- ✅ 15 条判断纠正**全部保留**
- ✅ Zod 单一契约来源
- ✅ `transport → application → domain` 依赖方向
- ✅ 状态机 + `stateVersion` 乐观并发
- ✅ 持久 `seq` + 断线重放
- ✅ worktree 不是沙箱，明确说明
- ✅ 不自动合并、不自动拆分
- ✅ 无假进度、无伪造对白、无零成本
- ✅ 12 个 M1 任务和验收标准**全部保留**

**唯一改动：这些要求现在都实现在一个桌面应用里，而不是浏览器标签页里。**

---

## 二、桌面形态的技术方案：Tauri 2.x + Node sidecar

### 架构

```
┌─────────────────────────────────────────┐
│  shift.exe（Tauri 壳，Rust）            │
│  ├── 主窗口（WebView2 / WebKit）        │
│  ├── 系统托盘（常驻图标 + 菜单）         │
│  ├── 原生命知（任务完成/失败通知）        │
│  └── spawn ↓                            │
├─────────────────────────────────────────┤
│  shift-server.exe（Node sidecar）       │
│  ├── HTTP /api                          │
│  ├── WS /ws                             │
│  ├── SQLite                             │
│  └── harness + providers + tools        │
└─────────────────────────────────────────┘
```

### 为什么不是 Electron

| | Tauri 2.x | Electron |
|---|---|---|
| 安装包 | **~15 MB**（壳）+ ~50 MB（Node sidecar）= **65 MB** | 200–300 MB |
| 空载内存 | 80–150 MB | 250–450 MB |
| 技术债 | 一个 spawn + 一个健康检查 | CodePilot 的 `electron/main.ts` = 152 KB 单文件 |

### 为什么不是"纯 Rust 后端"

GPT 的规划里明确说：
> Node 后端使用 Node 兼容的 SQLite 驱动，rusqlite 不能直接作为 Node 驱动。

**所以后端必须是 Node。** Tauri 只做壳。

### sidecar 打包

```bash
# 用 Node 22 的 SEA (Single Executable Application) 或 pkg
# 产物：src-tauri/binaries/shift-server-x86_64-pc-windows-msvc.exe
node --experimental-sea-config sea-config.json
```

Tauri 的 `tauri.conf.json`：
```json
{
  "bundle": {
    "externalBin": ["binaries/shift-server"]
  }
}
```

Rust 侧启动：
```rust
let (mut rx, child) = tauri::process::current_binary()
    .sidecar("shift-server")?
    .spawn()?;
```

### 端口策略

**不让用户配端口。** Tauri 壳启动 sidecar 时：
1. 让 OS 分配一个空闲端口（`bind 127.0.0.1:0`）
2. sidecar 通过 stdout 打印 `SHIFT_PORT=<port>`
3. Rust 侧读到后，webview 加载 `http://127.0.0.1:<port>`

这样避免端口冲突，也不需要配置。

---

## 三、桌面应用比浏览器多出的东西（这些是热度点）

### 3.1 系统托盘（常驻）

```
托盘图标：⚡
右键菜单：
  ├─ 打开 shift
  ├─ 新建任务
  ├─ 最近任务（列表）
  └─ 退出
```

**左侧图标带状态**：运行中时图标变成 amber，完成时短暂变绿。这是"看见 agent 在干活"的最轻量形式。

### 3.2 原生通知

```
┌──────────────────────────────────┐
│  ⚡ shift                         │
│  Rusty 完成了 auth 重构           │
│  3 个 commit · $1.84 · 点击查看   │
└──────────────────────────────────┘
```

**这是截图传播的核心资产。** 用户会把通知截图发到 X。

### 3.3 全局快捷键

```
Ctrl+Shift+S  →  打开 shift
Ctrl+Shift+N  →  新建任务
```

### 3.4 拖拽工作区

把 Git 仓库文件夹拖到窗口里 → 直接开始。不需要"选择目录"对话框。

### 3.5 桌面应用的视觉优势

| 浏览器 | 桌面应用 |
|---|---|
| 有地址栏、标签页、书签栏 | **纯净的窗口** |
| 截图带浏览器 chrome | **截图就是产品本身** |
| 不能全屏沉浸 | **可以** |

**这是为什么桌面 app 的截图传播效果远好于 web。**

---

## 四、热度策略（修正版）

用户明确说：**热度是最重要的。**

### 4.1 热度不能靠造假，但可以靠"呈现"

GPT 砍掉了假数据（这是对的）。但**真实数据可以呈现得极其好看**：

| 可以做 | 不可以做 |
|---|---|
| 真实的进度条（来自真实事件） | 没有进度时画百分比 |
| 真实的 agent 名字和模型 | 伪造 agent 的"心声"对白 |
| 真实的成本（有报价时） | 无报价时显示 `$0.00` |
| 真实的差异和应用 | 自动合并后声称成功 |
| **极其精致的视觉** | **假数据看板** |

### 4.2 五个热度资产（全部基于真实功能）

| 资产 | 怎么来 | 传播机制 |
|---|---|---|
| **1. 桌面应用的存在本身** | Tauri app，65 MB，双击即用 | "AI agent 工具的桌面版" —— 所有竞品都是 CLI 或浏览器 |
| **2. 原生通知** | 任务完成/失败时弹窗 | 通知截图 = 故事。"Rusty 完成了 auth 重构，$1.84" |
| **3. 差异审阅界面** | 逐文件 diff + 明确的"应用"按钮 | 截图展示"AI 写的代码，我看到每一个改动" |
| **4. 托盘图标的实时状态** | 运行中 amber，完成绿 | 录屏 GIF：图标在闪 = agent 在干活 |
| **5. 启动速度** | Tauri 冷启动 < 1s | 对比视频：Electron 8s vs shift 0.8s |

### 4.3 发布策略

| 阶段 | 动作 | 热度预期 |
|---|---|---|
| **M1 完成** | Show HN + 桌面截图 + 通知 GIF | 200–400 pts |
| **M2（多 worker）** | 并行任务的录制视频 | 300–500 pts |
| **M3（验证层）** | 跨模型 review 的真实案例 | 400–600 pts |

**每个阶段都有真实功能可展示，不是画饼。**

### 4.4 一句话定位（修正）

> **shift — the desktop app for your AI agent team.**
> 不是 CLI。不是浏览器标签。是一个你能双击打开、拖进仓库、看着它干活的桌面程序。

---

## 五、M1 任务清单（调整后）

保留 GPT 的 12 条，**增加 3 条桌面相关**：

| # | 任务 | 验收 |
|---|---|---|
| M1-01 | 盘点和迁移设计 | （同 GPT 原表） |
| M1-02 | 契约与边界 | （同 GPT 原表） |
| M1-03 | 存储与迁移 | （同 GPT 原表） |
| M1-04 | **服务启动、认证、端口协商** | starting/ready/degraded 可区分；**端口由 OS 分配并通过 stdout 告知壳**；token 不出现在 URL 和日志 |
| M1-05 | 仓库与 worktree | （同 GPT 原表） |
| M1-06 | 单 worker 自有 harness | （同 GPT 原表） |
| M1-07 | 任务与取消状态机 | （同 GPT 原表） |
| M1-08 | 实时流与恢复 | （同 GPT 原表） |
| M1-09 | 差异与应用 | （同 GPT 原表） |
| M1-10 | 工作台 UI | （同 GPT 原表） |
| M1-11 | **Tauri 壳** | **新增**。双击启动 → 壳 spawn sidecar → 读到端口 → 打开窗口。关窗时 sidecar 被终止。托盘图标存在且能打开窗口 |
| M1-12 | **托盘与原生通知** | **新增**。任务完成/失败时弹系统通知；托盘图标随状态变化；右键菜单能新建任务和退出 |
| M1-13 | **sidecar 打包** | **新增**。Node 后端打成单二进制；Tauri 打包后生成 `.msi` / `.dmg`；安装后无 Node 依赖 |
| M1-14 | 发布与操作文档 | （同 GPT 原表）+ **记录桌面安装步骤** |
| M1-15 | 端到端验收交接 | （同 GPT 原表）+ **在干净机器上安装桌面版验证** |

---

## 六、技术栈（最终）

| 层 | 选什么 | 依据 |
|---|---|---|
| **桌面壳** | **Tauri 2.x**（Rust） | 15 MB 壳，vs Electron 200 MB |
| **后端** | **Node 22 + node:http + ws** | GPT 的规划要求（rusqlite 不能用） |
| **SQLite 驱动** | `better-sqlite3` 或 `node:sqlite` | Node 兼容 |
| **契约** | **Zod → TS 类型 + JSON Schema** | GPT 的规划 |
| **前端** | **Vue 3 + TS + Vite + Tailwind + Pinia** | Gemini 写 |
| **设计 token** | **AX Studio 的 Sanctuary Tokens** | Google 官方 agent 工作台 |
| **动效** | **Emil 的规范** | Vercel + Linear |
| **反 AI 味** | **LobeHub 19 条** | — |
| **sidecar 打包** | Node SEA 或 `pkg` | 单二进制 |
| **安装包** | Tauri bundler（`.msi` / `.dmg` / `.AppImage`） | — |

---

## 七、目录结构（调整后）

```
shift/
├── src-tauri/                  # Rust 壳（新增）
│   ├── src/
│   │   ├── main.rs            # 入口
│   │   ├── sidecar.rs         # spawn Node + 读端口
│   │   ├── tray.rs            # 系统托盘
│   │   ├── notify.rs          # 原生通知
│   │   └── shortcut.rs        # 全局快捷键
│   ├── binaries/
│   │   └── shift-server-*.exe # Node sidecar 打包产物
│   ├── icons/
│   ├── Cargo.toml
│   └── tauri.conf.json
├── src/                       # Node 后端（GPT 的规划）
│   ├── cli/
│   ├── contracts/             # Zod 唯一定义
│   ├── domain/
│   ├── application/
│   ├── harness/
│   ├── providers/
│   ├── tools/
│   ├── workspace/
│   ├── persistence/
│   ├── transport/
│   ├── runtime/
│   └── integrations/
├── web/                       # Vue 3 前端（Gemini 写）
│   └── src/
│       ├── app/ router/ stores/ views/ components/ composables/ styles/
├── docs/adr/
└── package.json
```

---

## 八、给 GPT 和 Gemini 的分工（调整）

### GPT（Node 后端 + Tauri 壳）

```
T01  M1-01 盘点与迁移设计
T02  M1-02 契约（Zod）
T03  M1-03 存储与迁移
T04  M1-04 服务启动 + 端口协商 + 认证
T05  M1-05 仓库与 worktree
T06  M1-06 单 worker harness
T07  M1-07 任务状态机
T08  M1-08 实时流与恢复
T09  M1-09 差异与应用
T10  M1-11 Tauri 壳（Rust）
T11  M1-12 托盘 + 原生通知
T12  M1-13 sidecar 打包
```

### Gemini（Vue 3 前端）

```
F01  Vue 3 + Vite + Tailwind + Pinia 初始化
F02  AX Studio token 落地（Sanctuary Tokens）
F03  AppShell + Sidebar + ConnectionStatus
F04  TaskListView + NewTaskDialog + WorkspacePicker
F05  TaskDetailView + ActivityTimeline
F06  DiffPanel + ApplyDialog
F07  真实事件流接入（WS + 重连 + 重放）
F08  托盘状态联动（通过 Tauri IPC）
F09  SettingsView + 数据出口提示
```

---

## 九、一句话

> **GPT 把工程做对了，但把形态做错了。**
> 用户要的是双击就能用的桌面程序，不是一个需要 `npm run dev` 的浏览器标签。
>
> **调整后的 shift = GPT 的工程严谨性 + Tauri 的桌面形态 + 真实数据的好看呈现。**

