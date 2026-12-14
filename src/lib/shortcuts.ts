import { toggleWindowFullscreen, useWindowFullscreen } from './windowFullscreen';
import { usePlayer, useClock } from '@/player/store';
import { useUi } from '@/stores/ui';

/** Global keyboard shortcuts (ignored while typing in inputs). */
export function registerShortcuts(): () => void {
  // Whether focus was moved with the keyboard, not left behind by a click.
  let byKeyboard = false;
  const onPointer = () => { byKeyboard = false; };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Tab' || e.key.startsWith('Arrow')) byKeyboard = true;
    // Ctrl/Cmd+K toggles the modal Command Palette everywhere, even while typing.
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      const ui = useUi.getState();
      ui.setCommandPaletteOpen(!ui.commandPaletteOpen);
      return;
    }
    // F11 covers the whole screen, taskbar included; Esc leaves it.
    if (e.key === 'F11' || (e.key === 'Escape' && useWindowFullscreen.getState().on && !useUi.getState().fullscreen)) {
      e.preventDefault();
      void toggleWindowFullscreen(e.key === 'F11' ? undefined : false);
      return;
    }
    // Alt+←/→: history back/forward (also while typing, like a browser).
    if (e.altKey && !e.ctrlKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent('larpify:navigate', { detail: e.key === 'ArrowLeft' ? -1 : 1 }));
      return;
    }
    const el = e.target as HTMLElement | null;
    // A slider keeps focus after it is dragged. Only the arrows belong to it, so Space
    // and the other shortcuts must keep working.
    const slider = el?.tagName === 'INPUT' && (el as HTMLInputElement).type === 'range';
    if (slider ? e.key.startsWith('Arrow') : el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
    const p = usePlayer.getState();
    // Shift+/ is "?" on most layouts; match by physical key too.
    const key = e.code === 'Slash' && e.shiftKey ? '?' : e.key;
    switch (key) {
      case '/':
        e.preventDefault();
        useUi.getState().setFullscreen(false);
        window.dispatchEvent(new Event('larpify:search'));
        break;
      case '?':
        e.preventDefault();
        useUi.getState().setShortcutsOpen(true);
        break;
      case ' ':
        // A button reached with Tab keeps Space; one that was only clicked does not.
        if (el?.tagName === 'BUTTON') {
          if (byKeyboard) return;
          el.blur();
        }
        e.preventDefault();
        p.togglePlay();
        break;
      case 'ArrowRight':
        if (e.shiftKey) p.next(true);
        else if (e.ctrlKey) p.seek(useClock.getState().position + 10);
        else return;
        break;
      case 'ArrowLeft':
        if (e.shiftKey) p.prev();
        else if (e.ctrlKey) p.seek(Math.max(0, useClock.getState().position - 10));
        else return;
        break;
      case 'ArrowUp':
        if (!e.ctrlKey) return;
        e.preventDefault();
        p.setVolume(p.volume + 5);
        break;
      case 'ArrowDown':
        if (!e.ctrlKey) return;
        e.preventDefault();
        p.setVolume(p.volume - 5);
        break;
      case 'm': case 'M': case 's': case 'S': case 'r': case 'R': case 'l': case 'L': case 'q': case 'Q': case 'f': case 'F':
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        letterShortcut(key.toLowerCase());
        break;
      default: return;
    }
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('pointerdown', onPointer, true);
  return () => {
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('pointerdown', onPointer, true);
  };
}

function letterShortcut(k: string) {
  const p = usePlayer.getState();
  const ui = useUi.getState();
  switch (k) {
    case 'm': p.toggleMute(); break;
    case 's': p.toggleShuffle(); break;
    case 'r': p.cycleRepeat(); break;
    case 'l': ui.openPanel('lyrics'); break;
    case 'q': ui.openPanel('queue'); break;
    case 'f': ui.setFullscreen(!ui.fullscreen); break;
  }
}
