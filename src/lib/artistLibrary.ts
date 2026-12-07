import type { Album, ArtistRef, Track } from '@/core/types';
import type { LikedTrack, SavedAlbum } from '@/stores/library';

export interface ArtistMatcher {
  routeId?: string;
  resolvedId?: string;
  name?: string;
}

const TOPIC_SUFFIX = /\s*-\s*topic$/i;
const COLLAB_SPLIT = /\s*(?:,|;|\b(?:featuring|feat\.?|ft\.?)(?=\s))\s*/i;

/** Normalizes an artist display name for cross-provider matching. */
export function normalizeArtistName(name: string): string {
  return name.trim().replace(TOPIC_SUFFIX, '').replace(/\s+/g, ' ').toLowerCase();
}

function refMatchesArtist(ref: ArtistRef, ids: Set<string>, targetName: string): boolean {
  if (ref.id && ids.has(ref.id)) return true;
  if (!targetName || !ref.name) return false;
  const norm = normalizeArtistName(ref.name);
  if (!norm) return false;
  if (norm === targetName) return true;
  if (COLLAB_SPLIT.test(norm)) {
    const parts = norm.split(COLLAB_SPLIT);
    for (const part of parts) {
      if (part.trim() === targetName) return true;
    }
  }
  return false;
}

/** Returns true when any ArtistRef in `artists` matches the given artist (by ID or normalized name). */
export function matchesArtistRefs(artists: ArtistRef[], matcher: ArtistMatcher): boolean {
  const ids = new Set<string>();
  if (matcher.routeId) ids.add(matcher.routeId);
  if (matcher.resolvedId) ids.add(matcher.resolvedId);
  const targetName = matcher.name ? normalizeArtistName(matcher.name) : '';
  if (!ids.size && !targetName) return false;
  return artists.some((a) => refMatchesArtist(a, ids, targetName));
}

/** Filters tracks belonging to an artist (works across YouTube Music, Spotify, and local files). */
export function filterArtistTracks(tracks: Track[], matcher: ArtistMatcher): Track[] {
  const ids = new Set<string>();
  if (matcher.routeId) ids.add(matcher.routeId);
  if (matcher.resolvedId) ids.add(matcher.resolvedId);
  const targetName = matcher.name ? normalizeArtistName(matcher.name) : '';
  if (!ids.size && !targetName) return [];
  return tracks.filter((tr) => tr.artists.some((a) => refMatchesArtist(a, ids, targetName)));
}

/** Returns liked tracks belonging to an artist in the user's liked order. */
export function filterArtistLikedTracks(liked: LikedTrack[], matcher: ArtistMatcher): Track[] {
  const ids = new Set<string>();
  if (matcher.routeId) ids.add(matcher.routeId);
  if (matcher.resolvedId) ids.add(matcher.resolvedId);
  const targetName = matcher.name ? normalizeArtistName(matcher.name) : '';
  if (!ids.size && !targetName) return [];
  const out: Track[] = [];
  for (const entry of liked) {
    if (entry.track.artists.some((a) => refMatchesArtist(a, ids, targetName))) {
      out.push(entry.track);
    }
  }
  return out;
}

/** Returns saved albums/releases belonging to an artist in the user's saved order. */
export function filterArtistSavedAlbums(albums: SavedAlbum[], matcher: ArtistMatcher): Album[] {
  const ids = new Set<string>();
  if (matcher.routeId) ids.add(matcher.routeId);
  if (matcher.resolvedId) ids.add(matcher.resolvedId);
  const targetName = matcher.name ? normalizeArtistName(matcher.name) : '';
  if (!ids.size && !targetName) return [];
  const out: Album[] = [];
  for (const entry of albums) {
    if (entry.album.artists.some((a) => refMatchesArtist(a, ids, targetName))) {
      out.push(entry.album);
    }
  }
  return out;
}

/** Plural category matching Polish (1 / 2-4 / 5+) and English (1 / other). */
export function pluralCategory(n: number): 'One' | 'Few' | 'Many' {
  const abs = Math.abs(Math.trunc(n));
  if (abs === 1) return 'One';
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'Few';
  return 'Many';
}
