import { useMemo, useState } from 'react';
import { Plus, Check, Search, X } from 'lucide-react';
import { useT } from '@/i18n';
import { useProvider } from '@/services/provider';
import { useAsync, useDebounced } from '@/lib/hooks';
import { useLibrary } from '@/stores/library';
import { useUi } from '@/stores/ui';
import { usePlayer } from '@/player/store';
import { Artwork } from './Artwork';
import { ErrorState, ListSkeleton } from './States';
import { artistNames, formatTime } from '@/lib/utils';

/** "Add songs" panel at the bottom of a playlist: search and add without leaving the page. */
export function QuickAdd({ playlistId }: { playlistId: string }) {
  const t = useT();
  const provider = useProvider();
  const [input, setInput] = useState('');
  const q = useDebounced(input.trim(), 350);
  // Select a stable reference; building a Set inside the selector would re-render forever.
  const playlistTracks = useLibrary((s) => s.playlists.find((p) => p.id === playlistId)?.tracks);
  const inPlaylist = useMemo(() => new Set((playlistTracks ?? []).map((x) => x.id)), [playlistTracks]);
  const addToPlaylist = useLibrary((s) => s.addToPlaylist);
  const playTracks = usePlayer((s) => s.playTracks);
  const { data, error, loading, reload } = useAsync(() => provider.searchTracks(q, 8), [q, provider], q.length > 0);

  return (
    <section className="mx-2 mt-8 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)]/40 p-4 sm:mx-4">
      <h2 className="mb-3 font-display text-xl font-bold">{t('playlist.addSongs')}</h2>
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--fg-subtle)]" />
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setInput('')}
          placeholder={t('playlist.addSongsPlaceholder')}
          aria-label={t('playlist.addSongs')}
          className="input !rounded-full !pl-9 !pr-9"
        />
        {input && (
          <button onClick={() => setInput('')} aria-label={t('search.clear')} className="btn-ghost absolute right-2 top-1/2 -translate-y-1/2 p-1">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      <div className="mt-3">
        {q && loading && !data && <ListSkeleton rows={4} />}
        {q && !!error && <ErrorState error={error} onRetry={reload} />}
        {q && data && !data.length && !loading && <p className="py-4 text-sm text-[var(--fg-muted)]">{t('search.noResults', { q })}</p>}
        {q && data && data.length > 0 && (
          <ul className={loading ? 'opacity-60' : ''}>
            {data.map((tr) => {
              const added = inPlaylist.has(tr.id);
              return (
                <li key={tr.id} className="group flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-[var(--surface-hover)]">
                  <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onDoubleClick={() => playTracks([tr], 0)} title={t('common.play')}>
                    <Artwork src={tr.artwork} size={120} className="h-10 w-10" rounded="rounded-md" />
                    <div className="min-w-0">
                      <div className="truncate font-medium">{tr.title}</div>
                      <div className="truncate text-sm text-[var(--fg-muted)]">{artistNames(tr.artists)}{tr.album?.name ? ` • ${tr.album.name}` : ''}</div>
                    </div>
                  </button>
                  <span className="hidden w-12 text-right text-sm tabular-nums text-[var(--fg-muted)] sm:block">{tr.durationSec ? formatTime(tr.durationSec) : ''}</span>
                  <button
                    disabled={added}
                    onClick={() => {
                      addToPlaylist(playlistId, [tr]);
                      useUi.getState().toast(`${t('playlist.inPlaylist')}: ${tr.title}`, 'success');
                    }}
                    className={added
                      ? 'flex items-center gap-1 rounded-full px-3 py-1.5 text-sm text-[var(--fg-muted)]'
                      : 'flex items-center gap-1 rounded-full border border-[var(--fg-subtle)] px-3 py-1.5 text-sm font-semibold transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]'}
                  >
                    {added ? <><Check className="h-4 w-4" /> {t('playlist.inPlaylist')}</> : <><Plus className="h-4 w-4" /> {t('common.add')}</>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
