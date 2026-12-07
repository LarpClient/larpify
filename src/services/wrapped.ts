import type { HistoryEntry } from '@/core/types';
import { computePeriod, firstPlays, type PeriodStats } from '@/services/stats';
import { useLibrary } from '@/stores/library';
import { useNotifications, type WrappedRequest } from '@/stores/notifications';
import { useSettings } from '@/stores/settings';
import { translate } from '@/i18n';

export function formatWrappedLabel(req: Pick<WrappedRequest, 'period' | 'year' | 'month'>, lang: 'pl' | 'en'): string {
  const loc = lang === 'pl' ? 'pl-PL' : 'en-GB';
  if (req.period === 'year') return String(req.year);
  const d = new Date(req.year, req.month ?? 0, 1);
  const s = new Intl.DateTimeFormat(loc, { month: 'long', year: 'numeric' }).format(d);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function wrappedBounds(req: Pick<WrappedRequest, 'period' | 'year' | 'month'>): { start: Date; end: Date } {
  if (req.period === 'year') {
    return {
      start: new Date(req.year, 0, 1),
      end: new Date(req.year + 1, 0, 1),
    };
  }
  const m = req.month ?? 0;
  return {
    start: new Date(req.year, m, 1),
    end: new Date(req.year, m + 1, 1),
  };
}

export function computeWrappedStats(history: HistoryEntry[], req: WrappedRequest): PeriodStats {
  const first = firstPlays(history);
  const { start, end } = wrappedBounds(req);
  const stats = computePeriod(history, start, end, first);
  if (stats.plays > 0 || !req.isPreview || !history.length) return stats;

  // In Developer Preview, if the requested month/year has no plays yet, fall back to full history
  // so the user can always preview the full Wrapped experience with their real tracks!
  const oldest = history.reduce((min, h) => Math.min(min, new Date(h.playedAt).getTime()), Date.now());
  return computePeriod(history, new Date(oldest - 1000), new Date(Date.now() + 86_400_000), first);
}

export function detectListenerPersona(stats: PeriodStats, lang: 'pl' | 'en'): { title: string; subtitle: string } {
  const peakHour = stats.hourly.indexOf(Math.max(...stats.hourly));
  const topArtistShare = stats.totalMs > 0 && stats.topArtists[0] ? stats.topArtists[0].ms / stats.totalMs : 0;

  if (peakHour >= 22 || peakHour <= 4) {
    return lang === 'pl'
      ? { title: 'Nocny Marek', subtitle: 'Twoje najlepsze sesje zaczynają się po zmroku.' }
      : { title: 'Night Owl', subtitle: 'Your best listening sessions happen after dark.' };
  }
  if (topArtistShare >= 0.35 && stats.topArtists[0]) {
    return lang === 'pl'
      ? { title: 'Wierny Fan', subtitle: `${stats.topArtists[0].artist.name} zdominował(a) Twoje głośniki.` }
      : { title: 'Devoted Fan', subtitle: `${stats.topArtists[0].artist.name} completely owned your speakers.` };
  }
  if (stats.newArtists.length >= 8) {
    return lang === 'pl'
      ? { title: 'Odkrywca Brzmień', subtitle: `Odkryłeś aż ${stats.newArtists.length} nowych wykonawców!` }
      : { title: 'Sound Explorer', subtitle: `You discovered ${stats.newArtists.length} brand-new artists!` };
  }
  if (peakHour >= 6 && peakHour <= 11) {
    return lang === 'pl'
      ? { title: 'Poranny Rytm', subtitle: 'Zaczynasz dzień od dobrej muzyki.' }
      : { title: 'Morning Groover', subtitle: 'You kickstart your mornings with great music.' };
  }
  return lang === 'pl'
    ? { title: 'Muzyczny Maratończyk', subtitle: 'Muzyka towarzyszy Ci przez cały dzień.' }
    : { title: 'Music Marathoner', subtitle: 'Music stays with you all day long.' };
}

/**
 * Checks whether a new Monthly Wrapped (1st of month) or Yearly Wrapped (Jan 1)
 * is ready. Pushes persistent notifications into the Bell and auto-opens once
 * on the 1st day of the new month / year.
 */
export function checkWrappedTriggers(now = new Date()): void {
  const history = useLibrary.getState().history;
  if (!history.length) return;
  const lang = useSettings.getState().language;
  const notif = useNotifications.getState();

  // 1. Yearly Wrapped (for previous calendar year)
  const prevYear = now.getFullYear() - 1;
  const yearReq: WrappedRequest = {
    period: 'year',
    year: prevYear,
    label: formatWrappedLabel({ period: 'year', year: prevYear }, lang),
  };
  const yearBounds = wrappedBounds(yearReq);
  const yearStats = computePeriod(history, yearBounds.start, yearBounds.end);
  if (yearStats.plays > 0) {
    const yearKey = `year:${prevYear}`;
    notif.push({
      id: `wrapped:${yearKey}`,
      kind: 'wrapped',
      title: translate(lang, 'wrapped.notifYearTitle', { year: prevYear }),
      body: translate(lang, 'wrapped.notifBody', {
        minutes: Math.round(yearStats.totalMs / 60_000),
        artist: yearStats.topArtists[0]?.artist.name ?? 'Larpify',
      }),
      wrapped: yearReq,
    });
    if (now.getMonth() === 0 && now.getDate() === 1 && !notif.hasSeenWrapped(yearKey)) {
      notif.markWrappedSeen(yearKey);
      notif.openWrapped(yearReq);
      return;
    }
  }

  // 2. Monthly Wrapped (for previous calendar month)
  const prevMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const pmYear = prevMonthDate.getFullYear();
  const pmMonth = prevMonthDate.getMonth();
  const monthReq: WrappedRequest = {
    period: 'month',
    year: pmYear,
    month: pmMonth,
    label: formatWrappedLabel({ period: 'month', year: pmYear, month: pmMonth }, lang),
  };
  const monthBounds = wrappedBounds(monthReq);
  const monthStats = computePeriod(history, monthBounds.start, monthBounds.end);
  if (monthStats.plays > 0) {
    const monthKey = `month:${pmYear}-${String(pmMonth + 1).padStart(2, '0')}`;
    notif.push({
      id: `wrapped:${monthKey}`,
      kind: 'wrapped',
      title: translate(lang, 'wrapped.notifMonthTitle', { period: monthReq.label }),
      body: translate(lang, 'wrapped.notifBody', {
        minutes: Math.round(monthStats.totalMs / 60_000),
        artist: monthStats.topArtists[0]?.artist.name ?? 'Larpify',
      }),
      wrapped: monthReq,
    });
    if (now.getDate() === 1 && !notif.hasSeenWrapped(monthKey)) {
      notif.markWrappedSeen(monthKey);
      notif.openWrapped(monthReq);
    }
  }
}
