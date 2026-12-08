export type CustomColorsMode = 'single' | 'custom';

export interface CustomColorsConfig {
  enabled: boolean;
  mode: CustomColorsMode;
  /** Base color used to auto-generate a full shaded theme in 'single' mode. */
  seedColor: string;
  /** Per-element custom colors used in 'custom' mode. */
  accent: string;
  bg: string;
  surface: string;
  sidebar: string;
  playerBar: string;
  text: string;
  border: string;
}

export const DEFAULT_CUSTOM_COLORS: CustomColorsConfig = {
  enabled: false,
  mode: 'single',
  seedColor: '#b5ff65',
  accent: '#b5ff65',
  bg: '#07080a',
  surface: '#14171b',
  sidebar: '#101318',
  playerBar: '#12151a',
  text: '#f3f5f0',
  border: '#272c35',
};

export const QUICK_COLOR_SWATCHES = [
  '#b5ff65', // Lime
  '#1ed760', // Spotify Green
  '#38bdf8', // Sky Cyan
  '#6366f1', // Indigo
  '#a855f7', // Purple
  '#f472b6', // Pink
  '#fb7185', // Rose
  '#f97316', // Orange
  '#facc15', // Amber
  '#e2e8f0', // Silver
] as const;

const HEX_RE = /^#([0-9a-f]{6})$/i;

