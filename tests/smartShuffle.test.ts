import { describe, it, expect } from 'vitest';
import { smartShuffleTracks } from '@/lib/smartShuffle';
import type { HistoryEntry, Track } from '@/core/types';
import { track } from './fixtures';

function makeTrack(id: string, artist: string): Track {
  return { ...track(id.padEnd(11, '0')), artists: [{ name: artist }] };
}

// Simple deterministic PRNG for reproducible tests
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('smartShuffleTracks', () => {
  it('preserves all tracks exactly once without duplicates or loss', () => {
    const list = Array.from({ length: 40 }, (_, i) => makeTrack(`t${i}`, `Artist ${i % 8}`));
    const out = smartShuffleTracks(list, { rand: mulberry32(42) });
    expect(out).toHaveLength(list.length);
    expect(new Set(out.map((t) => t.id))).toEqual(new Set(list.map((t) => t.id)));
  });

  it('spreads same-artist tracks evenly instead of clustering them back-to-back', () => {
    const list = [
      ...Array.from({ length: 6 }, (_, i) => makeTrack(`a${i}`, 'Daft Punk')),
      ...Array.from({ length: 6 }, (_, i) => makeTrack(`b${i}`, 'Arctic Monkeys')),
      ...Array.from({ length: 6 }, (_, i) => makeTrack(`c${i}`, 'Tame Impala')),
      ...Array.from({ length: 6 }, (_, i) => makeTrack(`d${i}`, 'Justice')),
    ];
    const out = smartShuffleTracks(list, { rand: mulberry32(7) });
    let backToBack = 0;
    for (let i = 1; i < out.length; i++) {
      if (out[i].artists[0].name === out[i - 1].artists[0].name) backToBack++;
    }
    expect(backToBack).toBe(0);
  });

  it('avoids putting the same artist immediately after currentTrack', () => {
    const current = makeTrack('cur', 'Daft Punk');
    const list = [
      makeTrack('a1', 'Daft Punk'),
      makeTrack('a2', 'Daft Punk'),
      makeTrack('b1', 'Justice'),
      makeTrack('c1', 'Phoenix'),
    ];
    const out = smartShuffleTracks(list, { currentTrack: current, rand: mulberry32(1) });
    expect(out[0].artists[0].name).not.toBe('Daft Punk');
  });

  it('pushes recently played tracks later than fresh unplayed tracks', () => {
    const recent = Array.from({ length: 10 }, (_, i) => makeTrack(`r${i}`, `RecentArtist${i}`));
    const fresh = Array.from({ length: 10 }, (_, i) => makeTrack(`f${i}`, `FreshArtist${i}`));
    const nowIso = new Date().toISOString();
    const history: HistoryEntry[] = recent.map((t, i) => ({
      id: `h${i}`,
      track: t,
      playedAt: nowIso,
      msPlayed: 180_000,
    }));

    const out = smartShuffleTracks([...recent, ...fresh], { history, rand: mulberry32(99) });
    const avgRecentIdx = recent.reduce((acc, t) => acc + out.findIndex((x) => x.id === t.id), 0) / recent.length;
    const avgFreshIdx = fresh.reduce((acc, t) => acc + out.findIndex((x) => x.id === t.id), 0) / fresh.length;
    expect(avgFreshIdx).toBeLessThan(avgRecentIdx);
  });
});
