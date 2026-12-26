import { create } from 'zustand';
import { originalTrack } from '@/lib/originalTrack';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { Album, Artist, HistoryEntry, Playlist, Track } from '@/core/types';
import { uid } from '@/lib/utils';
import { idbStorage } from '@/lib/idbStorage';
import { env } from '@/lib/platform';
import { findDuplicateTrackIndices } from '@/lib/playlistTools';
import { useSettings } from '@/stores/settings';

/**
 * Local-first library. Every mutation also appends an operation to `outbox`,
 * which the sync service flushes to Supabase when the user is signed in.
 */
export type SyncOp =
  | { kind: 'like'; track: Track; at: string }
  | { kind: 'unlike'; trackId: string; at: string }
  | { kind: 'playlist_upsert'; playlistId: string; at: string }
  | { kind: 'playlist_delete'; playlistId: string; at: string }
  | { kind: 'album_save'; album: Album; at: string }
  | { kind: 'album_unsave'; albumId: string; at: string }
  | { kind: 'artist_follow'; artist: Artist; at: string }
  | { kind: 'artist_unfollow'; artistId: string; at: string }
  | { kind: 'history'; entry: HistoryEntry }
  | { kind: 'history_clear'; at: string };

export interface LikedTrack { track: Track; likedAt: string }
export interface SavedAlbum { album: Album; savedAt: string }
export interface FollowedArtist { artist: Artist; followedAt: string }

const HISTORY_LIMIT = 2500;
const OUTBOX_LIMIT = 1000;

function isSyncConfigured(): boolean {
  return Boolean(env.supabaseUrl && env.supabaseAnonKey);
}

/** Checks whether `filePath` is strictly inside `folder` (respecting path separator boundaries). */
export function isPathInFolder(filePath: string, folder: string): boolean {
  const normDir = folder.trim().replace(/[\\/]+$/, '').toLowerCase();
  if (!normDir) return false;
  const normFile = filePath.toLowerCase();
  if (normFile === normDir) return true;
  if (!normFile.startsWith(normDir)) return false;
  const sep = normFile[normDir.length];
  return sep === '\\' || sep === '/';
}

interface LibraryState {
  playlists: Playlist[];
  liked: LikedTrack[];
  /** O(1) lookup index kept in sync with `liked` (not persisted). */
  likedIds: Record<string, true>;
  albums: SavedAlbum[];
  artists: FollowedArtist[];
  history: HistoryEntry[];
  recentSearches: string[];
  localTracks: Track[];
  localFolders: string[];
  outbox: SyncOp[];

  isLiked: (trackId: string) => boolean;
  toggleLike: (track: Track) => boolean;
  /** Like (or unlike) many tracks at once; returns how many actually changed. */
  setLikedMany: (tracks: Track[], liked: boolean) => number;
  moveLikedTrack: (from: number, to: number) => void;
  deduplicateLiked: () => number;
  createPlaylist: (name: string, tracks?: Track[], extra?: Partial<Playlist>) => Playlist;
  duplicatePlaylist: (id: string, copySuffix?: string) => Playlist | null;
  deduplicatePlaylist: (id: string) => number;
  updatePlaylist: (
    id: string,
    patch: Partial<Pick<Playlist, 'name' | 'description' | 'coverUrl' | 'spotifyPlaylistId' | 'spotifyAutoSync' | 'lastSyncedAt' | 'tracks' | 'onYouTube'>>,
  ) => void;
  /** New versions of liked songs (matched by id), e.g. after they moved to YouTube. */
  replaceLiked: (tracks: Track[]) => void;
  deletePlaylist: (id: string) => void;
  movePlaylist: (fromId: string, toId: string) => void;
  shiftPlaylist: (id: string, delta: -1 | 1) => void;
  addToPlaylist: (id: string, tracks: Track[]) => number;
  insertIntoPlaylist: (id: string, track: Track, index: number) => void;
  removeFromPlaylist: (id: string, index: number) => void;
  removeManyFromPlaylist: (id: string, indices: number[]) => void;
  movePlaylistTrack: (id: string, from: number, to: number) => void;
  toggleAlbum: (album: Album) => boolean;
  toggleArtist: (artist: Artist) => boolean;
  addHistory: (track: Track, msPlayed: number) => void;
  importHistory: (entries: HistoryEntry[]) => number;
  clearHistory: () => void;
  addRecentSearch: (q: string) => void;
  clearRecentSearches: () => void;
  addLocalTracks: (tracks: Track[]) => number;
  updateLocalTracks: (ids: string[], patch: Partial<Pick<Track, 'title' | 'artists' | 'album' | 'artwork'>>) => void;
  removeLocalTrack: (id: string) => void;
  removeManyLocalTracks: (ids: string[]) => void;
  addLocalFolder: (dir: string) => void;
  removeLocalFolder: (dir: string) => void;
  clearLocalTracks: () => void;
  /** Used by sync: replace state with merged remote data without generating ops. */
  hydrate: (patch: Partial<Pick<LibraryState, 'playlists' | 'liked' | 'albums' | 'artists' | 'history' | 'localTracks' | 'localFolders'>>) => void;
  enqueueOps: (ops: SyncOp[]) => void;
  drainOutbox: (sent: SyncOp[]) => void;
}

