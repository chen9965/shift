# 28 · 统一订阅管理 + 智能模型路由系统（架构设计）

> shift 桌面 AI agent harness 的多订阅统一管理与智能路由子系统。
> 状态：设计稿 v1.0

---

## 0. 总览

```
┌─────────────────────────────────────────────────────────────────────┐
│                          shift Desktop App                          │
│                                                                     │
│  ┌──────────┐   ┌──────────────┐   ┌──────────────────────────────┐ │
│  │ Agent /  │──▶│  Router      │──▶│ Provider Adapter Layer       │ │
│  │ Task     │   │  (决策引擎)   │   │ (Claude/OpenAI/Gemini/Ollama)│ │
│  └──────────┘   └──────┬───────┘   └──────────────────────────────┘ │
│                        │                                            │
│        ┌───────────────┼─────────────────┐                          │
│        ▼               ▼                 ▼                          │
│  ┌───────────┐  ┌──────────────┐  ┌────────────────┐                │
│  │ Quota     │  │ Cost Ledger  │  │ Key Vault      │                │
│  │ Tracker   │  │ (成本账本)    │  │ (密钥保险箱)    │                │
│  └───────────┘  └──────────────┘  └────────────────┘                │
│                                                                     │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │ Config Store (订阅注册/路由策略/预算) — 本地 SQLite + 加密      │   │
│  └──────────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────┘
```

核心原则：

1. **本地优先**：一切配置、密钥、账本都存在本地；代码默认不出本机，只有用户显式把任务发往云端模型时才出网。
2. **配额是一等公民**：订阅剩余量实时追踪，路由决策直接消费配额信号。
3. **可降级可熔断**：任何 provider 失败/超额/降速都有确定的回退链与熔断状态机。
4. **跑之前能算账**：每个任务先给出成本预估，用户确认后才真正扣费。

---

## 1. 订阅注册流程（Onboarding）

### 1.1 首次启动 UI 流程

```
启动 shift
   │
   ▼
┌─────────────────────────────────────────┐
│ Step 1 · 欢迎页                          │
│  "检测到以下本地 AI 工具，一键导入？"      │
│  [✓] Claude Code  (claude)  ~/.claude    │
│  [✓] Codex CLI    (codex)   ~/.codex     │
│  [ ] Gemini CLI   (gemini)  ~/.gemini    │
│  [✓] Ollama       127.0.0.1:11434        │
│  [ 导入所选 ]  [ 跳过 ]                   │
└─────────────────────────────────────────┘
   │
   ▼
┌─────────────────────────────────────────┐
│ Step 2 · 订阅确认                        │
│  Claude Pro  — 已登录OAuth，额度：45h/日 │
│  ChatGPT Plus — 检测到 session cookie   │
│  Gemini Free  — API key: AIza...4f2c    │
│  Ollama       — 本地 3 个模型，免费      │
│  为每个订阅选择【计划档位】(plan tier):   │
│  ▸ Pro / Plus / Free / API-PayLocal     │
│  [ 保存 ]                                │
└─────────────────────────────────────────┘
   │
   ▼
┌─────────────────────────────────────────┐
│ Step 3 · 手动补充（可选）                 │
│  [+ 添加 OpenAI API key]                │
│  [+ 添加 Anthropic API key]             │
│  [+ 添加 DeepSeek API key]              │
│  [+ 添加自定义 OpenAI 兼容端点]          │
│  [+ 添加号池 (key 池, 轮询)]             │
│  输入 key → [验证] → 显示账号信息/配额     │
└─────────────────────────────────────────┘
   │
   ▼
┌─────────────────────────────────────────┐
│ Step 4 · 预算与策略                      │
│  月预算上限: [ $____ ] (0 = 不限)        │
│  默认路由策略: ◉省钱 ◉速度 ◉质量 ◉均衡  │
│  高危操作确认级别: ◉宽松 ◉标准 ◉严格     │
└─────────────────────────────────────────┘
   │
   ▼
完成 → 主界面（右上角常驻配额仪表盘）
```

