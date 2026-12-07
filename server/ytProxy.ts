/**
 * Larpify metadata proxy.
 *
 * Browsers cannot call YouTube's InnerTube endpoints directly (CORS), so the
 * web build routes *metadata* requests (search, browse, next) through this
 * tiny proxy. It is NOT used for audio/video streams — playback always goes
 * through the official YouTube IFrame Player.
 *
 * Shared by the Vite dev/preview middleware. The same logic is mirrored in
 * `supabase/functions/yt-proxy` for production web deployments.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';

export const ALLOWED_HOSTS = new Set([
  'www.youtube.com',
  'music.youtube.com',
  'youtubei.googleapis.com',
]);

/** Headers from the client that are safe to forward upstream. */
const FORWARD_HEADERS = ['content-type', 'accept', 'accept-language'];
const FORWARD_PREFIXES = ['x-goog-', 'x-youtube-', 'x-origin'];

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const MAX_BODY = 512 * 1024;

export function validateTarget(raw: string | null): URL | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return null;
    if (!ALLOWED_HOSTS.has(url.hostname)) return null;
    return url;
  } catch {
    return null;
  }
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export async function handleYtProxy(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const reqUrl = new URL(req.url ?? '/', 'http://localhost');
  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders());
    res.end();
    return;
  }
  const target = validateTarget(reqUrl.searchParams.get('url'));
  if (!target) {
    res.writeHead(400, { 'content-type': 'application/json', ...corsHeaders() });
    res.end(JSON.stringify({ error: 'Target host not allowed' }));
    return;
  }
  const headers: Record<string, string> = {
    'user-agent': UA,
    origin: `https://${target.hostname === 'music.youtube.com' ? 'music.youtube.com' : 'www.youtube.com'}`,
    referer: `https://${target.hostname}/`,
  };
  for (const [k, v] of Object.entries(req.headers)) {
    if (typeof v !== 'string') continue;
    const key = k.toLowerCase();
    if (FORWARD_HEADERS.includes(key) || FORWARD_PREFIXES.some((p) => key.startsWith(p))) headers[key] = v;
  }
  try {
    const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readBody(req);
    const upstream = await fetch(target, { method: req.method, headers, body: body ? new Uint8Array(body) : undefined, redirect: "follow" });
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.writeHead(upstream.status, {
      'content-type': upstream.headers.get('content-type') ?? 'application/octet-stream',
      'cache-control': 'no-store',
      ...corsHeaders(),
    });
    res.end(buf);
  } catch (err) {
    res.writeHead(502, { 'content-type': 'application/json', ...corsHeaders() });
    res.end(JSON.stringify({ error: 'Upstream request failed', detail: String(err) }));
  }
}

function corsHeaders(): Record<string, string> {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': '*',
  };
}
