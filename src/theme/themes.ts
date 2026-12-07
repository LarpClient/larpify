/**
 * Larpify colour themes. Each theme is a set of CSS custom properties applied
 * to <html>. Palettes are original, inspired by popular community styles
 * (space, sleek, nord, comfy, vivid sidebar, bloom) — no assets are copied.
 */
export type ThemeId =
  | 'larpify'
  | 'cosmos'
  | 'velvet'
  | 'nord'
  | 'comfy'
  | 'emerald'
  | 'bloom'
  | 'crimson'
  | 'sunset'
  | 'cyber'
  | 'sakura';

export interface ThemeTokens {
  accent: string;
  accentStrong: string;
  accentFg: string;
  logoAccent: string;
  logoCut: string;
  bg: string;
  bgElev: string;
  surface: string;
  surface2: string;
  surfaceHover: string;
  border: string;
  fg: string;
  fgMuted: string;
  fgSubtle: string;
  glass: string;
  /** Gradient colours for the "Liked songs" cover */
  liked: [string, string, string];
  /** Sidebar background override (e.g. a vivid accent sidebar) */
  sidebar?: string;
  sidebarFg?: string;
  sidebarFgMuted?: string;
}

export interface ThemeDef {
  id: ThemeId;
  name: string;
  description: { pl: string; en: string };
  /** Animated starfield behind the app */
  starfield?: boolean;
  /** Supports a light variant (only the house theme does) */
  light?: ThemeTokens;
  dark: ThemeTokens;
}

const larpifyDark: ThemeTokens = {
  accent: '#b5ff65', accentStrong: '#c9ff8a', accentFg: '#0a0b0d', logoAccent: '#b5ff65', logoCut: '#0a0b0d',
  bg: '#07080a', bgElev: '#0e1013', surface: '#14171b', surface2: '#1b1f24', surfaceHover: '#22272d',
  border: 'rgb(255 255 255 / 0.07)', fg: '#f3f5f0', fgMuted: '#a1a8a0', fgSubtle: '#6b726b', glass: 'rgb(16 18 21 / 0.72)',
  liked: ['#b5ff65', '#6fbf2a', '#1d3d0a'],
};

