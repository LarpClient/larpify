import { TtlCache } from '@/lib/cache';
import { artworkUrl } from '@/lib/utils';

/** Extracts a vivid dominant colour from artwork for dynamic gradients. */
const cache = new TtlCache<string>(30 * 60 * 1000, 64);
export const FALLBACK = '#2a3a1c';

const SAMPLE_SIZE = 24;
let sharedCtx: CanvasRenderingContext2D | null | undefined;
function getSharedCtx(): CanvasRenderingContext2D | null {
  if (sharedCtx !== undefined) return sharedCtx;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = SAMPLE_SIZE;
  c.height = SAMPLE_SIZE;
  sharedCtx = c.getContext('2d', { willReadFrequently: true });
  return sharedCtx;
}

export function peekDominantColor(url: string | undefined): string | undefined {
  if (!url) return FALLBACK;
  const thumb = artworkUrl(url, 64) ?? url;
  return cache.get(thumb);
}

export function dominantColor(url: string | undefined): Promise<string> {
  if (!url) return Promise.resolve(FALLBACK);
  const thumb = artworkUrl(url, 64) ?? url;
  return cache.wrap(thumb, () => new Promise<string>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    const cleanup = () => {
      img.onload = null;
      img.onerror = null;
      img.src = '';
    };
    img.onload = () => {
      try {
        const ctx = getSharedCtx();
        if (!ctx) { cleanup(); return resolve(FALLBACK); }
        ctx.clearRect(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
        ctx.drawImage(img, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
        const { data } = ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
        cleanup();
        resolve(pickColor(data));
      } catch {
        cleanup();
        resolve(hashColor(url));
      }
    };
    img.onerror = () => {
      cleanup();
      resolve(hashColor(url));
    };
    img.src = thumb;
  }));
}

/** Weighted by saturation so vivid colours win over greys. */
export function pickColor(data: Uint8ClampedArray | number[]): string {
  let r = 0, g = 0, b = 0, w = 0;
  for (let i = 0; i < data.length; i += 4) {
    const R = data[i], G = data[i + 1], B = data[i + 2];
    const max = Math.max(R, G, B), min = Math.min(R, G, B);
    const l = (max + min) / 2;
    if (l < 20 || l > 235) continue;
    const sat = max === 0 ? 0 : (max - min) / max;
    const weight = 0.15 + sat * sat * 3;
    r += R * weight; g += G * weight; b += B * weight; w += weight;
  }
  if (!w) return FALLBACK;
  return toneDown(r / w, g / w, b / w);
}

/** Keeps gradients readable behind white text. */
function toneDown(r: number, g: number, b: number): string {
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const k = lum > 120 ? 120 / lum : 1;
  const h = (n: number) => Math.round(Math.min(255, n * k)).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

function hashColor(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  const hue = h % 360;
  const f = (n: number) => {
    const k = (n + hue / 30) % 12;
    const c = 0.28 - 0.45 * Math.min(0.28, 1 - 0.28) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}
