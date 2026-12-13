import { describe, expect, it } from 'vitest';
import { pickPlays } from '@/services/playCounts';

// As YouTube Music's song search really returns them.
const hits = [
  { title: 'Alison', artists: 'Jeremy Fisher', plays: '1.4K' },
  { title: 'Alison', artists: 'Slowdive', plays: '12M' },
  { title: 'When the Sun Hits', artists: 'Slowdive', plays: '55M' },
];

describe('play counts', () => {
  it('takes the count of this song by this artist only', () => {
    expect(pickPlays({ title: 'Alison', artists: [{ name: 'Slowdive' }] }, hits)).toBe('12M');
    expect(pickPlays({ title: 'Alison - 2005 Remaster', artists: [{ name: 'Slowdive' }] }, hits)).toBe('12M');
    expect(pickPlays({ title: 'Dagger', artists: [{ name: 'Slowdive' }] }, hits)).toBeNull();
    expect(pickPlays({ title: 'Alison', artists: [{ name: 'Elvis Costello' }] }, hits)).toBeNull();
  });
});
