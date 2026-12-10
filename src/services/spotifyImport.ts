import type { Track } from '@/core/types';
import { translate } from '@/i18n';
import { useSettings } from '@/stores/settings';
import type { MusicProvider } from '@/providers/types';
import { normalizeText, similarity } from '@/lib/utils';
import {
  completeSpotifyPlaybackWebLogin,
  getSpotifyAccessToken,
  getSpotifyClientId,
  isSpotifySignedIn,
  loginSpotifyPlayback,
  signOutSpotifyPlayback,
} from './spotifyAuth';

/** A song as described by an external service, before catalog matching. */
export interface ExternalTrack {
  title: string;
  artists: string[];
  album?: string;
  durationMs?: number;
  /** When imported directly from Spotify Web API, preserves the exact Spotify track for instant matching. */
  spotifyTrack?: Track;
}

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
  if (provider.id === 'spotify' && src.spotifyTrack) {
    return src.spotifyTrack;
  }
  const q = `${src.artists[0] ?? ''} ${src.title}`.trim();
  const candidates = await provider.searchTracks(q, 8);
  const best = candidates.map((c) => ({ c, s: scoreCandidate(src, c) })).sort((x, y) => y.s - x.s)[0];
  return best && best.s >= 0.55 ? best.c : null;
}

function matchCacheKey(src: ExternalTrack): string {
  if (src.spotifyTrack?.externalId) return `sp:${src.spotifyTrack.externalId}`;
  return `${normalizeText(src.artists[0] ?? '')}::${normalizeText(src.title)}`;
}

