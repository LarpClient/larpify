/** The new Start: what is playing, large, and the covers to go back to. */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Heart, Maximize2, Pause, Play, Search } from 'lucide-react';
import type { MediaItem, Track } from '@/core/types';
import { startDj, stopDj, useDj } from '@/dj/dj';
import { useT } from '@/i18n';
import { useAsync } from '@/lib/hooks';
import { artistNames, artworkUrl, cn } from '@/lib/utils';
import { usePlayer } from '@/player/store';
import { useProvider } from '@/services/provider';
import { useLibrary } from '@/stores/library';
import { useUi } from '@/stores/ui';
import { Artwork } from '../Artwork';
import { DjIcon } from '../DjIcon';
import { ForYouSection } from '../forYou/ForYouSection';
import { Wash } from '../looks/Wash';
import { Shelf } from '../MediaCard';
import { openPlaylistContextMenu } from '../PlaylistMenu';
import { ProgressBar } from '../PlayerControls';
import { ShelfSkeleton } from '../States';
import { VideoSlot, useYouTubeShowing } from '../VideoHost';
import { PlaylistCover, Tile } from './tiles';

function Hero({ track, current }: { track: Track; current: boolean }) {
  const t = useT();
  const playing = usePlayer((s) => s.status === 'playing' && current);
  const next = usePlayer((s) => (current ? s.queue[s.index + 1] : undefined));
  const liked = useLibrary((s) => !!s.likedIds[track.id]);
  const dj = useDj((s) => s.active);
  const video = useYouTubeShowing() && current;
  const press = () => {
    if (current) usePlayer.getState().togglePlay();
    else usePlayer.getState().playTracks([track], 0);
  };

  return (
    <section className="nui-hero">
      {video ? (
        // YouTube's player stands where the cover does, so nothing floats over the page.
        <div className="nui-hero-cover">
          <VideoSlot priority={3} className="relative aspect-square w-full !rounded-3xl" />
        </div>
      ) : (
        <button type="button" className="nui-hero-cover" aria-label={t('common.fullscreen')} onClick={() => (current ? useUi.getState().setFullscreen(true) : press())}>
          <Wash url={artworkUrl(track.artwork, 120)} className="nui-hero-glow" />
          <Artwork src={track.artwork} size={600} className="relative aspect-square w-full" rounded="rounded-3xl" eager />
        </button>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-[var(--accent)]">
          {current ? t('nui.nowPlaying') : t('nui.lastPlayed')}{track.album?.name ? ` · ${track.album.name}` : ''}
        </p>
        <h2 className="nui-title line-clamp-2 font-display font-black">{track.title}</h2>
        <p className="mt-2 truncate text-lg font-semibold">{artistNames(track.artists)}</p>
        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <button type="button" className="nui-pill nui-pill-light" onClick={press}>
            {playing ? <Pause className="h-5 w-5" fill="currentColor" /> : <Play className="h-5 w-5" fill="currentColor" />}
            {t(playing ? 'common.pause' : 'common.play')}
          </button>
          <button type="button" className="nui-pill" aria-pressed={dj} onClick={dj ? stopDj : startDj}>
            <DjIcon active={dj} className="h-7 w-7" /> {t(dj ? 'dj.stop' : 'dj.start')}
          </button>
          <button type="button" className={cn('nui-round', liked && 'text-[var(--accent)]')} aria-label={liked ? t('common.unlike') : t('common.like')} onClick={() => useUi.getState().openPlaylistPicker([track])}>
            <Heart className="h-5 w-5" fill={liked ? 'currentColor' : 'none'} />
          </button>
          {current && (
            <button type="button" className="nui-round" aria-label={t('common.fullscreen')} title={t('common.fullscreen')} onClick={() => useUi.getState().setFullscreen(true)}>
              <Maximize2 className="h-5 w-5" />
            </button>
          )}
          {next && (
            <button type="button" className="nui-next" onClick={() => usePlayer.getState().next(true)}>
              <Artwork src={next.artwork} size={96} className="h-9 w-9" rounded="rounded-lg" />
              <span className="min-w-0 text-left">
                <span className="block text-xs text-[var(--fg-muted)]">{t('nui.next')}</span>
                <span className="block truncate text-[13px] font-semibold">{next.title} · {artistNames(next.artists)}</span>
              </span>
            </button>
          )}
        </div>
        {current && <ProgressBar className="nui-progress mt-4" />}
      </div>
    </section>
  );
}

export default function NewHome() {
  const t = useT();
  const provider = useProvider();
  const history = useLibrary((s) => s.history);
  const playlists = useLibrary((s) => s.playlists);
  const liked = useLibrary((s) => s.liked);
  const current = usePlayer((s) => s.queue[s.index]);

  const recent = useMemo(() => {
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const h of history) {
      if (seen.has(h.track.id)) continue;
      seen.add(h.track.id);
      out.push(h.track);
      if (out.length >= 12) break;
    }
    return out;
  }, [history]);
  const hero = current ?? recent[0] ?? liked[0]?.track;
  const seed = recent[0] ?? liked[0]?.track;

  const radio = useAsync(() => (seed && provider.getRadio ? provider.getRadio(seed) : Promise.resolve([])), [seed?.id, provider]);
  const feed = useAsync(() => (provider.getHomeFeed ? provider.getHomeFeed() : Promise.resolve([])), [provider]);
  const charts = useAsync(() => (provider.getCharts ? provider.getCharts() : Promise.resolve([])), [provider]);
  const toItems = (tracks: Track[]): MediaItem[] => tracks.map((item) => ({ type: 'track', item }));

  const hour = new Date().getHours();
  const greeting = hour < 12 ? t('greeting.morning') : hour < 18 ? t('greeting.afternoon') : t('greeting.evening');

  return (
    <div className="nui-page space-y-9 px-4 pb-10 pt-4 sm:px-7">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-display text-2xl font-semibold">{greeting}</p>
        <Link to="/search" className="nui-search">
          <Search className="h-4 w-4" /> {t('nui.search')}
        </Link>
      </header>

      {hero ? <Hero track={hero} current={!!current} /> : <p className="text-[var(--fg-muted)]">{t('home.empty')}</p>}

      <ForYouSection />

      {recent.length > 0 && (
        <section>
          <h3 className="mb-3 font-display text-2xl font-bold">{t('home.jumpBack')}</h3>
          <div className="nui-grid nui-one-row">
            {recent.map((track) => (
              <Tile
                key={track.id}
                title={track.title}
                sub={artistNames(track.artists)}
                cover={<Artwork src={track.artwork} size={400} className="aspect-square w-full" rounded="rounded-none" />}
                onPlay={() => usePlayer.getState().playTracks([track], 0)}
              />
            ))}
          </div>
        </section>
      )}

      {playlists.length > 0 && (
        <section>
          <div className="mb-3 flex items-baseline justify-between">
            <h3 className="font-display text-2xl font-bold">{t('nui.playlists')}</h3>
            <Link to="/library" className="text-sm font-semibold text-[var(--fg-muted)] hover:text-[var(--fg)]">{t('nui.all')}</Link>
          </div>
          <div className="nui-grid nui-one-row">
            {playlists.slice(0, 12).map((p) => (
              <Tile
                key={p.id}
                to={`/playlist/${p.id}`}
                title={p.name}
                sub={t('common.songs', { n: p.tracks.length })}
                cover={<PlaylistCover playlist={p} className="aspect-square w-full" />}
                onPlay={p.tracks.length ? () => usePlayer.getState().playTracks(p.tracks, 0, p.name) : undefined}
                onContextMenu={(e) => openPlaylistContextMenu(e, p, t)}
              />
            ))}
          </div>
        </section>
      )}

      {seed && (radio.loading ? <ShelfSkeleton /> : radio.data && radio.data.length > 0 && (
        <Shelf title={t('home.becauseYou', { name: `${seed.title} · ${artistNames(seed.artists)}` })} items={toItems(radio.data.slice(0, 20))} />
      ))}
      {charts.data?.map((s) => <Shelf key={`c-${s.id}`} title={s.title} items={s.items} />)}
      {feed.loading ? <ShelfSkeleton /> : feed.data?.map((s) => <Shelf key={s.id} title={s.title} items={s.items} />)}
    </div>
  );
}
