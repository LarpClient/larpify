/**
 * Phone option "SoundCloud only": play the SoundCloud upload of a YouTube or
 * Spotify song, found by name, because that keeps going once the app is off
 * the screen.
 */
import type { PlaybackSource, Track } from '@/core/types';
import { searchSoundCloudTracks } from '@/services/soundcloud';
import { artistNames, normalizeText } from '@/lib/utils';

/** Uploads that are not the song itself, unless the wanted title asks for them. */
const VARIANTS = ['remix', 'rmx', 'sped', 'slowed', 'reverb', 'nightcore', 'cover', 'live', 'karaoke', 'instrumental', 'acapella', 'mashup', 'blend', 'snippet', 'snipet', 'pitched', 'hour', 'edit', 'bootleg', 'zywo'];
const FILLER = new Set(['feat', 'ft', 'prod', 'by', 'x', 'and', 'i', 'official', 'audio', 'video', 'full', 'version', 'the', 'music', 'lyrics', 'lyric', 'hq', 'hd', 'explicit', 'clean']);

const words = (text: string) => normalizeText(text).replace(/ł/g, 'l').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const bare = (title: string) => title.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ');

/** How well an upload matches, or null when it is clearly something else. */
export function matchUpload(wanted: Track, hit: Track): number | null {
  const title = words(bare(wanted.title));
  const wantedAll = words(wanted.title);
  const hitAll = words(hit.title);
  const uploader = words(hit.artists.map((a) => a.name).join(' '));
  if (!title.length) return null;

  // Every word of the title must be there as a whole word.
  if (!title.every((w) => hitAll.includes(w))) return null;
  if (VARIANTS.some((v) => hitAll.includes(v) && !wantedAll.includes(v))) return null;

  const main = words(wanted.artists[0]?.name ?? '');
  const everyone = wanted.artists.flatMap((a) => words(a.name));
  const byArtist = main.length > 0 && main.every((w) => uploader.includes(w));
  if (main.length && !byArtist && !main.every((w) => hitAll.includes(w))) return null;

  // Words left over after title and artists mean it is a different recording.
  const extra = words(bare(hit.title)).filter((w) => !title.includes(w) && !everyone.includes(w) && !uploader.includes(w) && !FILLER.has(w));
  if (extra.length > 1) return null;

  const length = hit.durationSec ?? 0;
  if (length && length < 45) return null; // previews and snippets
  const gap = wanted.durationSec && length ? Math.abs(wanted.durationSec - length) : null;
  if (gap !== null && gap > 20) return null;

  return (byArtist ? 2 : 0) + (gap === null ? 0 : 1 - gap / 20) - extra.length * 0.5;
}

const cache = new Map<string, PlaybackSource | null>();

/** `null`: the song is not there. `undefined`: the search itself failed. */
export async function findOnSoundCloud(track: Track, search = searchSoundCloudTracks): Promise<PlaybackSource | null | undefined> {
  const known = cache.get(track.id);
  if (known !== undefined) return known;
  const queries = [`${artistNames(track.artists)} ${bare(track.title)}`, `${track.artists[0]?.name ?? ''} ${bare(track.title)}`];
  try {
    let source: PlaybackSource | null = null;
    // A long list of featured artists can bury the song, so retry with just the first.
    for (const query of [...new Set(queries.map((q) => q.replace(/\s+/g, ' ').trim()))]) {
      const ranked = (await search(query, 20))
        .flatMap((hit) => {
          const score = matchUpload(track, hit);
          return score === null ? [] : [{ hit, score }];
        })
        .sort((a, b) => b.score - a.score);
      if (ranked[0]) {
        source = ranked[0].hit.source;
        break;
      }
    }
    if (cache.size > 250) cache.delete(cache.keys().next().value!);
    cache.set(track.id, source);
    return source;
  } catch {
    return undefined; // offline or SoundCloud unavailable: try again next time
  }
}
