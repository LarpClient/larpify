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
 * Keeps only tracks actually credited to `artistId`, deduplicating by Spotify track ID
 * and normalized track title so unrelated search hits (e.g. songs merely containing the
 * artist's name in the title) never pollute an artist's Popular list.
 */
export function filterSpotifyArtistTracks(tracks: Track[], artistId: string, existing: Track[] = []): Track[] {
  const seenIds = new Set<string>(existing.map((t) => t.externalId));
  const seenTitles = new Set<string>(existing.map((t) => t.title.trim().toLowerCase()));
  const out: Track[] = [];
  for (const tr of tracks) {
    if (!tr.artists.some((a) => a.id === artistId)) continue;
    if (seenIds.has(tr.externalId)) continue;
    const titleKey = tr.title.trim().toLowerCase();
    if (seenTitles.has(titleKey)) continue;
    seenIds.add(tr.externalId);
    seenTitles.add(titleKey);
    out.push(tr);
  }
  return out;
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
      this.api<any>(`/artists/${encodeURIComponent(id)}/top-tracks?market=from_token`)
        .catch(() => this.api<any>(`/artists/${encodeURIComponent(id)}/top-tracks`))
        .catch(() => ({ tracks: [] })),
      this.api<any>(`/artists/${encodeURIComponent(id)}/albums?include_groups=album,single&limit=10`).catch(() => ({ items: [] })),
    ]);
    const artist = mapArtist(artistData);
    const allAlbums: Album[] = (albumsData.items ?? []).filter(Boolean).map(mapAlbum);

    const rawTop = (topData.tracks ?? []).map((t: any) => mapTrack(t)).filter(Boolean) as Track[];
    const topTracks = filterSpotifyArtistTracks(rawTop, artist.id);

    // Spotify Dev Mode restricts /artists/{id}/top-tracks; fall back to fielded artist search
    // strictly verified against `artist.id` so unrelated tracks never leak onto the artist page.
    if (topTracks.length < 10 && artist.name) {
      const safeName = artist.name.replace(/"/g, '').trim();
      if (safeName) {
        const q = `artist:"${safeName}"`;
        for (const offset of [0, 10]) {
          if (topTracks.length >= 10) break;
          const data = await this.api<any>(
            `/search?q=${encodeURIComponent(q)}&type=track&limit=10&offset=${offset}`,
          ).catch(() => null);
          const raw = (data?.tracks?.items ?? []).map((t: any) => mapTrack(t)).filter(Boolean) as Track[];
          topTracks.push(...filterSpotifyArtistTracks(raw, artist.id, topTracks));
          if (raw.length < 10) break;
        }
      }
    }

    // If search returned fewer than 10 verified tracks (e.g. punctuated names like "Sticky M.A."),
    // fill remaining slots directly from the artist's own albums and singles.
    if (topTracks.length < 10 && allAlbums.length > 0) {
      const releases = [
        ...allAlbums.filter((a) => a.kind === 'album'),
        ...allAlbums.filter((a) => a.kind !== 'album'),
      ].slice(0, 4);
      const loaded = await Promise.all(releases.map((alb) => this.getAlbum(alb.id).catch(() => null)));
      for (const alb of loaded) {
        if (!alb?.tracks?.length) continue;
        topTracks.push(...filterSpotifyArtistTracks(alb.tracks, artist.id, topTracks));
        if (topTracks.length >= 10) break;
      }
    }

    return {
      artist,
      topTracks: topTracks.slice(0, 10),
      albums: allAlbums.filter((a) => a.kind === 'album'),
      singles: allAlbums.filter((a) => a.kind !== 'album'),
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
