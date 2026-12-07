import type { HistoryEntry, Track, ArtistRef, AlbumRef } from '@/core/types';

/**
 * Listening statistics — pure functions over the local play history so they
 * work offline and are easy to test. Weeks start on Monday.
 */

const DAY = 86_400_000;

export interface TrackAgg { track: Track; plays: number; ms: number }
export interface ArtistAgg { key: string; artist: ArtistRef; plays: number; ms: number; artwork?: string; tracks: number }
export interface AlbumAgg { key: string; album: AlbumRef; artist?: string; artwork?: string; plays: number; ms: number }

export interface PeriodStats {
  start: Date;
  end: Date;
  totalMs: number;
  plays: number;
  uniqueTracks: number;
  uniqueArtists: number;
  activeDays: number;
  topTracks: TrackAgg[];
  topArtists: ArtistAgg[];
  topAlbums: AlbumAgg[];
  /** minutes per local day, keyed YYYY-MM-DD */
  byDay: Map<string, number>;
  /** minutes per weekday, Monday = 0 */
  weekday: number[];
  /** minutes per hour of day */
  hourly: number[];
  peakDay?: { date: string; minutes: number };
  /** artists whose very first play (in all history) falls inside the period */
  newArtists: ArtistAgg[];
  longestSessionMs: number;
}

export const dayKey = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const startOfDay = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export function startOfWeek(d: Date): Date {
  const s = startOfDay(d);
  const dow = (s.getDay() + 6) % 7; // Monday = 0
  s.setDate(s.getDate() - dow);
  return s;
}

export const startOfMonth = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), 1);

export type PeriodKind = 'week' | 'month';

/** Bounds of a calendar week/month; offset 0 = current, -1 = previous, … */
export function periodBounds(kind: PeriodKind, offset: number, now = new Date()): { start: Date; end: Date } {
  if (kind === 'week') {
    const start = startOfWeek(now);
    start.setDate(start.getDate() + offset * 7);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    return { start, end };
  }
  const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1);
  return { start, end };
}

export const artistKey = (a: ArtistRef): string => a.id ?? a.name.trim().toLowerCase();

function inRange(h: HistoryEntry, start: number, end: number): boolean {
  const t = Date.parse(h.playedAt);
  return t >= start && t < end;
}

/** Map artistKey → timestamp of first ever play. */
export function firstPlays(history: HistoryEntry[]): Map<string, number> {
  const first = new Map<string, number>();
  for (let i = 0; i < history.length; i++) {
    const h = history[i];
    const a = h.track.artists[0];
    if (!a) continue;
    const k = artistKey(a);
    const t = Date.parse(h.playedAt);
    const prev = first.get(k);
    if (prev === undefined || t < prev) first.set(k, t);
  }
  return first;
}

/** Fast single-pass top artists helper for the Home page (avoids full timeline/session/firstPlays work). */
export function topArtistsRecent(
  history: HistoryEntry[],
  rangeDays: number,
  limit = 10,
  now = new Date(),
): Array<{ artist: ArtistRef; plays: number; ms: number; artwork?: string }> {
  const cutoff = now.getTime() - rangeDays * DAY;
  const map = new Map<string, { artist: ArtistRef; plays: number; ms: number; artwork?: string }>();
  for (let i = 0; i < history.length; i++) {
    const h = history[i];
    if (Date.parse(h.playedAt) < cutoff) continue;
    const main = h.track.artists[0];
    if (!main) continue;
    const k = artistKey(main);
    const agg = map.get(k);
    const ms = Math.max(0, h.msPlayed);
    if (agg) {
      agg.plays++;
      agg.ms += ms;
      if (!agg.artwork && h.track.artwork) agg.artwork = h.track.artwork;
    } else {
      map.set(k, { artist: main, plays: 1, ms, artwork: h.track.artwork });
    }
  }
  return [...map.values()].sort((a, b) => b.ms - a.ms || b.plays - a.plays).slice(0, limit);
}

