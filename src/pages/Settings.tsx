import { invoke } from '@tauri-apps/api/core';
import { needsNativeSave, saveNative } from '@/lib/native';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Moon, Sun, Monitor, RefreshCw, LogOut, Download, Upload, ShieldCheck, AlertTriangle, Keyboard, X, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { useT } from '@/i18n';
import { useSettings, type Theme } from '@/stores/settings';
import { useAuth } from '@/stores/auth';
import { useSync, syncNow } from '@/services/sync';
import { applyBackup, buildBackup } from '@/lib/backup';
import { PcSync } from '@/components/PcSync';
import { BlockedCard, CrossfadeSetting } from '@/components/SoundSettings';
import { ExperimentalSettings } from '@/components/ExperimentalSettings';
import { EqualizerCard } from '@/components/EqualizerCard';
import { DeviceSync } from '@/components/DeviceSync';
import { useUi } from '@/stores/ui';
import { usePlayer } from '@/player/store';
import { PROVIDERS } from '@/providers/registry';
import { Toggle } from '@/components/QueueList';
import { Logo } from '@/brand/Logo';
import { ThemePicker } from '@/theme/ThemePicker';
import { LayoutPicker } from '@/theme/LayoutPicker';
import { getTheme } from '@/theme/themes';
import { soundCloudOnly } from '@/player/soundcloudOnly';
import { env, isDesktop, isLinux, isMobileApp, isTauri, isPlayStore, isAndroid } from '@/lib/platform';
import {
  DEFAULT_GLOBAL_HOTKEYS,
  eventToHotkeyBinding,
  MEDIA_PLAY_PAUSE_BINDING,
  type GlobalHotkeyAction,
} from '@/lib/hotkey';
import { APP_VERSION, useUpdater } from '@/services/updater';
import { useNotifications } from '@/stores/notifications';
import { formatWrappedLabel } from '@/services/wrapped';
import {
  completeSpotifyPlaybackWebLogin,
  getSpotifyClientId,
  getSpotifyRedirectUri,
  isSpotifySignedIn,
  loginSpotifyPlayback,
  signOutSpotifyPlayback,
} from '@/services/spotifyAuth';
import type { ProviderId } from '@/core/types';

const TABS = ['look', 'play', 'sound', 'sources', 'devices', 'integrations', 'app', 'experimental'] as const;

