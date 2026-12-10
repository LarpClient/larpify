import { android } from './android';
import { isAndroid } from './platform';
import type { Playlist, Track } from '@/core/types';
import { artistNames } from './utils';

function normKey(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Finds indices of duplicate tracks inside a list (keeps the first occurrence).
 * Matches either exact `track.id` OR identical normalized `title + primary artist`.
 */
export function findDuplicateTrackIndices(tracks: Track[]): number[] {
  const seenIds = new Set<string>();
  const seenMeta = new Set<string>();
  const dups: number[] = [];

  for (let i = 0; i < tracks.length; i++) {
    const tr = tracks[i];
    const metaKey = `${normKey(tr.title)}::${normKey(tr.artists[0]?.name ?? '')}`;
    if (seenIds.has(tr.id) || (tr.title.trim() && seenMeta.has(metaKey))) {
      dups.push(i);
    } else {
      seenIds.add(tr.id);
      if (tr.title.trim()) seenMeta.add(metaKey);
    }
  }
  return dups;
}

function csvCell(v: string | number | undefined): string {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function trackReference(tr: Track): string {
  if (tr.source.kind === 'spotify') return tr.source.uri;
  if (tr.source.kind === 'local') return tr.source.path;
  if (tr.source.kind === 'soundcloud') return tr.source.permalinkUrl ?? `https://soundcloud.com/tracks/${tr.source.trackId}`;
  if (tr.source.kind === 'bandcamp') return tr.source.pageUrl;
  return `https://music.youtube.com/watch?v=${tr.source.videoId}`;
}

/** Exports a playlist as Exportify-compatible CSV. */
export function exportPlaylistCsv(playlist: Playlist): string {
  const header = 'Track Name,Artist Name(s),Album Name,Track Duration (ms),Track URI';
  const rows = playlist.tracks.map((tr) =>
    [
      csvCell(tr.title),
      csvCell(artistNames(tr.artists)),
      csvCell(tr.album?.name ?? ''),
      csvCell(tr.durationSec ? Math.round(tr.durationSec * 1000) : ''),
      csvCell(trackReference(tr)),
    ].join(','),
  );
  return [header, ...rows].join('\r\n');
}

/** Exports a playlist as standard Extended M3U8. */
export function exportPlaylistM3u(playlist: Playlist): string {
  const lines = ['#EXTM3U', `#PLAYLIST:${playlist.name}`];
  for (const tr of playlist.tracks) {
    const dur = tr.durationSec ? Math.round(tr.durationSec) : -1;
    const label = [artistNames(tr.artists), tr.title].filter(Boolean).join(' - ');
    lines.push(`#EXTINF:${dur},${label}`);
    lines.push(trackReference(tr));
  }
  return lines.join('\r\n');
}

/** Exports a playlist as plain `Artist - Title` text (re-importable by Larpify). */
export function exportPlaylistText(playlist: Playlist): string {
  return playlist.tracks
    .map((tr) => [artistNames(tr.artists), tr.title].filter(Boolean).join(' - '))
    .join('\n');
}

export function triggerFileDownload(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  if (isAndroid()) {
    void android.saveFile(filename, blob);
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function safeFilename(name: string): string {
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, 80) || 'playlist';
}

/**
 * Resizes and center-crops a local image file to a compact square JPEG data URL
 * so custom playlist covers persist cleanly in IndexedDB.
 */
export async function imageFileToCoverDataUrl(file: File, maxSize = 512): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file'));
    el.src = dataUrl;
  });

  const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
  if (!side) return dataUrl;
  const out = Math.min(maxSize, side);
  const sx = Math.floor(((img.naturalWidth || img.width) - side) / 2);
  const sy = Math.floor(((img.naturalHeight || img.height) - side) / 2);

  const canvas = document.createElement('canvas');
  canvas.width = out;
  canvas.height = out;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.drawImage(img, sx, sy, side, side, 0, 0, out, out);
  return canvas.toDataURL('image/jpeg', 0.86);
}
