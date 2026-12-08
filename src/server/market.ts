import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { TeamEmployee } from '../shared/team.js';
import { readdir, realpath, rename } from 'node:fs/promises';
import { z } from 'zod';
import { Store } from './store.js';
import { ApiError, fail, publicSession, type StoredSession } from './protocol.js';
import { skills as bundled, skillPrompt } from './skills.js';
import { fileList, localId, localRevision, LocalSkillLibrary, stageSkill, treeHash } from './market-local.js';
import {
  contentPath,
  describeRepo,
  findSkills,
  frontmatter,
  githubRepo,
  githubSources,
  rankedSkills,
  marketHash,
  RepositorySnapshots,
  revisionPattern,
  registryHost,
  textResource,
} from './market-sources.js';

import { repositoryHead, type PublicFetch } from './market-network.js';

const select = z
  .object({
    repository: z.string().min(1).max(220),
    name: z.string().trim().min(1).max(160),
    revision: z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/),
    replacesId: z.string().regex(/^(github|local|registry)-[a-f0-9]{64}$/).optional(),
  })
  .strict();
const stateChange = z
  .object({
    id: z.string().regex(/^(github|local|registry)-[a-f0-9]{64}$/),
    state: z.enum(['enabled', 'disabled', 'removed']),
  })
  .strict();
type Installed = {
  id: string;
  repository: string;
  name: string;
  description: string;
  author: string;
  source: string;
  license: string | null;
  revision: string;
  directory: string;
  resources: string;
  state: 'enabled' | 'disabled' | 'removed';
  installedAt: number;
};
const keyFor = (repo: string, name: string, revision: string) =>
  (localId.test(repo) ? 'local-' : registryHost.test(repo) ? 'registry-' : 'github-') + marketHash(JSON.stringify([repo, name, revision]));
