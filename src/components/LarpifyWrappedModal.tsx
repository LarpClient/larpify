import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  AnimatePresence,
  MotionConfig,
  animate,
  motion,
  useMotionValue,
  useSpring,
  useTransform,
  type Variants,
} from 'framer-motion';
import { ChevronLeft, ChevronRight, ListPlus, Pause, Play, Sparkles, Volume2, X } from 'lucide-react';
import { useNotifications } from '@/stores/notifications';
import { useLibrary } from '@/stores/library';
import { useSettings } from '@/stores/settings';
import { usePlayer } from '@/player/store';
import { useUi } from '@/stores/ui';
import { useT } from '@/i18n';
import { computeWrappedStats, detectListenerPersona } from '@/services/wrapped';
import { formatMinutes } from '@/components/stats/Charts';
import { locale } from '@/pages/stats/common';
import { Artwork } from './Artwork';
import { LogoMark } from '@/brand/Logo';
import { artistNames, artworkUrl, cn } from '@/lib/utils';

const SLIDE_COUNT = 9;
const SLIDE_MS = 8000;
const HOLD_MS = 220;

/** [primary, secondary, base] per slide — drives blobs, wipe and highlights. */
const PALETTES: [string, string, string][] = [
  ['#b5ff65', '#7b3fe4', '#0b0716'],
  ['#ff3d71', '#ffb547', '#14040a'],
  ['#8b5cff', '#00e1ff', '#05041a'],
  ['#00e1ff', '#b5ff65', '#031418'],
  ['#ff6b2c', '#ff2d95', '#160606'],
  ['#ff2d95', '#8b5cff', '#12041a'],
  ['#3d7bff', '#00ffc6', '#030a1c'],
  ['#ffd23f', '#ff3d71', '#170d02'],
  ['#b5ff65', '#ff2d95', '#07080a'],
];

const EASE_OUT: [number, number, number, number] = [0.16, 1, 0.3, 1];
const EASE_IO: [number, number, number, number] = [0.65, 0, 0.35, 1];

/** Stop taps on interactive children from triggering story navigation. */
const stop = {
  onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
  onPointerUp: (e: React.PointerEvent) => e.stopPropagation(),
};

// ─────────────────────────────────────────────────────────────────────────────
// Small animated primitives
// ─────────────────────────────────────────────────────────────────────────────

function CountUp({ to, delay = 0, duration = 1.8, format }: { to: number; delay?: number; duration?: number; format: (n: number) => string }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    const c = animate(0, to, { duration, delay, ease: EASE_OUT, onUpdate: (x) => setV(x) });
    return () => c.stop();
  }, [to, delay, duration]);
  return <>{format(Math.round(v))}</>;
}

/** Letters fly in one by one with a springy 3D flip. */
function KineticText({ text, className, delay = 0, stagger = 0.035 }: { text: string; className?: string; delay?: number; stagger?: number }) {
  const words = text.split(' ');
  let idx = 0;
  return (
    <span className={cn('inline-block', className)} style={{ perspective: 600 }} aria-label={text}>
      {words.map((w, wi) => (
        <span key={wi} className="inline-block whitespace-nowrap" aria-hidden>
          {Array.from(w).map((ch) => {
            const i = idx++;
            return (
              <motion.span
                key={i}
                className="inline-block"
                initial={{ y: '110%', rotateX: -90, opacity: 0, filter: 'blur(8px)' }}
                animate={{ y: '0%', rotateX: 0, opacity: 1, filter: 'blur(0px)' }}
                transition={{ delay: delay + i * stagger, type: 'spring', stiffness: 260, damping: 18 }}
                style={{ transformOrigin: '50% 100%' }}
              >
                {ch}
              </motion.span>
            );
          })}
          {wi < words.length - 1 && <span className="inline-block">&nbsp;</span>}
        </span>
      ))}
    </span>
  );
}

function Kicker({ children, delay = 0.05, color }: { children: ReactNode; delay?: number; color?: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: -10, letterSpacing: '0.6em' }}
      animate={{ opacity: 1, y: 0, letterSpacing: '0.22em' }}
      transition={{ delay, duration: 0.8, ease: EASE_OUT }}
      className="text-[11px] font-bold uppercase"
      style={{ color: color ?? 'rgb(255 255 255 / .75)' }}
    >
      {children}
    </motion.div>
  );
}

/** Endless tilted marquee rows of outlined text for background texture. */
function MarqueeRows({ text, rows = 5, className }: { text: string; rows?: number; className?: string }) {
  const chunk = `${text} ✦ `.repeat(8);
  return (
    <div className={cn('pointer-events-none absolute inset-0 flex -rotate-12 scale-125 flex-col justify-center gap-2 overflow-hidden', className)} aria-hidden>
      {Array.from({ length: rows }).map((_, r) => (
        <div
          key={r}
          className={cn('wr-marquee flex w-max whitespace-nowrap font-display text-7xl font-black uppercase leading-none wr-outline', r % 2 === 1 && 'wr-marquee-rev')}
          style={{ '--wr-speed': `${22 + r * 6}s` } as CSSProperties}
        >
          <span>{chunk}</span>
          <span>{chunk}</span>
        </div>
      ))}
    </div>
  );
}

function GlitchText({ text, className }: { text: string; className?: string }) {
  return (
    <span className={cn('wr-glitch', className)}>
      {text}
      <span className="wr-g wr-g-a" aria-hidden>{text}</span>
      <span className="wr-g wr-g-b" aria-hidden>{text}</span>
    </span>
  );
}

