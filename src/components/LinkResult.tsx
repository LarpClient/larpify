import { useNavigate } from 'react-router-dom';
import { Play, ListEnd, ListMusic, Disc3, UserRound, Link2 } from 'lucide-react';
import type { YtLink } from '@/lib/ytLinks';
import { useProvider } from '@/services/provider';
import { useAsync } from '@/lib/hooks';
import { usePlayer } from '@/player/store';
import { useUi } from '@/stores/ui';
import { useT } from '@/i18n';
import { Artwork } from './Artwork';
import { ErrorState, Skeleton } from './States';
import { artistNames, formatTime } from '@/lib/utils';

/** Direct tile for a pasted YouTube / YouTube Music link. */
export function LinkResult({ link }: { link: YtLink }) {
  const t = useT();
  const navigate = useNavigate();
  const provider = useProvider();
  const playTracks = usePlayer((s) => s.playTracks);
  const videoId = link.kind === 'video' ? link.videoId : null;
  const { data: track, loading, error, reload } = useAsync(
    () => (videoId && provider.getTrack ? provider.getTrack(videoId) : Promise.resolve(null)),
    [videoId, provider],
    !!videoId,
  );

  const shell = (children: React.ReactNode) => (
    <section className="animate-fade-in">
      <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-bold"><Link2 className="h-5 w-5 accent-text" /> {t('link.title')}</h2>
      <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-[var(--surface-2)] p-4">{children}</div>
    </section>
  );

  if (link.kind === 'video') {
    if (loading) return shell(<><Skeleton className="h-20 w-20" /><div className="flex-1 space-y-2"><Skeleton className="h-5 w-1/2" /><Skeleton className="h-4 w-1/3" /></div></>);
    if (error) return <ErrorState error={error} onRetry={reload} />;
    if (!track) return shell(<p className="text-[var(--fg-muted)]">{t('link.notFound')}</p>);
    return shell(
      <>
        <Artwork src={track.artwork} size={300} className="h-20 w-20 shadow-lg" />
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold uppercase tracking-wider text-[var(--fg-subtle)]">{t('search.tracks')}</div>
          <div className="truncate font-display text-2xl font-bold">{track.title}</div>
          <div className="truncate text-sm text-[var(--fg-muted)]">{artistNames(track.artists)}{track.durationSec ? ` • ${formatTime(track.durationSec)}` : ''}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => playTracks([track], 0)} className="btn-accent flex items-center gap-2 px-5 py-2.5"><Play className="h-4 w-4" fill="currentColor" /> {t('link.play')}</button>
          <button onClick={() => { usePlayer.getState().addToQueue([track]); useUi.getState().toast(t('queue.added'), 'success'); }} className="chip flex items-center gap-2"><ListEnd className="h-4 w-4" /> {t('common.addToQueue')}</button>
          {link.playlistId && provider.getPlaylist && !link.playlistId.startsWith('RD') && (
            <button onClick={() => navigate(`/remote-playlist/${provider.id}/${link.playlistId}`)} className="chip flex items-center gap-2"><ListMusic className="h-4 w-4" /> {t('link.openPlaylist')}</button>
          )}
        </div>
      </>,
    );
  }

  const target =
    link.kind === 'playlist' ? { to: `/remote-playlist/${provider.id}/${link.playlistId}`, icon: ListMusic, label: t('link.openPlaylist'), ok: !!provider.getPlaylist }
      : link.kind === 'album' ? { to: `/album/${link.browseId}`, icon: Disc3, label: t('link.openAlbum'), ok: !!provider.getAlbum }
        : { to: `/artist/${link.channelId}`, icon: UserRound, label: t('link.openArtist'), ok: !!provider.getArtist };
  return shell(
    <>
      <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-[var(--surface-hover)]"><target.icon className="h-6 w-6 accent-text" /></div>
      <div className="min-w-0 flex-1 truncate text-sm text-[var(--fg-muted)]">{target.ok ? target.label : t('errors.unsupported')}</div>
      {target.ok && <button onClick={() => navigate(target.to)} className="btn-accent px-5 py-2.5">{target.label}</button>}
    </>,
  );
}
