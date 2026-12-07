import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useLibrary } from '@/stores/library';
import { useSettings } from '@/stores/settings';
import { useT } from '@/i18n';
import { computePeriod, periodBounds } from '@/services/stats';
import { Artwork } from '../Artwork';
import { formatMinutes } from './Charts';

const EMPTY_FIRST_PLAYS = new Map<string, number>();

/** Small "your week so far" teaser on the Home page, linking to the recap. */
export function WeekCard() {
  const t = useT();
  const lang = useSettings((s) => s.language);
  const history = useLibrary((s) => s.history);
  const week = useMemo(() => {
    const { start, end } = periodBounds('week', 0);
    return computePeriod(history, start, end, EMPTY_FIRST_PLAYS);
  }, [history]);
  if (!week.plays) return null;
  const top = week.topArtists[0];
  return (
    <Link to="/stats?tab=recaps" className="card group relative flex items-center gap-4 overflow-hidden p-4 transition-colors hover:bg-[var(--surface-hover)]">
      <div className="flex -space-x-3">
        {week.topArtists.slice(0, 3).map((a) => (
          <Artwork key={a.key} src={a.artwork} size={120} kind="artist" rounded="rounded-full" className="h-12 w-12 ring-2 ring-[var(--surface)]" />
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-xs font-semibold uppercase tracking-wider text-[var(--fg-subtle)]">{t('st.homeCard')}</div>
        <div className="truncate font-semibold">{t('st.homeCardSub', { time: formatMinutes(week.totalMs / 60000, lang), artist: top?.artist.name ?? '—' })}</div>
      </div>
      <span className="flex items-center gap-1 text-sm font-semibold accent-text">{t('st.openRecap')} <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" /></span>
    </Link>
  );
}
