import { env, isTauri } from '@/lib/platform';

/**
 * Returns a fetch implementation able to reach YouTube's metadata endpoints:
 *  - Desktop (Tauri): the `yt_fetch` Rust command (native HTTP, no CORS,
 *    hard-coded whitelist of YouTube metadata hosts — see src-tauri/src/lib.rs).
 *  - Web: same-origin metadata proxy (`/api/yt` in dev/preview, or
 *    VITE_YT_PROXY_URL in production).
 */
let cached: typeof fetch | null = null;

export async function getMetadataFetch(): Promise<typeof fetch> {
  if (!cached) cached = (isTauri() ? tauriFetch : proxiedFetch) as typeof fetch;
  return cached;
}

interface Normalized { url: string; method: string; headers: Headers; body?: string }

async function normalize(input: RequestInfo | URL, init?: RequestInit): Promise<Normalized> {
  const request = input instanceof Request ? input : null;
  const url = request ? request.url : input.toString();
  const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
  const headers = new Headers(init?.headers ?? request?.headers);
  let body: string | undefined;
  if (method !== 'GET' && method !== 'HEAD') {
    const b = init?.body;
    if (typeof b === 'string') body = b;
    else if (b instanceof URLSearchParams) body = b.toString();
    else if (b != null) body = await new Response(b as BodyInit).text();
    else if (request) body = await request.clone().text();
  }
  return { url, method, headers, body };
}

async function tauriFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const { invoke } = await import('@tauri-apps/api/core');
  const req = await normalize(input, init);
  const res = await invoke<{ status: number; headers: [string, string][]; body: string }>('yt_fetch', {
    req: { url: req.url, method: req.method, headers: [...req.headers.entries()], body: req.body ?? null },
  }).catch((err) => {
    throw new TypeError(`yt_fetch: ${String(err)}`);
  });
  const nullBody = [101, 204, 205, 304].includes(res.status);
  const response = new Response(nullBody ? null : res.body, { status: res.status, headers: res.headers });
  Object.defineProperty(response, 'url', { value: req.url });
  return response;
}

async function proxiedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const req = await normalize(input, init);
  // Browsers manage these themselves; the proxy sets proper values upstream.
  for (const h of ['user-agent', 'cookie', 'origin', 'referer']) req.headers.delete(h);
  const proxy = new URL(env.ytProxyUrl, window.location.origin);
  proxy.searchParams.set('url', req.url);
  return fetch(proxy, { method: req.method, headers: req.headers, body: req.body, credentials: 'omit' });
}
