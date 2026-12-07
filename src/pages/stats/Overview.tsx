import { useMemo } from 'react';
import { Sparkles } from 'lucide-react';
import type { HistoryEntry } from '@/core/types';
import { useT } from '@/i18n';
import { computePeriod, changePct, streaks, timeline, firstPlays, dayKey } from '@/services/stats';
import { usePlayer } from '@/player/store';
import { artistNames } from '@/lib/utils';
import { BarChart, RankList, Section, StatTile, formatMinutes } from '@/components/stats/Charts';
import { locale, rangeSpec, type RangeId } from './common';

export function Overview({ history, range, weekKey, lang, onShowArtists }: { history: HistoryEntry[]; range: RangeId; weekKey?: string; lang: 'pl' | 'en'; onShowArtists: () => void }) {
  const t = useT();
  const L = locale(lang);
  const playTracks = usePlayer((s) => s.playTracks);
  const first = useMemo(() => firstPlays(history), [history]);
  const spec = useMemo(() => rangeSpec(range, history, weekKey), [range, history, weekKey]);
  const cur = useMemo(() => computePeriod(history, spec.start, spec.end, first), [history, spec, first]);
  const prev = useMemo(() => (spec.prevStart ? computePeriod(history, spec.prevStart, spec.prevEnd!, first) : null), [history, spec, first]);
  const streak = useMemo(() => streaks(history), [history]);
  const series = useMemo(() => timeline(history, spec.start, spec.end, spec.gran), [history, spec]);

  const minutes = cur.totalMs / 60000;
  const days = Math.max(1, Math.round((Math.min(spec.end.getTime(), Date.now()) - spec.start.getTime()) / 86_400_000));
  const fmt = (m: number) => formatMinutes(m, lang);
  const label = (d: Date) => (spec.gran === 'month' ? L.month.format(d) : L.day.format(d));
  const bars = series.map((b) => ({
    key: b.start.toISOString(),
    label: label(b.start),
    value: b.minutes,
    tooltip: `${spec.gran === 'month' ? L.monthYear.format(b.start) : spec.gran === 'week' ? `${L.day.format(b.start)} +7` : L.dayLong.format(b.start)}: ${fmt(b.minutes)} · ${t('st.playsCount', { n: b.plays })}`,
    highlight: spec.gran === 'day' && dayKey(b.start) === dayKey(new Date()),
  }));

  const favDay = cur.weekday.indexOf(Math.max(...cur.weekday));
  const peakHour = cur.hourly.indexOf(Math.max(...cur.hourly));
  const topTracks = cur.topTracks.slice(0, 5);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6">
        <StatTile label={t('st.listened')} value={fmt(minutes)} change={prev ? changePct(cur.totalMs, prev.totalMs) : undefined} changeLabel={prev ? t('st.vsPrev') : undefined} />
        <StatTile label={t('st.plays')} value={L.num.format(cur.plays)} change={prev ? changePct(cur.plays, prev.plays) : undefined} />
        <StatTile label={t('st.avgDay')} value={fmt(minutes / days)} />
        <StatTile label={t('st.streak')} value={t('st.days', { n: streak.current })} sub={t('st.streakSub', { n: streak.longest })} />
        <StatTile label={t('st.artists')} value={L.num.format(cur.uniqueArtists)} sub={cur.newArtists.length ? `+${cur.newArtists.length} ${t('st.newArtists').toLowerCase()}` : undefined} />
        <StatTile label={t('st.tracks')} value={L.num.format(cur.uniqueTracks)} />
      </div>

      <Section title={t('st.timeline')}>
        <BarChart bars={bars} height={170} axisEvery={Math.ceil(bars.length / 12)} ariaLabel={t('st.timeline')} formatValue={(v) => fmt(v)} />
      </Section>

      <div className="grid gap-6 xl:grid-cols-2">
        <Section title={t('st.topArtists')} action={<button onClick={onShowArtists} className="btn-ghost px-3 py-1 text-sm font-semibold">{t('st.showAll')}</button>}>
          <RankList
            valueLabel={fmt}
            emptyText={t('stats.empty')}
            items={cur.topArtists.slice(0, 5).map((a) => ({
              key: a.key, title: a.artist.name, artwork: a.artwork, round: true, minutes: a.ms / 60000,
              meta: `${t('st.playsCount', { n: a.plays })} · ${t('st.share', { p: cur.totalMs ? Math.round((a.ms / cur.totalMs) * 100) : 0 })}`,
              href: a.artist.id ? `/artist/${a.artist.id}` : undefined,
            }))}
          />
        </Section>
        <Section title={t('st.topTracks')}>
          <RankList
            valueLabel={fmt}
            emptyText={t('stats.empty')}
            items={topTracks.map((x, i) => ({
              key: x.track.id, title: x.track.title, subtitle: artistNames(x.track.artists), artwork: x.track.artwork, minutes: x.ms / 60000,
              meta: t('st.playsCount', { n: x.plays }), onPlay: () => playTracks(cur.topTracks.slice(0, 50).map((y) => y.track), i, t('st.topTracks')),
            }))}
          />
        </Section>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Section title={t('st.weekday')}>
          <BarChart
            ariaLabel={t('st.weekday')}
            formatValue={fmt}
            height={130}
            bars={cur.weekday.map((m, i) => ({ key: String(i), label: L.weekdays[i], value: m, tooltip: `${L.weekdaysLong[i]}: ${fmt(m)}`, highlight: i === favDay && m > 0 }))}
          />
        </Section>
        <Section title={t('st.hourly')}>
          <BarChart
            ariaLabel={t('st.hourly')}
            formatValue={fmt}
            height={130}
            axisEvery={3}
            bars={cur.hourly.map((m, h) => ({ key: String(h), label: `${h}`, value: m, tooltip: `${String(h).padStart(2, '0')}:00–${String(h).padStart(2, '0')}:59: ${fmt(m)}`, highlight: h === peakHour && m > 0 }))}
          />
        </Section>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Section title={t('st.insights')}>
          {cur.plays ? (
            <ul className="space-y-3 text-sm">
              <li className="flex gap-2"><Sparkles className="mt-0.5 h-4 w-4 shrink-0 accent-text" />{t('st.favDay', { day: L.weekdaysLong[favDay] })}</li>
              <li className="flex gap-2"><Sparkles className="mt-0.5 h-4 w-4 shrink-0 accent-text" />{t('st.peakHour', { hour: `${String(peakHour).padStart(2, '0')}:00` })}</li>
              {cur.peakDay && <li className="flex gap-2"><Sparkles className="mt-0.5 h-4 w-4 shrink-0 accent-text" />{t('st.recordDay', { date: L.dayLong.format(new Date(`${cur.peakDay.date}T12:00:00`)), time: fmt(cur.peakDay.minutes) })}</li>}
              <li className="flex gap-2"><Sparkles className="mt-0.5 h-4 w-4 shrink-0 accent-text" />{t('st.longestSession', { time: fmt(cur.longestSessionMs / 60000) })}</li>
            </ul>
          ) : <p className="text-sm text-[var(--fg-muted)]">{t('stats.empty')}</p>}
        </Section>
        <Section title={t('st.topAlbums')}>
          <RankList
            valueLabel={fmt}
            emptyText={t('stats.empty')}
            items={cur.topAlbums.slice(0, 5).map((a) => ({ key: a.key, title: a.album.name, subtitle: a.artist, artwork: a.artwork, minutes: a.ms / 60000, href: a.album.id ? `/album/${a.album.id}` : undefined }))}
          />
        </Section>
        <Section title={t('st.newArtists')}>
          {cur.newArtists.length ? (
            <RankList
              valueLabel={fmt}
              items={cur.newArtists.slice(0, 5).map((a) => ({ key: a.key, title: a.artist.name, artwork: a.artwork, round: true, minutes: a.ms / 60000, meta: t('st.playsCount', { n: a.plays }), href: a.artist.id ? `/artist/${a.artist.id}` : undefined }))}
            />
          ) : <p className="text-sm text-[var(--fg-muted)]">{t('st.noNewArtists')}</p>}
        </Section>
      </div>
    </div>
  );
}
