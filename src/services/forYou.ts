/**
 * "For you": mixes, new songs and artists worked out from the listening history.
 * The catalog is YouTube Music's (its radio and "fans also like" are free to ask),
 * whatever source is selected. Built once a day and kept.
 */
import { create } from 'zustand';
import type { Artist, HistoryEntry, Track } from '@/core/types';
import { isBlocked } from '@/lib/blocklist';
import { favourites, forgotten, listening, mixed, seeded, shuffled, songKey, unheard, type Favourite } from '@/lib/forYou';
import { normalizeArtistName } from '@/lib/artistLibrary';
import { findOnYouTube } from '@/player/youtubeMatch';
import { getProvider } from '@/providers/registry';
import type { YtMusicProvider } from '@/providers/ytmusic/YtMusicProvider';
import { useLibrary } from '@/stores/library';
import { useSettings } from '@/stores/settings';

export interface Mix { id: string; lead: string; others: string[]; tracks: Track[] }
export interface ForYou {
  day: string;
  mixes: Mix[];
  /** Never heard. */
  discover: Track[];
  /** Heard before, not lately. */
  forgotten: Track[];
  artists: Artist[];
}

/** Fewer songs than this say too little about anyone. */
export const ENOUGH = 5;
const KEY = 'larpify.forYou';
const MIXES = 4;

export type Catalog = Pick<YtMusicProvider, 'search' | 'getArtist' | 'getRadio' | 'searchTracks' | 'searchVideos' | 'searchYouTube'>;

const nothing = <T>(value: T) => () => value;

/** The radio only starts from a YouTube video, so other songs are looked up there first. */
async function radioFor(catalog: Catalog, seed: Track): Promise<Track[]> {
  const videoId = seed.source.kind === 'youtube' ? seed.source.videoId : await findOnYouTube(seed, catalog).catch(nothing(null));
  if (!videoId) return [];
  return catalog.getRadio({ ...seed, externalId: videoId, source: { kind: 'youtube', videoId } }).catch(nothing([] as Track[]));
}

async function artistPage(catalog: Catalog, name: string) {
  const found = await catalog.search(name, 'artists').catch(nothing(null));
  const wanted = normalizeArtistName(name);
  const artist = found?.artists.find((a) => normalizeArtistName(a.name) === wanted);
  return artist ? catalog.getArtist(artist.id).catch(nothing(null)) : null;
}

export async function buildForYou(history: HistoryEntry[], liked: Track[], catalog: Catalog, day: string, now = Date.now()): Promise<ForYou | null> {
  const known = listening(history, liked, now);
  if (known.length < ENOUGH) return null;
  const heard = new Set(known.map((k) => k.key));
  const random = seeded(day);
  const top: Favourite[] = favourites(known).slice(0, MIXES + 2);

  const looked = await Promise.all(top.map(async (artist, i) => {
    // A different favourite song seeds the radio each day.
    const seed = shuffled(artist.songs.slice(0, 5), random)[0]!.track;
    const [radio, page] = await Promise.all([radioFor(catalog, seed), i < MIXES ? artistPage(catalog, artist.name) : Promise.resolve(null)]);
    return { artist, radio, page };
  }));

  const mixes: Mix[] = [];
  const used = new Set<string>();
  for (const { artist, radio, page } of looked.slice(0, MIXES)) {
    const familiar = shuffled(artist.songs.slice(0, 20).map((k) => k.track), random);
    // Their own songs not heard yet come before what the radio adds.
    const own = unheard(shuffled(page?.topTracks ?? [], random), heard, 6, 6, isBlocked);
    const near = unheard([...own, ...shuffled(radio, random)], new Set([...heard, ...used]), 18, 3, isBlocked);
    // One known artist is padded with neighbours from the radio, so a mix is more than two songs on repeat.
    const others = [...new Set(near.map((t) => t.artists[0]?.name ?? '').filter((n) => n && normalizeArtistName(n) !== normalizeArtistName(artist.name)))];
    const tracks = mixed(familiar, near, 30);
    if (tracks.length < ENOUGH) continue;
    near.forEach((t) => used.add(songKey(t)));
    mixes.push({ id: `mix-${mixes.length + 1}`, lead: artist.name, others: others.slice(0, 3), tracks });
  }

  const discover = unheard(shuffled(looked.flatMap((l) => l.radio), random), new Set([...heard, ...used]), 30, 2, isBlocked);

  const mine = new Set(favourites(known).map((a) => normalizeArtistName(a.name)));
  const seen = new Set<string>();
  const artists = shuffled(looked.flatMap((l) => l.page?.related ?? []), random)
    .filter((a) => {
      const name = normalizeArtistName(a.name);
      if (!a.id || mine.has(name) || seen.has(name)) return false;
      seen.add(name);
      return true;
    })
    .slice(0, 16);

  return { day, mixes, discover, forgotten: forgotten(known, now), artists };
}

const today = () => new Date().toISOString().slice(0, 10);

function saved(): ForYou | null {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) ?? 'null') as ForYou | null;
    return data && Array.isArray(data.mixes) ? data : null;
  } catch {
    return null;
  }
}

export const useForYou = create<{ data: ForYou | null; loading: boolean; refresh: (again?: boolean) => Promise<void> }>()((set, get) => ({
  data: typeof localStorage === 'undefined' ? null : saved(),
  loading: false,
  /** Builds today's recommendations if there are none yet; `again` makes new ones regardless. */
  async refresh(again = false) {
    const { data, loading } = get();
    if (loading || (!again && data?.day === today())) return;
    const { history, liked } = useLibrary.getState();
    set({ loading: true });
    try {
      const s = useSettings.getState();
      const catalog = getProvider({ id: 'ytmusic', region: s.region, lang: s.language }) as YtMusicProvider;
      // "Refresh" shakes the order, so it does not hand the same list back.
      const built = await buildForYou(history, liked.map((l) => l.track), catalog, again ? `${today()}-${Date.now()}` : today());
      // Offline everything new comes back empty: keep what there was and try again later.
      if (built && (built.discover.length || built.artists.length || !data)) {
        const next = { ...built, day: today() };
        set({ data: next });
        try {
          localStorage.setItem(KEY, JSON.stringify(next));
        } catch { /* no room: it is rebuilt next time */ }
      }
    } finally {
      set({ loading: false });
    }
  },
}));
