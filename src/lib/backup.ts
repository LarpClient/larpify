import { useLibrary, type SyncOp } from '@/stores/library';
import { useSettings } from '@/stores/settings';
import { sanitizeGuiLayout } from '@/theme/guiLayout';
import { sanitizeCustomColors } from '@/theme/customColors';

export function buildBackup() {
  const { playlists, liked, albums, artists, history, localTracks, localFolders } = useLibrary.getState();
  const st = useSettings.getState();
  const safeSettings = {
    theme: st.theme,
    colorTheme: st.colorTheme,
    layout: st.layout,
    language: st.language,
    region: st.region,
    autoplay: st.autoplay,
    shuffleMode: st.shuffleMode,
    visualizer: st.visualizer,
    artworkGradient: st.artworkGradient,
    nowPlayingLyrics: st.nowPlayingLyrics,
    reduceMotion: st.reduceMotion,
    closeToTray: st.closeToTray,
    skipSplash: st.skipSplash,
    dockVideoInSidebar: st.dockVideoInSidebar,
    showRemainingTime: st.showRemainingTime,
    pinnedPlaylistIds: st.pinnedPlaylistIds,
    playlistFolders: st.playlistFolders,
    guiLayout: st.guiLayout,
    customColors: st.customColors,
    customBackdropUrl: st.customBackdropUrl,
    customBackdropType: st.customBackdropType,
    customBackdropBlur: st.customBackdropBlur,
    customBackdropDim: st.customBackdropDim,
    miniPlayerAlwaysOnTop: st.miniPlayerAlwaysOnTop,
    miniPlayerOpacity: st.miniPlayerOpacity,
    volumeNormalization: st.volumeNormalization,
    showSourceBadges: st.showSourceBadges,
    lyricsOffsets: st.lyricsOffsets,
    discordRpc: st.discordRpc,
    globalShortcuts: st.globalShortcuts,
    globalHotkeys: st.globalHotkeys,
    mediaButtonKey: st.mediaButtonKey,
    autoScanLocalFolders: st.autoScanLocalFolders,
  };
  return {
    app: 'larpify',
    version: 2,
    exportedAt: new Date().toISOString(),
    playlists,
    liked,
    albums,
    artists,
    history,
    localTracks,
    localFolders,
    settings: safeSettings,
  };
}

/** Merges a backup into this device's library and safe settings. Never touches API keys. */
export function applyBackup(data: any): void {
  if (data?.app !== 'larpify') throw new Error('Not a Larpify export');
  const lib = useLibrary.getState();
  const byId = <T,>(arr: T[], key: (x: T) => string) => [...new Map(arr.map((x) => [key(x), x])).values()];
  const prevLiked = new Set(lib.liked.map((l) => l.track.id));
  const prevAlbums = new Set(lib.albums.map((a) => a.album.id));
  const prevArtists = new Set(lib.artists.map((a) => a.artist.id));
  const prevHist = new Set(lib.history.map((h) => h.id));

  const importedPlaylists = Array.isArray(data.playlists) ? data.playlists : [];
  const importedLiked = Array.isArray(data.liked) ? data.liked : [];
  const importedAlbums = Array.isArray(data.albums) ? data.albums : [];
  const importedArtists = Array.isArray(data.artists) ? data.artists : [];
  const importedHistory = Array.isArray(data.history) ? data.history : [];
  const importedLocalTracks = Array.isArray(data.localTracks) ? data.localTracks : [];
  const importedLocalFolders = Array.isArray(data.localFolders) ? data.localFolders : [];

  const mergedFolders = [...new Set([...lib.localFolders, ...importedLocalFolders.filter((x: unknown): x is string => typeof x === 'string')])];

  lib.hydrate({
    playlists: byId([...lib.playlists, ...importedPlaylists], (p) => p.id),
    liked: byId([...lib.liked, ...importedLiked], (l) => l.track.id),
    albums: byId([...lib.albums, ...importedAlbums], (a) => a.album.id),
    artists: byId([...lib.artists, ...importedArtists], (a) => a.artist.id),
    history: byId([...lib.history, ...importedHistory], (h) => h.id).sort((a, b) => b.playedAt.localeCompare(a.playedAt)).slice(0, 6000),
    localTracks: byId([...lib.localTracks, ...importedLocalTracks], (tr) => tr.id),
    localFolders: mergedFolders,
  });

  // Restore safe exported settings (never overwrites API keys/tokens).
  if (data.settings && typeof data.settings === 'object') {
    const cur = useSettings.getState();
    const st = data.settings as Record<string, unknown>;
    const pinned = Array.isArray(st.pinnedPlaylistIds)
      ? [...new Set([...cur.pinnedPlaylistIds, ...st.pinnedPlaylistIds.filter((x): x is string => typeof x === 'string')])]
      : cur.pinnedPlaylistIds;
    const offsets =
      st.lyricsOffsets && typeof st.lyricsOffsets === 'object'
        ? { ...cur.lyricsOffsets, ...(st.lyricsOffsets as Record<string, number>) }
        : cur.lyricsOffsets;
    const patch: Partial<ReturnType<typeof useSettings.getState>> = {
      pinnedPlaylistIds: pinned,
      lyricsOffsets: offsets,
    };
    const keys = [
      'theme', 'colorTheme', 'layout', 'language', 'region', 'autoplay', 'shuffleMode',
      'visualizer', 'artworkGradient', 'nowPlayingLyrics', 'reduceMotion', 'closeToTray',
      'skipSplash', 'dockVideoInSidebar', 'showRemainingTime', 'discordRpc',
      'globalShortcuts', 'globalHotkeys', 'mediaButtonKey', 'autoScanLocalFolders',
      'playlistFolders', 'customBackdropUrl', 'customBackdropType', 'customBackdropBlur',
      'customBackdropDim', 'miniPlayerAlwaysOnTop', 'miniPlayerOpacity', 'volumeNormalization',
      'showSourceBadges',
    ] as const;
    for (const k of keys) {
      if (st[k] !== undefined) (patch as Record<string, unknown>)[k] = st[k];
    }
    if (st.guiLayout && typeof st.guiLayout === 'object') {
      patch.guiLayout = sanitizeGuiLayout(st.guiLayout as Partial<typeof cur.guiLayout>);
    }
    if (st.customColors && typeof st.customColors === 'object') {
      patch.customColors = sanitizeCustomColors(st.customColors as Partial<typeof cur.customColors>);
    }
    useSettings.getState().set(patch);
  }

  // Queue sync operations for all imported items so Supabase receives the full import.
  const at = new Date().toISOString();
  const ops: SyncOp[] = [];
  for (const p of importedPlaylists) ops.push({ kind: 'playlist_upsert', playlistId: p.id, at });
  for (const l of importedLiked) if (l?.track && !prevLiked.has(l.track.id)) ops.push({ kind: 'like', track: l.track, at: l.likedAt ?? at });
  for (const a of importedAlbums) if (a?.album && !prevAlbums.has(a.album.id)) ops.push({ kind: 'album_save', album: a.album, at: a.savedAt ?? at });
  for (const a of importedArtists) if (a?.artist && !prevArtists.has(a.artist.id)) ops.push({ kind: 'artist_follow', artist: a.artist, at: a.followedAt ?? at });
  for (const h of importedHistory.slice(0, 200)) if (h?.id && !prevHist.has(h.id)) ops.push({ kind: 'history', entry: h });
  lib.enqueueOps(ops);
}
