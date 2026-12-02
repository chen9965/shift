# shift — 桌面壳决策修正：Electron，不是 Tauri

> **本文档推翻 `docs/37-DESKTOP-FIRST.md` 里的 Tauri 方案。**
> 依据：2026-12-02 实测的 24 个桌面 AI 工具 release 体积 + Tauri/Electron 分布统计。

---

## 一、关键实测数据

### 三种组合的包体积（实抓 releases/latest）

| 组合 | 代表项目 | 实测体积 |
|---|---|---|
| **纯 Tauri（Rust 后端）** | Terax | **6.9 MB** |
| | skills-manager | 12.2 MB |
| | OpenPencil | 18.6 MB |
| **Tauri + Node sidecar** | **openhuman** | **dmg 99.4 MB / exe 115.8 MB / msi 154.9 MB / AppImage 195.7 MB** |
| **Electron + Node** | CodePilot | 286.2 MB |
| | agent-orchestrator | 268.8 MB |
| | ClawX | 456.3 MB |
| | Orkas | **492.9 MB** |

### 结论：Tauri + Node sidecar 是最差的组合

**体积 99–196 MB，和 Electron 269–493 MB 同一量级，但复杂度高得多。**

openhuman（42,989★，桌面增长率第一）就是 Tauri + sidecar，结果：
- dmg 99.4 MB
- exe 115.8 MB
- msi 154.9 MB
- AppImage 195.7 MB

**体积优势完全消失。**

---

## 二、之前的判断错在哪

### 错误 1：以为 Tauri 普遍比 Electron 快

**实测分布（★>6000 且壳明确的 24 个样本）：Tauri 9 个，Electron 13 个。**

第一梯队（>90★/天）4 个项目：
- Tauri 2 个（openhuman 149.8、dbx 148.2）
- Electron 2 个（openbot 120.4、rakazo 96.6）

**真实情况是"最快的两个恰好用 Tauri"，不是"用 Tauri 普遍更快"。**

### 错误 2：以为 Tauri + Node sidecar 能兼顾轻量和开发速度

**不能。** sidecar 把 Node 二进制打包进去，体积直接到 100–200 MB。

### 错误 3：以为"重"是壳的问题

**HN 原话（`othmanosx`，在 "Ask HN: Why are desktop AI apps so heavy?" 里）：**

> 主因是**长列表虚拟化没做**。
> **"native apps can feel heavy and janky too if not properly optimized for large lists"**

**"重"的感知来自卡顿，不是包体积。** 一个 500 MB 但滚动流畅的 app，比 50 MB 但列表卡顿的 app 感觉更轻。

---

## 三、决策：Electron + Node

### 论证链

1. **后端必须是 Node**（GPT 的规划明确：rusqlite 不能作为 Node 驱动）
2. **Tauri + Node sidecar = 99–196 MB**（实测 openhuman），体积优势消失
3. **纯 Tauri 需要把后端重写为 Rust** —— 一个人 + AI 在 30 天内出不来 M1
4. **Electron = Chromium + Node，天然一致** —— 不需要 sidecar，不需要跨语言边界
5. **Electron 桌面 AI 工具有成功案例**：CodePilot（6,525★）、agent-orchestrator（15,376★）、ClawX（7,581★）、openbot（13,483★，Electron + Bun）

### 最终选择

| 层 | 选什么 |
|---|---|
| **桌面壳** | **Electron** |
| 主进程 | Node 22（就是后端本身） |
| 渲染进程 | Chromium + Vue 3 |
| 后端 | Node（在同进程或 utilityProcess 里跑） |
| 通信 | **IPC（Electron 原生）+ HTTP/WS（localhost）** |
| 打包 | electron-builder |

### 为什么这样最省事

```
Electron 主进程（Node 22）
  ├── 启动 HTTP/WS server（127.0.0.1:0，OS 分配端口）
  ├── 创建 BrowserWindow
  ├── 加载 http://127.0.0.1:<port>
  ├── 系统托盘
  └── 原生通知

渲染进程（Chromium）
  └── Vue 3 应用，通过 HTTP/WS 和后端通信
```

