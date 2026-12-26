/* eslint-disable @typescript-eslint/no-explicit-any */
import type {
  Album, ArtistPage, RemotePlaylist, SearchFilter, SearchResults, Shelf, Track, MediaItem, Artist,
} from '@/core/types';
import type { MusicProvider, ProviderCapabilities } from '../types';
import { ProviderError } from '../types';
import { getMetadataFetch } from '../http';
import { TtlCache, RateLimiter, withRetry } from '@/lib/cache';
import { compact, collectNodes, nodeText, thumb, toAlbum, toArtist, toMediaItem, toPlaylist, toTrack } from './mappers';

type Innertube = any;

/**
 * YouTube Music catalog via YouTube.js (InnerTube, the private API used by
 * music.youtube.com). Metadata only: `retrieve_player: false` means YouTube.js
 * never downloads the JS player, so stream deciphering is impossible by
 * design. Audio/video is played exclusively through the official IFrame API.
 *
 * ⚠ InnerTube is unofficial and undocumented. It can change without notice
 * and its use is not covered by YouTube API Services Terms. See
 * docs/INTEGRATION.md for the risk analysis and the official alternative.
 */
export class YtMusicProvider implements MusicProvider {
  readonly id = 'ytmusic' as const;
  readonly displayName = 'YouTube Music';
  readonly official = false;
  readonly capabilities: ProviderCapabilities = {
    albums: true, artists: true, discography: true, radio: true, homeFeed: true,
    charts: true, suggestions: true, plainLyrics: true, remotePlaylists: true,
  };

  private yt: Innertube | null = null;
  private initPromise: Promise<void> | null = null;
  private cache = new TtlCache<unknown>(5 * 60 * 1000, 40);
  private limiter = new RateLimiter(8, 1000);

  constructor(private opts: { lang?: string; location?: string } = {}) {}

