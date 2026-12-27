import type {
  ActivityNodeStatus,
  ApiConnectionKind,
  Connection,
  ConnectionCatalogReadiness,
  ConnectionKind,
  ConnectionModelsCatalog,
  ConnectionReadiness,
  ConnectionSetupState,
  MessageIntent,
  SessionGoalStatus,
  SessionMode,
  SessionStatus,
  TeamStatus,
} from '@/types/protocol';
import { bi } from '@/i18n';

export type StatusTone = 'run' | 'wait' | 'block' | 'done' | 'fail' | 'neutral';

export function getPathBasename(rawPath: string | null | undefined): string {
  if (!rawPath) {
    return '';
  }
  const trimmed = rawPath.replace(/[\\/]+$/, '');
  if (!trimmed) {
    return rawPath;
  }
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || trimmed;
}

export function formatCompactPath(rawPath: string | null | undefined, maxLen = 42): string {
  if (!rawPath) {
    return '';
  }
  if (rawPath.length <= maxLen) {
    return rawPath;
  }
  const normalized = rawPath.replace(/\\/g, '/');
  const segments = normalized.split('/').filter(Boolean);
  if (segments.length <= 2) {
    return `…${rawPath.slice(-(maxLen - 1))}`;
  }
  const tail = segments.slice(-2).join('/');
  const head = segments[0];
  return `${head}/…/${tail}`;
}

export function formatRelativeTime(timestampMs: number | null | undefined): string {
  if (typeof timestampMs !== 'number' || !Number.isFinite(timestampMs) || timestampMs <= 0) {
    return '';
  }
  const now = Date.now();
  const diffSec = Math.max(0, Math.floor((now - timestampMs) / 1000));

  if (diffSec < 60) {
    return bi('刚刚', 'Just now');
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return bi(`${diffMin} 分钟前`, `${diffMin}m ago`);
  }
  const date = new Date(timestampMs);
  const nowDate = new Date(now);
  const sameDay =
    date.getFullYear() === nowDate.getFullYear() &&
    date.getMonth() === nowDate.getMonth() &&
    date.getDate() === nowDate.getDate();

  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  if (sameDay) {
    return `${hh}:${mm}`;
  }
  if (date.getFullYear() === nowDate.getFullYear()) {
    return `${date.getMonth() + 1}/${date.getDate()}`;
  }
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

export function formatClockTime(timestampMs: number | null | undefined): string {
  if (typeof timestampMs !== 'number' || !Number.isFinite(timestampMs) || timestampMs <= 0) {
    return '';
  }
  const d = new Date(timestampMs);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function formatDurationMs(ms: number | null | undefined): string | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) {
    return null;
  }
  if (ms < 1000) {
    return `${Math.max(1, Math.round(ms))}ms`;
  }
  const sec = ms / 1000;
  if (Math.round(sec) < 60) {
    return `${sec.toFixed(sec < 10 ? 1 : 0)}s`;
  }
  const rounded = Math.round(sec);
  const min = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return `${min}m ${rem}s`;
}

export function formatTokenCount(count: number | null | undefined): string | null {
  if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) {
    return null;
  }
  if (count < 1000) {
    return String(Math.round(count));
  }
  if (count < 1_000_000) {
    const val = count / 1000;
    return `${val >= 100 ? Math.round(val) : val.toFixed(1).replace(/\.0$/, '')}k`;
  }
  const val = count / 1_000_000;
  return `${val.toFixed(2).replace(/\.?0+$/, '')}M`;
}

export function formatTokenRate(rate: number | null | undefined): string | null {
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
    return null;
  }
  return `${rate >= 100 ? Math.round(rate) : rate.toFixed(1)} tok/s`;
}

export function isEstimatedRateSource(source: string | null | undefined): boolean {
  if (!source) {
    return false;
  }
  return /estimat|approx|heuristic|derived|elapsed|wall|client|估算|推算|约/i.test(source);
}

export function formatUsageSourceLabel(source: string | null | undefined): string {
  if (!source) {
    return '';
  }
  if (isEstimatedRateSource(source)) {
    return source.includes('估算') ? source : `估算 (${source})`;
  }
  return source;
}

export function formatRateDisplay(
  rate: number | null | undefined,
  source?: string | null,
): string | null {
  const base = formatTokenRate(rate);
  if (!base) {
    return null;
  }
  if (isEstimatedRateSource(source)) {
    return `≈ ${base}`;
  }
  return base;
}

export function formatRateTooltip(source?: string | null): string {
  if (!source) {
    return '生成速率';
  }
  if (isEstimatedRateSource(source)) {
    return '生成速率（按响应耗时估算）';
  }
  return `生成速率（${source}）`;
}

