# shift 技术总规划（GPT 输出）

> v6 的早期技术方案，下文保留原文便于追溯。Git 工作区契约只适用于 Git 操作。当前会话支持无仓库任务，首发形态和名人 Skill 以[现行开发计划](47-DEVELOPMENT-PLAN.md)为准。

> 决策日期：2026-12-02。本文是规划，不代表功能已经实现或通过验证。项目包中的竞品数据、归属、市场空白和报价均视为待核实的历史调研，不作为工程验收事实。

## 0. 我对 brief 的挑战（哪些判断是错的）

**产品决策：shift 首先是可视化的本地 agent 工作台，并具备独立执行能力。** M1 交付一个真实、可审阅的单 worker 任务闭环；多 worker 并行是 M2 的明确目标。辅助分析、交叉 review 和历史统计是后续模块，不作为 M1 声称已完成的功能。浏览器是第一客户端，CLI 负责启动与高级操作；桌面壳延后。以此解决包内「CLI 优先 / 桌面 GUI 优先 / 被动 daemon 优先 / 自有 harness」相互冲突的路线；PART 10 标注用户确认的指挥中心定位保留，PART 1 的独立 harness 要求保留。

| 原判断 | 结论与决定 |
|---|---|
| 把各竞品功能相加就是定位，星数证明空白或 PMF | 错。星数既不是留存也不是需求验证，样本、时间、真实性和竞品边界均可能有偏差。1k/10k star 是结果目标，不是架构验收。以真实任务闭环、可观察性、用户采纳和留存验证价值；不宣称首创或碾压。 |
| 跨语言影响分析可找出全部漏改文件并自动修复 | 错。动态依赖、配置、反射、运行时行为和语义关联不能由 AST 完整推断。M2 从 TS/JS 静态引用做带依据的候选清单，显示覆盖范围与未知项；M3 才提供用户发起、隔离工作区内生成补丁，审阅后应用。不声称完整性。 |
| 其他模型多数同意等于正确、可安全 push；75% 共识即可 gate | 错。模型错误相关、缺上下文、review 失败或漏检都会产生假阴性；不存在有证据的通用比例。记录每个发现、依据和未完成 reviewer；结果只能是发现/未发现/不完整，不能作为安全保证或自动合并依据。 |
| 自己的 harness 可以直接使用已有消费者订阅和其 OAuth | 错。订阅不等于通用 API 权限；凭据格式、授权范围和服务条款各异。M1 仅使用用户明确配置的、官方支持的 API 凭据；不读取第三方私有登录文件，不做号池和绕限。外部 CLI 适配器与自有 harness 是不同运行方式。 |
| 订阅记零成本、限额可按本地 token 精确推算；路由自动降级 | 错。订阅有固定费用、共享和动态额度，缺失计费数据不是零。记录来源、计费类型、币种、估计或未知；无真实报价及用量不展示金额或额度百分比。禁止无提示切换 provider、发送代码或降级。 |
| 本地 daemon 意味着代码不出本机、只读 diff 就安全 | 错。云模型调用会传输上下文，diff 可含密钥和恶意指令；reviewer 的外部工具也可能有写权限。展示目标服务及发送范围，未经用户发起不发出；M1 无后台监控、无静默上传。隔离能力按实际执行环境描述。 |
| worktree 就是沙箱，路径 allowlist 就是权限执行 | 错。worktree 只隔离 Git 工作目录，进程仍可能读写用户文件或访问网络；软约束不能承诺强隔离。M1 自有执行器只提供受限的显式文件工具，不暴露 shell 或网络工具；进程及依赖仍非 OS 安全边界。 |
| 自动拆分、自动解决冲突并合并 | 错。依赖关系和文件重叠会使产出不可安全合并。M1 不自动拆分或合并；用户检查差异并显式应用。M2 分配明确子任务、独立 worktree，冲突交用户处理。 |
| “成功率”由 agent 自报完成推导，进度和费用可总是显示 | 错。自报完成只是运行结果；验收由用户确认，测试结果另列。未知字段保持未知，不伪造百分比、头像对白、价格或完成度。 |
| bind 后 health 不响应表示忙；回环本身可信 | 前者错、后者对。超时无法区分忙、崩溃或网络异常。端口成功绑定后立即返回结构化 starting/ready/degraded，只有初始化完成才 ready；限制 Host、Origin、认证、权限和请求大小。 |
| 每个模型可见内容无条件永久记日志 | 错。可追溯与秘密最小化有冲突。记录发送清单、摘要、哈希和来源；原文只按用户明确的本地留存策略保存并可删除，敏感信息不得进入常规日志；脱敏无法保证绝对安全。 |
| Vue 是唯一高星 harness 技术、Google 风格等于某个仓库的 token | 错。单一项目和 star 不能推出技术或品牌结论；CSS 命名缺失也不能证明组织整体不用某设计体系。Vue 保留是合理团队选择，非市场证明；采用可访问的中性色语义 token，检查实际对比度与许可，不直接声称官方背书。 |
| 所有动画属性、时长、按钮数都有绝对公式；生命体征代表真实进度 | 错。性能和可用性取决于场景；用状态文本与时间线表达事实，减少动效偏好生效；无可靠进度则不画百分比。视觉规则为起点，真实交互验收决定。 |
| 先 bind、双 tsconfig、边界 lint、版本化迁移和重连全部值得采用 | 保留原则，但不盲搬内部 SDK 通道、插件树和配置层叠。HTTP/WS、迁移及依赖方向服务于实际闭环；gRPC、远程集群、Tauri 和 Rust 核心暂不引入。Node 后端使用 Node 兼容的 SQLite 驱动，rusqlite 不能直接作为 Node 驱动。 |
| 名人角色、排行榜、防作弊和分享只是前端噱头 | 错。姓名肖像、授权、误导性背书、隐私、作弊、运营和内容审核均有实际成本；签名只证明来源和完整性，不证明内容安全。全部移出本路线。 |

