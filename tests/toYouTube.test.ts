import { describe, expect, it, vi } from 'vitest';
import type { Track } from '@/core/types';
import { moveToYouTube } from '@/services/toYouTube';

const spotify = (id: string, title: string): Track => ({
  id: `spotify:${id}`, provider: 'spotify', externalId: id, title, artists: [{ id: 'sp-artist', name: 'Belmondawg' }],
  album: { id: 'sp-album', name: 'Płyta' }, artwork: 'https://i.scdn.co/cover', durationSec: 150, source: { kind: 'spotify', uri: `spotify:track:${id}` },
});
const upload = (id: string, title: string): Track => ({
  id: `ytmusic:${id}`, provider: 'ytmusic', externalId: id, title, artists: [{ name: 'Belmondawg' }], durationSec: 150, source: { kind: 'youtube', videoId: id },
});

describe('moving Spotify songs to YouTube', () => {
  const search = {
    searchTracks: vi.fn(async (q: string) => (q.includes('Kapusta') ? [upload('vid-kapusta', 'Kapusta')] : [])),
    searchVideos: vi.fn(async () => []),
    searchYouTube: vi.fn(async () => []),
  };

  it('keeps the song, changes where it plays from, and leaves what it cannot find', async () => {
    const youtube = upload('already', 'Inna');
    const progress = vi.fn();
    const result = await moveToYouTube([spotify('a', 'Kapusta'), youtube, spotify('b', 'Nie ma takiej')], progress, undefined, search);
    expect(result).toMatchObject({ moved: 1, missing: 1 });
    expect(result.tracks[0]).toMatchObject({
      id: 'spotify:a', title: 'Kapusta', artwork: 'https://i.scdn.co/cover', provider: 'ytmusic',
      source: { kind: 'youtube', videoId: 'vid-kapusta', pinSource: true }, artists: [{ name: 'Belmondawg' }], album: { name: 'Płyta' },
    });
    expect(result.tracks[1]).toBe(youtube);
    expect(result.tracks[2]!.source.kind).toBe('spotify');
    expect(progress).toHaveBeenLastCalledWith(2, 2);
  });
});
