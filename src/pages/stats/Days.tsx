import { useMemo, useState } from 'react';
import type { HistoryEntry } from '@/core/types';
import { useT } from '@/i18n';
import { computePeriod, dayKey, plays, startOfDay, startOfMonth, startOfWeek, timeline } from '@/services/stats';
import { usePlayer } from '@/player/store';
import { artistNames } from '@/lib/utils';
import { Artwork } from '@/components/Artwork';
import { BarChart, Heatmap, Section, formatMinutes, type HeatCell } from '@/components/stats/Charts';
import { locale } from './common';

const DAY = 86_400_000;

/** "On which days do I listen?" — calendar heatmap, day drill-down, monthly totals. */
export function DaysTab({ history, lang }: { history: HistoryEntry[]; lang: 'pl' | 'en' }) {
  const t = useT();
  const L = locale(lang);
  const playTracks = usePlayer((s) => s.playTracks);
  const fmt = (m: number) => formatMinutes(m, lang);
  const [selected, setSelected] = useState<string | null>(() => dayKey(new Date()));

  const weeks = useMemo(() => {
    const today = startOfDay(new Date());
    const end = new Date(today.getTime() + DAY);
    const start = startOfWeek(new Date(today.getTime() - 52 * 7 * DAY));
    const byDay = computePeriod(history, start, end).byDay;
    const out: HeatCell[][] = [];
    for (let w = new Date(start); w < end; w = new Date(w.getTime() + 7 * DAY)) {
      const col: HeatCell[] = [];
      for (let d = 0; d < 7; d++) {
        const date = new Date(w.getFullYear(), w.getMonth(), w.getDate() + d);
        const key = dayKey(date);
        col.push({ date: key, minutes: byDay.get(key) ?? 0, inRange: date <= today });
      }
      out.push(col);
    }
    return out;
  }, [history]);

  const monthly = useMemo(() => {
    const start = startOfMonth(new Date());
    start.setMonth(start.getMonth() - 11);
    return timeline(history, start, new Date(Date.now() + DAY), 'month');
  }, [history]);

  const dayPlays = useMemo(() => (selected ? plays(history, selected) : []), [history, selected]);
  const dayTotal = dayPlays.reduce((a, h) => a + h.msPlayed, 0) / 60000;
  const selDate = selected ? new Date(`${selected}T12:00:00`) : null;

  return (
    <div className="space-y-6">
      <Section title={t('st.calendar')}>
        <Heatmap
          weeks={weeks}
          weekdayLabels={L.weekdays}
          monthLabel={(d) => L.month.format(new Date(`${d}T12:00:00`))}
          cellTooltip={(c) => `${L.dayLong.format(new Date(`${c.date}T12:00:00`))}: ${fmt(c.minutes)}`}
          selected={selected}
          onSelect={setSelected}
          lessLabel={t('st.less')}
          moreLabel={t('st.more')}
        />
      </Section>
      <div className="grid gap-6 xl:grid-cols-2">
        <Section title={selDate ? t('st.dayDetail', { date: L.dayLong.format(selDate) }) : t('st.calendar')} action={dayPlays.length ? <span className="text-sm tabular-nums text-[var(--fg-muted)]">{fmt(dayTotal)}</span> : undefined}>
          {!selected ? (
            <p className="text-sm text-[var(--fg-muted)]">{t('st.pickDay')}</p>
          ) : !dayPlays.length ? (
            <p className="text-sm text-[var(--fg-muted)]">{t('st.nothingThatDay')}</p>
          ) : (
            <ol className="scroll-area max-h-96 space-y-0.5">
              {dayPlays.map((h, i) => (
                <li key={h.id}>
                  <button onClick={() => playTracks(dayPlays.map((x) => x.track), i)} className="flex w-full items-center gap-3 rounded-lg p-1.5 text-left hover:bg-[var(--surface-hover)]">
                    <span className="w-11 shrink-0 text-xs tabular-nums text-[var(--fg-subtle)]">{L.time.format(new Date(h.playedAt))}</span>
                    <Artwork src={h.track.artwork} size={120} className="h-9 w-9" rounded="rounded-md" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{h.track.title}</div>
                      <div className="truncate text-xs text-[var(--fg-muted)]">{artistNames(h.track.artists)}</div>
                    </div>
                    <span className="text-xs tabular-nums text-[var(--fg-muted)]">{fmt(h.msPlayed / 60000)}</span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </Section>
        <Section title={t('st.monthly')}>
          <BarChart
            ariaLabel={t('st.monthly')}
            formatValue={fmt}
            height={200}
            bars={monthly.map((b) => ({ key: b.start.toISOString(), label: L.month.format(b.start), value: b.minutes, tooltip: `${L.monthYear.format(b.start)}: ${fmt(b.minutes)} · ${t('st.playsCount', { n: b.plays })}`, highlight: b.start.getMonth() === new Date().getMonth() && b.start.getFullYear() === new Date().getFullYear() }))}
          />
        </Section>
      </div>
    </div>
  );
}
