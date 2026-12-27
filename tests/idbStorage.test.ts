import { afterEach, describe, expect, it, vi } from 'vitest';
import { idbStorage } from '../src/lib/idbStorage';

// No IndexedDB here, so this runs on the localStorage fallback.
const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, v),
  removeItem: (k: string) => void stored.delete(k),
});

afterEach(() => vi.useRealTimers());

describe('saved state', () => {
  it('is turned into text once, for the last of several quick changes', async () => {
    vi.useFakeTimers();
    const store = idbStorage<{ n: number }>();
    const text = vi.spyOn(JSON, 'stringify');
    for (const n of [1, 2, 3]) void store.setItem('a', { state: { n }, version: 1 });
    expect(text).not.toHaveBeenCalled();
    expect(await store.getItem('a')).toEqual({ state: { n: 3 }, version: 1 });
    await vi.advanceTimersByTimeAsync(1100);
    expect(text).toHaveBeenCalledTimes(1);
    expect(stored.get('a')).toBe('{"state":{"n":3},"version":1}');
    text.mockRestore();
  });

  it('reads what an earlier version wrote', async () => {
    stored.set('b', '{"state":{"n":7},"version":1}');
    expect(await idbStorage<{ n: number }>().getItem('b')).toEqual({ state: { n: 7 }, version: 1 });
  });
});
