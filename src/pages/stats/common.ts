import type { HistoryEntry } from '@/core/types';
import { dayKey, startOfDay, startOfWeek, type Granularity } from '@/services/stats';

export type RangeId = '7' | 'all';
const DAY = 86_400_000;

export interface RangeSpec { start: Date; end: Date; prevStart?: Date; prevEnd?: Date; gran: Granularity }

export interface SavedWeek {
  key: string; // YYYY-MM-DD (Monday)
  start: Date;
  end: Date;
  plays: number;
}

/** Returns all calendar weeks present in listening history (plus current week), newest first. */
export function savedWeeks(history: HistoryEntry[], now = new Date()): SavedWeek[] {
  const map = new Map<string, SavedWeek>();
  const curStart = startOfWeek(now);
  const curKey = dayKey(curStart);
  map.set(curKey, {
    key: curKey,
    start: curStart,
    end: new Date(curStart.getTime() + 7 * DAY),
    plays: 0,
  });

  for (const h of history) {
    const d = new Date(h.playedAt);
    if (Number.isNaN(d.getTime())) continue;
    const ws = startOfWeek(d);
    const k = dayKey(ws);
    const existing = map.get(k);
    if (existing) {
      existing.plays++;
    } else {
      map.set(k, {
        key: k,
        start: ws,
        end: new Date(ws.getTime() + 7 * DAY),
        plays: 1,
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => b.start.getTime() - a.start.getTime());
}

export function rangeSpec(id: RangeId, history: HistoryEntry[], weekKey?: string, now = new Date()): RangeSpec {
  if (id === '7') {
    const start = weekKey ? new Date(`${weekKey}T00:00:00`) : startOfWeek(now);
    const validStart = Number.isNaN(start.getTime()) ? startOfWeek(now) : start;
    const end = new Date(validStart.getTime() + 7 * DAY);
    return {
      start: validStart,
      end,
      prevStart: new Date(validStart.getTime() - 7 * DAY),
      prevEnd: validStart,
      gran: 'day',
    };
  }
  const end = new Date(startOfDay(now).getTime() + DAY);
  const first = history.reduce((min, h) => Math.min(min, new Date(h.playedAt).getTime()), Date.now());
  const start = startOfDay(new Date(first));
  const span = (end.getTime() - start.getTime()) / DAY;
  return { start, end, gran: span <= 35 ? 'day' : span <= 200 ? 'week' : 'month' };
}

export function formatWeekRange(start: Date, endExclusive: Date, lang: 'pl' | 'en'): string {
  const loc = lang === 'pl' ? 'pl-PL' : 'en-GB';
  const last = new Date(endExclusive.getTime() - DAY);
  const sameYear = start.getFullYear() === last.getFullYear();
  const fmtStart = new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
  const fmtEnd = new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'short', year: 'numeric' });
  return `${fmtStart.format(start)} – ${fmtEnd.format(last)}`;
}

export function locale(lang: 'pl' | 'en') {
  const loc = lang === 'pl' ? 'pl-PL' : 'en-GB';
  const monday = new Date(2026, 11, 7); // a Monday
  return {
    loc,
    num: new Intl.NumberFormat(loc),
    day: new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'short' }),
    dayLong: new Intl.DateTimeFormat(loc, { weekday: 'long', day: 'numeric', month: 'long' }),
    month: new Intl.DateTimeFormat(loc, { month: 'short' }),
    monthYear: new Intl.DateTimeFormat(loc, { month: 'long', year: 'numeric' }),
    time: new Intl.DateTimeFormat(loc, { hour: '2-digit', minute: '2-digit' }),
    weekdays: Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(loc, { weekday: 'short' }).format(new Date(monday.getTime() + i * DAY))),
    weekdaysLong: Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(loc, { weekday: 'long' }).format(new Date(monday.getTime() + i * DAY))),
  };
}
