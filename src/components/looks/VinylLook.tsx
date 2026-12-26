/** Experimental "Vinyl": the record slides out of its sleeve and turns while the song plays. */
import { useEffect, useRef } from 'react';
import type { Track } from '@/core/types';
import { useT } from '@/i18n';
import { artistNames, artworkUrl, cn, formatTime } from '@/lib/utils';
import { usePlayer } from '@/player/store';
import { useSettings } from '@/stores/settings';
import { Artwork } from '../Artwork';
import { Equalizer } from '../Equalizer';
import { ProgressBar, TransportControls } from '../PlayerControls';
import { VideoSlot } from '../VideoHost';
import { LookActions, useSungLine } from './shared';

/** The cover shrunk to a few pixels and stretched over the screen: a soft wash with no costly blur. */
function Wash({ url }: { url: string | undefined }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 16, 16);
    if (!url) return;
    const image = new Image();
    image.referrerPolicy = 'no-referrer';
    image.onload = () => ctx.drawImage(image, 0, 0, 16, 16);
    image.src = url;
    return () => { image.onload = null; };
  }, [url]);
  return <canvas ref={ref} width={16} height={16} aria-hidden="true" className="absolute inset-0 h-full w-full scale-125 opacity-55" />;
}

export function VinylLook({ track, video }: { track: Track | undefined; video: boolean }) {
  const t = useT();
  const url = artworkUrl(track?.artwork, 1200);
  const playing = usePlayer((s) => s.status === 'playing');
  const queue = usePlayer((s) => s.queue);
  const index = usePlayer((s) => s.index);
  const still = useSettings((s) => s.reduceMotion);
  const { now } = useSungLine(track);
  const from = Math.max(0, index - 2);
  const nearby = queue.slice(from, from + 6);

  return (
    <>
      <Wash url={url} />
      <div className="vinyl-shade pointer-events-none absolute inset-0" />
      <div className="vinyl-layout relative flex h-full flex-col items-center gap-8 overflow-y-auto overflow-x-hidden px-5 pb-6 pt-24 min-[900px]:flex-row min-[900px]:justify-center min-[900px]:gap-[5vw] min-[900px]:pt-16 min-[900px]:[align-items:safe_center]">
        <div className="vinyl-deck flex shrink-0 flex-col items-center gap-5">
          <div className="relative" style={{ width: 'calc(var(--s) * 1.5)', height: 'var(--s)' }}>
            <div className={cn('vinyl-disc', (!playing || still) && 'vinyl-held')}>
              <div className="vinyl-label" style={url ? { backgroundImage: `url(${JSON.stringify(url)})` } : undefined} />
              <div className="vinyl-hole" />
            </div>
            <div className="vinyl-sheen" />
            <div className="vinyl-sleeve">
              {video ? <VideoSlot priority={12} className="h-full w-full" /> : <Artwork src={track?.artwork} size={1200} className="h-full w-full" rounded="rounded-xl" eager />}
            </div>
            <svg className={cn('vinyl-arm', !playing && 'vinyl-arm-up')} viewBox="0 0 260 400" aria-hidden="true">
              <g>
                <path d="M200 46 190 210 150 300" fill="none" stroke="#C9C4D6" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
                <rect x="128" y="290" width="34" height="48" rx="8" fill="#2B2737" transform="rotate(26 145 314)" />
                <circle cx="139" cy="334" r="4" fill="#FF9A6B" />
                <circle cx="200" cy="46" r="30" fill="#2B2737" stroke="#57506B" strokeWidth="3" />
                <circle cx="200" cy="46" r="10" fill="#C9C4D6" />
              </g>
            </svg>
          </div>
          <ProgressBar className="look-progress w-full" />
          <TransportControls size="lg" />
        </div>

        <div className="w-full min-w-0 max-w-[460px] shrink-0 min-[900px]:shrink">
          {track?.album && <p className="truncate text-sm font-semibold text-[#FF9A6B]">{track.album.name}</p>}
          <h1 className="vinyl-title line-clamp-3 font-display font-black">{track?.title ?? t('player.nothing')}</h1>
          <p className="mt-2 truncate text-lg font-semibold text-white/80">{track ? artistNames(track.artists) : ''}</p>
          <p key={now} className="look-line mt-5 min-h-[3.5rem] font-display text-xl font-bold leading-snug" aria-live="polite">{now}</p>
          <div className="vinyl-rows">
            {nearby.map((song, i) => {
              const at = from + i;
              const current = at === index;
              return (
                <button key={`${song.id}-${at}`} type="button" onClick={() => usePlayer.getState().jumpTo(at)} className={cn('vinyl-row', current && 'vinyl-row-on')}>
                  <span className="flex w-6 shrink-0 justify-center text-sm text-white/50">{current ? <Equalizer className={playing ? undefined : '[&>span]:![animation-play-state:paused]'} /> : at + 1}</span>
                  <span className={cn('min-w-0 flex-1 truncate text-left', current && 'font-semibold text-[#FF9A6B]')}>{song.title}</span>
                  <span className="text-sm tabular-nums text-white/45">{formatTime(song.durationSec)}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-4 flex justify-center min-[900px]:justify-start"><LookActions track={track} /></div>
        </div>
      </div>
    </>
  );
}
