/**
 * Copies library, settings and local music from the desktop app to the phone
 * over Wi-Fi (see src-tauri/src/pc_sync.rs).
 */
import { invoke } from '@tauri-apps/api/core';
import type { Track } from '@/core/types';
import { android } from '@/lib/android';
import { applyBackup, buildBackup } from '@/lib/backup';
import { isAndroid } from '@/lib/platform';
import { inspectLocalFiles } from '@/services/localFiles';
import { useSettings } from '@/stores/settings';

/** Settings a manual JSON export leaves out, but a personal phone should get. */
const SECRET_KEYS = [
  'provider', 'youtubeApiKey', 'spotifyClientId', 'listenBrainzToken',
  'lastFmApiKey', 'lastFmApiSecret', 'lastFmSessionKey',
] as const;

const encoder = new TextEncoder();
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const normalizeCode = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, '');

async function derive(code: string): Promise<{ key: CryptoKey; token: string }> {
  const base = await crypto.subtle.importKey('raw', encoder.encode(normalizeCode(code)), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode('larpify-pc-sync'), iterations: 200_000 }, base, 512),
  );
  const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const token = Array.from(bits.slice(32, 48), (b) => b.toString(16).padStart(2, '0')).join('');
  return { key, token };
}

const toBase64 = (bytes: Uint8Array) => {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
};
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export class LocalNetworkDenied extends Error {}

/** Survives leaving the Settings page: the server keeps running and so must the code on screen. */
let active: { address: string; code: string; until: number } | null = null;
export const getActiveShare = () => (active && active.until > Date.now() ? active : null);

/** Tries the typed address, then searches the Wi-Fi network for the computer. */
async function findPc(host: string, token: string): Promise<string> {
  try {
    return await invoke<string>('sync_find', { host, token });
  } catch (err) {
    if (String(err) !== 'not-found') throw err;
    // The first attempt also raises the system's "local network" question; try again after it.
    await new Promise((r) => setTimeout(r, 3000));
    return invoke<string>('sync_find', { host, token });
  }
}

export async function startSharing(): Promise<{ address: string; code: string }> {
  const chars = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => CODE_ALPHABET[b % 32]).join('');
  const code = `${chars.slice(0, 4)}-${chars.slice(4)}`;
  const { key, token } = await derive(code);
  const backup = buildBackup();
  const settings = useSettings.getState();
  const files = backup.localTracks.flatMap((t) => (t.source.kind === 'local' && !t.source.path.startsWith('webfile://') ? [t.source.path] : []));
  const secrets = Object.fromEntries(SECRET_KEYS.map((k) => [k, settings[k]]));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(JSON.stringify({ backup, secrets, files }))),
  );
  const address = await invoke<string>('sync_serve', { token, library: `${toBase64(iv)}.${toBase64(data)}`, files });
  active = { address, code, until: Date.now() + 60 * 60_000 };
  return active;
}

export const stopSharing = () => {
  active = null;
  return invoke('sync_stop');
};

export async function importFromPc(
  host: string,
  code: string,
  withMusic: boolean,
  onProgress: (done: number, total: number) => void,
): Promise<{ copied: number; failed: number }> {
  if (isAndroid() && !(await android.requestLocalNetwork())) throw new LocalNetworkDenied();
  const { key, token } = await derive(code);
  host = await findPc(host, token);
  const [iv, data] = (await invoke<string>('sync_get', { host, token })).split('.');
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv) }, key, fromBase64(data));
  const { backup, secrets, files } = JSON.parse(new TextDecoder().decode(plain)) as {
    backup: ReturnType<typeof buildBackup>;
    secrets: Record<string, string>;
    files: string[];
  };

  // Computer path -> the same track as it exists on this phone.
  const local = new Map<string, Track>();
  let failed = 0;
  if (withMusic) {
    for (const [index, source] of files.entries()) {
      onProgress(index, files.length);
      // Folder and file name: unique enough, and keeps the extension for the scanner.
      const name = source.replace(/[\\/:]/g, '_').slice(-80);
      try {
        const path = await invoke<string>('sync_download', { host, token, index, name, lrc: false });
        await invoke('sync_download', { host, token, index, name, lrc: true }).catch(() => {});
        const [track] = await inspectLocalFiles([path]);
        if (track) local.set(source, track);
        else failed++;
      } catch {
        failed++;
      }
    }
  }

  const ids = new Map<string, Track>();
  for (const old of backup.localTracks) {
    if (old.source.kind !== 'local') continue;
    const copy = local.get(old.source.path);
    if (!copy) continue;
    // Keep edits made on the computer; id, path and cached cover come from the phone.
    const customArt = old.artwork && /^(data:|https:\/\/)/.test(old.artwork) ? old.artwork : undefined;
    ids.set(old.id, { ...old, id: copy.id, externalId: copy.externalId, source: copy.source, artwork: customArt ?? copy.artwork });
  }
  const swap = (t: Track) => ids.get(t.id) ?? t;
  const present = (t: Track) => t.provider !== 'local' || ids.has(t.id);

  applyBackup({
    ...backup,
    // Local tracks that were not copied would be dead entries on the phone.
    localTracks: backup.localTracks.filter(present).map(swap),
    localFolders: [],
    liked: backup.liked.map((l) => ({ ...l, track: swap(l.track) })),
    playlists: backup.playlists.map((p) => ({ ...p, tracks: p.tracks.map(swap) })),
    history: backup.history.map((h) => ({ ...h, track: swap(h.track) })),
  });
  useSettings.getState().set(Object.fromEntries(Object.entries(secrets).filter(([, v]) => v)));
  onProgress(files.length, files.length);
  return { copied: local.size, failed };
}
