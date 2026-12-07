import { describe, it, expect } from 'vitest';
import { artworkUrl, formatTime, parseDuration, parseIsoDuration, similarity, normalizeText } from '@/lib/utils';
import { TtlCache, RateLimiter, withRetry } from '@/lib/cache';
import { pickColor } from '@/services/color';
import { validateTarget } from '../server/ytProxy';

describe('utils', () => {
  it('formats and parses durations', () => {
    expect(formatTime(65)).toBe('1:05');
    expect(formatTime(3725)).toBe('1:02:05');
    expect(formatTime(undefined)).toBe('--:--');
    expect(parseDuration('3:45')).toBe(225);
    expect(parseDuration('1:02:03')).toBe(3723);
    expect(parseIsoDuration('PT4M13S')).toBe(253);
    expect(parseIsoDuration('PT1H')).toBe(3600);
  });

  it('resizes Google CDN artwork', () => {
    expect(artworkUrl('https://lh3.googleusercontent.com/abc=w120-h120-l90-rj', 544)).toBe('https://lh3.googleusercontent.com/abc=w544-h544-l90-rj');
    expect(artworkUrl('https://i.ytimg.com/vi/x/hqdefault.jpg')).toBe('https://i.ytimg.com/vi/x/hqdefault.jpg');
  });

  it('normalises and compares strings', () => {
    expect(normalizeText('Get Lucky (feat. Pharrell)')).toBe('get lucky');
    expect(normalizeText('Zażółć Gęślą')).toBe('zazolc gesla');
    expect(similarity('Get Lucky', 'get lucky (feat. pharrell)')).toBe(1);
    expect(similarity('Get Lucky', 'Billie Jean')).toBeLessThan(0.3);
  });

  it('picks a saturated dominant colour', () => {
    const px = [255, 0, 0, 255, 128, 128, 128, 255, 250, 10, 10, 255];
    const c = pickColor(px);
    expect(c.startsWith('#')).toBe(true);
    expect(parseInt(c.slice(1, 3), 16)).toBeGreaterThan(parseInt(c.slice(3, 5), 16));
  });
});

describe('cache & rate limiting', () => {
  it('caches values and de-duplicates in-flight requests', async () => {
    const cache = new TtlCache<number>(1000);
    let calls = 0;
    const fn = async () => { calls++; return 42; };
    const [a, b] = await Promise.all([cache.wrap('k', fn), cache.wrap('k', fn)]);
    expect(a).toBe(42);
    expect(b).toBe(42);
    expect(await cache.wrap('k', fn)).toBe(42);
    expect(calls).toBe(1);
  });

  it('limits call rate', async () => {
    const rl = new RateLimiter(2, 100);
    const start = Date.now();
    await rl.acquire(); await rl.acquire(); await rl.acquire();
    expect(Date.now() - start).toBeGreaterThanOrEqual(90);
  });

  it('retries transient failures', async () => {
    let n = 0;
    const v = await withRetry(async () => { if (++n < 3) throw new Error('x'); return 'ok'; }, 2, 1);
    expect(v).toBe('ok');
    expect(n).toBe(3);
  });
});

describe('metadata proxy', () => {
  it('only allows whitelisted https YouTube hosts', () => {
    expect(validateTarget('https://music.youtube.com/youtubei/v1/search')).not.toBeNull();
    expect(validateTarget('https://www.youtube.com/sw.js_data')).not.toBeNull();
    expect(validateTarget('http://music.youtube.com/')).toBeNull();
    expect(validateTarget('https://evil.com/?music.youtube.com')).toBeNull();
    expect(validateTarget('https://rr1---sn.googlevideo.com/videoplayback')).toBeNull();
    expect(validateTarget(null)).toBeNull();
  });
});
