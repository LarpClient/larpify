import { create } from 'zustand';
import type { PlaybackSource } from '@/core/types';
import { isAndroid, isMobileApp, isTauri } from '@/lib/platform';
import { useSettings } from '@/stores/settings';
import { prefetchSoundCloudStream } from '@/services/soundcloud';
import { prefetchBandcampStream } from '@/services/bandcamp';
import type { EngineEvents, PlaybackEngine } from './engine';
import { YouTubeEngine } from './youtubeEngine';
import { SpotifyEngine } from './spotifyEngine';
import { LocalAudioEngine } from './localEngine';
import { SoundCloudEngine } from './soundcloudEngine';
import { BandcampEngine } from './bandcampEngine';

type EngineKind = 'youtube' | 'spotify' | 'local' | 'soundcloud' | 'bandcamp';

/** Which engine was last asked to load a track (null until the first load). Drives YouTube iframe visibility. */
export const useLoadedEngine = create<{ kind: EngineKind | null; embed?: boolean }>()(() => ({ kind: null }));

/**
 * Multi-engine dispatcher: routes each track to YouTubeEngine, SpotifyEngine,
 * LocalAudioEngine (lossless FLAC/WAV/etc.), or SoundCloudEngine (HLS/MP3)
 * based on `source.kind`, pausing and tearing down inactive engines cleanly.
 */
export class MultiEngine implements PlaybackEngine {
  readonly kind = 'youtube' as const;
  private yt = new YouTubeEngine();
  private sp = new SpotifyEngine();
  private local = new LocalAudioEngine();
  private sc = new SoundCloudEngine();
  private bc = new BandcampEngine();
  private active: EngineKind = 'youtube';
  private events: EngineEvents | null = null;
  private container: HTMLElement | null = null;
  /** Where YouTube's player goes on a phone; VideoHost moves it over the right place. */
  private videoEl: HTMLElement | null = null;
  /** The last song asked for, and whether it is meant to be playing. */
  private requested: { source: PlaybackSource; playing: boolean } | null = null;
  private ytMounted = false;
  private spMounted = false;
  private localMounted = false;
  private scMounted = false;
  private bcMounted = false;
  private volume = 80;
  private muted = false;
  private rate = 1;

