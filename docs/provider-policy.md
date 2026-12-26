# Shift 第三方模型服务商准入规范 / Third-party model provider policy

[中文](#中文) · [English](#english)

## 中文

### 1. 接入范围

| 级别 | 用户体验 | 维护者决定 |
|---|---|---|
| 自定义端点 | 用户自行填写端点、密钥来源和模型 | 通用兼容能力。Shift 不替第三方担保。 |
| 目录展示 | 用户能搜索到服务商 | 公共元数据只用于发现。不得据此读取环境密钥、自动选路或授予推荐位。 |
| 显式启用的预设 | 可识别变量名。须由用户明确选择该连接或保存为默认后才可接收任务 | 须满足下列准入要求。仅设置环境变量不构成同意。 |
| 自动候选或推荐展示 | 自动选路和界面推荐分别审批 | 维护者独立评估用户需求、可靠性、成本及数据治理。另开提案，披露利益冲突，记录依据和撤销条件。 |

适用于所有厂商和社区提交。已有预设按同一尺度复查。既往合并、赞助或市场投入不产生排序权。

### 2. 内置预设的合并条件

1. **主体和关系。** 提交者披露雇佣、代理、赞助、返利或其他利益。提供运营实体、司法辖区、官方域名、支持与安全联系渠道，以及条款、隐私政策和计费规则的稳定链接。
2. **来源与换路。** 列出默认模型 ID、开发者、版本或别名、实际托管方或可选上游清单、供应方式、合法供应依据和限制。披露中间商、卖家可见范围、量化、地区、重试、跨供应商及跨模型回退。说明用户怎样限定范围并核验实际结果。无法满足已选限制时须报错，禁止静默换模型或放宽隐私条件。
3. **数据处理。** 分别列出网关、上游和卖家对提示词、代码、工具输出、响应和元数据的可见性、日志、期限、训练用途、删除渠道、跨境处理及例外。区分默认设置与可选设置、普通推理与批处理、网关证明与上游保证。公开禁止发送机密信息的服务只可评估非敏感用途，须在发送前清楚提示并限制为显式选择。
4. **凭据与网络。** 使用指定 HTTPS API 根地址和专用环境变量。仅将凭据送至核准来源，拒绝跨源重定向，禁止自动扫描相似变量或把真实密钥写入仓库、日志、截图和测试。不得新增非必要遥测、归因头、推广码、跟踪参数或额外联网。协议必需的特殊请求头需提供文档和最小化测试，另行审查。
5. **选择和展示。** 保留用户明确选择及有效的已保存默认。多密钥、顺序变化、重启和已有连接均须测试。服务商不得自行设置排名、修改常用列表或挤占默认位置。共享选择逻辑由维护者单独变更。
6. **兼容性。** 按目标协议验证目录与鉴权、默认 ID、流式输出、分片工具参数、工具回传后的下一轮、结束标记、用量或缺失处理、取消和断流。覆盖 400、401/403、429 和 5xx、重试上限、错误脱敏和目录回退。公开目录或普通聊天成功不足以证明代理任务可用。
7. **证据。** 提供可离线复现的自动测试和一份基于合成仓库的脱敏真实运行记录，列明提交、系统、Node 版本、命令、配置、请求与返回模型、上游可见信息、工具往返、结果、未测范围。只读即可验证读取工具，写入能力需单独验证。维护者应能复核。常规 CI 不使用真实密钥或付费接口。
8. **发布与复查。** 双语文档一致，区分未发布版本和已发布版本。更新基线并保留既有测试，最新提交须通过项目 CI。提交者说明维护联系人。域名、运营主体、上游、留存或回退规则变化时重评，必要时暂停自动使用、降级至自定义或移除预设，并告知受影响用户。

### 3. 代码约定

新增环境预设写入 [provider-presets.ts](../src/server/provider-presets.ts) 的 `ENV_PROVIDER_PRESETS`，使用规范化后的 API 根地址。桌面凭据提示需另行核对 [provider-directory.ts](../src/server/provider-directory.ts) 的精确映射。禁止在服务商 PR 中修改 `automaticOrder` 或 `POPULAR_PROVIDER_ORDER`。默认只允许显式选择。审查自动选路时，须测试旧库、唯一候选、协议名、改名、账户组和失效的默认选择。

### 4. 提交清单

- [ ] 申请级别、维护联系人、商业关系及全部链接已列出。
- [ ] 已提供默认路由、允许的上游、隐私矩阵、限制失效时的行为与示例。
- [ ] 无推广改动，密钥作用域、共同配置多个服务商及升级兼容性已有测试。
- [ ] 已附独立的离线测试、脱敏真实运行证据、双语文档和最新 CI 结果。

## English

### 1. Integration levels

| Level | User experience | Maintainer decision |
|---|---|---|
| Custom endpoint | Users supply a URL, credential source and model. | Generic compatibility carries no endorsement. |
| Directory listing | Users can find the service in search. | Public metadata grants no right to read environment secrets, route tasks or promote a service. |
| Explicit opt-in preset | Shift may suggest a variable name. Only an explicit connection choice or a user-saved default may route tasks there. | Meet the requirements below. An environment variable alone does not establish consent. |
| Automatic selection or featured placement | Routing eligibility and UI placement are separate decisions. | Maintainers review demand, reliability, cost and data handling in a separate proposal. Record conflicts, rationale and removal criteria. |

Apply the same criteria to vendor and community submissions. Review existing presets against the same standard. Previous merges, sponsorship and marketing spend confer no ranking rights.

### 2. Requirements for built-in presets

1. **Operator and interests.** Disclose employment, representation, sponsorship, commissions and other interests. Identify the operator, jurisdiction, official domains, support and security contacts. Link stable terms, privacy and billing pages.
2. **Provenance and routing.** Identify the default model ID, developer, version or alias, actual host or eligible upstreams, supply arrangement, basis for authorized access and limitations. Document intermediaries, seller visibility, quantization, regions, retries and fallback across hosts or models. Explain how users constrain and verify routing. Fail closed if a required limit cannot be met. Never silently switch models or weaken a privacy requirement.
3. **Data handling.** For the gateway, providers and sellers, distinguish visibility, logging, retention, training, deletion, processing locations and exceptions for prompts, code, tool output, responses and metadata. Separate defaults from options, realtime from batch, and gateway attestation from upstream guarantees. Where confidential data is excluded, consider only explicitly selected, non-sensitive use with clear notice before transmission.
4. **Credentials and network.** Use a dedicated variable and approved HTTPS API root. Scope credentials to the approved origin, reject cross-origin redirects and avoid fuzzy variable matching. Keep real keys out of source, logs, screenshots and tests. Do not add unnecessary telemetry, attribution headers, referral codes, tracking parameters or extra requests. Document protocol-required exceptions and submit focused tests for separate review.
5. **Selection and visibility.** Respect explicit choices and valid saved defaults. Test multiple keys, reversed order, restarts and existing connections. Contributors may not grant themselves ranking, a featured slot or default status. Maintainers review changes to shared selection logic separately.
6. **Compatibility.** For the target protocol, test discovery and authentication, the default ID, streaming, fragmented tool arguments, the follow-up tool result, completion, usage or its absence, cancellation and interrupted streams. Cover 400, 401/403, 429 and 5xx responses, bounded retries, redaction and catalog fallback. A public listing or a single text response cannot establish agent compatibility.
7. **Evidence.** Supply reproducible offline tests and a redacted live run on a synthetic repository. Include commit, OS, Node version, commands, configuration, requested and returned IDs, observable upstream details, a tool round trip, outcome and untested scope. Read-only runs can demonstrate reads. Verify any write claims separately. Keep evidence reviewable and paid requests and real keys out of regular CI.
8. **Release and review.** Keep English and Chinese guidance aligned and distinguish unreleased builds from tagged releases. Refresh the base, preserve existing tests and pass project CI on the latest revision. Name a maintenance contact. Reassess domain, operator, upstream, retention or fallback changes. Suspend automatic use, revert to custom access or remove the preset as needed and notify affected users.

### 3. Implementation

Add environment presets to `ENV_PROVIDER_PRESETS` in [provider-presets.ts](../src/server/provider-presets.ts) using a normalized API root. Check the exact desktop credential mapping separately in [provider-directory.ts](../src/server/provider-directory.ts). Leave `automaticOrder` and `POPULAR_PROVIDER_ORDER` unchanged in provider PRs. New presets require explicit selection by default. Routing changes need coverage for existing databases, single candidates, protocol names, renamed profiles, failover groups and unavailable saved choices.

### 4. Submission checklist

- [ ] Requested level, maintainer contact, commercial interests and policy links supplied.
- [ ] Default route, eligible providers, privacy matrix, failure behavior and examples documented.
- [ ] No promotional changes. Tests cover credential scope, mixed providers and existing installations.
- [ ] Offline tests, redacted live evidence, bilingual documentation and current CI results supplied.
