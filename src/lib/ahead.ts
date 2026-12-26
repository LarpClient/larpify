/** Keeps a lookup made early until it is needed. Used once: signed addresses expire. */
export function createAhead<T>(maxAgeMs = 4 * 60_000) {
  const waiting = new Map<string, { at: number; value: Promise<T> }>();
  return {
    put(key: string, look: () => Promise<T>): void {
      if (waiting.has(key)) return;
      const value = look();
      // A failed early lookup is simply tried again when the song is loaded.
      value.catch(() => waiting.delete(key));
      waiting.set(key, { at: Date.now(), value });
    },
    take(key: string): Promise<T> | null {
      const found = waiting.get(key);
      if (!found) return null;
      waiting.delete(key);
      return Date.now() - found.at < maxAgeMs ? found.value : null;
    },
  };
}
