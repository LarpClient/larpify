/**
 * Moves Spotify songs over to YouTube: each keeps its name, cover and place in the
 * library, only where it plays from changes. No Spotify account is needed afterwards.
 */
import type { Track } from '@/core/types';
import { findOnYouTube, type YouTubeSearch } from '@/player/youtubeMatch';
import { getProvider } from '@/providers/registry';
import type { YtMusicProvider } from '@/providers/ytmusic/YtMusicProvider';
import { useSettings } from '@/stores/settings';

export const onSpotify = (track: Track): boolean => track.source.kind === 'spotify';

/** The same song, playing from this video. `pinSource` keeps Spotify mode from taking it back. */
export function asYouTube(track: Track, videoId: string): Track {
  return {
    ...track,
    provider: 'ytmusic',
    externalId: videoId,
    // Spotify's artist and album ids open nothing without Spotify; the names are enough.
    artists: track.artists.map((a) => ({ name: a.name })),
    album: track.album ? { name: track.album.name } : undefined,
    source: { kind: 'youtube', videoId, pinSource: true },
  };
}

function youtubeMusic(): YtMusicProvider {
  const s = useSettings.getState();
  return getProvider({ id: 'ytmusic', region: s.region, lang: s.language }) as YtMusicProvider;
}

/** A song not found stays as it was; `missing` counts those. Order is kept. */
export async function moveToYouTube(
  tracks: Track[],
  onProgress: (done: number, total: number) => void = () => {},
  signal?: AbortSignal,
  search: YouTubeSearch = youtubeMusic(),
): Promise<{ tracks: Track[]; moved: number; missing: number }> {
  const out = tracks.slice();
  const todo = tracks.map((track, at) => ({ track, at })).filter(({ track }) => onSpotify(track));
  let next = 0;
  let done = 0;
  let moved = 0;
  const worker = async () => {
    while (next < todo.length && !signal?.aborted) {
      const { track, at } = todo[next++]!;
      const videoId = await findOnYouTube(track, search).catch(() => null);
      if (videoId) {
        out[at] = asYouTube(track, videoId);
        moved++;
      }
      onProgress(++done, todo.length);
    }
  };
  // Four at a time: quicker than one by one, without hammering the search.
  await Promise.all(Array.from({ length: Math.min(4, todo.length) }, worker));
  return { tracks: out, moved, missing: todo.length - moved };
}
