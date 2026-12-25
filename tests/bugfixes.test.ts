import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlaybackSource, Track } from '@/core/types';
import type { EngineState } from '@/player/engine';

const mocks = vi.hoisted(() => ({ radio: vi.fn(), stream: vi.fn() }));
vi.mock('@/services/provider', async (original) => ({
  ...(await original<object>()),
  currentProvider: () => ({ getRadio: mocks.radio }),
}));
vi.mock('@/lib/platform', async (original) => ({ ...(await original<object>()), isTauri: () => true }));
vi.mock('@/services/bandcamp', async (original) => ({ ...(await original<object>()), resolveBandcampStream: mocks.stream }));

import * as Q from '@/lib/queue';
import { BandcampEngine } from '@/player/bandcampEngine';
import { useLoadedEngine } from '@/player/multiEngine';
import { SpotifyEngine } from '@/player/spotifyEngine';
import { engine, usePlayer } from '@/player/store';
import { useLibrary, type SyncOp } from '@/stores/library';
import { useSettings } from '@/stores/settings';
import { track } from './fixtures';

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('clearing the added songs while shuffled', () => {
  it('does not bring them back when shuffle is turned off', () => {
    let state: Q.QueueState = Q.setQueue(Q.emptyQueue, [track('a'), track('b'), track('c')], 0);
    state = Q.toggleShuffle(state, () => 0.5);
    state = Q.enqueue(state, [track('added'), track('b')]);
    state = Q.clearPriority(state);
    state = Q.toggleShuffle(state);
    expect(state.queue.map((t) => t.externalId)).toEqual(['a', 'b', 'c']);
  });
});

describe('player', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    vi.spyOn(engine, 'load').mockImplementation(() => {});
    vi.spyOn(engine, 'pause').mockImplementation(() => {});
    useSettings.setState({ autoplay: false, provider: 'ytmusic' });
    mocks.radio.mockReset();
  });

  it('does not blame the Spotify account when the YouTube match of a Spotify song fails', () => {
    const song = track('s', { source: { kind: 'spotify', uri: 'spotify:track:s' } as PlaybackSource });
    usePlayer.setState({ queue: [song], index: 0, status: 'loading' });
    useLoadedEngine.setState({ kind: 'youtube' });
    usePlayer.getState()._onEngineError('embed_blocked');
    expect(localStorage.getItem('larpify.spotifyNoPremium')).toBeNull();
  });

  it('drops radio songs that arrive after another playlist was started', async () => {
    let answer!: (tracks: Track[]) => void;
    mocks.radio.mockImplementationOnce(() => new Promise<Track[]>((r) => (answer = r)));
    usePlayer.getState().playTracks([track('old')]);
    const lookup = usePlayer.getState().startRadio(track('old'));
    usePlayer.getState().playTracks([track('new')]);
    answer([track('stale')]);
    await lookup;
    await flush();
    expect(usePlayer.getState().queue.map((t) => t.externalId)).toEqual(['new']);
    expect(usePlayer.getState().radioLoading).toBe(false);
  });
});

describe('sync outbox', () => {
  it('keeps a change made while the older ones were being sent', () => {
    const upsert = (playlistId: string, at: string): SyncOp => ({ kind: 'playlist_upsert', playlistId, at });
    const first = upsert('p', '1');
    const second = upsert('q', '2');
    const newer = upsert('p', '3');
    useLibrary.setState({ outbox: [second, newer] });
    useLibrary.getState().drainOutbox([first, second]);
    expect(useLibrary.getState().outbox).toEqual([newer]);
  });
});

describe('streamed song still being looked up', () => {
  const source: PlaybackSource = { kind: 'bandcamp', pageUrl: 'https://a.bandcamp.com/track/x', trackId: '1' };
  let play: ReturnType<typeof vi.fn>;
  let states: EngineState[];
  let player: BandcampEngine;
  let answer: (url: string) => void;

  beforeEach(async () => {
    play = vi.fn(async () => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play as () => Promise<void>);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    mocks.stream.mockImplementation(() => new Promise<string>((r) => (answer = r)));
    states = [];
    player = new BandcampEngine();
    await player.mount(document.body, { onState: (s) => states.push(s), onError: () => {}, onReady: () => {} });
  });
  afterEach(() => vi.restoreAllMocks());

  it('does not restart the previous song when play is pressed', async () => {
    player.load(source, { autoplay: true });
    answer('https://cdn.example/one.mp3');
    await flush();
    play.mockClear();
    player.load(source, { autoplay: true });
    player.play();
    expect(play).not.toHaveBeenCalled();
    answer('https://cdn.example/two.mp3');
    await flush();
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('stays paused when pause is pressed before it arrives', async () => {
    player.load(source, { autoplay: true });
    player.pause();
    answer('https://cdn.example/one.mp3');
    await flush();
    expect(play).not.toHaveBeenCalled();
    expect(states.at(-1)).toBe('paused');
  });
});

describe('Spotify paused from somewhere else', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] }));
  afterEach(() => vi.useRealTimers());

  it('is resumed twice on one song, then left paused', async () => {
    let paused = true;
    let position = 60_000;
    const resume = vi.fn(async () => { paused = false; });
    const states: EngineState[] = [];
    const player = new SpotifyEngine();
    void player.mount(document.body, { onState: (s) => states.push(s), onError: () => {}, onReady: () => {} });
    Object.assign(player as unknown as Record<string, unknown>, {
      ready: true, wantsPlay: true, lastTrackUri: 'spotify:track:abc', startUri: vi.fn(async () => {}),
      player: { getCurrentState: async () => ({ paused, position: (position += 4_000), duration: 600_000 }), resume },
    });
    vi.advanceTimersByTime(20_000);
    for (let round = 0; round < 3; round++) {
      paused = true;
      await player.tick();
      vi.advanceTimersByTime(20_000);
      await player.tick();
      await player.tick();
    }
    expect(resume).toHaveBeenCalledTimes(2);
    expect(states.at(-1)).toBe('paused');
  });
});
