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
  /** Play requests go out one after another, or Spotify may apply an older one last. */
  private requests: Promise<void> = Promise.resolve();
  private loadSeq = 0;
  private wantsPlay = false;
  private pausedAt = -Infinity;
  /* Spotify does not promise to apply play requests in the order they were sent, so for a
   * few seconds after ours we check what is really playing and ask again if it is not it. */
  private requestedAt = -Infinity;
  private lastLoadAt = -Infinity;
  private resyncs = 0;
  private resyncedAt = -Infinity;
  /** Actual URI reported by SDK (differs from `lastTrackUri` when Spotify relinks a track). */
  private actualTrackUri = '';
  /** URI we already reported 'ended' for, so the end is signalled exactly once per track. */
  private endedUri = '';
  private endTimer: number | null = null;
  private lastWatchdogPosMs = -1;
  private pending: { uri: string; autoplay: boolean; startSec?: number } | null = null;
  /** Playback moved to another device, so resuming here needs a new play request. */
  private detached = false;
  /** Where the song was when the connection to Spotify dropped. */
  private droppedAtMs = 0;
  private recoveredAt = -Infinity;
  private visListening = false;
  private verifyTimers: number[] = [];
  /** Track URI we last enforced volume/activation for, so SDK reconnects or Connect remotes never leave it silent. */
  private volumeSyncedUri = '';
  /** Heartbeat that notices a song which stopped or froze without the user asking for it. */
  private heartbeat: number | null = null;
  private stallPos = -1;
  private reviveTries = 0;
  /** Pauses nobody asked for that we already undid on this song. */
  private pauseRevives = 0;
  private revivedAt = -Infinity;
  private ticking = false;

  private applyVolume(): void {
    if (!this.ready || !this.player) return;
    const target = this.muted ? 0 : Math.max(0, Math.min(1, this.volume / 100));
    void this.player.setVolume?.(target);
  }

  private clearVerifyTimers(): void {
    for (const id of this.verifyTimers) window.clearTimeout(id);
    this.verifyTimers = [];
  }

  async mount(_container: HTMLElement, events: EngineEvents): Promise<void> {
    this.events = events;
    if (this.heartbeat === null && typeof window !== 'undefined') {
      this.heartbeat = window.setInterval(() => void this.tick(), 4000);
    }
    if (!this.visListening && typeof document !== 'undefined') {
      this.visListening = true;
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden || !this.wantsPlay || !this.ready || !this.player) return;
        // Mobile WebViews may briefly pause EME audio when backgrounding; resume if still wanted.
        window.setTimeout(async () => {
          if (!document.hidden || !this.wantsPlay || !this.ready || !this.player) return;
          try {
            const st = await this.player.getCurrentState?.();
            if (st?.paused && this.wantsPlay) {
              await this.player.activateElement?.();
              await this.player.resume?.();
            }
          } catch { /* ignore */ }
        }, 300);
      });
    }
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
            void this.freshToken().then((t) => { if (t) cb(t); });
          },
          volume: this.muted ? 0 : this.volume / 100,
        });

        // Without this a player that never connects leaves the song loading for good.
        const giveUp = () => {
          if (this.player) return;
          window.clearTimeout(timer);
          this.initPromise = null;
          this.pending = null;
          player.disconnect?.();
          this.events?.onError({ code: 'unknown' });
          reject(new Error('Spotify player did not connect'));
        };
        const timer = window.setTimeout(giveUp, 20_000);

        player.addListener('ready', ({ device_id }: { device_id: string }) => {
          window.clearTimeout(timer);
          const reconnected = this.player !== null;
          this.player = player;
          this.deviceId = device_id;
          this.ready = true;
          this.volumeSyncedUri = '';
          this.applyVolume();
          if (!reconnected) {
            // iPhone only lets the player make sound once it has been activated by a touch.
            document.addEventListener('touchend', () => void player.activateElement?.(), { once: true });
            this.events?.onReady();
          }
          if (this.pending) {
            const p = this.pending;
            this.pending = null;
            void this.startUri(p.uri, p.autoplay, p.startSec);
          } else if (reconnected && this.wantsPlay) {
            void this.resumeIfSilent();
          }
          resolve();
        });

        player.addListener('not_ready', () => {
          this.ready = false;
          this.droppedAtMs = this.estimatePosMs();
          window.setTimeout(() => { if (!this.ready) void player.connect(); }, 3000);
        });

        // The song broke off part way (network, licence): start it again where it was.
        player.addListener('playback_error', () => this.recover());
        player.addListener('autoplay_failed', () => this.events?.onState('paused'));

        player.addListener('account_error', () => {
          window.clearTimeout(timer);
          this.initPromise = null;
          this.events?.onError({ code: 'embed_blocked' });
          reject(new Error('Spotify Premium required'));
        });

        player.addListener('authentication_error', () => {
          if (this.player) {
            // Token went stale after the player was already running: reconnect with a fresh one.
            this.ready = false;
            this.droppedAtMs = this.estimatePosMs();
            void this.freshToken().then(() => {
              try { player.disconnect?.(); } catch { /* ignore */ }
              window.setTimeout(() => void player.connect?.(), 500);
            });
            return;
          }
          window.clearTimeout(timer);
          this.initPromise = null;
          this.events?.onError({ code: 'unknown' });
          reject(new Error('Spotify authentication error'));
        });

        player.addListener('initialization_error', () => {
          window.clearTimeout(timer);
          this.initPromise = null;
          this.events?.onError({ code: 'html5' });
          reject(new Error('Spotify DRM/EME initialization error'));
        });

        player.addListener('player_state_changed', (state: any) => this.handleState(state));

        void Promise.resolve(player.connect()).then((ok) => { if (ok === false) giveUp(); });
      });
    })();
    return this.initPromise;
  }

  private async freshToken(): Promise<string | null> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const token = await getSpotifyAccessToken(5 * 60_000);
      if (token) return token;
      await new Promise((r) => window.setTimeout(r, 2000));
    }
    return null;
  }

  private async resumeIfSilent(): Promise<void> {
    let state: any = null;
    try { state = await this.player?.getCurrentState?.(); } catch { /* treat as silent */ }
    if (!this.wantsPlay || (state && !state.paused)) return;
    void this.startUri(this.lastTrackUri, true, this.droppedAtMs / 1000);
  }

  /** @internal exposed for tests. Restarts the current song, at most once per half minute. */
  recover(): void {
    if (!this.wantsPlay || !this.lastTrackUri) return;
    if (performance.now() - this.recoveredAt < 30_000) {
      this.events?.onError({ code: 'unknown' });
      return;
    }
    this.recoveredAt = performance.now();
    void this.startUri(this.lastTrackUri, true, this.estimatePosMs() / 1000);
  }

  /** The SDK reports no state at all once another device takes over the account. */
  private async checkTakenOver(): Promise<void> {
    const uri = this.lastTrackUri;
    await new Promise((r) => window.setTimeout(r, 1500));
    let state: any = null;
    try { state = await this.player?.getCurrentState?.(); } catch { return; }
    if (state || uri !== this.lastTrackUri || !this.wantsPlay || this.paused || this.endedUri === uri) return;
    const pos = this.estimatePosMs();
    if (this.lastDurMs > 0 && pos >= this.lastDurMs - 2500) {
      this.signalEnded();
      return;
    }
    this.clearEndCheck();
    this.lastPosMs = pos;
    this.paused = true;
    this.wantsPlay = false;
    this.detached = true;
    this.events?.onState('paused');
    this.events?.onElsewhere?.();
  }

  /**
   * Runs every few seconds while we want music. The SDK sometimes stops by itself after a
   * long session (EME hiccup, expired token, dropped stream): either it reports a pause
   * nobody asked for, or it says "playing" while the position no longer moves.
   * @internal exposed for tests
   */
  async tick(): Promise<void> {
    if (this.ticking) return;
    if (!this.wantsPlay || !this.ready || !this.player || this.detached || !this.lastTrackUri) {
      this.stallPos = -1;
      return;
    }
    if (performance.now() - this.requestedAt < 10_000) return;
    this.ticking = true;
    const uri = this.lastTrackUri;
    try {
      let state: any = null;
      try { state = await this.player.getCurrentState?.(); } catch { return; }
      if (uri !== this.lastTrackUri || !this.wantsPlay || this.endedUri === uri) return;
      if (!state) {
        this.stallPos = -1;
        if (!this.paused) void this.checkTakenOver();
        return;
      }
      const pos = Number(state.position ?? 0);
      const dur = Number(state.duration ?? this.lastDurMs);
      const nearEnd = dur > 0 && pos >= dur - 3000;
      if (state.paused) {
        this.stallPos = -1;
        // A pause at the very start or end is a song change, which the end logic handles.
        if (pos === 0 || nearEnd) return;
        if (this.pauseRevives >= 2) {
          // It keeps being paused, so someone means it (another device, a headset button).
          this.wantsPlay = false;
          this.paused = true;
          this.lastPosMs = pos;
          this.events?.onState('paused');
          return;
        }
        this.pauseRevives++;
        await this.revive(uri, pos);
        return;
      }
      if (this.stallPos >= 0 && Math.abs(pos - this.stallPos) < 200 && !nearEnd) {
        this.stallPos = -1;
        await this.revive(uri, pos);
        return;
      }
      if (this.stallPos >= 0 && Math.abs(pos - this.stallPos) >= 200) this.reviveTries = 0;
      this.stallPos = pos;
      // The SDK is playing again without having said so.
      if (this.paused) this.events?.onState('playing');
      this.paused = false;
      this.lastPosMs = pos;
      this.lastDurMs = dur || this.lastDurMs;
      this.lastUpdateAt = performance.now();
    } finally {
      this.ticking = false;
    }
  }

  /** First nudge the player, and if that does not help start the song again where it stopped. */
  private async revive(uri: string, posMs: number): Promise<void> {
    if (this.reviveTries >= 4) return;
    this.reviveTries++;
    try {
      await this.player?.activateElement?.();
      if (uri !== this.lastTrackUri || !this.wantsPlay) return;
      this.applyVolume();
      if (this.reviveTries === 1) {
        await this.player?.resume?.();
        return;
      }
    } catch { /* fall through to a full restart */ }
    if (performance.now() - this.revivedAt < 15_000 || uri !== this.lastTrackUri || !this.wantsPlay) return;
    this.revivedAt = performance.now();
    void this.startUri(uri, true, posMs / 1000);
  }

  /** After a play press: if the player is still silent a moment later, start the song again. */
  private async confirmPlaying(): Promise<void> {
    const uri = this.lastTrackUri;
    await new Promise((r) => window.setTimeout(r, 1800));
    if (!this.wantsPlay || !this.ready || uri !== this.lastTrackUri || this.endedUri === uri) return;
    let state: any = null;
    try { state = await this.player?.getCurrentState?.(); } catch { /* treat as silent */ }
    if (!this.wantsPlay || uri !== this.lastTrackUri) return;
    if (state && !state.paused) return;
    void this.startUri(uri, true, this.estimatePosMs() / 1000);
  }

  /** @internal exposed for tests */
  handleState(state: any): void {
    if (!state) {
      if (this.wantsPlay && !this.paused && performance.now() - this.requestedAt > 8000) void this.checkTakenOver();
      return;
    }
    this.detached = false;
    // A song we skipped past is playing: correct it and ignore its position and state.
    // Later than a few seconds after our request it is someone using another Spotify remote.
    const reported = state.track_window?.current_track;
    if (
      reported?.uri && this.wantsPlay && this.resyncs < 3 &&
      performance.now() - this.requestedAt < 8000 && !this.matchesCurrentTrack(reported)
    ) {
      if (!state.paused) this.resync();
      return;
    }

    // The SDK only emits on changes, so the last reported position is usually from the start
    // of the track. Extrapolate it to know where playback really was just before this event.
    const estPrevPos = this.estimatePosMs();
    const prevDur = this.lastDurMs;

    this.paused = !!state.paused;
    this.lastPosMs = Number(state.position ?? 0);
    this.lastDurMs = Number(state.duration ?? 0);
    this.lastUpdateAt = performance.now();

    // A request that was still on its way can start music after we asked for silence.
    if (!this.paused && !this.wantsPlay && performance.now() - this.pausedAt < 5000) {
      void this.player?.pause?.();
      return;
    }

    const curTrack = state.track_window?.current_track;
    if (!this.paused && curTrack?.uri) {
      if (curTrack.uri === this.lastTrackUri || curTrack.linked_from?.uri === this.lastTrackUri) {
        this.actualTrackUri = curTrack.uri;
      }
      if (this.volumeSyncedUri !== this.lastTrackUri) {
        this.volumeSyncedUri = this.lastTrackUri;
        void this.player?.activateElement?.();
        this.applyVolume();
      }
    }

    if (this.isEndState(state, estPrevPos, prevDur)) {
      this.signalEnded();
      return;
    }
    this.lastWatchdogPosMs = -1;
    this.events?.onState(this.paused ? 'paused' : 'playing');
    this.scheduleEndCheck();
  }

  private estimatePosMs(): number {
    const elapsed = this.paused ? 0 : Math.max(0, performance.now() - this.lastUpdateAt);
    return this.lastPosMs + elapsed;
  }

  private matchesCurrentTrack(track: any): boolean {
    if (!track) return false;
    const uri: string = track.uri ?? '';
    const linked: string = track.linked_from?.uri ?? '';
    return (
      uri === this.lastTrackUri ||
      linked === this.lastTrackUri ||
      (!!this.actualTrackUri && (uri === this.actualTrackUri || linked === this.actualTrackUri))
    );
  }

  /** A natural end: paused back at 0 (or at the very end) right after playback reached the end of this track. */
  private isEndState(state: any, estPrevPos: number, prevDur: number): boolean {
    if (!state.paused || !this.lastTrackUri || this.endedUri === this.lastTrackUri) return false;
    const pos = Number(state.position ?? 0);
    const dur = Number(state.duration ?? prevDur);
    const atStartOrEnd = pos === 0 || (dur > 0 && pos >= dur - 2500);
    const curTrack = state.track_window?.current_track;
    const prevTracks: any[] = state.track_window?.previous_tracks ?? [];
    const sameTrack = this.matchesCurrentTrack(curTrack) || prevTracks.some((t) => this.matchesCurrentTrack(t));
    const refDur = prevDur || dur;
    return atStartOrEnd && sameTrack && refDur > 0 && estPrevPos >= refDur - 5000;
  }

  private signalEnded(): void {
    this.clearEndCheck();
    this.endedUri = this.lastTrackUri;
    this.paused = true;
    this.lastPosMs = 0;
    this.lastWatchdogPosMs = -1;
    this.events?.onState('ended');
  }

  private clearEndCheck(): void {
    if (this.endTimer !== null) {
      window.clearTimeout(this.endTimer);
      this.endTimer = null;
    }
  }

  /**
   * Watchdog: the SDK sometimes never sends a final state when a track finishes,
   * or freezes on the final second with `paused: false`. Shortly after the expected
   * end, ask the player directly and advance if it has stopped or stalled at the end.
   */
  private scheduleEndCheck(): void {
    this.clearEndCheck();
    if (this.paused || this.lastDurMs <= 0) return;
    const remaining = Math.max(0, this.lastDurMs - this.estimatePosMs());
    const uri = this.lastTrackUri;
    this.endTimer = window.setTimeout(async () => {
      this.endTimer = null;
      if (uri !== this.lastTrackUri || this.endedUri === uri) return;
      let state: any = null;
      try { state = await this.player?.getCurrentState?.(); } catch { /* treat as stopped */ }
      if (uri !== this.lastTrackUri || this.endedUri === uri) return;
      const stopped = !state || state.paused;
      const pos = Number(state?.position ?? 0);
      const dur = Number(state?.duration ?? this.lastDurMs);
      if (stopped && (pos === 0 || (dur > 0 && pos >= dur - 2500))) {
        this.signalEnded();
      } else if (state && !state.paused) {
        const atEnd = dur > 0 && pos >= dur - 1500;
        const stalledAtEnd = atEnd && this.lastWatchdogPosMs >= 0 && Math.abs(pos - this.lastWatchdogPosMs) < 100;
        if (stalledAtEnd) {
          this.signalEnded();
          return;
        }
        // Still playing (e.g. after a seek or buffering) — re-sync and check again later.
        this.lastWatchdogPosMs = atEnd ? pos : -1;
        this.lastPosMs = pos;
        this.lastDurMs = dur;
        this.lastUpdateAt = performance.now();
        this.paused = false;
        this.scheduleEndCheck();
      }
    }, remaining + 1500);
  }

  private async startUri(uri: string, autoplay: boolean, startSec?: number): Promise<void> {
    if (!this.deviceId) return;
    if (!uri) {
      this.events?.onError({ code: 'not_found' });
      return;
    }
    this.clearEndCheck();
    this.clearVerifyTimers();
    this.detached = false;
    this.endedUri = '';
    this.lastTrackUri = uri;
    this.actualTrackUri = '';
    this.volumeSyncedUri = '';
    this.lastWatchdogPosMs = -1;
    this.lastPosMs = (startSec ?? 0) * 1000;
    this.lastUpdateAt = performance.now();
    this.wantsPlay = autoplay;
    const seq = ++this.loadSeq;
    this.resyncs = 0;
    this.requestedAt = performance.now();
    // While someone is skipping, wait for them to settle instead of sending every song.
    const skipping = performance.now() - this.lastLoadAt < 700;
    this.lastLoadAt = performance.now();
    this.requests = this.requests
      .then(async () => {
        if (skipping && seq === this.loadSeq) await new Promise((r) => window.setTimeout(r, 250));
        if (seq === this.loadSeq) await this.requestPlay(uri, autoplay, startSec);
      })
      .catch(() => {});
    return this.requests;
  }

  private async requestPlay(uri: string, autoplay: boolean, startSec?: number): Promise<void> {
    const token = await getSpotifyAccessToken();
    if (this.lastTrackUri !== uri) return;
    if (!token) {
      this.events?.onError({ code: 'unknown' });
      return;
    }
    if (!autoplay) {
      this.paused = true;
      this.events?.onState('paused');
      return;
    }
    try {
      await this.player?.activateElement?.();
      const playReq = (tok: string) =>
        fetch(`https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(this.deviceId!)}`, {
          method: 'PUT',
          headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ uris: [uri], position_ms: Math.round((startSec ?? 0) * 1000) }),
        });

      let activeToken = token;
      let res = await playReq(activeToken);
      if (this.lastTrackUri !== uri) return;

      if (res.status === 401) {
        // Token expired mid-session — refresh once and retry.
        const refreshed = await getSpotifyAccessToken();
        if (this.lastTrackUri !== uri) return;
        if (refreshed) {
          activeToken = refreshed;
          res = await playReq(activeToken);
          if (this.lastTrackUri !== uri) return;
        }
      } else if (res.status === 429) {
        const retrySec = Math.min(3, Math.max(0.5, Number(res.headers.get('Retry-After') ?? 1) || 1));
        await new Promise((r) => window.setTimeout(r, retrySec * 1000));
        if (this.lastTrackUri !== uri) return;
        res = await playReq(activeToken);
        if (this.lastTrackUri !== uri) return;
      } else if (res.status === 404) {
        // Spotify drops idle Web Playback SDK devices — explicitly transfer playback to this device and retry once.
        try {
          await fetch('https://api.spotify.com/v1/me/player', {
            method: 'PUT',
            headers: { Authorization: `Bearer ${activeToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ device_ids: [this.deviceId], play: false }),
          });
        } catch { /* ignore */ }
        await new Promise((r) => window.setTimeout(r, 450));
        if (this.lastTrackUri !== uri) return;
        res = await playReq(activeToken);
        if (this.lastTrackUri !== uri) return;
      }

      if (res.ok) {
        this.requestedAt = performance.now();
        const seq = this.loadSeq;
        this.clearVerifyTimers();
        for (const [delay, isFinal] of [[1500, false], [4000, false], [7500, true]] as const) {
          this.verifyTimers.push(window.setTimeout(() => void this.verify(seq, isFinal), delay));
        }
      } else {
        let reason = '';
        let message = '';
        try {
          const body = await res.json();
          reason = String(body?.error?.reason ?? '');
          message = String(body?.error?.message ?? '');
        } catch { /* ignore non-JSON error body */ }
        const isPremiumError =
          res.status === 403 && (reason === 'PREMIUM_REQUIRED' || /premium/i.test(message));
        const code = isPremiumError
          ? 'embed_blocked'
          : res.status === 403 || res.status === 404
            ? 'not_found'
            : 'unknown';
        this.events?.onError({ code, raw: res.status });
      }
    } catch {
      if (this.lastTrackUri !== uri) return;
      this.events?.onError({ code: 'unknown' });
    }
  }

  /**
   * Asks the player what it is actually playing; Spotify's Web Playback SDK sometimes
   * returns HTTP 204 for `/me/player/play` without firing `player_state_changed` or
   * leaves the track stuck at 0:00 in `loading`. Re-sync, resume, or fail cleanly so
   * the spinner never spins forever.
   */
  private async verify(seq: number, isFinal = false): Promise<void> {
    if (seq !== this.loadSeq || !this.wantsPlay) return;
    let state: any = null;
    try { state = await this.player?.getCurrentState?.(); } catch { return; }
    if (seq !== this.loadSeq || !this.wantsPlay) return;

    const current = state?.track_window?.current_track;
    if (!state || !current) {
      if (this.resyncs < 3) {
        this.resync(true);
      } else if (isFinal) {
        this.events?.onError({ code: 'unknown' });
      }
      return;
    }

    if (!this.matchesCurrentTrack(current)) {
      if (this.resyncs < 3) this.resync();
      else if (isFinal) this.events?.onError({ code: 'unknown' });
      return;
    }

    if (state.paused) {
      try {
        await this.player?.activateElement?.();
        await this.player?.resume?.();
      } catch { /* ignore */ }
      if (isFinal) {
        // Give resume a brief moment; if still paused, re-request play or report error.
        if (this.resyncs < 3) this.resync(true);
        else this.events?.onError({ code: 'unknown' });
      }
      return;
    }

    // Track is actually playing in the SDK, but `player_state_changed` was missed.
    if (this.paused) {
      this.handleState(state);
    }
  }

  private resync(transferFirst = false): void {
    if (this.resyncs >= 3 || performance.now() - this.resyncedAt < 900) return;
    this.resyncs++;
    this.resyncedAt = performance.now();
    const seq = this.loadSeq;
    const uri = this.lastTrackUri;
    this.requests = this.requests
      .then(async () => {
        if (seq !== this.loadSeq || !this.wantsPlay) return;
        if (transferFirst && this.deviceId) {
          const tok = await getSpotifyAccessToken();
          if (tok && seq === this.loadSeq && this.wantsPlay) {
            try {
              await fetch('https://api.spotify.com/v1/me/player', {
                method: 'PUT',
                headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ device_ids: [this.deviceId], play: false }),
              });
            } catch { /* ignore */ }
          }
        }
        if (seq === this.loadSeq && this.wantsPlay) await this.requestPlay(uri, true, 0);
      })
      .catch(() => {});
  }

  load(source: PlaybackSource, opts: { autoplay: boolean; startSec?: number }): void {
    if (source.kind !== 'spotify') return;
    if (!this.ready) {
      this.pending = { uri: source.uri, ...opts };
      if (this.player) void this.player.connect?.();
      else void this.ensureInit().catch(() => {});
      return;
    }
    this.reviveTries = 0;
    this.pauseRevives = 0;
    this.stallPos = -1;
    void this.startUri(source.uri, opts.autoplay, opts.startSec);
  }

  play(): void {
    if (!this.ready) {
      // Disconnected: reconnect and carry on from the same spot.
      if (this.player && this.lastTrackUri) {
        this.wantsPlay = true;
        this.pending = { uri: this.lastTrackUri, autoplay: true, startSec: this.lastPosMs / 1000 };
        void this.player.connect?.();
      }
      return;
    }
    this.wantsPlay = true;
    this.reviveTries = 0;
    this.pauseRevives = 0;
    void this.player?.activateElement?.();
    this.applyVolume();
    if (this.lastTrackUri && this.paused && (this.lastPosMs === 0 || this.detached)) {
      void this.startUri(this.lastTrackUri, true, this.lastPosMs / 1000);
    } else {
      void this.player?.resume?.();
      void this.confirmPlaying();
    }
  }

  pause(): void {
    this.clearEndCheck();
    this.clearVerifyTimers();
    this.wantsPlay = false;
    this.stallPos = -1;
    this.pausedAt = performance.now();
    if (this.pending) this.pending.autoplay = false;
    void this.player?.pause?.();
  }

  seek(sec: number): void {
    if (!this.ready) return;
    this.lastPosMs = sec * 1000;
    this.lastUpdateAt = performance.now();
    if (this.endedUri === this.lastTrackUri) this.endedUri = '';
    this.scheduleEndCheck();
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
