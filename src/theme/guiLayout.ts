export type GuiPanelId = 'sidebar' | 'main' | 'right';
export type GuiPlayerPosition = 'bottom' | 'top';
export type GuiPlayerSectionId = 'track' | 'controls' | 'tools';

export interface GuiLayoutConfig {
  /** Whether custom GUI overrides are active. */
  customized: boolean;
  /** Horizontal order of the 3 desktop columns. */
  panelOrder: [GuiPanelId, GuiPanelId, GuiPanelId];
  /** Where the desktop player bar sits. */
  playerPosition: GuiPlayerPosition;
  /** Floating rounded player dock vs full-width docked bar. */
  playerFloating: boolean;
  /** Desktop player bar width in % (50–100). */
  playerWidthPct: number;
  /** Desktop player bar height in px (56–120). */
  playerHeight: number;
  /** Player bar inner content scale in % (75–130). */
  playerScale: number;
  /** Player bar cover art size in px (36–76). */
  playerArtSize: number;
  /** Player bar corner radius in px (0–44). */
  playerRadius: number;
  /** Progress bar thickness in px (3–10). */
  progressHeight: number;
  /** Volume slider length in px (48–200). */
  volumeWidth: number;
  /** Order of the 3 sections inside the PlayerBar HUD. */
  playerSectionOrder: [GuiPlayerSectionId, GuiPlayerSectionId, GuiPlayerSectionId];
  /** Toggle visibility of individual HUD elements. */
  showPlayerArt: boolean;
  showPlayerLike: boolean;
  showPlayerSpeed: boolean;
  showPlayerSleep: boolean;
  showPlayerPanels: boolean;
  showPlayerVolume: boolean;
  showPlayerMini: boolean;
  showPlayerFullscreen: boolean;
  showPlayerDj: boolean;
  /** Legacy combined toggle kept for backwards compatibility. */
  showPlayerExtras?: boolean;
  /** Global UI scale in % (85–115). */
  uiScale: number;
  /** Expanded sidebar width in px. */
  sidebarWidth: number;
  /** Right panel width in px. */
  rightPanelWidth: number;
  /** Gap and outer padding between panels in px. */
  panelGap: number;
  /** Card corner radius in px. */
  cardRadius: number;
  /** MediaCard width in px. */
  cardWidth: number;
  /** Frosted glass blur radius in px (0–28). */
  glassBlur: number;
}

export const GUI_LIMITS = {
  playerWidthPct: { min: 50, max: 100, step: 2 },
  playerHeight: { min: 56, max: 120, step: 2 },
  playerScale: { min: 75, max: 130, step: 5 },
  playerArtSize: { min: 36, max: 76, step: 2 },
  playerRadius: { min: 0, max: 44, step: 2 },
  progressHeight: { min: 3, max: 10, step: 1 },
  volumeWidth: { min: 48, max: 200, step: 8 },
  uiScale: { min: 85, max: 115, step: 5 },
  sidebarWidth: { min: 180, max: 380, step: 4 },
  rightPanelWidth: { min: 260, max: 520, step: 4 },
  panelGap: { min: 0, max: 24, step: 1 },
  cardRadius: { min: 0, max: 32, step: 1 },
  cardWidth: { min: 120, max: 240, step: 4 },
  glassBlur: { min: 0, max: 28, step: 2 },
} as const;

export const DEFAULT_GUI_LAYOUT: GuiLayoutConfig = {
  customized: false,
  panelOrder: ['sidebar', 'main', 'right'],
  playerPosition: 'bottom',
  playerFloating: false,
  playerWidthPct: 100,
  playerHeight: 84,
  playerScale: 100,
  playerArtSize: 56,
  playerRadius: 20,
  progressHeight: 5,
  volumeWidth: 80,
  playerSectionOrder: ['track', 'controls', 'tools'],
  showPlayerArt: true,
  showPlayerLike: true,
  showPlayerSpeed: true,
  showPlayerSleep: true,
  showPlayerPanels: true,
  showPlayerVolume: true,
  showPlayerMini: true,
  showPlayerFullscreen: true,
  showPlayerDj: true,
  uiScale: 100,
  sidebarWidth: 260,
  rightPanelWidth: 380,
  panelGap: 8,
  cardRadius: 16,
  cardWidth: 176,
  glassBlur: 14,
};

