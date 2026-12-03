export interface TeamModel {
  connectionId: string;
  model: string;
}

export interface Worker extends TeamModel {
  id: string;
  name: string;
  skillId: string | null;
}

export interface Assignment {
  id: string;
  workerId: string;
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
  usage: { inputTokens: number | null; outputTokens: number | null; source: string } | null;
}

export interface TeamTask extends Assignment {
  status: JobStatus;
  attempts: Attempt[];
}

export interface TeamRun {
  automatic?: boolean;
  attention?: Record<string, { approval: boolean; tool: string | null }>;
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
  done: number;
  total: number;
};