export function formatToolDisplayName(name: string | null | undefined): string {
  const raw = (name ?? '').trim();
  if (!raw) {
    return bi('工具调用', 'Tool call');
  }
  const key = raw.toLowerCase();
  const map: Record<string, [string, string]> = {
    run_command: ['运行命令', 'Run command'],
    execute_command: ['运行命令', 'Run command'],
    bash: ['运行命令', 'Run shell'],
    shell: ['运行命令', 'Run shell'],
    read_file: ['读取文件', 'Read file'],
    view_file: ['查看文件', 'View file'],
    write_file: ['写入文件', 'Write file'],
    edit_file: ['编辑文件', 'Edit file'],
    apply_patch: ['应用补丁', 'Apply patch'],
    delete_file: ['删除文件', 'Delete file'],
    list_dir: ['列出目录', 'List directory'],
    list_files: ['列出文件', 'List files'],
    find_files: ['查找文件', 'Find files'],
    search_files: ['搜索代码', 'Search code'],
    grep_search: ['搜索代码', 'Search code'],
    glob: ['匹配文件', 'Match files'],
    web_search: ['网页搜索', 'Web search'],
    fetch_url: ['获取网页', 'Fetch URL'],
    delegate_tasks: ['并行分工', 'Delegate tasks'],
    spawn_agent: ['启动子代理', 'Spawn agent'],
    update_plan: ['更新计划', 'Update plan'],
  };
  const pair = map[key];
  return pair ? bi(pair[0], pair[1]) : raw;
}

export function isLiveActivityStatus(status: SessionStatus | ActivityNodeStatus): boolean {
  return (
    status === 'running' ||
    status === 'awaiting_approval' ||
    status === 'pendingInit' ||
    status === 'pending_init'
  );
}

export function getSessionStatusMeta(
  status: SessionStatus | ActivityNodeStatus | null | undefined,
): { label: string; tone: StatusTone } {
  if (!status || status === 'unknown') {
    return { label: '', tone: 'neutral' };
  }
  switch (status) {
    case 'running':
      return { label: bi('运行中', 'Running'), tone: 'run' };
    case 'awaiting_approval':
      return { label: bi('等待审批', 'Approval'), tone: 'wait' };
    case 'pendingInit':
    case 'pending_init':
      return { label: bi('初始化中', 'Starting'), tone: 'wait' };
    case 'completed':
      return { label: bi('已完成', 'Done'), tone: 'done' };
    case 'failed':
      return { label: bi('失败', 'Failed'), tone: 'fail' };
    case 'errored':
      return { label: bi('出错', 'Error'), tone: 'fail' };
    case 'interrupted':
      return { label: bi('已中断', 'Interrupted'), tone: 'block' };
    case 'cancelled':
      return { label: bi('已取消', 'Stopped'), tone: 'neutral' };
    case 'shutdown':
      return { label: bi('已关闭', 'Closed'), tone: 'neutral' };
    case 'notFound':
    case 'not_found':
      return { label: bi('未找到', 'Not found'), tone: 'neutral' };
    case 'idle':
      return { label: bi('就绪', 'Ready'), tone: 'neutral' };
    default:
      return { label: String(status), tone: 'neutral' };
  }
}

export function getModeMeta(mode: SessionMode): {
  label: string;
  shortLabel: string;
  description: string;
} {
  switch (mode) {
    case 'plan':
      return {
        label: bi('只读规划', 'Plan only'),
        shortLabel: bi('规划', 'Plan'),
        description: bi('仅分析与制定步骤，不修改文件', 'Analyze and plan without editing files'),
      };
    case 'isolated':
      return {
        label: bi('隔离工作树', 'Isolated Worktree'),
        shortLabel: bi('隔离', 'Worktree'),
        description: bi('在独立 Git 工作树中改动，审阅后再应用（需干净 Git 仓库）', 'Edit in an isolated Git worktree and review diff before applying'),
      };
    case 'ask':
    default:
      return {
        label: bi('标准执行', 'Standard'),
        shortLabel: bi('执行', 'Run'),
        description: bi('直接对话并按权限执行工具与修改', 'Chat and run tools according to approval policy'),
      };
  }
}

export function isApiConnectionKind(kind: ConnectionKind | null | undefined): kind is ApiConnectionKind {
  return (
    kind === 'openai-compatible' ||
    kind === 'openai-responses' ||
    kind === 'anthropic-messages' ||
    kind === 'google-generative'
  );
}

export function isRoutingGroupKind(kind: ConnectionKind | null | undefined): boolean {
  return kind === 'routing-group';
}

