import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Heart, MoreHorizontal, Play, Pause, GripVertical, ListStart, ListEnd, ListPlus, Trash2, UserRound, X } from 'lucide-react';
import type { Track } from '@/core/types';
import { Artwork } from './Artwork';
import { usePlayer } from '@/player/store';
import { useLibrary } from '@/stores/library';
import { requestPlayCount, usePlayCounts } from '@/services/playCounts';
import { useSettings } from '@/stores/settings';
import { useUi } from '@/stores/ui';
import { cn, formatTime } from '@/lib/utils';
import { openMenuFromEvent } from './Menu';
import { bulkTrackMenuItems, trackMenuItems } from './trackActions';
import { useT } from '@/i18n';
import { Equalizer } from './Equalizer';
import { LikeHeart } from './LikeHeart';
import { swipeAction, useSwipeRow } from '@/lib/useSwipeRow';

export const TRACK_DRAG_MIME = 'application/x-larpify-tracks';
const ROW_HEIGHT = 56;
const VIRTUALIZE_THRESHOLD = 60;
const OVERSCAN = 6;

export function bandcampAlbumHref(track: Track): string | null {
  if (track.source.kind !== 'bandcamp' || !track.source.pageUrl) return null;
  return `/search?q=${encodeURIComponent(track.source.pageUrl)}`;
}

/** `searchMissing` links names the source gave no page for to a search for them. */
export function ArtistLinks({ track, className, searchMissing = false }: { track: Track; className?: string; searchMissing?: boolean }) {
  const bcHref = bandcampAlbumHref(track);
  return (
    <span className={cn('truncate', className)}>
      {track.artists.map((a, i) => (
        <span key={`${a.name}-${i}`}>
          {i > 0 && ', '}
          {a.id && (track.provider === 'ytmusic' || track.provider === 'spotify' || track.provider === 'local') ? (
            <Link to={`/artist/${a.id}`} state={{ name: a.name }} draggable={false} onClick={(e) => e.stopPropagation()} className="hover:text-[var(--fg)] hover:underline">
              {a.name}
            </Link>
          ) : bcHref ? (
            <Link to={bcHref} state={{ pasted: Date.now() }} draggable={false} onClick={(e) => e.stopPropagation()} className="hover:text-[var(--fg)] hover:underline">
              {a.name}
            </Link>
          ) : searchMissing ? (
            <Link to={`/search?q=${encodeURIComponent(a.name)}`} state={{ pasted: Date.now() }} draggable={false} onClick={(e) => e.stopPropagation()} className="hover:text-[var(--fg)] hover:underline">
              {a.name}
            </Link>
          ) : (
            a.name
          )}
        </span>
      ))}
    </span>
  );
}

interface Props {
  track: Track;
  index: number;
  onPlay: () => void;
  showAlbum?: boolean;
  showArtwork?: boolean;
  onRemove?: () => void;
  meta?: React.ReactNode;
  /** Show YouTube play counts (artist page). */
  showPlays?: boolean;
  selected?: boolean;
  onSelect?: (e: React.MouseEvent) => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  onDragTracks?: (e: React.DragEvent) => void;
}

