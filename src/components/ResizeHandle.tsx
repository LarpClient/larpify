import { useSettings } from '@/stores/settings';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { GUI_LIMITS } from '@/theme/guiLayout';

type Panel = 'sidebar' | 'rightPanel';
const KEY = { sidebar: 'sidebarWidth', rightPanel: 'rightPanelWidth' } as const;

/** The width the user dragged a panel to, or undefined for the theme's own. */
export function usePanelWidth(panel: Panel): number | undefined {
  return useSettings((s) => s.panelWidths[panel]);
}

function setWidth(panel: Panel, width: number | undefined): void {
  const s = useSettings.getState();
  // The layout editor overrides inline widths, so write to it while it is in charge.
  if (s.guiLayout?.customized && width !== undefined) s.set({ guiLayout: { ...s.guiLayout, [KEY[panel]]: width } });
  s.set({ panelWidths: { ...s.panelWidths, [panel]: width } });
}

/** A strip on the panel's inner edge that shows a ↔ cursor and drags its width. Double-click resets. */
export function ResizeHandle({ panel, edge }: { panel: Panel; edge: 'left' | 'right' }) {
  const t = useT();
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const box = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
    const { min, max } = GUI_LIMITS[KEY[panel]];
    const move = (ev: PointerEvent) => {
      const raw = edge === 'left' ? box.right - ev.clientX : ev.clientX - box.left;
      setWidth(panel, Math.round(Math.min(max, Math.max(min, raw))));
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      document.body.style.cursor = '';
      document.documentElement.classList.remove('resizing-panel');
    };
    document.body.style.cursor = 'col-resize';
    document.documentElement.classList.add('resizing-panel');
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t('window.resize')}
      title={t('window.resize')}
      onPointerDown={onPointerDown}
      onDoubleClick={() => setWidth(panel, undefined)}
      className={cn('resize-handle absolute inset-y-0 z-30 w-2 cursor-col-resize', edge === 'left' ? 'left-0' : 'right-0')}
    />
  );
}
