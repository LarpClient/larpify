import { Check } from 'lucide-react';
import { THEMES, type ThemeDef } from './themes';
import { useSettings } from '@/stores/settings';
import { cn } from '@/lib/utils';

/** Grid of theme cards, each with a miniature mock-up drawn from its palette. */
export function ThemePicker() {
  const current = useSettings((s) => s.colorTheme);
  const lang = useSettings((s) => s.language);
  const set = useSettings((s) => s.set);
  return (
    <div className="grid grid-cols-1 gap-3 py-4 sm:grid-cols-2 lg:grid-cols-3">
      {THEMES.map((th) => {
        const active = th.id === current;
        return (
          <button
            key={th.id}
            onClick={() => set({ colorTheme: th.id })}
            aria-pressed={active}
            className={cn(
              'group overflow-hidden rounded-xl border text-left transition-all hover:-translate-y-0.5',
              active ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/40' : 'border-[var(--border)] hover:border-[var(--fg-subtle)]',
            )}
          >
            <ThemePreview theme={th} />
            <div className="flex items-start justify-between gap-2 p-3">
              <div>
                <div className="font-semibold">{th.name}</div>
                <div className="text-xs text-[var(--fg-muted)]">{th.description[lang]}</div>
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
