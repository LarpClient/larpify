import type { Track } from '@/core/types';

export const track = (id: string, extra: Partial<Track> = {}): Track => ({
  id: `ytmusic:${id}`,
  provider: 'ytmusic',
  externalId: id,
  title: `Song ${id}`,
  artists: [{ id: 'UC1', name: 'Artist' }],
  durationSec: 200,
  source: { kind: 'youtube', videoId: id },
  ...extra,
});
