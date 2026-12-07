import { describe, it, expect } from 'vitest';
import { parseLrc, activeLineIndex } from '@/lyrics/lrc';
import { cleanTitle, scoreRecord } from '@/lyrics/lrclib';
import { track } from './fixtures';

describe('LRC parser', () => {
  it('parses line-synced lyrics with multiple stamps and offset', () => {
    const lines = parseLrc('[ar:Test]\n[offset:+500]\n[00:01.00]Hello\n[00:05.50][00:10.25]Chorus\n[01:02.003]End');
    expect(lines.map((l) => l.text)).toEqual(['Hello', 'Chorus', 'Chorus', 'End']);
    expect(lines[0].time).toBeCloseTo(0.5);
    expect(lines[1].time).toBeCloseTo(5.0);
    expect(lines[3].time).toBeCloseTo(61.503);
  });

  it('parses enhanced word timings', () => {
    const [l] = parseLrc('[00:12.00]<00:12.00>Hello <00:12.50>big <00:13.10>world');
    expect(l.text).toBe('Hello big world');
    expect(l.words?.map((w) => w.text.trim())).toEqual(['Hello', 'big', 'world']);
    expect(l.words?.[2].time).toBeCloseTo(13.1);
  });

  it('finds the active line by binary search', () => {
    const lines = parseLrc('[00:01.00]a\n[00:03.00]b\n[00:07.00]c');
    expect(activeLineIndex(lines, 0.5)).toBe(-1);
    expect(activeLineIndex(lines, 3)).toBe(1);
    expect(activeLineIndex(lines, 100)).toBe(2);
  });
});

describe('LRCLIB matching', () => {
  it('cleans noisy titles', () => {
    expect(cleanTitle('Get Lucky (feat. Pharrell Williams and Nile Rodgers)')).toBe('Get Lucky');
    expect(cleanTitle('Song (Official Video)')).toBe('Song');
    expect(cleanTitle('Song - 2011 Remaster')).toBe('Song');
  });

  it('prefers records with matching duration and artist', () => {
    const t = track('4D7u5KF7SP8', { title: 'Get Lucky', artists: [{ name: 'Daft Punk' }], durationSec: 369 });
    const good = { id: 1, trackName: 'Get Lucky', artistName: 'Daft Punk', duration: 369, instrumental: false, plainLyrics: 'x', syncedLyrics: '[00:01.00]x' };
    const bad = { ...good, id: 2, artistName: 'Someone Else', duration: 250, syncedLyrics: null };
    expect(scoreRecord(good, t)).toBeGreaterThan(scoreRecord(bad, t));
  });
});
