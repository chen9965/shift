import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, realpath, rm, stat } from 'node:fs/promises';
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
import { deliveryMode, originalRef, reviewDetails } from './arena-delivery.js';
import { executionDirectory, openWorkSession } from './work-session.js';
import { legacySessions } from './legacy.js';
import { activity, activityKinds } from './activity.js';
import { inspectConnection } from './account.js';
import { ModelCatalogs } from './models.js';
import { Connect } from './connect.js';
import { SkillMarket } from './market.js';
import { diff, apply, diffOverlap, cleanupWorktree, previewChange, resolveReviewBase } from './git.js';
import { Transcripts } from './transcript-library.js';
import { viewState } from './view-state.js';
import { writtenArtifact, previewArtifact, resolveFileReferences, openFileReference } from './artifacts.js';
import { ShiftError } from '../util/log.js';
import {
  ApiError,
  approval,
  approvalPolicy,
  createSession,
  fail,
  message,
  permissionRuleInput,
  publicSession,
  reason,
  reviewBase,
  type ServiceOptions,
  type StoredSession,
} from './protocol.js';
const TICKET_TTL_MS = 10 * 60 * 1000;
function workspaceKey(p: string) {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}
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
  let defaultWorkspace: string | null = null;
  if (options.initialWorkspaces?.length) {
    try {
      for (const candidate of options.initialWorkspaces) {
        const actual = await realpath(candidate);
        if (!(await stat(actual)).isDirectory()) throw new Error('initialWorkspaces 需要一个文件夹: ' + candidate);
        workspaceGrants.add(actual);
        if (!defaultWorkspace) defaultWorkspace = actual;
      }
    } catch (e) {
      store.close();
      lock.close();
      throw e;
    }
  }
  const tickets = new Map<string, number>(),
    cookies = new Set<string>();
  function pruneTickets(now = Date.now()) {
    for (const [token, expiresAt] of tickets) {
      if (expiresAt <= now) tickets.delete(token);
    }
  }
  function isSessionInActiveTeam(sessionId: string, teamId?: string | null) {
    return Boolean(
      store.db
        .prepare(
          `SELECT 1 FROM team_runs
           WHERE json_extract(data,'$.status') IN ('running','planning')
             AND (
               json_extract(data,'$.parentSessionId')=?
               OR (? <> '' AND id=?)
               OR EXISTS (SELECT 1 FROM json_each(data,'$.planning') p WHERE json_extract(p.value,'$.sessionId')=?)
               OR EXISTS (
                 SELECT 1 FROM json_each(data,'$.tasks') t, json_each(t.value,'$.attempts') a
                 WHERE json_extract(a.value,'$.sessionId')=?
               )
             )
           LIMIT 1`,
        )
        .get(sessionId, teamId ?? '', teamId ?? '', sessionId, sessionId),
    );
  }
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
        pruneTickets();
        let match: string | undefined;
        for (const token of tickets.keys()) {
          if (safeEqual(token, input.token)) match = token;
        }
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
        data = {
          sessions: store.list().map(publicSession),
          selection: connections.defaultSelection(),
          connections: connections.list(),
          skills: market.available(),
          employees: market.employees(),
          teams: teams.list(),
          ...(defaultWorkspace ? { defaultWorkspace } : {}),
        };
      else if (route === '/api/permission-rules') {
        if (!post) {
          data = engine.permissionRules.list(u.searchParams.get('workspace'));
        } else {
          const parsed = permissionRuleInput.parse(input);
          try {
            const created = engine.permissionRules.add(parsed);
            engine.recheckPendingApprovals();
            data = created;
          } catch (err) {
            fail(400, 'invalid_permission_rule', reason(err));
          }
        }
      } else if (post && resource[0] === 'permission-rules' && resource[1] && resource[2] === 'delete' && resource.length === 3) {
        data = engine.permissionRules.remove(resource[1]);
      } else if (!post && route === '/api/connect/catalog') data = connect.catalog();
      else if (post && route === '/api/connect') data = await connect.configure(input);
      else if (route === '/api/employees') data = post ? market.employeeChange(input) : market.employees();
      else if (route === '/api/teams')
        data = post ? await teams.create(input, workspace) : teams.list();
      else if (resource[0] === 'teams' && resource[1] && resource.length === 2)
        data = post ? await teams.act(resource[1], input) : await reviewDetails(store, teams.details(resource[1]));
      else if (post && resource[0] === 'teams' && resource[1] && resource[2] === 'approval-policy' && resource.length === 3) {
        const { policy } = z.object({ policy: approvalPolicy }).strict().parse(input);
        data = teams.setApprovalPolicy(resource[1], policy);
      }
      else if (!post && resource[0] === 'teams' && resource[1] && resource[2] === 'overlaps' && resource.length === 3) {
        const run = teams.get(resource[1]);
        const seen = new Set<string>();
        const childSessions: StoredSession[] = [];
        for (const task of run.tasks) {
          const sid = task.attempts.at(-1)?.sessionId;
          if (!sid || seen.has(sid)) continue;
          seen.add(sid);
          const row = store.db.prepare('SELECT * FROM sessions WHERE id=?').get(sid) as
            | StoredSession
            | undefined;
          if (row && row.mode === 'isolated') childSessions.push(row);
        }
        data = await diffOverlap(childSessions, dir);
      }
      else if (resource[0] === 'market' && resource.length === 2) {
        const params = u.searchParams, refresh = params.get('refresh') === '1';
        const repo = params.get('repository') || '', name = params.get('name') || '', revision = params.get('revision');
        if (!post && resource[1] === 'discover') data = await market.discover(Number(params.get('page') || '1'), refresh, params.get('ranking') ?? undefined);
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
      else if (post && resource[0] === 'connection-groups' && resource[1] && resource[2] === 'delete' && resource.length === 3) {
        data = connections.removeGroup(resource[1]);
        catalogs.invalidate(resource[1]);
      }
      else if (post && resource[0] === 'connections' && resource[1] && resource[2] === 'delete' && resource.length === 3) {
        data = connections.remove(resource[1]);
        catalogs.invalidate(resource[1]);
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
          approvalPolicy: a.approvalPolicy,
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
        else if (post && action === 'approval-policy') {
          const { policy } = z.object({ policy: approvalPolicy }).strict().parse(input);
          data = publicSession(engine.setApprovalPolicy(id, policy));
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
          }, { intent: a.intent, maxTurns: a.maxTurns, completion: a.completion, approvalPolicy: a.approvalPolicy });
        } else if (post && action === 'refresh') data = publicSession(await transcripts.refresh(id));
        else if (post && action === 'cancel') data = engine.cancel(id);
        else if (post && action === 'delete') {
          if (
            engine.active(id) ||
            busy.has(id) ||
            (s.connectionId !== 'external' && (s.status === 'running' || s.status === 'awaiting_approval')) ||
            engine.goals.read(id)?.status === 'active' ||
            isSessionInActiveTeam(id, s.teamId)
          )
            fail(409, 'session_busy', '该会话正在运行或属于进行中的并行任务，请先停止后再删除。');
          busy.add(id);
          try {
            if (s.connectionId === 'external') await transcripts.unwatch(id);
            if (s.mode === 'isolated' && s.workspacePath && s.executionPath) {
              try {
                await cleanupWorktree(s.workspacePath, s.executionPath);
              } catch (e) {
                if (e instanceof ApiError && e.code === 'unmanaged_worktree') throw e;
              }
            }
            const scratchRoot = path.join(dir, 'scratch');
            const scratchDir = path.join(scratchRoot, id);
            if (path.dirname(scratchDir) === scratchRoot)
              await rm(scratchDir, { recursive: true, force: true });
            store.atomic(() => {
              const current = store.session(id);
              if (
                engine.active(id) ||
                (current.connectionId !== 'external' &&
                  (current.status === 'running' || current.status === 'awaiting_approval')) ||
                engine.goals.read(id)?.status === 'active' ||
                isSessionInActiveTeam(id, current.teamId)
              )
                fail(409, 'session_busy', '该会话正在运行或属于进行中的并行任务，请先停止后再删除。');
              store.db.prepare('DELETE FROM events WHERE sessionId=?').run(id);
              store.db.prepare('DELETE FROM requests WHERE sessionId=?').run(id);
              store.db.prepare('DELETE FROM goals WHERE sessionId=?').run(id);
              store.db.prepare('DELETE FROM goal_commands WHERE sessionId=?').run(id);
              store.db.prepare('DELETE FROM git_intents WHERE sessionId=?').run(id);
              store.db.prepare('DELETE FROM transcript_sources WHERE sessionId=?').run(id);
              store.db.prepare('DELETE FROM transcript_seen WHERE sessionId=?').run(id);
              store.db.prepare('DELETE FROM imports WHERE sessionId=?').run(id);
              store.db
                .prepare('DELETE FROM view_state WHERE key IN (?,?,?,?)')
                .run('draft:' + id, 'position:' + id, 'selection:' + id, 'team-read:' + id);
              store.db
                .prepare("UPDATE team_runs SET data=json_remove(data,'$.parentSessionId') WHERE json_extract(data,'$.parentSessionId')=?")
                .run(id);
              store.db
                .prepare("UPDATE team_runs SET data=json_remove(data,'$.executionPath') WHERE json_extract(data,'$.workspacePath') IS NULL AND json_extract(data,'$.executionPath')=?")
                .run(scratchDir);
              store.db.prepare('DELETE FROM sessions WHERE id=?').run(id);
            });
            for (const [socket, scope] of sessions) {
              if (scope === id) socket.close(1000, 'deleted');
              else if (scope === '@activity')
                deliver(socket, { kind: 'activity.changed', seq: 0, sessionId: id });
            }
            data = { deleted: true };
          } finally {
            busy.delete(id);
          }
        }
        else if (post && resource.length === 4 && resource[2] === 'approvals') {
          const decision = approval.parse(input);
          data = engine.decide(id, resource[3]!, decision.allow, {
            rememberPolicy: decision.rememberPolicy,
            rememberRule: decision.rememberRule,
            rememberScope: decision.rememberScope,
            reason: decision.reason,
          });
        }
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
        else if (!post && action === 'diff') {
          const preview = await diff(s, dir, s.applied ? originalRef(store, id) : undefined);
          const arenaDelivery = s.teamId && s.mode === 'isolated'
            ? await deliveryMode(store, teams.get(s.teamId), s, preview.baseline) : undefined;
          data = { ...preview, arenaDelivery };
        } else if (!post && action === 'legacy') data = await legacySessions(s.workspacePath);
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
              const { baseline, arenaDelivery } = z.object({
                baseline: z.string(), arenaDelivery: z.enum(['current', 'manual']).optional(),
              }).parse(input);
              const key = workspaceKey(s.workspacePath || '.');
              if (applying.has(key)) fail(409, 'workspace_busy', '工作区正在应用其他补丁。');
              applying.add(key);
              try {
                const intent = store.db
                  .prepare('SELECT originalRef,pending FROM git_intents WHERE sessionId=?')
                  .get(id);
                if (!intent) fail(409, 'isolated_required', '此会话没有登记原分支。');
                const run = s.teamId ? teams.get(s.teamId) : undefined;
                const delivery = run && await deliveryMode(store, run, s, baseline);
                if (delivery === 'changed' || (arenaDelivery && delivery !== arenaDelivery))
                  fail(409, 'arena_stale_review', '无法确认当前补丁与 Arena 终审版本一致。请恢复终审版本或重新验收。');
                const wsKey = s.workspacePath ? workspaceKey(s.workspacePath) : null;
                const priorRow =
                  wsKey && s.baseline
                    ? store.db
                        .prepare('SELECT baseCommit,indexTree,files FROM workspace_applied WHERE workspacePath=?')
                        .get(wsKey)
                    : undefined;
                const matchedPrior = Boolean(priorRow && String(priorRow.baseCommit) === s.baseline);
                let prevFiles: string[] = [];
                if (matchedPrior && priorRow) {
                  try {
                    const parsed = JSON.parse(String(priorRow.files));
                    if (Array.isArray(parsed))
                      prevFiles = parsed.filter((f): f is string => typeof f === 'string');
                  } catch {
                    prevFiles = [];
                  }
                }
                const applyOptions =
                  matchedPrior && priorRow
                    ? { acceptedIndexTree: String(priorRow.indexTree), appliedFiles: prevFiles }
                    : undefined;
                const result = await apply(
                  s,
                  baseline,
                  dir,
                  {
                    originalRef: String(intent.originalRef),
                    pending: intent.pending ? String(intent.pending) : null,
                  },
                  () => {
                    if (delivery && run && teams.get(run.id).revision !== run.revision)
                      fail(409, 'arena_stale_review', 'Arena 任务已更新，请刷新后重新核对。');
                    store.db
                      .prepare('UPDATE git_intents SET pending=? WHERE sessionId=?')
                      .run(baseline, id);
                  },
                  applyOptions,
                );
                data = result;
                if (s.applied !== baseline) {
                  const expectedTree =
                    s.baseline && baseline.startsWith(s.baseline + ':')
                      ? baseline.slice(s.baseline.length + 1)
                      : '';
                  const baseFiles =
                    matchedPrior && result.indexTree && result.indexTree !== expectedTree ? prevFiles : [];
                  store.atomic(() => {
                    store.db.prepare('UPDATE sessions SET applied=? WHERE id=?').run(baseline, id);
                    store.db.prepare('UPDATE git_intents SET pending=NULL WHERE sessionId=?').run(id);
                    store.event(id, null, 'patch.applied', { baseline });
                    if (wsKey && s.baseline && result.indexTree) {
                      const files = JSON.stringify([...new Set([...baseFiles, ...result.files])].sort());
                      store.db
                        .prepare(
                          'INSERT INTO workspace_applied(workspacePath,baseCommit,indexTree,files,updatedAt) VALUES(?,?,?,?,?) ON CONFLICT(workspacePath) DO UPDATE SET baseCommit=excluded.baseCommit,indexTree=excluded.indexTree,files=excluded.files,updatedAt=excluded.updatedAt',
                        )
                        .run(wsKey, s.baseline, result.indexTree, files, Date.now());
                    }
                  });
                }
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
            : e instanceof ShiftError
              ? new ApiError(409, 'conflict', e.hint ? `${e.message} ${e.hint}` : e.message)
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
  const listenPort = options.port ?? 0;
  if (!Number.isInteger(listenPort) || listenPort < 0 || listenPort > 65535) {
    store.close();
    lock.close();
    throw new Error('端口号必须在 0 到 65535 之间。');
  }
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(listenPort, '127.0.0.1', () => {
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
    const now = Date.now();
    pruneTickets(now);
    const token = randomBytes(32).toString('hex');
    tickets.set(token, now + TICKET_TTL_MS);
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
  return { origin, launchUrl: newLaunchUrl(), newLaunchUrl, close, defaultWorkspace, configure: (input: unknown) => connect.configure(input),
    isProviderGuide: (address: string) => providerGuides.some((provider) => provider.docs === address) };
}
