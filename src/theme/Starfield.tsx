import { useEffect, useRef } from 'react';
import { useSettings } from '@/stores/settings';
import { useUi } from '@/stores/ui';
import { useNotifications } from '@/stores/notifications';

const STAR_COLORS = ['#eff2ff', '#c8b8ff'] as const;

interface Star {
  x: number;
  y: number;
  r: number;
  base: number;
  speed: number;
  phase: number;
  colorIdx: 0 | 1;
  glow: boolean;
}

/**
 * Animated night sky for Cosmos / Cyberpunk themes.
 * Ultra-low CPU/GPU: 1x backing resolution, 2 pre-batched color buckets,
 * fast fillRect for sub-pixel stars, ~15 FPS throttle, and automatic pause
 * when hidden or completely occluded by Fullscreen Player / Wrapped.
 */
export function Starfield() {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduceMotion = useSettings((s) => s.reduceMotion);
  const fullscreen = useUi((s) => s.fullscreen);
  const hasWrapped = useNotifications((s) => !!s.activeWrapped);
  const occluded = fullscreen || hasWrapped;

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d', { alpha: true });
    if (!canvas || !ctx) return;

    let raf = 0;
    let lastDraw = 0;
    let w = 0;
    let h = 0;
    let stars: Star[] = [];

    const seed = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = w;
      canvas.height = h;
      const count = Math.min(180, Math.max(55, Math.round((w * h) / 9500)));
      stars = Array.from({ length: count }, () => {
        const big = Math.random() < 0.06;
        const r = big ? 1.1 + Math.random() * 0.8 : 0.45 + Math.random() * 0.65;
        return {
          x: Math.random() * w,
          y: Math.random() * h,
          r,
          base: 0.35 + Math.random() * 0.6,
          speed: 0.4 + Math.random() * 1.4,
          phase: Math.random() * Math.PI * 2,
          colorIdx: Math.random() < 0.25 ? 1 : 0,
          glow: r > 1.1,
        };
      });
      // Group by color bucket so fillStyle is set only twice per frame.
      stars.sort((a, b) => a.colorIdx - b.colorIdx);
    };

    const drawFrame = (t: number) => {
      const time = t / 1000;
      ctx.clearRect(0, 0, w, h);
      let activeColor = -1;
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        if (s.colorIdx !== activeColor) {
          activeColor = s.colorIdx;
          ctx.fillStyle = STAR_COLORS[activeColor];
        }
        const tw = reduceMotion ? 1 : 0.55 + 0.45 * Math.sin(time * s.speed + s.phase);
        const x = reduceMotion ? s.x : (s.x + time * s.r * 2.2) % w;
        ctx.globalAlpha = s.base * tw;
        if (s.r <= 1.05) {
          const d = s.r * 2;
          ctx.fillRect(x - s.r, s.y - s.r, d, d);
        } else {
          ctx.beginPath();
          ctx.arc(x, s.y, s.r, 0, Math.PI * 2);
          ctx.fill();
          if (s.glow) {
            ctx.globalAlpha = s.base * tw * 0.25;
            ctx.beginPath();
            ctx.arc(x, s.y, s.r * 2.8, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      ctx.globalAlpha = 1;
    };

    const loop = (t: number) => {
      if (document.hidden || occluded) {
        raf = 0;
        return;
      }
      if (t - lastDraw >= 66) { // ~15 FPS — smooth for gentle star drift, ~25% less CPU/GPU
        lastDraw = t;
        drawFrame(t);
      }
      if (!reduceMotion) raf = requestAnimationFrame(loop);
    };

    const start = () => {
      if (raf || occluded) return;
      if (reduceMotion) drawFrame(0);
      else if (!document.hidden) raf = requestAnimationFrame(loop);
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
      } else {
        lastDraw = 0;
        start();
      }
    };

    let resizeTimer = 0;
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        seed();
        drawFrame(performance.now());
      }, 150);
    };

    seed();
    drawFrame(0);
    if (!reduceMotion && !document.hidden && !occluded) raf = requestAnimationFrame(loop);
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.clearTimeout(resizeTimer);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [reduceMotion, occluded]);

  return (
    <canvas
      ref={ref}
      aria-hidden
      className="pointer-events-none fixed inset-0 z-0 h-full w-full"
      style={{
        background:
          'radial-gradient(60% 60% at 78% 15%, rgba(110, 70, 255, 0.16), transparent 100%), radial-gradient(50% 50% at 10% 90%, rgba(60, 120, 255, 0.10), transparent 100%)',
      }}
    />
  );
}
