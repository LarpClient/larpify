import { createAhead } from '@/lib/ahead';
import { invoke } from '@tauri-apps/api/core';
import type { Track } from '@/core/types';
import { isTauri } from '@/lib/platform';

export interface BcTrackDto {
  id: string;
  title: string;
  artist: string;
  album?: string | null;
  artwork?: string | null;
  durationSec?: number | null;
  pageUrl: string;
}

export interface BcResolveResultDto {
  kind: 'track' | 'album';
  title: string;
  artist: string;
  artwork?: string | null;
  url: string;
  track?: BcTrackDto | null;
  tracks: BcTrackDto[];
}

export interface BcSearchHit {
  kind: 'track' | 'album';
  title: string;
  artist: string;
  album?: string | null;
  url: string;
  artwork?: string | null;
}

export interface ResolvedBandcamp {
  kind: 'track' | 'album';
  title: string;
  artist: string;
  artwork?: string;
  url: string;
  track?: Track;
  tracks: Track[];
}

export function isBandcampAvailable(): boolean {
  return isTauri();
}

export function mapBandcampTrack(dto: BcTrackDto): Track {
  return {
    id: `bandcamp:${dto.id}`,
    provider: 'bandcamp',
    externalId: dto.pageUrl,
    title: dto.title,
    artists: [{ name: dto.artist }],
    album: dto.album ? { name: dto.album } : undefined,
    durationSec: dto.durationSec ?? undefined,
    artwork: dto.artwork ?? undefined,
    format: 'Bandcamp',
    source: {
      kind: 'bandcamp',
      pageUrl: dto.pageUrl,
      trackId: dto.id,
    },
  };
}

export async function resolveBandcampUrl(url: string): Promise<ResolvedBandcamp> {
  if (!isTauri()) {
    throw new Error('Bandcamp playback & resolution requires the Larpify desktop app.');
  }
  const dto = await invoke<BcResolveResultDto>('bc_resolve', { url });
  const tracks = dto.tracks.map(mapBandcampTrack);
  return {
    kind: dto.kind,
    title: dto.title,
    artist: dto.artist,
    artwork: dto.artwork ?? undefined,
    url: dto.url,
    track: dto.track ? mapBandcampTrack(dto.track) : tracks[0],
    tracks,
  };
}

export async function searchBandcamp(query: string, limit = 20): Promise<BcSearchHit[]> {
  if (!isTauri() || !query.trim()) return [];
  return invoke<BcSearchHit[]>('bc_search', { query: query.trim(), limit });
}

export function prefetchBandcampStream(pageUrl: string, trackId?: string): void {
  ahead.put(`${pageUrl}|${trackId ?? ''}`, () => resolveBandcampStream(pageUrl, trackId));
}
const ahead = createAhead<string>();

export async function resolveBandcampStream(pageUrl: string, trackId?: string): Promise<string> {
  const ready = ahead.take(`${pageUrl}|${trackId ?? ''}`);
  if (ready) return ready;
  return invoke<string>('bc_stream', { pageUrl, trackId: trackId ?? null });
}
