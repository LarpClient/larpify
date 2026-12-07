import type { Track } from '@/core/types';
import type { MusicProvider } from '@/providers/types';
import { normalizeText, similarity } from '@/lib/utils';
import { env } from '@/lib/platform';

/** A song as described by an external service, before catalog matching. */
export interface ExternalTrack { title: string; artists: string[]; album?: string; durationMs?: number }

// ── Matching ───────────────────────────────────────────────────────────────
export function scoreCandidate(src: ExternalTrack, c: Track): number {
  const t = similarity(src.title, c.title);
  const a = Math.max(0, ...src.artists.map((sa) => Math.max(0, ...c.artists.map((ca) => similarity(sa, ca.name)))));
  let score = t * 0.6 + a * 0.4;
  if (src.durationMs && c.durationSec) {
    const diff = Math.abs(src.durationMs / 1000 - c.durationSec);
    score += diff <= 3 ? 0.15 : diff <= 10 ? 0.05 : diff > 30 ? -0.25 : 0;
  }
  if (/\b(live|karaoke|cover|instrumental|remix)\b/i.test(c.title) && !/\b(live|karaoke|cover|instrumental|remix)\b/i.test(src.title)) score -= 0.2;
  return score;
}

export async function matchTrack(provider: MusicProvider, src: ExternalTrack): Promise<Track | null> {
  const q = `${src.artists[0] ?? ''} ${src.title}`.trim();
  const candidates = await provider.searchTracks(q, 8);
  const best = candidates.map((c) => ({ c, s: scoreCandidate(src, c) })).sort((x, y) => y.s - x.s)[0];
  return best && best.s >= 0.55 ? best.c : null;
}

export async function matchAll(
  provider: MusicProvider,
  tracks: ExternalTrack[],
  onProgress: (done: number, total: number) => void,
  signal?: AbortSignal,
  concurrency = 3,
): Promise<{ matched: Track[]; unmatched: ExternalTrack[] }> {
  const results: Array<Track | null> = new Array(tracks.length).fill(null);
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < tracks.length && !signal?.aborted) {
      const i = next++;
      try {
        results[i] = await matchTrack(provider, tracks[i]);
      } catch {
        results[i] = null;
      }
      onProgress(++done, tracks.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, tracks.length) }, worker));
  const matched: Track[] = [];
  const unmatched: ExternalTrack[] = [];
  const seen = new Set<string>();
  results.forEach((r, i) => {
    if (r && !seen.has(r.id)) {
      seen.add(r.id);
      matched.push(r);
    } else if (!r) unmatched.push(tracks[i]);
  });
  return { matched, unmatched };
}

// ── CSV (Exportify) & plain text ──────────────────────────────────────────
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f.length)) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f.length)) rows.push(row);
  return rows;
}

export function tracksFromCsv(text: string): ExternalTrack[] {
  const rows = parseCsv(text.replace(/^\uFEFF/, ''));
  if (rows.length < 2) return [];
  const header = rows[0].map((h) => normalizeText(h));
  const col = (...names: string[]) => header.findIndex((h) => names.includes(h));
  const iTitle = col('track name', 'name', 'title', 'song');
  const iArtist = col('artist name s', 'artist names', 'artist name', 'artist', 'artists');
  const iAlbum = col('album name', 'album');
  const iDur = col('duration ms', 'track duration ms', 'duration');
  if (iTitle < 0) return [];
  return rows.slice(1).map((r) => ({
    title: r[iTitle]?.trim() ?? '',
    artists: (iArtist >= 0 ? r[iArtist] ?? '' : '').split(/[,;]/).map((a) => a.trim()).filter(Boolean),
    album: iAlbum >= 0 ? r[iAlbum] : undefined,
    durationMs: iDur >= 0 ? Number(r[iDur]) || undefined : undefined,
  })).filter((t) => t.title);
}

export function tracksFromText(text: string): ExternalTrack[] {
  return text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((line) => {
    const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(line);
    return m ? { artists: [m[1].trim()], title: m[2].trim() } : { artists: [], title: line };
  });
}

