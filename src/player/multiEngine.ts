import type { PlaybackSource } from '@/core/types';
import type { EngineEvents, PlaybackEngine } from './engine';
import { YouTubeEngine } from './youtubeEngine';
import { SpotifyEngine } from './spotifyEngine';

/**
 * Multi-engine dispatcher: routes each track to YouTubeEngine or SpotifyEngine
 * based on `source.kind`, pausing the inactive engine cleanly.
 */
export class MultiEngine implements PlaybackEngine {
  readonly kind = 'youtube' as const;
  private yt = new YouTubeEngine();
  private sp = new SpotifyEngine();
  private active: 'youtube' | 'spotify' = 'youtube';
  private events: EngineEvents | null = null;
  private container: HTMLElement | null = null;
  private ytMounted = false;
  private spMounted = false;
  private volume = 80;
  private muted = false;
  private rate = 1;

  setEvents(events: EngineEvents): void {
    this.events = events;
  }

  async mount(container: HTMLElement, events: EngineEvents): Promise<void> {
    this.container = container;
    this.events = events;
    // Mount YouTube lazily only when requested by VideoHost.
    if (!this.ytMounted) {
      this.ytMounted = true;
      await this.yt.mount(container, this.wrapEvents('youtube'));
    }
  }

  private wrapEvents(kind: 'youtube' | 'spotify'): EngineEvents {
    return {
      onReady: () => {
        if (this.active === kind) this.events?.onReady();
      },
      onState: (s) => {
        if (this.active === kind) this.events?.onState(s);
      },
      onError: (e) => {
        if (this.active === kind) this.events?.onError(e);
      },
    };
  }

  private currentEngine(): PlaybackEngine {
    return this.active === 'spotify' ? this.sp : this.yt;
  }

  load(source: PlaybackSource, opts: { autoplay: boolean; startSec?: number }): void {
    const nextKind = source.kind;
    if (this.active !== nextKind) {
      this.currentEngine().pause();
      if (this.active === 'youtube' && nextKind === 'spotify' && this.ytMounted) {
        // Tear down YouTube iframe so it never lingers in RAM alongside Spotify SDK.
        this.yt.destroy();
        this.ytMounted = false;
      }
      this.active = nextKind;
    }
    if (nextKind === 'spotify') {
      if (!this.spMounted && this.events) {
        this.spMounted = true;
        void this.sp.mount(this.container ?? document.body, this.wrapEvents('spotify'));
      }
      this.sp.setVolume(this.volume);
      this.sp.setMuted(this.muted);
      this.sp.load(source, opts);
    } else {
      if (!this.ytMounted && this.container && this.events) {
        this.ytMounted = true;
        void this.yt.mount(this.container, this.wrapEvents('youtube'));
      }
      this.yt.setVolume(this.volume);
      this.yt.setMuted(this.muted);
      this.yt.setPlaybackRate(this.rate);
      this.yt.load(source, opts);
    }
  }

  play(): void { this.currentEngine().play(); }
  pause(): void { this.currentEngine().pause(); }
  seek(sec: number): void { this.currentEngine().seek(sec); }

  setVolume(v: number): void {
    this.volume = v;
    this.yt.setVolume(v);
    this.sp.setVolume(v);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.yt.setMuted(m);
    this.sp.setMuted(m);
  }

  setPlaybackRate(rate: number): void {
    this.rate = rate;
    this.yt.setPlaybackRate(rate);
  }

  currentTime(): number { return this.currentEngine().currentTime(); }
  duration(): number { return this.currentEngine().duration(); }
}
