import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Play } from 'lucide-react';
import { useT } from '@/i18n';
import { useProvider } from '@/services/provider';
import { useAsync } from '@/lib/hooks';
import { useLibrary } from '@/stores/library';
import { usePlayer } from '@/player/store';
import { Shelf } from '@/components/MediaCard';
import { DjCard } from '@/components/DjCard';
import { ForYouSection } from '@/components/forYou/ForYouSection';
import { ShelfSkeleton, ErrorState } from '@/components/States';
import { Artwork } from '@/components/Artwork';
import { topArtistsRecent } from '@/services/stats';
import { WeekCard } from '@/components/stats/WeekCard';
import type { MediaItem, Track } from '@/core/types';
import { artistNames } from '@/lib/utils';
import { useArtworkGlowActive } from '@/components/ArtworkGlow';
import { MobileAvatar, useSpotifyMobile } from '@/components/MobileChrome';
import { cn } from '@/lib/utils';

export default function Home() {
  const t = useT();
  const provider = useProvider();
  const history = useLibrary((s) => s.history);
  const playlists = useLibrary((s) => s.playlists);
  const liked = useLibrary((s) => s.liked);
  const playTracks = usePlayer((s) => s.playTracks);
  const artworkGlow = useArtworkGlowActive();
  const spotify = useSpotifyMobile();
  const [chip, setChip] = useState<'all' | 'playlists' | 'recent'>('all');

  const hour = new Date().getHours();
  const greeting = hour < 12 ? t('greeting.morning') : hour < 18 ? t('greeting.afternoon') : t('greeting.evening');

  const recentTracks = useMemo(() => {
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const h of history) if (!seen.has(h.track.id)) { seen.add(h.track.id); out.push(h.track); if (out.length >= 20) break; }
    return out;
  }, [history]);
  const seed = recentTracks[0] ?? liked[0]?.track;
  const topArtists = useMemo(() => topArtistsRecent(history, 30, 10), [history]);

  const radio = useAsync(() => (seed && provider.getRadio ? provider.getRadio(seed) : Promise.resolve([])), [seed?.id, provider]);
  const feed = useAsync(() => (provider.getHomeFeed ? provider.getHomeFeed() : Promise.resolve([])), [provider]);
  const charts = useAsync(() => (provider.getCharts ? provider.getCharts() : Promise.resolve([])), [provider]);

  const filter = spotify ? chip : 'all';
  const quickLiked = liked.length ? [{ key: 'liked', title: t('nav.liked'), art: liked[0]?.track.artwork, to: '/liked', play: () => playTracks(liked.map((l) => l.track), 0, t('nav.liked')) }] : [];
  const quickRecent = recentTracks.slice(0, 8).map((tr) => ({ key: tr.id, title: tr.title, art: tr.artwork, play: () => playTracks([tr], 0) }));
  const quick: Array<{ key: string; title: string; art?: string; to?: string; play: () => void }> = (
    filter === 'playlists'
      ? [...quickLiked, ...playlists.slice(0, 7).map((p) => ({ key: p.id, title: p.name, art: p.tracks[0]?.artwork, to: `/playlist/${p.id}`, play: () => playTracks(p.tracks, 0, p.name) }))]
      : filter === 'recent'
        ? quickRecent
        : [
            ...quickLiked,
            ...playlists.slice(0, 3).map((p) => ({ key: p.id, title: p.name, art: p.tracks[0]?.artwork, to: `/playlist/${p.id}`, play: () => playTracks(p.tracks, 0, p.name) })),
            ...quickRecent,
          ]
  ).slice(0, 8);
  const showFeed = filter === 'all';

  const toItems = (tracks: Track[]): MediaItem[] => tracks.map((item) => ({ type: 'track', item }));

  return (
    <div className="space-y-8 px-4 pb-10 pt-6 sm:px-6">
      {!artworkGlow && <div className="header-wash pointer-events-none absolute inset-x-0 top-0 h-72 bg-gradient-to-b from-[color-mix(in_srgb,var(--accent)_14%,transparent)] to-transparent" />}
      {spotify ? (
        <div className="home-chips relative -mx-4 -mt-6 flex items-center gap-2 px-4 pb-1 pt-3 pr-14">
          <MobileAvatar />
          <div className="no-scrollbar flex gap-2 overflow-x-auto">
            {(['all', 'playlists', 'recent'] as const).map((c) => (
              <button key={c} type="button" data-active={chip === c} onClick={() => setChip(c)} className="chip shrink-0 !px-4 !py-2 !text-sm !font-semibold">
                {t(`mobile.chip${c === 'all' ? 'All' : c === 'playlists' ? 'Playlists' : 'Recent'}` as const)}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <h1 className="relative font-display text-3xl font-bold tracking-tight sm:text-4xl">{greeting}</h1>
      )}

      {quick.length > 0 && (
        <div className={cn('relative grid gap-2 sm:grid-cols-[repeat(auto-fill,minmax(220px,1fr))]', spotify ? 'grid-cols-2' : 'grid-cols-1')}>
          {quick.map((q) => {
            const art = <Artwork src={q.art} size={120} className="h-14 w-14" rounded="rounded-none" kind={q.to ? 'playlist' : undefined} />;
            const title = <span className={cn('min-w-0 flex-1 text-sm font-semibold', spotify ? 'line-clamp-2 text-[13px] font-bold leading-tight' : 'truncate')}>{q.title}</span>;
            // On phones there is no hover, so the whole tile is the button.
            return spotify ? (
              q.to ? (
                <Link key={q.key} to={q.to} className="flex items-center gap-2.5 overflow-hidden rounded-md bg-[var(--surface-2)] pr-2 active:bg-[var(--surface-hover)]">{art}{title}</Link>
              ) : (
                <button key={q.key} type="button" onClick={q.play} aria-label={`${t('common.play')}: ${q.title}`} className="flex items-center gap-2.5 overflow-hidden rounded-md bg-[var(--surface-2)] pr-2 text-left active:bg-[var(--surface-hover)]">{art}{title}</button>
              )
            ) : (
            <div key={q.key} className="group flex items-center gap-3 overflow-hidden rounded-lg bg-[var(--surface-2)] pr-3 transition-colors hover:bg-[var(--surface-hover)]">
              {q.to ? <Link to={q.to}>{art}</Link> : art}
              {q.to ? <Link to={q.to} className="min-w-0 flex-1 truncate text-sm font-semibold">{q.title}</Link> : title}
              <button aria-label={t('common.play')} onClick={q.play} className="btn-accent flex h-9 w-9 shrink-0 items-center justify-center opacity-0 shadow transition-opacity group-hover:opacity-100 focus:opacity-100">
                <Play className="ml-0.5 h-4 w-4" fill="currentColor" />
              </button>
            </div>
            );
          })}
        </div>
      )}

      {showFeed && <DjCard />}

      {showFeed && <div className="relative"><ForYouSection /></div>}

      {showFeed && <div className="relative"><WeekCard /></div>}

      {!seed && <p className="relative text-[var(--fg-muted)]">{t('home.empty')}</p>}

      {recentTracks.length > 0 && filter !== 'playlists' && <Shelf title={t('home.jumpBack')} items={toItems(recentTracks)} />}
      {showFeed && seed && (radio.loading ? <ShelfSkeleton /> : radio.data && radio.data.length > 0 && (
        <Shelf title={t('home.becauseYou', { name: `${seed.title} · ${artistNames(seed.artists)}` })} items={toItems(radio.data.slice(0, 20))} />
      ))}
      {showFeed && topArtists.length >= 3 && provider.capabilities.artists && (
        <Shelf
          title={t('home.topArtists')}
          items={topArtists.filter((a) => a.artist.id).map((a) => ({ type: 'artist', item: { id: a.artist.id!, provider: provider.id, name: a.artist.name, artwork: a.artwork } }))}
        />
      )}
      {!showFeed ? null : charts.loading ? <ShelfSkeleton /> : charts.error ? null : charts.data?.map((s) => <Shelf key={`c-${s.id}`} title={s.title} items={s.items} />)}
      {!showFeed ? null : feed.loading ? <><ShelfSkeleton /><ShelfSkeleton /></> : feed.error ? <ErrorState error={feed.error} onRetry={feed.reload} /> : feed.data?.map((s) => <Shelf key={s.id} title={s.title} items={s.items} />)}
    </div>
  );
}
