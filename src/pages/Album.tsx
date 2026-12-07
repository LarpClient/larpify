import { useParams, Link } from 'react-router-dom';
import { ProviderError } from '@/providers/types';
import { Heart, ListPlus, ListEnd } from 'lucide-react';
import { useT } from '@/i18n';
import { useProvider } from '@/services/provider';
import { getProvider } from '@/providers/registry';
import { useSettings } from '@/stores/settings';
import { useAsync } from '@/lib/hooks';
import { Hero } from '@/components/Hero';
import { TrackList } from '@/components/TrackRow';
import { ErrorState, ListSkeleton, Skeleton } from '@/components/States';
import { useLibrary } from '@/stores/library';
import { usePlayer } from '@/player/store';
import { useUi } from '@/stores/ui';
import { cn, formatTime } from '@/lib/utils';

const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;

export default function AlbumPage() {
  const { id = '' } = useParams();
  const t = useT();
  const provider = useProvider();
  const { data, error, loading, reload } = useAsync(async () => {
    if (provider.id === 'spotify' && !SPOTIFY_ID.test(id)) {
      const s = useSettings.getState();
      return getProvider({ id: 'ytmusic', region: s.region, lang: s.language }).getAlbum!(id);
    }
    if (provider.id !== 'spotify' && SPOTIFY_ID.test(id) && !id.startsWith('MPRE')) {
      return getProvider({ id: 'spotify' }).getAlbum!(id);
    }
    return provider.getAlbum!(id);
  }, [id, provider], !!provider.getAlbum);
  const saved = useLibrary((s) => s.albums.some((a) => a.album.id === id));
  const toggleAlbum = useLibrary((s) => s.toggleAlbum);

  if (!provider.getAlbum) return <ErrorState error={new ProviderError('unsupported', 'unsupported')} />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading || !data) return <div className="space-y-6 p-6"><Skeleton className="h-56 w-56" /><ListSkeleton /></div>;
  const total = (data.tracks ?? []).reduce((a, tr) => a + (tr.durationSec ?? 0), 0);
  const tracks = data.tracks ?? [];

  return (
    <div className="pb-10">
      <Hero
        artwork={data.artwork}
        eyebrow={data.kind ?? t('album.album')}
        title={data.title}
        tracks={tracks}
        subtitle={
          <span className="flex flex-wrap items-center justify-center gap-1 sm:justify-start">
            {data.artists.map((a, i) => (
              <span key={i} className="font-semibold text-white">
                {i > 0 && ', '}
                {a.id ? <Link to={`/artist/${a.id}`} state={{ name: a.name }} className="hover:underline">{a.name}</Link> : a.name}
              </span>
            ))}
            {data.year && <span>• {data.year}</span>}
            <span>• {t('common.songs', { n: tracks.length })}, {formatTime(total)}</span>
          </span>
        }
        actions={
          <>
            <button aria-label={saved ? t('common.saved') : t('common.save.album')} title={saved ? t('common.saved') : t('common.save.album')} onClick={() => toggleAlbum(data)} className={cn('btn-ghost p-2.5', saved && 'accent-text')}>
              <Heart className="h-7 w-7" fill={saved ? 'currentColor' : 'none'} />
            </button>
            <button aria-label={t('common.addToQueue')} title={t('common.addToQueue')} onClick={() => { usePlayer.getState().addToQueue(tracks); useUi.getState().toast(t('queue.added'), 'success'); }} className="btn-ghost p-2.5"><ListEnd className="h-6 w-6" /></button>
            <button aria-label={t('common.addToPlaylist')} title={t('common.addToPlaylist')} onClick={() => useUi.getState().openPlaylistPicker(tracks)} className="btn-ghost p-2.5"><ListPlus className="h-6 w-6" /></button>
          </>
        }
      />
      <div className="px-2 sm:px-4">
        <TrackList tracks={tracks} showAlbum={false} showArtwork={false} contextLabel={data.title} />
      </div>
    </div>
  );
}
