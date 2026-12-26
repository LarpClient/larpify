/** The equalizer: a curve you drag over the spectrum of the song that is playing. */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2, Music2, RotateCcw, X } from 'lucide-react';
import { useT } from '@/i18n';
import { EQ_BANDS, EQ_PRESETS, eqGainsFor, eqSupported } from '@/lib/audioFx';
import { bandAt, drawScene, newScene, RANGE, yGain } from '@/lib/eqVisual';
import { usePlayer } from '@/player/store';
import { useSettings } from '@/stores/settings';
import { artistNames, artworkUrl, cn } from '@/lib/utils';
import { isDesktop } from '@/lib/platform';
import { Toggle } from './QueueList';

const bandLabel = (hz: number) => (hz >= 1000 ? `${hz / 1000}k` : String(hz));
type Preset = keyof typeof EQ_PRESETS;

/** The shape of a preset, drawn small on its tile. */
function Shape({ gains }: { gains: readonly number[] }) {
  const d = gains.map((g, i) => `${i ? 'L' : 'M'}${2 + i * 6.2},${14 - g * 1.5}`).join(' ');
  return (
    <svg viewBox="0 0 60 28" className="h-6 w-full" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Graph({ full, onFull }: { full: boolean; onFull: (v: boolean) => void }) {
  const t = useT();
  const enabled = useSettings((s) => s.eqEnabled);
  const saved = useSettings((s) => s.eqGains);
  const still = useSettings((s) => s.reduceMotion);
  const set = useSettings((s) => s.set);
  const playing = usePlayer((s) => s.status === 'playing');
  const track = usePlayer((s) => s.queue[s.index]);
  const [live, setLive] = useState(false);
  const coverRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const held = useRef<number | null>(null);
  const hover = useRef<number | null>(null);
  const scene = useRef(newScene());
  const gains = eqGainsFor(saved);
  // The draw loop reads the newest values from here without restarting on every drag step.
  const shown = useRef({ gains, enabled, playing });
  shown.current = { gains, enabled, playing };
  const art = track ? artworkUrl(track.artwork, 320) : '';
  const viaSoundcloud = useSettings((s) => s.eqViaSoundcloud);
  // Spotify and the YouTube frame keep their sound to themselves.
  const untouchable = isDesktop() && (track?.source.kind === 'spotify' || track?.source.kind === 'youtube');

  const playThroughSoundcloud = (next: boolean) => {
    set({ eqViaSoundcloud: next, ...(next ? { eqEnabled: true } : {}) });
    const player = usePlayer.getState();
    if (player.current() && (player.status === 'playing' || player.status === 'buffering')) player.reloadCurrent();
  };
  const preset = (Object.keys(EQ_PRESETS) as Preset[]).find((name) => EQ_PRESETS[name].every((v, i) => gains[i] === v));

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let frame = 0;
    let wasLive = false;
    let last = 0;
    let visible = true;
    let colors = { accent: '', ink: '', read: 0 };
    let size = { width: canvas.clientWidth, height: canvas.clientHeight };
    const sizes = new ResizeObserver(() => { size = { width: canvas.clientWidth, height: canvas.clientHeight }; });
    sizes.observe(canvas);

    const draw = (time: number) => {
      frame = requestAnimationFrame(draw);
      // 60 a second is enough; on faster screens the rest would only burn power.
      if (time - last < 15.5) return;
      last = time;
      const ratio = Math.min(1.5, window.devicePixelRatio || 1);
      const { width, height } = size;
      if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      // Asking for styles forces the browser to work, so only now and then.
      if (time - colors.read > 700 || !colors.accent) {
        const style = getComputedStyle(canvas);
        // text colour = theme accent, border colour = theme text; both resolved for the canvas.
        colors = { accent: style.color, ink: style.borderTopColor, read: time };
      }
      drawScene(ctx, scene.current, {
        width,
        height,
        time,
        ...shown.current,
        held: held.current,
        hover: hover.current,
        accent: colors.accent,
        ink: colors.ink,
        still,
      });
      // The cover breathes with the bass; a transform costs next to nothing.
      if (coverRef.current) coverRef.current.style.transform = `scale(${still ? 1 : 1 + scene.current.bass * 0.09})`;
      if (scene.current.live !== wasLive) {
        wasLive = scene.current.live;
        setLive(wasLive);
      }
    };

    // Draws only while the picture is actually on screen.
    const seen = new IntersectionObserver(([entry]) => {
      const now = !!entry?.isIntersecting;
      if (now === visible && frame) return;
      visible = now;
      cancelAnimationFrame(frame);
      frame = visible ? requestAnimationFrame(draw) : 0;
    });
    seen.observe(canvas);
    return () => {
      cancelAnimationFrame(frame);
      seen.disconnect();
      sizes.disconnect();
    };
  }, [still]);

  const setBand = (band: number, gain: number) =>
    set({ eqGains: gains.map((g, i) => (i === band ? Math.max(-RANGE, Math.min(RANGE, Math.round(gain))) : g)) });

  const toggle = (next: boolean) => {
    set({ eqEnabled: next });
    // The song playing now has to be loaded again to pass through the equalizer.
    const player = usePlayer.getState();
    const kind = player.current()?.source.kind;
    const busy = player.status === 'playing' || player.status === 'loading' || player.status === 'buffering';
    if (next && (busy || player.status === 'paused') && (kind === 'soundcloud' || kind === 'bandcamp' || kind === 'local')) player.reloadCurrent(busy);
  };

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    hover.current = bandAt(e.clientX - box.left, EQ_BANDS.length, box.width);
    if (held.current !== null) setBand(held.current, yGain(e.clientY - box.top, box.height));
  };

  return (
    <div className={cn('flex flex-col', full ? 'h-full bg-[var(--bg)] p-6 sm:p-10' : 'px-1 py-4')}>
      <div className="flex items-center gap-5">
        <div ref={coverRef} className="relative shrink-0 will-change-transform">
          {art ? (
            <img src={art} alt="" className={cn('rounded-2xl object-cover shadow-2xl ring-1 ring-[var(--border)]', full ? 'h-28 w-28' : 'h-20 w-20')} />
          ) : (
            <div className={cn('flex items-center justify-center rounded-2xl bg-[var(--surface-2)]', full ? 'h-28 w-28' : 'h-20 w-20')}>
              <Music2 className="h-8 w-8 text-[var(--fg-muted)]" />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-xs font-semibold text-[var(--fg-muted)]">
            {live && <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--accent)]" />}
            {t('settings.eq')}
          </p>
          <h2 className={cn('truncate font-display font-black leading-tight tracking-tight', full ? 'text-5xl' : 'text-3xl')}>{track ? track.title : t('player.nothing')}</h2>
          {track && <p className="truncate text-sm text-[var(--fg-muted)]">{artistNames(track.artists)}</p>}
        </div>
        <Toggle checked={enabled} onChange={toggle} label={t('settings.eq')} />
        <button type="button" onClick={() => onFull(!full)} aria-label={full ? t('settings.eqCollapse') : t('settings.eqExpand')} title={full ? t('settings.eqCollapse') : t('settings.eqExpand')} className="btn-ghost shrink-0 rounded-full p-2.5 transition-transform hover:scale-110">
          {full ? <X className="h-5 w-5" /> : <Maximize2 className="h-4 w-4" />}
        </button>
      </div>

      {untouchable && (
        <div role="status" className="mt-4 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-4">
          <p className="text-sm font-bold">{t('settings.eqBlockedTitle', { source: track!.source.kind === 'spotify' ? 'Spotify' : 'YouTube' })}</p>
          <p className="mt-1 text-sm text-[var(--fg-muted)]">{viaSoundcloud ? t('settings.eqNotFound') : t('settings.eqBlockedHint', { source: track!.source.kind === 'spotify' ? 'Spotify' : 'YouTube' })}</p>
          {!viaSoundcloud && (
            <button type="button" onClick={() => playThroughSoundcloud(true)} className="btn-accent mt-3 px-4 py-2 text-sm font-bold">
              {t('settings.eqUseSoundcloud')}
            </button>
          )}
        </div>
      )}

      <canvas
        ref={canvasRef}
        className={cn('accent-text mt-2 block w-full cursor-grab touch-none active:cursor-grabbing', full ? 'min-h-0 flex-1' : 'h-96')}
        style={{ borderTopColor: 'var(--fg)' }}
        onPointerDown={(e) => {
          // Grabbing a slider means wanting to hear it.
          if (!enabled) toggle(true);
          const box = e.currentTarget.getBoundingClientRect();
          held.current = bandAt(e.clientX - box.left, EQ_BANDS.length, box.width);
          e.currentTarget.setPointerCapture(e.pointerId);
          move(e);
        }}
        onDoubleClick={(e) => {
          if (!enabled) return;
          const box = e.currentTarget.getBoundingClientRect();
          setBand(bandAt(e.clientX - box.left, EQ_BANDS.length, box.width), 0);
        }}
        onPointerMove={move}
        onPointerUp={() => (held.current = null)}
        onPointerCancel={() => (held.current = null)}
        onPointerLeave={() => (hover.current = null)}
      />

      {/* For the keyboard and screen readers. */}
      <div className="sr-only">
        {EQ_BANDS.map((hz, i) => (
          <input key={hz} type="range" min={-RANGE} max={RANGE} value={gains[i]} disabled={!enabled} aria-label={`${bandLabel(hz)} Hz`} onChange={(e) => setBand(i, Number(e.target.value))} />
        ))}
      </div>

      <div className="flex justify-between px-1 text-xs font-semibold text-[var(--fg-subtle)]">
        <span>{t('settings.eqLow')}</span>
        <span>{t('settings.eqMid')}</span>
        <span>{t('settings.eqHigh')}</span>
      </div>

      <div className="mt-5 grid grid-cols-4 gap-2.5">
        {(Object.keys(EQ_PRESETS) as Preset[]).map((name) => {
          const chosen = enabled && preset === name;
          return (
            <button
              key={name}
              type="button"
              aria-pressed={chosen}
              onClick={() => {
                set({ eqGains: [...EQ_PRESETS[name]] });
                // A preset is a wish to hear it, so it switches the equalizer on.
                if (!enabled) toggle(true);
              }}
              className={cn(
                'flex flex-col items-center gap-1 rounded-2xl px-2 py-3 transition-[transform,background-color,color] duration-200 hover:-translate-y-1',
                chosen ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-[0_10px_30px_-8px_var(--accent)]' : 'text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]',
              )}
            >
              <Shape gains={EQ_PRESETS[name]} />
              <span className="text-xs font-bold">{t(`settings.eqPreset.${name}` as const)}</span>
            </button>
          );
        })}
      </div>

      {isDesktop() && (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl bg-[var(--surface-2)] px-4 py-3">
          <div className="min-w-0">
            <div className="text-sm font-semibold">{t('settings.eqViaSoundcloud')}</div>
            <div className="text-xs text-[var(--fg-muted)]">{t('settings.eqViaSoundcloudHint')}</div>
          </div>
          <Toggle checked={viaSoundcloud} onChange={playThroughSoundcloud} label={t('settings.eqViaSoundcloud')} />
        </div>
      )}

      <div className="mt-4 flex items-center justify-between gap-3 text-xs text-[var(--fg-subtle)]">
        <p className="min-w-0">{live ? t('settings.eqLive') : playing ? t('settings.eqDemo') : t('settings.eqHint')}</p>
        <button type="button" disabled={!enabled} onClick={() => set({ eqGains: [...EQ_PRESETS.flat] })} className="flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] disabled:opacity-40">
          <RotateCcw className="h-3.5 w-3.5" /> {t('settings.eqReset')}
        </button>
      </div>
    </div>
  );
}

export function EqualizerCard() {
  const [full, setFull] = useState(false);

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFull(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full]);

  if (!eqSupported()) return null;
  return full
    ? createPortal(<div className="fixed inset-0 z-[100]"><Graph full onFull={setFull} /></div>, document.body)
    : <Graph full={false} onFull={setFull} />;
}
