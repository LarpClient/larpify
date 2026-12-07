// Larpify metadata proxy for production web builds (Supabase Edge Function, Deno).
// Deploy:  supabase functions deploy yt-proxy --no-verify-jwt
// Then set VITE_YT_PROXY_URL=https://<project>.supabase.co/functions/v1/yt-proxy
//
// Only whitelisted YouTube metadata hosts are reachable. Media streams are
// never proxied — playback uses the official YouTube IFrame Player.

const ALLOWED_HOSTS = new Set(['www.youtube.com', 'music.youtube.com', 'youtubei.googleapis.com']);
const ALLOWED_ORIGINS = (Deno.env.get('LARPIFY_ALLOWED_ORIGINS') ?? '*').split(',').map((s) => s.trim());
const FORWARD = ['content-type', 'accept', 'accept-language'];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function cors(origin: string | null): HeadersInit {
  const allow = ALLOWED_ORIGINS.includes('*') ? '*' : origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return { 'access-control-allow-origin': allow, 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': '*', vary: 'origin' };
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
  const raw = new URL(req.url).searchParams.get('url');
  let target: URL;
  try {
    target = new URL(raw ?? '');
    if (target.protocol !== 'https:' || !ALLOWED_HOSTS.has(target.hostname)) throw new Error();
  } catch {
    return Response.json({ error: 'Target host not allowed' }, { status: 400, headers: cors(origin) });
  }
  const headers = new Headers({ 'user-agent': UA, origin: `https://${target.hostname}`, referer: `https://${target.hostname}/` });
  req.headers.forEach((v, k) => {
    const key = k.toLowerCase();
    if (FORWARD.includes(key) || key.startsWith('x-goog-') || key.startsWith('x-youtube-')) headers.set(key, v);
  });
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.arrayBuffer();
  if (body && body.byteLength > 512 * 1024) return Response.json({ error: 'Body too large' }, { status: 413, headers: cors(origin) });
  const upstream = await fetch(target, { method: req.method, headers, body });
  return new Response(upstream.body, {
    status: upstream.status,
    headers: { ...cors(origin), 'content-type': upstream.headers.get('content-type') ?? 'application/octet-stream', 'cache-control': 'no-store' },
  });
});