function summary(r: Installed) {
  return {
    id: r.id,
    origin: localId.test(r.repository) ? 'local' : registryHost.test(r.repository) ? 'registry' : 'github',
    name: r.name,
    description: r.description,
    author: r.author,
    source: r.source,
    license: r.license,
    version: r.revision,
    repository: r.repository,
    state: r.state,
    installedAt: r.installedAt,
  };
}
export class SkillMarket {
  private readonly root: string;
  private readonly repos: RepositorySnapshots;
  readonly local: LocalSkillLibrary;
  private readonly controller = new AbortController();
  private readonly work = new Map<string, Promise<unknown>>();
  constructor(private store: Store, private net: PublicFetch = fetch) {
    this.root = path.join(store.dir, 'skill-market');
    this.repos = new RepositorySnapshots(path.join(this.root, 'repositories'), net);
    this.local = new LocalSkillLibrary(store, this.root);
  }
  private run<T>(key: string, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const existing = this.work.get(key);
    if (existing) return existing as Promise<T>;
    const signal = AbortSignal.any([this.controller.signal, AbortSignal.timeout(180000)]);
    const work = Promise.resolve()
      .then(() => fn(signal))
      .catch((e) => {
        if (e instanceof ApiError || e instanceof z.ZodError) throw e;
        if (signal.aborted) fail(503, 'market_interrupted', '技能市场请求已停止或超时。');
        fail(
          502,
          'market_source',
          '读取技能来源失败。' +
            String(e instanceof Error ? e.message : e)
              .replace(/https?:\/\/[^\s]+@/g, '')
              .slice(0, 240),
        );
      })
      .finally(() => this.work.delete(key));
    this.work.set(key, work);
    return work;
  }
  private cached<T>(
    key: string,
    age: number,
    refresh: boolean,
    load: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const row = this.store.db.prepare('SELECT value,at FROM market_cache WHERE key=?').get(key);
    if (!refresh && row && Number(row.at) + age > Date.now())
      return Promise.resolve(JSON.parse(String(row.value)) as T);
    return this.run(key, async (signal) => {
      const value = await load(signal);
      this.store.db
        .prepare(
          'INSERT INTO market_cache(key,value,at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,at=excluded.at',
        )
        .run(key, JSON.stringify(value), Date.now());
      return value;
    });
  }
  discover(page: number, refresh = false) {
    z.number().int().min(1).max(10000).parse(page);
    return this.cached('ranked:' + page, 30 * 60000, refresh, (signal) => rankedSkills(this.net, page, signal));
  }
  async installedDetail(id: string) {
    const row = this.record(id);
    if (!row || row.state === 'removed') fail(404, 'skill_missing', '该技能未安装。');
    const root = contentPath(this.root, row.directory);
    const { data, body } = frontmatter(await textResource(root, 'SKILL.md'));
    const entries = await readdir(root, { withFileTypes: true });
    return { ...summary(row), revision: row.revision, instructions: body,
      authorSource: (data.metadata as Record<string, unknown> | undefined)?.author ? 'manifest' : localId.test(row.repository) ? null : registryHost.test(row.repository) ? 'publisher' : 'repository-owner',
      licenseSource: null, resources: entries.filter(f => !f.name.startsWith('.')).map(f => ({ name: f.name, directory: f.isDirectory() })) };
  }
  sources(page: number, refresh = false) {
    z.number().int().min(1).max(50).parse(page);
    return this.cached('sources:' + page, 30 * 60000, refresh, (s) => githubSources(this.net, page, s));
  }
  search(input: string, refresh = false) {
    const q = z.string().trim().min(1).max(200).parse(input);
    return this.cached('search:' + q, 15 * 60000, refresh, (s) => findSkills(this.net, q, s));
  }
  repository(input: string, refresh = false, commit?: string | null) {
    if (localId.test(input))
      return this.run('local-source:' + input, (s) => this.local.repository(input, s));
    return this.githubRepository(input, refresh, commit);
  }
  pickLocal(directory: string) {
    return this.run('local-pick:' + directory, (s) => this.local.pick(directory, s));
  }
  private githubRepository(input: string, refresh = false, commit?: string | null) {
    const repository = githubRepo(input);
    if (commit && !revisionPattern.test(commit)) fail(400, 'github_revision', '无效的 Git 版本。');
    return this.cached(
      'repository:' + repository + ':' + (commit || 'HEAD'),
      commit ? 30 * 86400000 : 10 * 60000,
      refresh,
      async (signal) => {
        const revision = commit || (await repositoryHead(this.net, repository, signal));
        const root = await this.repos.get(repository, revision, signal);
        const skills = await describeRepo(root, signal);
        return {
          repository,
          revision,
          skills,
          source: 'https://github.com/' + repository,
          observedAt: Date.now(),
        };
      },
    );
  }
  async detail(input: string, name: string, commit?: string | null) {
    if (commit) {
      const saved = this.record(keyFor(localId.test(input) || registryHost.test(input) ? input : githubRepo(input), name, commit));
      if (saved && saved.state !== 'removed') return this.installedDetail(saved.id);
    }
    if (registryHost.test(input)) return this.registryDetail(input.toLowerCase(), name, commit);
    if (localId.test(input)) {
      return this.run(
        'local-detail:' + input + ':' + name + ':' + (commit || ''),
        async (signal) => {
          const revision = commit || (await this.local.capture(input, name, signal));
          const info = await this.local.detail(input, name, revision);
          const id = keyFor(input, name, revision);
          return { ...info, id, state: this.record(id)?.state || 'available' };
        },
      );
    }
    const repo = await this.githubRepository(input, false, commit);
    const skill = repo.skills.find((v) => v.name === name);
    if (!skill) fail(404, 'skill_missing', '这个 Git 版本里没有所选技能。');
    if (skill.ambiguous) fail(409, 'skill_ambiguous', '该仓库有多个目录声明了相同的技能名称。');
    return this.run(
      'detail:' + repo.repository + ':' + repo.revision + ':' + name,
      async (signal) => {
        const root = await this.repos.get(repo.repository, repo.revision, signal);
        const folder = contentPath(
          await realpath(root),
          await realpath(contentPath(root, skill.path)),
        );
        const doc = await textResource(root, path.join(skill.path, 'SKILL.md'));
        const { data, body } = frontmatter(doc);
        const owner = repo.repository.split('/')[0]!;
        const author = (data.metadata as Record<string, unknown> | undefined)?.author;
        const url = repo.source + '/blob/' + repo.revision + '/';
        const prefix =
          skill.path === '.' ? '' : skill.path.split('/').map(encodeURIComponent).join('/') + '/';
        const licenseFile = (await readdir(root)).find((f) =>
          /^(license|licence|copying)(\.\w+)?$/i.test(f),
        );
        const files = await readdir(folder, { withFileTypes: true });
        const id = keyFor(repo.repository, skill.name, repo.revision);
        const installed = this.store.db
          .prepare('SELECT state FROM market_skills WHERE id=?')
          .get(id);
        return {
          id,
          origin: 'github',
          repository: repo.repository,
          name: skill.name,
          description: skill.description,
          revision: repo.revision,
          author: typeof author === 'string' && author.trim() ? author : owner,
          authorSource:
            typeof author === 'string' && author.trim() ? 'manifest' : 'repository-owner',
          license: typeof data.license === 'string' ? data.license : licenseFile || null,
          licenseSource: licenseFile ? url + encodeURIComponent(licenseFile) : null,
          source: url + prefix + 'SKILL.md',
          instructions: body,
          resources: files
            .filter((f) => !f.name.startsWith('.'))
            .map((f) => ({ name: f.name, directory: f.isDirectory() })),
          state: installed?.state || 'available',
        };
      },
    );
  }
  private record(id: string) {
    return this.store.db.prepare('SELECT * FROM market_skills WHERE id=?').get(id) as
      | Installed
      | undefined;
  }
  private registryDetail(host: string, name: string, pinned?: string | null) {
    if (!/^[a-z0-9][a-z0-9._-]{0,159}$/i.test(name)) fail(400, 'skill_name', '技能标识无效。');
    const parent = path.join(this.root, 'registry-content');
    return this.run('registry:' + host + ':' + name + ':' + (pinned || ''), async signal => {
      if (pinned && !localRevision.test(pinned)) fail(400, 'skill_revision', '发布站点的技能需要内容摘要。');
      const source = 'https://' + host;
      let revision = pinned;
      if (!revision) {
        const known = this.store.db.prepare("SELECT 1 FROM market_cache c,json_each(c.value,'$.skills') j WHERE (c.key LIKE 'ranked:%' OR c.key LIKE 'search:%') AND json_extract(j.value,'$.repository')=? AND json_extract(j.value,'$.name')=? LIMIT 1").get(host,name)
          || this.store.db.prepare('SELECT 1 FROM market_skills WHERE repository=? AND name=?').get(host,name);
        if (!known) fail(404, 'skill_source', '请从技能目录选择这个发布站点。');
        revision = await stageSkill(source, name, parent, signal, async (_stage, folder) => {
          const hash = await treeHash(folder, signal);
          const dest = path.join(parent, hash);
          try { await rename(folder, dest); }
          catch (e) {
            if (!['EEXIST','ENOTEMPTY','EPERM'].includes((e as NodeJS.ErrnoException).code || '') || await treeHash(dest,signal) !== hash) throw e;
          }
          this.store.db.prepare('INSERT OR REPLACE INTO market_cache(key,value,at) VALUES(?,?,?)').run('registry-pin:' + keyFor(host,name,hash), '{}', Date.now());
          return hash;
        });
      }
      const id = keyFor(host, name, revision);
      if (!this.store.db.prepare('SELECT 1 FROM market_cache WHERE key=?').get('registry-pin:' + id))
        fail(404, 'skill_revision', '此版本尚未从发布站点读取。');
      const root = path.join(parent, revision);
      const { data, body } = frontmatter(await textResource(root, 'SKILL.md'));
      const author = (data.metadata as Record<string,unknown> | undefined)?.author;
      return { id, repository: host, origin: 'registry', name, description: String(data.description), revision,
        author: typeof author === 'string' ? author : host, authorSource: typeof author === 'string' ? 'manifest' : 'publisher',
        source, license: typeof data.license === 'string' ? data.license : null, licenseSource: null, instructions: body,
        resources: (await readdir(root,{withFileTypes:true})).map(f=>({name:f.name,directory:f.isDirectory()})),
        state: this.record(id)?.state || 'available' };
    });
  }
  installed() {
    const rows = this.store.db
      .prepare("SELECT * FROM market_skills WHERE state!='removed' ORDER BY installedAt DESC,name")
      .all() as unknown as Installed[];
    return rows.map(summary);
  }
  async updateInfo(id: string) {
    const installed = this.record(id);
    if (!installed || installed.state === 'removed') fail(404, 'skill_missing', '该技能未安装。');
    const latest = localId.test(installed.repository)
      ? await this.run('revision:' + id, s => this.local.capture(installed.repository, installed.name, s))
      : registryHost.test(installed.repository) ? (await this.registryDetail(installed.repository, installed.name)).revision
      : (await this.githubRepository(installed.repository, true)).revision;
    return { current: installed.revision, latest,
      detail: latest === installed.revision ? null : await this.detail(installed.repository, installed.name, latest) };
  }
  private replacementState(priorId: string | undefined, repository: string, name: string) {
    if (!priorId) return 'enabled';
    const prior = this.record(priorId);
    if (!prior || prior.repository !== repository || prior.name !== name || prior.state === 'removed')
      fail(409, 'skill_changed', '已安装的技能发生变化，请重新查看后更新。');
    return prior.state;
  }
  employees(): TeamEmployee[] {
    return this.store.db.prepare(`SELECT e.*, (SELECT m.id FROM market_skills m
      WHERE m.repository=e.repository AND m.name=e.skillName AND m.state='enabled'
      ORDER BY m.installedAt DESC, m.rowid DESC LIMIT 1) AS skillId
      FROM employees e ORDER BY e.name COLLATE NOCASE, e.id`).all() as unknown as TeamEmployee[];
  }
  employeeChange(input: unknown) {
    const command = z.discriminatedUnion('action', [
      z.object({ action: z.literal('hire'), skillId: z.string().min(1), name: z.string().trim().min(1).max(100).optional() }).strict(),
      z.object({ action: z.literal('remove'), employeeId: z.uuid() }).strict(),
      z.object({ action: z.literal('rename'), employeeId: z.uuid(), name: z.string().trim().min(1).max(100) }).strict(),
    ]).parse(input);
    return this.store.atomic(() => {
      if (command.action === 'hire') {
        const skill = this.record(command.skillId);
        if (!skill || skill.state !== 'enabled') fail(409, 'employee_skill', '请先安装并启用这项技能。');
        this.store.db.prepare('INSERT INTO employees VALUES(?,?,?,?) ON CONFLICT(repository,skillName) DO NOTHING')
          .run(randomUUID(), skill.repository, skill.name, command.name ?? skill.name.slice(0,100));
      } else if (command.action === 'rename') {
        this.store.db.prepare('UPDATE employees SET name=? WHERE id=?').run(command.name, command.employeeId);
      } else this.store.db.prepare('DELETE FROM employees WHERE id=?').run(command.employeeId);
      return this.employees();
    });
  }
  available() {
    const enabled = this.installed().filter((s) => s.state === 'enabled');
    const ids = new Set(enabled.map((s) => s.id));
    return [...bundled.filter((s) => !ids.has(s.id)), ...enabled];
  }
  findEnabled(query: string, limit = 24) {
    const fields = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return this.available().filter(s => fields.every(q => [s.name, s.author, s.description].some(v => v.toLowerCase().includes(q))))
      .slice(0, limit).map(({ id, name, description }) => ({ id, name, description: description.slice(0, 300) }));
  }
  async useInstalled(id: string, resource?: string) {
    const isBundled = bundled.some((s) => s.id === id);
    if (!isBundled && this.record(id)?.state !== 'enabled') fail(409, 'skill_disabled', '此技能当前未启用。');
    const entry = await this.execution(id, true);
    if (resource) {
      if (!entry.read) fail(404, 'skill_resource', '此技能没有可读取的资源。');
      return entry.read(resource);
    }
    return entry.instructions;
  }
  private remember(
    item: {
      id: string;
      repository: string;
      name: string;
      description: string;
      author: string;
      source: string;
      license: string | null;
      revision: string;
    },
    directory: string,
    resources: string[],
    replacesId?: string,
    hire = false,
  ) {
    this.store.atomic(() => {
      const state = this.replacementState(replacesId, item.repository, item.name);
      this.store.db
        .prepare("UPDATE market_skills SET state='removed' WHERE repository=? AND name=? AND id<>?")
        .run(item.repository, item.name, item.id);
      this.store.db
        .prepare(
          "INSERT INTO market_skills(id,repository,name,description,author,source,license,revision,directory,resources,state,installedAt) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,installedAt=excluded.installedAt,directory=excluded.directory,resources=excluded.resources",
        )
        .run(
          item.id,
          item.repository,
          item.name,
          item.description,
          item.author,
          item.source,
          item.license,
          item.revision,
          path.relative(this.root, directory),
          JSON.stringify(resources),
          state,
          Date.now(),
        );
      if (hire) this.employeeChange({action:'hire', skillId:item.id});
    });
    return summary(this.record(item.id)!);
  }
  install(input: unknown, hire = false) {
    const { repository: raw, name, revision, replacesId } = select.parse(input);
    const isLocal = localId.test(raw);
    const isRegistry = registryHost.test(raw);
    const repository = isLocal ? raw : isRegistry ? raw.toLowerCase() : githubRepo(raw);
    if (!(isLocal || isRegistry ? localRevision : revisionPattern).test(revision))
      fail(400, 'skill_revision', '技能版本与来源不符。');
    const id = keyFor(repository, name, revision);
    return this.run((hire ? 'hire:' : 'install:') + id + ':' + (replacesId || ''), async (signal) => {
      const current = this.record(id);
      if (current && !replacesId && current.state !== 'removed') return this.store.atomic(() => {
        const skill = this.setState({ id, state:'enabled' });
        if (hire) this.employeeChange({ action:'hire', skillId:id });
        return skill;
      });
      this.replacementState(replacesId, repository, name);
      const entry = await this.detail(repository, name, revision);
      if (isLocal || isRegistry) {
        const pinned = isLocal ? this.local.directory(revision) : path.join(this.root, 'registry-content', revision);
        return this.remember(entry, pinned, await fileList(pinned), replacesId, hire);
      }
      const repo = await this.repos.get(repository, revision, signal);
      const parent = path.join(this.root, 'installed');
      return stageSkill(repo, name, parent, signal, async (stage, local) => {
        const resources = await fileList(local);
        const destination = path.join(parent, id);
        const saved = contentPath(destination, path.relative(stage, local));
        try {
          await rename(stage, destination);
        } catch (e) {
          if (!['EEXIST', 'ENOTEMPTY', 'EPERM'].includes((e as NodeJS.ErrnoException).code || ''))
            throw e;
          // A crash can leave the immutable snapshot in place before its SQLite transaction commits.
          if ((await textResource(saved, 'SKILL.md')) !== (await textResource(local, 'SKILL.md')))
            throw e;
        }
        return this.remember(entry, saved, resources, replacesId, hire);
      });
    });
  }
  setState(input: unknown) {
    const { id, state } = stateChange.parse(input),
      record = this.record(id);
    if (!record) fail(404, 'employee_missing', '找不到这个已安装技能。');
    this.store.atomic(() => {
      if (state === 'enabled')
        this.store.db
          .prepare(
            "UPDATE market_skills SET state='removed' WHERE repository=? AND name=? AND id<>?",
          )
          .run(record.repository, record.name, id);
      this.store.db.prepare('UPDATE market_skills SET state=? WHERE id=?').run(state, id);
    });
    return summary(this.record(id)!);
  }
  async execution(id: string | null, supportsResourceTool: boolean) {
    if (!id || bundled.some((s) => s.id === id))
      return { instructions: skillPrompt(id), read: undefined };
    const row = this.record(id);
    if (!row) fail(409, 'employee_missing', '此会话所使用的技能版本已丢失。');
    const root = contentPath(this.root, row.directory);
    let doc: string;
    try {
      doc = await textResource(root, 'SKILL.md');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT')
        fail(409, 'employee_missing', '此会话所使用的技能版本已丢失。');
      throw e;
    }
    const body = frontmatter(doc).body;
    const resources = (JSON.parse(row.resources) as string[]).filter((s) => s !== 'SKILL.md');
    const provenance = localId.test(row.repository) ? 'local skill, SHA-256 ' + row.revision : row.source;
    const intro = `User-assigned skill: ${row.name} (${provenance}). Apply the following method within the session’s existing tool permissions.\n${body}`;
    if (supportsResourceTool) {
      return {
        instructions:
          intro +
          '\nBundled resources in this skill (use the skill resource tool with the relative path): ' +
          JSON.stringify(resources.slice(0, 200)),
        read: async (relative: string) => {
          if (relative !== 'SKILL.md' && !resources.includes(relative))
            fail(404, 'skill_resource', '技能包中没有这个资源。');
          return textResource(root, relative, 128 * 1024);
        },
      };
    }
    // Native clients lacking Shift's dynamic tools receive the selected method's linked references.
    const parts = [intro];
    let remaining = 48 * 1024;
    for (const relative of resources) {
      if (!/\.(md|txt|json|ya?ml)$/i.test(relative) || !body.includes(relative)) continue;
      try {
        const text = await textResource(root, relative, remaining);
        remaining -= Buffer.byteLength(text);
        parts.push(`Bundled reference ${JSON.stringify(relative)}:\n${text}`);
      } catch (e) {
        if (!(e instanceof ApiError) || ![413, 415].includes(e.statusCode)) throw e;
        parts.push(`Bundled reference not included in this request: ${JSON.stringify(relative)}.`);
      }
    }
    return { instructions: parts.join('\n\n'), read: undefined };
  }
  report(id: string) {
    const installed = this.record(id);
    const employee = installed ? summary(installed) : bundled.find((s) => s.id === id);
    if (!employee) fail(404, 'employee_missing', '找不到这项技能。');
    const sessions = this.store.db
      .prepare(
        "SELECT * FROM sessions s WHERE (s.skillId=? OR EXISTS (SELECT 1 FROM events e WHERE e.sessionId=s.id AND e.kind='skill.activated' AND json_extract(e.data,'$.id')=?)) AND EXISTS (SELECT 1 FROM requests r WHERE r.sessionId=s.id) ORDER BY updatedAt DESC,s.rowid DESC",
      )
      .all(id, id) as unknown as StoredSession[];
    const receipts = this.store.db
      .prepare(
        "SELECT COUNT(*) AS patches, COUNT(DISTINCT e.sessionId) AS reviewedTasks FROM events e JOIN sessions s ON s.id=e.sessionId WHERE e.kind='patch.applied' AND (s.skillId=? OR EXISTS (SELECT 1 FROM events a WHERE a.sessionId=e.sessionId AND a.seq<e.seq AND a.kind='skill.activated' AND json_extract(a.data,'$.id')=?))",
      )
      .get(id, id)!;
    return {
      employee,
      taskCount: sessions.length,
      completed: sessions.filter((s) => s.status === 'completed').length,
      failed: sessions.filter((s) => s.status === 'failed').length,
      acceptedPatches: Number(receipts.patches),
      tasksWithAcceptedPatches: Number(receipts.reviewedTasks),
      tasks: sessions.map(publicSession),
    };
  }
  async close() {
    this.controller.abort();
    await Promise.allSettled(this.work.values());
  }
}