### 1.2 自动检测实现

```ts
// ProviderDetector.ts
interface DetectTarget {
  id: string;                 // 'claude-code' | 'codex' | 'gemini' | 'ollama' | 'lmstudio'
  paths: string[];            // 配置目录候选（跨平台）
  envKeys: string[];          // 环境变量候选 ANTHROPIC_API_KEY / OPENAI_API_KEY / GEMINI_API_KEY
  kind: 'config-dir' | 'http-ping' | 'env';
}

async function detect(): Promise<DetectedSource[]> {
  const out: DetectedSource[] = [];
  for (const t of TARGETS) {
    switch (t.kind) {
      case 'config-dir':
        for (const p of t.paths) {
          if (await exists(p)) out.push(await parseAuthSource(t.id, p)); // 读本机 OAuth 凭据/会话文件，仅本地
        }
        break;
      case 'http-ping':
        if (await httpPing(t.id)) out.push(await listLocalModels(t.id));
        break;
      case 'env':
        for (const k of t.envKeys) if (process.env[k]) out.push({ id: t.id, from: k });
        break;
    }
  }
  return out;
}
```

- **Claude Code**：读 `~/.claude` 下 OAuth 凭据文件（只读，不复制），拿到已登录账号；提示用户导入其订阅额度。
- **Codex CLI**：读 `~/.codex/auth.json`。
- **Gemini CLI**：读 `~/.gemini/oauth_caches.json` 或 `GEMINI_API_KEY`。
- **Ollama / LM Studio**：HTTP ping `127.0.0.1:11434` / `127.0.0.1:1234`，拉 `/api/tags` 与 `/v1/models` 枚举本地模型。

### 1.3 API key 输入与验证

```ts
async function verifyKey(provider: ProviderId, key: string): Promise<VerifyResult> {
  // 1) 格式预校验（前缀 sk- / sk-ant- / AIza / 长度）
  // 2) 最小请求验证：列模型或发一个 1-token 请求
  //    OpenAI   → GET /v1/models
  //    Anthropic→ POST /v1/messages { max_tokens:1, model:'claude-3-5-haiku-...' }
  //    DeepSeek → GET /models
  // 3) 返回：账号可用性、余额（若接口支持）、速率限制头 (x-ratelimit-*)
  // 4) 通过 → 立即写入 Key Vault（加密），UI 显示掩码 sk-ant-...4f2c
}
```

验证失败的展示：区分「key 无效」「余额不足」「限流中」「网络错误」四种，分别给出对应 UI 提示，不笼统报错。

---

## 2. 智能路由引擎

### 2.1 架构

```
        TaskRequest
            │
   ┌────────▼─────────┐
   │ Task Classifier  │  本地启发式 + 轻量本地模型打标
   │ (任务分级)        │  → tier: flash | standard | frontier
   └────────┬─────────┘
            │
   ┌────────▼─────────┐
   │ Policy Engine    │  读用户策略 + 预算余量
   └────────┬─────────┘
            │
   ┌────────▼─────────┐     ┌──────────────────┐
   │ Candidate Filter │◀────│ Quota Tracker     │
   │ (可用性过滤)      │     │ (每订阅实时配额)   │
   └────────┬─────────┘     └──────────────────┘
            │
   ┌────────▼─────────┐
   │ Scorer & Pick    │  加权打分选主 + 组装回退链
   └────────┬─────────┘
            │
   ┌────────▼─────────┐     ┌──────────────────┐
   │ Executor         │◀───▶│ Circuit Breaker   │
   └────────┬─────────┘     └──────────────────┘
            │ 成功/失败/用量回写
            ▼
      Cost Ledger / Quota Tracker
```

### 2.2 路由策略

四维打分，权重由用户策略档位决定：

