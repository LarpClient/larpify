import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams, Link, useLocation } from 'react-router-dom';
import { Search as SearchIcon, X, Clock, Play, Library as LibraryIcon } from 'lucide-react';
import { useT } from '@/i18n';
import { useProvider } from '@/services/provider';
import { getProvider } from '@/providers/registry';
import { YtMusicProvider } from '@/providers/ytmusic/YtMusicProvider';
import { useSettings } from '@/stores/settings';
import { useAsync, useDebounced } from '@/lib/hooks';
import { useLibrary } from '@/stores/library';
import type { MediaItem, SearchFilter, Track } from '@/core/types';
import { TrackList } from '@/components/TrackRow';
import { MediaCard, Shelf, mediaHref, resolveTracks } from '@/components/MediaCard';
import { ErrorState, ListSkeleton, ShelfSkeleton } from '@/components/States';
import { Artwork } from '@/components/Artwork';
import { usePlayer } from '@/player/store';
import { artistNames, cn } from '@/lib/utils';
import { parseMusicLink } from '@/lib/ytLinks';
import { LinkResult } from '@/components/LinkResult';
import { isSoundCloudAvailable, searchSoundCloudTracks } from '@/services/soundcloud';
import { isBandcampAvailable, resolveBandcampUrl, searchBandcamp } from '@/services/bandcamp';
import { useUi } from '@/stores/ui';

type FilterTab = SearchFilter | 'youtube' | 'soundcloud' | 'bandcamp';
const FILTERS: SearchFilter[] = ['all', 'tracks', 'albums', 'artists', 'playlists'];

