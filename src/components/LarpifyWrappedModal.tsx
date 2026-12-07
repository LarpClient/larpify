import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, ListPlus, Pause, Play, Sparkles, X } from 'lucide-react';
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
import { Logo } from '@/brand/Logo';
import { artistNames, cn } from '@/lib/utils';

const SLIDE_COUNT = 7;
const SLIDE_MS = 7000;

const SLIDE_BG = [
  'radial-gradient(120% 90% at 20% 10%, #7b3fe4 0%, #170a33 55%, #07060d 100%)',
  'radial-gradient(120% 90% at 80% 15%, #e11d48 0%, #3b071e 55%, #0b050a 100%)',
  'radial-gradient(120% 90% at 15% 85%, #0ea5e9 0%, #0a2540 55%, #060912 100%)',
  'radial-gradient(120% 90% at 80% 80%, #10b981 0%, #053321 55%, #050b09 100%)',
  'radial-gradient(120% 90% at 50% 15%, #f59e0b 0%, #451a03 55%, #0d0805 100%)',
  'radial-gradient(120% 90% at 25% 25%, #ec4899 0%, #3b0764 55%, #090512 100%)',
  'radial-gradient(120% 90% at 50% 0%, var(--accent) 0%, #111827 52%, #05060a 100%)',
];

