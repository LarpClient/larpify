import { create } from 'zustand';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Album, Artist, HistoryEntry, Playlist, Track } from '@/core/types';
import { getSupabase } from './supabase';
import { useLibrary, type SyncOp } from '@/stores/library';
import { useSettings } from '@/stores/settings';
import { useAuth } from '@/stores/auth';

/**
 * Local-first sync with Supabase.
 *  - Writes: library mutations are queued in `outbox` and flushed in order.
 *  - Reads: on sign-in / focus / realtime change we pull and merge
 *    (last-write-wins per playlist by `updated_at`, union for likes etc.).
 * All tables are protected by Row Level Security (`auth.uid() = user_id`).
 */
interface SyncState { syncing: boolean; lastSync: string | null; error: string | null }
export const useSync = create<SyncState>()(() => ({ syncing: false, lastSync: null, error: null }));

interface TrackRow {
  id: string; provider: string; external_id: string; title: string;
  artists: Track['artists']; album: Track['album'] | null; duration_sec: number | null; artwork_url: string | null;
}

const trackRow = (t: Track): TrackRow => ({
  id: t.id,
  provider: t.provider,
  external_id: t.source.kind === 'local' ? t.source.path : t.externalId,
  title: t.title.slice(0, 500),
  artists: t.artists.slice(0, 10),
  album: t.album ?? null,
  duration_sec: t.durationSec ? Math.round(t.durationSec) : null,
  artwork_url: t.artwork ?? null,
});

export const rowTrack = (r: TrackRow): Track => {
  const source: Track['source'] =
    r.provider === 'spotify'
      ? { kind: 'spotify', uri: r.external_id.startsWith('spotify:') ? r.external_id : `spotify:track:${r.external_id}` }
      : r.provider === 'local'
        ? { kind: 'local', path: r.external_id }
        : r.provider === 'soundcloud'
          ? { kind: 'soundcloud', trackId: r.external_id }
          : r.provider === 'bandcamp'
            ? { kind: 'bandcamp', pageUrl: r.external_id, trackId: r.id.replace(/^bandcamp:/, '') }
            : { kind: 'youtube', videoId: r.external_id };
  return {
    id: r.id,
    provider: r.provider as Track['provider'],
    externalId: r.external_id,
    title: r.title,
    artists: r.artists ?? [],
    album: r.album ?? undefined,
    durationSec: r.duration_sec ?? undefined,
    artwork: r.artwork_url ?? undefined,
    source,
  };
};

async function upsertTracks(sb: SupabaseClient, tracks: Track[]) {
  if (!tracks.length) return;
  const unique = [...new Map(tracks.map((t) => [t.id, trackRow(t)])).values()];
  for (let i = 0; i < unique.length; i += 200) {
    const { error } = await sb.from('tracks').upsert(unique.slice(i, i + 200), { onConflict: 'id' });
    if (error) throw error;
  }
}

async function pushPlaylist(sb: SupabaseClient, uid: string, p: Playlist) {
  await upsertTracks(sb, p.tracks);
  const { error } = await sb.from('playlists').upsert({
    id: p.id, user_id: uid, name: p.name, description: p.description ?? null, cover_url: p.coverUrl ?? null,
    imported_from: p.importedFrom ?? null, created_at: p.createdAt, updated_at: p.updatedAt, deleted_at: null,
  });
  if (error) throw error;
  const del = await sb.from('playlist_tracks').delete().eq('playlist_id', p.id);
  if (del.error) throw del.error;
  if (p.tracks.length) {
    const rows = p.tracks.map((t, i) => ({ playlist_id: p.id, track_id: t.id, position: i }));
    for (let i = 0; i < rows.length; i += 500) {
      const { error: e } = await sb.from('playlist_tracks').insert(rows.slice(i, i + 500));
      if (e) throw e;
    }
  }
}

async function applyOp(sb: SupabaseClient, uid: string, op: SyncOp) {
  const lib = useLibrary.getState();
  switch (op.kind) {
    case 'like':
      await upsertTracks(sb, [op.track]);
      return check(await sb.from('liked_tracks').upsert({ user_id: uid, track_id: op.track.id, liked_at: op.at }));
    case 'unlike':
      return check(await sb.from('liked_tracks').delete().match({ user_id: uid, track_id: op.trackId }));
    case 'playlist_upsert': {
      const p = lib.playlists.find((x) => x.id === op.playlistId);
      if (p) await pushPlaylist(sb, uid, p);
      return;
    }
    case 'playlist_delete':
      return check(await sb.from('playlists').update({ deleted_at: op.at, updated_at: op.at }).match({ id: op.playlistId, user_id: uid }));
    case 'album_save':
      return check(await sb.from('saved_albums').upsert({
        user_id: uid, album_id: op.album.id, provider: op.album.provider, title: op.album.title,
        artists: op.album.artists, artwork_url: op.album.artwork ?? null, year: op.album.year ?? null, saved_at: op.at,
      }));
    case 'album_unsave':
      return check(await sb.from('saved_albums').delete().match({ user_id: uid, album_id: op.albumId }));
    case 'artist_follow':
      return check(await sb.from('followed_artists').upsert({
        user_id: uid, artist_id: op.artist.id, provider: op.artist.provider, name: op.artist.name,
        artwork_url: op.artist.artwork ?? null, followed_at: op.at,
      }));
    case 'artist_unfollow':
      return check(await sb.from('followed_artists').delete().match({ user_id: uid, artist_id: op.artistId }));
    case 'history':
      await upsertTracks(sb, [op.entry.track]);
      return check(await sb.from('play_history').upsert({
        id: op.entry.id, user_id: uid, track_id: op.entry.track.id, played_at: op.entry.playedAt, ms_played: op.entry.msPlayed,
      }));
    case 'history_clear':
      return check(await sb.from('play_history').delete().eq('user_id', uid).lte('played_at', op.at));
  }
}

