import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMultiTapHandler } from '@/lib/multiTap';
import { eventToHotkeyBinding, MEDIA_PLAY_PAUSE_BINDING, MOD_CONTROL, MOD_SHIFT } from '@/lib/hotkey';

describe('createMultiTapHandler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('fires onSingle after delay on 1 tap', () => {
    const onSingle = vi.fn();
    const onDouble = vi.fn();
    const onTriple = vi.fn();
    const h = createMultiTapHandler({ delayMs: 300, onSingle, onDouble, onTriple });

    h.tap();
    vi.advanceTimersByTime(299);
    expect(onSingle).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onSingle).toHaveBeenCalledTimes(1);
    expect(onDouble).not.toHaveBeenCalled();
    expect(onTriple).not.toHaveBeenCalled();
  });

  it('fires onDouble after delay on 2 taps', () => {
    const onSingle = vi.fn();
    const onDouble = vi.fn();
    const onTriple = vi.fn();
    const h = createMultiTapHandler({ delayMs: 300, onSingle, onDouble, onTriple });

    h.tap();
    vi.advanceTimersByTime(120);
    h.tap();
    vi.advanceTimersByTime(300);

    expect(onSingle).not.toHaveBeenCalled();
    expect(onDouble).toHaveBeenCalledTimes(1);
    expect(onTriple).not.toHaveBeenCalled();
  });

  it('fires onTriple immediately on 3rd tap', () => {
    const onSingle = vi.fn();
    const onDouble = vi.fn();
    const onTriple = vi.fn();
    const h = createMultiTapHandler({ delayMs: 300, onSingle, onDouble, onTriple });

    h.tap();
    vi.advanceTimersByTime(100);
    h.tap();
    vi.advanceTimersByTime(100);
    h.tap();

    expect(onTriple).toHaveBeenCalledTimes(1);
    expect(onSingle).not.toHaveBeenCalled();
    expect(onDouble).not.toHaveBeenCalled();
  });
});

describe('eventToHotkeyBinding', () => {
  it('maps MediaPlayPause to VK_MEDIA_PLAY_PAUSE (0xB3)', () => {
    const b = eventToHotkeyBinding({ code: 'MediaPlayPause', key: 'MediaPlayPause', ctrlKey: false, altKey: false, shiftKey: false });
    expect(b).toEqual(MEDIA_PLAY_PAUSE_BINDING);
  });

  it('maps modified keys and ignores bare modifiers', () => {
    expect(eventToHotkeyBinding({ code: 'ControlLeft', key: 'Control', ctrlKey: true, altKey: false, shiftKey: false })).toBeNull();
    const b = eventToHotkeyBinding({ code: 'F13', key: 'F13', ctrlKey: true, altKey: false, shiftKey: true });
    expect(b).toEqual({
      label: 'Ctrl+Shift+F13',
      code: 'F13',
      vk: 0x7c,
      mods: MOD_CONTROL | MOD_SHIFT,
    });
  });
});
