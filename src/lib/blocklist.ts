/** "Don't play this": songs and artists the automatic picks pass over. */
import type { Track } from '@/core/types';
import { useSettings } from '@/stores/settings';

export interface BlockedTrack { id: string; title: string; artist: string }

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function isBlocked(track: Track): boolean {
  const { blockedTracks, blockedArtists } = useSettings.getState();
  return (
    blockedTracks.some((b) => b.id === track.id) ||
    track.artists.some((a) => blockedArtists.some((name) => same(name, a.name)))
  );
}

export function blockTrack(track: Track): void {
  const s = useSettings.getState();
  if (s.blockedTracks.some((b) => b.id === track.id)) return;
  s.set({ blockedTracks: [...s.blockedTracks, { id: track.id, title: track.title, artist: track.artists[0]?.name ?? '' }] });
}

export function blockArtist(name: string): void {
  const s = useSettings.getState();
  if (!name.trim() || s.blockedArtists.some((n) => same(n, name))) return;
  s.set({ blockedArtists: [...s.blockedArtists, name.trim()] });
}
