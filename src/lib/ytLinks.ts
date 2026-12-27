import { isPlayStore } from '@/lib/platform';
/** Recognises YouTube / YouTube Music and Spotify links pasted into Larpify. */
export type YtLink =
  | { kind: 'video'; videoId: string; playlistId?: string }
  | { kind: 'playlist'; playlistId: string }
  | { kind: 'album'; browseId: string }
  | { kind: 'artist'; channelId: string };

export type SpotifyLink =
  | { kind: 'spotify_track'; id: string; url: string }
  | { kind: 'spotify_album'; id: string; url: string }
  | { kind: 'spotify_playlist'; id: string; url: string }
  | { kind: 'spotify_artist'; id: string; url: string };

export type SoundCloudLink = { kind: 'soundcloud'; url: string };
export type BandcampLink = { kind: 'bandcamp'; url: string };

export type MusicLink = YtLink | SpotifyLink | SoundCloudLink | BandcampLink;

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;
const HOSTS = /^(?:www\.|m\.|music\.)?(?:youtube\.com|youtube-nocookie\.com)$/;

export function parseYouTubeLink(input: string): YtLink | null {
  const raw = input.trim();
  if (!raw || /\s/.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const list = url.searchParams.get('list') ?? undefined;
  const path = url.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be') {
    const id = path[0];
    return id && VIDEO_ID.test(id) ? { kind: 'video', videoId: id, playlistId: list } : null;
  }
  if (!HOSTS.test(host)) return null;

  const v = url.searchParams.get('v');
  if (path[0] === 'watch' && v && VIDEO_ID.test(v)) return { kind: 'video', videoId: v, playlistId: list };
  if ((path[0] === 'shorts' || path[0] === 'embed' || path[0] === 'live') && path[1] && VIDEO_ID.test(path[1])) {
    return { kind: 'video', videoId: path[1] };
  }
  if (path[0] === 'playlist' && list) return { kind: 'playlist', playlistId: list };
  if (path[0] === 'browse' && path[1]?.startsWith('MPRE')) return { kind: 'album', browseId: path[1] };
  if (path[0] === 'channel' && path[1]?.startsWith('UC')) return { kind: 'artist', channelId: path[1] };
  return null;
}

export function parseSpotifyLink(input: string): SpotifyLink | null {
  if (isPlayStore) return null;
  const raw = input.trim();
  if (!raw || /\s/.test(raw)) return null;

  const uriMatch = /^spotify:(track|album|playlist|artist):([A-Za-z0-9]{22})$/i.exec(raw);
  if (uriMatch) {
    const kind = uriMatch[1].toLowerCase() as 'track' | 'album' | 'playlist' | 'artist';
    const id = uriMatch[2];
    const url = `https://open.spotify.com/${kind}/${id}`;
    return { kind: `spotify_${kind}`, id, url } as SpotifyLink;
  }

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (host !== 'open.spotify.com' && host !== 'play.spotify.com') return null;

  // Strip optional locale segment like /intl-pl/track/...
  const parts = url.pathname.split('/').filter(Boolean);
  const offset = parts[0]?.startsWith('intl-') ? 1 : 0;
  const type = parts[offset]?.toLowerCase();
  const id = parts[offset + 1];
  if (!id || !SPOTIFY_ID.test(id)) return null;
  if (type === 'track' || type === 'album' || type === 'playlist' || type === 'artist') {
    return {
      kind: `spotify_${type}`,
      id,
      url: `https://open.spotify.com/${type}/${id}`,
    } as SpotifyLink;
  }
  return null;
}

const SC_NON_CONTENT = new Set([
  'discover', 'feed', 'stream', 'search', 'upload', 'you', 'settings', 'notifications',
  'messages', 'charts', 'pro', 'go', 'jobs', 'pages', 'terms-of-use', 'imprint',
]);

export function parseSoundCloudLink(input: string): SoundCloudLink | null {
  const raw = input.trim();
  if (!raw || /\s/.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (host !== 'soundcloud.com' && host !== 'www.soundcloud.com' && host !== 'm.soundcloud.com' && host !== 'on.soundcloud.com') {
    return null;
  }
  const parts = url.pathname.split('/').filter(Boolean);
  if (!parts.length) return null;
  if (host !== 'on.soundcloud.com' && SC_NON_CONTENT.has(parts[0].toLowerCase())) {
    return null;
  }
  // Keep only secret_token if present (for unlisted/private SoundCloud shares).
  const secret = url.searchParams.get('secret_token');
  const cleanHost = host === 'on.soundcloud.com' ? 'on.soundcloud.com' : 'soundcloud.com';
  const cleanPath = `/${parts.join('/')}`;
  const cleanUrl = secret
    ? `https://${cleanHost}${cleanPath}?secret_token=${encodeURIComponent(secret)}`
    : `https://${cleanHost}${cleanPath}`;
  return { kind: 'soundcloud', url: cleanUrl };
}

export function parseBandcampLink(input: string): BandcampLink | null {
  const raw = input.trim();
  if (!raw || /\s/.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (!host.endsWith('.bandcamp.com')) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts.length < 2) return null;
  const kind = parts[0].toLowerCase();
  if (kind !== 'track' && kind !== 'album') return null;
  return { kind: 'bandcamp', url: `https://${host}/${kind}/${parts[1]}` };
}

export function parseMusicLink(input: string): MusicLink | null {
  return parseYouTubeLink(input) ?? parseSpotifyLink(input) ?? parseSoundCloudLink(input) ?? parseBandcampLink(input);
}
