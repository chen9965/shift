import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { resolveSource, searchSkills } from 'skills';
import { parse as parseYaml } from 'yaml';
import { fail, type Data } from './protocol.js';

const git = promisify(execFile);
const repoName = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/;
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
export async function findSkills(query: string, signal: AbortSignal) {
  const result = await searchSkills(query, { limit: 40, signal, config: { telemetry: false } });
  return {
    skills: result.skills.flatMap((s) => {
      const repo = s.source.slice(0, s.source.lastIndexOf('@'));
      return repoName.test(repo)
        ? [
            {
              repository: githubRepo(repo),
              name: s.name,
              installs: s.installs ?? null,
              source: s.url || 'https://github.com/' + repo,
            },
          ]
        : [];
    }),
    source: 'skills.sh',
    observedAt: Date.now(),
  };
}
export async function gitHead(repository: string, signal: AbortSignal) {
  const { stdout } = await git(
    'git',
    ['-c', 'credential.helper=', 'ls-remote', '--exit-code', 'https://github.com/' + repository + '.git', 'HEAD'],
    gitOptions(signal),
  );
  const revision = stdout.split(/\s+/)[0];
  if (!revision || !revisionPattern.test(revision))
    fail(502, 'github_revision', 'GitHub 未报告该仓库的提交版本。');
  return revision;
}
function gitOptions(signal: AbortSignal) {
  return {
    signal,
    timeout: 90000,
    windowsHide: true,
    maxBuffer: 1024 * 1024,
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GCM_INTERACTIVE: 'never',
      GIT_LFS_SKIP_SMUDGE: '1',
    },
  };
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
  constructor(private root: string) {}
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
      const opts = gitOptions(signal);
      const run = (args: string[]) =>
        git(
          'git',
          [
            '-c',
            'core.hooksPath=' + path.join(this.root, 'disabled-hooks'),
            '-c',
            'credential.helper=',
            '-C',
            stage,
            ...args,
          ],
          opts,
        );
      await run(['init', '-q', '--template=']);
      await run([
        'fetch',
        '--quiet',
        '--depth=1',
        '--no-tags',
        'https://github.com/' + repository + '.git',
        revision,
      ]);
      await run(['checkout', '-q', '--detach', 'FETCH_HEAD']);
      const head = await run(['rev-parse', 'HEAD']);
      if (head.stdout.trim() !== revision)
        fail(502, 'github_revision', '下载的 Git 版本与所选版本不一致。');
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