const now = () => new Date().toISOString();
const buildLikedIds = (liked: LikedTrack[]): Record<string, true> => {
  const map: Record<string, true> = {};
  for (const l of liked) map[l.track.id] = true;
  return map;
};

export const useLibrary = create<LibraryState>()(
  persist(
    (set, get) => {
      const op = (o: SyncOp) => {
        if (!isSyncConfigured()) return;
        const prev = get().outbox;
        const base =
          o.kind === 'playlist_upsert'
            ? prev.filter((x) => !(x.kind === 'playlist_upsert' && x.playlistId === o.playlistId))
            : prev;
        const next = [...base, o];
        set({ outbox: next.length > OUTBOX_LIMIT ? next.slice(-OUTBOX_LIMIT) : next });
      };
      const touch = (id: string, fn: (p: Playlist) => Playlist) => {
        set({ playlists: get().playlists.map((p) => (p.id === id ? { ...fn(p), updatedAt: now() } : p)) });
        op({ kind: 'playlist_upsert', playlistId: id, at: now() });
      };
      return {
        playlists: [],
        liked: [],
        likedIds: {},
        albums: [],
        artists: [],
        history: [],
        recentSearches: [],
        localTracks: [],
        localFolders: [],
        outbox: [],

        isLiked: (trackId) => !!get().likedIds[trackId],
        toggleLike: (given) => {
          const track = originalTrack(given);
          if (get().isLiked(track.id)) {
            const nextLiked = get().liked.filter((l) => l.track.id !== track.id);
            const nextIds = { ...get().likedIds };
            delete nextIds[track.id];
            set({ liked: nextLiked, likedIds: nextIds });
            op({ kind: 'unlike', trackId: track.id, at: now() });
            return false;
          }
          set({ liked: [{ track, likedAt: now() }, ...get().liked], likedIds: { ...get().likedIds, [track.id]: true } });
          op({ kind: 'like', track, at: now() });
          return true;
        },
        setLikedMany: (given, liked) => {
          const tracks = given.map(originalTrack);
          const ids = get().likedIds;
          const at = now();
          if (liked) {
            const seen = new Set<string>();
            const fresh = tracks.filter((t) => !ids[t.id] && !seen.has(t.id) && seen.add(t.id));
            if (!fresh.length) return 0;
            const nextIds = { ...ids };
            for (const t of fresh) nextIds[t.id] = true;
            const patch: Partial<LibraryState> = {
              liked: [...fresh.map((track) => ({ track, likedAt: at })), ...get().liked],
              likedIds: nextIds,
            };
            if (isSyncConfigured()) {
              const nextOut = [...get().outbox, ...fresh.map((track): SyncOp => ({ kind: 'like', track, at }))];
              patch.outbox = nextOut.length > OUTBOX_LIMIT ? nextOut.slice(-OUTBOX_LIMIT) : nextOut;
            }
            set(patch);
            return fresh.length;
          }
          const drop = new Set(tracks.filter((t) => ids[t.id]).map((t) => t.id));
          if (!drop.size) return 0;
          const nextIds = { ...ids };
          for (const id of drop) delete nextIds[id];
          const patch: Partial<LibraryState> = {
            liked: get().liked.filter((l) => !drop.has(l.track.id)),
            likedIds: nextIds,
          };
          if (isSyncConfigured()) {
            const nextOut = [...get().outbox, ...[...drop].map((trackId): SyncOp => ({ kind: 'unlike', trackId, at }))];
            patch.outbox = nextOut.length > OUTBOX_LIMIT ? nextOut.slice(-OUTBOX_LIMIT) : nextOut;
          }
          set(patch);
          return drop.size;
        },
        moveLikedTrack: (from, to) => {
          const list = get().liked.slice();
          if (from < 0 || to < 0 || from >= list.length || to >= list.length || from === to) return;
          const [item] = list.splice(from, 1);
          list.splice(to, 0, item);
          set({ liked: list });
        },
        deduplicateLiked: () => {
          const liked = get().liked;
          const dupIndices = findDuplicateTrackIndices(liked.map((l) => l.track));
          if (!dupIndices.length) return 0;
          const drop = new Set(dupIndices);
          const next = liked.filter((_, i) => !drop.has(i));
          set({ liked: next, likedIds: buildLikedIds(next) });
          return dupIndices.length;
        },
        createPlaylist: (name, tracks = [], extra = {}) => {
          const p: Playlist = { id: uid(), name: name.trim() || 'Playlist', tracks: tracks.map(originalTrack), createdAt: now(), updatedAt: now(), ...extra };
          set({ playlists: [p, ...get().playlists] });
          op({ kind: 'playlist_upsert', playlistId: p.id, at: now() });
          return p;
        },
        duplicatePlaylist: (id, copySuffix = 'kopia') => {
          const src = get().playlists.find((p) => p.id === id);
          if (!src) return null;
          const copy: Playlist = {
            id: uid(),
            name: `${src.name} (${copySuffix})`,
            description: src.description,
            coverUrl: src.coverUrl,
            tracks: src.tracks.slice(),
            createdAt: now(),
            updatedAt: now(),
          };
          set({ playlists: [copy, ...get().playlists] });
          op({ kind: 'playlist_upsert', playlistId: copy.id, at: now() });
          return copy;
        },
        deduplicatePlaylist: (id) => {
          const src = get().playlists.find((p) => p.id === id);
          if (!src) return 0;
          const dupIndices = findDuplicateTrackIndices(src.tracks);
          if (!dupIndices.length) return 0;
          const drop = new Set(dupIndices);
          touch(id, (p) => ({ ...p, tracks: p.tracks.filter((_, i) => !drop.has(i)) }));
          return dupIndices.length;
        },
        updatePlaylist: (id, patch) => touch(id, (p) => ({ ...p, ...patch })),
        replaceLiked: (tracks) => {
          const next = new Map(tracks.map((t) => [t.id, t]));
          const liked = get().liked.map((l) => {
            const track = next.get(l.track.id);
            return track && track !== l.track ? { ...l, track } : l;
          });
          const changed = liked.filter((l, i) => l !== get().liked[i]);
          set({ liked });
          for (const l of changed) op({ kind: 'like', track: l.track, at: now() });
        },
        deletePlaylist: (id) => {
          set({ playlists: get().playlists.filter((p) => p.id !== id) });
          op({ kind: 'playlist_delete', playlistId: id, at: now() });
          const st = useSettings.getState();
          const hasPin = st.pinnedPlaylistIds.includes(id);
          const hasInFolder = (st.playlistFolders ?? []).some((f) => f.playlistIds.includes(id));
          if (hasPin || hasInFolder) {
            st.set({
              pinnedPlaylistIds: hasPin ? st.pinnedPlaylistIds.filter((pid) => pid !== id) : st.pinnedPlaylistIds,
              playlistFolders: hasInFolder
                ? st.playlistFolders.map((f) => ({
                    ...f,
                    playlistIds: f.playlistIds.filter((pid) => pid !== id),
                  }))
                : st.playlistFolders,
            });
          }
        },
        movePlaylist: (fromId, toId) => {
          if (fromId === toId) return;
          const list = get().playlists.slice();
          const from = list.findIndex((p) => p.id === fromId);
          const to = list.findIndex((p) => p.id === toId);
          if (from < 0 || to < 0) return;
          const [item] = list.splice(from, 1);
          list.splice(to, 0, item);
          set({ playlists: list });

          // Keep pinned order in sync when both playlists are pinned.
          const st = useSettings.getState();
          const pFrom = st.pinnedPlaylistIds.indexOf(fromId);
          const pTo = st.pinnedPlaylistIds.indexOf(toId);
          if (pFrom >= 0 && pTo >= 0) {
            const nextPinned = st.pinnedPlaylistIds.slice();
            const [pItem] = nextPinned.splice(pFrom, 1);
            nextPinned.splice(pTo, 0, pItem);
            st.set({ pinnedPlaylistIds: nextPinned });
          }
        },
        shiftPlaylist: (id, delta) => {
          const list = get().playlists;
          const idx = list.findIndex((p) => p.id === id);
          const target = idx + delta;
          if (idx < 0 || target < 0 || target >= list.length) return;
          get().movePlaylist(id, list[target].id);
        },
        addToPlaylist: (id, tracks) => {
          let added = 0;
          touch(id, (p) => {
            const existing = new Set(p.tracks.map((t) => t.id));
            const fresh = tracks.map(originalTrack).filter((t) => !existing.has(t.id));
            added = fresh.length;
            return { ...p, tracks: [...p.tracks, ...fresh] };
          });
          return added;
        },
        insertIntoPlaylist: (id, track, index) =>
          touch(id, (p) => {
            const t = p.tracks.slice();
            const pos = Math.max(0, Math.min(index, t.length));
            t.splice(pos, 0, originalTrack(track));
            return { ...p, tracks: t };
          }),
        removeFromPlaylist: (id, index) => touch(id, (p) => ({ ...p, tracks: p.tracks.filter((_, i) => i !== index) })),
        removeManyFromPlaylist: (id, indices) => {
          const drop = new Set(indices);
          touch(id, (p) => ({ ...p, tracks: p.tracks.filter((_, i) => !drop.has(i)) }));
        },
        movePlaylistTrack: (id, from, to) =>
          touch(id, (p) => {
            const t = p.tracks.slice();
            const [x] = t.splice(from, 1);
            t.splice(to, 0, x);
            return { ...p, tracks: t };
          }),
        toggleAlbum: (album) => {
          if (get().albums.some((a) => a.album.id === album.id)) {
            set({ albums: get().albums.filter((a) => a.album.id !== album.id) });
            op({ kind: 'album_unsave', albumId: album.id, at: now() });
            return false;
          }
          const slim = { ...album, tracks: undefined };
          set({ albums: [{ album: slim, savedAt: now() }, ...get().albums] });
          op({ kind: 'album_save', album: slim, at: now() });
          return true;
        },
        toggleArtist: (artist) => {
          if (get().artists.some((a) => a.artist.id === artist.id)) {
            set({ artists: get().artists.filter((a) => a.artist.id !== artist.id) });
            op({ kind: 'artist_unfollow', artistId: artist.id, at: now() });
            return false;
          }
          set({ artists: [{ artist, followedAt: now() }, ...get().artists] });
          op({ kind: 'artist_follow', artist, at: now() });
          return true;
        },
        addHistory: (given, msPlayed) => {
          const track = originalTrack(given);
          const entry: HistoryEntry = { id: uid(), track, playedAt: now(), msPlayed: Math.round(msPlayed) };
          set({ history: [entry, ...get().history].slice(0, HISTORY_LIMIT) });
          op({ kind: 'history', entry });
        },
        importHistory: (entries) => {
          if (!entries.length) return 0;
          const existing = get().history;
          const seen = new Set(existing.map((e) => `${e.playedAt.slice(0, 16)}|${e.track.id}`));
          const fresh: HistoryEntry[] = [];
          for (const e of entries) {
            const key = `${e.playedAt.slice(0, 16)}|${e.track.id}`;
            if (seen.has(key)) continue;
            seen.add(key);
            fresh.push(e);
          }
          if (!fresh.length) return 0;
          const merged = [...existing, ...fresh]
            .sort((a, b) => Date.parse(b.playedAt) - Date.parse(a.playedAt))
            .slice(0, HISTORY_LIMIT);
          set({ history: merged });
          return fresh.length;
        },
        clearHistory: () => {
          set({ history: [] });
          op({ kind: 'history_clear', at: now() });
        },
        addRecentSearch: (q) => {
          const v = q.trim();
          if (!v) return;
          set({ recentSearches: [v, ...get().recentSearches.filter((x) => x.toLowerCase() !== v.toLowerCase())].slice(0, 12) });
        },
        clearRecentSearches: () => set({ recentSearches: [] }),
        addLocalTracks: (tracks) => {
          if (!tracks.length) return 0;
          const existing = new Map(get().localTracks.map((t) => [t.id, t]));
          let added = 0;
          for (const t of tracks) {
            const prev = existing.get(t.id);
            if (!prev) {
              added++;
              existing.set(t.id, t);
            } else {
              // Preserve user-edited metadata (title, artists, album, artwork) on rescan,
              // while backfilling newly extracted duration & embedded artwork.
              existing.set(t.id, {
                ...prev,
                durationSec: prev.durationSec ?? t.durationSec,
                artwork: prev.artwork ?? t.artwork,
                format: t.format ?? prev.format,
                source: t.source,
              });
            }
          }
          set({ localTracks: Array.from(existing.values()) });
          return added;
        },
        updateLocalTracks: (ids, patch) => {
          const target = new Set(ids);
          if (!target.size) return;
          const apply = (t: Track): Track => (target.has(t.id) ? { ...t, ...patch } : t);
          set({
            localTracks: get().localTracks.map(apply),
            liked: get().liked.map((l) => (target.has(l.track.id) ? { ...l, track: apply(l.track) } : l)),
            playlists: get().playlists.map((p) =>
              p.tracks.some((t) => target.has(t.id)) ? { ...p, tracks: p.tracks.map(apply), updatedAt: now() } : p,
            ),
          });
        },
        removeLocalTrack: (id) => set({ localTracks: get().localTracks.filter((t) => t.id !== id) }),
        removeManyLocalTracks: (ids) => {
          const drop = new Set(ids);
          set({ localTracks: get().localTracks.filter((t) => !drop.has(t.id)) });
        },
        addLocalFolder: (dir) => {
          const norm = dir.trim();
          if (!norm) return;
          if (get().localFolders.some((f) => f.toLowerCase() === norm.toLowerCase())) return;
          set({ localFolders: [...get().localFolders, norm] });
        },
        removeLocalFolder: (dir) => {
          const normDir = dir.trim().replace(/[\\/]+$/, '').toLowerCase();
          set({
            localFolders: get().localFolders.filter((f) => f.trim().replace(/[\\/]+$/, '').toLowerCase() !== normDir),
            localTracks: get().localTracks.filter((t) => {
              if (t.source.kind !== 'local') return true;
              return !isPathInFolder(t.source.path, dir);
            }),
          });
        },
        clearLocalTracks: () => set({ localTracks: [], localFolders: [] }),
        hydrate: (patch) => set({ ...patch, ...(patch.liked ? { likedIds: buildLikedIds(patch.liked) } : {}) }),
        enqueueOps: (ops) => {
          if (!isSyncConfigured() || !ops.length) return;
          const combined = [...get().outbox, ...ops];
          set({ outbox: combined.length > OUTBOX_LIMIT ? combined.slice(-OUTBOX_LIMIT) : combined });
        },
        // By identity, not by count: a change made while sending can reorder the list.
        drainOutbox: (sent) => {
          const done = new Set(sent);
          set({ outbox: get().outbox.filter((o) => !done.has(o)) });
        },
      };
    },
    {
      name: 'larpify.library',
      version: 1,
      storage: createJSONStorage(() => idbStorage),
      partialize: (s) => ({
        playlists: s.playlists,
        liked: s.liked,
        albums: s.albums,
        artists: s.artists,
        history: s.history,
        recentSearches: s.recentSearches,
        localTracks: s.localTracks,
        localFolders: s.localFolders,
        outbox: s.outbox,
      }),
      onRehydrateStorage: () => (state) => {
        if (state) {
          state.likedIds = buildLikedIds(state.liked);
          if (!Array.isArray(state.localTracks)) state.localTracks = [];
          if (!Array.isArray(state.localFolders)) state.localFolders = [];
          if (!isSyncConfigured()) state.outbox = [];
          else if (state.outbox.length > OUTBOX_LIMIT) state.outbox = state.outbox.slice(-OUTBOX_LIMIT);
        }
      },
    },
  ),
);