export function computePeriod(history: HistoryEntry[], start: Date, end: Date, first?: Map<string, number>): PeriodStats {
  const s = start.getTime();
  const e = end.getTime();
  const entries = history.filter((h) => inRange(h, s, e));
  const tracks = new Map<string, TrackAgg>();
  const artists = new Map<string, ArtistAgg & { trackIds: Set<string> }>();
  const albums = new Map<string, AlbumAgg>();
  const byDay = new Map<string, number>();
  const weekday = new Array(7).fill(0) as number[];
  const hourly = new Array(24).fill(0) as number[];
  let totalMs = 0;

  for (const h of entries) {
    const ms = Math.max(0, h.msPlayed);
    totalMs += ms;
    const ta = tracks.get(h.track.id) ?? { track: h.track, plays: 0, ms: 0 };
    ta.plays++;
    ta.ms += ms;
    tracks.set(h.track.id, ta);

    const main = h.track.artists[0];
    if (main) {
      const k = artistKey(main);
      const aa = artists.get(k) ?? { key: k, artist: main, plays: 0, ms: 0, artwork: h.track.artwork, tracks: 0, trackIds: new Set<string>() };
      aa.plays++;
      aa.ms += ms;
      aa.trackIds.add(h.track.id);
      artists.set(k, aa);
    }
    if (h.track.album?.name) {
      const k = h.track.album.id ?? `${h.track.album.name}|${main?.name ?? ''}`.toLowerCase();
      const al = albums.get(k) ?? { key: k, album: h.track.album, artist: main?.name, artwork: h.track.artwork, plays: 0, ms: 0 };
      al.plays++;
      al.ms += ms;
      albums.set(k, al);
    }
    const d = new Date(h.playedAt);
    const min = ms / 60000;
    const dk = dayKey(d);
    byDay.set(dk, (byDay.get(dk) ?? 0) + min);
    weekday[(d.getDay() + 6) % 7] += min;
    hourly[d.getHours()] += min;
  }

  const byMs = <T extends { ms: number; plays: number }>(a: T, b: T) => b.ms - a.ms || b.plays - a.plays;
  const artistList = [...artists.values()].map(({ trackIds, ...a }) => ({ ...a, tracks: trackIds.size })).sort(byMs);

  let peakDay: PeriodStats['peakDay'];
  for (const [date, minutes] of byDay) if (!peakDay || minutes > peakDay.minutes) peakDay = { date, minutes };

  const newArtists = artistList.length
    ? (() => {
        const firstMap = first ?? firstPlays(history);
        return artistList.filter((a) => {
          const f = firstMap.get(a.key);
          return f !== undefined && f >= s && f < e;
        });
      })()
    : [];

  return {
    start, end, totalMs,
    plays: entries.length,
    uniqueTracks: tracks.size,
    uniqueArtists: artists.size,
    activeDays: byDay.size,
    topTracks: [...tracks.values()].sort(byMs),
    topArtists: artistList,
    topAlbums: [...albums.values()].sort(byMs),
    byDay,
    weekday,
    hourly,
    peakDay,
    newArtists,
    longestSessionMs: longestSession(entries),
  };
}

/** Continuous listening: plays separated by gaps under 10 minutes form one session. */
export function longestSession(entries: HistoryEntry[]): number {
  if (!entries.length) return 0;
  const sorted = entries.map((h) => ({ end: Date.parse(h.playedAt), ms: h.msPlayed })).sort((a, b) => a.end - b.end);
  let best = 0;
  let cur = 0;
  let lastEnd = -Infinity;
  for (const p of sorted) {
    const start = p.end - p.ms;
    cur = start - lastEnd <= 10 * 60_000 ? cur + p.ms : p.ms;
    lastEnd = p.end;
    best = Math.max(best, cur);
  }
  return best;
}

