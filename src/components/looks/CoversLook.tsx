/** Experimental "Covers": the queue as a row of sleeves, the playing one in front. */
import type { Track } from '@/core/types';
import { useT } from '@/i18n';
import { artistNames, artworkUrl } from '@/lib/utils';
import { usePlayer } from '@/player/store';
import { Artwork } from '../Artwork';
import { ProgressBar, TransportControls } from '../PlayerControls';
import { VideoSlot } from '../VideoHost';
import { LookActions } from './shared';
import { Wash } from './Wash';

export function CoversLook({ track, video }: { track: Track | undefined; video: boolean }) {
  const t = useT();
  const queue = usePlayer((s) => s.queue);
  const index = usePlayer((s) => s.index);
  const jumpTo = usePlayer((s) => s.jumpTo);
  return (
    <>
      <Wash url={artworkUrl(track?.artwork, 64)} className="scale-125 opacity-35" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/30 to-[#0c0b10]/95" />
      <div className="relative flex h-full flex-col items-center justify-center gap-4 px-4 pb-4 pt-16">
        <div className="covers-row">
          {[-2, -1, 1, 2].map((step) => {
            const song = queue[index + step];
            if (!song) return null;
            return (
              <button key={`${song.id}-${index + step}`} type="button" className="covers-side" data-step={step} aria-label={song.title} title={song.title} onClick={() => jumpTo(index + step)}>
                <Artwork src={song.artwork} size={400} className="h-full w-full" rounded="rounded-2xl" />
              </button>
            );
          })}
          <div className="covers-front">
            {video ? <VideoSlot priority={12} className="h-full w-full !rounded-3xl" /> : <Artwork src={track?.artwork} size={1200} className="h-full w-full shadow-2xl" rounded="rounded-3xl" eager />}
          </div>
        </div>
        <div className="max-w-3xl text-center">
          <h1 className="truncate font-display text-3xl font-black sm:text-4xl">{track?.title ?? t('player.nothing')}</h1>
          <p className="truncate text-base text-white/65">{track ? artistNames(track.artists) : ''}</p>
        </div>
        <ProgressBar className="look-progress w-full max-w-[560px]" />
        <TransportControls size="lg" />
        <LookActions track={track} />
      </div>
    </>
  );
}
