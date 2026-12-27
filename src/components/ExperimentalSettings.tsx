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
      {look === 'fala' && (
        <>
          <rect x="62" y="10" width="36" height="36" rx="7" fill="#7a4aa0" />
          <path d="M52 54h56M66 62h28" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity=".7" />
          <path d="M0 74C18 62 30 66 48 78S80 90 100 80 134 66 160 76V100H0Z" fill="#8b3fc4" opacity=".55" />
          <path d="M0 82C20 70 34 76 52 86S84 94 104 86 136 74 160 84V100H0Z" fill="#a23fd0" />
        </>
      )}
      {look === 'tekst' && (
        <>
          {[14, 30, 46, 62].map((y, i) => <rect key={y} x="14" y={y} width={[80, 110, 92, 70][i]} height="9" rx="4" fill="#fff" opacity={i === 1 ? 1 : 0.3} />)}
          <rect y="80" width="160" height="20" fill="#000" opacity=".4" />
          <rect x="10" y="83" width="14" height="14" rx="3" fill="#7a4aa0" />
          <circle cx="80" cy="90" r="6" fill="#fff" />
        </>
      )}
      {look === 'okladki' && (
        <>
          <rect x="14" y="24" width="34" height="34" rx="5" fill="#6b3f98" opacity=".5" />
          <rect x="112" y="24" width="34" height="34" rx="5" fill="#c96a86" opacity=".5" />
          <rect x="54" y="12" width="52" height="52" rx="7" fill="#e8808f" />
          <path d="M56 76h48M66 88h28" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity=".6" />
        </>
      )}
      {look === 'linie' && (
        <>
          {[0, 4, 8, 12, 16].map((d) => <path key={d} d={`M0 ${40 + d}C30 ${20 + d} 50 ${66 - d} 80 ${44 + d}S130 ${22 + d} 160 ${42 + d}`} fill="none" stroke="#b56cf0" strokeWidth="1.4" opacity={1 - d / 22} />)}
          <rect x="62" y="16" width="36" height="36" rx="7" fill="#7a4aa0" />
          <path d="M52 78h56M66 88h28" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity=".7" />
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

/** A thumbnail of each whole interface. */
function UiPreview({ style }: { style: SettingsState['uiStyle'] }) {
  return (
    <svg viewBox="0 0 160 100" className="block w-full rounded-xl" aria-hidden="true">
      <rect width="160" height="100" fill="#12101a" />
      {style === 'nowy' && (
        <>
          <rect width="160" height="54" fill="#6b3f7a" opacity=".55" />
          {[14, 26, 44, 56, 68].map((y) => <rect key={y} x="7" y={y} width="9" height="9" rx="3" fill="#fff" opacity=".35" />)}
          <rect x="24" y="12" width="36" height="36" rx="7" fill="#e8808f" />
          <rect x="68" y="17" width="72" height="9" rx="4" fill="#fff" />
          <rect x="68" y="30" width="40" height="4" rx="2" fill="#fff" opacity=".5" />
          <rect x="68" y="39" width="22" height="9" rx="4.5" fill="#fff" />
          {[24, 52, 80, 108, 136].map((x) => <rect key={x} x={x} y="55" width="21" height="21" rx="5" fill="#a987f5" opacity=".7" />)}
          <rect x="24" y="83" width="129" height="12" rx="6" fill="#fff" opacity=".16" />
        </>
      )}
      {style === 'fala' && (
        <>
          <rect x="5" y="6" width="34" height="88" rx="5" fill="#fff" opacity=".07" />
          {[16, 28, 40, 52, 64].map((y) => <rect key={y} x="10" y={y} width="9" height="9" rx="3" fill="#fff" opacity=".35" />)}
          {[46, 84, 122].map((x) => <rect key={x} x={x} y="12" width="33" height="9" rx="2" fill="#fff" opacity=".18" />)}
          {[46, 74, 102, 130].map((x) => <rect key={x} x={x} y="28" width="25" height="25" rx="5" fill="#e8808f" opacity=".75" />)}
          <path d="M42 68C56 58 68 64 84 74S112 82 128 72 148 62 160 68V100H42Z" fill="#8b3fc4" opacity=".55" />
          <path d="M42 76C58 66 70 72 86 80S114 88 130 80 150 70 160 76V100H42Z" fill="#a23fd0" />
          <rect x="62" y="88" width="76" height="4" rx="2" fill="#fff" opacity=".6" />
        </>
      )}
      {style === 'winyl' && (
        <>
          <rect x="5" y="6" width="32" height="70" rx="5" fill="#fff" opacity=".07" />
          <rect x="41" y="6" width="62" height="70" rx="5" fill="#fff" opacity=".09" />
          <circle cx="136" cy="34" r="20" fill="#0b0a10" stroke="#fff" strokeOpacity=".2" />
          <circle cx="136" cy="34" r="7" fill="#e8808f" />
          <rect x="108" y="14" width="34" height="40" rx="4" fill="#6b3f98" />
          <rect x="112" y="62" width="40" height="5" rx="2" fill="#fff" opacity=".5" />
          <rect x="5" y="81" width="150" height="14" rx="3" fill="#fff" opacity=".1" />
        </>
      )}
      {style === 'classic' && (
        <>
          <rect x="5" y="6" width="32" height="70" rx="5" fill="#fff" opacity=".07" />
          <rect x="41" y="6" width="80" height="70" rx="5" fill="#fff" opacity=".09" />
          <rect x="125" y="6" width="30" height="70" rx="5" fill="#fff" opacity=".07" />
          {[48, 86].flatMap((x) => [24, 38].map((y) => <rect key={`${x}-${y}`} x={x} y={y} width="30" height="10" rx="2" fill="#fff" opacity=".18" />))}
          <rect x="47" y="13" width="34" height="5" rx="2" fill="#fff" opacity=".6" />
          <rect x="5" y="81" width="150" height="14" rx="3" fill="#fff" opacity=".1" />
        </>
      )}
    </svg>
  );
}

const STYLES = [
  ['classic', 'exp.off', 'exp.offHint'],
  ['winyl', 'exp.uiWinyl', 'exp.uiWinylHint'],
  ['nowy', 'exp.uiNew', 'exp.uiNewHint'],
  ['fala', 'exp.uiWave', 'exp.uiWaveHint'],
] as const;

function InterfaceChoice() {
  const t = useT();
  const style = useSettings((s) => s.uiStyle);
  const set = useSettings((s) => s.set);
  return (
    <section className="card px-5 py-4">
      <h2 className="font-display text-lg font-bold">{t('exp.ui')}</h2>
      <p className="mt-1 text-sm text-[var(--fg-muted)]">{t('exp.uiNote')}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" role="radiogroup" aria-label={t('exp.ui')}>
        {STYLES.map(([id, name, hint]) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={style === id}
            onClick={() => set({ uiStyle: id })}
            className={cn('rounded-2xl border-2 p-2 text-left transition-colors', style === id ? 'border-[var(--accent)] bg-[var(--surface-2)]' : 'border-transparent hover:bg-[var(--surface-hover)]')}
          >
            <UiPreview style={id} />
            <div className="mt-2 px-1 font-semibold">{t(name)}</div>
            <div className="px-1 pb-1 text-xs text-[var(--fg-muted)]">{t(hint)}</div>
          </button>
        ))}
      </div>
    </section>
  );
}

export function ExperimentalSettings() {
  const t = useT();
  const look = useSettings((s) => s.experimentalLook);
  const set = useSettings((s) => s.set);

  return (
    <>
    <InterfaceChoice />
    <section className="card px-5 py-4">
      <h2 className="font-display text-lg font-bold">{t('exp.title')}</h2>
      <p className="mt-1 text-sm text-[var(--fg-muted)]">{t('exp.note')}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" role="radiogroup" aria-label={t('exp.title')}>
        {(['off', 'scena', 'winyl', 'fala', 'tekst', 'okladki', 'linie'] as const).map((id) => (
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
    </>
  );
}