**没有 sidecar，没有跨语言，没有 Rust。**

---

## 四、体积问题怎么解决（不靠换壳）

### 4.1 从第一天就用虚拟滚动

```bash
npm i @tanstack/react-virtual   # React
npm i @tanstack/vue-virtual     # Vue（shift 用这个）
```

**必须虚拟滚动的列表：**
- 差异文件列表（可能几百个文件）
- 活动时间线（可能几千条事件）
- 任务列表
- 日志输出

### 4.2 其他体积/性能措施

| 措施 | 效果 |
|---|---|
| `electron-builder` 的 `asar` 打包 | 减少文件数 |
| 排除 devDependencies | 减少 30-50 MB |
| 不打包 source maps | 减少 10-20 MB |
| 用 `electron-updater` 的增量更新 | 后续更新只下载差异 |
| 目标体积 | **200–250 MB**（CodePilot 286 MB 同量级） |

### 4.3 体积在竞品里是正常水平

| 项目 | 体积 | ★ |
|---|---|---|
| Orkas | 492.9 MB | 7,684 |
| ClawX | 456.3 MB | 7,581 |
| CodePilot | 286.2 MB | 6,525 |
| agent-orchestrator | 268.8 MB | 15,376 |

**shift 目标 200–250 MB，比所有竞品都轻。**

---

## 五、如果 M2 后想优化体积

### 唯一可行的轻量路径：纯 Rust 后端

| 步骤 | 工作量 |
|---|---|
| 用 `rusqlite` 重写持久层 | 中 |
| 用 `axum` 重写 HTTP/WS | 中 |
| 用 `reqwest` 重写 provider 调用 | 小 |
| 用 `git2` 重写 worktree 管理 | 中 |
| 用 `tree-sitter` 重写 AST | 小 |
| 迁移 zod 到 `serde` + `schemars` | 大（契约要重做） |

**总计约 2–3 个月的全职工作。M2 之后再评估。**

### 不可行的路径：Tauri + Node sidecar

**实测 99–196 MB，和 Electron 一样重，但多了一层跨语言边界、多了 Rust 壳的维护成本。不划算。**

---

## 六、修正后的技术栈

| 层 | 选什么 | 变更 |
|---|---|---|
| **桌面壳** | **Electron** | ⚠️ 从 Tauri 改为 Electron |
| 后端运行时 | Node 22 | 不变 |
| 通信 | Electron IPC + HTTP/WS localhost | 更简单（不需要 sidecar 端口协商） |
| 契约 | Zod → TS + JSON Schema | 不变 |
| 前端 | Vue 3 + TS + Vite + Tailwind + Pinia | 不变 |
| **虚拟滚动** | **`@tanstack/vue-virtual`** | 🆕 必须从第一天就有 |
| 打包 | electron-builder | 🆕 |
| 设计 token | AX Studio 的 Sanctuary Tokens | 不变 |
| 动效 | Emil 的规范 | 不变 |
| 反 AI 味 | LobeHub 19 条 | 不变 |

---

## 七、M1 任务调整

| # | 任务 | 变更 |
|---|---|---|
| M1-11 | **Electron 壳** | 从 Tauri 改为 Electron。主进程启动 server + 创建窗口 + 托盘 |
| M1-12 | **托盘 + 原生通知** | 用 Electron 的 `Tray` + `Notification` API |
| M1-13 | **electron-builder 打包** | 生成 `.exe` / `.dmg` / `.AppImage`，目标 200–250 MB |
| M1-14 | **虚拟滚动** | 🆕 所有长列表从第一天就用 `@tanstack/vue-virtual` |

---

## 八、一句话

> **Tauri + Node sidecar 是最差的组合：既重（99–196 MB）又慢（一个人写 Rust）又复杂（跨语言边界）。**
>
> **Electron + Node 是最务实的：天然一致、开发最快、200–250 MB 在竞品里算轻。**
>
> **"重"的真正解法不是换壳，是虚拟滚动。**
