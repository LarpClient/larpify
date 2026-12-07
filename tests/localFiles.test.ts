import { describe, expect, it } from 'vitest';
import { isLosslessFormat, metaToTrack } from '@/services/localFiles';
import { isPathInFolder, useLibrary } from '@/stores/library';
import { rowTrack } from '@/services/sync';

describe('localFiles', () => {
  it('converts LocalTrackMeta to a stable Track with lossless badge', () => {
    const t1 = metaToTrack({
      path: 'D:\\Music\\Pink Floyd\\01 - Time.flac',
      title: 'Time',
      artist: 'Pink Floyd',
      album: 'The Dark Side of the Moon',
      durationSec: 413,
      format: 'FLAC 24-bit/96kHz',
      sampleRate: 96000,
      bitDepth: 24,
      sizeBytes: 120_000_000,
    });
    const t2 = metaToTrack({
      path: 'd:\\music\\pink floyd\\01 - time.flac',
      title: 'Time',
      artist: 'Pink Floyd',
      album: 'The Dark Side of the Moon',
      durationSec: 413,
      format: 'FLAC 24-bit/96kHz',
      sampleRate: 96000,
      bitDepth: 24,
      sizeBytes: 120_000_000,
    });

    expect(t1.id).toBe(t2.id);
    expect(t1.provider).toBe('local');
    expect(t1.source).toEqual({
      kind: 'local',
      path: 'D:\\Music\\Pink Floyd\\01 - Time.flac',
      format: 'FLAC 24-bit/96kHz',
    });
    expect(t1.format).toBe('FLAC 24-bit/96kHz');
    expect(t1.album?.name).toBe('The Dark Side of the Moon');
  });

  it('identifies lossless audio formats accurately', () => {
    expect(isLosslessFormat('FLAC')).toBe(true);
    expect(isLosslessFormat('FLAC 24-bit/96kHz')).toBe(true);
    expect(isLosslessFormat('WAV')).toBe(true);
    expect(isLosslessFormat('AIFF')).toBe(true);
    expect(isLosslessFormat('MP3')).toBe(false);
    expect(isLosslessFormat('OPUS')).toBe(false);
    expect(isLosslessFormat(undefined)).toBe(false);
  });

  it('matches folder boundaries without deleting sibling prefix folders', () => {
    expect(isPathInFolder('D:\\Music\\Song.flac', 'D:\\Music')).toBe(true);
    expect(isPathInFolder('D:\\Music\\Sub\\Song.flac', 'D:\\Music\\')).toBe(true);
    expect(isPathInFolder('D:\\Music2\\Song.flac', 'D:\\Music')).toBe(false);
    expect(isPathInFolder('/home/user/music2/a.flac', '/home/user/music')).toBe(false);
    expect(isPathInFolder('/home/user/music/a.flac', '/home/user/music')).toBe(true);

    const t1 = metaToTrack({
      path: 'D:\\Music\\a.flac',
      title: 'A',
      artist: 'X',
      format: 'FLAC',
      sizeBytes: 100,
    });
    const t2 = metaToTrack({
      path: 'D:\\Music2\\b.flac',
      title: 'B',
      artist: 'Y',
      format: 'FLAC',
      sizeBytes: 100,
    });
    useLibrary.setState({ localFolders: ['D:\\Music', 'D:\\Music2'], localTracks: [t1, t2] });
    useLibrary.getState().removeLocalFolder('D:\\Music');
    expect(useLibrary.getState().localFolders).toEqual(['D:\\Music2']);
    expect(useLibrary.getState().localTracks.map((t) => t.id)).toEqual([t2.id]);
  });

  it('restores provider-specific PlaybackSource in sync rowTrack', () => {
    const sp = rowTrack({
      id: 'spotify:abc123',
      provider: 'spotify',
      external_id: 'abc123',
      title: 'Song',
      artists: [{ name: 'Artist' }],
      album: null,
      duration_sec: 180,
      artwork_url: null,
    });
    expect(sp.source).toEqual({ kind: 'spotify', uri: 'spotify:track:abc123' });

    const loc = rowTrack({
      id: 'local:xyz',
      provider: 'local',
      external_id: 'D:\\Music\\a.flac',
      title: 'A',
      artists: [{ name: 'X' }],
      album: null,
      duration_sec: 200,
      artwork_url: null,
    });
    expect(loc.source).toEqual({ kind: 'local', path: 'D:\\Music\\a.flac' });

    const yt = rowTrack({
      id: 'ytmusic:vid1',
      provider: 'ytmusic',
      external_id: 'vid1',
      title: 'YT',
      artists: [{ name: 'Y' }],
      album: null,
      duration_sec: 150,
      artwork_url: null,
    });
    expect(yt.source).toEqual({ kind: 'youtube', videoId: 'vid1' });
  });
});
