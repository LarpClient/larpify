import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { SquarePlay,
  Upload, FileText, Link2, LogOut, Check, Heart, RefreshCw, Search, X, CheckSquare, Square, Layers, AlertCircle, Cloud, Disc3, History as HistoryIcon,
} from 'lucide-react';
import { useT, errorKey } from '@/i18n';
import { getProvider } from '@/providers/registry';
import { youtubePlaylistId } from '@/lib/ytPlaylistId';
import type { YtMusicProvider } from '@/providers/ytmusic/YtMusicProvider';
import { useProvider } from '@/services/provider';
import { useLibrary } from '@/stores/library';
import { useSettings } from '@/stores/settings';
import { useUi } from '@/stores/ui';
import {
  completeSpotifyLogin, fetchSpotifyTracks, listSpotifyPlaylists, matchAll, spotifyConfigured, spotifySignOut,
  spotifyToken, startSpotifyLogin, tracksFromCsv, tracksFromText, type ExternalTrack, type SpotifyPlaylistSummary,
} from '@/services/spotifyImport';
import { getSpotifyRedirectUri } from '@/services/spotifyAuth';
import { isSoundCloudAvailable, resolveSoundCloudUrl } from '@/services/soundcloud';
import { isBandcampAvailable, resolveBandcampUrl } from '@/services/bandcamp';
import { parseBandcampLink, parseSoundCloudLink } from '@/lib/ytLinks';
import { parseSpotifyHistoryJson } from '@/lib/spotifyHistoryImport';
import { syncAllSpotifyPlaylists, syncSingleSpotifyPlaylist } from '@/services/spotifyPlaylistSync';
import { Artwork } from '@/components/Artwork';
import { Spinner } from '@/components/States';
import { Toggle } from '@/components/QueueList';
import { MoveToYouTube } from '@/components/MoveToYouTube';
import { moveToYouTube } from '@/services/toYouTube';
import { cn } from '@/lib/utils';
import type { Track } from '@/core/types';

interface ImportProgress {
  itemIndex: number;
  itemTotal: number;
  itemName: string;
  phase: 'fetching' | 'matching' | 'moving';
  done: number;
  total: number;
}

interface ImportedEntry {
  kind: 'liked' | 'playlist';
  id?: string;
  name: string;
  image?: string;
  matched: number;
  added?: number;
  total: number;
  unmatched: ExternalTrack[];
}

interface BatchSummary {
  entries: ImportedEntry[];
  cancelled?: boolean;
}

type RowStatus = 'idle' | 'pending' | 'active' | 'done' | 'error';

