import { useEffect, useRef } from 'react';
import { usePlayer } from '@/player/store';
import { useSettings } from '@/stores/settings';

/**
 * Animated, procedural visualizer. Optimized for low CPU:
 * 30 FPS throttle, capped DPR, pauses automatically when hidden or idle.
 */
export function Visualizer({ color: colorProp, bars = 48, className = '', mode = 'bars' }: { color?: string; bars?: number; className?: string; mode?: 'bars' | 'wave' }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const enabled = useSettings((s) => s.visualizer && !s.reduceMotion);
  const theme = useSettings((s) => s.colorTheme);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !enabled) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resolveColor = () => {
      canvas.style.color = colorProp ?? 'var(--accent)';
      const computed = getComputedStyle(canvas).color;
      return toHex(computed || colorProp || getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#b5ff65');
    };

    let color = resolveColor();
    let raf = 0;
    let lastDraw = 0;
    let energy = 0;
    let w = 0;
    let h = 0;
    let onScreen = true;
    let barGrad: CanvasGradient | null = null;
    const heights = new Float32Array(bars);
    const seeds = Array.from({ length: bars }, (_, i) => (Math.sin(i * 12.9898) * 43758.5453) % 1);

    const rebuildGrad = () => {
      if (h > 0) {
        barGrad = ctx.createLinearGradient(0, 0, 0, h);
        barGrad.addColorStop(0, color);
        barGrad.addColorStop(1, `${color}22`);
      }
    };

    const syncSize = () => {
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      if (w > 0 && h > 0 && (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr))) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        rebuildGrad();
      }
    };

    const draw = (time: number) => {
      if (document.hidden || !onScreen) {
        raf = 0;
        return;
      }
      if (time - lastDraw < 42) { // ~24 FPS — smooth visual, ~20% less CPU than 30 FPS
        raf = requestAnimationFrame(draw);
        return;
      }
      lastDraw = time;
      if (!w || !h) {
        raf = 0;
        return;
      }

      ctx.clearRect(0, 0, w, h);
      const status = usePlayer.getState().status;
      const target = status === 'playing' ? 1 : status === 'buffering' || status === 'loading' ? 0.25 : 0.06;
      energy += (target - energy) * 0.08;
      const tt = time / 1000;

      if (mode === 'bars') {
        const gap = 3;
        const bw = (w - gap * (bars - 1)) / bars;
        ctx.fillStyle = barGrad ?? color;
        for (let i = 0; i < bars; i++) {
          const s = Math.abs(seeds[i]);
          const n = 0.5 + 0.5 * Math.sin(tt * (2.1 + s * 3) + i * 0.45) * Math.sin(tt * (1.3 + s) + i * 0.17);
          const beat = 0.6 + 0.4 * Math.max(0, Math.sin(tt * Math.PI * 2 * 1.9));
          const env = Math.sin((i / (bars - 1)) * Math.PI) * 0.6 + 0.4;
          const targetH = (0.08 + n * env * beat) * energy;
          heights[i] += (targetH - heights[i]) * 0.22;
          const bh = Math.max(2, heights[i] * h);
          const x = i * (bw + gap);
          ctx.beginPath();
          ctx.roundRect(x, h - bh, bw, bh, Math.min(3, bw / 2));
          ctx.fill();
        }
      } else {
        for (let layer = 0; layer < 3; layer++) {
          ctx.beginPath();
          const amp = h * 0.18 * energy * (1 - layer * 0.25);
          for (let x = 0; x <= w; x += 6) {
            const y = h / 2 + Math.sin(x * 0.012 + tt * (1.2 + layer * 0.4)) * amp * Math.sin(x * 0.004 + tt * 0.6 + layer);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = `${color}${['cc', '66', '33'][layer]}`;
          ctx.lineWidth = 2.5 - layer * 0.6;
          ctx.stroke();
        }
      }

      // Stop looping once paused and settled to save 100% CPU when idle.
      if (status !== 'playing' && status !== 'buffering' && status !== 'loading' && Math.abs(energy - 0.06) < 0.005) {
        raf = 0;
        return;
      }
      raf = requestAnimationFrame(draw);
    };

    const kick = () => {
      if (!raf && !document.hidden && onScreen && w > 0 && h > 0) raf = requestAnimationFrame(draw);
    };

    const unsub = usePlayer.subscribe((s, prev) => {
      if (s.status !== prev.status) kick();
    });
    const onVis = () => {
      if (document.hidden && raf) { cancelAnimationFrame(raf); raf = 0; }
      else if (!document.hidden) kick();
    };
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { syncSize(); kick(); }) : null;
    ro?.observe(canvas);
    const io = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver((entries) => {
          onScreen = entries[0]?.isIntersecting ?? true;
          if (!onScreen && raf) { cancelAnimationFrame(raf); raf = 0; }
          else if (onScreen) kick();
        })
      : null;
    io?.observe(canvas);
    const mo = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => {
          const next = resolveColor();
          if (next !== color) {
            color = next;
            rebuildGrad();
            kick();
          }
        })
      : null;
    mo?.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] });
    document.addEventListener('visibilitychange', onVis);
    syncSize();
    kick();

    return () => {
      if (raf) cancelAnimationFrame(raf);
      unsub();
      ro?.disconnect();
      io?.disconnect();
      mo?.disconnect();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [colorProp, bars, enabled, mode, theme]);

  if (!enabled) return null;
  return <canvas ref={ref} className={className} aria-hidden />;
}

function toHex(c: string): string {
  const trimmed = c.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed;
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) return '#' + [...trimmed.slice(1)].map((x) => x + x).join('');
  const rgb = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/i.exec(trimmed);
  if (rgb) {
    const ch = (s: string) => Math.max(0, Math.min(255, Number(s))).toString(16).padStart(2, '0');
    return `#${ch(rgb[1])}${ch(rgb[2])}${ch(rgb[3])}`;
  }
  return '#b5ff65';
}
