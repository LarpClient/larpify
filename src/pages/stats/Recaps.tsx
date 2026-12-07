import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Play, ListPlus, CalendarDays, Clock, Headphones, Trophy } from 'lucide-react';
import type { HistoryEntry } from '@/core/types';
import { useT } from '@/i18n';
import { changePct, computePeriod, firstPlays, periodBounds, type PeriodKind } from '@/services/stats';
import { usePlayer } from '@/player/store';
import { useUi } from '@/stores/ui';
import { artistNames, cn } from '@/lib/utils';
import { useDominantColor } from '@/lib/hooks';
import { BarChart, RankList, formatMinutes } from '@/components/stats/Charts';
import { locale } from './common';

/** Weekly / monthly recap: totals, comparison and top 5 songs & artists. */
export function RecapsTab({ history, lang }: { history: HistoryEntry[]; lang: 'pl' | 'en' }) {
  const t = useT();
  const L = locale(lang);
  const playTracks = usePlayer((s) => s.playTracks);
  const [kind, setKind] = useState<PeriodKind>('week');
  const [offset, setOffset] = useState(0);
  const first = useMemo(() => firstPlays(history), [history]);
  const fmt = (m: number) => formatMinutes(m, lang);

  const periodLabel = (k: PeriodKind, off: number) => {
    const { start, end } = periodBounds(k, off);
    if (k === 'month') return L.monthYear.format(start);
    const last = new Date(end.getTime() - 86_400_000);
    return `${L.day.format(start)} – ${L.day.format(last)}`;
  };
  const relLabel = kind === 'week'
    ? offset === 0 ? t('st.thisWeek') : offset === -1 ? t('st.lastWeek') : t('st.week')
    : offset === 0 ? t('st.thisMonth') : offset === -1 ? t('st.lastMonth') : t('st.month');

  const { start, end } = periodBounds(kind, offset);
  const prevB = periodBounds(kind, offset - 1);
  const cur = useMemo(() => computePeriod(history, start, end, first), [history, start.getTime(), end.getTime(), first]); // eslint-disable-line react-hooks/exhaustive-deps
  const prev = useMemo(() => computePeriod(history, prevB.start, prevB.end, first), [history, prevB.start.getTime(), first]); // eslint-disable-line react-hooks/exhaustive-deps
  const color = useDominantColor(cur.topTracks[0]?.track.artwork ?? cur.topArtists[0]?.artwork);

  // Strip of recent periods for quick navigation.
  const strip = useMemo(() => {
    const n = kind === 'week' ? 12 : 12;
    return Array.from({ length: n }, (_, i) => {
      const off = i - (n - 1);
      const b = periodBounds(kind, off);
      const p = computePeriod(history, b.start, b.end, first);
      return { off, minutes: p.totalMs / 60000, start: b.start };
    });
  }, [history, kind, first]);

  const change = changePct(cur.totalMs, prev.totalMs);
  const top5 = cur.topTracks.slice(0, 5);
  const label = periodLabel(kind, offset);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-full bg-[var(--surface-2)] p-1">
          {(['week', 'month'] as PeriodKind[]).map((k) => (
            <button key={k} data-active={kind === k} onClick={() => { setKind(k); setOffset(0); }} className="chip !bg-transparent data-[active=true]:!bg-[var(--accent)]">
              {k === 'week' ? t('st.week') : t('st.month')}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setOffset((o) => o - 1)} aria-label={t('st.prev')} className="btn-ghost p-2"><ChevronLeft className="h-5 w-5" /></button>
          <span className="min-w-40 text-center text-sm font-semibold">{label}</span>
          <button onClick={() => setOffset((o) => Math.min(0, o + 1))} disabled={offset >= 0} aria-label={t('st.next')} className="btn-ghost p-2 disabled:opacity-30"><ChevronRight className="h-5 w-5" /></button>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="relative p-6 sm:p-8" style={{ background: `linear-gradient(135deg, ${color}cc, ${color}33 55%, transparent)` }}>
          <div className="text-xs font-semibold uppercase tracking-[0.2em] text-white/70">{relLabel}</div>
          <h2 className="mt-1 font-display text-3xl font-bold text-white sm:text-4xl">{t('st.recapTitle', { period: label })}</h2>
          {cur.plays ? (
            <>
              <div className="mt-5 grid grid-cols-2 gap-4 text-white sm:grid-cols-4">
                <Metric icon={Clock} label={t('st.listened')} value={fmt(cur.totalMs / 60000)} sub={change == null ? undefined : `${change > 0 ? '+' : ''}${change}% ${t('st.vsPrev')}`} />
                <Metric icon={Headphones} label={t('st.plays')} value={L.num.format(cur.plays)} />
                <Metric icon={CalendarDays} label={t('st.activeDays')} value={String(cur.activeDays)} />
                <Metric icon={Trophy} label={t('st.bestDay')} value={cur.peakDay ? L.day.format(new Date(`${cur.peakDay.date}T12:00:00`)) : '—'} sub={cur.peakDay ? fmt(cur.peakDay.minutes) : undefined} />
              </div>
              <div className="mt-6 flex flex-wrap gap-2">
                <button onClick={() => playTracks(top5.map((x) => x.track), 0, t('st.recapPlaylist', { period: label }))} className="btn-accent flex items-center gap-2 px-5 py-2.5 text-sm"><Play className="h-4 w-4" fill="currentColor" /> {t('st.playTop')}</button>
                <button
                  onClick={() => useUi.getState().openNewPlaylist({ tracks: cur.topTracks.slice(0, 25).map((x) => x.track), name: t('st.recapPlaylist', { period: label }) })}
                  className="flex items-center gap-2 rounded-full bg-white/15 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/25"
                >
                  <ListPlus className="h-4 w-4" /> {t('st.saveTop')}
                </button>
              </div>
            </>
          ) : (
            <p className="mt-4 text-white/80">{t('st.recapEmpty')}</p>
          )}
        </div>
        {cur.plays > 0 && (
          <div className="grid gap-6 p-5 lg:grid-cols-2">
            <div>
              <h3 className="mb-3 font-display text-lg font-bold">{t('st.top5Tracks')}</h3>
              <RankList
                valueLabel={fmt}
                items={top5.map((x, i) => ({
                  key: x.track.id, title: x.track.title, subtitle: artistNames(x.track.artists), artwork: x.track.artwork, minutes: x.ms / 60000,
                  meta: t('st.playsCount', { n: x.plays }), onPlay: () => playTracks(top5.map((y) => y.track), i, t('st.recapPlaylist', { period: label })),
                }))}
              />
            </div>
            <div>
              <h3 className="mb-3 font-display text-lg font-bold">{t('st.top5Artists')}</h3>
              <RankList
                valueLabel={fmt}
                items={cur.topArtists.slice(0, 5).map((a) => ({
                  key: a.key, title: a.artist.name, artwork: a.artwork, round: true, minutes: a.ms / 60000,
                  meta: `${t('st.playsCount', { n: a.plays })} · ${t('st.share', { p: Math.round((a.ms / cur.totalMs) * 100) })}`,
                  href: a.artist.id ? `/artist/${a.artist.id}` : undefined,
                }))}
              />
            </div>
            {cur.newArtists.length > 0 && (
              <div className="lg:col-span-2">
                <h3 className="mb-2 font-display text-lg font-bold">{t('st.newArtists')}</h3>
                <div className="flex flex-wrap gap-2">
                  {cur.newArtists.slice(0, 12).map((a) => <span key={a.key} className="chip">{a.artist.name}</span>)}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="card p-5">
        <h3 className="mb-3 font-display text-lg font-bold">{kind === 'week' ? t('st.last12w') : t('st.last12m')}</h3>
        <BarChart
          ariaLabel={t('st.timeline')}
          formatValue={fmt}
          height={110}
          bars={strip.map((s) => ({
            key: String(s.off),
            label: kind === 'month' ? L.month.format(s.start) : L.day.format(s.start),
            value: s.minutes,
            tooltip: `${periodLabel(kind, s.off)}: ${fmt(s.minutes)}`,
            highlight: s.off === offset,
            onClick: () => setOffset(s.off),
          }))}
        />
      </div>
    </div>
  );
}

function Metric({ icon: Icon, label, value, sub }: { icon: typeof Clock; label: string; value: string; sub?: string }) {
  return (
    <div className={cn('rounded-xl bg-black/20 p-3 backdrop-blur-sm')}>
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/70"><Icon className="h-3.5 w-3.5" /> {label}</div>
      <div className="mt-1 font-display text-xl font-bold tabular-nums sm:text-2xl">{value}</div>
      {sub && <div className="text-xs text-white/70">{sub}</div>}
    </div>
  );
}
