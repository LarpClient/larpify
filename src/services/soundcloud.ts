import { createAhead } from '@/lib/ahead';
import { invoke } from '@tauri-apps/api/core';
import type { Track } from '@/core/types';
import { isTauri } from '@/lib/platform';

export interface ScTrackDto {
  id: string;
  title: string;
  artist: string;
  artistId?: string | null;
  artwork?: string | null;
  durationSec?: number | null;
  permalinkUrl?: string | null;
  snipped: boolean;
  downloadable?: boolean;
}

export interface ScResolveResultDto {
  kind: 'track' | 'playlist';
  title: string;
  author?: string | null;
  artwork?: string | null;
  url: string;
  track?: ScTrackDto | null;
  tracks: ScTrackDto[];
}

export interface ScStreamInfo {
  url: string;
  protocol: 'progressive' | 'hls' | string;
  mimeType: string;
  snipped: boolean;
}

export interface ResolvedSoundCloud {
  kind: 'track' | 'playlist';
  title: string;
  author?: string;
  artwork?: string;
  url: string;
  track?: Track;
  tracks: Track[];
}

export function isSoundCloudAvailable(): boolean {
  return isTauri();
}

export function mapSoundCloudTrack(dto: ScTrackDto): Track {
  return {
    id: `soundcloud:${dto.id}`,
    provider: 'soundcloud',
    externalId: dto.id,
    title: dto.title,
    artists: [{ name: dto.artist }],
    durationSec: dto.durationSec ?? undefined,
    artwork: dto.artwork ?? undefined,
    format: dto.snipped ? 'SC · 30s Go+' : 'SoundCloud',
    source: {
      kind: 'soundcloud',
      trackId: dto.id,
      permalinkUrl: dto.permalinkUrl ?? undefined,
      downloadable: dto.downloadable || undefined,
    },
  };
}

export async function resolveSoundCloudUrl(url: string): Promise<ResolvedSoundCloud> {
  if (!isTauri()) {
    throw new Error('SoundCloud playback & resolution requires the Larpify desktop app.');
  }
  const dto = await invoke<ScResolveResultDto>('sc_resolve', { url });
  const tracks = dto.tracks.map(mapSoundCloudTrack);
  return {
    kind: dto.kind,
    title: dto.title,
    author: dto.author ?? undefined,
    artwork: dto.artwork ?? undefined,
    url: dto.url,
    track: dto.track ? mapSoundCloudTrack(dto.track) : tracks[0],
    tracks,
  };
}

export async function searchSoundCloudTracks(query: string, limit = 20): Promise<Track[]> {
  if (!isTauri() || !query.trim()) return [];
  const dtos = await invoke<ScTrackDto[]>('sc_search', { query: query.trim(), limit });
  return dtos.map(mapSoundCloudTrack);
}

export function prefetchSoundCloudStream(trackId: string): void {
  ahead.put(trackId, () => resolveSoundCloudStream(trackId));
}
const ahead = createAhead<ScStreamInfo>();

export async function resolveSoundCloudStream(trackId: string): Promise<ScStreamInfo> {
  const ready = ahead.take(trackId);
  if (ready) return ready;
  const numId = Number(trackId);
  if (!Number.isFinite(numId) || numId <= 0) {
    throw new Error('Invalid SoundCloud track ID');
  }
  return invoke<ScStreamInfo>('sc_stream', { trackId: numId });
}
