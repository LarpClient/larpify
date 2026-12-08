import { useMemo, useState } from 'react';
import { Heart, SearchX, Sparkles } from 'lucide-react';
import { useT } from '@/i18n';
import { useLibrary } from '@/stores/library';
import { useUi } from '@/stores/ui';
import { Hero } from '@/components/Hero';
import { TrackList } from '@/components/TrackRow';
import { TrackListControls } from '@/components/TrackListControls';
import { EmptyState } from '@/components/States';
import { filterAndSort, type TrackSort } from '@/lib/listFilter';
import { findDuplicateTrackIndices } from '@/lib/playlistTools';

export default function LikedPage() {
  const t = useT();
  const liked = useLibrary((s) => s.liked);
  const moveLikedTrack = useLibrary((s) => s.moveLikedTrack);
  const deduplicateLiked = useLibrary((s) => s.deduplicateLiked);
  const tracks = useMemo(() => liked.map((l) => l.track), [liked]);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<TrackSort>('custom');
  const view = useMemo(() => filterAndSort(tracks, query, sort), [tracks, query, sort]);
  const duplicateCount = useMemo(() => findDuplicateTrackIndices(tracks).length, [tracks]);
  const reorderable = sort === 'custom' && !query.trim();

  const handleDedupe = () => {
    const removed = deduplicateLiked();
    useUi.getState().toast(
      removed > 0 ? t('playlist.duplicatesRemoved', { n: removed }) : t('playlist.noDuplicates'),
      removed > 0 ? 'success' : 'info',
    );
  };

  return (
    <div className="pb-10">
      <Hero
        title={t('liked.title')}
        eyebrow={t('nav.playlists')}
        tracks={tracks}
        subtitle={t('common.songs', { n: tracks.length })}
        actions={
          duplicateCount > 0 ? (
            <button type="button" onClick={handleDedupe} className="chip flex items-center gap-1.5 text-xs">
              <Sparkles className="h-3.5 w-3.5 accent-text" />
              {t('playlist.removeDuplicates')} ({duplicateCount})
            </button>
          ) : undefined
        }
        cover={
          <div className="liked-cover flex h-48 w-48 shrink-0 items-center justify-center rounded-xl shadow-2xl sm:h-56 sm:w-56">
            <Heart className="h-20 w-20 text-black" fill="currentColor" />
          </div>
        }
      />
      <div className="px-2 sm:px-4">
        {tracks.length ? (
          <>
            <TrackListControls query={query} onQuery={setQuery} sort={sort} onSort={setSort} count={view.length} total={tracks.length} />
            {view.length ? (
              <TrackList
                tracks={view.map((v) => v.track)}
                contextLabel={t('liked.title')}
                onMove={reorderable ? moveLikedTrack : undefined}
              />
            ) : (
              <EmptyState icon={SearchX} text={t('list.noMatch', { q: query })} />
            )}
          </>
        ) : (
          <EmptyState icon={Heart} text={t('liked.empty')} />
        )}
      </div>
    </div>
  );
}
