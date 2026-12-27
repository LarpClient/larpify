/** Experimental "Words": the lyrics large, the song in a bar along the bottom. */
import type { Track } from '@/core/types';
import { useT } from '@/i18n';
import { artistNames, artworkUrl } from '@/lib/utils';
import { Artwork } from '../Artwork';
import { LyricsView } from '../LyricsView';
import { ProgressBar, TransportControls } from '../PlayerControls';
import { VideoSlot } from '../VideoHost';
import { useWaveHue } from '../wave/WaveCanvas';
import { LookActions } from './shared';
import { Wash } from './Wash';

export function LyricsLook({ track, video }: { track: Track | undefined; video: boolean }) {
  const t = useT();
  const hue = useWaveHue();
  return (
    <>
      <Wash url={artworkUrl(track?.artwork, 64)} className="scale-125 opacity-55" />
      <div className="pointer-events-none absolute inset-0" style={{ background: `linear-gradient(180deg, hsl(${hue} 45% 30% / .55), rgb(14 10 28 / .9))` }} />
      <div className="relative flex h-full flex-col pt-20">
        <div className="flex min-h-0 flex-1 gap-6 px-4 sm:px-16">
          <div className="look-lyrics min-h-0 max-w-4xl flex-1"><LyricsView track={track} large /></div>
          {/* YouTube's own player has to stay visible while it is the one playing. */}
          {video && <VideoSlot priority={12} className="aspect-video w-[min(32vw,520px)] shrink-0 self-center max-md:hidden" />}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 bg-black/35 px-5 py-4 sm:px-10">
          <div className="flex min-w-0 items-center gap-4">
            <Artwork src={track?.artwork} size={160} className="h-16 w-16 shrink-0" rounded="rounded-xl" />
            <div className="min-w-0">
              <h1 className="max-w-[260px] truncate text-lg font-extrabold">{track?.title ?? t('player.nothing')}</h1>
              <p className="max-w-[260px] truncate text-sm text-white/65">{track ? artistNames(track.artists) : ''}</p>
            </div>
          </div>
          <div className="flex min-w-[280px] flex-1 flex-col items-center gap-1">
            <TransportControls size="lg" />
            <ProgressBar className="look-progress w-full max-w-[560px]" />
          </div>
          <LookActions track={track} />
        </div>
      </div>
    </>
  );
}
