import { describe, it, expect } from 'vitest';
import { computeStats, computePeriod, periodBounds, streaks, timeline, changePct, longestSession, startOfWeek } from '@/services/stats';
import { track } from './fixtures';
import type { HistoryEntry } from '@/core/types';

const now = new Date('2026-12-09T12:00:00'); // Wednesday
const a = track('aaaaaaaaaaa', { artists: [{ id: 'A', name: 'Alpha' }], album: { id: 'AL1', name: 'First' } });
const b = track('bbbbbbbbbbb', { artists: [{ id: 'B', name: 'Beta' }] });
let n = 0;
const h = (t: typeof a, at: string, min: number): HistoryEntry => ({ id: String(n++), track: t, playedAt: new Date(at).toISOString(), msPlayed: min * 60000 });

const history = [
  h(a, '2026-12-09T10:00:00', 3), // this week (Wed)
  h(a, '2026-12-08T21:00:00', 3), // this week (Tue)
  h(b, '2026-12-07T08:00:00', 4), // this week (Mon)
  h(b, '2026-12-03T08:00:00', 10), // previous week (Thu)
  h(a, '2026-11-20T08:00:00', 5), // previous month
];

describe('periods', () => {
  it('weeks start on Monday and months on the 1st', () => {
    expect(startOfWeek(now).getDay()).toBe(1);
    const w = periodBounds('week', 0, now);
    expect(w.start.getDate()).toBe(7);
    expect(w.end.getDate()).toBe(14);
    const m = periodBounds('month', -1, now);
    expect(m.start.getMonth()).toBe(10);
    expect(m.end.getMonth()).toBe(11);
  });

  it('aggregates a week: minutes, top lists, weekday and new artists', () => {
    const { start, end } = periodBounds('week', 0, now);
    const p = computePeriod(history, start, end);
    expect(p.plays).toBe(3);
    expect(Math.round(p.totalMs / 60000)).toBe(10);
    expect(p.topArtists[0].artist.name).toBe('Alpha'); // 6 min vs 4 min
    expect(p.topArtists[0].tracks).toBe(1);
    expect(p.topAlbums[0].album.name).toBe('First');
    expect(p.weekday[0]).toBe(4); // Monday
    expect(p.activeDays).toBe(3);
    expect(p.newArtists).toHaveLength(0); // both heard before this week
    const prev = computePeriod(history, ...Object.values(periodBounds('week', -1, now)) as [Date, Date]);
    expect(prev.newArtists.map((x) => x.artist.name)).toEqual(['Beta']);
  });

  it('computes streaks, timeline buckets and change', () => {
    expect(streaks(history, now)).toEqual({ current: 3, longest: 3 });
    const tl = timeline(history, new Date('2026-12-01T00:00:00'), new Date('2026-12-10T00:00:00'), 'day');
    expect(tl).toHaveLength(9);
    expect(Math.round(tl[2].minutes)).toBe(10);
    expect(changePct(10, 5)).toBe(100);
    expect(changePct(5, 0)).toBeNull();
  });

  it('measures the longest continuous session', () => {
    const s = [h(a, '2026-12-01T10:03:00', 3), h(b, '2026-12-01T10:07:00', 4), h(a, '2026-12-01T12:00:00', 3)];
    expect(longestSession(s)).toBe(7 * 60000);
  });
});

describe('computeStats (compat)', () => {
  it('keeps the old summary shape', () => {
    const s = computeStats(history, 30, now);
    expect(s.plays).toBe(5); // Nov 20 is within 30 days of Dec 9
    expect(s.daily).toHaveLength(30);
    expect(computeStats(history, null, now).uniqueArtists).toBe(2);
  });
});
