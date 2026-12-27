import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { MicVocal, Minus, Plus } from 'lucide-react';
import type { Track } from '@/core/types';
import { fetchLyrics } from '@/lyrics/lrclib';
import { activeLineIndex, type LyricLine } from '@/lyrics/lrc';
import { useAsync } from '@/lib/hooks';
import { useClock, usePlayer } from '@/player/store';
import { useSettings } from '@/stores/settings';
import { currentProvider } from '@/services/provider';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { Spinner } from './States';

const LOOKAHEAD_SEC = 0.15;

/**
 * Isolated 30 FPS word-karaoke renderer mounted ONLY for the single active line.
 * Keeps all other 80–120 lyric lines completely static (0 re-renders per frame).
 */
function ActiveWordLine({ words, offset }: { words: NonNullable<LyricLine['words']>; offset: number }) {
  const clockPosition = useClock((c) => c.position);
  const playing = usePlayer((s) => s.status === 'playing');
  const playbackRate = usePlayer((s) => s.playbackRate);
  // The number of words already sung: only a change of it redraws the line.
  const sungAt = useCallback((position: number) => {
    const now = position + LOOKAHEAD_SEC + offset;
    return words.reduce((n, w, i) => (now >= w.time ? i + 1 : n), 0);
  }, [words, offset]);
  const [sung, setSung] = useState(() => sungAt(clockPosition));
  const anchorRef = useRef({ pos: clockPosition, at: performance.now() });

  useEffect(() => {
    anchorRef.current = { pos: clockPosition, at: performance.now() };
    setSung(sungAt(clockPosition));
  }, [clockPosition, sungAt]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = 0;
    const tick = (t: number) => {
      if (document.hidden) {
        raf = 0;
        return;
      }
      if (t - last >= 33) {
        last = t;
        const dt = (performance.now() - anchorRef.current.at) / 1000;
        setSung(sungAt(anchorRef.current.pos + Math.min(dt, 0.5) * playbackRate));
      }
      raf = requestAnimationFrame(tick);
    };
    const onVis = () => {
      if (!document.hidden && !raf) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [playing, playbackRate, sungAt]);

  return (
    <>
      {words.map((w, wi) => (
        <span key={wi} className={cn('transition-colors duration-75', wi < sung ? 'accent-text' : 'text-[var(--fg)] opacity-60')}>
          {w.text}
        </span>
      ))}
    </>
  );
}

const LyricLineRow = memo(function LyricLineRow({
  line,
  index,
  state,
  compact,
  large,
  textSize,
  offset,
  onSeek,
  registerRef,
}: {
  line: LyricLine;
  index: number;
  state: 'past' | 'active' | 'future';
  compact: boolean;
  large: boolean;
  textSize: string;
  offset: number;
  onSeek: (time: number) => void;
  registerRef: (index: number, el: HTMLParagraphElement | null) => void;
}) {
  const isActive = state === 'active';
  const past = state === 'past';
  return (
    <p
      ref={(el) => registerRef(index, el)}
      onClick={() => onSeek(line.time)}
      className={cn(
        'lyric-line cursor-pointer font-display font-bold leading-snug',
        compact ? 'mb-2.5' : 'mb-4',
        textSize,
        isActive ? 'text-[var(--fg)] scale-[1.02]' : past ? 'text-[var(--fg-subtle)] opacity-70' : 'text-[var(--fg-muted)] opacity-50 hover:opacity-80',
        !isActive && large && 'lg:blur-[0.5px]',
      )}
    >
      {isActive && line.words ? <ActiveWordLine words={line.words} offset={offset} /> : (line.text || '♪')}
    </p>
  );
});

/** Synced lyrics with isolated karaoke highlighting and zero re-renders between line changes. */
export function LyricsView({
  track,
  large = false,
  compact = false,
  onAvailability,
}: {
  track: Track | undefined;
  large?: boolean;
  compact?: boolean;
  onAvailability?: (hasLyrics: boolean) => void;
}) {
  const t = useT();
  const { data, loading } = useAsync(async () => {
    if (!track) return null;
    const lrc = await fetchLyrics(track).catch(() => null);
    if (lrc && (lrc.synced || lrc.plain || lrc.instrumental)) return lrc;
    const plain = await currentProvider().getPlainLyrics?.(track);
    return plain ? { synced: null, plain: plain.text, wordSynced: false, instrumental: false, source: plain.source ?? 'YouTube Music' } : null;
  }, [track?.id]);

  const seek = usePlayer((s) => s.seek);
  const offset = useSettings((s) => (track ? (s.lyricsOffsets[track.id] ?? 0) : 0));
  const setLyricsOffset = useSettings((s) => s.setLyricsOffset);
  const lines = data?.synced ?? null;
  const hasLyrics = !!data && !(data.instrumental && !lines && !data.plain);

  useEffect(() => {
    if (!loading && track) onAvailability?.(hasLyrics);
  }, [loading, hasLyrics, track, onAvailability]);

  // Subscribes ONLY to the derived active line index (primitive number),
  // so LyricsView re-renders only when the active line actually changes (~every 3–5s instead of 2–30x/s).
  const active = useClock((c) => (lines ? activeLineIndex(lines, c.position + LOOKAHEAD_SEC + offset) : -1));

  const containerRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<Array<HTMLParagraphElement | null>>([]);
  const userScrolled = useRef(0);

  const registerRef = useCallback((i: number, el: HTMLParagraphElement | null) => {
    lineRefs.current[i] = el;
  }, []);

  const handleSeek = useCallback(
    (lineTime: number) => seek(Math.max(0, lineTime - offset)),
    [seek, offset],
  );

  useEffect(() => {
    if (active < 0 || Date.now() - userScrolled.current < 3000) return;
    const el = lineRefs.current[active];
    const box = containerRef.current;
    if (el && box) box.scrollTo({ top: el.offsetTop - box.clientHeight * 0.35, behavior: 'smooth' });
  }, [active]);

  if (!track) return null;
  if (loading) return <div className="flex h-full items-center justify-center"><Spinner /></div>;
  if (!data) {
    if (compact) return null;
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-[var(--fg-muted)]">
        <MicVocal className="h-8 w-8 opacity-50" />
        {t('lyrics.none')}
      </div>
    );
  }
  if (data.instrumental && !lines && !data.plain) {
    if (compact) return null;
    return <div className="flex h-full items-center justify-center text-[var(--fg-muted)]">{t('lyrics.instrumental')}</div>;
  }

  const textSize = large ? 'text-2xl sm:text-3xl lg:text-4xl' : compact ? 'text-base' : 'text-xl';
  return (
    <div className="flex h-full flex-col">
      <div
        ref={containerRef}
        onWheel={() => (userScrolled.current = Date.now())}
        onTouchMove={() => (userScrolled.current = Date.now())}
        className={cn('scroll-area relative flex-1', compact ? 'px-3.5 py-6' : 'px-4 py-[30%]')}
        style={{ maskImage: 'linear-gradient(transparent, black 12%, black 80%, transparent)' }}
      >
        {lines ? (
          lines.map((l, i) => (
            <LyricLineRow
              key={i}
              line={l}
              index={i}
              state={i === active ? 'active' : i < active ? 'past' : 'future'}
              compact={compact}
              large={large}
              textSize={textSize}
              offset={offset}
              onSeek={handleSeek}
              registerRef={registerRef}
            />
          ))
        ) : (
          <pre className={cn('whitespace-pre-wrap font-sans font-semibold leading-relaxed text-[var(--fg-muted)]', large ? 'text-2xl' : compact ? 'text-sm' : 'text-lg')}>{data.plain}</pre>
        )}
      </div>
      {!compact && (
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] px-4 py-2 text-[11px] text-[var(--fg-subtle)]">
        <span>{lines ? (data.wordSynced ? t('lyrics.wordSynced') : t('lyrics.lineSynced')) : t('lyrics.unsynced')}</span>
        {lines && (
          <div className="flex items-center gap-1" title={t('lyrics.offset')}>
            <button
              type="button"
              onClick={() => setLyricsOffset(track.id, offset - 0.5)}
              aria-label="-0.5s"
              className="rounded px-1 py-0.5 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
            >
              <Minus className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => setLyricsOffset(track.id, 0)}
              title={t('lyrics.resetOffset')}
              className={cn('min-w-[3.2rem] rounded px-1.5 py-0.5 text-center tabular-nums hover:bg-[var(--surface-hover)]', offset !== 0 && 'accent-text font-semibold')}
            >
              {offset > 0 ? `+${offset.toFixed(1)}s` : `${offset.toFixed(1)}s`}
            </button>
            <button
              type="button"
              onClick={() => setLyricsOffset(track.id, offset + 0.5)}
              aria-label="+0.5s"
              className="rounded px-1 py-0.5 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>
        )}
        <span>{t('lyrics.source', { source: data.source })}</span>
      </div>
      )}
    </div>
  );
}