| 维度 | 含义 | 数据来源 |
|---|---|---|
| 成本 | 预估该次调用的美元成本 | Cost Ledger 价格表（token × 单价） |
| 速度 | 首 token 延迟 + 生成速率 | 最近 N 次实测 EWMA |
| 质量 | 任务-模型匹配度 | tier 匹配表 + 历史失败率 |
| 配额 | 订阅剩余量的健康度 | Quota Tracker |

策略档位权重：

```ts
const WEIGHTS: Record<PolicyMode, Weights> = {
  cost:      { cost: 0.55, speed: 0.10, quality: 0.20, quota: 0.15 },
  speed:     { cost: 0.10, speed: 0.45, quality: 0.25, quota: 0.20 },
  quality:   { cost: 0.05, speed: 0.10, quality: 0.65, quota: 0.20 },
  balanced:  { cost: 0.30, speed: 0.20, quality: 0.30, quota: 0.20 },
};
```

### 2.3 任务分级（tier 判定）

```ts
function classifyTask(req: TaskRequest): Tier {
  // 启发式信号（本地，零成本）：
  // - 文件数/代码行数、diff 大小
  // - 是否含"重构/架构/设计/迁移"等高危关键词
  // - 是否是补全/重命名/格式化/单测生成等机械任务
  // - 上下文长度（>100k token 需要 frontier 级）
  // - agent 循环深度（主规划 vs 子任务）
  if (req.kind === 'plan' || req.contextTokens > 100_000 || req.flags.architectural)
    return 'frontier';
  if (req.kind === 'completion' || req.kind === 'lint-fix' || req.kind === 'summary')
    return 'flash';
  return 'standard';
}
```

tier → 候选模型映射（示例，可在配置中覆盖）：

| tier | 订阅内首选 | API 备选 | 本地 |
|---|---|---|---|
| flash | claude-haiku (Pro), gpt-4o-mini (Plus), gemini-flash (Free) | deepseek-chat, gpt-4o-mini API | qwen2.5-coder:7b |
| standard | claude-sonnet (Pro), gpt-4o (Plus), gemini-pro (Free) | claude API, deepseek-v3 | qwen2.5-coder:32b |
| frontier | claude-opus (Pro 配额窗口内) | claude-opus API, o1 | (无) |

### 2.4 配额追踪（Quota Tracker）

每订阅一个 QuotaAccount，双通道更新：

1. **主动探测**：可查询配额的 provider（Gemini API headers、OpenAI usage 接口）定期拉取。
2. **被动计数**：不可查询的（Claude Pro 窗口额度、ChatGPT Plus），按本地响应用量 + 官方公开额度规则累减，配合 429/限流信号校准。

```ts
interface QuotaAccount {
  subscriptionId: string;
  windows: {
    perMinute?:  { used: number; limit: number; resetsAt: number };
    perDay?:     { used: number; limit: number; resetsAt: number };
    per5hWindow?:{ used: number; limit: number; resetsAt: number }; // Claude Pro
  };
  health: 'green' | 'yellow' | 'red';   // >80% 用量黄，限流红
  last429At?: number;                    // 最近限流时间 → 指数退避
  ewmaLatencyMs: number;                 // 实测延迟
}
```

### 2.5 回退链（Fallback Chain）

```ts
function buildChain(candidates: Scored[]): RouteChain {
  // 原则：同 tier 优先降级，再跨 tier 降级；本地模型永远兜底
  // 1) 主选 = 得分最高
  // 2) 备选 = 同 tier 其他订阅 → API key → 跨 tier(标准→flash)
  // 3) 末位 = 本地 Ollama（离线也不断）
  return {
    primary: candidates[0],
    fallbacks: candidates.slice(1),
    localLastResort: localModelFor(tier),
  };
}
```

触发回退的条件：连接错误 / 5xx / 429 且退避超限 / 配额耗尽 / 响应质量门（如截断、格式错误重试 1 次后降级）。

