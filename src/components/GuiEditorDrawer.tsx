import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  PanelLeft,
  PanelRight,
  RotateCcw,
  SlidersHorizontal,
  X,
  Eye,
} from 'lucide-react';
import { useSettings } from '@/stores/settings';
import { useUi } from '@/stores/ui';
import { useT } from '@/i18n';
import {
  DEFAULT_GUI_LAYOUT,
  GUI_LIMITS,
  moveGuiPanel,
  sanitizeGuiLayout,
  type GuiLayoutConfig,
  type GuiPanelId,
} from '@/theme/guiLayout';
import { cn } from '@/lib/utils';

type NumericKey = keyof typeof GUI_LIMITS;

export function GuiEditorDrawer() {
  const open = useUi((s) => s.guiEditorOpen);
  const setOpen = useUi((s) => s.setGuiEditorOpen);
  const rightPanel = useUi((s) => s.rightPanel);
  const setRightPanel = useUi((s) => s.setRightPanel);
  const rawGui = useSettings((s) => s.guiLayout);
  const setSettings = useSettings((s) => s.set);
  const t = useT();
  const [dockSide, setDockSide] = useState<'right' | 'left'>('right');

  if (!open) return null;

  const cfg = sanitizeGuiLayout(rawGui);

  const update = (patch: Partial<GuiLayoutConfig>) => {
    setSettings({
      guiLayout: sanitizeGuiLayout({ ...cfg, ...patch, customized: true }),
    });
  };

  const reset = () => {
    setSettings({ guiLayout: { ...DEFAULT_GUI_LAYOUT, panelOrder: [...DEFAULT_GUI_LAYOUT.panelOrder] } });
  };

  const panelLabel = (id: GuiPanelId) => {
    if (id === 'sidebar') return t('gui.panel.sidebar');
    if (id === 'main') return t('gui.panel.main');
    return t('gui.panel.right');
  };

  const sliders: Array<{ key: NumericKey; label: string; unit: string }> = [
    { key: 'sidebarWidth', label: t('gui.sidebarWidth'), unit: 'px' },
    { key: 'rightPanelWidth', label: t('gui.rightPanelWidth'), unit: 'px' },
    { key: 'playerHeight', label: t('gui.playerHeight'), unit: 'px' },
    { key: 'panelGap', label: t('gui.panelGap'), unit: 'px' },
    { key: 'cardRadius', label: t('gui.cardRadius'), unit: 'px' },
    { key: 'cardWidth', label: t('gui.cardWidth'), unit: 'px' },
  ];

  return (
    <aside
      aria-label={t('gui.title')}
      className={cn(
        'glass fixed top-14 z-[80] flex max-h-[calc(100vh-8.5rem)] w-[340px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-[var(--border)] shadow-[var(--shadow)]',
        dockSide === 'right' ? 'right-4' : 'left-4',
      )}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
        <div className="flex items-center gap-2 min-w-0">
          <SlidersHorizontal className="h-4 w-4 shrink-0 accent-text" />
          <div className="min-w-0">
            <h2 className="truncate font-display text-sm font-bold">{t('gui.title')}</h2>
            <p className="truncate text-[11px] text-[var(--fg-muted)]">{t('gui.liveHint')}</p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setDockSide((s) => (s === 'right' ? 'left' : 'right'))}
            title={dockSide === 'right' ? t('gui.moveLeft') : t('gui.moveRight')}
            aria-label={dockSide === 'right' ? t('gui.moveLeft') : t('gui.moveRight')}
            className="btn-ghost p-1.5"
          >
            {dockSide === 'right' ? <PanelLeft className="h-4 w-4" /> : <PanelRight className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label={t('common.close')}
            className="btn-ghost p-1.5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Scrollable controls */}
      <div className="scroll-area space-y-4 p-4">
        {/* Panel arrangement */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[var(--fg-subtle)]">{t('gui.positions')}</span>
            {!rightPanel && (
              <button
                type="button"
                onClick={() => setRightPanel('nowPlaying')}
                className="flex items-center gap-1 text-[11px] font-medium accent-text hover:underline"
              >
                <Eye className="h-3 w-3" /> {t('gui.showRightPanel')}
              </button>
            )}
          </div>
          <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/70 p-2">
            {cfg.panelOrder.map((panel, idx) => (
              <div
                key={panel}
                className={cn(
                  'flex flex-col items-center justify-between gap-2 rounded-lg border px-1.5 py-2 text-center',
                  panel === 'main'
                    ? 'border-[var(--accent)]/40 bg-[color-mix(in_srgb,var(--accent)_10%,var(--surface))]'
                    : 'border-[var(--border)] bg-[var(--surface)]',
                )}
              >
                <span className="text-[11px] font-semibold leading-tight">{panelLabel(panel)}</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => update({ panelOrder: moveGuiPanel(cfg.panelOrder, panel, -1) })}
                    aria-label={`${panelLabel(panel)} ←`}
                    className="rounded-md bg-[var(--surface-2)] p-1 text-[var(--fg)] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-30"
                  >
                    <ArrowLeft className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === 2}
                    onClick={() => update({ panelOrder: moveGuiPanel(cfg.panelOrder, panel, 1) })}
                    aria-label={`${panelLabel(panel)} →`}
                    className="rounded-md bg-[var(--surface-2)] p-1 text-[var(--fg)] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-30"
                  >
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Player bar position & style */}
        <div className="space-y-2">
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--fg-subtle)]">{t('gui.playerBar')}</span>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-active={cfg.playerPosition === 'bottom'}
              onClick={() => update({ playerPosition: 'bottom' })}
              className="chip flex items-center justify-center gap-1.5 !py-2 text-xs"
            >
              <ArrowDown className="h-3.5 w-3.5" /> {t('gui.playerBottom')}
            </button>
            <button
              type="button"
              data-active={cfg.playerPosition === 'top'}
              onClick={() => update({ playerPosition: 'top' })}
              className="chip flex items-center justify-center gap-1.5 !py-2 text-xs"
            >
              <ArrowUp className="h-3.5 w-3.5" /> {t('gui.playerTop')}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-active={!cfg.playerFloating}
              onClick={() => update({ playerFloating: false })}
              className="chip !py-1.5 text-xs"
            >
              {t('gui.playerDocked')}
            </button>
            <button
              type="button"
              data-active={cfg.playerFloating}
              onClick={() => update({ playerFloating: true })}
              className="chip !py-1.5 text-xs"
            >
              {t('gui.playerFloating')}
            </button>
          </div>
        </div>

        {/* Size sliders */}
        <div className="space-y-3">
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--fg-subtle)]">{t('gui.sizes')}</span>
          {sliders.map(({ key, label, unit }) => {
            const { min, max, step } = GUI_LIMITS[key];
            const val = cfg[key];
            const pct = ((val - min) / (max - min)) * 100;
            return (
              <label key={key} className="block space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[var(--fg)]">{label}</span>
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-[var(--fg-muted)]">
                    {val}{unit}
                  </span>
                </div>
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={val}
                  onChange={(e) => update({ [key]: Number(e.target.value) })}
                  style={{ '--pct': `${pct}%` } as React.CSSProperties}
                  className="range"
                />
              </label>
            );
          })}
        </div>
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] px-4 py-3">
        <button
          type="button"
          onClick={reset}
          disabled={!cfg.customized}
          className="btn-ghost flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium disabled:opacity-40"
        >
          <RotateCcw className="h-3.5 w-3.5" /> {t('gui.reset')}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="btn-accent px-4 py-1.5 text-xs"
        >
          {t('gui.done')}
        </button>
      </div>
    </aside>
  );
}
