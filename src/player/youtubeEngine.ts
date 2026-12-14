/* eslint-disable @typescript-eslint/no-explicit-any */
import type { PlaybackSource } from '@/core/types';
import { isIos, isLinux } from '@/lib/platform';
import { ProxyPlayer } from './youtubeProxy';
import { useSettings } from '@/stores/settings';
import type { EngineEvents, EngineError, PlaybackEngine } from './engine';

/**
 * Official YouTube IFrame Player API engine.
 * - The player stays visible (≥200×200 px, YouTube Developer Policies).
 * - Ads, branding and YouTube's own controls are never removed or blocked.
 * - No access to the raw audio — playback happens inside YouTube's iframe.
 */
declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<any> | null = null;
function loadApi(): Promise<any> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve(window.YT);
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    s.onerror = () => {
      apiPromise = null;
      reject(new Error('Failed to load YouTube IFrame API'));
    };
    document.head.appendChild(s);
  });
  return apiPromise;
}

export class YouTubeEngine implements PlaybackEngine {
  readonly kind = 'youtube' as const;
  private player: any = null;
  private ready = false;
  private pending: { source: PlaybackSource; autoplay: boolean; startSec?: number } | null = null;
  private volume = 80;
  private muted = false;
  private playbackRate = 1;
  private mountPromise: Promise<void> | null = null;
  private container: HTMLElement | null = null;
  /** Bumped by destroy(), so a player still being created knows it is obsolete. */
  private generation = 0;
  /** Whether playback should stay running if the OS/WebView auto-pauses on backgrounding. */
  private wantsPlay = false;
  private bgResumeAttempts = 0;
  private bgTimers: number[] = [];
  private visHandler: (() => void) | null = null;

  /** Idempotent: React StrictMode may call this twice. */
  mount(container: HTMLElement, events: EngineEvents): Promise<void> {
    this.container = container;
    if (!this.mountPromise) this.mountPromise = this.doMount(container, events);
    return this.mountPromise;
  }

  /** Tears down the YouTube iframe completely so its WebView2 subframe process exits. */
  destroy(): void {
    this.generation++;
    this.wantsPlay = false;
    this.clearBgTimers();
    if (this.visHandler) {
      document.removeEventListener('visibilitychange', this.visHandler);
      this.visHandler = null;
    }
    try { this.player?.destroy?.(); } catch { /* ignore */ }
    if (this.container) this.container.innerHTML = '';
    this.player = null;
    this.ready = false;
    this.mountPromise = null;
    this.pending = null;
  }

  private clearBgTimers(): void {
    for (const id of this.bgTimers) window.clearTimeout(id);
    this.bgTimers = [];
  }

  private scheduleBgResume(): void {
    this.clearBgTimers();
    if (!this.ready || !this.wantsPlay || !document.hidden) return;
    const gen = this.generation;
    for (const delay of [150, 500, 1200]) {
      const id = window.setTimeout(() => {
        if (gen !== this.generation || !this.ready || !this.wantsPlay || !document.hidden) return;
        try {
          if (!this.muted) {
            this.player?.unMute?.();
            this.player?.setVolume?.(this.volume);
          }
          this.player?.playVideo?.();
        } catch { /* ignore */ }
      }, delay);
      this.bgTimers.push(id);
    }
  }

