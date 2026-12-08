import { z } from 'zod';

export const mode = z.enum(['ask', 'plan', 'isolated']);
export const approvalPolicy = z.enum(['ask', 'auto-edit', 'auto']);
export const status = z.enum([
  'idle',
  'running',
  'awaiting_approval',
  'completed',
  'cancelled',
  'failed',
  'interrupted',
]);
export type Status = z.infer<typeof status>;
export type Mode = z.infer<typeof mode>;
export type ApprovalPolicy = z.infer<typeof approvalPolicy>;
export type Data = Record<string, unknown>;
export const modelId = z.string().trim().min(1).max(160).regex(/^[^\x00-\x1f\x7f]+$/);
export const modelSelection = z.object({
  connectionId: z.string().min(1).max(160),
  model: modelId.nullable(),
}).strict();
export type ModelSelection = z.infer<typeof modelSelection>;
export interface Session {
  id: string;
  teamId?: string | null;
  title: string;
  connectionId: string;
  model: string | null;
  workspacePath: string | null;
  skillId: string | null;
  mode: Mode;
  approvalPolicy?: ApprovalPolicy;
  status: Status;
  updatedAt: number;
}
export interface StoredSession extends Session {
  executionPath: string | null;
  baseline: string | null;
  applied: string | null;
}
export interface Event {
  seq: number;
  sessionId: string;
  turnId: string | null;
  kind: string;
  at: number;
  data: Data;
}
export const runnerKind = z.enum(['codex', 'claude', 'antigravity', 'opencode']);
export const endpointKind = z.enum(['openai-compatible', 'openai-responses', 'anthropic-messages', 'google-generative']);
export const connectionInput = z.discriminatedUnion('kind', [
  z
    .object({
      kind: runnerKind,
      label: z.string().trim().min(1).max(100),
      model: z.string().trim().pipe(z.union([modelId, z.literal('')])).optional(),
      profileDir: z.string().max(2048).optional(),
    })
    .strict(),
  z
    .object({
      kind: endpointKind,
      label: z.string().trim().min(1).max(100),
      baseUrl: z.url().max(2048),
      model: modelId.optional(),
      apiKey: z.string().min(1).max(8192).optional(),
      envName: z
        .string()
        .regex(/^[A-Z_][A-Z0-9_]{0,127}$/i)
        .optional(),
    })
    .strict(),
]);
export type Kind = z.infer<typeof connectionInput>['kind'] | 'routing-group';
export const groupInput = z.object({
  label: z.string().trim().min(1).max(100),
  model: modelId,
  connectionIds: z.array(z.string().min(1).max(160)).min(2).max(32),
}).strict();
export interface ConnectionGroup extends z.infer<typeof groupInput> { id: string }
export interface Readiness {
  setup: 'client_detected' | 'client_missing' | 'configured' | 'missing_credential';
  catalog: 'unknown' | 'discovered' | 'manual' | 'failed';
  lastSuccessAt: number | null;
  lastSuccessModel: string | null;
  lastError: string | null;
}
export interface Connection {
  id: string;
  label: string;
  kind: Kind;
  model: string;
  billing: string;
  available: boolean;
  detail: string;
  readiness: Readiness;
}
export const createSession = z
  .object({
    connectionId: z.string().min(1),
    model: modelId.nullable().optional(),
    workspacePath: z.string().nullable().optional(),
    skillId: z.string().nullable().optional(),
    mode: mode.default('ask'),
    approvalPolicy: approvalPolicy.default('ask'),
  })
  .strict();
export const message = z
  .object({
    text: z.string().trim().min(1).max(120000),
    requestId: z.string().min(1).max(160),
    interrupt: z.boolean().optional(),
    intent: z.enum(['normal', 'plan', 'goal']).optional(),
    completion: z.string().trim().max(12000).optional(),
    maxTurns: z.number().int().min(1).max(100).optional(),
    connectionId: modelSelection.shape.connectionId.optional(),
    model: modelId.nullable().optional(),
    approvalPolicy: approvalPolicy.optional(),
  })
  .strict();
export const permissionRuleEffect = z.enum(['allow', 'ask', 'deny']);
export const permissionRuleScope = z.enum(['workspace', 'global']);
export const permissionRuleInput = z
  .object({
    effect: permissionRuleEffect,
    pattern: z.string().trim().min(1).max(300),
    scope: permissionRuleScope.default('workspace'),
    workspacePath: z.string().trim().max(2048).nullable().optional(),
  })
  .strict();
export const approval = z
  .object({
    allow: z.boolean(),
    rememberPolicy: approvalPolicy.optional(),
    rememberRule: z.string().trim().min(1).max(300).optional(),
    rememberScope: permissionRuleScope.optional(),
    reason: z.string().trim().max(1000).optional(),
  })
  .strict();
export const reviewBase = z.object({
  ref: z.string().trim().min(1).max(256).regex(/^[^\x00-\x1f\x7f]+$/).nullable(),
}).strict();
export const planItems = z
  .array(
    z.object({
      text: z.string().min(1).max(1000),
      status: z.enum(['pending', 'in_progress', 'completed']),
    }),
  )
  .max(100);
export interface SecretStorage {
  encrypt(text: string): Buffer;
  decrypt(bytes: Buffer): string;
}
export interface ServiceOptions {
  marketFetch?: import('./market-network.js').PublicFetch;
  dataDir: string;
  webRoot?: string;
  port?: number;
  initialWorkspaces?: string[];
  openDocument?: (path:string)=>Promise<void>;
  selectDirectory?: (purpose?:'workspace'|'skill'|'profile') => Promise<string | null>;
  selectTranscript?: () => Promise<string | null>;
  secrets?: SecretStorage;
}
export class ApiError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
export function fail(statusCode: number, code: string, message: string): never {
  throw new ApiError(statusCode, code, message);
}
export function reason(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
export function publicSession(s: StoredSession): Session {
  const { executionPath, baseline, applied, ...rest } = s;
  return rest;
}
