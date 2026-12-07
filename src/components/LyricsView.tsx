import { useEffect, useMemo, useRef, useState } from 'react';
import { MicVocal, Minus, Plus } from 'lucide-react';
import type { Track } from '@/core/types';
import { fetchLyrics } from '@/lyrics/lrclib';
import { activeLineIndex } from '@/lyrics/lrc';
import { useAsync } from '@/lib/hooks';
import { useClock, usePlayer } from '@/player/store';
import { useSettings } from '@/stores/settings';
import { currentProvider } from '@/services/provider';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { Spinner } from './States';

/** Synced lyrics with karaoke-style 60 FPS word highlighting and per-track sync offset. */
export function LyricsView({ track, large = false, compact = false }: { track: Track | undefined; large?: boolean; compact?: boolean }) {
  const t = useT();
  const { data, loading } = useAsync(async () => {
    if (!track) return null;
    const lrc = await fetchLyrics(track).catch(() => null);
    if (lrc && (lrc.synced || lrc.plain || lrc.instrumental)) return lrc;
    const plain = await currentProvider().getPlainLyrics?.(track);
    return plain ? { synced: null, plain: plain.text, wordSynced: false, instrumental: false, source: plain.source ?? 'YouTube Music' } : null;
  }, [track?.id]);

  const clockPosition = useClock((c) => c.position);
  const playing = usePlayer((s) => s.status === 'playing');
  const playbackRate = usePlayer((s) => s.playbackRate);
  const seek = usePlayer((s) => s.seek);
  const offset = useSettings((s) => (track ? (s.lyricsOffsets[track.id] ?? 0) : 0));
  const setLyricsOffset = useSettings((s) => s.setLyricsOffset);
  const lines = data?.synced ?? null;

  // Smooth ~30 FPS interpolation ONLY for word-synced karaoke while visible & playing.
  // Line-synced lyrics use the 250ms clock directly (zero unnecessary re-renders).
  const wordSynced = !!data?.wordSynced;
  const [smoothPos, setSmoothPos] = useState(clockPosition);
  const anchorRef = useRef({ pos: clockPosition, at: performance.now() });
  useEffect(() => {
    anchorRef.current = { pos: clockPosition, at: performance.now() };
    if (wordSynced) setSmoothPos(clockPosition);
  }, [clockPosition, wordSynced]);

  useEffect(() => {
    if (!playing || !wordSynced) return;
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
        setSmoothPos(anchorRef.current.pos + Math.min(dt, 0.5) * playbackRate);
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
  }, [playing, wordSynced, playbackRate]);

  // small look-ahead compensates for polling latency + user's per-track offset
  const now = (playing && wordSynced ? smoothPos : clockPosition) + 0.15 + offset;
  const active = useMemo(() => (lines ? activeLineIndex(lines, now) : -1), [lines, now]);
  const containerRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<Array<HTMLParagraphElement | null>>([]);
  const userScrolled = useRef(0);

  useEffect(() => {
    if (active < 0 || Date.now() - userScrolled.current < 3000) return;
    const el = lineRefs.current[active];
    const box = containerRef.current;
    if (el && box) box.scrollTo({ top: el.offsetTop - box.clientHeight * 0.35, behavior: 'smooth' });
  }, [active]);

  if (!track) return null;
  if (loading) return <div className="flex h-full items-center justify-center"><Spinner /></div>;
  if (!data) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-[var(--fg-muted)]">
        <MicVocal className="h-8 w-8 opacity-50" />
        {t('lyrics.none')}
      </div>
    );
  }
  if (data.instrumental && !lines && !data.plain) {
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
          lines.map((l, i) => {
            const isActive = i === active;
            const past = i < active;
            return (
              <p
                key={i}
                ref={(el) => { lineRefs.current[i] = el; }}
                onClick={() => seek(Math.max(0, l.time - offset))}
                className={cn(
                  'lyric-line cursor-pointer font-display font-bold leading-snug',
                  compact ? 'mb-2.5' : 'mb-4',
                  textSize,
                  isActive ? 'text-[var(--fg)] scale-[1.02]' : past ? 'text-[var(--fg-subtle)] opacity-70' : 'text-[var(--fg-muted)] opacity-50 hover:opacity-80',
                  !isActive && large && 'blur-[0.5px]',
                )}
              >
                {isActive && l.words ? (
                  l.words.map((w, wi) => (
                    <span key={wi} className={cn('transition-colors duration-75', now >= w.time ? 'accent-text' : 'text-[var(--fg)] opacity-60')}>{w.text}</span>
                  ))
                ) : (
                  l.text || '♪'
                )}
              </p>
            );
          })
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