  private async doMount(container: HTMLElement, events: EngineEvents): Promise<void> {
    const generation = this.generation;
    const stale = () => generation !== this.generation;
    // YouTube rejects embeds from tauri://localhost (iOS and Linux), so those use the hosted player.
    const YT = isIos() || isLinux() ? { Player: ProxyPlayer } : await loadApi();
    if (stale()) return;
    const host = document.createElement('div');
    container.appendChild(host);
    if (!this.visHandler) {
      this.visHandler = () => {
        if (document.hidden) {
          this.bgResumeAttempts = 0;
          this.scheduleBgResume();
        } else {
          this.clearBgTimers();
          this.bgResumeAttempts = 0;
        }
      };
      document.addEventListener('visibilitychange', this.visHandler);
    }
    await new Promise<void>((resolve) => {
      this.player = new YT.Player(host, {
        width: '100%',
        height: '100%',
        // The privacy host never sees the account, so Premium only works on the regular one.
        host: useSettings.getState().youtubePremium ? 'https://www.youtube.com' : 'https://www.youtube-nocookie.com',
        playerVars: {
          playsinline: 1,
          rel: 0,
          modestbranding: 1,
          iv_load_policy: 3,
          vq: 'small',
          origin: window.location.origin,
          enablejsapi: 1,
        },
        events: {
          onReady: (e: { target: any }) => {
            if (stale()) {
              e.target.destroy?.();
              return resolve();
            }
            this.player = e.target;
            this.ready = true;
            this.player.setVolume(this.volume);
            if (this.muted) this.player.mute();
            if (this.playbackRate !== 1) this.player.setPlaybackRate?.(this.playbackRate);
            events.onReady();
            if (this.pending) {
              const p = this.pending;
              this.pending = null;
              this.load(p.source, p);
            }
            resolve();
          },
          onStateChange: (e: { data: number }) => {
            if (stale()) return;
            if (e.data === 1) {
              this.bgResumeAttempts = 0;
              this.clearBgTimers();
            } else if (e.data === 0) {
              this.wantsPlay = false;
              this.clearBgTimers();
            } else if (e.data === 2 && document.hidden && this.wantsPlay && this.bgResumeAttempts < 4) {
              // Mobile WebViews/YouTube IFrame auto-pause when the app leaves the screen; resume immediately.
              this.bgResumeAttempts++;
              window.setTimeout(() => {
                if (!stale() && this.ready && this.wantsPlay && document.hidden) {
                  try { this.player?.playVideo?.(); } catch { /* ignore */ }
                }
              }, 120);
              return;
            }
            const map: Record<number, Parameters<EngineEvents['onState']>[0]> = {
              [-1]: 'loading', 0: 'ended', 1: 'playing', 2: 'paused', 3: 'buffering', 5: 'paused',
            };
            events.onState(map[e.data] ?? 'idle');
          },
          onError: (e: { data: number }) => {
            if (stale()) return;
            const code: EngineError['code'] =
              e.data === 101 || e.data === 150 || e.data === 153 ? 'embed_blocked'
                : e.data === 100 ? 'not_found'
                  : e.data === 2 ? 'invalid'
                    : e.data === 5 ? 'html5' : 'unknown';
            events.onError({ code, raw: e.data });
          },
        },
      });
    });
  }

  load(source: PlaybackSource, opts: { autoplay: boolean; startSec?: number }): void {
    if (source.kind !== 'youtube') return;
    this.wantsPlay = opts.autoplay;
    this.bgResumeAttempts = 0;
    this.clearBgTimers();
    if (!this.ready) {
      this.pending = { source, ...opts };
      return;
    }
    const args = { videoId: source.videoId, startSeconds: opts.startSec ?? 0 };
    if (opts.autoplay) this.player.loadVideoById(args);
    else this.player.cueVideoById(args);
  }

  play(): void {
    this.wantsPlay = true;
    this.bgResumeAttempts = 0;
    if (this.ready) this.player.playVideo();
  }
  pause(): void {
    this.wantsPlay = false;
    this.clearBgTimers();
    if (this.ready) this.player.pauseVideo();
  }
  seek(sec: number): void { this.ready && this.player.seekTo(sec, true); }

  setVolume(v: number): void {
    this.volume = v;
    if (this.ready) this.player.setVolume(v);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (!this.ready) return;
    if (m) this.player.mute();
    else this.player.unMute();
  }

  setPlaybackRate(rate: number): void {
    this.playbackRate = rate;
    if (this.ready) this.player.setPlaybackRate?.(rate);
  }

  currentTime(): number { return this.ready ? Number(this.player.getCurrentTime?.() ?? 0) : 0; }
  duration(): number { return this.ready ? Number(this.player.getDuration?.() ?? 0) : 0; }
}
