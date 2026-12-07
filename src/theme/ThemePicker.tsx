import { Check } from 'lucide-react';
import { THEMES, type ThemeDef } from './themes';
import { useSettings } from '@/stores/settings';
import { cn } from '@/lib/utils';

/** Grid of theme cards, each with a miniature mock-up drawn from its palette. */
export function ThemePicker() {
  const current = useSettings((s) => s.colorTheme);
  const lang = useSettings((s) => s.language);
  const set = useSettings((s) => s.set);
  const groups: Array<{ id: 'larpify' | 'community'; label: string; hint?: string }> = [
    { id: 'larpify', label: 'Larpify' },
    {
      id: 'community',
      label: lang === 'pl' ? 'Społeczność · Spicetify' : 'Community · Spicetify',
      hint: lang === 'pl' ? 'Kolory i wygląd popularnych motywów Spicetify.' : 'Colours and look of popular Spicetify themes.',
    },
  ];
  return (
    <div className="py-2">
      {groups.map((g) => (
        <div key={g.id} className="pt-2">
          <div className="flex items-baseline gap-2 px-0.5">
            <span className="text-xs font-bold uppercase tracking-wider text-[var(--fg-subtle)]">{g.label}</span>
            {g.hint && <span className="text-xs text-[var(--fg-subtle)]">{g.hint}</span>}
          </div>
          <ThemeGrid themes={THEMES.filter((th) => (th.group ?? 'larpify') === g.id)} current={current} lang={lang} onPick={(id) => set({ colorTheme: id })} />
        </div>
      ))}
    </div>
  );
}

function ThemeGrid({ themes, current, lang, onPick }: { themes: ThemeDef[]; current: string; lang: 'pl' | 'en'; onPick: (id: ThemeDef['id']) => void }) {
  return (
    <div className="grid grid-cols-1 gap-3 py-3 sm:grid-cols-2 lg:grid-cols-3">
      {themes.map((th) => {
        const active = th.id === current;
        return (
          <button
            key={th.id}
            onClick={() => onPick(th.id)}
            aria-pressed={active}
            className={cn(
              'group overflow-hidden rounded-xl border text-left transition-all hover:-translate-y-0.5',
              active ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/40' : 'border-[var(--border)] hover:border-[var(--fg-subtle)]',
            )}
          >
            <ThemePreview theme={th} />
            <div className="flex items-start justify-between gap-2 p-3">
              <div>
                <div className="flex flex-wrap items-center gap-1.5 font-semibold">
                  {th.name}
                  {th.light && <span className="rounded-full bg-[var(--surface-2)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--fg-muted)]">{lang === 'pl' ? 'jasny + ciemny' : 'light + dark'}</span>}
                  {th.dynamic && <span className="rounded-full bg-[var(--surface-2)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--fg-muted)]">{lang === 'pl' ? 'z okładki' : 'from artwork'}</span>}
                </div>
                <div className="text-xs text-[var(--fg-muted)]">{th.description[lang]}</div>
                {th.credit && <div className="mt-1 text-[10px] text-[var(--fg-subtle)]">{th.credit}</div>}
              </div>
              {active && <span className="rounded-full bg-[var(--accent)] p-1 text-[var(--accent-fg)]"><Check className="h-3 w-3" /></span>}
            </div>
          </button>
        );
      })}
    </div>
  );
}

function ThemePreview({ theme }: { theme: ThemeDef }) {
  const t = theme.dark;
  const covers = [t.liked[0], t.accent, t.liked[1], t.accentStrong];
  return (
    <div className="relative h-28 overflow-hidden" style={{ background: t.bg }}>
      {theme.artBackdrop && (
        <div
          className="absolute inset-0"
          style={{ background: 'radial-gradient(70% 90% at 15% 20%, #ff7a59aa, transparent 60%), radial-gradient(70% 90% at 85% 80%, #6c7bffaa, transparent 60%), radial-gradient(60% 60% at 60% 30%, #ffd16677, transparent 60%)', filter: 'blur(6px)' }}
        />
      )}
      {theme.starfield && (
        <div
          className="absolute inset-0"
          style={{
            backgroundImage:
              'radial-gradient(1px 1px at 12% 20%, #fff, transparent), radial-gradient(1px 1px at 30% 70%, #cbbcff, transparent), radial-gradient(1.5px 1.5px at 55% 30%, #fff, transparent), radial-gradient(1px 1px at 72% 80%, #fff, transparent), radial-gradient(1px 1px at 88% 15%, #b9a2ff, transparent), radial-gradient(1px 1px at 40% 45%, #fff, transparent), radial-gradient(1px 1px at 65% 55%, #fff, transparent), radial-gradient(60% 60% at 80% 10%, rgba(110,70,255,.35), transparent)',
          }}
        />
      )}
      <div className="absolute inset-1.5 flex gap-1.5">
        <div className="flex w-1/4 flex-col gap-1 rounded-md p-1.5" style={{ background: t.sidebar ?? t.surface }}>
          <div className="h-1.5 w-3/4 rounded-full" style={{ background: t.sidebar ? t.sidebarFg : t.logoAccent }} />
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-1 rounded-full" style={{ background: t.sidebarFgMuted ?? t.fgSubtle, width: `${70 - i * 12}%`, opacity: 0.7 }} />
          ))}
          <div className="mt-auto h-3 w-3 rounded" style={{ background: `linear-gradient(135deg, ${t.liked[0]}, ${t.liked[2]})` }} />
        </div>
        <div className="flex flex-1 flex-col gap-1.5 rounded-md p-1.5" style={{ background: t.surface }}>
          <div className="h-2 w-1/2 rounded-full" style={{ background: t.fg }} />
          <div className="grid flex-1 grid-cols-4 gap-1">
            {covers.map((c, i) => (
              <div key={i} className="rounded" style={{ background: `linear-gradient(160deg, ${c}, ${t.surface2})` }} />
            ))}
          </div>
          <div className="flex items-center gap-1">
            <div className="h-2.5 w-2.5 rounded-full" style={{ background: t.accent }} />
            <div className="h-1 flex-1 rounded-full" style={{ background: t.surfaceHover }}>
              <div className="h-1 w-2/5 rounded-full" style={{ background: t.accent }} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
