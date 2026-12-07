/* eslint-disable @typescript-eslint/no-explicit-any */
import type {
  Album, Artist, ArtistPage, RemotePlaylist, SearchFilter, SearchResults, Shelf, Track,
} from '@/core/types';
import type { MusicProvider, ProviderCapabilities } from '../types';
import { ProviderError } from '../types';
import { getSpotifyAccessToken } from '@/services/spotifyAuth';
import { TtlCache } from '@/lib/cache';

function mapTrack(t: any, albumFallback?: { id: string; name: string; artwork?: string }): Track | null {
  if (!t?.id || !t?.name || t.type === 'episode') return null;
  const art = t.album?.images?.[0]?.url ?? albumFallback?.artwork;
  return {
    id: `spotify:${t.id}`,
    provider: 'spotify',
    externalId: t.id,
    title: t.name,
    artists: (t.artists ?? []).map((a: any) => ({ id: a.id, name: a.name })),
    album: t.album ? { id: t.album.id, name: t.album.name } : albumFallback ? { id: albumFallback.id, name: albumFallback.name } : undefined,
    durationSec: t.duration_ms ? Math.round(t.duration_ms / 1000) : undefined,
    artwork: art,
    explicit: !!t.explicit,
    source: { kind: 'spotify', uri: t.uri ?? `spotify:track:${t.id}` },
  };
}

function mapAlbum(a: any): Album {
  return {
    id: a.id,
    provider: 'spotify',
    title: a.name,
    artists: (a.artists ?? []).map((x: any) => ({ id: x.id, name: x.name })),
    year: a.release_date?.slice(0, 4),
    kind: a.album_type,
    artwork: a.images?.[0]?.url,
  };
}

function mapArtist(a: any): Artist {
  return {
    id: a.id,
    provider: 'spotify',
    name: a.name,
    artwork: a.images?.[0]?.url,
  };
}

function mapPlaylist(p: any): RemotePlaylist {
  return {
    id: p.id,
    provider: 'spotify',
    title: p.name,
    subtitle: p.owner?.display_name,
    artwork: p.images?.[0]?.url,
  };
}

/**
 * Experimental Spotify Web API catalog provider paired with SpotifyEngine (Web Playback SDK).
 */
export class SpotifyProvider implements MusicProvider {
  readonly id = 'spotify' as const;
  readonly displayName = 'Spotify (Web Playback SDK · Beta)';
  readonly official = true;
  readonly capabilities: ProviderCapabilities = {
    albums: true,
    artists: true,
    discography: false,
    radio: false,
    homeFeed: true,
    charts: false,
    suggestions: false,
    plainLyrics: false,
    remotePlaylists: true,
  };

  private cache = new TtlCache<unknown>(5 * 60 * 1000, 60);

  async init(): Promise<void> {}

