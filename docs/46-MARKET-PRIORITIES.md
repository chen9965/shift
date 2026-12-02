# Shift 开源桌面 AI 编程 Harness 调研与决策稿

本稿基于原始库索引 **20 类 574 个仓库（其中 573 个获取 README）** 的发现目录（注：此为发现目录覆盖范围，非实测数量），结合维护方一手摘录与 Shift **开发中原型**约束（完整桌面流程、订阅连接和技能体验待交付），供项目组研判痛点、竞品吸收路径、首发优先级与自费实验设计。

## 一、用户痛点与 Shift 主体定位

当前开发者面临三重痛点：一是**审阅成为瓶颈**，如 [BloopAI/vibe-kanban](https://github.com/BloopAI/vibe-kanban) 指出，工程师主要时间已转向规划与审阅代理，但多工具散落各终端，缺少同仓差异（Diff）统一工作台；二是**订阅与 API 混杂**，包月计划与按量计费缺乏分账；三是**“凭感觉改码”难验真**，缺少工程守卫与可查证据。Shift 定位为**开源桌面仓库级开发与审阅 Harness**：打开仓库对话派单，代理读取并改代码、调授权工具、展示 Diff 供追问、纠正或采纳；兼容原有 Codex、Claude Code 用户同仓审阅，并用公开作者 Skill“让名人当你的员工”，做实际评审或 TDD 并给可检查结果。

## 二、六大维度优势吸收与进入 Shift 路径

| 维度 | 维护方样本与一手优势 | 进入 Shift 的具体方式 |
| :--- | :--- | :--- |
| **桌面控制台** | [pingdotgg/t3code](https://github.com/pingdotgg/t3code) 单界面控管本机多代理及 ACP 代理，支持桌面发起、手机审批；[OpenHands/OpenHands](https://github.com/OpenHands/OpenHands) 提供跨本地、远程与云端的自托管控制中心。 | 前端收敛为“仓库树 + 对话流 + Diff 与审批”三栏桌面端，首发聚焦本机单仓，不铺重型自动化后台。 |
| **原生与多供应商 Harness** | [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) 区分本地与 SSH 启动 Web 端并复用构建产物；[aaif-goose/goose](https://github.com/aaif-goose/goose) 用状态机组装工具、供应商与上下文并经 ACP 作后端，由宿主掌握界面与策略；[Aider-AI/aider](https://github.com/Aider-AI/aider) 连多模型，靠仓库映射与 Git 提交及撤销管改动。 | 底层以状态机与 ACP 解耦多供应商，Shift 独占权限策略与 Diff 渲染；改码统一落为标准 Git 变更以供采纳或撤销。 |
| **CLI / IDE** | [openai/codex](https://github.com/openai/codex) 覆盖本地 CLI、IDE 与云端；[anomalyco/opencode](https://github.com/anomalyco/opencode) 用 `Tab` 切只读 `plan` 与全权限 `build`；[cline/cline](https://github.com/cline/cline) 跨三端管目录会话与 MCP；[continuedev/continue](https://github.com/continuedev/continue) 覆盖 CLI 与双 IDE 插件但已停更只读。 | 避开多 IDE 插件维护负担，专注独立桌面端；对话栏置顶 `Plan（只读）/ Build（改码）` 切换键，降低误改风险。 |
| **并行审阅** | [BloopAI/vibe-kanban](https://github.com/BloopAI/vibe-kanban) 用看板拆分议题并建立执行工作区以提速规划与审阅。 | 监听同一本地仓库变更，支持原有 [openai/codex](https://github.com/openai/codex) 与 Claude Code 用户的改动直接进入 Shift 审阅并在对话中追问或合入。 |
| **Skill** | [garrytan/gstack](https://github.com/garrytan/gstack) 用斜杠命令跑工程小队（反问搭档、阻塞 Bug 审阅、高危命令 Guard、真浏览器 QA、带证据 PR），公开对比裸模型删输家；[mattpocock/skills](https://github.com/mattpocock/skills) 主打跨模型、小巧可组合真工程技能。 | 设公开作者技能槽，封装评审与 TDD 员工模板，启用高危命令拦截并随 Diff 交付可查测试或审查证据。 |
| **账号权益** | [pingdotgg/t3code](https://github.com/pingdotgg/t3code) 不转售 Token，直接驱动已登录订阅代理；[openai/codex](https://github.com/openai/codex) 支持搭配 ChatGPT 计划使用。 | 按各家官方授权与通道接入多家订阅；前端状态栏将“计划用量”与“API 计费”独立分账显示，严禁混扣或代转。 |

## 三、原型期首发优先级

- **P0（首发必交）**：跑通“打开仓库 → `Plan/Build` 派单 → 授权工具改码与命令守卫 → Diff 追问/纠正/采纳”桌面闭环；打通官方授权通道及本机 Codex / Claude Code 同仓审阅，上线“计划用量 / API 计费”分账视图。
- **P1（紧随交付）**：接入 [garrytan/gstack](https://github.com/garrytan/gstack) 与 [mattpocock/skills](https://github.com/mattpocock/skills)，“让名人当员工”执行 TDD 与阻塞级评审并交付可检查结果。
- **P2（延后演进）**：看板多工作区并行、手机远程审批与例行自动化暂缓，聚焦原型主链路收敛。

## 四、项目方出资“低价模型团队 vs 强单模型”可复现实验设计

**边界与假设**：本实验由**项目方自费出资，当前未实测**；日常用户只承担自身委托开发任务。“低成本模型团队能否在同等工程验收标准下，以更低单任务总成本追平或击败强单模型”属**待验证假设**，严禁编造分数或预宣称结论。

1. **等价工具权限**：固定同一批仓库任务与初始 Commit，实验组（低价模型按规划、TDD 改码、独立审阅协作）与对照组（强单模型单跑）在同一 Shift 沙箱运行，开放完全相同的读写、测试命令、步数上限与高危拦截权限。
2. **盲审验收**：隐去模型名、编排结构、耗时与账单，仅按统一模板提交 Git Diff、测试输出与构建日志，结合自动化测试门禁由评审人盲审判定是否通过。
3. **成功率记录**：同步披露两组**首轮盲审通过率**与**限定纠偏轮次内最终通过率**，并设无 Skill 裸模型基线对照。
4. **每个验收通过任务的总成本**：按“该组全部样本累计 API 实付总额 ÷ 最终盲审通过任务数”核算合格交付单价，不以单次调用均价替代。
5. **失败与重试费用**：逐笔归集报错重跑、测试未过回滚、超时中断及最终失败任务的全部输入/输出 Token 与重试账单，单列“失败与返工成本占比”，检验低价模型是否被高频重试吞噬价差。