/** Days in a row with at least one play: current streak (ending today or yesterday) and the record. */
export function streaks(history: HistoryEntry[], now = new Date()): { current: number; longest: number } {
  const days = new Set(history.map((h) => dayKey(new Date(h.playedAt))));
  if (!days.size) return { current: 0, longest: 0 };
  const sorted = [...days].sort();
  let longest = 1;
  let run = 1;
  for (let i = 1; i < sorted.length; i++) {
    const prev = new Date(`${sorted[i - 1]}T00:00:00`);
    const cur = new Date(`${sorted[i]}T00:00:00`);
    run = Math.round((cur.getTime() - prev.getTime()) / DAY) === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  let current = 0;
  const cursor = startOfDay(now);
  if (!days.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (days.has(dayKey(cursor))) {
    current++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return { current, longest };
}

export type Granularity = 'day' | 'week' | 'month';

/** Minutes per bucket between start and end, with empty buckets filled in. */
export function timeline(history: HistoryEntry[], start: Date, end: Date, gran: Granularity): Array<{ start: Date; minutes: number; plays: number }> {
  const buckets: Array<{ start: Date; minutes: number; plays: number }> = [];
  const keyOf = (d: Date) => (gran === 'day' ? dayKey(d) : gran === 'week' ? dayKey(startOfWeek(d)) : `${d.getFullYear()}-${d.getMonth()}`);
  const index = new Map<string, number>();
  let cursor = gran === 'day' ? startOfDay(start) : gran === 'week' ? startOfWeek(start) : startOfMonth(start);
  while (cursor < end) {
    index.set(keyOf(cursor), buckets.length);
    buckets.push({ start: new Date(cursor), minutes: 0, plays: 0 });
    cursor = new Date(cursor);
    if (gran === 'day') cursor.setDate(cursor.getDate() + 1);
    else if (gran === 'week') cursor.setDate(cursor.getDate() + 7);
    else cursor.setMonth(cursor.getMonth() + 1);
  }
  const s = start.getTime();
  const e = end.getTime();
  for (const h of history) {
    if (!inRange(h, s, e)) continue;
    const i = index.get(keyOf(new Date(h.playedAt)));
    if (i === undefined) continue;
    buckets[i].minutes += h.msPlayed / 60000;
    buckets[i].plays++;
  }
  return buckets;
}

/** Percentage change, or null when there is no baseline. */
export function changePct(current: number, previous: number): number | null {
  if (previous <= 0) return current > 0 ? null : 0;
  return Math.round(((current - previous) / previous) * 100);
}

export function plays(history: HistoryEntry[], date: string): HistoryEntry[] {
  return history.filter((h) => dayKey(new Date(h.playedAt)) === date).sort((a, b) => a.playedAt.localeCompare(b.playedAt));
}

// ── Backwards-compatible summary used by the Home page ──────────────────────
export interface ListeningStats {
  totalMinutes: number;
  plays: number;
  uniqueTracks: number;
  uniqueArtists: number;
  topTracks: Array<{ track: Track; plays: number; minutes: number }>;
  topArtists: Array<{ artist: ArtistRef; plays: number; minutes: number; artwork?: string }>;
  daily: Array<{ date: string; minutes: number }>;
  hourly: number[];
}

export function computeStats(history: HistoryEntry[], rangeDays: number | null, now = new Date()): ListeningStats {
  const start = rangeDays ? new Date(now.getTime() - rangeDays * DAY) : new Date(0);
  const p = computePeriod(history, start, new Date(now.getTime() + 1));
  const daily = timeline(history, new Date(startOfDay(now).getTime() - 29 * DAY), new Date(startOfDay(now).getTime() + DAY), 'day')
    .map((b) => ({ date: dayKey(b.start), minutes: Math.round(b.minutes) }));
  return {
    totalMinutes: Math.round(p.totalMs / 60000),
    plays: p.plays,
    uniqueTracks: p.uniqueTracks,
    uniqueArtists: p.uniqueArtists,
    topTracks: p.topTracks.slice(0, 10).map((t) => ({ track: t.track, plays: t.plays, minutes: Math.round(t.ms / 60000) })),
    topArtists: p.topArtists.slice(0, 10).map((a) => ({ artist: a.artist, plays: a.plays, minutes: Math.round(a.ms / 60000), artwork: a.artwork })),
    daily,
    hourly: p.hourly.map((m) => Math.round(m)),
  };
}