### 2.6 熔断器（Circuit Breaker）

```
        ┌──────┐  失败率>50% (10次窗口)
        │closed│──────────────▶┌──────┐
        └──────┘◀──────────────│ open │ (30s 冷却)
   成功后回到 closed  │          └──┬───┘
                     │   冷却结束
                     ▼         放行 1 个探测请求
                ┌──────────┐
                │half-open │─── 成功 ─▶ closed
                │          │─── 失败 ─▶ open(冷却×2)
                └──────────┘
```

### 2.7 多 key 负载均衡（号池）

- 同一 provider 多 key：加权轮询（权重 = 剩余配额 × 健康 × 1/退避因子）。
- 429 或 key 无效 → 该 key 进入冷却（30s 起指数退避，上限 1h）。
- 支持「号池」抽象：N 个账号 = N 个 SubscriptionAccount，各自独立配额，路由器无差别对待。

### 2.8 路由算法伪代码

```pseudo
function route(req: TaskRequest, ctx: SessionCtx): RouteDecision

  tier      := classifyTask(req)
  estTokens := estimateTokens(req)             # 输入 tokens + 预估输出
  estCost   := estimateCost(req, tier)         # 按 token 单价表

  # ── 预算闸门 ──────────────────────────────
  if BUDGET.enabled and LEDGER.monthSpend() + estCost > BUDGET.monthlyLimit:
      # 只允许零成本路径：订阅配额内模型 + 本地模型
      candidates := filter(c => c.billing == 'subscription' or c.billing == 'local')
      if BUDGET.alertPolicy == 'ask':
          UI.confirm("本月预算将超支 $X，继续将只使用订阅/本地额度")
      if candidates.empty and BUDGET.hardStop:
          return BLOCK("预算已达上限，等待下月重置或手动提高限额")

  # ── 候选生成 ──────────────────────────────
  for sub in SUBSCRIPTIONS:
      for model in sub.modelsForTier(tier):
          if quota(sub).health == 'red' and not force:
              continue
          if BREAKER(model).state == 'open':
              continue
          score = W.cost    * costScore(model, estTokens, sub)
                + W.speed   * speedScore(sub.ewmaLatency, model)
                + W.quality * qualityScore(tier, model)
                + W.quota   * quotaScore(quota(sub))
          candidates.add({ sub, model, score, estCost(model) })

  if candidates.empty:
      return route(req.withTierDowngraded(), ctx)   # 降级重试
      # 或兜底： localModelFor(tier)

  candidates.sort(by score desc)

  # ── 决策输出：主选 + 回退链 + 成本预估 ────
  chain := buildChain(candidates)
  if ctx.mode == 'interactive' and chain.primary.estCost > CONFIRM_THRESHOLD:
      UI.show("预计花费 ≈ ${estCost}，模型 {name}，剩余额度 {x}%")  # 跑之前算账
      if not UI.confirm(): return ASK_MANUAL_PICK()

  return { chain, estTokens, estCost, tier }
```

执行期：

```pseudo
function execute(decision: RouteDecision, req: TaskRequest): Result
  for attempt, route in decision.chain:
      try:
          resp := ADAPTERS[route.sub.provider].call(req, route.model)
          LEDGER.record(route, resp.usage, actualCost)
          QUOTA[route.sub.id].consume(resp.usage)
          return resp
      except QuotaExhausted:   QUOTA[route.sub.id].markExhausted(); continue
      except RateLimited(e):   QUOTA[route.sub.id].backoff(e.retryAfter); continue
      except ServerError:      BREAKER(route.model).recordFailure(); continue
      except NetworkError:     continue
  return EXECUTE_LOCAL(req)    # 全链失败 → 本地兜底
```

---

## 3. 成本优化

### 3.1 分层路由省钱

