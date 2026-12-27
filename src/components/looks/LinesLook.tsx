/** Experimental "Lines": thin waves across the screen that move with the song. */
import { useEffect, useRef } from 'react';
import type { Track } from '@/core/types';
import { useT } from '@/i18n';
import { levels, newScene } from '@/lib/eqVisual';
import { artistNames } from '@/lib/utils';
import { beatLevels } from '@/lib/waves';
import { usePlayer } from '@/player/store';
import { useSettings } from '@/stores/settings';
import { Artwork } from '../Artwork';
import { ProgressBar, TransportControls } from '../PlayerControls';
import { VideoSlot } from '../VideoHost';
import { useWaveHue } from '../wave/WaveCanvas';
import { LookActions } from './shared';

function useLines() {
  const ref = useRef<HTMLCanvasElement>(null);
  const hue = useWaveHue();
  const shownHue = useRef(hue);
  shownHue.current = hue;
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const sound = newScene();
    const smooth: number[] = [];
    let frame = 0;
    let last = 0;
    const draw = (time: number) => {
      frame = requestAnimationFrame(draw);
      const { liteMode, reduceMotion } = useSettings.getState();
      if (time - last < (liteMode ? 32 : 15.5)) return;
      last = time;
      const ratio = Math.min(liteMode ? 1 : 1.5, window.devicePixelRatio || 1);
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const playing = usePlayer.getState().status === 'playing' && !reduceMotion;
      let heard = levels(sound, time, playing);
      if (playing && !sound.live) heard = beatLevels(time, heard.length);
      heard.forEach((v, i) => { smooth[i] = (smooth[i] ?? v) + (v - (smooth[i] ?? v)) * (v > (smooth[i] ?? v) ? 0.25 : 0.08); });
      const lines = liteMode ? 13 : 26;
      const t = reduceMotion ? 0 : time / 1000;
      ctx.lineWidth = 1.4;
      for (let k = 0; k < lines; k++) {
        const share = k / (lines - 1);
        ctx.strokeStyle = `hsl(${(shownHue.current - 30 + share * 100) % 360} 90% ${72 - share * 34}% / ${0.9 - share * 0.6})`;
        ctx.beginPath();
        for (let x = 0; x <= width; x += 8) {
          const p = x / width;
          const at = p * (smooth.length - 1);
          const low = Math.floor(at);
          const level = smooth[low]! + (smooth[Math.min(low + 1, smooth.length - 1)]! - smooth[low]!) * (at - low);
          // Tall in the middle, still at the edges.
          const room = Math.exp(-(((p - 0.5) / 0.34) ** 2));
          const y = height / 2 + share * 60 - 30 + Math.sin(p * 15 + share * 5.5 + t * 1.6) * level * room * height * 0.34 * (1 - share * 0.4) + Math.sin(p * 35 - share * 3.4 - t * 2.3) * level * 14;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);
  return ref;
}

export function LinesLook({ track, video }: { track: Track | undefined; video: boolean }) {
  const t = useT();
  const canvas = useLines();
  return (
    <>
      <canvas ref={canvas} aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-[12%] h-[58%] w-full" />
      <div className="relative flex h-full flex-col items-center px-5 pb-4 pt-20 text-center">
        <div className="flex min-h-0 flex-1 items-center">
          {video ? <VideoSlot priority={12} className="aspect-video w-[min(80vw,52vh,580px)] !rounded-3xl" /> : <Artwork src={track?.artwork} size={1200} className="wave-cover shadow-2xl" rounded="rounded-3xl" eager />}
        </div>
        <h1 className="wave-title line-clamp-2 max-w-5xl font-display font-black">{track?.title ?? t('player.nothing')}</h1>
        <p className="max-w-3xl truncate text-lg text-white/65">{track ? artistNames(track.artists) : ''}</p>
        <ProgressBar className="look-progress mt-3 w-full max-w-[560px]" />
        <div className="mt-2 flex flex-wrap items-center justify-center gap-x-8 gap-y-3">
          <TransportControls size="lg" />
          <LookActions track={track} />
        </div>
      </div>
    </>
  );
}
