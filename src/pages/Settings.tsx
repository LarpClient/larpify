import { android } from '@/lib/android';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Moon, Sun, Monitor, RefreshCw, LogOut, Download, Upload, ShieldCheck, AlertTriangle, Keyboard, X, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { useT } from '@/i18n';
import { useSettings, type Theme } from '@/stores/settings';
import { useAuth } from '@/stores/auth';
import { useSync, syncNow } from '@/services/sync';
import { useLibrary, type SyncOp } from '@/stores/library';
import { useUi } from '@/stores/ui';
import { PROVIDERS } from '@/providers/registry';
import { Toggle } from '@/components/QueueList';
import { Logo } from '@/brand/Logo';
import { ThemePicker } from '@/theme/ThemePicker';
import { LayoutPicker } from '@/theme/LayoutPicker';
import { sanitizeGuiLayout } from '@/theme/guiLayout';
import { sanitizeCustomColors } from '@/theme/customColors';
import { getTheme } from '@/theme/themes';
import { env, isAndroid, isDesktop, isTauri } from '@/lib/platform';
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
    const { playlists, liked, albums, artists, history, localTracks, localFolders } = useLibrary.getState();
    const st = useSettings.getState();
    const safeSettings = {
      theme: st.theme,
      colorTheme: st.colorTheme,
      layout: st.layout,
      language: st.language,
      region: st.region,
      autoplay: st.autoplay,
      shuffleMode: st.shuffleMode,
      visualizer: st.visualizer,
      artworkGradient: st.artworkGradient,
      nowPlayingLyrics: st.nowPlayingLyrics,
      reduceMotion: st.reduceMotion,
      closeToTray: st.closeToTray,
      skipSplash: st.skipSplash,
      dockVideoInSidebar: st.dockVideoInSidebar,
      showRemainingTime: st.showRemainingTime,
      pinnedPlaylistIds: st.pinnedPlaylistIds,
      playlistFolders: st.playlistFolders,
      guiLayout: st.guiLayout,
      customColors: st.customColors,
      customBackdropUrl: st.customBackdropUrl,
      customBackdropType: st.customBackdropType,
      customBackdropBlur: st.customBackdropBlur,
      customBackdropDim: st.customBackdropDim,
      miniPlayerAlwaysOnTop: st.miniPlayerAlwaysOnTop,
      miniPlayerOpacity: st.miniPlayerOpacity,
      volumeNormalization: st.volumeNormalization,
      showSourceBadges: st.showSourceBadges,
      lyricsOffsets: st.lyricsOffsets,
      discordRpc: st.discordRpc,
      globalShortcuts: st.globalShortcuts,
      globalHotkeys: st.globalHotkeys,
      mediaButtonKey: st.mediaButtonKey,
      autoScanLocalFolders: st.autoScanLocalFolders,
    };
    const payload = {
      app: 'larpify',
      version: 2,
      exportedAt: new Date().toISOString(),
      playlists,
      liked,
      albums,
      artists,
      history,
      localTracks,
      localFolders,
      settings: safeSettings,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const filename = `larpify-backup-${new Date().toISOString().slice(0, 10)}.json`;
    if (isAndroid()) {
      void android.saveFile(filename, blob);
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
      const data = JSON.parse(await file.text());
      if (data?.app !== 'larpify') throw new Error('Not a Larpify export');
      const lib = useLibrary.getState();
      const byId = <T,>(arr: T[], key: (x: T) => string) => [...new Map(arr.map((x) => [key(x), x])).values()];
      const prevLiked = new Set(lib.liked.map((l) => l.track.id));
      const prevAlbums = new Set(lib.albums.map((a) => a.album.id));
      const prevArtists = new Set(lib.artists.map((a) => a.artist.id));
      const prevHist = new Set(lib.history.map((h) => h.id));

      const importedPlaylists = Array.isArray(data.playlists) ? data.playlists : [];
      const importedLiked = Array.isArray(data.liked) ? data.liked : [];
      const importedAlbums = Array.isArray(data.albums) ? data.albums : [];
      const importedArtists = Array.isArray(data.artists) ? data.artists : [];
      const importedHistory = Array.isArray(data.history) ? data.history : [];
      const importedLocalTracks = Array.isArray(data.localTracks) ? data.localTracks : [];
      const importedLocalFolders = Array.isArray(data.localFolders) ? data.localFolders : [];

      const mergedFolders = [...new Set([...lib.localFolders, ...importedLocalFolders.filter((x: unknown): x is string => typeof x === 'string')])];

      lib.hydrate({
        playlists: byId([...lib.playlists, ...importedPlaylists], (p) => p.id),
        liked: byId([...lib.liked, ...importedLiked], (l) => l.track.id),
        albums: byId([...lib.albums, ...importedAlbums], (a) => a.album.id),
        artists: byId([...lib.artists, ...importedArtists], (a) => a.artist.id),
        history: byId([...lib.history, ...importedHistory], (h) => h.id).sort((a, b) => b.playedAt.localeCompare(a.playedAt)).slice(0, 6000),
        localTracks: byId([...lib.localTracks, ...importedLocalTracks], (tr) => tr.id),
        localFolders: mergedFolders,
      });

      // Restore safe exported settings (never overwrites API keys/tokens).
      if (data.settings && typeof data.settings === 'object') {
        const cur = useSettings.getState();
        const st = data.settings as Record<string, unknown>;
        const pinned = Array.isArray(st.pinnedPlaylistIds)
          ? [...new Set([...cur.pinnedPlaylistIds, ...st.pinnedPlaylistIds.filter((x): x is string => typeof x === 'string')])]
          : cur.pinnedPlaylistIds;
        const offsets =
          st.lyricsOffsets && typeof st.lyricsOffsets === 'object'
            ? { ...cur.lyricsOffsets, ...(st.lyricsOffsets as Record<string, number>) }
            : cur.lyricsOffsets;
        const patch: Partial<ReturnType<typeof useSettings.getState>> = {
          pinnedPlaylistIds: pinned,
          lyricsOffsets: offsets,
        };
        const keys = [
          'theme', 'colorTheme', 'layout', 'language', 'region', 'autoplay', 'shuffleMode',
          'visualizer', 'artworkGradient', 'nowPlayingLyrics', 'reduceMotion', 'closeToTray',
          'skipSplash', 'dockVideoInSidebar', 'showRemainingTime', 'discordRpc',
          'globalShortcuts', 'globalHotkeys', 'mediaButtonKey', 'autoScanLocalFolders',
          'playlistFolders', 'customBackdropUrl', 'customBackdropType', 'customBackdropBlur',
          'customBackdropDim', 'miniPlayerAlwaysOnTop', 'miniPlayerOpacity', 'volumeNormalization',
          'showSourceBadges',
        ] as const;
        for (const k of keys) {
          if (st[k] !== undefined) (patch as Record<string, unknown>)[k] = st[k];
        }
        if (st.guiLayout && typeof st.guiLayout === 'object') {
          patch.guiLayout = sanitizeGuiLayout(st.guiLayout as Partial<typeof cur.guiLayout>);
        }
        if (st.customColors && typeof st.customColors === 'object') {
          patch.customColors = sanitizeCustomColors(st.customColors as Partial<typeof cur.customColors>);
        }
        useSettings.getState().set(patch);
      }

      // Queue sync operations for all imported items so Supabase receives the full import.
      const at = new Date().toISOString();
      const ops: SyncOp[] = [];
      for (const p of importedPlaylists) ops.push({ kind: 'playlist_upsert', playlistId: p.id, at });
      for (const l of importedLiked) if (l?.track && !prevLiked.has(l.track.id)) ops.push({ kind: 'like', track: l.track, at: l.likedAt ?? at });
      for (const a of importedAlbums) if (a?.album && !prevAlbums.has(a.album.id)) ops.push({ kind: 'album_save', album: a.album, at: a.savedAt ?? at });
      for (const a of importedArtists) if (a?.artist && !prevArtists.has(a.artist.id)) ops.push({ kind: 'artist_follow', artist: a.artist, at: a.followedAt ?? at });
      for (const h of importedHistory.slice(0, 200)) if (h?.id && !prevHist.has(h.id)) ops.push({ kind: 'history', entry: h });
      lib.enqueueOps(ops);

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

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 pb-10 pt-6 sm:px-6">
      <h1 className="font-display text-3xl font-bold">{t('settings.title')}</h1>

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
        <Row label={t('settings.reduceMotion')}><Toggle checked={s.reduceMotion} onChange={(v) => s.set({ reduceMotion: v })} label={t('settings.reduceMotion')} /></Row>
        <Row label={t('settings.skipSplash')} hint={t('settings.skipSplashHint')}><Toggle checked={s.skipSplash} onChange={(v) => s.set({ skipSplash: v })} label={t('settings.skipSplash')} /></Row>
        <Row label={t('settings.dockVideo')} hint={t('settings.dockVideoHint')}><Toggle checked={s.dockVideoInSidebar} onChange={(v) => s.set({ dockVideoInSidebar: v })} label={t('settings.dockVideo')} /></Row>
      </section>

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
        <Row label={t('settings.autoplay')}><Toggle checked={s.autoplay} onChange={(v) => s.set({ autoplay: v })} label={t('settings.autoplay')} /></Row>
        <Row label={t('settings.normalization')} hint={t('settings.normalizationHint')}>
          <Toggle checked={s.volumeNormalization} onChange={(v) => s.set({ volumeNormalization: v })} label={t('settings.normalization')} />
        </Row>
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

      <section className="card divide-y divide-[var(--border)] px-5">
        <h2 className="py-4 font-display text-lg font-bold">{t('settings.integrations')}</h2>
        {isTauri() && (
          <>
            {isDesktop() && <AutostartRow />}
            <Row label={t('settings.autoScanLocal')} hint={t('settings.autoScanLocalHint')}>
              <Toggle checked={s.autoScanLocalFolders} onChange={(v) => s.set({ autoScanLocalFolders: v })} label={t('settings.autoScanLocal')} />
            </Row>
            {isDesktop() && (
              <>
            <Row label={t('settings.discordRpc')} hint={t('settings.discordRpcHint')}>
              <Toggle checked={s.discordRpc} onChange={(v) => s.set({ discordRpc: v })} label={t('settings.discordRpc')} />
            </Row>
            {s.discordRpc && <DiscordRpcConfig />}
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

      <section className="card divide-y divide-[var(--border)] px-5">
        <h2 className="py-4 font-display text-lg font-bold">{t('settings.source')}</h2>
        <Row label={t('settings.provider')} hint={t(`settings.providerHint.${s.provider}` as 'settings.providerHint.ytmusic')}>
          <select className="input !w-auto" value={s.provider} onChange={(e) => s.set({ provider: e.target.value as ProviderId })}>
            {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Row>
        <div className="flex items-start gap-2 py-3 text-xs text-[var(--fg-muted)]">
          {providerInfo.official ? <ShieldCheck className="h-4 w-4 shrink-0 accent-text" /> : <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />}
          <span>{providerInfo.official ? 'Official API — covered by YouTube API Services Terms.' : 'Unofficial API — not covered by YouTube API Services Terms; see docs/INTEGRATION.md.'}</span>
        </div>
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
        <h2 className="py-4 font-display text-lg font-bold">{t('settings.data')}</h2>
        <Row label={t('settings.export')}><button onClick={exportLibrary} className="chip flex items-center gap-2"><Download className="h-4 w-4" /> JSON</button></Row>
        <Row label={t('settings.importJson')}>
          <input ref={fileRef} type="file" accept="application/json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importLibrary(f); e.target.value = ''; }} />
          <button onClick={() => fileRef.current?.click()} className="chip flex items-center gap-2"><Upload className="h-4 w-4" /> JSON</button>
        </Row>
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

      <section className="card space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold">{t('settings.about')}</h2>
          <UpdateCheckButton />
        </div>
        <Logo size={36} />
        <p className="text-sm text-[var(--fg-muted)]">Larpify {APP_VERSION} — {t('app.tagline')}</p>
        <p className="text-sm text-[var(--fg-muted)]">{t('settings.legal')}</p>
      </section>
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
