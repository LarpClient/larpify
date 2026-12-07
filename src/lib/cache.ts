/**
 * Small in-memory TTL cache + request de-duplication. Metadata is cached only
 * for a short time (minutes), never persisted, in line with provider policies
 * (YouTube API Services: do not store non-authorized data longer than needed).
 */
const activeCaches = new Set<{ prune: () => void }>();

/** Sweeps expired entries across every TtlCache in the app (called when hidden/minimized). */
export function pruneAllCaches(): void {
  for (const c of activeCaches) c.prune();
}

export class TtlCache<V> {
  private store = new Map<string, { value: V; expires: number }>();
  private inflight = new Map<string, Promise<V>>();

  constructor(
    private ttlMs: number,
    private maxEntries = 150,
  ) {
    activeCaches.add(this);
  }

  prune(): void {
    const now = Date.now();
    for (const [k, entry] of this.store) {
      if (entry.expires < now) this.store.delete(k);
    }
  }

  get(key: string): V | undefined {
    const hit = this.store.get(key);
    if (!hit) return undefined;
    if (hit.expires < Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    return hit.value;
  }

  set(key: string, value: V): void {
    const now = Date.now();
    if (this.store.size >= this.maxEntries) {
      for (const [k, entry] of this.store) {
        if (entry.expires < now) this.store.delete(k);
      }
      if (this.store.size >= this.maxEntries) {
        const oldest = this.store.keys().next().value;
        if (oldest !== undefined) this.store.delete(oldest);
      }
    }
    this.store.set(key, { value, expires: now + this.ttlMs });
  }

  async wrap(key: string, fn: () => Promise<V>): Promise<V> {
    const cached = this.get(key);
    if (cached !== undefined) return cached;
    const running = this.inflight.get(key);
    if (running) return running;
    const p = fn()
      .then((v) => {
        this.set(key, v);
        return v;
      })
      .finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  clear(): void {
    this.store.clear();
  }
}

/** Token-bucket limiter: at most `rate` calls per `intervalMs`. */
export class RateLimiter {
  private timestamps: number[] = [];
  constructor(
    private rate: number,
    private intervalMs: number,
  ) {}

  async acquire(): Promise<void> {
    for (;;) {
      const now = Date.now();
      this.timestamps = this.timestamps.filter((t) => now - t < this.intervalMs);
      if (this.timestamps.length < this.rate) {
        this.timestamps.push(now);
        return;
      }
      const wait = this.intervalMs - (now - this.timestamps[0]) + 5;
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

/** Retries transient failures with exponential backoff. */
export async function withRetry<T>(fn: () => Promise<T>, retries = 2, baseMs = 400): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (i === retries) break;
      await new Promise((r) => setTimeout(r, baseMs * 2 ** i));
    }
  }
  throw lastErr;
}
