import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

export function sleep(ms, signal) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error('aborted'));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason ?? new Error('aborted'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function createGate() {
  let resolveGate;
  let released = false;
  const promise = new Promise((resolve) => {
    resolveGate = resolve;
  });
  return {
    promise,
    get isReleased() {
      return released;
    },
    release(value) {
      if (released) return;
      released = true;
      resolveGate(value);
    },
    async wait(signal) {
      if (released) return;
      if (signal?.aborted) throw signal.reason ?? new Error('aborted');
      await new Promise((resolve, reject) => {
        const onAbort = () => reject(signal.reason ?? new Error('aborted'));
        signal?.addEventListener('abort', onAbort, { once: true });
        promise.then(() => {
          signal?.removeEventListener('abort', onAbort);
          resolve();
        });
      });
    },
  };
}

export function createBarrier(count, { timeoutMs = 15000, holdAfterMs = 30 } = {}) {
  let arrived = 0;
  let settled = false;
  let releaseAll;
  let rejectAll;
  const labels = [];
  const allArrived = new Promise((resolve, reject) => {
    releaseAll = resolve;
    rejectAll = reject;
  });
  // Prevent unhandled rejection if timeout triggers before anyone awaits wait().
  allArrived.catch(() => {});

  let timer = null;
  function ensureTimer() {
    if (timer || settled || timeoutMs <= 0) return;
    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      rejectAll(
        new Error(
          `Barrier timed out after ${timeoutMs}ms waiting for ${count} arrivals (got ${arrived}: ${labels.join(', ')})`,
        ),
      );
    }, timeoutMs);
    timer.unref?.();
  }

  return {
    get arrivedCount() {
      return arrived;
    },
    get labels() {
      return [...labels];
    },
    async arrive(label = `caller-${arrived + 1}`, signal) {
      if (signal?.aborted) throw signal.reason ?? new Error('aborted');
      ensureTimer();
      arrived++;
      labels.push(label);
      if (arrived >= count && !settled) {
        settled = true;
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        if (holdAfterMs > 0) {
          await sleep(holdAfterMs);
        }
        releaseAll();
      }
      if (!signal) {
        await allArrived;
        return;
      }
      await new Promise((resolve, reject) => {
        const onAbort = () => reject(signal.reason ?? new Error('aborted'));
        signal.addEventListener('abort', onAbort, { once: true });
        allArrived.then(
          () => {
            signal.removeEventListener('abort', onAbort);
            resolve();
          },
          (err) => {
            signal.removeEventListener('abort', onAbort);
            reject(err);
          },
        );
      });
    },
    wait() {
      return allArrived;
    },
  };
}

function messageText(msg) {
  if (!msg) return '';
  if (typeof msg.content === 'string') return msg.content;
  if (Array.isArray(msg.content)) {
    return msg.content
      .map((part) => (typeof part === 'string' ? part : typeof part?.text === 'string' ? part.text : ''))
      .join('');
  }
  return '';
}

function matchesRule(matcher, reqInfo) {
  if (typeof matcher === 'function') return Boolean(matcher(reqInfo));
  if (matcher instanceof RegExp) return matcher.test(reqInfo.allText);
  if (typeof matcher === 'string') return reqInfo.allText.includes(matcher);
  if (matcher && typeof matcher === 'object') {
    if (matcher.model && reqInfo.model !== matcher.model) return false;
    if (matcher.auth && reqInfo.auth !== matcher.auth) return false;
    if (matcher.contains && !reqInfo.allText.includes(matcher.contains)) return false;
    if (matcher.lastUserContains && !reqInfo.lastUserText.includes(matcher.lastUserContains)) return false;
    if (matcher.lastMessageRole && reqInfo.lastMessage?.role !== matcher.lastMessageRole) return false;
    if (matcher.hasToolResult !== undefined) {
      const has = reqInfo.toolResults.length > 0;
      if (has !== matcher.hasToolResult) return false;
    }
    if (matcher.toolName) {
      const called = reqInfo.messages.some(
        (m) =>
          m.role === 'assistant' &&
          Array.isArray(m.tool_calls) &&
          m.tool_calls.some((tc) => tc.function?.name === matcher.toolName),
      );
      if (!called) return false;
    }
    return true;
  }
  return false;
}

