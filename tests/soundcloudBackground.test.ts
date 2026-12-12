import { describe, expect, it, vi } from 'vitest';
import type { Track } from '@/core/types';
import { findOnSoundCloud } from '@/player/soundcloudBackground';

const track = (id: string, title: string, artist: string, durationSec: number, kind: 'youtube' | 'soundcloud'): Track => ({
  id, provider: kind === 'youtube' ? 'ytmusic' : 'soundcloud', externalId: id, title, artists: [{ name: artist }], durationSec,
  source: kind === 'youtube' ? { kind, videoId: id } : { kind, trackId: id },
});

describe('SoundCloud stand-in for YouTube songs', () => {
  it('picks the matching upload and remembers it', async () => {
    const search = vi.fn(async () => [track('1', 'Other song', 'Someone', 90, 'soundcloud'), track('2', 'na pewno', 'Dawid Podsiadło', 201, 'soundcloud')]);
    const wanted = track('yt1', 'na pewno', 'Dawid Podsiadło', 200, 'youtube');
    expect(await findOnSoundCloud(wanted, search)).toEqual({ kind: 'soundcloud', trackId: '2' });
    await findOnSoundCloud(wanted, search);
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('keeps YouTube when nothing is close enough', async () => {
    const search = async () => [track('3', 'Completely different', 'Nobody', 30, 'soundcloud')];
    expect(await findOnSoundCloud(track('yt2', 'Lot', 'Kizo', 180, 'youtube'), search)).toBeNull();
  });
});
