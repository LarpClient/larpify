import type { Track } from '@/core/types';

/**
 * A YouTube or Spotify song carrying a SoundCloud source is a stand-in made by
 * "SoundCloud only". This gives back the song as it was, or the same object.
 */
export function originalTrack(track: Track): Track {
  if (track.source.kind !== 'soundcloud') return track;
  if (track.provider === 'ytmusic' || track.provider === 'youtube-data') return { ...track, source: { kind: 'youtube', videoId: track.externalId } };
  if (track.provider === 'spotify') return { ...track, source: { kind: 'spotify', uri: `spotify:track:${track.externalId}` } };
  return track;
}