仓库目前已有 Node/TypeScript CLI、`src/core` 的 agent/config/guard/shell/split/state/worktree 模块；M1 先审计并复用可证明安全的部分，不能将目录存在当成功能已验证。现有 `package.json` 要求 Node ≥18.17；新依赖确定后统一升级到受支持的固定 Node LTS 基线，并同步 CLI、CI 和安装说明，不保留互相矛盾的兼容声明。

## 1. 模块划分

单仓库、单本地服务、单 SQLite 写入者。按领域拆分，不在 M1 做插件框架或微服务。下列为目标目录；迁移须保留现有 CLI 入口与用户数据，审计后逐步搬迁。

```text
src/
  cli/                 启动服务、打开界面、诊断；保留现有命令兼容层
  contracts/           Zod 唯一定义、JSON Schema 导出、协议版本
  domain/              状态机、实体不变量、错误码；不依赖 HTTP/SQLite
  application/         创建/执行/取消/审阅任务用例、事务与授权决策
  harness/             自有 agent 循环、模型接口、上下文组装与工具调用
  providers/           M1 一个官方支持的 API 适配器；凭据从环境注入
  tools/               受约束文件读取、补丁写入；路径与大小校验
  workspace/           Git 检查、基线、隔离 worktree、差异和应用检查
  persistence/         SQLite、迁移、事务、事件仓储及恢复
  transport/           HTTP/WS、认证、快照/事件分发和静态资源
  runtime/             启动、健康、任务调度、关闭与崩溃恢复
  integrations/        后续外部 CLI 适配器；M1 不调用私有凭据
  impact/ verify/ stats/  后续能力；M1 不提供空壳路由
web/src/
  app/ router/ stores/ views/ components/ composables/ styles/
docs/adr/              决策与替代方案；docs/36 为总体计划
```

依赖方向：`transport → application → domain`；`application →` 抽象端口，`persistence/harness/workspace` 实现端口；`contracts` 可被前后端引用但不引用运行时；前端只通过契约客户端访问服务。Node 和浏览器分别编译，边界检查禁止反向依赖。外部 CLI 若以后接入，其权限、日志和能力单独声明，不假装与自有工具相同。

M1 流程：用户选择本地 Git 仓库及已配置 provider → 输入目标、确认发送范围 → 服务记录基线并建立受管理 worktree → 单 worker 使用自有模型循环和有限文件工具 → 持久化进度 → 停止后查看差异 → 用户显式选择应用；应用前再次校验目标工作树、基线和冲突。无 shell、自动测试、自动提交、自动合并、后台常驻或静默网络请求。用户原工作区已有未提交内容时拒绝应用并说明原因，不覆盖或清理；worktree 及产物保留，用户可查看。

