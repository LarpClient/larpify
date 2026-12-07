import { afterEach, describe, expect, it, vi } from 'vitest';
import { filterSpotifyArtistTracks, SpotifyProvider } from '@/providers/spotify/SpotifyProvider';
import { track } from './fixtures';

vi.mock('@/services/spotifyAuth', () => ({
  getSpotifyAccessToken: vi.fn(async () => 'test-token'),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SpotifyProvider artist tracks', () => {
  it('filters out unrelated songs matching only the title or another artist id', () => {
    const stickyId = '5t1ckyMAartistId000001';
    const tracks = [
      track('tyler', {
        provider: 'spotify',
        title: 'Sticky (feat. GloRilla, Sexyy Red & Lil Wayne)',
        artists: [{ id: 'tylerId', name: 'Tyler, The Creator' }],
      }),
      track('real1', {
        provider: 'spotify',
        title: 'No Vas a Joderme',
        artists: [{ id: stickyId, name: 'Sticky M.A.' }],
      }),
      track('drake', {
        provider: 'spotify',
        title: 'Sticky',
        artists: [{ id: 'drakeId', name: 'Drake' }],
      }),
      track('real2', {
        provider: 'spotify',
        title: 'Rockstar',
        artists: [{ id: 'steveLeanId', name: 'Steve Lean' }, { id: stickyId, name: 'Sticky M.A.' }],
      }),
      track('real2-dup', {
        provider: 'spotify',
        title: 'rockstar',
        artists: [{ id: stickyId, name: 'Sticky M.A.' }],
      }),
      track('sobel', {
        provider: 'spotify',
        title: 'SEKSMISJA',
        artists: [{ id: 'sobelId', name: 'Sobel' }],
      }),
    ];

    const filtered = filterSpotifyArtistTracks(tracks, stickyId);
    expect(filtered.map((t) => t.externalId)).toEqual(['real1', 'real2']);
  });

  it('uses fielded artist search and own-album fallback when /top-tracks fails', async () => {
    const artistId = '5t1ckyMAartistId000001';
    const seenUrls: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        seenUrls.push(url);
        const ok = (body: unknown) =>
          new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

        if (url.endsWith(`/artists/${artistId}`)) {
          return ok({ id: artistId, name: 'Sticky M.A.', images: [{ url: 'https://img/artist.jpg' }] });
        }
        if (url.includes(`/artists/${artistId}/top-tracks`)) {
          return new Response(JSON.stringify({ error: { message: 'Forbidden' } }), { status: 403 });
        }
        if (url.includes(`/artists/${artistId}/albums`)) {
          return ok({
            items: [
              {
                id: 'alb1',
                name: '5ta Dimensión',
                album_type: 'album',
                release_date: '2019-01-01',
                artists: [{ id: artistId, name: 'Sticky M.A.' }],
                images: [{ url: 'https://img/alb1.jpg' }],
              },
            ],
          });
        }
        if (url.includes('/search?')) {
          return ok({
            tracks: {
              items: [
                {
                  id: 'bad1',
                  name: 'Sticky',
                  artists: [{ id: 'drakeId', name: 'Drake' }],
                  duration_ms: 240000,
                },
                {
                  id: 'good1',
                  name: 'SuboX3',
                  artists: [{ id: artistId, name: 'Sticky M.A.' }],
                  duration_ms: 133000,
                },
              ],
            },
          });
        }
        if (url.endsWith('/albums/alb1')) {
          return ok({
            id: 'alb1',
            name: '5ta Dimensión',
            album_type: 'album',
            artists: [{ id: artistId, name: 'Sticky M.A.' }],
            images: [{ url: 'https://img/alb1.jpg' }],
            tracks: {
              items: [
                {
                  id: 'good2',
                  name: 'Rockstar',
                  artists: [{ id: artistId, name: 'Sticky M.A.' }, { id: 'steveLean', name: 'Steve Lean' }],
                  duration_ms: 195000,
                },
                {
                  id: 'skitOther',
                  name: 'Unrelated Interlude',
                  artists: [{ id: 'someoneElse', name: 'Other' }],
                  duration_ms: 60000,
                },
              ],
            },
          });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    const provider = new SpotifyProvider();
    const page = await provider.getArtist(artistId);

    expect(page.artist.name).toBe('Sticky M.A.');
    expect(page.topTracks.map((t) => t.title)).toEqual(['SuboX3', 'Rockstar']);
    expect(seenUrls.some((u) => u.includes(encodeURIComponent('artist:"Sticky M.A."')))).toBe(true);
  });
});
