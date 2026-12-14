import { isAndroid, isTauri } from './platform';
import { android } from './android';
import { useSettings } from '@/stores/settings';
import { useClock, usePlayer } from '@/player/store';
import { useLibrary } from '@/stores/library';
import { useUi } from '@/stores/ui';
import { translate } from '@/i18n';
import { artistNames, artworkUrl } from './utils';
import { createMultiTapHandler } from './multiTap';
import { DEFAULT_GLOBAL_HOTKEYS, type GlobalHotkeyAction, type GlobalHotkeys, type HotkeyBinding } from './hotkey';

const DEFAULT_DISCORD_CLIENT_ID = '1579568640817238017';

/**
 * Desktop-only wiring: close-to-tray preference, tray menu actions
 * (play/pause, next, previous), tray tooltip, Discord Rich Presence
 * (with artwork, live progress bar timestamps, seek sync, and buttons),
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
    const syncActionKey = (action: GlobalHotkeyAction, key: HotkeyBinding | null) =>
      void invoke('set_global_hotkey', { action, mods: key?.mods ?? 0, vk: key?.vk ?? 0 }).catch(() => {});
    const syncAllActionKeys = (keys: GlobalHotkeys | undefined) => {
      const k = keys ?? DEFAULT_GLOBAL_HOTKEYS;
      syncActionKey('toggle', k.toggle);
      syncActionKey('next', k.next);
      syncActionKey('prev', k.prev);
      syncActionKey('like', k.like);
    };
    const syncMultiTap = (enabled: boolean, key: HotkeyBinding | null) =>
      void invoke('set_multitap_hotkey', enabled && key ? { mods: key.mods, vk: key.vk } : { mods: 0, vk: 0 }).catch(() => {});
    const initSettings = useSettings.getState();
    syncAllActionKeys(initSettings.globalHotkeys);
    syncMultiTap(initSettings.globalShortcuts, initSettings.mediaButtonKey);
    syncGlobal(initSettings.globalShortcuts);

    const multiTap = createMultiTapHandler({
      delayMs: 420,
      onSingle: () => usePlayer.getState().togglePlay(),
      onDouble: () => usePlayer.getState().next(true),
      onTriple: () => usePlayer.getState().prev(),
    });
    cleanups.push(() => multiTap.reset());

    let lastTip = '';
    let lastRpcKey = '';
    let lastSyncedPos = -1;
    let lastSyncedAt = 0;
    let lastAudioBrandKey = '';
    let lastSmtcKey = '';
    let lastSmtcPos = -1;
    let lastSmtcAt = 0;

    const pushSmtc = (force = false) => {
      const s = usePlayer.getState();
      const clock = useClock.getState();
      const tr = s.queue[s.index];
      // Android stops the page on leaving the app unless it counts as playing, so the
      // moment between two songs has to count too.
      const starting = isAndroid() && (s.status === 'loading' || s.status === 'buffering');
      const status = !tr ? 'stopped' : s.status === 'playing' || starting ? 'playing' : 'paused';
      const dur = clock.duration || tr?.durationSec || 0;
      const pos = Math.max(0, clock.position || 0);
      const art = tr ? artworkUrl(tr.artwork, 512) || null : null;
      const coverUrl = art && /^https?:\/\//i.test(art) ? art : null;
      const smtcKey = tr
        ? `${status}|${tr.id}|${tr.title}|${artistNames(tr.artists)}|${tr.album?.name ?? ''}|${coverUrl ?? ''}|${Math.round(dur)}`
        : 'stopped';
      if (!force && smtcKey === lastSmtcKey) return;
      lastSmtcKey = smtcKey;
      lastSmtcPos = pos;
      lastSmtcAt = Date.now();
      const send = (payload: Record<string, unknown>) =>
        isAndroid() ? android.setMedia({ ...payload, kind: tr?.source.kind }) : invoke('set_smtc_state', { payload });
      void send({
          title: tr?.title ?? null,
          artist: tr ? artistNames(tr.artists) || 'Larpify' : null,
          album: tr?.album?.name ?? null,
          coverUrl,
          durationSec: dur > 0 ? dur : null,
          positionSec: tr ? pos : null,
          status,
      }).catch(() => {});
    };

    const pushPresence = (force = false) => {
      const s = usePlayer.getState();
      const clock = useClock.getState();
      const tr = s.queue[s.index];
      const playing = s.status === 'playing';
      pushSmtc(force);
      if (playing && tr) {
        const brandKey = `${tr.id}|${tr.source.kind}`;
        if (brandKey !== lastAudioBrandKey) {
          lastAudioBrandKey = brandKey;
          void invoke('brand_audio_session').catch(() => {});
        }
      }
      const tip = tr ? `${playing ? '▶' : '❚❚'} ${tr.title} — ${artistNames(tr.artists)}` : 'Larpify';
      if (tip !== lastTip) {
        lastTip = tip;
        void invoke('set_tray_tooltip', { text: tip }).catch(() => {});
      }

      const { discordRpc, discordClientId, language } = useSettings.getState();
      const clientId = discordClientId.trim() || DEFAULT_DISCORD_CLIENT_ID;
      if (!discordRpc) {
        if (lastRpcKey !== 'off') {
          lastRpcKey = 'off';
          useUi.getState().setDiscordStatus({ state: 'idle' });
          void invoke('set_discord_presence', {
            payload: { clientId, details: null, state: null, album: null, artworkUrl: null, positionSec: 0, durationSec: 0, trackUrl: null, trackButtonLabel: null },
          }).catch(() => {});
        }
        return;
      }

      const dur = Math.round(clock.duration || tr?.durationSec || 0);
      const pos = Math.max(0, Math.round(clock.position || 0));
      const rpcKey = tr && playing ? `${clientId}|${tr.id}|${tr.title}|${artistNames(tr.artists)}|${tr.artwork ?? ''}|${dur}` : `${clientId}|paused`;

      if (!force && rpcKey === lastRpcKey) return;
      lastRpcKey = rpcKey;
      lastSyncedPos = pos;
      lastSyncedAt = Date.now();

      if (tr && playing) {
        const trackUrl =
          tr.source.kind === 'spotify'
            ? `https://open.spotify.com/track/${tr.externalId}`
            : tr.source.kind === 'youtube'
              ? `https://music.youtube.com/watch?v=${tr.source.videoId}`
              : tr.source.kind === 'soundcloud'
                ? (tr.source.permalinkUrl ?? null)
                : tr.source.kind === 'bandcamp'
                  ? tr.source.pageUrl
                  : null;
        const trackButtonLabel =
          tr.source.kind === 'spotify'
            ? (language === 'pl' ? 'Odtwórz na Spotify' : 'Listen on Spotify')
            : tr.source.kind === 'youtube'
              ? (language === 'pl' ? 'Odtwórz na YouTube' : 'Listen on YouTube')
              : tr.source.kind === 'soundcloud' && tr.source.permalinkUrl
                ? (language === 'pl' ? 'Odtwórz na SoundCloud' : 'Listen on SoundCloud')
                : tr.source.kind === 'bandcamp'
                  ? (language === 'pl' ? 'Odtwórz na Bandcamp' : 'Listen on Bandcamp')
                  : null;

        const art = artworkUrl(tr.artwork, 512) || null;
        void invoke<string>('set_discord_presence', {
          payload: {
            clientId,
            details: tr.title,
            state: artistNames(tr.artists) || 'Larpify',
            album: tr.album?.name ?? (tr.format ? `${tr.title} (${tr.format})` : null),
            artworkUrl: art && /^https?:\/\//i.test(art) ? art : null,
            positionSec: pos,
            durationSec: dur,
            trackUrl,
            trackButtonLabel,
          },
        })
          .then(() => useUi.getState().setDiscordStatus({ state: 'connected' }))
          .catch((err) => useUi.getState().setDiscordStatus({ state: 'error', message: String(err) }));
      } else {
        void invoke<string>('set_discord_presence', {
          payload: {
            clientId,
            details: null,
            state: null,
            album: null,
            artworkUrl: null,
            positionSec: 0,
            durationSec: 0,
            trackUrl: null,
            trackButtonLabel: null,
          },
        })
          .then(() => useUi.getState().setDiscordStatus({ state: 'connected' }))
          .catch((err) => useUi.getState().setDiscordStatus({ state: 'error', message: String(err) }));
      }
    };

    pushPresence(true);
    cleanups.push(usePlayer.subscribe(() => pushPresence(false)));

    // Re-sync Discord progress bar & native Windows SMTC timeline on seek, duration metadata, or periodic drift.
    cleanups.push(
      useClock.subscribe((clock, prev) => {
        const ps = usePlayer.getState();
        const durChanged = Math.round(clock.duration) !== Math.round(prev.duration) && clock.duration > 0;
        if (ps.status === 'playing') {
          const smtcElapsed = (Date.now() - lastSmtcAt) / 1000;
          const expectedSmtcPos = lastSmtcPos + smtcElapsed * ps.playbackRate;
          const smtcSeeked = lastSmtcPos >= 0 && Math.abs(clock.position - expectedSmtcPos) > 2.5;
          if (durChanged || smtcSeeked || smtcElapsed >= 5) {
            pushSmtc(true);
          }
        } else if (durChanged) {
          pushSmtc(true);
        }

        if (ps.status !== 'playing' || !useSettings.getState().discordRpc) return;
        const elapsed = (Date.now() - lastSyncedAt) / 1000;
        const expectedPos = lastSyncedPos + elapsed * ps.playbackRate;
        const seeked = lastSyncedPos >= 0 && Math.abs(clock.position - expectedPos) > 3.5;
        if (durChanged || seeked) {
          pushPresence(true);
        }
      }),
    );

    cleanups.push(
      useSettings.subscribe((s, prev) => {
        if (s.closeToTray !== prev.closeToTray) syncClose(s.closeToTray);
        if (s.globalShortcuts !== prev.globalShortcuts) {
          syncAllActionKeys(s.globalHotkeys);
          syncMultiTap(s.globalShortcuts, s.mediaButtonKey);
          syncGlobal(s.globalShortcuts);
        } else {
          if (s.globalHotkeys !== prev.globalHotkeys) {
            syncAllActionKeys(s.globalHotkeys);
          }
          if (s.mediaButtonKey !== prev.mediaButtonKey) {
            syncMultiTap(s.globalShortcuts, s.mediaButtonKey);
          }
        }
        if (s.discordRpc !== prev.discordRpc || s.discordClientId !== prev.discordClientId) {
          pushPresence(true);
        }
      }),
    );

    const handleAction = (action: string) => {
      const p = usePlayer.getState();
      if (action === 'play') { multiTap.reset(); if (p.status !== 'playing') p.togglePlay(); }
      else if (action === 'pause') { multiTap.reset(); if (p.status === 'playing') p.togglePlay(); }
      else if (action === 'toggle') { multiTap.reset(); p.togglePlay(); }
      else if (action === 'next') { multiTap.reset(); p.next(true); }
      else if (action === 'prev') { multiTap.reset(); p.prev(); }
      else if (action === 'multitap') multiTap.tap();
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
    const unlistenSmtc = await listen<string>('smtc-action', (e) => handleAction(e.payload));
    const unlistenSmtcSeek = await listen<number>('smtc-seek', (e) => {
      if (typeof e.payload === 'number' && Number.isFinite(e.payload)) {
        usePlayer.getState().seek(Math.max(0, e.payload));
      }
    });
    const unlistenSmtcSeekBy = await listen<number>('smtc-seek-by', (e) => {
      if (typeof e.payload === 'number' && Number.isFinite(e.payload)) {
        const pos = useClock.getState().position || 0;
        usePlayer.getState().seek(Math.max(0, pos + e.payload));
      }
    });
    if (isAndroid()) {
      const onMedia = (e: Event) => {
        const { action, position } = (e as CustomEvent<{ action: string; position: number }>).detail;
        if (action === 'seek') usePlayer.getState().seek(Math.max(0, position));
        else handleAction(action);
      };
      window.addEventListener('larpify-media', onMedia);
      cleanups.push(() => window.removeEventListener('larpify-media', onMedia));
    }
    const unlistenHidden = await listen<boolean>('tray-hidden', (e) => useUi.getState().setTrayHidden(!!e.payload));
    if (disposed) {
      unlistenTray();
      unlistenGlobal();
      unlistenSmtc();
      unlistenSmtcSeek();
      unlistenSmtcSeekBy();
      unlistenHidden();
    } else {
      cleanups.push(unlistenTray, unlistenGlobal, unlistenSmtc, unlistenSmtcSeek, unlistenSmtcSeekBy, unlistenHidden);
    }
  })();

  return () => {
    disposed = true;
    cleanups.forEach((c) => c());
  };
}
