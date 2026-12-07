import type { Track } from '@/core/types';
import { TtlCache } from '@/lib/cache';
import { similarity } from '@/lib/utils';
import { isTauri } from '@/lib/platform';
import { readLocalLrc } from '@/services/localFiles';
import { parseLrc, type LyricLine } from './lrc';

/**
 * LRCLIB (https://lrclib.net) — free, open, community-maintained synced lyrics.
 * No API key; anonymous GETs. Results are line-synced; word-level timing is
 * shown only when the stored LRC uses the enhanced `<mm:ss.xx>` word tags.
 */
export interface LyricsResult {
  synced: LyricLine[] | null;
  plain: string | null;
  wordSynced: boolean;
  instrumental: boolean;
  source: string;
}

interface LrcLibRecord {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string;
  duration?: number;
  instrumental: boolean;
  plainLyrics: string | null;
  syncedLyrics: string | null;
}

const BASE = 'https://lrclib.net/api';
const cache = new TtlCache<LyricsResult | null>(30 * 60 * 1000, 80);

export function cleanTitle(title: string): string {
  return title
    .replace(/\s*[([](feat|ft|with)\.?[^)\]]*[)\]]/gi, '')
    .replace(/\s*[([](official|lyrics?|audio|video|visualizer|remaster(ed)?|\d{4} remaster)[^)\]]*[)\]]/gi, '')
    .replace(/\s+-\s+(remaster(ed)?|\d{4} remaster).*$/i, '')
    .trim();
}

export function scoreRecord(r: LrcLibRecord, track: Track): number {
  const artist = track.artists[0]?.name ?? '';
  let score = similarity(r.trackName, cleanTitle(track.title)) * 2 + similarity(r.artistName, artist);
  if (track.durationSec && r.duration) {
    const diff = Math.abs(r.duration - track.durationSec);
    score += diff <= 2 ? 1 : diff <= 5 ? 0.5 : diff > 15 ? -1.5 : 0;
  }
  if (r.syncedLyrics) score += 0.4;
  return score;
}

function toResult(r: LrcLibRecord): LyricsResult {
  const synced = r.syncedLyrics ? parseLrc(r.syncedLyrics) : null;
  return {
    synced: synced?.length ? synced : null,
    plain: r.plainLyrics,
    wordSynced: !!synced?.some((l) => l.words?.length),
    instrumental: r.instrumental,
    source: 'LRCLIB',
  };
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T | null> {
  const res = await fetch(url, { signal });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`LRCLIB HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

export async function fetchLyrics(track: Track, signal?: AbortSignal): Promise<LyricsResult | null> {
  return cache.wrap(track.id, async () => {
    // 0) Local sidecar .lrc next to local audio files (instant & works 100% offline).
    if (track.source.kind === 'local' && isTauri() && !track.source.path.startsWith('webfile://')) {
      const localLrc = await readLocalLrc(track.source.path);
      if (localLrc) {
        const synced = parseLrc(localLrc);
        return {
          synced: synced.length ? synced : null,
          plain: synced.length ? null : localLrc,
          wordSynced: synced.some((l) => !!l.words?.length),
          instrumental: false,
          source: 'Local .lrc',
        };
      }
    }

    const artist = track.artists[0]?.name ?? '';
    const title = cleanTitle(track.title);
    // 1) exact signature lookup (fast path, uses LRCLIB's duration matching)
    if (track.durationSec && artist) {
      const p = new URLSearchParams({ track_name: title, artist_name: artist, duration: String(Math.round(track.durationSec)) });
      if (track.album?.name) p.set('album_name', track.album.name);
      const exact = await getJson<LrcLibRecord>(`${BASE}/get?${p}`, signal).catch(() => null);
      if (exact && (exact.syncedLyrics || exact.plainLyrics || exact.instrumental)) return toResult(exact);
    }
    // 2) fuzzy search, pick the best scoring candidate
    const p = new URLSearchParams({ track_name: title });
    if (artist) p.set('artist_name', artist);
    let list = (await getJson<LrcLibRecord[]>(`${BASE}/search?${p}`, signal)) ?? [];
    if (!list.length) list = (await getJson<LrcLibRecord[]>(`${BASE}/search?${new URLSearchParams({ q: `${artist} ${title}` })}`, signal)) ?? [];
    const best = list
      .map((r) => ({ r, s: scoreRecord(r, track) }))
      .filter((x) => x.s >= 2)
      .sort((a, b) => b.s - a.s)[0];
    return best ? toResult(best.r) : null;
  });
}
