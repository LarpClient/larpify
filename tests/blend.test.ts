import { describe, expect, it } from 'vitest';
import type { Track } from '../src/core/types';
import {
  buildBlendPlaylist,
  decodeBlendCode,
  encodeBlendCode,
  extractTasteProfile,
  trackSignature,
} from '../src/lib/blend';
import { generateBlendCode, normalizeBlendCode } from '../src/stores/blendRoom';
import { parseSpotifyHistoryJson } from '../src/lib/spotifyHistoryImport';

function mkTrack(id: string, title: string, artist: string, kind: 'spotify' | 'youtube' = 'spotify'): Track {
  return {
    id,
    provider: kind === 'spotify' ? 'spotify' : 'ytmusic',
    externalId: id,
    title,
    artists: [{ id: `a-${artist}`, name: artist }],
    source: kind === 'spotify' ? { kind: 'spotify', uri: `spotify:track:${id}` } : { kind: 'youtube', videoId: id },
  };
}

describe('Larpify Blend', () => {
  it('weights recently listened tracks and artists higher in taste extraction', () => {
    const now = Date.now();
    const recent = mkTrack('t1', 'Recent Banger', 'Taco Hemingway');
    const old = mkTrack('t2', 'Old Song', 'Old Artist');
    const profile = extractTasteProfile(
      'Kuba',
      {
        history: [
          { id: 'h1', track: recent, playedAt: new Date(now - 3600_000).toISOString(), msPlayed: 180_000 },
          { id: 'h2', track: old, playedAt: new Date(now - 90 * 86_400_000).toISOString(), msPlayed: 180_000 },
        ],
        liked: [],
        artists: [],
        playlists: [],
      },
      now,
    );
    expect(profile.topArtists[0].name).toBe('Taco Hemingway');
    expect(profile.tracks[0].track.id).toBe('t1');
    expect(profile.tracks[0].recent).toBe(true);
  });

  it('creates a 50-track Blend playlist, deduplicating cross-source Spotify/YouTube matches', () => {
    const now = Date.now();
    const p1Tracks = Array.from({ length: 35 }, (_, i) => mkTrack(`s-${i}`, `Track ${i}`, `Artist ${i % 15}`, 'spotify'));
    const p2Tracks = Array.from({ length: 35 }, (_, i) =>
      i < 5
        ? mkTrack(`yt-${i}`, `Track ${i}`, `Artist ${i % 15}`, 'youtube') // same 5 songs on YouTube!
        : mkTrack(`u-${i}`, `Other ${i}`, `OtherArtist ${i % 15}`, 'spotify'),
    );

    const prof1 = extractTasteProfile(
      'Ja',
      { history: p1Tracks.map((t, i) => ({ id: `h1-${i}`, track: t, playedAt: new Date(now).toISOString(), msPlayed: 150_000 })), liked: [], artists: [], playlists: [] },
      now,
    );
    const prof2 = extractTasteProfile(
      'Ziomek',
      { history: p2Tracks.map((t, i) => ({ id: `h2-${i}`, track: t, playedAt: new Date(now).toISOString(), msPlayed: 150_000 })), liked: [], artists: [], playlists: [] },
      now,
    );

    const discoveries = Array.from({ length: 6 }, (_, i) => mkTrack(`disc-${i}`, `Fresh ${i}`, `Artist ${i}`, 'spotify'));
    const blend = buildBlendPlaylist([prof1, prof2], 50, 'pl', discoveries);
    expect(blend.tracks).toHaveLength(50);
    // No duplicate signatures across Spotify & YouTube
    const sigs = new Set(blend.tracks.map(trackSignature));
    expect(sigs.size).toBe(50);
    expect(blend.sharedArtists.length).toBeGreaterThan(0);
    expect(blend.sharedAnthem).not.toBeNull();
    expect(blend.matchPercent).toBeGreaterThan(0);
    expect(blend.title).toContain('Ja + Ziomek');
    // Every track carries who listened to it (shared / member / discovery)
    expect(blend.tracks.every((t) => !!t.blendTag?.label)).toBe(true);
    expect(blend.tracks.some((t) => t.blendTag?.kind === 'shared')).toBe(true);
    expect(blend.tracks.some((t) => t.blendTag?.kind === 'discovery')).toBe(true);
    expect(blend.tracks.some((t) => t.blendTag?.label === 'Ja')).toBe(true);
    expect(blend.tracks.some((t) => t.blendTag?.label === 'Ziomek')).toBe(true);
  });

  it('normalizes short 4-digit Blend invite codes', () => {
    expect(generateBlendCode()).toMatch(/^BLEND-\d{4}$/);
    expect(normalizeBlendCode('4829')).toBe('BLEND-4829');
    expect(normalizeBlendCode('blend-4829')).toBe('BLEND-4829');
    expect(normalizeBlendCode('blend4829')).toBe('BLEND-4829');
  });

  it('includes up to 65% shared tracks in Blend when both users share many songs', () => {
    const now = Date.now();
    const shared = Array.from({ length: 24 }, (_, i) => mkTrack(`sh-${i}`, `Common ${i}`, `SameArtist`, 'spotify'));
    const onlyA = Array.from({ length: 20 }, (_, i) => mkTrack(`a-${i}`, `OnlyA ${i}`, `ArtistA ${i}`, 'spotify'));
    const onlyB = Array.from({ length: 20 }, (_, i) => mkTrack(`b-${i}`, `OnlyB ${i}`, `ArtistB ${i}`, 'spotify'));
    const pA = extractTasteProfile(
      'A',
      { history: [...shared, ...onlyA].map((t, i) => ({ id: `ha-${i}`, track: t, playedAt: new Date(now).toISOString(), msPlayed: 150_000 })), liked: [], artists: [], playlists: [] },
      now,
    );
    const pB = extractTasteProfile(
      'B',
      { history: [...shared, ...onlyB].map((t, i) => ({ id: `hb-${i}`, track: t, playedAt: new Date(now).toISOString(), msPlayed: 150_000 })), liked: [], artists: [], playlists: [] },
      now,
    );
    const blend = buildBlendPlaylist([pA, pB], 50, 'pl');
    const sharedCount = blend.tracks.filter((t) => t.blendTag?.kind === 'shared').length;
    expect(sharedCount).toBe(24);
  });

  it('parses both Spotify Account Data and Extended Streaming History JSON exports', () => {
    const accountJson = JSON.stringify([
      { endTime: '2025-11-01 18:42', artistName: 'Taco Hemingway', trackName: 'Carbonara', msPlayed: 185000 },
      { endTime: '2025-11-01 18:43', artistName: 'Skip', trackName: 'Too Short', msPlayed: 3000 },
    ]);
    const r1 = parseSpotifyHistoryJson(accountJson);
    expect(r1.entries).toHaveLength(1);
    expect(r1.skipped).toBe(1);
    expect(r1.entries[0].track.title).toBe('Carbonara');

    const extendedJson = JSON.stringify([
      {
        ts: '2025-11-02T20:15:00Z',
        ms_played: 210000,
        master_metadata_track_name: 'DNA.',
        master_metadata_album_artist_name: 'Kendrick Lamar',
        master_metadata_album_album_name: 'DAMN.',
        spotify_track_uri: 'spotify:track:6HZILIRieu8S0iqY8kIKhj',
      },
      { ts: '2025-11-02T20:20:00Z', ms_played: 50000, master_metadata_track_name: null, spotify_track_uri: null },
    ]);
    const r2 = parseSpotifyHistoryJson(extendedJson);
    expect(r2.entries).toHaveLength(1);
    expect(r2.entries[0].track.source).toEqual({ kind: 'spotify', uri: 'spotify:track:6HZILIRieu8S0iqY8kIKhj' });
    expect(r2.entries[0].track.album?.name).toBe('DAMN.');
  });

  it('encodes and decodes LARPIFY-BLEND codes cleanly including Polish characters', () => {
    const now = Date.now();
    const prof = extractTasteProfile(
      'Mistrz Żółć',
      {
        history: [{ id: 'hpl1', track: mkTrack('pl1', 'Łódź w nocy', 'Święty'), playedAt: new Date(now).toISOString(), msPlayed: 120_000 }],
        liked: [],
        artists: [],
        playlists: [],
      },
      now,
    );
    const code = encodeBlendCode(prof);
    expect(code.startsWith('LARPIFY-BLEND:')).toBe(true);
    const decoded = decodeBlendCode(code);
    expect(decoded).not.toBeNull();
    expect(decoded?.name).toBe('Mistrz Żółć');
    expect(decoded?.tracks[0].track.title).toBe('Łódź w nocy');
    expect(decodeBlendCode('not-a-blend-code')).toBeNull();
  });
});
