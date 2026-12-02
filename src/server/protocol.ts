import { z } from 'zod';

export const mode = z.enum(['ask', 'plan', 'isolated']);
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
export type Data = Record<string, unknown>;
export interface Session {
  id: string;
  title: string;
  connectionId: string;
  workspacePath: string | null;
  skillId: string | null;
  mode: Mode;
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
export const runnerKind = z.enum(['codex', 'claude', 'antigravity']);
export const connectionInput = z.discriminatedUnion('kind', [
  z
    .object({
      kind: runnerKind,
      label: z.string().trim().min(1).max(100),
      model: z.string().trim().max(160).optional(),
      profileDir: z.string().max(2048).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.enum(['openai-compatible', 'openai-responses']),
      label: z.string().trim().min(1).max(100),
      baseUrl: z.url().max(2048),
      model: z.string().trim().min(1).max(160),
      apiKey: z.string().min(1).max(8192).optional(),
      envName: z
        .string()
        .regex(/^[A-Z_][A-Z0-9_]{0,127}$/i)
        .optional(),
    })
    .strict(),
]);
export type Kind = z.infer<typeof connectionInput>['kind'];
export interface Connection {
  id: string;
  label: string;
  kind: Kind;
  model: string;
  billing: string;
  available: boolean;
  detail: string;
}
export const createSession = z
  .object({
    connectionId: z.string().min(1),
    workspacePath: z.string().nullable().optional(),
    skillId: z.string().nullable().optional(),
    mode: mode.default('ask'),
  })
  .strict();
export const message = z
  .object({
    text: z.string().trim().min(1).max(120000),
    requestId: z.string().min(1).max(160),
    interrupt: z.boolean().optional(),
  })
  .strict();
export const approval = z.object({ allow: z.boolean() }).strict();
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
  dataDir: string;
  webRoot?: string;
  selectDirectory?: () => Promise<string | null>;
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
