import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Track } from '@/core/types';
import * as Q from '@/lib/queue';
import { isBlocked } from '@/lib/blocklist';
import { smartShuffleTracks } from '@/lib/smartShuffle';
import { MultiEngine, useLoadedEngine } from './multiEngine';
import type { EngineState } from './engine';
import { useLibrary } from '@/stores/library';
import { useSettings } from '@/stores/settings';
import { useUi } from '@/stores/ui';
import { currentProvider } from '@/services/provider';
import { YtMusicProvider } from '@/providers/ytmusic/YtMusicProvider';
import { findOnSoundCloud } from './soundcloudBackground';
import { findOnYouTube } from './youtubeMatch';
import { originalTrack } from '@/lib/originalTrack';
import { rememberNoSpotifyPremium, soundCloudOnly } from './soundcloudOnly';
import { syncBackgroundAudio } from './backgroundAudio';
import { isAndroid, isIos, isLinux, isMobileApp, isPlayStore } from '@/lib/platform';
import { eqInYouTube } from '@/lib/youtubeEq';
import { eqWanted, stopFades } from '@/lib/audioFx';
import { createCrossfader } from './crossfade';
import { isSpotifySignedIn } from '@/services/spotifyAuth';
import { getProvider } from '@/providers/registry';
import { scrobbleNowPlaying, scrobbleTrack } from '@/services/scrobble';
import { translate } from '@/i18n';
import { artistNames, artworkUrl } from '@/lib/utils';
import { idbStorage } from '@/lib/idbStorage';

export const engine = new MultiEngine();

/** Queue label of the DJ's session. */
export const DJ_LABEL = 'Larpify DJ';

/** Something said before a song starts (the DJ). */
export interface SpeechCue { play: () => Promise<void>; stop: () => void }
let trackIntro: ((track: Track) => SpeechCue | null) | null = null;
export function setTrackIntro(fn: ((track: Track) => SpeechCue | null) | null): void {
  trackIntro = fn;
}
let speaking: SpeechCue | null = null;
/** Pause was pressed during the voice, so its song is not loaded anywhere yet. */
let introCancelled = false;
function stopSpeaking(): boolean {
  const cue = speaking;
  speaking = null;
  cue?.stop();
  return !!cue;
}

export interface JamPlayerInterceptor {
  onPlayTracks?: (tracks: Track[], startIndex: number) => boolean;
  onTogglePlay?: () => boolean;
  onNext?: (userInitiated: boolean) => boolean;
  onPrev?: () => boolean;
  onSeek?: (sec: number) => boolean;
}

let jamInterceptor: JamPlayerInterceptor | null = null;
export function setJamPlayerInterceptor(fn: JamPlayerInterceptor | null): void {
  jamInterceptor = fn;
}

const SOURCE_GAIN: Record<Track['source']['kind'], number> = {
  spotify: 0.78,
  local: 0.80,
  bandcamp: 0.92,
  youtube: 0.96,
  soundcloud: 1.0,
};

/**
 * Perceptual (quadratic) volume mapping so 0–30% offers fine quiet control.
 * When `normalize` is true, applies per-source loudness compensation so hot-mastered
 * Spotify/FLAC tracks and quieter YouTube/SoundCloud uploads play at an even level.
 */
export function toEngineVolume(
  uiVol: number,
  sourceKind?: Track['source']['kind'],
  normalize = false,
): number {
  const clamped = Math.max(0, Math.min(100, uiVol));
  if (clamped === 0) return 0;
  const perceptual = Math.pow(clamped / 100, 2) * 100;
  const gain = normalize && sourceKind ? (SOURCE_GAIN[sourceKind] ?? 1) : 1;
  return Math.max(1, Math.min(100, Math.round(perceptual * gain)));
}

export type SleepTimer = { mode: 'off' } | { mode: 'track' } | { mode: 'time'; endsAt: number };

const POS_KEY = 'larpify.pos';
function readSavedPos(): number {
  try { return Math.max(0, Number(localStorage.getItem(POS_KEY)) || 0); } catch { return 0; }
}
function writeSavedPos(sec: number): void {
  try { localStorage.setItem(POS_KEY, String(Math.max(0, Math.floor(sec)))); } catch { /* ignore */ }
}

/** High-frequency playback clock kept in its own store to avoid re-rendering the app. */
export const useClock = create<{ position: number; duration: number }>()(() => ({ position: 0, duration: 0 }));

interface PlayerState extends Q.QueueState {
  status: EngineState;
  volume: number;
  muted: boolean;
  playbackRate: number;
  sleepTimer: SleepTimer;
  radioLoading: boolean;
  contextLabel?: string;
  engineReady: boolean;

