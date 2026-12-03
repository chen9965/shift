import path from 'node:path';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, mkdtemp, readdir, realpath, rename } from 'node:fs/promises';
import { installSkills, resolveSource } from 'skills';
import { type Store } from './store.js';
import { fail } from './protocol.js';
import {
  contentPath,
  describeRepo,
  discardStage,
  frontmatter,
  marketHash,
  textResource,
} from './market-sources.js';

export const localId = /^local:[a-f0-9]{64}$/;
export const localRevision = /^[a-f0-9]{64}$/;
export async function fileList(base: string, at = ''): Promise<string[]> {
  const entries = await readdir(contentPath(base, at), { withFileTypes: true });
  const list: string[] = [];
  for (const f of entries) {
    if (f.name === '.git') continue;
    const relative = at ? at + '/' + f.name : f.name;
    if (f.isSymbolicLink()) fail(422, 'skill_link', '所选技能包包含符号链接。');
    if (f.isDirectory()) list.push(...(await fileList(base, relative)));
    else if (f.isFile()) list.push(relative);
  }
  return list.sort();
}
async function treeHash(root: string, signal: AbortSignal) {
  const tree = createHash('sha256');
  for (const file of await fileList(root)) {
    const sha = createHash('sha256');
    for await (const chunk of createReadStream(contentPath(root, file), { signal }))
      sha.update(chunk);
    tree.update(file).update('\0').update(sha.digest());
  }
  return tree.digest('hex');
}

// The same SDK copy defines which files the user previews and which files an employee actually receives.
export async function stageSkill<T>(
  sourceRoot: string,
  name: string,
  parent: string,
  signal: AbortSignal,
  use: (stage: string, local: string) => Promise<T>,
) {
  const source = await resolveSource(sourceRoot, {
    cwd: sourceRoot,
    signal,
    fullDepth: true,
    config: { telemetry: false },
  });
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
      if (result.failed.length || !target) fail(422, 'skill_install', '无法读取所选技能目录。');
      const local = contentPath(stage, path.relative(stage, target.path));
      if (frontmatter(await textResource(local, 'SKILL.md')).data.name !== name)
        fail(422, 'skill_changed', '技能名称与请求不符。');
      return await use(stage, local);
    } finally {
      await discardStage(parent, stage);
    }
  } finally {
    await source.dispose();
  }
}

export class LocalSkillLibrary {
  constructor(
    private store: Store,
    private root: string,
  ) {}
  private source(id: string) {
    const row = this.store.db
      .prepare('SELECT directory FROM market_local_sources WHERE id=?')
      .get(id);
    if (!row) fail(404, 'skill_source', '请先从目录选择器添加这个技能来源。');
    return String(row.directory);
  }
  async pick(directory: string, signal: AbortSignal) {
    const selected = await realpath(directory);
    const id =
      'local:' + marketHash(process.platform === 'win32' ? selected.toLowerCase() : selected);
    const skills = await describeRepo(selected, signal);
    this.store.db
      .prepare(
        'INSERT INTO market_local_sources(id,directory) VALUES(?,?) ON CONFLICT(id) DO NOTHING',
      )
      .run(id, selected);
    return this.listing(id, selected, skills);
  }
  private listing(id: string, directory: string, skills: Awaited<ReturnType<typeof describeRepo>>) {
    return {
      origin: 'local',
      repository: id,
      label: path.basename(directory) || directory,
      source: directory,
      revision: null,
      skills,
      observedAt: Date.now(),
    };
  }
  async repository(id: string, signal: AbortSignal) {
    const directory = this.source(id);
    if (path.relative(directory, await realpath(directory)) !== '')
      fail(409, 'skill_moved', '来源目录已变化，请重新选择。');
    return this.listing(id, directory, await describeRepo(directory, signal));
  }
  sources() {
    return this.store.db
      .prepare('SELECT id,directory FROM market_local_sources ORDER BY directory')
      .all()
      .map((r) => ({
        repository: String(r.id),
        label: path.basename(String(r.directory)) || String(r.directory),
        source: String(r.directory),
      }));
  }
  directory(revision: string) {
    if (!localRevision.test(revision)) fail(400, 'skill_revision', '无效的本地技能版本。');
    return path.join(this.root, 'local-content', revision);
  }
  async capture(id: string, name: string, signal: AbortSignal) {
    const source = await this.repository(id, signal);
    const skill = source.skills.find((s) => s.name === name);
    if (!skill) fail(404, 'skill_missing', '此来源没有这个技能。');
    if (skill.ambiguous) fail(409, 'skill_ambiguous', '该来源中有多个同名技能。');
    const folder = contentPath(
      source.source,
      await realpath(contentPath(source.source, skill.path)),
    );
    const parent = path.join(this.root, 'local-content');
    return stageSkill(folder, name, parent, signal, async (_stage, local) => {
      const revision = await treeHash(local, signal),
        destination = this.directory(revision);
      try {
        await rename(local, destination);
      } catch (e) {
        if (
          !['EEXIST', 'ENOTEMPTY', 'EPERM'].includes((e as NodeJS.ErrnoException).code || '') ||
          (await treeHash(destination, signal)) !== revision
        )
          throw e;
      }
      this.store.db
        .prepare(
          'INSERT INTO market_local_versions(sourceId,name,revision,source) VALUES(?,?,?,?) ON CONFLICT DO NOTHING',
        )
        .run(id, name, revision, path.join(folder, 'SKILL.md'));
      return revision;
    });
  }
  async detail(repository: string, name: string, revision: string) {
    const pinned = this.store.db
      .prepare(
        'SELECT source FROM market_local_versions WHERE sourceId=? AND name=? AND revision=?',
      )
      .get(repository, name, revision);
    if (!pinned) fail(404, 'skill_revision', '尚未查看这个本地技能版本。');
    const root = this.directory(revision),
      { data, body } = frontmatter(await textResource(root, 'SKILL.md'));
    const metadata = data.metadata as Record<string, unknown> | undefined;
    const entries = await readdir(root, { withFileTypes: true });
    return {
      origin: 'local',
      repository,
      name,
      description: String(data.description),
      revision,
      source: String(pinned.source),
      author: typeof metadata?.author === 'string' ? metadata.author : '',
      authorSource: typeof metadata?.author === 'string' ? 'manifest' : null,
      license: typeof data.license === 'string' ? data.license : null,
      licenseSource: null,
      instructions: body,
      resources: entries
        .filter((e) => !e.name.startsWith('.'))
        .map((e) => ({ name: e.name, directory: e.isDirectory() })),
    };
  }
}
