import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, renameSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fail, type ApprovalPolicy, type Data, type Event, type ModelSelection, type Status, type StoredSession } from './protocol.js';

type EventRow = Omit<Event, 'data'> & { data: string };
const currentSchema = 12;

function backupBeforeMigration(db: DatabaseSync, dir: string, version: number) {
  const backups = path.join(dir, 'backups');
  mkdirSync(backups, { recursive: true });
  const name = path.join(backups, 'shift-v' + version + '-' + randomUUID() + '.sqlite');
  const partial = name + '.partial';
  db.prepare('VACUUM INTO ?').run(partial);
  const copy = new DatabaseSync(partial, { readOnly: true });
  try {
    const integrity = copy.prepare('PRAGMA quick_check').get()?.quick_check;
    const copiedVersion = copy.prepare('PRAGMA user_version').get()?.user_version;
    if (integrity !== 'ok' || Number(copiedVersion) !== version)
      throw new Error('数据库升级前的备份校验未通过。');
  } finally {
    copy.close();
  }
  renameSync(partial, name);
}
export class Store {
  readonly db: DatabaseSync;
  readonly listeners = new Set<(event: Event) => void>();
  private transactionEvents: Event[] | null = null;
  constructor(readonly dir: string) {
    mkdirSync(dir, { recursive: true });
    this.db = new DatabaseSync(path.join(dir, 'shift.sqlite'));
    this.db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;');
    const version = Number(this.db.prepare('PRAGMA user_version').get()?.user_version);
    if (version > currentSchema) {
      this.db.close();
      throw new Error('请使用更新版本的 Shift 打开此数据库。');
    }
    if (version > 0 && version < currentSchema) {
      try {
        backupBeforeMigration(this.db, dir, version);
      } catch (error) {
        this.db.close();
        throw error;
      }
    }
    if (!version)
      this.db.exec(
        [
          'BEGIN IMMEDIATE',
          'CREATE TABLE sessions(id TEXT PRIMARY KEY,title TEXT NOT NULL,connectionId TEXT NOT NULL,workspacePath TEXT,skillId TEXT,mode TEXT NOT NULL,status TEXT NOT NULL,updatedAt INTEGER NOT NULL,executionPath TEXT,baseline TEXT,applied TEXT)',
          'CREATE TABLE events(seq INTEGER PRIMARY KEY AUTOINCREMENT,sessionId TEXT NOT NULL REFERENCES sessions(id),turnId TEXT,kind TEXT NOT NULL,at INTEGER NOT NULL,data TEXT NOT NULL)',
          'CREATE INDEX events_by_session ON events(sessionId,seq)',
          'CREATE TABLE requests(sessionId TEXT NOT NULL REFERENCES sessions(id), requestId TEXT NOT NULL,text TEXT NOT NULL,turnId TEXT NOT NULL,PRIMARY KEY(sessionId,requestId))',
          'CREATE TABLE connections(id TEXT PRIMARY KEY,label TEXT NOT NULL,kind TEXT NOT NULL,model TEXT NOT NULL,baseUrl TEXT,envName TEXT,secret BLOB)',
          'CREATE TABLE imports(hash TEXT PRIMARY KEY,sessionId TEXT NOT NULL REFERENCES sessions(id))',
          'PRAGMA user_version=1',
          'COMMIT',
        ].join(';'),
      );
    if (version < 2)
      this.db.exec(
        [
          'BEGIN IMMEDIATE',
          'CREATE TABLE transcript_sources(sessionId TEXT PRIMARY KEY REFERENCES sessions(id), file TEXT NOT NULL UNIQUE, identity TEXT NOT NULL, source TEXT NOT NULL, offset INTEGER NOT NULL, prefix TEXT NOT NULL, prefixLength INTEGER NOT NULL, lastTurn TEXT)',
          'CREATE TABLE transcript_seen(sessionId TEXT NOT NULL REFERENCES sessions(id), key TEXT NOT NULL, PRIMARY KEY(sessionId,key))',
          'CREATE TABLE git_intents(sessionId TEXT PRIMARY KEY REFERENCES sessions(id), originalRef TEXT NOT NULL, pending TEXT)',
          'ALTER TABLE connections ADD COLUMN profileDir TEXT',
          'PRAGMA user_version=2',
          'COMMIT',
        ].join(';'),
      );
    if (version < 3)
      this.db.exec([
        'BEGIN IMMEDIATE',
        'CREATE TABLE view_state(key TEXT PRIMARY KEY, value TEXT NOT NULL, revision INTEGER NOT NULL)',
        'PRAGMA user_version=3',
        'COMMIT',
      ].join(';'));
    if (version < 4)
      this.db.exec([
        'BEGIN IMMEDIATE',
        'ALTER TABLE sessions ADD COLUMN model TEXT',
        'ALTER TABLE requests ADD COLUMN selection TEXT',
        'PRAGMA user_version=4',
        'COMMIT',
      ].join(';'));
    if (version < 5)
      this.db.exec([
        'BEGIN IMMEDIATE',
        'CREATE TABLE market_cache(key TEXT PRIMARY KEY,value TEXT NOT NULL,at INTEGER NOT NULL)',
        "CREATE TABLE market_skills(id TEXT PRIMARY KEY,repository TEXT NOT NULL,name TEXT NOT NULL,description TEXT NOT NULL,author TEXT NOT NULL,source TEXT NOT NULL,license TEXT,revision TEXT NOT NULL,directory TEXT NOT NULL,resources TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN ('enabled','disabled','removed')),installedAt INTEGER NOT NULL)",
        "CREATE UNIQUE INDEX market_enabled_skill ON market_skills(repository,name) WHERE state='enabled'",
        'PRAGMA user_version=5',
        'COMMIT',
      ].join(';'));
    if (version < 6)
      this.db.exec([
        'BEGIN IMMEDIATE',
        'CREATE TABLE market_local_sources(id TEXT PRIMARY KEY,directory TEXT NOT NULL UNIQUE)',
        'CREATE TABLE market_local_versions(sourceId TEXT NOT NULL REFERENCES market_local_sources(id),name TEXT NOT NULL,revision TEXT NOT NULL,source TEXT NOT NULL,PRIMARY KEY(sourceId,name,revision))',
        'PRAGMA user_version=6',
        'COMMIT',
      ].join(';'));
    if (version < 7)
      this.db.exec([
        'BEGIN IMMEDIATE',
        'CREATE TABLE team_runs(id TEXT PRIMARY KEY,fingerprint TEXT NOT NULL,data TEXT NOT NULL,updatedAt INTEGER NOT NULL)',
        'CREATE INDEX team_recent ON team_runs(updatedAt DESC)',
        'CREATE TABLE team_commands(runId TEXT NOT NULL REFERENCES team_runs(id),requestId TEXT NOT NULL,fingerprint TEXT NOT NULL,PRIMARY KEY(runId,requestId))',
        'PRAGMA user_version=7',
        'COMMIT',
      ].join(';'));
    if (version < 8)
      this.db.exec([
        'BEGIN IMMEDIATE',
        'CREATE TABLE connection_health(id TEXT PRIMARY KEY,catalog TEXT,lastSuccessAt INTEGER,lastSuccessModel TEXT,catalogError TEXT,runError TEXT)',
        'CREATE TABLE connection_models(id TEXT PRIMARY KEY,models TEXT NOT NULL,observedAt INTEGER NOT NULL)',
        'CREATE TABLE connection_groups(id TEXT PRIMARY KEY,label TEXT NOT NULL,model TEXT NOT NULL,members TEXT NOT NULL)',
        'CREATE TABLE goals(sessionId TEXT PRIMARY KEY REFERENCES sessions(id),data TEXT NOT NULL)',
        'CREATE TABLE goal_commands(sessionId TEXT NOT NULL REFERENCES sessions(id),requestId TEXT NOT NULL,action TEXT NOT NULL,PRIMARY KEY(sessionId,requestId))',
        'ALTER TABLE sessions ADD COLUMN teamId TEXT',
        "UPDATE sessions SET teamId=(SELECT json_extract(data,'$.runId') FROM events WHERE events.sessionId=sessions.id AND kind='team.assigned' LIMIT 1)",
        "CREATE INDEX event_turn ON events(sessionId,turnId,seq)",
        "CREATE INDEX model_context ON events(sessionId,seq) WHERE kind IN ('user.message','assistant.message','goal.continuation','tool.result')",
        'PRAGMA user_version=8',
        'COMMIT',
      ].join(';'));
    if (version < 9)
      this.db.exec([
        'BEGIN IMMEDIATE',
        'ALTER TABLE connection_models ADD COLUMN defaultModel TEXT',
        "ALTER TABLE connection_models ADD COLUMN details TEXT NOT NULL DEFAULT '[]'",
        'PRAGMA user_version=9',
        'COMMIT',
      ].join(';'));
    if (version < 10)
      this.db.exec([
        'BEGIN IMMEDIATE',
        'CREATE TABLE employees(id TEXT PRIMARY KEY, repository TEXT NOT NULL, skillName TEXT NOT NULL, name TEXT NOT NULL, UNIQUE(repository, skillName))',
        "CREATE INDEX team_parent ON team_runs(json_extract(data,'$.parentSessionId'))",
        'PRAGMA user_version=10',
        'COMMIT',
      ].join(';'));
    if (version < 11)
      this.db.exec([
        'BEGIN IMMEDIATE',
        'DROP INDEX IF EXISTS model_context',
        "CREATE INDEX IF NOT EXISTS model_context_v2 ON events(sessionId,seq) WHERE kind IN ('user.message','assistant.message','goal.continuation','tool.result','team.finished')",
        'CREATE TABLE IF NOT EXISTS workspace_applied(workspacePath TEXT PRIMARY KEY, baseCommit TEXT NOT NULL, indexTree TEXT NOT NULL, files TEXT NOT NULL, updatedAt INTEGER NOT NULL)',
        'PRAGMA user_version=11',
        'COMMIT',
      ].join(';'));
    if (version < 12)
      this.db.exec([
        'BEGIN IMMEDIATE',
        "ALTER TABLE sessions ADD COLUMN approvalPolicy TEXT NOT NULL DEFAULT 'ask'",
        'PRAGMA user_version=12',
        'COMMIT',
      ].join(';'));
  }
  atomic<T>(work: () => T): T {
    if (this.transactionEvents) return work();
    this.db.exec('BEGIN IMMEDIATE');
    const events: Event[] = [];
    this.transactionEvents = events;
    let result: T;
    try {
      result = work();
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    } finally {
      this.transactionEvents = null;
    }
    for (const event of events) for (const listener of this.listeners) listener(event);
    return result;
  }
  session(id: string): StoredSession {
    const row = this.db.prepare('SELECT * FROM sessions WHERE id=?').get(id);
    if (!row) fail(404, 'session_missing', '找不到这个会话。');
    const s = row as unknown as StoredSession;
    return { ...s, approvalPolicy: s.approvalPolicy || 'ask' };
  }
  list(): StoredSession[] {
    return (this.db
      .prepare('SELECT * FROM sessions ORDER BY updatedAt DESC,rowid DESC')
      .all() as unknown as StoredSession[]).map((s) => ({ ...s, approvalPolicy: s.approvalPolicy || 'ask' }));
  }
  create(s: StoredSession) {
    const policy: ApprovalPolicy = s.approvalPolicy ?? 'ask';
    this.db
      .prepare(
        'INSERT INTO sessions(id,title,connectionId,model,workspacePath,skillId,mode,approvalPolicy,status,updatedAt,executionPath,baseline,applied,teamId) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      )
      .run(
        s.id,
        s.title,
        s.connectionId,
        s.model ?? null,
        s.workspacePath,
        s.skillId,
        s.mode,
        policy,
        s.status,
        s.updatedAt,
        s.executionPath,
        s.baseline,
        s.applied,
        s.teamId ?? null,
      );
    return { ...s, approvalPolicy: policy };
  }
  setApprovalPolicy(id: string, policy: ApprovalPolicy) {
    this.session(id);
    return this.atomic(() => {
      this.db.prepare('UPDATE sessions SET approvalPolicy=?, updatedAt=MAX(updatedAt,?) WHERE id=?').run(policy, Date.now(), id);
      this.event(id, null, 'session.approval_policy', { policy });
      return this.session(id);
    });
  }
  events(id: string, after = 0): Event[] {
    const rows = this.db
      .prepare('SELECT * FROM events WHERE sessionId=? AND seq>? ORDER BY seq')
      .all(id, after) as unknown as EventRow[];
    return rows.map((row) => ({ ...row, data: JSON.parse(row.data) }));
  }
  ephemeral(sessionId: string, turnId: string | null, kind: string, data: Data): Event {
    const event: Event = { seq: -1, sessionId, turnId, kind, at: Date.now(), data };
    for (const listener of this.listeners) listener(event);
    return event;
  }
  event(sessionId: string, turnId: string | null, kind: string, data: Data, observedAt?: number): Event {
    return this.atomic(() => {
      const at = observedAt ?? Date.now();
      const saved = this.db
        .prepare('INSERT INTO events(sessionId,turnId,kind,at,data) VALUES(?,?,?,?,?)')
        .run(sessionId, turnId, kind, at, JSON.stringify(data));
      this.db.prepare('UPDATE sessions SET updatedAt=MAX(updatedAt,?) WHERE id=?').run(at, sessionId);
      const event = { seq: Number(saved.lastInsertRowid), sessionId, turnId, kind, at, data };
      if (kind === 'team.assigned' && typeof data.runId === 'string')
        this.db.prepare('UPDATE sessions SET teamId=? WHERE id=?').run(data.runId, sessionId);
      this.transactionEvents!.push(event);
      return event;
    });
  }
  setStatus(id: string, turnId: string | null, status: Status, message?: string) {
    return this.atomic(() => {
      this.db.prepare('UPDATE sessions SET status=? WHERE id=?').run(status, id);
      return this.event(id, turnId, 'status', { status, ...(message ? { message } : {}) });
    });
  }
  turnEvents(id: string, turnId: string): Event[] {
    const rows = this.db.prepare('SELECT * FROM events WHERE sessionId=? AND turnId=? ORDER BY seq')
      .all(id, turnId) as unknown as EventRow[];
    return rows.map((r) => ({ ...r, data: JSON.parse(r.data) }));
  }
  turnStart(id: string, turnId: string) {
    const row = this.db.prepare("SELECT seq FROM events WHERE sessionId=? AND turnId=? AND kind IN ('user.message','goal.continuation') ORDER BY seq LIMIT 1").get(id, turnId);
    return row ? Number(row.seq) : null;
  }
  modelContext(id: string, before = Number.MAX_SAFE_INTEGER): Event[] {
    const rows = this.db.prepare(
      `SELECT * FROM events WHERE sessionId=? AND seq < ? AND (
         kind IN ('user.message','assistant.message','goal.continuation','tool.result','team.finished')
         OR (kind='assistant.delta' AND json_extract(data,'$.snapshot')=1)
       ) ORDER BY seq DESC`,
    ).iterate(id, before);
    const result: Event[] = [];
    let remaining = 48000;
    let needAnchor = false;
    for (const raw of rows) {
      const row = raw as unknown as EventRow;
      const user = row.kind === 'user.message' || row.kind === 'goal.continuation';
      if (remaining < 1200 && !user) {
        if (!needAnchor) break;
        continue;
      }
      const data = JSON.parse(row.data);
      const field = row.kind === 'tool.result' ? 'output' : 'text';
      if (row.kind === 'team.finished') data.text = JSON.stringify({ runId:data.runId, status:data.status });
      const value = String(data[field] ?? '');
      const limit = !result.length && user ? value.length : Math.max(0, Math.min(
        row.kind === 'tool.result' ? 4000 : 12000, remaining - (user ? 32 : 1200)
      ));
      if (limit < 120 && value.length > limit) {
        if (!needAnchor || user) break;
        continue;
      }
      if (value.length > limit) {
        const marker = '\n[…]\n';
        const head = Math.floor((limit - marker.length) * 0.65);
        data[field] = value.slice(0,head) + marker + value.slice(-(limit - marker.length - head));
      }
      result.push({ ...row, data });
      remaining -= String(data[field]).length + 32;
      needAnchor = !user;
      if (user && remaining < 1200) break;
    }
    return result.reverse();
  }
  recover() {
    this.atomic(() => {
      for (const s of this.list().filter(
        (s) =>
          s.connectionId !== 'external' && (s.status === 'running' || s.status === 'awaiting_approval'),
      )) {
        const row = this.db
          .prepare('SELECT turnId FROM requests WHERE sessionId=? ORDER BY rowid DESC LIMIT 1')
          .get(s.id);
        const awaiting = new Set<string>();
        for (const e of this.events(s.id)) {
          if (e.kind === 'approval.request') awaiting.add(String(e.data.id));
          else if (e.kind === 'approval.resolved') awaiting.delete(String(e.data.id));
        }
        for (const key of awaiting)
          this.event(s.id, String(row?.turnId || '') || null, 'approval.resolved', {
            id: key,
            allow: false,
            reason: 'interrupted',
          });
        this.setStatus(
          s.id,
          String(row?.turnId || '') || null,
          'interrupted',
          '上次执行中断。可以查看已保存的结果，再发指示。',
        );
      }
    });
  }
  previousRequest(id: string, requestId: string, text: string, selection: string | null) {
    const row = this.db
      .prepare('SELECT turnId,text,selection FROM requests WHERE sessionId=? AND requestId=?')
      .get(id, requestId);
    if (!row) return null;
    if (row.text !== text || row.selection !== selection)
      fail(409, 'request_conflict', '这次提交的内容或模型已更改。');
    return { turnId: String(row.turnId) };
  }
  begin(id: string, requestId: string, text: string, choice: ModelSelection, selection: string | null, intent?: string, continuation = false) {
    return this.atomic(() => {
      const s = this.session(id);
      if (s.connectionId === 'external') fail(409, 'read_only', '此会话来自外部工具。');
      if (['running', 'awaiting_approval'].includes(s.status))
        fail(409, 'turn_active', '当前任务仍在执行。');
      const turnId = randomUUID();
      this.db
        .prepare('INSERT INTO requests(sessionId,requestId,text,turnId,selection) VALUES(?,?,?,?,?)')
        .run(id, requestId, text, turnId, selection);
      this.db
        .prepare('UPDATE sessions SET connectionId=?,model=? WHERE id=?')
        .run(choice.connectionId, choice.model, id);
      if (
        !this.db
          .prepare('SELECT 1 FROM events WHERE sessionId=? AND kind=? LIMIT 1')
          .get(id, 'user.message')
      )
        this.db
          .prepare('UPDATE sessions SET title=? WHERE id=?')
          .run(Array.from(text).slice(0, 55).join(''), id);
      this.event(id, turnId, continuation ? 'goal.continuation' : 'user.message', { text, ...choice, ...(intent ? { intent } : {}) });
      this.setStatus(id, turnId, 'running');
      return { turnId };
    });
  }
  close() {
    this.db.close();
  }
}
