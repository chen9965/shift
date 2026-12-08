import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import { x as extract } from 'tar';
import { fail } from './protocol.js';

export type PublicFetch = (url: string, init: { signal: AbortSignal; redirect: 'follow'; credentials: 'omit' }) => Promise<Response>;

async function request(net: PublicFetch, url: string, signal: AbortSignal) {
  const response = await net(url, { signal, credentials: 'omit', redirect: 'follow' });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    fail(502, 'market_network', new URL(url).hostname + ' 返回 HTTP ' + response.status + '。');
  }
  return response.body;
}

export async function publicJson(net: PublicFetch, url: string, signal: AbortSignal) {
  const body = await request(net, url, signal);
  const data: Buffer[] = [];
  let size = 0;
  for await (const chunk of Readable.fromWeb(body)) {
    size += chunk.length;
    if (size > 4 * 1024 * 1024) fail(413, 'market_size', '技能目录响应过大。');
    data.push(Buffer.from(chunk));
  }
  return JSON.parse(Buffer.concat(data).toString('utf8')) as unknown;
}

export async function repositoryHead(net: PublicFetch, repo: string, signal: AbortSignal) {
  const body = await request(net, 'https://github.com/' + repo + '.git/info/refs?service=git-upload-pack', signal);
  let header = '';
  const reader = body.getReader();
  try {
    while (header.length < 65536) {
      const item = await reader.read();
      if (item.done) break;
      header += Buffer.from(item.value).toString('latin1');
      const head = /[0-9a-f]{4}([0-9a-f]{40}) HEAD[\x00\n]/.exec(header);
      if (head) return head[1]!;
    }
  } finally { await reader.cancel(); }
  return fail(502, 'github_revision', 'GitHub 没有返回该仓库的 HEAD 提交。');
}

function limitBytes(limit: number) {
  let consumed = 0;
  return new Transform({ transform(chunk, _encoding, done) {
    consumed += chunk.length;
    if (consumed > limit) done(new Error('技能来源超过下载大小限制。'));
    else done(null, chunk);
  } });
}

export async function unpackRepository(net: PublicFetch, repo: string, revision: string, dir: string, signal: AbortSignal) {
  const body = await request(net, 'https://codeload.github.com/' + repo + '/tar.gz/' + revision, signal);
  let entries = 0;
  const unpack = extract({
    cwd: dir, strip: 1, strict: true, preservePaths: false, noChmod: true, noMtime: true,
    filter(name, entry) {
      if (!('type' in entry) || !['File', 'Directory', 'OldFile'].includes(entry.type)) return false;
      const parts = name.replace(/\/$/, '').split('/');
      if (parts.some(part => !part || part === '.' || part === '..' || part.toLowerCase() === '.git' ||
        /[\\:\x00-\x1f<>|"*?]|[ .]$/.test(part) || /^(con|nul|aux|prn|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) return false;
      entries++;
      return true;
    },
  });
  await pipeline(Readable.fromWeb(body), limitBytes(64 * 1024 * 1024), createGunzip(), limitBytes(256 * 1024 * 1024), unpack, { signal });
  if (!entries) fail(422, 'market_archive', '该提交的压缩包没有可读取的目录或文件。');
}
