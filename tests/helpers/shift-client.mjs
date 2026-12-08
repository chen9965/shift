import http from 'node:http';
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { startShift } from '../../dist/server/index.js';

export function createTestSecrets() {
  return {
    encrypt(text) {
      return Buffer.from('test-enc:' + text, 'utf8');
    },
    decrypt(bytes) {
      const s = Buffer.from(bytes).toString('utf8');
      if (!s.startsWith('test-enc:')) throw new Error('Invalid test secret');
      return s.slice('test-enc:'.length);
    },
  };
}

export function extractBootstrapToken(launchUrl) {
  const hash = new URL(launchUrl).hash;
  const match = /^#bootstrap=(.+)$/.exec(hash);
  if (!match) throw new Error(`Missing #bootstrap token in launchUrl: ${launchUrl}`);
  return match[1];
}

export function rawHttpRequest(origin, { method = 'GET', path = '/', headers = {}, body } = {}) {
  const url = new URL(origin);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: url.hostname,
        port: Number(url.port),
        method,
        path,
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {
            // non-JSON response (e.g. HTML)
          }
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            text,
            json,
            data: json?.data,
            error: json?.error,
          });
        });
      },
    );
    req.on('error', reject);
    if (body !== undefined) {
      req.write(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
    }
    req.end();
  });
}

