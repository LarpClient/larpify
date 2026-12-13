/**
 * Larpify colour themes. Each theme is a set of CSS custom properties applied
 * to <html>. Palettes are original, inspired by popular community styles
 * (space, sleek, nord, comfy, vivid sidebar, bloom) — no assets are copied.
 * The 'community' group uses the colour palettes of popular Spicetify themes; their look
 * (shapes, spacing, chrome) is recreated in index.css under html[data-theme="…"]. No assets are copied.
 */
export type ThemeId =
  | 'larpify'
  | 'oled'
  | 'liquid-glass'
  | 'cosmos'
  | 'velvet'
  | 'nord'
  | 'comfy'
  | 'emerald'
  | 'bloom'
  | 'crimson'
  | 'sunset'
  | 'cyber'
  | 'sakura'
  | 'fluent'
  | 'bloom-neon'
  | 'lucid'
  | 'spotify-dark'
  | 'neko'
  | 'dracula'
  | 'blossom'
  | 'catppuccin'
  | 'rose-pine'
  | 'everforest';

export type ThemeGroup = 'larpify' | 'community';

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
  /** 'community' = based on popular Spicetify themes (palette + look in index.css; no assets copied) */
  group?: ThemeGroup;
  /** Where the palette comes from, shown in the picker */
  credit?: string;
  /** Accent and tints follow the dominant colour of the current artwork (via --dyn) */
  dynamic?: boolean;
  /** Blurred artwork of the current track behind the translucent panels */
  artBackdrop?: boolean;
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
    id: 'liquid-glass',
    name: 'Liquid Glass',
    artBackdrop: true,
    description: { pl: 'Płynne szkło: przezroczyste, rozmyte panele z połyskiem i pływające paski nad kolorami okładki.', en: 'Translucent, blurred panels with a glossy rim and floating bars over the colours of the cover.' },
    dark: {
      accent: '#b39dff', accentStrong: '#cbbcff', accentFg: '#14082e', logoAccent: '#b39dff', logoCut: '#0b0c12',
      bg: '#0b0c12', bgElev: '#1a1c26', surface: 'rgb(255 255 255 / 0.06)', surface2: 'rgb(255 255 255 / 0.10)', surfaceHover: 'rgb(255 255 255 / 0.15)',
      border: 'rgb(255 255 255 / 0.14)', fg: '#ffffff', fgMuted: '#c9c9d6', fgSubtle: '#9494a6', glass: 'rgb(28 30 42 / 0.55)',
      liked: ['#cbbcff', '#7c5cff', '#22104d'],
    },
  },
  {
    id: 'oled',
    name: 'OLED Black',
    description: { pl: 'Prawdziwa czerń bez poświat i rozmyć. Na ekranach OLED czarne piksele są wyłączone.', en: 'True black with no glows or blur. OLED screens switch black pixels off.' },
    dark: {
      accent: '#b5ff65', accentStrong: '#c9ff8a', accentFg: '#000000', logoAccent: '#b5ff65', logoCut: '#000000',
      bg: '#000000', bgElev: '#0a0a0a', surface: '#000000', surface2: '#0d0d0d', surfaceHover: '#181818',
      border: 'rgb(255 255 255 / 0.10)', fg: '#ffffff', fgMuted: '#a3a3a3', fgSubtle: '#6b6b6b', glass: '#000000',
      liked: ['#b5ff65', '#4f8a1c', '#0c1a03'],
    },
  },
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
  // ── Community palettes (based on Spicetify themes; colours only) ─────────
  {
    id: 'fluent',
    name: 'Fluent',
    group: 'community',
    credit: 'williamckha/spicetify-fluent',
    description: { pl: 'Wygląd Windows 11: płaski panel boczny, zaokrąglone okna i niebieski wskaźnik. Jasny i ciemny.', en: 'Windows 11 look: flush sidebar, rounded panes and a blue indicator. Light and dark.' },
    dark: {
      accent: '#00befd', accentStrong: '#60d6ff', accentFg: '#001a24', logoAccent: '#00befd', logoCut: '#202020',
      bg: '#202020', bgElev: '#2b2b2b', surface: '#272727', surface2: '#323232', surfaceHover: '#3a3a3a',
      border: 'rgb(255 255 255 / 0.06)', fg: '#ffffff', fgMuted: '#b4b4b4', fgSubtle: '#7a7a7a', glass: 'rgb(32 32 32 / 0.82)',
      liked: ['#60d6ff', '#0078d4', '#002b4d'],
    },
    light: {
      accent: '#006bba', accentStrong: '#005a9e', accentFg: '#ffffff', logoAccent: '#006bba', logoCut: '#f9f9f9',
      bg: '#f3f3f3', bgElev: '#ffffff', surface: '#f9f9f9', surface2: '#eeeeee', surfaceHover: '#e5e5e5',
      border: 'rgb(0 0 0 / 0.07)', fg: '#1b1b1b', fgMuted: '#5f5f5f', fgSubtle: '#8a8a8a', glass: 'rgb(249 249 249 / 0.85)',
      liked: ['#60d6ff', '#006bba', '#002b4d'],
    },
  },
  {
    id: 'bloom-neon',
    name: 'Bloom Neon',
    group: 'community',
    credit: 'nimsandu/spicetify-bloom',
    description: { pl: 'Akryl w stylu Fluent z obrysowanymi panelami i świecącym miętowym neonem. Jasny i ciemny.', en: 'Fluent-style acrylic with outlined panels and a glowing mint neon. Light and dark.' },
    dark: {
      accent: '#00ffa1', accentStrong: '#66ffc4', accentFg: '#00281a', logoAccent: '#00ffa1', logoCut: '#121316',
      bg: '#121316', bgElev: '#202330', surface: '#16161d', surface2: '#22222a', surfaceHover: '#30303a',
      border: 'rgb(255 255 255 / 0.06)', fg: '#ffffff', fgMuted: '#a5a5ad', fgSubtle: '#6c6c75', glass: 'rgb(20 20 26 / 0.84)',
      liked: ['#66ffc4', '#00c47c', '#00331f'],
    },
    light: {
      accent: '#006bba', accentStrong: '#005a9e', accentFg: '#ffffff', logoAccent: '#006bba', logoCut: '#f9f9f9',
      bg: '#f3f3f3', bgElev: '#ffffff', surface: '#f9f9f9', surface2: '#ececec', surfaceHover: '#e6e6e6',
      border: 'rgb(0 0 0 / 0.07)', fg: '#1b1b1b', fgMuted: '#6d6d6d', fgSubtle: '#9a9a9a', glass: 'rgb(249 249 249 / 0.85)',
      liked: ['#66ffc4', '#00a86b', '#00331f'],
    },
  },
  {
    id: 'lucid',
    name: 'Lucid',
    group: 'community',
    credit: 'sanoojes/spicetify-lucid',
    dynamic: true,
    artBackdrop: true,
    description: { pl: 'Szklane panele nad rozmytą okładką, pływający odtwarzacz, a kolory same dopasowują się do utworu.', en: 'Frosted glass over the blurred cover, a floating player, and colours that follow the track.' },
    dark: {
      accent: 'var(--dyn, #8ab4f8)', accentStrong: 'color-mix(in srgb, var(--dyn, #8ab4f8) 65%, white)', accentFg: 'var(--dyn-fg, #0b0d12)',
      logoAccent: 'var(--dyn, #8ab4f8)', logoCut: '#0b0c10',
      bg: 'color-mix(in srgb, var(--dyn, #8ab4f8) 6%, #08090c)', bgElev: 'color-mix(in srgb, var(--dyn, #8ab4f8) 10%, rgb(18 19 24 / 0.92))',
      surface: 'color-mix(in srgb, var(--dyn, #8ab4f8) 8%, rgb(16 17 22 / 0.58))', surface2: 'color-mix(in srgb, var(--dyn, #8ab4f8) 14%, rgb(40 42 50 / 0.55))',
      surfaceHover: 'color-mix(in srgb, var(--dyn, #8ab4f8) 22%, rgb(60 62 72 / 0.5))', border: 'color-mix(in srgb, var(--dyn, #8ab4f8) 16%, transparent)',
      fg: '#f3f4f8', fgMuted: '#b4b7c3', fgSubtle: '#777b88', glass: 'color-mix(in srgb, var(--dyn, #8ab4f8) 8%, rgb(14 15 20 / 0.78))',
      liked: ['color-mix(in srgb, var(--dyn, #8ab4f8) 70%, white)', 'var(--dyn, #8ab4f8)', 'color-mix(in srgb, var(--dyn, #8ab4f8) 30%, black)'],
    },
  },
  {
    id: 'spotify-dark',
    name: 'Midnight Dark',
    group: 'community',
    credit: 'SyndiShanX/Spotify-Dark',
    description: { pl: 'Czarne tło, grafitowe karty, biały przycisk odtwarzania i niebieski akcent.', en: 'Black background, charcoal cards, a white play button and a blue accent.' },
    dark: {
      accent: '#35afea', accentStrong: '#6cc6f1', accentFg: '#00131c', logoAccent: '#35afea', logoCut: '#000000',
      bg: '#000000', bgElev: '#181818', surface: '#121212', surface2: '#242424', surfaceHover: '#2a2a2a',
      border: 'rgb(255 255 255 / 0.07)', fg: '#ffffff', fgMuted: '#b3b3b3', fgSubtle: '#727272', glass: 'rgb(18 18 18 / 0.85)',
      liked: ['#6cc6f1', '#1e7fb8', '#062a40'],
    },
  },
  {
    id: 'neko',
    name: 'Neko',
    group: 'community',
    credit: 'Adrien5902/SpicetifyCat',
    description: { pl: 'Miękkie, bąbelkowe kształty, pływający odtwarzacz-pigułka i kocie łapki w tle.', en: 'Soft bubbly shapes, a floating pill player and little paw prints.' },
    dark: {
      accent: '#b693ce', accentStrong: '#eda1db', accentFg: '#1c1324', logoAccent: '#b693ce', logoCut: '#1a1620',
      bg: '#120f16', bgElev: '#1e1925', surface: '#1a1620', surface2: '#251f2d', surfaceHover: '#2f2839',
      border: 'rgb(214 190 235 / 0.09)', fg: '#f3eef8', fgMuted: '#b3a8bf', fgSubtle: '#786d85', glass: 'rgb(26 22 32 / 0.82)',
      liked: ['#eda1db', '#b693ce', '#3a2350'],
    },
  },
  {
    id: 'dracula',
    name: 'Dracula',
    group: 'community',
    credit: 'm0squdev/spicetify-dracula-theme',
    description: { pl: 'Ostre, obrysowane panele i fioletowo-różowy podpis Draculi.', en: 'Crisp outlined panels and the Dracula purple-to-pink signature.' },
    dark: {
      accent: '#bd93f9', accentStrong: '#ff79c6', accentFg: '#1e1530', logoAccent: '#bd93f9', logoCut: '#282a36',
      bg: '#21222c', bgElev: '#2c2e3b', surface: '#282a36', surface2: '#343746', surfaceHover: '#44475a',
      border: 'rgb(98 114 164 / 0.25)', fg: '#f8f8f2', fgMuted: '#b3b3c3', fgSubtle: '#6272a4', glass: 'rgb(40 42 54 / 0.85)',
      liked: ['#ff79c6', '#bd93f9', '#2a2340'],
    },
  },
  {
    id: 'blossom',
    name: 'Blossom',
    group: 'community',
    credit: 'spicetify/spicetify-themes · Blossom',
    description: { pl: 'Spokojne, pływające panele z równymi odstępami i osobnym odtwarzaczem.', en: 'Calm floating panels with even gaps and a separate player.' },
    dark: {
      accent: '#6d80a3', accentStrong: '#8da0c4', accentFg: '#0e1117', logoAccent: '#8da0c4', logoCut: '#1e2226',
      bg: '#1a1d21', bgElev: '#282e33', surface: '#1e2226', surface2: '#282e33', surfaceHover: '#323a41',
      border: 'rgb(255 255 255 / 0.06)', fg: '#ffffff', fgMuted: '#aaaaaa', fgSubtle: '#6f767d', glass: 'rgb(30 34 38 / 0.85)',
      liked: ['#8da0c4', '#4d5c78', '#1e2226'],
    },
  },
  {
    id: 'catppuccin',
    name: 'Catppuccin',
    group: 'community',
    credit: 'Comfy-Themes/Spicetify · Catppuccin',
    description: { pl: 'Styl Comfy: duże zaokrąglenia i pływające panele. Mocha w ciemnym, Latte w jasnym.', en: 'Comfy style: big rounded corners and floating panels. Mocha dark, Latte light.' },
    dark: {
      accent: '#89b4fa', accentStrong: '#74c7ec', accentFg: '#11111b', logoAccent: '#89b4fa', logoCut: '#1e1e2e',
      bg: '#11111b', bgElev: '#181825', surface: '#1e1e2e', surface2: '#313244', surfaceHover: '#45475a',
      border: 'rgb(205 214 244 / 0.08)', fg: '#cdd6f4', fgMuted: '#bac2de', fgSubtle: '#7f849c', glass: 'rgb(30 30 46 / 0.85)',
      liked: ['#f5c2e7', '#cba6f7', '#313244'],
    },
    light: {
      accent: '#1e66f5', accentStrong: '#209fb5', accentFg: '#ffffff', logoAccent: '#1e66f5', logoCut: '#eff1f5',
      bg: '#dce0e8', bgElev: '#e6e9ef', surface: '#eff1f5', surface2: '#e6e9ef', surfaceHover: '#ccd0da',
      border: 'rgb(76 79 105 / 0.12)', fg: '#4c4f69', fgMuted: '#5c5f77', fgSubtle: '#8c8fa1', glass: 'rgb(239 241 245 / 0.85)',
      liked: ['#ea76cb', '#8839ef', '#ccd0da'],
    },
  },
  {
    id: 'rose-pine',
    name: 'Rosé Pine',
    group: 'community',
    credit: 'Comfy-Themes/Spicetify · Rosé Pine',
    description: { pl: 'Styl Comfy z różanym akcentem; w jasnym trybie Dawn.', en: 'Comfy style with a rose accent; Dawn in light mode.' },
    dark: {
      accent: '#ebbcba', accentStrong: '#f6c177', accentFg: '#191724', logoAccent: '#ebbcba', logoCut: '#191724',
      bg: '#191724', bgElev: '#26233a', surface: '#1f1d2e', surface2: '#26233a', surfaceHover: '#403d52',
      border: 'rgb(224 222 244 / 0.08)', fg: '#e0def4', fgMuted: '#908caa', fgSubtle: '#6e6a86', glass: 'rgb(31 29 46 / 0.85)',
      liked: ['#ebbcba', '#c4a7e7', '#26233a'],
    },
    light: {
      accent: '#d7827e', accentStrong: '#b4637a', accentFg: '#fffaf3', logoAccent: '#d7827e', logoCut: '#fffaf3',
      bg: '#f2e9e1', bgElev: '#fffaf3', surface: '#fffaf3', surface2: '#f2e9e1', surfaceHover: '#dfdad9',
      border: 'rgb(87 82 121 / 0.1)', fg: '#575279', fgMuted: '#797593', fgSubtle: '#9893a5', glass: 'rgb(255 250 243 / 0.85)',
      liked: ['#ea9d34', '#d7827e', '#dfdad9'],
    },
  },
  {
    id: 'everforest',
    name: 'Everforest',
    group: 'community',
    credit: 'Comfy-Themes/Spicetify · Everforest',
    description: { pl: 'Styl Comfy w leśnej zieleni i ciepłym piasku.', en: 'Comfy style in forest green and warm sand.' },
    dark: {
      accent: '#a7c080', accentStrong: '#c5d4a6', accentFg: '#1e2326', logoAccent: '#a7c080', logoCut: '#272e33',
      bg: '#232a2e', bgElev: '#2d353b', surface: '#272e33', surface2: '#2e383c', surfaceHover: '#374145',
      border: 'rgb(211 198 170 / 0.08)', fg: '#d3c6aa', fgMuted: '#9aa79d', fgSubtle: '#7a8478', glass: 'rgb(39 46 51 / 0.85)',
      liked: ['#a7c080', '#83c092', '#2e383c'],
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
