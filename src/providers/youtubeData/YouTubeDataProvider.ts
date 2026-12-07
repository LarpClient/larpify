import type { SearchFilter, SearchResults, Shelf, Track, Artist, RemotePlaylist } from '@/core/types';
import type { MusicProvider, ProviderCapabilities } from '../types';
import { ProviderError } from '../types';
import { TtlCache, RateLimiter } from '@/lib/cache';
import { parseIsoDuration } from '@/lib/utils';

const API = 'https://www.googleapis.com/youtube/v3';

interface YtThumbs { [k: string]: { url: string; width?: number } | undefined }
interface YtSnippet { title: string; channelId: string; channelTitle: string; thumbnails: YtThumbs; description?: string }
interface YtVideo { id: string; snippet: YtSnippet; contentDetails?: { duration?: string } }
interface YtSearchItem { id: { kind: string; videoId?: string; channelId?: string; playlistId?: string }; snippet: YtSnippet }

/**
 * Official YouTube Data API v3 provider. Fully ToS-compliant, but:
 *  - requires an API key (VITE_YOUTUBE_API_KEY or one entered in Settings),
 *  - default quota is 10 000 units/day and `search.list` costs 100 units
 *    (≈100 searches/day per key),
 *  - no notion of albums / discography / "radio" (relatedToVideoId was removed
 *    in 2023) — similar tracks are approximated by searching the same artist.
 */
export class YouTubeDataProvider implements MusicProvider {
  readonly id = 'youtube-data' as const;
  readonly displayName = 'YouTube Data API (official)';
  readonly official = true;
  readonly capabilities: ProviderCapabilities = {
    albums: false, artists: false, discography: false, radio: true, homeFeed: false,
    charts: true, suggestions: false, plainLyrics: false, remotePlaylists: true,
  };

  private cache = new TtlCache<unknown>(15 * 60 * 1000);
  private limiter = new RateLimiter(5, 1000);

  constructor(private apiKey: string, private regionCode = 'US') {}

  async init(): Promise<void> {
    if (!this.apiKey) throw new ProviderError('Brak klucza YouTube Data API', 'config');
  }

