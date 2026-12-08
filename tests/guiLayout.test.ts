import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GUI_LAYOUT,
  GUI_LIMITS,
  moveGuiPanel,
  sanitizeGuiLayout,
} from '@/theme/guiLayout';
import { useSettings } from '@/stores/settings';

describe('GUI layout config', () => {
  it('defaults the primary theme to Lucid', () => {
    expect(useSettings.getState().colorTheme).toBe('lucid');
  });

  it('clamps out-of-range numeric values to safe limits', () => {
    const sanitized = sanitizeGuiLayout({
      customized: true,
      sidebarWidth: 9999,
      rightPanelWidth: 10,
      playerHeight: 999,
      panelGap: -5,
      cardRadius: 100,
      cardWidth: 50,
    });

    expect(sanitized.customized).toBe(true);
    expect(sanitized.sidebarWidth).toBe(GUI_LIMITS.sidebarWidth.max);
    expect(sanitized.rightPanelWidth).toBe(GUI_LIMITS.rightPanelWidth.min);
    expect(sanitized.playerHeight).toBe(GUI_LIMITS.playerHeight.max);
    expect(sanitized.panelGap).toBe(GUI_LIMITS.panelGap.min);
    expect(sanitized.cardRadius).toBe(GUI_LIMITS.cardRadius.max);
    expect(sanitized.cardWidth).toBe(GUI_LIMITS.cardWidth.min);
  });

  it('falls back to default panelOrder when input is invalid or duplicated', () => {
    const sanitized = sanitizeGuiLayout({
      panelOrder: ['sidebar', 'sidebar', 'main'] as unknown as typeof DEFAULT_GUI_LAYOUT.panelOrder,
    });
    expect(sanitized.panelOrder).toEqual(['sidebar', 'main', 'right']);
  });

  it('swaps panels left and right cleanly without losing any panel', () => {
    const step1 = moveGuiPanel(['sidebar', 'main', 'right'], 'sidebar', 1);
    expect(step1).toEqual(['main', 'sidebar', 'right']);

    const step2 = moveGuiPanel(step1, 'right', -1);
    expect(step2).toEqual(['main', 'right', 'sidebar']);

    // Out-of-bounds move is a no-op
    const unchanged = moveGuiPanel(step2, 'main', -1);
    expect(unchanged).toEqual(['main', 'right', 'sidebar']);
  });
});