export function normalizeHex(input: unknown, fallback: string): string {
  if (typeof input !== 'string') return fallback;
  const trimmed = input.trim();
  if (HEX_RE.test(trimmed)) return trimmed.toLowerCase();
  const short = /^#([0-9a-f]{3})$/i.exec(trimmed);
  if (short) {
    const [r, g, b] = short[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = normalizeHex(hex, '#808080');
  const n = parseInt(clean.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const to = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (max === rn) h = ((gn - bn) / d) % 6;
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return [h, s, l];
}

export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(1, s));
  const lig = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;
  const [r, g, b] =
    hue < 60 ? [c, x, 0]
      : hue < 120 ? [x, c, 0]
        : hue < 180 ? [0, c, x]
          : hue < 240 ? [0, x, c]
            : hue < 300 ? [x, 0, c]
              : [c, 0, x];
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

/** Relative WCAG luminance (0 = black, 1 = white). */
export function hexLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastFg(hex: string): string {
  return hexLuminance(hex) > 0.34 ? '#0a0b0d' : '#f5f7f5';
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgb(${r} ${g} ${b} / ${alpha})`;
}

/** Mixes two hex colors (`weight` = 0..1 of `b`). */
function mixHex(a: string, b: string, weight: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  const t = Math.max(0, Math.min(1, weight));
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

/**
 * Generates a full harmonious dark palette of shades from a single seed color.
 * Returns the 7 editable per-element slots so the user can also switch to
 * 'custom' mode and tweak any slot individually.
 */
export function generateShadedColors(seedHex: string): Pick<
  CustomColorsConfig,
  'accent' | 'bg' | 'surface' | 'sidebar' | 'playerBar' | 'text' | 'border'
> {
  const seed = normalizeHex(seedHex, DEFAULT_CUSTOM_COLORS.seedColor);
  const [h, s] = rgbToHsl(...hexToRgb(seed));
  const tintSat = s < 0.08 ? 0.04 : Math.min(0.42, Math.max(0.18, s * 0.45));
  const accent = hslToHex(h, s < 0.08 ? s : Math.max(0.55, Math.min(0.95, s)), Math.max(0.54, Math.min(0.74, rgbToHsl(...hexToRgb(seed))[2])));

  return {
    accent,
    bg: hslToHex(h, tintSat * 0.85, 0.045),
    surface: hslToHex(h, tintSat, 0.095),
    sidebar: hslToHex(h, tintSat * 1.05, 0.075),
    playerBar: hslToHex(h, tintSat * 1.1, 0.085),
    text: hslToHex(h, Math.min(0.14, tintSat * 0.4), 0.95),
    border: hslToHex(h, tintSat * 1.2, 0.21),
  };
}

export function sanitizeCustomColors(input?: Partial<CustomColorsConfig> | null): CustomColorsConfig {
  if (!input) return { ...DEFAULT_CUSTOM_COLORS };
  return {
    enabled: Boolean(input.enabled),
    mode: input.mode === 'custom' ? 'custom' : 'single',
    seedColor: normalizeHex(input.seedColor, DEFAULT_CUSTOM_COLORS.seedColor),
    accent: normalizeHex(input.accent, DEFAULT_CUSTOM_COLORS.accent),
    bg: normalizeHex(input.bg, DEFAULT_CUSTOM_COLORS.bg),
    surface: normalizeHex(input.surface, DEFAULT_CUSTOM_COLORS.surface),
    sidebar: normalizeHex(input.sidebar, DEFAULT_CUSTOM_COLORS.sidebar),
    playerBar: normalizeHex(input.playerBar, DEFAULT_CUSTOM_COLORS.playerBar),
    text: normalizeHex(input.text, DEFAULT_CUSTOM_COLORS.text),
    border: normalizeHex(input.border, DEFAULT_CUSTOM_COLORS.border),
  };
}

/** Applies custom color overrides on top of the active theme CSS variables. */
export function applyCustomColors(
  raw: Partial<CustomColorsConfig> | null | undefined,
  opts: { translucent?: boolean } = {},
  root?: HTMLElement | null,
): void {
  const el = root ?? (typeof document !== 'undefined' ? document.documentElement : null);
  if (!el) return;
  const cfg = sanitizeCustomColors(raw);
  if (!cfg.enabled) {
    el.removeAttribute('data-custom-colors');
    el.style.removeProperty('--custom-player-bg');
    return;
  }

  const slots = cfg.mode === 'single' ? generateShadedColors(cfg.seedColor) : cfg;
  const [ah, as, al] = rgbToHsl(...hexToRgb(slots.accent));
  const accentStrong = hslToHex(ah, as, Math.min(0.84, al + 0.1));
  const accentFg = contrastFg(slots.accent);
  const bgElev = mixHex(slots.bg, slots.surface, 0.55);
  const surface2 = mixHex(slots.surface, '#ffffff', 0.07);
  const surfaceHover = mixHex(slots.surface, '#ffffff', 0.13);
  const textIsDark = hexLuminance(slots.text) < 0.35;
  const fgMuted = mixHex(slots.text, slots.bg, textIsDark ? 0.35 : 0.34);
  const fgSubtle = mixHex(slots.text, slots.bg, textIsDark ? 0.52 : 0.54);

  const sidebarFg = contrastFg(slots.sidebar);
  const sidebarMuted = mixHex(sidebarFg, slots.sidebar, 0.36);
  const sidebarHover = mixHex(slots.sidebar, sidebarFg, 0.11);

  const liked1 = slots.accent;
  const liked2 = hslToHex(ah, Math.min(0.85, as * 0.9), Math.max(0.28, al * 0.65));
  const liked3 = hslToHex(ah, Math.min(0.8, as * 0.8), 0.14);

  el.setAttribute('data-custom-colors', 'true');
  el.style.setProperty('--accent', slots.accent);
  el.style.setProperty('--accent-strong', accentStrong);
  el.style.setProperty('--accent-fg', accentFg);
  el.style.setProperty('--dyn', slots.accent);
  el.style.setProperty('--dyn-fg', accentFg);
  el.style.setProperty('--logo-accent', slots.accent);
  el.style.setProperty('--logo-cut', slots.bg);
  el.style.setProperty('--bg', slots.bg);
  el.style.setProperty('--bg-elev', bgElev);
  el.style.setProperty('--surface', opts.translucent ? rgba(slots.surface, 0.62) : slots.surface);
  el.style.setProperty('--surface-2', opts.translucent ? rgba(surface2, 0.68) : surface2);
  el.style.setProperty('--surface-hover', opts.translucent ? rgba(surfaceHover, 0.72) : surfaceHover);
  el.style.setProperty('--border', opts.translucent ? rgba(slots.border, 0.45) : slots.border);
  el.style.setProperty('--fg', slots.text);
  el.style.setProperty('--fg-muted', fgMuted);
  el.style.setProperty('--fg-subtle', fgSubtle);
  el.style.setProperty('--glass', rgba(slots.surface, 0.76));
  el.style.setProperty('--liked-1', liked1);
  el.style.setProperty('--liked-2', liked2);
  el.style.setProperty('--liked-3', liked3);
  el.style.setProperty('--sidebar-bg', opts.translucent ? rgba(slots.sidebar, 0.62) : slots.sidebar);
  el.style.setProperty('--sidebar-fg', sidebarFg);
  el.style.setProperty('--sidebar-fg-muted', sidebarMuted);
  el.style.setProperty('--sidebar-hover', sidebarHover);
  el.style.setProperty('--sidebar-accent', slots.accent);
  el.style.setProperty('--sidebar-logo', slots.accent);
  el.style.setProperty('--sidebar-logo-cut', slots.sidebar);
  el.style.setProperty('--custom-player-bg', opts.translucent ? rgba(slots.playerBar, 0.68) : slots.playerBar);
}
