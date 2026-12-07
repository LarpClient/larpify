import { describe, it, expect } from 'vitest';
import { vividAccent } from '../src/theme/DynamicTheme';
import { THEMES, getTheme } from '../src/theme/themes';

describe('vividAccent (Lucid dynamic theme)', () => {
  it('turns a dark, toned-down artwork colour into a bright accent', () => {
    const out = vividAccent('#2a3a1c');
    const n = parseInt(out.slice(1), 16);
    const lum = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
    expect(out).toMatch(/^#[0-9a-f]{6}$/);
    expect(lum).toBeGreaterThan(130);
  });
  it('keeps the hue (red stays red)', () => {
    const out = vividAccent('#5a1010');
    const n = parseInt(out.slice(1), 16);
    expect((n >> 16) & 255).toBeGreaterThan((n >> 8) & 255);
  });
  it('falls back on invalid input', () => {
    expect(vividAccent('nope')).toBe('#8ab4f8');
  });
});

describe('theme catalogue', () => {
  const keys = ['accent', 'accentStrong', 'accentFg', 'logoAccent', 'logoCut', 'bg', 'bgElev', 'surface', 'surface2', 'surfaceHover', 'border', 'fg', 'fgMuted', 'fgSubtle', 'glass'] as const;
  it('has unique ids and complete token sets', () => {
    expect(new Set(THEMES.map((t) => t.id)).size).toBe(THEMES.length);
    for (const th of THEMES) {
      for (const tokens of [th.dark, th.light].filter(Boolean)) {
        for (const k of keys) expect(tokens![k], `${th.id}.${k}`).toBeTruthy();
        expect(tokens!.liked).toHaveLength(3);
      }
    }
  });
  it('includes the community palettes', () => {
    for (const id of ['fluent', 'bloom-neon', 'lucid', 'spotify-dark', 'neko', 'dracula', 'blossom', 'catppuccin', 'rose-pine', 'everforest'] as const) {
      expect(getTheme(id).id).toBe(id);
      expect(getTheme(id).group).toBe('community');
    }
  });
});
