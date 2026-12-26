import { describe, expect, it, vi } from 'vitest';
import type { HistoryEntry, Track } from '@/core/types';
import { favourites, forgotten, listening, mixed, songKey, unheard } from '@/lib/forYou';
import { buildForYou, type Catalog } from '@/services/forYou';

const NOW = Date.parse('2026-12-26T12:00:00Z');
const DAY = 86_400_000;

const song = (title: string, artist: string, id = `${artist}-${title}`): Track => ({
  id, provider: 'ytmusic', externalId: id, title, artists: [{ name: artist }], durationSec: 180, source: { kind: 'youtube', videoId: id },
});
const play = (track: Track, daysAgo: number): HistoryEntry => ({ id: `${track.id}-${daysAgo}`, track, playedAt: new Date(NOW - daysAgo * DAY).toISOString(), msPlayed: 180_000 });

const a1 = song('Jeden', 'Alfa');
const a2 = song('Dwa', 'Alfa');
const b1 = song('Trzy', 'Beta');
const old = song('Stary', 'Gamma');
const once = song('Raz', 'Delta');
const history = [play(a1, 1), play(a1, 2), play(a2, 3), play(b1, 4), play(old, 90), play(old, 100), play(once, 20)];

describe('what "For you" is made from', () => {
  it('counts one song once, however it was spelled or wherever it came from', () => {
    expect(songKey(song('Jeden (feat. Ktoś)', 'ALFA', 'other'))).toBe(songKey(a1));
    const known = listening([play(a1, 1), play(song('Jeden', 'Alfa', 'spotify-copy'), 2)], [], NOW);
    expect(known).toHaveLength(1);
    expect(known[0]!.plays).toBe(2);
  });

  it('puts the artists listened to most first', () => {
    expect(favourites(listening(history, [], NOW)).map((f) => f.name).slice(0, 2)).toEqual(['Alfa', 'Beta']);
  });

  it('brings back what was not played for a while', () => {
    expect(forgotten(listening(history, [], NOW), NOW).map((t) => t.title)).toEqual(['Stary']);
  });

  it('recommends only songs never heard, a few per artist', () => {
    const heard = new Set([songKey(a1)]);
    const got = unheard([song('Jeden', 'Alfa', 'x'), song('N1', 'Nowy'), song('N2', 'Nowy'), song('N3', 'Nowy'), song('N1', 'Nowy', 'again')], heard, 10);
    expect(got.map((t) => t.title)).toEqual(['N1', 'N2']);
  });

  it('mixes two known songs with a new one', () => {
    const names = mixed([a1, a2, b1, old], [once], 10).map((t) => t.title);
    expect(names).toEqual(['Jeden', 'Dwa', 'Raz', 'Trzy', 'Stary']);
  });
});

const catalog = (): Catalog => ({
  search: vi.fn(async (q: string) => ({ tracks: [], albums: [], playlists: [], artists: [{ id: `UC-${q}`, provider: 'ytmusic' as const, name: q }] })),
  getArtist: vi.fn(async (id: string) => ({
    artist: { id, provider: 'ytmusic' as const, name: id.slice(3) }, albums: [], singles: [], playlists: [],
    topTracks: [song(`Nieznany hit ${id.slice(3)}`, id.slice(3))],
    related: [{ id: 'UC-Sigma', provider: 'ytmusic' as const, name: 'Sigma' }, { id: 'UC-Beta', provider: 'ytmusic' as const, name: 'Beta' }],
  })),
  getRadio: vi.fn(async () => [song('Jeden', 'Alfa', 'radio-copy'), song('Świeży', 'Sigma'), song('Inny', 'Omega')]),
  searchTracks: vi.fn(async () => []),
  searchVideos: vi.fn(async () => []),
  searchYouTube: vi.fn(async () => []),
});

describe('building "For you"', () => {
  it('makes a mix per favourite, discoveries without anything heard, and unknown artists', async () => {
    const result = (await buildForYou(history, [], catalog(), '2026-12-26', NOW))!;
    expect(result.mixes[0]!.lead).toBe('Alfa');
    expect(result.mixes[0]!.tracks.map((t) => t.title)).toContain('Nieznany hit Alfa');
    const heard = new Set(history.map((h) => songKey(h.track)));
    expect(result.discover.every((t) => !heard.has(songKey(t)))).toBe(true);
    expect(result.artists.map((a) => a.name)).toEqual(['Sigma']);
    expect(result.forgotten.map((t) => t.title)).toEqual(['Stary']);
  });

  it('says nothing when there is too little to go on, and survives a dead connection', async () => {
    expect(await buildForYou([play(a1, 1)], [], catalog(), 'd', NOW)).toBeNull();
    const down = vi.fn(async () => { throw new Error('offline'); });
    const result = (await buildForYou(history, [], { search: down, getArtist: down, getRadio: down, searchTracks: down, searchVideos: down, searchYouTube: down }, 'd', NOW))!;
    expect(result.discover).toEqual([]);
    expect(result.artists).toEqual([]);
  });
});
