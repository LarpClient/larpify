/** True full screen for the desktop window: covers the taskbar, unlike maximising. */
import { create } from 'zustand';
import { isDesktop } from './platform';
import { useSettings } from '@/stores/settings';
import { useUi } from '@/stores/ui';
import { translate } from '@/i18n';

export const useWindowFullscreen = create<{ on: boolean }>()(() => ({ on: false }));

let restoreMaximized = false;

export async function toggleWindowFullscreen(force?: boolean): Promise<void> {
  if (!isDesktop()) return;
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  const win = getCurrentWindow();
  const current = await win.isFullscreen();
  const next = force ?? !current;
  if (next === current) return;
  if (next) {
    // Windows keeps the taskbar on top of a maximised borderless window, so restore it first.
    restoreMaximized = await win.isMaximized();
    if (restoreMaximized) await win.unmaximize();
    await win.setFullscreen(true);
    useUi.getState().toast(translate(useSettings.getState().language, 'window.fullscreenHint'), 'info');
  } else {
    await win.setFullscreen(false);
    if (restoreMaximized) await win.maximize();
  }
  useWindowFullscreen.setState({ on: next });
}
