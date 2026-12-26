/** Start in the test interface "Fala": the lists on top, the wave you can pull below them. */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Heart, Play } from 'lucide-react';
import type { Track } from '@/core/types';
import { startDj, stopDj, useDj } from '@/dj/dj';
import { useT } from '@/i18n';
import { eqSupported } from '@/lib/audioFx';
import { artistNames, cn } from '@/lib/utils';
import { usePlayer } from '@/player/store';
import { useLibrary } from '@/stores/library';
import { Artwork } from '../Artwork';
import { DjIcon } from '../DjIcon';
import { useForYouRefresh, useMixes } from '../forYou/mixes';
import { PlaylistCover, Tile } from '../newui/tiles';
import '../newui/newui.css';
import { openPlaylistContextMenu } from '../PlaylistMenu';
import { VideoSlot, useYouTubeShowing } from '../VideoHost';
import { backdropCanvas, backdropPointer, BACKDROP_SHAPE } from './WaveBackdrop';
import { useWaveGrab, WavePresets } from './waveControls';

/** One of the six shortcuts at the top. */
function Quick({ to, cover, name, onPlay, onContextMenu }: { to: string; cover: React.ReactNode; name: string; onPlay?: () => void; onContextMenu?: (e: React.MouseEvent) => void }) {
  const t = useT();
  return (
    <div className="group relative flex h-14 items-center gap-3 overflow-hidden rounded-lg bg-white/[.08] hover:bg-white/[.14]" onContextMenu={onContextMenu}>
      <Link to={to} className="absolute inset-0" aria-label={name} />
      <div className="h-14 w-14 shrink-0 overflow-hidden">{cover}</div>
      <span className="min-w-0 flex-1 truncate pr-2 text-sm font-semibold">{name}</span>
      {onPlay && (
        <button type="button" className="nui-round relative mr-2 !h-9 !w-9 opacity-0 group-hover:opacity-100 focus-visible:opacity-100" aria-label={`${t('common.play')}: ${name}`} onClick={onPlay}>
          <Play className="ml-0.5 h-4 w-4" fill="currentColor" />
        </button>
      )}
    </div>
  );
}

export default function WaveHome() {
  const t = useT();
  const history = useLibrary((s) => s.history);
  const playlists = useLibrary((s) => s.playlists);
  const liked = useLibrary((s) => s.liked);
  const dj = useDj((s) => s.active);
  const video = useYouTubeShowing();
  useForYouRefresh();
  const mixes = useMixes();
  const grab = useWaveGrab(backdropPointer, BACKDROP_SHAPE, () => backdropCanvas.current);
  const grabbable = eqSupported();
  const play = (tracks: Track[], name: string) => usePlayer.getState().playTracks(tracks, 0, name);

  const recent = useMemo(() => {
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const h of history) {
      if (seen.has(h.track.id)) continue;
      seen.add(h.track.id);
      out.push(h.track);
      if (out.length >= 14) break;
    }
    return out;
  }, [history]);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? t('greeting.morning') : hour < 18 ? t('greeting.afternoon') : t('greeting.evening');

  return (
    <div className="nui-page space-y-6 px-4 pb-6 pt-4 sm:px-7">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-black tracking-tight">{greeting}</h1>
        <button type="button" className="nui-pill" aria-pressed={dj} onClick={dj ? stopDj : startDj}>
          <DjIcon active={dj} className="h-7 w-7" /> {t(dj ? 'dj.stop' : 'dj.start')}
        </button>
      </header>

      <div className="flex flex-col gap-3 xl:flex-row xl:items-start">
        <div className={cn('grid flex-1 grid-cols-2 content-start gap-2', !video && 'lg:grid-cols-3')}>
          <Quick
            to="/liked"
            name={t('liked.title')}
            cover={<div className="liked-cover flex h-full w-full items-center justify-center"><Heart className="h-6 w-6 text-white" fill="currentColor" /></div>}
            onPlay={liked.length ? () => play(liked.map((l) => l.track), t('liked.title')) : undefined}
          />
          {playlists.slice(0, 5).map((p) => (
            <Quick
              key={p.id}
              to={`/playlist/${p.id}`}
              name={p.name}
              cover={<PlaylistCover playlist={p} size={120} className="h-full w-full" />}
              onPlay={p.tracks.length ? () => play(p.tracks, p.name) : undefined}
              onContextMenu={(e) => openPlaylistContextMenu(e, p, t)}
            />
          ))}
        </div>
        {/* YouTube's player has to be on screen while it plays; here it has a place of its own. */}
        {video && <VideoSlot priority={3} className="h-[200px] w-full max-w-[356px] shrink-0" />}
      </div>

      {(mixes.length > 0 || recent.length > 0) && (
        <section>
          <h2 className="mb-3 font-display text-xl font-bold">{mixes.length ? t('forYou.title') : t('home.jumpBack')}</h2>
          <div className="nui-grid nui-one-row">
            {mixes.length
              ? mixes.map((mix) => (
                <Tile key={mix.id} to={`/mix/${mix.id}`} title={mix.title} sub={mix.sub} cover={<PlaylistCover playlist={mix} className="aspect-square w-full" />} onPlay={() => play(mix.tracks, mix.title)} />
              ))
              : recent.map((track) => (
                <Tile key={track.id} title={track.title} sub={artistNames(track.artists)} cover={<Artwork src={track.artwork} size={400} className="aspect-square w-full" rounded="rounded-none" />} onPlay={() => play([track], track.title)} />
              ))}
          </div>
        </section>
      )}

      {/* See-through: the wave behind shows here, and this catches the pointer for it. */}
      <div className={cn('wave-zone', grabbable && 'wave-grabbable')} {...grab}>
        {grabbable && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="wave-hint">{t('wave.grab')}</p>
            <WavePresets />
          </div>
        )}
      </div>

      {mixes.length > 0 && recent.length > 0 && (
        <section>
          <h2 className="mb-3 font-display text-xl font-bold">{t('home.jumpBack')}</h2>
          <div className="nui-grid nui-one-row">
            {recent.map((track) => (
              <Tile key={track.id} title={track.title} sub={artistNames(track.artists)} cover={<Artwork src={track.artwork} size={400} className="aspect-square w-full" rounded="rounded-none" />} onPlay={() => play([track], track.title)} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
