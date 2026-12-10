import { android } from '@/lib/android';
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import type { Track } from '@/core/types';
import { registerWebLocalFile } from '@/player/localEngine';
import { isAndroid, isTauri } from '@/lib/platform';

export interface LocalTrackMeta {
  path: string;
  title: string;
  artist: string;
  album?: string | null;
  durationSec?: number | null;
  format: string;
  sampleRate?: number | null;
  bitDepth?: number | null;
  sizeBytes: number;
  artworkPath?: string | null;
}

const AUDIO_EXT_RE = /\.(flac|wav|mp3|ogg|opus|m4a|aac|aiff|webm)$/i;

/** Deterministic FNV-1a 32-bit hash so local track IDs stay stable across rescans & restarts. */
function stableHash(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export function metaToTrack(meta: LocalTrackMeta): Track {
  const key = stableHash(meta.path.toLowerCase());
  const artwork = meta.artworkPath ? (isTauri() ? convertFileSrc(meta.artworkPath) : meta.artworkPath) : undefined;
  return {
    id: `local:${key}`,
    provider: 'local',
    externalId: key,
    title: meta.title,
    artists: [{ name: meta.artist || 'Local File' }],
    album: meta.album ? { name: meta.album } : undefined,
    durationSec: meta.durationSec ?? undefined,
    artwork,
    format: meta.format,
    source: {
      kind: 'local',
      path: meta.path,
      format: meta.format,
    },
  };
}

export async function readLocalLrc(audioPath: string): Promise<string | null> {
  if (!isTauri() || !audioPath || audioPath.startsWith('webfile://')) return null;
  return invoke<string | null>('read_local_lrc', { audioPath }).catch(() => null);
}

export async function pickLocalFolder(): Promise<string | null> {
  if (isAndroid()) return android.pickFolder();
  return invoke<string | null>('pick_local_folder');
}

export async function pickLocalFiles(): Promise<string[]> {
  if (isAndroid()) return android.pickFiles();
  return invoke<string[]>('pick_local_files');
}

export async function scanLocalFolder(dir: string): Promise<Track[]> {
  // Android scans a private copy of the folder, so refresh it first.
  if (isAndroid()) await android.syncFolder(dir);
  const metas = await invoke<LocalTrackMeta[]>('scan_local_folder', { dir });
  return metas.map(metaToTrack);
}

export async function inspectLocalFiles(paths: string[]): Promise<Track[]> {
  const metas = await invoke<LocalTrackMeta[]>('inspect_local_files', { paths });
  return metas.map(metaToTrack);
}

export interface DroppedWebFile {
  file: File;
  relPath?: string;
  handle?: FileSystemFileHandle;
}

/** Collects audio files (including inside dropped folders) with persistent FileSystemFileHandles when available. */
export async function collectDroppedAudioFiles(dataTransfer: DataTransfer): Promise<DroppedWebFile[]> {
  const items = Array.from(dataTransfer.items ?? []);
  type HandleItem = DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> };
  const hasHandleApi = items.some((it) => typeof (it as HandleItem).getAsFileSystemHandle === 'function');

  if (hasHandleApi) {
    // Capture handle promises synchronously before the drop event ends.
    const handlePromises = items
      .filter((it) => it.kind === 'file')
      .map((it) => (it as HandleItem).getAsFileSystemHandle?.().catch(() => null) ?? Promise.resolve(null));
    const handles = await Promise.all(handlePromises);
    const collected: DroppedWebFile[] = [];

    const walk = async (handle: FileSystemHandle, prefix: string, depth: number) => {
      if (depth > 8 || collected.length >= 2000) return;
      if (handle.kind === 'file') {
        const fh = handle as FileSystemFileHandle;
        if (!AUDIO_EXTS_RE_MATCH(fh.name)) return;
        try {
          const file = await fh.getFile();
          collected.push({ file, relPath: prefix ? `${prefix}/${fh.name}` : fh.name, handle: fh });
        } catch { /* ignore unreadable file */ }
      } else if (handle.kind === 'directory') {
        const dh = handle as FileSystemDirectoryHandle & { values?: () => AsyncIterable<FileSystemHandle> };
        if (!dh.values) return;
        const nextPrefix = prefix ? `${prefix}/${dh.name}` : dh.name;
        for await (const child of dh.values()) {
          await walk(child, nextPrefix, depth + 1);
          if (collected.length >= 2000) break;
        }
      }
    };

    for (const h of handles) {
      if (h) await walk(h, '', 0);
    }
    if (collected.length > 0) return collected;
  }

  return Array.from(dataTransfer.files ?? [])
    .filter((f) => AUDIO_EXT_RE.test(f.name))
    .map((file) => ({ file }));
}

