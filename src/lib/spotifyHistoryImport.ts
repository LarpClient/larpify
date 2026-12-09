import type { HistoryEntry, Playlist, Track } from '@/core/types';
import type { LikedTrack } from '@/stores/library';
import { trackSignature } from './blend';
import { normalizeText, uid } from './utils';

const MIN_PLAY_MS = 10_000;

interface SpotifyAccountHistoryRow {
  endTime?: string;
  artistName?: string;
  trackName?: string;
  msPlayed?: number;
}

interface SpotifyExtendedHistoryRow {
  ts?: string;
  ms_played?: number;
  master_metadata_track_name?: string | null;
  master_metadata_album_artist_name?: string | null;
  master_metadata_album_album_name?: string | null;
  spotify_track_uri?: string | null;
}

function parsePlayedAt(raw: string | undefined): string {
  if (!raw) return new Date().toISOString();
  // Account data uses "2025-11-01 18:42" (UTC without T/Z)
  const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(raw)
    ? `${raw.replace(' ', 'T')}:00Z`
    : raw;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : new Date().toISOString();
}

/**
 * Parses Spotify GDPR Streaming History JSON files — supports BOTH:
 * 1. Extended Streaming History (`Streaming_History_Audio_*.json`) with `spotify_track_uri`, `ts`, `ms_played`
 * 2. Account Data (`StreamingHistory_music_*.json`) with `endTime`, `artistName`, `trackName`, `msPlayed`
 *
 * When `existingLib` is provided, tracks without a URI are automatically linked to matching
 * playable tracks already in the user's liked songs or playlists.
 */
export function parseSpotifyHistoryJson(
  jsonText: string,
  existingLib?: { liked: LikedTrack[]; playlists: Playlist[] },
): { entries: HistoryEntry[]; skipped: number } {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid JSON file');
  }
  if (!Array.isArray(raw)) {
    throw new Error('Expected a JSON array of Spotify streaming history entries');
  }

  // Build quick lookup from existing library so Account Data rows become playable whenever possible
  const libIndex = new Map<string, Track>();
  if (existingLib) {
    for (const l of existingLib.liked) {
      if (l?.track) libIndex.set(trackSignature(l.track), l.track);
    }
    for (const pl of existingLib.playlists) {
      for (const t of pl.tracks) {
        const sig = trackSignature(t);
        if (!libIndex.has(sig)) libIndex.set(sig, t);
      }
    }
  }

  const entries: HistoryEntry[] = [];
  let skipped = 0;

  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      skipped++;
      continue;
    }
    const ext = item as SpotifyExtendedHistoryRow;
    const acc = item as SpotifyAccountHistoryRow;

    const isExtended = 'master_metadata_track_name' in ext || 'spotify_track_uri' in ext || 'ms_played' in ext;
    const title = (isExtended ? ext.master_metadata_track_name : acc.trackName)?.trim() ?? '';
    const artist = (isExtended ? ext.master_metadata_album_artist_name : acc.artistName)?.trim() ?? '';
    const album = isExtended ? ext.master_metadata_album_album_name?.trim() || undefined : undefined;
    const msPlayed = Number(isExtended ? ext.ms_played : acc.msPlayed) || 0;
    const playedAt = parsePlayedAt(isExtended ? ext.ts : acc.endTime);

    if (!title || !artist || msPlayed < MIN_PLAY_MS) {
      skipped++;
      continue;
    }

    const uri = isExtended && typeof ext.spotify_track_uri === 'string' && ext.spotify_track_uri.startsWith('spotify:track:')
      ? ext.spotify_track_uri
      : '';
    const spotifyId = uri ? uri.slice('spotify:track:'.length) : '';

    const sig = `${normalizeText(artist)}::${normalizeText(title)}`;
    const matchedFromLib = libIndex.get(sig);

    const track: Track = spotifyId
      ? {
          id: `spotify:${spotifyId}`,
          provider: 'spotify',
          externalId: spotifyId,
          title,
          artists: [{ name: artist }],
          album: album ? { name: album } : matchedFromLib?.album,
          artwork: matchedFromLib?.artwork,
          durationSec: matchedFromLib?.durationSec,
          source: { kind: 'spotify', uri },
        }
      : matchedFromLib
        ? { ...matchedFromLib }
        : {
            id: `sp-hist:${sig}`,
            provider: 'spotify',
            externalId: sig,
            title,
            artists: [{ name: artist }],
            album: album ? { name: album } : undefined,
            source: { kind: 'spotify', uri: '' },
          };

    entries.push({
      id: uid(),
      track,
      playedAt,
      msPlayed: Math.round(msPlayed),
    });
  }

  return { entries, skipped };
}
