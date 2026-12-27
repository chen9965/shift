export interface TeamEmployee {
  id: string;
  name: string;
  repository: string;
  skillName: string;
  skillId: string | null;
}

export interface TeamModel {
  connectionId: string;
  model: string;
}

export type TeamPreset = 'arena' | 'arena-fast' | 'arena-adaptive' | 'verify-patch' | 'roast-code' | 'yc-pitch' | 'content-studio';
export type DreamTeamPreset = 'roast-code' | 'yc-pitch' | 'content-studio';

export interface Worker extends TeamModel {
  id: string;
  name: string;
  skillId: string | null;
  employeeId?: string;
  avatarSeed?: string;
  role?: string;
}

export interface Assignment {
  id: string;
  workerId: string;
  title?: string;
  access?: 'read' | 'write';
  instruction: string;
  dependsOn: string[];
}

export type JobStatus = 'queued' | 'running' | 'completed' | 'cancelled' | 'failed' | 'interrupted';
export type TeamStatus =
  | 'planning'
  | 'review'
  | 'running'
  | 'paused'
  | 'failed'
  | 'completed'
  | 'cancelled';

export type ReferencePrice = 'list' | 'allowance' | 'estimate';
export type ReferencePrices = Partial<Record<ReferencePrice, { usd: number; requests: number }>>;

export interface Attempt extends TeamModel {
  artifacts?: { seq: number; path: string; sha256: string; bytes: number }[];
  sessionId: string;
  turnId: string | null;
  startedAt: number;
  endedAt: number | null;
  status: JobStatus;
  error: string | null;
  result: string;
  arenaTree?: string;
  /** Recorded at the end of an isolated Adaptive attempt, before any comparisons. */
  checkpoint?: {
    tree: string;
    sha256: string;
    state: 'ready' | 'partial' | 'blocked' | 'empty';
    verifiedCommands: number;
    failedCommands: number;
    staleCommands?: number;
    unconfirmedCommands?: number;
  };
  reportedModel?: string;
  deliverySessionId?: string;
  reportedUsd?: number;
  referencePrices?: ReferencePrices;
  apiRequests?: number;
  partialUsage?: boolean;
  partialCost?: boolean;
  usage: { inputTokens: number | null; outputTokens: number | null; source: string } | null;
}

export interface TeamTask extends Assignment {
  // Set only by the versioned Adaptive scheduler. Older paused repairs start clean.
  inheritCheckpoint?: true;
  status: JobStatus;
  attempts: Attempt[];
}

export interface PendingApprovalInfo {
  sessionId: string;
  id: string;
  name: string;
  detail: string;
  risk?: string;
  riskReason?: string;
}

export type ArenaCheckOutcome = 'passed' | 'failed' | 'stale' | 'unconfirmed';
export interface ArenaReview {
  status: 'read-only' | 'needs-review' | 'checks-passed' | 'verified';
  summary: string;
  winner?: string;
  deliverySessionId?: string;
  checks: number;
  patchSha256?: string;
  /** Rules used to admit this result. Earlier receipts have no version. */
  checkVersion?: number;
  /** Recorded at review time. The labels identify commands, not individual test cases. */
  candidateChecks?: { candidate: string; sessionId: string; commands: Record<string, ArenaCheckOutcome> }[];
}

export interface UsageSummary {
  total: number;
  reported: number;
  input: number | null;
  output: number | null;
  usd: number;
  priced: number;
  apiRequests?: number;
  counted?: number;
  partialUsage?: boolean;
  partialCost?: boolean;
  referencePrices?: ReferencePrices;
}

export interface ModelUsage extends UsageSummary {
  role: 'main' | 'worker' | 'review' | 'delivery';
  requested: string;
  reportedModel: string | null;
}

export interface ExecutionReceipt extends UsageSummary {
  peak: number;
  elapsedMs?: number;
  models: ModelUsage[];
}

export interface TeamRun {
  arenaReview?: ArenaReview;
  adaptiveRepair?: 'requested' | 'insufficient-evidence' | 'not-needed' | 'unavailable';
  arenaBaseline?: string;
  arenaOriginalRef?: string;
  automatic?: boolean;
  preset?: TeamPreset;
  approvalPolicy?: 'ask' | 'auto-edit' | 'auto';
  preferredEmployeeIds?: string[];
  parentSessionId?: string;
  parentReceipt?: string;
  plannerDelivery?: string;
  workerSelection?: TeamModel;
  taskSkillId?: string;
  directReason?: string;
  finalArtifactTaskId?: string;
  singleTaskReason?: string;
  conversationModel?: { requestedModel: string | null; reportedModel: string | null };
  dispatched?: boolean;
  dispatchBatches?: string[];
  executionPath?: string;
  worktreeEligible?: boolean;
  isolatedWrites?: boolean;
  execution?: ExecutionReceipt;
  hasSynthesis?: boolean;
  attention?: Record<string, { approval: boolean; tool: string | null; pendingApproval?: PendingApprovalInfo | null }>;
  id: string;
  goal: string;
  workspacePath: string | null;
  mode: 'ask' | 'plan' | 'isolated';
  planner: TeamModel | null;
  workers: Worker[];
  planning: Attempt[];
  status: TeamStatus;
  tasks: TeamTask[];
  revision: number;
  updatedAt: number;
}

export type TeamSummary = Pick<TeamRun, 'id' | 'goal' | 'status' | 'revision' | 'updatedAt' | 'preset' | 'directReason'> & {
  parentSessionId?: string | null;
  done: number;
  total: number;
  unreadSeq?:number | null;
  unreadPhase?:TeamNotice['phase'] | null;
};

export interface TeamNotice {
  runId: string;
  phase: 'approval' | 'review' | 'paused' | 'failed' | 'cancelled' | 'completed';
  goal: string;
  done: number;
  total: number;
  detail?: string;
  directReason?: string;
  childSessionId?: string;
  approvalId?:string;
  /** Test commands at review time. No mutable application status in the notice. */
  candidateChecks?: ArenaReview['candidateChecks'];
  deliveries?: {title:string; text:string; sessionId:string}[];
  files?: { sessionId:string; seq:number; path:string }[];
}