export const TrackRow = memo(function TrackRow({
  track, index, onPlay, showAlbum = true, showArtwork = true, onRemove, meta, showPlays, selected, onSelect, onContextMenu, onDragTracks,
}: Props) {
  const t = useT();
  const navigate = useNavigate();
  const isCurrent = usePlayer((s) => s.queue[s.index]?.id === track.id);
  const playing = usePlayer((s) => isCurrent && (s.status === 'playing' || s.status === 'buffering'));
  const togglePlay = usePlayer((s) => s.togglePlay);
  const liked = useLibrary((s) => !!s.likedIds[track.id]);
  const showSourceBadges = useSettings((s) => s.showSourceBadges !== false);
  const plays = usePlayCounts((s) => (showPlays ? s.entries[track.id]?.count : undefined));
  useEffect(() => {
    if (showPlays) requestPlayCount(track);
  }, [showPlays, track]);
  const swipe = useSwipeRow(
    () => {
      usePlayer.getState().addToQueue([track]);
      useUi.getState().toast(t('track.addedQueue', { title: track.title }), 'info');
    },
    () => useUi.getState().openPlaylistPicker([track]),
  );
  const target = swipeAction(swipe.dx);

  return (
    <div
      role="row"
      tabIndex={0}
      aria-selected={selected}
      draggable={!!onDragTracks}
      onDragStart={onDragTracks}
      onClick={onSelect}
      onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); }}
      onAuxClick={(e) => {
        if (e.button === 1) {
          e.preventDefault();
          e.stopPropagation();
          usePlayer.getState().playNext([track]);
          useUi.getState().toast(t('track.addedNext', { title: track.title }), 'info');
        }
      }}
      onDoubleClick={onPlay}
      {...swipe.handlers}
      onKeyDown={(e) => e.key === 'Enter' && onPlay()}
      onContextMenu={(e) => {
        if (onContextMenu) onContextMenu(e);
        else openMenuFromEvent(e, trackMenuItems(track, navigate, { onRemove }));
      }}
      style={{
        ...(index < 18 ? ({ '--i': index } as React.CSSProperties) : null),
        ...(swipe.dx ? { transform: `translateX(${swipe.dx}px)`, animation: 'none', transition: 'none', contain: 'none', contentVisibility: 'visible' as const } : null),
      }}
      className={cn(
        index < 18 && 'cozy-row',
        'track-row group relative grid h-14 pointer-coarse:touch-pan-y pointer-coarse:select-none items-center gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-[var(--surface-hover)] focus-visible:bg-[var(--surface-hover)] outline-none',
        selected && 'bg-[color-mix(in_srgb,var(--accent)_16%,transparent)] ring-1 ring-inset ring-[color-mix(in_srgb,var(--accent)_35%,transparent)]',
        showAlbum || showPlays ? 'grid-cols-[2rem_minmax(0,1fr)_auto] md:grid-cols-[2rem_minmax(0,4fr)_minmax(0,3fr)_auto]' : 'grid-cols-[2rem_minmax(0,1fr)_auto]',
      )}
    >
      {/* What letting go will do, uncovered beside the row as it moves. */}
      {swipe.dx !== 0 && (
        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full',
            swipe.dx > 0 ? 'right-full mr-3' : 'left-full ml-3',
            target ? 'bg-[var(--accent)] text-[var(--bg)]' : 'bg-[var(--surface-hover)] text-[var(--fg-muted)]',
          )}
        >
          {swipe.dx > 0 ? <ListEnd className="h-5 w-5" /> : <ListPlus className="h-5 w-5" />}
        </span>
      )}
      <button
        aria-label={playing ? t('common.pause') : t('common.play')}
        onClick={(e) => { e.stopPropagation(); if (isCurrent) togglePlay(); else onPlay(); }}
        className="track-index relative flex h-8 w-8 items-center justify-center text-sm tabular-nums text-[var(--fg-muted)]"
      >
        <span className={cn('group-hover:hidden', isCurrent && 'accent-text')}>
          {playing ? <Equalizer /> : index + 1}
        </span>
        <span className="hidden text-[var(--fg)] group-hover:block">
          {playing ? <Pause className="h-4 w-4" fill="currentColor" /> : <Play className="h-4 w-4" fill="currentColor" />}
        </span>
      </button>
      <div className="flex min-w-0 items-center gap-3">
        {showArtwork && <Artwork src={track.artwork} size={120} className="h-10 w-10" rounded="rounded-md" />}
        <div className="min-w-0">
          <div className={cn('flex items-center gap-1.5 truncate font-medium', isCurrent && 'accent-text')}>
            <span className="truncate">{track.title}</span>
            {track.explicit && <span className="shrink-0 rounded bg-[var(--surface-hover)] px-1 text-[10px] font-bold text-[var(--fg-muted)]">E</span>}
            {showSourceBadges && (() => {
              const badge = track.format ?? (track.source.kind === 'spotify' || track.provider === 'spotify' ? 'Spotify' : undefined);
              if (!badge) return null;
              return (
                <span
                  className={cn(
                    'track-badge shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wide',
                    badge.startsWith('FLAC') || badge.startsWith('WAV') || badge.startsWith('AIFF')
                      ? 'bg-[color-mix(in_srgb,var(--accent)_18%,transparent)] accent-text ring-1 ring-inset ring-[color-mix(in_srgb,var(--accent)_35%,transparent)]'
                      : badge === 'Spotify'
                        ? 'bg-[#1db954]/15 text-[#1ed760] ring-1 ring-inset ring-[#1db954]/35'
                        : badge === 'SoundCloud' || badge.startsWith('SC ·')
                          ? 'bg-[#ff7700]/15 text-[#ff8822] ring-1 ring-inset ring-[#ff7700]/35'
                          : badge === 'Bandcamp'
                            ? 'bg-[#1da0c3]/15 text-[#3cc2e6] ring-1 ring-inset ring-[#1da0c3]/35'
                            : badge === 'YouTube'
                              ? 'bg-[#ff0033]/15 text-[#ff4d6d] ring-1 ring-inset ring-[#ff0033]/35'
                              : 'bg-[var(--surface-hover)] text-[var(--fg-muted)]',
                  )}
                >
                  {badge}
                </span>
              );
            })()}
            {track.blendTag && (
              <span
                className={cn(
                  'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide',
                  track.blendTag.kind === 'shared'
                    ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-400/35'
                    : track.blendTag.kind === 'discovery'
                      ? 'bg-fuchsia-500/15 text-fuchsia-300 ring-1 ring-inset ring-fuchsia-400/35'
                      : 'bg-[color-mix(in_srgb,var(--accent)_16%,transparent)] accent-text ring-1 ring-inset ring-[color-mix(in_srgb,var(--accent)_35%,transparent)]',
                )}
              >
                {track.blendTag.label}
              </span>
            )}
          </div>
          <div className="flex min-w-0 items-center gap-2 text-sm text-[var(--fg-muted)]">
            <ArtistLinks track={track} className="block min-w-0 text-sm text-[var(--fg-muted)]" />
            {plays && <span className="shrink-0 md:hidden">· {plays}</span>}
          </div>
        </div>
      </div>
      {showPlays && (
        <div className="hidden items-center gap-1.5 text-sm tabular-nums text-[var(--fg-muted)] md:flex" title={t('track.playsHint')}>
          {plays && (<><Play className="h-3 w-3 shrink-0" fill="currentColor" /> {plays}</>)}
        </div>
      )}
      {showAlbum && (
        <div className="hidden min-w-0 truncate text-sm text-[var(--fg-muted)] md:block">
          {meta ?? (track.album?.id ? (
            <Link to={`/album/${track.album.id}`} draggable={false} onClick={(e) => e.stopPropagation()} className="hover:text-[var(--fg)] hover:underline">{track.album.name}</Link>
          ) : track.album?.name && bandcampAlbumHref(track) ? (
            <Link to={bandcampAlbumHref(track)!} state={{ pasted: Date.now() }} draggable={false} onClick={(e) => e.stopPropagation()} className="hover:text-[var(--fg)] hover:underline">{track.album.name}</Link>
          ) : track.album?.name)}
        </div>
      )}
      <div className="flex items-center gap-1">
        <button
          aria-label={liked ? t('common.unlike') : t('common.like')}
          onClick={(e) => { e.stopPropagation(); useUi.getState().openPlaylistPicker([track]); }}
          className={cn('btn-ghost p-1.5', liked ? 'accent-text' : 'opacity-0 group-hover:opacity-100 focus:opacity-100')}
        >
          <LikeHeart liked={liked} className="h-4 w-4" />
        </button>
        <span className="track-time w-12 text-right text-sm tabular-nums text-[var(--fg-muted)]">{track.durationSec ? formatTime(track.durationSec) : ''}</span>
        <button
          aria-label="More"
          onClick={(e) => {
            e.stopPropagation();
            if (onContextMenu) onContextMenu(e);
            else openMenuFromEvent(e, trackMenuItems(track, navigate, { onRemove }));
          }}
          className="btn-ghost p-1.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100"
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
});

