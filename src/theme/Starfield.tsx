import { useEffect, useRef } from 'react';
import { useSettings } from '@/stores/settings';

/**
 * Animated night sky for the Cosmos theme.
 * Optimized for low CPU/RAM: 1x backing resolution, pre-computed colors,
 * CSS nebula gradients (not redrawn per frame), ~20 FPS throttle, and
 * automatic pause when the window is hidden/minimized.
 */
export function Starfield() {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduceMotion = useSettings((s) => s.reduceMotion);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d', { alpha: true });
    if (!canvas || !ctx) return;

    let raf = 0;
    let lastDraw = 0;
    let w = 0;
    let h = 0;
    let stars: Array<{ x: number; y: number; r: number; base: number; speed: number; phase: number; color: string; glow: boolean }> = [];

    const seed = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      // 1x backing store avoids 4x VRAM/fill cost on HiDPI displays for soft stars.
      canvas.width = w;
      canvas.height = h;
      const count = Math.min(260, Math.max(60, Math.round((w * h) / 7000)));
      stars = Array.from({ length: count }, () => {
        const big = Math.random() < 0.06;
        const hue = Math.random() < 0.25 ? 255 + Math.round(Math.random() * 30) : 230;
        const r = big ? 1.1 + Math.random() * 0.8 : 0.4 + Math.random() * 0.65;
        return {
          x: Math.random() * w,
          y: Math.random() * h,
          r,
          base: 0.35 + Math.random() * 0.6,
          speed: 0.4 + Math.random() * 1.4,
          phase: Math.random() * Math.PI * 2,
          color: `hsl(${hue} 90% ${hue > 240 ? 82 : 96}%)`,
          glow: r > 1.1,
        };
      });
    };

    const drawFrame = (t: number) => {
      const time = t / 1000;
      ctx.clearRect(0, 0, w, h);
      for (const s of stars) {
        const tw = reduceMotion ? 1 : 0.55 + 0.45 * Math.sin(time * s.speed + s.phase);
        const x = reduceMotion ? s.x : (s.x + time * s.r * 2.2) % w;
        ctx.globalAlpha = s.base * tw;
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
        if (s.glow) {
          ctx.globalAlpha = s.base * tw * 0.25;
          ctx.beginPath();
          ctx.arc(x, s.y, s.r * 3.0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    };

    const loop = (t: number) => {
      if (document.hidden) {
        raf = 0;
        return;
      }
      if (t - lastDraw >= 50) { // ~20 FPS is indistinguishable for slow drifting stars
        lastDraw = t;
        drawFrame(t);
      }
      if (!reduceMotion) raf = requestAnimationFrame(loop);
    };

    const start = () => {
      if (raf) return;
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
      }, 120);
    };

    seed();
    drawFrame(0);
    if (!reduceMotion && !document.hidden) raf = requestAnimationFrame(loop);
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.clearTimeout(resizeTimer);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [reduceMotion]);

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