function AUDIO_EXTS_RE_MATCH(name: string): boolean {
  return AUDIO_EXT_RE.test(name);
}

/** Browser & HTML5 drop importer: parses filename & format, registers blob URL (+ persistent handle), and creates Track objects. */
export async function importWebAudioFiles(files: FileList | File[] | DroppedWebFile[]): Promise<Track[]> {
  const entries: DroppedWebFile[] = Array.from(files as ArrayLike<File | DroppedWebFile>)
    .map((item) => ('file' in item ? item : { file: item }))
    .filter((entry) => AUDIO_EXT_RE.test(entry.file.name));
  const out: Track[] = [];
  for (const { file, relPath, handle } of entries) {
    const ext = file.name.split('.').pop()?.toUpperCase() ?? 'AUDIO';
    const stem = file.name.replace(/\.[^.]+$/, '').replace(/^\d+[\s.\-_]+/, '').trim() || file.name;
    let artist = 'Local File';
    let title = stem;
    const sep = stem.indexOf(' - ');
    if (sep > 0) {
      artist = stem.slice(0, sep).trim() || 'Local File';
      title = stem.slice(sep + 3).trim() || stem;
    }

    const rel = relPath || (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const webPath = `webfile://${rel}|${file.size}`;
    registerWebLocalFile(webPath, file, handle);

    // Quick FLAC header probe in browser so even web drops show exact 24-bit/96kHz FLAC badges!
    let format = ext;
    let durationSec: number | undefined;
    if (ext === 'FLAC') {
      const flac = await probeWebFlac(file).catch(() => null);
      if (flac) {
        format = flac.format;
        durationSec = flac.durationSec;
      }
    }

    const key = stableHash(webPath.toLowerCase());
    out.push({
      id: `local:${key}`,
      provider: 'local',
      externalId: key,
      title,
      artists: [{ name: artist }],
      durationSec,
      format,
      source: { kind: 'local', path: webPath, format },
    });
  }
  return out;
}

async function probeWebFlac(file: File): Promise<{ format: string; durationSec?: number } | null> {
  const buf = await file.slice(0, 64).arrayBuffer();
  const v = new Uint8Array(buf);
  if (v.length < 42 || v[0] !== 0x66 || v[1] !== 0x4c || v[2] !== 0x61 || v[3] !== 0x43) return null;
  if ((v[4] & 0x7f) !== 0) return null; // STREAMINFO block
  const sr = (v[18] << 12) | (v[19] << 4) | (v[20] >> 4);
  const bps = (((v[20] & 0x01) << 4) | (v[21] >> 4)) + 1;
  const totalSamples =
    (v[21] & 0x0f) * 0x100000000 +
    ((v[22] << 24) >>> 0) +
    (v[23] << 16) +
    (v[24] << 8) +
    v[25];
  const durationSec = sr > 0 && totalSamples > 0 ? Math.round(totalSamples / sr) : undefined;
  const khz = sr >= 1000 ? `${(sr / 1000).toFixed(sr % 1000 === 0 ? 0 : 1)}kHz` : `${sr}Hz`;
  return { format: sr > 0 ? `FLAC ${bps}-bit/${khz}` : 'FLAC', durationSec };
}

export function isLosslessFormat(format?: string): boolean {
  if (!format) return false;
  return format.startsWith('FLAC') || format.startsWith('WAV') || format.startsWith('AIFF');
}