export function normalizeModelId(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 160 || /[\x00-\x1f\x7f]/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function isValidCustomModelId(raw: string | null | undefined): boolean {
  return normalizeModelId(raw) !== null;
}

export function canConnectionUseCustomModel(
  conn: Pick<Connection, 'kind'> | null | undefined,
  catalog?: Pick<ConnectionModelsCatalog, 'allowCustomModel'> | null,
): boolean {
  if (
    !conn ||
    conn.kind === 'antigravity' ||
    conn.kind === 'opencode' ||
    conn.kind === 'external' ||
    conn.kind === 'routing-group'
  ) {
    return false;
  }
  if (catalog) {
    return Boolean(catalog.allowCustomModel);
  }
  return true;
}

export function getApprovalPolicyLabel(policy: string | null | undefined): string {
  switch (policy) {
    case 'auto-edit':
      return bi('自动编辑', 'Auto-edit');
    case 'auto':
      return bi('全自动', 'Full Auto');
    default:
      return bi('更改前询问', 'Ask before changes');
  }
}

export function formatRuleShortLabel(pattern: string): string {
  const trimmed = String(pattern || '').trim();
  const match = /^[a-z_*][a-z0-9_*-]*\((.+)\)$/i.exec(trimmed);
  return match ? match[1]!.trim() : trimmed;
}

export function formatApprovalPreview(detail: string): {
  title?: string;
  body: string;
  risk?: string;
  riskReason?: string;
  suggestedRule?: string;
} {
  const raw = String(detail || '').trim();
  if (!raw.startsWith('{')) return { body: raw };
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed.kind === 'write_file' && typeof parsed.path === 'string') {
      const actionLabel = parsed.action === 'create' ? '新建文件' : '修改文件';
      const lines = typeof parsed.lines === 'number' ? ` · ${parsed.lines} 行` : '';
      const diff = typeof parsed.diffPreview === 'string' ? parsed.diffPreview : '';
      return {
        title: `${actionLabel}: ${parsed.path}${lines}`,
        body: diff || raw,
        risk: typeof parsed.risk === 'string' ? parsed.risk : undefined,
        riskReason: typeof parsed.riskReason === 'string' ? parsed.riskReason : undefined,
      };
    }
    if (parsed.kind === 'run_command' && typeof parsed.program === 'string') {
      const args = Array.isArray(parsed.args) ? parsed.args.map(String).join(' ') : '';
      return {
        title: `${parsed.program}${args ? ' ' + args : ''}`,
        body: typeof parsed.cwd === 'string' ? `工作目录: ${parsed.cwd}` : raw,
        risk: typeof parsed.risk === 'string' ? parsed.risk : undefined,
        riskReason: typeof parsed.riskReason === 'string' ? parsed.riskReason : undefined,
        suggestedRule: typeof parsed.suggestedRule === 'string' ? parsed.suggestedRule : undefined,
      };
    }
    if (typeof parsed.command === 'string') {
      return {
        title: parsed.command,
        body: typeof parsed.description === 'string' ? parsed.description : raw,
        risk: typeof parsed.risk === 'string' ? parsed.risk : undefined,
        riskReason: typeof parsed.riskReason === 'string' ? parsed.riskReason : undefined,
        suggestedRule: typeof parsed.suggestedRule === 'string' ? parsed.suggestedRule : undefined,
      };
    }
    if (typeof parsed.path === 'string' && typeof parsed.content === 'string') {
      const snippet = parsed.content.slice(0, 1200) + (parsed.content.length > 1200 ? '\n... (内容已折叠)' : '');
      return {
        title: `写入文件: ${parsed.path}`,
        body: snippet,
        risk: typeof parsed.risk === 'string' ? parsed.risk : undefined,
        riskReason: typeof parsed.riskReason === 'string' ? parsed.riskReason : undefined,
      };
    }
  } catch {
    /* non-JSON detail */
  }
  return { body: raw.length > 2500 ? raw.slice(0, 2500) + '\n... (已截断)' : raw };
}

export function isBuiltinNativeConnection(
  conn: Pick<Connection, 'id' | 'kind'> | null | undefined,
): boolean {
  if (!conn) {
    return false;
  }
  return (
    conn.id === 'codex' ||
    conn.id === 'claude' ||
    conn.id === 'antigravity' ||
    conn.id === 'opencode'
  );
}

export function getConnectionKindLabel(kind: ConnectionKind): string {
  switch (kind) {
    case 'codex':
      return 'Codex';
    case 'claude':
      return 'Claude Code';
    case 'antigravity':
      return 'Google Antigravity';
    case 'opencode':
      return 'OpenCode';
    case 'openai-compatible':
      return bi('OpenAI 兼容 API', 'OpenAI-compatible API');
    case 'openai-responses':
      return 'OpenAI Responses';
    case 'anthropic-messages':
      return 'Anthropic Messages';
    case 'google-generative':
      return 'Google Generative';
    case 'routing-group':
      return bi('路由分组', 'Routing group');
    case 'external':
      return bi('外部导入', 'Imported');
    default:
      return kind || bi('本地连接', 'Local connection');
  }
}