export default function ImportPage() {
  const t = useT();
  const provider = useProvider();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const spotifyClientId = useSettings((s) => s.spotifyClientId);
  const importToYouTube = useSettings((s) => s.importToYouTube);
  const setSettings = useSettings((s) => s.set);

  const [connected, setConnected] = useState(() => !!spotifyToken());
  const [connecting, setConnecting] = useState(false);
  const [playlists, setPlaylists] = useState<SpotifyPlaylistSummary[] | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [playlistFilter, setPlaylistFilter] = useState('');
  const [rowStatus, setRowStatus] = useState<Record<string, RowStatus>>({});
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [summary, setSummary] = useState<BatchSummary | null>(null);
  const [text, setText] = useState('');
  const [textName, setTextName] = useState('');
  const [scUrl, setScUrl] = useState('');
  const [ytUrl, setYtUrl] = useState('');
  const [scMode, setScMode] = useState<'direct' | 'match'>('direct');
  const [bcUrl, setBcUrl] = useState('');
  const [bcMode, setBcMode] = useState<'direct' | 'match'>('direct');
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const historyJsonRef = useRef<HTMLInputElement>(null);
  const [historyImportInfo, setHistoryImportInfo] = useState<{ added: number; files: number } | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const allLocalPlaylists = useLibrary((s) => s.playlists);
  const importedSpotifyPlaylists = useMemo(
    () => allLocalPlaylists.filter((p) => p.importedFrom === 'spotify'),
    [allLocalPlaylists],
  );
  const abortRef = useRef<AbortController | null>(null);
  const scAvailable = isSoundCloudAvailable();
  const bcAvailable = isBandcampAvailable();

  const hasClientId = spotifyConfigured() || Boolean(spotifyClientId.trim());

  const loadPlaylists = useCallback(async () => {
    setLoadingList(true);
    setError(null);
    try {
      const list = await listSpotifyPlaylists();
      setPlaylists(list);
      setSelectedIds((prev) => {
        const valid = new Set(list.map((p) => p.id));
        const kept = new Set([...prev].filter((id) => valid.has(id)));
        return kept;
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/expired|401/i.test(msg)) {
        spotifySignOut();
        setConnected(false);
        setPlaylists(null);
      }
      setError(msg);
    } finally {
      setLoadingList(false);
    }
  }, []);

  // OAuth redirect back from Spotify (Web mode)
  useEffect(() => {
    const code = params.get('code');
    if (!code) return;
    setParams({}, { replace: true });
    completeSpotifyLogin(code)
      .then(() => setConnected(true))
      .catch((e) => setError(String(e.message ?? e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!connected) return;
    void loadPlaylists();
  }, [connected, loadPlaylists]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const handleConnect = async () => {
    setError(null);
    setConnecting(true);
    try {
      const done = await startSpotifyLogin();
      if (done) setConnected(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = () => {
    abortRef.current?.abort();
    spotifySignOut();
    setConnected(false);
    setPlaylists(null);
    setSelectedIds(new Set());
    setRowStatus({});
  };

  const visiblePlaylists = useMemo(() => {
    if (!playlists) return [];
    const q = playlistFilter.trim().toLowerCase();
    if (!q) return playlists;
    return playlists.filter((p) => (p.isLiked ? t('nav.liked') : p.name).toLowerCase().includes(q));
  }, [playlists, playlistFilter, t]);

  const allVisibleSelected =
    visiblePlaylists.length > 0 && visiblePlaylists.every((p) => selectedIds.has(p.id));

  const toggleItem = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (!visiblePlaylists.length) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const p of visiblePlaylists) next.delete(p.id);
      } else {
        for (const p of visiblePlaylists) next.add(p.id);
      }
      return next;
    });
  };

  const runSpotifyBatch = async (targets: SpotifyPlaylistSummary[]) => {
    if (!targets.length) return;
    setError(null);
    setSummary(null);
    const controller = new AbortController();
    abortRef.current = controller;

    const initialStatuses: Record<string, RowStatus> = {};
    for (const item of targets) initialStatuses[item.id] = 'pending';
    setRowStatus(initialStatuses);

    const cache = new Map<string, Track | null>();
    const entries: ImportedEntry[] = [];
    let cancelled = false;

    try {
      for (let i = 0; i < targets.length; i++) {
        if (controller.signal.aborted) {
          cancelled = true;
          break;
        }
        const item = targets[i];
        const displayName = item.isLiked ? t('nav.liked') : item.name;
        setRowStatus((prev) => ({ ...prev, [item.id]: 'active' }));
        setProgress({
          itemIndex: i + 1,
          itemTotal: targets.length,
          itemName: displayName,
          phase: 'fetching',
          done: 0,
          total: Math.max(1, item.total > 0 ? item.total : 1),
        });

        try {
          const ext = await fetchSpotifyTracks(item.id, controller.signal, (fetched, total) => {
            setProgress({
              itemIndex: i + 1,
              itemTotal: targets.length,
              itemName: displayName,
              phase: 'fetching',
              done: fetched,
              total: Math.max(fetched, total),
            });
          });

          if (controller.signal.aborted) {
            cancelled = true;
            break;
          }

          if (!ext.length) {
            setRowStatus((prev) => ({ ...prev, [item.id]: 'done' }));
            entries.push({
              kind: item.isLiked ? 'liked' : 'playlist',
              name: displayName,
              image: item.image,
              matched: 0,
              added: item.isLiked ? 0 : undefined,
              total: 0,
              unmatched: [],
            });
            continue;
          }

          setProgress({
            itemIndex: i + 1,
            itemTotal: targets.length,
            itemName: displayName,
            phase: 'matching',
            done: 0,
            total: ext.length,
          });

          const report = (phase: ImportProgress['phase']) => (done: number, total: number) =>
            setProgress({ itemIndex: i + 1, itemTotal: targets.length, itemName: displayName, phase, done, total });
          let matched: Track[];
          let unmatched: ExternalTrack[];
          if (useSettings.getState().importToYouTube) {
            // Straight from Spotify's own list to YouTube; a song not found stays a Spotify one.
            const moved = await moveToYouTube(ext.flatMap((e) => (e.spotifyTrack ? [e.spotifyTrack] : [])), report('moving'), controller.signal);
            matched = moved.tracks;
            unmatched = ext.filter((e) => !e.spotifyTrack);
          } else {
            ({ matched, unmatched } = await matchAll(provider, ext, report('matching'), controller.signal, 3, cache));
          }

          if (controller.signal.aborted && !matched.length) {
            cancelled = true;
            break;
          }

          if (item.isLiked) {
            const added = useLibrary.getState().setLikedMany(matched, true);
            // Songs liked before this import keep their place but play from where was just picked.
            if (useSettings.getState().importToYouTube) useLibrary.getState().replaceLiked(matched);
            entries.push({
              kind: 'liked',
              name: displayName,
              matched: matched.length,
              added,
              total: ext.length,
              unmatched,
            });
          } else {
            const created = useLibrary.getState().createPlaylist(item.name, matched, {
              importedFrom: 'spotify',
              spotifyPlaylistId: item.id,
              spotifyAutoSync: true,
              onYouTube: useSettings.getState().importToYouTube,
              lastSyncedAt: new Date().toISOString(),
              coverUrl: item.image,
              description: item.description,
            });
            entries.push({
              kind: 'playlist',
              id: created.id,
              name: created.name,
              image: created.coverUrl,
              matched: matched.length,
              total: ext.length,
              unmatched,
            });
          }

          setRowStatus((prev) => ({ ...prev, [item.id]: 'done' }));
          if (controller.signal.aborted) {
            cancelled = true;
            break;
          }
        } catch (err) {
          if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
            cancelled = true;
            break;
          }
          setRowStatus((prev) => ({ ...prev, [item.id]: 'error' }));
          setError(`${displayName}: ${err instanceof Error ? err.message : t(errorKey(err))}`);
        }
      }

      if (entries.length > 0 || cancelled) {
        setSummary({ entries, cancelled });
        const totalMatched = entries.reduce((sum, e) => sum + e.matched, 0);
        const totalSongs = entries.reduce((sum, e) => sum + e.total, 0);
        if (cancelled) {
          useUi.getState().toast(t('import.cancelled'), 'info');
        } else if (entries.length === 1 && entries[0].kind === 'playlist') {
          useUi.getState().toast(t('import.done', { matched: totalMatched, total: totalSongs, name: entries[0].name }), 'success');
        } else {
          useUi.getState().toast(t('import.batchDone', { items: entries.length, matched: totalMatched, total: totalSongs }), 'success');
        }
      }
    } finally {
      setProgress(null);
      abortRef.current = null;
    }
  };

  const runSingleImport = async (name: string, source: 'csv' | 'text', load: () => Promise<ExternalTrack[]>) => {
    setError(null);
    setSummary(null);
    try {
      const ext = await load();
      if (!ext.length) throw new Error(t('search.noResults', { q: name }));
      const controller = new AbortController();
      abortRef.current = controller;
      setProgress({ itemIndex: 1, itemTotal: 1, itemName: name, phase: 'matching', done: 0, total: ext.length });
      const { matched, unmatched } = await matchAll(
        provider,
        ext,
        (done, total) => setProgress({ itemIndex: 1, itemTotal: 1, itemName: name, phase: 'matching', done, total }),
        controller.signal,
      );
      const p = useLibrary.getState().createPlaylist(name, matched, { importedFrom: source });
      setSummary({
        entries: [{ kind: 'playlist', id: p.id, name: p.name, matched: matched.length, total: ext.length, unmatched }],
        cancelled: controller.signal.aborted,
      });
      useUi.getState().toast(t('import.done', { matched: matched.length, total: ext.length, name: p.name }), 'success');
    } catch (e) {
      setError(e instanceof Error && !('code' in e) ? e.message : t(errorKey(e)));
    } finally {
      setProgress(null);
      abortRef.current = null;
    }
  };

  const runBandcampImport = async () => {
    const parsed = parseBandcampLink(bcUrl);
    if (!parsed) {
      setError(t('link.notFound'));
      return;
    }
    setError(null);
    setSummary(null);
    const controller = new AbortController();
    abortRef.current = controller;
    setProgress({ itemIndex: 1, itemTotal: 1, itemName: 'Bandcamp', phase: 'fetching', done: 0, total: 1 });
    try {
      const resolved = await resolveBandcampUrl(parsed.url);
      if (!resolved.tracks.length) throw new Error(t('search.noResults', { q: resolved.title }));
      const name = resolved.kind === 'album' ? `${resolved.artist} — ${resolved.title}` : resolved.title;

      let matched = resolved.tracks;
      let unmatched: ExternalTrack[] = [];
      const total = resolved.tracks.length;
      if (bcMode === 'match') {
        const ext: ExternalTrack[] = resolved.tracks.map((tr) => ({
          title: tr.title,
          artists: tr.artists.map((a) => a.name),
          album: tr.album?.name,
          durationMs: tr.durationSec ? tr.durationSec * 1000 : undefined,
        }));
        setProgress({ itemIndex: 1, itemTotal: 1, itemName: name, phase: 'matching', done: 0, total: ext.length });
        const res = await matchAll(
          provider,
          ext,
          (done, tot) => setProgress({ itemIndex: 1, itemTotal: 1, itemName: name, phase: 'matching', done, total: tot }),
          controller.signal,
        );
        matched = res.matched;
        unmatched = res.unmatched;
      }

      const p = useLibrary.getState().createPlaylist(name, matched, {
        importedFrom: 'bandcamp',
        coverUrl: resolved.artwork,
      });
      setSummary({
        entries: [{ kind: 'playlist', id: p.id, name: p.name, image: p.coverUrl, matched: matched.length, total, unmatched }],
        cancelled: controller.signal.aborted,
      });
      setBcUrl('');
      useUi.getState().toast(t('import.done', { matched: matched.length, total, name: p.name }), 'success');
    } catch (e) {
      setError(e instanceof Error && !('code' in e) ? e.message : t(errorKey(e)));
    } finally {
      setProgress(null);
      abortRef.current = null;
    }
  };

  const runYouTubeImport = async () => {
    const id = youtubePlaylistId(ytUrl);
    if (!id) {
      setError(t('import.youtubeBadLink'));
      return;
    }
    setError(null);
    setSummary(null);
    const item = { itemIndex: 1, itemTotal: 1, itemName: 'YouTube', phase: 'fetching' as const };
    setProgress({ ...item, done: 0, total: 1 });
    try {
      const s = useSettings.getState();
      const yt = getProvider({ id: 'ytmusic', region: s.region, lang: s.language }) as YtMusicProvider;
      const list = await yt.importPlaylist(id, (count) => setProgress({ ...item, done: count, total: count }));
      const tracks = list.tracks ?? [];
      if (!tracks.length) throw new Error(t('import.youtubeBadLink'));
      const p = useLibrary.getState().createPlaylist(list.title, tracks, { coverUrl: list.artwork });
      setSummary({
        entries: [{ kind: 'playlist', id: p.id, name: p.name, image: p.coverUrl, matched: tracks.length, total: tracks.length, unmatched: [] }],
        cancelled: false,
      });
      setYtUrl('');
      useUi.getState().toast(t('import.done', { matched: tracks.length, total: tracks.length, name: p.name }), 'success');
    } catch (e) {
      console.error('[larpify] YouTube import failed', e);
      setError(t('import.youtubeBadLink'));
    } finally {
      setProgress(null);
    }
  };

  const runSoundCloudImport = async () => {
    const parsed = parseSoundCloudLink(scUrl);
    if (!parsed) {
      setError(t('link.notFound'));
      return;
    }
    setError(null);
    setSummary(null);
    const controller = new AbortController();
    abortRef.current = controller;
    setProgress({ itemIndex: 1, itemTotal: 1, itemName: 'SoundCloud', phase: 'fetching', done: 0, total: 1 });
    try {
      const resolved = await resolveSoundCloudUrl(parsed.url);
      if (!resolved.tracks.length) throw new Error(t('search.noResults', { q: resolved.title }));

      if (scMode === 'direct') {
        const p = useLibrary.getState().createPlaylist(resolved.title, resolved.tracks, {
          importedFrom: 'soundcloud',
          coverUrl: resolved.artwork,
        });
        setSummary({
          entries: [
            {
              kind: 'playlist',
              id: p.id,
              name: p.name,
              image: p.coverUrl,
              matched: resolved.tracks.length,
              total: resolved.tracks.length,
              unmatched: [],
            },
          ],
        });
        setScUrl('');
        useUi.getState().toast(
          t('import.done', { matched: resolved.tracks.length, total: resolved.tracks.length, name: p.name }),
          'success',
        );
        return;
      }

      const ext: ExternalTrack[] = resolved.tracks.map((tr) => ({
        title: tr.title,
        artists: tr.artists.map((a) => a.name),
        durationMs: tr.durationSec ? tr.durationSec * 1000 : undefined,
      }));
      setProgress({ itemIndex: 1, itemTotal: 1, itemName: resolved.title, phase: 'matching', done: 0, total: ext.length });
      const { matched, unmatched } = await matchAll(
        provider,
        ext,
        (done, total) => setProgress({ itemIndex: 1, itemTotal: 1, itemName: resolved.title, phase: 'matching', done, total }),
        controller.signal,
      );
      const p = useLibrary.getState().createPlaylist(resolved.title, matched, {
        importedFrom: 'soundcloud',
        coverUrl: resolved.artwork,
      });
      setSummary({
        entries: [
          {
            kind: 'playlist',
            id: p.id,
            name: p.name,
            image: p.coverUrl,
            matched: matched.length,
            total: ext.length,
            unmatched,
          },
        ],
        cancelled: controller.signal.aborted,
      });
      setScUrl('');
      useUi.getState().toast(t('import.done', { matched: matched.length, total: ext.length, name: p.name }), 'success');
    } catch (e) {
      setError(e instanceof Error && !('code' in e) ? e.message : t(errorKey(e)));
    } finally {
      setProgress(null);
      abortRef.current = null;
    }
  };

  const busy = progress !== null;
  const selectedTargets = useMemo(
    () => (playlists ?? []).filter((p) => selectedIds.has(p.id)),
    [playlists, selectedIds],
  );
  const allUnmatched = useMemo(
    () => summary?.entries.flatMap((e) => e.unmatched) ?? [],
    [summary],
  );

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 pb-10 pt-6 sm:px-6">
      <div>
        <h1 className="font-display text-3xl font-bold">{t('import.title')}</h1>
        <p className="mt-1 text-[var(--fg-muted)]">{t('import.subtitle')}</p>
      </div>

      {progress && (
        <div className="card space-y-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-3 text-sm font-medium">
              <Spinner className="h-4 w-4 shrink-0" />
              <span className="truncate">
                {progress.itemTotal > 1
                  ? t('import.batchItem', { cur: progress.itemIndex, total: progress.itemTotal, name: progress.itemName })
                  : progress.itemName}
              </span>
            </div>
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="btn-ghost px-3 py-1 text-xs font-semibold text-red-400"
            >
              {t('common.cancel')}
            </button>
          </div>
          <div className="text-xs text-[var(--fg-muted)]">
            {progress.phase === 'fetching'
              ? t('import.fetching', { done: progress.done, total: progress.total })
              : t(progress.phase === 'moving' ? 'import.moving' : 'import.matching', { done: progress.done, total: progress.total })}
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-[var(--surface-2)]">
            <div
              className="h-full bg-[var(--accent)] transition-all"
              style={{ width: `${progress.total > 0 ? Math.min(100, (progress.done / progress.total) * 100) : 0}%` }}
            />
          </div>
        </div>
      )}

      {error && <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">{error}</div>}

      {summary && (
        <div className="card space-y-3 p-5">
          <div className="flex items-center gap-2 font-semibold">
            <Check className="h-5 w-5 accent-text" />
            {summary.cancelled
              ? t('import.cancelled')
              : summary.entries.length === 1 && summary.entries[0].kind === 'playlist'
                ? t('import.done', {
                    matched: summary.entries[0].matched,
                    total: summary.entries[0].total,
                    name: summary.entries[0].name,
                  })
                : t('import.batchDone', {
                    items: summary.entries.length,
                    matched: summary.entries.reduce((a, b) => a + b.matched, 0),
                    total: summary.entries.reduce((a, b) => a + b.total, 0),
                  })}
          </div>
          <div className="flex flex-wrap gap-2">
            {summary.entries.map((entry, idx) =>
              entry.kind === 'liked' ? (
                <button
                  key={`liked-${idx}`}
                  type="button"
                  onClick={() => navigate('/liked')}
                  className="flex items-center gap-2 rounded-full bg-[var(--surface-2)] px-3.5 py-1.5 text-sm font-medium hover:bg-[var(--surface-hover)]"
                >
                  <Heart className="h-4 w-4 accent-text" fill="currentColor" />
                  <span>{t('import.likedAdded', { added: entry.added ?? entry.matched, matched: entry.matched, total: entry.total })}</span>
                </button>
              ) : (
                <button
                  key={entry.id ?? idx}
                  type="button"
                  disabled={!entry.id}
                  onClick={() => entry.id && navigate(`/playlist/${entry.id}`)}
                  className="flex items-center gap-2 rounded-full bg-[var(--surface-2)] py-1 pl-1.5 pr-3.5 text-sm font-medium hover:bg-[var(--surface-hover)]"
                >
                  <Artwork src={entry.image} kind="playlist" size={64} className="h-6 w-6" rounded="rounded-full" />
                  <span>{entry.name}</span>
                  <span className="text-xs text-[var(--fg-muted)]">({entry.matched}/{entry.total})</span>
                </button>
              ),
            )}
          </div>
          {allUnmatched.length > 0 && (
            <details className="text-sm text-[var(--fg-muted)]">
              <summary className="cursor-pointer">{t('import.unmatched')} ({allUnmatched.length})</summary>
              <ul className="mt-2 max-h-48 space-y-0.5 overflow-auto">
                {allUnmatched.map((u, i) => <li key={i}>{u.artists.join(', ')} — {u.title}</li>)}
              </ul>
            </details>
          )}
        </div>
      )}

      <section className="card space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-[14rem] flex-1">
            <h2 className="flex items-center gap-2 font-display text-lg font-bold">
              <Link2 className="h-5 w-5 text-[#1ed760]" /> Spotify
            </h2>
            <p className="mt-1 text-sm text-[var(--fg-muted)]">{t('import.spotifyReady')}</p>
          </div>
          <div className="flex items-center gap-2">
            {connected ? (
              <>
                <button
                  type="button"
                  disabled={busy || loadingList}
                  onClick={() => void loadPlaylists()}
                  className="btn-ghost flex items-center gap-1.5 px-3 py-2 text-sm disabled:opacity-50"
                >
                  <RefreshCw className={cn('h-4 w-4', loadingList && 'animate-spin')} /> {t('import.refresh')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDisconnect}
                  className="btn-ghost flex items-center gap-2 px-3 py-2 text-sm disabled:opacity-50"
                >
                  <LogOut className="h-4 w-4" /> {t('import.signOut')}
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={!hasClientId || connecting}
                onClick={() => void handleConnect()}
                className="flex items-center gap-2 rounded-full bg-[#1ed760] px-5 py-2 text-sm font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {connecting && <Spinner className="h-4 w-4 !border-black/30 !border-t-black" />}
                {connecting ? t('import.spotifyConnecting') : t('import.spotify')}
              </button>
            )}
          </div>
        </div>

        {!connected && (
          <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/50 p-3.5">
            <label className="block text-xs font-medium text-[var(--fg-muted)]">
              {t('settings.spotifyClientId')}
              <input
                className="input mt-1 font-mono text-xs"
                value={spotifyClientId}
                onChange={(e) => setSettings({ spotifyClientId: e.target.value.trim() })}
                placeholder="32-character Spotify Client ID"
              />
            </label>
            <p className="text-xs text-[var(--fg-subtle)]">
              {t('settings.spotifyRedirect', { uri: getSpotifyRedirectUri('/import') })}
            </p>
          </div>
        )}

        {connected && loadingList && !playlists && (
          <div className="flex items-center gap-3 py-4 text-sm text-[var(--fg-muted)]">
            <Spinner /> {t('common.loading')}
          </div>
        )}

        {connected && playlists && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-y border-[var(--border)] py-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy || !visiblePlaylists.length}
                  onClick={toggleSelectAll}
                  className="btn-ghost flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                >
                  {allVisibleSelected ? <CheckSquare className="h-4 w-4 accent-text" /> : <Square className="h-4 w-4" />}
                  {allVisibleSelected ? t('import.deselectAll') : t('import.selectAll')}
                </button>
                {selectedIds.size > 0 && (
                  <span className="text-xs font-medium text-[var(--fg-muted)]">
                    {t('import.selectedCount', { n: selectedIds.size })}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {playlists.length > 6 && (
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-subtle)]" />
                    <input
                      value={playlistFilter}
                      onChange={(e) => setPlaylistFilter(e.target.value)}
                      placeholder={t('import.filterPlaylists')}
                      className="input !w-44 !rounded-full !py-1.5 !pl-8 !pr-7 text-xs"
                    />
                    {playlistFilter && (
                      <button
                        type="button"
                        onClick={() => setPlaylistFilter('')}
                        className="btn-ghost absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                )}

                {selectedTargets.length > 0 ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runSpotifyBatch(selectedTargets)}
                    className="btn-accent flex items-center gap-2 px-4 py-1.5 text-sm font-semibold disabled:opacity-50"
                  >
                    <Layers className="h-4 w-4" />
                    {t('import.importSelected', { n: selectedTargets.length })}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy || !playlists.length}
                    onClick={() => {
                      setSelectedIds(new Set(playlists.map((p) => p.id)));
                      void runSpotifyBatch(playlists);
                    }}
                    className="btn-accent flex items-center gap-2 px-4 py-1.5 text-sm font-semibold disabled:opacity-50"
                  >
                    <Layers className="h-4 w-4" />
                    {t('import.importAll', { n: playlists.length })}
                  </button>
                )}
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              {visiblePlaylists.map((p) => {
                const checked = selectedIds.has(p.id);
                const status = rowStatus[p.id] ?? 'idle';
                const title = p.isLiked ? t('nav.liked') : p.name;
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={busy}
                    onClick={() => toggleItem(p.id)}
                    aria-pressed={checked}
                    className={cn(
                      'flex items-center gap-3 rounded-xl border p-2.5 text-left transition-colors disabled:opacity-70',
                      checked
                        ? 'border-[var(--accent)] bg-[var(--surface-hover)]'
                        : 'border-transparent bg-[var(--surface-2)] hover:bg-[var(--surface-hover)]',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors',
                        checked
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                          : 'border-[var(--fg-subtle)]/50 bg-transparent',
                      )}
                    >
                      {checked && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                    </span>

                    {p.isLiked ? (
                      <div className="liked-cover flex h-12 w-12 shrink-0 items-center justify-center rounded-md">
                        <Heart className="h-5 w-5 text-black/80" fill="currentColor" />
                      </div>
                    ) : (
                      <Artwork src={p.image} kind="playlist" size={120} className="h-12 w-12 shrink-0" rounded="rounded-md" />
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{title}</div>
                      <div className="truncate text-xs text-[var(--fg-muted)]">
                        {p.total >= 0 ? t('common.songs', { n: p.total }) : ''}
                        {p.isLiked ? (p.total >= 0 ? ` · ${t('import.likedHint')}` : t('import.likedHint')) : ''}
                      </div>
                    </div>

                    {status === 'active' && <Spinner className="h-4 w-4 shrink-0" />}
                    {status === 'done' && <Check className="h-4 w-4 shrink-0 accent-text" />}
                    {status === 'error' && <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      <section className="card space-y-3 p-5">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold">
          <SquarePlay className="h-5 w-5 text-[#ff0033]" /> YouTube / YouTube Music
        </h2>
        <p className="text-sm text-[var(--fg-muted)]">{t('import.youtubeHint')}</p>
        <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); if (!busy && ytUrl.trim()) void runYouTubeImport(); }}>
          <input className="input text-sm" value={ytUrl} onChange={(e) => setYtUrl(e.target.value)} placeholder="https://music.youtube.com/playlist?list=…" aria-label="YouTube" />
          <button type="submit" disabled={busy || !ytUrl.trim()} className="btn-accent shrink-0 px-5 py-2 text-sm disabled:opacity-50">{t('import.youtubeButton')}</button>
        </form>
      </section>

      <section className="card space-y-3 p-5">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold">
          <Cloud className="h-5 w-5 text-[#ff7700]" /> {t('import.soundcloud')}
        </h2>
        <p className="text-sm text-[var(--fg-muted)]">
          {scAvailable ? t('import.soundcloudHint') : t('import.soundcloudDesktopOnly')}
        </p>
        {scAvailable && (
          <>
            <input
              className="input text-sm"
              value={scUrl}
              onChange={(e) => setScUrl(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !busy && scUrl.trim()) void runSoundCloudImport(); }}
              placeholder={t('import.soundcloudPlaceholder')}
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-active={scMode === 'direct'}
                onClick={() => setScMode('direct')}
                className="chip text-xs"
              >
                {t('import.soundcloudDirect')}
              </button>
              <button
                type="button"
                data-active={scMode === 'match'}
                onClick={() => setScMode('match')}
                className="chip text-xs"
              >
                {t('import.soundcloudMatch')}
              </button>
            </div>
            <button
              type="button"
              disabled={busy || !scUrl.trim()}
              onClick={() => void runSoundCloudImport()}
              className="btn-accent px-5 py-2 text-sm disabled:opacity-50"
            >
              {t('import.start')}
            </button>
          </>
        )}
      </section>

      <section className="card space-y-3 p-5">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold">
          <Disc3 className="h-5 w-5 text-[#3cc2e6]" /> {t('import.bandcamp')}
        </h2>
        <p className="text-sm text-[var(--fg-muted)]">
          {bcAvailable ? t('import.bandcampHint') : t('import.bandcampDesktopOnly')}
        </p>
        {bcAvailable && (
          <>
            <input
              className="input text-sm"
              value={bcUrl}
              onChange={(e) => setBcUrl(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !busy && bcUrl.trim()) void runBandcampImport(); }}
              placeholder={t('import.bandcampPlaceholder')}
            />
            <div className="flex flex-wrap gap-2">
              <button type="button" data-active={bcMode === 'direct'} onClick={() => setBcMode('direct')} className="chip text-xs">
                {t('import.bandcampDirect')}
              </button>
              <button type="button" data-active={bcMode === 'match'} onClick={() => setBcMode('match')} className="chip text-xs">
                {t('import.bandcampMatch')}
              </button>
            </div>
            <button
              type="button"
              disabled={busy || !bcUrl.trim()}
              onClick={() => void runBandcampImport()}
              className="btn-accent px-5 py-2 text-sm disabled:opacity-50"
            >
              {t('import.start')}
            </button>
          </>
        )}
      </section>

      <section className="card flex flex-wrap items-center justify-between gap-3 p-5">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-lg font-bold">{t('toYouTube.title')}</h2>
          <p className="mt-0.5 text-sm text-[var(--fg-muted)]">{t('toYouTube.hint')}</p>
        </div>
        <Toggle checked={importToYouTube} onChange={(v) => setSettings({ importToYouTube: v })} label={t('toYouTube.title')} />
        <MoveToYouTube />
      </section>

      {importedSpotifyPlaylists.length > 0 && (
        <section className="card space-y-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 font-display text-lg font-bold">
                <RefreshCw className={cn('h-5 w-5 text-[#1ed760]', syncingAll && 'animate-spin')} />
                {t('spotifySync.title')}
              </h2>
              <p className="mt-0.5 text-sm text-[var(--fg-muted)]">{t('spotifySync.hint')}</p>
            </div>
            <button
              type="button"
              disabled={!connected || syncingAll || busy}
              onClick={() => {
                setSyncingAll(true);
                void syncAllSpotifyPlaylists(provider, { onlyAutoSync: false, silent: false })
                  .catch((err) => setError(err instanceof Error ? err.message : String(err)))
                  .finally(() => setSyncingAll(false));
              }}
              className="btn-accent flex items-center gap-2 px-4 py-2 text-sm disabled:opacity-50"
            >
              <RefreshCw className={cn('h-4 w-4', syncingAll && 'animate-spin')} />
              {syncingAll ? t('spotifySync.syncing') : t('spotifySync.syncAll')}
            </button>
          </div>

          <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/40">
            {importedSpotifyPlaylists.map((pl) => {
              const auto = pl.spotifyAutoSync !== false;
              const isRowSyncing = syncingAll || syncingId === pl.id;
              return (
                <div key={pl.id} className="flex flex-wrap items-center gap-3 px-3.5 py-2.5">
                  <Artwork src={pl.coverUrl ?? pl.tracks[0]?.artwork} size={80} className="h-10 w-10 shrink-0" rounded="rounded-md" />
                  <button
                    type="button"
                    onClick={() => navigate(`/playlist/${pl.id}`)}
                    className="min-w-0 flex-1 text-left hover:underline"
                  >
                    <div className="truncate text-sm font-semibold">{pl.name}</div>
                    <div className="text-xs text-[var(--fg-muted)]">
                      {t('common.songs', { n: pl.tracks.length })}
                      {pl.lastSyncedAt && ` · ${t('spotifySync.lastSynced', { time: new Date(pl.lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) })}`}
                    </div>
                  </button>
                  <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--fg-muted)]">
                    <input
                      type="checkbox"
                      checked={auto}
                      onChange={(e) => useLibrary.getState().updatePlaylist(pl.id, { spotifyAutoSync: e.target.checked })}
                      className="h-3.5 w-3.5 accent-[var(--accent)]"
                    />
                    {t('spotifySync.auto')}
                  </label>
                  <MoveToYouTube playlistId={pl.id} />
                  <button
                    type="button"
                    disabled={!connected || isRowSyncing || busy}
                    onClick={() => {
                      setSyncingId(pl.id);
                      void syncSingleSpotifyPlaylist(pl.id, provider)
                        .then((res) => {
                          if (!res.linked) {
                            useUi.getState().toast(t('spotifySync.notFoundOnSpotify', { name: pl.name }), 'error');
                          } else if (res.added > 0) {
                            useUi.getState().toast(t('spotifySync.autoAdded', { n: res.added, playlists: pl.name }), 'success');
                          } else {
                            useUi.getState().toast(t('spotifySync.upToDate'), 'info');
                          }
                        })
                        .catch((err) => setError(err instanceof Error ? err.message : String(err)))
                        .finally(() => setSyncingId(null));
                    }}
                    className="btn-ghost flex items-center gap-1.5 border border-[var(--border)] px-3 py-1.5 text-xs font-semibold disabled:opacity-40"
                  >
                    <RefreshCw className={cn('h-3.5 w-3.5', isRowSyncing && 'animate-spin')} />
                    {t('spotifySync.syncBtn')}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="card p-5">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold">
          <HistoryIcon className="h-5 w-5 text-[#1ed760]" /> {t('import.spotifyHistoryJson')}
        </h2>
        <p className="mt-1 text-sm text-[var(--fg-muted)]">{t('import.spotifyHistoryJsonHint')}</p>
        <input
          ref={historyJsonRef}
          type="file"
          accept=".json,application/json"
          multiple
          className="hidden"
          onChange={async (e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = '';
            if (!files.length) return;
            setError(null);
            try {
              const lib = useLibrary.getState();
              const allEntries = [];
              for (const f of files) {
                const { entries } = parseSpotifyHistoryJson(await f.text(), { liked: lib.liked, playlists: lib.playlists });
                allEntries.push(...entries);
              }
              const added = lib.importHistory(allEntries);
              setHistoryImportInfo({ added, files: files.length });
              useUi.getState().toast(t('import.spotifyHistoryImported', { n: added }), 'success');
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err));
            }
          }}
        />
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button disabled={busy} onClick={() => historyJsonRef.current?.click()} className="btn-accent px-5 py-2 text-sm disabled:opacity-50">
            {t('import.chooseJsonFiles')}
          </button>
          {historyImportInfo && (
            <span className="flex items-center gap-1.5 text-sm text-emerald-400">
              <Check className="h-4 w-4" />
              {t('import.spotifyHistoryImported', { n: historyImportInfo.added })}
            </span>
          )}
        </div>
      </section>

      <section className="card p-5">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold"><Upload className="h-5 w-5 accent-text" /> {t('import.csv')}</h2>
        <p className="mt-1 text-sm text-[var(--fg-muted)]">{t('import.csvHint')}</p>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            void runSingleImport(f.name.replace(/\.csv$/i, ''), 'csv', async () => tracksFromCsv(await f.text()));
            e.target.value = '';
          }}
        />
        <button disabled={busy} onClick={() => fileRef.current?.click()} className="btn-accent mt-4 px-5 py-2 text-sm disabled:opacity-50">{t('import.start')}</button>
      </section>

      <section className="card p-5">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold"><FileText className="h-5 w-5 accent-text" /> {t('import.text')}</h2>
        <p className="mt-1 text-sm text-[var(--fg-muted)]">{t('import.textHint')}</p>
        <input className="input mt-3" value={textName} onChange={(e) => setTextName(e.target.value)} placeholder={t('playlist.name')} aria-label={t('playlist.name')} maxLength={200} />
        <textarea className="input mt-3 min-h-36 font-mono text-sm" value={text} onChange={(e) => setText(e.target.value)} placeholder={'Daft Punk - Get Lucky\nDawid Podsiadło - Małomiasteczkowy'} />
        <button disabled={busy || !text.trim()} onClick={() => runSingleImport(textName.trim() || `Import ${new Date().toLocaleDateString()}`, 'text', async () => tracksFromText(text))} className="btn-accent mt-3 px-5 py-2 text-sm disabled:opacity-50">{t('import.start')}</button>
      </section>
    </div>
  );
}
