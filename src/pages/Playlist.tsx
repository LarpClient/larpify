import { useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Pencil, Trash2, MoreHorizontal, ListEnd, ListMusic, SearchX,
  Copy, Sparkles, Download, Upload, FileText, FileSpreadsheet, ListVideo, X, RefreshCw,
} from 'lucide-react';
import { useT } from '@/i18n';
import { useLibrary } from '@/stores/library';
import { useProvider } from '@/services/provider';
import { isSpotifySignedIn } from '@/services/spotifyAuth';
import { syncSingleSpotifyPlaylist } from '@/services/spotifyPlaylistSync';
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
import {
  exportPlaylistCsv,
  exportPlaylistM3u,
  exportPlaylistText,
  findDuplicateTrackIndices,
  imageFileToCoverDataUrl,
  safeFilename,
  triggerFileDownload,
} from '@/lib/playlistTools';

export default function PlaylistPage() {
  const { id = '' } = useParams();
  const t = useT();
  const navigate = useNavigate();
  const playlist = useLibrary((s) => s.playlists.find((p) => p.id === id));
  const {
    updatePlaylist,
    deletePlaylist,
    duplicatePlaylist,
    deduplicatePlaylist,
    removeFromPlaylist,
    removeManyFromPlaylist,
    insertIntoPlaylist,
    movePlaylistTrack,
  } = useLibrary.getState();
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<TrackSort>('custom');
  const [syncingSpotify, setSyncingSpotify] = useState(false);
  const provider = useProvider();
  const coverFileRef = useRef<HTMLInputElement>(null);

  const view = useMemo(() => filterAndSort(playlist?.tracks ?? [], query, sort), [playlist?.tracks, query, sort]);
  const duplicateCount = useMemo(() => findDuplicateTrackIndices(playlist?.tracks ?? []).length, [playlist?.tracks]);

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

  const handleCoverUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await imageFileToCoverDataUrl(file);
      setCoverUrl(dataUrl);
    } catch {
      useUi.getState().toast(t('common.error'), 'error');
    }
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

  const handleDuplicate = () => {
    const copy = duplicatePlaylist(playlist.id, t('playlist.copySuffix'));
    if (copy) {
      useUi.getState().toast(t('playlist.duplicated', { name: copy.name }), 'success');
      navigate(`/playlist/${copy.id}`);
    }
  };

  const handleDeduplicate = () => {
    const removed = deduplicatePlaylist(playlist.id);
    if (removed > 0) useUi.getState().toast(t('playlist.duplicatesRemoved', { n: removed }), 'success');
    else useUi.getState().toast(t('playlist.noDuplicates'), 'info');
  };

  const baseName = safeFilename(playlist.name);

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
          <div className="flex flex-wrap items-center gap-2">
            {playlist.importedFrom === 'spotify' && (
              <button
                type="button"
                disabled={syncingSpotify}
                onClick={() => {
                  if (!isSpotifySignedIn()) {
                    navigate('/import');
                    return;
                  }
                  setSyncingSpotify(true);
                  void syncSingleSpotifyPlaylist(playlist.id, provider)
                    .then((res) => {
                      if (!res.linked) {
                        useUi.getState().toast(t('spotifySync.notFoundOnSpotify', { name: playlist.name }), 'error');
                      } else if (res.added > 0) {
                        useUi.getState().toast(t('spotifySync.autoAdded', { n: res.added, playlists: playlist.name }), 'success');
                      } else {
                        useUi.getState().toast(t('spotifySync.upToDate'), 'info');
                      }
                    })
                    .catch((e) => useUi.getState().toast(e instanceof Error ? e.message : t('common.error'), 'error'))
                    .finally(() => setSyncingSpotify(false));
                }}
                className="chip flex items-center gap-1.5 text-xs disabled:opacity-50"
                title={t('spotifySync.syncBtn')}
              >
                <RefreshCw className={`h-3.5 w-3.5 text-[#1ed760] ${syncingSpotify ? 'animate-spin' : ''}`} />
                {syncingSpotify ? t('spotifySync.syncing') : t('spotifySync.syncBtn')}
              </button>
            )}
            {duplicateCount > 0 && (
              <button
                type="button"
                onClick={handleDeduplicate}
                className="chip flex items-center gap-1.5 text-xs"
                title={t('playlist.removeDuplicates')}
              >
                <Sparkles className="h-3.5 w-3.5 accent-text" /> {t('playlist.removeDuplicates')} ({duplicateCount})
              </button>
            )}
            <button
              aria-label="More"
              onClick={(e) =>
                openMenuFromEvent(e, [
                  { label: t('common.edit'), icon: Pencil, onClick: openEdit },
                  { label: t('common.addToQueue'), icon: ListEnd, onClick: () => { usePlayer.getState().addToQueue(playlist.tracks); useUi.getState().toast(t('queue.added'), 'success'); } },
                  { label: t('playlist.duplicate'), icon: Copy, onClick: handleDuplicate, divider: true },
                  {
                    label: duplicateCount > 0 ? `${t('playlist.removeDuplicates')} (${duplicateCount})` : t('playlist.removeDuplicates'),
                    icon: Sparkles,
                    onClick: handleDeduplicate,
                  },
                  { label: t('playlist.export'), icon: Download, onClick: () => setExportOpen(true) },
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
          </div>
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
          <div className="space-y-1.5 text-sm text-[var(--fg-muted)]">
            <span>{t('playlist.coverUrl')}</span>
            <div className="flex items-center gap-3">
              {coverUrl.trim() && (
                <div className="relative shrink-0">
                  <Artwork src={coverUrl.trim()} kind="playlist" size={120} className="h-12 w-12" rounded="rounded-md" />
                  <button
                    type="button"
                    aria-label={t('playlist.removeCover')}
                    title={t('playlist.removeCover')}
                    onClick={() => setCoverUrl('')}
                    className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/80 text-white hover:bg-red-500"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}
              <input
                type="text"
                className="input flex-1 text-xs"
                value={coverUrl.startsWith('data:') ? '' : coverUrl}
                onChange={(e) => setCoverUrl(e.target.value)}
                placeholder={coverUrl.startsWith('data:') ? t('playlist.uploadCover') : t('playlist.coverPlaceholder')}
                maxLength={1000}
              />
              <input
                ref={coverFileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => { void handleCoverUpload(e.target.files?.[0]); e.target.value = ''; }}
              />
              <button
                type="button"
                onClick={() => coverFileRef.current?.click()}
                className="chip flex shrink-0 items-center gap-1.5 text-xs"
              >
                <Upload className="h-3.5 w-3.5" /> {t('playlist.uploadCover')}
              </button>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditing(false)} className="btn-ghost px-4 py-2">{t('common.cancel')}</button>
            <button type="submit" className="btn-accent px-5 py-2">{t('common.save')}</button>
          </div>
        </form>
      </Modal>

      <Modal open={exportOpen} onClose={() => setExportOpen(false)} title={t('playlist.export')}>
        <p className="text-sm text-[var(--fg-muted)]">
          {t('playlist.exportHint', { name: playlist.name, n: playlist.tracks.length })}
        </p>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => {
              triggerFileDownload(`${baseName}.csv`, exportPlaylistCsv(playlist), 'text/csv;charset=utf-8');
              setExportOpen(false);
            }}
            className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-left transition-colors hover:bg-[var(--surface-hover)]"
          >
            <FileSpreadsheet className="h-5 w-5 shrink-0 accent-text" />
            <div>
              <div className="text-sm font-semibold">CSV (Exportify)</div>
              <div className="text-xs text-[var(--fg-muted)]">.csv</div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => {
              triggerFileDownload(`${baseName}.m3u8`, exportPlaylistM3u(playlist), 'audio/x-mpegurl;charset=utf-8');
              setExportOpen(false);
            }}
            className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-left transition-colors hover:bg-[var(--surface-hover)]"
          >
            <ListVideo className="h-5 w-5 shrink-0 accent-text" />
            <div>
              <div className="text-sm font-semibold">M3U8</div>
              <div className="text-xs text-[var(--fg-muted)]">.m3u8</div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => {
              triggerFileDownload(`${baseName}.txt`, exportPlaylistText(playlist), 'text/plain;charset=utf-8');
              setExportOpen(false);
            }}
            className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-left transition-colors hover:bg-[var(--surface-hover)]"
          >
            <FileText className="h-5 w-5 shrink-0 accent-text" />
            <div>
              <div className="text-sm font-semibold">Tekst / Text</div>
              <div className="text-xs text-[var(--fg-muted)]">.txt</div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(exportPlaylistText(playlist)).then(() => {
                useUi.getState().toast(t('common.copied'), 'success');
                setExportOpen(false);
              });
            }}
            className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-left transition-colors hover:bg-[var(--surface-hover)]"
          >
            <Copy className="h-5 w-5 shrink-0 accent-text" />
            <div>
              <div className="text-sm font-semibold">{t('playlist.exportCopyText')}</div>
              <div className="text-xs text-[var(--fg-muted)]">Clipboard</div>
            </div>
          </button>
        </div>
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
