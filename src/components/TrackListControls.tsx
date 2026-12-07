import { Search, X, ArrowUpDown } from 'lucide-react';
import type { TrackSort } from '@/lib/listFilter';
import { useT } from '@/i18n';

export function TrackListControls({
  query, onQuery, sort, onSort, count, total,
}: { query: string; onQuery: (q: string) => void; sort: TrackSort; onSort: (s: TrackSort) => void; count: number; total: number }) {
  const t = useT();
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2 px-2">
      <div className="relative min-w-48 flex-1 sm:max-w-xs">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--fg-subtle)]" />
        <input
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && onQuery('')}
          placeholder={t('list.filter')}
          aria-label={t('list.filter')}
          className="input !rounded-full !py-1.5 !pl-9 !pr-8 text-sm"
        />
        {query && (
          <button onClick={() => onQuery('')} aria-label={t('search.clear')} className="btn-ghost absolute right-1.5 top-1/2 -translate-y-1/2 p-1">
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <label className="flex items-center gap-1.5 text-sm text-[var(--fg-muted)]">
        <ArrowUpDown className="h-4 w-4" />
        <span className="sr-only">{t('list.sort')}</span>
        <select value={sort} onChange={(e) => onSort(e.target.value as TrackSort)} className="input !w-auto !rounded-full !py-1.5 text-sm" aria-label={t('list.sort')}>
          <option value="custom">{t('list.sort.custom')}</option>
          <option value="title">{t('list.sort.title')}</option>
          <option value="artist">{t('list.sort.artist')}</option>
          <option value="duration">{t('list.sort.duration')}</option>
        </select>
      </label>
      {query && <span className="text-xs text-[var(--fg-subtle)]">{t('list.count', { n: count, total })}</span>}
    </div>
  );
}