  current: () => Track | undefined;
  playTracks: (tracks: Track[], startIndex?: number, contextLabel?: string) => void;
  jumpTo: (index: number) => void;
  togglePlay: () => void;
  /** Silences the DJ before his song has started; false when he is not speaking. */
  cancelIntro: () => boolean;
  /** Loads the current song again where it is, after a setting changed its source. */
  reloadCurrent: (autoplay?: boolean) => void;
  next: (userInitiated?: boolean) => void;
  /** `skipRestart` goes to the previous song even part way into this one. */
  prev: (skipRestart?: boolean) => void;
  seek: (sec: number) => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  setPlaybackRate: (rate: number) => void;
  setSleepTimer: (mode: 'off' | 'track' | number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  playNext: (tracks: Track[]) => void;
  addToQueue: (tracks: Track[]) => void;
  removeAt: (i: number) => void;
  move: (from: number, to: number) => void;
  clearQueue: () => void;
  clearPriorityQueue: () => void;
  startRadio: (seed: Track) => Promise<void>;
  /** Plays `seed` now and fills the queue with similar tracks, regardless of autoplay/repeat settings. */
  playRadio: (seed: Track) => Promise<void>;
  /** internal */
  _onEngineState: (s: EngineState) => void;
  _onEngineError: (code: string) => void;
  _setReady: () => void;
}

// ── listening-time accounting (for history, stats & scrobbling) ────────────
let listenMs = 0;
let listenTrack: Track | undefined;
let listenStartedAt = 0;
let lastTick = 0;
const triedSources = new Map<string, Set<string>>();
const spotifyUriCache = new Map<string, string | null>();
const ytFallbackCache = new Map<string, string | null>();
const ytFallbackProvider = new YtMusicProvider();

function setBounded<K, V>(map: Map<K, V>, key: K, val: V, max: number) {
  if (map.size >= max && !map.has(key)) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, val);
}

function commitListen() {
  if (listenTrack) {
    const dur = (listenTrack.durationSec ?? useClock.getState().duration) * 1000;
    if (listenMs >= 30_000 || (dur > 0 && listenMs >= dur * 0.5 && listenMs >= 10_000)) {
      useLibrary.getState().addHistory(listenTrack, listenMs);
      scrobbleTrack(listenTrack, listenStartedAt || Date.now());
    }
  }
  listenMs = 0;
  listenTrack = undefined;
  listenStartedAt = 0;
}

/** Counts track changes; async lookups compare it to see whether they are still wanted. */
let loadGeneration = 0;
/** Counts replaced queues, so a slow radio lookup never lands in the next playlist. */
let queueGeneration = 0;
let radioGeneration = -1;
let consecutiveErrors = 0;
/** Songs in a row that SoundCloud did not have. */
let soundCloudMisses = 0;
/** A song SoundCloud lacks that is playing from its own source instead. */
let playingOriginal = '';
let autoSkipTimer: number | null = null;
const clearAutoSkip = () => {
  if (autoSkipTimer !== null) {
    window.clearTimeout(autoSkipTimer);
    autoSkipTimer = null;
  }
};

/** Should this track be swapped for its SoundCloud upload on a phone set to SoundCloud only? */
const prefersSoundCloud = (track: Track) =>
  (isMobileApp() ? soundCloudOnly() : eqNeedsSoundCloud()) &&
  (track.source.kind === 'youtube' || track.source.kind === 'spotify');

/** Linux cannot reach into the YouTube player, so there the equalizer still goes through SoundCloud. */
const eqNeedsSoundCloud = () => isLinux() && eqWanted();

/** Whether the Spotify app's own player would take this song. */
const spotifyPlaysIt = (track: Track) =>
  !isPlayStore && track.source.kind === 'spotify' && !!track.source.uri && isSpotifySignedIn() && useSettings.getState().provider === 'spotify';

/** A Spotify song the equalizer moves to YouTube, because Spotify's sound cannot be touched. */
const eqMovesToYouTube = (track: Track) => track.source.kind === 'spotify' && eqInYouTube();

/** Songs that are looked up when played, not handed to an engine as they are. */
const lookedUpOnPlay = (track: Track) => prefersSoundCloud(track) || eqMovesToYouTube(track);

/** A stand-in left over from when "SoundCloud only" was on. */
const staleStandIn = (track: Track) => {
  const original = originalTrack(track);
  return original !== track && !prefersSoundCloud(original);
};