const REGIONS = ['PL', 'US', 'GB', 'DE', 'FR', 'ES', 'IT', 'NL', 'SE', 'UA', 'CZ', 'BR', 'JP', 'KR', 'IN'];

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="font-medium">{label}</div>
        {hint && <div className="mt-0.5 max-w-xl text-sm text-[var(--fg-muted)]">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function AutostartRow() {
  const t = useT();
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void import('@tauri-apps/api/core')
      .then(({ invoke }) => invoke<boolean>('get_autostart'))
      .then((v) => { if (alive) setEnabled(!!v); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  const toggle = async (next: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('set_autostart', { enabled: next });
      setEnabled(next);
    } catch (e) {
      useUi.getState().toast(String((e as Error).message ?? e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Row label={t('settings.autostart')} hint={t('settings.autostartHint')}>
      <Toggle checked={enabled} onChange={(v) => void toggle(v)} label={t('settings.autostart')} />
    </Row>
  );
}

const HOTKEY_ACTIONS: Array<{ id: GlobalHotkeyAction; labelKey: 'settings.hotkeyToggle' | 'settings.hotkeyNext' | 'settings.hotkeyPrev' | 'settings.hotkeyLike' }> = [
  { id: 'toggle', labelKey: 'settings.hotkeyToggle' },
  { id: 'next', labelKey: 'settings.hotkeyNext' },
  { id: 'prev', labelKey: 'settings.hotkeyPrev' },
  { id: 'like', labelKey: 'settings.hotkeyLike' },
];

function GlobalHotkeysConfig() {
  const t = useT();
  const hotkeys = useSettings((st) => st.globalHotkeys ?? DEFAULT_GLOBAL_HOTKEYS);
  const set = useSettings((st) => st.set);
  const [recording, setRecording] = useState<GlobalHotkeyAction | null>(null);

  useEffect(() => {
    if (!recording) return;
    let active = true;
    // Pause global hotkeys while recording so pressed combos reach the window.
    void import('@tauri-apps/api/core')
      .then(({ invoke }) => invoke('set_global_shortcuts', { enabled: false }))
      .catch(() => {});

    const restore = () => {
      const cur = useSettings.getState();
      void import('@tauri-apps/api/core')
        .then(({ invoke }) => invoke('set_global_shortcuts', { enabled: cur.globalShortcuts }))
        .catch(() => {});
    };

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        active = false;
        setRecording(null);
        restore();
        return;
      }
      const next = eventToHotkeyBinding(e);
      if (!next) return;
      active = false;
      const prevKeys = useSettings.getState().globalHotkeys ?? DEFAULT_GLOBAL_HOTKEYS;
      set({ globalHotkeys: { ...prevKeys, [recording]: next } });
      setRecording(null);
      restore();
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      if (active) restore();
    };
  }, [recording, set]);

  return (
    <div className="space-y-2 py-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-[var(--fg-subtle)]">{t('settings.globalShortcuts')}</span>
        <button
          type="button"
          onClick={() => { setRecording(null); set({ globalHotkeys: DEFAULT_GLOBAL_HOTKEYS }); }}
          className="btn-ghost flex items-center gap-1 px-2 py-1 text-xs"
        >
          <RotateCcw className="h-3 w-3" /> {t('settings.globalHotkeysReset')}
        </button>
      </div>
      <div className="space-y-1.5">
        {HOTKEY_ACTIONS.map(({ id, labelKey }) => {
          const binding = hotkeys[id];
          const isRec = recording === id;
          return (
            <div key={id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--surface-2)]/60 px-3 py-2">
              <span className="text-sm">{t(labelKey)}</span>
              <div className="flex items-center gap-1.5">
                <kbd className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 font-sans text-xs font-semibold">
                  {isRec ? t('settings.mediaButtonListening') : (binding?.label ?? t('settings.mediaButtonUnbound'))}
                </kbd>
                <button
                  type="button"
                  onClick={() => setRecording(isRec ? null : id)}
                  className={isRec ? 'btn-accent px-2.5 py-1 text-xs' : 'chip flex items-center gap-1 !px-2.5 !py-1 text-xs'}
                >
                  <Keyboard className="h-3 w-3" />
                  {isRec ? t('common.cancel') : t('settings.mediaButtonRecord')}
                </button>
                {binding && (
                  <button
                    type="button"
                    aria-label={t('settings.mediaButtonClear')}
                    title={t('settings.mediaButtonClear')}
                    onClick={() => {
                      if (isRec) setRecording(null);
                      set({ globalHotkeys: { ...hotkeys, [id]: null } });
                    }}
                    className="btn-ghost p-1 text-[var(--fg-muted)] hover:text-[var(--fg)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MediaButtonConfig() {
  const t = useT();
  const binding = useSettings((st) => st.mediaButtonKey);
  const set = useSettings((st) => st.set);
  const [recording, setRecording] = useState(false);

  useEffect(() => {
    if (!recording) return;
    let active = true;
    // Temporarily unregister the global hotkey while recording so the pressed key reaches the window.
    void import('@tauri-apps/api/core')
      .then(({ invoke }) => invoke('set_multitap_hotkey', { mods: 0, vk: 0 }))
      .catch(() => {});

    const restore = () => {
      const cur = useSettings.getState();
      const k = cur.globalShortcuts ? cur.mediaButtonKey : null;
      void import('@tauri-apps/api/core')
        .then(({ invoke }) => invoke('set_multitap_hotkey', k ? { mods: k.mods, vk: k.vk } : { mods: 0, vk: 0 }))
        .catch(() => {});
    };

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        active = false;
        setRecording(false);
        restore();
        return;
      }
      const next = eventToHotkeyBinding(e);
      if (!next) return;
      active = false;
      set({ mediaButtonKey: next });
      setRecording(false);
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      if (active) restore();
    };
  }, [recording, set]);

  return (
    <div className="space-y-3 py-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="font-medium">{t('settings.mediaButton')}</div>
          <div className="mt-0.5 max-w-xl text-sm text-[var(--fg-muted)]">{t('settings.mediaButtonHint')}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <kbd className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-1 font-sans text-xs font-semibold">
            {recording ? t('settings.mediaButtonListening') : (binding?.label ?? t('settings.mediaButtonUnbound'))}
          </kbd>
          <button
            type="button"
            onClick={() => setRecording((r) => !r)}
            className={recording ? 'btn-accent px-3 py-1.5 text-xs' : 'chip flex items-center gap-1.5 text-xs'}
          >
            <Keyboard className="h-3.5 w-3.5" />
            {recording ? t('common.cancel') : t('settings.mediaButtonRecord')}
          </button>
          <button
            type="button"
            onClick={() => {
              setRecording(false);
              set({ mediaButtonKey: MEDIA_PLAY_PAUSE_BINDING });
            }}
            data-active={binding?.vk === MEDIA_PLAY_PAUSE_BINDING.vk && binding?.mods === 0}
            className="chip text-xs data-[active=true]:!bg-[var(--accent)]"
          >
            {t('settings.mediaButtonPreset')}
          </button>
          {binding && (
            <button
              type="button"
              aria-label={t('settings.mediaButtonClear')}
              title={t('settings.mediaButtonClear')}
              onClick={() => {
                setRecording(false);
                set({ mediaButtonKey: null });
              }}
              className="btn-ghost p-1.5 text-[var(--fg-muted)] hover:text-[var(--fg)]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const t = useT();
  const s = useSettings();
  const { user, configured, signOut } = useAuth();
  const sync = useSync();
  const fileRef = useRef<HTMLInputElement>(null);
  const lang = s.language;
  const [searchParams, setSearchParams] = useSearchParams();
  const [spConnected, setSpConnected] = useState(() => isSpotifySignedIn());
  const [spBusy, setSpBusy] = useState(false);
  // Coming back from the Spotify sign-in lands on the sources tab.
  // Other places can link straight to a tab: /settings?tab=sound
  const linkedTab = TABS.find((id) => id === searchParams.get('tab'));
  const [tab, setTab] = useState<(typeof TABS)[number]>(() => (searchParams.has('code') ? 'sources' : (linkedTab ?? 'look')));
  useEffect(() => {
    if (linkedTab) setTab(linkedTab);
  }, [linkedTab]);

  useEffect(() => {
    const code = searchParams.get('code');
    if (!code) return;
    setSearchParams({}, { replace: true });
    setSpBusy(true);
    void completeSpotifyPlaybackWebLogin(code)
      .then(() => {
        setSpConnected(true);
        useUi.getState().toast(t('settings.spotifyConnected'), 'success');
      })
      .catch((e) => useUi.getState().toast(String((e as Error).message), 'error'))
      .finally(() => setSpBusy(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const exportLibrary = () => {
    const payload = buildBackup();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const filename = `larpify-backup-${new Date().toISOString().slice(0, 10)}.json`;
    if (needsNativeSave()) {
      void saveNative(filename, blob);
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importLibrary = async (file: File) => {
    try {
      applyBackup(JSON.parse(await file.text()));
      useUi.getState().toast(t('common.saved'), 'success');
    } catch (e) {
      useUi.getState().toast(String((e as Error).message), 'error');
    }
  };

  const themes: Array<{ id: Theme; icon: typeof Moon; label: string }> = [
    { id: 'dark', icon: Moon, label: t('settings.theme.dark') },
    { id: 'light', icon: Sun, label: t('settings.theme.light') },
    { id: 'system', icon: Monitor, label: t('settings.theme.system') },
  ];
  const providerInfo = PROVIDERS.find((p) => p.id === s.provider)!;
  const premiumAvailable = isDesktop() && !isLinux();
  const premium = premiumAvailable && s.youtubePremium && s.provider === 'ytmusic';

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 pb-10 pt-6 sm:px-6">
      <h1 className="font-display text-3xl font-bold">{t('settings.title')}</h1>

      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-1 sm:mx-0 sm:flex-wrap sm:px-0" role="tablist">
        {TABS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            data-active={tab === id}
            onClick={() => setTab(id)}
            className="chip shrink-0 whitespace-nowrap data-[active=true]:!bg-[var(--accent)] data-[active=true]:!text-[var(--accent-fg)]"
          >
            {t(`settings.tab.${id}` as const)}
          </button>
        ))}
      </div>

      {tab === 'experimental' && <ExperimentalSettings />}
      {tab === 'look' && (
        <>
        <section className="card divide-y divide-[var(--border)] px-5">
          <h2 className="py-4 font-display text-lg font-bold">{t('settings.appearance')}</h2>
          <div>
            <div className="pt-3 font-medium">{t('settings.colorTheme')}</div>
            <ThemePicker />
          </div>
          <div>
            <div className="pt-3 font-medium">{t('settings.layout')}</div>
            <LayoutPicker />
          </div>
          <Row label={t('gui.title')} hint={t('gui.settingsHint')}>
            <button
              type="button"
              onClick={() => useUi.getState().setGuiEditorOpen(true)}
              className="btn-accent flex items-center gap-2 px-4 py-2 text-sm"
            >
              <SlidersHorizontal className="h-4 w-4" />
              {t('gui.openEditor')}
              {s.guiLayout?.customized && (
                <span className="rounded-full bg-black/20 px-1.5 py-0.5 text-[10px] font-bold uppercase">
                  {t('gui.customBadge')}
                </span>
              )}
            </button>
          </Row>
          <Row label={t('settings.theme')} hint={getTheme(s.colorTheme).light ? undefined : t('settings.lightNote')}>
            <div className="flex gap-1 rounded-full bg-[var(--surface-2)] p-1">
              {themes.map((th) => (
                <button key={th.id} data-active={s.theme === th.id} onClick={() => s.set({ theme: th.id })} className="chip flex items-center gap-1.5 !bg-transparent data-[active=true]:!bg-[var(--accent)]">
                  <th.icon className="h-4 w-4" /> {th.label}
                </button>
              ))}
            </div>
          </Row>
          <Row label={t('settings.language')}>
            <div className="flex gap-1 rounded-full bg-[var(--surface-2)] p-1">
              {(['pl', 'en'] as const).map((l) => (
                <button key={l} data-active={s.language === l} onClick={() => s.set({ language: l })} className="chip !bg-transparent data-[active=true]:!bg-[var(--accent)]">
                  {l === 'pl' ? 'Polski' : 'English'}
                </button>
              ))}
            </div>
          </Row>
          <Row label={t('settings.artworkGradient')} hint={t('settings.artworkGradientHint')}><Toggle checked={s.artworkGradient} onChange={(v) => s.set({ artworkGradient: v })} label={t('settings.artworkGradient')} /></Row>
          <Row label={t('settings.sourceBadges')} hint={t('settings.sourceBadgesHint')}><Toggle checked={s.showSourceBadges !== false} onChange={(v) => s.set({ showSourceBadges: v })} label={t('settings.sourceBadges')} /></Row>
          <Row label={t('settings.nowPlayingLyrics')} hint={t('settings.nowPlayingLyricsHint')}><Toggle checked={s.nowPlayingLyrics} onChange={(v) => s.set({ nowPlayingLyrics: v })} label={t('settings.nowPlayingLyrics')} /></Row>
          <Row label={t('settings.visualizer')}><Toggle checked={s.visualizer} onChange={(v) => s.set({ visualizer: v })} label={t('settings.visualizer')} /></Row>
          {isMobileApp() && !isPlayStore && (
            <Row label={t('settings.spotifyStyle')} hint={t('settings.spotifyStyleHint')}>
              <Toggle checked={s.spotifyMobileStyle} onChange={(v) => s.set({ spotifyMobileStyle: v })} label={t('settings.spotifyStyle')} />
            </Row>
          )}
          {isAndroid() && (
            <Row label={t('settings.ytOnPhone')} hint={t('settings.ytOnPhoneHint')}><Toggle checked={s.youtubePlayerOnPhone} onChange={(v) => s.set({ youtubePlayerOnPhone: v })} label={t('settings.ytOnPhone')} /></Row>
          )}
          <Row label={t('settings.liteMode')} hint={t('settings.liteModeHint')}><Toggle checked={s.liteMode} onChange={(v) => s.set({ liteMode: v })} label={t('settings.liteMode')} /></Row>
          <Row label={t('settings.reduceMotion')}><Toggle checked={s.reduceMotion} onChange={(v) => s.set({ reduceMotion: v })} label={t('settings.reduceMotion')} /></Row>
          <Row label={t('settings.skipSplash')} hint={t('settings.skipSplashHint')}><Toggle checked={s.skipSplash} onChange={(v) => s.set({ skipSplash: v })} label={t('settings.skipSplash')} /></Row>
          <Row label={t('settings.dockVideo')} hint={t('settings.dockVideoHint')}><Toggle checked={s.dockVideoInSidebar} onChange={(v) => s.set({ dockVideoInSidebar: v })} label={t('settings.dockVideo')} /></Row>
        </section>
        </>
      )}
      {tab === 'play' && (
        <>
        <section className="card divide-y divide-[var(--border)] px-5">
          <h2 className="py-4 font-display text-lg font-bold">{t('settings.playback')}</h2>
          <Row label={t('shortcuts.title')}>
            <button onClick={() => useUi.getState().setShortcutsOpen(true)} className="chip flex items-center gap-2"><Keyboard className="h-4 w-4" /> {t('shortcuts.open')}</button>
          </Row>
          {isDesktop() && (
            <Row label={t('settings.closeToTray')} hint={t('settings.closeToTrayHint')}>
              <Toggle checked={s.closeToTray} onChange={(v) => s.set({ closeToTray: v })} label={t('settings.closeToTray')} />
            </Row>
          )}
          {isMobileApp() && (
            <Row label={t('settings.scBackground')} hint={t('settings.scBackgroundHint')}>
              <Toggle checked={soundCloudOnly(s)} onChange={(v) => {
                s.set({ soundcloudBackground: v });
                const player = usePlayer.getState();
                if (player.current() && (player.status === 'playing' || player.status === 'buffering')) player.reloadCurrent();
              }} label={t('settings.scBackground')} />
            </Row>
          )}
          {isDesktop() && <AutostartRow />}
          {isTauri() && (
            <Row label={t('settings.autoScanLocal')} hint={t('settings.autoScanLocalHint')}>
              <Toggle checked={s.autoScanLocalFolders} onChange={(v) => s.set({ autoScanLocalFolders: v })} label={t('settings.autoScanLocal')} />
            </Row>
          )}
          <Row label={t('settings.autoplay')}><Toggle checked={s.autoplay} onChange={(v) => s.set({ autoplay: v })} label={t('settings.autoplay')} /></Row>
          <Row label={t('settings.shuffleMode')} hint={t('settings.shuffleModeHint')}>
            <div className="flex gap-1 rounded-full bg-[var(--surface-2)] p-1">
              {(['smart', 'true'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  data-active={s.shuffleMode === mode}
                  onClick={() => s.set({ shuffleMode: mode })}
                  className="chip !bg-transparent data-[active=true]:!bg-[var(--accent)]"
                >
                  {t(`settings.shuffle.${mode}` as const)}
                </button>
              ))}
            </div>
          </Row>
        </section>

        <BlockedCard />
        </>
      )}
      {tab === 'sound' && (
        <>
        <section className="card divide-y divide-[var(--border)] px-5">
          <h2 className="py-4 font-display text-lg font-bold">{t('settings.tab.sound')}</h2>
          <CrossfadeSetting />
          <Row label={t('settings.normalization')} hint={t('settings.normalizationHint')}>
            <Toggle checked={s.volumeNormalization} onChange={(v) => s.set({ volumeNormalization: v })} label={t('settings.normalization')} />
          </Row>
          <Row label={t('settings.djVoice')} hint={t('settings.djVoiceHint')}>
            <Toggle checked={s.djVoice} onChange={(v) => s.set({ djVoice: v })} label={t('settings.djVoice')} />
          </Row>
        </section>
        <EqualizerCard />
        </>
      )}
      {tab === 'sources' && (
        <>
        <section className="card divide-y divide-[var(--border)] px-5">
          <h2 className="py-4 font-display text-lg font-bold">{t('settings.source')}</h2>
          <Row label={t('settings.provider')} hint={t(`settings.providerHint.${s.provider}` as 'settings.providerHint.ytmusic')}>
            <select
              className="input !w-auto"
              value={premium ? 'youtube-premium' : s.provider}
              onChange={(e) => {
                const value = e.target.value;
                const next = value === 'youtube-premium';
                s.set({ provider: next ? 'ytmusic' : (value as ProviderId), youtubePremium: next });
                // The player is built for one host or the other, so start it again.
                if (next !== premium) window.setTimeout(() => window.location.reload(), 300);
              }}
            >
              {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              {premiumAvailable && <option value="youtube-premium">{t('settings.premium')}</option>}
            </select>
          </Row>
          <div className="flex items-start gap-2 py-3 text-xs text-[var(--fg-muted)]">
            {providerInfo.official ? <ShieldCheck className="h-4 w-4 shrink-0 accent-text" /> : <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />}
            <span>{providerInfo.official ? 'Official API — covered by YouTube API Services Terms.' : 'Unofficial API — not covered by YouTube API Services Terms; see docs/INTEGRATION.md.'}</span>
          </div>
          {premium && (
            <Row label={t('settings.premiumLogin')} hint={t('settings.premiumHint')}>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn-accent px-4 py-2 text-sm"
                  onClick={() => void invoke('open_youtube_login').catch((e) => useUi.getState().toast(String(e), 'error'))}
                >
                  {t('settings.premiumSignIn')}
                </button>
                <button type="button" className="chip" onClick={() => window.location.reload()}>{t('settings.premiumReload')}</button>
              </div>
            </Row>
          )}
          {s.provider === 'youtube-data' && (
            <Row label={t('settings.apiKey')} hint={env.youtubeApiKey ? 'VITE_YOUTUBE_API_KEY is set in .env' : undefined}>
              <input type="password" autoComplete="off" className="input sm:!w-72" value={s.youtubeApiKey} placeholder={env.youtubeApiKey ? '••••••••' : 'AIza…'} onChange={(e) => s.set({ youtubeApiKey: e.target.value.trim() })} />
            </Row>
          )}
          {s.provider === 'spotify' && (
            <>
              <Row
                label={t('settings.spotifyClientId')}
                hint={t('settings.spotifyRedirect', { uri: getSpotifyRedirectUri() })}
              >
                <input
                  type="text"
                  autoComplete="off"
                  className="input sm:!w-72"
                  value={s.spotifyClientId}
                  placeholder={env.spotifyClientId ? '••••••••' : 'Spotify Client ID'}
                  onChange={(e) => s.set({ spotifyClientId: e.target.value.trim() })}
                />
              </Row>
              <Row label={spConnected ? t('settings.spotifyConnected') : t('settings.spotifyConnect')}>
                {spConnected ? (
                  <button
                    type="button"
                    onClick={() => { signOutSpotifyPlayback(); setSpConnected(false); }}
                    className="chip flex items-center gap-2"
                  >
                    <LogOut className="h-4 w-4" /> {t('settings.spotifyDisconnect')}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={spBusy || !getSpotifyClientId()}
                    onClick={async () => {
                      setSpBusy(true);
                      try {
                        const done = await loginSpotifyPlayback();
                        if (done) {
                          setSpConnected(true);
                          useUi.getState().toast(t('settings.spotifyConnected'), 'success');
                        }
                      } catch (e) {
                        useUi.getState().toast(String((e as Error).message || e), 'error');
                      } finally {
                        setSpBusy(false);
                      }
                    }}
                    className="btn-accent px-5 py-2 text-sm disabled:opacity-50"
                  >
                    {t('settings.spotifyConnect')}
                  </button>
                )}
              </Row>
            </>
          )}
          <Row label={t('settings.region')}>
            <select className="input !w-auto" value={s.region} onChange={(e) => s.set({ region: e.target.value })}>
              {REGIONS.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </Row>
        </section>

        <section className="card divide-y divide-[var(--border)] px-5">
          <h2 className="py-4 font-display text-lg font-bold">{t('settings.account')}</h2>
          {!configured ? (
            <p className="py-4 text-sm text-[var(--fg-muted)]">{t('settings.supabaseMissing')}</p>
          ) : user ? (
            <>
              <Row label={t('settings.signedInAs', { email: user.email ?? '' })} hint={sync.lastSync ? t('settings.lastSync', { time: new Date(sync.lastSync).toLocaleTimeString(lang) }) : undefined}>
                <div className="flex gap-2">
                  <button onClick={() => void syncNow()} className="chip flex items-center gap-2" disabled={sync.syncing}>
                    <RefreshCw className={sync.syncing ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} /> {t('settings.syncNow')}
                  </button>
                  <button onClick={() => void signOut()} className="chip flex items-center gap-2"><LogOut className="h-4 w-4" /> {t('auth.signOut')}</button>
                </div>
              </Row>
              {sync.error && <p className="py-3 text-sm text-red-400">{sync.error}</p>}
            </>
          ) : (
            <Row label={t('settings.syncOff')}>
              <Link to="/auth" className="btn-accent inline-block px-5 py-2 text-sm">{t('auth.signIn')}</Link>
            </Row>
          )}
        </section>
        </>
      )}
      {tab === 'devices' && (
        <>
        <DeviceSync />
        {isTauri() && <PcSync />}
        </>
      )}
      {tab === 'integrations' && (
        <>
        <section className="card divide-y divide-[var(--border)] px-5">
          <h2 className="py-4 font-display text-lg font-bold">{t('settings.integrations')}</h2>
          {isTauri() && (
            <>
              {isDesktop() && (
                <>
              <Row label={t('settings.discordRpc')} hint={t('settings.discordRpcHint')}>
                <Toggle checked={s.discordRpc} onChange={(v) => s.set({ discordRpc: v })} label={t('settings.discordRpc')} />
              </Row>
              {s.discordRpc && <DiscordRpcConfig />}
              {!isLinux() && (
                <>
              <Row label={t('settings.globalShortcuts')} hint={t('settings.globalShortcutsHint')}>
                <Toggle checked={s.globalShortcuts} onChange={(v) => s.set({ globalShortcuts: v })} label={t('settings.globalShortcuts')} />
              </Row>
              {s.globalShortcuts && (
                <>
                  <GlobalHotkeysConfig />
                  <MediaButtonConfig />
                </>
              )}
                </>
              )}
                </>
              )}
            </>
          )}
          <Row label={t('settings.listenBrainz')} hint={t('settings.listenBrainzHint')}>
            <input
              type="password"
              autoComplete="off"
              className="input sm:!w-72"
              value={s.listenBrainzToken}
              placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
              onChange={(e) => s.set({ listenBrainzToken: e.target.value.trim() })}
            />
          </Row>
          <div className="space-y-3 py-3">
            <div>
              <div className="font-medium">Last.fm</div>
              <div className="mt-0.5 text-sm text-[var(--fg-muted)]">{t('settings.lastFmHint')}</div>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <input
                type="password"
                autoComplete="off"
                className="input text-xs"
                value={s.lastFmApiKey}
                placeholder={t('settings.lastFmKey')}
                onChange={(e) => s.set({ lastFmApiKey: e.target.value.trim() })}
              />
              <input
                type="password"
                autoComplete="off"
                className="input text-xs"
                value={s.lastFmApiSecret}
                placeholder={t('settings.lastFmSecret')}
                onChange={(e) => s.set({ lastFmApiSecret: e.target.value.trim() })}
              />
              <input
                type="password"
                autoComplete="off"
                className="input text-xs"
                value={s.lastFmSessionKey}
                placeholder={t('settings.lastFmSession')}
                onChange={(e) => s.set({ lastFmSessionKey: e.target.value.trim() })}
              />
            </div>
          </div>
        </section>
        </>
      )}
      {tab === 'app' && (
        <>
        <section className="card divide-y divide-[var(--border)] px-5">
          <h2 className="py-4 font-display text-lg font-bold">{t('settings.data')}</h2>
          <Row label={t('settings.export')}><button onClick={exportLibrary} className="chip flex items-center gap-2"><Download className="h-4 w-4" /> JSON</button></Row>
          <Row label={t('settings.importJson')}>
            <input ref={fileRef} type="file" accept="application/json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importLibrary(f); e.target.value = ''; }} />
            <button onClick={() => fileRef.current?.click()} className="chip flex items-center gap-2"><Upload className="h-4 w-4" /> JSON</button>
          </Row>
        </section>

        <section className="card space-y-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold">{t('settings.about')}</h2>
            {!isPlayStore && <UpdateCheckButton />}
          </div>
          <Logo size={36} />
          <p className="text-sm text-[var(--fg-muted)]">Larpify {APP_VERSION} — {t('app.tagline')}</p>
          <p className="text-sm text-[var(--fg-muted)]">{t('settings.legal')}</p>
        </section>

        <section className="card space-y-3 p-5">
          <h2 className="font-display text-lg font-bold">{t('settings.developer')}</h2>
          <p className="text-xs text-[var(--fg-muted)]">{t('settings.developerHint')}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                const req = {
                  period: 'month' as const,
                  year: now.getFullYear(),
                  month: now.getMonth(),
                  label: formatWrappedLabel({ period: 'month', year: now.getFullYear(), month: now.getMonth() }, lang),
                  isPreview: true,
                };
                useNotifications.getState().openWrapped(req);
              }}
              className="chip"
            >
              {t('wrapped.devMonthly')}
            </button>
            <button
              type="button"
              onClick={() => {
                const year = new Date().getFullYear();
                const req = {
                  period: 'year' as const,
                  year,
                  label: formatWrappedLabel({ period: 'year', year }, lang),
                  isPreview: true,
                };
                useNotifications.getState().openWrapped(req);
              }}
              className="chip"
            >
              {t('wrapped.devYearly')}
            </button>
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                const label = formatWrappedLabel({ period: 'month', year: now.getFullYear(), month: now.getMonth() }, lang);
                useNotifications.getState().push({
                  id: `wrapped:preview:${Date.now()}`,
                  kind: 'wrapped',
                  title: t('wrapped.notifMonthTitle', { period: label }),
                  body: t('wrapped.devNotifBody'),
                  wrapped: { period: 'month', year: now.getFullYear(), month: now.getMonth(), label, isPreview: true },
                });
                useUi.getState().toast(t('wrapped.devNotifSent'), 'success');
              }}
              className="chip"
            >
              {t('wrapped.devSendNotif')}
            </button>
          </div>
        </section>
        </>
      )}

    </div>
  );
}

function UpdateCheckButton() {
  const t = useT();
  const { checking, upToDate, error, checkForUpdates } = useUpdater();
  return (
    <div className="flex items-center gap-3">
      {upToDate && <span className="text-xs accent-text">{t('update.upToDate')}</span>}
      {error && <span className="text-xs text-red-400">{error}</span>}
      <button type="button" disabled={checking} onClick={() => void checkForUpdates(true)} className="chip flex items-center gap-2 text-xs">
        <RefreshCw className={checking ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} />
        {checking ? t('update.checking') : t('update.check')}
      </button>
    </div>
  );
}

function DiscordRpcConfig() {
  const t = useT();
  const clientId = useSettings((s) => s.discordClientId);
  const set = useSettings((s) => s.set);
  const status = useUi((s) => s.discordStatus);

  return (
    <div className="space-y-2 py-3">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <div className="font-medium">{t('settings.discordClientId')}</div>
          <div className="mt-0.5 text-xs text-[var(--fg-muted)]">{t('settings.discordClientIdHint')}</div>
        </div>
        <input
          type="text"
          inputMode="numeric"
          autoComplete="off"
          className="input sm:!w-56"
          value={clientId}
          placeholder="1579568640817238017 (domyślne)"
          onChange={(e) => set({ discordClientId: e.target.value.replace(/\D/g, '') })}
        />
      </div>
      <div className="flex items-center gap-2 text-xs">
        {status.state === 'connected' ? (
          <span className="flex items-center gap-1.5 font-medium text-emerald-400">
            <span className="h-2 w-2 rounded-full bg-emerald-400" /> {t('settings.discordConnected')}
          </span>
        ) : status.state === 'error' ? (
          <span className="text-red-400">{status.message}</span>
        ) : null}
      </div>
    </div>
  );
}