## 2. 契约设计

以下是 **Zod 的规范形状**，用声明表表达而非实现代码。所有输入限制长度、枚举、格式并拒绝未知字段；输出允许附加非关键字段，客户端忽略不认识的输出字段，但未知事件类型触发安全降级与快照重取。所有时间为 UTC ISO 8601，ID 为服务端 UUID，版本、序号为非负安全整数。TS 类型从 Zod 推导，构建生成 Draft 2020-12 JSON Schema；不从 TS 类型反推第二套规范。协议主版本不兼容时拒绝连接；次版本仅新增可忽略字段和事件。schema 导出及兼容性比较进入 CI，生成物用于发布包，不要求提交 Git。

### 2.1 Task

| 字段 | Zod 形状 / 约束 | 说明 |
|---|---|---|
| id, workspaceId | UUID string | 创建后不可变；workspace 指向已注册本地仓库 |
| title | string，1–200 | 展示名称 |
| instruction | string，1–32,000 | 用户原始任务；敏感内容按留存策略处理 |
| state | enum `queued / preparing / running / awaiting_review / completed / failed / cancelled / interrupted` | 服务端权威状态 |
| stateVersion | integer ≥ 1 | 每次状态变更递增，写操作用于乐观并发 |
| baseCommit | 40 或 64 位小写 hex，创建时可为 null | worktree 建立后冻结；支持 Git 对象格式 |
| workerId | UUID 或 null | M1 最多一个；后续多 worker 用关联表 |
| createdAt, updatedAt | UTC datetime | 时间戳不作为排序或并发凭据 |
| result | null 或对象 `{summary: string≤8000, outcome: proposed/no_changes, patchId: UUID|null}` | 完成提案不是用户验收 |
| failure | null 或 `{code: string≤64, message: string≤2000, retryable: boolean}` | 不含密钥或堆栈 |

状态转移：`queued → preparing → running → awaiting_review → completed`；执行前后任何非终态均可在停止执行并确认停止后进入 `cancelled`；异常进入 `failed`；重启后不能证明仍在运行的任务进入 `interrupted`。`awaiting_review` 可由用户标记完成或取消；应用失败保持待审并记录事件。终态不可复活，重试创建新 Task 并引用原任务。`completed` 表示用户接受结果，不表示测试通过。`stateVersion` 仅随状态更改递增；其他快照变化由事件游标追踪。

### 2.2 Worker

| 字段 | Zod 形状 / 约束 | 说明 |
|---|---|---|
| id, taskId | UUID string | 每个运行实例独立身份 |
| name | string，1–80 | 真实配置名，无伪造人格对白 |
| kind | enum `native / external_cli` | M1 仅 native |
| providerId, modelId | string，1–128 | 用户显式选择；不包含 key |
| state | enum `created / starting / running / stopping / stopped / failed / interrupted` | 生命周期独立于 Task |
| currentAction | string≤500 或 null | 来自真实工具事件；未知为 null |
| startedAt, endedAt | UTC datetime 或 null | 运行计时依据 |
| usage | null 或 `{inputTokens: integer≥0|null, outputTokens: integer≥0|null, costMicros: integer≥0|null, currency: string长度3|null, source: reported/estimated/unknown}` | 无来源不估算；金额以微单位整数保存 |
| error | 同 Task failure 或 null | 不暴露密钥 |

### 2.3 Event

公共 envelope：`protocolVersion`（主次版本字符串）、`eventId` UUID、`taskId` UUID、`workerId` UUID 或 null、`seq` 正整数（**每任务持久化单调连续**）、`occurredAt` UTC、`type` 判别符、`payload` 对应对象。事务内先变更状态并追加事件，提交后才广播；重试通过 eventId 去重。所有消息体上限 256 KiB，单条文本按工具策略截断并标明 truncated。

