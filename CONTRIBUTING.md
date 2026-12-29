# Contributing

Shift 是面向 macOS / Linux / Windows 的多 Agent 并行编程工作台。前端使用 Vue，本机服务负责模型连接、会话、技能和并行任务，Electron 壳层负责桌面集成与系统加密凭据存储。

## 模型服务商接入 / Model provider integrations

提交前请阅读[服务商准入规范与检查清单](docs/provider-policy.md#中文)。请披露商业关系、上游与隐私边界，附上脱敏实测和离线测试。自动选路与推荐展示单独审批。

Read the [provider policy and checklist](docs/provider-policy.md#english) before submitting. Disclose affiliations, upstream routing and data handling. Include redacted live evidence and offline tests. Automatic routing and featured placement require separate review.

## 设计和实现

开发重要功能时，先沿用户的实际操作流程走一遍 Shift，确保状态切换、错误提示与返回路径清晰一致。实现协议、调度和存储时，优先保持接口简洁、边界条件完整且可复测。

复用第三方库或资源时请保留相应许可和署名，桌面包中的第三方说明由 `scripts/distribution-notices.mjs` 生成。在 PR 中说明改动解决的问题、用户能完成的操作以及本地验证结果即可。

## 报告问题

请附上 Shift 版本、实际操作步骤、观察到的结果和相关错误提示。模型连接问题请注明提供方、协议，以及问题发生在读取目录还是执行任务时。并行问题请注明受影响的任务和依赖关系。分享日志或截图前移除密钥、账户信息和私有任务内容。

## 本地开发

使用 Node.js 24。安装、构建和启动命令见 [README](README.md)。后端在 `src/server`，团队运行的数据结构在 `src/shared`，界面在 `desktop/src`，Windows 集成在 `desktop/electron`。数据库迁移需要照顾已有的本地数据。

## 文档贡献

文档也是产品的一部分。特别是：

- 你在某个真实项目或不同模型上跑出了复现结果或边界情况 —— 这是最有价值的信息
- 发现文档或 `AGENTS.md` 有表述与实际代码行为不符 —— 优先同步更新文档，除非代码本身有缺陷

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
