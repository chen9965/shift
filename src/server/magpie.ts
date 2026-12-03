import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { fail } from './protocol.js';

// Invoked by the user from connection settings. Magpie documents the settings path,
// default port and identity probe at https://usemagpie.ai/docs/integrate.
export async function discoverMagpie() {
  const config = path.join(
    process.env.XDG_CONFIG_HOME || path.join(homedir(), '.config'),
    'magpie',
    'settings.json',
  );
  let port = 3425;
  try {
    const data = JSON.parse(await readFile(config, 'utf8'));
    if (data.port !== undefined) {
      if (!Number.isInteger(data.port) || data.port < 1 || data.port > 65535) throw new Error('port');
      port = data.port;
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
      fail(409, 'magpie_settings', '无法从 Magpie 的设置读取网关端口。');
  }
  const root = 'http://127.0.0.1:' + port;
  try {
    const response = await fetch(root + '/api/hello', {
      redirect: 'error',
      signal: AbortSignal.timeout(3000),
    });
    if (response.ok) {
      const info = (await response.json()) as { name?: unknown; version?: unknown };
      if (info.name === 'magpie')
        return { baseUrl: root + '/v1', version: typeof info.version === 'string' ? info.version : null };
    } else await response.body?.cancel();
  } catch {
    /* Report one explicit discovery error without exposing local settings. */
  }
  fail(
    409,
    'magpie_missing',
    '在 Magpie 配置的端口未找到运行中的网关。可启动 Magpie 后重试，或自行填写地址。',
  );
}
