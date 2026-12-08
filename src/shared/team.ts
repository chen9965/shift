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

export interface Worker extends TeamModel {
  id: string;
  name: string;
  skillId: string | null;
  employeeId?: string;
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

export interface Attempt extends TeamModel {
  artifacts?: { seq: number; path: string; sha256: string; bytes: number }[];
  sessionId: string;
  turnId: string | null;
  startedAt: number;
  endedAt: number | null;
  status: JobStatus;
  error: string | null;
  result: string;
  reportedModel?: string;
  deliverySessionId?: string;
  reportedUsd?: number;
  usage: { inputTokens: number | null; outputTokens: number | null; source: string } | null;
}

export interface TeamTask extends Assignment {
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

export interface TeamRun {
  automatic?: boolean;
  preset?: 'arena';
  approvalPolicy?: 'ask' | 'auto-edit' | 'auto';
  preferredEmployeeIds?: string[];
  parentSessionId?: string;
  parentReceipt?: string;
  plannerDelivery?: string;
  finalArtifactTaskId?: string;
  singleTaskReason?: string;
  conversationModel?: { requestedModel: string | null; reportedModel: string | null };
  dispatched?: boolean;
  dispatchBatches?: string[];
  executionPath?: string;
  worktreeEligible?: boolean;
  isolatedWrites?: boolean;
  execution?: { peak: number; total: number; reported: number; input: number | null; output: number | null; usd: number; priced: number };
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

export type TeamSummary = Pick<TeamRun, 'id' | 'goal' | 'status' | 'revision' | 'updatedAt'> & {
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
  childSessionId?: string;
  approvalId?:string;
  deliveries?: {title:string; text:string; sessionId:string}[];
  files?: { sessionId:string; seq:number; path:string }[];
}
