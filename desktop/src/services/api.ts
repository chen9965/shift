import type {
  ActivitySnapshot,
  AppStateSnapshot,
  ApprovalPolicy,
  ArtifactLocation,
  ConnectCatalogEntry,
  ConnectProviderInput,
  ConnectProviderResult,
  Connection,
  ConnectionConfig,
  ConnectionGroup,
  ConnectionModelsCatalog,
  ConnectionProviderGuide,
  CreateConnectionGroupInput,
  CreateConnectionInput,
  CreatePermissionRuleInput,
  CreateSessionInput,
  GoalAction,
  MagpieDiscoveryResult,
  PermissionRule,
  ResolveApprovalOptions,
  SendMessageInput,
  Session,
  SessionDiff,
  SessionGoal,
  SessionSnapshot,
  ShiftEvent,
  TeamRun,
  UpdateConnectionInput,
  ViewStateRecord,
} from '@/types/protocol';
import { isApiConnectionKind } from '@/utils/format';

export class ShiftApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = 'ShiftApiError';
    this.code = code;
    this.status = status;
  }
}

export interface TeamFileOverlap {
  path: string;
  sessionIds: string[];
}

export interface TeamDiffOverlaps {
  overlaps: TeamFileOverlap[];
  bySession: Record<string, string[]>;
}

interface ApiEnvelope<T> {
  data?: T;
  error?: {
    code?: string;
    message?: string;
  };
}

let bootstrapPromise: Promise<void> | null = null;

function extractBootstrapTokenFromHash(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const rawHash = window.location.hash;
  if (!rawHash || rawHash.length <= 1) {
    return null;
  }
  const raw = rawHash.startsWith('#') ? rawHash.slice(1) : rawHash;
  const params = new URLSearchParams(raw);
  const token = params.get('bootstrap');
  return token && token.trim().length > 0 ? token.trim() : null;
}

function clearLocationFragment(): void {
  if (typeof window === 'undefined') {
    return;
  }
  if (window.location.hash) {
    const cleanUrl = `${window.location.pathname}${window.location.search}`;
    window.history.replaceState(null, '', cleanUrl);
  }
}

export async function ensureBootstrapped(): Promise<void> {
  if (bootstrapPromise) {
    return bootstrapPromise;
  }
  bootstrapPromise = (async () => {
    const token = extractBootstrapTokenFromHash();
    if (!token) {
      return;
    }
    try {
      const response = await fetch('/api/bootstrap', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ token }),
      });
      const payload = (await response.json().catch(() => ({}))) as ApiEnvelope<unknown>;
      if (!response.ok || payload.error) {
        throw new ShiftApiError(
          payload.error?.code || 'BOOTSTRAP_FAILED',
          payload.error?.message || `会话鉴权失败 (${response.status})`,
          response.status,
        );
      }
    } finally {
      clearLocationFragment();
    }
  })();

  return bootstrapPromise;
}

export async function requestApi<T>(path: string, options: RequestInit = {}): Promise<T> {
  await ensureBootstrapped();

  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');
  if (options.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...options,
      credentials: 'same-origin',
      headers,
    });
  } catch (err) {
    if (
      options.signal?.aborted ||
      (err instanceof DOMException && err.name === 'AbortError')
    ) {
      throw err;
    }
    throw new ShiftApiError('NETWORK_ERROR', '无法连接本地 Shift 服务，请检查应用进程状态', 0);
  }

  let payload: ApiEnvelope<T> | null = null;
  try {
    payload = (await response.json()) as ApiEnvelope<T>;
  } catch {
    if (!response.ok) {
      throw new ShiftApiError('HTTP_ERROR', `请求失败 (${response.status})`, response.status);
    }
    throw new ShiftApiError('INVALID_RESPONSE', '本地服务返回了无法解析的响应格式', response.status);
  }

  if (!response.ok || payload?.error) {
    throw new ShiftApiError(
      payload?.error?.code || `HTTP_${response.status}`,
      payload?.error?.message || `请求未完成 (${response.status})`,
      response.status,
    );
  }

  return payload.data as T;
}

