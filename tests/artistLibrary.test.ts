import { describe, expect, it } from 'vitest';
import {
  filterArtistLikedTracks,
  filterArtistSavedAlbums,
  filterArtistTracks,
  normalizeArtistName,
  pluralCategory,
} from '@/lib/artistLibrary';
import { track } from './fixtures';
import type { LikedTrack, SavedAlbum } from '@/stores/library';

describe('artistLibrary', () => {
  it('normalizes YouTube Topic suffix and casing', () => {
    expect(normalizeArtistName('  Sentino - Topic  ')).toBe('sentino');
    expect(normalizeArtistName('Kaz   Bałagane')).toBe('kaz bałagane');
  });

  it('matches liked tracks by id, cross-provider name, and featured credits without false positives', () => {
    const tById = track('1', { artists: [{ id: 'UC_SENTINO', name: 'Different Alias' }] });
    const tByName = track('2', {
      provider: 'spotify',
      artists: [{ id: 'sp_other', name: 'sentino' }],
    });
    const tTopic = track('3', { artists: [{ name: 'Sentino - Topic' }] });
    const tFeatArray = track('4', {
      artists: [{ name: 'Żabson' }, { name: 'Hellfield' }, { name: 'Sentino' }],
    });
    const tFeatString = track('5', {
      provider: 'local',
      artists: [{ name: 'Malik Montana feat. Sentino' }],
    });
    const tCommaString = track('6', {
      provider: 'local',
      artists: [{ name: 'Żabson, Sentino, BNP' }],
    });
    const tFalsePositive1 = track('7', { artists: [{ name: 'SentinoX' }] });
    const tFalsePositive2 = track('8', { artists: [{ name: 'Kaz Bałagane' }] });

    const liked: LikedTrack[] = [
      tById,
      tFalsePositive1,
      tByName,
      tTopic,
      tFalsePositive2,
      tFeatArray,
      tFeatString,
      tCommaString,
    ].map((tr, i) => ({ track: tr, likedAt: `2026-01-0${i + 1}T00:00:00Z` }));

    const matched = filterArtistLikedTracks(liked, {
      routeId: 'UC_SENTINO',
      resolvedId: 'sp_sentino',
      name: 'Sentino',
    });

    expect(matched.map((t) => t.externalId)).toEqual(['1', '2', '3', '4', '5', '6']);
  });

  it('matches local tracks and saved albums for an artist', () => {
    const local = [
      track('l1', { provider: 'local', artists: [{ id: 'sp_sentino', name: 'Sentino' }] }),
      track('l2', { provider: 'local', artists: [{ name: 'Other' }] }),
    ];
    expect(filterArtistTracks(local, { resolvedId: 'sp_sentino', name: 'Sentino' }).map((t) => t.externalId)).toEqual(['l1']);

    const albums: SavedAlbum[] = [
      {
        album: { id: 'a1', provider: 'ytmusic', title: 'El Malo', artists: [{ name: 'Sentino' }] },
        savedAt: '2026-01-01T00:00:00Z',
      },
      {
        album: { id: 'a2', provider: 'spotify', title: 'Other Album', artists: [{ name: 'Mata' }] },
        savedAt: '2026-01-02T00:00:00Z',
      },
      {
        album: { id: 'a3', provider: 'ytmusic', title: 'Collab EP', artists: [{ name: 'BNP' }, { id: 'UC_SENTINO', name: 'Sentino' }] },
        savedAt: '2026-01-03T00:00:00Z',
      },
    ];
    expect(filterArtistSavedAlbums(albums, { routeId: 'UC_SENTINO', name: 'Sentino' }).map((a) => a.id)).toEqual(['a1', 'a3']);
  });

  it('computes Polish/English plural categories accurately', () => {
    expect(pluralCategory(1)).toBe('One');
    expect(pluralCategory(2)).toBe('Few');
    expect(pluralCategory(3)).toBe('Few');
    expect(pluralCategory(4)).toBe('Few');
    expect(pluralCategory(22)).toBe('Few');
    expect(pluralCategory(42)).toBe('Few');
    expect(pluralCategory(0)).toBe('Many');
    expect(pluralCategory(5)).toBe('Many');
    expect(pluralCategory(11)).toBe('Many');
    expect(pluralCategory(12)).toBe('Many');
    expect(pluralCategory(13)).toBe('Many');
    expect(pluralCategory(14)).toBe('Many');
    expect(pluralCategory(21)).toBe('Many');
    expect(pluralCategory(112)).toBe('Many');
  });
});
