import { afterEach, describe, expect, it, vi } from 'vitest';
import { RelayJamTransport } from '@/services/jamTransport';
import { pulledToClose, swipeCover } from '@/components/FullscreenPlayer';
import { usePlayer } from '@/player/store';

/** A broker that accepts the connection and the subscription. */
class FakeSocket {
  static OPEN = 1;
  static urls: string[] = [];
  static last: FakeSocket;
  readyState = 1;
  binaryType = '';
  onopen?: () => void;
  onmessage?: (e: { data: ArrayBuffer }) => void;
  onclose?: () => void;
  onerror?: () => void;
  constructor(url: string) {
    FakeSocket.urls.push(url);
    FakeSocket.last = this;
  }
  send() {}
  close() { this.onclose?.(); }
  accept() {
    this.onopen?.();
    this.onmessage?.({ data: new Uint8Array([0x90, 0x03, 0x00, 0x01, 0x00]).buffer });
  }
}

describe('relay reconnection', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('goes back to the server it was on after a dropped connection', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', FakeSocket);
    const link = new RelayJamTransport('t', ['wss://a', 'wss://b']);
    const ready = link.connect('room', 'peer', () => {}, () => {});
    FakeSocket.last.accept();
    await ready;
    FakeSocket.last.close();
    vi.advanceTimersByTime(2600);
    expect(FakeSocket.urls).toEqual(['wss://a', 'wss://a']);
    FakeSocket.last.close(); // unreachable now: try the other one
    vi.advanceTimersByTime(2600);
    expect(FakeSocket.urls.at(-1)).toBe('wss://b');
    link.disconnect();
  });
});

describe('swiping the cover', () => {
  it('skips to the left, goes back to the right, ignores a nudge', () => {
    const next = vi.fn();
    const prev = vi.fn();
    usePlayer.setState({ next, prev });
    swipeCover(-10, 0);
    swipeCover(-120, 0);
    swipeCover(40, 900);
    expect(next).toHaveBeenCalledTimes(1);
    expect(prev).toHaveBeenCalledWith(true);
  });
});

describe('pulling the full screen player down', () => {
  it('closes on a long pull or a flick, not on a nudge, a swipe or a push up', () => {
    expect(pulledToClose(200, 0)).toBe(true);
    expect(pulledToClose(60, 900)).toBe(true);
    expect(pulledToClose(60, 100)).toBe(false);
    expect(pulledToClose(200, 0, 300)).toBe(false);
    expect(pulledToClose(-200, -900)).toBe(false);
  });
});
