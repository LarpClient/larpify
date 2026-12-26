import { convertFileSrc } from '@tauri-apps/api/core';
import type { PlaybackSource } from '@/core/types';
import { isLinux, isTauri } from '@/lib/platform';
import type { EngineEvents, PlaybackEngine } from './engine';
import { crossOver, eqWanted, isRouted, routeThroughEq, type Crossing } from '@/lib/audioFx';

/**
 * In-memory registry of Web File object URLs (browser & HTML5 drop fallback).
 * Keys use the `webfile://...` scheme stored in `PlaybackSource.path`.
 * Handles are also persisted in IndexedDB so dropped files/folders survive restarts.
 */
const webFileUrls = new Map<string, string>();
const HANDLE_DB = 'larpify-file-handles';
const HANDLE_STORE = 'handles';

interface PermissionHandle extends FileSystemFileHandle {
  queryPermission?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

function openHandleDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(HANDLE_DB, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(HANDLE_STORE)) {
          req.result.createObjectStore(HANDLE_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function persistWebFileHandle(key: string, handle: FileSystemFileHandle): Promise<void> {
  const db = await openHandleDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(HANDLE_STORE, 'readwrite');
      tx.objectStore(HANDLE_STORE).put(handle, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function readWebFileHandle(key: string): Promise<PermissionHandle | null> {
  const db = await openHandleDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(HANDLE_STORE, 'readonly');
      const req = tx.objectStore(HANDLE_STORE).get(key);
      req.onsuccess = () => resolve((req.result as PermissionHandle | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function clearWebFileHandles(): Promise<void> {
  for (const url of webFileUrls.values()) URL.revokeObjectURL(url);
  webFileUrls.clear();
  const db = await openHandleDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(HANDLE_STORE, 'readwrite');
      tx.objectStore(HANDLE_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function registerWebLocalFile(key: string, file: File, handle?: FileSystemFileHandle): string {
  const existing = webFileUrls.get(key);
  if (existing) URL.revokeObjectURL(existing);
  const url = URL.createObjectURL(file);
  webFileUrls.set(key, url);
  if (handle) void persistWebFileHandle(key, handle);
  return url;
}

export function resolveLocalAudioUrl(path: string): string | null {
  if (path.startsWith('webfile://')) {
    return webFileUrls.get(path) ?? null;
  }
  if (path.startsWith('blob:') || path.startsWith('http://') || path.startsWith('https://')) {
    return path;
  }
  if (isTauri()) {
    return convertFileSrc(path);
  }
  return null;
}

export async function restoreWebLocalFile(path: string, allowPrompt: boolean): Promise<string | null> {
  const existing = webFileUrls.get(path);
  if (existing) return existing;
  if (!path.startsWith('webfile://')) return null;
  const handle = await readWebFileHandle(path);
  if (!handle) return null;
  try {
    let perm = handle.queryPermission ? await handle.queryPermission({ mode: 'read' }) : 'granted';
    if (perm !== 'granted' && allowPrompt && handle.requestPermission) {
      perm = await handle.requestPermission({ mode: 'read' });
    }
    if (perm !== 'granted') return null;
    const file = await handle.getFile();
    return registerWebLocalFile(path, file);
  } catch {
    return null;
  }
}

/**
 * Native HTML5 `<audio>` engine for local files — plays full lossless FLAC
 * (16-bit & 24-bit), WAV, OGG, OPUS, M4A, AAC, MP3 directly from disk via Tauri's
 * `asset://` protocol with zero transcoding or compression.
 */
export class LocalAudioEngine implements PlaybackEngine {
  readonly kind = 'local' as const;
  private audio: HTMLAudioElement | null = null;
  private events: EngineEvents | null = null;
  private volume = 80;
  private muted = false;
  private rate = 1;
  private pendingStartSec = 0;
  private loadSeq = 0;
  private blobUrl: string | null = null;
  private wantsPlay = false;

  private crossing: Crossing | null = null;

  /** Lets the song handed off a moment ago know where the next one plays. */
  private receive(audio: HTMLAudioElement): void {
    this.crossing?.arrive(audio, () => Math.max(0, Math.min(1, this.volume / 100)));
    this.crossing = null;
  }

  private createElement(): HTMLAudioElement {
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.setAttribute('playsinline', '');
    audio.setAttribute('webkit-playsinline', '');
    audio.volume = Math.max(0, Math.min(1, this.volume / 100));
    audio.muted = this.muted;
    audio.playbackRate = this.rate;

    audio.addEventListener('loadedmetadata', () => {
      if (audio !== this.audio) return;
      if (this.pendingStartSec > 0 && Number.isFinite(audio.duration) && this.pendingStartSec < audio.duration) {
        try {
          audio.currentTime = this.pendingStartSec;
        } catch { /* ignore */ }
      }
      this.pendingStartSec = 0;
    });
    audio.addEventListener('playing', () => audio === this.audio && this.events?.onState('playing'));
    audio.addEventListener('pause', () => {
      if (audio !== this.audio) return;
      if (!audio.ended) this.events?.onState('paused');
    });
    audio.addEventListener('waiting', () => audio === this.audio && this.events?.onState('buffering'));
    audio.addEventListener('ended', () => {
      if (audio !== this.audio) return;
      this.wantsPlay = false;
      this.events?.onState('ended');
    });
    audio.addEventListener('error', () => {
      if (audio !== this.audio) return;
      this.events?.onError({ code: 'html5', raw: audio.error?.code });
    });
    return audio;
  }

  /** An element tied to the equalizer cannot take just any address, so each song gets its own then. */
  private renew(): HTMLAudioElement {
    const old = this.audio!;
    if (!eqWanted() && !isRouted(old)) return old;
    this.audio = this.createElement();
    old.pause();
    old.removeAttribute('src');
    old.load();
    return this.audio;
  }

  async mount(_container: HTMLElement, events: EngineEvents): Promise<void> {
    this.events = events;
    if (this.audio) {
      events.onReady();
      return;
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && this.wantsPlay && this.audio && this.audio.paused && !this.audio.ended && this.audio.src) {
          void this.audio.play().catch(() => {});
        }
      });
    }
    this.audio = this.createElement();
    events.onReady();
  }

  load(source: PlaybackSource, opts: { autoplay: boolean; startSec?: number }): void {
    if (source.kind !== 'local') return;
    if (!this.audio) return;
    this.wantsPlay = opts.autoplay;
    const seq = ++this.loadSeq;
    const startLoad = async (url: string) => {
      if (!this.audio || seq !== this.loadSeq) return;
      this.pendingStartSec = Math.max(0, opts.startSec ?? 0);
      this.audio.pause();
      const audio = this.renew();
      this.receive(audio);
      if (eqWanted()) {
        await routeThroughEq(audio, url);
        if (seq !== this.loadSeq) return;
      }
      this.audio.src = url;
      this.audio.volume = Math.max(0, Math.min(1, this.volume / 100));
      this.audio.muted = this.muted;
      this.audio.playbackRate = this.rate;
      this.audio.load();

      if (opts.autoplay) {
        this.events?.onState('loading');
        void this.audio.play().catch(() => {
          if (seq === this.loadSeq) this.events?.onState('paused');
        });
      } else {
        this.events?.onState('paused');
      }
    };

    const url = resolveLocalAudioUrl(source.path);
    if (url && isLinux() && !url.startsWith('blob:') && !url.startsWith('http')) {
      // WebKitGTK's media player cannot read the asset: protocol.
      this.events?.onState(opts.autoplay ? 'loading' : 'paused');
      void fetch(url)
        .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(String(res.status)))))
        .then((blob) => {
          if (seq !== this.loadSeq) return;
          if (this.blobUrl) URL.revokeObjectURL(this.blobUrl);
          this.blobUrl = URL.createObjectURL(blob);
          startLoad(this.blobUrl);
        })
        .catch(() => { if (seq === this.loadSeq) this.events?.onError({ code: 'not_found' }); });
      return;
    }
    if (url) {
      startLoad(url);
      return;
    }

    if (source.path.startsWith('webfile://')) {
      this.events?.onState(opts.autoplay ? 'loading' : 'paused');
      void restoreWebLocalFile(source.path, opts.autoplay).then((restored) => {
        if (seq !== this.loadSeq) return;
        if (restored) startLoad(restored);
        else if (opts.autoplay) this.events?.onError({ code: 'not_found' });
        else this.events?.onState('paused');
      });
      return;
    }

    this.events?.onError({ code: 'not_found' });
  }

  play(): void {
    if (!this.audio) return;
    this.wantsPlay = true;
    void this.audio.play().catch(() => {
      this.events?.onState('paused');
    });
  }

  pause(): void {
    this.wantsPlay = false;
    this.audio?.pause();
  }

  /** Keeps the song playing, fading, on its own element so the next one can start over it. */
  handOff(seconds: number): void {
    const old = this.audio;
    if (!old || old.paused || old.ended) return;
    this.audio = this.createElement();
    this.crossing = crossOver(old, seconds);
  }

  /** Releases the decoded audio buffer when switching away to another engine. */
  release(): void {
    this.loadSeq += 1;
    this.wantsPlay = false;
    if (!this.audio) return;
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
  }

  seek(sec: number): void {
    if (!this.audio) return;
    try {
      this.audio.currentTime = Math.max(0, sec);
    } catch { /* ignore before metadata */ }
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(100, v));
    if (this.audio) this.audio.volume = this.volume / 100;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.audio) this.audio.muted = m;
  }

  setPlaybackRate(rate: number): void {
    this.rate = Math.max(0.25, Math.min(2, rate));
    if (this.audio) this.audio.playbackRate = this.rate;
  }

  currentTime(): number {
    return this.audio?.currentTime ?? 0;
  }

  duration(): number {
    const d = this.audio?.duration ?? 0;
    return Number.isFinite(d) ? d : 0;
  }
}
