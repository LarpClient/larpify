import { describe, it, expect } from 'vitest';
import { parseCsv, tracksFromCsv, tracksFromText, scoreCandidate, matchAll } from '@/services/spotifyImport';
import type { MusicProvider } from '@/providers/types';
import { track } from './fixtures';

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
});
