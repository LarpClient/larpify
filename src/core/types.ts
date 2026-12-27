/** Provider-agnostic domain model used everywhere in Larpify. */

export type ProviderId = 'ytmusic' | 'youtube-data' | 'spotify' | 'local' | 'soundcloud' | 'bandcamp';

export interface ArtistRef {
  id?: string;
  name: string;
}

export interface AlbumRef {
  id?: string;
  name: string;
}

/** How a track is actually played. */
export type PlaybackSource =
  | { kind: 'youtube'; videoId: string; pinSource?: boolean; /** Phone only: play in YouTube's own player. */ embed?: boolean }
  | { kind: 'spotify'; uri: string }
  | { kind: 'local'; path: string; format?: string }
  | { kind: 'soundcloud'; trackId: string; permalinkUrl?: string; downloadable?: boolean }
  | { kind: 'bandcamp'; pageUrl: string; trackId?: string };

export interface Track {
  /** Stable Larpify id: `${provider}:${externalId}` */
  id: string;
  provider: ProviderId;
  externalId: string;
  title: string;
  artists: ArtistRef[];
  album?: AlbumRef;
  durationSec?: number;
  artwork?: string;
  explicit?: boolean;
  /** Audio format badge for local/lossless files, e.g. 'FLAC 24-bit/96kHz', 'FLAC', 'WAV', 'MP3'. */
  format?: string;
  /** Optional Larpify Blend attribution badge showing who listened to this track. */
  blendTag?: { label: string; kind: 'shared' | 'discovery' | 'member' };
  source: PlaybackSource;
}

export interface Album {
  id: string;
  provider: ProviderId;
  title: string;
  artists: ArtistRef[];
  year?: string;
  kind?: string; // Album / Single / EP
  artwork?: string;
  tracks?: Track[];
  subtitle?: string;
}

export interface Artist {
  id: string;
  provider: ProviderId;
  name: string;
  artwork?: string;
  subtitle?: string;
}

export interface RemotePlaylist {
  id: string;
  provider: ProviderId;
  title: string;
  subtitle?: string;
  artwork?: string;
  tracks?: Track[];
}

export type MediaItem =
  | { type: 'track'; item: Track }
  | { type: 'album'; item: Album }
  | { type: 'artist'; item: Artist }
  | { type: 'playlist'; item: RemotePlaylist };

export interface Shelf {
  id: string;
  title: string;
  items: MediaItem[];
}

export interface ArtistPage {
  artist: Artist;
  description?: string;
  topTracks: Track[];
  albums: Album[];
  singles: Album[];
  related: Artist[];
  playlists: RemotePlaylist[];
  /** opaque continuation handle for the full discography */
  discographyRef?: string;
}

export interface SearchResults {
  top?: MediaItem;
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
  playlists: RemotePlaylist[];
}

export type SearchFilter = 'all' | 'tracks' | 'albums' | 'artists' | 'playlists';

/** Local, user-owned playlist (synced through Supabase when signed in). */
export interface Playlist {
  id: string;
  name: string;
  description?: string;
  coverUrl?: string;
  tracks: Track[];
  createdAt: string;
  updatedAt: string;
  importedFrom?: 'spotify' | 'soundcloud' | 'bandcamp' | 'csv' | 'text';
  /** Original Spotify playlist ID for automatic & one-click sync. */
  spotifyPlaylistId?: string;
  /** When true (default for imported Spotify playlists), new songs added on Spotify auto-sync to Larpify. */
  spotifyAutoSync?: boolean;
  /** Its Spotify songs were moved to YouTube, so new ones from Spotify are too. */
  onYouTube?: boolean;
  /** ISO timestamp of the last completed Spotify sync. */
  lastSyncedAt?: string;
}

export interface HistoryEntry {
  id: string;
  track: Track;
  playedAt: string;
  msPlayed: number;
}
