import { describe, expect, it } from 'vitest';
import { DEFAULT_CUSTOM_COLORS } from '../src/theme/customColors';
import { DEFAULT_GUI_LAYOUT } from '../src/theme/guiLayout';
import { decodeLook, encodeLook } from '../src/theme/savedLooks';

describe('look codes', () => {
  const look = { name: 'Noc ziomka żółć', gui: { ...DEFAULT_GUI_LAYOUT, customized: true, showPlayerDj: false }, colors: { ...DEFAULT_CUSTOM_COLORS, enabled: true }, theme: 'oled' as const };

  it('arrives as it was sent, Polish letters included', () => {
    expect(decodeLook(encodeLook(look))).toEqual(look);
  });

  it('refuses what is not a look and tidies what is odd', () => {
    expect(decodeLook('hello')).toBeNull();
    expect(decodeLook('LARP-LOOK:!!!')).toBeNull();
    const odd = decodeLook(encodeLook({ ...look, theme: 'nope' as never, gui: { playerHeight: 9999 } as never }))!;
    expect(odd.theme).not.toBe('nope');
    expect(odd.gui.playerHeight).toBeLessThan(9999);
  });
});