export const usePlayer = create<PlayerState>()(
  persist(
    (set, get) => {
      const loadIndex = (index: number, autoplay = true, startSec = 0) => {
        commitListen();
        let track = get().queue[index];
        if (!track) return;
        if (staleStandIn(track)) {
          track = originalTrack(track);
          const q = get().queue.slice();
          q[index] = track;
          set({ queue: q });
        }
        const generation = ++loadGeneration;
        stopSpeaking();
        introCancelled = false;
        playingOriginal = '';
        const nextQueueState = Q.selectIndex(get(), index);
        writeSavedPos(startSec);
        set({ ...nextQueueState, status: 'loading' });
        useClock.setState({ position: startSec, duration: track.durationSec ?? 0 });
        listenTrack = track;
        listenStartedAt = Date.now();
        updateMediaSession(track);
        if (autoplay) scrobbleNowPlaying(track);

        const cue = autoplay ? trackIntro?.(track) : null;
        if (!cue) return start(track, index, autoplay, startSec, generation);
        engine.pause();
        speaking = cue;
        void cue.play().then(() => {
          if (speaking === cue) speaking = null;
          if (generation === loadGeneration) start(track, get().index, autoplay, startSec, generation);
        });
      };

      const start = (track: Track, index: number, autoplay: boolean, startSec: number, generation: number) => {
        if (!prefersSoundCloud(track)) {
          route(track, index, autoplay, startSec);
          return;
        }
        engine.pause();
        void findOnSoundCloud(track).then((source) => {
          if (generation !== loadGeneration) return;
          if (!source && (!document.hidden || !isMobileApp())) {
            // With the app on screen the song can still play from where it came from.
            playingOriginal = track.id;
            soundCloudMisses = 0;
            // On a computer the original just plays, without a word.
            if (isMobileApp()) useUi.getState().toast(translate(useSettings.getState().language, 'player.scFallback', { title: track.title }), 'info');
            route(track, get().index, autoplay, startSec);
            return;
          }
          if (!source) {
            skipWithoutSoundCloud(track, autoplay, source === null);
            return;
          }
          soundCloudMisses = 0;
          const q = get().queue.slice();
          q[get().index] = { ...track, source };
          set({ queue: q });
          route(q[get().index], get().index, autoplay, startSec);
        });
      };

      /** Moves on past a song SoundCloud lacks, so the music does not stop in the background. */
      const skipWithoutSoundCloud = (track: Track, autoplay: boolean, missing: boolean) => {
        const next = missing && autoplay && ++soundCloudMisses < 5 ? Q.nextIndex(get(), { userInitiated: true }) : null;
        const lang = useSettings.getState().language;
        const key = !missing ? 'player.scOffline' : next === null ? 'player.scMissing' : 'player.scSkipped';
        useUi.getState().toast(translate(lang, key, { title: track.title }), 'info');
        if (next !== null && next !== get().index) loadIndex(next);
        else set({ status: 'paused' });
      };

      /** A change made by hand crosses over too, just quicker. */
      const soften = () => {
        const seconds = useSettings.getState().crossfadeSec;
        if (!seconds || get().status !== 'playing' || isIos() || jamInterceptor) return;
        if (engine.canOverlap()) engine.handOff(Math.min(seconds, 2.5));
        else crossfader.arm();
      };

      const route = (track: Track, index: number, autoplay: boolean, startSec: number) => {
        const generation = loadGeneration;
        // Look the next song up now: iOS may suspend the app in the silence between two songs.
        const upcoming = get().queue[index + 1];
        if (upcoming && prefersSoundCloud(upcoming)) void findOnSoundCloud(upcoming);

        // Auto-fallback: if a Spotify track cannot be played directly (not signed in, missing URI, or
        // user is in YouTube mode), resolve and play the matching YouTube track seamlessly.
        if (track.source.kind === 'spotify' && (eqInYouTube() || !spotifyPlaysIt(track))) {
          const cachedYt = ytFallbackCache.get(track.id);
          if (cachedYt) {
            const ytSource = { kind: 'youtube' as const, videoId: cachedYt, pinSource: true };
            engine.load(ytSource, { autoplay, startSec });
            engine.setVolume(toEngineVolume(get().volume, ytSource.kind, useSettings.getState().volumeNormalization));
            engine.setPlaybackRate(get().playbackRate);
            void maybeExtendWithRadio();
            return;
          }
          if (cachedYt === undefined) {
            // Do not let the previous song play on while this one is looked up.
            engine.pause();
            void (async () => {
              try {
                const videoId = await findOnYouTube(track, ytFallbackProvider);
                setBounded(ytFallbackCache, track.id, videoId, 250);
                if (generation !== loadGeneration) return;
                if (videoId) {
                  const ytSource = { kind: 'youtube' as const, videoId, pinSource: true };
                  engine.load(ytSource, { autoplay, startSec });
                  engine.setVolume(toEngineVolume(get().volume, ytSource.kind, useSettings.getState().volumeNormalization));
                  engine.setPlaybackRate(get().playbackRate);
                  return;
                }
              } catch { /* fall through to error */ }
              if (generation !== loadGeneration) return;
              // Only the equalizer wanted it moved: better the song without it than no song.
              if (spotifyPlaysIt(track)) {
                playingOriginal = track.id;
                engine.load(track.source, { autoplay, startSec });
                engine.setVolume(toEngineVolume(get().volume, 'spotify', useSettings.getState().volumeNormalization));
              } else get()._onEngineError('not_found');
            })();
            void maybeExtendWithRadio();
            return;
          }
        }

        // Nothing on YouTube matched it, so it plays as it is, and play after pause must not look again.
        if (eqMovesToYouTube(track)) playingOriginal = track.id;

        // If Spotify provider is active and signed in, auto-resolve legacy YouTube playlist tracks to Spotify
        // unless the user explicitly pinned this track to its YouTube version (`pinSource: true`).
        if (track.source.kind === 'youtube' && !track.source.pinSource && useSettings.getState().provider === 'spotify' && isSpotifySignedIn() && !eqInYouTube()) {
          const cached = spotifyUriCache.get(track.id);
          if (cached) {
            const spSource = { kind: 'spotify' as const, uri: cached };
            const q = get().queue.slice();
            q[index] = { ...track, source: spSource };
            set({ queue: q });
            engine.load(spSource, { autoplay, startSec });
            engine.setVolume(toEngineVolume(get().volume, spSource.kind, useSettings.getState().volumeNormalization));
            void maybeExtendWithRadio();
            return;
          }
          if (cached === undefined) {
            engine.pause();
            void (async () => {
              try {
                const sp = getProvider({ id: 'spotify' });
                const qText = `${artistNames(track.artists)} ${track.title}`.trim();
                const hits = await sp.searchTracks(qText, 3);
                const hit = hits.find((h) => h.source.kind === 'spotify');
                const uri = hit && hit.source.kind === 'spotify' ? hit.source.uri : null;
                setBounded(spotifyUriCache, track.id, uri, 250);
                if (generation !== loadGeneration) return;
                if (uri) {
                  const spSource = { kind: 'spotify' as const, uri };
                  const q = get().queue.slice();
                  q[get().index] = { ...track, source: spSource };
                  set({ queue: q });
                  engine.load(spSource, { autoplay, startSec });
                  engine.setVolume(toEngineVolume(get().volume, spSource.kind, useSettings.getState().volumeNormalization));
                } else {
                  engine.load(track.source, { autoplay, startSec });
                  engine.setVolume(toEngineVolume(get().volume, track.source.kind, useSettings.getState().volumeNormalization));
                  engine.setPlaybackRate(get().playbackRate);
                }
              } catch {
                if (generation === loadGeneration) {
                  engine.load(track.source, { autoplay, startSec });
                  engine.setVolume(toEngineVolume(get().volume, track.source.kind, useSettings.getState().volumeNormalization));
                  engine.setPlaybackRate(get().playbackRate);
                }
              }
            })();
            void maybeExtendWithRadio();
            return;
          }
        }

        engine.load(track.source, { autoplay, startSec });
        engine.setVolume(toEngineVolume(get().volume, track.source.kind, useSettings.getState().volumeNormalization));
        engine.setPlaybackRate(get().playbackRate);
        void maybeExtendWithRadio();
      };

      const activeShuffleFn = (): Q.ShuffleFn | undefined => {
        if (useSettings.getState().shuffleMode === 'true') return undefined;
        const history = useLibrary.getState().history;
        return (tracks, current) => smartShuffleTracks(tracks, { history, currentTrack: current });
      };

      const maybeExtendWithRadio = async () => {
        const s = get();
        if (!useSettings.getState().autoplay || s.repeat !== 'off' || s.radioLoading) return;
        // The DJ fills his own queue.
        if (s.contextLabel === DJ_LABEL || s.queue.length === 0 || s.index < s.queue.length - 2) return;
        const seed = s.queue[s.index];
        if (seed && seed.source.kind !== 'local') await get().startRadio(seed);
      };

      return {
        ...Q.emptyQueue,
        status: 'idle',
        volume: 80,
        muted: false,
        playbackRate: 1,
        sleepTimer: { mode: 'off' },
        radioLoading: false,
        engineReady: false,

        current: () => get().queue[get().index],

        playTracks: (tracks, startIndex = 0, contextLabel) => {
          if (!tracks.length) return;
          consecutiveErrors = 0;
          soundCloudMisses = 0;
          clearAutoSkip();
          if (jamInterceptor?.onPlayTracks?.(tracks, startIndex)) return;
          queueGeneration++;
          const chosen = tracks[Math.min(Math.max(startIndex, 0), tracks.length - 1)]!;
          tracks = tracks.filter((t) => t === chosen || !isBlocked(t));
          startIndex = tracks.indexOf(chosen);
          set({ ...Q.setQueue(get(), tracks, startIndex, undefined, activeShuffleFn()), contextLabel });
          soften();
          loadIndex(get().index);
        },
        jumpTo: (index) => { consecutiveErrors = 0; soundCloudMisses = 0; clearAutoSkip(); soften(); loadIndex(index); },
        reloadCurrent: (autoplay = true) => {
          soundCloudMisses = 0;
          loadIndex(get().index, autoplay, useClock.getState().position);
        },
        togglePlay: () => {
          consecutiveErrors = 0;
          clearAutoSkip();
          if (jamInterceptor?.onTogglePlay?.()) return;
          const s = get();
          if (!s.current()) return;
          if (get().cancelIntro()) return;
          if (introCancelled) {
            loadIndex(s.index, true, 0);
            return;
          }
          if (s.status === 'playing' || s.status === 'buffering') {
            stopFades();
            engine.pause();
          }
          // A song still waiting for its SoundCloud upload is not in any engine yet.
          else if (s.status === 'idle' || s.status === 'ended' || staleStandIn(s.current()!) || (s.current()!.id !== playingOriginal &&
            (prefersSoundCloud(s.current()!) || (eqMovesToYouTube(s.current()!) && useLoadedEngine.getState().kind !== 'youtube')))) {
            soundCloudMisses = 0;
            loadIndex(s.index, true, s.status === 'ended' ? 0 : readSavedPos());
          }
          else engine.play();
        },
        cancelIntro: () => {
          if (!stopSpeaking()) return false;
          loadGeneration++;
          introCancelled = true;
          set({ status: 'paused' });
          return true;
        },
        next: (userInitiated = true) => {
          if (userInitiated) {
            consecutiveErrors = 0;
            clearAutoSkip();
          }
          if (userInitiated && jamInterceptor?.onNext?.(userInitiated)) return;
          let i = Q.nextIndex(get(), { userInitiated });
          // Pass over anything blocked since it was queued.
          for (let n = 0; i !== null && i !== get().index && n < get().queue.length && isBlocked(get().queue[i]!); n++) {
            i = Q.nextIndex({ ...get(), index: i }, { userInitiated: true });
          }
          if (i === null) {
            engine.pause();
            writeSavedPos(0);
            set({ status: 'ended' });
            commitListen();
            return;
          }
          if (i === get().index) {
            const cur = get().current();
            commitListen();
            if (cur) {
              listenTrack = cur;
              listenStartedAt = Date.now();
              scrobbleNowPlaying(cur);
            }
            writeSavedPos(0);
            useClock.setState({ position: 0 });
            engine.seek(0);
            engine.play();
            return;
          }
          if (userInitiated) soften();
          loadIndex(i);
        },
        prev: (skipRestart = false) => {
          if (jamInterceptor?.onPrev?.()) return;
          const r = Q.prevIndex(get(), skipRestart ? 0 : useClock.getState().position);
          if (r === 'restart') engine.seek(0);
          else {
            soften();
            loadIndex(r);
          }
        },
        seek: (sec) => {
          if (jamInterceptor?.onSeek?.(sec)) return;
          engine.seek(sec);
          useClock.setState({ position: sec });
          writeSavedPos(sec);
        },
        setVolume: (v) => {
          const volume = Math.max(0, Math.min(100, Math.round(v)));
          const cur = get();
          const nextMuted = volume === 0 ? cur.muted : false;
          if (volume === cur.volume && nextMuted === cur.muted) return;
          engine.setVolume(toEngineVolume(volume, cur.current()?.source.kind, useSettings.getState().volumeNormalization));
          if (cur.muted && volume > 0) engine.setMuted(false);
          set({ volume, muted: nextMuted });
        },
        toggleMute: () => {
          const muted = !get().muted;
          engine.setMuted(muted);
          set({ muted });
        },
        setPlaybackRate: (rate) => {
          const clamped = Math.max(0.25, Math.min(2, rate));
          engine.setPlaybackRate(clamped);
          set({ playbackRate: clamped });
        },
        setSleepTimer: (mode) => {
          const lang = useSettings.getState().language;
          const toast = useUi.getState().toast;
          if (mode === 'off') {
            set({ sleepTimer: { mode: 'off' } });
            toast(translate(lang, 'player.sleepSet', { label: translate(lang, 'player.sleepOff') }));
          } else if (mode === 'track') {
            set({ sleepTimer: { mode: 'track' } });
            toast(translate(lang, 'player.sleepSet', { label: translate(lang, 'player.sleepEndOfTrack') }));
          } else {
            const endsAt = Date.now() + mode * 60_000;
            set({ sleepTimer: { mode: 'time', endsAt } });
            toast(translate(lang, 'player.sleepSet', { label: translate(lang, 'player.sleepMinutes', { n: mode }) }));
          }
        },
        toggleShuffle: () => set(Q.toggleShuffle(get(), undefined, activeShuffleFn())),
        cycleRepeat: () => set({ repeat: Q.cycleRepeat(get().repeat) }),
        playNext: (tracks) => {
          const wasEmpty = get().index < 0;
          set(Q.insertNext(get(), tracks));
          if (wasEmpty) loadIndex(0);
        },
        addToQueue: (tracks) => {
          const wasEmpty = get().index < 0;
          set(Q.enqueue(get(), tracks));
          if (wasEmpty) loadIndex(0);
        },
        removeAt: (i) => set(Q.removeAt(get(), i)),
        move: (from, to) => set(Q.move(get(), from, to)),
        clearQueue: () => {
          const cur = get().current();
          set({ queue: cur ? [cur] : [], originalQueue: null, index: cur ? 0 : -1, priorityCount: 0 });
        },
        clearPriorityQueue: () => set(Q.clearPriority(get())),
        playRadio: async (seed) => {
          if (get().repeat === 'one') set({ repeat: 'off' });
          get().playTracks([seed], 0, seed.title);
          await get().startRadio(seed);
        },
        startRadio: async (seed) => {
          const provider = currentProvider();
          const generation = queueGeneration;
          // A lookup for a queue that has since been replaced does not block a new one.
          if (!provider.getRadio || (get().radioLoading && radioGeneration === generation)) return;
          radioGeneration = generation;
          set({ radioLoading: true });
          try {
            const tracks = await provider.getRadio(seed);
            if (generation !== queueGeneration) return;
            const inQueue = new Set(get().queue.map((t) => t.externalId));
            const fresh = tracks.filter((t) => !inQueue.has(t.externalId) && !isBlocked(t));
            if (get().index < 0) get().playTracks([seed, ...fresh], 0);
            else set(Q.append(get(), fresh));
          } catch (err) {
            console.warn('[larpify] radio failed', err);
          } finally {
            if (radioGeneration === generation) set({ radioLoading: false });
          }
        },

        _setReady: () => {
          set({ engineReady: true });
          const cur = get().current();
          engine.setVolume(toEngineVolume(get().volume, cur?.source.kind, useSettings.getState().volumeNormalization));
          engine.setMuted(get().muted);
          engine.setPlaybackRate(get().playbackRate);
          // In Spotify mode a YouTube-sourced track is resolved to Spotify on play (loadIndex);
          // cueing it in the YouTube iframe here would pop up the video card for nothing.
          const resolvesToSpotify =
            cur?.source.kind === 'youtube' &&
            !cur.source.pinSource &&
            useSettings.getState().provider === 'spotify' &&
            isSpotifySignedIn() &&
            !eqInYouTube();
          if (cur && !resolvesToSpotify && get().status === 'idle') {
            const startSec = readSavedPos();
            listenTrack = cur;
            useClock.setState({ position: startSec, duration: cur.durationSec ?? 0 });
            // Left unloaded when SoundCloud replaces it: pressing play looks it up.
            if (!lookedUpOnPlay(cur) && !staleStandIn(cur)) engine.load(cur.source, { autoplay: false, startSec });
            updateMediaSession(cur);
          }
        },
        _onEngineState: (status) => {
          if (speaking) return;
          set({ status });
          const activeOnMobile = isMobileApp() && (status === 'playing' || status === 'loading' || status === 'buffering');
          syncBackgroundAudio(activeOnMobile);
          if ('mediaSession' in navigator) {
            navigator.mediaSession.playbackState = status === 'playing' || activeOnMobile ? 'playing' : 'paused';
          }
          if (status === 'playing') {
            crossfader.started(useSettings.getState().crossfadeSec);
            consecutiveErrors = 0;
            clearAutoSkip();
            const d = engine.duration();
            if (d > 0) useClock.setState({ duration: d });
          }
          if (status === 'paused') {
            const pos = engine.currentTime();
            if (pos > 0) writeSavedPos(pos);
          }
          if (status === 'ended') {
            if (get().sleepTimer.mode === 'track') {
              writeSavedPos(0);
              set({ sleepTimer: { mode: 'off' } });
              commitListen();
              const lang = useSettings.getState().language;
              useUi.getState().toast(translate(lang, 'player.sleepTriggered'));
              return;
            }
            get().next(false);
          }
        },
        _onEngineError: (code) => {
          const track = get().current();
          if (!track) return;
          const lang = useSettings.getState().language;
          const toast = useUi.getState().toast;
          const scheduleSkip = (failedId: string) => {
            consecutiveErrors++;
            if (consecutiveErrors >= 3) {
              // Circuit breaker: stop skipping instead of storming through the entire playlist.
              clearAutoSkip();
              engine.pause();
              set({ status: 'paused' });
              return;
            }
            clearAutoSkip();
            autoSkipTimer = window.setTimeout(() => {
              autoSkipTimer = null;
              if (get().current()?.id === failedId) get().next(false);
            }, 450);
          };

          // A Spotify song playing from its YouTube match: the error is YouTube's, and says
          // nothing about the Spotify account.
          if (spotifyPlaysIt(track) && useLoadedEngine.getState().kind === 'youtube' && ytFallbackCache.get(track.id)) {
            // The YouTube copy would not play; the original still can.
            ytFallbackCache.set(track.id, null);
            loadIndex(get().index);
          } else if (track.source.kind === 'spotify' && useLoadedEngine.getState().kind === 'youtube') {
            toast(translate(lang, 'player.skipped', { title: track.title }), 'error');
            scheduleSkip(track.id);
          } else if (track.source.kind === 'youtube' && (code === 'embed_blocked' || (isMobileApp() && (code === 'not_found' || code === 'html5')))) {
            void tryYoutubeMobileOrAlt(track);
          } else if (code === 'embed_blocked' && track.source.kind === 'spotify') {
            clearAutoSkip();
            rememberNoSpotifyPremium();
            if (prefersSoundCloud(track)) {
              loadIndex(get().index);
              return;
            }
            engine.pause();
            set({ status: 'paused' });
            toast(translate(lang, 'settings.spotifyPremiumRequired'), 'error');
          } else if (track.source.kind === 'spotify' && !ytFallbackCache.has(track.id)) {
            void trySpotifyToYoutube(track);
          } else {
            toast(translate(lang, 'player.skipped', { title: track.title }), 'error');
            scheduleSkip(track.id);
          }

          async function trySpotifyToYoutube(t: Track) {
            const generation = loadGeneration;
            try {
              const videoId = await findOnYouTube(t, ytFallbackProvider);
              setBounded(ytFallbackCache, t.id, videoId, 250);
              if (generation !== loadGeneration) return;
              if (videoId) {
                const ytSource = { kind: 'youtube' as const, videoId, pinSource: true };
                engine.load(ytSource, { autoplay: true });
                engine.setVolume(toEngineVolume(get().volume, ytSource.kind, useSettings.getState().volumeNormalization));
                engine.setPlaybackRate(get().playbackRate);
                return;
              }
            } catch { /* fall through to skip */ }
            if (get().current()?.id === t.id) {
              toast(translate(lang, 'player.skipped', { title: t.title }), 'error');
              scheduleSkip(t.id);
            }
          }

          async function tryYoutubeMobileOrAlt(t: Track) {
            if (t.source.kind !== 'youtube') return;
            const generation = loadGeneration;
            const tried = triedSources.get(t.id) ?? new Set([t.source.videoId]);
            const inPlayer = !!useLoadedEngine.getState().embed;
            const ownPlayer = () => {
              if (t.source.kind !== 'youtube') return;
              const source = { ...t.source, embed: true };
              engine.load(source, { autoplay: true, startSec: useClock.getState().position });
              engine.setVolume(toEngineVolume(get().volume, source.kind, useSettings.getState().volumeNormalization));
              toast(translate(lang, 'player.ytEmbed'), 'info');
            };
            // Android: when the plain sound is refused, YouTube's own player still has the very
            // same song. It needs the screen, so with the screen off SoundCloud goes first.
            if (isAndroid() && !inPlayer && !document.hidden) return ownPlayer();
            // On mobile, try SoundCloud (plays in the background), then other YouTube uploads.
            if (isMobileApp() && !tried.has('__sc__')) {
              tried.add('__sc__');
              setBounded(triedSources, t.id, tried, 100);
              try {
                const scSource = await findOnSoundCloud(t);
                if (generation !== loadGeneration) return;
                if (scSource) {
                  engine.load(scSource, { autoplay: true, startSec: useClock.getState().position });
                  engine.setVolume(toEngineVolume(get().volume, scSource.kind, useSettings.getState().volumeNormalization));
                  engine.setPlaybackRate(get().playbackRate);
                  return;
                }
              } catch { /* fall through to YouTube */ }
            }
            // Screen off and not on SoundCloud: it starts as soon as the screen is back.
            if (isAndroid() && !inPlayer) return ownPlayer();
            await tryAlternative(t);
          }

          async function tryAlternative(t: Track) {
            if (t.source.kind !== 'youtube') return;
            const generation = loadGeneration;
            const provider = currentProvider();
            const ytProvider = provider instanceof YtMusicProvider ? provider : ytFallbackProvider;
            const tried = triedSources.get(t.id) ?? new Set([t.source.videoId]);
            tried.add(t.source.videoId);
            setBounded(triedSources, t.id, tried, 100);
            const ytTries = [...tried].filter((x) => x !== '__sc__').length;
            if (ytTries <= 4) {
              if (!isMobileApp() && ytTries === 1) toast(translate(lang, 'player.embedBlocked'));
              try {
                const base = `${artistNames(t.artists)} ${t.title}`.trim();
                // On mobile (or after the first retry), prefer lyric/audio uploads which are rarely 18+ age-gated.
                const queries = isMobileApp() || ytTries >= 2 ? [`${base} lyrics`, `${base} audio`, base] : [base, `${base} lyrics`];
                for (const q of queries) {
                  const alts = await ytProvider.searchVideos(q);
                  const alt = alts.find((a) => a.source.kind === 'youtube' && !tried.has(a.source.videoId));
                  if (generation !== loadGeneration) return;
                  if (alt) {
                    const queue = get().queue.slice();
                    queue[get().index] = { ...t, source: alt.source };
                    set({ queue });
                    engine.load(alt.source, { autoplay: true });
                    return;
                  }
                }
              } catch { /* fall through to skip */ }
            }
            // Phones show what refused, so a screenshot is enough to find the cause.
            const why = isMobileApp() ? ` [${code}${useLoadedEngine.getState().embed ? ', yt-player' : ''}]` : '';
            toast(translate(lang, 'player.skipped', { title: t.title }) + why, 'error');
            scheduleSkip(t.id);
          }
        },
      };
    },
    {
      name: 'larpify.player',
      version: 2,
      storage: idbStorage(),
      partialize: (s) => {
        // Persist at most a 400-track window around `index` and skip `originalQueue`
        // so playing a 4,000+ track Liked list never serializes ~15 MB of duplicate JSON on every track change.
        const MAX_PERSIST_QUEUE = 400;
        let persistedQueue = s.queue;
        let persistedIndex = s.index;
        if (s.queue.length > MAX_PERSIST_QUEUE) {
          const cur = Math.max(0, Math.min(s.index, s.queue.length - 1));
          const start = Math.max(0, Math.min(cur - 50, s.queue.length - MAX_PERSIST_QUEUE));
          persistedQueue = s.queue.slice(start, start + MAX_PERSIST_QUEUE);
          persistedIndex = cur - start;
        }
        return {
          queue: persistedQueue,
          originalQueue: null,
          index: persistedIndex,
          priorityCount: s.priorityCount,
          shuffle: s.shuffle,
          repeat: s.repeat,
          volume: s.volume,
          muted: s.muted,
          playbackRate: s.playbackRate,
          contextLabel: s.contextLabel,
        };
      },
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        if (state.queue.length === 0) state.index = -1;
        else if (state.index >= state.queue.length) state.index = state.queue.length - 1;
        if (typeof state.priorityCount !== 'number') state.priorityCount = 0;
        // If engine already became ready before async IDB rehydration finished, cue current track.
        if (state.engineReady) {
          engine.setVolume(toEngineVolume(state.volume));
          engine.setMuted(state.muted);
          engine.setPlaybackRate(state.playbackRate);
          const cur = state.queue[state.index];
          if (cur) {
            const startSec = readSavedPos();
            listenTrack = cur;
            useClock.setState({ position: startSec, duration: cur.durationSec ?? 0 });
            // Left unloaded when SoundCloud replaces it: pressing play looks it up.
            if (!lookedUpOnPlay(cur) && !staleStandIn(cur)) engine.load(cur.source, { autoplay: false, startSec });
            updateMediaSession(cur);
          }
        }
      },
    },
  ),
);

