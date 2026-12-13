import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Heart, Pause, Play, SearchX } from 'lucide-react';
import { ProviderError } from '@/providers/types';
import { useLocation, useParams } from 'react-router-dom';
import { useT } from '@/i18n';
import { useProvider } from '@/services/provider';
import { getProvider } from '@/providers/registry';
import { useSettings } from '@/stores/settings';
import { getTheme } from '@/theme/themes';
import { useAsync, useDominantColor } from '@/lib/hooks';
import { TrackList } from '@/components/TrackRow';
import { TrackListControls } from '@/components/TrackListControls';
import { PlayButtons } from '@/components/Hero';
import { Artwork } from '@/components/Artwork';
import { MediaCard, Shelf } from '@/components/MediaCard';
import { EmptyState, ErrorState, ListSkeleton, Skeleton, Spinner } from '@/components/States';
import { useLibrary } from '@/stores/library';
import { usePlayer } from '@/player/store';
import { artworkUrl, cn } from '@/lib/utils';
import {
  filterArtistLikedTracks,
  filterArtistSavedAlbums,
  filterArtistTracks,
  normalizeArtistName,
  pluralCategory,
} from '@/lib/artistLibrary';
import { filterAndSort, type TrackSort } from '@/lib/listFilter';
import type { MediaItem } from '@/core/types';

const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;

