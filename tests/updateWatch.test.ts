import { afterEach, describe, expect, it, vi } from 'vitest';
import { useUpdater, watchForUpdates } from '@/services/updater';

const release = () => new Response(JSON.stringify({ tag_name: 'v99.0.0', html_url: 'x', assets: [] }));

describe('update check', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('asks at start, repeats after no answer and keeps a closed window closed', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn().mockRejectedValueOnce(new Error('offline')).mockImplementation(async () => release());
    vi.stubGlobal('fetch', fetch);
    const stop = watchForUpdates();

    await vi.advanceTimersByTimeAsync(1500);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(useUpdater.getState().open).toBe(true);

    useUpdater.getState().dismiss();
    await vi.advanceTimersByTimeAsync(11 * 60_000);
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(useUpdater.getState().open).toBe(false);
    stop();
  });
});
