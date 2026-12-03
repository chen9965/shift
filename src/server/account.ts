import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { executable, runnerEnv, type Profile, type Runner } from './connections.js';
import { clientInfo, Lines, Rpc, type Wire } from './runner-transport.js';
import { fail, reason } from './protocol.js';

function googleWindows(groups: unknown) {
  if (!Array.isArray(groups)) throw new Error('Google 客户端未返回额度窗口。');
  return groups.flatMap((group: Wire) => {
    if (!group || typeof group.name !== 'string' || !Array.isArray(group.buckets)) return [];
    return group.buckets.flatMap((b: Wire) => {
      const fraction = b?.remaining_fraction;
      if (typeof fraction !== 'number' || !Number.isFinite(fraction) || fraction < 0 || fraction > 1) return [];
      const period = b.window;
      const name = period === '5h' ? '5 小时' : period === 'weekly' ? '每周' : period || b.id;
      if (typeof name !== 'string' || !name) return [];
      const reset = typeof b.reset_time === 'string' ? Date.parse(b.reset_time) : NaN;
      return [{
        name: group.name + ' · ' + name,
        usedPercent: Math.round((1 - fraction) * 10000) / 100,
        resetsAt: Number.isFinite(reset) && reset > 0 ? reset : null,
        durationMinutes: period === '5h' ? 300 : period === 'weekly' ? 10080 : null,
      }];
    });
  });
}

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
  if (p.kind === 'routing-group') return { ...base, source: '用户配置的账户组', detail: '各次尝试的实际连接记录在会话中。' };
  if (p.baseUrl) return { ...base, source: '配置的 API 端点', detail: '模型目录和推理请求均使用此连接的端点与凭据。' };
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
  const acp = google || p.kind === 'opencode';
  const io = new Lines(
    bin,
    google ? ['acp', '--sandbox', '--log-file', path.join(cwd, 'acp-connection.log')] : acp ? ['acp'] : ['app-server'],
    cwd,
    new AbortController().signal,
    runnerEnv(p),
  );
  try {
    const rpc = new Rpc(io, acp);
    if (acp) {
      const info = await rpc.call(
        'initialize',
        { protocolVersion: 1, clientCapabilities: {}, clientInfo },
        35000,
      );
      const data = {
        ...base,
        source: p.label + ' ACP · initialize',
        client: info.agentInfo?.name ?? null,
        authMethods: (info.authMethods || []).map((m: Wire) => ({ id: m.id, name: m.name })),
        detail: 'ACP 已连接。登录状态在首次任务时由客户端验证。',
        quotaError: null as string | null,
      };
      if (!google) return data;
      try {
        const { stdout } = await promisify(execFile)(bin, ['usage', '--json'], {
          cwd, env: runnerEnv(p), windowsHide: true, timeout: 25000, maxBuffer: 256000,
        });
        const result = JSON.parse(stdout);
        data.windows = googleWindows(result.command?.data?.groups);
        data.source += ' + agy usage';
      } catch {
        data.quotaError = '当前 Google 客户端未能读取账户额度。';
      }
      return data;
    }
    await rpc.call(
      'initialize',
      { clientInfo, capabilities: {} },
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