| type | payload 的 Zod 形状 |
|---|---|
| `task.state_changed` | `{from: TaskState, to: TaskState, stateVersion: integer≥1, reason: string≤1000|null}` |
| `worker.state_changed` | `{from: WorkerState, to: WorkerState, action: string≤500|null}` |
| `message.created` | `{messageId: UUID, role: user/assistant, text: string≤32000, redacted: boolean}`；仅按留存策略保存 |
| `tool.started` / `tool.finished` | `{callId: UUID, tool: read_file/apply_patch, path: 相对路径或 null, outcome: pending/ok/error, detail: string≤2000|null}`；禁止输出文件内容及密钥 |
| `patch.ready` | `{patchId: UUID, baseCommit: hex, filesChanged: integer≥0}` |
| `usage.updated` | Worker usage 对象；未知值为 null |
| `error.raised` | `{code: string≤64, message: string≤2000, retryable: boolean}` |

创建请求不允许提交 state、seq、时间或 provider 秘密。路径必须是规范化仓库相对路径；解析软链接后验证仍在受管理 worktree 内。模型输入可包含仓库内容，因此界面必须说明传输目标与范围；限制文件大小、总上下文及轮次，遇限停止并呈现原因。工具返回的仓库内容按不可信数据处理，不能改变工具权限或系统指令。

## 3. 通信协议

M1 只监听 `127.0.0.1` 随机端口；同源提供 SPA 与 API，不开启跨源访问。启动器生成一次性高熵 bootstrap 凭据，通过 URL fragment 交给本地浏览器、从 fragment 清除后以同源 POST 换取短期 `HttpOnly; SameSite=Strict` 会话 cookie；token 不入查询串、日志或 Referrer。所有 API 要求会话，变更请求另需服务端签发的 CSRF token 和精确 Origin；验证 Host 为实际绑定地址和端口、防 DNS rebinding。WS 握手同样要求会话、精确 Origin 与 Host；禁止跨源 CORS，静态资源 CSP 禁止外部脚本。CLI 使用独立随机 bearer 凭据及本机权限受限的发现文件，CLI 请求无 Origin 时仅允许 bearer，不能沿用浏览器 cookie。`/health` 仅公开最小状态，不暴露路径、任务和凭据；绑定后响应 `starting`，初始化后 `ready`，失败为 `degraded`，以 `ready` 为操作前提。

JSON 响应统一 `{data, requestId}`；错误统一 `{error:{code,message,details?,retryable},requestId}`。无认证 401、禁止来源 403、缺失 404、状态冲突 409、过大 413、校验 422、未就绪 503；错误不包含敏感上下文。POST 创建与应用要求 `Idempotency-Key`，按会话、路由和请求摘要持久去重；同键不同体返回 409，过期窗口 24 小时。所有状态改变请求要求 `expectedStateVersion`，冲突返回当前版本供刷新。

| 方法 / 路径 | 用途 | 阶段 |
|---|---|---|
| GET `/health` | 最小启动/就绪状态 | M1 |
| POST `/api/v1/auth/bootstrap` | 一次性换会话及 CSRF token | M1 |
| GET `/api/v1/config/capabilities` | provider 可用性及能力，不返回密钥 | M1 |
| POST `/api/v1/workspaces` | 注册显式选择的绝对仓库路径并检查 Git | M1 |
| GET `/api/v1/workspaces` | 已注册仓库 | M1 |
| POST `/api/v1/tasks` | 任务创建、基线准备并入队 | M1 |
| GET `/api/v1/tasks?cursor=&limit=` | 分页列表，稳定游标 | M1 |
| GET `/api/v1/tasks/:id` | Task、Worker、快照对应的 `lastSeq` | M1 |
| GET `/api/v1/tasks/:id/events?after=&limit=` | 持久事件重放；超出保留返回 410 | M1 |
| GET `/api/v1/tasks/:id/diff` | 受限大小的差异与基线、目标状态 | M1 |
| POST `/api/v1/tasks/:id/cancel` | 请求停止，确认停止后才终态 | M1 |
| POST `/api/v1/tasks/:id/apply` | 显式应用，携带 patchId、基线和 expectedStateVersion；目标检查与应用串行化 | M1 |
| POST `/api/v1/tasks/:id/accept` | 用户接受无变更或已应用结果；只变更验收状态 | M1 |
| POST `/api/v1/tasks/:id/retry` | 从已终止任务创建新任务，返回新 ID | M2 |
| POST `/api/v1/impact`、GET `/api/v1/impact/:id` | 发起与读取候选影响报告 | M2 |
| POST `/api/v1/reviews`、GET `/api/v1/reviews/:id` | 显式发起、读取独立 review | M3 |
| GET `/api/v1/stats` | 有来源的聚合及覆盖范围 | M3 |

