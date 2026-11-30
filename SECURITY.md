# Security

> shift 会给 coding agent 完整的文件系统权限，然后让它通宵跑。
> 这个页面说清楚它到底保护了什么，以及**没有**保护什么。

---

## 一句话

**shift 不是沙箱。** 它是一个编排器。

它保证两件很具体的事：

1. agent 不会在**代码层面**互相覆盖（每个 worker 一个独立 worktree）
2. 任何**越界改动**都会被丢弃（diff 对照白名单）

**它不保证**隔离网络、隔离文件系统、隔离凭据。那是容器和虚拟机的活。

---

## 已知攻击面（我们主动列的）

### 1. 共享 `.git` 目录 —— 最高风险项

**所有 worktree 共享同一个 `.git`。** 这意味着一个 agent 可以：

- 写 `.git/hooks/pre-commit`，你下次在主仓 commit 时**它以你的身份执行**
- 改 `.git/config`，比如加一个 `core.pager` 指向恶意命令
- 写 `.git/info/exclude` 隐藏自己的改动痕迹

**为什么 guard 抓不到**：guard 比对的是 `git diff --name-only`，而 **`.git` 里的文件永远不进 diff**。

**这是结构性的，不是 bug。** 想要真正隔离，用容器。

### 2. agent 有完整权限

为了让 agent 无人值守地工作，必须放开权限：

| harness | 参数 | 效果 |
|---|---|---|
| claude | `--permission-mode bypassPermissions` | 所有工具调用都不问 |
| codex | `--ask-for-approval never --sandbox workspace-write` | 工作区内不问 |
| aider | `--yes-always` | 所有确认都说 yes |
| gemini | `--approval-mode yolo` | 同上 |

`git reset --hard`、`rm -rf`、`npm publish` —— 只要 agent 决定做，就会做。
我们的 brief 里写了"禁止 destructive git"，**但那只是给模型的一句话，不是技术强制**。

### 3. Prompt injection

如果 agent 读到的文件里含有恶意指令（比如一个依赖包的 README、一个 issue 的正文），它可能被诱导去做别的事。

**一旦被注入，上一条（完整权限）就生效。**

这是所有 coding agent 的通病，不是 shift 特有的。但 shift 让它**乘以 4** 并且**在夜间无人值守**。

### 4. 预算熔断不是安全边界

`--budget` 会在超限时停掉 worker，但它是**事后检测**（每 60 秒查一次）。一分钟内能烧掉多少钱取决于你的模型和并发数。

而且 claude 的成本来自 `--output-format json` 的 `total_cost_usd`，官方明确这是**客户端估算**，不是账单。

**不要把它当财务保险。**

### 5. 日志里可能有敏感内容

`log.txt` 是 agent 的完整 stdout/stderr，可能包含它读到的文件内容、环境变量、错误信息里的路径。

分享日志前请按 `docs/14-PUBLIC-DATA-SPEC.md` 脱敏。

---

## 怎么安全地用

### 推荐做法

| 做法 | 为什么 |
|---|---|
| **在容器 / VM / 一次性的云开发机里跑** | 这是唯一真正的隔离 |
| **用一次性的 API key** | 泄漏了也不心疼，用完就撤 |
| **不要在存有生产凭据的机器上跑** | agent 能读到你的 `~/.aws`、`~/.ssh` |
| **跑之前 `git push`** | 本地被搞坏了还能从远端恢复 |
| **第一次跑用 `--budget 5 --until` 限定** | 先看清它的行为 |
| **看一遍 `shift report` 再 merge** | 越界被丢弃不等于没发生 |

### 不要做

- ❌ 在有客户数据的机器上跑
- ❌ 给 agent 一个有 `npm publish` 权限的 token
- ❌ 指望 `--budget` 保护你不被烧钱
- ❌ 把 shift 塞进 CI 里对生产仓库自动 merge
- ❌ 相信 "worktree 隔离" 等于安全

---

## 威胁模型总结

| 威胁 | shift 防住了吗 |
|---|---|
| 两个 agent 改同一个文件 | ✅ 防住了（worktree） |
| agent 改它不该改的文件 | ✅ 防住了（白名单 + 丢弃） |
| agent 在你 repo 里写后门 | ⚠️ 部分（能改代码，但越界会被丢） |
| agent 通过 `.git/hooks` 持久化执行 | ❌ **防不住** |
| agent 读你的 `~/.ssh`、`~/.aws` | ❌ 防不住 |
| agent 被 prompt injection 劫持 | ❌ 防不住 |
| agent 花光你的钱 | ⚠️ 部分（事后熔断） |
| agent 往外发数据 | ❌ 防不住（我们不管网络） |

**三列 ❌ 的部分，请用容器解决。**

---

## 报告漏洞

如果发现安全问题：

1. **不要开公开 issue**
2. 发邮件到 `<security@shift.dev>`（上线前填真实地址）
3. 或者用 GitHub 的 [Private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing/privately-reporting-a-security-vulnerability)

我们会在 72 小时内回复。

**已知且已在上面列出的限制，不算漏洞** —— 比如"worktree 共享 .git"。那是设计取舍，已在文档里说明。

---

## 为什么要把这些写出来

因为一个不敢说清自己边界的工具，不值得你把自己的 repo 交给它。

同类的工具大多在宣传里暗示"隔离"而不说清隔离什么。我们认为把攻击面列清楚，比多一个功能更能建立信任。

如果你因此决定不用 shift —— 那也是一个正确的决定。
