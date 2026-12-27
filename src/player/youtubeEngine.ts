/* eslint-disable @typescript-eslint/no-explicit-any */
import { invoke } from '@tauri-apps/api/core';
import type { PlaybackSource } from '@/core/types';
import { isIos, isLinux, isMobileApp } from '@/lib/platform';
import { ProxyPlayer } from './youtubeProxy';
import { syncYouTubeEq } from '@/lib/youtubeEq';
import { useSettings } from '@/stores/settings';
import type { EngineEvents, EngineError, PlaybackEngine } from './engine';

/**
 * YouTube playback engine:
 * - On desktop: Official YouTube IFrame Player API (visible ≥200×200 px).
 * - On mobile (iOS & Android): Native HTML5 `<audio>` streaming direct AAC (`audio/mp4`)
 *   resolved on-device via Rust (`yt_audio_stream`), because iOS WKWebView forcibly
 *   pauses/mutes `<video>` iframes as soon as the app enters the background.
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
  private audio: HTMLAudioElement | null = null;
  private audioMode = false;
  private events: EngineEvents | null = null;
  private ready = false;
  private pending: { source: PlaybackSource; autoplay: boolean; startSec?: number } | null = null;
  private volume = 80;
  private muted = false;
  private playbackRate = 1;
  private mountPromise: Promise<void> | null = null;
  private container: HTMLElement | null = null;
  /** Bumped by destroy(), so a player still being created knows it is obsolete. */
  private generation = 0;
  private loadSeq = 0;
  private pendingStartSec = 0;
  private currentVideoId = '';
  private recoveredAt = -Infinity;
  /** Whether playback should stay running if the OS/WebView auto-pauses on backgrounding. */
  private wantsPlay = false;
  private bgResumeAttempts = 0;
  private bgTimers: number[] = [];
  private visHandler: (() => void) | null = null;

  /** The box the official player sits in on a phone, when the direct sound was refused. */
  private box: HTMLDivElement | null = null;

  constructor(readonly embed = false) {}

  /** Idempotent: React StrictMode may call this twice. */
  mount(container: HTMLElement, events: EngineEvents): Promise<void> {
    if (this.embed && !this.box) {
      // YouTube's player has to stay on screen, so it gets a place of its own above the mini player.
      this.box = document.createElement('div');
      this.box.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(env(safe-area-inset-bottom) + 150px);height:210px;z-index:60;border-radius:16px;overflow:hidden;background:#000;box-shadow:0 12px 40px rgb(0 0 0 / .6)';
      document.body.appendChild(this.box);
    }
    if (this.box) container = this.box;
    this.container = container;
    this.events = events;
    if (!this.mountPromise) this.mountPromise = this.doMount(container, events);
    return this.mountPromise;
  }

  /** Tears down the YouTube iframe or releases the mobile audio element. */
  destroy(): void {
    this.generation++;
    this.loadSeq++;
    this.wantsPlay = false;
    this.clearBgTimers();
    if (this.visHandler) {
      document.removeEventListener('visibilitychange', this.visHandler);
      this.visHandler = null;
    }
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
      this.audio = null;
    }
    try { this.player?.destroy?.(); } catch { /* ignore */ }
    if (this.container && !this.audioMode) this.container.innerHTML = '';
    this.player = null;
    this.box?.remove();
    this.box = null;
    this.audioMode = false;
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
        if (this.audioMode && this.audio) {
          if (this.audio.paused && !this.audio.ended && this.audio.src) {
            void this.audio.play().catch(() => {});
          }
          return;
        }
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

    if (isMobileApp() && !this.embed) {
      this.audioMode = true;
      const audio = new Audio();
      audio.preload = 'metadata';
      audio.setAttribute('playsinline', '');
      audio.setAttribute('webkit-playsinline', '');
      audio.volume = Math.max(0, Math.min(1, this.volume / 100));
      audio.muted = this.muted;
      audio.playbackRate = this.playbackRate;

      audio.addEventListener('loadedmetadata', () => {
        if (this.pendingStartSec > 0 && Number.isFinite(audio.duration) && this.pendingStartSec < audio.duration) {
          try { audio.currentTime = this.pendingStartSec; } catch { /* ignore */ }
        }
        this.pendingStartSec = 0;
      });
      audio.addEventListener('playing', () => {
        if (!stale()) events.onState('playing');
      });
      audio.addEventListener('pause', () => {
        if (!stale() && !audio.ended) events.onState('paused');
      });
      audio.addEventListener('waiting', () => {
        if (!stale()) events.onState('buffering');
      });
      audio.addEventListener('ended', () => {
        if (stale()) return;
        this.wantsPlay = false;
        events.onState('ended');
      });
      audio.addEventListener('error', () => {
        if (stale() || !audio.src) return;
        // Signed googlevideo URLs expire after long pauses: refresh once before reporting error.
        if (this.currentVideoId && performance.now() - this.recoveredAt > 30_000) {
          this.recoveredAt = performance.now();
          this.load(
            { kind: 'youtube', videoId: this.currentVideoId },
            { autoplay: this.wantsPlay, startSec: this.currentTime() },
          );
          return;
        }
        events.onError({ code: 'html5', raw: audio.error?.code });
      });

      if (!this.visHandler && typeof document !== 'undefined') {
        this.visHandler = () => {
          if (document.hidden && this.wantsPlay && this.audio && this.audio.paused && !this.audio.ended && this.audio.src) {
            void this.audio.play().catch(() => {});
          }
        };
        document.addEventListener('visibilitychange', this.visHandler);
      }

      this.audio = audio;
      this.ready = true;
      events.onReady();
      if (this.pending) {
        const p = this.pending;
        this.pending = null;
        this.load(p.source, p);
      }
      return;
    }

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
              syncYouTubeEq();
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

    if (this.audioMode && this.audio) {
      const seq = ++this.loadSeq;
      this.currentVideoId = source.videoId;
      this.pendingStartSec = Math.max(0, opts.startSec ?? 0);
      this.audio.pause();
      // Without this the old song's `pause` event shows "paused" while the next one loads,
      // and pressing play would start the old song again.
      this.audio.removeAttribute('src');
      this.audio.load();
      this.events?.onState(opts.autoplay ? 'loading' : 'paused');

      void invoke<string>('yt_audio_stream', { videoId: source.videoId, preferHls: isIos() })
        .then((url) => {
          if (!this.audio || seq !== this.loadSeq) return;
          const audio = this.audio;
          audio.src = url;
          audio.volume = Math.max(0, Math.min(1, this.volume / 100));
          audio.muted = this.muted;
          audio.playbackRate = this.playbackRate;
          audio.load();
          if (this.wantsPlay) {
            void audio.play().catch(() => {
              if (seq === this.loadSeq) this.events?.onState('paused');
            });
          } else {
            this.events?.onState('paused');
          }
        })
        .catch(() => {
          if (seq !== this.loadSeq) return;
          this.events?.onError({ code: 'not_found' });
        });
      return;
    }

    const args = { videoId: source.videoId, startSeconds: opts.startSec ?? 0 };
    if (opts.autoplay) this.player.loadVideoById(args);
    else this.player.cueVideoById(args);
  }

  play(): void {
    this.wantsPlay = true;
    this.bgResumeAttempts = 0;
    if (!this.ready) return;
    if (this.audioMode && this.audio) {
      // Still looking the stream up: it starts by itself once it arrives.
      if (!this.audio.getAttribute('src')) return;
      void this.audio.play().catch(() => this.events?.onState('paused'));
      return;
    }
    this.player.playVideo();
  }

  pause(): void {
    this.wantsPlay = false;
    this.clearBgTimers();
    if (!this.ready) return;
    if (this.audioMode && this.audio) {
      this.audio.pause();
      return;
    }
    this.player.pauseVideo();
  }

  seek(sec: number): void {
    if (!this.ready) return;
    if (this.audioMode && this.audio) {
      try { this.audio.currentTime = Math.max(0, sec); } catch { /* ignore before metadata */ }
      return;
    }
    this.player.seekTo(sec, true);
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(100, v));
    if (!this.ready) return;
    if (this.audioMode && this.audio) {
      this.audio.volume = this.volume / 100;
      return;
    }
    this.player.setVolume(this.volume);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (!this.ready) return;
    if (this.audioMode && this.audio) {
      this.audio.muted = m;
      return;
    }
    if (m) this.player.mute();
    else this.player.unMute();
  }

  setPlaybackRate(rate: number): void {
    this.playbackRate = Math.max(0.25, Math.min(2, rate));
    if (!this.ready) return;
    if (this.audioMode && this.audio) {
      this.audio.playbackRate = this.playbackRate;
      return;
    }
    this.player.setPlaybackRate?.(this.playbackRate);
  }

  currentTime(): number {
    if (!this.ready) return 0;
    if (this.audioMode && this.audio) return this.audio.currentTime ?? 0;
    return Number(this.player.getCurrentTime?.() ?? 0);
  }

  duration(): number {
    if (!this.ready) return 0;
    if (this.audioMode && this.audio) {
      const d = this.audio.duration ?? 0;
      return Number.isFinite(d) ? d : 0;
    }
    return Number(this.player.getDuration?.() ?? 0);
  }
}
