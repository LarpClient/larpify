/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Converts YouTube.js (youtubei.js) parser nodes into Larpify domain objects.
 * YouTube.js node classes are loosely typed and change with YouTube's
 * responses, so this module is intentionally defensive: every field is
 * optional and unknown shapes are skipped instead of throwing.
 */
import type { Album, Artist, ArtistRef, MediaItem, RemotePlaylist, Track } from '@/core/types';
import { artworkUrl, parseDuration } from '@/lib/utils';

type Node = any;

const text = (v: Node): string | undefined => {
  if (v == null) return undefined;
  if (typeof v === 'string') return v;
  const s = v.text ?? v.toString?.();
  return typeof s === 'string' && s !== '[object Object]' && s !== 'N/A' ? s : undefined;
};

export const thumb = (n: Node, size = 544): string | undefined => {
  const candidates = n?.thumbnail?.contents ?? n?.thumbnails ?? n?.thumbnail ?? n?.thumbnail?.[0];
  const list = Array.isArray(candidates) ? candidates : candidates ? [candidates] : [];
  const best = list.reduce((a: Node, b: Node) => ((b?.width ?? 0) > (a?.width ?? 0) ? b : a), list[0]);
  return artworkUrl(best?.url, size);
};

const artistsOf = (n: Node): ArtistRef[] => {
  const raw = n?.artists ?? n?.authors;
  if (Array.isArray(raw) && raw.length) {
    return raw.map((a: Node) => ({ id: a.channel_id ?? a.endpoint?.payload?.browseId, name: text(a.name) ?? '' })).filter((a: ArtistRef) => a.name);
  }
  const author = n?.author;
  if (author) {
    const name = typeof author === 'string' ? author : text(author.name);
    if (name) return [{ id: author.channel_id, name }];
  }
  return [];
};

const durationOf = (n: Node): number | undefined => {
  const d = n?.duration;
  if (typeof d?.seconds === 'number' && d.seconds > 0) return d.seconds;
  return parseDuration(text(d?.text ?? d));
};

export function toTrack(n: Node, fallback?: Partial<Track>): Track | null {
  const videoId: string | undefined = n?.video_id ?? n?.id ?? n?.endpoint?.payload?.videoId;
  if (!videoId || typeof videoId !== 'string' || videoId.length !== 11) return null;
  const title = text(n.title) ?? text(n.name);
  if (!title) return null;
  const artists = artistsOf(n);
  const album = n.album?.name ? { id: n.album.id, name: n.album.name } : fallback?.album;
  return {
    id: `ytmusic:${videoId}`,
    provider: 'ytmusic',
    externalId: videoId,
    title,
    artists: artists.length ? artists : (fallback?.artists ?? []),
    album,
    durationSec: durationOf(n) ?? fallback?.durationSec,
    artwork: thumb(n) ?? fallback?.artwork,
    explicit: Array.isArray(n.badges) ? n.badges.some((b: Node) => /explicit/i.test(b?.icon_type ?? b?.label ?? '')) : undefined,
    source: { kind: 'youtube', videoId },
  };
}

export function toAlbum(n: Node): Album | null {
  const id = n?.id ?? n?.endpoint?.payload?.browseId;
  const title = text(n?.title) ?? text(n?.name);
  if (!id || !title) return null;
  const subtitle = text(n.subtitle);
  const artists = artistsOf(n);
  return {
    id,
    provider: 'ytmusic',
    title,
    artists,
    year: n.year ?? subtitle?.match(/\b(19|20)\d{2}\b/)?.[0],
    kind: subtitle?.split('•')[0]?.trim(),
    artwork: thumb(n),
    subtitle,
  };
}

export function toArtist(n: Node): Artist | null {
  const id = n?.id ?? n?.endpoint?.payload?.browseId;
  const name = text(n?.name) ?? text(n?.title);
  if (!id || !name) return null;
  return { id, provider: 'ytmusic', name, artwork: thumb(n, 400), subtitle: text(n.subtitle) };
}

export function toPlaylist(n: Node): RemotePlaylist | null {
  let id: string | undefined = n?.id ?? n?.endpoint?.payload?.browseId;
  const title = text(n?.title) ?? text(n?.name);
  if (!id || !title) return null;
  if (id.startsWith('VL')) id = id.slice(2);
  return { id, provider: 'ytmusic', title, subtitle: text(n.subtitle) ?? text(n.author?.name), artwork: thumb(n) };
}

export function toMediaItem(n: Node): MediaItem | null {
  const type: string | undefined = n?.item_type;
  switch (type) {
    case 'song':
    case 'video': {
      const t = toTrack(n);
      return t ? { type: 'track', item: t } : null;
    }
    case 'album':
    case 'single':
    case 'ep': {
      const a = toAlbum(n);
      return a ? { type: 'album', item: a } : null;
    }
    case 'artist':
    case 'library_artist': {
      const a = toArtist(n);
      return a ? { type: 'artist', item: a } : null;
    }
    case 'playlist': {
      const p = toPlaylist(n);
      return p ? { type: 'playlist', item: p } : null;
    }
    default: {
      if (n?.type === 'PlaylistPanelVideo') {
        const t = toTrack(n);
        return t ? { type: 'track', item: t } : null;
      }
      return null;
    }
  }
}

export const compact = <T>(arr: Array<T | null | undefined>): T[] => arr.filter((x): x is T => x != null);

/** Depth-first walk collecting every node whose `type` is in `types`. */
export function collectNodes(root: Node, types: string[], out: Node[] = [], seen = new Set<Node>()): Node[] {
  if (!root || typeof root !== 'object' || seen.has(root)) return out;
  seen.add(root);
  if (typeof root.type === 'string' && types.includes(root.type)) {
    out.push(root);
    return out;
  }
  for (const key of Object.keys(root)) {
    if (key === 'endpoint' || key === 'menu' || key === 'overlay') continue;
    const v = root[key];
    if (Array.isArray(v)) v.forEach((x) => collectNodes(x, types, out, seen));
    else if (v && typeof v === 'object') collectNodes(v, types, out, seen);
  }
  return out;
}

export { text as nodeText };