export function getConnectionBillingLabel(billing: string): string {
  switch (billing) {
    case 'API · 所选账户组':
      return bi(billing, 'API · Selected group');
    case 'API · 端点账户':
      return bi(billing, 'API · Endpoint account');
    case '本机客户端 · 当前登录账户':
      return bi(billing, 'Local client · Signed-in account');
    default:
      return billing;
  }
}

export function getConnectionSetupMeta(
  setup: ConnectionSetupState | undefined,
  fallbackAvailable?: boolean,
  isCli = false,
): { label: string; tone: StatusTone } {
  switch (setup) {
    case 'client_detected':
      return { label: bi('已检测到本机程序', 'Local client detected'), tone: 'neutral' };
    case 'client_missing':
      return { label: bi('未检测到本机程序', 'Local client missing'), tone: 'fail' };
    case 'configured':
      return { label: bi('已保存配置', 'Configured'), tone: 'neutral' };
    case 'missing_credential':
      return { label: bi('缺少凭据', 'Missing credentials'), tone: 'wait' };
    default:
      if (isCli) {
        return fallbackAvailable
          ? { label: bi('已检测到本机程序', 'Local client detected'), tone: 'neutral' }
          : { label: bi('未检测到本机程序', 'Local client missing'), tone: 'fail' };
      }
      return fallbackAvailable
        ? { label: bi('已保存配置', 'Configured'), tone: 'neutral' }
        : { label: bi('配置未就绪', 'Setup required'), tone: 'wait' };
  }
}

export function getConnectionCatalogMeta(
  catalog: ConnectionCatalogReadiness | undefined,
): { label: string; tone: StatusTone } {
  switch (catalog) {
    case 'discovered':
      return { label: bi('已获取模型列表', 'Models loaded'), tone: 'run' };
    case 'manual':
      return { label: bi('手动填写模型 ID', 'Enter model ID'), tone: 'neutral' };
    case 'failed':
      return { label: bi('目录获取失败', 'Catalog unavailable'), tone: 'fail' };
    case 'unknown':
    default:
      return { label: bi('未获取模型列表', 'Models not loaded'), tone: 'neutral' };
  }
}

export function getConnectionInferenceTone(
  readiness: ConnectionReadiness | undefined,
  available: boolean,
): StatusTone {
  if (readiness?.lastSuccessAt) {
    return 'done';
  }
  if (
    readiness?.setup === 'client_missing' ||
    readiness?.setup === 'missing_credential' ||
    readiness?.lastError
  ) {
    return 'fail';
  }
  if (!available) {
    return 'wait';
  }
  return 'neutral';
}

export function getIntentMeta(intent: MessageIntent): { label: string; description: string } {
  switch (intent) {
    case 'plan':
      return { label: bi('规划', 'Plan'), description: bi('先分析方案与步骤再执行', 'Plan steps before running') };
    case 'goal':
      return { label: bi('目标', 'Goal'), description: bi('围绕目标多轮推进直至达成或停止', 'Run autonomously until completion') };
    case 'normal':
    default:
      return { label: bi('普通', 'Chat'), description: bi('直接对话与常规任务', 'Standard conversation and tasks') };
  }
}

export function getGoalStatusMeta(
  status: SessionGoalStatus | null | undefined,
): { label: string; tone: StatusTone } {
  switch (status) {
    case 'active':
      return { label: bi('目标进行中', 'Goal active'), tone: 'run' };
    case 'paused':
      return { label: bi('目标已暂停', 'Goal paused'), tone: 'wait' };
    case 'blocked':
      return { label: bi('目标受阻', 'Goal blocked'), tone: 'block' };
    case 'completed':
      return { label: bi('目标已完成', 'Goal completed'), tone: 'done' };
    case 'stopped':
      return { label: bi('目标已停止', 'Goal stopped'), tone: 'neutral' };
    default:
      return { label: '', tone: 'neutral' };
  }
}

export function getTeamStatusMeta(status: TeamStatus): { label: string; tone: StatusTone } {
  switch (status) {
    case 'planning':
      return { label: bi('规划中', 'Planning'), tone: 'run' };
    case 'review':
      return { label: bi('待确认分工', 'Review'), tone: 'wait' };
    case 'running':
      return { label: bi('执行中', 'Running'), tone: 'run' };
    case 'paused':
      return { label: bi('已暂停', 'Paused'), tone: 'wait' };
    case 'failed':
      return { label: bi('需要处理', 'Needs attention'), tone: 'fail' };
    case 'completed':
      return { label: bi('已完成', 'Completed'), tone: 'done' };
    case 'cancelled':
      return { label: bi('已停止', 'Stopped'), tone: 'neutral' };
    default:
      return { label: String(status), tone: 'neutral' };
  }
}

export function formatByteSize(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) {
    return '';
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1).replace(/\.0$/, '')} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2).replace(/\.?0+$/, '')} MB`;
}

export function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
