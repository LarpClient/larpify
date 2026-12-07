/* eslint-disable @typescript-eslint/no-explicit-any */
import type { PlaybackSource } from '@/core/types';
import type { EngineEvents, PlaybackEngine } from './engine';
import { getSpotifyAccessToken } from '@/services/spotifyAuth';

declare global {
  interface Window {
    Spotify?: any;
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

let sdkPromise: Promise<any> | null = null;
function loadSdk(): Promise<any> {
  if (window.Spotify?.Player) return Promise.resolve(window.Spotify);
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise((resolve, reject) => {
    const prev = window.onSpotifyWebPlaybackSDKReady;
    window.onSpotifyWebPlaybackSDKReady = () => {
      prev?.();
      resolve(window.Spotify);
    };
    const s = document.createElement('script');
    s.src = 'https://sdk.scdn.co/spotify-player.js';
    s.async = true;
    s.onerror = () => {
      sdkPromise = null;
      reject(new Error('Failed to load Spotify Web Playback SDK'));
    };
    document.head.appendChild(s);
  });
  return sdkPromise;
}

/**
 * Experimental Spotify Web Playback SDK engine (requires Spotify Premium).
 * Plays pure audio with no video iframe.
 */
export class SpotifyEngine implements PlaybackEngine {
  readonly kind = 'spotify' as const;
  private player: any = null;
  private deviceId: string | null = null;
  private ready = false;
  private initPromise: Promise<void> | null = null;
  private events: EngineEvents | null = null;
  private volume = 80;
  private muted = false;

  // Tracked state from player_state_changed for smooth currentTime()/duration()
  private lastPosMs = 0;
  private lastDurMs = 0;
  private lastUpdateAt = 0;
  private paused = true;
  private lastTrackUri = '';
  private pending: { uri: string; autoplay: boolean; startSec?: number } | null = null;

  async mount(_container: HTMLElement, events: EngineEvents): Promise<void> {
    this.events = events;
  }

  private ensureInit(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = (async () => {
      const token = await getSpotifyAccessToken();
      if (!token) {
        this.initPromise = null;
        this.events?.onError({ code: 'unknown' });
        throw new Error('Not signed in to Spotify');
      }
      const Spotify = await loadSdk();
      await new Promise<void>((resolve, reject) => {
        const player = new Spotify.Player({
          name: 'Larpify',
          getOAuthToken: (cb: (t: string) => void) => {
            void getSpotifyAccessToken().then((t) => { if (t) cb(t); });
          },
          volume: this.muted ? 0 : this.volume / 100,
        });

        player.addListener('ready', ({ device_id }: { device_id: string }) => {
          this.player = player;
          this.deviceId = device_id;
          this.ready = true;
          this.events?.onReady();
          if (this.pending) {
            const p = this.pending;
            this.pending = null;
            void this.startUri(p.uri, p.autoplay, p.startSec);
          }
          resolve();
        });

        player.addListener('not_ready', () => {
          this.ready = false;
        });

        player.addListener('account_error', () => {
          this.initPromise = null;
          this.events?.onError({ code: 'embed_blocked' });
          reject(new Error('Spotify Premium required'));
        });

        player.addListener('authentication_error', () => {
          this.initPromise = null;
          this.events?.onError({ code: 'unknown' });
          reject(new Error('Spotify authentication error'));
        });

        player.addListener('initialization_error', () => {
          this.initPromise = null;
          this.events?.onError({ code: 'html5' });
          reject(new Error('Spotify DRM/EME initialization error'));
        });

        player.addListener('player_state_changed', (state: any) => {
          if (!state) return;
          const prevPaused = this.paused;
          const prevPos = this.lastPosMs;
          const prevDur = this.lastDurMs;
          const curUri: string = state.track_window?.current_track?.uri ?? '';

          this.paused = !!state.paused;
          this.lastPosMs = Number(state.position ?? 0);
          this.lastDurMs = Number(state.duration ?? 0);
          this.lastUpdateAt = performance.now();

          // Detect natural end of track: was playing near end, now paused at 0 on same track.
          const ended =
            !prevPaused &&
            this.paused &&
            this.lastPosMs === 0 &&
            curUri === this.lastTrackUri &&
            prevDur > 0 &&
            prevPos >= prevDur - 3000;

          if (ended) {
            this.events?.onState('ended');
          } else {
            this.events?.onState(this.paused ? 'paused' : 'playing');
          }
        });

        void player.connect();
      });
    })();
    return this.initPromise;
  }

  private async startUri(uri: string, autoplay: boolean, startSec?: number): Promise<void> {
    if (!this.deviceId) return;
    const token = await getSpotifyAccessToken();
    if (!token) {
      this.events?.onError({ code: 'unknown' });
      return;
    }
    this.lastTrackUri = uri;
    this.lastPosMs = (startSec ?? 0) * 1000;
    this.lastUpdateAt = performance.now();
    if (!autoplay) {
      this.paused = true;
      this.events?.onState('paused');
      return;
    }
    try {
      await this.player?.activateElement?.();
      const res = await fetch(`https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(this.deviceId)}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ uris: [uri], position_ms: Math.round((startSec ?? 0) * 1000) }),
      });
      if (!res.ok) {
        this.events?.onError({ code: res.status === 403 ? 'embed_blocked' : 'unknown', raw: res.status });
      }
    } catch {
      this.events?.onError({ code: 'unknown' });
    }
  }

  load(source: PlaybackSource, opts: { autoplay: boolean; startSec?: number }): void {
    if (source.kind !== 'spotify') return;
    if (!this.ready) {
      this.pending = { uri: source.uri, ...opts };
      void this.ensureInit().catch(() => {});
      return;
    }
    void this.startUri(source.uri, opts.autoplay, opts.startSec);
  }

  play(): void {
    if (!this.ready) return;
    if (this.lastTrackUri && this.lastPosMs === 0 && this.paused) {
      void this.startUri(this.lastTrackUri, true, 0);
    } else {
      void this.player?.resume?.();
    }
  }

  pause(): void {
    if (this.ready) void this.player?.pause?.();
  }

  seek(sec: number): void {
    if (!this.ready) return;
    this.lastPosMs = sec * 1000;
    this.lastUpdateAt = performance.now();
    void this.player?.seek?.(Math.round(sec * 1000));
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.ready && !this.muted) void this.player?.setVolume?.(Math.max(0, Math.min(1, v / 100)));
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ready) void this.player?.setVolume?.(m ? 0 : Math.max(0, Math.min(1, this.volume / 100)));
  }

  currentTime(): number {
    if (!this.ready) return 0;
    const elapsed = this.paused ? 0 : Math.max(0, performance.now() - this.lastUpdateAt);
    const ms = Math.min(this.lastDurMs || Infinity, this.lastPosMs + elapsed);
    return ms / 1000;
  }

  duration(): number {
    return this.lastDurMs / 1000;
  }
}
