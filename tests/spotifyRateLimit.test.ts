import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/spotifyAuth', () => ({
  getSpotifyAccessToken: async () => 'token',
  getSpotifyClientId: () => 'id',
  isSpotifySignedIn: () => true,
  loginSpotifyPlayback: async () => true,
  completeSpotifyPlaybackWebLogin: async () => {},
  signOutSpotifyPlayback: () => {},
}));

const { listSpotifyPlaylists, spotifyCooldownUntil } = await import('@/services/spotifyImport');

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe('Spotify rate limit', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('stops asking during a long penalty and says when to retry', async () => {
    const fetch = vi.fn(async () => new Response('', { status: 429, headers: { 'retry-after': '3600' } }));
    vi.stubGlobal('fetch', fetch);
    await expect(listSpotifyPlaylists()).rejects.toThrow(/\d{1,2}:\d{2}/);
    expect(spotifyCooldownUntil()).toBeGreaterThan(Date.now() + 3_500_000);
    const calls = fetch.mock.calls.length;
    await expect(listSpotifyPlaylists()).rejects.toThrow();
    expect(fetch.mock.calls.length).toBe(calls);
  });

  it('shows the last loaded list while limited', async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      json(url.includes('/me/tracks') ? { total: 3 } : { items: [{ id: 'p', name: 'Mix', snapshot_id: 's1' }], next: null }),
    );
    await listSpotifyPlaylists();
    vi.stubGlobal('fetch', async () => new Response('', { status: 429 }));
    const list = await listSpotifyPlaylists();
    expect(list.map((p) => p.name)).toEqual(['Liked Songs', 'Mix']);
  });
});
