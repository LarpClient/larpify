import { useEffect, useRef, useState } from 'react';
import { Play, Pause, SkipBack, SkipForward, Shuffle, Repeat, Repeat1, Volume2, Volume1, VolumeX, Loader2 } from 'lucide-react';
import { usePlayer, useClock } from '@/player/store';
import { useSettings } from '@/stores/settings';
import { isIos } from '@/lib/platform';
import { useT } from '@/i18n';
import { cn, formatTime } from '@/lib/utils';

export function TransportControls({ size = 'md' }: { size?: 'md' | 'lg' }) {
  const t = useT();
  const status = usePlayer((s) => s.status);
  const index = usePlayer((s) => s.index);
  const shuffle = usePlayer((s) => s.shuffle);
  const repeat = usePlayer((s) => s.repeat);
  const toggleShuffle = usePlayer((s) => s.toggleShuffle);
  const prev = usePlayer((s) => s.prev);
  const togglePlay = usePlayer((s) => s.togglePlay);
  const next = usePlayer((s) => s.next);
  const cycleRepeat = usePlayer((s) => s.cycleRepeat);
  const playing = status === 'playing';
  const buffering = status === 'loading' || status === 'buffering';
  const big = size === 'lg';
  const RepeatIcon = repeat === 'one' ? Repeat1 : Repeat;
  return (
    <div className={cn('flex items-center justify-center', big ? 'gap-3 min-[400px]:gap-6' : 'gap-3 sm:gap-4')}>
      <button aria-label={t('common.shuffle')} aria-pressed={shuffle} onClick={toggleShuffle} className={cn('btn-ghost relative p-2', shuffle && 'accent-text')}>
        <Shuffle className={big ? 'h-6 w-6' : 'h-4 w-4'} />
        {shuffle && <span className="absolute bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-[var(--accent)]" />}
      </button>
      <button aria-label={t('common.previous')} onClick={() => prev()} className="btn-ghost p-2 text-[var(--fg)]">
        <SkipBack className={big ? 'h-8 w-8' : 'h-5 w-5'} fill="currentColor" />
      </button>
      <button
        aria-label={playing ? t('common.pause') : t('common.play')}
        onClick={togglePlay}
        disabled={index < 0}
        data-playing={playing || undefined}
        className={cn('play-main flex shrink-0 items-center justify-center rounded-full bg-[var(--fg)] text-[var(--bg)] transition-transform hover:scale-105 active:scale-95 disabled:opacity-40', big ? 'h-16 w-16' : 'h-10 w-10')}
      >
        {buffering && index >= 0 ? (
          <Loader2 className={cn('animate-spin', big ? 'h-7 w-7' : 'h-5 w-5')} />
        ) : playing ? (
          <Pause key="pause" className={cn('cozy-icon-in', big ? 'h-7 w-7' : 'h-5 w-5')} fill="currentColor" />
        ) : (
          <Play key="play" className={cn('cozy-icon-in ml-0.5', big ? 'h-7 w-7' : 'h-5 w-5')} fill="currentColor" />
        )}
      </button>
      <button aria-label={t('common.next')} onClick={() => next(true)} className="btn-ghost p-2 text-[var(--fg)]">
        <SkipForward className={big ? 'h-8 w-8' : 'h-5 w-5'} fill="currentColor" />
      </button>
      <button aria-label={`${t('common.repeat')}: ${repeat}`} onClick={cycleRepeat} className={cn('btn-ghost relative p-2', repeat !== 'off' && 'accent-text')}>
        <RepeatIcon className={big ? 'h-6 w-6' : 'h-4 w-4'} />
        {repeat !== 'off' && <span className="absolute bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-[var(--accent)]" />}
      </button>
    </div>
  );
}

