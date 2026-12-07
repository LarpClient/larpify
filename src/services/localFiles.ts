import { invoke } from '@tauri-apps/api/core';
import type { Track } from '@/core/types';
import { registerWebLocalFile } from '@/player/localEngine';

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
  return {
    id: `local:${key}`,
    provider: 'local',
    externalId: key,
    title: meta.title,
    artists: [{ name: meta.artist || 'Local File' }],
    album: meta.album ? { name: meta.album } : undefined,
    durationSec: meta.durationSec ?? undefined,
    format: meta.format,
    source: {
      kind: 'local',
      path: meta.path,
      format: meta.format,
    },
  };
}

export async function pickLocalFolder(): Promise<string | null> {
  return invoke<string | null>('pick_local_folder');
}

export async function pickLocalFiles(): Promise<string[]> {
  return invoke<string[]>('pick_local_files');
}

export async function scanLocalFolder(dir: string): Promise<Track[]> {
  const metas = await invoke<LocalTrackMeta[]>('scan_local_folder', { dir });
  return metas.map(metaToTrack);
}

export async function inspectLocalFiles(paths: string[]): Promise<Track[]> {
  const metas = await invoke<LocalTrackMeta[]>('inspect_local_files', { paths });
  return metas.map(metaToTrack);
}

/** Browser fallback: parses filename & format, registers blob URL, and creates Track objects. */
export async function importWebAudioFiles(files: FileList | File[]): Promise<Track[]> {
  const list = Array.from(files).filter((f) => AUDIO_EXT_RE.test(f.name));
  const out: Track[] = [];
  for (const file of list) {
    const ext = file.name.split('.').pop()?.toUpperCase() ?? 'AUDIO';
    const stem = file.name.replace(/\.[^.]+$/, '').replace(/^\d+[\s.\-_]+/, '').trim() || file.name;
    let artist = 'Local File';
    let title = stem;
    const sep = stem.indexOf(' - ');
    if (sep > 0) {
      artist = stem.slice(0, sep).trim() || 'Local File';
      title = stem.slice(sep + 3).trim() || stem;
    }

    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const webPath = `webfile://${rel}|${file.size}`;
    registerWebLocalFile(webPath, file);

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
