import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { BrowserRouter, HashRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AnimatePresence, MotionConfig } from 'framer-motion';
import { WifiOff } from 'lucide-react';
import { Sidebar, MobileNav } from '@/components/Sidebar';
import { PlayerBar, MiniPlayer } from '@/components/PlayerBar';
import { RightPanel } from '@/components/RightPanel';
import { VideoHost } from '@/components/VideoHost';
import { MenuHost } from '@/components/Menu';
import { GuiEditorDrawer } from '@/components/GuiEditorDrawer';
import { applyGuiLayout } from '@/theme/guiLayout';
import { applyCustomColors } from '@/theme/customColors';
import { Toasts } from '@/components/Toasts';
import { PlaylistPicker } from '@/components/PlaylistPicker';
import { NotificationBell } from '@/components/NotificationBell';
import { checkWrappedTriggers } from '@/services/wrapped';
import { scanLocalFolder } from '@/services/localFiles';
import { useLibrary } from '@/stores/library';
import { SplashScreen } from '@/components/SplashScreen';
import { Spinner } from '@/components/States';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { useSettings } from '@/stores/settings';
import { useUi } from '@/stores/ui';
import { useAuth } from '@/stores/auth';
import { useNotifications } from '@/stores/notifications';
import { registerMediaKeys, startClock, usePlayer } from '@/player/store';
import { startSync } from '@/services/sync';
import { startSpotifyAutoSync } from '@/services/spotifyPlaylistSync';
import { currentProvider } from '@/services/provider';
import { useOnline } from '@/lib/hooks';
import { pruneAllCaches } from '@/lib/cache';
import { isDesktop, isIos, isTauri, isPlayStore } from '@/lib/platform';
import { repairIosPaths } from '@/lib/iosPaths';
import { startDeviceSync } from '@/services/deviceSync';
import { useT } from '@/i18n';
import { registerShortcuts } from '@/lib/shortcuts';
import { startDesktopIntegration } from '@/lib/desktop';
import { applyTheme, getTheme } from '@/theme/themes';
import { Starfield } from '@/theme/Starfield';
import { ArtBackdrop, DynamicAccent } from '@/theme/DynamicTheme';
import { ArtworkGlow } from '@/components/ArtworkGlow';
import { TitleBar } from '@/components/TitleBar';
import { NewPlaylistDialog, DeletePlaylistDialog, ShortcutsDialog, ShortcutRouterBridge } from '@/components/AppDialogs';
import { MiniPlayerWindow } from '@/components/MiniPlayerWindow';
import { UpdateDialog } from '@/components/UpdateDialog';
import { CreateSheet, MobileMenu, useSpotifyMobile } from '@/components/MobileChrome';

const Mix = lazy(() => import('@/pages/Mix'));
const NewBackdrop = lazy(() => import('@/components/newui/NewBackdrop').then((m) => ({ default: m.NewBackdrop })));
const NewRail = lazy(() => import('@/components/newui/NewRail').then((m) => ({ default: m.NewRail })));
const NewHome = lazy(() => import('@/components/newui/NewHome'));
const NewLibrary = lazy(() => import('@/components/newui/NewLibrary'));
const WaveHome = lazy(() => import('@/components/wave/WaveHome'));
const WaveBackdrop = lazy(() => import('@/components/wave/WaveBackdrop').then((m) => ({ default: m.WaveBackdrop })));
const FullscreenPlayer = lazy(() => import('@/components/FullscreenPlayer').then((m) => ({ default: m.FullscreenPlayer })));
const CommandPalette = lazy(() => import('@/components/CommandPalette').then((m) => ({ default: m.CommandPalette })));
const LocalTrackEditorModal = lazy(() => import('@/components/LocalTrackEditorModal').then((m) => ({ default: m.LocalTrackEditorModal })));
const LarpifyWrappedModal = lazy(() => import('@/components/LarpifyWrappedModal').then((m) => ({ default: m.LarpifyWrappedModal })));

const Home = lazy(() => import('@/pages/Home'));
const Search = lazy(() => import('@/pages/Search'));
const Library = lazy(() => import('@/pages/Library'));
const Album = lazy(() => import('@/pages/Album'));
const Artist = lazy(() => import('@/pages/Artist'));
const Playlist = lazy(() => import('@/pages/Playlist'));
const RemotePlaylist = lazy(() => import('@/pages/RemotePlaylist'));
const Liked = lazy(() => import('@/pages/Liked'));
const History = lazy(() => import('@/pages/History'));
const Stats = lazy(() => import('@/pages/Stats'));
const Import = lazy(() => import('@/pages/Import'));
const LocalFiles = lazy(() => import('@/pages/LocalFiles'));
const Settings = lazy(() => import('@/pages/Settings'));
const Auth = lazy(() => import('@/pages/Auth'));
const Jam = lazy(() => import('@/pages/Jam'));

