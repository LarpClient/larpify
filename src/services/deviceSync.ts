/**
 * Two-way library sync between paired devices over the same public relay Jam
 * uses. The pairing code never leaves the devices: the relay channel and the
 * AES key are both derived from it.
 */
import { create } from 'zustand';
import { itemKeys, mergeSync, type SyncData } from '@/lib/syncMerge';
import { RELAY_ENDPOINTS, RelayJamTransport, type JamWireEnvelope } from '@/services/jamTransport';
import { useLibrary } from '@/stores/library';
import { useSettings } from '@/stores/settings';

const CODE_KEY = 'larpify.link.code';
const DELETED_KEY = 'larpify.link.deleted';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 16;
const CHUNK = 96 * 1024;
const encoder = new TextEncoder();

export type LinkStatus = 'off' | 'offline' | 'waiting' | 'synced';
export const useDeviceSync = create<{ code: string; status: LinkStatus; syncedAt: number | null }>()(() => ({
  code: readStorage(CODE_KEY),
  status: 'off',
  syncedAt: null,
}));

function readStorage(key: string): string {
  try { return localStorage.getItem(key) ?? ''; } catch { return ''; }
}

export const normalizeLinkCode = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
export const isLinkCode = (raw: string) => normalizeLinkCode(raw).length === CODE_LENGTH;

/* ---------------------------------- state --------------------------------- */

interface Deletions { deleted: Record<string, string>; historyClearedAt: string }

function readDeletions(): Deletions {
  try {
    const d = JSON.parse(readStorage(DELETED_KEY)) as Deletions;
    return { deleted: d.deleted ?? {}, historyClearedAt: d.historyClearedAt ?? '' };
  } catch {
    return { deleted: {}, historyClearedAt: '' };
  }
}

function writeDeletions(d: Deletions): void {
  const newest = Object.entries(d.deleted).sort((a, b) => b[1].localeCompare(a[1])).slice(0, 5000);
  try { localStorage.setItem(DELETED_KEY, JSON.stringify({ ...d, deleted: Object.fromEntries(newest) })); } catch { /* quota */ }
}

function snapshot(): SyncData {
  const { playlists, liked, albums, artists, history } = useLibrary.getState();
  return { playlists, liked, albums, artists, history, ...readDeletions() };
}

let applying = false;

function apply(remote: SyncData): void {
  const lib = useLibrary.getState();
  const merged = mergeSync(snapshot(), remote, lib.localTracks);
  writeDeletions(merged);
  applying = true;
  try {
    const { playlists, liked, albums, artists, history } = merged;
    lib.hydrate({ playlists, liked, albums, artists, history });
  } finally {
    applying = false;
  }
}

/** Remembers what the user removed, so the other device removes it too. */
function trackDeletions(): () => void {
  return useLibrary.subscribe((s, prev) => {
    if (applying) return;
    if (s.playlists === prev.playlists && s.liked === prev.liked && s.albums === prev.albums && s.artists === prev.artists && s.history === prev.history) return;
    const before = itemKeys(prev);
    const after = itemKeys(s);
    const d = readDeletions();
    const now = new Date().toISOString();
    let changed = false;
    for (const k of before) if (!after.has(k)) { d.deleted[k] = now; changed = true; }
    for (const k of after) if (!before.has(k) && d.deleted[k]) { delete d.deleted[k]; changed = true; }
    if (prev.history.length && !s.history.length) { d.historyClearedAt = now; changed = true; }
    if (changed) writeDeletions(d);
    scheduleSend();
  });
}

/* --------------------------------- crypto --------------------------------- */

async function derive(code: string): Promise<{ key: CryptoKey; room: string }> {
  const base = await crypto.subtle.importKey('raw', encoder.encode(normalizeLinkCode(code)), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode('larpify-device-link'), iterations: 200_000 }, base, 512),
  );
  const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const room = Array.from(bits.slice(32, 48), (b) => b.toString(16).padStart(2, '0')).join('');
  return { key, room };
}

const pipe = async (data: BufferSource, stream: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer());

export async function seal(key: CryptoKey, value: unknown): Promise<string> {
  const packed = await pipe(encoder.encode(JSON.stringify(value)), new CompressionStream('gzip'));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, packed));
  let out = '';
  for (const part of [iv, data]) {
    for (let i = 0; i < part.length; i += 0x8000) out += String.fromCharCode(...part.subarray(i, i + 0x8000));
  }
  return btoa(out);
}

export async function open<T>(key: CryptoKey, text: string): Promise<T> {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  const packed = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12));
  return JSON.parse(new TextDecoder().decode(await pipe(packed, new DecompressionStream('gzip')))) as T;
}

/* ------------------------------- connection ------------------------------- */

interface Chunk { id: string; i: number; n: number; d: string }
interface Message { data: SyncData; wantsReply: boolean; spotifyClientId?: string }

const peerId = Math.random().toString(36).slice(2, 12);
/* One connection per relay server: a device that can only reach one of them
 * still meets the other device there. */
let transports: RelayJamTransport[] = [];
/** Messages already applied; each arrives once per server both devices share. */
const handled = new Set<string>();
let key: CryptoKey | null = null;
let generation = 0;
let sendTimer: ReturnType<typeof setTimeout> | null = null;
const incoming = new Map<string, string[]>();

