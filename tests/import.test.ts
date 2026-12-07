import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  parseCsv, tracksFromCsv, tracksFromText, scoreCandidate, matchAll, fetchSpotifyTracks, listSpotifyPlaylists,
} from '@/services/spotifyImport';
import type { MusicProvider } from '@/providers/types';
import type { Track } from '@/core/types';
import { track } from './fixtures';

vi.mock('@/services/spotifyAuth', () => ({
  getSpotifyAccessToken: vi.fn(async () => 'sp-token'),
  getSpotifyClientId: vi.fn(() => 'client-id'),
  isSpotifySignedIn: vi.fn(() => true),
  loginSpotifyPlayback: vi.fn(async () => true),
  completeSpotifyPlaybackWebLogin: vi.fn(async () => {}),
  signOutSpotifyPlayback: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('playlist import', () => {
  it('parses quoted CSV fields', () => {
    expect(parseCsv('a,"b,c","d ""q"""\n1,2,3')).toEqual([['a', 'b,c', 'd "q"'], ['1', '2', '3']]);
  });

  it('reads Exportify CSV exports', () => {
    const csv = '\uFEFF"Track URI","Track Name","Artist Name(s)","Album Name","Duration (ms)"\n"spotify:track:1","Get Lucky","Daft Punk,Pharrell Williams","Random Access Memories","369626"\n';
    const [t] = tracksFromCsv(csv);
    expect(t).toEqual({ title: 'Get Lucky', artists: ['Daft Punk', 'Pharrell Williams'], album: 'Random Access Memories', durationMs: 369626 });
  });

  it('reads plain "Artist - Title" lists', () => {
    expect(tracksFromText('Daft Punk - Get Lucky\n\nJust A Title')).toEqual([
      { artists: ['Daft Punk'], title: 'Get Lucky' },
      { artists: [], title: 'Just A Title' },
    ]);
  });

  it('scores the right candidate higher', () => {
    const src = { title: 'Get Lucky', artists: ['Daft Punk'], durationMs: 369000 };
    const right = track('aaaaaaaaaaa', { title: 'Get Lucky (feat. Pharrell Williams)', artists: [{ name: 'Daft Punk' }], durationSec: 369 });
    const cover = track('bbbbbbbbbbb', { title: 'Get Lucky (Karaoke Version)', artists: [{ name: 'Karaoke Hits' }], durationSec: 250 });
    expect(scoreCandidate(src, right)).toBeGreaterThan(0.8);
    expect(scoreCandidate(src, cover)).toBeLessThan(0.55);
  });

  it('matches a list through a provider and reports unmatched', async () => {
    const provider = {
      searchTracks: async (q: string) => (q.includes('Get Lucky') ? [track('aaaaaaaaaaa', { title: 'Get Lucky', artists: [{ name: 'Daft Punk' }] })] : []),
    } as unknown as MusicProvider;
    const progress: number[] = [];
    const res = await matchAll(provider, [{ title: 'Get Lucky', artists: ['Daft Punk'] }, { title: 'Nope', artists: ['Nobody'] }], (d) => progress.push(d));
    expect(res.matched).toHaveLength(1);
    expect(res.unmatched).toHaveLength(1);
    expect(progress).toEqual([1, 2]);
  });

  it('uses instant zero-search matching when provider is spotify and tracks carry spotifyTrack', async () => {
    const searchTracks = vi.fn(async () => []);
    const provider = { id: 'spotify', searchTracks } as unknown as MusicProvider;
    const spTrack = track('sp1', {
      id: 'spotify:sp1',
      provider: 'spotify',
      title: 'SuboX3',
      artists: [{ id: 'ar1', name: 'Sticky M.A.' }],
      source: { kind: 'spotify', uri: 'spotify:track:sp1' },
    });
    const res = await matchAll(
      provider,
      [
        { title: 'SuboX3', artists: ['Sticky M.A.'], spotifyTrack: spTrack },
        { title: 'SuboX3', artists: ['Sticky M.A.'], spotifyTrack: spTrack },
      ],
      () => {},
    );
    expect(searchTracks).not.toHaveBeenCalled();
    expect(res.matched).toEqual([spTrack]);
    expect(res.unmatched).toEqual([]);
  });

  it('reuses a shared match cache across multiple playlists in a bulk import', async () => {
    const searchTracks = vi.fn(async () => [
      track('yt1', { title: 'Get Lucky', artists: [{ name: 'Daft Punk' }] }),
    ]);
    const provider = { id: 'ytmusic', searchTracks } as unknown as MusicProvider;
    const cache = new Map<string, Track | null>();
    const song = { title: 'Get Lucky', artists: ['Daft Punk'] };

    const first = await matchAll(provider, [song], () => {}, undefined, 2, cache);
    const second = await matchAll(provider, [song], () => {}, undefined, 2, cache);
    expect(first.matched).toHaveLength(1);
    expect(second.matched).toHaveLength(1);
    expect(searchTracks).toHaveBeenCalledTimes(1);
  });

  it('lists Liked Songs count + playlist covers and falls back to /items when /tracks is restricted', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const ok = (body: unknown) =>
          new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

        if (url.includes('/me/tracks?limit=1')) return ok({ total: 42 });
        if (url.includes('/me/playlists')) {
          return ok({
            items: [
              {
                id: 'pl1',
                name: '67_music',
                description: 'Bangery',
                images: [{ url: 'https://img/cover.jpg' }],
                tracks: { total: 2 },
              },
            ],
            next: null,
          });
        }
        if (url.includes('/playlists/pl1/tracks')) {
          return new Response(JSON.stringify({ error: { message: 'Forbidden' } }), { status: 403 });
        }
        if (url.includes('/playlists/pl1/items')) {
          return ok({
            total: 1,
            items: [
              {
                item: {
                  id: 'tr1',
                  uri: 'spotify:track:tr1',
                  name: 'Rockstar',
                  artists: [{ id: 'ar1', name: 'Sticky M.A.' }],
                  album: { id: 'al1', name: '5ta Dimensión', images: [{ url: 'https://img/t1.jpg' }] },
                  duration_ms: 195000,
                },
              },
            ],
            next: null,
          });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    const list = await listSpotifyPlaylists();
    expect(list).toEqual([
      { id: 'liked', name: 'Liked Songs', total: 42, isLiked: true },
      { id: 'pl1', name: '67_music', image: 'https://img/cover.jpg', description: 'Bangery', total: 2 },
    ]);

    const tracks = await fetchSpotifyTracks('pl1');
    expect(tracks).toHaveLength(1);
    expect(tracks[0].spotifyTrack?.id).toBe('spotify:tr1');
    expect(tracks[0].spotifyTrack?.artwork).toBe('https://img/t1.jpg');
  });
});
