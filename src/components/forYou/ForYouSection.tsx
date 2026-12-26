/** "For you" on the Start page, in both the classic and the new interface. */
import { RefreshCw } from 'lucide-react';
import type { MediaItem, Track } from '@/core/types';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { usePlayer } from '@/player/store';
import { useForYou } from '@/services/forYou';
import { Shelf } from '../MediaCard';
import { PlaylistCover, Tile } from '../newui/tiles';
import { ShelfSkeleton } from '../States';
import '../newui/newui.css';
import { useForYouRefresh, useMixes } from './mixes';

export function ForYouSection() {
  const t = useT();
  const data = useForYou((s) => s.data);
  const loading = useForYou((s) => s.loading);
  const enough = useForYouRefresh();
  const mixes = useMixes();

  if (!enough) return null;
  if (!data) return loading ? <section><p className="mb-2 text-sm text-[var(--fg-muted)]">{t('forYou.building')}</p><ShelfSkeleton /></section> : null;

  const toItems = (tracks: Track[]): MediaItem[] => tracks.map((item) => ({ type: 'track', item }));

  return (
    <div className="space-y-9">
      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="font-display text-2xl font-bold">{t('forYou.title')}</h2>
          <button type="button" className="btn-ghost flex items-center gap-2 px-3 py-1.5 text-sm" onClick={() => void useForYou.getState().refresh(true)} disabled={loading}>
            <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} /> {t('forYou.refresh')}
          </button>
        </div>
        <div className="nui-grid">
          {mixes.map((mix) => (
            <Tile
              key={mix.id}
              to={`/mix/${mix.id}`}
              title={mix.title}
              sub={mix.sub}
              cover={<PlaylistCover playlist={mix} className="aspect-square w-full" />}
              onPlay={() => usePlayer.getState().playTracks(mix.tracks, 0, mix.title)}
            />
          ))}
        </div>
      </section>
      {data.discover.length > 0 && <Shelf title={t('forYou.newSongs')} items={toItems(data.discover)} />}
      {data.artists.length > 0 && <Shelf title={t('forYou.artists')} items={data.artists.map((item) => ({ type: 'artist', item }))} />}
    </div>
  );
}