function writeSseFrame(res, payload) {
  if (res.writableEnded || res.destroyed) return false;
  res.write(`data: ${typeof payload === 'string' ? payload : JSON.stringify(payload)}\n\n`);
  return true;
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

export async function createMockModelServer(options = {}) {
  let models = (options.models ?? ['mock-model']).map((m) =>
    typeof m === 'string' ? { id: m, object: 'model', created: 1700000000, owned_by: 'mock' } : m,
  );
  const rules = [];
  const queue = [];
  const requests = [];
  const modelCatalogRequests = [];
  const requestWaiters = [];
  let defaultHandler = null;
  let seq = 0;

  function notifyRequestWaiters() {
    for (let i = requestWaiters.length - 1; i >= 0; i--) {
      const waiter = requestWaiters[i];
      if (waiter.predicate(requests)) {
        clearTimeout(waiter.timer);
        requestWaiters.splice(i, 1);
        waiter.resolve();
      }
    }
  }

  function pickHandler(reqInfo) {
    for (let i = 0; i < rules.length; i++) {
      const rule = rules[i];
      if (matchesRule(rule.matcher, reqInfo)) {
        if (rule.once) rules.splice(i, 1);
        return rule.handler;
      }
    }
    if (queue.length > 0) return queue.shift();
    return defaultHandler;
  }

  const server = createServer(async (req, res) => {
    const startedAt = Date.now();
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = u.pathname;
    const auth = req.headers.authorization || '';

    if (req.method === 'GET' && (pathname === '/models' || pathname === '/v1/models')) {
      modelCatalogRequests.push({
        method: req.method,
        pathname,
        headers: { ...req.headers },
        auth,
        startedAt,
      });
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ object: 'list', data: models }));
      return;
    }

    if (req.method === 'POST' && (pathname === '/chat/completions' || pathname === '/v1/chat/completions')) {
      const abortController = new AbortController();
      let completedNormally = false;
      res.on('close', () => {
        if (!completedNormally && !abortController.signal.aborted) {
          abortController.abort(new Error('client_disconnected'));
        }
      });

      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Invalid JSON: ' + err.message } }));
        return;
      }

      const messages = Array.isArray(body.messages) ? body.messages : [];
      const systemText = messages
        .filter((m) => m.role === 'system')
        .map(messageText)
        .join('\n');
      const userMessages = messages.filter((m) => m.role === 'user');
      const lastUserText = messageText(userMessages.at(-1));
      const allText = messages.map(messageText).join('\n');
      const toolResults = messages
        .filter((m) => m.role === 'tool')
        .map((m) => {
          const raw = messageText(m);
          let parsed = null;
          try {
            parsed = JSON.parse(raw);
          } catch {
            // plain text tool output
          }
          return { toolCallId: m.tool_call_id, content: raw, parsed };
        });

      const record = {
        id: ++seq,
        method: req.method,
        pathname,
        headers: { ...req.headers },
        auth,
        body,
        model: typeof body.model === 'string' ? body.model : 'mock-model',
        messages,
        tools: Array.isArray(body.tools) ? body.tools : [],
        systemText,
        lastUserText,
        lastMessage: messages.at(-1) ?? null,
        allText,
        toolResults,
        startedAt,
        endedAt: null,
        status: null,
        aborted: false,
        signal: abortController.signal,
      };
      requests.push(record);
      notifyRequestWaiters();

      const handler = pickHandler(record);
      if (!handler) {
        record.status = 500;
        record.endedAt = Date.now();
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            error: {
              message: `MockModelServer: no matching rule/queue for request #${record.id} (model=${record.model}, lastUser=${record.lastUserText.slice(0, 120)})`,
            },
          }),
        );
        return;
      }

      try {
        const spec = typeof handler === 'function' ? await handler(record) : handler;
        if (abortController.signal.aborted) {
          record.aborted = true;
          record.endedAt = Date.now();
          return;
        }

        if (spec?.beforeHeaders) {
          await spec.beforeHeaders(record);
        }
        if (abortController.signal.aborted) {
          record.aborted = true;
          record.endedAt = Date.now();
          return;
        }

        if (spec?.status && spec.status !== 200) {
          record.status = spec.status;
          res.writeHead(spec.status, {
            'content-type': 'application/json; charset=utf-8',
            ...(spec.headers || {}),
          });
          const errBody =
            spec.body !== undefined
              ? typeof spec.body === 'string'
                ? spec.body
                : JSON.stringify(spec.body)
              : JSON.stringify({ error: { message: spec.errorMessage || `HTTP ${spec.status} error` } });
          res.end(errBody);
          completedNormally = true;
          record.endedAt = Date.now();
          return;
        }

        const chunkId = 'chatcmpl-' + randomUUID();
        const responseModel = spec?.model ?? record.model;
        record.status = 200;
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
          ...(spec?.headers || {}),
        });
        res.flushHeaders?.();

        const chunks = Array.isArray(spec?.chunks)
          ? spec.chunks
          : typeof spec?.text === 'string' && spec.text.length > 0
            ? [spec.text]
            : [];
        const toolCalls = Array.isArray(spec?.toolCalls) ? spec.toolCalls : [];
        let firstChunkSent = false;

        for (let i = 0; i < chunks.length; i++) {
          if (abortController.signal.aborted) break;
          if (i > 0 && spec?.chunkDelayMs) {
            await sleep(spec.chunkDelayMs, abortController.signal);
          }
          writeSseFrame(res, {
            id: chunkId,
            object: 'chat.completion.chunk',
            model: responseModel,
            choices: [{ index: 0, delta: { content: chunks[i] }, finish_reason: null }],
          });
          if (!firstChunkSent) {
            firstChunkSent = true;
            if (spec?.afterFirstChunk) await spec.afterFirstChunk(record);
            if (spec?.abortAfterFirstChunk) {
              record.aborted = true;
              record.endedAt = Date.now();
              res.destroy();
              return;
            }
          }
        }

        if (spec?.errorEvent) {
          writeSseFrame(res, { error: { message: spec.errorEvent.message || 'Stream error' } });
          res.end();
          completedNormally = true;
          record.endedAt = Date.now();
          return;
        }

        for (let index = 0; index < toolCalls.length; index++) {
          if (abortController.signal.aborted) break;
          const tc = toolCalls[index];
          const callId = tc.id || `call_${record.id}_${index}`;
          const argsStr = typeof tc.arguments === 'string' ? tc.arguments : JSON.stringify(tc.arguments ?? {});
          if (tc.chunked && argsStr.length > 4) {
            const mid = Math.floor(argsStr.length / 2);
            writeSseFrame(res, {
              id: chunkId,
              object: 'chat.completion.chunk',
              model: responseModel,
              choices: [
                {
                  index: 0,
                  delta: {
                    tool_calls: [
                      {
                        index,
                        id: callId,
                        type: 'function',
                        function: { name: tc.name, arguments: argsStr.slice(0, mid) },
                      },
                    ],
                  },
                  finish_reason: null,
                },
              ],
            });
            writeSseFrame(res, {
              id: chunkId,
              object: 'chat.completion.chunk',
              model: responseModel,
              choices: [
                {
                  index: 0,
                  delta: {
                    tool_calls: [
                      {
                        index,
                        function: { arguments: argsStr.slice(mid) },
                      },
                    ],
                  },
                  finish_reason: null,
                },
              ],
            });
          } else {
            writeSseFrame(res, {
              id: chunkId,
              object: 'chat.completion.chunk',
              model: responseModel,
              choices: [
                {
                  index: 0,
                  delta: {
                    tool_calls: [
                      {
                        index,
                        id: callId,
                        type: 'function',
                        function: { name: tc.name, arguments: argsStr },
                      },
                    ],
                  },
                  finish_reason: null,
                },
              ],
            });
          }
        }

        if (spec?.beforeFinish && !abortController.signal.aborted) {
          await spec.beforeFinish(record);
        }

        if (abortController.signal.aborted) {
          record.aborted = true;
          record.endedAt = Date.now();
          if (!res.destroyed) res.destroy();
          return;
        }

        const finishReason =
          spec?.finishReason !== undefined
            ? spec.finishReason
            : toolCalls.length > 0
              ? 'tool_calls'
              : 'stop';

        if (finishReason !== null) {
          writeSseFrame(res, {
            id: chunkId,
            object: 'chat.completion.chunk',
            model: responseModel,
            choices: [{ index: 0, delta: {}, finish_reason: finishReason }],
          });
        }

        if (spec?.usage || spec?.timings) {
          writeSseFrame(res, {
            id: chunkId,
            object: 'chat.completion.chunk',
            model: responseModel,
            choices: [],
            ...(spec.usage ? { usage: spec.usage } : {}),
            ...(spec.timings ? { timings: spec.timings } : {}),
          });
        }

        writeSseFrame(res, '[DONE]');
        res.end();
        completedNormally = true;
        record.endedAt = Date.now();
      } catch (err) {
        if (abortController.signal.aborted) {
          record.aborted = true;
          record.endedAt = Date.now();
          if (!res.destroyed) res.destroy();
          return;
        }
        record.endedAt = Date.now();
        if (!res.headersSent) {
          record.status = 500;
          res.writeHead(500, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: { message: err instanceof Error ? err.message : String(err) } }));
        } else if (!res.destroyed) {
          writeSseFrame(res, { error: { message: err instanceof Error ? err.message : String(err) } });
          res.end();
        }
      }
      return;
    }

    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { message: `Not found: ${req.method} ${pathname}` } }));
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  const port = addr.port;
  const origin = `http://127.0.0.1:${port}`;
  const baseUrl = `${origin}/v1`;

  return {
    origin,
    baseUrl,
    port,
    requests,
    modelCatalogRequests,
    setModels(next) {
      models = next.map((m) =>
        typeof m === 'string' ? { id: m, object: 'model', created: 1700000000, owned_by: 'mock' } : m,
      );
    },
    when(matcher, handler, opts = {}) {
      rules.push({ matcher, handler, once: Boolean(opts.once) });
    },
    addRule(matcher, handler, opts = {}) {
      rules.push({ matcher, handler, once: Boolean(opts.once) });
    },
    enqueue(...items) {
      queue.push(...items);
    },
    setDefault(handler) {
      defaultHandler = handler;
    },
    reset() {
      rules.length = 0;
      queue.length = 0;
      requests.length = 0;
      modelCatalogRequests.length = 0;
      defaultHandler = null;
      seq = 0;
    },
    createBarrier,
    createGate,
    waitForRequest(predicate, timeoutMs = 10000) {
      if (predicate(requests)) return Promise.resolve();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const idx = requestWaiters.findIndex((w) => w.resolve === resolve);
          if (idx >= 0) requestWaiters.splice(idx, 1);
          reject(
            new Error(
              `Timed out after ${timeoutMs}ms waiting for mock model request (seen ${requests.length} requests)`,
            ),
          );
        }, timeoutMs);
        timer.unref?.();
        requestWaiters.push({ predicate, resolve, timer });
      });
    },
    async close() {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}