export function TrackList({
  tracks, contextLabel, showAlbum = true, showArtwork = true, onRemove, onRemoveMany, metaFor, onMove, showPlays,
}: {
  tracks: Track[]; contextLabel?: string; showAlbum?: boolean; showArtwork?: boolean; showPlays?: boolean;
  onRemove?: (index: number) => void;
  onRemoveMany?: (indices: number[]) => void;
  metaFor?: (t: Track, i: number) => React.ReactNode;
  /** Enables drag & drop reordering (indices refer to `tracks`). */
  onMove?: (from: number, to: number) => void;
}) {
  const t = useT();
  const playTracks = usePlayer((s) => s.playTracks);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const fromRef = useRef<number | null>(null);

  // Multi-select state (Ctrl/Cmd+Click toggle, Shift+Click range).
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const anchorRef = useRef<number | null>(null);
  const trackSig = useMemo(() => tracks.map((tr) => tr.id).join('\0'), [tracks]);

  useEffect(() => {
    setSelected(new Set());
    anchorRef.current = null;
  }, [trackSig]);

  useEffect(() => {
    if (!tracks.length) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelected((prev) => (prev.size ? new Set() : prev));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'a') {
        if (e.defaultPrevented) return;
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
        ) {
          return;
        }
        if (document.querySelector('[role="dialog"]')) return;
        const el = listRef.current;
        if (!el || el.offsetParent === null) return;
        e.preventDefault();
        const all = new Set<number>();
        for (let i = 0; i < tracks.length; i++) all.add(i);
        setSelected(all);
        anchorRef.current = 0;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tracks.length]);

  const handleSelect = (i: number, e: React.MouseEvent) => {
    if (e.shiftKey && anchorRef.current !== null) {
      e.preventDefault();
      const [lo, hi] = anchorRef.current < i ? [anchorRef.current, i] : [i, anchorRef.current];
      const next = new Set(e.ctrlKey || e.metaKey ? selected : []);
      for (let k = lo; k <= hi; k++) next.add(k);
      setSelected(next);
    } else if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const next = new Set(selected);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      setSelected(next);
      anchorRef.current = i;
    } else {
      if (selected.size) setSelected(new Set());
      anchorRef.current = i;
    }
  };

  const selectedIndices = useMemo(() => [...selected].sort((a, b) => a - b), [selected]);
  const selectedTracks = useMemo(() => selectedIndices.map((i) => tracks[i]).filter(Boolean), [selectedIndices, tracks]);
  const likedIds = useLibrary((s) => s.likedIds);
  const allSelectedLiked = selectedTracks.length > 0 && selectedTracks.every((tr) => likedIds[tr.id]);

  // Windowed virtualization for large lists (> 80 rows) inside nearest `.scroll-area`.
  const listRef = useRef<HTMLDivElement>(null);
  const virtualize = tracks.length > VIRTUALIZE_THRESHOLD;
  const [range, setRange] = useState<{ start: number; end: number }>({ start: 0, end: Math.min(tracks.length, 40) });

  useEffect(() => {
    if (!virtualize) return;
    const listEl = listRef.current;
    if (!listEl) return;
    const scroller = listEl.closest<HTMLElement>('.scroll-area');
    if (!scroller) return;

    let raf = 0;
    const update = () => {
      raf = 0;
      const listRect = listEl.getBoundingClientRect();
      const scrollerRect = scroller.getBoundingClientRect();
      const offsetInList = scrollerRect.top - listRect.top;
      const viewH = scroller.clientHeight || 800;
      const start = Math.max(0, Math.floor(offsetInList / ROW_HEIGHT) - OVERSCAN);
      const end = Math.min(tracks.length, Math.ceil((offsetInList + viewH) / ROW_HEIGHT) + OVERSCAN);
      setRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };

    update();
    scroller.addEventListener('scroll', schedule, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    ro?.observe(scroller);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      scroller.removeEventListener('scroll', schedule);
      ro?.disconnect();
    };
  }, [virtualize, tracks.length]);

  const start = virtualize ? range.start : 0;
  const endIdx = virtualize ? Math.min(tracks.length, range.end) : tracks.length;
  const topPad = virtualize ? start * ROW_HEIGHT : 0;
  const bottomPad = virtualize ? Math.max(0, (tracks.length - endIdx) * ROW_HEIGHT) : 0;

  const endDrag = () => { fromRef.current = null; setDragFrom(null); setOver(null); };

  const startDragPayload = (i: number, e: React.DragEvent) => {
    const payload = selected.has(i) && selectedTracks.length > 0 ? selectedTracks : [tracks[i]];
    e.dataTransfer.setData(TRACK_DRAG_MIME, JSON.stringify(payload));
    if (onMove) {
      fromRef.current = i;
      setDragFrom(i);
      e.dataTransfer.effectAllowed = 'copyMove';
      e.dataTransfer.setData('text/plain', String(i));
    } else {
      e.dataTransfer.effectAllowed = 'copy';
    }
  };

  return (
    <div ref={listRef} role="table" className="relative flex flex-col">
      {topPad > 0 && <div style={{ height: topPad }} aria-hidden />}
      {tracks.slice(start, endIdx).map((tr, offset) => {
        const i = start + offset;
        const isSel = selected.has(i);
        const row = (
          <TrackRow showPlays={showPlays}
            track={tr}
            index={i}
            showAlbum={showAlbum}
            showArtwork={showArtwork}
            selected={isSel}
            onSelect={(e) => handleSelect(i, e)}
            onContextMenu={
              isSel && selectedTracks.length > 0
                ? (e) =>
                    openMenuFromEvent(
                      e,
                      bulkTrackMenuItems(selectedTracks, {
                        onRemove:
                          onRemoveMany || onRemove
                            ? () => {
                                if (onRemoveMany) onRemoveMany(selectedIndices);
                                else if (onRemove) [...selectedIndices].reverse().forEach((idx) => onRemove(idx));
                              }
                            : undefined,
                        onDone: () => setSelected(new Set()),
                      }),
                    )
                : undefined
            }
            onDragTracks={onMove ? undefined : (e) => startDragPayload(i, e)}
            onPlay={() => playTracks(tracks, i, contextLabel)}
            onRemove={onRemove ? () => onRemove(i) : undefined}
            meta={metaFor?.(tr, i)}
          />
        );
        if (!onMove) return <div key={`${tr.id}-${i}`}>{row}</div>;
        return (
          <div
            key={`${tr.id}-${i}`}
            draggable
            onDragStart={(e) => startDragPayload(i, e)}
            onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (over !== i) setOver(i); }}
            onDrop={(e) => {
              e.preventDefault();
              const raw = e.dataTransfer.getData('text/plain');
              const from = fromRef.current ?? (raw !== '' && !Number.isNaN(Number(raw)) ? Number(raw) : null);
              if (from !== null && from !== i) onMove(from, i);
              endDrag();
            }}
            onDragEnd={endDrag}
            className={cn(
              'group/drag relative pl-5',
              dragFrom === i && 'opacity-40',
              over === i && dragFrom !== null && dragFrom !== i && (dragFrom < i ? 'shadow-[inset_0_-2px_0_var(--accent)]' : 'shadow-[inset_0_2px_0_var(--accent)]'),
            )}
          >
            <GripVertical
              aria-label={t('list.dragHint')}
              className="absolute left-0 top-1/2 h-4 w-4 -translate-y-1/2 cursor-grab text-[var(--fg-subtle)] opacity-0 transition-opacity group-hover/drag:opacity-100"
            />
            {row}
          </div>
        );
      })}
      {bottomPad > 0 && <div style={{ height: bottomPad }} aria-hidden />}

      {selectedTracks.length > 0 && (
        <div className="glass fixed bottom-24 left-1/2 z-[70] flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-1.5 overflow-x-auto whitespace-nowrap rounded-full border border-[var(--border)] px-3 py-1.5 text-xs shadow-[var(--shadow)]">
          <span className="px-2 font-semibold accent-text">{t('common.selected', { n: selectedTracks.length })}</span>
          <button
            type="button"
            onClick={() => {
              usePlayer.getState().playNext(selectedTracks);
              useUi.getState().toast(t('queue.added'), 'success');
              setSelected(new Set());
            }}
            className="btn-ghost flex items-center gap-1 px-2.5 py-1.5"
          >
            <ListStart className="h-3.5 w-3.5" /> {t('common.playNext')}
          </button>
          <button
            type="button"
            onClick={() => {
              usePlayer.getState().addToQueue(selectedTracks);
              useUi.getState().toast(t('queue.added'), 'success');
              setSelected(new Set());
            }}
            className="btn-ghost flex items-center gap-1 px-2.5 py-1.5"
          >
            <ListEnd className="h-3.5 w-3.5" /> {t('common.addToQueue')}
          </button>
          <button
            type="button"
            onClick={() => {
              const lib = useLibrary.getState();
              const n = lib.setLikedMany(selectedTracks, !allSelectedLiked);
              useUi.getState().toast(t(allSelectedLiked ? 'list.unlikedMany' : 'list.likedMany', { n }), 'success');
              setSelected(new Set());
            }}
            className={cn('btn-ghost flex items-center gap-1 px-2.5 py-1.5', allSelectedLiked && 'accent-text')}
          >
            <Heart className="h-3.5 w-3.5" fill={allSelectedLiked ? 'currentColor' : 'none'} /> {t(allSelectedLiked ? 'common.unlike' : 'common.like')}
          </button>
          <button
            type="button"
            onClick={() => {
              useUi.getState().openPlaylistPicker(selectedTracks);
              setSelected(new Set());
            }}
            className="btn-ghost flex items-center gap-1 px-2.5 py-1.5"
          >
            <ListPlus className="h-3.5 w-3.5" /> {t('common.addToPlaylist')}
          </button>
          {selectedTracks.every((tr) => tr.source.kind === 'local') && (
            <button
              type="button"
              onClick={() => {
                useUi.getState().openLocalEditor(selectedTracks);
                setSelected(new Set());
              }}
              className="btn-ghost flex items-center gap-1 px-2.5 py-1.5"
            >
              <UserRound className="h-3.5 w-3.5" /> {t('local.assignArtist')}
            </button>
          )}
          {(onRemoveMany || onRemove) && (
            <button
              type="button"
              onClick={() => {
                if (onRemoveMany) onRemoveMany(selectedIndices);
                else if (onRemove) [...selectedIndices].reverse().forEach((idx) => onRemove(idx));
                setSelected(new Set());
              }}
              className="btn-ghost flex items-center gap-1 px-2.5 py-1.5 text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" /> {t('common.delete')}
            </button>
          )}
          <button
            type="button"
            aria-label={t('common.clearSelection')}
            onClick={() => setSelected(new Set())}
            className="btn-ghost p-1.5"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