export const THEMES: ThemeDef[] = [
  {
    id: 'larpify',
    name: 'Larpify',
    description: { pl: 'Głęboka czerń, grafit i neonowa limonka.', en: 'Deep black, graphite and neon lime.' },
    dark: larpifyDark,
    light: {
      accent: '#b5ff65', accentStrong: '#5e9e10', accentFg: '#0a0b0d', logoAccent: '#6cbf1a', logoCut: '#f6f7f3',
      bg: '#f4f5f1', bgElev: '#ffffff', surface: '#ffffff', surface2: '#eef0ea', surfaceHover: '#e6e9e1',
      border: 'rgb(10 12 14 / 0.08)', fg: '#0b0c0e', fgMuted: '#555c55', fgSubtle: '#8a918a', glass: 'rgb(255 255 255 / 0.75)',
      liked: ['#b5ff65', '#6fbf2a', '#1d3d0a'],
    },
  },
  {
    id: 'cosmos',
    name: 'Cosmos',
    description: { pl: 'Nocne niebo z migoczącymi gwiazdami i fioletową poświatą.', en: 'Night sky with twinkling stars and violet glow.' },
    starfield: true,
    dark: {
      accent: '#a98bff', accentStrong: '#c4b0ff', accentFg: '#0b0820', logoAccent: '#b9a2ff', logoCut: '#0b0820',
      bg: '#04030c', bgElev: 'rgb(14 12 32 / 0.92)', surface: 'rgb(12 10 28 / 0.62)', surface2: 'rgb(40 34 80 / 0.45)',
      surfaceHover: 'rgb(70 60 130 / 0.38)', border: 'rgb(170 150 255 / 0.12)', fg: '#eeeaff', fgMuted: '#a49fc6', fgSubtle: '#6c6890',
      glass: 'rgb(12 10 30 / 0.7)', liked: ['#c4b0ff', '#7b5cff', '#1c1250'],
    },
  },
  {
    id: 'velvet',
    name: 'Velvet',
    description: { pl: 'Śliwkowy grafit z różowymi akcentami.', en: 'Plum graphite with pink accents.' },
    dark: {
      accent: '#f0628a', accentStrong: '#c8a2ff', accentFg: '#1a0e14', logoAccent: '#f0628a', logoCut: '#1e1c2a',
      bg: '#16151f', bgElev: '#201e2c', surface: '#1e1c2a', surface2: '#2a2838', surfaceHover: '#343146',
      border: 'rgb(255 255 255 / 0.06)', fg: '#efeaf6', fgMuted: '#a7a1b8', fgSubtle: '#6f6a82', glass: 'rgb(30 28 42 / 0.78)',
      liked: ['#c8a2ff', '#f0628a', '#3a1530'],
    },
  },
  {
    id: 'nord',
    name: 'Nord',
    description: { pl: 'Chłodna, arktyczna paleta w odcieniach szarości i lodu.', en: 'Cool arctic palette of greys and ice.' },
    dark: {
      accent: '#88c0d0', accentStrong: '#8fbcbb', accentFg: '#2e3440', logoAccent: '#88c0d0', logoCut: '#2e3440',
      bg: '#242933', bgElev: '#2e3440', surface: '#2e3440', surface2: '#3b4252', surfaceHover: '#434c5e',
      border: 'rgb(216 222 233 / 0.07)', fg: '#eceff4', fgMuted: '#b6bfcf', fgSubtle: '#7b8496', glass: 'rgb(46 52 64 / 0.8)',
      liked: ['#8fbcbb', '#5e81ac', '#2e3440'],
    },
  },
  {
    id: 'comfy',
    name: 'Comfy',
    description: { pl: 'Granatowy zmierzch z miękkim błękitem.', en: 'Navy dusk with soft blue.' },
    dark: {
      accent: '#7aa2ff', accentStrong: '#9db9ff', accentFg: '#0c1222', logoAccent: '#7aa2ff', logoCut: '#141a2b',
      bg: '#0f1422', bgElev: '#171e30', surface: '#151c2e', surface2: '#1f2840', surfaceHover: '#28334f',
      border: 'rgb(160 180 255 / 0.08)', fg: '#e8edfb', fgMuted: '#a0aac4', fgSubtle: '#66708c', glass: 'rgb(20 26 44 / 0.78)',
      liked: ['#9db9ff', '#5a6fd8', '#151c40'],
    },
  },
  {
    id: 'emerald',
    name: 'Emerald',
    description: { pl: 'Odważny, zielony panel boczny na czarnym tle.', en: 'Bold green sidebar on black.' },
    dark: {
      accent: '#2ee37a', accentStrong: '#5cf29a', accentFg: '#03140a', logoAccent: '#2ee37a', logoCut: '#03140a',
      bg: '#050706', bgElev: '#0d110f', surface: '#0f1311', surface2: '#18201b', surfaceHover: '#212b25',
      border: 'rgb(255 255 255 / 0.06)', fg: '#f1f7f3', fgMuted: '#9aa89f', fgSubtle: '#637068', glass: 'rgb(12 16 14 / 0.78)',
      liked: ['#5cf29a', '#1aa956', '#053019'],
      sidebar: '#2ee37a', sidebarFg: '#03140a', sidebarFgMuted: 'rgb(3 20 10 / 0.68)',
    },
  },
  {
    id: 'bloom',
    name: 'Bloom',
    description: { pl: 'Liliowy panel i miękkie, kwiatowe tony.', en: 'Lilac sidebar and soft floral tones.' },
    dark: {
      accent: '#d7b4ff', accentStrong: '#e6ccff', accentFg: '#1d1030', logoAccent: '#d7b4ff', logoCut: '#1d1030',
      bg: '#121016', bgElev: '#1b1820', surface: '#1a171f', surface2: '#26222d', surfaceHover: '#302b39',
      border: 'rgb(230 200 255 / 0.08)', fg: '#f4eefb', fgMuted: '#b1a7bf', fgSubtle: '#776d86', glass: 'rgb(26 23 31 / 0.8)',
      liked: ['#f3e3ff', '#b98cf0', '#3b2160'],
      sidebar: '#cfa9fb', sidebarFg: '#22123a', sidebarFgMuted: 'rgb(34 18 58 / 0.65)',
    },
  },
  {
    id: 'crimson',
    name: 'Crimson OLED',
    description: { pl: 'Czysta czerń OLED z ostrym czerwonym neonem.', en: 'Pure OLED black with sharp crimson neon.' },
    dark: {
      accent: '#ff3355', accentStrong: '#ff5c77', accentFg: '#190308', logoAccent: '#ff3355', logoCut: '#000000',
      bg: '#000000', bgElev: '#09090b', surface: '#0c0c0f', surface2: '#16161b', surfaceHover: '#22181d',
      border: 'rgb(255 51 85 / 0.14)', fg: '#f7f3f4', fgMuted: '#a6989b', fgSubtle: '#6b5e61', glass: 'rgb(10 8 10 / 0.82)',
      liked: ['#ff5c77', '#d9163a', '#3b0510'],
    },
  },
  {
    id: 'sunset',
    name: 'Amber Sunset',
    description: { pl: 'Ciepły bursztyn i złoty zachód na głębokim espresso.', en: 'Warm amber and golden dusk on deep espresso.' },
    dark: {
      accent: '#ff9e43', accentStrong: '#ffba73', accentFg: '#1f1002', logoAccent: '#ff9e43', logoCut: '#140c06',
      bg: '#110c09', bgElev: '#1b130e', surface: '#19120d', surface2: '#261b14', surfaceHover: '#33241b',
      border: 'rgb(255 180 110 / 0.1)', fg: '#fbf3ec', fgMuted: '#bfa898', fgSubtle: '#7d685a', glass: 'rgb(25 18 13 / 0.8)',
      liked: ['#ffba73', '#ff5e62', '#47150a'],
    },
  },
  {
    id: 'cyber',
    name: 'Cyberpunk',
    description: { pl: 'Elektryczny cyjan i nocne niebo w stylu synthwave.', en: 'Electric cyan and synthwave night sky.' },
    starfield: true,
    dark: {
      accent: '#00f0ff', accentStrong: '#66f7ff', accentFg: '#02151a', logoAccent: '#00f0ff', logoCut: '#060814',
      bg: '#050712', bgElev: 'rgb(11 16 34 / 0.92)', surface: 'rgb(12 18 38 / 0.68)', surface2: 'rgb(24 34 68 / 0.55)',
      surfaceHover: 'rgb(0 240 255 / 0.14)', border: 'rgb(0 240 255 / 0.16)', fg: '#ebfaff', fgMuted: '#8eb2c9', fgSubtle: '#526f87',
      glass: 'rgb(9 14 30 / 0.78)', liked: ['#00f0ff', '#ff2a85', '#1a0938'],
    },
  },
  {
    id: 'sakura',
    name: 'Sakura',
    description: { pl: 'Delikatny japoński róż na miękkim ciemnym tle.', en: 'Soft Japanese blossom pink on warm charcoal.' },
    dark: {
      accent: '#ff8fb8', accentStrong: '#ffb3cf', accentFg: '#240b15', logoAccent: '#ff8fb8', logoCut: '#181316',
      bg: '#130f12', bgElev: '#1d161b', surface: '#1b1519', surface2: '#281f25', surfaceHover: '#352831',
      border: 'rgb(255 180 210 / 0.1)', fg: '#fcf2f6', fgMuted: '#bca3ae', fgSubtle: '#7a636e', glass: 'rgb(27 21 25 / 0.8)',
      liked: ['#ffc4db', '#ff7aa8', '#4a172b'],
      sidebar: '#221920', sidebarFg: '#fcf2f6', sidebarFgMuted: 'rgb(252 242 246 / 0.66)',
    },
  },
];

