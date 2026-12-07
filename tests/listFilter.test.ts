import { describe, it, expect } from 'vitest';
import { filterAndSort } from '@/lib/listFilter';
import { track } from './fixtures';

const list = [
  track('aaaaaaaaaaa', { title: 'Zebra', artists: [{ name: 'Beta' }], durationSec: 300 }),
  track('bbbbbbbbbbb', { title: 'apple', artists: [{ name: 'Gamma' }], durationSec: 120, album: { name: 'Fruit Łąka' } }),
  track('ccccccccccc', { title: 'Mango', artists: [{ name: 'Alpha' }], durationSec: undefined }),
];

describe('filterAndSort', () => {
  it('keeps custom order and original indices', () => {
    expect(filterAndSort(list, '', 'custom').map((v) => v.index)).toEqual([0, 1, 2]);
  });
  it('filters by title, artist and album, accent-insensitive, all terms', () => {
    expect(filterAndSort(list, 'gamma', 'custom').map((v) => v.index)).toEqual([1]);
    expect(filterAndSort(list, 'laka', 'custom').map((v) => v.index)).toEqual([1]);
    expect(filterAndSort(list, 'apple gamma', 'custom').map((v) => v.index)).toEqual([1]);
    expect(filterAndSort(list, 'apple beta', 'custom')).toHaveLength(0);
  });
  it('sorts by title, artist and duration (unknown last)', () => {
    expect(filterAndSort(list, '', 'title').map((v) => v.track.title)).toEqual(['apple', 'Mango', 'Zebra']);
    expect(filterAndSort(list, '', 'artist').map((v) => v.track.artists[0].name)).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(filterAndSort(list, '', 'duration').map((v) => v.index)).toEqual([1, 0, 2]);
  });
});
