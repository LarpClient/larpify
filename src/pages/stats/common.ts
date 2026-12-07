import type { HistoryEntry } from '@/core/types';
import { startOfDay, startOfMonth, type Granularity } from '@/services/stats';

export type RangeId = '7' | '30' | '365' | 'all';
const DAY = 86_400_000;

export interface RangeSpec { start: Date; end: Date; prevStart?: Date; prevEnd?: Date; gran: Granularity }

export function rangeSpec(id: RangeId, history: HistoryEntry[], now = new Date()): RangeSpec {
  const end = new Date(startOfDay(now).getTime() + DAY);
  if (id === '7' || id === '30') {
    const n = Number(id);
    const start = new Date(end.getTime() - n * DAY);
    return { start, end, prevStart: new Date(start.getTime() - n * DAY), prevEnd: start, gran: 'day' };
  }
  if (id === '365') {
    const start = new Date(startOfMonth(now));
    start.setMonth(start.getMonth() - 11);
    const prevStart = new Date(start);
    prevStart.setFullYear(prevStart.getFullYear() - 1);
    return { start, end, prevStart, prevEnd: start, gran: 'month' };
  }
  const first = history.reduce((min, h) => Math.min(min, new Date(h.playedAt).getTime()), Date.now());
  const start = startOfDay(new Date(first));
  const span = (end.getTime() - start.getTime()) / DAY;
  return { start, end, gran: span <= 35 ? 'day' : span <= 200 ? 'week' : 'month' };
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