  private async api<T>(path: string): Promise<T> {
    return this.cache.wrap(path, async () => {
      const token = await getSpotifyAccessToken();
      if (!token) throw new ProviderError('Połącz konto Spotify Premium w Ustawieniach', 'config');
      const res = await fetch(`https://api.spotify.com/v1${path}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) throw new ProviderError('Sesja Spotify wygasła — zaloguj się ponownie w Ustawieniach', 'config');
      if (res.status === 429) throw new ProviderError('Spotify rate limit', 'rate_limit');
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        const detail = body?.error?.message ? `: ${body.error.message}` : '';
        throw new ProviderError(`Spotify API ${res.status}${detail}`, 'network');
      }
      return res.json() as Promise<T>;
    }) as Promise<T>;
  }

  async search(query: string, filter: SearchFilter = 'all'): Promise<SearchResults> {
    const q = query.trim();
    if (!q) return { tracks: [], albums: [], artists: [], playlists: [] };
    const typeMap: Record<SearchFilter, string> = {
      all: 'track,album,artist,playlist',
      tracks: 'track',
      albums: 'album',
      artists: 'artist',
      playlists: 'playlist',
    };
    // Spotify Dev Mode caps /v1/search limit to 10 (limit > 10 returns HTTP 400).
    const data = await this.api<any>(`/search?q=${encodeURIComponent(q)}&type=${typeMap[filter]}&limit=10`);
    const tracks = (data.tracks?.items ?? []).map((t: any) => mapTrack(t)).filter(Boolean) as Track[];
    const albums = (data.albums?.items ?? []).filter(Boolean).map(mapAlbum);
    const artists = (data.artists?.items ?? []).filter(Boolean).map(mapArtist);
    const playlists = (data.playlists?.items ?? []).filter(Boolean).map(mapPlaylist);
    return {
      top: tracks[0] ? { type: 'track', item: tracks[0] } : artists[0] ? { type: 'artist', item: artists[0] } : undefined,
      tracks,
      albums,
      artists,
      playlists,
    };
  }

  async searchTracks(query: string, limit = 20): Promise<Track[]> {
    const res = await this.search(query, 'tracks');
    return res.tracks.slice(0, limit);
  }

  async getTrack(id: string): Promise<Track | null> {
    const data = await this.api<any>(`/tracks/${encodeURIComponent(id)}`);
    return mapTrack(data);
  }

  async getAlbum(id: string): Promise<Album> {
    const data = await this.api<any>(`/albums/${encodeURIComponent(id)}`);
    const base = mapAlbum(data);
    const tracks = (data.tracks?.items ?? [])
      .map((t: any) => mapTrack(t, { id: base.id, name: base.title, artwork: base.artwork }))
      .filter(Boolean) as Track[];
    return { ...base, tracks };
  }

  async getArtist(id: string): Promise<ArtistPage> {
    const [artistData, topData, albumsData] = await Promise.all([
      this.api<any>(`/artists/${encodeURIComponent(id)}`),
      this.api<any>(`/artists/${encodeURIComponent(id)}/top-tracks`).catch(() => ({ tracks: [] })),
      this.api<any>(`/artists/${encodeURIComponent(id)}/albums?include_groups=album,single&limit=10`).catch(() => ({ items: [] })),
    ]);
    const artist = mapArtist(artistData);
    let topTracks = (topData.tracks ?? []).map((t: any) => mapTrack(t)).filter(Boolean) as Track[];
    if (!topTracks.length && artist.name) {
      const res = await this.search(artist.name, 'tracks').catch(() => ({ tracks: [] }));
      topTracks = res.tracks;
    }
    const allAlbums = (albumsData.items ?? []).map(mapAlbum);
    return {
      artist,
      topTracks,
      albums: allAlbums.filter((a: Album) => a.kind === 'album'),
      singles: allAlbums.filter((a: Album) => a.kind !== 'album'),
      related: [],
      playlists: [],
    };
  }

  async getPlaylist(id: string): Promise<RemotePlaylist> {
    const data = await this.api<any>(`/playlists/${encodeURIComponent(id)}`);
    const base = mapPlaylist(data);
    const tracks = (data.tracks?.items ?? [])
      .map((it: any) => mapTrack(it?.track))
      .filter(Boolean) as Track[];
    return { ...base, tracks };
  }

  async getHomeFeed(): Promise<Shelf[]> {
    const shelves: Shelf[] = [];
    try {
      const [playlists, saved] = await Promise.all([
        this.api<any>('/me/playlists?limit=10').catch(() => null),
        this.api<any>('/me/tracks?limit=10').catch(() => null),
      ]);
      if (saved?.items?.length) {
        const tracks = saved.items.map((it: any) => mapTrack(it?.track)).filter(Boolean) as Track[];
        if (tracks.length) {
          shelves.push({ id: 'sp-saved', title: 'Spotify · Liked', items: tracks.map((item) => ({ type: 'track', item })) });
        }
      }
      if (playlists?.items?.length) {
        const pls: RemotePlaylist[] = playlists.items.filter(Boolean).map(mapPlaylist);
        if (pls.length) {
          shelves.push({ id: 'sp-playlists', title: 'Spotify · Playlists', items: pls.map((item) => ({ type: 'playlist', item })) });
        }
      }
    } catch { /* ignore when not signed in */ }
    return shelves;
  }
}
