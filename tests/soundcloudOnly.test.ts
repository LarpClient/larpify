import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlaybackSource, Track } from '@/core/types';

const sc = vi.hoisted(() => ({ find: vi.fn(), load: vi.fn() }));
vi.mock('@/lib/platform', async (original) => ({ ...(await original<object>()), isMobileApp: () => true }));
vi.mock('@/player/soundcloudBackground', () => ({ findOnSoundCloud: sc.find }));

import { engine, usePlayer } from '@/player/store';
import { useSettings } from '@/stores/settings';
import { rememberNoSpotifyPremium, soundCloudOnly } from '@/player/soundcloudOnly';

const track = (id: string, source: PlaybackSource): Track => ({
  id, provider: 'ytmusic', externalId: id, title: id, artists: [{ name: 'A' }], durationSec: 100, source,
});
const yt = (id: string) => track(id, { kind: 'youtube', videoId: id });
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('phone set to SoundCloud only', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(engine, 'load').mockImplementation(sc.load);
    vi.spyOn(engine, 'pause').mockImplementation(() => {});
    useSettings.setState({ soundcloudBackground: true, autoplay: false });
    sc.find.mockReset();
    sc.load.mockReset();
  });

  it('plays YouTube and Spotify songs from their SoundCloud upload', async () => {
    sc.find.mockResolvedValue({ kind: 'soundcloud', trackId: 'x' });
    for (const t of [yt('a'), track('b', { kind: 'spotify', uri: 'spotify:track:b' })]) {
      sc.load.mockReset();
      usePlayer.getState().playTracks([t]);
      await flush();
      expect(sc.load).toHaveBeenCalledTimes(1);
      expect(sc.load.mock.calls[0]![0]).toEqual({ kind: 'soundcloud', trackId: 'x' });
    }
  });

  const inBackground = () => vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);

  it('plays a missing song from its own source while the app is on screen', async () => {
    sc.find.mockResolvedValue(null);
    usePlayer.getState().playTracks([yt('a'), yt('b')]);
    await flush();
    expect(usePlayer.getState().index).toBe(0);
    expect(sc.load.mock.calls.map((c) => c[0])).toEqual([{ kind: 'youtube', videoId: 'a' }]);
  });

  it('skips a song SoundCloud does not have in the background', async () => {
    inBackground();
    sc.find.mockImplementation(async (t: Track) => (t.id === 'missing' ? null : { kind: 'soundcloud', trackId: t.id }));
    usePlayer.getState().playTracks([yt('missing'), yt('there')]);
    await flush();
    await flush();
    expect(usePlayer.getState().current()?.id).toBe('there');
    expect(sc.load.mock.calls.map((c) => c[0])).toEqual([{ kind: 'soundcloud', trackId: 'there' }]);
  });

  it('gives up after five missing songs in a row', async () => {
    inBackground();
    sc.find.mockResolvedValue(null);
    usePlayer.getState().playTracks(Array.from({ length: 12 }, (_, i) => yt(`m${i}`)));
    for (let i = 0; i < 12; i++) await flush();
    expect(usePlayer.getState().index).toBe(4);
    expect(usePlayer.getState().status).toBe('paused');
    expect(sc.load).not.toHaveBeenCalled();
  });

  it('stays on the song when SoundCloud cannot be reached in the background', async () => {
    inBackground();
    sc.find.mockResolvedValue(undefined);
    usePlayer.getState().playTracks([yt('a'), yt('b')]);
    await flush();
    expect(usePlayer.getState().index).toBe(0);
    expect(usePlayer.getState().status).toBe('paused');
  });

  it('leaves YouTube alone when the option is off', () => {
    useSettings.setState({ soundcloudBackground: false });
    usePlayer.getState().playTracks([yt('a')]);
    expect(sc.find).not.toHaveBeenCalled();
    expect(sc.load.mock.calls[0]![0]).toEqual({ kind: 'youtube', videoId: 'a' });
  });
});

describe('SoundCloud only until the switch is touched', () => {
  beforeEach(() => {
    localStorage.clear();
    useSettings.setState({ soundcloudBackground: null, youtubePremium: false, provider: 'ytmusic' });
  });
  const signIn = () => localStorage.setItem('larpify.spotify.sdk.auth', JSON.stringify({ accessToken: 't', exp: Date.now() + 3_600_000, clientId: 'c' }));

  it('is on without any Premium and off with YouTube Premium', () => {
    expect(soundCloudOnly()).toBe(true);
    useSettings.setState({ youtubePremium: true });
    expect(soundCloudOnly()).toBe(false);
  });

  it('is off while playing from Spotify, until Spotify asks for Premium', () => {
    signIn();
    useSettings.setState({ provider: 'spotify' });
    expect(soundCloudOnly()).toBe(false);
    rememberNoSpotifyPremium();
    expect(soundCloudOnly()).toBe(true);
  });

  it('keeps the choice once made', () => {
    useSettings.setState({ soundcloudBackground: false });
    expect(soundCloudOnly()).toBe(false);
    useSettings.setState({ soundcloudBackground: true, youtubePremium: true });
    expect(soundCloudOnly()).toBe(true);
  });
});