const crossfader = createCrossfader({
  mayFade: () => {
    const s = usePlayer.getState();
    // iPhone ignores volume, and a Jam has to stay in step.
    return s.status === 'playing' && !isIos() && !jamInterceptor && s.repeat !== 'one' &&
      s.sleepTimer.mode !== 'track' && Q.nextIndex(s, { userInitiated: false }) !== null;
  },
  position: () => engine.currentTime(),
  duration: () => engine.duration() || useClock.getState().duration,
  canOverlap: () => engine.canOverlap(),
  prepare: () => {
    const s = usePlayer.getState();
    const i = Q.nextIndex(s, { userInitiated: false });
    if (i !== null) engine.prefetch(s.queue[i]!.source);
  },
  overlap: (seconds) => {
    engine.handOff(seconds);
    usePlayer.getState().next(false);
  },
  advance: () => usePlayer.getState().next(false),
  setGain: (factor) => {
    const s = usePlayer.getState();
    const volume = toEngineVolume(s.volume, s.current()?.source.kind, useSettings.getState().volumeNormalization);
    engine.setVolume(Math.round(volume * factor));
  },
});

/** Polls the engine for position, checks sleep timer, and accumulates listening time. */
export function startClock(): () => void {
  engine.setEvents({
    onReady: () => usePlayer.getState()._setReady(),
    onElsewhere: () => useUi.getState().toast(translate(useSettings.getState().language, 'player.elsewhere'), 'info'),
    onState: (s) => usePlayer.getState()._onEngineState(s),
    onError: (e) => usePlayer.getState()._onEngineError(e.code),
  });
  lastTick = performance.now();
  let lastSavedTick = 0;
  let lastMediaSync = 0;
  let endStallTrackId = '';
  let endStallSince = 0;
  let endStallLastPos = -1;
  let timer: number | null = null;
  let currentInterval = 0;

  const tick = () => {
    const nowT = performance.now();
    const dt = nowT - lastTick;
    lastTick = nowT;
    const { status, sleepTimer, playbackRate } = usePlayer.getState();

    if (sleepTimer.mode === 'time' && Date.now() >= sleepTimer.endsAt) {
      const pos = engine.currentTime();
      if (pos > 0) writeSavedPos(pos);
      usePlayer.getState().cancelIntro();
      stopFades();
      engine.pause();
      commitListen();
      usePlayer.setState({ sleepTimer: { mode: 'off' } });
      const lang = useSettings.getState().language;
      useUi.getState().toast(translate(lang, 'player.sleepTriggered'));
      syncTimer();
      return;
    }

    if (status !== 'playing') {
      endStallTrackId = '';
      endStallSince = 0;
      endStallLastPos = -1;
      syncTimer();
      return;
    }
    if (dt < 5000) listenMs += dt;
    crossfader.tick(useSettings.getState().crossfadeSec);
    const position = engine.currentTime();
    const duration = engine.duration() || useClock.getState().duration;
    // Universal end-of-track stall guard: if any engine (Spotify, YouTube, SoundCloud HLS,
    // Bandcamp, Local) freezes on the last ~1.2s without emitting `ended`, advance after 2s.
    const curTrack = usePlayer.getState().current();
    if (curTrack && duration > 5 && position >= duration - 1.2) {
      if (endStallTrackId !== curTrack.id || Math.abs(position - endStallLastPos) >= 0.05) {
        endStallTrackId = curTrack.id;
        endStallSince = nowT;
        endStallLastPos = position;
      } else if (nowT - endStallSince >= 2000) {
        endStallTrackId = '';
        endStallSince = 0;
        endStallLastPos = -1;
        usePlayer.getState()._onEngineState('ended');
        return;
      }
    } else {
      endStallTrackId = '';
      endStallSince = 0;
      endStallLastPos = -1;
    }
    // Skip React clock store updates while window is hidden/minimized (re-synced immediately on focus).
    if (!document.hidden) {
      const prevClock = useClock.getState();
      if (Math.abs(position - prevClock.position) >= 0.05 || duration !== prevClock.duration) {
        useClock.setState({ position, duration });
      }
    }
    if (nowT - lastSavedTick > 5000 && position > 0) {
      lastSavedTick = nowT;
      writeSavedPos(position);
    }
    // Windows SMTC extrapolates playback position automatically — syncing every 5s avoids 4 Hz IPC.
    if (nowT - lastMediaSync > 5000 && 'mediaSession' in navigator && duration > 0 && position <= duration) {
      lastMediaSync = nowT;
      try {
        navigator.mediaSession.setPositionState({ duration, position, playbackRate });
      } catch { /* not supported */ }
    }
  };

  const desiredInterval = (): number => {
    const { status, sleepTimer } = usePlayer.getState();
    if (status === 'playing') return document.hidden ? 3000 : 500;
    if (sleepTimer.mode === 'time') return 3000;
    return 0; // Completely idle when paused & no sleep timer: 0% CPU.
  };

  const syncTimer = () => {
    const want = desiredInterval();
    if (want === currentInterval) return;
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
    currentInterval = want;
    if (want > 0) {
      lastTick = performance.now();
      timer = window.setInterval(tick, want);
    }
  };

  const unsub = usePlayer.subscribe((s, prev) => {
    if (s.status !== prev.status || s.sleepTimer !== prev.sleepTimer) {
      if (s.status !== prev.status) {
        syncBackgroundAudio(s.status === 'playing' || s.status === 'loading' || s.status === 'buffering');
      }
      if (s.status === 'playing' && prev.status !== 'playing') {
        lastMediaSync = 0;
        lastTick = performance.now();
      }
      syncTimer();
    }
  });
  const onVis = () => {
    syncTimer();
    if (!document.hidden && usePlayer.getState().status === 'playing') tick();
  };
  const flush = () => {
    const pos = engine.currentTime();
    if (pos > 0) writeSavedPos(pos);
    commitListen();
  };

  syncTimer();
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('beforeunload', flush);
  return () => {
    if (timer !== null) window.clearInterval(timer);
    unsub();
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('beforeunload', flush);
  };
}

