import type {
  Assignment,
  Attempt as BaseTeamAttempt,
  DreamTeamPreset,
  JobStatus,
  TeamEmployee,
  TeamModel,
  TeamNotice,
  TeamPreset,
  TeamRun as BaseTeamRun,
  TeamStatus,
  TeamSummary,
  TeamTask as BaseTeamTask,
  Worker,
} from '../../../src/shared/team';

export type {
  Assignment,
  DreamTeamPreset,
  JobStatus,
  TeamEmployee,
  TeamModel,
  TeamNotice,
  TeamPreset,
  TeamStatus,
  TeamSummary,
  Worker,
};

export interface TeamPendingApproval {
  sessionId: string;
  id: string;
  name: string;
  detail: string;
  risk?: string;
  riskReason?: string;
}

export interface TeamAttentionState {
  approval: boolean;
  tool: string | null;
  pendingApproval?: TeamPendingApproval | null;
}

export interface TeamAttemptArtifact {
  seq: number;
  path: string;
  sha256: string;
  bytes: number;
}

export interface TeamAttempt extends BaseTeamAttempt {
  artifacts?: TeamAttemptArtifact[];
}

export interface TeamTask extends Omit<BaseTeamTask, 'attempts'> {
  attempts: TeamAttempt[];
}

export interface TeamRun extends Omit<BaseTeamRun, 'planning' | 'tasks'> {
  planning: TeamAttempt[];
  tasks: TeamTask[];
  attention?: Record<string, TeamAttentionState>;
}

export type SessionMode = 'ask' | 'plan' | 'isolated';
export type ApprovalPolicy = 'ask' | 'auto-edit' | 'auto';
export type PermissionRuleEffect = 'allow' | 'ask' | 'deny';
export type PermissionRuleScope = 'workspace' | 'global';

export interface PermissionRule {
  id: string;
  effect: PermissionRuleEffect;
  pattern: string;
  scope: PermissionRuleScope;
  workspacePath?: string | null;
  createdAt: number;
}

export interface CreatePermissionRuleInput {
  effect: PermissionRuleEffect;
  pattern: string;
  scope?: PermissionRuleScope;
  workspacePath?: string | null;
}

export interface ResolveApprovalOptions {
  rememberPolicy?: ApprovalPolicy;
  rememberRule?: string;
  rememberScope?: PermissionRuleScope;
  reason?: string;
}

export type MessageIntent = 'normal' | 'plan' | 'goal';

export type SessionGoalStatus =
  | 'active'
  | 'paused'
  | 'blocked'
  | 'completed'
  | 'stopped';

export interface SessionGoal {
  objective: string;
  completion: string;
  status: SessionGoalStatus;
  turns: number;
  maxTurns: number | null;
  summary: string;
  evidence: string[];
}

export type GoalAction = 'pause' | 'resume' | 'stop';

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
  approvalPolicy?: ApprovalPolicy;
  status: SessionStatus;
  updatedAt: number;
  teamId?: string | null;
}

export type OfficialRunnerKind = 'codex' | 'claude' | 'antigravity' | 'opencode';
export type ApiConnectionKind =
  | 'openai-compatible'
  | 'openai-responses'
  | 'anthropic-messages'
  | 'google-generative';
export type ConnectionKind =
  | OfficialRunnerKind
  | ApiConnectionKind
  | 'routing-group'
  | 'external'
  | (string & {});

export type ConnectionSetupState =
  | 'client_detected'
  | 'client_missing'
  | 'configured'
  | 'missing_credential';

export type ConnectionCatalogReadiness =
  | 'unknown'
  | 'discovered'
  | 'manual'
  | 'failed';

export interface ConnectionReadiness {
  setup: ConnectionSetupState;
  catalog: ConnectionCatalogReadiness;
  lastSuccessAt: number | null;
  lastSuccessModel: string | null;
  lastError: string | null;
}

export interface Connection {
  id: string;
  label: string;
  kind: ConnectionKind;
  model: string | null;
  billing: string | null;
  available: boolean;
  detail: string | null;
  readiness?: ConnectionReadiness;
}

export interface ConnectionProviderGuide {
  id: string;
  label: string;
  kind: string;
  docs: string;
}

export interface ConnectionGroup {
  id: string;
  label: string;
  model: string;
  connectionIds: string[];
}

export interface CreateConnectionGroupInput {
  label: string;
  model: string;
  connectionIds: string[];
}

export interface ConnectionConfig {
  id: string;
  kind: ConnectionKind;
  label: string;
  model: string | null;
  baseUrl: string | null;
  envName: string | null;
  profileDir: string | null;
  hasStoredKey: boolean;
}

export type UpdateConnectionInput =
  | {
      kind: ApiConnectionKind;
      label: string;
      baseUrl: string;
      model?: string;
      apiKey?: string;
      envName?: string;
      clearCredential?: boolean;
    }
  | {
      kind: OfficialRunnerKind;
      label: string;
      model?: string;
      profileDir?: string;
    };

export interface MagpieDiscoveryResult {
  baseUrl: string;
  version: string | null;
}

export interface ModelOption {
  id: string;
  label: string;
  multiplier?: number;
  toolCall?: boolean;
}

