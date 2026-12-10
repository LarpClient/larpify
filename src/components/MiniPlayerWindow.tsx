import { useEffect, useRef } from 'react';
import { Maximize2, Heart, X, Pin, PinOff, Play, Pause } from 'lucide-react';
import { useUi } from '@/stores/ui';
import { usePlayer } from '@/player/store';
import { useLibrary } from '@/stores/library';
import { useSettings } from '@/stores/settings';
import { useT } from '@/i18n';
import { isDesktop } from '@/lib/platform';
import { Artwork } from './Artwork';
import { ProgressBar, TransportControls, VolumeControl } from './PlayerControls';
import { VideoSlot } from './VideoHost';
import { artistNames, cn } from '@/lib/utils';

/**
 * Compact Always-on-Top desktop Mini-Player mode for Tauri.
 * Resizes the window down to a sleek widget and restores previous geometry on exit.
 */
export function MiniPlayerWindow() {
  const mini = useUi((s) => s.miniMode);
  const alwaysOnTop = useSettings((s) => s.miniPlayerAlwaysOnTop);
  const prevGeom = useRef<{ width: number; height: number; maximized: boolean } | null>(null);

  useEffect(() => {
    if (!isDesktop()) return;
    let active = true;
    void (async () => {
      const { getCurrentWindow, LogicalSize } = await import('@tauri-apps/api/window');
      if (!active) return;
      const win = getCurrentWindow();
      if (mini) {
        const maximized = await win.isMaximized().catch(() => false);
        const factor = await win.scaleFactor().catch(() => 1);
        const sz = await win.innerSize().catch(() => null);
        if (sz && !prevGeom.current) {
          prevGeom.current = { width: Math.round(sz.width / factor), height: Math.round(sz.height / factor), maximized };
        }
        if (maximized) await win.unmaximize().catch(() => {});
        await win.setMinSize(new LogicalSize(340, 360)).catch(() => {});
        await win.setSize(new LogicalSize(380, 390)).catch(() => {});
        await win.setAlwaysOnTop(alwaysOnTop).catch(() => {});
      } else if (prevGeom.current) {
        const { width, height, maximized } = prevGeom.current;
        prevGeom.current = null;
        await win.setAlwaysOnTop(false).catch(() => {});
        await win.setMinSize(new LogicalSize(420, 520)).catch(() => {});
        await win.setSize(new LogicalSize(Math.max(900, width), Math.max(640, height))).catch(() => {});
        if (maximized) await win.maximize().catch(() => {});
      }
    })();
    return () => { active = false; };
  }, [mini, alwaysOnTop]);

  if (!mini) return null;
  return <MiniPlayerWindowInner />;
}

function MiniPlayerWindowInner() {
  const t = useT();
  const setMini = useUi((s) => s.setMiniMode);
  const track = usePlayer((s) => s.queue[s.index]);
  const playing = usePlayer((s) => s.status === 'playing');
  const togglePlay = usePlayer((s) => s.togglePlay);
  const isSpotifyProvider = useSettings((s) => s.provider === 'spotify');
  const alwaysOnTop = useSettings((s) => s.miniPlayerAlwaysOnTop);
  const opacity = useSettings((s) => s.miniPlayerOpacity);
  const setSettings = useSettings((s) => s.set);
  const showVideo = !!track && track.source.kind === 'youtube' && !isSpotifyProvider;
  const liked = useLibrary((s) => !!track && !!s.likedIds[track.id]);
  const toggleLike = useLibrary((s) => s.toggleLike);
  const clampedOpacity = Math.min(100, Math.max(40, opacity || 100));

  return (
    <div
      className="fixed inset-0 z-[55] flex flex-col bg-[var(--bg)] text-[var(--fg)] transition-opacity"
      style={{ opacity: clampedOpacity / 100 }}
    >
      <div data-tauri-drag-region className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] px-2.5 text-xs text-[var(--fg-muted)]">
        <div data-tauri-drag-region className="flex items-center gap-1.5">
          <span data-tauri-drag-region className="font-display font-semibold text-[var(--fg)]">larpify<span className="text-[var(--logo-accent)]">.</span></span>
          {track && (
            <button
              type="button"
              onClick={togglePlay}
              aria-label={playing ? t('common.pause') : t('common.play')}
              title={playing ? t('common.pause') : t('common.play')}
              className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)]"
            >
              {playing ? <Pause className="h-3 w-3" fill="currentColor" /> : <Play className="ml-0.5 h-3 w-3" fill="currentColor" />}
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <input
            type="range"
            min={40}
            max={100}
            step={5}
            value={clampedOpacity}
            onChange={(e) => setSettings({ miniPlayerOpacity: Number(e.target.value) })}
            aria-label={t('player.miniOpacity')}
            title={`${t('player.miniOpacity')}: ${clampedOpacity}%`}
            className="range !w-14"
            style={{ '--pct': `${((clampedOpacity - 40) / 60) * 100}%` } as React.CSSProperties}
          />
          <button
            type="button"
            onClick={() => setSettings({ miniPlayerAlwaysOnTop: !alwaysOnTop })}
            aria-label={t('player.alwaysOnTop')}
            title={t('player.alwaysOnTop')}
            className={cn('btn-ghost p-1', alwaysOnTop && 'accent-text')}
          >
            {alwaysOnTop ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setMini(false)}
            aria-label={t('player.exitMiniMode')}
            title={t('player.exitMiniMode')}
            className="btn-ghost p-1"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setMini(false)}
            aria-label={t('common.close')}
            className="btn-ghost p-1"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-between gap-2 p-3">
        {track ? (
          <>
            <div className="flex items-center gap-3">
              <Artwork src={track.artwork} size={120} className="h-11 w-11 shrink-0" rounded="rounded-md" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{track.title}</div>
                <div className="truncate text-xs text-[var(--fg-muted)]">{artistNames(track.artists)}</div>
              </div>
              <button
                type="button"
                aria-label={liked ? t('common.unlike') : t('common.like')}
                onClick={() => toggleLike(track)}
                className={cn('btn-ghost p-1.5', liked && 'accent-text')}
              >
                <Heart className="h-4 w-4" fill={liked ? 'currentColor' : 'none'} />
              </button>
            </div>
            {showVideo && <VideoSlot priority={8} className="h-[200px] w-full shrink-0 rounded-lg" />}
            <div className="space-y-1">
              <ProgressBar />
              <div className="flex items-center justify-between gap-2">
                <TransportControls />
                <VolumeControl className="[&_.range]:w-16" />
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center text-sm text-[var(--fg-muted)]">{t('player.nothing')}</div>
        )}
      </div>
    </div>
  );
}