export const getTheme = (id: string | undefined): ThemeDef => THEMES.find((t) => t.id === id) ?? THEMES[0];

const VAR_MAP: Array<[keyof ThemeTokens, string]> = [
  ['accent', '--accent'], ['accentStrong', '--accent-strong'], ['accentFg', '--accent-fg'], ['logoAccent', '--logo-accent'],
  ['logoCut', '--logo-cut'], ['bg', '--bg'], ['bgElev', '--bg-elev'], ['surface', '--surface'], ['surface2', '--surface-2'],
  ['surfaceHover', '--surface-hover'], ['border', '--border'], ['fg', '--fg'], ['fgMuted', '--fg-muted'],
  ['fgSubtle', '--fg-subtle'], ['glass', '--glass'],
];

/** Resolves which token set is active for a theme + light/dark mode. */
export function resolveTokens(theme: ThemeDef, wantDark: boolean): { tokens: ThemeTokens; dark: boolean } {
  if (!wantDark && theme.light) return { tokens: theme.light, dark: false };
  return { tokens: theme.dark, dark: true };
}

export function applyTheme(theme: ThemeDef, wantDark: boolean, root: HTMLElement = document.documentElement): boolean {
  const { tokens, dark } = resolveTokens(theme, wantDark);
  for (const [key, cssVar] of VAR_MAP) root.style.setProperty(cssVar, tokens[key] as string);
  root.style.setProperty('--liked-1', tokens.liked[0]);
  root.style.setProperty('--liked-2', tokens.liked[1]);
  root.style.setProperty('--liked-3', tokens.liked[2]);
  root.style.setProperty('--sidebar-bg', tokens.sidebar ?? tokens.surface);
  root.style.setProperty('--sidebar-fg', tokens.sidebarFg ?? tokens.fg);
  root.style.setProperty('--sidebar-fg-muted', tokens.sidebarFgMuted ?? tokens.fgMuted);
  root.style.setProperty('--sidebar-hover', tokens.sidebar ? 'rgb(0 0 0 / 0.12)' : tokens.surfaceHover);
  root.style.setProperty('--sidebar-accent', tokens.sidebarFg ?? tokens.accent);
  root.style.setProperty('--sidebar-logo', tokens.sidebarFg ?? tokens.logoAccent);
  root.style.setProperty('--sidebar-logo-cut', tokens.sidebar ?? tokens.logoCut);
  root.dataset.theme = theme.id;
  root.classList.toggle('light', !dark);
  root.classList.toggle('dark', dark);
  root.style.colorScheme = dark ? 'dark' : 'light';
  return dark;
}
