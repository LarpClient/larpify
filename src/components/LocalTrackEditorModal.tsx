import { useEffect, useMemo, useState } from 'react';
import { Check, Search, UserRound, X } from 'lucide-react';
import type { Artist, ArtistRef, Track } from '@/core/types';
import { useUi } from '@/stores/ui';
import { useLibrary } from '@/stores/library';
import { usePlayer } from '@/player/store';
import { useProvider } from '@/services/provider';
import { useAsync, useDebounced } from '@/lib/hooks';
import { useT } from '@/i18n';
import { Artwork } from './Artwork';
import { cn } from '@/lib/utils';

export function LocalTrackEditorModal() {
  const t = useT();
  const tracks = useUi((s) => s.localEditorFor);
  const close = () => useUi.getState().openLocalEditor(null);
  const followedArtists = useLibrary((s) => s.artists);
  const updateLocalTracks = useLibrary((s) => s.updateLocalTracks);
  const provider = useProvider();

  const isBulk = (tracks?.length ?? 0) > 1;
  const first = tracks?.[0];

  const [title, setTitle] = useState('');
  const [artistName, setArtistName] = useState('');
  const [selectedArtist, setSelectedArtist] = useState<ArtistRef | null>(null);
  const [albumName, setAlbumName] = useState('');
  const [artwork, setArtwork] = useState('');

  useEffect(() => {
    if (!first) return;
    setTitle(first.title);
    const primary = first.artists[0];
    setArtistName(primary?.name === 'Local File' ? '' : (primary?.name ?? ''));
    setSelectedArtist(primary?.id ? primary : null);
    setAlbumName(first.album?.name ?? '');
    setArtwork(first.artwork ?? '');
  }, [first]);

  useEffect(() => {
    if (!tracks?.length) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tracks]);

  const debouncedQuery = useDebounced(artistName.trim(), 280);
  const catalog = useAsync(
    () => provider.search(debouncedQuery, 'artists'),
    [debouncedQuery, provider],
    !!tracks?.length && debouncedQuery.length >= 2,
  );

  const suggestions = useMemo<Artist[]>(() => {
    const q = artistName.trim().toLowerCase();
    const map = new Map<string, Artist>();
    for (const f of followedArtists) {
      if (!q || f.artist.name.toLowerCase().includes(q)) {
        map.set(f.artist.id, f.artist);
      }
    }
    if (catalog.data?.artists) {
      for (const a of catalog.data.artists) {
        if (!map.has(a.id)) map.set(a.id, a);
      }
    }
    return Array.from(map.values()).slice(0, 6);
  }, [artistName, followedArtists, catalog.data]);

  if (!tracks?.length || !first) return null;

  const pickArtist = (a: Artist) => {
    setArtistName(a.name);
    setSelectedArtist({ id: a.id, name: a.name });
    if (!artwork && a.artwork) setArtwork(a.artwork);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanArtist = artistName.trim();
    const artistRef: ArtistRef =
      selectedArtist && selectedArtist.name.toLowerCase() === cleanArtist.toLowerCase()
        ? selectedArtist
        : { name: cleanArtist || 'Local File' };

    const patch: Partial<Pick<Track, 'title' | 'artists' | 'album' | 'artwork'>> = {
      artists: [artistRef],
    };
    if (!isBulk && title.trim()) {
      patch.title = title.trim();
    }
    if (albumName.trim()) {
      patch.album = { name: albumName.trim() };
    } else if (!isBulk) {
      patch.album = undefined;
    }
    if (artwork.trim()) {
      patch.artwork = artwork.trim();
    } else if (!isBulk) {
      patch.artwork = undefined;
    }

    const ids = tracks.map((tr) => tr.id);
    updateLocalTracks(ids, patch);

    // Sync active player queue immediately so PlayerBar / RightPanel reflect the change.
    const idSet = new Set(ids);
    const ps = usePlayer.getState();
    const patchTrack = (tr: Track) => (idSet.has(tr.id) ? { ...tr, ...patch } : tr);
    if (ps.queue.some((tr) => idSet.has(tr.id))) {
      usePlayer.setState({
        queue: ps.queue.map(patchTrack),
        originalQueue: ps.originalQueue ? ps.originalQueue.map(patchTrack) : null,
      });
    }

    useUi.getState().toast(t('local.savedMeta'), 'success');
    close();
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      onClick={close}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('local.assignArtist')}
        onClick={(e) => e.stopPropagation()}
        className="card w-full max-w-md border border-[var(--border)] p-5 shadow-2xl"
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold">{t('local.assignArtist')}</h2>
            <p className="text-xs text-[var(--fg-muted)]">
              {isBulk ? t('common.selected', { n: tracks.length }) : first.title}
            </p>
          </div>
          <button type="button" onClick={close} aria-label={t('common.close')} className="btn-ghost p-1.5">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          {!isBulk && (
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--fg-muted)]">{t('common.title')}</span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="input text-sm"
              />
            </label>
          )}

          <div className="space-y-1.5">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--fg-muted)]">{t('local.artistLabel')}</span>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--fg-subtle)]" />
                <input
                  value={artistName}
                  onChange={(e) => {
                    setArtistName(e.target.value);
                    if (selectedArtist && e.target.value.trim().toLowerCase() !== selectedArtist.name.toLowerCase()) {
                      setSelectedArtist(null);
                    }
                  }}
                  placeholder={t('local.artistPlaceholder')}
                  className="input !pl-9 text-sm"
                  autoFocus
                />
              </div>
            </label>

            {selectedArtist?.id && (
              <div className="flex items-center gap-1.5 text-xs accent-text">
                <Check className="h-3.5 w-3.5" /> {t('local.linkedArtist', { name: selectedArtist.name })}
              </div>
            )}

            {suggestions.length > 0 && (
              <div className="max-h-44 space-y-0.5 overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]/70 p-1">
                {suggestions.map((a) => {
                  const picked = selectedArtist?.id === a.id;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => pickArtist(a)}
                      className={cn(
                        'flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm transition-colors hover:bg-[var(--surface-hover)]',
                        picked && 'bg-[color-mix(in_srgb,var(--accent)_16%,transparent)]',
                      )}
                    >
                      <Artwork src={a.artwork} kind="artist" size={64} className="h-7 w-7 shrink-0" rounded="rounded-full" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{a.name}</div>
                        {a.subtitle && <div className="truncate text-[11px] text-[var(--fg-subtle)]">{a.subtitle}</div>}
                      </div>
                      {picked ? <Check className="h-4 w-4 shrink-0 accent-text" /> : <UserRound className="h-3.5 w-3.5 shrink-0 text-[var(--fg-subtle)]" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--fg-muted)]">{t('common.album')}</span>
            <input
              value={albumName}
              onChange={(e) => setAlbumName(e.target.value)}
              placeholder={isBulk ? t('local.keepExisting') : ''}
              className="input text-sm"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--fg-muted)]">{t('playlist.coverUrl')}</span>
            <input
              value={artwork}
              onChange={(e) => setArtwork(e.target.value)}
              placeholder={t('playlist.coverPlaceholder')}
              className="input text-sm"
            />
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={close} className="btn-ghost px-4 py-2 text-sm">
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn-primary px-5 py-2 text-sm">
              {t('common.save')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
