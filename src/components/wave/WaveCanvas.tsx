/** The wave equalizer on a canvas, coloured after the cover of the song that plays. */
import { useEffect, useRef, type MutableRefObject } from 'react';
import { eqGainsFor } from '@/lib/audioFx';
import { useDominantColor } from '@/lib/hooks';
import { isMobileApp } from '@/lib/platform';
import { DEFAULT_HUE, drawSea, hueOf, newSea, type Pointer, type Shape } from '@/lib/waves';
import { usePlayer } from '@/player/store';
import { useSettings } from '@/stores/settings';

export function useWaveHue(): number {
  const art = usePlayer((s) => s.queue[s.index]?.artwork);
  const color = useDominantColor(art);
  return (art ? hueOf(color) : null) ?? DEFAULT_HUE;
}

export function WaveCanvas({ shape, pointer, canvasRef, className, aside = false, ...events }: {
  shape: Shape;
  /** Changed in place by whoever handles the pointer; read on every frame. */
  pointer: Pointer;
  canvasRef: MutableRefObject<HTMLCanvasElement | null>;
  /** Only a background here (dimmed behind lists): lite mode draws it rarely. */
  aside?: boolean;
} & Omit<React.CanvasHTMLAttributes<HTMLCanvasElement>, 'ref'>) {
  const saved = useSettings((s) => s.eqGains);
  const enabled = useSettings((s) => s.eqEnabled);
  const still = useSettings((s) => s.reduceMotion);
  const lite = useSettings((s) => s.liteMode);
  const playing = usePlayer((s) => s.status === 'playing');
  const hue = useWaveHue();
  // The draw loop reads the newest values from here without restarting.
  const shown = useRef({ shape, pointer, enabled, playing, hue, still, gains: eqGainsFor(saved) });
  shown.current = { shape, pointer, enabled, playing, hue, still, gains: eqGainsFor(saved) };
  const budget = useRef({ lite, aside });
  budget.current = { lite, aside };
  // When something last changed: a paused wave in lite mode settles and then stops.
  const changed = useRef(0);
  useEffect(() => { changed.current = performance.now(); }, [saved, enabled, playing, hue, still, lite, aside]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const sea = newSea(shown.current.hue);
    // Phones get half the frames: the picture is always on and the battery is small.
    const every = isMobileApp() ? 32 : 15.5;
    let frame = 0;
    let last = 0;
    let size = { width: canvas.clientWidth, height: canvas.clientHeight };
    const sizes = new ResizeObserver(() => {
      size = { width: canvas.clientWidth, height: canvas.clientHeight };
      changed.current = performance.now();
    });
    sizes.observe(canvas);

    const draw = (time: number) => {
      frame = requestAnimationFrame(draw);
      const { lite, aside } = budget.current;
      if (time - last < (lite ? (aside ? 99 : 32) : every)) return;
      const { pointer, playing } = shown.current;
      if (pointer.hover !== null || pointer.held !== null) changed.current = time;
      if (lite && !playing && time - changed.current > 2500) return;
      last = time;
      const ratio = Math.min(lite ? 1 : 1.5, window.devicePixelRatio || 1);
      const { width, height } = size;
      if (!width || !height) return;
      if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawSea(ctx, sea, { width, height, time, ...shown.current });
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
    };
  }, [canvasRef]);

  return <canvas ref={canvasRef} className={className} {...events} />;
}
