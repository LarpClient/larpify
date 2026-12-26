import type { Playlist, Track } from '@/core/types';
import type { MusicProvider } from '@/providers/types';
import { useLibrary } from '@/stores/library';
import { useSettings } from '@/stores/settings';
import { useUi } from '@/stores/ui';
import { currentProvider } from '@/services/provider';
import { isSpotifySignedIn } from '@/services/spotifyAuth';
import { fetchSpotifyTracks, listSpotifyPlaylists, spotifyCooldownUntil, SpotifyRateLimitError, matchAll, type ExternalTrack, type SpotifyPlaylistSummary } from '@/services/spotifyImport';
import { trackSignature } from '@/lib/blend';
import { moveToYouTube } from '@/services/toYouTube';
import { normalizeText } from '@/lib/utils';
import { translate } from '@/i18n';

export interface PlaylistSyncResult {
  playlistId: string;
  playlistName: string;
  added: number;
  totalRemote: number;
  linked: boolean;
}

function externalTrackSig(ext: ExternalTrack): string {
  if (ext.spotifyTrack) return trackSignature(ext.spotifyTrack);
  const a = normalizeText(ext.artists[0] ?? '');
  const t = normalizeText(ext.title);
  return a && t ? `${a}::${t}` : normalizeText(ext.title);
}

/**
 * Ensures imported Spotify playlists that were created before `spotifyPlaylistId` existed
 * are automatically linked by matching their name against the user's Spotify playlists.
 */
export async function linkImportedSpotifyPlaylists(
  remoteList?: SpotifyPlaylistSummary[],
): Promise<SpotifyPlaylistSummary[]> {
  const list = remoteList ?? (await listSpotifyPlaylists());
  const byName = new Map<string, SpotifyPlaylistSummary>();
  for (const item of list) {
    if (item.isLiked) continue;
    const key = normalizeText(item.name);
    if (key && !byName.has(key)) byName.set(key, item);
  }

  const lib = useLibrary.getState();
  for (const pl of lib.playlists) {
    if (pl.importedFrom !== 'spotify' || pl.spotifyPlaylistId) continue;
    const match = byName.get(normalizeText(pl.name));
    if (match) {
      lib.updatePlaylist(pl.id, {
        spotifyPlaylistId: match.id,
        spotifyAutoSync: pl.spotifyAutoSync ?? true,
      });
    }
  }
  return list;
}

/**
 * Syncs a single Spotify-imported playlist: fetches current remote tracks,
 * skips everything already present in Larpify, matches only brand-new tracks,
 * and appends them automatically.
 */
export async function syncSingleSpotifyPlaylist(
  playlistId: string,
  provider: MusicProvider = currentProvider(),
  remoteList?: SpotifyPlaylistSummary[],
): Promise<PlaylistSyncResult> {
  const lib = useLibrary.getState();
  let pl = lib.playlists.find((p) => p.id === playlistId);
  if (!pl) {
    return { playlistId, playlistName: '', added: 0, totalRemote: 0, linked: false };
  }

  if (!pl.spotifyPlaylistId) {
    await linkImportedSpotifyPlaylists(remoteList);
    pl = useLibrary.getState().playlists.find((p) => p.id === playlistId);
  }
  if (!pl || !pl.spotifyPlaylistId) {
    return { playlistId, playlistName: pl?.name ?? '', added: 0, totalRemote: 0, linked: false };
  }

  const remoteTracks = await fetchSpotifyTracks(pl.spotifyPlaylistId);
  const existingIds = new Set(pl.tracks.map((t) => t.id));
  const existingExtIds = new Set(pl.tracks.map((t) => t.externalId));
  const existingSigs = new Set(pl.tracks.map(trackSignature));

  const missing: ExternalTrack[] = [];
  for (const ext of remoteTracks) {
    const sp = ext.spotifyTrack;
    if (sp && (existingIds.has(sp.id) || existingExtIds.has(sp.externalId))) continue;
    const sig = externalTrackSig(ext);
    if (sig && existingSigs.has(sig)) continue;
    missing.push(ext);
  }

  let added = 0;
  if (missing.length > 0) {
    // A playlist moved to YouTube gets its new songs there as well.
    const matched = pl.onYouTube
      ? (await moveToYouTube(missing.flatMap((ext) => (ext.spotifyTrack ? [ext.spotifyTrack] : [])))).tracks
      : (await matchAll(provider, missing, () => {}, undefined, 3)).matched;
    const fresh: Track[] = matched.filter((t) => !existingIds.has(t.id) && !existingSigs.has(trackSignature(t)));
    if (fresh.length > 0) {
      added = useLibrary.getState().addToPlaylist(pl.id, fresh);
    }
  }

  useLibrary.getState().updatePlaylist(pl.id, { lastSyncedAt: new Date().toISOString() });
  return {
    playlistId: pl.id,
    playlistName: pl.name,
    added,
    totalRemote: remoteTracks.length,
    linked: true,
  };
}

