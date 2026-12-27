/** The cover in the "Winyl" interface: a sleeve with its record out to the right, turning while the song plays. */
import type { Track } from '@/core/types';
import { artworkUrl, cn } from '@/lib/utils';
import { usePlayer } from '@/player/store';
import { useSettings } from '@/stores/settings';
import { Artwork } from './Artwork';
import { VideoSlot } from './VideoHost';
import './looks/looks.css';

export function PanelVinyl({ track, video }: { track: Track; video: boolean }) {
  const playing = usePlayer((s) => s.status === 'playing');
  const still = useSettings((s) => s.reduceMotion || s.liteMode);
  const url = artworkUrl(track.artwork, 360);
  return (
    <div className="panel-vinyl">
      <div className={cn('vinyl-disc', (!playing || still) && 'vinyl-held')}>
        <div className="vinyl-label" style={url ? { backgroundImage: `url(${JSON.stringify(url)})` } : undefined} />
        <div className="vinyl-hole" />
      </div>
      <div className="vinyl-sheen" />
      {/* YouTube's player has to stay visible while it plays, so it is the sleeve then. */}
      <div className="vinyl-sleeve">
        {video ? <VideoSlot priority={2} className="h-full w-full" /> : <Artwork src={track.artwork} size={360} className="h-full w-full" rounded="rounded-xl" eager />}
      </div>
    </div>
  );
}
