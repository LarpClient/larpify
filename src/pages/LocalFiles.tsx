import { android } from '@/lib/android';
import { ios } from '@/lib/ios';
import { useMemo, useRef, useState } from 'react';
import { HardDrive, FolderPlus, FileAudio, RefreshCw, Play, Shuffle, Trash2, Folder, X, Sparkles } from 'lucide-react';
import { useLibrary } from '@/stores/library';
import { usePlayer } from '@/player/store';
import { useUi } from '@/stores/ui';
import { useT } from '@/i18n';
import { isAndroid, isIos, isTauri } from '@/lib/platform';
import {
  pickLocalFolder,
  pickLocalFiles,
  scanLocalFolder,
  inspectLocalFiles,
  importWebAudioFiles,
  collectDroppedAudioFiles,
  isLosslessFormat,
} from '@/services/localFiles';
import { clearWebFileHandles } from '@/player/localEngine';
import { TrackList } from '@/components/TrackRow';
import { TrackListControls } from '@/components/TrackListControls';
import { Modal } from '@/components/Modal';
import { filterAndSort, type TrackSort } from '@/lib/listFilter';
import { cn } from '@/lib/utils';

export default function LocalFiles() {
  const t = useT();
  const localTracks = useLibrary((s) => s.localTracks);
  const localFolders = useLibrary((s) => s.localFolders);
  const addLocalTracks = useLibrary((s) => s.addLocalTracks);
  const removeLocalTrack = useLibrary((s) => s.removeLocalTrack);
  const removeManyLocalTracks = useLibrary((s) => s.removeManyLocalTracks);
  const addLocalFolder = useLibrary((s) => s.addLocalFolder);
  const removeLocalFolder = useLibrary((s) => s.removeLocalFolder);
  const clearLocalTracks = useLibrary((s) => s.clearLocalTracks);
  const playTracks = usePlayer((s) => s.playTracks);
  const toast = useUi((s) => s.toast);

  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<TrackSort>('custom');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const desktop = isTauri();

  const losslessCount = useMemo(
    () => localTracks.filter((tr) => isLosslessFormat(tr.format)).length,
    [localTracks],
  );

  const visible = useMemo(() => filterAndSort(localTracks, query, sort).map((v) => v.track), [localTracks, query, sort]);

  const handleAddFolder = async () => {
    if (!desktop || isIos()) {
      folderInputRef.current?.click();
      return;
    }
    setBusy(true);
    try {
      const dir = await pickLocalFolder();
      if (!dir) return;
      addLocalFolder(dir);
      const tracks = await scanLocalFolder(dir);
      const added = addLocalTracks(tracks);
      toast(t('local.addedCount', { n: added }), 'success');
    } catch (err) {
      console.error('[larpify] folder scan failed', err);
      toast(t('common.error'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAddFiles = async () => {
    if (!desktop || isIos()) {
      fileInputRef.current?.click();
      return;
    }
    setBusy(true);
    try {
      const paths = await pickLocalFiles();
      if (!paths.length) return;
      const tracks = await inspectLocalFiles(paths);
      const added = addLocalTracks(tracks);
      toast(t('local.addedCount', { n: added }), 'success');
    } catch (err) {
      console.error('[larpify] file pick failed', err);
      toast(t('common.error'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRescan = async () => {
    if (!desktop || !localFolders.length) return;
    setBusy(true);
    try {
      let totalAdded = 0;
      for (const dir of localFolders) {
        const tracks = await scanLocalFolder(dir);
        totalAdded += addLocalTracks(tracks);
      }
      toast(t('local.rescanDone', { n: totalAdded }), 'success');
    } catch (err) {
      console.error('[larpify] rescan failed', err);
      toast(t('common.error'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleWebFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      // iOS can only pick files through the web input; copy them into app storage so they stay.
      const tracks = isIos()
        ? await inspectLocalFiles(await ios.storeFiles(Array.from(files).filter((f) => /\.(flac|wav|mp3|ogg|opus|m4a|aac|aiff|webm)$/i.test(f.name))))
        : await importWebAudioFiles(files);
      const added = addLocalTracks(tracks);
      toast(t('local.addedCount', { n: added }), 'success');
    } finally {
      setBusy(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    setBusy(true);
    try {
      const dropped = await collectDroppedAudioFiles(e.dataTransfer);
      if (!dropped.length) return;
      const tracks = await importWebAudioFiles(dropped);
      const added = addLocalTracks(tracks);
      toast(t('local.addedCount', { n: added }), 'success');
    } catch (err) {
      console.error('[larpify] drop import failed', err);
      toast(t('common.error'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const playAll = (shuffle = false) => {
    if (!visible.length) return;
    if (shuffle) {
      const copy = visible.slice();
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      playTracks(copy, 0, t('local.title'));
    } else {
      playTracks(visible, 0, t('local.title'));
    }
  };

  return (
    <div
      className={cn('space-y-6 p-6 transition-colors', dragOver && 'ring-2 ring-inset ring-[var(--accent)]')}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => void handleDrop(e)}
    >
      {/* Hidden browser inputs for web fallback */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".flac,.wav,.mp3,.ogg,.opus,.m4a,.aac,.aiff,.webm,audio/*"
        className="hidden"
        onChange={(e) => { void handleWebFiles(e.target.files); e.target.value = ''; }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        webkitdirectory=""
        className="hidden"
        onChange={(e) => { void handleWebFiles(e.target.files); e.target.value = ''; }}
      />

      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-[color-mix(in_srgb,var(--accent)_18%,var(--surface))] shadow-lg ring-1 ring-[color-mix(in_srgb,var(--accent)_35%,transparent)]">
            <HardDrive className="h-9 w-9 accent-text" />
          </div>
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider accent-text">
              <Sparkles className="h-3.5 w-3.5" /> {t('local.losslessBadge')}
            </div>
            <h1 className="font-display text-3xl font-bold md:text-4xl">{t('local.title')}</h1>
            <p className="mt-1 text-sm text-[var(--fg-muted)]">
              {t('common.songs', { n: localTracks.length })}
              {losslessCount > 0 && ` · ${t('local.losslessCount', { n: losslessCount })}`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {localTracks.length > 0 && (
            <>
              <button onClick={() => playAll(false)} className="btn-accent flex items-center gap-2 px-5 py-2 text-sm font-semibold">
                <Play className="h-4 w-4 shrink-0" fill="currentColor" /> {t('common.play')}
              </button>
              <button onClick={() => playAll(true)} className="btn-ghost flex items-center gap-2 border border-[var(--border)] px-4 py-2 text-sm font-medium">
                <Shuffle className="h-4 w-4 shrink-0" /> {t('common.shuffle')}
              </button>
            </>
          )}
          <button onClick={() => void handleAddFolder()} disabled={busy} className="btn-ghost flex items-center gap-2 border border-[var(--border)] px-4 py-2 text-sm font-medium">
            <FolderPlus className="h-4 w-4 shrink-0" /> {t('local.addFolder')}
          </button>
          <button onClick={() => void handleAddFiles()} disabled={busy} className="btn-ghost flex items-center gap-2 border border-[var(--border)] px-4 py-2 text-sm font-medium">
            <FileAudio className="h-4 w-4 shrink-0" /> {t('local.addFiles')}
          </button>
          {desktop && localFolders.length > 0 && (
            <button onClick={() => void handleRescan()} disabled={busy} className="btn-ghost flex items-center gap-2 border border-[var(--border)] px-4 py-2 text-sm font-medium" title={t('local.rescan')}>
              <RefreshCw className={cn('h-4 w-4 shrink-0', busy && 'animate-spin')} /> {t('local.rescan')}
            </button>
          )}
          {localTracks.length > 0 && (
            <button onClick={() => setConfirmClear(true)} className="btn-ghost flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-red-400">
              <Trash2 className="h-4 w-4 shrink-0" /> {t('local.clear')}
            </button>
          )}
        </div>
      </div>

      {/* Saved folders */}
      {localFolders.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {localFolders.map((dir) => (
            <div key={dir} className="flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-hover)] py-1 pl-3 pr-2 text-xs text-[var(--fg-muted)]">
              <Folder className="h-3.5 w-3.5 accent-text" />
              <span className="max-w-xs truncate" title={dir}>{dir}</span>
              <button
                type="button"
                aria-label={t('common.delete')}
                onClick={() => { removeLocalFolder(dir); if (isAndroid()) void android.removeFolder(dir); }}
                className="rounded-full p-0.5 hover:bg-[var(--surface)] hover:text-[var(--fg)]"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Track list or empty dropzone */}
      {localTracks.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)]/40 px-6 py-16 text-center">
          <HardDrive className="mb-3 h-10 w-10 text-[var(--fg-subtle)]" />
          <p className="text-base font-medium">{t('local.empty')}</p>
          <p className="mt-1 max-w-md text-sm text-[var(--fg-muted)]">{t('local.hint')}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <button onClick={() => void handleAddFolder()} disabled={busy} className="btn-accent flex items-center gap-2 px-5 py-2.5 text-sm font-semibold">
              <FolderPlus className="h-4 w-4 shrink-0" /> {t('local.addFolder')}
            </button>
            <button onClick={() => void handleAddFiles()} disabled={busy} className="btn-ghost flex items-center gap-2 border border-[var(--border)] px-4 py-2.5 text-sm font-medium">
              <FileAudio className="h-4 w-4 shrink-0" /> {t('local.addFiles')}
            </button>
          </div>
        </div>
      ) : (
        <div>
          <TrackListControls
            query={query}
            onQuery={setQuery}
            sort={sort}
            onSort={setSort}
            count={visible.length}
            total={localTracks.length}
          />
          {visible.length === 0 ? (
            <p className="py-12 text-center text-sm text-[var(--fg-muted)]">{t('list.noMatch', { q: query })}</p>
          ) : (
            <TrackList
              tracks={visible}
              contextLabel={t('local.title')}
              onRemove={(i) => removeLocalTrack(visible[i].id)}
              onRemoveMany={(indices) => removeManyLocalTracks(indices.map((i) => visible[i].id))}
            />
          )}
        </div>
      )}

      <Modal open={confirmClear} onClose={() => setConfirmClear(false)} title={t('local.clear')}>
        <p className="text-sm text-[var(--fg-muted)]">{t('local.clearConfirm', { n: localTracks.length })}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => setConfirmClear(false)} className="btn-ghost px-4 py-2 text-sm">
            {t('common.cancel')}
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirmClear(false);
              clearLocalTracks();
              void clearWebFileHandles();
            }}
            className="rounded-full bg-red-500 px-5 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90"
          >
            {t('local.clear')}
          </button>
        </div>
      </Modal>
    </div>
  );
}
