import { describe, expect, it, vi } from 'vitest';
import type { Track } from '@/core/types';
import { findOnYouTube, scoreYouTube } from '@/player/youtubeMatch';

const track = (title: string, artists: string[], durationSec: number | undefined, id = title, album?: string): Track => ({
  id, provider: 'ytmusic', externalId: id, title, artists: artists.map((name) => ({ name })), durationSec,
  album: album ? { name: album } : undefined, source: { kind: 'youtube', videoId: id },
});

// What YouTube Music really returns around this song.
const wanted = track('Poppyn Universe', ['Belmondawg', 'Expo 2000', 'Yomen'], 146, 'spotify', 'Hustle As Usual EP');
const right = track('Poppyn Universe', ['Belmondawg', 'Expo 2000', 'Yomen'], 146, 'sdbyqIksCe4', 'Hustle As Usual EP');
const otherSong = track("Pappardelle all'arrabbiata - Instrumental", ['Belmondawg', 'Expo 2000'], 135, 'yWjx9xzZHV4', 'Hustle As Usual EP Instrumental');
const clip = track('BELMONDAWG FEAT. YOMEN - POPPYN UNIVERSE', ['POPPYN'], 153, 'gkj3xnrJJsk');
const unrelated = track('Dzień dobry', ['Belmondo'], 146, 'unrelated');

const searching = (songs: Track[], videos: Track[] = []) => ({
  searchTracks: vi.fn(async () => songs),
  searchVideos: vi.fn(async () => videos),
  searchYouTube: vi.fn(async () => videos),
});

describe('finding the YouTube upload of a Spotify song', () => {
  it('takes the song itself, not another one from the same record, and stops there', async () => {
    const search = searching([otherSong, unrelated, right]);
    expect(await findOnYouTube(wanted, search)).toBe('sdbyqIksCe4');
    expect(search.searchTracks).toHaveBeenCalledTimes(1);
    expect(search.searchVideos).not.toHaveBeenCalled();
  });

  it('plays nothing rather than a different song', async () => {
    expect(await findOnYouTube(wanted, searching([otherSong, unrelated], [unrelated]))).toBeNull();
  });

  it('accepts the music video when there is no plain song', async () => {
    expect(await findOnYouTube(wanted, searching([otherSong], [clip]))).toBe('gkj3xnrJJsk');
  });

  it('keeps instrumentals and remixes out unless one was asked for', () => {
    expect(scoreYouTube(wanted, track('Poppyn Universe - Instrumental', ['Belmondawg'], 146), 'song')).toBeNull();
    expect(scoreYouTube(wanted, track('Poppyn Universe (sped up)', ['Belmondawg'], 146), 'video')).toBeNull();
    const asked = track('Poppyn Universe - Instrumental', ['Belmondawg'], 146);
    expect(scoreYouTube(asked, track('Poppyn Universe - Instrumental', ['Belmondawg'], 146), 'song')).not.toBeNull();
  });

  it('wants the same artist and about the same length', () => {
    expect(scoreYouTube(wanted, track('Poppyn Universe', ['Ktoś Inny'], 146), 'song')).toBeNull();
    expect(scoreYouTube(wanted, track('Poppyn Universe', ['Belmondawg'], 3600), 'video')).toBeNull();
    const near = scoreYouTube(wanted, right, 'song')!;
    expect(near).toBeGreaterThan(scoreYouTube(wanted, clip, 'video')!);
  });

  it('reports a failed search instead of calling the song missing', async () => {
    const down = vi.fn(async () => { throw new Error('offline'); });
    await expect(findOnYouTube(wanted, { searchTracks: down, searchVideos: down, searchYouTube: down })).rejects.toThrow();
  });
});