export default function Search() {
  const t = useT();
  const provider = useProvider();
  const [params, setParams] = useSearchParams();
  const [input, setInput] = useState(params.get('q') ?? '');
  const location = useLocation();
  useEffect(() => {
    if ((location.state as { pasted?: number } | null)?.pasted) setInput(params.get('q') ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state]);
  const rawFilter = (params.get('f') as FilterTab) || 'all';
  const ytTabEnabled = true;
  const scEnabled = isSoundCloudAvailable();
  const bcEnabled = isBandcampAvailable();
  const filter: FilterTab =
    (rawFilter === 'youtube' && !ytTabEnabled) ||
    (rawFilter === 'soundcloud' && !scEnabled) ||
    (rawFilter === 'bandcamp' && !bcEnabled)
      ? 'all'
      : rawFilter;
  const isYtFilter = filter === 'youtube';
  const isScFilter = filter === 'soundcloud';
  const isBcFilter = filter === 'bandcamp';
  const isExternalFilter = isYtFilter || isScFilter || isBcFilter;
  const q = useDebounced(input.trim(), 350);
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const recent = useLibrary((s) => s.recentSearches);
  const addRecent = useLibrary((s) => s.addRecentSearch);
  const clearRecent = useLibrary((s) => s.clearRecentSearches);
  const liked = useLibrary((s) => s.liked);
  const localTracks = useLibrary((s) => s.localTracks);
  const playlists = useLibrary((s) => s.playlists);
  const savedAlbums = useLibrary((s) => s.albums);
  const followedArtists = useLibrary((s) => s.artists);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);
  useEffect(() => {
    const next = new URLSearchParams(params);
    if (q) next.set('q', q);
    else next.delete('q');
    if (next.toString() !== params.toString()) setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const suggestQuery = useDebounced(input, 150);
  const link = useMemo(() => parseMusicLink(input), [input]);
  const results = useAsync(
    () => provider.search(q, (isExternalFilter ? 'all' : filter) as SearchFilter),
    [q, filter, isExternalFilter, provider],
    q.length > 0 && !link && !isExternalFilter,
  );
  const ytResults = useAsync(
    async () => {
      const s = useSettings.getState();
      const yt = getProvider({ id: 'ytmusic', region: s.region, lang: s.language });
      if (yt instanceof YtMusicProvider) {
        return yt.searchYouTube(q);
      }
      const res = await yt.search(q, 'tracks');
      return res.tracks.map((tr) =>
        tr.source.kind === 'youtube'
          ? { ...tr, format: tr.format ?? 'YouTube', source: { ...tr.source, pinSource: true } }
          : tr,
      );
    },
    [q],
    q.length > 0 && !link && isYtFilter,
  );
  const scResults = useAsync(
    () => searchSoundCloudTracks(q, 25),
    [q],
    q.length > 0 && !link && isScFilter,
  );
  const bcResults = useAsync(
    () => searchBandcamp(q, 25),
    [q],
    q.length > 0 && !link && isBcFilter,
  );
  const suggestions = useAsync(() => provider.suggestions?.(suggestQuery) ?? Promise.resolve([]), [suggestQuery, provider], focused && input.trim().length > 1 && !!provider.suggestions && !link && !isExternalFilter);

  const libraryMatches = useMemo(() => {
    const needle = q.toLowerCase();
    if (!needle || link) return { tracks: [] as Track[], playlists: [] as typeof playlists, albums: [] as typeof savedAlbums, artists: [] as typeof followedArtists };
    const hit = (text: string | undefined) => !!text && text.toLowerCase().includes(needle);
    const seen = new Set<string>();
    const tracks: Track[] = [];
    const consider = (tr: Track) => {
      if (seen.has(tr.id)) return;
      if (hit(tr.title) || hit(artistNames(tr.artists)) || hit(tr.album?.name) || hit(tr.format)) {
        seen.add(tr.id);
        tracks.push(tr);
      }
    };
    for (const tr of localTracks) consider(tr);
    for (const l of liked) consider(l.track);
    for (const p of playlists) for (const tr of p.tracks) consider(tr);

    return {
      tracks: tracks.slice(0, 12),
      playlists: playlists.filter((p) => hit(p.name) || hit(p.description)).slice(0, 8),
      albums: savedAlbums.filter((a) => hit(a.album.title) || hit(artistNames(a.album.artists))).slice(0, 8),
      artists: followedArtists.filter((a) => hit(a.artist.name)).slice(0, 8),
    };
  }, [q, link, localTracks, liked, playlists, savedAlbums, followedArtists]);

  const showLibTracks = (filter === 'all' || filter === 'tracks') && libraryMatches.tracks.length > 0;
  const showLibPlaylists = (filter === 'all' || filter === 'playlists') && libraryMatches.playlists.length > 0;
  const showLibAlbums = (filter === 'all' || filter === 'albums') && libraryMatches.albums.length > 0;
  const showLibArtists = (filter === 'all' || filter === 'artists') && libraryMatches.artists.length > 0;
  const hasLibraryHits = showLibTracks || showLibPlaylists || showLibAlbums || showLibArtists;

  useEffect(() => {
    if ((results.data || ytResults.data || scResults.data || bcResults.data) && q) addRecent(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results.data, ytResults.data, scResults.data, bcResults.data]);

  const setFilter = (f: FilterTab) => {
    const next = new URLSearchParams(params);
    next.set('f', f);
    setParams(next, { replace: true });
  };

  const data = results.data;
  const empty = data && !data.tracks.length && !data.albums.length && !data.artists.length && !data.playlists.length;
  const filters: FilterTab[] = [
    ...FILTERS.filter((f) => f === 'all' || f === 'tracks' || (f === 'albums' ? provider.capabilities.albums : f === 'artists' ? true : provider.capabilities.remotePlaylists)),
    ...(ytTabEnabled ? (['youtube'] as const) : []),
    ...(scEnabled ? (['soundcloud'] as const) : []),
    ...(bcEnabled ? (['bandcamp'] as const) : []),
  ];

  return (
    <div className="px-4 pb-10 pt-6 sm:px-6">
      <div className="relative max-w-2xl">
        <SearchIcon className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--fg-subtle)]" />
        <input
          ref={inputRef}
          data-search-input
          value={input}
          onChange={(e) => { setInput(e.target.value); setFocused(true); }}
          onBlur={() => setTimeout(() => setFocused(false), 150)}
          onKeyDown={(e) => { if (e.key === 'Enter') { setFocused(false); addRecent(input); } }}
          placeholder={t('search.placeholder')}
          aria-label={t('nav.search')}
          className="input !rounded-full !py-3.5 !pl-12 !pr-12 text-base"
        />
        {input && (
          <button aria-label={t('search.clear')} onClick={() => { setInput(''); inputRef.current?.focus(); }} className="btn-ghost absolute right-3 top-1/2 -translate-y-1/2 p-1.5"><X className="h-4 w-4" /></button>
        )}
        {focused && (suggestions.data?.length ?? 0) > 0 && (
          <ul className="glass absolute inset-x-0 top-full z-30 mt-2 overflow-hidden rounded-2xl border border-[var(--border)] py-2 shadow-[var(--shadow)]">
            {suggestions.data!.map((s) => (
              <li key={s}>
                <button onMouseDown={() => { setInput(s); setFocused(false); }} className="flex w-full items-center gap-3 px-4 py-2 text-left text-sm hover:bg-[var(--surface-hover)]">
                  <SearchIcon className="h-4 w-4 text-[var(--fg-subtle)]" /> {s}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {link && <div className="mt-6"><LinkResult link={link} /></div>}
      {q && !link && (
        <div className="mt-5 flex flex-wrap gap-2">
          {filters.map((f) => (
            <button key={f} data-active={filter === f} onClick={() => setFilter(f)} className="chip shrink-0">{t(`search.${f}` as const)}</button>
          ))}
        </div>
      )}

      <div className={cn('mt-6 space-y-8', link && 'hidden')}>
        {!q && (
          recent.length > 0 ? (
            <section>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-display text-xl font-bold">{t('search.recent')}</h2>
                <button onClick={clearRecent} className="btn-ghost px-3 py-1 text-sm">{t('search.clear')}</button>
              </div>
              <div className="flex flex-wrap gap-2">
                {recent.map((r) => (
                  <button key={r} onClick={() => setInput(r)} className="chip flex items-center gap-2"><Clock className="h-3.5 w-3.5 opacity-60" /> {r}</button>
                ))}
              </div>
            </section>
          ) : (
            <p className="text-[var(--fg-muted)]">{t('search.browse')}</p>
          )
        )}
        {q && hasLibraryHits && (
          <section className="space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)]/40 p-4">
            <h2 className="flex items-center gap-2 font-display text-lg font-bold">
              <LibraryIcon className="h-4 w-4 accent-text" /> {t('search.inLibrary')}
            </h2>
            {showLibTracks && (
              <TrackList tracks={libraryMatches.tracks.slice(0, filter === 'tracks' ? 12 : 4)} showAlbum={false} contextLabel={t('search.inLibrary')} />
            )}
            {(showLibPlaylists || showLibAlbums || showLibArtists) && (
              <div className="flex flex-wrap gap-2">
                {showLibPlaylists && libraryMatches.playlists.map((p) => (
                  <Link key={p.id} to={`/playlist/${p.id}`} className="flex items-center gap-2.5 rounded-xl bg-[var(--surface)] px-3 py-2 text-sm transition-colors hover:bg-[var(--surface-hover)]">
                    <Artwork src={p.coverUrl ?? p.tracks[0]?.artwork} kind="playlist" size={64} className="h-9 w-9 shrink-0" rounded="rounded-md" />
                    <div className="min-w-0">
                      <div className="max-w-[180px] truncate font-medium">{p.name}</div>
                      <div className="text-xs text-[var(--fg-muted)]">{t('common.songs', { n: p.tracks.length })}</div>
                    </div>
                  </Link>
                ))}
                {showLibAlbums && libraryMatches.albums.map((a) => (
                  <Link key={a.album.id} to={`/album/${a.album.id}`} className="flex items-center gap-2.5 rounded-xl bg-[var(--surface)] px-3 py-2 text-sm transition-colors hover:bg-[var(--surface-hover)]">
                    <Artwork src={a.album.artwork} size={64} className="h-9 w-9 shrink-0" rounded="rounded-md" />
                    <div className="min-w-0">
                      <div className="max-w-[180px] truncate font-medium">{a.album.title}</div>
                      <div className="max-w-[180px] truncate text-xs text-[var(--fg-muted)]">{artistNames(a.album.artists)}</div>
                    </div>
                  </Link>
                ))}
                {showLibArtists && libraryMatches.artists.map((a) => (
                  <Link key={a.artist.id} to={`/artist/${a.artist.id}`} className="flex items-center gap-2.5 rounded-xl bg-[var(--surface)] px-3 py-2 text-sm transition-colors hover:bg-[var(--surface-hover)]">
                    <Artwork src={a.artist.artwork} kind="artist" size={64} className="h-9 w-9 shrink-0" rounded="rounded-full" />
                    <div className="max-w-[160px] truncate font-medium">{a.artist.name}</div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )}
        {q && isYtFilter && ytResults.loading && !ytResults.data && <ListSkeleton />}
        {q && isYtFilter && !!ytResults.error && <ErrorState error={ytResults.error} onRetry={ytResults.reload} />}
        {q && isYtFilter && ytResults.data && (
          ytResults.data.length > 0 ? (
            <TrackList tracks={ytResults.data} showAlbum={false} contextLabel={`YouTube · ${q}`} />
          ) : (
            <p className="py-10 text-center text-[var(--fg-muted)]">{t('search.noResults', { q })}</p>
          )
        )}
        {q && isScFilter && scResults.loading && !scResults.data && <ListSkeleton />}
        {q && isScFilter && !!scResults.error && <ErrorState error={scResults.error} onRetry={scResults.reload} />}
        {q && isScFilter && scResults.data && (
          scResults.data.length > 0 ? (
            <TrackList tracks={scResults.data} showAlbum={false} contextLabel={`SoundCloud · ${q}`} />
          ) : (
            <p className="py-10 text-center text-[var(--fg-muted)]">{t('search.noResults', { q })}</p>
          )
        )}
        {q && isBcFilter && bcResults.loading && !bcResults.data && <ListSkeleton />}
        {q && isBcFilter && !!bcResults.error && <ErrorState error={bcResults.error} onRetry={bcResults.reload} />}
        {q && isBcFilter && bcResults.data && (
          bcResults.data.length > 0 ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {bcResults.data.map((hit) => (
                <div
                  key={hit.url}
                  onClick={() => setInput(hit.url)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && setInput(hit.url)}
                  className="group flex cursor-pointer items-center gap-3 rounded-xl bg-[var(--surface-2)] p-2.5 transition-colors hover:bg-[var(--surface-hover)]"
                >
                  <Artwork src={hit.artwork ?? undefined} kind={hit.kind === 'album' ? 'playlist' : 'track'} size={160} className="h-14 w-14 shrink-0" rounded="rounded-lg" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{hit.title}</div>
                    <div className="truncate text-xs text-[var(--fg-muted)]">{hit.artist}{hit.album ? ` · ${hit.album}` : ''}</div>
                    <span className="mt-1 inline-block rounded bg-[#1da0c3]/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#3cc2e6]">
                      {hit.kind === 'album' ? t('search.albums') : t('search.tracks')}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label={t('common.play')}
                    onClick={async (e) => {
                      e.stopPropagation();
                      try {
                        const res = await resolveBandcampUrl(hit.url);
                        if (res.tracks.length) usePlayer.getState().playTracks(res.tracks, 0, res.title);
                      } catch (err) {
                        useUi.getState().toast(err instanceof Error ? err.message : t('common.error'), 'error');
                      }
                    }}
                    className="btn-accent flex h-9 w-9 shrink-0 items-center justify-center rounded-full opacity-90 transition-transform hover:scale-105 group-hover:opacity-100"
                  >
                    <Play className="ml-0.5 h-4 w-4" fill="currentColor" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-10 text-center text-[var(--fg-muted)]">{t('search.noResults', { q })}</p>
          )
        )}
        {q && !isExternalFilter && results.loading && !data && (filter === 'tracks' ? <ListSkeleton /> : <><ListSkeleton rows={4} /><ShelfSkeleton /></>)}
        {q && !isExternalFilter && !!results.error && <ErrorState error={results.error} onRetry={results.reload} />}
        {q && !isExternalFilter && empty && !hasLibraryHits && !results.loading && <p className="py-10 text-center text-[var(--fg-muted)]">{t('search.noResults', { q })}</p>}
        {!isExternalFilter && data && !empty && (
          <div className={cn('space-y-8 transition-opacity', results.loading && 'opacity-60')}>
            {filter === 'all' && (
              <>
                <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                  {(data.top ?? (data.tracks[0] && { type: 'track' as const, item: data.tracks[0] })) && (
                    <section className="min-w-0">
                      <h2 className="mb-3 font-display text-xl font-bold">{t('search.top')}</h2>
                      <TopResult media={(data.top ?? { type: 'track', item: data.tracks[0] }) as MediaItem} />
                    </section>
                  )}
                  {data.tracks.length > 0 && (
                    <section className="min-w-0">
                      <h2 className="mb-3 font-display text-xl font-bold">{t('search.tracks')}</h2>
                      <TrackList tracks={data.tracks.slice(0, 5)} showAlbum={false} contextLabel={q} />
                    </section>
                  )}
                </div>
                <Shelf title={t('search.artists')} items={data.artists.map((item) => ({ type: 'artist', item }))} />
                <Shelf title={t('search.albums')} items={data.albums.map((item) => ({ type: 'album', item }))} />
                <Shelf title={t('search.playlists')} items={data.playlists.map((item) => ({ type: 'playlist', item }))} />
              </>
            )}
            {filter === 'tracks' && <TrackList tracks={data.tracks} contextLabel={q} />}
            {filter !== 'all' && filter !== 'tracks' && (
              <div className="grid grid-cols-2 gap-1 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
                {(filter === 'albums' ? data.albums.map((item) => ({ type: 'album', item }) as MediaItem)
                  : filter === 'artists' ? data.artists.map((item) => ({ type: 'artist', item }) as MediaItem)
                    : data.playlists.map((item) => ({ type: 'playlist', item }) as MediaItem)
                ).map((m) => <MediaCard key={m.item.id} media={m} className="!w-full" />)}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function TopResult({ media }: { media: MediaItem }) {
  const t = useT();
  const playTracks = usePlayer((s) => s.playTracks);
  const href = mediaHref(media);
  const title = media.type === 'artist' ? media.item.name : media.item.title;
  const sub = media.type === 'track' || media.type === 'album' ? artistNames(media.item.artists) : media.item.subtitle;
  const label = media.type === 'track' ? t('search.tracks') : media.type === 'album' ? t('search.albums') : media.type === 'artist' ? t('search.artists') : t('search.playlists');
  const inner = (
    <div className="group relative rounded-2xl bg-[var(--surface-2)] p-5 transition-colors hover:bg-[var(--surface-hover)]">
      <Artwork src={media.item.artwork} size={300} className="h-24 w-24 shadow-xl" rounded={media.type === 'artist' ? 'rounded-full' : 'rounded-lg'} kind={media.type === 'artist' ? 'artist' : 'track'} />
      <div className="mt-4 truncate font-display text-3xl font-bold">{title}</div>
      <div className="mt-1 flex items-center gap-2 text-sm text-[var(--fg-muted)]">
        <span className="rounded-full bg-[var(--bg)] px-2.5 py-0.5 text-xs font-semibold text-[var(--fg)]">{label}</span>
        <span className="truncate">{sub}</span>
      </div>
      <button
        aria-label={t('common.play')}
        onClick={async (e) => { e.preventDefault(); e.stopPropagation(); const tr = await resolveTracks(media); if (tr.length) playTracks(tr, 0, title); }}
        className="btn-accent absolute bottom-5 right-5 flex h-12 w-12 items-center justify-center opacity-0 shadow-xl transition-opacity group-hover:opacity-100 focus:opacity-100 max-md:opacity-100"
      >
        <Play className="ml-0.5 h-5 w-5" fill="currentColor" />
      </button>
    </div>
  );
  return href ? (
    <Link to={href} state={media.type === 'artist' ? { name: media.item.name } : undefined}>
      {inner}
    </Link>
  ) : <div onDoubleClick={async () => playTracks(await resolveTracks(media), 0)}>{inner}</div>;
}
