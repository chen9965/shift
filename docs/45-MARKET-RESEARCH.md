# Shift 市场调研与产品设计映射

## 一、综合判断与工程基线

综合公开检索目录（仅作样本线索）与维护方原始文档、厂商协议资料的交叉核验，AI 编程工具的焦点已从“生成吞吐”转向**监督成本与交付确定性**：纯终端工具在并发隔离、跨文件漏改与行级审阅上人工负担重；封闭商业 IDE 则绑定私有计费并遮蔽运行态。

Shift 定位为与 Google Antigravity、OpenAI Codex、DeepSeek Harness 同类的**开源桌面 AI 编程 Harness**，兼具双重身份：既是直连真实仓库完成“读改代码—受控执行命令—内联差异—追问采纳”的主工作台，也是继续使用 Codex、Claude Code 开发者的审阅、影响分析与用量辅助层。当前处于早期源码原型与设计资料阶段，桌面完整闭环待实现，下文建立具体设计映射与研究口径。

## 二、七维成熟实现综合

1. **桌面/IDE**：[T3 Code](https://github.com/pingdotgg/t3code) 在单一桌面控制面串联多代理线程、工作区与一键 PR；[Google Antigravity](https://antigravity.google/docs/ide/extensions/acp) 与 [AX Studio](https://github.com/agentexecutor/studio) 验证了“会话侧栏 + 产物审阅”同屏分栏及凭据留置沙箱网关外的边界；[Zed](https://github.com/zed-industries/zed) 与 [Cline](https://github.com/cline/cline) 确立了高影响写操作与命令前的人工授权流。
2. **CLI/多供应商**：[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 解耦代理接口、模型循环、工具取消语义与可重放持久事件，分离即时流片段与落盘记录；[OpenCode](https://github.com/anomalyco/opencode) 以只读 `plan` 与可写 `build` 双模式隔离探索与修改。
3. **外部副驾**：[Codex app-server](https://developers.openai.com/codex/app-server/) 原生暴露会话读取、可见额度与中断方法，配合 **ACP（Agent Client Protocol）** 协议，证明辅助层无需劫持终端或伪造客户端即可承接外部开发现场。
4. **任务并行/恢复**：[Paradev](https://github.com/ParadevAI/Paradev)、[Emdash](https://github.com/generalaction/emdash) 与 [Claude Squad](https://github.com/smtg-ai/claude-squad) 用每任务独立 `git worktree` 消除并发写冲突；[Daintree](https://github.com/daintreehq/daintree) 以注意力队列置顶待人工拍板项；[Agent Deck](https://github.com/asheshgoplani/agent-deck) 支持会话分叉。针对社区暴露的“目标分支删除致差异死循环”故障，前置基线消失恢复态。
5. **审阅与影响**：[roborev](https://github.com/kenn-io/roborev) 借提交钩子后台连续审阅并将未决问题送回活跃会话；[Alibaba OpenCodeReview](https://github.com/alibaba/open-code-review) 以确定性文件分包、规则匹配与独立定位模块抑制行号漂移，拆分自有接口与宿主委托模式；[Aider](https://github.com/Aider-AI/aider) 借符号引用 RepoMap 支撑影响定位。
6. **技能**：基于开放 [Agent Skills 规范](https://agentskills.io/specification)（`SKILL.md` 渐进加载），Garry Tan 的 [gstack](https://github.com/garrytan/gstack)（前置追问、生产级审查与实测淘汰制）与 Matt Pocock 的 [Skills](https://github.com/mattpocock/skills)（领域词汇对齐与红绿重构 TDD）证明技能的核心是可审计工序而非人设腔调；[cc-haha](https://github.com/NanmiCoder/cc-haha) 提供桌面端来源与安全扫描明示样本。
7. **成本/订阅**：[ccusage](https://github.com/ccusage/ccusage) 从本地日志聚合多款 CLI 的窗口与会话消耗。订阅管理严守各厂商公开授权、适用席位与官方运行器接入（合资格套餐的 Sign in with ChatGPT 或 Codex `app-server`、Google `agy acp`、[Claude Code 官方运行器](https://code.claude.com/docs/en/legal-and-compliance) 或自有 API），绝不许诺将消费订阅转为 API 余额，未知额度标“未提供”。

## 三、核心样本设计映射

| 核心样本 | 用户场景 | 参考机制 | 如何进入 Shift |
| --- | --- | --- | --- |
| **DeepSeek Harness** | 单仓连续排障、关窗续跑 | 流片段与可重放持久事件分离、工具取消语义 | 本地服务按事件序号落盘，重开还原时间线、退出码与差异定位 |
| **T3 Code** | 复用已有订阅跨执行器派活 | `ProviderAdapter` 能力建模、ACP 导入、单分支 PR | 派活前明示账户、运行器与计费类型；额度变动保留现场供切换 |
| **Paradev / Daintree** | 多任务并发修改与审批聚焦 | 独立 `git worktree`、行级评论回传、阻塞置顶 | 首版单工作区隔离，二期检测同文件重叠并在合入后重算其余基线 |
| **roborev / OpenCodeReview** | 原工具写码，桌面端独立复核 | 提交钩子回传、确定性分包定位、宿主委托审阅 | 外部已提交改动仅标“已审”防重应用，候选补丁验后方标“已采纳” |
| **Aider** | 改动符号后排查调用链漏改 | 符号与调用引用级 RepoMap 映射 | 二期先做 TS/JS 改动符号影响图，标出漏改点并一键派发补修 |
| **gstack / Matt Pocock Skills** | 任务内调用评审或 TDD 工序 | `SKILL.md` 按需加载、前置拷问对齐、红绿闭环 | 员工卡绑定真实作者、仓库版本、许可证与执行模型，不暗示真人背书 |
| **ccusage** | 核对跨工具消耗与费用归因 | 本地日志解析与计费窗口聚合 | 按任务拆出主执行、复核与失败重试开销，区分套餐与按量 API |

## 四、项目方市场研究：低成本协作对照强模型基准方案

“低价模型团队挑战 [GPT-5.5](https://developers.openai.com/api/docs/models/gpt-5.5) / [Claude Fable 5.2](https://platform.claude.com/docs/en/models/fable-5-2/whats-new-fable-5-2)”仅由项目方用独立研究账户承担成本开展市场研究，非用户界面或付费比赛。目前处于方案制定阶段，**本次无真实跑分**，旧脚本记录不作结论。

1. **基准设计**：选带完整测试套件的真实多文件 Git 仓库，冻结起始 commit SHA、锁文件与隔离环境，覆盖缺陷修复、旧配置兼容、跨文件重构与 TDD 新增四类任务。
2. **任务-成功判定**：采用“硬门禁 + 盲审”——补丁须通过原仓与新增回归测试、类型检查及构建，触碰锁文件或删改断言直接判负；过关补丁隐去模型标识，按统一量表盲审边界遗漏与可维护性。
3. **样本分配**：按语言规模与文件耦合度分层抽样，隔离调试集与冻结留出集防过拟合；两组在同一基线上多轮配对运行以量化方差。
4. **各自等价的工具及预算**：单强模型组与低价多代理组挂载一致的检索、编辑、受控命令工具集，对齐墙钟超时、最大轮次与美元硬上限。
5. **统计失败重试的钱**：全量累加拆解规划、并发试错、越界废弃分支、跨模型复核及失败重试的全部输入输出与缓存费用，按“单次有效交付总成本”核算，严禁只计末次成功账单。
6. **胜负判定与可复现证据**：分任务层对比通过率、有效总成本与耗时，如实界定低价团队占优、持平或落败的边界（如高耦合架构改动预计仍由强单模型占优），**避免任何“全领域都赢”的承诺**；报告须公开完整会话事件流、补丁、退出码与账单快照供独立复现。
