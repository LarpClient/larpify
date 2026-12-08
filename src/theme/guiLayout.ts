export type GuiPanelId = 'sidebar' | 'main' | 'right';
export type GuiPlayerPosition = 'bottom' | 'top';

export interface GuiLayoutConfig {
  /** Whether custom GUI overrides are active. */
  customized: boolean;
  /** Horizontal order of the 3 desktop columns. */
  panelOrder: [GuiPanelId, GuiPanelId, GuiPanelId];
  /** Where the desktop player bar sits. */
  playerPosition: GuiPlayerPosition;
  /** Floating rounded player dock vs full-width docked bar. */
  playerFloating: boolean;
  /** Expanded sidebar width in px. */
  sidebarWidth: number;
  /** Right panel width in px. */
  rightPanelWidth: number;
  /** Desktop player bar height in px. */
  playerHeight: number;
  /** Gap and outer padding between panels in px. */
  panelGap: number;
  /** Card corner radius in px. */
  cardRadius: number;
  /** MediaCard width in px. */
  cardWidth: number;
}

export const GUI_LIMITS = {
  sidebarWidth: { min: 180, max: 360, step: 4 },
  rightPanelWidth: { min: 260, max: 480, step: 4 },
  playerHeight: { min: 60, max: 108, step: 2 },
  panelGap: { min: 0, max: 24, step: 1 },
  cardRadius: { min: 0, max: 28, step: 1 },
  cardWidth: { min: 128, max: 224, step: 4 },
} as const;

export const DEFAULT_GUI_LAYOUT: GuiLayoutConfig = {
  customized: false,
  panelOrder: ['sidebar', 'main', 'right'],
  playerPosition: 'bottom',
  playerFloating: false,
  sidebarWidth: 260,
  rightPanelWidth: 380,
  playerHeight: 84,
  panelGap: 8,
  cardRadius: 16,
  cardWidth: 176,
};

const VALID_PANELS: GuiPanelId[] = ['sidebar', 'main', 'right'];

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  const num = typeof n === 'number' && Number.isFinite(n) ? n : fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function sanitizePanelOrder(order: unknown): [GuiPanelId, GuiPanelId, GuiPanelId] {
  if (Array.isArray(order) && order.length === 3) {
    const unique = new Set(order.filter((p): p is GuiPanelId => VALID_PANELS.includes(p as GuiPanelId)));
    if (unique.size === 3) {
      return [order[0] as GuiPanelId, order[1] as GuiPanelId, order[2] as GuiPanelId];
    }
  }
  return [...DEFAULT_GUI_LAYOUT.panelOrder] as [GuiPanelId, GuiPanelId, GuiPanelId];
}

export function sanitizeGuiLayout(input?: Partial<GuiLayoutConfig> | null): GuiLayoutConfig {
  if (!input) return { ...DEFAULT_GUI_LAYOUT, panelOrder: [...DEFAULT_GUI_LAYOUT.panelOrder] };
  return {
    customized: Boolean(input.customized),
    panelOrder: sanitizePanelOrder(input.panelOrder),
    playerPosition: input.playerPosition === 'top' ? 'top' : 'bottom',
    playerFloating: Boolean(input.playerFloating),
    sidebarWidth: clamp(input.sidebarWidth, GUI_LIMITS.sidebarWidth.min, GUI_LIMITS.sidebarWidth.max, DEFAULT_GUI_LAYOUT.sidebarWidth),
    rightPanelWidth: clamp(input.rightPanelWidth, GUI_LIMITS.rightPanelWidth.min, GUI_LIMITS.rightPanelWidth.max, DEFAULT_GUI_LAYOUT.rightPanelWidth),
    playerHeight: clamp(input.playerHeight, GUI_LIMITS.playerHeight.min, GUI_LIMITS.playerHeight.max, DEFAULT_GUI_LAYOUT.playerHeight),
    panelGap: clamp(input.panelGap, GUI_LIMITS.panelGap.min, GUI_LIMITS.panelGap.max, DEFAULT_GUI_LAYOUT.panelGap),
    cardRadius: clamp(input.cardRadius, GUI_LIMITS.cardRadius.min, GUI_LIMITS.cardRadius.max, DEFAULT_GUI_LAYOUT.cardRadius),
    cardWidth: clamp(input.cardWidth, GUI_LIMITS.cardWidth.min, GUI_LIMITS.cardWidth.max, DEFAULT_GUI_LAYOUT.cardWidth),
  };
}

/** Moves a panel one slot left (-1) or right (+1) in the 3-column order. */
export function moveGuiPanel(
  order: readonly GuiPanelId[],
  panel: GuiPanelId,
  delta: -1 | 1,
): [GuiPanelId, GuiPanelId, GuiPanelId] {
  const next = sanitizePanelOrder(order);
  const idx = next.indexOf(panel);
  const target = idx + delta;
  if (idx < 0 || target < 0 || target >= next.length) return next;
  const swap = next[target];
  next[target] = next[idx];
  next[idx] = swap;
  return next;
}

const GUI_CSS_VARS = [
  '--gui-sidebar-w',
  '--gui-right-w',
  '--gui-player-h',
  '--gui-gap',
  '--gui-radius',
  '--gui-card-w',
  '--gui-order-sidebar',
  '--gui-order-main',
  '--gui-order-right',
] as const;

/** Applies or clears custom GUI CSS variables on the root element. */
export function applyGuiLayout(raw?: Partial<GuiLayoutConfig> | null, root?: HTMLElement | null): void {
  const el = root ?? (typeof document !== 'undefined' ? document.documentElement : null);
  if (!el) return;
  const cfg = sanitizeGuiLayout(raw);
  if (!cfg.customized) {
    el.removeAttribute('data-gui-custom');
    el.removeAttribute('data-gui-player-floating');
    for (const v of GUI_CSS_VARS) el.style.removeProperty(v);
    return;
  }

  el.setAttribute('data-gui-custom', 'true');
  if (cfg.playerFloating) {
    el.setAttribute('data-gui-player-floating', 'true');
  } else {
    el.removeAttribute('data-gui-player-floating');
  }

  el.style.setProperty('--gui-sidebar-w', `${cfg.sidebarWidth}px`);
  el.style.setProperty('--gui-right-w', `${cfg.rightPanelWidth}px`);
  el.style.setProperty('--gui-player-h', `${cfg.playerHeight}px`);
  el.style.setProperty('--gui-gap', `${cfg.panelGap}px`);
  el.style.setProperty('--gui-radius', `${cfg.cardRadius}px`);
  el.style.setProperty('--gui-card-w', `${cfg.cardWidth}px`);
  el.style.setProperty('--gui-order-sidebar', String(cfg.panelOrder.indexOf('sidebar')));
  el.style.setProperty('--gui-order-main', String(cfg.panelOrder.indexOf('main')));
  el.style.setProperty('--gui-order-right', String(cfg.panelOrder.indexOf('right')));
}
