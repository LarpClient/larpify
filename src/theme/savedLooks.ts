/** A person's own looks: layout, colours and theme under a name, shareable as one code. */
import { sanitizeCustomColors, type CustomColorsConfig } from './customColors';
import { sanitizeGuiLayout, type GuiLayoutConfig } from './guiLayout';
import { getTheme, type ThemeId } from './themes';

export interface SavedLook {
  id: string;
  name: string;
  gui: GuiLayoutConfig;
  colors: CustomColorsConfig;
  theme: ThemeId;
}

const PREFIX = 'LARP-LOOK:';
const NAME_LIMIT = 40;
export const cleanName = (name: string) => name.trim().slice(0, NAME_LIMIT);

export function encodeLook({ name, gui, colors, theme }: Omit<SavedLook, 'id'>): string {
  const bytes = new TextEncoder().encode(JSON.stringify({ name, gui, colors, theme }));
  return PREFIX + btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''));
}

/** Reads a friend's code; null when it is not one. Every value is checked, as it comes from outside. */
export function decodeLook(input: string): Omit<SavedLook, 'id'> | null {
  const text = input.trim();
  if (!text.startsWith(PREFIX) || text.length > 20_000) return null;
  try {
    const bytes = Uint8Array.from(atob(text.slice(PREFIX.length)), (c) => c.charCodeAt(0));
    const data = JSON.parse(new TextDecoder().decode(bytes)) as Partial<SavedLook> | null;
    if (!data || typeof data.gui !== 'object' || typeof data.colors !== 'object') return null;
    return {
      name: cleanName(typeof data.name === 'string' ? data.name : '') || '?',
      gui: sanitizeGuiLayout(data.gui),
      colors: sanitizeCustomColors(data.colors),
      theme: getTheme(data.theme).id,
    };
  } catch {
    return null;
  }
}