export function LarpifyWrappedModal() {
  const t = useT();
  const lang = useSettings((s) => s.language);
  const req = useNotifications((s) => s.activeWrapped);
  const close = useNotifications((s) => s.closeWrapped);
  const history = useLibrary((s) => s.history);
  const createPlaylist = useLibrary((s) => s.createPlaylist);
  const playTracks = usePlayer((s) => s.playTracks);

  const [slide, setSlide] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (req) {
      setSlide(0);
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
      else if (e.key === 'ArrowRight') setSlide((s) => Math.min(SLIDE_COUNT - 1, s + 1));
      else if (e.key === 'ArrowLeft') setSlide((s) => Math.max(0, s - 1));
      else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [req, close]);

  useEffect(() => {
    if (!req || paused || slide >= SLIDE_COUNT - 1) return;
    const id = window.setTimeout(() => setSlide((s) => Math.min(SLIDE_COUNT - 1, s + 1)), SLIDE_MS);
    return () => window.clearTimeout(id);
  }, [req, paused, slide]);

  if (!req || !stats || !persona) return null;

  const totalMin = Math.round(stats.totalMs / 60_000);
  const fmt = (m: number) => formatMinutes(m, lang);
  const topArtist = stats.topArtists[0];
  const topTrack = stats.topTracks[0];
  const top5Tracks = stats.topTracks.slice(0, 5);
  const top5Artists = stats.topArtists.slice(0, 5);
  const favDay = stats.weekday.indexOf(Math.max(...stats.weekday));
  const peakHour = stats.hourly.indexOf(Math.max(...stats.hourly));
  const topArtistShare = stats.totalMs > 0 && topArtist ? Math.round((topArtist.ms / stats.totalMs) * 100) : 0;

  const saveWrappedPlaylist = () => {
    const tracks = stats.topTracks.slice(0, 25).map((x) => x.track);
    if (!tracks.length) return;
    const name = `Larpify Wrapped · ${req.label}`;
    createPlaylist(name, tracks);
    useUi.getState().toast(t('playlist.created'), 'success');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Larpify Wrapped"
      className="fixed inset-0 z-[95] flex items-center justify-center bg-black/85 p-3 backdrop-blur-md sm:p-6"
      onClick={close}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ background: SLIDE_BG[slide] }}
        className="relative flex h-[min(740px,92vh)] w-full max-w-[460px] flex-col overflow-hidden rounded-3xl border border-white/15 text-white shadow-2xl transition-[background] duration-700"
      >
        {/* Top Story progress bars */}
        <div className="relative z-20 flex gap-1.5 px-4 pt-4">
          {Array.from({ length: SLIDE_COUNT }).map((_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Slide ${i + 1}`}
              onClick={() => setSlide(i)}
              className="h-1 flex-1 overflow-hidden rounded-full bg-white/25"
            >
              <div
                className={cn(
                  'h-full rounded-full bg-white transition-all',
                  i < slide ? 'w-full' : i === slide ? 'w-full opacity-95' : 'w-0',
                )}
              />
            </button>
          ))}
        </div>

        {/* Header */}
        <div className="relative z-20 flex items-center justify-between px-4 pt-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-white/85">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Larpify Wrapped · {req.label}</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label={paused ? t('common.play') : t('common.pause')}
              onClick={() => setPaused((p) => !p)}
              className="rounded-full p-1.5 text-white/80 hover:bg-white/15 hover:text-white"
            >
              {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
            </button>
            <button
              type="button"
              aria-label={t('common.close')}
              onClick={close}
              className="rounded-full p-1.5 text-white/80 hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Slide Body */}
        <div className="relative flex min-h-0 flex-1 flex-col justify-center px-6 py-6">
          <AnimatePresence mode="wait">
            <motion.div
              key={slide}
              initial={{ opacity: 0, y: 22, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -18, scale: 0.97 }}
              transition={{ duration: 0.35, ease: 'easeOut' }}
              className="flex flex-col items-center text-center"
            >
              {slide === 0 && (
                <div className="space-y-5">
                  <div className="mx-auto flex justify-center">
                    <Logo size={42} />
                  </div>
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold uppercase tracking-wider">
                    {req.period === 'year' ? t('wrapped.yearlyBadge') : t('wrapped.monthlyBadge')}
                  </div>
                  <h2 className="font-display text-4xl font-extrabold leading-tight">
                    {t('wrapped.introTitle', { period: req.label })}
                  </h2>
                  <p className="text-sm text-white/75">{t('wrapped.introSub')}</p>
                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <div className="rounded-2xl bg-black/30 p-4 backdrop-blur-sm">
                      <div className="font-display text-3xl font-extrabold">{L.num.format(totalMin)}</div>
                      <div className="text-xs text-white/70">{t('stats.minutes')}</div>
                    </div>
                    <div className="rounded-2xl bg-black/30 p-4 backdrop-blur-sm">
                      <div className="font-display text-3xl font-extrabold">{L.num.format(stats.plays)}</div>
                      <div className="text-xs text-white/70">{t('stats.plays')}</div>
                    </div>
                  </div>
                </div>
              )}

              {slide === 1 && (
                <div className="space-y-4">
                  <div className="text-xs font-bold uppercase tracking-widest text-white/75">{t('wrapped.topArtistLabel')}</div>
                  {topArtist ? (
                    <>
                      <Artwork src={topArtist.artwork} kind="artist" size={320} className="mx-auto h-44 w-44 shadow-2xl ring-4 ring-white/20" rounded="rounded-full" />
                      <h2 className="font-display text-4xl font-extrabold">{topArtist.artist.name}</h2>
                      <p className="text-sm text-white/80">
                        {fmt(topArtist.ms / 60_000)} · {t('st.playsCount', { n: topArtist.plays })} · {t('st.share', { p: topArtistShare })}
                      </p>
                    </>
                  ) : (
                    <p className="text-sm text-white/75">{t('st.recapEmpty')}</p>
                  )}
                </div>
              )}

              {slide === 2 && (
                <div className="w-full space-y-4 text-left">
                  <div className="text-center text-xs font-bold uppercase tracking-widest text-white/75">{t('st.top5Artists')}</div>
                  <ol className="space-y-2.5">
                    {top5Artists.map((a, i) => (
                      <li key={a.key} className="flex items-center gap-3 rounded-2xl bg-black/30 p-2.5 backdrop-blur-sm">
                        <span className="w-6 text-center font-display text-lg font-extrabold text-white/70">{i + 1}</span>
                        <Artwork src={a.artwork} kind="artist" size={96} className="h-11 w-11 shrink-0" rounded="rounded-full" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-semibold">{a.artist.name}</div>
                          <div className="text-xs text-white/70">{fmt(a.ms / 60_000)} · {t('st.playsCount', { n: a.plays })}</div>
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {slide === 3 && (
                <div className="space-y-4">
                  <div className="text-xs font-bold uppercase tracking-widest text-white/75">{t('wrapped.topTrackLabel')}</div>
                  {topTrack ? (
                    <>
                      <Artwork src={topTrack.track.artwork} size={320} className="mx-auto h-48 w-48 shadow-2xl ring-4 ring-white/20" rounded="rounded-2xl" />
                      <div>
                        <h2 className="font-display text-3xl font-extrabold leading-tight">{topTrack.track.title}</h2>
                        <p className="mt-1 text-base text-white/80">{artistNames(topTrack.track.artists)}</p>
                      </div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-white/70">
                        {t('st.playsCount', { n: topTrack.plays })} · {fmt(topTrack.ms / 60_000)}
                      </p>
                      <button
                        type="button"
                        onClick={() => playTracks([topTrack.track], 0, `Larpify Wrapped · ${req.label}`)}
                        className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-black shadow-lg transition-transform hover:scale-105"
                      >
                        <Play className="h-4 w-4" fill="currentColor" /> {t('common.play')}
                      </button>
                    </>
                  ) : (
                    <p className="text-sm text-white/75">{t('st.recapEmpty')}</p>
                  )}
                </div>
              )}

              {slide === 4 && (
                <div className="w-full space-y-4 text-left">
                  <div className="text-center text-xs font-bold uppercase tracking-widest text-white/75">{t('st.top5Tracks')}</div>
                  <ol className="space-y-2.5">
                    {top5Tracks.map((x, i) => (
                      <li key={x.track.id}>
                        <button
                          type="button"
                          onClick={() => playTracks(top5Tracks.map((y) => y.track), i, `Larpify Wrapped · ${req.label}`)}
                          className="flex w-full items-center gap-3 rounded-2xl bg-black/30 p-2.5 text-left backdrop-blur-sm transition-colors hover:bg-black/45"
                        >
                          <span className="w-6 text-center font-display text-lg font-extrabold text-white/70">{i + 1}</span>
                          <Artwork src={x.track.artwork} size={96} className="h-11 w-11 shrink-0" rounded="rounded-lg" />
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-semibold">{x.track.title}</div>
                            <div className="truncate text-xs text-white/70">{artistNames(x.track.artists)} · {t('st.playsCount', { n: x.plays })}</div>
                          </div>
                        </button>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {slide === 5 && (
                <div className="w-full space-y-5">
                  <div className="text-xs font-bold uppercase tracking-widest text-white/75">{t('wrapped.personaLabel')}</div>
                  <div className="rounded-3xl bg-black/30 p-6 backdrop-blur-sm">
                    <div className="font-display text-3xl font-extrabold">{persona.title}</div>
                    <p className="mt-2 text-sm text-white/80">{persona.subtitle}</p>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-left text-xs">
                    <div className="rounded-2xl bg-black/30 p-3.5">
                      <div className="text-white/65">{t('st.activeDays')}</div>
                      <div className="mt-1 font-display text-xl font-bold">{t('st.days', { n: stats.activeDays })}</div>
                    </div>
                    <div className="rounded-2xl bg-black/30 p-3.5">
                      <div className="text-white/65">{t('wrapped.peakHourShort')}</div>
                      <div className="mt-1 font-display text-xl font-bold">{`${String(peakHour).padStart(2, '0')}:00`}</div>
                    </div>
                    <div className="rounded-2xl bg-black/30 p-3.5">
                      <div className="text-white/65">{t('wrapped.favDayShort')}</div>
                      <div className="mt-1 truncate font-display text-lg font-bold">{L.weekdaysLong[favDay]}</div>
                    </div>
                    <div className="rounded-2xl bg-black/30 p-3.5">
                      <div className="text-white/65">{t('stats.uniqueArtists')}</div>
                      <div className="mt-1 font-display text-xl font-bold">{L.num.format(stats.uniqueArtists)}</div>
                    </div>
                  </div>
                </div>
              )}

              {slide === 6 && (
                <div className="w-full space-y-4">
                  <div className="rounded-3xl border border-white/15 bg-black/45 p-5 text-left backdrop-blur-md">
                    <div className="mb-3 flex items-center justify-between">
                      <Logo size={24} />
                      <span className="text-[11px] font-bold uppercase tracking-widest text-white/75">{req.label}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-4 text-xs">
                      <div>
                        <div className="text-white/60">{t('st.top5Artists')}</div>
                        <ol className="mt-1 space-y-1 font-semibold">
                          {top5Artists.slice(0, 5).map((a, i) => (
                            <li key={a.key} className="truncate">{i + 1}. {a.artist.name}</li>
                          ))}
                        </ol>
                      </div>
                      <div>
                        <div className="text-white/60">{t('st.top5Tracks')}</div>
                        <ol className="mt-1 space-y-1 font-semibold">
                          {top5Tracks.slice(0, 5).map((x, i) => (
                            <li key={x.track.id} className="truncate">{i + 1}. {x.track.title}</li>
                          ))}
                        </ol>
                      </div>
                    </div>
                    <div className="mt-4 flex items-center justify-between border-t border-white/15 pt-3">
                      <div>
                        <div className="text-[11px] text-white/60">{t('stats.minutes')}</div>
                        <div className="font-display text-2xl font-extrabold">{L.num.format(totalMin)}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-[11px] text-white/60">{t('wrapped.personaLabel')}</div>
                        <div className="font-display text-sm font-bold">{persona.title}</div>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap justify-center gap-2 pt-1">
                    {top5Tracks.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          playTracks(top5Tracks.map((x) => x.track), 0, `Larpify Wrapped · ${req.label}`);
                          close();
                        }}
                        className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-black transition-transform hover:scale-105"
                      >
                        <Play className="h-4 w-4" fill="currentColor" /> {t('st.playTop')}
                      </button>
                    )}
                    {stats.topTracks.length > 0 && (
                      <button
                        type="button"
                        onClick={saveWrappedPlaylist}
                        className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/20"
                      >
                        <ListPlus className="h-4 w-4" /> {t('st.saveTop')}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Bottom navigation controls */}
        <div className="relative z-20 flex items-center justify-between px-4 pb-4">
          <button
            type="button"
            disabled={slide === 0}
            onClick={() => setSlide((s) => Math.max(0, s - 1))}
            className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold hover:bg-white/20 disabled:opacity-30"
          >
            <ChevronLeft className="h-4 w-4" /> {t('st.prev')}
          </button>
          <span className="text-xs tabular-nums text-white/65">{slide + 1} / {SLIDE_COUNT}</span>
          {slide < SLIDE_COUNT - 1 ? (
            <button
              type="button"
              onClick={() => setSlide((s) => Math.min(SLIDE_COUNT - 1, s + 1))}
              className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold hover:bg-white/25"
            >
              {t('st.next')} <ChevronRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={close}
              className="inline-flex items-center gap-1 rounded-full bg-white px-4 py-1.5 text-xs font-bold text-black"
            >
              {t('common.close')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