WebSocket 为 `/ws/v1/tasks/:id`，仅推送已提交事件。首帧客户端发 `{type:"subscribe", protocolVersion:"1.0", afterSeq:N}`；服务端答 `{type:"subscribed", taskId, lastSeq}` 后按序发送 `{type:"event", event: Event}`；发送 `{type:"resync_required", reason, earliestSeq}` 表示游标过期或缓冲溢出。`ping/pong` 负责存活，关闭时使用标准关闭码且不泄漏内部信息。订阅时先在同一写入串行边界登记实时缓冲并捕获高水位 H，再重放 `(afterSeq,H]`，随后按序发送缓冲中 `>H` 的事件；按 seq 去重，任何缺口暂停应用并重取快照。快照与 lastSeq 来自同一读取事务，确保没有快照/订阅竞态。重连指数退避并附最后连续 seq；事件已裁剪时先取快照再订阅。每连接有消息数/字节上限，慢客户端断开并 resync；不得无限排队。

## 4. 存储设计

SQLite 位于用户显式选定的数据目录；部署时不得把凭据写入数据库。启用 foreign_keys、WAL、busy timeout；单服务持有写锁，版本化迁移以 `PRAGMA user_version` 管理，迁移前先备份并核对，失败停止启动，不自动丢库。数据库及 worktree 使用系统用户权限限制；SQLite 不是加密或进程隔离。以下 `TEXT/INTEGER` 为 SQLite 类型，时间统一 UTC 字符串；外键默认 RESTRICT，删除采用显式归档和用户确认，不级联删除工作成果。

| 表 | 主要列与约束 |
|---|---|
| `workspaces` | `id TEXT PK`, `canonical_path TEXT NOT NULL UNIQUE`, `git_common_dir TEXT NOT NULL`, `created_at TEXT NOT NULL` |
| `tasks` | `id TEXT PK`, `workspace_id TEXT NOT NULL FK`, `title TEXT NOT NULL`, `instruction TEXT NOT NULL`, `state TEXT NOT NULL CHECK(状态枚举)`, `state_version INTEGER NOT NULL CHECK(>=1)`, `base_commit TEXT NULL`, `worker_id TEXT NULL`, `result_json TEXT NULL`, `failure_json TEXT NULL`, `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL` |
| `workers` | `id TEXT PK`, `task_id TEXT NOT NULL FK`, `name TEXT NOT NULL`, `kind TEXT NOT NULL`, `provider_id TEXT NOT NULL`, `model_id TEXT NOT NULL`, `state TEXT NOT NULL CHECK(状态枚举)`, `current_action TEXT NULL`, `usage_json TEXT NULL`, `error_json TEXT NULL`, `started_at TEXT NULL`, `ended_at TEXT NULL`, `UNIQUE(task_id)`（M1） |
| `task_sequences` | `task_id TEXT PK FK`, `next_seq INTEGER NOT NULL CHECK(>=1)`；事务内分配，回滚不产生可见缺口 |
| `events` | `task_id TEXT NOT NULL FK`, `seq INTEGER NOT NULL`, `event_id TEXT NOT NULL UNIQUE`, `worker_id TEXT NULL FK`, `type TEXT NOT NULL`, `payload_json TEXT NOT NULL`, `occurred_at TEXT NOT NULL`, `PRIMARY KEY(task_id,seq)` |
| `patches` | `id TEXT PK`, `task_id TEXT NOT NULL FK`, `base_commit TEXT NOT NULL`, `worktree_path TEXT NOT NULL UNIQUE`, `diff_hash TEXT NOT NULL`, `status TEXT NOT NULL`（ready/applied/stale）, `created_at TEXT NOT NULL`, `applied_at TEXT NULL`；保留工作区而非把大文件塞进 DB |
| `idempotency_keys` | `principal_id TEXT`, `route TEXT`, `key TEXT`, `request_hash TEXT NOT NULL`, `response_json TEXT NOT NULL`, `expires_at TEXT NOT NULL`, 联合主键 `(principal_id,route,key)` |
| `audit` | `id TEXT PK`, `task_id TEXT NULL FK`, `action TEXT NOT NULL`, `outcome TEXT NOT NULL`, `metadata_json TEXT NOT NULL`, `created_at TEXT NOT NULL`；不存凭据与文件正文 |