function check(res: { error: unknown }) {
  if (res.error) throw res.error;
}

export async function flushOutbox(): Promise<void> {
  const sb = await getSupabase();
  const user = useAuth.getState().user;
  if (!sb || !user || !navigator.onLine) return;
  const ops = useLibrary.getState().outbox;
  if (!ops.length) return;
  // Collapse repeated playlist upserts — only the latest state matters.
  const sent: typeof ops = [];
  const seenPlaylist = new Set<string>();
  try {
    for (let i = 0; i < ops.length; i++) {
      const op = ops[i];
      const later = op.kind === 'playlist_upsert' && ops.slice(i + 1).some((o) => (o.kind === 'playlist_upsert' || o.kind === 'playlist_delete') && o.playlistId === op.playlistId);
      if (!(op.kind === 'playlist_upsert' && (later || seenPlaylist.has(op.playlistId)))) {
        await applyOp(sb, user.id, op);
        if (op.kind === 'playlist_upsert') seenPlaylist.add(op.playlistId);
      }
      sent.push(op);
    }
  } finally {
    // Also after a failure, or what already went through would be sent twice.
    useLibrary.getState().drainOutbox(sent);
  }
}

export async function pullRemote(): Promise<void> {
  const sb = await getSupabase();
  const user = useAuth.getState().user;
  if (!sb || !user) return;
  const uid = user.id;
  const sel = '*, track:tracks(*)';
  const [likes, pls, albums, artists, history, settings] = await Promise.all([
    sb.from('liked_tracks').select(sel).eq('user_id', uid).order('liked_at', { ascending: false }),
    sb.from('playlists').select('*, playlist_tracks(position, track:tracks(*))').eq('user_id', uid),
    sb.from('saved_albums').select('*').eq('user_id', uid),
    sb.from('followed_artists').select('*').eq('user_id', uid),
    sb.from('play_history').select(sel).eq('user_id', uid).order('played_at', { ascending: false }).limit(1000),
    sb.from('user_settings').select('*').eq('user_id', uid).maybeSingle(),
  ]);
  for (const r of [likes, pls, albums, artists, history]) if (r.error) throw r.error;

  const lib = useLibrary.getState();
  const pendingUnlikes = new Set(lib.outbox.filter((o) => o.kind === 'unlike').map((o) => (o as { trackId: string }).trackId));
  const remoteLiked = (likes.data ?? []).filter((r) => r.track).map((r) => ({ track: rowTrack(r.track), likedAt: r.liked_at as string }));
  const likedMap = new Map(lib.liked.map((l) => [l.track.id, l]));
  for (const l of remoteLiked) if (!likedMap.has(l.track.id) && !pendingUnlikes.has(l.track.id)) likedMap.set(l.track.id, l);
  const liked = [...likedMap.values()].sort((a, b) => b.likedAt.localeCompare(a.likedAt));

  const localPl = new Map(lib.playlists.map((p) => [p.id, p]));
  for (const r of pls.data ?? []) {
    const local = localPl.get(r.id);
    if (r.deleted_at) {
      if (local && local.updatedAt <= r.deleted_at) localPl.delete(r.id);
      continue;
    }
    if (!local || local.updatedAt < r.updated_at) {
      const tracks = ((r.playlist_tracks ?? []) as Array<{ position: number; track: TrackRow | null }>)
        .sort((a, b) => a.position - b.position).filter((x) => x.track).map((x) => rowTrack(x.track!));
      localPl.set(r.id, {
        id: r.id, name: r.name, description: r.description ?? undefined, coverUrl: r.cover_url ?? undefined,
        tracks, createdAt: r.created_at, updatedAt: r.updated_at, importedFrom: r.imported_from ?? undefined,
      });
    }
  }

  const albumMap = new Map(lib.albums.map((a) => [a.album.id, a]));
  for (const r of albums.data ?? []) if (!albumMap.has(r.album_id)) albumMap.set(r.album_id, {
    album: { id: r.album_id, provider: r.provider, title: r.title, artists: r.artists ?? [], artwork: r.artwork_url ?? undefined, year: r.year ?? undefined } as Album,
    savedAt: r.saved_at,
  });
  const artistMap = new Map(lib.artists.map((a) => [a.artist.id, a]));
  for (const r of artists.data ?? []) if (!artistMap.has(r.artist_id)) artistMap.set(r.artist_id, {
    artist: { id: r.artist_id, provider: r.provider, name: r.name, artwork: r.artwork_url ?? undefined } as Artist,
    followedAt: r.followed_at,
  });
  const histMap = new Map(lib.history.map((h) => [h.id, h]));
  for (const r of history.data ?? []) if (r.track && !histMap.has(r.id)) histMap.set(r.id, {
    id: r.id, track: rowTrack(r.track), playedAt: r.played_at, msPlayed: r.ms_played,
  } as HistoryEntry);

  lib.hydrate({
    liked,
    playlists: [...localPl.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    albums: [...albumMap.values()],
    artists: [...artistMap.values()],
    history: [...histMap.values()].sort((a, b) => b.playedAt.localeCompare(a.playedAt)).slice(0, 3000),
  });

  // Settings: last-write-wins on the whole object (API keys are never synced).
  const s = useSettings.getState();
  const remote = settings.data;
  if (remote && remote.updated_at > s.updatedAt) {
    useSettings.setState({
      theme: remote.theme, language: remote.language, provider: remote.provider, region: remote.region,
      autoplay: remote.autoplay, visualizer: remote.visualizer, updatedAt: remote.updated_at,
    });
  } else {
    await sb.from('user_settings').upsert({
      user_id: uid, theme: s.theme, language: s.language, provider: s.provider, region: s.region,
      autoplay: s.autoplay, visualizer: s.visualizer, updated_at: s.updatedAt,
    });
  }
}

export async function pushSettings(): Promise<void> {
  const sb = await getSupabase();
  const user = useAuth.getState().user;
  if (!sb || !user) return;
  const s = useSettings.getState();
  check(await sb.from('user_settings').upsert({
    user_id: user.id, theme: s.theme, language: s.language, provider: s.provider, region: s.region,
    autoplay: s.autoplay, visualizer: s.visualizer, updated_at: s.updatedAt,
  }));
}

export async function syncNow(): Promise<void> {
  if (useSync.getState().syncing) return;
  useSync.setState({ syncing: true, error: null });
  try {
    await flushOutbox();
    await pullRemote();
    useSync.setState({ lastSync: new Date().toISOString() });
  } catch (err) {
    console.warn('[larpify] sync failed', err);
    useSync.setState({ error: String((err as Error)?.message ?? err) });
  } finally {
    useSync.setState({ syncing: false });
  }
}

/** Wires automatic syncing. Returns a disposer. */
export function startSync(): () => void {
  if (!useAuth.getState().configured) return () => {};
  let timer: number | undefined;
  const schedule = (ms = 1500) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void (useAuth.getState().user ? flushOutbox().catch((e) => useSync.setState({ error: String(e) })) : undefined), ms);
  };
  let channel: { unsubscribe: () => void } | null = null;
  const subscribeRealtime = async () => {
    const sb = await getSupabase();
    const user = useAuth.getState().user;
    channel?.unsubscribe();
    channel = null;
    if (!sb || !user) return;
    const ch = sb.channel(`larpify-sync-${user.id}`);
    for (const table of ['liked_tracks', 'playlists', 'saved_albums', 'followed_artists']) {
      ch.on('postgres_changes', { event: '*', schema: 'public', table, filter: `user_id=eq.${user.id}` }, () => {
        window.clearTimeout(pullTimer);
        pullTimer = window.setTimeout(() => void pullRemote().catch(() => {}), 1200);
      });
    }
    channel = ch.subscribe();
  };
  let pullTimer: number | undefined;
  const unsubLib = useLibrary.subscribe((s, prev) => { if (s.outbox.length > prev.outbox.length) schedule(); });
  let settingsTimer: number | undefined;
  const unsubSettings = useSettings.subscribe((s, prev) => {
    if (s.updatedAt === prev.updatedAt) return;
    window.clearTimeout(settingsTimer);
    settingsTimer = window.setTimeout(() => void pushSettings().catch(() => {}), 2000);
  });
  const unsubAuth = useAuth.subscribe((s, prev) => {
    if (s.user?.id !== prev.user?.id) {
      if (s.user) void syncNow();
      void subscribeRealtime();
    }
  });
  const onFocus = () => useAuth.getState().user && void syncNow();
  const onOnline = () => schedule(500);
  window.addEventListener('focus', onFocus);
  window.addEventListener('online', onOnline);
  if (useAuth.getState().user) {
    void syncNow();
    void subscribeRealtime();
  }
  return () => {
    unsubLib(); unsubSettings(); unsubAuth();
    window.removeEventListener('focus', onFocus);
    window.removeEventListener('online', onOnline);
    channel?.unsubscribe();
  };
}
