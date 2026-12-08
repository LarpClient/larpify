import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GUI_LAYOUT,
  GUI_LIMITS,
  GUI_PRESETS,
  decodeHudCode,
  encodeHudCode,
  moveGuiPanel,
  movePlayerSection,
  sanitizeGuiLayout,
} from '@/theme/guiLayout';
import { toEngineVolume } from '@/player/store';
import { generateShadedColors, sanitizeCustomColors } from '@/theme/customColors';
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
      playerWidthPct: 10,
      playerHeight: 999,
      playerScale: 500,
      playerArtSize: 5,
      playerRadius: 999,
      progressHeight: 1,
      uiScale: 200,
      panelGap: -5,
      cardRadius: 100,
      cardWidth: 50,
      glassBlur: 99,
    });

    expect(sanitized.customized).toBe(true);
    expect(sanitized.sidebarWidth).toBe(GUI_LIMITS.sidebarWidth.max);
    expect(sanitized.rightPanelWidth).toBe(GUI_LIMITS.rightPanelWidth.min);
    expect(sanitized.playerWidthPct).toBe(GUI_LIMITS.playerWidthPct.min);
    expect(sanitized.playerHeight).toBe(GUI_LIMITS.playerHeight.max);
    expect(sanitized.playerScale).toBe(GUI_LIMITS.playerScale.max);
    expect(sanitized.playerArtSize).toBe(GUI_LIMITS.playerArtSize.min);
    expect(sanitized.playerRadius).toBe(GUI_LIMITS.playerRadius.max);
    expect(sanitized.progressHeight).toBe(GUI_LIMITS.progressHeight.min);
    expect(sanitized.uiScale).toBe(GUI_LIMITS.uiScale.max);
    expect(sanitized.panelGap).toBe(GUI_LIMITS.panelGap.min);
    expect(sanitized.cardRadius).toBe(GUI_LIMITS.cardRadius.max);
    expect(sanitized.cardWidth).toBe(GUI_LIMITS.cardWidth.min);
    expect(sanitized.glassBlur).toBe(GUI_LIMITS.glassBlur.max);
  });

  it('falls back to default panelOrder and playerSectionOrder when invalid', () => {
    const sanitized = sanitizeGuiLayout({
      panelOrder: ['sidebar', 'sidebar', 'main'] as unknown as typeof DEFAULT_GUI_LAYOUT.panelOrder,
      playerSectionOrder: ['track', 'track', 'tools'] as unknown as typeof DEFAULT_GUI_LAYOUT.playerSectionOrder,
    });
    expect(sanitized.panelOrder).toEqual(['sidebar', 'main', 'right']);
    expect(sanitized.playerSectionOrder).toEqual(['track', 'controls', 'tools']);
  });

  it('swaps panels and HUD sections cleanly without losing any element', () => {
    const step1 = moveGuiPanel(['sidebar', 'main', 'right'], 'sidebar', 1);
    expect(step1).toEqual(['main', 'sidebar', 'right']);

    const step2 = moveGuiPanel(step1, 'right', -1);
    expect(step2).toEqual(['main', 'right', 'sidebar']);

    const p1 = movePlayerSection(['track', 'controls', 'tools'], 'controls', -1);
    expect(p1).toEqual(['controls', 'track', 'tools']);
  });

  it('provides valid sanitized presets', () => {
    for (const preset of GUI_PRESETS) {
      const cfg = sanitizeGuiLayout({ ...DEFAULT_GUI_LAYOUT, ...preset.config });
      expect(cfg.panelOrder).toHaveLength(3);
      expect(cfg.playerSectionOrder).toHaveLength(3);
    }
  });

  it('round-trips HUD preset codes cleanly and rejects invalid strings', () => {
    const code = encodeHudCode({ playerWidthPct: 78, playerHeight: 72, showPlayerSpeed: false });
    expect(code.startsWith('LARPIFY-HUD:')).toBe(true);
    const decoded = decodeHudCode(code);
    expect(decoded).not.toBeNull();
    expect(decoded?.customized).toBe(true);
    expect(decoded?.playerWidthPct).toBe(78);
    expect(decoded?.playerHeight).toBe(72);
    expect(decoded?.showPlayerSpeed).toBe(false);
    expect(decodeHudCode('not-a-valid-code')).toBeNull();
  });

  it('applies per-source volume normalization when enabled', () => {
    const raw = toEngineVolume(80, 'spotify', false);
    const normSpotify = toEngineVolume(80, 'spotify', true);
    const normSoundcloud = toEngineVolume(80, 'soundcloud', true);
    expect(normSpotify).toBeLessThan(raw);
    expect(normSoundcloud).toBeGreaterThan(normSpotify);
    expect(toEngineVolume(0, 'spotify', true)).toBe(0);
  });

  it('generates a full valid shaded hex palette from a single seed color', () => {
    const shades = generateShadedColors('#ff4d8d');
    for (const val of Object.values(shades)) {
      expect(val).toMatch(/^#[0-9a-f]{6}$/);
    }
    const sanitized = sanitizeCustomColors({ enabled: true, mode: 'custom', accent: '#abc', bg: 'bad-hex' });
    expect(sanitized.accent).toBe('#aabbcc');
    expect(sanitized.bg).toBe('#07080a');
  });
});
