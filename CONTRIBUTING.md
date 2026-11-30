# Contributing

> 两个前提：这个项目由**一个人**维护，并且**零运行时依赖**是硬约束。
> 下面每一条都是为了让你的一次贡献能真的被合进来。

---

## 最有价值的贡献：一份可复现的失败记录

比 PR 更有用的是：**一次 shift 跑挂了，你把现场留下来了。**

开 issue 时带上这三样：

```
1. .shift/config.json          （把 token 和路径脱敏，见 docs/14-PUBLIC-DATA-SPEC.md）
2. .shift/sessions/<id>/session.json
3. 出问题那个 worker 的 log.txt 最后 100 行
```

有了这三样，绝大多数问题不用复现就能定位。
没有这三样，我只能回你"信息不够"。

---

## 提 PR 的规则

### 会合的

- 一个 PR 只做**一个行为**
- 行为可测的地方带测试（`split` / `guard` / `churn` 这三个纯函数必须有）
- `npm run smoke` 通过
- 中文或英文都行，代码注释用英文

### 不会合的（请不要浪费时间）

| 类型 | 为什么 |
|---|---|
| **引入任何运行时依赖** | 零依赖是产品承诺。`npm ls --omit=dev` 必须只有自己 |
| **加 Web UI / 桌面端** | 明确不在范围内。TUI 是终点 |
| **调用模型 API** | shift 只驱动用户已有的 harness。加 API 调用会改变产品性质 |
| **改 `HourBucket` 的字段** | 那是实验数据格式。改了历史数据就对不上 |
| **把"越界即丢弃"改成"警告"** | 那是产品的核心差异点。想讨论可以开 issue，但不要直接提 PR |
| **加遥测 / 分析 / 崩溃上报** | shift 不联网。这是卖点 |
| **改 license** | MIT 是承诺 |

### 关于"能不能加个 X"

先开 issue 问。很多看起来合理的功能，会因为"零依赖"或"不联网"被拒。

**拒绝通常不是因为不想要，是因为它会让某个更重要的承诺失效。**

---

## 代码规范

### 硬约束

```bash
npm ls --omit=dev     # 必须只有 @shift-run/cli 自己
```

只能用 Node 标准库：`node:child_process` / `node:fs/promises` / `node:path` / `node:util`。

ANSI 颜色、表格、进度条全部手写在 `src/util/ansi.ts` 里。

### 错误处理

```ts
// 用户能自己解决的
throw new ShiftError('worktree path too long', 'Move the repo to C:\\s\\ or set worktreeRoot.');
// 我们的 bug —— 让它抛上去
```

**不要 `try {} catch { console.log('error') }`。** 那是把 bug 藏起来。

### 注释

只写"为什么"，不写"是什么"。

```ts
// ✅ Windows 上 detached 会给子进程造一个关不掉的独立控制台
// ❌ spawn a detached process
```

### 平台

三个平台都要考虑。Windows 不是二等公民 —— 大部分用户在那儿。

已知的 Windows 坑见 `docs/15-FIELD-NOTES.md`。

---

## 本地开发

```bash
npm install
npm run build
node dist/cli.js --help

# 用假 agent 跑全流程，不烧钱
npm run smoke
```

**不要用真实 agent 跑测试。** 那是烧钱，而且慢。

`scripts/fake-agent.mjs` 可以模拟五种行为（正常 / 越界 / 撞 locked / 挂掉 / 空转）。

---

## 文档贡献

文档也是产品的一部分。特别是：

- **`docs/15-FIELD-NOTES.md`** 里任何 `[待核实]` 变成事实，都欢迎提 PR
- 你在某个真实项目上跑出了不同的结果 —— 这是最有价值的信息
- 发现有句子与代码行为不符 —— 优先改文档，除非代码是错的

---

## 行为准则

就一条：**对事不对人。**

批评工具、批评设计、批评我的判断都可以，而且欢迎。
不攻击具体的人。

---

## 没有 CLA

不需要签任何东西。你的贡献就是你的，MIT。

---

## 安全问题

不要开公开 issue。见 [SECURITY.md](SECURITY.md)。
