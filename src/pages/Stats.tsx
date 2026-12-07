import { useSearchParams } from 'react-router-dom';
import { BarChart3, LayoutDashboard, CalendarRange, Users, CalendarDays } from 'lucide-react';
import { useT } from '@/i18n';
import { useLibrary } from '@/stores/library';
import { useSettings } from '@/stores/settings';
import { EmptyState } from '@/components/States';
import { Overview } from './stats/Overview';
import { ArtistsTab } from './stats/Artists';
import { DaysTab } from './stats/Days';
import { RecapsTab } from './stats/Recaps';
import type { RangeId } from './stats/common';

type Tab = 'overview' | 'recaps' | 'artists' | 'days';

export default function StatsPage() {
  const t = useT();
  const lang = useSettings((s) => s.language);
  const history = useLibrary((s) => s.history);
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'overview';
  const range = (params.get('range') as RangeId) || '30';
  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) next.set(k, v);
    setParams(next, { replace: true });
  };

  if (!history.length) {
    return (
      <div className="p-6">
        <h1 className="font-display text-3xl font-bold">{t('stats.title')}</h1>
        <EmptyState icon={BarChart3} text={t('stats.empty')} />
      </div>
    );
  }

  const tabs: Array<{ id: Tab; label: string; icon: typeof BarChart3 }> = [
    { id: 'overview', label: t('st.tab.overview'), icon: LayoutDashboard },
    { id: 'recaps', label: t('st.tab.recaps'), icon: CalendarRange },
    { id: 'artists', label: t('st.tab.artists'), icon: Users },
    { id: 'days', label: t('st.tab.days'), icon: CalendarDays },
  ];
  const showRange = tab === 'overview' || tab === 'artists';

  return (
    <div className="space-y-6 px-4 pb-10 pt-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-3xl font-bold">{t('stats.title')}</h1>
        {showRange && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Range">
            {(['7', '30', '365', 'all'] as RangeId[]).map((r) => (
              <button key={r} data-active={range === r} onClick={() => set({ range: r })} className="chip">{t(`st.range.${r}` as 'st.range.7')}</button>
            ))}
          </div>
        )}
      </div>
      <div className="no-scrollbar flex gap-1 overflow-x-auto border-b border-[var(--border)]" role="tablist">
        {tabs.map((tb) => (
          <button
            key={tb.id}
            role="tab"
            aria-selected={tab === tb.id}
            onClick={() => set({ tab: tb.id })}
            className={`-mb-px flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors ${tab === tb.id ? 'border-[var(--accent)] text-[var(--fg)]' : 'border-transparent text-[var(--fg-muted)] hover:text-[var(--fg)]'}`}
          >
            <tb.icon className="h-4 w-4" /> {tb.label}
          </button>
        ))}
      </div>
      {tab === 'overview' && <Overview history={history} range={range} lang={lang} onShowArtists={() => set({ tab: 'artists' })} />}
      {tab === 'recaps' && <RecapsTab history={history} lang={lang} />}
      {tab === 'artists' && <ArtistsTab history={history} range={range} lang={lang} />}
      {tab === 'days' && <DaysTab history={history} lang={lang} />}
    </div>
  );
}
