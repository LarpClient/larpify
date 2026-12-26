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

export function WaveCanvas({ shape, pointer, canvasRef, className, ...events }: {
  shape: Shape;
  /** Changed in place by whoever handles the pointer; read on every frame. */
  pointer: Pointer;
  canvasRef: MutableRefObject<HTMLCanvasElement | null>;
} & Omit<React.CanvasHTMLAttributes<HTMLCanvasElement>, 'ref'>) {
  const saved = useSettings((s) => s.eqGains);
  const enabled = useSettings((s) => s.eqEnabled);
  const still = useSettings((s) => s.reduceMotion);
  const playing = usePlayer((s) => s.status === 'playing');
  const hue = useWaveHue();
  // The draw loop reads the newest values from here without restarting.
  const shown = useRef({ shape, pointer, enabled, playing, hue, still, gains: eqGainsFor(saved) });
  shown.current = { shape, pointer, enabled, playing, hue, still, gains: eqGainsFor(saved) };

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
    const sizes = new ResizeObserver(() => { size = { width: canvas.clientWidth, height: canvas.clientHeight }; });
    sizes.observe(canvas);

    const draw = (time: number) => {
      frame = requestAnimationFrame(draw);
      if (time - last < every) return;
      last = time;
      const ratio = Math.min(1.5, window.devicePixelRatio || 1);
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