export interface ConnectionModelsCatalog {
  connectionId: string;
  models: ModelOption[];
  defaultModel: string | null;
  allowCustomModel: boolean;
  source: string;
  detail?: string;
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

export interface ConcreteModelSelection {
  connectionId: string;
  model: string;
}

export interface ConnectCatalogEntry {
  id: string;
  label: string;
  kind: ConnectionKind;
  baseUrl?: string;
  installed?: boolean;
  envDetected?: boolean;
  requiresKey: boolean;
  configured: boolean;
  modelCount: number;
}

export interface ConnectProviderInput {
  providerId: string;
  apiKey?: string;
}

export interface ConnectProviderResult {
  connection: Connection;
  selection: ConcreteModelSelection | null;
  modelCount: number;
  detail?: string;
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
  employees?: TeamEmployee[];
  teams?: TeamSummary[];
  selection?: ConcreteModelSelection | null;
  defaultWorkspace?: string | null;
}

export interface CreateSessionInput {
  connectionId: string;
  model?: string | null;
  workspacePath?: string;
  skillId?: string;
  mode?: SessionMode;
  approvalPolicy?: ApprovalPolicy;
}

export interface SendMessageInput {
  text: string;
  requestId: string;
  interrupt?: boolean;
  connectionId?: string;
  model?: string | null;
  intent?: MessageIntent;
  completion?: string;
  maxTurns?: number;
  approvalPolicy?: ApprovalPolicy;
}

export type CreateConnectionInput =
  | {
      kind: ApiConnectionKind;
      label: string;
      baseUrl: string;
      model?: string;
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
  application?: 'applied' | 'unapplied' | 'unknown' | 'not-applicable';
  canReapply?: boolean;
  applyBlocked?: string;
  manualReview?: boolean;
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
  teamRunId?: string;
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
  risk?: string;
  riskReason?: string;
  suggestedRule?: string | null;
}

export interface ApprovalResolvedEventData {
  id: string;
  allow: boolean;
  auto?: boolean;
  reason?: string;
  rememberRule?: string;
  rememberPolicy?: ApprovalPolicy;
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

export interface RouteAttemptEventData {
  groupId: string;
  connectionId: string;
  model: string;
  index: number;
}

export interface RouteResultEventData {
  connectionId: string;
  model: string;
  actualModel?: string | null;
  completed?: boolean;
  retry?: boolean;
  error?: string | null;
}

export type EventKind =
  | 'user.message'
  | 'assistant.delta'
  | 'assistant.message'
  | 'status'
  | 'model'
  | 'model.request'
  | 'tool.start'
  | 'tool.result'
  | 'team.started'
  | 'approval.request'
  | 'approval.resolved'
  | 'approval.auto'
  | 'plan.updated'
  | 'usage'
  | 'review'
  | 'goal.changed'
  | 'route.attempt'
  | 'route.result';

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
  | ShiftEventBase<'model.request', Record<string, never>>
  | ShiftEventBase<'tool.start', ToolStartEventData>
  | ShiftEventBase<'tool.result', ToolResultEventData>
  | ShiftEventBase<'team.notice', TeamNotice>
  | ShiftEventBase<'team.approval.resolved', {approvalId:string}>
  | ShiftEventBase<'team.started', { id:string; runId:string }>
  | ShiftEventBase<'approval.request', ApprovalRequestEventData>
  | ShiftEventBase<'approval.resolved', ApprovalResolvedEventData>
  | ShiftEventBase<'approval.auto', { id: string; name: string; detail: string; policy: ApprovalPolicy; risk?: string; reason?: string }>
  | ShiftEventBase<'plan.updated', PlanUpdatedEventData>
  | ShiftEventBase<'usage', UsageEventData>
  | ShiftEventBase<'review', ReviewEventData>
  | ShiftEventBase<'goal.changed', Record<string, unknown>>
  | ShiftEventBase<'route.attempt', RouteAttemptEventData>
  | ShiftEventBase<'route.result', RouteResultEventData>;

export interface SessionSnapshot {
  teamMember?: { slot:number; employeeId?:string };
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

export interface RouteAttemptRecord {
  seq: number;
  groupId: string;
  connectionId: string;
  model: string;
  actualModel: string | null;
  index: number;
  completed: boolean | null;
  retry: boolean;
  error: string | null;
  at: number;
  completedAt: number | null;
}

export type TimelineEntry =
  | { key:string;type:'team-notice';seq:number;turnId:string|null;at:number;notice:TeamNotice }
  | {
      key: string;
      type: 'user';
      teamRunId?: string;
      seq: number;
      turnId: string | null;
      at: number;
      text: string;
    }
  | {
      key: string;
      type: 'assistant';
      teamRunId?: string;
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
      teamRunId?: string;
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
      risk?: string;
      riskReason?: string;
      suggestedRule?: string | null;
      decisionReason?: string;
      rememberedRule?: string;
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
    }
  | {
      key: string;
      type: 'route';
      seq: number;
      turnId: string | null;
      at: number;
      groupId: string;
      attempts: RouteAttemptRecord[];
    };

export interface AggregatedUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  latestTokensPerSecond: number | null;
  source: string | null;
  updatedAt: number | null;
}