export interface GuiPreset {
  id: 'default' | 'floatingHud' | 'compact' | 'cinematic';
  config: Partial<GuiLayoutConfig>;
}

export const GUI_PRESETS: GuiPreset[] = [
  {
    id: 'default',
    config: { ...DEFAULT_GUI_LAYOUT, customized: false },
  },
  {
    id: 'floatingHud',
    config: {
      customized: true,
      playerPosition: 'bottom',
      playerFloating: true,
      playerWidthPct: 76,
      playerHeight: 74,
      playerScale: 95,
      playerArtSize: 48,
      playerRadius: 36,
      progressHeight: 5,
      panelGap: 10,
      cardRadius: 20,
    },
  },
  {
    id: 'compact',
    config: {
      customized: true,
      playerPosition: 'bottom',
      playerFloating: false,
      playerWidthPct: 100,
      playerHeight: 64,
      playerScale: 90,
      playerArtSize: 42,
      playerRadius: 10,
      progressHeight: 4,
      sidebarWidth: 220,
      rightPanelWidth: 320,
      panelGap: 5,
      cardRadius: 10,
      cardWidth: 148,
      uiScale: 95,
    },
  },
  {
    id: 'cinematic',
    config: {
      customized: true,
      playerPosition: 'bottom',
      playerFloating: true,
      playerWidthPct: 92,
      playerHeight: 102,
      playerScale: 110,
      playerArtSize: 68,
      playerRadius: 24,
      progressHeight: 6,
      sidebarWidth: 284,
      rightPanelWidth: 420,
      panelGap: 12,
      cardRadius: 22,
      cardWidth: 200,
      uiScale: 105,
    },
  },
];

const VALID_PANELS: GuiPanelId[] = ['sidebar', 'main', 'right'];
const VALID_PLAYER_SECTIONS: GuiPlayerSectionId[] = ['track', 'controls', 'tools'];

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  const num = typeof n === 'number' && Number.isFinite(n) ? n : fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function sanitizeTuple3<T extends string>(
  order: unknown,
  valid: readonly T[],
  fallback: readonly [T, T, T],
): [T, T, T] {
  if (Array.isArray(order) && order.length === 3) {
    const unique = new Set(order.filter((p): p is T => valid.includes(p as T)));
    if (unique.size === 3) {
      return [order[0] as T, order[1] as T, order[2] as T];
    }
  }
  return [fallback[0], fallback[1], fallback[2]];
}

