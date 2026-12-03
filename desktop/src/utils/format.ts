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

  if (diffSec < 45) {
    return '刚刚';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `${diffMin} 分钟前`;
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
  if (sec < 60) {
    return `${sec.toFixed(sec < 10 ? 1 : 0)}s`;
  }
  const min = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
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
    return `≈ ${base} · 估算`;
  }
  return base;
}

export function formatRateTooltip(source?: string | null): string {
  if (!source) {
    return '真实观测生成速率';
  }
  if (isEstimatedRateSource(source)) {
    return `估算生成速率 · 来源: ${source}`;
  }
  return `生成速率来源: ${source}`;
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
      return { label: '运行中', tone: 'run' };
    case 'awaiting_approval':
      return { label: '等待审批', tone: 'wait' };
    case 'pendingInit':
    case 'pending_init':
      return { label: '初始化中', tone: 'wait' };
    case 'completed':
      return { label: '已完成', tone: 'done' };
    case 'failed':
      return { label: '失败', tone: 'fail' };
    case 'errored':
      return { label: '出错', tone: 'fail' };
    case 'interrupted':
      return { label: '已中断', tone: 'block' };
    case 'cancelled':
      return { label: '已取消', tone: 'neutral' };
    case 'shutdown':
      return { label: '已关闭', tone: 'neutral' };
    case 'notFound':
    case 'not_found':
      return { label: '未找到', tone: 'neutral' };
    case 'idle':
      return { label: '就绪', tone: 'neutral' };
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
        label: '只读规划',
        shortLabel: '规划',
        description: '仅分析与制定步骤，不修改文件',
      };
    case 'isolated':
      return {
        label: '隔离工作树',
        shortLabel: '隔离',
        description: '在独立 Git 工作树中改动，审阅后再应用（需干净 Git 仓库）',
      };
    case 'ask':
    default:
      return {
        label: '标准执行',
        shortLabel: '执行',
        description: '直接对话并按权限执行工具与修改',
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
      return 'OpenAI 兼容 API';
    case 'openai-responses':
      return 'OpenAI Responses';
    case 'anthropic-messages':
      return 'Anthropic Messages';
    case 'google-generative':
      return 'Google Generative';
    case 'routing-group':
      return '路由分组';
    case 'external':
      return '外部导入';
    default:
      return kind || '本地连接';
  }
}

export function getConnectionSetupMeta(
  setup: ConnectionSetupState | undefined,
  fallbackAvailable?: boolean,
  isCli = false,
): { label: string; tone: StatusTone } {
  switch (setup) {
    case 'client_detected':
      return { label: '已检测到本机程序', tone: 'neutral' };
    case 'client_missing':
      return { label: '未检测到本机程序', tone: 'fail' };
    case 'configured':
      return { label: '已保存配置', tone: 'neutral' };
    case 'missing_credential':
      return { label: '缺少凭据', tone: 'wait' };
    default:
      if (isCli) {
        return fallbackAvailable
          ? { label: '已检测到本机程序', tone: 'neutral' }
          : { label: '未检测到本机程序', tone: 'fail' };
      }
      return fallbackAvailable
        ? { label: '已保存配置', tone: 'neutral' }
        : { label: '配置未就绪', tone: 'wait' };
  }
}

export function getConnectionCatalogMeta(
  catalog: ConnectionCatalogReadiness | undefined,
): { label: string; tone: StatusTone } {
  switch (catalog) {
    case 'discovered':
      return { label: '已获取模型列表', tone: 'run' };
    case 'manual':
      return { label: '手动填写模型 ID', tone: 'neutral' };
    case 'failed':
      return { label: '目录获取失败', tone: 'fail' };
    case 'unknown':
    default:
      return { label: '未获取模型列表', tone: 'neutral' };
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
      return { label: '规划', description: '先分析方案与步骤再执行' };
    case 'goal':
      return { label: '目标', description: '围绕目标多轮推进直至达成或停止' };
    case 'normal':
    default:
      return { label: '普通', description: '直接对话与常规任务' };
  }
}

export function getGoalStatusMeta(
  status: SessionGoalStatus | null | undefined,
): { label: string; tone: StatusTone } {
  switch (status) {
    case 'active':
      return { label: '目标进行中', tone: 'run' };
    case 'paused':
      return { label: '目标已暂停', tone: 'wait' };
    case 'blocked':
      return { label: '目标受阻', tone: 'block' };
    case 'completed':
      return { label: '目标已完成', tone: 'done' };
    case 'stopped':
      return { label: '目标已停止', tone: 'neutral' };
    default:
      return { label: '', tone: 'neutral' };
  }
}

export function getTeamStatusMeta(status: TeamStatus): { label: string; tone: StatusTone } {
  switch (status) {
    case 'planning':
      return { label: '规划中', tone: 'run' };
    case 'review':
      return { label: '待确认分工', tone: 'wait' };
    case 'running':
      return { label: '执行中', tone: 'run' };
    case 'paused':
      return { label: '已暂停', tone: 'wait' };
    case 'failed':
      return { label: '需要处理', tone: 'fail' };
    case 'completed':
      return { label: '已完成', tone: 'done' };
    case 'cancelled':
      return { label: '已停止', tone: 'neutral' };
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
