import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { usePlayer } from '@/player/store';
import { useSettings } from '@/stores/settings';
import { useUi } from '@/stores/ui';
import { useNotifications } from '@/stores/notifications';
import { IDB_BACKDROP_SENTINEL, loadBackdropBlob } from '@/lib/backdropStore';
import { artworkUrl } from '@/lib/utils';
import { dominantColor, FALLBACK } from '@/services/color';

/** Relative luminance of a #rrggbb colour (0 = black, 1 = white). */
function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 0.5;
  const n = parseInt(m[1], 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** Lifts a (toned-down) artwork colour into a bright, saturated accent usable on dark panels. */
export function vividAccent(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '#8ab4f8';
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0;
  const d = max - min;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const l0 = (max + min) / 2;
  const s0 = d ? d / (1 - Math.abs(2 * l0 - 1)) : 0;
  const s = d ? Math.max(0.55, Math.min(0.9, s0 * 1.3)) : 0.1; // greys stay greyish
  const l = 0.68;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const mm = l - c / 2;
  const [rr, gg, bb] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const to = (v: number) => Math.round((v + mm) * 255).toString(16).padStart(2, '0');
  return `#${to(rr)}${to(gg)}${to(bb)}`;
}

/**
 * For "dynamic" themes (Lucid): sets --dyn / --dyn-fg on <html> from the dominant
 * colour of the current artwork. Theme tokens reference var(--dyn), so the whole
 * palette follows the music. Renders nothing.
 */
export function DynamicAccent() {
  const art = usePlayer((s) => s.queue[s.index]?.artwork);
  useEffect(() => {
    const root = document.documentElement;
    let alive = true;
    if (!art) {
      root.style.removeProperty('--dyn');
      root.style.removeProperty('--dyn-fg');
      return;
    }
    void dominantColor(art)
      .then((c) => {
        if (!alive || !c || c === FALLBACK) return;
        const accent = vividAccent(c);
        root.style.setProperty('--dyn', accent);
        root.style.setProperty('--dyn-fg', luminance(accent) > 0.32 ? '#0b0d12' : '#ffffff');
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [art]);
  useEffect(() => () => {
    document.documentElement.style.removeProperty('--dyn');
    document.documentElement.style.removeProperty('--dyn-fg');
  }, []);
  return null;
}

/** Blurred copy of the current artwork (or custom user image/GIF/video) behind translucent panels. */
export function ArtBackdrop() {
  const art = usePlayer((s) => s.queue[s.index]?.artwork);
  const customUrl = useSettings((s) => s.customBackdropUrl);
  const customType = useSettings((s) => s.customBackdropType);
  const customBlur = useSettings((s) => s.customBackdropBlur);
  const customDim = useSettings((s) => s.customBackdropDim);
  const fullscreen = useUi((s) => s.fullscreen);
  const hasWrapped = useNotifications((s) => !!s.activeWrapped);
  const occluded = fullscreen || hasWrapped;
  // Heavily blurred backdrop needs only a 64px texture (cuts decoded bitmap VRAM ~4x).
  const url = art ? artworkUrl(art, 64) : undefined;
  const [failed, setFailed] = useState<string | null>(null);
  const [idbUrl, setIdbUrl] = useState<string | null>(null);

  useEffect(() => {
    if (customUrl !== IDB_BACKDROP_SENTINEL) {
      setIdbUrl(null);
      return;
    }
    let alive = true;
    let created: string | null = null;
    void loadBackdropBlob().then((blob) => {
      if (!alive || !blob) return;
      created = URL.createObjectURL(blob);
      setIdbUrl(created);
    });
    return () => {
      alive = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [customUrl]);

  if (occluded) return null;

  const resolvedCustomUrl = customUrl === IDB_BACKDROP_SENTINEL ? idbUrl : customUrl;
  if (resolvedCustomUrl) {
    const dimAlpha = Math.min(0.92, Math.max(0, customDim / 100));
    const filter = customBlur > 0 ? `blur(${customBlur}px) saturate(1.15)` : undefined;
    return (
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden>
        {customType === 'video' ? (
          <video
            key={resolvedCustomUrl}
            src={resolvedCustomUrl}
            autoPlay
            loop
            muted
            playsInline
            className="absolute inset-[-4%] h-[108%] w-[108%] object-cover"
            style={{ filter }}
          />
        ) : (
          <img
            key={resolvedCustomUrl}
            src={resolvedCustomUrl}
            alt=""
            decoding="async"
            referrerPolicy="no-referrer"
            draggable={false}
            className="absolute inset-[-4%] h-[108%] w-[108%] object-cover"
            style={{ filter }}
          />
        )}
        <div className="absolute inset-0" style={{ background: `rgb(0 0 0 / ${dimAlpha})` }} />
      </div>
    );
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden>
      <AnimatePresence>
        {url && failed !== url && (
          <motion.img
            key={url}
            src={url}
            alt=""
            decoding="async"
            referrerPolicy="no-referrer"
            draggable={false}
            onError={() => setFailed(url)}
            className="absolute inset-[-10%] h-[120%] w-[120%] object-cover"
            style={{ filter: 'blur(36px) saturate(1.55) brightness(.75)' }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.55 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.2 }}
          />
        )}
      </AnimatePresence>
      <div className="absolute inset-0" style={{ background: 'radial-gradient(120% 90% at 50% 0%, transparent 25%, rgb(0 0 0 / 0.55) 100%)' }} />
    </div>
  );
}
