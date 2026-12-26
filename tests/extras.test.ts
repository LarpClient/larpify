import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { djPools } from '@/dj/pick';
import { blockArtist, blockTrack, isBlocked } from '@/lib/blocklist';
import { createCrossfader } from '@/player/crossfade';
import { engine, usePlayer } from '@/player/store';
import { useSettings } from '@/stores/settings';
import { track } from './fixtures';
import { EQ_BANDS } from '@/lib/audioFx';
import youtubeScript from '../src-tauri/src/yt_eq.js?raw';

const named = (id: string, artist: string) => track(id, { artists: [{ name: artist }] });

describe("don't play this", () => {
  beforeEach(() => {
    useSettings.setState({ blockedTracks: [], blockedArtists: [], autoplay: false, provider: 'ytmusic' });
    vi.spyOn(engine, 'load').mockImplementation(() => {});
    vi.spyOn(engine, 'pause').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('matches the song or any of its artists', () => {
    blockTrack(track('a'));
    blockArtist('Zły');
    expect(isBlocked(track('a'))).toBe(true);
    expect(isBlocked(named('b', 'zły'))).toBe(true);
    expect(isBlocked(named('c', 'Dobry'))).toBe(false);
  });

  it('leaves blocked songs out of a playlist unless one was picked, and skips ones blocked later', () => {
    blockTrack(track('b'));
    usePlayer.getState().playTracks([track('a'), track('b'), track('c'), track('d')], 0);
    expect(usePlayer.getState().queue.map((t) => t.externalId)).toEqual(['a', 'c', 'd']);
    blockTrack(track('c'));
    usePlayer.getState().next();
    expect(usePlayer.getState().current()?.externalId).toBe('d');
    usePlayer.getState().playTracks([track('a'), track('b')], 1);
    expect(usePlayer.getState().current()?.externalId).toBe('b');
  });

  it('keeps the DJ away from them', () => {
    blockTrack(track('a'));
    const pools = djPools([], [track('a'), track('b')], Date.now(), isBlocked);
    expect(pools.miedzy.map((t) => t.externalId)).toEqual(['b']);
  });
});

it('filters YouTube with the same bands as the rest of the app', () => {
  expect(youtubeScript).toContain(`const BANDS = [${EQ_BANDS.join(', ')}];`);
});

describe('crossfade', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const host = (overlaps: boolean) => {
    const state = { position: 0, playing: true };
    const gains: number[] = [];
    const overlap = vi.fn();
    const prepare = vi.fn();
    const advance = vi.fn();
    const fader = createCrossfader({
      mayFade: () => state.playing,
      position: () => state.position,
      duration: () => 100,
      canOverlap: () => overlaps,
      prepare,
      overlap,
      advance,
      setGain: (g) => gains.push(g),
    });
    const playTo = (sec: number) => {
      state.position = sec;
      fader.tick(5);
      vi.advanceTimersByTime(150);
    };
    return { state, gains, overlap, prepare, advance, fader, playTo };
  };

  it('starts the next song over the end, once', () => {
    const h = host(true);
    h.playTo(50);
    h.playTo(93);
    expect(h.overlap).not.toHaveBeenCalled();
    expect(h.prepare).toHaveBeenCalledTimes(1);
    h.playTo(95.5);
    vi.advanceTimersByTime(500);
    expect(h.overlap).toHaveBeenCalledTimes(1);
    expect(h.overlap).toHaveBeenCalledWith(5);
  });

  it('turns the volume down where songs cannot overlap, and back up for the next one', () => {
    const h = host(false);
    h.playTo(97.2);
    expect(h.gains.at(-1)).toBeCloseTo(Math.sin(Math.PI / 4));
    h.playTo(99.5);
    expect(h.gains.at(-1)).toBe(0);
    expect(h.advance).toHaveBeenCalledTimes(1);
    h.state.position = 0;
    h.fader.started(5);
    vi.advanceTimersByTime(5000);
    expect(h.gains.at(-1)).toBe(1);
  });

  it('does nothing while paused', () => {
    const h = host(true);
    h.state.playing = false;
    h.playTo(99);
    expect(h.overlap).not.toHaveBeenCalled();
  });
});
