import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerShortcuts } from '@/lib/shortcuts';
import { usePlayer } from '@/player/store';

const press = (target: HTMLElement, key: string) => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target.dispatchEvent(e);
  return e;
};
const input = (type: string) => {
  const el = document.body.appendChild(document.createElement('input'));
  el.type = type;
  return el;
};

describe('Space after using a slider', () => {
  const togglePlay = vi.fn();
  let off: () => void;
  beforeEach(() => {
    togglePlay.mockReset();
    usePlayer.setState({ togglePlay });
    off = registerShortcuts();
  });
  afterEach(() => {
    off();
    document.body.innerHTML = '';
  });

  it('pauses with the seek bar focused, leaving the arrows to the bar', () => {
    const bar = input('range');
    expect(press(bar, ' ').defaultPrevented).toBe(true);
    expect(togglePlay).toHaveBeenCalledTimes(1);
    expect(press(bar, 'ArrowRight').defaultPrevented).toBe(false);
  });

  it('still types a space in a text field', () => {
    expect(press(input('text'), ' ').defaultPrevented).toBe(false);
    expect(togglePlay).not.toHaveBeenCalled();
  });
});
