export type SessionMode = 'ask' | 'plan' | 'isolated';

export type SessionStatus =
  | 'idle'
  | 'running'
  | 'awaiting_approval'
  | 'completed'
  | 'cancelled'
  | 'failed'
  | 'interrupted';

export interface Session {
  id: string;
  title: string;
  connectionId: string;
  model: string | null;
  workspacePath: string | null;
  skillId: string | null;
  mode: SessionMode;
  status: SessionStatus;
  updatedAt: number;
}

export type OfficialRunnerKind = 'codex' | 'claude' | 'antigravity';
export type ApiConnectionKind = 'openai-compatible' | 'openai-responses';
export type ConnectionKind = OfficialRunnerKind | ApiConnectionKind | (string & {});

export interface Connection {
  id: string;
  label: string;
  kind: ConnectionKind;
  model: string | null;
  billing: string | null;
  available: boolean;
  detail: string | null;
}

export interface ModelOption {
  id: string;
  label: string;
}

export interface ConnectionModelsCatalog {
  connectionId: string;
  models: ModelOption[];
  defaultModel: string | null;
  allowCustomModel: boolean;
  source: string;
}

export interface ConnectionCatalogState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  data: ConnectionModelsCatalog | null;
  error: string | null;
}

export interface ModelSelection {
  connectionId: string;
  model: string | null;
}

export interface Skill {
  id: string;
  name: string;
  author: string;
  source: string;
  description: string;
}

export interface AppStateSnapshot {
  sessions: Session[];
  connections: Connection[];
  skills: Skill[];
}

export interface CreateSessionInput {
  connectionId: string;
  model?: string | null;
  workspacePath?: string;
  skillId?: string;
  mode?: SessionMode;
}

export interface SendMessageInput {
  text: string;
  requestId: string;
  interrupt?: boolean;
  connectionId?: string;
  model?: string | null;
}

export type CreateConnectionInput =
  | {
      kind: ApiConnectionKind;
      label: string;
      baseUrl: string;
      model: string;
      apiKey?: string;
      envName?: string;
    }
  | {
      kind: OfficialRunnerKind;
      label: string;
      model?: string;
      profileDir?: string;
    };

export interface DiffFileEntry {
  path: string;
  status: string;
  from?: string;
}

export interface SessionDiff {
  isGit: boolean;
  files: DiffFileEntry[];
  patch: string;
  truncated: boolean;
  baseline: string | null;
  comparisonRef: string | null;
}

export type PlanItemStatus = 'pending' | 'in_progress' | 'completed';

export interface PlanItem {
  text: string;
  status: PlanItemStatus;
}

export interface TextEventData {
  text: string;
}

export interface StatusEventData {
  status: SessionStatus;
  message?: string;
}

export interface ToolStartEventData {
  id: string;
  name: string;
  detail?: string;
}

export interface ToolResultEventData {
  id: string;
  name: string;
  output: string;
  ok: boolean;
}

export interface ApprovalRequestEventData {
  id: string;
  name: string;
  detail: string;
}

export interface ApprovalResolvedEventData {
  id: string;
  allow: boolean;
}

export interface PlanUpdatedEventData {
  items: PlanItem[];
}

export interface UsageEventData {
  inputTokens?: number | null;
  outputTokens?: number | null;
  tokensPerSecond?: number | null;
  source?: string | null;
}

export interface ModelEventData {
  model?: string | null;
  provider?: string | null;
}

export interface ReviewEventData {
  path: string;
  baseline: string;
}

export type EventKind =
  | 'user.message'
  | 'assistant.delta'
  | 'assistant.message'
  | 'status'
  | 'model'
  | 'tool.start'
  | 'tool.result'
  | 'approval.request'
  | 'approval.resolved'
  | 'plan.updated'
  | 'usage'
  | 'review';

export interface ShiftEventBase<K extends string = string, D = unknown> {
  seq: number;
  sessionId: string;
  turnId: string | null;
  kind: K;
  at: number;
  data: D;
}

export type ShiftEvent =
  | ShiftEventBase<'user.message', TextEventData>
  | ShiftEventBase<'assistant.delta', TextEventData>
  | ShiftEventBase<'assistant.message', TextEventData>
  | ShiftEventBase<'status', StatusEventData>
  | ShiftEventBase<'model', ModelEventData>
  | ShiftEventBase<'tool.start', ToolStartEventData>
  | ShiftEventBase<'tool.result', ToolResultEventData>
  | ShiftEventBase<'approval.request', ApprovalRequestEventData>
  | ShiftEventBase<'approval.resolved', ApprovalResolvedEventData>
  | ShiftEventBase<'plan.updated', PlanUpdatedEventData>
  | ShiftEventBase<'usage', UsageEventData>
  | ShiftEventBase<'review', ReviewEventData>;

export interface SessionSnapshot {
  session: Session;
  events: ShiftEvent[];
}

export interface ActivityPlanSummary {
  completed: number;
  total: number;
}

export type ActivityNodeStatus =
  | SessionStatus
  | 'unknown'
  | 'pendingInit'
  | 'errored'
  | 'shutdown'
  | 'notFound'
  | (string & {});

export interface ActivityNode {
  id: string;
  sessionId: string;
  title: string;
  provider: string;
  providerKind?: string;
  model: string | null;
  status: ActivityNodeStatus;
  tool: string | null;
  plan: ActivityPlanSummary | null;
  tokensPerSecond: number | null;
  speedSource?: string | null;
  workspacePath: string | null;
  skillId: string | null;
  updatedAt: number;
}

export interface ActivityEdge {
  from: string;
  to: string;
  kind: string;
  at: number;
}

export interface ActivitySnapshot {
  revision: number;
  nodes: ActivityNode[];
  edges: ActivityEdge[];
  sessionCount: number;
}

export interface ViewStateRecord<T = unknown> {
  key: string;
  value: T | null;
  revision: number;
}

export interface PersistedGlobalView {
  activeSessionId: string | null;
  stageMode: 'conversation' | 'team';
  theme: 'light' | 'dark';
  sidebarCollapsed: boolean;
}

export interface ArtifactLocation {
  path: string;
  relativePath: string;
  matchesReceipt: boolean;
}

// ── Normalized UI Timeline Models ───────────────────────────────────────────

export type TimelineEntry =
  | {
      key: string;
      type: 'user';
      seq: number;
      turnId: string | null;
      at: number;
      text: string;
    }
  | {
      key: string;
      type: 'assistant';
      seq: number;
      turnId: string | null;
      at: number;
      text: string;
      streaming: boolean;
      interrupted: boolean;
    }
  | {
      key: string;
      type: 'tool';
      seq: number;
      resultSeq: number | null;
      turnId: string | null;
      at: number;
      completedAt: number | null;
      toolCallId: string;
      name: string;
      detail: string | null;
      output: string | null;
      ok: boolean | null;
    }
  | {
      key: string;
      type: 'approval';
      seq: number;
      turnId: string | null;
      at: number;
      resolvedAt: number | null;
      approvalId: string;
      name: string;
      detail: string;
      decision: boolean | null;
    }
  | {
      key: string;
      type: 'status';
      seq: number;
      turnId: string | null;
      at: number;
      status: SessionStatus;
      message: string;
    }
  | {
      key: string;
      type: 'review';
      seq: number;
      turnId: string | null;
      at: number;
      path: string;
      baseline: string;
    };

export interface AggregatedUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  latestTokensPerSecond: number | null;
  source: string | null;
  updatedAt: number | null;
}
