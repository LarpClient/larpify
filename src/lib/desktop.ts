import { isTauri } from './platform';
import { useSettings } from '@/stores/settings';
import { usePlayer } from '@/player/store';
import { useLibrary } from '@/stores/library';
import { useUi } from '@/stores/ui';
import { translate } from '@/i18n';
import { artistNames } from './utils';

/**
 * Desktop-only wiring: close-to-tray preference, tray menu actions
 * (play/pause, next, previous), tray tooltip, Discord Rich Presence,
 * and global keyboard shortcuts.
 */
export function startDesktopIntegration(): () => void {
  if (!isTauri()) return () => {};
  let disposed = false;
  const cleanups: Array<() => void> = [];

  void (async () => {
    const [{ invoke }, { listen }] = await Promise.all([import('@tauri-apps/api/core'), import('@tauri-apps/api/event')]);
    if (disposed) return;

    const syncClose = (v: boolean) => void invoke('set_close_to_tray', { enabled: v }).catch(() => {});
    syncClose(useSettings.getState().closeToTray);

    const syncGlobal = (v: boolean) => void invoke('set_global_shortcuts', { enabled: v }).catch(() => {});
    syncGlobal(useSettings.getState().globalShortcuts);

    let lastTip = '';
    let lastRpcKey = '';
    const syncPresenceAndTip = () => {
      const s = usePlayer.getState();
      const tr = s.queue[s.index];
      const playing = s.status === 'playing';
      const tip = tr ? `${playing ? '▶' : '❚❚'} ${tr.title} — ${artistNames(tr.artists)}` : 'Larpify';
      if (tip !== lastTip) {
        lastTip = tip;
        void invoke('set_tray_tooltip', { text: tip }).catch(() => {});
      }

      const rpcEnabled = useSettings.getState().discordRpc;
      const rpcKey = rpcEnabled && tr && playing ? `${tr.id}|${tr.title}` : 'off';
      if (rpcKey !== lastRpcKey) {
        lastRpcKey = rpcKey;
        if (rpcEnabled && tr && playing) {
          void invoke('set_discord_presence', {
            details: tr.title,
            state: artistNames(tr.artists) || 'Larpify',
            durationSec: Math.round(tr.durationSec ?? 0),
          }).catch(() => {});
        } else {
          void invoke('set_discord_presence', { details: null, state: null, durationSec: 0 }).catch(() => {});
        }
      }
    };

    syncPresenceAndTip();
    cleanups.push(usePlayer.subscribe(syncPresenceAndTip));
    cleanups.push(
      useSettings.subscribe((s, prev) => {
        if (s.closeToTray !== prev.closeToTray) syncClose(s.closeToTray);
        if (s.globalShortcuts !== prev.globalShortcuts) syncGlobal(s.globalShortcuts);
        if (s.discordRpc !== prev.discordRpc) syncPresenceAndTip();
      }),
    );

    const handleAction = (action: string) => {
      const p = usePlayer.getState();
      if (action === 'toggle') p.togglePlay();
      else if (action === 'next') p.next(true);
      else if (action === 'prev') p.prev();
      else if (action === 'like') {
        const cur = p.current();
        if (cur) {
          const liked = useLibrary.getState().toggleLike(cur);
          const lang = useSettings.getState().language;
          useUi.getState().toast(liked ? `${translate(lang, 'common.like')}: ${cur.title}` : `${translate(lang, 'common.unlike')}: ${cur.title}`, 'success');
        }
      }
    };

    const unlistenTray = await listen<string>('tray-action', (e) => handleAction(e.payload));
    const unlistenGlobal = await listen<string>('global-shortcut', (e) => handleAction(e.payload));
    const unlistenHidden = await listen<boolean>('tray-hidden', (e) => useUi.getState().setTrayHidden(!!e.payload));
    if (disposed) {
      unlistenTray();
      unlistenGlobal();
      unlistenHidden();
    } else {
      cleanups.push(unlistenTray, unlistenGlobal, unlistenHidden);
    }
  })();

  return () => {
    disposed = true;
    cleanups.forEach((c) => c());
  };
}