  constructor() {
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => this.onScreen());
  }

  setVideoElement(el: HTMLElement): void {
    this.videoEl = el;
  }

  /**
   * "YouTube with picture" on Android: with the screen off the song carries on as plain
   * sound, and the picture comes back with the screen.
   */
  private onScreen(): void {
    const wanted = this.requested;
    if (!wanted || this.active !== 'youtube' || wanted.source.kind !== 'youtube') return;
    if (wanted.source.embed) {
      // A song that only YouTube's player has stops with the screen: carry on with it.
      if (!document.hidden && wanted.playing) this.yt.play();
      return;
    }
    if (!isAndroid() || !useSettings.getState().youtubePlayerOnPhone || this.yt.embed !== document.hidden) return;
    this.load(wanted.source, { autoplay: wanted.playing, startSec: this.currentTime() });
  }

  setEvents(events: EngineEvents): void {
    this.events = events;
  }

  async mount(container: HTMLElement, events: EngineEvents): Promise<void> {
    this.container = container;
    this.events = { ...this.events, ...events }; // keep handlers the video host does not pass
    // Mount YouTube lazily only when requested by VideoHost.
    if (!this.ytMounted) {
      this.ytMounted = true;
      await this.yt.mount(container, this.wrapEvents('youtube'));
    }
  }

  private wrapEvents(kind: EngineKind): EngineEvents {
    return {
      onReady: () => {
        if (this.active === kind) this.events?.onReady();
      },
      onState: (s) => {
        // A pause that comes from the screen going off is not the listener's.
        if (this.active === kind && this.requested && (s === 'playing' || (s === 'paused' && !document.hidden))) this.requested.playing = s === 'playing';
        if (this.active === kind) this.events?.onState(s);
      },
      onError: (e) => {
        if (this.active === kind) this.events?.onError(e);
      },
      onElsewhere: () => {
        if (this.active === kind) this.events?.onElsewhere?.();
      },
    };
  }

  private currentEngine(): PlaybackEngine {
    if (this.active === 'spotify') return this.sp;
    if (this.active === 'local') return this.local;
    if (this.active === 'soundcloud') return this.sc;
    if (this.active === 'bandcamp') return this.bc;
    return this.yt;
  }

  load(source: PlaybackSource, opts: { autoplay: boolean; startSec?: number }): void {
    this.requested = { source, playing: opts.autoplay };
    // Android, when asked to: show YouTube's player, as on a computer. With the screen off only
    // the plain sound can go on, so songs then use that.
    if (source.kind === 'youtube' && !source.embed && isAndroid() && !document.hidden && useSettings.getState().youtubePlayerOnPhone) {
      source = { ...source, embed: true };
    }
    const nextKind = source.kind;
    // A phone swaps between the plain sound and YouTube's own player.
    const embed = source.kind === 'youtube' && !!source.embed;
    if (source.kind === 'youtube' && embed !== this.yt.embed) {
      this.yt.destroy();
      this.yt = new YouTubeEngine(embed);
      this.ytMounted = false;
    }
    if (!!useLoadedEngine.getState().embed !== embed) useLoadedEngine.setState({ embed });
    if (useLoadedEngine.getState().kind !== nextKind) useLoadedEngine.setState({ kind: nextKind });
    if (this.active !== nextKind) {
      this.currentEngine().pause();
      if (this.active === 'youtube' && nextKind !== 'youtube' && this.ytMounted) {
        // Tear down YouTube iframe so it never lingers in RAM alongside other engines.
        this.yt.destroy();
        this.ytMounted = false;
      } else if (this.active === 'soundcloud' && nextKind !== 'soundcloud') {
        this.sc.release();
      } else if (this.active === 'bandcamp' && nextKind !== 'bandcamp') {
        this.bc.release();
      } else if (this.active === 'local' && nextKind !== 'local') {
        this.local.release();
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
    } else if (nextKind === 'local') {
      if (!this.localMounted && this.events) {
        this.localMounted = true;
        void this.local.mount(this.container ?? document.body, this.wrapEvents('local'));
      }
      this.local.setVolume(this.volume);
      this.local.setMuted(this.muted);
      this.local.setPlaybackRate(this.rate);
      this.local.load(source, opts);
    } else if (nextKind === 'soundcloud') {
      if (!this.scMounted && this.events) {
        this.scMounted = true;
        void this.sc.mount(this.container ?? document.body, this.wrapEvents('soundcloud'));
      }
      this.sc.setVolume(this.volume);
      this.sc.setMuted(this.muted);
      this.sc.setPlaybackRate(this.rate);
      this.sc.load(source, opts);
    } else if (nextKind === 'bandcamp') {
      if (!this.bcMounted && this.events) {
        this.bcMounted = true;
        void this.bc.mount(this.container ?? document.body, this.wrapEvents('bandcamp'));
      }
      this.bc.setVolume(this.volume);
      this.bc.setMuted(this.muted);
      this.bc.setPlaybackRate(this.rate);
      this.bc.load(source, opts);
    } else {
      const ytTarget = (embed ? this.videoEl : null) ?? this.container ?? (isMobileApp() ? document.body : null);
      if (!this.ytMounted && ytTarget && this.events) {
        this.ytMounted = true;
        void this.yt.mount(ytTarget, this.wrapEvents('youtube'));
      }
      this.yt.setVolume(this.volume);
      this.yt.setMuted(this.muted);
      this.yt.setPlaybackRate(this.rate);
      this.yt.load(source, opts);
    }
  }

  /** Whether the current song can go on playing while the next one starts. */
  canOverlap(): boolean {
    return this.active === 'soundcloud' || this.active === 'bandcamp' || this.active === 'local';
  }

  handOff(seconds: number): void {
    if (this.active === 'soundcloud') this.sc.handOff(seconds);
    else if (this.active === 'bandcamp') this.bc.handOff(seconds);
    else if (this.active === 'local') this.local.handOff(seconds);
  }

  /** Looks the address of a coming song up early. */
  prefetch(source: PlaybackSource): void {
    if (!isTauri()) return;
    if (source.kind === 'soundcloud') prefetchSoundCloudStream(source.trackId);
    else if (source.kind === 'bandcamp') prefetchBandcampStream(source.pageUrl, source.trackId);
  }

  play(): void {
    if (this.requested) this.requested.playing = true;
    this.currentEngine().play();
  }
  pause(): void {
    if (this.requested) this.requested.playing = false;
    this.currentEngine().pause();
  }
  seek(sec: number): void { this.currentEngine().seek(sec); }

  setVolume(v: number): void {
    this.volume = v;
    this.yt.setVolume(v);
    this.sp.setVolume(v);
    this.local.setVolume(v);
    this.sc.setVolume(v);
    this.bc.setVolume(v);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.yt.setMuted(m);
    this.sp.setMuted(m);
    this.local.setMuted(m);
    this.sc.setMuted(m);
    this.bc.setMuted(m);
  }

  setPlaybackRate(rate: number): void {
    this.rate = rate;
    this.yt.setPlaybackRate(rate);
    this.local.setPlaybackRate(rate);
    this.sc.setPlaybackRate(rate);
    this.bc.setPlaybackRate(rate);
  }

  currentTime(): number { return this.currentEngine().currentTime(); }
  duration(): number { return this.currentEngine().duration(); }
}