- 机械任务（补全/重命名/摘要/单测）→ flash tier：成本约为 frontier 的 1/10–1/20。
- 大上下文阅读/检索类子任务 → 免费 Gemini Flash（1500 次/日）优先消耗。
- 主规划与复杂重构 → frontier tier，且优先走订阅（边际成本为 0）而非按量 API。
- **订阅优先原则**：同等质量下，先用包月额度（边际成本 0），API key 作为溢出通道。

### 3.2 月预算上限

```ts
interface BudgetConfig {
  monthlyLimitUSD: number;        // 0 = 不限
  hardStop: boolean;              // true = 超限即熔断所有计费调用
  alertPolicy: 'ask' | 'auto';    // 超限前确认 or 自动降级
  perTaskConfirmThresholdUSD: number;  // 单任务成本超此值需确认
}
```

Cost Ledger 按月聚合，超 80% 时状态栏变黄提醒，超 95% 时按 alertPolicy 行动。

### 3.3 跑之前成本预估

```ts
interface CostEstimate {
  model: string;             // 候选模型
  inputTokens: number;       // 上下文 + prompt 实测 token 数
  outputTokensEst: number;   // 按任务类型历史均值预估
  costUSD: number;           // 订阅内 = 0（消耗配额比例另显示）
  quotaPct: number;          // 将消耗当日配额百分比
}
```

UI 呈现：任务面板顶部一行 `预计 ≈ $0.12（gpt-4o）· 用 Claude Pro 则耗今日额度 8%`；长 agent 任务在每步循环前重估并在超阈值时暂停询问。

### 3.4 成本表

价格表内置 + 可编辑（JSON/SQLite），支持自定义端点单价；订阅内模型标记 `billing: 'subscription'`，只算配额不算钱。

---

## 4. 安全

### 4.1 密钥存储

- **Key Vault**：所有 API key / OAuth refresh token 用 OS 级安全存储（Windows DPAPI / macOS Keychain / Linux libsecret）包裹的 AES-256-GCM 加密后存本地 SQLite。进程内存中密钥仅在调用瞬间解密，调用后立即清零。
- OAuth（Claude/Codex/Gemini CLI 导入的凭据）：只读引用原文件路径，不复制明文；刷新 token 由各 CLI 自己管理，shift 只代理调用。
- 密钥永不出现在日志/遥测/错误堆栈（统一 redact：`sk-ant-...`→`sk-ant-<redacted>`）。
- 解锁方式：跟随系统用户（默认），可选应用级主密码二次包裹。

### 4.2 本地优先 / 数据不出本机

```ts
interface DataFlowPolicy {
  defaultEgress: 'local-first';
  allowCloud: boolean;              // 总开关；关闭 = 纯本地模式
  redactBeforeSend: {               // 云端调用前自动清理
    secrets: true;                  // .env 值、密钥模式
    systemPromptHeaders: false;
    telemetry: true;
  };
  cloudAllowlistProviders?: string[];  // 用户指定允许出网的 provider
}
```

- 纯本地模式：路由器只考虑 Ollama/LM Studio，UI 全部禁用云端项。
- 发送前的 secret 扫描：对 prompt 中匹配密钥/令牌模式的片段自动打码（可配置豁免）。
- 无遥测：默认零上报；诊断日志全部本地。

### 4.3 Agent 操作审核

操作分级：

| 级别 | 操作 | 默认确认策略 |
|---|---|---|
| 只读 | 读文件、grep、git status | 不确认 |
| 低危 | 写工作区内文件、运行测试 | 策略"宽松"不确认，"标准"批量确认一次 |
| 中危 | 安装依赖、git commit、修改 workspace 外文件 | 始终确认（diff 预览） |
| 高危 | 删除文件、push、执行 shell 命令（非白名单）、访问网络(非模型调用)、修改系统配置 | 始终确认，"严格"模式逐条确认并显示完整命令 |

