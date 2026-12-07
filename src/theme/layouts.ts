export type LayoutId = 'classic' | 'floating' | 'topbar' | 'compact' | 'focus';

export interface LayoutDef {
  id: LayoutId;
  name: { pl: string; en: string };
  description: { pl: string; en: string };
}

export const LAYOUTS: LayoutDef[] = [
  {
    id: 'classic',
    name: { pl: 'Klasyczny', en: 'Classic' },
    description: { pl: 'Lewy panel, środek, prawy podgląd i dolny odtwarzacz.', en: 'Left sidebar, main view, right panel and bottom player.' },
  },
  {
    id: 'floating',
    name: { pl: 'Pływający Dock', en: 'Floating Dock' },
    description: { pl: 'Szklany, lewitujący pasek odtwarzacza i miękkie zaokrąglenia.', en: 'Floating glass player dock with softer rounded cards.' },
  },
  {
    id: 'topbar',
    name: { pl: 'Studio (Góra)', en: 'Studio Top' },
    description: { pl: 'Odtwarzacz przeniesiony na górę, maksimum miejsca pod spodem.', en: 'Player bar moved to the top with full-height workspace below.' },
  },
  {
    id: 'compact',
    name: { pl: 'Kompaktowy Pro', en: 'Compact Pro' },
    description: { pl: 'Ciaśniejsze odstępy i smukły odtwarzacz — więcej utworów naraz.', en: 'Tighter spacing and slim player bar for maximum density.' },
  },
  {
    id: 'focus',
    name: { pl: 'Focus (Odwrócony)', en: 'Focus Reversed' },
    description: { pl: 'Pasek boczny po prawej i minimalistyczny, bezramkowy widok.', en: 'Right-hand sidebar with a clean, frameless minimal look.' },
  },
];

export const getLayout = (id: string | undefined): LayoutDef => LAYOUTS.find((l) => l.id === id) ?? LAYOUTS[0];