  init(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const [{ Innertube }, fetchImpl] = await Promise.all([import('youtubei.js/web'), getMetadataFetch()]);
        this.yt = await withRetry(() =>
          Innertube.create({
            retrieve_player: false,
            generate_session_locally: true,
            lang: this.opts.lang ?? 'en',
            location: this.opts.location ?? 'US',
            fetch: fetchImpl,
          }),
        );
      })().catch((err) => {
        this.initPromise = null;
        throw new ProviderError('Nie można połączyć się z YouTube Music', 'network', err);
      });
    }
    return this.initPromise;
  }

  private async call<T>(key: string, fn: (yt: Innertube) => Promise<T>): Promise<T> {
    await this.init();
    return this.cache.wrap(key, async () => {
      await this.limiter.acquire();
      try {
        return await withRetry(() => fn(this.yt), 1);
      } catch (err) {
        throw wrapError(err);
      }
    }) as Promise<T>;
  }

  async search(query: string, filter: SearchFilter = 'all'): Promise<SearchResults> {
    const q = query.trim();
    if (!q) return { tracks: [], albums: [], artists: [], playlists: [] };
    if (filter !== 'all') {
      const type = ({ tracks: 'song', albums: 'album', artists: 'artist', playlists: 'playlist' } as const)[filter];
      const items = await this.call(`search:${type}:${q}`, async (yt) => {
        const res = await yt.music.search(q, { type });
        return compact(collectNodes(res.contents, ['MusicResponsiveListItem']).map(toMediaItem));
      });
      return bucket(items);
    }
    return this.call(`search:all:${q}`, async (yt) => {
      const res = await yt.music.search(q);
      const card = collectNodes(res.contents, ['MusicCardShelf'])[0];
      let top: MediaItem | undefined;
      if (card) {
        const n = card;
        const endpoint = n.title?.endpoint?.payload ?? n.on_tap?.payload;
        const browseId: string | undefined = endpoint?.browseId;
        const videoId: string | undefined = endpoint?.videoId;
        const title = nodeText(n.title) ?? '';
        if (videoId) {
          const t = toTrack({ ...n, video_id: videoId, title, artists: undefined, author: nodeText(n.subtitle)?.split('•')[1]?.trim() });
          if (t) top = { type: 'track', item: t };
        } else if (browseId?.startsWith('UC')) {
          top = { type: 'artist', item: { id: browseId, provider: 'ytmusic', name: title, artwork: thumb(n, 400), subtitle: nodeText(n.subtitle) } };
        } else if (browseId?.startsWith('MPRE')) {
          const a = toAlbum({ ...n, id: browseId, title });
          if (a) top = { type: 'album', item: a };
        }
      }
      const items = compact(collectNodes(res.contents, ['MusicResponsiveListItem']).map(toMediaItem));
      return { ...bucket(items), top };
    });
  }

  async searchTracks(query: string, limit = 20): Promise<Track[]> {
    const res = await this.search(query, 'tracks');
    return res.tracks.slice(0, limit);
  }

  /** Song search results with their "plays" column. */
  async songHits(query: string): Promise<Array<{ title: string; artists: string; plays: string | null }>> {
    return this.call(`plays:${query}`, async (yt) => {
      const res = await yt.music.search(query, { type: 'song' });
      return collectNodes(res.contents, ['MusicResponsiveListItem']).map((n: any) => {
        const columns: string[] = (n.flex_columns ?? []).map((c: any) => String(c?.title?.toString?.() ?? ''));
        const plays = columns.map((c) => /^([\d.,]+\s?[KMB]?)\s+plays$/i.exec(c)?.[1]).find(Boolean) ?? null;
        const artists = (n.artists ?? n.authors ?? []).map((a: any) => a.name).join(', ');
        return { title: String(n.title ?? n.name ?? ''), artists, plays };
      });
    });
  }

  /** Searches music videos — used as a fallback when a song blocks embedding. */
  async searchVideos(query: string): Promise<Track[]> {
    return this.call(`search:video:${query}`, async (yt) => {
      const res = await yt.music.search(query, { type: 'video' });
      return compact(collectNodes(res.contents, ['MusicResponsiveListItem']).map((n: any) => toTrack(n)));
    });
  }

  /**
   * Searches regular YouTube (www.youtube.com) for videos, mixes, blends,
   * remixes, and channels that don't exist in YouTube Music's official catalog.
   */
  async searchYouTube(query: string): Promise<Track[]> {
    const q = query.trim();
    if (!q) return [];
    const videos = await this.call(`search:ytweb:${q}`, async (yt) => {
      const res = await yt.search(q, { type: 'video' });
      const raw: any[] = res.videos ?? res.results ?? [];
      const seen = new Set<string>();
      const out: Track[] = [];
      for (const v of raw) {
        const id: string | undefined = typeof v?.id === 'string' ? v.id : v?.video_id;
        if (!id || id.length !== 11 || seen.has(id)) continue;
        // Skip live streams without duration if marked live
        if (v?.is_live) continue;
        const title = nodeText(v?.title);
        if (!title) continue;
        seen.add(id);
        const authorName = nodeText(v?.author?.name) ?? (typeof v?.author?.name === 'string' ? v.author.name : undefined) ?? 'YouTube';
        const authorId = typeof v?.author?.id === 'string' ? v.author.id : undefined;
        const durationSec = typeof v?.duration?.seconds === 'number' && v.duration.seconds > 0
          ? v.duration.seconds
          : undefined;
        const artwork =
          v?.best_thumbnail?.url ??
          v?.thumbnails?.[0]?.url ??
          `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
        out.push({
          id: `ytmusic:${id}`,
          provider: 'ytmusic',
          externalId: id,
          title,
          artists: [{ id: authorId, name: authorName }],
          durationSec,
          artwork,
          format: 'YouTube',
          source: { kind: 'youtube', videoId: id, pinSource: true },
        });
      }
      return out;
    }).catch(() => [] as Track[]);

    if (videos.length > 0) return videos;
    const fallback = await this.searchVideos(q).catch(() => [] as Track[]);
    return fallback.map((tr) =>
      tr.source.kind === 'youtube'
        ? { ...tr, format: tr.format ?? 'YouTube', source: { ...tr.source, pinSource: true } }
        : tr,
    );
  }

  async suggestions(query: string): Promise<string[]> {
    const q = query.trim();
    if (!q) return [];
    return this.call(`sugg:${q}`, async (yt) => {
      const sections = await yt.music.getSearchSuggestions(q);
      const out: string[] = [];
      for (const s of sections ?? []) for (const c of s.contents ?? []) {
        const t = nodeText(c.suggestion);
        if (t) out.push(t);
      }
      return out.slice(0, 8);
    });
  }

  async getAlbum(id: string): Promise<Album> {
    return this.call(`album:${id}`, async (yt) => {
      const res = await yt.music.getAlbum(id);
      const h = res.header ?? {};
      const artists = compact<{ id?: string; name: string }>(
        (h.strapline_text_one?.runs ?? []).map((r: any) => (r.text?.trim() && r.text.trim() !== '•' && r.text.trim() !== '&' && r.text.trim() !== ',' ? { id: r.endpoint?.payload?.browseId, name: r.text.trim() } : null)),
      );
      if (!artists.length && h.author?.name) artists.push({ id: h.author.channel_id, name: h.author.name });
      const artwork = thumb(h);
      const title = nodeText(h.title) ?? 'Album';
      const subtitle = nodeText(h.subtitle);
      const tracks = compact<Track>(
        (res.contents ?? []).map((n: any) =>
          toTrack(n, { artists, artwork, album: { id, name: title } }),
        ),
      ).map((t) => ({ ...t, artwork, album: { id, name: title }, artists: t.artists.length ? t.artists : artists }));
      return {
        id, provider: 'ytmusic' as const, title, artists, artwork, subtitle,
        kind: subtitle?.split('•')[0]?.trim(),
        year: subtitle?.match(/\b(19|20)\d{2}\b/)?.[0],
        tracks,
      };
    });
  }

  async getArtist(id: string): Promise<ArtistPage> {
    return this.call(`artist:${id}`, async (yt) => {
      const res = await yt.music.getArtist(id);
      const h = res.header ?? {};
      const artist: Artist = { id, provider: 'ytmusic', name: nodeText(h.title) ?? '', artwork: thumb(h, 1200), subtitle: nodeText(h.subtitle) };
      const page: ArtistPage = { artist, description: nodeText(h.description), topTracks: [], albums: [], singles: [], related: [], playlists: [] };
      for (const section of res.sections ?? []) {
        const title = (nodeText(section.header?.title) ?? nodeText(section.title) ?? '').toLowerCase();
        const items: any[] = section.contents ?? [];
        if (section.type === 'MusicShelf') {
          page.topTracks = compact(items.map((n) => toTrack(n)));
        // Section names follow the app's language, and the Polish name for singles contains "album".
        } else if (/single|\bep\b|\beps\b/.test(title)) {
          page.singles = compact(items.map(toAlbum));
        } else if (/album/.test(title)) {
          page.albums = compact(items.map(toAlbum));
          const more = section.header?.more_content?.endpoint?.payload;
          if (more?.browseId) page.discographyRef = JSON.stringify({ browseId: more.browseId, params: more.params });
        } else if (/like|similar|fan|spodoba/.test(title)) {
          page.related = compact(items.map(toArtist));
        } else if (/playlist/.test(title)) {
          page.playlists = compact(items.map(toPlaylist));
        }
      }
      // Fill missing artist names on album cards.
      const self = [{ id, name: artist.name }];
      page.albums = page.albums.map((a) => (a.artists.length ? a : { ...a, artists: self }));
      page.singles = page.singles.map((a) => (a.artists.length ? a : { ...a, artists: self }));
      return page;
    });
  }

  async getDiscography(ref: string): Promise<Album[]> {
    const { browseId, params } = JSON.parse(ref) as { browseId: string; params?: string };
    return this.call(`disco:${ref}`, async (yt) => {
      const res = await yt.actions.execute('/browse', { client: 'YTMUSIC', browseId, params, parse: true });
      return compact(collectNodes(res, ['MusicTwoRowItem']).map(toAlbum));
    });
  }

  async getPlaylist(id: string): Promise<RemotePlaylist> {
    return this.call(`pl:${id}`, async (yt) => {
      const res = await yt.music.getPlaylist(id);
      const h = res.header ?? {};
      const tracks = compact<Track>((res.items ?? res.contents ?? []).map((n: any) => toTrack(n)));
      return { id, provider: 'ytmusic' as const, title: nodeText(h.title) ?? 'Playlist', subtitle: nodeText(h.subtitle), artwork: thumb(h), tracks };
    });
  }

  /** Every track of a playlist, for import: getPlaylist only returns the first page. */
  async importPlaylist(id: string, onProgress?: (count: number) => void): Promise<RemotePlaylist> {
    return this.call(`import:${id}:${Date.now()}`, async (yt) => {
      let page: any = await yt.music.getPlaylist(id);
      const h = page.header ?? {};
      const tracks: Track[] = [];
      for (let pages = 0; pages < 100 && page; pages++) {
        tracks.push(...compact<Track>((page.items ?? page.contents ?? []).map((n: any) => toTrack(n))));
        onProgress?.(tracks.length);
        page = page.has_continuation ? await page.getContinuation() : null;
      }
      return { id, provider: 'ytmusic' as const, title: nodeText(h.title) ?? 'YouTube', subtitle: nodeText(h.subtitle), artwork: thumb(h), tracks };
    });
  }

  async getTrack(videoId: string): Promise<Track | null> {
    return this.call(`track:${videoId}`, async (yt) => {
      // The "up next" panel starts with the requested video, fully described.
      const panel = await yt.music.getUpNext(videoId, false);
      const first = (panel.contents ?? []).map((n: any) => toTrack(n)).find((t: Track | null) => t?.externalId === videoId);
      return first ?? null;
    });
  }

  async getRadio(seed: Track): Promise<Track[]> {
    if (seed.source.kind !== 'youtube') return [];
    const videoId = seed.source.videoId;
    return this.call(`radio:${seed.externalId}`, async (yt) => {
      const panel = await yt.music.getUpNext(videoId, true);
      return compact<Track>((panel.contents ?? []).map((n: any) => toTrack(n))).filter((t) => t.externalId !== seed.externalId);
    });
  }

  async getHomeFeed(): Promise<Shelf[]> {
    return this.call('home', async (yt) => {
      const home = await yt.music.getHomeFeed();
      let sections: any[] = [...(home.sections ?? [])];
      try {
        if (home.has_continuation) {
          const more = await home.getContinuation();
          sections = sections.concat(more.sections ?? []);
        }
      } catch { /* continuation is best-effort */ }
      return shelvesFrom(sections);
    });
  }

  async getCharts(): Promise<Shelf[]> {
    return this.call('explore', async (yt) => {
      const ex = await yt.music.getExplore();
      return shelvesFrom(ex.sections ?? []).filter((s) => !/mood|genre/i.test(s.title));
    });
  }

  async getPlainLyrics(track: Track): Promise<{ text: string; source?: string } | null> {
    if (track.source.kind !== 'youtube') return null;
    const videoId = track.source.videoId;
    try {
      return await this.call(`lyrics:${track.externalId}`, async (yt) => {
        const ly = await yt.music.getLyrics(videoId);
        const t = nodeText(ly?.description);
        return t ? { text: t, source: nodeText(ly?.footer) } : null;
      });
    } catch {
      return null;
    }
  }
}

function shelvesFrom(sections: any[]): Shelf[] {
  return compact<Shelf>(
    sections.map((s, i) => {
      const title = nodeText(s.header?.title) ?? nodeText(s.title);
      const items = compact<MediaItem>((s.contents ?? []).map(toMediaItem));
      return title && items.length ? { id: `${i}-${title}`, title, items } : null;
    }),
  );
}

function bucket(items: MediaItem[]): SearchResults {
  const r: SearchResults = { tracks: [], albums: [], artists: [], playlists: [] };
  const seen = new Set<string>();
  for (const m of items) {
    const key = `${m.type}:${m.item.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (m.type === 'track') r.tracks.push(m.item);
    else if (m.type === 'album') r.albums.push(m.item);
    else if (m.type === 'artist') r.artists.push(m.item);
    else r.playlists.push(m.item);
  }
  return r;
}

function wrapError(err: unknown): ProviderError {
  if (err instanceof ProviderError) return err;
  const msg = String((err as Error)?.message ?? err);
  if (/429/.test(msg)) return new ProviderError('YouTube ogranicza liczbę zapytań. Spróbuj za chwilę.', 'rate_limit', err);
  if (/404|not found/i.test(msg)) return new ProviderError('Nie znaleziono zasobu.', 'not_found', err);
  if (/fetch|network|Failed|ECONN|timeout/i.test(msg)) return new ProviderError('Błąd połączenia z YouTube Music.', 'network', err);
  return new ProviderError('Nieoczekiwana odpowiedź YouTube Music.', 'parse', err);
}
