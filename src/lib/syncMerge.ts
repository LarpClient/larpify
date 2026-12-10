/**
 * Merges the libraries of two paired devices. Every item carries a timestamp and
 * deletions are remembered, so the newest action wins and the result is the same
 * on both sides.
 */
import type { Album, Artist, HistoryEntry, Playlist, Track } from '@/core/types';

export interface SyncData {
  playlists: Playlist[];
  liked: Array<{ track: Track; likedAt: string }>;
  albums: Array<{ album: Album; savedAt: string }>;
  artists: Array<{ artist: Artist; followedAt: string }>;
  history: HistoryEntry[];
  /** "kind:key" -> time of deletion */
  deleted: Record<string, string>;
  historyClearedAt: string;
}

/** Local files have a different path and id on each device, so match them by tags. */
export const trackKey = (t: Track): string =>
  t.provider === 'local'
    ? `local:${[t.title, t.artists.map((a) => a.name).join(','), t.format ?? ''].join('|').toLowerCase()}`
    : t.id;

const newer = (a: string, b: string) => (a > b ? a : b);

function mergeItems<T>(
  mine: T[],
  theirs: T[],
  key: (x: T) => string,
  time: (x: T) => string,
  deleted: Record<string, string>,
  kind: string,
): T[] {
  const result = new Map(mine.map((x) => [key(x), x]));
  const fresh: T[] = [];
  for (const x of theirs) {
    const k = key(x);
    const own = result.get(k);
    if (!own) fresh.push(x);
    if (!own || time(x) > time(own)) result.set(k, x);
  }
  // Keep this device's manual order; items it has not seen go first.
  const order = [...fresh.map(key), ...mine.map(key)];
  return order.flatMap((k) => {
    const x = result.get(k)!;
    const gone = deleted[`${kind}:${k}`];
    return gone && gone >= time(x) ? [] : [x];
  });
}

export function mergeSync(mine: SyncData, theirs: SyncData, localTracks: Track[]): SyncData {
  // Point incoming local-file tracks at this device's own copy when it has one.
  const own = new Map<string, Track>();
  for (const t of [
    ...mine.history.map((h) => h.track),
    ...mine.liked.map((l) => l.track),
    ...mine.playlists.flatMap((p) => p.tracks),
    ...localTracks,
  ]) {
    if (t.provider === 'local') own.set(trackKey(t), t);
  }
  const here = (t: Track) => (t.provider === 'local' ? own.get(trackKey(t)) ?? t : t);

  const deleted = { ...mine.deleted };
  for (const [k, at] of Object.entries(theirs.deleted)) deleted[k] = newer(at, deleted[k] ?? '');
  const historyClearedAt = newer(mine.historyClearedAt, theirs.historyClearedAt);

  const historyKey = (h: HistoryEntry) => `${h.playedAt.slice(0, 16)}|${trackKey(h.track)}`;
  const history = new Map<string, HistoryEntry>();
  for (const h of [...theirs.history.map((e) => ({ ...e, track: here(e.track) })), ...mine.history]) {
    if (h.playedAt > historyClearedAt) history.set(historyKey(h), h);
  }

  return {
    playlists: mergeItems(
      mine.playlists,
      theirs.playlists.map((p) => ({ ...p, tracks: p.tracks.map(here) })),
      (p) => p.id,
      (p) => p.updatedAt,
      deleted,
      'playlist',
    ),
    liked: mergeItems(mine.liked, theirs.liked.map((l) => ({ ...l, track: here(l.track) })), (l) => trackKey(l.track), (l) => l.likedAt, deleted, 'liked'),
    albums: mergeItems(mine.albums, theirs.albums, (a) => a.album.id, (a) => a.savedAt, deleted, 'album'),
    artists: mergeItems(mine.artists, theirs.artists, (a) => a.artist.id, (a) => a.followedAt, deleted, 'artist'),
    history: [...history.values()].sort((a, b) => b.playedAt.localeCompare(a.playedAt)).slice(0, 2500),
    deleted,
    historyClearedAt,
  };
}

/** Which "kind:key" entries a library holds; used to notice deletions. */
export function itemKeys(d: Pick<SyncData, 'playlists' | 'liked' | 'albums' | 'artists'>): Set<string> {
  return new Set([
    ...d.playlists.map((p) => `playlist:${p.id}`),
    ...d.liked.map((l) => `liked:${trackKey(l.track)}`),
    ...d.albums.map((a) => `album:${a.album.id}`),
    ...d.artists.map((a) => `artist:${a.artist.id}`),
  ]);
}