```ts
interface ApprovalPolicy {
  level: 'relaxed' | 'standard' | 'strict';
  alwaysConfirm: OpClass[];          // ['network','delete','push','shell']
  allowlistCommands: string[];       // 预批准命令前缀
  sessionScope: string[];            // 允许 agent 写入的目录
}
```

- 所有云端模型调用前显示成本预估（见 3.3）本身也是审核的一部分。
- 审计日志：每次路由决策（选定模型/原因/成本）与每次需确认的操作落本地 `audit.log`，可在设置页回看。

---

## 5. 数据结构（TypeScript）

```ts
// ── 订阅与账号 ─────────────────────────────
type ProviderId = 'anthropic-sub' | 'openai-sub' | 'gemini-free'
                | 'anthropic-api' | 'openai-api' | 'deepseek-api'
                | 'openai-compatible' | 'ollama' | 'lmstudio';

type BillingKind = 'subscription' | 'api-pay' | 'free' | 'local';

interface Subscription {
  id: string;
  provider: ProviderId;
  label: string;                    // "Claude Pro #1"
  billing: BillingKind;
  plan: 'pro' | 'plus' | 'free' | 'api' | 'local';
  auth: {
    kind: 'oauth-ref' | 'api-key' | 'key-pool' | 'none';
    vaultRef?: string;              // Key Vault 引用（非明文）
    oauthPath?: string;             // 引用 CLI 的凭据文件
    poolRefs?: string[];
  };
  models: ModelEntry[];
  enabled: boolean;
}

interface ModelEntry {
  id: string;                       // 'claude-sonnet-4'
  tier: Tier;
  pricing: { inputPerMTok: number; outputPerMTok: number };
  maxContextTokens: number;
}

// ── 配额 ─────────────────────────────────
interface QuotaState {
  subId: string;
  windows: Record<WindowKind, { used: number; limit: number; resetsAt: number }>;
  health: 'green' | 'yellow' | 'red';
  cooldownUntil?: number;
  ewmaLatencyMs: number;
  ewmaFailRate: number;
}
type WindowKind = 'minute' | 'day' | 'window5h';

// ── 路由 ─────────────────────────────────
type Tier = 'flash' | 'standard' | 'frontier';
type PolicyMode = 'cost' | 'speed' | 'quality' | 'balanced';

interface TaskRequest {
  kind: string;                     // 'plan'|'edit'|'completion'|'summary'|...
  contextTokens: number;
  flags: { architectural?: boolean; needsTools?: boolean };
  prompt: string;
}

interface RouteCandidate {
  sub: Subscription;
  model: ModelEntry;
  score: number;
  estCostUSD: number;
  quotaPct: number;
}

interface RouteDecision {
  chain: RouteCandidate[];          // 顺序即回退链
  localLastResort?: string;
  tier: Tier;
  estTokens: { input: number; output: number };
  estCostUSD: number;
  requiresConfirm: boolean;
}

// ── 账本与预算 ───────────────────────────
interface UsageRecord {
  ts: number;
  subId: string; model: string;
  inputTokens: number; outputTokens: number;
  costUSD: number;                  // 订阅内记 0
  latencyMs: number;
  outcome: 'ok' | 'fallback' | 'fail';
}

interface BudgetConfig {
  monthlyLimitUSD: number;
  hardStop: boolean;
  alertPolicy: 'ask' | 'auto';
  perTaskConfirmThresholdUSD: number;
}
```

---

## 6. 实施路线

| 阶段 | 内容 | 依赖 |
|---|---|---|
| P1 | Key Vault + 订阅注册 UI + API provider 适配层 + 基础配额计数 | 无 |
| P2 | 任务分级 + 加权打分路由 + 回退链 + 熔断器 | P1 |
| P3 | Cost Ledger + 预算闸门 + 跑前成本预估 UI | P2 |
| P4 | 号池轮换 + 延迟/失败率 EWMA 学习 + 审计面板 | P3 |
| P5 | 本地模型深度集成（纯本地模式）+ 策略自动调优 | P4 |
