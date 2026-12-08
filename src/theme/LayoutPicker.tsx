import { Check } from 'lucide-react';
import { LAYOUTS, type LayoutDef } from './layouts';
import { DEFAULT_GUI_LAYOUT } from './guiLayout';
import { useSettings } from '@/stores/settings';
import { cn } from '@/lib/utils';

/** Visual grid of app layout presets with miniature live previews. */
export function LayoutPicker() {
  const current = useSettings((s) => s.layout);
  const guiCustomized = useSettings((s) => !!s.guiLayout?.customized);
  const lang = useSettings((s) => s.language);
  const set = useSettings((s) => s.set);

  return (
    <div className="grid grid-cols-1 gap-3 py-4 sm:grid-cols-2 lg:grid-cols-3">
      {LAYOUTS.map((l) => {
        const active = !guiCustomized && l.id === current;
        return (
          <button
            key={l.id}
            type="button"
            onClick={() => set({ layout: l.id, guiLayout: { ...DEFAULT_GUI_LAYOUT, panelOrder: [...DEFAULT_GUI_LAYOUT.panelOrder] } })}
            aria-pressed={active}
            className={cn(
              'group overflow-hidden rounded-xl border text-left transition-all hover:-translate-y-0.5',
              active ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/40' : 'border-[var(--border)] hover:border-[var(--fg-subtle)]',
            )}
          >
            <LayoutPreview layout={l} />
            <div className="flex items-start justify-between gap-2 p-3">
              <div>
                <div className="font-semibold">{l.name[lang]}</div>
                <div className="text-xs text-[var(--fg-muted)]">{l.description[lang]}</div>
              </div>
              {active && (
                <span className="shrink-0 rounded-full bg-[var(--accent)] p-1 text-[var(--accent-fg)]">
                  <Check className="h-3 w-3" />
                </span>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}

function LayoutPreview({ layout }: { layout: LayoutDef }) {
  const isTop = layout.id === 'topbar';
  const isFloat = layout.id === 'floating';
  const isCompact = layout.id === 'compact';
  const isFocus = layout.id === 'focus';

  const bar = (
    <div
      className={cn(
        'flex items-center justify-between px-2',
        isFloat
          ? 'mx-1.5 mb-1 h-4 rounded-full border border-[var(--border)] bg-[var(--surface-2)] shadow'
          : isTop
            ? 'h-4 border-b border-[var(--border)] bg-[var(--surface)]'
            : isCompact
              ? 'h-3.5 bg-[var(--bg-elev)]'
              : 'h-4 bg-[var(--bg-elev)]',
      )}
    >
      <div className="h-1.5 w-6 rounded-full bg-[var(--fg-subtle)]/70" />
      <div className="flex items-center gap-1">
        <div className="h-2 w-2 rounded-full bg-[var(--accent)]" />
        <div className="h-1 w-8 rounded-full bg-[var(--surface-hover)]" />
      </div>
      <div className="h-1 w-4 rounded-full bg-[var(--fg-subtle)]/50" />
    </div>
  );

  return (
    <div className="flex h-24 flex-col overflow-hidden bg-[var(--bg)]">
      {isTop && bar}
      <div
        className={cn(
          'flex min-h-0 flex-1',
          isCompact ? 'gap-1 p-1' : isFloat ? 'gap-2 p-2 pb-1.5' : 'gap-1.5 p-1.5',
          isFocus && 'flex-row-reverse',
        )}
      >
        {/* Sidebar */}
        <div
          className={cn(
            'flex w-1/4 flex-col gap-1 bg-[var(--sidebar-bg,var(--surface))] p-1.5',
            isFloat ? 'rounded-lg' : isCompact ? 'rounded' : 'rounded-md',
            !isFocus && 'border border-[var(--border)]',
          )}
        >
          <div className="h-1.5 w-3/4 rounded-full bg-[var(--accent)]/80" />
          <div className="h-1 w-2/3 rounded-full bg-[var(--fg-subtle)]/50" />
          <div className="h-1 w-1/2 rounded-full bg-[var(--fg-subtle)]/40" />
        </div>

        {/* Main */}
        <div
          className={cn(
            'flex flex-1 flex-col gap-1.5 bg-[var(--surface)] p-1.5',
            isFloat ? 'rounded-lg' : isCompact ? 'rounded' : 'rounded-md',
            !isFocus && 'border border-[var(--border)]',
          )}
        >
          <div className="h-2 w-1/2 rounded-full bg-[var(--fg)]/70" />
          <div className={cn('grid flex-1 grid-cols-3', isCompact ? 'gap-1' : 'gap-1.5')}>
            <div className="rounded bg-[var(--surface-2)]" />
            <div className="rounded bg-[var(--surface-2)]" />
            <div className="rounded bg-[var(--surface-2)]" />
          </div>
        </div>
      </div>
      {!isTop && bar}
    </div>
  );
}
