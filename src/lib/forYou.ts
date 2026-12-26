/** Choosing what to recommend from what was listened to. Pure functions, so they are easy to test. */
import type { HistoryEntry, Track } from '@/core/types';

const DAY = 86_400_000;

const clean = (text: string) =>
  text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s[-–—]\s.*\b(remaster(ed)?|radio edit|single version)\b.*$/, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export const artistName = (t: Track): string => t.artists[0]?.name.trim() ?? '';

/** The same song from two sources has two ids, so songs are told apart by name. */
export const songKey = (t: Track): string => `${clean(artistName(t))}|${clean(t.title)}`;

export interface Known {
  track: Track;
  key: string;
  plays: number;
  /** Plays in the last 30 days. */
  recent: number;
  last: number;
  liked: boolean;
}

/** Everything heard or liked, one entry per song. */
export function listening(history: HistoryEntry[], liked: Track[], now = Date.now()): Known[] {
  const known = new Map<string, Known>();
  const entry = (track: Track) => {
    const key = songKey(track);
    let k = known.get(key);
    if (!k) known.set(key, (k = { track, key, plays: 0, recent: 0, last: 0, liked: false }));
    return k;
  };
  for (const h of history) {
    const k = entry(h.track);
    const at = Date.parse(h.playedAt) || 0;
    k.plays++;
    if (now - at <= 30 * DAY) k.recent++;
    k.last = Math.max(k.last, at);
  }
  for (const track of liked) entry(track).liked = true;
  return [...known.values()];
}

export interface Favourite { name: string; songs: Known[]; score: number }

/** The artists listened to most, recent listening counting double; their songs, most played first. */
export function favourites(known: Known[]): Favourite[] {
  const by = new Map<string, Favourite>();
  for (const k of known) {
    const name = artistName(k.track);
    const id = clean(name);
    if (!id) continue;
    let artist = by.get(id);
    if (!artist) by.set(id, (artist = { name, songs: [], score: 0 }));
    artist.songs.push(k);
    artist.score += k.recent * 2 + k.plays + (k.liked ? 3 : 0);
  }
  for (const artist of by.values()) artist.songs.sort((a, b) => b.recent * 2 + b.plays - (a.recent * 2 + a.plays));
  return [...by.values()].sort((a, b) => b.score - a.score);
}

/** Liked or played before, but not for a month, or hardly ever: the ones most played first. */
export function forgotten(known: Known[], now = Date.now(), max = 30): Track[] {
  return known
    .filter((k) => (k.last && now - k.last > 30 * DAY) || (k.liked && k.plays <= 1 && now - k.last > 7 * DAY))
    .sort((a, b) => Number(b.liked) - Number(a.liked) || b.plays - a.plays || a.last - b.last)
    .slice(0, max)
    .map((k) => k.track);
}

/** Songs not heard yet, without repeats and without one artist taking over. */
export function unheard(candidates: Track[], heard: Set<string>, max: number, perArtist = 2, skip: (t: Track) => boolean = () => false): Track[] {
  const out: Track[] = [];
  const taken = new Set<string>();
  const count = new Map<string, number>();
  for (const track of candidates) {
    const key = songKey(track);
    const artist = clean(artistName(track));
    if (heard.has(key) || taken.has(key) || (count.get(artist) ?? 0) >= perArtist || skip(track)) continue;
    taken.add(key);
    count.set(artist, (count.get(artist) ?? 0) + 1);
    out.push(track);
    if (out.length >= max) break;
  }
  return out;
}

/** A random order that stays the same all day. */
export function seeded(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

export function shuffled<T>(list: T[], random: () => number): T[] {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Two known songs, then a new one; when one side runs out the other carries on. */
export function mixed(familiar: Track[], fresh: Track[], size: number): Track[] {
  const a = familiar.slice();
  const b = fresh.slice();
  const out: Track[] = [];
  while (out.length < size && (a.length || b.length)) {
    const from = out.length % 3 === 2 ? (b.length ? b : a) : (a.length ? a : b);
    out.push(from.shift()!);
  }
  return out;
}