function updateMediaSession(track: Track) {
  if (!('mediaSession' in navigator)) return;
  const art = artworkUrl(track.artwork, 512);
  navigator.mediaSession.metadata = new MediaMetadata({
    title: track.title,
    artist: artistNames(track.artists),
    album: track.album?.name ?? 'Larpify',
    artwork: art ? [{ src: art, sizes: '512x512' }] : [],
  });
}

export function registerMediaKeys() {
  if (!('mediaSession' in navigator)) return;
  const p = () => usePlayer.getState();
  const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
    ['play', () => {
      const s = p();
      if (s.current() && s.status !== 'playing' && s.status !== 'buffering') s.togglePlay();
    }],
    ['pause', () => { stopFades(); if (!p().cancelIntro()) engine.pause(); }],
    ['nexttrack', () => p().next(true)],
    ['previoustrack', () => p().prev()],
    ['seekto', (d) => d.seekTime != null && p().seek(d.seekTime)],
  ];
  for (const [a, h] of handlers) {
    try {
      navigator.mediaSession.setActionHandler(a, h);
    } catch { /* unsupported action */ }
  }
}


// Re-apply normalized engine volume immediately when the user toggles Volume Normalization in Settings.
useSettings.subscribe((s, prev) => {
  if (s.volumeNormalization !== prev.volumeNormalization) {
    const p = usePlayer.getState();
    engine.setVolume(toEngineVolume(p.volume, p.current()?.source.kind, s.volumeNormalization));
  }
});
