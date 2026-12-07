import { convertFileSrc } from '@tauri-apps/api/core';
import type { PlaybackSource } from '@/core/types';
import { isTauri } from '@/lib/platform';
import type { EngineEvents, PlaybackEngine } from './engine';

/**
 * In-memory registry of Web File object URLs (browser fallback when not running in Tauri).
 * Keys use the `webfile://...` scheme stored in `PlaybackSource.path`.
 */
const webFileUrls = new Map<string, string>();

export function registerWebLocalFile(key: string, file: File): string {
  const existing = webFileUrls.get(key);
  if (existing) URL.revokeObjectURL(existing);
  const url = URL.createObjectURL(file);
  webFileUrls.set(key, url);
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

  async mount(_container: HTMLElement, events: EngineEvents): Promise<void> {
    this.events = events;
    if (this.audio) {
      events.onReady();
      return;
    }
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.volume = Math.max(0, Math.min(1, this.volume / 100));
    audio.muted = this.muted;
    audio.playbackRate = this.rate;

    audio.addEventListener('loadedmetadata', () => {
      if (this.pendingStartSec > 0 && Number.isFinite(audio.duration) && this.pendingStartSec < audio.duration) {
        try {
          audio.currentTime = this.pendingStartSec;
        } catch { /* ignore */ }
      }
      this.pendingStartSec = 0;
    });
    audio.addEventListener('playing', () => this.events?.onState('playing'));
    audio.addEventListener('pause', () => {
      if (!audio.ended) this.events?.onState('paused');
    });
    audio.addEventListener('waiting', () => this.events?.onState('buffering'));
    audio.addEventListener('ended', () => this.events?.onState('ended'));
    audio.addEventListener('error', () => {
      this.events?.onError({ code: 'html5', raw: audio.error?.code });
    });

    this.audio = audio;
    events.onReady();
  }

  load(source: PlaybackSource, opts: { autoplay: boolean; startSec?: number }): void {
    if (source.kind !== 'local') return;
    if (!this.audio) return;
    const url = resolveLocalAudioUrl(source.path);
    if (!url) {
      this.events?.onError({ code: 'not_found' });
      return;
    }
    this.pendingStartSec = Math.max(0, opts.startSec ?? 0);
    this.audio.pause();
    this.audio.src = url;
    this.audio.volume = Math.max(0, Math.min(1, this.volume / 100));
    this.audio.muted = this.muted;
    this.audio.playbackRate = this.rate;
    this.audio.load();

    if (opts.autoplay) {
      this.events?.onState('loading');
      void this.audio.play().catch(() => {
        this.events?.onState('paused');
      });
    } else {
      this.events?.onState('paused');
    }
  }

  play(): void {
    if (!this.audio) return;
    void this.audio.play().catch(() => {
      this.events?.onState('paused');
    });
  }

  pause(): void {
    this.audio?.pause();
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