let syncInFlight = false;

const SNAPSHOTS_KEY = 'larpify.spotify.snapshots';
const LAST_RUN_KEY = 'larpify.spotify.lastAutoSync';
const AUTO_SYNC_INTERVAL = 30 * 60_000;

function readSnapshots(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(SNAPSHOTS_KEY) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

/** Syncs all imported Spotify playlists (optionally restricted to those with `spotifyAutoSync !== false`). */
export async function syncAllSpotifyPlaylists(
  provider: MusicProvider = currentProvider(),
  opts?: { onlyAutoSync?: boolean; silent?: boolean },
): Promise<{ totalAdded: number; results: PlaylistSyncResult[] }> {
  if (syncInFlight || !isSpotifySignedIn()) {
    return { totalAdded: 0, results: [] };
  }
  syncInFlight = true;
  try {
    const remoteList = await linkImportedSpotifyPlaylists();
    const targets: Playlist[] = useLibrary.getState().playlists.filter((p) => {
      if (p.importedFrom !== 'spotify' || !p.spotifyPlaylistId) return false;
      if (opts?.onlyAutoSync && p.spotifyAutoSync === false) return false;
      return true;
    });

    const results: PlaylistSyncResult[] = [];
    let totalAdded = 0;
    const seen = readSnapshots();
    for (const pl of targets) {
      // Background runs only download playlists that changed on Spotify.
      const snapshot = remoteList.find((r) => r.id === pl.spotifyPlaylistId)?.snapshotId;
      if (opts?.onlyAutoSync && snapshot && seen[pl.id] === snapshot) continue;
      try {
        const res = await syncSingleSpotifyPlaylist(pl.id, provider, remoteList);
        if (snapshot) {
          seen[pl.id] = snapshot;
          localStorage.setItem(SNAPSHOTS_KEY, JSON.stringify(seen));
        }
        results.push(res);
        totalAdded += res.added;
      } catch (err) {
        if (err instanceof SpotifyRateLimitError) throw err;
        /* continue with remaining playlists */
      }
    }

    if (totalAdded > 0) {
      const lang = useSettings.getState().language;
      const updatedNames = results.filter((r) => r.added > 0).map((r) => r.playlistName);
      useUi.getState().toast(
        translate(lang, 'spotifySync.autoAdded', {
          n: totalAdded,
          playlists: updatedNames.slice(0, 2).join(', ') + (updatedNames.length > 2 ? ` +${updatedNames.length - 2}` : ''),
        }),
        'success',
      );
    } else if (!opts?.silent) {
      const lang = useSettings.getState().language;
      useUi.getState().toast(translate(lang, 'spotifySync.upToDate'), 'info');
    }

    return { totalAdded, results };
  } finally {
    syncInFlight = false;
  }
}

/**
 * Starts background Spotify playlist auto-sync: at most once every 30 minutes
 * (also across restarts) while signed in and visible, to stay under Spotify's
 * request limit.
 */
export function startSpotifyAutoSync(): () => void {
  const run = () => {
    if (document.hidden || !isSpotifySignedIn() || spotifyCooldownUntil()) return;
    if (Date.now() - (Number(localStorage.getItem(LAST_RUN_KEY)) || 0) < AUTO_SYNC_INTERVAL) return;
    const hasImported = useLibrary.getState().playlists.some(
      (p) => p.importedFrom === 'spotify' && p.spotifyAutoSync !== false,
    );
    if (!hasImported) return;
    localStorage.setItem(LAST_RUN_KEY, String(Date.now()));
    void syncAllSpotifyPlaylists(currentProvider(), { onlyAutoSync: true, silent: true }).catch(() => {});
  };

  const initialTimer = window.setTimeout(run, 15_000);
  const interval = window.setInterval(run, 5 * 60_000);
  window.addEventListener('focus', run);

  return () => {
    window.clearTimeout(initialTimer);
    window.clearInterval(interval);
    window.removeEventListener('focus', run);
  };
}