export function ProgressBar({ className }: { className?: string }) {
  const position = useClock((c) => c.position);
  const duration = useClock((c) => c.duration);
  const seek = usePlayer((s) => s.seek);
  const showRemaining = useSettings((s) => s.showRemainingTime);
  const setSettings = useSettings((s) => s.set);
  const [drag, setDrag] = useState<number | null>(null);
  const dragRef = useRef<number | null>(null);
  dragRef.current = drag;
  const [hover, setHover] = useState<{ pct: number; sec: number } | null>(null);
  const value = drag ?? position;
  const pct = duration > 0 ? Math.min(100, (value / duration) * 100) : 0;
  const rightLabel = duration > 0
    ? (showRemaining ? `-${formatTime(Math.max(0, duration - value))}` : formatTime(duration))
    : formatTime(undefined);

  const commitDrag = () => {
    if (dragRef.current !== null) {
      const target = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      seek(target);
    }
  };

  useEffect(() => {
    if (drag === null) return;
    const onUp = () => commitDrag();
    const onCancel = () => {
      dragRef.current = null;
      setDrag(null);
    };
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    return () => {
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag !== null]);

  return (
    <div className={cn('flex w-full items-center gap-2 text-xs tabular-nums text-[var(--fg-muted)]', className)}>
      <span className="w-10 text-right">{formatTime(value)}</span>
      <div
        className="relative flex flex-1 items-center py-1"
        onMouseMove={(e) => {
          if (!duration) return;
          const r = e.currentTarget.getBoundingClientRect();
          const p = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
          const sec = Math.floor(p * duration);
          const pct = Math.round(p * 200) / 2;
          setHover((prev) => (prev && prev.sec === sec && prev.pct === pct ? prev : { pct, sec }));
        }}
        onMouseLeave={() => setHover(null)}
      >
        {hover && (
          <div
            className="pointer-events-none absolute -top-7 z-20 -translate-x-1/2 rounded-md bg-[var(--bg-elev)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--fg)] shadow-md ring-1 ring-[var(--border)]"
            style={{ left: `${hover.pct}%` }}
          >
            {formatTime(hover.sec)}
          </div>
        )}
        <input
          type="range"
          aria-label="Seek"
          className="range"
          min={0}
          max={duration || 1}
          step={0.5}
          value={value}
          style={{ '--pct': `${pct}%` } as React.CSSProperties}
          onChange={(e) => {
            const v = Number(e.target.value);
            dragRef.current = v;
            setDrag(v);
          }}
          onPointerUp={commitDrag}
          onPointerCancel={() => { dragRef.current = null; setDrag(null); }}
          onBlur={commitDrag}
          onKeyUp={commitDrag}
        />
      </div>
      <button
        type="button"
        onClick={() => setSettings({ showRemainingTime: !showRemaining })}
        className="w-11 text-left transition-colors hover:text-[var(--fg)]"
        title={showRemaining ? formatTime(duration || undefined) : `-${formatTime(Math.max(0, duration - value))}`}
      >
        {rightLabel}
      </button>
    </div>
  );
}

export function VolumeControl({ className }: { className?: string }) {
  const t = useT();
  const volume = usePlayer((s) => s.volume);
  const muted = usePlayer((s) => s.muted);
  const setVolume = usePlayer((s) => s.setVolume);
  const toggleMute = usePlayer((s) => s.toggleMute);
  const v = muted ? 0 : volume;
  const Icon = v === 0 ? VolumeX : v < 50 ? Volume1 : Volume2;
  // iPhone ignores any volume an app sets; only the side buttons change it.
  if (isIos()) return null;
  return (
    <div
      className={cn('flex items-center gap-2', className)}
      onWheel={(e) => {
        e.preventDefault();
        setVolume(volume + (e.deltaY < 0 ? 5 : -5));
      }}
    >
      <button aria-label={t('common.mute')} onClick={toggleMute} className="btn-ghost p-1.5"><Icon className="h-4 w-4" /></button>
      <input
        type="range"
        aria-label={t('common.volume')}
        className="range w-24"
        min={0}
        max={100}
        value={v}
        style={{ '--pct': `${v}%` } as React.CSSProperties}
        onChange={(e) => setVolume(Number(e.target.value))}
      />
    </div>
  );
}
