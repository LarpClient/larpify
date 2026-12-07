import { useMemo } from 'react';
import { History as HistoryIcon, Trash2 } from 'lucide-react';
import { useT } from '@/i18n';
import { useLibrary } from '@/stores/library';
import { useSettings } from '@/stores/settings';
import { TrackList } from '@/components/TrackRow';
import { EmptyState } from '@/components/States';

export default function HistoryPage() {
  const t = useT();
  const lang = useSettings((s) => s.language);
  const history = useLibrary((s) => s.history);
  const clearHistory = useLibrary((s) => s.clearHistory);
  const fmt = useMemo(
    () => new Intl.DateTimeFormat(lang === 'pl' ? 'pl-PL' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }),
    [lang],
  );
  const tracks = useMemo(() => history.slice(0, 500).map((h) => h.track), [history]);
  return (
    <div className="px-2 pb-10 pt-6 sm:px-4">
      <div className="mb-4 flex items-center justify-between px-2">
        <h1 className="font-display text-3xl font-bold">{t('history.title')}</h1>
        {history.length > 0 && (
          <button onClick={() => window.confirm(t('history.clear') + '?') && clearHistory()} className="btn-ghost flex items-center gap-2 px-3 py-1.5 text-sm">
            <Trash2 className="h-4 w-4" /> {t('history.clear')}
          </button>
        )}
      </div>
      {tracks.length ? (
        <TrackList tracks={tracks} contextLabel={t('history.title')} metaFor={(_, i) => fmt.format(new Date(history[i].playedAt))} />
      ) : (
        <EmptyState icon={HistoryIcon} text={t('history.empty')} />
      )}
    </div>
  );
}
