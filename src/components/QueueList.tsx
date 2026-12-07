import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, GripVertical, Radio, Trash2, ListPlus, History, ChevronDown, ChevronRight } from 'lucide-react';
import { useUi } from '@/stores/ui';
import { usePlayer } from '@/player/store';
import { useSettings } from '@/stores/settings';
import { useT } from '@/i18n';
import type { Track } from '@/core/types';
import { Artwork } from './Artwork';
import { artistNames, cn, formatTime } from '@/lib/utils';
import { Equalizer } from './Equalizer';
import { openMenuFromEvent } from './Menu';
import { trackMenuItems } from './trackActions';
import { Spinner } from './States';

export function QueueList() {
  const t = useT();
  const navigate = useNavigate();
  const queue = usePlayer((s) => s.queue);
  const index = usePlayer((s) => s.index);
  const priorityCount = usePlayer((s) => s.priorityCount);
  const contextLabel = usePlayer((s) => s.contextLabel);
  const radioLoading = usePlayer((s) => s.radioLoading);
  const status = usePlayer((s) => s.status);
  const { jumpTo, removeAt, move, clearQueue, clearPriorityQueue } = usePlayer.getState();
  const autoplay = useSettings((s) => s.autoplay);
  const setSettings = useSettings((s) => s.set);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const current = queue[index];
  const played = index > 0 ? queue.slice(0, index) : [];
  const pc = Math.max(0, Math.min(priorityCount ?? 0, Math.max(0, queue.length - index - 1)));
  const manual = pc > 0 ? queue.slice(index + 1, index + 1 + pc) : [];
  const contextTracks = queue.slice(index + 1 + pc);

  if (!current) return <div className="p-6 text-center text-sm text-[var(--fg-muted)]">{t('queue.empty')}</div>;

  const renderRow = (tr: Track, qi: number, draggable = true) => (
    <li
      key={`${tr.id}-${qi}`}
      draggable={draggable}
      onDragStart={draggable ? () => setDragFrom(qi) : undefined}
      onDragOver={draggable ? (e) => e.preventDefault() : undefined}
      onDrop={draggable ? () => { if (dragFrom !== null) move(dragFrom, qi); setDragFrom(null); } : undefined}
      onContextMenu={(e) => openMenuFromEvent(e, trackMenuItems(tr, navigate))}
      className={cn('group flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1.5 hover:bg-[var(--surface-hover)]', dragFrom === qi && 'opacity-40')}
      onDoubleClick={() => jumpTo(qi)}
    >
      {draggable && <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-[var(--fg-subtle)] opacity-0 group-hover:opacity-100" />}
      <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => jumpTo(qi)}>
        <Artwork src={tr.artwork} size={120} className="h-10 w-10" rounded="rounded-md" />
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{tr.title}</div>
          <div className="truncate text-xs text-[var(--fg-muted)]">{artistNames(tr.artists)}</div>
        </div>
      </button>
      <span className="text-xs tabular-nums text-[var(--fg-subtle)] group-hover:hidden">{formatTime(tr.durationSec)}</span>
      <button aria-label="Remove" onClick={() => removeAt(qi)} className="btn-ghost hidden p-1 group-hover:block"><X className="h-4 w-4" /></button>
    </li>
  );

  return (
    <div className="space-y-4 p-3">
      {played.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="flex w-full items-center justify-between rounded-lg px-2 py-1 text-xs font-semibold uppercase tracking-wider text-[var(--fg-subtle)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
          >
            <span className="flex items-center gap-1.5">
              <History className="h-3.5 w-3.5" /> {t('queue.history')} ({played.length})
            </span>
            {showHistory ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>
          {showHistory && (
            <ul className="mt-1 space-y-0.5 opacity-80">
              {played.slice(-20).reverse().map((tr, revIdx) => {
                const qi = index - 1 - revIdx;
                return renderRow(tr, qi, false);
              })}
            </ul>
          )}
        </div>
      )}

      <div>
        <h3 className="mb-2 px-2 text-xs font-semibold uppercase tracking-wider text-[var(--fg-subtle)]">{t('queue.nowPlaying')}</h3>
        <div className="flex items-center gap-3 rounded-lg bg-[var(--surface-2)] p-2">
          <Artwork src={current.artwork} size={120} className="h-12 w-12" rounded="rounded-md" />
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium accent-text">{current.title}</div>
            <div className="truncate text-sm text-[var(--fg-muted)]">{artistNames(current.artists)}</div>
          </div>
          {status === 'playing' && <Equalizer className="mr-2" />}
        </div>
      </div>

      {manual.length > 0 && (
        <div>
          <div className="mb-2 flex items-center justify-between px-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider accent-text">{t('queue.manual')}</h3>
            <button onClick={clearPriorityQueue} className="btn-ghost flex items-center gap-1 px-2 py-1 text-xs">
              <Trash2 className="h-3 w-3" /> {t('queue.clearManual')}
            </button>
          </div>
          <ul>
            {manual.map((tr, i) => renderRow(tr, index + 1 + i))}
          </ul>
        </div>
      )}

      <div>
        <div className="mb-2 flex items-center justify-between px-2">
          <h3 className="truncate text-xs font-semibold uppercase tracking-wider text-[var(--fg-subtle)]">
            {contextLabel ? t('queue.fromContext', { name: contextLabel }) : t('queue.next')}
          </h3>
          {(manual.length > 0 || contextTracks.length > 0) && (
            <div className="flex shrink-0 items-center gap-1">
              <button
                onClick={() => useUi.getState().openNewPlaylist({ tracks: queue, name: contextLabel ?? undefined })}
                className="btn-ghost flex items-center gap-1 px-2 py-1 text-xs"
              >
                <ListPlus className="h-3 w-3" /> {t('queue.saveAsPlaylist')}
              </button>
              <button onClick={clearQueue} className="btn-ghost flex items-center gap-1 px-2 py-1 text-xs"><Trash2 className="h-3 w-3" /> {t('queue.clear')}</button>
            </div>
          )}
        </div>
        <ul>
          {contextTracks.map((tr, i) => renderRow(tr, index + 1 + pc + i))}
        </ul>
        {radioLoading && <div className="flex justify-center py-3"><Spinner /></div>}
      </div>

      <label className="flex cursor-pointer items-center justify-between rounded-lg bg-[var(--surface-2)] px-3 py-2.5 text-sm">
        <span className="flex items-center gap-2"><Radio className="h-4 w-4 accent-text" /> {t('queue.autoplay')}</span>
        <Toggle checked={autoplay} onChange={(v) => setSettings({ autoplay: v })} />
      </label>
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={(e) => { e.preventDefault(); onChange(!checked); }}
      className={cn('relative h-6 w-11 shrink-0 rounded-full transition-colors', checked ? 'bg-[var(--accent)]' : 'bg-[var(--surface-hover)]')}
    >
      <span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all', checked ? 'left-[22px]' : 'left-0.5')} />
    </button>
  );
}
