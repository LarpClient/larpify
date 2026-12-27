import type { ProviderId } from '@/core/types';
import type { MusicProvider } from './types';
import { YtMusicProvider } from './ytmusic/YtMusicProvider';
import { YouTubeDataProvider } from './youtubeData/YouTubeDataProvider';
import { SpotifyProvider } from './spotify/SpotifyProvider';
import { env, isPlayStore } from '@/lib/platform';

/**
 * Central provider registry. To add another catalog (e.g. Jamendo, Audius,
 * a licensed B2B API): implement `MusicProvider`, add a case below and a
 * `PlaybackEngine` for its `PlaybackSource` kind if it isn't YouTube.
 */
const instances = new Map<string, MusicProvider>();

export interface ProviderConfig {
  id: ProviderId;
  youtubeApiKey?: string;
  region?: string;
  lang?: string;
}

export function getProvider(cfg: ProviderConfig): MusicProvider {
  const key = `${cfg.id}|${cfg.youtubeApiKey ?? ''}|${cfg.region ?? ''}|${cfg.lang ?? ''}`;
  let p = instances.get(key);
  if (!p) {
    p =
      cfg.id === 'spotify' && !isPlayStore
        ? new SpotifyProvider()
        : cfg.id === 'youtube-data'
          ? new YouTubeDataProvider(cfg.youtubeApiKey || env.youtubeApiKey || '', cfg.region)
          : new YtMusicProvider({ location: cfg.region, lang: cfg.lang });
    instances.set(key, p);
  }
  return p;
}

const ALL_PROVIDERS: Array<{ id: ProviderId; name: string; official: boolean; needsKey: boolean }> = [
  { id: 'ytmusic', name: 'YouTube Music (YouTube.js)', official: false, needsKey: false },
  { id: 'youtube-data', name: 'YouTube Data API v3', official: true, needsKey: true },
  { id: 'spotify', name: 'Spotify (Web Playback SDK · Beta)', official: true, needsKey: true },
];

export const PROVIDERS = ALL_PROVIDERS.filter((p) => !(isPlayStore && p.id === 'spotify'));
