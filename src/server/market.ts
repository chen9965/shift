import path from 'node:path';
import { mkdir, mkdtemp, readdir, realpath, rename } from 'node:fs/promises';
import { installSkills, resolveSource } from 'skills';
import { z } from 'zod';
import { Store } from './store.js';
import { ApiError, fail, publicSession, type StoredSession } from './protocol.js';
import { skills as bundled, skillPrompt } from './skills.js';
import {
  contentPath,
  describeRepo,
  discardStage,
  findSkills,
  frontmatter,
  githubRepo,
  githubSources,
  gitHead,
  marketHash,
  RepositorySnapshots,
  revisionPattern,
  textResource,
} from './market-sources.js';

const select = z
  .object({
    repository: z.string().min(1).max(220),
    name: z.string().trim().min(1).max(160),
    revision: z.string().regex(revisionPattern),
  })
  .strict();
const stateChange = z
  .object({
    id: z.string().regex(/^github-[a-f0-9]{64}$/),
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
  'github-' + marketHash(JSON.stringify([repo, name, revision]));
function summary(r: Installed) {
  return {
    id: r.id,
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
async function fileList(base: string, at = ''): Promise<string[]> {
  const entries = await readdir(contentPath(base, at), { withFileTypes: true });
  const list: string[] = [];
  for (const f of entries) {
    if (f.name.startsWith('.')) continue;
    const relative = at ? at + '/' + f.name : f.name;
    if (f.isDirectory()) list.push(...(await fileList(base, relative)));
    else if (f.isFile()) list.push(relative);
  }
  return list.sort();
}
export class SkillMarket {
  private readonly root: string;
  private readonly repos: RepositorySnapshots;
  private readonly controller = new AbortController();
  private readonly work = new Map<string, Promise<unknown>>();
  constructor(private store: Store) {
    this.root = path.join(store.dir, 'skill-market');
    this.repos = new RepositorySnapshots(path.join(this.root, 'repositories'));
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
  sources(page: number, refresh = false) {
    z.number().int().min(1).max(50).parse(page);
    return this.cached('sources:' + page, 30 * 60000, refresh, (s) => githubSources(page, s));
  }
  search(input: string, refresh = false) {
    const q = z.string().trim().min(1).max(200).parse(input);
    return this.cached('search:' + q, 15 * 60000, refresh, (s) => findSkills(q, s));
  }
  repository(input: string, refresh = false, commit?: string | null) {
    const repository = githubRepo(input);
    if (commit && !revisionPattern.test(commit)) fail(400, 'github_revision', '无效的 Git 版本。');
    return this.cached(
      'repository:' + repository + ':' + (commit || 'HEAD'),
      commit ? 30 * 86400000 : 10 * 60000,
      refresh,
      async (signal) => {
        const revision = commit || (await gitHead(repository, signal));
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
    const repo = await this.repository(input, false, commit);
    const skill = repo.skills.find((v) => v.name === name);
    if (!skill) fail(404, 'skill_missing', '这个 Git 版本里没有所选技能。');
    if (skill.ambiguous) fail(409, 'skill_ambiguous', '该仓库有多个目录声明了相同的技能名称。');
    return this.run('detail:' + repo.repository + ':' + repo.revision + ':' + name, async (signal) => {
      const root = await this.repos.get(repo.repository, repo.revision, signal);
      const folder = contentPath(await realpath(root), await realpath(contentPath(root, skill.path)));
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
      const installed = this.store.db.prepare('SELECT state FROM market_skills WHERE id=?').get(id);
      return {
        id,
        repository: repo.repository,
        name: skill.name,
        description: skill.description,
        revision: repo.revision,
        author: typeof author === 'string' && author.trim() ? author : owner,
        license: typeof data.license === 'string' ? data.license : licenseFile || null,
        licenseSource: licenseFile ? url + encodeURIComponent(licenseFile) : null,
        source: url + prefix + 'SKILL.md',
        instructions: body,
        resources: files
          .filter((f) => !f.name.startsWith('.'))
          .map((f) => ({ name: f.name, directory: f.isDirectory() })),
        state: installed?.state || 'available',
      };
    });
  }
  private record(id: string) {
    return this.store.db.prepare('SELECT * FROM market_skills WHERE id=?').get(id) as
      | Installed
      | undefined;
  }
  installed() {
    const rows = this.store.db
      .prepare("SELECT * FROM market_skills WHERE state!='removed' ORDER BY installedAt DESC,name")
      .all() as unknown as Installed[];
    return rows.map(summary);
  }
  available() {
    return [...bundled, ...this.installed().filter((s) => s.state === 'enabled')];
  }
  install(input: unknown) {
    const { repository: raw, name, revision } = select.parse(input);
    const repository = githubRepo(raw);
    const id = keyFor(repository, name, revision);
    return this.run('install:' + id, async (signal) => {
      const current = this.record(id);
      if (current) {
        this.setState({ id, state: 'enabled' });
        return summary(this.record(id)!);
      }
      const entry = await this.detail(repository, name, revision);
      const repo = await this.repos.get(repository, revision, signal);
      const source = await resolveSource(repo, {
        cwd: repo,
        signal,
        fullDepth: true,
        config: { telemetry: false },
      });
      const parent = path.join(this.root, 'installed');
      try {
        await mkdir(parent, { recursive: true });
        const stage = await mkdtemp(path.join(parent, '.stage-'));
        try {
          const result = await installSkills(source, {
            cwd: stage,
            skills: [name],
            agents: ['universal'],
            scope: 'project',
            mode: 'copy',
            lockfile: false,
            telemetry: false,
            duplicates: 'error',
            symlinks: 'reject',
            signal,
          });
          const target = result.installed[0];
          if (result.failed.length || !target) fail(422, 'skill_install', '无法安装所选技能目录。');
          const rel = path.relative(stage, target.path);
          const local = contentPath(stage, rel),
            resources = await fileList(local);
          const manifest = await textResource(local, 'SKILL.md');
          if (frontmatter(manifest).data.name !== name)
            fail(422, 'skill_changed', '技能名称与安装请求不符。');
          const destination = path.join(parent, id),
            saved = contentPath(destination, rel);
          // A crash after the atomic directory rename may have already materialized this revision.
          try {
            await rename(stage, destination);
          } catch (e) {
            if (!['EEXIST', 'ENOTEMPTY', 'EPERM'].includes((e as NodeJS.ErrnoException).code || ''))
              throw e;
            if ((await textResource(saved, 'SKILL.md')) !== manifest) throw e;
          }
          this.store.atomic(() => {
            this.store.db
              .prepare(
                "UPDATE market_skills SET state='removed' WHERE repository=? AND name=? AND id<>?",
              )
              .run(repository, name, id);
            this.store.db
              .prepare(
                "INSERT INTO market_skills(id,repository,name,description,author,source,license,revision,directory,resources,state,installedAt) VALUES(?,?,?,?,?,?,?,?,?,?,'enabled',?)",
              )
              .run(
                id,
                repository,
                name,
                entry.description,
                entry.author,
                entry.source,
                entry.license,
                revision,
                path.relative(this.root, saved),
                JSON.stringify(resources),
                Date.now(),
              );
          });
          return summary(this.record(id)!);
        } finally {
          await discardStage(parent, stage);
        }
      } finally {
        await source.dispose();
      }
    });
  }
  setState(input: unknown) {
    const { id, state } = stateChange.parse(input),
      record = this.record(id);
    if (!record) fail(404, 'employee_missing', '找不到这个已安装技能。');
    this.store.atomic(() => {
      if (state === 'enabled')
        this.store.db
          .prepare("UPDATE market_skills SET state='removed' WHERE repository=? AND name=? AND id<>?")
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
    const doc = await textResource(root, 'SKILL.md');
    const body = frontmatter(doc).body;
    const resources = (JSON.parse(row.resources) as string[]).filter((s) => s !== 'SKILL.md');
    const intro = `User-assigned skill: ${row.name} (${row.source}). Apply the following method within the session’s existing tool permissions.\n${body}`;
    if (supportsResourceTool) {
      return {
        instructions: intro + '\nBundled resources accessible with read_skill_resource: ' + JSON.stringify(resources.slice(0, 200)),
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
    const sessions = this.store.db.prepare(
      'SELECT * FROM sessions s WHERE skillId=? AND EXISTS (SELECT 1 FROM requests r WHERE r.sessionId=s.id) ORDER BY updatedAt DESC,s.rowid DESC',
    ).all(id) as unknown as StoredSession[];
    const receipts = this.store.db.prepare(
      "SELECT COUNT(*) AS patches, COUNT(DISTINCT e.sessionId) AS reviewedTasks FROM events e JOIN sessions s ON s.id=e.sessionId WHERE s.skillId=? AND e.kind='patch.applied'",
    ).get(id)!;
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
