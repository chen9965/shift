# Shift

Shift 是一个开源 Windows 桌面 Agent Harness。打开后可以先交代目标，继续对话，需要生成文件时再选择普通目录。已有 Git 项目可以使用独立工作区、差异审阅和显式应用。

## 从源码运行

使用 Node.js 24、npm 和可选的 Git。在仓库根目录运行以下命令。

```powershell
npm ci
npm --prefix desktop ci
npm run build:desktop
npm run desktop
```

Windows x64 安装包由根目录的 `npm run package:win` 生成，输出位于 `desktop/release`。开发时可用 `SHIFT_DATA_DIR` 指定 SQLite 和运行数据目录，`SHIFT_DESKTOP_USER_DATA` 指定 Electron 用户目录。命令行运行服务可用 `node dist/cli.js --help` 查看参数。

在连接列表中选择自己已登录的官方 Codex、Claude Code 或 Google Antigravity 客户端。应用通过各自的官方协议调用本机客户端。独立 API 连接需要用户设置端点、模型及凭据。桌面可以将 API key 保存到系统加密存储，也可以按指定环境变量取值。各连接的实际授权、模型和额度由对应服务商报告。

## 试用场景

- 从一句话开始对话，随后选择普通目录，请代理将刚才的内容写入文件。写入审批、文件回执和实际路径保存在同一会话。任务运行时可以输入新的指示并选择“调整任务”。
- 复制 `examples/settings` 做一次设置兼容性修改。用隔离模式生成补丁，查看基线和文件差异后采纳。补丁进入原仓库的 Git 暂存区。
- 导入自己选择的 Codex 或 Claude Code JSONL 会话。Shift 跟随新增记录，保留工具、计划和来源提供的用量。可为这个会话关联本地 Git 目录，按分支、标签或提交比较文件并登记已审。并行视图中的派发关系来自运行器或导入日志提供的回执。

已有账户的实测范围、Windows 构建及待验收事项见[本地操作记录](docs/51-PREVIEW-RECORD.md)。ChatGPT 订阅通过官方 Codex 客户端使用，Google 订阅通过 Antigravity ACP 使用。自有 Responses 连接使用另行配置的 API 凭据。

- [开发计划与验收场景](docs/47-DEVELOPMENT-PLAN.md)
- [工程交接与分工](HANDOFF.md)
- [v6 原始资料核读记录](docs/48-V6-SOURCE-REVIEW.md)
- [MIT 许可证](LICENSE)