// ── Spotify Web API (Authorization Code + PKCE, no client secret) ─────────
const SP_TOKEN_KEY = 'larpify.spotify.token';
const SP_VERIFIER_KEY = 'larpify.spotify.verifier';

export const spotifyConfigured = () => !!env.spotifyClientId;
const redirectUri = () => `${window.location.origin}/import`;

function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function startSpotifyLogin(): Promise<void> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  sessionStorage.setItem(SP_VERIFIER_KEY, verifier);
  const p = new URLSearchParams({
    client_id: env.spotifyClientId!, response_type: 'code', redirect_uri: redirectUri(),
    code_challenge_method: 'S256', code_challenge: challenge,
    scope: 'playlist-read-private playlist-read-collaborative user-library-read',
  });
  window.location.assign(`https://accounts.spotify.com/authorize?${p}`);
}

export async function completeSpotifyLogin(code: string): Promise<void> {
  const verifier = sessionStorage.getItem(SP_VERIFIER_KEY);
  if (!verifier) throw new Error('Missing PKCE verifier');
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.spotifyClientId!, grant_type: 'authorization_code', code, redirect_uri: redirectUri(), code_verifier: verifier }),
  });
  if (!res.ok) throw new Error(`Spotify token error ${res.status}`);
  const json = await res.json();
  sessionStorage.removeItem(SP_VERIFIER_KEY);
  sessionStorage.setItem(SP_TOKEN_KEY, JSON.stringify({ token: json.access_token, exp: Date.now() + json.expires_in * 1000 }));
}

export function spotifyToken(): string | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(SP_TOKEN_KEY) ?? 'null');
    return v && v.exp > Date.now() + 30_000 ? v.token : null;
  } catch {
    return null;
  }
}

export const spotifySignOut = () => sessionStorage.removeItem(SP_TOKEN_KEY);

async function sp<T>(url: string): Promise<T> {
  const token = spotifyToken();
  if (!token) throw new Error('Spotify session expired');
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url.startsWith('http') ? url : `https://api.spotify.com/v1${url}`, { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, (Number(res.headers.get('retry-after')) || 2) * 1000));
      continue;
    }
    if (!res.ok) throw new Error(`Spotify API ${res.status}`);
    return res.json();
  }
  throw new Error('Spotify rate limit');
}

export interface SpotifyPlaylistSummary { id: string; name: string; image?: string; total: number }

export async function listSpotifyPlaylists(): Promise<SpotifyPlaylistSummary[]> {
  const out: SpotifyPlaylistSummary[] = [{ id: 'liked', name: 'Liked Songs', total: -1 }];
  let url: string | null = '/me/playlists?limit=50';
  while (url) {
    const page: { items: Array<{ id: string; name: string; images?: { url: string }[]; tracks?: { total: number }; items?: { total: number } }>; next: string | null } = await sp(url);
    for (const p of page.items) if (p) out.push({ id: p.id, name: p.name, image: p.images?.[0]?.url, total: p.tracks?.total ?? p.items?.total ?? 0 });
    url = page.next;
  }
  return out;
}

interface SpTrack { name: string; artists: { name: string }[]; album?: { name: string }; duration_ms?: number; type?: string }

export async function fetchSpotifyTracks(playlistId: string): Promise<ExternalTrack[]> {
  const out: ExternalTrack[] = [];
  let url: string | null = playlistId === 'liked' ? '/me/tracks?limit=50' : `/playlists/${playlistId}/tracks?limit=100`;
  while (url) {
    const page: { items: Array<{ track?: SpTrack | null; item?: SpTrack | null }>; next: string | null } = await sp(url);
    for (const it of page.items) {
      const t = it.track ?? it.item;
      if (t && t.name && t.type !== 'episode') out.push({ title: t.name, artists: t.artists.map((a) => a.name), album: t.album?.name, durationMs: t.duration_ms });
    }
    url = page.next;
  }
  return out;
}