export function sanitizeGuiLayout(input?: Partial<GuiLayoutConfig> | null): GuiLayoutConfig {
  if (!input) {
    return {
      ...DEFAULT_GUI_LAYOUT,
      panelOrder: [...DEFAULT_GUI_LAYOUT.panelOrder],
      playerSectionOrder: [...DEFAULT_GUI_LAYOUT.playerSectionOrder],
    };
  }
  return {
    customized: Boolean(input.customized),
    panelOrder: sanitizeTuple3(input.panelOrder, VALID_PANELS, DEFAULT_GUI_LAYOUT.panelOrder),
    playerPosition: input.playerPosition === 'top' ? 'top' : 'bottom',
    playerFloating: Boolean(input.playerFloating),
    playerWidthPct: clamp(input.playerWidthPct, GUI_LIMITS.playerWidthPct.min, GUI_LIMITS.playerWidthPct.max, DEFAULT_GUI_LAYOUT.playerWidthPct),
    playerHeight: clamp(input.playerHeight, GUI_LIMITS.playerHeight.min, GUI_LIMITS.playerHeight.max, DEFAULT_GUI_LAYOUT.playerHeight),
    playerScale: clamp(input.playerScale, GUI_LIMITS.playerScale.min, GUI_LIMITS.playerScale.max, DEFAULT_GUI_LAYOUT.playerScale),
    playerArtSize: clamp(input.playerArtSize, GUI_LIMITS.playerArtSize.min, GUI_LIMITS.playerArtSize.max, DEFAULT_GUI_LAYOUT.playerArtSize),
    playerRadius: clamp(input.playerRadius, GUI_LIMITS.playerRadius.min, GUI_LIMITS.playerRadius.max, DEFAULT_GUI_LAYOUT.playerRadius),
    progressHeight: clamp(input.progressHeight, GUI_LIMITS.progressHeight.min, GUI_LIMITS.progressHeight.max, DEFAULT_GUI_LAYOUT.progressHeight),
    volumeWidth: clamp(input.volumeWidth, GUI_LIMITS.volumeWidth.min, GUI_LIMITS.volumeWidth.max, DEFAULT_GUI_LAYOUT.volumeWidth),
    playerSectionOrder: sanitizeTuple3(input.playerSectionOrder, VALID_PLAYER_SECTIONS, DEFAULT_GUI_LAYOUT.playerSectionOrder),
    showPlayerArt: input.showPlayerArt !== false,
    showPlayerLike: input.showPlayerLike !== false,
    showPlayerSpeed: input.showPlayerSpeed !== undefined ? Boolean(input.showPlayerSpeed) : input.showPlayerExtras !== false,
    showPlayerSleep: input.showPlayerSleep !== undefined ? Boolean(input.showPlayerSleep) : input.showPlayerExtras !== false,
    showPlayerPanels: input.showPlayerPanels !== false,
    showPlayerVolume: input.showPlayerVolume !== false,
    showPlayerMini: input.showPlayerMini !== false,
    showPlayerFullscreen: input.showPlayerFullscreen !== false,
    showPlayerDj: input.showPlayerDj !== false,
    uiScale: clamp(input.uiScale, GUI_LIMITS.uiScale.min, GUI_LIMITS.uiScale.max, DEFAULT_GUI_LAYOUT.uiScale),
    sidebarWidth: clamp(input.sidebarWidth, GUI_LIMITS.sidebarWidth.min, GUI_LIMITS.sidebarWidth.max, DEFAULT_GUI_LAYOUT.sidebarWidth),
    rightPanelWidth: clamp(input.rightPanelWidth, GUI_LIMITS.rightPanelWidth.min, GUI_LIMITS.rightPanelWidth.max, DEFAULT_GUI_LAYOUT.rightPanelWidth),
    panelGap: clamp(input.panelGap, GUI_LIMITS.panelGap.min, GUI_LIMITS.panelGap.max, DEFAULT_GUI_LAYOUT.panelGap),
    cardRadius: clamp(input.cardRadius, GUI_LIMITS.cardRadius.min, GUI_LIMITS.cardRadius.max, DEFAULT_GUI_LAYOUT.cardRadius),
    cardWidth: clamp(input.cardWidth, GUI_LIMITS.cardWidth.min, GUI_LIMITS.cardWidth.max, DEFAULT_GUI_LAYOUT.cardWidth),
    glassBlur: clamp(input.glassBlur, GUI_LIMITS.glassBlur.min, GUI_LIMITS.glassBlur.max, DEFAULT_GUI_LAYOUT.glassBlur),
  };
}

/** Moves an item one slot left (-1) or right (+1) in a 3-element tuple. */
export function moveTupleItem<T extends string>(
  order: readonly T[],
  item: T,
  delta: -1 | 1,
  valid: readonly T[],
  fallback: readonly [T, T, T],
): [T, T, T] {
  const next = sanitizeTuple3(order, valid, fallback);
  const idx = next.indexOf(item);
  const target = idx + delta;
  if (idx < 0 || target < 0 || target >= next.length) return next;
  const swap = next[target];
  next[target] = next[idx];
  next[idx] = swap;
  return next;
}

/** Moves a desktop panel one slot left (-1) or right (+1) in the 3-column order. */
export function moveGuiPanel(
  order: readonly GuiPanelId[],
  panel: GuiPanelId,
  delta: -1 | 1,
): [GuiPanelId, GuiPanelId, GuiPanelId] {
  return moveTupleItem(order, panel, delta, VALID_PANELS, DEFAULT_GUI_LAYOUT.panelOrder);
}

/** Moves a PlayerBar HUD section one slot left (-1) or right (+1). */
export function movePlayerSection(
  order: readonly GuiPlayerSectionId[],
  section: GuiPlayerSectionId,
  delta: -1 | 1,
): [GuiPlayerSectionId, GuiPlayerSectionId, GuiPlayerSectionId] {
  return moveTupleItem(order, section, delta, VALID_PLAYER_SECTIONS, DEFAULT_GUI_LAYOUT.playerSectionOrder);
}

