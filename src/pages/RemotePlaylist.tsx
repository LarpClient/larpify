import { useParams, useNavigate } from 'react-router-dom';
import { Copy } from 'lucide-react';
import { useT } from '@/i18n';
import { getProvider } from '@/providers/registry';
import { useSettings } from '@/stores/settings';
import { useAsync } from '@/lib/hooks';
import { Hero } from '@/components/Hero';
import { TrackList } from '@/components/TrackRow';
import { ErrorState, ListSkeleton, Skeleton } from '@/components/States';
import { useLibrary } from '@/stores/library';
import { useUi } from '@/stores/ui';
import type { ProviderId } from '@/core/types';

export default function RemotePlaylistPage() {
  const { provider: pid = 'ytmusic', id = '' } = useParams();
  const t = useT();
  const navigate = useNavigate();
  const settings = useSettings();
  const provider = getProvider({ id: pid as ProviderId, youtubeApiKey: settings.youtubeApiKey, region: settings.region, lang: settings.language });
  const { data, error, loading, reload } = useAsync(() => provider.getPlaylist!(id), [id, pid], !!provider.getPlaylist);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading || !data) return <div className="space-y-6 p-6"><Skeleton className="h-56 w-56" /><ListSkeleton /></div>;
  const tracks = data.tracks ?? [];
  return (
    <div className="pb-10">
      <Hero
        artwork={data.artwork}
        kind="playlist"
        eyebrow={t('search.playlists')}
        title={data.title}
        subtitle={<>{data.subtitle && <span>{data.subtitle} • </span>}{t('common.songs', { n: tracks.length })}</>}
        tracks={tracks}
        actions={
          <button
            onClick={() => {
              const p = useLibrary.getState().createPlaylist(data.title, tracks, { coverUrl: data.artwork });
              useUi.getState().toast(t('playlist.created'), 'success');
              navigate(`/playlist/${p.id}`);
            }}
            className="btn-ghost flex items-center gap-2 px-3 py-2 text-sm font-semibold"
          >
            <Copy className="h-5 w-5" /> {t('playlist.saveCopy')}
          </button>
        }
      />
      <div className="px-2 sm:px-4"><TrackList tracks={tracks} contextLabel={data.title} /></div>
    </div>
  );
}
