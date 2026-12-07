import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpotifyEngine } from '../src/player/spotifyEngine';
import type { EngineState } from '../src/player/engine';

const URI = 'spotify:track:abc';
const st = (o: { paused: boolean; position: number; duration?: number; uri?: string }) => ({
  paused: o.paused,
  position: o.position,
  duration: o.duration ?? 180_000,
  track_window: { current_track: { uri: o.uri ?? URI }, previous_tracks: [] },
});

function setup(getCurrentState: () => unknown = () => null) {
  const e = new SpotifyEngine();
  const states: EngineState[] = [];
  void e.mount(document.body, { onState: (s) => states.push(s), onError: () => {}, onReady: () => {} });
  Object.assign(e as unknown as Record<string, unknown>, { ready: true, lastTrackUri: URI, player: { getCurrentState: vi.fn(async () => getCurrentState()) } });
  return { e, states };
}

describe('SpotifyEngine end-of-track detection', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('reports ended when the SDK pauses at 0 after the track played through, even without mid-track events', () => {
    const { e, states } = setup();
    e.handleState(st({ paused: false, position: 0 })); // only event at the start of the track
    vi.advanceTimersByTime(179_000); // ~3 minutes later, no further events
    e.handleState(st({ paused: true, position: 0 }));
    expect(states.at(-1)).toBe('ended');
  });

  it('does not report ended for a manual pause mid-track', () => {
    const { e, states } = setup();
    e.handleState(st({ paused: false, position: 0 }));
    vi.advanceTimersByTime(60_000);
    e.handleState(st({ paused: true, position: 60_000 }));
    expect(states.at(-1)).toBe('paused');
  });

  it('reports ended only once per track', () => {
    const { e, states } = setup();
    e.handleState(st({ paused: false, position: 0 }));
    vi.advanceTimersByTime(179_500);
    e.handleState(st({ paused: true, position: 0 }));
    e.handleState(st({ paused: true, position: 0 }));
    expect(states.filter((s) => s === 'ended')).toHaveLength(1);
  });

  it('watchdog advances when the SDK never sends a final state', async () => {
    const { e, states } = setup(() => ({ paused: true, position: 0, duration: 180_000 }));
    e.handleState(st({ paused: false, position: 0 }));
    await vi.advanceTimersByTimeAsync(182_000);
    expect(states.at(-1)).toBe('ended');
  });

  it('watchdog keeps waiting while the track is still playing, then advances once it stops', async () => {
    let cur = { paused: false, position: 120_000, duration: 180_000 }; // lagging behind, e.g. after buffering
    const { e, states } = setup(() => cur);
    e.handleState(st({ paused: false, position: 0 }));
    await vi.advanceTimersByTimeAsync(182_000);
    expect(states).not.toContain('ended');
    cur = { paused: true, position: 0, duration: 180_000 };
    await vi.advanceTimersByTimeAsync(62_000);
    expect(states.at(-1)).toBe('ended');
  });
});