export const shiftApi = {
  getState(): Promise<AppStateSnapshot> {
    return requestApi<AppStateSnapshot>('/api/state', { method: 'GET' });
  },

  getActivity(): Promise<ActivitySnapshot> {
    return requestApi<ActivitySnapshot>('/api/activity', { method: 'GET' });
  },

  pickWorkspace(): Promise<{ path: string | null }> {
    return requestApi<{ path: string | null }>('/api/workspaces/pick', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  getConnectionModels(connectionId: string, signal?: AbortSignal): Promise<ConnectionModelsCatalog> {
    return requestApi<ConnectionModelsCatalog>(
      `/api/connections/${encodeURIComponent(connectionId)}/models`,
      {
        method: 'GET',
        signal,
      },
    );
  },

  getConnectionProviders(): Promise<ConnectionProviderGuide[]> {
    return requestApi<ConnectionProviderGuide[]>('/api/connections/providers', {
      method: 'GET',
    });
  },

  getConnectCatalog(): Promise<ConnectCatalogEntry[]> {
    return requestApi<ConnectCatalogEntry[]>('/api/connect/catalog', {
      method: 'GET',
    });
  },

  connectProvider(input: ConnectProviderInput): Promise<ConnectProviderResult> {
    const body: Record<string, string> = {
      providerId: input.providerId,
    };
    if (typeof input.apiKey === 'string' && input.apiKey.trim().length > 0) {
      body.apiKey = input.apiKey.trim();
    }
    return requestApi<ConnectProviderResult>('/api/connect', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  getConnectionGroups(): Promise<ConnectionGroup[]> {
    return requestApi<ConnectionGroup[]>('/api/connection-groups', {
      method: 'GET',
    });
  },

  createConnectionGroup(input: CreateConnectionGroupInput): Promise<ConnectionGroup> {
    return requestApi<ConnectionGroup>('/api/connection-groups', {
      method: 'POST',
      body: JSON.stringify({
        label: input.label.trim(),
        model: input.model.trim(),
        connectionIds: input.connectionIds,
      }),
    });
  },

  updateConnectionGroup(id: string, input: CreateConnectionGroupInput): Promise<ConnectionGroup> {
    return requestApi<ConnectionGroup>(`/api/connection-groups/${encodeURIComponent(id)}`, {
      method: 'POST',
      body: JSON.stringify({
        label: input.label.trim(),
        model: input.model.trim(),
        connectionIds: input.connectionIds,
      }),
    });
  },

  getConnectionConfig(connectionId: string): Promise<ConnectionConfig> {
    return requestApi<ConnectionConfig>(
      `/api/connections/${encodeURIComponent(connectionId)}/config`,
      { method: 'GET' },
    );
  },

  updateConnectionConfig(connectionId: string, input: UpdateConnectionInput): Promise<Connection> {
    if (isApiConnectionKind(input.kind)) {
      const apiInput = input as Extract<UpdateConnectionInput, { baseUrl: string }>;
      const body: Record<string, string | boolean> = {
        kind: apiInput.kind,
        label: apiInput.label.trim(),
        baseUrl: apiInput.baseUrl.trim(),
      };
      if (apiInput.model && apiInput.model.trim()) {
        body.model = apiInput.model.trim();
      }
      if (apiInput.clearCredential) {
        body.clearCredential = true;
      } else {
        if (apiInput.apiKey && apiInput.apiKey.trim()) {
          body.apiKey = apiInput.apiKey.trim();
        }
        if (apiInput.envName && apiInput.envName.trim()) {
          body.envName = apiInput.envName.trim();
        }
      }
      return requestApi<Connection>(
        `/api/connections/${encodeURIComponent(connectionId)}/config`,
        {
          method: 'POST',
          body: JSON.stringify(body),
        },
      );
    }

    const runnerInput = input as Extract<UpdateConnectionInput, { kind: 'codex' | 'claude' | 'antigravity' | 'opencode' }>;
    const body: Record<string, string> = {
      kind: runnerInput.kind,
      label: runnerInput.label.trim(),
    };
    if (runnerInput.model && runnerInput.model.trim()) {
      body.model = runnerInput.model.trim();
    }
    if (
      (runnerInput.kind === 'codex' || runnerInput.kind === 'claude') &&
      runnerInput.profileDir &&
      runnerInput.profileDir.trim()
    ) {
      body.profileDir = runnerInput.profileDir.trim();
    }
    return requestApi<Connection>(
      `/api/connections/${encodeURIComponent(connectionId)}/config`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    );
  },

  discoverMagpie(): Promise<MagpieDiscoveryResult> {
    return requestApi<MagpieDiscoveryResult>('/api/connections/magpie/discover', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  createSession(input: CreateSessionInput): Promise<Session> {
    const body: Record<string, string | null> = {
      connectionId: input.connectionId,
    };
    if ('model' in input && input.model !== undefined) {
      body.model = input.model;
    }
    if (input.workspacePath) {
      body.workspacePath = input.workspacePath;
    }
    if (input.skillId) {
      body.skillId = input.skillId;
    }
    if (input.mode) {
      body.mode = input.mode;
    }
    if (input.approvalPolicy) {
      body.approvalPolicy = input.approvalPolicy;
    }
    return requestApi<Session>('/api/sessions', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  setSessionApprovalPolicy(sessionId: string, policy: ApprovalPolicy): Promise<Session> {
    return requestApi<Session>(`/api/sessions/${encodeURIComponent(sessionId)}/approval-policy`, {
      method: 'POST',
      body: JSON.stringify({ policy }),
    });
  },

  setTeamApprovalPolicy(teamId: string, policy: ApprovalPolicy): Promise<TeamRun> {
    return requestApi<TeamRun>(`/api/teams/${encodeURIComponent(teamId)}/approval-policy`, {
      method: 'POST',
      body: JSON.stringify({ policy }),
    });
  },

  getSession(sessionId: string): Promise<SessionSnapshot> {
    return requestApi<SessionSnapshot>(`/api/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'GET',
    });
  },

  attachWorkspace(sessionId: string, workspacePath: string): Promise<Session> {
    return requestApi<Session>(`/api/sessions/${encodeURIComponent(sessionId)}/workspace`, {
      method: 'POST',
      body: JSON.stringify({ path: workspacePath }),
    });
  },

  sendMessage(sessionId: string, input: SendMessageInput): Promise<{ turnId: string }> {
    const payload: Record<string, string | number | boolean | null> = {
      text: input.text,
      requestId: input.requestId,
    };
    if (input.interrupt) {
      payload.interrupt = true;
    }
    if (input.connectionId) {
      payload.connectionId = input.connectionId;
    }
    if ('model' in input && input.model !== undefined) {
      payload.model = input.model;
    }
    if (input.intent) {
      payload.intent = input.intent;
    }
    if (input.approvalPolicy) {
      payload.approvalPolicy = input.approvalPolicy;
    }
    if (typeof input.completion === 'string' && input.completion.trim().length > 0) {
      payload.completion = input.completion.trim();
    }
    if (
      typeof input.maxTurns === 'number' &&
      Number.isInteger(input.maxTurns) &&
      input.maxTurns >= 1 &&
      input.maxTurns <= 100
    ) {
      payload.maxTurns = input.maxTurns;
    }
    return requestApi<{ turnId: string }>(`/api/sessions/${encodeURIComponent(sessionId)}/messages`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getSessionGoal(sessionId: string): Promise<SessionGoal | null> {
    return requestApi<SessionGoal | null>(`/api/sessions/${encodeURIComponent(sessionId)}/goal`, {
      method: 'GET',
    });
  },

  actOnSessionGoal(
    sessionId: string,
    action: GoalAction,
    requestId: string,
  ): Promise<SessionGoal | null> {
    return requestApi<SessionGoal | null>(`/api/sessions/${encodeURIComponent(sessionId)}/goal`, {
      method: 'POST',
      body: JSON.stringify({ action, requestId }),
    });
  },

  cancelSession(sessionId: string): Promise<{ cancelled: boolean }> {
    return requestApi<{ cancelled: boolean }>(`/api/sessions/${encodeURIComponent(sessionId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  listPermissionRules(workspacePath?: string | null): Promise<PermissionRule[]> {
    const query = workspacePath ? `?workspace=${encodeURIComponent(workspacePath)}` : '';
    return requestApi<PermissionRule[]>(`/api/permission-rules${query}`, {
      method: 'GET',
    });
  },

  addPermissionRule(input: CreatePermissionRuleInput): Promise<PermissionRule> {
    return requestApi<PermissionRule>('/api/permission-rules', {
      method: 'POST',
      body: JSON.stringify({
        effect: input.effect,
        pattern: input.pattern.trim(),
        scope: input.scope ?? 'workspace',
        ...(input.workspacePath ? { workspacePath: input.workspacePath } : {}),
      }),
    });
  },

  deletePermissionRule(ruleId: string): Promise<{ deleted: boolean }> {
    return requestApi<{ deleted: boolean }>(
      `/api/permission-rules/${encodeURIComponent(ruleId)}/delete`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    );
  },

  resolveApproval(
    sessionId: string,
    approvalId: string,
    allow: boolean,
    options?: ApprovalPolicy | ResolveApprovalOptions,
  ): Promise<{ accepted: boolean; ruleId?: string }> {
    const opts: ResolveApprovalOptions =
      typeof options === 'string' ? { rememberPolicy: options } : (options ?? {});
    const body: Record<string, unknown> = { allow };
    if (allow && opts.rememberPolicy) body.rememberPolicy = opts.rememberPolicy;
    if (allow && opts.rememberRule) {
      body.rememberRule = opts.rememberRule;
      if (opts.rememberScope) body.rememberScope = opts.rememberScope;
    }
    if (!allow && opts.reason && opts.reason.trim()) {
      body.reason = opts.reason.trim();
    }
    return requestApi<{ accepted: boolean; ruleId?: string }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/approvals/${encodeURIComponent(approvalId)}`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    );
  },

  getSessionDiff(sessionId: string): Promise<SessionDiff> {
    return requestApi<SessionDiff>(`/api/sessions/${encodeURIComponent(sessionId)}/diff`, {
      method: 'GET',
    });
  },

  setReviewBase(sessionId: string, ref: string | null): Promise<SessionDiff> {
    const cleanRef = typeof ref === 'string' && ref.trim().length > 0 ? ref.trim() : null;
    return requestApi<SessionDiff>(
      `/api/sessions/${encodeURIComponent(sessionId)}/review-base`,
      {
        method: 'POST',
        body: JSON.stringify({ ref: cleanRef }),
      },
    );
  },

  applySessionDiff(sessionId: string, baseline: string, options: {manualReview?:boolean; reapply?:boolean} = {}): Promise<{ applied: boolean }> {
    return requestApi<{ applied: boolean }>(`/api/sessions/${encodeURIComponent(sessionId)}/apply`, {
      method: 'POST',
      body: JSON.stringify({ baseline, ...options }),
    });
  },

  createConnection(input: CreateConnectionInput): Promise<Connection> {
    if (isApiConnectionKind(input.kind)) {
      const apiInput = input as Extract<CreateConnectionInput, { baseUrl: string }>;
      const body: Record<string, string> = {
        kind: apiInput.kind,
        label: apiInput.label.trim(),
        baseUrl: apiInput.baseUrl.trim(),
      };
      if (apiInput.model && apiInput.model.trim()) {
        body.model = apiInput.model.trim();
      }
      if (apiInput.apiKey && apiInput.apiKey.trim()) {
        body.apiKey = apiInput.apiKey.trim();
      }
      if (apiInput.envName && apiInput.envName.trim()) {
        body.envName = apiInput.envName.trim();
      }
      return requestApi<Connection>('/api/connections', {
        method: 'POST',
        body: JSON.stringify(body),
      });
    }

    const body: Record<string, string> = {
      kind: input.kind,
      label: input.label.trim(),
    };
    if (input.model && input.model.trim()) {
      body.model = input.model.trim();
    }
    if (
      (input.kind === 'codex' || input.kind === 'claude') &&
      'profileDir' in input &&
      input.profileDir
    ) {
      body.profileDir = input.profileDir;
    }
    return requestApi<Connection>('/api/connections', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  importTranscript(): Promise<Session | null> {
    return requestApi<Session | null>('/api/import', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  reviewFile(sessionId: string, filePath: string, baseline: string): Promise<ShiftEvent> {
    return requestApi<ShiftEvent>(`/api/sessions/${encodeURIComponent(sessionId)}/review`, {
      method: 'POST',
      body: JSON.stringify({ path: filePath, baseline }),
    });
  },

  getArtifact(sessionId: string, resultSeq: number): Promise<ArtifactLocation> {
    return requestApi<ArtifactLocation>(
      `/api/sessions/${encodeURIComponent(sessionId)}/artifacts/${encodeURIComponent(String(resultSeq))}`,
      { method: 'GET' },
    );
  },

  deleteSession(sessionId: string): Promise<{ deleted: true }> {
    return requestApi<{ deleted: true }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/delete`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    );
  },

  deleteConnection(connectionId: string): Promise<{ deleted: true }> {
    return requestApi<{ deleted: true }>(
      `/api/connections/${encodeURIComponent(connectionId)}/delete`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    );
  },

  deleteConnectionGroup(groupId: string): Promise<{ deleted: true }> {
    return requestApi<{ deleted: true }>(
      `/api/connection-groups/${encodeURIComponent(groupId)}/delete`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    );
  },

  getTeamOverlaps(teamId: string): Promise<TeamDiffOverlaps> {
    return requestApi<TeamDiffOverlaps>(
      `/api/teams/${encodeURIComponent(teamId)}/overlaps`,
      { method: 'GET' },
    );
  },

  getViewState<T = unknown>(key: string): Promise<ViewStateRecord<T>> {
    const encodedKey = encodeURIComponent(key).replace(/%3A/gi, ':');
    return requestApi<ViewStateRecord<T>>(`/api/view-state/${encodedKey}`, {
      method: 'GET',
    });
  },

  setViewState<T = unknown>(
    key: string,
    value: T | null,
    expectedRevision: number,
  ): Promise<ViewStateRecord<T>> {
    const encodedKey = encodeURIComponent(key).replace(/%3A/gi, ':');
    return requestApi<ViewStateRecord<T>>(`/api/view-state/${encodedKey}`, {
      method: 'POST',
      body: JSON.stringify({ value, expectedRevision }),
    });
  },
};