export async function createShiftClient(options) {
  let nextPickedDir = null;
  let nextPickedTranscript = null;
  const openedDocuments = [];
  const openSockets = new Set();

  const selectDirectory =
    options.selectDirectory ??
    (async (purpose) => {
      if (typeof nextPickedDir === 'function') return nextPickedDir(purpose);
      const picked = nextPickedDir;
      nextPickedDir = null;
      return picked;
    });

  const selectTranscript =
    options.selectTranscript ??
    (async () => {
      const picked = nextPickedTranscript;
      nextPickedTranscript = null;
      return picked;
    });

  const openDocument =
    options.openDocument ??
    (async (docPath) => {
      openedDocuments.push(docPath);
    });

  const secrets = options.secrets === null ? undefined : (options.secrets ?? createTestSecrets());

  const instance = await startShift({
    ...options,
    selectDirectory,
    selectTranscript,
    openDocument,
    secrets,
  });

  const origin = instance.origin;
  const host = new URL(origin).host;
  const bootstrapToken = extractBootstrapToken(instance.launchUrl);

  const bootRes = await fetch(origin + '/api/bootstrap', {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ token: bootstrapToken }),
  });
  if (!bootRes.ok) {
    await instance.close();
    throw new Error(`Bootstrap failed with HTTP ${bootRes.status}: ${await bootRes.text()}`);
  }
  const setCookie = bootRes.headers.get('set-cookie');
  if (!setCookie) {
    await instance.close();
    throw new Error('Bootstrap did not return Set-Cookie header');
  }
  const cookie = setCookie.split(';')[0];

  async function request(method, pathname, body, extraHeaders = {}) {
    const headers = {
      Cookie: cookie,
      ...(method === 'POST' ? { Origin: origin, 'Content-Type': 'application/json' } : {}),
      ...extraHeaders,
    };
    const res = await fetch(origin + pathname, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      // non-JSON response
    }
    return {
      status: res.status,
      ok: res.ok,
      headers: res.headers,
      text,
      json,
      data: json?.data,
      error: json?.error,
    };
  }

  async function get(pathname, extraHeaders) {
    return request('GET', pathname, undefined, extraHeaders);
  }

  async function post(pathname, body = {}, extraHeaders) {
    return request('POST', pathname, body, extraHeaders);
  }

  async function getJson(pathname) {
    const res = await get(pathname);
    if (!res.ok) {
      throw new Error(`GET ${pathname} failed (${res.status}): ${res.text}`);
    }
    return res.data;
  }

  async function postJson(pathname, body = {}) {
    const res = await post(pathname, body);
    if (!res.ok) {
      throw new Error(`POST ${pathname} failed (${res.status}): ${res.text}`);
    }
    return res.data;
  }

  function subscribeWs(wsPath) {
    const wsUrl = origin.replace(/^http:/, 'ws:') + wsPath;
    const events = [];
    const waiters = [];
    const ws = new WebSocket(wsUrl, {
      headers: {
        Origin: origin,
        Cookie: cookie,
      },
    });
    openSockets.add(ws);

    const ready = new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });

    ws.on('message', (raw) => {
      let parsed;
      try {
        parsed = JSON.parse(String(raw));
      } catch {
        return;
      }
      events.push(parsed);
      for (let i = waiters.length - 1; i >= 0; i--) {
        const w = waiters[i];
        if (w.predicate(parsed, events)) {
          clearTimeout(w.timer);
          waiters.splice(i, 1);
          w.resolve(parsed);
        }
      }
    });

    ws.on('close', () => {
      openSockets.delete(ws);
    });

    return {
      ws,
      events,
      ready,
      waitFor(predicate, timeoutMs = 15000) {
        const existing = events.find((e) => predicate(e, events));
        if (existing) return Promise.resolve(existing);
        return new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            const idx = waiters.findIndex((w) => w.resolve === resolve);
            if (idx >= 0) waiters.splice(idx, 1);
            reject(
              new Error(
                `Timed out after ${timeoutMs}ms waiting for WS event on ${wsPath} (received ${events.length} events)`,
              ),
            );
          }, timeoutMs);
          timer.unref?.();
          waiters.push({ predicate, resolve, timer });
        });
      },
      async close() {
        openSockets.delete(ws);
        if (ws.readyState === WebSocket.CLOSED) return;
        await new Promise((resolve) => {
          ws.once('close', resolve);
          ws.terminate();
        });
      },
    };
  }

  function subscribeSession(sessionId, after = 0) {
    return subscribeWs(`/ws?sessionId=${encodeURIComponent(sessionId)}&after=${after}`);
  }

  function subscribeActivity() {
    return subscribeWs('/ws?scope=activity');
  }

  async function waitUntil(fn, { timeoutMs = 15000, intervalMs = 25, label = 'condition' } = {}) {
    const deadline = Date.now() + timeoutMs;
    let lastValue;
    while (Date.now() < deadline) {
      lastValue = await fn();
      if (lastValue) return lastValue;
      await new Promise((r) => setTimeout(r, intervalMs));
    }
    throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}`);
  }

  async function grantWorkspace(dirPath) {
    nextPickedDir = dirPath;
    const res = await postJson('/api/workspaces/pick', {});
    return res.path;
  }

  async function addApiConnection({
    label = 'Mock OpenAI',
    baseUrl,
    model = 'mock-model',
    apiKey,
    envName,
    kind = 'openai-compatible',
  }) {
    return postJson('/api/connections', {
      kind,
      label,
      baseUrl,
      model,
      ...(apiKey !== undefined ? { apiKey } : {}),
      ...(envName !== undefined ? { envName } : {}),
    });
  }

  async function createSession({ connectionId, model, workspacePath = null, skillId = null, mode = 'ask' }) {
    return postJson('/api/sessions', {
      connectionId,
      model,
      workspacePath,
      skillId,
      mode,
    });
  }

  async function sendMessage(sessionId, text, opts = {}) {
    return postJson(`/api/sessions/${sessionId}/messages`, {
      text,
      requestId: opts.requestId ?? randomUUID(),
      ...(opts.interrupt !== undefined ? { interrupt: opts.interrupt } : {}),
      ...(opts.intent !== undefined ? { intent: opts.intent } : {}),
      ...(opts.completion !== undefined ? { completion: opts.completion } : {}),
      ...(opts.maxTurns !== undefined ? { maxTurns: opts.maxTurns } : {}),
      ...(opts.connectionId !== undefined ? { connectionId: opts.connectionId } : {}),
      ...(opts.model !== undefined ? { model: opts.model } : {}),
    });
  }

  async function approve(sessionId, approvalId, allow = true) {
    return postJson(`/api/sessions/${sessionId}/approvals/${approvalId}`, { allow });
  }

  async function waitForSessionStatus(sessionId, statuses, timeoutMs = 15000) {
    const wanted = new Set(Array.isArray(statuses) ? statuses : [statuses]);
    return waitUntil(
      async () => {
        const detail = await getJson(`/api/sessions/${sessionId}`);
        return wanted.has(detail.session.status) ? detail : null;
      },
      { timeoutMs, label: `session ${sessionId} status in [${[...wanted].join(',')}]` },
    );
  }

  async function waitForTeamStatus(teamId, statuses, timeoutMs = 15000) {
    const wanted = new Set(Array.isArray(statuses) ? statuses : [statuses]);
    return waitUntil(
      async () => {
        const team = await getJson(`/api/teams/${teamId}`);
        return wanted.has(team.status) ? team : null;
      },
      { timeoutMs, label: `team ${teamId} status in [${[...wanted].join(',')}]` },
    );
  }

  async function waitForApproval(sessionId, timeoutMs = 15000) {
    return waitUntil(
      async () => {
        const detail = await getJson(`/api/sessions/${sessionId}`);
        const resolved = new Set(
          detail.events.filter((e) => e.kind === 'approval.resolved').map((e) => e.data.id),
        );
        const pending = detail.events.find(
          (e) => e.kind === 'approval.request' && !resolved.has(e.data.id),
        );
        return pending ?? null;
      },
      { timeoutMs, label: `pending approval on session ${sessionId}` },
    );
  }

  async function startAutoApprover({ filter } = {}) {
    const sub = subscribeActivity();
    await sub.ready;
    const approved = new Set();
    const handleNotice = async (ev) => {
      if (ev.kind !== 'team.notice' || ev.data?.phase !== 'approval') return;
      const { childSessionId, approvalId } = ev.data;
      if (!childSessionId || !approvalId || approved.has(approvalId)) return;
      if (filter && !filter(ev.data)) return;
      approved.add(approvalId);
      try {
        await approve(childSessionId, approvalId, true);
      } catch {
        // approval may have already been resolved or cancelled
      }
    };
    sub.ws.on('message', (raw) => {
      try {
        void handleNotice(JSON.parse(String(raw)));
      } catch {
        // ignore
      }
    });
    return {
      sub,
      approved,
      close: () => sub.close(),
    };
  }

  return {
    instance,
    origin,
    host,
    cookie,
    bootstrapToken,
    openedDocuments,
    setNextPickedDir(dir) {
      nextPickedDir = dir;
    },
    setNextPickedTranscript(file) {
      nextPickedTranscript = file;
    },
    get,
    post,
    getJson,
    postJson,
    rawRequest: (opts) => rawHttpRequest(origin, opts),
    subscribeSession,
    subscribeActivity,
    subscribeWs,
    waitUntil,
    grantWorkspace,
    addApiConnection,
    createSession,
    sendMessage,
    approve,
    waitForSessionStatus,
    waitForTeamStatus,
    waitForApproval,
    startAutoApprover,
    async close() {
      for (const sock of [...openSockets]) {
        try {
          sock.terminate();
        } catch {
          // ignore
        }
      }
      openSockets.clear();
      await instance.close();
    },
  };
}
