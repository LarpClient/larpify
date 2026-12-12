/**
 * iPhone option: play the SoundCloud upload of a song instead of its YouTube
 * video, because only that keeps going once the app is off the screen.
 */
import type { PlaybackSource, Track } from '@/core/types';
import { scoreCandidate } from '@/services/spotifyImport';
import { searchSoundCloudTracks } from '@/services/soundcloud';
import { artistNames } from '@/lib/utils';

/** Stricter than playlist import: playing the wrong song is worse than using YouTube. */
const MIN_SCORE = 0.7;
const cache = new Map<string, PlaybackSource | null>();

export async function findOnSoundCloud(track: Track, search = searchSoundCloudTracks): Promise<PlaybackSource | null> {
  const known = cache.get(track.id);
  if (known !== undefined) return known;
  const wanted = {
    title: track.title,
    artists: track.artists.map((a) => a.name),
    durationMs: track.durationSec ? track.durationSec * 1000 : undefined,
  };
  try {
    const hits = await search(`${artistNames(track.artists)} ${track.title}`.trim(), 8);
    const best = hits.map((hit) => ({ hit, score: scoreCandidate(wanted, hit) })).sort((a, b) => b.score - a.score)[0];
    const source = best && best.score >= MIN_SCORE ? best.hit.source : null;
    if (cache.size > 250) cache.delete(cache.keys().next().value!);
    cache.set(track.id, source);
    return source;
  } catch {
    return null; // offline or SoundCloud unavailable: try again next time
  }
}
