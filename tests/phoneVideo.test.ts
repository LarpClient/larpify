import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/platform', async (load) => ({ ...(await load<typeof import('@/lib/platform')>()), isAndroid: () => true, isMobileApp: () => true }));

const loads: { embed: boolean; autoplay: boolean; startSec?: number }[] = [];
vi.mock('@/player/youtubeEngine', () => ({
  YouTubeEngine: class {
    constructor(readonly embed = false) {}
    mount() { return Promise.resolve(); }
    load(_: unknown, o: { autoplay: boolean; startSec?: number }) { loads.push({ embed: this.embed, ...o }); }
    currentTime() { return 42; }
    destroy() {} pause() {} play() {} setVolume() {} setMuted() {} setPlaybackRate() {}
  },
}));

const screen = (hidden: boolean) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event('visibilitychange'));
};

describe('YouTube with picture on a phone', () => {
  afterEach(() => screen(false));

  it('keeps playing as sound with the screen off and brings the picture back', async () => {
    const { MultiEngine } = await import('@/player/multiEngine');
    const { useSettings } = await import('@/stores/settings');
    useSettings.setState({ youtubePlayerOnPhone: true });
    const engine = new MultiEngine();
    engine.setEvents({ onReady() {}, onState() {}, onError() {} });
    engine.load({ kind: 'youtube', videoId: 'abcdefghijk' }, { autoplay: true });
    screen(true);
    screen(false);
    expect(loads.map((l) => [l.embed, l.autoplay, l.startSec])).toEqual([[true, true, undefined], [false, true, 42], [true, true, 42]]);
  });
});
