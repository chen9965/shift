import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { executable, runnerEnv, type Profile, type Runner } from './connections.js';
import { Lines, Rpc, type Wire } from './runner-transport.js';
import { fail, reason } from './protocol.js';

export async function inspectConnection(p: Profile, cwd: string) {
  const base = {
    id: p.id,
    kind: p.kind,
    observedAt: Date.now(),
    profileDir: p.profileDir,
    account: null as string | null,
    plan: null as string | null,
    authenticated: null as boolean | null,
    windows: [] as {
      name: string;
      usedPercent: number;
      resetsAt: number | null;
      durationMinutes: number | null;
    }[],
  };
  if (p.baseUrl) return { ...base, source: '配置的 API 端点', detail: '端点及凭据只在发送任务时使用。' };
  const bin = executable(p.kind as Runner);
  if (!bin) fail(409, 'client_missing', '未找到官方客户端。');
  if (p.kind === 'claude') {
    const { stdout } = await promisify(execFile)(bin, ['auth', 'status', '--json'], {
      cwd,
      env: runnerEnv(p),
      windowsHide: true,
      timeout: 25000,
      maxBuffer: 256000,
    });
    const d = JSON.parse(stdout);
    return {
      ...base,
      account: d.email ?? null,
      plan: d.subscriptionType ?? null,
      authMethod: d.authMethod ?? null,
      authenticated: typeof d.loggedIn === 'boolean' ? d.loggedIn : null,
      source: 'Claude Code · auth status',
      detail: '客户端报告本机登录配置，服务端在发送任务时验证凭据。',
    };
  }
  const google = p.kind === 'antigravity';
  const io = new Lines(
    bin,
    google ? ['acp', '--sandbox', '--log-file', path.join(cwd, 'acp-connection.log')] : ['app-server'],
    cwd,
    new AbortController().signal,
    runnerEnv(p),
  );
  try {
    const rpc = new Rpc(io, google);
    if (google) {
      const info = await rpc.call(
        'initialize',
        { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'shift', version: '0.1.0' } },
        35000,
      );
      return {
        ...base,
        source: 'Antigravity ACP · initialize',
        client: info.agentInfo?.name ?? null,
        authMethods: (info.authMethods || []).map((m: Wire) => ({ id: m.id, name: m.name })),
        detail: 'ACP 已连接。登录状态在首次任务时由客户端验证。',
      };
    }
    await rpc.call(
      'initialize',
      { clientInfo: { name: 'shift', version: '0.1.0' }, capabilities: {} },
      35000,
    );
    rpc.note('initialized');
    const info = await rpc.call('account/read', { refreshToken: false }, 35000);
    const data = {
      ...base,
      source: 'Codex app-server · account/read',
      authenticated: !!info.account,
      account: info.account?.email ?? null,
      plan: info.account?.planType ?? null,
      accountType: info.account?.type ?? null,
      quotaError: null as string | null,
    };
    if (info.account?.type === 'chatgpt') {
      try {
        const result = await rpc.call('account/rateLimits/read', {}, 35000);
        const metrics: Wire[] = result.rateLimitsByLimitId
          ? Object.values(result.rateLimitsByLimitId)
          : [result.rateLimits];
        for (const m of metrics.filter(Boolean))
          for (const k of ['primary', 'secondary']) {
            const w = m[k];
            if (typeof w?.usedPercent !== 'number') continue;
            data.windows.push({
              name: (m.limitName || m.limitId || 'Codex') + ' · ' + k,
              usedPercent: w.usedPercent,
              resetsAt: typeof w.resetsAt === 'number' ? w.resetsAt * 1000 : null,
              durationMinutes: w.windowDurationMins ?? null,
            });
          }
        data.source += ' + account/rateLimits/read';
      } catch (e) {
        data.quotaError = reason(e);
      }
    }
    return data;
  } finally {
    await io.close();
  }
}
