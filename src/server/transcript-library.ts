import { createHash, randomUUID } from 'node:crypto';
import { open, realpath, type FileHandle } from 'node:fs/promises';
import { watchFile, unwatchFile } from 'node:fs';
import { fail, reason, type StoredSession } from './protocol.js';
import { eventMapper } from './transcripts.js';
import type { Store } from './store.js';
type Entry = Record<string, any>;
type Source = 'Codex' | 'Claude Code';
const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex');
interface Cursor {
  sessionId: string;
  file: string;
  identity: string;
  source: Source;
  offset: number;
  prefix: string;
  prefixLength: number;
  lastTurn: string | null;
}
async function bytesAt(handle: FileHandle, offset: number, size: number) {
  const bytes = Buffer.alloc(size);
  let read = 0;
  while (read < size) {
    const n = await handle.read(bytes, read, size - read, offset + read);
    if (!n.bytesRead) break;
    read += n.bytesRead;
  }
  return bytes.subarray(0, read);
}
function parseLines(bytes: Buffer) {
  let start = 0;
  const rows: Entry[] = [];
  while (start < bytes.length) {
    const nl = bytes.indexOf(10, start),
      end = nl < 0 ? bytes.length : nl;
    const line = bytes.subarray(start, end).toString('utf8').trim();
    if (line) {
      try {
        const row = JSON.parse(line);
        if (!row || typeof row !== 'object') throw new Error();
        rows.push(row);
      } catch {
        if (nl < 0) break;
        fail(400, 'transcript_format', '会话记录在字节 ' + start + ' 处包含无效 JSON。');
      }
    }
    start = nl < 0 ? end : nl + 1;
  }
  return { rows, consumed: start };
}
export class Transcripts {
  private watches = new Map<string, () => void>();
  private syncing = new Map<string, Promise<StoredSession>>();
  private errors = new Map<string, string>();
  private closed = false;
  constructor(private store: Store) {
    for (const row of store.db.prepare('SELECT file FROM transcript_sources').all())
      this.follow(String(row.file));
  }
  private follow(file: string, initial = true) {
    if (this.watches.has(file) || this.closed) return;
    const changed = () => {
      if (!this.closed)
        void this.sync(file).catch((e) => {
          const cursor = this.cursor(file),
            message = reason(e);
          if (!this.closed && cursor && this.errors.get(file) !== message) {
            this.errors.set(file, message);
            this.store.event(cursor.sessionId, null, 'source.error', { message });
          }
        });
    };
    this.watches.set(file, changed);
    watchFile(file, { interval: 1000, persistent: false }, changed);
    if (initial) changed();
  }
  private cursor(file: string) {
    return this.store.db
      .prepare('SELECT * FROM transcript_sources WHERE file=?')
      .get(file) as unknown as Cursor | undefined;
  }
  async import(file: string) {
    const p = await realpath(file);
    const result = await this.sync(p, true);
    this.follow(p, false);
    return result;
  }
  async refresh(id: string) {
    const record = this.store.db
      .prepare('SELECT file FROM transcript_sources WHERE sessionId=?')
      .get(id);
    if (!record) fail(409, 'source_missing', '此会话没有外部记录来源。');
    return this.sync(String(record.file));
  }
  private sync(file: string, selected = false) {
    const running = this.syncing.get(file);
    if (running) return running;
    const updating = this.read(file, selected).finally(() => this.syncing.delete(file));
    this.syncing.set(file, updating);
    return updating;
  }
  private async read(file: string, selected: boolean) {
    const handle = await open(file, 'r');
    try {
      const meta = await handle.stat({ bigint: true }),
        size = Number(meta.size),
        identity = String(meta.dev) + ':' + String(meta.ino);
      if (!meta.isFile()) fail(400, 'source_file', '请选择普通 JSONL 文件。');
      let old = this.cursor(file);
      const replaced =
        old &&
        (old.identity !== identity ||
          size < old.offset ||
          hash(await bytesAt(handle, 0, old.prefixLength)) !== old.prefix);
      if (replaced && !selected) fail(409, 'source_changed', '源日志已更换。重新选择文件可导入新记录。');
      if (replaced) old = undefined;
      const offset = old?.offset ?? 0;
      if (old && size === offset) return this.store.session(old.sessionId);
      if (size - offset > 40 * 1024 * 1024)
        fail(400, 'transcript_size', '单次可导入的 JSONL 记录上限为 40 MiB。');
      const bytes = await bytesAt(handle, offset, size - offset),
        { rows, consumed } = parseLines(bytes);
      const source =
        old?.source ??
        (rows.some(
          (r) =>
            (r.type === 'session_meta' && r.payload?.id) ||
            (r.type === 'response_item' && r.payload?.type === 'message'),
        )
          ? 'Codex'
          : rows.some(
                (r) =>
                  r.sessionId && r.message?.role === r.type && ['assistant', 'user'].includes(r.type),
              )
            ? 'Claude Code'
            : null);
      if (!source) fail(400, 'transcript_format', '未识别到 Codex 或 Claude Code 会话。');
      const prefixLength = old?.prefixLength ?? Math.min(consumed, 4096);
      const prefix = old?.prefix ?? hash(bytes.subarray(0, prefixLength));
      return this.store.atomic(() => {
        if (replaced) this.store.db.prepare('DELETE FROM transcript_sources WHERE file=?').run(file);
        const id = old?.sessionId ?? randomUUID();
        if (!old) {
          this.store.create({
            id,
            title: source + ' · 会话记录',
            connectionId: 'external',
              model: null,
            skillId: null,
            workspacePath: null,
            executionPath: null,
            baseline: null,
            applied: null,
            mode: 'plan',
            status: 'idle',
            updatedAt: Date.now(),
          });
          this.store.db
            .prepare('INSERT INTO transcript_sources VALUES(?,?,?,?,?,?,?,NULL)')
            .run(id, file, identity, source, 0, prefix, prefixLength);
        }
        const seen = this.store.db.prepare('INSERT OR IGNORE INTO transcript_seen VALUES(?,?)');
        const find = this.store.db.prepare(
          "SELECT json_extract(data,'$.name') AS name FROM events WHERE sessionId=? AND kind='tool.start' AND json_extract(data,'$.id')=? ORDER BY seq DESC LIMIT 1",
        );
        const lastModelRow = old
          ? (this.store.db
              .prepare(
                "SELECT json_extract(data,'$.model') AS model FROM events WHERE sessionId=? AND kind='model' ORDER BY seq DESC LIMIT 1",
              )
              .get(id) as { model?: unknown } | undefined)
          : undefined;
        const lastModel = typeof lastModelRow?.model === 'string' ? lastModelRow.model : null;
        const events = eventMapper(
          rows,
          source,
          (key) => Number(seen.run(id, key).changes) === 0,
          (key) => find.get(id, key)?.name as string | undefined,
          lastModel,
        );
        let turnId = old?.lastTurn ?? null;
        for (const e of events) {
          if (e.kind === 'user.message' || !turnId) turnId = randomUUID();
          if (e.kind === 'status')
            this.store.db
              .prepare('UPDATE sessions SET status=? WHERE id=?')
              .run(String(e.data.status), id);
          if (e.kind === 'model' && typeof e.data.model === 'string')
            this.store.db
              .prepare('UPDATE sessions SET model=? WHERE id=?')
              .run(e.data.model, id);
          this.store.event(
            id,
            turnId,
            e.kind,
            { ...e.data, source: e.data.source ?? source, sourceAt: e.at || null },
            e.at || undefined,
          );
        }
        if (!old) {
          const first = events.find((e) => e.kind === 'user.message');
          if (first)
            this.store.db
              .prepare('UPDATE sessions SET title=? WHERE id=?')
              .run(source + ' · ' + String(first.data.text).slice(0, 50), id);
        }
        this.store.db
          .prepare('UPDATE transcript_sources SET offset=?,lastTurn=? WHERE sessionId=?')
          .run(offset + consumed, turnId, id);
        this.errors.delete(file);
        return this.store.session(id);
      });
    } finally {
      await handle.close();
    }
  }
  async unwatch(sessionId: string) {
    const record = this.store.db
      .prepare('SELECT file FROM transcript_sources WHERE sessionId=?')
      .get(sessionId);
    if (!record) return;
    const file = String(record.file);
    const callback = this.watches.get(file);
    if (callback) {
      unwatchFile(file, callback);
      this.watches.delete(file);
    }
    this.errors.delete(file);
    const running = this.syncing.get(file);
    if (running) await running.catch(() => {});
  }
  async close() {
    this.closed = true;
    for (const [file, callback] of this.watches) unwatchFile(file, callback);
    this.watches.clear();
    await Promise.allSettled(this.syncing.values());
  }
}