const GUI_CSS_VARS = [
  '--gui-sidebar-w',
  '--gui-right-w',
  '--gui-player-w',
  '--gui-player-h',
  '--gui-player-scale',
  '--gui-player-art',
  '--gui-player-radius',
  '--gui-progress-h',
  '--gui-volume-w',
  '--gui-player-cols',
  '--gui-psec-track',
  '--gui-psec-controls',
  '--gui-psec-tools',
  '--gui-ui-scale',
  '--gui-gap',
  '--gui-radius',
  '--gui-card-w',
  '--gui-glass-blur',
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
    el.removeAttribute('data-gui-player-narrow');
    for (const v of GUI_CSS_VARS) el.style.removeProperty(v);
    return;
  }

  el.setAttribute('data-gui-custom', 'true');
  if (cfg.playerFloating || cfg.playerWidthPct < 100) {
    el.setAttribute('data-gui-player-floating', 'true');
  } else {
    el.removeAttribute('data-gui-player-floating');
  }
  if (cfg.playerWidthPct < 100) {
    el.setAttribute('data-gui-player-narrow', 'true');
  } else {
    el.removeAttribute('data-gui-player-narrow');
  }

  const cols = cfg.playerSectionOrder
    // The tools column never gets narrower than its buttons, or the volume slider is squeezed away.
    .map((sec) => (sec === 'controls' ? 'minmax(0,1.6fr)' : sec === 'tools' ? 'minmax(max-content,1fr)' : 'minmax(160px,1fr)'))
    .join(' ');

  el.style.setProperty('--gui-sidebar-w', `${cfg.sidebarWidth}px`);
  el.style.setProperty('--gui-right-w', `${cfg.rightPanelWidth}px`);
  el.style.setProperty('--gui-player-w', `${cfg.playerWidthPct}%`);
  el.style.setProperty('--gui-player-h', `${cfg.playerHeight}px`);
  el.style.setProperty('--gui-player-scale', String(cfg.playerScale / 100));
  el.style.setProperty('--gui-player-art', `${cfg.playerArtSize}px`);
  el.style.setProperty('--gui-player-radius', `${cfg.playerRadius}px`);
  el.style.setProperty('--gui-progress-h', `${cfg.progressHeight}px`);
  el.style.setProperty('--gui-player-cols', cols);
  el.style.setProperty('--gui-volume-w', `${cfg.volumeWidth}px`);
  el.style.setProperty('--gui-psec-track', String(cfg.playerSectionOrder.indexOf('track')));
  el.style.setProperty('--gui-psec-controls', String(cfg.playerSectionOrder.indexOf('controls')));
  el.style.setProperty('--gui-psec-tools', String(cfg.playerSectionOrder.indexOf('tools')));
  el.style.setProperty('--gui-ui-scale', String(cfg.uiScale / 100));
  el.style.setProperty('--gui-gap', `${cfg.panelGap}px`);
  el.style.setProperty('--gui-radius', `${cfg.cardRadius}px`);
  el.style.setProperty('--gui-card-w', `${cfg.cardWidth}px`);
  el.style.setProperty('--gui-glass-blur', `${cfg.glassBlur}px`);
  el.style.setProperty('--gui-order-sidebar', String(cfg.panelOrder.indexOf('sidebar')));
  el.style.setProperty('--gui-order-main', String(cfg.panelOrder.indexOf('main')));
  el.style.setProperty('--gui-order-right', String(cfg.panelOrder.indexOf('right')));
}

const HUD_CODE_PREFIX = 'LARPIFY-HUD:';

/** Encodes a GuiLayoutConfig into a compact shareable string. */
export function encodeHudCode(raw?: Partial<GuiLayoutConfig> | null): string {
  const cfg = sanitizeGuiLayout({ ...raw, customized: true });
  const json = JSON.stringify(cfg);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return HUD_CODE_PREFIX + btoa(bin);
}

/** Decodes a shareable HUD code (or raw JSON) into a sanitized GuiLayoutConfig, or null if invalid. */
export function decodeHudCode(input: string): GuiLayoutConfig | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  try {
    let jsonStr = trimmed;
    if (trimmed.toUpperCase().startsWith(HUD_CODE_PREFIX)) {
      const b64 = trimmed.slice(HUD_CODE_PREFIX.length).trim();
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      jsonStr = new TextDecoder().decode(bytes);
    }
    const parsed = JSON.parse(jsonStr);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return sanitizeGuiLayout({ ...(parsed as Partial<GuiLayoutConfig>), customized: true });
  } catch {
    return null;
  }
}