function useTheme() {
  const mode = useSettings((s) => s.theme);
  const colorTheme = useSettings((s) => s.colorTheme);
  const customColors = useSettings((s) => s.customColors);
  const layout = useSettings((s) => s.layout);
  const reduceMotion = useSettings((s) => s.reduceMotion);
  const lang = useSettings((s) => s.language);
  useEffect(() => {
    const apply = () => {
      const wantDark = mode === 'dark' || (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      const th = getTheme(colorTheme);
      const dark = applyTheme(th, wantDark);
      applyCustomColors(customColors, { translucent: Boolean(th.artBackdrop) });
      const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg && bg.startsWith('#') ? bg : (dark ? '#07080a' : '#f4f5f1'));
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [mode, colorTheme, customColors]);
  useEffect(() => {
    document.documentElement.dataset.layout = layout || 'classic';
  }, [layout]);
  useEffect(() => {
    document.documentElement.classList.toggle('reduce-motion', reduceMotion);
  }, [reduceMotion]);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
}

/** Marks <html> so the phone-only Spotify-style CSS applies. */
function useSpotifyMobileFlag() {
  const on = useSpotifyMobile();
  useEffect(() => {
    document.documentElement.dataset.spotifyMobile = on ? 'true' : 'false';
  }, [on]);
  return on;
}

function Main() {
  const location = useLocation();
  const uiStyle = useSettings((s) => s.uiStyle);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.scrollTo({ top: 0 });
  }, [location.pathname]);
  return (
    <div className="main-view card relative min-w-0 flex-1 overflow-hidden">
      <main ref={ref} className="scroll-area relative h-full w-full overflow-x-hidden">
        <ArtworkGlow />
        <div key={location.pathname} className="cozy-page relative">
        <ErrorBoundary key={location.pathname}>
          <Suspense fallback={<div className="flex h-64 items-center justify-center"><Spinner /></div>}>
            <Routes>
              <Route path="/" element={uiStyle === 'nowy' ? <NewHome /> : uiStyle === 'fala' ? <WaveHome /> : <Home />} />
              <Route path="/search" element={<Search />} />
              <Route path="/library" element={uiStyle === 'nowy' ? <NewLibrary /> : <Library />} />
              <Route path="/album/:id" element={<Album />} />
              <Route path="/artist/:id" element={<Artist />} />
              <Route path="/playlist/:id" element={<Playlist />} />
              <Route path="/remote-playlist/:provider/:id" element={<RemotePlaylist />} />
              <Route path="/liked" element={<Liked />} />
              <Route path="/history" element={<History />} />
              <Route path="/mix/:id" element={<Mix />} />
              <Route path="/stats" element={<Stats />} />
              <Route path="/import" element={<Import />} />
              <Route path="/local" element={<LocalFiles />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/auth" element={<Auth />} />
              <Route path="/jam" element={<Jam />} />
              <Route path="*" element={<Home />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
        </div>
      </main>
    </div>
  );
}

function OfflineBanner() {
  const online = useOnline();
  const t = useT();
  if (online) return null;
  return (
    <div className="flex items-center justify-center gap-2 bg-amber-500/15 py-1 text-xs text-amber-300">
      <WifiOff className="h-3.5 w-3.5" /> {t('offline')}
    </div>
  );
}

function LazyModals() {
  const fullscreen = useUi((s) => s.fullscreen);
  const commandPalette = useUi((s) => s.commandPaletteOpen);
  const localEditor = useUi((s) => s.localEditorFor);
  const activeWrapped = useNotifications((s) => s.activeWrapped);
  return (
    <Suspense fallback={null}>
      {fullscreen && <FullscreenPlayer />}
      {commandPalette && <CommandPalette />}
      {localEditor && <LocalTrackEditorModal />}
      {activeWrapped && <LarpifyWrappedModal />}
    </Suspense>
  );
}

export default function App() {
  useTheme();
  useSpotifyMobileFlag();
  const [splash, setSplash] = useState(() => !useSettings.getState().skipSplash);
  const reduceMotion = useSettings((s) => s.reduceMotion);
  const lite = useSettings((s) => s.liteMode);
  useEffect(() => {
    document.documentElement.classList.toggle('lite', lite);
  }, [lite]);
  const hasTrack = usePlayer((s) => s.index >= 0);
  const starfield = useSettings((s) => getTheme(s.colorTheme).starfield);
  const uiStyle = useSettings((s) => s.uiStyle);
  useEffect(() => {
    document.documentElement.dataset.ui = uiStyle;
  }, [uiStyle]);
  const dynamicTheme = useSettings((s) => getTheme(s.colorTheme).dynamic && !s.customColors?.enabled);
  const artBackdrop = useSettings((s) => getTheme(s.colorTheme).artBackdrop);
  const hasCustomBackdrop = useSettings((s) => Boolean(s.customBackdropUrl));
  const layout = useSettings((s) => s.layout);
  const guiLayout = useSettings((s) => s.guiLayout);
  const guiEditorOpen = useUi((s) => s.guiEditorOpen);
  const playerOnTop = guiLayout?.customized ? guiLayout.playerPosition === 'top' : layout === 'topbar';
  const trayHidden = useUi((s) => s.trayHidden);

  useEffect(() => {
    applyGuiLayout(guiLayout);
  }, [guiLayout]);

  useEffect(() => {
    if (guiEditorOpen) document.documentElement.setAttribute('data-gui-editing', 'true');
    else document.documentElement.removeAttribute('data-gui-editing');
    return () => document.documentElement.removeAttribute('data-gui-editing');
  }, [guiEditorOpen]);

  useEffect(() => {
    void useAuth.getState().init();
    const stopClock = startClock();
    const stopSync = startSync();
    const stopSpotifySync = startSpotifyAutoSync();
    const stopKeys = registerShortcuts();
    const stopDesktop = startDesktopIntegration();
    const stopDeviceSync = startDeviceSync();
    if (isIos()) void repairIosPaths().catch(() => {});
    registerMediaKeys();
    // Check for Monthly (1st of month) / Yearly (Jan 1) Larpify Wrapped after IDB hydration.
    const wrappedTimer = window.setTimeout(() => checkWrappedTriggers(), 1800);
    // Silently rescan saved local music folders on desktop startup (after IDB hydration).
    const localScanTimer = isTauri()
      ? window.setTimeout(() => {
          if (!useSettings.getState().autoScanLocalFolders) return;
          const folders = useLibrary.getState().localFolders;
          if (!folders.length) return;
          void (async () => {
            for (const dir of folders) {
              try {
                const tracks = await scanLocalFolder(dir);
                if (tracks.length) useLibrary.getState().addLocalTracks(tracks);
              } catch { /* folder may be offline/disconnected */ }
            }
          })();
        }, 2800)
      : 0;
    // Warm up the catalog session during the splash animation.
    const warm = currentProvider().init().catch(() => {});
    if (!useSettings.getState().skipSplash) {
      const minDelay = new Promise((r) => setTimeout(r, 1400));
      void Promise.race([Promise.all([warm, minDelay]), new Promise((r) => setTimeout(r, 3500))]).then(() => setSplash(false));
    }
    const onVis = () => {
      document.body.classList.toggle('app-hidden', document.hidden);
      if (document.hidden) pruneAllCaches();
    };
    onVis();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.clearTimeout(wrappedTimer);
      if (localScanTimer) window.clearTimeout(localScanTimer);
      stopClock(); stopSync(); stopSpotifySync(); stopKeys(); stopDesktop(); stopDeviceSync();
    };
  }, []);

  const Router = isTauri() ? HashRouter : BrowserRouter;

  return (
    <MotionConfig reducedMotion={reduceMotion ? 'always' : 'user'}>
      {dynamicTheme && <DynamicAccent />}
      {!trayHidden && !lite && (artBackdrop || hasCustomBackdrop) && <ArtBackdrop />}
      {!trayHidden && !lite && starfield && <Starfield />}
      {!trayHidden && uiStyle === 'nowy' && <Suspense fallback={null}><NewBackdrop /></Suspense>}
      <Router>
        {!trayHidden && uiStyle === 'fala' && <Suspense fallback={null}><WaveBackdrop /></Suspense>}
        {!trayHidden && (
          <>
            <div className="relative z-[1] flex h-full flex-col">
              <TitleBar />
              <OfflineBanner />
              {playerOnTop && <PlayerBar />}
              <div
                className={'app-shell ' + (
                  layout === 'compact'
                    ? 'flex min-h-0 flex-1 gap-1.5 p-1.5'
                    : layout === 'floating'
                      ? 'flex min-h-0 flex-1 gap-3 p-3 pb-2'
                      : layout === 'focus'
                        ? 'flex min-h-0 flex-1 flex-row-reverse gap-2 p-2'
                        : 'flex min-h-0 flex-1 gap-2 p-2'
                )}
              >
                {uiStyle === 'nowy' ? <Suspense fallback={null}><NewRail /></Suspense> : <Sidebar />}
                <Main />
                <RightPanel />
              </div>
              <div className={hasTrack ? 'mobile-player pb-1 md:pb-0' : 'mobile-player'}>
                <MiniPlayer />
              </div>
              {!playerOnTop && <PlayerBar />}
              <MobileNav />
            </div>
            <LazyModals />
            <MiniPlayerWindow />
            <MobileMenu />
            <CreateSheet />
            {!isPlayStore && <UpdateDialog />}
            <PlaylistPicker />
            {!isDesktop() && (
              <div className="fixed right-3 top-[calc(env(safe-area-inset-top)+0.75rem)] z-40">
                <NotificationBell />
              </div>
            )}
            <NewPlaylistDialog />
            <DeletePlaylistDialog />
            <ShortcutsDialog />
            <ShortcutRouterBridge />
            <GuiEditorDrawer />
            <MenuHost />
            <Toasts />
          </>
        )}
        {/* Kept mounted even when hidden to tray so YouTube/Spotify audio continues uninterrupted. */}
        <VideoHost />
      </Router>
      {!trayHidden && <AnimatePresence>{splash && <SplashScreen key="splash" />}</AnimatePresence>}
    </MotionConfig>
  );
}
