import { describe, expect, it } from 'vitest';
import { isLosslessFormat, metaToTrack } from '@/services/localFiles';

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
});