索引：`tasks(workspace_id,created_at,id)`、`tasks(state,updated_at)`、`workers(task_id)`（唯一约束已建）、`events(task_id,seq)`（主键已建）、`patches(task_id,created_at)`、`idempotency_keys(expires_at)`、`audit(task_id,created_at)`。JSON 在写入和读出均用 Zod 验证；关联 `tasks.worker_id` 由事务验证归属，避免循环外键迁移复杂度。M2 以版本化迁移取消 `UNIQUE(task_id)`，增加显式任务分配和 worktree 所有权；M3 的 review、finding、usage 表在定义契约后迁移，不能用通用事件 JSON 替代可查询事实。

恢复：启动时检查受管理 worktree 与数据库引用，不删除任何不明目录；不能确认仍运行的任务标记 interrupted 并记录事件，人工决定重试。事件及正文保留策略由用户配置，裁剪前建立快照和最早可重放序号；删除历史不删除 worktree。数据库备份使用 SQLite 一致性备份机制，不复制正在写入的单个 db 文件冒充完整备份。

## 5. 前端组件树

```text
App
├─ BootstrapGate（连接、认证、starting / degraded / 重试）
└─ AppShell
   ├─ Sidebar（任务、工作区、设置）
   ├─ ConnectionStatus（在线 / 重连 / 事件缺口）
   └─ RouterView
      ├─ TaskListView → TaskList / TaskRow / EmptyState / NewTaskDialog
      │  └─ WorkspacePicker / ProviderSelector / DataEgressNotice
      ├─ TaskDetailView
      │  ├─ TaskHeader（状态、取消、重试）
      │  ├─ WorkerCard（名字、模型、真实动作、用量或未知）
      │  ├─ ActivityTimeline（有来源的事件与用户消息）
      │  ├─ DiffPanel → FileDiff / TruncationNotice
      │  └─ ApplyDialog（基线、冲突与明确应用）/ AcceptResult
      └─ SettingsView（数据目录、provider 配置说明、保留策略）
```

Pinia 拆 `connection`、`workspaces`、`tasks`；任务快照和最后连续 seq 同步更新，WS 只经协议客户端进入 store；视图不直接持有 socket。深浅主题采用中性背景、清楚的语义状态文字与 focus-visible；键盘可达、屏幕阅读器状态播报、缩放和 reduced-motion 均为验收项。对话只展示真实模型内容，气泡不伪造心声；长输出分批渲染且限制 DOM 数量。M2 增加多 worker 列表与影响候选，M3 增加 review 和统计视图，均复用现有导航和协议。

## 6. 实施顺序（M1 → M2 → M3）

| 阶段 | 交付与退出门槛 | 顺序理由 |
|---|---|---|
| M1：单任务闭环 | 自有 harness、一个明确配置的官方 API provider、Git worktree、真实事件、浏览器创建/查看/取消/审阅/显式应用；满足第 7 节验收 | 先证明真实任务执行、可观察性、数据边界和恢复；不依赖外部 CLI 或多模型 |
| M2：可靠并行与影响候选 | 用户指定多个子任务和 worker；每个 worktree 独立，展示差异和冲突；TS/JS 静态依赖影响报告附依据及覆盖限制；显式合并 | 在可重放单 worker 基础上引入隔离与冲突，先有可解释结果再扩语言 |
| M3：验证与辅助层 | 独立 reviewer、带证据的 findings 和不完整状态；显式选择 provider、发送范围与费用；有来源的用量统计；可选本地 Wrapped | 建立在稳定任务、证据和隐私边界之上；人工判定，不能把共识当正确性证明 |

M1 成功标准：从全新配置到真实 provider 完成一个小型 Git 仓库任务，用户在界面看到真实事件、检查差异并明确应用；重启、断网、取消和冲突不丢失原工作。此为交付验收场景，不预设开发者代用户运行测试；实际测试由明确指定的测试者执行。若 API 不可用，必须报告阻塞，不用假数据宣称闭环完成。

## 7. M1 可执行任务清单（带验收标准）

每项先决依赖按编号顺序；验收是可供指定测试者执行的观察条件，源码审查不等于运行通过。

