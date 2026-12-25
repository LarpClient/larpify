import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { djCue } from '@/dj/voice';

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('DJ voice', () => {
  const sources: string[] = [];
  beforeEach(() => {
    sources.length = 0;
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      sources.push(this.src);
      return Promise.resolve();
    });
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => 'blob:line');
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('never keeps the song waiting when the recording is missing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
    await expect(djCue('miedzy', 1).play()).resolves.toBeUndefined();
  });

  it('does not start talking after it was stopped', async () => {
    let answer!: (res: Response) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((r) => (answer = r))));
    const cue = djCue('miedzy', 1);
    const done = cue.play();
    cue.stop();
    answer(new Response('mp3'));
    await done;
    await flush();
    expect(sources).not.toContain('blob:line');
  });

  it('plays the recording it loaded', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('mp3')));
    void djCue('miedzy', 1).play();
    await flush();
    await flush();
    expect(sources.at(-1)).toBe('blob:line');
  });
});
