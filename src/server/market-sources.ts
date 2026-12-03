import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { resolveSource } from 'skills';
import { z } from 'zod';
import { publicJson, unpackRepository, type PublicFetch } from './market-network.js';
import { parse as parseYaml } from 'yaml';
import { fail, type Data } from './protocol.js';


const repoName = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/;
export const registryHost = /^(?!.*\.(?:localhost|local|internal|test|invalid|example)$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
export const revisionPattern = /^[a-f0-9]{40}$/;
export const marketHash = (text: string) => createHash('sha256').update(text).digest('hex');
export function githubRepo(input: string) {
  const repo = input
    .trim()
    .replace(/^https:\/\/github\.com\//i, '')
    .replace(/\/$/, '')
    .replace(/\.git$/i, '');
  if (!repoName.test(repo) || ['.', '..'].includes(repo.split('/')[1]!))
    fail(400, 'github_repository', '请输入 GitHub 仓库的 owner/repo 或完整仓库地址。');
  return repo.toLowerCase();
}
export async function githubSources(page: number, signal: AbortSignal) {
  const params = new URLSearchParams({
    q: 'topic:agent-skills archived:false fork:false',
    sort: 'stars',
    order: 'desc',
    per_page: '20',
    page: String(page),
  });
  const response = await fetch('https://api.github.com/search/repositories?' + params, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Shift-Skill-Market' },
    signal,
    redirect: 'error',
  });
  if (!response.ok) {
    await response.body?.cancel();
    fail(502, 'github_catalog', 'GitHub 仓库目录返回 HTTP ' + response.status + '。');
  }
  const result = (await response.json()) as {
    total_count: number;
    items: {
      full_name: string;
      description: string | null;
      stargazers_count: number;
      html_url: string;
    }[];
  };
  return {
    sources: result.items.map((r) => ({
      repository: r.full_name,
      description: r.description,
      stars: r.stargazers_count,
      source: r.html_url,
    })),
    page,
    hasNext: page * 20 < Math.min(result.total_count, 1000),
    observedAt: Date.now(),
    source: 'GitHub',
  };
}
const indexed = z.object({ source: z.string(), name: z.string(), installs: z.number().nonnegative().nullish() });
function hits(skills: z.infer<typeof indexed>[]) {
  return skills.filter(s => (repoName.test(s.source) || registryHost.test(s.source)) && s.name.trim() && s.name.length <= 160).map(s => ({
    repository: registryHost.test(s.source) ? s.source.toLowerCase() : githubRepo(s.source), name: s.name, installs: s.installs ?? null,
    source: (registryHost.test(s.source) ? 'https://' : 'https://github.com/') + s.source,
  }));
}
export async function rankedSkills(net: PublicFetch, page: number, signal: AbortSignal) {
  const data = z.object({ skills: z.array(indexed), hasMore: z.boolean() }).parse(
    await publicJson(net, 'https://skills.sh/api/skills/all-time/' + (page - 1), signal));
  return { skills: hits(data.skills), page, hasNext: data.hasMore, source: 'skills.sh', observedAt: Date.now() };
}
export async function findSkills(net: PublicFetch, query: string, signal: AbortSignal) {
  const data = z.object({ skills: z.array(indexed) }).parse(
    await publicJson(net, 'https://skills.sh/api/search?' + new URLSearchParams({ q: query }), signal));
  return { skills: hits(data.skills), source: 'skills.sh', observedAt: Date.now() };
}
export function contentPath(parent: string, relative: string) {
  const file = path.resolve(parent, relative),
    local = path.relative(parent, file);
  if (local === '..' || local.startsWith('..' + path.sep) || path.isAbsolute(local))
    fail(400, 'skill_path', '资源路径超出了技能目录。');
  return file;
}
export async function discardStage(parent: string, stage: string) {
  const absolute = path.resolve(stage);
  if (path.dirname(absolute) !== path.resolve(parent) || !path.basename(absolute).startsWith('.stage-'))
    throw new Error('Invalid skill cache staging directory');
  await rm(absolute, { recursive: true, force: true });
}
export class RepositorySnapshots {
  private pending = new Map<string, Promise<string>>();
  constructor(private root: string, private net: PublicFetch) {}
  get(repository: string, revision: string, signal: AbortSignal) {
    if (!revisionPattern.test(revision)) fail(400, 'github_revision', '需要完整的 Git 提交版本。');
    const key = marketHash(repository + '@' + revision);
    let work = this.pending.get(key);
    if (!work) {
      work = this.checkout(repository, revision, key, signal).finally(() => this.pending.delete(key));
      this.pending.set(key, work);
    }
    return work;
  }
  private async checkout(repository: string, revision: string, key: string, signal: AbortSignal) {
    const target = path.join(this.root, key);
    if (
      await stat(target).then(
        (s) => s.isDirectory(),
        (e: NodeJS.ErrnoException) => {
          if (e.code === 'ENOENT') return false;
          throw e;
        },
      )
    )
      return target;
    await mkdir(this.root, { recursive: true });
    const stage = await mkdtemp(path.join(this.root, '.stage-'));
    try {
      await unpackRepository(this.net, repository, revision, stage, signal);
      await rename(stage, target);
      return target;
    } finally {
      await discardStage(this.root, stage);
    }
  }
}
export async function describeRepo(folder: string, signal: AbortSignal) {
  const source = await resolveSource(folder, {
    cwd: folder,
    fullDepth: true,
    signal,
    config: { telemetry: false },
  });
  try {
    return source.skills.map((s) => ({
      name: s.name,
      description: s.description,
      path: s.path ?? '.',
      ambiguous: !!s.duplicates?.length,
    }));
  } finally {
    await source.dispose();
  }
}
export function frontmatter(doc: string) {
  const match = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(doc);
  if (!match) fail(422, 'skill_manifest', 'SKILL.md 缺少元数据。');
  const data = parseYaml(match[1]!, { maxAliasCount: 0 }) as Data;
  if (!data || typeof data.name !== 'string' || typeof data.description !== 'string')
    fail(422, 'skill_manifest', 'SKILL.md 缺少名称或说明。');
  return { data, body: doc.slice(match[0].length).trim() };
}
export async function textResource(root: string, relative: string, limit = 512 * 1024) {
  const base = await realpath(root);
  const file = await realpath(contentPath(base, relative));
  contentPath(base, file);
  const info = await stat(file);
  if (!info.isFile() || info.size > limit) fail(413, 'skill_size', '所选资源不适合直接读取为文本。');
  const data = await readFile(file);
  if (data.includes(0)) fail(415, 'skill_binary', '所选资源是二进制文件。');
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return fail(415, 'skill_encoding', '这个资源没有采用 UTF-8 编码。');
  }
}