async function send(wantsReply: boolean): Promise<void> {
  const links = transports;
  if (!links.length || !key) return;
  const data = snapshot();
  const sealed = await seal(key, { data: { ...data, history: data.history.slice(0, 500) }, wantsReply, spotifyClientId: useSettings.getState().spotifyClientId } satisfies Message);
  const id = Math.random().toString(36).slice(2, 10);
  const n = Math.ceil(sealed.length / CHUNK);
  for (let i = 0; i < n; i++) {
    const envelope = { senderId: peerId, sentAt: Date.now(), payload: { id, i, n, d: sealed.slice(i * CHUNK, (i + 1) * CHUNK) } satisfies Chunk };
    for (const link of links) link.send(envelope);
    // Public brokers drop clients that burst.
    if (n > 1) await new Promise((r) => setTimeout(r, 120));
  }
}

function scheduleSend(): void {
  if (!transports.length) return;
  if (sendTimer) clearTimeout(sendTimer);
  sendTimer = setTimeout(() => void send(true).catch(() => {}), 2500);
}

async function receive(env: JamWireEnvelope): Promise<void> {
  const c = env.payload as Chunk;
  if (!key || !c || typeof c.d !== 'string' || !(c.n > 0 && c.n <= 400)) return;
  const slot = `${env.senderId}:${c.id}`;
  if (handled.has(slot)) return;
  const parts = incoming.get(slot) ?? new Array<string>(c.n);
  parts[c.i] = c.d;
  incoming.set(slot, parts);
  if (parts.filter(Boolean).length < c.n) return;
  incoming.delete(slot);
  handled.add(slot);
  if (handled.size > 200) handled.delete(handled.values().next().value!);
  const msg = await open<Message>(key, parts.join(''));
  apply(msg.data);
  // So Spotify import works on the other device without typing the ID again.
  if (msg.spotifyClientId && !useSettings.getState().spotifyClientId) {
    useSettings.getState().set({ spotifyClientId: msg.spotifyClientId });
  }
  useDeviceSync.setState({ status: 'synced', syncedAt: Date.now() });
  // Answer once with the merged result; replies are never answered back.
  if (msg.wantsReply) await send(false);
}

function disconnect(): void {
  generation++;
  transports.forEach((t) => t.disconnect());
  transports = [];
  incoming.clear();
}

async function connect(): Promise<void> {
  disconnect();
  const mine = generation;
  const { code } = useDeviceSync.getState();
  if (!isLinkCode(code)) return useDeviceSync.setState({ status: 'off' });
  useDeviceSync.setState({ status: 'offline' });
  const derived = await derive(code);
  if (mine !== generation) return;
  key = derived.key;
  transports = RELAY_ENDPOINTS.map((url) => new RelayJamTransport('larpify/link/v1', [url]));
  const up = new Set<RelayJamTransport>();
  const open = async (t: RelayJamTransport): Promise<void> => {
    try {
      await t.connect(
        derived.room,
        peerId,
        (env) => void receive(env).catch((e) => console.warn('[larpify] sync message rejected', e)),
        (status) => {
          if (mine !== generation) return;
          if (status !== 'connected') {
            up.delete(t);
            if (!up.size) useDeviceSync.setState({ status: 'offline' });
            return;
          }
          up.add(t);
          if (useDeviceSync.getState().status !== 'synced') useDeviceSync.setState({ status: 'waiting' });
          void send(true).catch(() => {});
        },
      );
    } catch {
      // The first connection failed outright; try again later.
      if (mine === generation) setTimeout(() => { if (mine === generation) void open(t); }, 15_000);
    }
  };
  await Promise.all(transports.map(open));
}

export function createLinkCode(): void {
  const chars = Array.from(crypto.getRandomValues(new Uint8Array(CODE_LENGTH)), (b) => ALPHABET[b % 32]).join('');
  joinLink(chars);
}

export function joinLink(raw: string): void {
  const code = normalizeLinkCode(raw).match(/.{1,4}/g)?.join('-') ?? '';
  if (!isLinkCode(code)) return;
  try { localStorage.setItem(CODE_KEY, code); } catch { /* ignore */ }
  useDeviceSync.setState({ code, syncedAt: null });
  void connect();
}

export function leaveLink(): void {
  disconnect();
  try { localStorage.removeItem(CODE_KEY); } catch { /* ignore */ }
  useDeviceSync.setState({ code: '', status: 'off', syncedAt: null });
}

export function startDeviceSync(): () => void {
  let stopTracking = () => {};
  let stopped = false;
  const begin = () => {
    if (stopped) return;
    stopTracking = trackDeletions();
    void connect();
  };
  // Syncing before the library has loaded from disk would overwrite it.
  const stopWaiting = useLibrary.persist.hasHydrated() ? (begin(), () => {}) : useLibrary.persist.onFinishHydration(begin);
  // Phones freeze background apps, so reconnect when the app comes back.
  const onVisible = () => { if (!document.hidden && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) void connect(); };
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    stopped = true;
    stopWaiting();
    stopTracking();
    document.removeEventListener('visibilitychange', onVisible);
    disconnect();
  };
}
