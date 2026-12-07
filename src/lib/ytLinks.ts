/** Recognises YouTube / YouTube Music links pasted into Larpify. */
export type YtLink =
  | { kind: 'video'; videoId: string; playlistId?: string }
  | { kind: 'playlist'; playlistId: string }
  | { kind: 'album'; browseId: string }
  | { kind: 'artist'; channelId: string };

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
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
