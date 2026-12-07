import { beforeEach, describe, expect, it } from 'vitest';
import {
  exportPlaylistCsv,
  exportPlaylistM3u,
  exportPlaylistText,
  findDuplicateTrackIndices,
} from '@/lib/playlistTools';
import { useLibrary } from '@/stores/library';
import type { Playlist } from '@/core/types';
import { track } from './fixtures';

describe('playlistTools', () => {
  beforeEach(() => {
    useLibrary.setState({ playlists: [], outbox: [] });
  });

  it('detects duplicates by id or normalized title + artist', () => {
    const a = track('1', { title: 'Get Lucky', artists: [{ name: 'Daft Punk' }] });
    const b = track('2', { title: '  get   lucky ', artists: [{ name: 'daft punk' }] });
    const c = track('3', { title: 'Instant Crush', artists: [{ name: 'Daft Punk' }] });
    const d = track('1', { title: 'Get Lucky', artists: [{ name: 'Daft Punk' }] });

    expect(findDuplicateTrackIndices([a, b, c, d])).toEqual([1, 3]);
  });

  it('duplicates and deduplicates playlists in the library store', () => {
    const a = track('1', { title: 'One More Time', artists: [{ name: 'Daft Punk' }] });
    const dup = track('2', { title: 'one more time', artists: [{ name: 'Daft Punk' }] });
    const b = track('3', { title: 'Aerodynamic', artists: [{ name: 'Daft Punk' }] });

    const pl = useLibrary.getState().createPlaylist('Electro', [a, dup, b]);
    const copy = useLibrary.getState().duplicatePlaylist(pl.id, 'copy');
    expect(copy).not.toBeNull();
    expect(copy!.name).toBe('Electro (copy)');
    expect(copy!.tracks).toHaveLength(3);

    const removed = useLibrary.getState().deduplicatePlaylist(pl.id);
    expect(removed).toBe(1);
    const updated = useLibrary.getState().playlists.find((p) => p.id === pl.id)!;
    expect(updated.tracks.map((t) => t.id)).toEqual([a.id, b.id]);
  });

  it('exports playlists to CSV, M3U8 and plain text', () => {
    const pl: Playlist = {
      id: 'p1',
      name: 'My Mix',
      tracks: [
        track('yt1', { title: 'Track, "One"', artists: [{ name: 'Artist A' }], album: { name: 'Album X' }, durationSec: 210 }),
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    const csv = exportPlaylistCsv(pl);
    expect(csv).toContain('Track Name,Artist Name(s),Album Name,Track Duration (ms),Track URI');
    expect(csv).toContain('"Track, ""One""",Artist A,Album X,210000,https://music.youtube.com/watch?v=yt1');

    const m3u = exportPlaylistM3u(pl);
    expect(m3u).toContain('#EXTM3U');
    expect(m3u).toContain('#PLAYLIST:My Mix');
    expect(m3u).toContain('#EXTINF:210,Artist A - Track, "One"');
    expect(m3u).toContain('https://music.youtube.com/watch?v=yt1');

    expect(exportPlaylistText(pl)).toBe('Artist A - Track, "One"');
  });
});
