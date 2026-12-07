import type {
  Album, ArtistPage, RemotePlaylist, SearchFilter, SearchResults, Shelf, Track, ProviderId,
} from '@/core/types';

/**
 * Every music catalog source implements this contract. The UI and stores only
 * talk to `MusicProvider`, so swapping YouTube Music for another catalog only
 * means writing a new adapter and registering it in `registry.ts`.
 */
export interface ProviderCapabilities {
  albums: boolean;
  artists: boolean;
  discography: boolean;
  radio: boolean;
  homeFeed: boolean;
  charts: boolean;
  suggestions: boolean;
  plainLyrics: boolean;
  remotePlaylists: boolean;
}

export interface MusicProvider {
  readonly id: ProviderId;
  readonly displayName: string;
  readonly official: boolean;
  readonly capabilities: ProviderCapabilities;

  /** Lazily prepares sessions etc. Must be idempotent. */
  init(): Promise<void>;

  search(query: string, filter?: SearchFilter): Promise<SearchResults>;
  searchTracks(query: string, limit?: number): Promise<Track[]>;
  suggestions?(query: string): Promise<string[]>;

  getAlbum?(id: string): Promise<Album>;
  getArtist?(id: string): Promise<ArtistPage>;
  getDiscography?(ref: string): Promise<Album[]>;
  getPlaylist?(id: string): Promise<RemotePlaylist>;
  /** Metadata for a single YouTube video id (used for pasted links). */
  getTrack?(videoId: string): Promise<Track | null>;

  /** Tracks similar to the seed (used for autoplay / "radio"). */
  getRadio?(seed: Track): Promise<Track[]>;
  getHomeFeed?(): Promise<Shelf[]>;
  getCharts?(): Promise<Shelf[]>;
  getPlainLyrics?(track: Track): Promise<{ text: string; source?: string } | null>;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly code: 'network' | 'rate_limit' | 'not_found' | 'config' | 'unsupported' | 'parse' | 'unknown',
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}
