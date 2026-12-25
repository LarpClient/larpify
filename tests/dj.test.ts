import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HistoryEntry, Track } from '@/core/types';
import { startDj, stopDj, useDj } from '@/dj/dj';
import { DJ_LINES } from '@/dj/lines';
import { djPools, nextBlock, startLine } from '@/dj/pick';
import { DJ_LABEL, engine, setTrackIntro, usePlayer } from '@/player/store';
import { useLibrary } from '@/stores/library';
import { useSettings } from '@/stores/settings';
import { track } from './fixtures';

const voice = vi.hoisted(() => ({ cue: vi.fn() }));
vi.mock('@/dj/voice', () => ({ djCue: voice.cue }));
// No radio: the DJ must not reach for the network here.
vi.mock('@/services/provider', async (original) => ({ ...(await original<object>()), currentProvider: () => ({}) }));

const DAY = 86_400_000;
const now = Date.parse('2026-12-25T12:00:00Z');
const played = (t: Track, daysAgo: number): HistoryEntry => ({
  id: `${t.id}-${daysAgo}`, track: t, playedAt: new Date(now - daysAgo * DAY).toISOString(), msPlayed: 60_000,
});

describe('DJ picking songs', () => {
  it('tells favourites of the month from songs not heard for a long time', () => {
    const pools = djPools([played(track('a'), 1), played(track('a'), 2), played(track('b'), 3), played(track('old'), 90)], [track('liked')], now);
    expect(pools.ulubione.map((t) => t.externalId)).toEqual(['a', 'b']);
    expect(pools.dawno.map((t) => t.externalId).sort()).toEqual(['liked', 'old']);
    expect(pools.miedzy).toHaveLength(4);
  });

  it('takes turns between kinds, skips empty ones and repeats only when everything played', () => {
    const pools = djPools(['a', 'b', 'c'].map((id) => played(track(id), 1)), ['d', 'e', 'f'].map((id) => track(id)), now);
    const used = new Set<string>();
    const first = nextBlock(pools, 0, used, () => 0)!;
    const second = nextBlock(pools, 1, used, () => 0)!;
    expect([first.kind, second.kind]).toEqual(['ulubione', 'dawno']);
    expect(new Set([...first.tracks, ...second.tracks].map((t) => t.id)).size).toBe(6);
    expect(nextBlock(pools, 2, used, () => 0)!.tracks.length).toBeGreaterThan(0);
  });

  it('greets by the time of day', () => {
    expect([7, 13, 20, 2].map(startLine)).toEqual(['start_rano', 'start_dzien', 'start_wieczor', 'start_noc']);
  });

  it('has a recording for every line', () => {
    for (const [kind, lines] of Object.entries(DJ_LINES)) {
      lines.forEach((_, i) => {
        const file = resolve(__dirname, `../public/dj/${kind}_${String(i + 1).padStart(2, '0')}.mp3`);
        expect(existsSync(file), file).toBe(true);
      });
    }
  });
});

describe('starting the DJ', () => {
  it('speaks before the first song, also when nothing was playing before', () => {
    vi.spyOn(engine, 'load').mockImplementation(() => {});
    vi.spyOn(engine, 'pause').mockImplementation(() => {});
    voice.cue.mockReturnValue({ text: 'cześć', play: () => new Promise<void>(() => {}), stop: () => {} });
    useSettings.setState({ autoplay: false, provider: 'ytmusic', language: 'pl', djVoice: true });
    useLibrary.setState({ history: [], liked: ['a', 'b', 'c', 'd'].map((id) => ({ track: track(id), likedAt: '' })) });
    usePlayer.setState({ contextLabel: undefined, shuffle: true });
    startDj();
    expect(useDj.getState().active).toBe(true);
    expect(usePlayer.getState().contextLabel).toBe(DJ_LABEL);
    expect(usePlayer.getState().shuffle).toBe(false);
    expect(voice.cue).toHaveBeenCalledTimes(1);
    expect(voice.cue.mock.calls[0]![0]).toMatch(/^start_/);
    expect(engine.load).not.toHaveBeenCalled();
    // Switched off mid-sentence: no more DJ, and the announced song starts.
    stopDj();
    expect(useDj.getState().active).toBe(false);
    expect(usePlayer.getState().contextLabel).toBeUndefined();
    expect(engine.load).toHaveBeenCalledTimes(1);
    startDj();
    // Another playlist switches him off.
    usePlayer.getState().playTracks([track('x')]);
    expect(useDj.getState().active).toBe(false);
    vi.restoreAllMocks();
  });
});

describe('speaking before a song', () => {
  let finish: () => void;
  const stop = vi.fn();
  const flush = () => new Promise((r) => setTimeout(r, 0));

  beforeEach(() => {
    vi.spyOn(engine, 'load').mockImplementation(() => {});
    vi.spyOn(engine, 'pause').mockImplementation(() => {});
    vi.spyOn(engine, 'play').mockImplementation(() => {});
    useSettings.setState({ autoplay: false, provider: 'ytmusic' });
    stop.mockReset();
    setTrackIntro((t) => (t.externalId === 'spoken'
      ? { play: () => new Promise<void>((r) => (finish = r)), stop: () => { stop(); finish(); } }
      : null));
  });
  afterEach(() => {
    setTrackIntro(null);
    vi.restoreAllMocks();
  });

  it('loads the song only after the voice, and ignores the song before meanwhile', async () => {
    usePlayer.getState().playTracks([track('spoken')]);
    usePlayer.getState()._onEngineState('paused');
    expect(usePlayer.getState().status).toBe('loading');
    expect(engine.load).not.toHaveBeenCalled();
    finish();
    await flush();
    expect(engine.load).toHaveBeenCalledTimes(1);
  });

  it('stays silent after pause, and play starts the song without the voice', async () => {
    usePlayer.getState().playTracks([track('spoken')]);
    usePlayer.getState().togglePlay();
    await flush();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(usePlayer.getState().status).toBe('paused');
    expect(engine.load).not.toHaveBeenCalled();
    setTrackIntro(null);
    usePlayer.getState().togglePlay();
    expect(engine.load).toHaveBeenCalledTimes(1);
  });

  it('drops the voice when another song is chosen', async () => {
    usePlayer.getState().playTracks([track('spoken'), track('other')]);
    usePlayer.getState().next();
    await flush();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(vi.mocked(engine.load).mock.calls.map((c) => c[0])).toEqual([{ kind: 'youtube', videoId: 'other' }]);
  });
});
