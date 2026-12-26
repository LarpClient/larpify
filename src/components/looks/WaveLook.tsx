/** Experimental "Wave": the cover and title, and under them the equalizer in the cover's colour. */
import { useRef } from 'react';
import type { Track } from '@/core/types';
import { useT } from '@/i18n';
import type { Pointer, Shape } from '@/lib/waves';
import { artistNames, artworkUrl, cn } from '@/lib/utils';
import { Artwork } from '../Artwork';
import { ProgressBar, TransportControls } from '../PlayerControls';
import { VideoSlot } from '../VideoHost';
import { useWaveHue, WaveCanvas } from '../wave/WaveCanvas';
import { useWaveGrab, WaveLabels } from '../wave/waveControls';
import '../wave/wave.css';
import { LookActions } from './shared';
import { Wash } from './Wash';

const SHAPE: Shape = { mid: 0.8, span: 0.13, reach: 0.66 };

export function WaveLook({ track, video }: { track: Track | undefined; video: boolean }) {
  const t = useT();
  const url = artworkUrl(track?.artwork, 1200);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const pointer = useRef<Pointer>({ hover: null, held: null }).current;
  const grab = useWaveGrab(pointer, SHAPE, () => canvas.current);
  const hue = useWaveHue();

  return (
    <>
      <Wash url={url} className="scale-125 opacity-45" />
      <div className="wave-shade pointer-events-none absolute inset-0" />
      <div className="wave-glow pointer-events-none" style={{ background: `radial-gradient(75% 65% at 55% 0%, hsl(${hue} 55% 36% / .75), transparent 72%)` }} />
      <WaveCanvas shape={SHAPE} pointer={pointer} canvasRef={canvas} className={cn('wave-look-sea', 'onPointerDown' in grab && 'wave-grabbable')} {...grab} />
      <WaveLabels className="pointer-events-none absolute inset-x-0 bottom-3" />
      {/* The text lets the pointer through to the wave behind it; only the controls catch it. */}
      <div className="wave-look pointer-events-none relative flex h-full flex-col items-center px-5 pt-20 text-center">
        {video ? (
          // YouTube's own player has to stay visible while it is the one playing.
          <VideoSlot priority={12} className="pointer-events-auto aspect-video w-[min(80vw,56vh,620px)] shrink-0 !rounded-3xl" />
        ) : (
          <Artwork src={track?.artwork} size={1200} className="wave-cover shrink-0 shadow-2xl" rounded="rounded-3xl" eager />
        )}
        <h1 className="wave-title mt-5 line-clamp-2 max-w-5xl font-display font-black">{track?.title ?? t('player.nothing')}</h1>
        <p className="mt-1 max-w-3xl truncate text-lg font-semibold text-white/70">
          {track ? [artistNames(track.artists), track.album?.name].filter(Boolean).join('  ·  ') : ''}
        </p>
        <div className="pointer-events-auto mt-4 flex flex-wrap items-center justify-center gap-x-8 gap-y-3">
          <TransportControls size="lg" />
          <LookActions track={track} />
        </div>
        <ProgressBar className="look-progress pointer-events-auto mt-2 w-full max-w-[560px]" />
      </div>
    </>
  );
}
