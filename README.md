# Shift

[English](README.en.md) · [从源码运行](#从源码运行) · [并行评测计划](docs/parallel-evaluation.md) · [MIT 许可证](LICENSE)

Shift 是一个以并行为核心的开源桌面 Agent Harness，当前面向 Windows x64。给它一个目标，规划模型可以把工作分给多个执行模型。你在同一段对话里看到谁在做什么、哪一步需要批准，以及最后交付了什么。可以从空白对话开始，有项目时再选目录。

例如，打开仓库后让 Shift「查清设置为什么会在重启后丢失，补一个复现用例，再修好它」。一个子代理可以跟踪配置的读写路径，另一个同时查找旧版本的设置格式和已有用例。实现任务拿到这两份交付后再开始。你可以点开任一子会话查看它找到了什么，也可以留在主对话审阅结果。

## 并行架构的优势

| 设计 | 对一次真实任务有什么帮助 |
| --- | --- |
| **按依赖派工** | Shift 校验分工图，独立分支可以同时开工，依赖上游的任务等交付后再启动。多个就绪分支争用席位时，优先启动后面还有更长依赖链的分支。支持 Shift 工具调用的协调模型还可以在原任务中追加分工。 |
| **规划和执行可用不同模型** | 你可以给难以判断的分工指定一个规划模型，把有明确验收条件的子任务交给更便宜的模型。自动分工会使用当前连接提供的目录信息；当目录给出工具能力和费用倍率时，优先选择支持工具且倍率较低的执行模型。 |
| **按任务交接上下文** | 执行者先收到自己的指令、相关上游结果和文件回执。支持对应工具的模型可以按需读回原始目标、上游结果和指定版本的文件，从而减少每个执行者反复读取整份历史的机会。 |
| **结果回到发起任务的对话** | 子会话、审批和交付进度都能从原对话查看。交付文件可以直接打开，自包含 HTML、SVG 和常见图片可以自动预览。运行出错时可以查看对应子会话、实际模型和已有结果。 |

这些机制让人可以决定**把模型预算花在哪一步**。目前公开的是实现与评测办法。不同任务上的成功率、耗时和每个成功交付的成本，将按同一组验收用例成对比较。[调度源码](src/server/teams.ts) · [依赖排序与任务交接](src/server/team-plan.ts) · [评测与优化方案](docs/parallel-evaluation.md)

## 开始使用

1. 按下方步骤启动桌面程序。在连接设置中选择本机已登录的客户端，或添加自己的 API 服务，然后选择具体模型。
2. 打开新对话，输入目标。从输入框的「＋ → 并行工作」选择自动分工。需要控制预算或角色时，可在并行配置中手选规划模型、执行模型和技能。
3. 在主对话查看进度，点击成员进入子会话。处理已有 Git 项目时可关联工作目录、查看文件差异，并在隔离模式下审阅要采纳的改动。

单文件 HTML 可以在对话中运行内联脚本。引用外部脚本、样式或相邻资源的页面可用系统浏览器打开。偏好终端的用户也可以导入自己的 Codex 或 Claude Code 会话记录，在 Shift 中查看活动和 Git 差异。

### 模型接入

| 手上已有的连接 | 在 Shift 中的用法 |
| --- | --- |
| Codex、Claude Code、Antigravity、OpenCode | 先在原客户端登录，再从 Shift 的连接设置选择该客户端和可用模型。账号可用范围与额度由原服务决定。 |
| API 密钥或兼容网关 | 搜索服务商或添加自定义端点。支持 OpenAI Chat Completions、OpenAI Responses、Anthropic Messages 和 Google Generative 四类协议。保存后读取模型目录，也支持手填模型 ID。 |
| Magpie | 连接自己已配置的 Magpie 网关，使用它返回的模型目录。 |
| 同一模型的多个 API 账户 | 可建立有序账户组。首次请求在开始生成前返回 HTTP 429 时，Shift 可以尝试组内下一个账户，实际尝试会记入会话。 |

### 技能员工

在技能市场搜索并打开一项技能，选择「聘为员工」，再把它加入并行任务。员工绑定具体的工作方法，执行时仍能看见实际模型。例如，可以让一个员工采用 Garry Tan 公开的产品审查方法，让另一个采用 Matt Pocock 的测试驱动开发方法。作者、技能和执行模型各有出处。支持从 skills.sh 发现技能，也支持指定 GitHub 仓库或本地目录。[gstack](https://github.com/garrytan/gstack) · [Matt Pocock 的 skills](https://github.com/mattpocock/skills)

## 从源码运行

在 Windows x64 安装 Node.js 24 和 npm，使用 Git 获取源码。可以直接在 PowerShell 中完成构建。

```powershell
git clone https://github.com/chen9965/shift.git
cd shift
npm ci
npm --prefix desktop ci
npm run build:desktop
npm run desktop
```

用 `npm run package:win` 构建 Windows 安装包。发布附件目录为 `desktop/release/<版本>/publish/`。希望让自己的 Agent 安装和配置已经发布的版本，见 [AGENTS.md](AGENTS.md)。

会话、任务事件和回执保存在本机。可用 `SHIFT_DATA_DIR` 指定数据目录，`SHIFT_DESKTOP_USER_DATA` 指定 Electron 用户目录，`SHIFT_DESKTOP_CACHE_DIR` 指定缓存目录。API 请求和发给原生客户端的任务使用你选择的连接。API 密钥可以保存在桌面端的系统加密存储中，也可以引用环境变量。[权限与数据说明](SECURITY.md)

## 参与开发

后端在 [src/server](src/server)，共享的并行任务结构在 [src/shared/team.ts](src/shared/team.ts)，界面在 [desktop/src](desktop/src)，Windows 集成在 [desktop/electron](desktop/electron)。报告并行问题时，一份能复现的任务、预期的依赖关系和实际交付经过，比单独的报错截图更有帮助。[贡献指南](CONTRIBUTING.md) · [提交问题](https://github.com/chen9965/shift/issues)

Shift 源码采用 MIT 许可证。随包分发的字体、图标和其他第三方组件保留各自许可，已安装技能沿用其来源的许可。[MIT](LICENSE) · [第三方许可](licenses) · [桌面包署名清单生成器](scripts/distribution-notices.mjs)
