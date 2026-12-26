/** Settings > Experimental: things on trial, switched off until picked. */
import { Maximize2 } from 'lucide-react';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { useSettings, type SettingsState } from '@/stores/settings';
import { useUi } from '@/stores/ui';

type Look = SettingsState['experimentalLook'];

/** A thumbnail of each look, drawn rather than photographed. */
function Preview({ look }: { look: Look }) {
  return (
    <svg viewBox="0 0 160 100" className="block w-full rounded-xl" aria-hidden="true">
      <rect width="160" height="100" fill="#17122b" />
      {look === 'off' && (
        <>
          <rect x="16" y="20" width="56" height="56" rx="7" fill="#7a4aa0" />
          <rect x="86" y="14" width="60" height="72" rx="7" fill="#fff" opacity=".08" />
          <path d="M96 30h40M96 42h30M96 54h36" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity=".35" />
          <rect x="16" y="83" width="56" height="4" rx="2" fill="#fff" opacity=".5" />
        </>
      )}
      {look === 'scena' && (
        <>
          <rect width="160" height="66" fill="#5b3b8c" />
          <rect y="44" width="160" height="22" fill="#c96a86" opacity=".7" />
          <circle cx="116" cy="24" r="14" fill="#ffe9cc" />
          <path d="M8 76h70M30 82h44M96 76h52M12 89h50M84 91h60" stroke="#c79bff" strokeWidth="2.5" strokeLinecap="round" opacity=".45" />
          <rect x="12" y="50" width="86" height="11" rx="5" fill="#fff" />
          <circle cx="20" cy="71" r="6" fill="#fff" />
        </>
      )}
      {look === 'winyl' && (
        <>
          <circle cx="68" cy="48" r="32" fill="#0b0a10" />
          <circle cx="68" cy="48" r="23" fill="none" stroke="#fff" strokeWidth=".8" opacity=".18" />
          <circle cx="68" cy="48" r="11" fill="#e8808f" />
          <rect x="10" y="16" width="56" height="64" rx="5" fill="#6b3f98" />
          <path d="M106 28h40M106 40h28M106 58h36M106 68h36" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity=".45" />
          <path d="M96 6 92 38 84 52" fill="none" stroke="#c9c4d6" strokeWidth="3" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

export function ExperimentalSettings() {
  const t = useT();
  const look = useSettings((s) => s.experimentalLook);
  const set = useSettings((s) => s.set);

  return (
    <section className="card px-5 py-4">
      <h2 className="font-display text-lg font-bold">{t('exp.title')}</h2>
      <p className="mt-1 text-sm text-[var(--fg-muted)]">{t('exp.note')}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label={t('exp.title')}>
        {(['off', 'scena', 'winyl'] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={look === id}
            onClick={() => set({ experimentalLook: id })}
            className={cn('rounded-2xl border-2 p-2 text-left transition-colors', look === id ? 'border-[var(--accent)] bg-[var(--surface-2)]' : 'border-transparent hover:bg-[var(--surface-hover)]')}
          >
            <Preview look={id} />
            <div className="mt-2 px-1 font-semibold">{t(`exp.${id}` as const)}</div>
            <div className="px-1 pb-1 text-xs text-[var(--fg-muted)]">{t(`exp.${id}Hint` as const)}</div>
          </button>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => useUi.getState().setFullscreen(true)} className="btn-accent flex items-center gap-2 px-4 py-2 text-sm">
          <Maximize2 className="h-4 w-4" /> {t('exp.open')}
        </button>
        <p className="text-xs text-[var(--fg-muted)]">{t('exp.how')}</p>
      </div>
    </section>
  );
}
