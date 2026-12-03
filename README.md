# Shift

Shift 是一个开源 Windows 桌面 Agent Harness。你可以在同一段对话里让多个小模型并行完成一个目标，点开执行模型看它做了什么，再直接预览交付物。普通子代理显示执行模型，主动聘用的员工可以绑定技能。你也可以分别选择规划模型和执行模型。普通对话无需工作目录，已有 Git 项目可以使用独立工作树和差异审阅。

[让自己的 Agent 安装和配置 Shift（AGENTS.md）](AGENTS.md)

## 从源码运行

使用 Node.js 24、npm 和可选的 Git。在仓库根目录运行以下命令。

```powershell
npm ci
npm --prefix desktop ci
npm run build:desktop
npm run desktop
```

Windows x64 安装包由根目录的 `npm run package:win` 生成，安装包、发布正文、代理指南和校验清单位于 `desktop/release/<版本>/publish`。开发时可用 `SHIFT_DATA_DIR` 指定 SQLite 和运行数据目录，`SHIFT_DESKTOP_USER_DATA` 指定 Electron 用户目录。命令行运行服务可用 `node dist/cli.js --help` 查看参数。

## 接入自己的模型

- **使用已有客户端。** 在原客户端完成登录，再在 Shift 的连接设置中选择 Codex、Claude Code、Google Antigravity 或 OpenCode。OpenCode 通过标准 ACP 启动，沿用它已配置的提供方。例如，Copilot 账户可以在 OpenCode 的连接菜单中完成设备授权。[OpenCode ACP](https://opencode.ai/docs/cli/acp/) · [OpenCode 提供方](https://opencode.ai/docs/providers/)
- **使用 API 或网关。** 在连接设置中搜索服务商并授权即可读取账户目录。自建网关可以选择 Chat Completions、OpenAI Responses、Anthropic Messages 或 Gemini，再填写 API 根地址。端点可以是 HTTPS、本机或私有网络 IP 的 HTTP 地址。凭据可存入系统加密存储，也可引用自己指定的环境变量。保存后从端点读取模型。缺少目录的服务支持手填模型 ID。
- **使用 Magpie。** 在 Magpie 中配置订阅、API 或本地模型，Shift 通过其 OpenAI 兼容网关读取目录，按网关返回的模型 ID 发送请求。[Magpie 接入说明](https://usemagpie.ai/docs/integrate)
- **选择账户组。** 可以指定同一模型的多个 API 连接及顺序。只有首次请求在生成开始前返回 HTTP 429 时，Shift 才会尝试下一账户。每次尝试的连接和模型都会记入会话。

发现客户端、读取模型目录和完成推理有各自的状态。最近成功执行的模型、时间和当前错误都可以在连接设置里查看。服务商是否开放具体模型或套餐，取决于你自己的授权。

## 对话、并行和技能

选好模型就可以输入任务。没有关联项目时，Shift 会把这次对话产生的文件保存在自己的会话文件夹，点「＋ → 打开会话文件夹」即可找到。要处理已有项目时再关联它的目录。

支持 Shift 工具调用的模型可以在对话中派出子代理，读回实际交付，再接着完成原任务。也可以从「＋ → 并行工作」明确要求并行。独立任务同时开工，有依赖的任务等上游交付。有工具能力和费用倍率数据时，自动分工会在当前账户里选择倍率较低的执行模型。也可以在自定义分工里分别指定规划模型、执行模型和技能。

技能市场直接浏览和搜索 skills.sh 中来自 GitHub 和标准技能发布站点的技能，也支持指定 GitHub 仓库和本地目录。安装时保留具体版本；已安装的说明与附带资料可在本机读取。支持 Shift 工具调用的模型可以按任务查找并使用已启用的技能。你也可以从技能详情手动指定。

## 试用场景

- 从一句话开始对话，随后选择普通目录，请代理将刚才的内容写入文件。写入审批、文件回执和实际路径保存在同一会话。任务运行时可以输入新的指示并选择“调整任务”。
- 复制 `examples/settings` 做一次设置兼容性修改。用隔离模式生成补丁，查看基线和文件差异后采纳。补丁进入原仓库的 Git 暂存区。
- 导入自己选择的 Codex 或 Claude Code JSONL 会话。Shift 跟随新增记录，保留工具、计划和来源提供的用量。可为这个会话关联本地 Git 目录，按分支、标签或提交比较文件并登记已审。并行视图中的派发关系来自运行器或导入日志提供的回执。

已有账户的实测范围、Windows 构建及待验收事项见[本地操作记录](docs/51-PREVIEW-RECORD.md)。ChatGPT 订阅通过官方 Codex 客户端使用，Google 订阅通过 Antigravity ACP 使用。自有 Responses 连接使用另行配置的 API 凭据。

- [开发计划与验收场景](docs/47-DEVELOPMENT-PLAN.md)
- [工程交接与分工](HANDOFF.md)
- [v6 原始资料核读记录](docs/48-V6-SOURCE-REVIEW.md)
- [MIT 许可证](LICENSE)
