import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpotifyEngine } from '../src/player/spotifyEngine';
import { getSpotifyAccessToken } from '../src/services/spotifyAuth';
import type { EngineState } from '../src/player/engine';

const URI = 'spotify:track:abc';
const playing = { paused: false, position: 60_000, duration: 180_000, track_window: { current_track: { uri: URI }, previous_tracks: [] } };

function setup(getCurrentState: () => unknown) {
  const e = new SpotifyEngine();
  const states: EngineState[] = [];
  const onElsewhere = vi.fn();
  const onError = vi.fn();
  void e.mount(document.body, { onState: (s) => states.push(s), onError, onReady: () => {}, onElsewhere });
  const startUri = vi.fn(async () => {});
  const resume = vi.fn();
  Object.assign(e as unknown as Record<string, unknown>, {
    ready: true, wantsPlay: true, lastTrackUri: URI, startUri,
    player: { getCurrentState: vi.fn(async () => getCurrentState()), resume, pause: vi.fn() },
  });
  return { e, states, onElsewhere, onError, startUri, resume };
}

describe('Spotify stopping by itself', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] }));
  afterEach(() => vi.useRealTimers());

  it('restarts a broken song once where it was, then reports the error', () => {
    const { e, startUri, onError } = setup(() => playing);
    e.handleState(playing);
    vi.advanceTimersByTime(5_000);
    e.recover();
    expect(startUri).toHaveBeenCalledWith(URI, true, 65);
    e.recover();
    expect(startUri).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith({ code: 'unknown' });
  });

  it('shows a pause when another device takes over, and play takes it back from there', async () => {
    const { e, states, onElsewhere, startUri, resume } = setup(() => null);
    e.handleState(playing);
    vi.advanceTimersByTime(10_000);
    e.handleState(null);
    await vi.advanceTimersByTimeAsync(1_600);
    expect(states.at(-1)).toBe('paused');
    expect(onElsewhere).toHaveBeenCalledTimes(1);
    e.play();
    expect(resume).not.toHaveBeenCalled();
    expect(startUri).toHaveBeenCalledWith(URI, true, expect.closeTo(71.5, 0));
  });

  it('ignores a missing state that was only momentary', async () => {
    const { e, states, onElsewhere } = setup(() => playing);
    e.handleState(playing);
    vi.advanceTimersByTime(10_000);
    e.handleState(null);
    await vi.advanceTimersByTimeAsync(1_600);
    expect(onElsewhere).not.toHaveBeenCalled();
    expect(states.at(-1)).toBe('playing');
  });

  it('recovers when Spotify returns 204 OK but SDK misses player_state_changed or stays paused', async () => {
    const { e, states, resume } = setup(() => ({ ...playing, paused: true }));
    Object.assign(e as unknown as Record<string, unknown>, { loadSeq: 1, paused: true });
    await (e as unknown as { verify: (seq: number, isFinal?: boolean) => Promise<void> }).verify(1, false);
    expect(resume).toHaveBeenCalledTimes(1);

    // If SDK is actually playing but never emitted player_state_changed, verify syncs playing state.
    Object.assign(e as unknown as Record<string, unknown>, {
      player: { getCurrentState: vi.fn(async () => playing), resume, pause: vi.fn() },
    });
    await (e as unknown as { verify: (seq: number, isFinal?: boolean) => Promise<void> }).verify(1, false);
    expect(states.at(-1)).toBe('playing');
  });
});

describe('Spotify token refresh', () => {
  it('refreshes once for requests made at the same time', async () => {
    localStorage.setItem('larpify.spotify.sdk.auth', JSON.stringify({ accessToken: 'old', refreshToken: 'r', exp: 0, clientId: 'c' }));
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ access_token: 'new', refresh_token: 'r2', expires_in: 3600 })));
    expect(await Promise.all([getSpotifyAccessToken(), getSpotifyAccessToken()])).toEqual(['new', 'new']);
    expect(fetch).toHaveBeenCalledTimes(1);
    fetch.mockRestore();
    localStorage.clear();
  });
});

describe('Spotify stopping mid-song without being asked', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] }));
  afterEach(() => vi.useRealTimers());

  it('nudges a song that paused by itself, then restarts it where it stopped', async () => {
    const stopped = { ...playing, paused: true, position: 90_000 };
    const { e, startUri, resume } = setup(() => stopped);
    vi.advanceTimersByTime(20_000);
    await e.tick();
    expect(resume).toHaveBeenCalledTimes(1);
    expect(startUri).not.toHaveBeenCalled();
    vi.advanceTimersByTime(20_000);
    await e.tick();
    expect(startUri).toHaveBeenCalledWith(URI, true, 90);
  });

  it('restarts a song that says playing but no longer moves', async () => {
    const frozen = { ...playing, position: 70_000 };
    const { e, startUri } = setup(() => frozen);
    vi.advanceTimersByTime(20_000);
    for (let i = 0; i < 5; i++) await e.tick();
    expect(startUri).toHaveBeenCalledWith(URI, true, 70);
  });

  it('leaves a song that is moving, one paused by the user, and a normal end alone', async () => {
    let pos = 10_000;
    const { e, startUri, resume } = setup(() => ({ ...playing, position: (pos += 4_000) }));
    vi.advanceTimersByTime(20_000);
    await e.tick();
    await e.tick();
    await e.tick();
    expect(resume).not.toHaveBeenCalled();
    expect(startUri).not.toHaveBeenCalled();
    e.pause();
    await e.tick();
    expect(resume).not.toHaveBeenCalled();
  });

  it('does not touch a song that finished at its end', async () => {
    const end = { ...playing, paused: true, position: 0 };
    const { e, startUri, resume } = setup(() => end);
    vi.advanceTimersByTime(20_000);
    await e.tick();
    expect(resume).not.toHaveBeenCalled();
    expect(startUri).not.toHaveBeenCalled();
  });
});
