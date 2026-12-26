import type Hls from 'hls.js';
import type { PlaybackSource } from '@/core/types';
import { isIos, isTauri } from '@/lib/platform';
import { resolveSoundCloudStream } from '@/services/soundcloud';
import type { EngineEvents, PlaybackEngine } from './engine';
import { crossOver, eqWanted, isRouted, routeThroughEq, type Crossing } from '@/lib/audioFx';

/**
 * Native HTML5 `<audio>` + lazy `hls.js` engine for SoundCloud tracks.
 * Resolves fresh signed CDN stream URLs on demand via Rust (`sc_stream`),
 * supporting both direct progressive MP3 and HLS (AAC 160k fMP4 / MP3 HLS)
 * with zero video iframe, full volume/seek/speed control, and clean teardown.
 */
export class SoundCloudEngine implements PlaybackEngine {
  readonly kind = 'soundcloud' as const;
  private audio: HTMLAudioElement | null = null;
  private hls: Hls | null = null;
  private events: EngineEvents | null = null;
  private volume = 80;
  private muted = false;
  private rate = 1;
  private pendingStartSec = 0;
  private loadSeq = 0;
  private trackId = '';
  private wantsPlay = false;
  private recoveredAt = -Infinity;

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
    audio.addEventListener('ended', () => audio === this.audio && this.events?.onState('ended'));
    audio.addEventListener('error', () => {
      if (audio !== this.audio) return;
      // Ignore spurious error fired when clearing src during teardown.
      if (!audio.src && !this.hls) return;
      this.fail({ code: 'html5', raw: audio.error?.code });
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

  private destroyHls(): void {
    if (this.hls) {
      try {
        this.hls.destroy();
      } catch { /* ignore */ }
      this.hls = null;
    }
  }

  /**
   * Stream addresses are signed and expire, which cuts a song off after a long pause
   * or a lost connection. Ask for a new one and carry on before giving up.
   */
  private fail(error: Parameters<EngineEvents['onError']>[0]): void {
    if (this.trackId && performance.now() - this.recoveredAt > 30_000) {
      this.recoveredAt = performance.now();
      this.load({ kind: 'soundcloud', trackId: this.trackId }, { autoplay: this.wantsPlay, startSec: this.currentTime() });
      return;
    }
    this.events?.onError(error);
  }

  /** Keeps the song playing, fading, on its own element so the next one can start over it. */
  handOff(seconds: number): void {
    const old = this.audio;
    if (!old || old.paused || old.ended) return;
    const hls = this.hls;
    this.hls = null;
    this.audio = this.createElement();
    this.crossing = crossOver(old, seconds, () => hls?.destroy());
  }

  /** Stops playback and frees any active HLS MSE buffers when another engine takes over. */
  release(): void {
    this.loadSeq++;
    this.destroyHls();
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
    }
  }

  load(source: PlaybackSource, opts: { autoplay: boolean; startSec?: number }): void {
    if (source.kind !== 'soundcloud') return;
    if (!this.audio) return;
    if (!isTauri()) {
      this.events?.onError({ code: 'not_found' });
      return;
    }

    const seq = ++this.loadSeq;
    this.trackId = source.trackId;
    this.wantsPlay = opts.autoplay;
    this.destroyHls();
    this.audio.pause();
    // Without this the old song's `pause` event shows "paused" while the next one loads,
    // and pressing play would start the old song again.
    this.audio.removeAttribute('src');
    this.audio.load();
    this.pendingStartSec = Math.max(0, opts.startSec ?? 0);
    this.events?.onState(opts.autoplay ? 'loading' : 'paused');

    void resolveSoundCloudStream(source.trackId)
      .then(async (info) => {
        if (!this.audio || seq !== this.loadSeq) return;
        const audio = this.renew();
        this.receive(audio);
        audio.volume = Math.max(0, Math.min(1, this.volume / 100));
        audio.muted = this.muted;
        audio.playbackRate = this.rate;

        const isHls = info.protocol === 'hls' || info.url.includes('.m3u8');
        if (!isHls) {
          if (eqWanted()) {
            await routeThroughEq(audio, info.url);
            if (seq !== this.loadSeq) return;
          }
          audio.src = info.url;
          audio.load();
          if (this.wantsPlay) {
            void audio.play().catch(() => { if (seq === this.loadSeq) this.events?.onState('paused'); });
          } else {
            this.events?.onState('paused');
          }
          return;
        }

        // Lazy-load hls.js only when an HLS SoundCloud stream is actually played.
        const { default: HlsCtor } = await import('hls.js');
        if (!this.audio || seq !== this.loadSeq) return;

        // iPhone plays HLS itself, and unlike hls.js keeps going in the background.
        const nativeHls = isIos() && !!audio.canPlayType('application/vnd.apple.mpegurl');
        if (HlsCtor.isSupported() && !nativeHls) {
          const hls = new HlsCtor({
            maxBufferLength: 20,
            maxMaxBufferLength: 40,
            backBufferLength: 10,
            startPosition: this.pendingStartSec > 0 ? this.pendingStartSec : -1,
          });
          this.pendingStartSec = 0;
          this.hls = hls;
          hls.on(HlsCtor.Events.MANIFEST_PARSED, () => {
            if (seq !== this.loadSeq) return;
            if (this.wantsPlay) {
              void audio.play().catch(() => { if (seq === this.loadSeq) this.events?.onState('paused'); });
            } else {
              this.events?.onState('paused');
            }
          });
          hls.on(HlsCtor.Events.ERROR, (_ev, data) => {
            if (seq !== this.loadSeq || !data.fatal) return;
            if (data.type === HlsCtor.ErrorTypes.NETWORK_ERROR) {
              this.fail({ code: 'html5' });
            } else if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR) {
              hls.recoverMediaError();
            } else {
              this.destroyHls();
              this.fail({ code: 'html5' });
            }
          });
          if (eqWanted()) {
            // What hls.js feeds the element comes from this page, so it can always be processed.
            await routeThroughEq(audio, 'blob:');
            if (seq !== this.loadSeq) return;
          }
          hls.loadSource(info.url);
          hls.attachMedia(audio);
        } else if (audio.canPlayType('application/vnd.apple.mpegurl')) {
          audio.src = info.url;
          audio.load();
          if (this.wantsPlay) {
            void audio.play().catch(() => { if (seq === this.loadSeq) this.events?.onState('paused'); });
          } else {
            this.events?.onState('paused');
          }
        } else {
          this.events?.onError({ code: 'html5' });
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
    if (!this.audio.getAttribute('src') && !this.hls) return;
    void this.audio.play().catch(() => {
      this.events?.onState('paused');
    });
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