1. **M1-01 盘点和迁移设计**：审计现有 CLI、agent、guard、shell、state、worktree 的入口、副作用和数据格式，记录保留/替换/兼容策略及 ADR。**验收**：每个现有模块有去向和数据迁移结论；旧用户数据不被覆盖；Node 基线、依赖和平台明确。
2. **M1-02 契约与边界**：落实 Task/Worker/Event 及请求、错误、配置 schema，建立前后端独立编译和 import 边界。**验收**：类型和 JSON Schema 均来自 Zod；非法枚举、超限、未知输入字段和不兼容主版本被拒绝；已发布输出的新增字段不破坏旧客户端。
3. **M1-03 存储与迁移**：实现第 4 节 M1 表、索引、版本迁移和一致备份。**验收**：全新库和旧版本库可升级；中断迁移后不产生半版本；事务失败时状态和事件均未提交；恢复不删除用户资产。
4. **M1-04 服务启动与认证**：实现绑定、health、bootstrap、会话、CSRF、Host/Origin 检查与请求限额。**验收**：starting/ready/degraded 可区分；恶意跨源页面、伪造 Host、缺凭据及跨源 WS 被拒绝；token 不出现在 URL 查询、访问日志和错误中。
5. **M1-05 仓库与 worktree**：验证 Git 仓库及基线，建立受管理 worktree，限制规范路径与符号链接，记录归属。**验收**：路径穿越和越界符号链接被拒；原工作区不受写入影响；非 Git 仓库给出可操作错误；进程意外退出后目录仍可找回。
6. **M1-06 单 worker 自有 harness**：实现用户选择的一个官方 API provider、消息循环及只读/补丁文件工具；凭据来自环境，不接收第三方私有 OAuth。**验收**：真实请求可完成工具调用并形成差异；无 shell 工具或任意网络工具；超轮次、文件大小和 provider 失败均停止并呈现真实原因；日志不含密钥。
7. **M1-07 任务与取消状态机**：实现创建、运行、取消、失败、重启恢复、用户接受以及乐观并发。**验收**：非法转移被拒；重复创建键只产生一个任务；取消后无继续写入且才进入 cancelled；服务重启中断任务呈 interrupted；同版本并发更新只成功一次。
8. **M1-08 实时流与恢复**：实现持久 seq、事务后广播、订阅高水位、重放和背压。**验收**：断线期间产生的事件重连后顺序完整、无重复展示；快照与订阅交界无遗漏；过期游标或缓冲溢出触发快照重同步。
9. **M1-09 差异与应用**：显示基线、逐文件差异、截断和目标状态，用户明确应用；应用前重新验证补丁哈希及目标。**验收**：原仓库脏、HEAD 变化、补丁变化或冲突时拒绝并保留产物；同键重复提交不重复应用；失败不出现部分应用或声称完成。
10. **M1-10 工作台**：完成组件树中的任务列表、创建、详情、实时状态、差异、取消和应用。**验收**：无假进度、伪造对白或零成本；断线、空、错误和未知均可见；键盘完成主要路径，深浅主题对比及减少动效得到实际检查。
11. **M1-11 发布与操作文档**：记录安装、Node/Git/provider 前置、权限与数据流、配置、启动、退出、恢复和保留策略。**验收**：干净环境按文档可找到真实入口；网络传输、worktree 非沙箱、已知限制清楚；无秘密、测试仓库或个人数据进入发布包。
12. **M1-12 端到端验收交接**：按第 6 节场景准备可复现步骤和证据表，交指定测试者执行。**验收**：记录平台、版本、真实 provider、任务、事件、diff、应用前后 Git 状态及异常结果；未执行项明确标为未测，不用构建或截图替代真实运行证据。

## 8. 我建议砍掉的东西

- 从 M1–M3 路线砍掉名人仿冒、人格市场、薪资/晋升、排行榜、赛季、自动社交、TTS、3D 星系和 25 个噱头；它们没有证明对核心任务有必要。
- 砍掉私有 OAuth 抓取、订阅号池、自动路由/静默回退、未经确认的后台上传和自动合并。
- 砍掉多语言完整影响分析、按多数票自动放行、虚构完成率及根据未知数据生成价格；保留有边界的候选报告、证据与未知状态。
- 桌面壳、跨机器集群、插件市场、复杂工作流画布和广泛历史日志导入不进入本三阶段承诺；只有核心闭环有真实使用证据后重新立项。
