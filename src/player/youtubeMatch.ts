/**
 * Finds the YouTube upload of a song known by name (a Spotify song played from YouTube).
 * The title and the artist have to fit; playing nothing is better than playing another song.
 */
import type { Track } from '@/core/types';

/** Uploads that are not the song itself, unless the wanted song is one of these. */
const VARIANTS = ['instrumental', 'instrumentalny', 'karaoke', 'remix', 'rmx', 'sped', 'slowed', 'reverb', 'nightcore', 'cover', 'live', 'koncert', 'acapella', 'acappella', '8d', 'boosted', 'mashup', 'blend', 'bootleg', 'pitched', 'demo', 'snippet', 'hour', 'loop', 'reaction', 'tutorial'];
/** Words uploads add around a title without changing what it is. */
const FILLER = new Set(['feat', 'ft', 'prod', 'by', 'x', 'and', 'i', 'official', 'oficjalny', 'audio', 'video', 'teledysk', 'clip', 'music', 'lyrics', 'lyric', 'visualizer', 'hq', 'hd', '4k', 'mv', 'explicit', 'clean', 'version', 'full', 'the']);
/** Good enough to stop searching: title, main artist and length all fit. */
const SURE = 8;

const words = (text: string): string[] =>
  text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** The title without "(feat. …)", "[…]" and Spotify's "- Radio Edit" kind of tails. */
export const bareTitle = (title: string): string =>
  title.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s[-–—]\s.*\b(remaster(ed)?|radio edit|single version|album version|mono|stereo)\b.*$/i, ' ').replace(/\s+/g, ' ').trim();

export type HitKind = 'song' | 'video';

/** How well an upload fits, or null when it is not the song. */
export function scoreYouTube(wanted: Track, hit: Track, kind: HitKind): number | null {
  const title = words(bareTitle(wanted.title) || wanted.title);
  const hitTitle = words(hit.title);
  const uploader = words(hit.artists.map((a) => a.name).join(' '));
  const album = words(hit.album?.name ?? '');
  if (!title.length) return null;

  const found = title.filter((w) => hitTitle.includes(w)).length / title.length;
  // A long title may lose a word on the way; a short one may not.
  if (found < 1 && !(title.length >= 4 && found >= 0.75)) return null;

  const asked = words(`${wanted.title} ${wanted.album?.name ?? ''}`);
  if (VARIANTS.some((v) => (hitTitle.includes(v) || album.includes(v)) && !asked.includes(v))) return null;

  const names = wanted.artists.map((a) => words(a.name)).filter((n) => n.length);
  const inUploader = (name: string[]) => name.every((w) => uploader.includes(w)) || uploader.join('').includes(name.join(''));
  const byMain = !!names[0] && inUploader(names[0]);
  const named = byMain || names.some((name) => inUploader(name) || name.every((w) => hitTitle.includes(w)));
  if (names.length && !named) return null;

  const gap = wanted.durationSec && hit.durationSec ? Math.abs(wanted.durationSec - hit.durationSec) : null;
  // A music video may open with a scene, but not for this long.
  if (gap !== null && gap > 45) return null;

  const credited = names.flat();
  const extra = words(bareTitle(hit.title)).filter((w) => !title.includes(w) && !credited.includes(w) && !uploader.includes(w) && !FILLER.has(w));
  const sameAlbum = !!wanted.album?.name && album.join(' ') === words(wanted.album.name).join(' ');

  return found * 4
    + (byMain ? 2 : 1)
    + (gap === null ? 0 : gap <= 2 ? 3 : gap <= 5 ? 2 : gap <= 12 ? 1 : -gap / 15)
    - Math.min(extra.length, 5) * 0.4
    + (sameAlbum ? 1.5 : 0)
    + (kind === 'song' ? 0.5 : 0);
}

export interface YouTubeSearch {
  searchTracks(query: string, limit?: number): Promise<Track[]>;
  searchVideos(query: string): Promise<Track[]>;
  searchYouTube(query: string): Promise<Track[]>;
}

/** The video to play for this song, or null when none fits. Throws when nothing could be searched. */
export async function findOnYouTube(wanted: Track, search: YouTubeSearch): Promise<string | null> {
  const title = bareTitle(wanted.title) || wanted.title;
  const main = wanted.artists[0]?.name ?? '';
  const everyone = wanted.artists.map((a) => a.name).join(' ');
  // From the most likely place to the widest; later ones run only while nothing sure was found.
  const rounds: Array<[HitKind, () => Promise<Track[]>]> = [
    ['song', () => search.searchTracks(`${main} ${title}`.trim(), 12)],
    ['song', () => search.searchTracks(`${everyone} ${title}`.trim(), 12)],
    ['video', () => search.searchVideos(`${main} ${title}`.trim())],
    ['video', () => search.searchYouTube(`${main} ${title}`.trim())],
    ['song', () => search.searchTracks(title, 20)],
  ];
  let best: { id: string; score: number } | null = null;
  let failed = 0;
  for (const [kind, run] of rounds) {
    const hits = await run().catch(() => {
      failed++;
      return [] as Track[];
    });
    for (const hit of hits.slice(0, 20)) {
      if (hit.source.kind !== 'youtube') continue;
      const score = scoreYouTube(wanted, hit, kind);
      if (score !== null && (!best || score > best.score)) best = { id: hit.source.videoId, score };
    }
    if (best && best.score >= SURE) break;
  }
  if (!best && failed === rounds.length) throw new Error('YouTube search failed');
  return best?.id ?? null;
}