  private async get<T>(path: string, params: Record<string, string>): Promise<T> {
    await this.init();
    const url = new URL(`${API}/${path}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    url.searchParams.set('key', this.apiKey);
    const cacheKey = url.toString().replace(this.apiKey, '');
    return this.cache.wrap(cacheKey, async () => {
      await this.limiter.acquire();
      let res: Response;
      try {
        res = await fetch(url);
      } catch (err) {
        throw new ProviderError('Błąd sieci', 'network', err);
      }
      if (res.status === 403) {
        const body = await res.json().catch(() => ({}));
        const reason = body?.error?.errors?.[0]?.reason;
        if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded')
          throw new ProviderError('Wyczerpano dzienny limit YouTube Data API', 'rate_limit');
        throw new ProviderError('Klucz API odrzucony', 'config', body);
      }
      if (!res.ok) throw new ProviderError(`YouTube Data API: HTTP ${res.status}`, 'unknown');
      return res.json();
    }) as Promise<T>;
  }

  private async videosToTracks(ids: string[]): Promise<Track[]> {
    if (!ids.length) return [];
    const data = await this.get<{ items: YtVideo[] }>('videos', { part: 'snippet,contentDetails', id: ids.join(','), maxResults: '50' });
    const byId = new Map(data.items.map((v) => [v.id, v]));
    return ids.map((id) => byId.get(id)).filter((v): v is YtVideo => !!v).map(videoToTrack);
  }

  async search(query: string, filter: SearchFilter = 'all'): Promise<SearchResults> {
    const empty: SearchResults = { tracks: [], albums: [], artists: [], playlists: [] };
    if (!query.trim()) return empty;
    const type = filter === 'artists' ? 'channel' : filter === 'playlists' ? 'playlist' : filter === 'tracks' ? 'video' : 'video,channel,playlist';
    const params: Record<string, string> = { part: 'snippet', q: query, type, maxResults: '25', regionCode: this.regionCode };
    if (type === 'video') params.videoCategoryId = '10';
    const data = await this.get<{ items: YtSearchItem[] }>('search', params);
    const videoIds = data.items.map((i) => i.id.videoId).filter((x): x is string => !!x);
    const tracks = await this.videosToTracks(videoIds);
    const artists: Artist[] = data.items.filter((i) => i.id.channelId && i.id.kind === 'youtube#channel').map((i) => ({
      id: i.id.channelId!, provider: 'youtube-data', name: i.snippet.title, artwork: bestThumb(i.snippet.thumbnails),
    }));
    const playlists: RemotePlaylist[] = data.items.filter((i) => i.id.playlistId).map((i) => ({
      id: i.id.playlistId!, provider: 'youtube-data', title: i.snippet.title, subtitle: i.snippet.channelTitle, artwork: bestThumb(i.snippet.thumbnails),
    }));
    return { tracks, albums: [], artists, playlists, top: tracks[0] ? { type: 'track', item: tracks[0] } : undefined };
  }

  async searchTracks(query: string, limit = 10): Promise<Track[]> {
    return (await this.search(query, 'tracks')).tracks.slice(0, limit);
  }

  async getPlaylist(id: string): Promise<RemotePlaylist> {
    const meta = await this.get<{ items: Array<{ snippet: YtSnippet }> }>('playlists', { part: 'snippet', id });
    const items = await this.get<{ items: Array<{ contentDetails: { videoId: string } }> }>('playlistItems', { part: 'contentDetails', playlistId: id, maxResults: '50' });
    const tracks = await this.videosToTracks(items.items.map((i) => i.contentDetails.videoId));
    const s = meta.items[0]?.snippet;
    return { id, provider: 'youtube-data', title: s?.title ?? 'Playlist', subtitle: s?.channelTitle, artwork: s ? bestThumb(s.thumbnails) : undefined, tracks };
  }

  async getTrack(videoId: string): Promise<Track | null> {
    return (await this.videosToTracks([videoId]))[0] ?? null;
  }

  async getRadio(seed: Track): Promise<Track[]> {
    const artist = seed.artists[0]?.name ?? '';
    const res = await this.searchTracks(`${artist} music`, 15);
    return res.filter((t) => t.externalId !== seed.externalId);
  }

  async getCharts(): Promise<Shelf[]> {
    const data = await this.get<{ items: YtVideo[] }>('videos', {
      part: 'snippet,contentDetails', chart: 'mostPopular', videoCategoryId: '10', regionCode: this.regionCode, maxResults: '25',
    });
    return [{ id: 'popular', title: 'Popular music', items: data.items.map((v) => ({ type: 'track' as const, item: videoToTrack(v) })) }];
  }
}

function bestThumb(t: YtThumbs): string | undefined {
  return (t.maxres ?? t.high ?? t.medium ?? t.default)?.url;
}

function videoToTrack(v: YtVideo): Track {
  // Music uploads are often "Artist - Title"; topic channels are "Artist - Topic".
  const channel = v.snippet.channelTitle.replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '');
  let title = v.snippet.title;
  let artist = channel;
  const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(title);
  if (m) {
    artist = m[1];
    title = m[2].replace(/\s*[([](official|lyric|audio|video|music video|hd|4k)[^)\]]*[)\]]/gi, '').trim();
  }
  return {
    id: `youtube-data:${v.id}`,
    provider: 'youtube-data',
    externalId: v.id,
    title: decodeEntities(title),
    artists: [{ id: v.snippet.channelId, name: decodeEntities(artist) }],
    durationSec: parseIsoDuration(v.contentDetails?.duration),
    artwork: bestThumb(v.snippet.thumbnails),
    source: { kind: 'youtube', videoId: v.id },
  };
}

function decodeEntities(s: string): string {
  return s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}
