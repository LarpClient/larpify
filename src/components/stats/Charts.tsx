import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Play, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { Artwork } from '../Artwork';
import { cn } from '@/lib/utils';

/** "3 h 25 min" / "42 min" */
export function formatMinutes(min: number, lang: 'pl' | 'en'): string {
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} ${lang === 'pl' ? 'godz.' : 'h'} ${r} min` : `${h} ${lang === 'pl' ? 'godz.' : 'h'}`;
}

// ── Stat tile ───────────────────────────────────────────────────────────────
export function StatTile({ label, value, sub, change, changeLabel }: { label: string; value: string; sub?: string; change?: number | null; changeLabel?: string }) {
  const Icon = change == null || change === 0 ? Minus : change > 0 ? TrendingUp : TrendingDown;
  return (
    <div className="card flex flex-col gap-1 p-4">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-subtle)]">{label}</div>
      <div className="font-display text-2xl font-bold tabular-nums leading-tight sm:text-3xl">{value}</div>
      {change !== undefined && (
        <div className="flex items-center gap-1 text-xs text-[var(--fg-muted)]" title={changeLabel}>
          <Icon className={cn('h-3.5 w-3.5', change != null && change > 0 && 'accent-text')} />
          <span className="tabular-nums">{change == null ? '—' : `${change > 0 ? '+' : ''}${change}%`}</span>
          {changeLabel && <span className="truncate">{changeLabel}</span>}
        </div>
      )}
      {sub && <div className="text-xs text-[var(--fg-muted)]">{sub}</div>}
    </div>
  );
}

// ── Single-series bar chart with hover tooltip ──────────────────────────────
export interface Bar { key: string; label: string; value: number; tooltip: string; highlight?: boolean; onClick?: () => void }

export function BarChart({ bars, height = 160, axisEvery = 1, ariaLabel, formatValue }: { bars: Bar[]; height?: number; axisEvery?: number; ariaLabel: string; formatValue: (v: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...bars.map((b) => b.value));
  const gap = bars.length > 40 ? 1 : 2;
  return (
    <div className="relative" role="img" aria-label={ariaLabel}>
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center gap-2 text-[10px] text-[var(--fg-subtle)]">
        <span className="tabular-nums">{formatValue(max)}</span>
        <span className="h-px flex-1 border-t border-dashed border-[var(--border)]" />
      </div>
      <div className="flex items-end pt-4" style={{ height: height + 16, gap }} onMouseLeave={() => setHover(null)}>
        {bars.map((b, i) => {
          const h = b.value > 0 ? Math.max(3, (b.value / max) * height) : 2;
          return (
            <button
              key={b.key}
              type="button"
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onClick={b.onClick}
              aria-label={b.tooltip}
              className={cn('group relative flex h-full flex-1 items-end', !b.onClick && 'cursor-default')}
            >
              <span
                className={cn(
                  'block w-full rounded-t-[4px] transition-colors',
                  b.value <= 0 ? 'bg-[var(--surface-hover)]' : b.highlight || hover === i ? 'bg-[var(--accent)]' : 'bg-[color-mix(in_srgb,var(--accent)_55%,transparent)]',
                )}
                style={{ height: h }}
              />
            </button>
          );
        })}
      </div>
      {hover !== null && bars[hover] && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--bg-elev)] px-2.5 py-1.5 text-xs shadow-[var(--shadow)]"
          style={{ left: `${((hover + 0.5) / bars.length) * 100}%`, top: 0 }}
        >
          {bars[hover].tooltip}
        </div>
      )}
      <div className="mt-1.5 flex text-[10px] text-[var(--fg-subtle)]" style={{ gap }}>
        {bars.map((b, i) => (
          <span key={b.key} className="flex-1 truncate text-center">{i % axisEvery === 0 ? b.label : ''}</span>
        ))}
      </div>
    </div>
  );
}

// ── Calendar heatmap (GitHub-style, weeks as columns, Monday first) ─────────
export interface HeatCell { date: string; minutes: number; inRange: boolean }

export function Heatmap({ weeks, weekdayLabels, monthLabel, cellTooltip, selected, onSelect, lessLabel, moreLabel }: {
  weeks: HeatCell[][]; weekdayLabels: string[]; monthLabel: (date: string) => string; cellTooltip: (c: HeatCell) => string;
  selected?: string | null; onSelect?: (date: string) => void; lessLabel: string; moreLabel: string;
}) {
  const [hover, setHover] = useState<{ c: HeatCell; x: number; y: number } | null>(null);
  const levels = useMemo(() => {
    const values = weeks.flat().filter((c) => c.minutes > 0).map((c) => c.minutes).sort((a, b) => a - b);
    const q = (p: number) => values[Math.min(values.length - 1, Math.floor(p * values.length))] ?? 0;
    return [q(0.25), q(0.5), q(0.8)];
  }, [weeks]);
  const level = (m: number) => (m <= 0 ? 0 : m <= levels[0] ? 1 : m <= levels[1] ? 2 : m <= levels[2] ? 3 : 4);
  const fill = ['var(--surface-hover)', 'color-mix(in srgb, var(--accent) 28%, var(--surface-2))', 'color-mix(in srgb, var(--accent) 50%, var(--surface-2))', 'color-mix(in srgb, var(--accent) 75%, var(--surface-2))', 'var(--accent)'];

  return (
    <div className="relative" onMouseLeave={() => setHover(null)}>
      <div className="no-scrollbar overflow-x-auto">
        <div className="inline-flex gap-[3px]">
          <div className="mr-1 flex flex-col gap-[3px] pt-5 text-[10px] text-[var(--fg-subtle)]">
            {weekdayLabels.map((l, i) => <span key={l} className="h-[13px] leading-[13px]">{i % 2 === 0 ? l : ''}</span>)}
          </div>
          {weeks.map((week, wi) => {
            const first = week[0];
            const showMonth = wi === 0 || (first && new Date(first.date).getDate() <= 7);
            return (
              <div key={wi} className="flex flex-col gap-[3px]">
                <span className="h-4 text-[10px] text-[var(--fg-subtle)]">{showMonth && first ? monthLabel(first.date) : ''}</span>
                {week.map((c) => (
                  <button
                    key={c.date}
                    type="button"
                    disabled={!c.inRange}
                    aria-label={cellTooltip(c)}
                    onClick={() => onSelect?.(c.date)}
                    onMouseEnter={(e) => {
                      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                      const host = (e.currentTarget as HTMLElement).closest('.relative')!.getBoundingClientRect();
                      setHover({ c, x: r.left - host.left + r.width / 2, y: r.top - host.top });
                    }}
                    className={cn('h-[13px] w-[13px] rounded-[3px] transition-transform hover:scale-125', !c.inRange && 'invisible', selected === c.date && 'ring-2 ring-[var(--fg)] ring-offset-1 ring-offset-[var(--surface)]')}
                    style={{ background: fill[level(c.minutes)] }}
                  />
                ))}
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-2 flex items-center justify-end gap-1.5 text-[10px] text-[var(--fg-subtle)]">
        {lessLabel}
        {fill.map((f, i) => <span key={i} className="h-[11px] w-[11px] rounded-[3px]" style={{ background: f }} />)}
        {moreLabel}
      </div>
      {hover && (
        <div className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--bg-elev)] px-2.5 py-1.5 text-xs shadow-[var(--shadow)]" style={{ left: hover.x, top: hover.y - 6 }}>
          {cellTooltip(hover.c)}
        </div>
      )}
    </div>
  );
}

// ── Ranked list with proportional minute bars ───────────────────────────────
export interface RankItem { key: string; title: string; subtitle?: string; artwork?: string; round?: boolean; minutes: number; meta?: string; href?: string; onPlay?: () => void; extra?: React.ReactNode }

export function RankList({ items, valueLabel, emptyText }: { items: RankItem[]; valueLabel: (m: number) => string; emptyText?: string }) {
  const max = Math.max(1, ...items.map((i) => i.minutes));
  if (!items.length) return <p className="py-6 text-center text-sm text-[var(--fg-muted)]">{emptyText}</p>;
  return (
    <ol className="space-y-1">
      {items.map((it, i) => {
        const body = (
          <>
            <span className={cn('w-6 shrink-0 text-right font-display text-lg font-bold tabular-nums', i === 0 ? 'accent-text' : 'text-[var(--fg-subtle)]')}>{i + 1}</span>
            <Artwork src={it.artwork} size={120} className="h-11 w-11" rounded={it.round ? 'rounded-full' : 'rounded-md'} kind={it.round ? 'artist' : 'track'} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate font-medium">{it.title}</span>
                <span className="shrink-0 text-xs tabular-nums text-[var(--fg-muted)]">{valueLabel(it.minutes)}</span>
              </div>
              {it.subtitle && <div className="truncate text-xs text-[var(--fg-muted)]">{it.subtitle}</div>}
              <div className="mt-1 flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-hover)]">
                  <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.max(2, (it.minutes / max) * 100)}%`, opacity: 1 - i * 0.06 }} />
                </div>
                {it.meta && <span className="shrink-0 text-[11px] tabular-nums text-[var(--fg-subtle)]">{it.meta}</span>}
              </div>
            </div>
          </>
        );
        return (
          <li key={it.key} className="group">
            <div className="flex items-center gap-3 rounded-lg p-1.5 transition-colors hover:bg-[var(--surface-hover)]">
              {it.href ? <Link to={it.href} className="flex min-w-0 flex-1 items-center gap-3">{body}</Link> : <div className="flex min-w-0 flex-1 items-center gap-3">{body}</div>}
              {it.onPlay && (
                <button onClick={it.onPlay} aria-label="Play" className="btn-accent flex h-8 w-8 shrink-0 items-center justify-center opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100">
                  <Play className="ml-0.5 h-3.5 w-3.5" fill="currentColor" />
                </button>
              )}
            </div>
            {it.extra}
          </li>
        );
      })}
    </ol>
  );
}

export function Section({ title, action, children, className }: { title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('card p-5', className)}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
