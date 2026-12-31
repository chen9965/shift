import { isIP } from 'node:net';
import { fail, type Kind } from './protocol.js';

// These entries document supported transports. A connection exists only after the user adds one.
export const providerGuides = [
  { id: 'codex', label: 'Codex', kind: 'codex', docs: 'https://developers.openai.com/codex/auth/' },
  {
    id: 'claude',
    label: 'Claude Code',
    kind: 'claude',
    docs: 'https://code.claude.com/docs/en/authentication',
  },
  {
    id: 'antigravity',
    label: 'Google Antigravity',
    kind: 'antigravity',
    docs: 'https://antigravity.google/docs/cli/headless/',
  },
  { id: 'magpie', label: 'Magpie', kind: 'openai-compatible', docs: 'https://usemagpie.ai/docs/integrate' },
  { id: 'opencode', label: 'OpenCode', kind: 'opencode', docs: 'https://opencode.ai/docs/cli/acp/' },
  {
    id: 'copilot',
    label: 'GitHub Copilot · OpenCode',
    kind: 'opencode',
    docs: 'https://opencode.ai/docs/providers/#copilot',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek API',
    kind: 'openai-compatible',
    docs: 'https://api-docs.deepseek.com/',
  },
  {
    id: 'kimi',
    label: 'Kimi Code · Claude Code',
    kind: 'claude',
    docs: 'https://www.kimi.com/code/docs/en/third-party-tools/claude-code.html',
  },
  {
    id: 'zai',
    label: 'Z.AI Coding Plan · OpenCode',
    kind: 'opencode',
    docs: 'https://docs.z.ai/devpack/tool/others',
  },
  {
    id: 'minimax',
    label: 'MiniMax',
    kind: 'anthropic-messages',
    docs: 'https://platform.minimax.io/docs/api-reference/text-anthropic-api',
  },
  {
    id: 'gemini',
    label: 'Gemini API',
    kind: 'google-generative',
    docs: 'https://ai.google.dev/gemini-api/docs',
  },
  {
    id: 'anthropic',
    label: 'Claude API',
    kind: 'anthropic-messages',
    docs: 'https://platform.claude.com/docs/en/api/overview',
  },
  {
    id: 'openai',
    label: 'OpenAI API',
    kind: 'openai-responses',
    docs: 'https://platform.openai.com/docs/api-reference/responses',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    kind: 'openai-compatible',
    docs: 'https://openrouter.ai/docs/quickstart',
  },
  {
    id: 'ollama',
    label: 'Ollama',
    kind: 'openai-compatible',
    docs: 'https://docs.ollama.com/api/openai-compatibility',
  },
  {
    id: 'lmstudio',
    label: 'LM Studio',
    kind: 'openai-compatible',
    docs: 'https://lmstudio.ai/docs/developer/openai-compat',
  },
];
function privateIpv4(a: number, b: number) {
  return (
    a === 127 ||
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254)
  );
}
function privateHost(host: string) {
  const name = host.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
  if (name === 'localhost' || name.endsWith('.localhost') || name === '::1' || name.endsWith('.local'))
    return true;
  if (isIP(name) === 6) {
    // Unique-local fc00::/7 and link-local fe80::/10.
    if (/^f[cd][0-9a-f]{2}:/.test(name) || /^fe[89ab][0-9a-f]:/.test(name)) return true;
    // An IPv4-mapped address carries its IPv4 address in the last 32 bits. The
    // URL parser writes it in hex, as in ::ffff:7f00:1 for 127.0.0.1, so decode
    // that form (and the dotted form) and judge the address inside it. A mapped
    // public address stays public.
    const mapped = /^::ffff:([0-9a-f]{1,4}):[0-9a-f]{1,4}$/.exec(name);
    if (mapped) {
      const high = Number.parseInt(mapped[1]!, 16);
      return privateIpv4(high >> 8, high & 0xff);
    }
    const dotted = /^::ffff:(\d+)\.(\d+)\.\d+\.\d+$/.exec(name);
    return dotted ? privateIpv4(Number(dotted[1]), Number(dotted[2])) : false;
  }
  if (isIP(name) !== 4) return false;
  const [a, b] = name.split('.').map(Number);
  return privateIpv4(a!, b!);
}
export function apiRoot(raw: string, kind: Kind) {
  const url = new URL(raw);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !(url.protocol === 'https:' || (url.protocol === 'http:' && privateHost(url.hostname)))
  )
    fail(
      400,
      'invalid_endpoint',
      '请填写 HTTPS API 地址，或使用本机、私有局域网 IP 的 HTTP 地址。凭据请单独填写。',
    );
  let pathname = url.pathname.replace(/\/+$/, '');
  const fullEndpoint = /\/(?:models|messages)$/.test(pathname);
  if (kind === 'openai-compatible') pathname = pathname.replace(/\/chat\/completions$/, '');
  if (kind === 'openai-responses') pathname = pathname.replace(/\/responses$/, '');
  if (kind === 'anthropic-messages') pathname = pathname.replace(/\/messages$/, '');
  if (kind === 'google-generative') {
    pathname = pathname.replace(/\/models\/[^/]+:(?:streamGenerateContent|generateContent)$/i, '');
  }
  pathname = pathname.replace(/\/models$/, '');
  if (kind === 'openai-compatible' && pathname === '/api') pathname = '/api/v1';
  if (kind === 'anthropic-messages' && pathname && !fullEndpoint && !/\/v\d+(?:[a-z]+\d*)?$/.test(pathname))
    pathname += '/v1';
  return url.origin + (pathname || (kind === 'google-generative' ? '/v1beta' : '/v1'));
}
export async function sameOriginFetch(input: string | URL, init: RequestInit = {}, maxRedirects = 3): Promise<Response> {
  let currentUrl = typeof input === 'string' ? input : input.toString();
  const origin = new URL(currentUrl).origin;
  for (let hops = 0; hops <= maxRedirects; hops++) {
    const res = await fetch(currentUrl, { ...init, redirect: 'manual' });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc || hops === maxRedirects) return res;
      const next = new URL(loc, currentUrl);
      if (next.origin !== origin) {
        void res.body?.cancel().catch(() => {});
        throw new Error('模型端点尝试跨源重定向，出于凭据安全已中止。');
      }
      void res.body?.cancel().catch(() => {});
      currentUrl = next.toString();
      continue;
    }
    return res;
  }
  throw new Error('模型端点重定向次数过多。');
}
export function endpointHeaders(kind: Kind, key?: string): Record<string, string> {
  const client = { 'User-Agent': 'Shift' };
  if (kind === 'anthropic-messages')
    return { ...client, 'anthropic-version': '2023-06-01', ...(key ? { 'x-api-key': key } : {}) };
  if (kind === 'google-generative') return { ...client, ...(key ? { 'x-goog-api-key': key } : {}) };
  return { ...client, ...(key ? { Authorization: 'Bearer ' + key } : {}) };
}
export class EndpointFailure extends Error {
  constructor(
    readonly status: number,
    providerMessage?: string,
    key?: string,
  ) {
    const detail =
      status === 401 || status === 403
        ? '请检查此连接的凭据和访问权限。'
        : status === 429
          ? '已触及此账户的限流或额度。'
          : status === 404
            ? '请检查 API 根地址、协议和模型 ID。'
            : '请检查端点状态。';
    const message = (
      key && providerMessage ? providerMessage.split(key).join('[redacted]') : providerMessage || ''
    )
      .replace(/[\x00-\x1f\x7f]/g, ' ')
      .trim()
      .slice(0, 420);
    super('模型端点返回 HTTP ' + status + '。' + detail + (message ? ' ' + message : ''));
  }
}
export async function httpFailure(response: Response, key?: string) {
  const status = response.status,
    reader = response.body?.getReader();
  if (!reader) return new EndpointFailure(status);
  const timer = setTimeout(() => {
    void reader.cancel().catch(() => {});
  }, 2000);
  let detail: string | undefined;
  try {
    const chunks: Buffer[] = [];
    let bytes = 0;
    while (bytes < 8192) {
      const { done, value } = await reader.read();
      if (done) break;
      const take = Math.min(value.byteLength, 8192 - bytes);
      if (take > 0) {
        chunks.push(Buffer.from(value.subarray(0, take)));
        bytes += take;
      }
    }
    const raw = Buffer.concat(chunks).toString('utf8').trim();
    if (raw) {
      try {
        const data = JSON.parse(raw);
        const msg =
          data?.error?.message ??
          (typeof data?.error === 'string' ? data.error : undefined) ??
          data?.message ??
          data?.detail;
        if (typeof msg === 'string' && msg.trim()) detail = msg;
      } catch {
        if (!/^<(!doctype|html)\b/i.test(raw)) detail = raw.slice(0, 300);
      }
    }
  } catch {
    /* Some gateways return an empty body or close early. */
  } finally {
    clearTimeout(timer);
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return new EndpointFailure(status, detail, key);
}
