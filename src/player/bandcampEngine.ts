import type { PlaybackSource } from '@/core/types';
import { isTauri } from '@/lib/platform';
import { resolveBandcampStream } from '@/services/bandcamp';
import type { EngineEvents, PlaybackEngine } from './engine';

/**
 * Native HTML5 `<audio>` engine for Bandcamp tracks.
 * Resolves fresh signed MP3 stream URLs (`t4.bcbits.com`) via Rust (`bc_stream`)
 * with full seek, volume, mute, playback speed, and visualizer support.
 */
export class BandcampEngine implements PlaybackEngine {
  readonly kind = 'bandcamp' as const;
  private audio: HTMLAudioElement | null = null;
  private events: EngineEvents | null = null;
  private volume = 80;
  private muted = false;
  private rate = 1;
  private pendingStartSec = 0;
  private loadSeq = 0;
  private wantsPlay = false;
  private lastSource: { pageUrl: string; trackId?: string } | null = null;
  private recoveredAt = -Infinity;

  async mount(_container: HTMLElement, events: EngineEvents): Promise<void> {
    this.events = events;
    if (this.audio) {
      events.onReady();
      return;
    }
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.setAttribute('playsinline', '');
    audio.setAttribute('webkit-playsinline', '');
    audio.volume = Math.max(0, Math.min(1, this.volume / 100));
    audio.muted = this.muted;
    audio.playbackRate = this.rate;

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && this.wantsPlay && this.audio && this.audio.paused && !this.audio.ended && this.audio.src) {
          void this.audio.play().catch(() => {});
        }
      });
    }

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
    audio.addEventListener('ended', () => {
      this.wantsPlay = false;
      this.events?.onState('ended');
    });
    audio.addEventListener('error', () => {
      if (!audio.src) return;
      if (this.lastSource && performance.now() - this.recoveredAt > 30_000) {
        this.recoveredAt = performance.now();
        this.load({ kind: 'bandcamp', ...this.lastSource }, { autoplay: this.wantsPlay, startSec: this.currentTime() });
        return;
      }
      this.events?.onError({ code: 'html5', raw: audio.error?.code });
    });

    this.audio = audio;
    events.onReady();
  }

  release(): void {
    this.loadSeq++;
    this.wantsPlay = false;
    this.lastSource = null;
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
    }
  }

  load(source: PlaybackSource, opts: { autoplay: boolean; startSec?: number }): void {
    if (source.kind !== 'bandcamp') return;
    if (!this.audio) return;
    if (!isTauri()) {
      this.events?.onError({ code: 'not_found' });
      return;
    }

    const seq = ++this.loadSeq;
    this.wantsPlay = opts.autoplay;
    this.lastSource = { pageUrl: source.pageUrl, trackId: source.trackId };
    this.audio.pause();
    // Without this the old song's `pause` event shows "paused" while the next one loads,
    // and pressing play would start the old song again.
    this.audio.removeAttribute('src');
    this.audio.load();
    this.pendingStartSec = Math.max(0, opts.startSec ?? 0);
    this.events?.onState(opts.autoplay ? 'loading' : 'paused');

    void resolveBandcampStream(source.pageUrl, source.trackId)
      .then((mp3Url) => {
        if (!this.audio || seq !== this.loadSeq) return;
        const audio = this.audio;
        audio.src = mp3Url;
        audio.volume = Math.max(0, Math.min(1, this.volume / 100));
        audio.muted = this.muted;
        audio.playbackRate = this.rate;
        audio.load();
        if (this.wantsPlay) {
          void audio.play().catch(() => { if (seq === this.loadSeq) this.events?.onState('paused'); });
        } else {
          this.events?.onState('paused');
        }
      })
      .catch(() => {
        if (seq !== this.loadSeq) return;
        this.events?.onError({ code: 'not_found' });
      });
  }

  play(): void {
    if (!this.audio) return;
    this.wantsPlay = true;
    // Still looking the stream up: it starts by itself once it arrives.
    if (!this.audio.getAttribute('src')) return;
    void this.audio.play().catch(() => this.events?.onState('paused'));
  }

  pause(): void {
    this.wantsPlay = false;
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
