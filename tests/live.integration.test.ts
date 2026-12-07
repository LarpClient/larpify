/**
 * Live integration tests against the real services (network required).
 * Run with:  LIVE=1 npm test   (PowerShell: $env:LIVE=1; npm test)
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/providers/http', () => ({ getMetadataFetch: async () => globalThis.fetch.bind(globalThis) }));

const live = process.env.LIVE === '1';

describe.skipIf(!live)('live: YouTube Music provider', () => {
  it('searches, loads album/artist and radio', async () => {
    const { YtMusicProvider } = await import('@/providers/ytmusic/YtMusicProvider');
    const p = new YtMusicProvider({ location: 'PL', lang: 'en' });
    const res = await p.search('daft punk get lucky', 'tracks');
    expect(res.tracks.length).toBeGreaterThan(0);
    const t = res.tracks[0];
    expect(t.source.kind).toBe('youtube');
    if (t.source.kind === 'youtube') expect(t.source.videoId).toHaveLength(11);
    expect(t.album?.id).toMatch(/^MPRE/);
    const album = await p.getAlbum(t.album!.id!);
    expect(album.tracks!.length).toBeGreaterThan(3);
    const artist = await p.getArtist(t.artists[0].id!);
    expect(artist.artist.name).toBeTruthy();
    expect(artist.topTracks.length).toBeGreaterThan(0);
    const radio = await p.getRadio(t);
    expect(radio.length).toBeGreaterThan(5);
    const all = await p.search('daft punk');
    expect(all.artists.length + all.albums.length + all.tracks.length).toBeGreaterThan(0);
  }, 60_000);
});

describe.skipIf(!live)('live: LRCLIB', () => {
  it('finds synced lyrics', async () => {
    const { fetchLyrics } = await import('@/lyrics/lrclib');
    const r = await fetchLyrics({
      id: 'ytmusic:4D7u5KF7SP8', provider: 'ytmusic', externalId: '4D7u5KF7SP8', title: 'Get Lucky (feat. Pharrell Williams and Nile Rodgers)',
      artists: [{ name: 'Daft Punk' }], album: { name: 'Random Access Memories' }, durationSec: 369, source: { kind: 'youtube', videoId: '4D7u5KF7SP8' },
    });
    expect(r?.synced?.length).toBeGreaterThan(10);
  }, 30_000);
});
