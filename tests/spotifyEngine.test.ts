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

  it('reports ended for regionally relinked tracks via linked_from.uri', () => {
    const { e, states } = setup();
    const relinkedState = (paused: boolean, position: number) => ({
      paused,
      position,
      duration: 180_000,
      track_window: {
        current_track: { uri: 'spotify:track:relinked-xyz', linked_from: { uri: URI } },
        previous_tracks: [],
      },
    });
    e.handleState(relinkedState(false, 0));
    vi.advanceTimersByTime(179_500);
    e.handleState(relinkedState(true, 0));
    expect(states.at(-1)).toBe('ended');
  });

  it('watchdog advances when SDK freezes on the last second with paused: false', async () => {
    const { e, states } = setup(() => ({ paused: false, position: 179_600, duration: 180_000 }));
    e.handleState(st({ paused: false, position: 0 }));
    await vi.advanceTimersByTimeAsync(182_000);
    // First watchdog check sees pos=179_600 still unpaused; second check sees pos stuck at 179_600 → ended.
    await vi.advanceTimersByTimeAsync(3_000);
    expect(states.at(-1)).toBe('ended');
  });
});

describe('SpotifyEngine HTTP 403 error classification', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function runPlayWithStatus(status: number, reason?: string) {
    const mod = await import('../src/services/spotifyAuth');
    vi.spyOn(mod, 'getSpotifyAccessToken').mockResolvedValue('tok');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: { status, message: 'Forbidden', reason } }), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const e = new SpotifyEngine();
    const errors: string[] = [];
    void e.mount(document.body, {
      onState: () => {},
      onError: (err) => errors.push(err.code),
      onReady: () => {},
    });
    Object.assign(e as unknown as Record<string, unknown>, {
      ready: true,
      deviceId: 'dev-1',
      player: { activateElement: vi.fn(async () => {}) },
    });
    e.load({ kind: 'spotify', uri: URI }, { autoplay: true });
    await new Promise((r) => setTimeout(r, 10));
    return errors;
  }

  it('emits not_found (auto-skip) on 403 RESTRICTION_VIOLATED / unavailable track', async () => {
    const errors = await runPlayWithStatus(403, 'RESTRICTION_VIOLATED');
    expect(errors).toEqual(['not_found']);
  });

  it('emits embed_blocked only when Spotify explicitly returns PREMIUM_REQUIRED', async () => {
    const errors = await runPlayWithStatus(403, 'PREMIUM_REQUIRED');
    expect(errors).toEqual(['embed_blocked']);
  });
});

describe('SpotifyEngine rapid skipping', () => {
  afterEach(() => vi.unstubAllGlobals());

  const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));

  function start(reply: () => Promise<Response> = async () => new Response(null, { status: 204 })) {
    const sent: string[] = [];
    vi.stubGlobal('fetch', vi.fn((_url: string, init: { body: string }) => {
      sent.push(JSON.parse(init.body).uris[0]);
      return reply();
    }));
    localStorage.setItem('larpify.spotify.sdk.auth', JSON.stringify({ accessToken: 't', exp: Date.now() + 3_600_000, clientId: 'c' }));
    const { e, states } = setup();
    Object.assign(e as unknown as Record<string, unknown>, { deviceId: 'd' });
    const load = (n: number) => e.load({ kind: 'spotify', uri: `spotify:track:${n}` }, { autoplay: true });
    return { e, states, sent, load };
  }

  it('sends one play request at a time, so the last skip is what plays', async () => {
    const release: Array<() => void> = [];
    const { sent, load } = start(() => new Promise((resolve) => release.push(() => resolve(new Response(null, { status: 204 })))));
    load(1);
    await wait();
    load(2);
    load(3);
    await wait();
    expect(sent).toEqual(['spotify:track:1']); // nothing overtakes the request in flight
    release[0]();
    await wait(350);
    expect(sent).toEqual(['spotify:track:1', 'spotify:track:3']); // the skipped one is never asked for
  });

  it('asks again when Spotify ends up playing a song that was skipped', async () => {
    const { e, states, sent, load } = start();
    load(1);
    await wait();
    load(2);
    await wait(350);
    const before = states.length;
    e.handleState(st({ paused: false, position: 1000, uri: 'spotify:track:1' }));
    await wait();
    expect(sent).toEqual(['spotify:track:1', 'spotify:track:2', 'spotify:track:2']);
    expect(states.length).toBe(before); // the wrong song's state is not shown
    e.handleState(st({ paused: false, position: 0, uri: 'spotify:track:2' }));
    expect(states.at(-1)).toBe('playing');
  });

  it('leaves later changes from another Spotify remote alone', async () => {
    const { e, sent, load } = start();
    load(1);
    await wait();
    Object.assign(e as unknown as Record<string, unknown>, { requestedAt: performance.now() - 60_000 });
    e.handleState(st({ paused: false, position: 0, uri: 'spotify:track:9' }));
    await wait();
    expect(sent).toEqual(['spotify:track:1']);
  });
});
