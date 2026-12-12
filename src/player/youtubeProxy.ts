/**
 * Stand-in for YT.Player on iPhone: the real player lives in site/player.html
 * on an https origin (see there for why) and is controlled with postMessage.
 */
export const PLAYER_PAGE = 'https://larpclient.github.io/larpify/player.html';

interface Events {
  onReady: (e: { target: ProxyPlayer }) => void;
  onStateChange: (e: { data: number }) => void;
  onError: (e: { data: number }) => void;
}

export class ProxyPlayer {
  private frame = document.createElement('iframe');
  private time = 0;
  private length = 0;
  private retry: ReturnType<typeof setInterval>;

  constructor(host: HTMLElement, private readonly opts: { events: Events }, private readonly page = PLAYER_PAGE) {
    this.frame.src = page;
    this.frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
    this.frame.title = 'YouTube';
    this.frame.style.cssText = 'width:100%;height:100%;border:0';
    window.addEventListener('message', this.receive);
    host.replaceWith(this.frame);
    // Offline at launch: keep trying until the player page answers.
    this.retry = setInterval(() => { this.frame.src = page; }, 15_000);
  }

  private receive = (e: MessageEvent) => {
    if (e.source !== this.frame.contentWindow || e.origin !== new URL(this.page).origin) return;
    const { larpify, data } = (e.data ?? {}) as { larpify?: string; data?: unknown };
    if (larpify === 'ready') {
      clearInterval(this.retry);
      this.opts.events.onReady({ target: this });
    } else if (larpify === 'state') this.opts.events.onStateChange({ data: Number(data) });
    else if (larpify === 'error') this.opts.events.onError({ data: Number(data) });
    else if (larpify === 'time') {
      const t = data as { time: number; duration: number };
      this.time = t.time;
      this.length = t.duration;
    }
  };

  private send(name: string, ...args: unknown[]): void {
    this.frame.contentWindow?.postMessage({ larpify: 'cmd', name, args }, new URL(this.page).origin);
  }

  private reset(start: unknown): void {
    this.time = Number((start as { startSeconds?: number })?.startSeconds) || 0;
    this.length = 0;
  }

  playVideo(): void { this.send('playVideo'); }
  pauseVideo(): void { this.send('pauseVideo'); }
  seekTo(sec: number, allowSeekAhead: boolean): void { this.time = sec; this.send('seekTo', sec, allowSeekAhead); }
  loadVideoById(args: unknown): void { this.reset(args); this.send('loadVideoById', args); }
  cueVideoById(args: unknown): void { this.reset(args); this.send('cueVideoById', args); }
  setVolume(v: number): void { this.send('setVolume', v); }
  mute(): void { this.send('mute'); }
  unMute(): void { this.send('unMute'); }
  setPlaybackRate(rate: number): void { this.send('setPlaybackRate', rate); }
  getCurrentTime(): number { return this.time; }
  getDuration(): number { return this.length; }

  destroy(): void {
    clearInterval(this.retry);
    window.removeEventListener('message', this.receive);
    this.frame.remove();
  }
}
