/**
 * Play counts shown next to songs. Neither Spotify nor SoundCloud gives usable
 * numbers, so they come from YouTube Music's song search ("12M plays").
 */
import { create } from 'zustand';
import type { Track } from '@/core/types';
import { getProvider } from '@/providers/registry';
import type { YtMusicProvider } from '@/providers/ytmusic/YtMusicProvider';
import { normalizeText } from '@/lib/utils';

const STORAGE_KEY = 'larpify.plays';
const TTL = 7 * 24 * 60 * 60_000;
const MAX_ENTRIES = 600;

interface Entry { count: string | null; at: number }

function load(): Record<string, Entry> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, Entry>;
  } catch {
    return {};
  }
}

export const usePlayCounts = create<{ entries: Record<string, Entry> }>()(() => ({ entries: load() }));

/** "Song - 2005 Remaster (Live)" -> "song", so different releases still match. */
const plain = (title: string) =>
  normalizeText(title.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s-\s.*(remaster|version|edit|mono|stereo).*$/i, ''));

export interface SongHit { title: string; artists: string; plays: string | null }

/** The count of the hit that is this song by this artist, or null. */
export function pickPlays(track: Pick<Track, 'title' | 'artists'>, hits: SongHit[]): string | null {
  const title = plain(track.title);
  const artist = normalizeText(track.artists[0]?.name ?? '');
  if (!title || !artist) return null;
  const hit = hits.find((h) => h.plays && plain(h.title) === title && normalizeText(h.artists).includes(artist));
  return hit?.plays ?? null;
}

const queue: Track[] = [];
const pending = new Set<string>();
let running = 0;

async function lookUp(track: Track): Promise<void> {
  // English, so the column reads "plays" whatever the app's language is.
  const yt = getProvider({ id: 'ytmusic', region: 'US', lang: 'en' }) as YtMusicProvider;
  const hits = await yt.songHits(`${track.artists[0]?.name ?? ''} ${track.title}`);
  const entries = { ...usePlayCounts.getState().entries, [track.id]: { count: pickPlays(track, hits), at: Date.now() } };
  const kept = Object.fromEntries(Object.entries(entries).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_ENTRIES));
  usePlayCounts.setState({ entries: kept });
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(kept)); } catch { /* quota */ }
}

function pump(): void {
  while (running < 2 && queue.length) {
    const track = queue.shift()!;
    running++;
    void lookUp(track)
      .catch(() => { /* offline: try again when the row is shown next */ })
      .finally(() => {
        running--;
        pending.delete(track.id);
        pump();
      });
  }
}

export function requestPlayCount(track: Track): void {
  const known = usePlayCounts.getState().entries[track.id];
  if ((known && Date.now() - known.at < TTL) || pending.has(track.id)) return;
  pending.add(track.id);
  queue.push(track);
  pump();
}
