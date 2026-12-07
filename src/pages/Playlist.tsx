import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Pencil, Trash2, MoreHorizontal, ListEnd, ListMusic, SearchX } from 'lucide-react';
import { useT } from '@/i18n';
import { useLibrary } from '@/stores/library';
import { Hero } from '@/components/Hero';
import { TrackList } from '@/components/TrackRow';
import { TrackListControls } from '@/components/TrackListControls';
import { QuickAdd } from '@/components/QuickAdd';
import { EmptyState } from '@/components/States';
import { Modal } from '@/components/Modal';
import { openMenuFromEvent } from '@/components/Menu';
import { usePlayer } from '@/player/store';
import { useUi } from '@/stores/ui';
import { formatTime } from '@/lib/utils';
import { filterAndSort, type TrackSort } from '@/lib/listFilter';
import { Artwork } from '@/components/Artwork';

export default function PlaylistPage() {
  const { id = '' } = useParams();
  const t = useT();
  const navigate = useNavigate();
  const playlist = useLibrary((s) => s.playlists.find((p) => p.id === id));
  const { updatePlaylist, deletePlaylist, removeFromPlaylist, removeManyFromPlaylist, insertIntoPlaylist, movePlaylistTrack } = useLibrary.getState();
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<TrackSort>('custom');
  const view = useMemo(() => filterAndSort(playlist?.tracks ?? [], query, sort), [playlist?.tracks, query, sort]);

  if (!playlist) return <EmptyState icon={ListMusic} text={t('errors.not_found')} />;
  const total = playlist.tracks.reduce((a, tr) => a + (tr.durationSec ?? 0), 0);
  const cover = playlist.coverUrl ?? playlist.tracks[0]?.artwork;
  const mosaic = [...new Set(playlist.tracks.map((x) => x.artwork).filter(Boolean))].slice(0, 4) as string[];
  const reorderable = sort === 'custom' && !query.trim();

  const openEdit = () => {
    setName(playlist.name);
    setDesc(playlist.description ?? '');
    setCoverUrl(playlist.coverUrl ?? '');
    setEditing(true);
  };

  const handleRemove = (viewIdx: number) => {
    const item = view[viewIdx];
    if (!item) return;
    removeFromPlaylist(playlist.id, item.index);
    useUi.getState().toast(
      t('playlist.removedTrack', { title: item.track.title }),
      'info',
      { label: t('common.undo'), onClick: () => insertIntoPlaylist(playlist.id, item.track, item.index) },
    );
  };

  const handleRemoveMany = (viewIndices: number[]) => {
    const origIndices = viewIndices.map((vi) => view[vi]?.index).filter((x): x is number => x !== undefined);
    if (!origIndices.length) return;
    removeManyFromPlaylist(playlist.id, origIndices);
  };

  return (
    <div className="pb-10">
      <Hero
        artwork={cover}
        kind="playlist"
        eyebrow={t('playlist.byYou')}
        title={playlist.name}
        onTitleClick={openEdit}
        titleHint={t('playlist.rename')}
        tracks={playlist.tracks}
        cover={
          !playlist.coverUrl && mosaic.length === 4 ? (
            <button onClick={openEdit} className="grid h-48 w-48 shrink-0 grid-cols-2 overflow-hidden rounded-xl shadow-2xl sm:h-56 sm:w-56">
              {mosaic.map((m) => <Artwork key={m} src={m} size={300} className="h-full w-full" rounded="rounded-none" />)}
            </button>
          ) : undefined
        }
        subtitle={
          <>
            {playlist.description && <p className="mb-1 text-white/70">{playlist.description}</p>}
            {t('common.songs', { n: playlist.tracks.length })}{total > 0 && `, ${formatTime(total)}`}
          </>
        }
        actions={
          <button
            aria-label="More"
            onClick={(e) =>
              openMenuFromEvent(e, [
                { label: t('common.edit'), icon: Pencil, onClick: openEdit },
                { label: t('common.addToQueue'), icon: ListEnd, onClick: () => { usePlayer.getState().addToQueue(playlist.tracks); useUi.getState().toast(t('queue.added'), 'success'); } },
                {
                  label: t('common.delete'), icon: Trash2, danger: true, divider: true,
                  onClick: () => setConfirmDelete(true),
                },
              ])
            }
            className="btn-ghost p-2.5"
          >
            <MoreHorizontal className="h-7 w-7" />
          </button>
        }
      />
      <div className="px-2 sm:px-4">
        {playlist.tracks.length > 0 && (
          <>
            <TrackListControls query={query} onQuery={setQuery} sort={sort} onSort={setSort} count={view.length} total={playlist.tracks.length} />
            {view.length ? (
              <TrackList
                tracks={view.map((v) => v.track)}
                contextLabel={playlist.name}
                onRemove={handleRemove}
                onRemoveMany={handleRemoveMany}
                onMove={reorderable ? (from, to) => movePlaylistTrack(playlist.id, from, to) : undefined}
              />
            ) : (
              <EmptyState icon={SearchX} text={t('list.noMatch', { q: query })} />
            )}
          </>
        )}
        {!playlist.tracks.length && <p className="px-2 py-6 text-[var(--fg-muted)]">{t('playlist.empty')}</p>}
      </div>
      <QuickAdd playlistId={playlist.id} />
      <Modal open={editing} onClose={() => setEditing(false)} title={t('common.edit')}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            updatePlaylist(playlist.id, {
              name: name.trim() || playlist.name,
              description: desc.trim() || undefined,
              coverUrl: coverUrl.trim() || undefined,
            });
            setEditing(false);
          }}
        >
          <label className="block text-sm text-[var(--fg-muted)]">{t('playlist.name')}
            <input className="input mt-1" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} autoFocus onFocus={(e) => e.target.select()} />
          </label>
          <label className="block text-sm text-[var(--fg-muted)]">{t('playlist.description')}
            <textarea className="input mt-1 min-h-24 resize-none" value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={2000} />
          </label>
          <label className="block text-sm text-[var(--fg-muted)]">{t('playlist.coverUrl')}
            <div className="mt-1 flex items-center gap-3">
              {coverUrl.trim() && <Artwork src={coverUrl.trim()} kind="playlist" size={120} className="h-10 w-10 shrink-0" rounded="rounded-md" />}
              <input
                type="url"
                className="input flex-1"
                value={coverUrl}
                onChange={(e) => setCoverUrl(e.target.value)}
                placeholder={t('playlist.coverPlaceholder')}
                maxLength={1000}
              />
            </div>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditing(false)} className="btn-ghost px-4 py-2">{t('common.cancel')}</button>
            <button type="submit" className="btn-accent px-5 py-2">{t('common.save')}</button>
          </div>
        </form>
      </Modal>
      <Modal open={confirmDelete} onClose={() => setConfirmDelete(false)} title={t('common.delete')}>
        <p className="text-sm text-[var(--fg-muted)]">{t('playlist.deleteConfirm', { name: playlist.name })}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => setConfirmDelete(false)} className="btn-ghost px-4 py-2">{t('common.cancel')}</button>
          <button
            type="button"
            onClick={() => {
              setConfirmDelete(false);
              deletePlaylist(playlist.id);
              useUi.getState().toast(t('playlist.deleted'));
              navigate('/library');
            }}
            className="rounded-full bg-red-500 px-5 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90"
          >
            {t('common.delete')}
          </button>
        </div>
      </Modal>
    </div>
  );
}
