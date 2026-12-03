import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';
import { Store } from './store.js';
import { Connections } from './connections.js';
import { providerGuides } from './provider-endpoints.js';
import { discoverMagpie } from './magpie.js';
import { Engine } from './engine.js';
import { Teams } from './teams.js';
import { executionDirectory, openWorkSession } from './work-session.js';
import { legacySessions } from './legacy.js';
import { activity, activityKinds } from './activity.js';
import { inspectConnection } from './account.js';
import { ModelCatalogs } from './models.js';
import { Connect } from './connect.js';
import { SkillMarket } from './market.js';
import { diff, apply, previewChange, resolveReviewBase } from './git.js';
import { Transcripts } from './transcript-library.js';
import { viewState } from './view-state.js';
import { writtenArtifact, previewArtifact, resolveFileReferences, openFileReference } from './artifacts.js';
import {
  ApiError,
  approval,
  createSession,
  fail,
  message,
  publicSession,
  reason,
  reviewBase,
  type ServiceOptions,
} from './protocol.js';
const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.webp': 'image/webp',
};
async function body(req: IncomingMessage) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || ''))
    fail(415, 'content_type', '请求需要 JSON。');
  let length = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 1024 * 1024) fail(413, 'body_limit', '请求内容过大。');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    fail(400, 'json', '请求不是有效的 JSON。');
  }
}
function json(res: ServerResponse, code: number, data: object) {
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(data));
}
function safeEqual(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export async function startShift(options: ServiceOptions) {
  if (!path.isAbsolute(options.dataDir)) throw new Error('dataDir 需要绝对路径。');
  await mkdir(options.dataDir, { recursive: true });
  const dir = await realpath(options.dataDir);
  const lock = new DatabaseSync(path.join(dir, 'runtime-lock.sqlite'));
  try {
    lock.exec('BEGIN EXCLUSIVE; CREATE TABLE IF NOT EXISTS owner(pid INTEGER)');
  } catch {
    lock.close();
    throw new Error('已有 Shift 进程正在使用这个数据目录。');
  }
  let store: Store;
  try {
    store = new Store(dir);
    store.recover();
  } catch (e) {
    lock.close();
    throw e;
  }
  const connections = new Connections(store, options.secrets),
    catalogs = new ModelCatalogs(connections, dir),
    connect = new Connect(store, connections, catalogs),
    market = new SkillMarket(store, options.marketFetch),
    engine = new Engine(store, connections, market),
    transcripts = new Transcripts(store);
  const workspaceGrants = new Set<string>(),
    busy = new Set<string>(),
    applying = new Set<string>();
  const tickets = new Set<string>(),
    cookies = new Set<string>();
  const ws = new WebSocketServer({ noServer: true, maxPayload: 4096, perMessageDeflate: false });
  const sessions = new Map<WebSocket, string>();
  const teams = new Teams(engine, (teamId) => {
    for (const [socket, scope] of sessions) if (scope === '@activity')
      deliver(socket, { kind: 'team.changed', teamId, seq: 0 });
  });
  let origin = '',
    host = '',
    closing = false;
  const cookieName = 'shift_' + randomBytes(8).toString('hex');
  function authorized(req: IncomingMessage) {
    const token = (req.headers.cookie || '')
      .split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith(cookieName + '='))
      ?.slice(cookieName.length + 1);
    return !!token && cookies.has(token);
  }
  async function workspace(p: string) {
    const actual = await realpath(p);
    if (!workspaceGrants.has(actual)) fail(403, 'workspace_grant', '请从本机目录选择器选择这个文件夹。');
    if (!(await stat(actual)).isDirectory()) fail(400, 'not_directory', '需要一个文件夹。');
    return actual;
  }
  const server = createServer(async (req, res) => {
    try {
      if (closing) fail(503, 'closing', 'Shift 正在关闭。');
      if (req.headers.host !== host) fail(403, 'host', '主机不匹配。');
      const u = new URL(req.url || '/', origin),
        route = u.pathname;
      const post = req.method === 'POST';
      if (post && req.headers.origin !== origin) fail(403, 'origin', '请求来源不匹配。');
      res.setHeader('x-content-type-options', 'nosniff');
      res.setHeader('referrer-policy', 'no-referrer');
      res.setHeader(
        'content-security-policy',
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' " +
          origin.replace('http:', 'ws:') +
          "; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
      );
      if (route === '/preview/frame' && req.method === 'GET') {
        // This document has an opaque origin, including if its URL is opened directly.
        res.setHeader('content-security-policy', "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'");
        res.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=(), display-capture=(), payment=(), usb=(), serial=(), clipboard-read=(), clipboard-write=()');
        res.setHeader('cache-control','no-store');
        res.setHeader('content-type','text/html; charset=utf-8');
        res.end('<!doctype html><meta charset="utf-8"><script>if(parent!==window){const host=new URL(location.href).origin;addEventListener("message",function receive(e){if(e.source!==parent||e.origin!==host||typeof e.data?.html!=="string")return;removeEventListener("message",receive);document.open();document.addEventListener("securitypolicyviolation",ev=>{if(["script-src-elem","style-src-elem","img-src","connect-src","font-src"].includes(ev.effectiveDirective))parent.postMessage("shift:preview-resource-blocked",host)},{once:true});document.write(e.data.html);document.close()});parent.postMessage("shift:preview-ready",host)}</script>');
        return;
      }
      if (route === '/api/bootstrap' && post) {
        const input = z.object({ token: z.string().max(160) }).parse(await body(req));
        const match = [...tickets].find((t) => safeEqual(t, input.token));
        if (!match) fail(401, 'bootstrap', '启动凭证已使用或已失效。');
        tickets.delete(match);
        const token = randomBytes(32).toString('hex');
        cookies.add(token);
        res.setHeader('set-cookie', cookieName + '=' + token + '; HttpOnly; SameSite=Strict; Path=/');
        json(res, 200, { data: { ready: true } });
        return;
      }
      if (!route.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') fail(405, 'method', '不支持的请求方式。');
        if (!options.webRoot) fail(404, 'no_renderer', '桌面资源尚未配置。');
        const root = await realpath(options.webRoot);
        const requested = decodeURIComponent(route === '/' ? '/index.html' : route).slice(1);
        if (requested.split(/[\\/]/).some((p) => !p || p === '.' || p === '..' || p.includes(':')))
          fail(404, 'asset', '找不到桌面资源。');
        let file: string;
        try {
          file = await realpath(path.join(root, requested));
        } catch {
          fail(404, 'asset', '找不到桌面资源。');
        }
        const relative = path.relative(root, file);
        if (
          !relative ||
          relative.startsWith('..' + path.sep) ||
          relative === '..' ||
          path.isAbsolute(relative)
        )
          fail(404, 'asset', '找不到桌面资源。');
        // Electron's virtual asar filesystem supplies the same stat/read API.
        if (!(await stat(file)).isFile()) fail(404, 'asset', '找不到桌面资源。');
        res.writeHead(200, {
          'content-type': mime[path.extname(file)] || 'application/octet-stream',
          'cache-control': route === '/' ? 'no-store' : 'no-cache',
        });
        if (req.method === 'HEAD') res.end();
        else
          createReadStream(file)
            .on('error', () => res.destroy())
            .pipe(res);
        return;
      }
      if (!authorized(req)) fail(401, 'authentication', '请从桌面窗口重新打开 Shift。');
      if (!post && req.method !== 'GET') fail(405, 'method', '不支持的请求方式。');
      const input = post ? await body(req) : {};
      const resource = route.split('/').slice(2);
      let data: unknown;
      if (route === '/api/state' && !post)
        data = { sessions: store.list().map(publicSession), selection: connections.defaultSelection(), connections: connections.list(), skills: market.available(), employees: market.employees(), teams: teams.list() };
      else if (!post && route === '/api/connect/catalog') data = connect.catalog();
      else if (post && route === '/api/connect') data = await connect.configure(input);
      else if (route === '/api/employees') data = post ? market.employeeChange(input) : market.employees();
      else if (route === '/api/teams')
        data = post ? await teams.create(input, workspace) : teams.list();
      else if (resource[0] === 'teams' && resource[1] && resource.length === 2)
        data = post ? teams.act(resource[1], input) : teams.details(resource[1]);
      else if (resource[0] === 'market' && resource.length === 2) {
        const params = u.searchParams, refresh = params.get('refresh') === '1';
        const repo = params.get('repository') || '', name = params.get('name') || '', revision = params.get('revision');
        if (!post && resource[1] === 'discover') data = await market.discover(Number(params.get('page') || '1'), refresh);
        else if (!post && resource[1] === 'installed-detail') data = await market.installedDetail(params.get('id') || '');
        else if (!post && resource[1] === 'update') data = await market.updateInfo(params.get('id') || '');
        else if (!post && resource[1] === 'sources') data = await market.sources(Number(params.get('page') || '1'), refresh);
        else if (!post && resource[1] === 'search') data = await market.search(params.get('q') || '', refresh);
        else if (!post && resource[1] === 'repository') data = await market.repository(repo, refresh, revision);
        else if (!post && resource[1] === 'detail') data = await market.detail(repo, name, revision);
        else if (!post && resource[1] === 'installed') data = market.installed();
        else if (!post && resource[1] === 'local-sources') data = market.local.sources();
        else if (post && resource[1] === 'pick-local') {
          if (!options.selectDirectory) fail(409, 'picker', '当前运行环境未连接目录选择器。');
          const picked = await options.selectDirectory('skill');
          data = picked ? await market.pickLocal(picked) : null;
        }
        else if (!post && resource[1] === 'report') data = market.report(params.get('id') || '');
        else if (post && (resource[1] === 'install' || resource[1] === 'hire')) data = await market.install(input, resource[1] === 'hire');
        else if (post && resource[1] === 'state') data = market.setState(input);
        else fail(404, 'route', '找不到技能市场接口。');
      }
      else if (resource.length === 2 && resource[0] === 'view-state' && resource[1])
        data = viewState(store, resource[1], post ? input : undefined);
      else if (route === '/api/activity' && !post) data = activity(store, connections);
      else if (route === '/api/connections')
        data = post ? connections.add(input, (p) => workspaceGrants.has(p)) : connections.list();
      else if (route === '/api/connections/providers' && !post) data = providerGuides;
      else if (route === '/api/connections/magpie/discover' && post) data = await discoverMagpie();
      else if (route === '/api/connection-groups') data = post ? connections.addGroup(input) : connections.groups();
      else if (resource[0] === 'connection-groups' && resource.length === 2 && post) {
        data = connections.addGroup(input, resource[1]!);
        catalogs.invalidate(resource[1]!);
      }
      else if (resource[0] === 'connections' && resource[2] === 'config' && resource.length === 3) {
        const id = resource[1]!;
        if (!post) data = connections.config(id);
        else {
          const { clearCredential, ...config } = z.object({ clearCredential: z.boolean().optional() }).passthrough().parse(input);
          data = connections.add(config, (p) => workspaceGrants.has(p), id, clearCredential);
          catalogs.invalidate(id);
        }
      }
      else if (
        !post && resource.length === 3 && resource[0] === 'connections' && resource[1] && resource[2] === 'models'
      )
        data = await catalogs.get(resource[1]);
      else if (
        resource[0] === 'connections' &&
        resource[1] &&
        resource[2] === 'status' &&
        resource.length === 3 &&
        !post
      ) {
        data = await inspectConnection(connections.get(resource[1]), dir);
      } else if ((route === '/api/workspaces/pick'||route==='/api/connections/pick-profile') && post) {
        if (!options.selectDirectory) fail(409, 'picker', '当前运行环境未连接目录选择器。');
        const picked = await options.selectDirectory(route==='/api/connections/pick-profile'?'profile':'workspace');
        const p = picked ? await realpath(picked) : null;
        if (p) workspaceGrants.add(p);
        data = { path: p };
      } else if (route === '/api/import' && post) {
        if (!options.selectTranscript) fail(409, 'picker', '当前运行环境未连接会话文件选择器。');
        const file = await options.selectTranscript();
        data = file ? publicSession(await transcripts.import(file)) : null;
      } else if (route === '/api/sessions' && post) {
        const a = createSession.parse(input);
        const profile = connections.selection(a.connectionId, a.model ?? null);
        if (a.skillId && !market.available().some((s) => s.id === a.skillId))
          fail(400, 'invalid_skill', '未知专家技能。');
        const p = a.workspacePath ? await workspace(a.workspacePath) : null;
        data = publicSession(await openWorkSession(store, {
          connectionId: a.connectionId, model: a.model ?? (profile.model || null),
          workspacePath: p, skillId: a.skillId || null, mode: a.mode,
        }));
      } else if (route === '/api/sessions' && !post) data = store.list().map(publicSession);
      else if (resource[0] === 'sessions' && resource[1]) {
        const id = resource[1],
          s = store.session(id),
          action = resource.slice(2).join('/');
        if (!post && action === '') {
          const events = store.events(id);
          const assignment = s.teamId && events.find(event => event.kind === 'team.assigned');
          const teamMember = assignment && s.teamId ? teams.member(s.teamId, assignment.data.workerId) : undefined;
          data = { session: publicSession(s), events, teamMember };
        }
        else if (post && action === 'team-read') {
          const {seq}=z.object({seq:z.number().int().positive()}).strict().parse(input);
          if (!store.db.prepare("SELECT 1 FROM events WHERE seq=? AND sessionId=? AND kind='team.notice'").get(seq,id)) fail(404,'team_notice','找不到此会话的汇报。');
          store.db.prepare("INSERT INTO view_state(key,value,revision) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET value=excluded.value,revision=revision+1 WHERE CAST(excluded.value AS INTEGER)>CAST(view_state.value AS INTEGER)").run('team-read:'+id,String(seq));
          data={seq};
        }
        else if (!post && action === 'files-directory') data = { path:await executionDirectory(store, s) };
        else if (post && action === 'file-references') data = await resolveFileReferences(store,s,input);
        else if (post && action === 'file-references/open') data = await openFileReference(store,s,input,options.openDocument);
        else if (action === 'goal') data = post ? engine.goalCommand(id, input) : engine.goals.public(id);
        else if (post && action === 'messages') {
          if (busy.has(id)) fail(409, 'session_busy', '此会话正在更新。');
          const a = message.parse(input);
          data = await engine.send(id, a.text, a.requestId, a.interrupt, {
            connectionId: a.connectionId,
            model: a.model,
          }, { intent: a.intent, maxTurns: a.maxTurns, completion: a.completion });
        } else if (post && action === 'refresh') data = publicSession(await transcripts.refresh(id));
        else if (post && action === 'cancel') data = engine.cancel(id);
        else if (post && resource.length === 4 && resource[2] === 'approvals')
          data = engine.decide(id, resource[3]!, approval.parse(input).allow);
        else if (post && resource.length===5 && resource[2]==='artifacts' && resource[4]==='open') {
          const file = await writtenArtifact(store,s,resource[3]!);
          if (!/\.html?$/i.test(file.relativePath) || !file.matchesReceipt) fail(409,'artifact_changed','当前文件和交付时的版本不同。');
          if (!options.openDocument) fail(409,'desktop_required','请在桌面版打开此文件。');
          await options.openDocument(file.path);
          data={opened:true};
        }
        else if (!post && resource.length === 5 && resource[2] === 'artifacts' && resource[4] === 'preview')
          data = await previewArtifact(store, s, resource[3]!);
        else if (!post && resource.length === 4 && resource[2] === 'artifacts')
          data = await writtenArtifact(store, s, resource[3]!);
        else if (!post && action === 'changes/preview')
          data = await previewChange(s, u.searchParams.get('path') ?? '', u.searchParams.get('baseline') ?? '', dir);
        else if (!post && action === 'diff') data = await diff(s, dir);
        else if (!post && action === 'legacy') data = await legacySessions(s.workspacePath);
        else if (post && ['workspace', 'apply', 'review', 'review-base'].includes(action)) {
          if (engine.active(id) || busy.has(id)) fail(409, 'session_busy', '请等待当前操作结束。');
          busy.add(id);
          try {
            if (action === 'workspace') {
              if (s.mode === 'isolated') fail(409, 'isolated_workspace', '隔离会话已绑定工作区。');
              const p = await workspace(z.object({ path: z.string() }).parse(input).path);
              data = store.atomic(() => {
                store.db
                  .prepare('UPDATE sessions SET workspacePath=?,executionPath=?,baseline=?,updatedAt=? WHERE id=?')
                  .run(p, p, s.workspacePath === p ? s.baseline : null, Date.now(), id);
                store.event(id, null, 'workspace', { path: p });
                return publicSession(store.session(id));
              });
            } else if (action === 'review-base') {
              const { ref } = reviewBase.parse(input);
              const baseline = await resolveReviewBase(s, ref);
              const result = await diff({ ...s, baseline }, dir);
              if (baseline !== s.baseline)
                store.atomic(() => {
                  store.db.prepare('UPDATE sessions SET baseline=? WHERE id=?').run(baseline, id);
                  store.event(id, null, 'review.base', { ref, commit: baseline });
                });
              data = result;
            } else if (action === 'apply') {
              const { baseline } = z.object({ baseline: z.string() }).parse(input);
              const key = path.resolve(s.workspacePath || '.').toLowerCase();
              if (applying.has(key)) fail(409, 'workspace_busy', '工作区正在应用其他补丁。');
              applying.add(key);
              try {
                const intent = store.db
                  .prepare('SELECT originalRef,pending FROM git_intents WHERE sessionId=?')
                  .get(id);
                if (!intent) fail(409, 'isolated_required', '此会话没有登记原分支。');
                data = await apply(
                  s,
                  baseline,
                  dir,
                  {
                    originalRef: String(intent.originalRef),
                    pending: intent.pending ? String(intent.pending) : null,
                  },
                  () => {
                    store.db
                      .prepare('UPDATE git_intents SET pending=? WHERE sessionId=?')
                      .run(baseline, id);
                  },
                );
                if (s.applied !== baseline)
                  store.atomic(() => {
                    store.db.prepare('UPDATE sessions SET applied=? WHERE id=?').run(baseline, id);
                    store.db.prepare('UPDATE git_intents SET pending=NULL WHERE sessionId=?').run(id);
                    store.event(id, null, 'patch.applied', { baseline });
                  });
              } finally {
                applying.delete(key);
              }
            } else {
              const a = z.object({ path: z.string(), baseline: z.string() }).parse(input),
                d = await diff(s, dir);
              if (a.baseline !== d.baseline || !d.files.some((f) => f.path === a.path))
                fail(409, 'stale_review', '文件或基线已改变，请重新打开差异。');
              data =
                store
                  .events(id)
                  .find(
                    (e) =>
                      e.kind === 'review' && e.data.path === a.path && e.data.baseline === a.baseline,
                  ) || store.event(id, null, 'review', a);
            }
          } finally {
            busy.delete(id);
          }
        } else fail(404, 'route', '找不到接口。');
      } else fail(404, 'route', '找不到接口。');
      json(res, 200, { data });
    } catch (e) {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      const error =
        e instanceof ApiError
          ? e
          : e instanceof z.ZodError
            ? new ApiError(
                400,
                'invalid_input',
                e.issues.map((i) => i.path.join('.') + ' ' + i.message).join(', '),
              )
            : new ApiError(500, 'operation_failed', reason(e));
      json(res, error.statusCode, { error: { code: error.code, message: error.message } });
    }
  });
  function deliver(socket: WebSocket, e: unknown) {
    if (socket.readyState !== WebSocket.OPEN) return;
    if (socket.bufferedAmount > 4 * 1024 * 1024) {
      socket.close(1013, 'replay');
      return;
    }
    socket.send(JSON.stringify(e), (err) => {
      if (err) socket.terminate();
    });
  }
  store.listeners.add((e) => {
    for (const [socket, id] of sessions) {
      if (e.sessionId === id) deliver(socket, e);
      else if (id === '@activity' && e.kind === 'team.notice')
        deliver(socket, {kind:'team.notice',seq:e.seq,sessionId:e.sessionId,data:e.data});
      else if (id === '@activity' && activityKinds.has(e.kind))
        deliver(socket, { kind: 'activity.changed', seq: e.seq, sessionId: e.sessionId });
    }
  });
  server.on('upgrade', (req, socket, head) => {
    try {
      const u = new URL(req.url || '', origin),
        id = u.searchParams.get('sessionId') || '',
        after = Number(u.searchParams.get('after') || 0);
      if (
        closing ||
        req.headers.host !== host ||
        req.headers.origin !== origin ||
        !authorized(req) ||
        u.pathname !== '/ws' ||
        !Number.isSafeInteger(after) ||
        after < 0
      )
        throw new Error();
      const overview = u.searchParams.get('scope') === 'activity' && !id;
      if (!overview) store.session(id);
      ws.handleUpgrade(req, socket, head, (peer) => {
        peer.on('error', () => peer.terminate());
        peer.on('close', () => sessions.delete(peer));
        sessions.set(peer, overview ? '@activity' : id);
        if (overview) {
          const revision = Number(store.db.prepare('SELECT MAX(seq) AS n FROM events').get()?.n || 0);
          deliver(peer, { kind: 'activity.snapshot', seq: revision });
        } else for (const event of store.events(id, after)) deliver(peer, event);
      });
    } catch {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    }
  });
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        server.off('error', reject);
        resolve();
      });
    });
  } catch (e) {
    store.close();
    lock.close();
    throw e;
  }
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('回环端口未打开。');
  host = '127.0.0.1:' + address.port;
  origin = 'http://' + host;
  function newLaunchUrl() {
    const token = randomBytes(32).toString('hex');
    tickets.add(token);
    return origin + '/#bootstrap=' + token;
  }
  let stopping: Promise<void> | undefined;
  function close() {
    return (stopping ??= (async () => {
      closing = true;
      teams.prepareClose();
      for (const socket of sessions.keys()) socket.terminate();
      ws.close();
      const closed = new Promise<void>((resolve) => server.close(() => resolve()));
      server.closeIdleConnections();
      await Promise.all([engine.close(), catalogs.close(), market.close()]);
      await teams.drain();
      await transcripts.close();
      await closed;
      store.close();
      lock.close();
    })());
  }
  return { origin, launchUrl: newLaunchUrl(), newLaunchUrl, close, configure: (input: unknown) => connect.configure(input),
    isProviderGuide: (address: string) => providerGuides.some((provider) => provider.docs === address) };
}