export default function ArtistPage() {
  const { id = '' } = useParams();
  const location = useLocation();
  const hintName = (location.state as { name?: string } | null)?.name;
  const t = useT();
  const provider = useProvider();
  const { data, error, loading, reload } = useAsync(async () => {
    // Handle cross-provider IDs cleanly (e.g. clicking a YouTube UC... artist while Spotify is active).
    if (provider.id === 'spotify' && !SPOTIFY_ID.test(id)) {
      if (hintName) {
        const found = await provider.search(hintName, 'artists').catch(() => null);
        const wanted = normalizeArtistName(hintName);
        const match =
          found?.artists.find((a) => normalizeArtistName(a.name) === wanted) ??
          found?.artists[0];
        if (match?.id) return provider.getArtist!(match.id);
      }
      const s = useSettings.getState();
      const yt = getProvider({ id: 'ytmusic', region: s.region, lang: s.language });
      return yt.getArtist!(id);
    }
    if (provider.id !== 'spotify' && SPOTIFY_ID.test(id) && !id.startsWith('UC')) {
      const sp = getProvider({ id: 'spotify' });
      return sp.getArtist!(id);
    }
    return provider.getArtist!(id);
  }, [id, hintName, provider], !!provider.getArtist);
  const resolvedId = data?.artist.id;
  const resolvedName = data?.artist.name;
  const following = useLibrary((s) =>
    s.artists.some((a) => a.artist.id === id || (resolvedId ? a.artist.id === resolvedId : false)),
  );
  const localTracks = useLibrary((s) => s.localTracks);
  const liked = useLibrary((s) => s.liked);
  const savedAlbums = useLibrary((s) => s.albums);
  const toggleArtist = useLibrary((s) => s.toggleArtist);
  const playTracks = usePlayer((s) => s.playTracks);
  const togglePlay = usePlayer((s) => s.togglePlay);
  const likedContextLabel = resolvedName ? `${resolvedName} · ${t('nav.liked')}` : '';
  const isLikedContext = usePlayer((s) => Boolean(likedContextLabel) && s.contextLabel === likedContextLabel && s.index >= 0);
  const playing = usePlayer((s) => s.status === 'playing');
  const colorTheme = useSettings((s) => s.colorTheme);
  const isFluid = Boolean(getTheme(colorTheme).artBackdrop || getTheme(colorTheme).dynamic);
  const currentArt = usePlayer((s) => (isFluid ? s.queue[s.index]?.artwork : undefined));
  const color = useDominantColor(isFluid ? (currentArt ?? data?.artist.artwork) : data?.artist.artwork);
  const [showAll, setShowAll] = useState(false);
  const [showLiked, setShowLiked] = useState(false);
  const [likedQuery, setLikedQuery] = useState('');
  const [likedSort, setLikedSort] = useState<TrackSort>('custom');
  const [disco, setDisco] = useState<MediaItem[] | null>(null);
  const [discoLoading, setDiscoLoading] = useState(false);

  const artistMatcher = useMemo(
    () => ({ routeId: id, resolvedId, name: resolvedName }),
    [id, resolvedId, resolvedName],
  );

  const artistLocalTracks = useMemo(
    () => filterArtistTracks(localTracks, artistMatcher),
    [localTracks, artistMatcher],
  );

  const artistLikedTracks = useMemo(
    () => filterArtistLikedTracks(liked, artistMatcher),
    [liked, artistMatcher],
  );

  const artistSavedAlbums = useMemo(
    () => filterArtistSavedAlbums(savedAlbums, artistMatcher),
    [savedAlbums, artistMatcher],
  );

  const likedView = useMemo(
    () => (showLiked ? filterAndSort(artistLikedTracks, likedQuery, likedSort) : []),
    [showLiked, artistLikedTracks, likedQuery, likedSort],
  );

  if (!provider.getArtist) return <ErrorState error={new ProviderError('unsupported', 'unsupported')} />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading || !data) return <div className="space-y-6"><Skeleton className="h-80 w-full !rounded-none" /><div className="px-6"><ListSkeleton /></div></div>;

  const loadDiscography = async () => {
    if (!data.discographyRef || !provider.getDiscography) return;
    setDiscoLoading(true);
    try {
      const albums = await provider.getDiscography(data.discographyRef);
      setDisco(albums.map((item) => ({ type: 'album', item: { ...item, artists: item.artists.length ? item.artists : [{ id, name: data.artist.name }] } })));
    } finally {
      setDiscoLoading(false);
    }
  };

  const likedSummary = [
    artistLikedTracks.length > 0
      ? t(`artist.likedSongs${pluralCategory(artistLikedTracks.length)}`, { n: artistLikedTracks.length })
      : null,
    artistSavedAlbums.length > 0
      ? t(`artist.likedReleases${pluralCategory(artistSavedAlbums.length)}`, { n: artistSavedAlbums.length })
      : null,
  ].filter(Boolean).join(' · ');

  return (
    <div className="pb-10">
      <div className="relative flex h-[42vh] min-h-72 items-end overflow-hidden">
        {data.artist.artwork && (
          <img src={artworkUrl(data.artist.artwork, 1600)} alt="" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover object-[center_25%]" />
        )}
        <div
          className="absolute inset-0"
          style={{
            background: isFluid
              ? `linear-gradient(180deg, transparent 20%, color-mix(in srgb, ${color} 55%, transparent) 72%, transparent 100%)`
              : `linear-gradient(180deg, transparent 20%, ${color}aa 70%, var(--bg) 100%)`,
          }}
        />
        <div className="relative px-4 pb-6 sm:px-6">
          <h1 className="font-display text-5xl font-bold tracking-tight text-white drop-shadow-lg sm:text-7xl">{data.artist.name}</h1>
          {data.artist.subtitle && <p className="mt-2 text-sm text-white/80">{data.artist.subtitle}</p>}
        </div>
      </div>
      <div className="flex items-center gap-3 px-4 py-4 sm:px-6">
        <PlayButtons tracks={data.topTracks} contextLabel={data.artist.name} />
        <button onClick={() => toggleArtist(data.artist)} className="rounded-full border border-[var(--fg-subtle)] px-4 py-1.5 text-sm font-semibold transition-colors hover:border-[var(--fg)]">
          {following ? t('common.following') : t('common.follow')}
        </button>
      </div>
      <div className="space-y-10 px-4 sm:px-6">
        {data.topTracks.length > 0 && (
          <section>
            <h2 className="mb-3 font-display text-2xl font-bold">{t('artist.top')}</h2>
            <TrackList tracks={showAll ? data.topTracks : data.topTracks.slice(0, 5)} contextLabel={data.artist.name} showAlbum={false} showPlays />
            {data.topTracks.length > 5 && (
              <button onClick={() => setShowAll((v) => !v)} className="btn-ghost mt-2 px-3 py-1.5 text-sm font-semibold">{showAll ? '−' : t('common.seeAll')}</button>
            )}
          </section>
        )}
        {(artistLikedTracks.length > 0 || artistSavedAlbums.length > 0) && (
          <section>
            <h2 className="mb-3 font-display text-2xl font-bold">{t('artist.liked')}</h2>
            <div
              className={cn(
                'group inline-flex max-w-full items-center gap-2 rounded-xl pr-3 transition-colors hover:bg-[var(--surface-hover)]',
                showLiked ? 'bg-[var(--surface-2)]/80 ring-1 ring-[var(--border)]' : 'bg-transparent',
              )}
            >
              <button
                type="button"
                aria-expanded={showLiked}
                onClick={() => setShowLiked((v) => !v)}
                className="flex min-w-0 items-center gap-4 rounded-xl px-2 py-2 text-left sm:pr-4"
              >
                <div className="relative h-16 w-16 shrink-0">
                  <Artwork
                    src={data.artist.artwork}
                    alt={data.artist.name}
                    size={256}
                    kind="artist"
                    rounded="rounded-full"
                    className="h-16 w-16 shadow-md"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm ring-2 ring-[var(--bg)]"
                  >
                    <Heart className="h-3.5 w-3.5" fill="currentColor" strokeWidth={2.2} />
                  </span>
                </div>
                <div className="min-w-0">
                  <div className="truncate text-base font-bold text-[var(--fg)] group-hover:underline">
                    {likedSummary}
                  </div>
                  <div className="truncate text-sm text-[var(--fg-muted)]">
                    {t('artist.likedBy', { name: data.artist.name })}
                  </div>
                </div>
                <span className="ml-1 shrink-0 text-[var(--fg-muted)]">
                  {showLiked ? <ChevronUp className="h-5 w-5" /> : <ChevronDown className="h-5 w-5" />}
                </span>
              </button>
              {artistLikedTracks.length > 0 && (
                <button
                  type="button"
                  aria-label={isLikedContext && playing ? t('common.pause') : t('common.play')}
                  onClick={() =>
                    isLikedContext ? togglePlay() : playTracks(artistLikedTracks, 0, likedContextLabel)
                  }
                  className="btn-accent flex h-10 w-10 shrink-0 items-center justify-center rounded-full shadow-md transition-transform hover:scale-105 active:scale-95"
                >
                  {isLikedContext && playing ? (
                    <Pause className="h-4 w-4" fill="currentColor" />
                  ) : (
                    <Play className="h-4 w-4 translate-x-[1px]" fill="currentColor" />
                  )}
                </button>
              )}
            </div>
            {showLiked && (
              <div className="mt-4 space-y-6 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)]/35 p-3 sm:p-4">
                {artistLikedTracks.length > 0 && (
                  <div>
                    {artistLikedTracks.length > 6 && (
                      <TrackListControls
                        query={likedQuery}
                        onQuery={setLikedQuery}
                        sort={likedSort}
                        onSort={setLikedSort}
                        count={likedView.length}
                        total={artistLikedTracks.length}
                      />
                    )}
                    {likedView.length > 0 ? (
                      <TrackList tracks={likedView.map((v) => v.track)} contextLabel={likedContextLabel} />
                    ) : (
                      <EmptyState icon={SearchX} text={t('list.noMatch', { q: likedQuery })} />
                    )}
                  </div>
                )}
                {artistSavedAlbums.length > 0 && (
                  <div>
                    <h3 className="mb-2 px-1 text-sm font-semibold text-[var(--fg-muted)]">
                      {t('artist.likedSavedReleases')}
                    </h3>
                    <div className="grid grid-cols-2 gap-1 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
                      {artistSavedAlbums.map((item) => (
                        <MediaCard key={item.id} media={{ type: 'album', item }} className="!w-full" />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        )}
        {artistLocalTracks.length > 0 && (
          <section>
            <h2 className="mb-3 font-display text-2xl font-bold">{t('artist.localFiles')}</h2>
            <TrackList tracks={artistLocalTracks} contextLabel={`${data.artist.name} · ${t('local.title')}`} />
          </section>
        )}
        {disco ? (
          <section>
            <h2 className="mb-3 font-display text-2xl font-bold">{t('artist.discography')}</h2>
            <div className="grid grid-cols-2 gap-1 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
              {disco.map((m) => <MediaCard key={m.item.id} media={m} className="!w-full" />)}
            </div>
          </section>
        ) : (
          <Shelf
            title={t('artist.albums')}
            items={data.albums.map((item) => ({ type: 'album', item }))}
            action={data.discographyRef && (
              <button onClick={loadDiscography} className="btn-ghost px-3 py-1 text-sm font-semibold">{discoLoading ? <Spinner className="h-4 w-4" /> : t('common.seeAll')}</button>
            )}
          />
        )}
        <Shelf title={t('artist.singles')} items={data.singles.map((item) => ({ type: 'album', item }))} />
        <Shelf title={t('artist.playlists')} items={data.playlists.map((item) => ({ type: 'playlist', item }))} />
        <Shelf title={t('artist.related')} items={data.related.map((item) => ({ type: 'artist', item }))} />
        {data.description && (
          <section className="max-w-3xl">
            <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--fg-muted)]">{data.description}</p>
          </section>
        )}
      </div>
    </div>
  );
}