export async function matchAll(
  provider: MusicProvider,
  tracks: ExternalTrack[],
  onProgress: (done: number, total: number) => void,
  signal?: AbortSignal,
  concurrency = 3,
  cache?: Map<string, Track | null>,
): Promise<{ matched: Track[]; unmatched: ExternalTrack[] }> {
  const results: Array<Track | null> = new Array(tracks.length).fill(null);

  // Instant path when the active provider is Spotify and all tracks already carry Spotify metadata.
  if (provider.id === 'spotify' && tracks.every((t) => !!t.spotifyTrack)) {
    const matched: Track[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < tracks.length; i++) {
      if (signal?.aborted) break;
      const tr = tracks[i].spotifyTrack!;
      if (!seen.has(tr.id)) {
        seen.add(tr.id);
        matched.push(tr);
      }
    }
    onProgress(tracks.length, tracks.length);
    return { matched, unmatched: [] };
  }

  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < tracks.length && !signal?.aborted) {
      const i = next++;
      const src = tracks[i];
      const key = cache ? matchCacheKey(src) : '';
      if (cache && cache.has(key)) {
        results[i] = cache.get(key) ?? null;
      } else {
        try {
          const hit = await matchTrack(provider, src);
          results[i] = hit;
          if (cache) cache.set(key, hit);
        } catch {
          results[i] = null;
        }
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

// ── Spotify Web API (unified desktop + web PKCE via spotifyAuth.ts) ───────
const LEGACY_TOKEN_KEY = 'larpify.spotify.token';

export const spotifyConfigured = () => Boolean(getSpotifyClientId());

export function spotifyToken(): string | null {
  if (isSpotifySignedIn()) return 'connected';
  try {
    const v = JSON.parse(sessionStorage.getItem(LEGACY_TOKEN_KEY) ?? 'null');
    return v && v.exp > Date.now() + 30_000 ? v.token : null;
  } catch {
    return null;
  }
}

export async function startSpotifyLogin(): Promise<boolean> {
  return loginSpotifyPlayback('/import');
}

export async function completeSpotifyLogin(code: string): Promise<void> {
  await completeSpotifyPlaybackWebLogin(code, '/import');
}

export function spotifySignOut(): void {
  signOutSpotifyPlayback();
  try {
    // Another account must not see the previous one's cached list.
    localStorage.removeItem('larpify.spotify.playlists');
    sessionStorage.removeItem(LEGACY_TOKEN_KEY);
  } catch { /* ignore */ }
}

async function resolveAccessToken(): Promise<string | null> {
  const tok = await getSpotifyAccessToken();
  if (tok) return tok;
  try {
    const v = JSON.parse(sessionStorage.getItem(LEGACY_TOKEN_KEY) ?? 'null');
    return v && v.exp > Date.now() + 30_000 ? v.token : null;
  } catch {
    return null;
  }
}

class SpotifyHttpError extends Error {
  status: number;
  constructor(status: number, detail = '') {
    super(`Spotify API ${status}${detail ? `: ${detail}` : ''}`);
    this.status = status;
  }
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/* Spotify answers 429 when an app asks too often, and asking again during the
 * penalty only extends it, so remember until when to stay quiet. */
const COOLDOWN_KEY = 'larpify.spotify.cooldownUntil';
const LIST_CACHE_KEY = 'larpify.spotify.playlists';

export class SpotifyRateLimitError extends Error {
  constructor(public until: number) {
    const lang = useSettings.getState().language;
    super(translate(lang, 'import.spotifyRateLimit', { time: new Date(until).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' }) }));
  }
}

export function spotifyCooldownUntil(): number {
  const until = Number(localStorage.getItem(COOLDOWN_KEY)) || 0;
  return until > Date.now() ? until : 0;
}

async function sp<T>(url: string, signal?: AbortSignal): Promise<T> {
  const token = await resolveAccessToken();
  if (!token) throw new Error('Spotify session expired');
  for (let attempt = 0; attempt < 4; attempt++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const blockedUntil = spotifyCooldownUntil();
    if (blockedUntil) throw new SpotifyRateLimitError(blockedUntil);
    const res = await fetch(url.startsWith('http') ? url : `https://api.spotify.com/v1${url}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal,
    });
    if (res.status === 429) {
      // The header is not always readable from a web page; back off a minute then.
      const header = Number(res.headers.get('retry-after')) || 0;
      if (header && header <= 15 && attempt < 3) {
        await abortableSleep(header * 1000, signal);
        continue;
      }
      const until = Date.now() + Math.max(60, header) * 1000;
      localStorage.setItem(COOLDOWN_KEY, String(until));
      throw new SpotifyRateLimitError(until);
    }
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new SpotifyHttpError(res.status, body?.error?.message ?? '');
    }
    return res.json();
  }
  throw new Error('Spotify request failed');
}

export interface SpotifyPlaylistSummary {
  id: string;
  name: string;
  image?: string;
  description?: string;
  total: number;
  isLiked?: boolean;
  /** Changes whenever the playlist's contents do. */
  snapshotId?: string;
}

/** While rate limited, shows the last list that loaded instead of failing. */
export async function listSpotifyPlaylists(signal?: AbortSignal): Promise<SpotifyPlaylistSummary[]> {
  try {
    const list = await fetchPlaylistList(signal);
    localStorage.setItem(LIST_CACHE_KEY, JSON.stringify(list));
    return list;
  } catch (err) {
    const cached = localStorage.getItem(LIST_CACHE_KEY);
    if (err instanceof SpotifyRateLimitError && cached) return JSON.parse(cached) as SpotifyPlaylistSummary[];
    throw err;
  }
}

async function fetchPlaylistList(signal?: AbortSignal): Promise<SpotifyPlaylistSummary[]> {
  const likedMeta = await sp<{ total?: number }>('/me/tracks?limit=1', signal).catch(() => null);
  const out: SpotifyPlaylistSummary[] = [
    {
      id: 'liked',
      name: 'Liked Songs',
      total: typeof likedMeta?.total === 'number' ? likedMeta.total : -1,
      isLiked: true,
    },
  ];
  let url: string | null = '/me/playlists?limit=50';
  while (url) {
    const page: {
      items: Array<{
        id: string;
        name: string;
        description?: string;
        images?: { url: string }[];
        tracks?: { total: number };
        items?: { total: number };
        snapshot_id?: string;
      } | null>;
      next: string | null;
    } = await sp(url, signal);
    for (const p of page.items) {
      if (!p) continue;
      out.push({
        id: p.id,
        name: p.name,
        image: p.images?.[0]?.url,
        description: p.description?.trim() || undefined,
        total: p.tracks?.total ?? p.items?.total ?? 0,
        snapshotId: p.snapshot_id,
      });
    }
    url = page.next;
  }
  return out;
}

interface SpTrack {
  id?: string;
  uri?: string;
  name: string;
  artists: Array<{ id?: string; name: string }>;
  album?: { id?: string; name: string; images?: Array<{ url: string }> };
  duration_ms?: number;
  explicit?: boolean;
  type?: string;
  is_local?: boolean;
}

function toExternalTrack(t: SpTrack): ExternalTrack {
  const spotifyTrack: Track | undefined =
    t.id && !t.is_local
      ? {
          id: `spotify:${t.id}`,
          provider: 'spotify',
          externalId: t.id,
          title: t.name,
          artists: (t.artists ?? []).map((a) => ({ id: a.id, name: a.name })),
          album: t.album?.name ? { id: t.album.id, name: t.album.name } : undefined,
          durationSec: t.duration_ms ? Math.round(t.duration_ms / 1000) : undefined,
          artwork: t.album?.images?.[0]?.url,
          explicit: !!t.explicit,
          source: { kind: 'spotify', uri: t.uri ?? `spotify:track:${t.id}` },
        }
      : undefined;

  return {
    title: t.name,
    artists: (t.artists ?? []).map((a) => a.name),
    album: t.album?.name,
    durationMs: t.duration_ms,
    spotifyTrack,
  };
}

export async function fetchSpotifyTracks(
  playlistId: string,
  signal?: AbortSignal,
  onFetchProgress?: (fetched: number, total: number) => void,
): Promise<ExternalTrack[]> {
  const out: ExternalTrack[] = [];
  let url: string | null =
    playlistId === 'liked' ? '/me/tracks?limit=50' : `/playlists/${encodeURIComponent(playlistId)}/tracks?limit=100`;
  let triedItemsFallback = false;

  while (url) {
    let page: { items: Array<{ track?: SpTrack | null; item?: SpTrack | null }>; next: string | null; total?: number };
    try {
      page = await sp(url, signal);
    } catch (err) {
      // Spotify Dev Mode (Feb 2026+) renamed /playlists/{id}/tracks to /playlists/{id}/items on some apps.
      if (
        !triedItemsFallback &&
        playlistId !== 'liked' &&
        err instanceof SpotifyHttpError &&
        (err.status === 403 || err.status === 404)
      ) {
        triedItemsFallback = true;
        url = `/playlists/${encodeURIComponent(playlistId)}/items?limit=50`;
        continue;
      }
      throw err;
    }

    for (const it of page.items ?? []) {
      const t = it?.track ?? it?.item;
      if (t && t.name && t.type !== 'episode') {
        out.push(toExternalTrack(t));
      }
    }
    if (onFetchProgress) {
      onFetchProgress(out.length, page.total ?? out.length);
    }
    url = page.next;
  }
  return out;
}