function Confetti({ colors }: { colors: string[] }) {
  const pieces = useMemo(
    () =>
      Array.from({ length: 90 }, (_, i) => {
        const angle = Math.random() * Math.PI * 2;
        const dist = 160 + Math.random() * 320;
        return {
          i,
          x: Math.cos(angle) * dist,
          y: Math.sin(angle) * dist - 120,
          r: Math.random() * 720 - 360,
          w: 6 + Math.random() * 7,
          h: 8 + Math.random() * 12,
          c: colors[i % colors.length],
          round: Math.random() > 0.7,
          delay: Math.random() * 0.15,
        };
      }),
    [colors],
  );
  return (
    <div className="pointer-events-none absolute left-1/2 top-1/3 z-30" aria-hidden>
      {pieces.map((p) => (
        <motion.span
          key={p.i}
          className="absolute block"
          style={{ width: p.w, height: p.round ? p.w : p.h, background: p.c, borderRadius: p.round ? 999 : 2 }}
          initial={{ x: 0, y: 0, rotate: 0, opacity: 1, scale: 0.4 }}
          animate={{ x: p.x, y: [0, p.y, p.y + 420], rotate: p.r, opacity: [1, 1, 0], scale: 1 }}
          transition={{ duration: 2.6, delay: 0.25 + p.delay, ease: [0.2, 0.7, 0.4, 1], times: [0, 0.35, 1] }}
        />
      ))}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Backdrop: mesh blobs + blurred artwork + particles + grain
// ─────────────────────────────────────────────────────────────────────────────

function Backdrop({ palette, art }: { palette: [string, string, string]; art?: string }) {
  const [a, b, base] = palette;
  const particles = useMemo(
    () =>
      Array.from({ length: 28 }, (_, i) => ({
        i,
        left: Math.random() * 100,
        size: 2 + Math.random() * 5,
        d: 9 + Math.random() * 14,
        delay: -Math.random() * 20,
        dx: (Math.random() - 0.5) * 120,
        o: 0.25 + Math.random() * 0.55,
      })),
    [],
  );
  const artUrl = art ? artworkUrl(art, 320) : undefined;
  return (
    <motion.div className="absolute inset-0 overflow-hidden" animate={{ backgroundColor: base }} transition={{ duration: 0.9 }}>
      <AnimatePresence>
        {artUrl && (
          <motion.img
            key={artUrl}
            src={artUrl}
            alt=""
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full scale-125 object-cover"
            style={{ filter: 'blur(60px) saturate(1.6)' }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.45 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1 }}
          />
        )}
      </AnimatePresence>
      <motion.div
        className="absolute -left-1/4 -top-1/4 h-[70vmax] w-[70vmax] rounded-full opacity-60 mix-blend-screen"
        style={{ filter: 'blur(90px)' }}
        animate={{ backgroundColor: a, x: ['0%', '25%', '-5%', '0%'], y: ['0%', '15%', '30%', '0%'], scale: [1, 1.2, 0.9, 1] }}
        transition={{ backgroundColor: { duration: 0.9 }, default: { duration: 18, repeat: Infinity, ease: 'easeInOut' } }}
      />
      <motion.div
        className="absolute -bottom-1/4 -right-1/4 h-[65vmax] w-[65vmax] rounded-full opacity-55 mix-blend-screen"
        style={{ filter: 'blur(100px)' }}
        animate={{ backgroundColor: b, x: ['0%', '-30%', '5%', '0%'], y: ['0%', '-20%', '-35%', '0%'], scale: [1, 0.85, 1.25, 1] }}
        transition={{ backgroundColor: { duration: 0.9 }, default: { duration: 22, repeat: Infinity, ease: 'easeInOut' } }}
      />
      <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse at center, transparent 30%, rgb(0 0 0 / .65) 100%)' }} />
      {particles.map((p) => (
        <span
          key={p.i}
          className="wr-particle absolute bottom-[-20px] rounded-full bg-white"
          style={
            {
              left: `${p.left}%`,
              width: p.size,
              height: p.size,
              '--d': `${p.d}s`,
              '--delay': `${p.delay}s`,
              '--dx': `${p.dx}px`,
              '--o': p.o,
              boxShadow: `0 0 ${p.size * 3}px ${a}`,
            } as CSSProperties
          }
        />
      ))}
      <div className="wr-grain" />
    </motion.div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Main modal
// ─────────────────────────────────────────────────────────────────────────────

const slideVariants: Variants = {
  enter: (dir: number) => ({ opacity: 0, x: dir * 80, scale: 0.92, rotateY: dir * -18, filter: 'blur(14px)' }),
  center: { opacity: 1, x: 0, scale: 1, rotateY: 0, filter: 'blur(0px)', transition: { duration: 0.7, ease: EASE_OUT } },
  exit: (dir: number) => ({ opacity: 0, x: dir * -80, scale: 1.06, rotateY: dir * 18, filter: 'blur(14px)', transition: { duration: 0.35, ease: EASE_IO } }),
};

export function LarpifyWrappedModal() {
  const t = useT();
  const lang = useSettings((s) => s.language);
  const req = useNotifications((s) => s.activeWrapped);
  const close = useNotifications((s) => s.closeWrapped);
  const history = useLibrary((s) => s.history);
  const createPlaylist = useLibrary((s) => s.createPlaylist);
  const playTracks = usePlayer((s) => s.playTracks);

  const [[slide, dir], setSlideState] = useState<[number, number]>([0, 1]);
  const [paused, setPaused] = useState(false);
  const [holding, setHolding] = useState(false);
  const pressRef = useRef<{ t: number; timer: number | null } | null>(null);

  const go = useCallback((next: number) => {
    setSlideState(([cur]) => {
      const n = Math.max(0, Math.min(SLIDE_COUNT - 1, next));
      return n === cur ? [cur, 0] : [n, n > cur ? 1 : -1];
    });
  }, []);
  const nextSlide = useCallback(() => setSlideState(([c]) => (c < SLIDE_COUNT - 1 ? [c + 1, 1] : [c, 0])), []);
  const prevSlide = useCallback(() => setSlideState(([c]) => (c > 0 ? [c - 1, -1] : [c, 0])), []);

  useEffect(() => {
    if (req) {
      setSlideState([0, 1]);
      setPaused(false);
    }
  }, [req]);

  const stats = useMemo(() => (req ? computeWrappedStats(history, req) : null), [history, req]);
  const persona = useMemo(() => (stats ? detectListenerPersona(stats, lang) : null), [stats, lang]);
  const L = useMemo(() => locale(lang), [lang]);

  useEffect(() => {
    if (!req) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight') nextSlide();
      else if (e.key === 'ArrowLeft') prevSlide();
      else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [req, close, nextSlide, prevSlide]);

  // 3D tilt following the pointer.
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const rotY = useSpring(useTransform(mx, [-0.5, 0.5], [7, -7]), { stiffness: 120, damping: 14 });
  const rotX = useSpring(useTransform(my, [-0.5, 0.5], [-6, 6]), { stiffness: 120, damping: 14 });
  const glareX = useTransform(mx, [-0.5, 0.5], ['0%', '100%']);
  const glareY = useTransform(my, [-0.5, 0.5], ['0%', '100%']);
  const glare = useTransform([glareX, glareY], ([x, y]) => `radial-gradient(circle at ${x} ${y}, rgb(255 255 255 / .16), transparent 45%)`);

  if (!req || !stats || !persona) return null;

  const palette = PALETTES[slide];
  const [accent, accent2] = palette;
  const totalMin = Math.round(stats.totalMs / 60_000);
  const fmt = (m: number) => formatMinutes(m, lang);
  const num = (n: number) => L.num.format(n);
  const topArtist = stats.topArtists[0];
  const topTrack = stats.topTracks[0];
  const top5Tracks = stats.topTracks.slice(0, 5);
  const top5Artists = stats.topArtists.slice(0, 5);
  const maxArtistMs = Math.max(1, ...top5Artists.map((a) => a.ms));
  const favDay = stats.weekday.indexOf(Math.max(...stats.weekday));
  const peakHour = stats.hourly.indexOf(Math.max(...stats.hourly));
  const maxHour = Math.max(1, ...stats.hourly);
  const maxWeekday = Math.max(1, ...stats.weekday);
  const topArtistShare = stats.totalMs > 0 && topArtist ? Math.round((topArtist.ms / stats.totalMs) * 100) : 0;
  const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;
  const source = `Larpify Wrapped · ${req.label}`;

  const bgArt =
    slide === 2 || slide === 3 ? topArtist?.artwork : slide === 4 || slide === 5 ? topTrack?.track.artwork : slide === 8 ? topTrack?.track.artwork : undefined;

  const saveWrappedPlaylist = () => {
    const tracks = stats.topTracks.slice(0, 25).map((x) => x.track);
    if (!tracks.length) return;
    createPlaylist(`Larpify Wrapped · ${req.label}`, tracks);
    useUi.getState().toast(t('playlist.created'), 'success');
  };

  // Tap left third = back, elsewhere = forward, hold = pause.
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const timer = window.setTimeout(() => setHolding(true), HOLD_MS);
    pressRef.current = { t: performance.now(), timer };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const p = pressRef.current;
    pressRef.current = null;
    if (!p) return;
    if (p.timer) window.clearTimeout(p.timer);
    const wasHold = performance.now() - p.t >= HOLD_MS;
    setHolding(false);
    if (wasHold) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    if (e.clientX - rect.left < rect.width / 3) prevSlide();
    else nextSlide();
  };
  const onPointerLeaveCard = () => {
    mx.set(0);
    my.set(0);
    if (pressRef.current?.timer) window.clearTimeout(pressRef.current.timer);
    pressRef.current = null;
    setHolding(false);
  };
  const onPointerMoveCard = (e: React.PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    mx.set((e.clientX - r.left) / r.width - 0.5);
    my.set((e.clientY - r.top) / r.height - 0.5);
  };

  const isPaused = paused || holding;

  return (
    <MotionConfig reducedMotion="user">
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="Larpify Wrapped"
        className="fixed inset-0 z-[95] flex items-center justify-center text-white"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.4 }}
        onClick={close}
      >
        <Backdrop palette={palette} art={bgArt} />

        {/* Desktop side arrows */}
        <button
          type="button"
          aria-label={t('st.prev')}
          disabled={slide === 0}
          onClick={(e) => {
            e.stopPropagation();
            prevSlide();
          }}
          className="absolute left-[max(1rem,calc(50%-330px))] top-1/2 z-20 hidden -translate-y-1/2 rounded-full border border-white/15 bg-white/10 p-3 backdrop-blur-md transition hover:scale-110 hover:bg-white/20 disabled:pointer-events-none disabled:opacity-0 sm:block"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <button
          type="button"
          aria-label={t('st.next')}
          disabled={slide === SLIDE_COUNT - 1}
          onClick={(e) => {
            e.stopPropagation();
            nextSlide();
          }}
          className="absolute right-[max(1rem,calc(50%-330px))] top-1/2 z-20 hidden -translate-y-1/2 rounded-full border border-white/15 bg-white/10 p-3 backdrop-blur-md transition hover:scale-110 hover:bg-white/20 disabled:pointer-events-none disabled:opacity-0 sm:block"
        >
          <ChevronRight className="h-5 w-5" />
        </button>

        {/* Story card */}
        <div className="relative z-10 p-3 sm:p-6" style={{ perspective: 1400 }} onClick={(e) => e.stopPropagation()}>
          <motion.div
            initial={{ scale: 0.6, y: 120, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 140, damping: 18 }}
            style={{ rotateX: rotX, rotateY: rotY, transformStyle: 'preserve-3d' }}
            onPointerMove={onPointerMoveCard}
            onPointerLeave={onPointerLeaveCard}
            className="relative flex h-[min(800px,94vh)] w-[min(470px,calc(100vw-1.5rem))] select-none flex-col overflow-hidden rounded-[2rem] border border-white/15 bg-black/35 shadow-[0_40px_120px_-20px_rgb(0_0_0/.9)] backdrop-blur-xl"
          >
            {/* tinted inner glow follows the slide palette */}
            <motion.div
              className="pointer-events-none absolute inset-0"
              animate={{ background: `radial-gradient(120% 70% at 50% 0%, ${accent}33 0%, transparent 60%), radial-gradient(100% 60% at 50% 110%, ${accent2}40 0%, transparent 60%)` }}
              transition={{ duration: 0.9 }}
            />
            <motion.div className="pointer-events-none absolute inset-0 z-40 mix-blend-overlay" style={{ background: glare }} />

            {/* Colour wipe on every slide change (CSS-driven so it can never get stuck mid-way) */}
            {dir !== 0 && (
              <div
                key={`wipe-${slide}`}
                className={cn('wr-wipe pointer-events-none absolute inset-0 z-50', dir < 0 && 'wr-wipe-rev')}
                style={{ background: `linear-gradient(${dir > 0 ? 100 : 260}deg, ${accent}, ${accent2})` }}
              />
            )}

            {/* Story progress */}
            <div className="relative z-30 flex gap-1.5 px-4 pt-4">
              {Array.from({ length: SLIDE_COUNT }).map((_, i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={`Slide ${i + 1}`}
                  onClick={() => go(i)}
                  className="h-1 flex-1 overflow-hidden rounded-full bg-white/20"
                >
                  {i < slide && <div className="h-full w-full rounded-full bg-white" />}
                  {i === slide && (
                    <div
                      key={`p-${slide}-${req.label}`}
                      className="wr-progress-fill h-full w-full rounded-full"
                      style={
                        {
                          '--wr-dur': `${SLIDE_MS}ms`,
                          animationPlayState: isPaused ? 'paused' : 'running',
                          background: `linear-gradient(90deg, #fff, ${accent})`,
                          boxShadow: `0 0 10px ${accent}`,
                        } as CSSProperties
                      }
                      onAnimationEnd={nextSlide}
                    />
                  )}
                </button>
              ))}
            </div>

            {/* Header */}
            <div className="relative z-30 flex items-center justify-between px-4 pt-3">
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em] text-white/85">
                <LogoMark size={20} />
                <span>Wrapped · {req.label}</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label={paused ? t('common.play') : t('common.pause')}
                  onClick={() => setPaused((p) => !p)}
                  className="rounded-full p-1.5 text-white/80 transition hover:bg-white/15 hover:text-white"
                >
                  {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  aria-label={t('common.close')}
                  onClick={close}
                  className="rounded-full p-1.5 text-white/80 transition hover:rotate-90 hover:bg-white/15 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Slide body (tap zones) */}
            <div
              className="relative flex min-h-0 flex-1 cursor-pointer flex-col justify-center px-6 py-4"
              style={{ perspective: 1000 }}
              onPointerDown={onPointerDown}
              onPointerUp={onPointerUp}
            >
              <AnimatePresence mode="wait" custom={dir}>
                <motion.div
                  key={slide}
                  custom={dir}
                  variants={slideVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  className="relative flex h-full flex-col items-center justify-center text-center"
                >
                  {/* ── 0 · Intro ─────────────────────────────────────── */}
                  {slide === 0 && (
                    <>
                      <MarqueeRows text="Larpify Wrapped" rows={7} className="-mx-6 opacity-45" />
                      <div className="relative flex flex-col items-center gap-6">
                        <div className="relative grid h-44 w-44 place-items-center">
                          <div
                            className="wr-spin absolute inset-0 rounded-full"
                            style={{ background: `conic-gradient(from 0deg, ${accent}, ${accent2}, transparent 60%, ${accent})`, '--wr-speed': '4s', filter: 'blur(2px)' } as CSSProperties}
                          />
                          <div className="absolute inset-2 rounded-full bg-black/85" />
                          <span className="wr-pulse-ring absolute inset-2 rounded-full border-2" style={{ borderColor: accent }} />
                          <motion.div className="relative" initial={{ scale: 0, rotate: -180 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 160, damping: 12, delay: 0.2 }}>
                            <LogoMark size={92} animated />
                          </motion.div>
                        </div>
                        <motion.div
                          initial={{ opacity: 0, scale: 0.6 }}
                          animate={{ opacity: 1, scale: 1 }}
                          transition={{ delay: 0.5, type: 'spring' }}
                          className="rounded-full border px-3 py-1 text-[11px] font-bold uppercase tracking-[0.2em]"
                          style={{ borderColor: `${accent}88`, color: accent, background: `${accent}14` }}
                        >
                          {req.period === 'year' ? t('wrapped.yearlyBadge') : t('wrapped.monthlyBadge')}
                        </motion.div>
                        <h2 className="font-display text-[2.6rem] font-black leading-[0.95] tracking-tight">
                          <KineticText text={t('wrapped.introTitle', { period: req.label })} delay={0.6} />
                        </h2>
                        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.6 }} className="max-w-[18rem] text-sm text-white/70">
                          {t('wrapped.introSub')}
                        </motion.p>
                        <motion.div
                          initial={{ opacity: 0 }}
                          animate={{ opacity: [0, 1, 0.4, 1] }}
                          transition={{ delay: 2.2, duration: 2, repeat: Infinity, repeatType: 'reverse' }}
                          className="text-[10px] font-semibold uppercase tracking-[0.25em] text-white/50"
                        >
                          {t('wrapped.tapHint')}
                        </motion.div>
                      </div>
                    </>
                  )}

                  {/* ── 1 · Minutes ───────────────────────────────────── */}
                  {slide === 1 && (
                    <>
                      <MarqueeRows text={num(totalMin)} rows={6} className="-mx-6 opacity-45" />
                      <div className="relative flex flex-col items-center gap-3">
                        <Kicker>{t('wrapped.minutesKicker')}</Kicker>
                        <motion.div
                          initial={{ scale: 3, opacity: 0, filter: 'blur(30px)' }}
                          animate={{ scale: 1, opacity: 1, filter: 'blur(0px)' }}
                          transition={{ duration: 0.9, ease: EASE_OUT, delay: 0.2 }}
                          className="font-display text-[5.5rem] font-black leading-none tabular-nums tracking-tighter"
                          style={{ textShadow: `0 0 40px ${accent}aa, 0 0 100px ${accent2}66` }}
                        >
                          <CountUp to={totalMin} delay={0.4} duration={2.2} format={num} />
                        </motion.div>
                        <motion.div
                          initial={{ opacity: 0, y: 20 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: 1 }}
                          className="font-display text-2xl font-bold"
                          style={{ color: accent }}
                        >
                          {t('wrapped.minutesLabel')}
                        </motion.div>
                        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 2.4 }} className="max-w-[18rem] text-sm text-white/75">
                          {t('wrapped.minutesSub', { hours: num(Math.round(totalMin / 60)) })}
                        </motion.p>
                        <div className="mt-4 grid w-full grid-cols-3 gap-2">
                          {[
                            { v: stats.plays, l: t('stats.plays') },
                            { v: stats.uniqueTracks, l: t('wrapped.uniqueTracks') },
                            { v: stats.uniqueArtists, l: t('stats.uniqueArtists') },
                          ].map((s, i) => (
                            <motion.div
                              key={s.l}
                              initial={{ opacity: 0, y: 40, rotateX: -60 }}
                              animate={{ opacity: 1, y: 0, rotateX: 0 }}
                              transition={{ delay: 2.6 + i * 0.15, type: 'spring', stiffness: 200, damping: 16 }}
                              className="rounded-2xl border border-white/10 bg-white/[0.06] p-3 backdrop-blur-md"
                            >
                              <div className="font-display text-xl font-extrabold tabular-nums">
                                <CountUp to={s.v} delay={2.7 + i * 0.15} duration={1.2} format={num} />
                              </div>
                              <div className="truncate text-[10px] uppercase tracking-wider text-white/60">{s.l}</div>
                            </motion.div>
                          ))}
                        </div>
                      </div>
                    </>
                  )}

                  {/* ── 2 · Top artist ────────────────────────────────── */}
                  {slide === 2 && (
                    <div className="relative flex w-full flex-col items-center gap-5">
                      <Kicker color={accent}>{t('wrapped.topArtistLabel')}</Kicker>
                      {topArtist ? (
                        <>
                          <motion.p initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 1, 0] }} transition={{ duration: 1.6, times: [0, 0.2, 0.75, 1] }} className="absolute top-1/2 -translate-y-1/2 font-display text-2xl font-bold italic text-white/90">
                            {t('wrapped.suspense')}
                          </motion.p>
                          <div className="relative grid h-[290px] w-[290px] place-items-center">
                            <motion.svg
                              viewBox="0 0 300 300"
                              className="absolute inset-0 h-full w-full"
                              initial={{ opacity: 0, rotate: -90, scale: 0.6 }}
                              animate={{ opacity: 1, rotate: 270, scale: 1 }}
                              transition={{ opacity: { delay: 1.4, duration: 0.6 }, scale: { delay: 1.4, type: 'spring' }, rotate: { delay: 1.4, duration: 30, ease: 'linear', repeat: Infinity } }}
                            >
                              <defs>
                                <path id="wr-orbit" d="M150,150 m-138,0 a138,138 0 1,1 276,0 a138,138 0 1,1 -276,0" />
                              </defs>
                              <text className="fill-white font-display text-[15px] font-bold uppercase" style={{ letterSpacing: '0.3em' }}>
                                <textPath href="#wr-orbit">{`${topArtist.artist.name} ✦ `.repeat(6)}</textPath>
                              </text>
                            </motion.svg>
                            <motion.div
                              initial={{ clipPath: 'circle(0% at 50% 50%)', scale: 1.4, rotate: -30 }}
                              animate={{ clipPath: 'circle(50% at 50% 50%)', scale: 1, rotate: 0 }}
                              transition={{ delay: 1.3, duration: 1.1, ease: EASE_OUT }}
                              className="relative rounded-full"
                              style={{ boxShadow: `0 0 0 4px ${accent}, 0 0 80px ${accent}aa, 0 0 160px ${accent2}77` }}
                            >
                              <Artwork src={topArtist.artwork} kind="artist" size={480} className="h-52 w-52" rounded="rounded-full" eager />
                            </motion.div>
                          </div>
                          <h2 className="font-display text-[2.6rem] font-black leading-[0.95] tracking-tight">
                            <KineticText text={topArtist.artist.name} delay={1.9} stagger={0.045} />
                          </h2>
                          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 2.6 }} className="flex flex-wrap justify-center gap-2 text-xs font-semibold">
                            <span className="rounded-full bg-white/10 px-3 py-1 backdrop-blur">{fmt(topArtist.ms / 60_000)}</span>
                            <span className="rounded-full bg-white/10 px-3 py-1 backdrop-blur">{t('st.playsCount', { n: topArtist.plays })}</span>
                            <span className="rounded-full px-3 py-1 text-black" style={{ background: accent }}>{t('st.share', { p: topArtistShare })}</span>
                          </motion.div>
                        </>
                      ) : (
                        <p className="text-sm text-white/75">{t('st.recapEmpty')}</p>
                      )}
                    </div>
                  )}

                  {/* ── 3 · Top 5 artists — race bars ─────────────────── */}
                  {slide === 3 && (
                    <div className="w-full space-y-5 text-left">
                      <div className="text-center">
                        <Kicker color={accent}>{t('st.top5Artists')}</Kicker>
                      </div>
                      <ol className="space-y-3">
                        {top5Artists.map((a, i) => (
                          <motion.li
                            key={a.key}
                            initial={{ opacity: 0, x: -120, skewX: 20 }}
                            animate={{ opacity: 1, x: 0, skewX: 0 }}
                            transition={{ delay: 0.25 + (top5Artists.length - 1 - i) * 0.18, type: 'spring', stiffness: 180, damping: 18 }}
                            className="relative flex items-center gap-3 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.05] p-2.5 backdrop-blur-md"
                          >
                            <motion.div
                              className="absolute inset-y-0 left-0 -z-0 rounded-2xl"
                              style={{ background: `linear-gradient(90deg, ${i === 0 ? accent : accent2}55, transparent)` }}
                              initial={{ width: '0%' }}
                              animate={{ width: `${Math.max(18, (a.ms / maxArtistMs) * 100)}%` }}
                              transition={{ delay: 0.6 + (top5Artists.length - 1 - i) * 0.18, duration: 1.2, ease: EASE_OUT }}
                            />
                            <span
                              className="relative w-8 text-center font-display text-3xl font-black italic"
                              style={i === 0 ? { color: accent, textShadow: `0 0 18px ${accent}` } : { color: 'rgb(255 255 255 / .55)' }}
                            >
                              {i + 1}
                            </span>
                            <Artwork src={a.artwork} kind="artist" size={128} className={cn('relative shrink-0', i === 0 ? 'h-14 w-14' : 'h-11 w-11')} rounded="rounded-full" />
                            <div className="relative min-w-0 flex-1">
                              <div className={cn('truncate font-bold', i === 0 && 'text-lg')}>{a.artist.name}</div>
                              <div className="text-xs text-white/65">
                                {fmt(a.ms / 60_000)} · {t('st.playsCount', { n: a.plays })}
                              </div>
                            </div>
                            {i === 0 && <Sparkles className="relative h-5 w-5 shrink-0" style={{ color: accent }} />}
                          </motion.li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {/* ── 4 · Top track — vinyl ─────────────────────────── */}
                  {slide === 4 && (
                    <div className="flex w-full flex-col items-center gap-5">
                      <Kicker color={accent}>{t('wrapped.topTrackLabel')}</Kicker>
                      {topTrack ? (
                        <>
                          <div className="relative h-[230px] w-[320px]">
                            {/* vinyl */}
                            <motion.div
                              className="absolute left-[14px] top-[14px] h-[200px] w-[200px]"
                              initial={{ x: 0 }}
                              animate={{ x: 104 }}
                              transition={{ delay: 0.7, duration: 1, ease: EASE_OUT }}
                            >
                              <div className="wr-spin wr-vinyl relative h-full w-full rounded-full shadow-[0_10px_40px_rgb(0_0_0/.7)]" style={{ '--wr-speed': '3.2s' } as CSSProperties}>
                                <div className="wr-vinyl-sheen absolute inset-0 rounded-full" />
                                <div className="absolute inset-[30%] overflow-hidden rounded-full ring-2 ring-black/60">
                                  <Artwork src={topTrack.track.artwork} size={240} className="h-full w-full" rounded="rounded-full" eager />
                                </div>
                                <div className="absolute left-1/2 top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-black" />
                              </div>
                            </motion.div>
                            {/* sleeve */}
                            <motion.div
                              initial={{ y: 60, rotate: -12, opacity: 0 }}
                              animate={{ y: 0, rotate: -3, opacity: 1 }}
                              transition={{ type: 'spring', stiffness: 150, damping: 14 }}
                              className="absolute left-0 top-0 z-10"
                              style={{ filter: `drop-shadow(0 20px 40px rgb(0 0 0 / .6)) drop-shadow(0 0 30px ${accent}55)` }}
                            >
                              <Artwork src={topTrack.track.artwork} size={480} className="h-[228px] w-[228px]" rounded="rounded-xl" eager />
                            </motion.div>
                          </div>
                          <div className="w-full">
                            <h2 className="font-display text-3xl font-black leading-tight">
                              <KineticText text={topTrack.track.title} delay={1.2} stagger={0.03} />
                            </h2>
                            <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.8 }} className="mt-1 text-base text-white/80">
                              {artistNames(topTrack.track.artists)}
                            </motion.p>
                          </div>
                          <motion.div initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 2.1, type: 'spring' }} className="flex flex-col items-center gap-3">
                            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-white/70">
                              {t('st.playsCount', { n: topTrack.plays })} · {fmt(topTrack.ms / 60_000)}
                            </p>
                            <button
                              type="button"
                              {...stop}
                              onClick={() => playTracks([topTrack.track], 0, source)}
                              className="group relative inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-black text-black transition-transform hover:scale-110 active:scale-95"
                              style={{ background: accent, boxShadow: `0 0 30px ${accent}aa` }}
                            >
                              <span className="wr-pulse-ring absolute inset-0 rounded-full border-2" style={{ borderColor: accent }} />
                              <Play className="h-4 w-4" fill="currentColor" /> {t('common.play')}
                            </button>
                          </motion.div>
                          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 0.6 }} transition={{ delay: 2.6 }} className="text-xs italic">
                            {t('wrapped.trackSuspense')}
                          </motion.p>
                        </>
                      ) : (
                        <p className="text-sm text-white/75">{t('st.recapEmpty')}</p>
                      )}
                    </div>
                  )}

                  {/* ── 5 · Top 5 tracks — dealt cards ────────────────── */}
                  {slide === 5 && (
                    <div className="w-full space-y-5 text-left" style={{ perspective: 900 }}>
                      <div className="text-center">
                        <Kicker color={accent}>{t('st.top5Tracks')}</Kicker>
                      </div>
                      <ol className="space-y-2.5">
                        {top5Tracks.map((x, i) => (
                          <motion.li
                            key={x.track.id}
                            initial={{ opacity: 0, rotateX: -95, y: -40, z: -200 }}
                            animate={{ opacity: 1, rotateX: 0, y: 0, z: 0 }}
                            transition={{ delay: 0.2 + i * 0.14, type: 'spring', stiffness: 170, damping: 15 }}
                            style={{ transformOrigin: '50% 0%' }}
                          >
                            <motion.button
                              type="button"
                              {...stop}
                              whileHover={{ scale: 1.03, x: 6 }}
                              whileTap={{ scale: 0.97 }}
                              onClick={() => playTracks(top5Tracks.map((y) => y.track), i, source)}
                              className="group flex w-full items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.06] p-2.5 text-left backdrop-blur-md transition-colors hover:bg-white/[0.12]"
                              style={i === 0 ? { borderColor: `${accent}88`, boxShadow: `0 0 30px -6px ${accent}aa` } : undefined}
                            >
                              <span className="w-7 text-center font-display text-2xl font-black italic" style={{ color: i === 0 ? accent : 'rgb(255 255 255 / .5)' }}>
                                {i + 1}
                              </span>
                              <div className="relative shrink-0">
                                <Artwork src={x.track.artwork} size={128} className="h-12 w-12" rounded="rounded-lg" />
                                <div className="absolute inset-0 grid place-items-center rounded-lg bg-black/50 opacity-0 transition-opacity group-hover:opacity-100">
                                  <Play className="h-4 w-4" fill="currentColor" />
                                </div>
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="truncate font-bold">{x.track.title}</div>
                                <div className="truncate text-xs text-white/65">
                                  {artistNames(x.track.artists)} · {t('st.playsCount', { n: x.plays })}
                                </div>
                              </div>
                              {i === 0 && (
                                <span className="flex h-5 items-end gap-[3px]">
                                  {[0, 1, 2, 3].map((b) => (
                                    <span key={b} className="eq-bar w-[3px] rounded-full" style={{ height: '100%', background: accent, animationDelay: `${b * 0.15}s` }} />
                                  ))}
                                </span>
                              )}
                            </motion.button>
                          </motion.li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {/* ── 6 · Listening clock ───────────────────────────── */}
                  {slide === 6 && (
                    <div className="flex w-full flex-col items-center gap-4">
                      <Kicker color={accent}>{t('wrapped.clockLabel')}</Kicker>
                      <div className="relative">
                        <svg viewBox="0 0 280 280" className="h-[270px] w-[270px] overflow-visible">
                          <defs>
                            <filter id="wr-glow" x="-50%" y="-50%" width="200%" height="200%">
                              <feGaussianBlur stdDeviation="4" result="b" />
                              <feMerge>
                                <feMergeNode in="b" />
                                <feMergeNode in="SourceGraphic" />
                              </feMerge>
                            </filter>
                          </defs>
                          <motion.circle
                            cx="140" cy="140" r="56" fill="none" stroke="rgb(255 255 255 / .15)" strokeWidth="1" strokeDasharray="2 5"
                            initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.2 }}
                          />
                          {stats.hourly.map((v, h) => {
                            const a = (h / 24) * Math.PI * 2 - Math.PI / 2;
                            const r0 = 64;
                            const len = 6 + (v / maxHour) * 66;
                            const x1 = 140 + Math.cos(a) * r0;
                            const y1 = 140 + Math.sin(a) * r0;
                            const x2 = 140 + Math.cos(a) * (r0 + len);
                            const y2 = 140 + Math.sin(a) * (r0 + len);
                            const peak = h === peakHour && v > 0;
                            return (
                              <motion.path
                                key={h}
                                d={`M${x1} ${y1} L${x2} ${y2}`}
                                stroke={peak ? accent : accent2}
                                strokeOpacity={peak ? 1 : 0.35 + (v / maxHour) * 0.6}
                                strokeWidth={peak ? 9 : 7}
                                strokeLinecap="round"
                                filter={peak ? 'url(#wr-glow)' : undefined}
                                initial={{ pathLength: 0, opacity: 0 }}
                                animate={{ pathLength: 1, opacity: 1 }}
                                transition={{ delay: 0.3 + h * 0.04, duration: 0.7, ease: EASE_OUT }}
                              />
                            );
                          })}
                          {[0, 6, 12, 18].map((h) => {
                            const a = (h / 24) * Math.PI * 2 - Math.PI / 2;
                            return (
                              <text key={h} x={140 + Math.cos(a) * 44} y={140 + Math.sin(a) * 44 + 4} textAnchor="middle" className="fill-white/50 text-[10px] font-semibold">
                                {h}
                              </text>
                            );
                          })}
                          <motion.line
                            x1="140" y1="140" x2="140" y2="80" stroke="white" strokeWidth="2.5" strokeLinecap="round"
                            style={{ transformOrigin: '140px 140px' }}
                            initial={{ rotate: -360 }}
                            animate={{ rotate: (peakHour / 24) * 360 }}
                            transition={{ delay: 0.4, duration: 2, type: 'spring', stiffness: 40, damping: 9 }}
                          />
                          <circle cx="140" cy="140" r="5" fill="white" />
                        </svg>
                      </div>
                      <motion.div initial={{ opacity: 0, scale: 0.5 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 1.6, type: 'spring', stiffness: 220, damping: 12 }}>
                        <div className="font-display text-5xl font-black tabular-nums" style={{ textShadow: `0 0 30px ${accent}` }}>{hh(peakHour)}</div>
                      </motion.div>
                      <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.9 }} className="text-sm text-white/75">
                        {t('wrapped.clockSub', { hour: hh(peakHour), day: L.weekdaysLong[favDay] })}
                      </motion.p>
                      <div className="flex h-14 w-full max-w-[300px] items-end justify-between gap-2">
                        {stats.weekday.map((v, d) => (
                          <div key={d} className="flex flex-1 flex-col items-center gap-1">
                            <motion.div
                              className="w-full rounded-md"
                              style={{ background: d === favDay ? accent : 'rgb(255 255 255 / .25)', transformOrigin: 'bottom', boxShadow: d === favDay ? `0 0 16px ${accent}` : undefined }}
                              initial={{ height: 0 }}
                              animate={{ height: `${Math.max(6, (v / maxWeekday) * 40)}px` }}
                              transition={{ delay: 2 + d * 0.07, type: 'spring', stiffness: 200, damping: 14 }}
                            />
                            <span className={cn('text-[9px] uppercase', d === favDay ? 'font-bold' : 'text-white/50')} style={d === favDay ? { color: accent } : undefined}>
                              {L.weekdays[d]}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* ── 7 · Persona — holo card ───────────────────────── */}
                  {slide === 7 && (
                    <div className="flex w-full flex-col items-center gap-5">
                      <Kicker color={accent}>{t('wrapped.personaLabel')}</Kicker>
                      <motion.div
                        initial={{ rotateY: 180, scale: 0.5, opacity: 0 }}
                        animate={{ rotateY: 0, scale: 1, opacity: 1 }}
                        transition={{ delay: 0.3, type: 'spring', stiffness: 90, damping: 13 }}
                        className="relative w-full overflow-hidden rounded-3xl border p-7"
                        style={{
                          borderColor: `${accent}77`,
                          background: `linear-gradient(140deg, ${accent}30, rgb(0 0 0 / .5) 45%, ${accent2}35)`,
                          boxShadow: `0 0 60px -10px ${accent}aa, inset 0 0 40px rgb(255 255 255 / .05)`,
                        }}
                      >
                        <div className="wr-holo pointer-events-none absolute inset-0" />
                        <div
                          className="wr-spin pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full opacity-40"
                          style={{ background: `conic-gradient(${accent}, ${accent2}, ${accent})`, filter: 'blur(30px)', '--wr-speed': '7s' } as CSSProperties}
                        />
                        <div className="relative">
                          <div className="mb-3 flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.25em] text-white/60">
                            <span>Larpify ID</span>
                            <span>#{String(stats.plays).padStart(4, '0')}</span>
                          </div>
                          <div className="font-display text-4xl font-black leading-none">
                            <GlitchText text={persona.title} />
                          </div>
                          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.2 }} className="mt-3 text-sm text-white/80">
                            {persona.subtitle}
                          </motion.p>
                        </div>
                      </motion.div>
                      <div className="grid w-full grid-cols-2 gap-2.5 text-left text-xs">
                        {[
                          { l: t('st.activeDays'), v: t('st.days', { n: stats.activeDays }) },
                          { l: t('wrapped.peakHourShort'), v: hh(peakHour) },
                          { l: t('wrapped.favDayShort'), v: L.weekdaysLong[favDay] },
                          { l: t('stats.uniqueArtists'), v: num(stats.uniqueArtists) },
                        ].map((s, i) => (
                          <motion.div
                            key={s.l}
                            initial={{ opacity: 0, scale: 0.6, y: 30 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            transition={{ delay: 1.4 + i * 0.1, type: 'spring', stiffness: 260, damping: 16 }}
                            className="rounded-2xl border border-white/10 bg-white/[0.06] p-3.5 backdrop-blur-md"
                          >
                            <div className="text-white/60">{s.l}</div>
                            <div className="mt-1 truncate font-display text-lg font-bold">{s.v}</div>
                          </motion.div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* ── 8 · Summary share card ────────────────────────── */}
                  {slide === 8 && (
                    <div className="relative flex w-full flex-col items-center gap-4">
                      <Confetti colors={[accent, accent2, '#ffffff', '#00e1ff', '#ffd23f']} />
                      <motion.h2
                        initial={{ opacity: 0, scale: 2.2, filter: 'blur(20px)' }}
                        animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
                        transition={{ duration: 0.7, ease: EASE_OUT }}
                        className="font-display text-3xl font-black tracking-tight"
                      >
                        {t('wrapped.outro')}
                      </motion.h2>
                      <motion.div
                        initial={{ y: 80, opacity: 0, rotate: 6 }}
                        animate={{ y: 0, opacity: 1, rotate: 0 }}
                        transition={{ delay: 0.3, type: 'spring', stiffness: 120, damping: 14 }}
                        className="relative w-full overflow-hidden rounded-3xl border border-white/15 p-5 text-left"
                        style={{ background: `linear-gradient(160deg, ${accent}26, rgb(0 0 0 / .65) 40%, ${accent2}30)` }}
                      >
                        <div className="wr-holo pointer-events-none absolute inset-0 opacity-50" />
                        <div className="relative">
                          <div className="mb-4 flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <LogoMark size={26} />
                              <span className="font-display text-lg font-bold">
                                larpify<span style={{ color: accent }}>.</span>
                              </span>
                            </div>
                            <span className="rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.2em]">{req.label}</span>
                          </div>
                          <div className="flex items-center gap-4">
                            {topArtist && <Artwork src={topArtist.artwork} kind="artist" size={200} className="h-20 w-20 ring-2 ring-white/20" rounded="rounded-2xl" />}
                            <div className="min-w-0">
                              <div className="text-[10px] uppercase tracking-wider text-white/55">{t('stats.minutes')}</div>
                              <div className="font-display text-4xl font-black tabular-nums leading-none" style={{ color: accent }}>
                                <CountUp to={totalMin} delay={0.6} duration={1.4} format={num} />
                              </div>
                              <div className="mt-1 truncate text-xs font-semibold text-white/80">{persona.title}</div>
                            </div>
                          </div>
                          <div className="mt-4 grid grid-cols-2 gap-4 text-xs">
                            {[
                              { l: t('st.top5Artists'), items: top5Artists.map((a) => ({ k: a.key, n: a.artist.name })) },
                              { l: t('st.top5Tracks'), items: top5Tracks.map((x) => ({ k: x.track.id, n: x.track.title })) },
                            ].map((col, ci) => (
                              <div key={col.l} className="min-w-0">
                                <div className="mb-1 text-white/55">{col.l}</div>
                                <ol className="space-y-1 font-semibold">
                                  {col.items.map((it, i) => (
                                    <motion.li
                                      key={it.k}
                                      initial={{ opacity: 0, x: -10 }}
                                      animate={{ opacity: 1, x: 0 }}
                                      transition={{ delay: 0.7 + ci * 0.3 + i * 0.07 }}
                                      className="truncate"
                                    >
                                      <span className="mr-1 text-white/45">{i + 1}</span>
                                      {it.n}
                                    </motion.li>
                                  ))}
                                </ol>
                              </div>
                            ))}
                          </div>
                        </div>
                      </motion.div>

                      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.3 }} className="flex flex-wrap justify-center gap-2">
                        {top5Tracks.length > 0 && (
                          <button
                            type="button"
                            {...stop}
                            onClick={() => {
                              playTracks(top5Tracks.map((x) => x.track), 0, source);
                              close();
                            }}
                            className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-black text-black transition-transform hover:scale-105 active:scale-95"
                            style={{ background: accent, boxShadow: `0 0 26px ${accent}99` }}
                          >
                            <Volume2 className="h-4 w-4" /> {t('st.playTop')}
                          </button>
                        )}
                        {stats.topTracks.length > 0 && (
                          <button
                            type="button"
                            {...stop}
                            onClick={saveWrappedPlaylist}
                            className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-4 py-2.5 text-sm font-semibold backdrop-blur transition hover:bg-white/20"
                          >
                            <ListPlus className="h-4 w-4" /> {t('st.saveTop')}
                          </button>
                        )}
                      </motion.div>
                      <button type="button" {...stop} onClick={close} className="text-xs font-semibold text-white/60 underline-offset-4 hover:text-white hover:underline">
                        {t('common.close')}
                      </button>
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Footer */}
            <div className="relative z-30 flex items-center justify-between px-5 pb-4 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/45">
              <span>larpify wrapped</span>
              <AnimatePresence mode="wait">
                <motion.span key={isPaused ? 'p' : slide} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="tabular-nums">
                  {isPaused ? '❚❚' : `${String(slide + 1).padStart(2, '0')} / ${String(SLIDE_COUNT).padStart(2, '0')}`}
                </motion.span>
              </AnimatePresence>
            </div>
          </motion.div>
        </div>
      </motion.div>
    </MotionConfig>
  );
}
