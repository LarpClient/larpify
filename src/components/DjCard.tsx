import { Disc3, Play } from 'lucide-react';
import { startDj, useDj } from '@/dj/dj';
import { useT } from '@/i18n';

export function DjCard() {
  const t = useT();
  const active = useDj((s) => s.active);
  return (
    <div className="relative flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl bg-[var(--surface-2)] p-4">
      <Disc3 className={`h-10 w-10 shrink-0 text-[var(--accent)] ${active ? 'animate-spin [animation-duration:3s]' : ''}`} />
      <div className="min-w-0 flex-1">
        <div className="font-display text-lg font-bold">DJ</div>
        <p className="text-sm text-[var(--fg-muted)]">{active ? t('dj.playing') : t('dj.subtitle')}</p>
      </div>
      <button type="button" onClick={startDj} className="btn-accent flex w-full shrink-0 items-center justify-center gap-2 px-4 py-2 sm:w-auto text-sm font-semibold">
        <Play className="h-4 w-4" fill="currentColor" /> {t('dj.start')}
      </button>
    </div>
  );
}
