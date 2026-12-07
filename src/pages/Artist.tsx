import { useMemo, useState } from 'react';
import { ProviderError } from '@/providers/types';
import { useLocation, useParams } from 'react-router-dom';
import { useT } from '@/i18n';
import { useProvider } from '@/services/provider';
import { getProvider } from '@/providers/registry';
import { useSettings } from '@/stores/settings';
import { useAsync, useDominantColor } from '@/lib/hooks';
import { TrackList } from '@/components/TrackRow';
import { PlayButtons } from '@/components/Hero';
import { MediaCard, Shelf } from '@/components/MediaCard';
import { ErrorState, ListSkeleton, Skeleton, Spinner } from '@/components/States';
import { useLibrary } from '@/stores/library';
import { artworkUrl } from '@/lib/utils';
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
        const match = found?.artists[0];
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
  const following = useLibrary((s) => s.artists.some((a) => a.artist.id === id));
  const localTracks = useLibrary((s) => s.localTracks);
  const toggleArtist = useLibrary((s) => s.toggleArtist);
  const color = useDominantColor(data?.artist.artwork);
  const [showAll, setShowAll] = useState(false);
  const [disco, setDisco] = useState<MediaItem[] | null>(null);
  const [discoLoading, setDiscoLoading] = useState(false);

  const artistLocalTracks = useMemo(() => {
    const artistName = data?.artist.name?.trim().toLowerCase();
    const resolvedId = data?.artist.id;
    return localTracks.filter((tr) =>
      tr.artists.some(
        (a) =>
          (a.id && (a.id === id || (resolvedId && a.id === resolvedId))) ||
          (artistName && a.name.trim().toLowerCase() === artistName),
      ),
    );
  }, [localTracks, id, data?.artist.id, data?.artist.name]);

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

  return (
    <div className="pb-10">
      <div className="relative flex h-[42vh] min-h-72 items-end overflow-hidden">
        {data.artist.artwork && (
          <img src={artworkUrl(data.artist.artwork, 1600)} alt="" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover object-[center_25%]" />
        )}
        <div className="absolute inset-0" style={{ background: `linear-gradient(180deg, transparent 20%, ${color}aa 70%, var(--bg) 100%)` }} />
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
            <TrackList tracks={showAll ? data.topTracks : data.topTracks.slice(0, 5)} contextLabel={data.artist.name} showAlbum={false} />
            {data.topTracks.length > 5 && (
              <button onClick={() => setShowAll((v) => !v)} className="btn-ghost mt-2 px-3 py-1.5 text-sm font-semibold">{showAll ? '−' : t('common.seeAll')}</button>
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
