import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useDragControls } from 'framer-motion';
import { Link } from 'react-router-dom';
import { ChevronDown, Heart, ListMusic, MicVocal, MonitorPlay, Image as ImageIcon } from 'lucide-react';
import { useUi } from '@/stores/ui';
import { usePlayer } from '@/player/store';
import { useLibrary } from '@/stores/library';
import { useSettings } from '@/stores/settings';
import { useT } from '@/i18n';
import { useDominantColor, useMediaQuery } from '@/lib/hooks';
import { Artwork } from './Artwork';
import { ArtistLinks } from './TrackRow';
import { ProgressBar, TransportControls, VolumeControl } from './PlayerControls';
import { LyricsView } from './LyricsView';
import { QueueList } from './QueueList';
import { isMobileApp } from '@/lib/platform';
import { VideoSlot, useYouTubeShowing } from './VideoHost';
import { Visualizer } from './Visualizer';
import { NewLookPlayer } from './looks/NewLookPlayer';
import { cn } from '@/lib/utils';

type Side = 'lyrics' | 'queue';

/** Pulling the player down far enough, or flicking it, goes back to the app. */
export function pulledToClose(y: number, velocity: number, x = 0): boolean {
  return y > Math.abs(x) && (y > 140 || (velocity > 600 && y > 40));
}

/** A drag counts as a swipe when it goes far enough, or is flicked. */
export function swipeCover(offset: number, velocity: number, vertical = 0): void {
  if (Math.abs(vertical) > Math.abs(offset)) return; // a pull downwards, not a swipe
  if (Math.abs(offset) < 80 && !(Math.abs(velocity) > 500 && Math.abs(offset) > 30)) return;
  if (offset < 0) usePlayer.getState().next(true);
  else usePlayer.getState().prev(true);
}

export function FullscreenPlayer() {
  const look = useSettings((s) => s.experimentalLook);
  const open = useUi((s) => s.fullscreen);
  if (look !== 'off') return open ? <NewLookPlayer look={look} /> : null;
  return <ClassicPlayer />;
}

function ClassicPlayer() {
  const t = useT();
  const lite = useSettings((s) => s.liteMode);
  const open = useUi((s) => s.fullscreen);
  const setOpen = useUi((s) => s.setFullscreen);
  const track = usePlayer((s) => s.queue[s.index]);
  const isSpotifyProvider = useSettings((s) => s.provider === 'spotify');
  // On a phone there is a picture only when the song is in YouTube's own player.
  const phoneVideo = useYouTubeShowing();
  const isYtVideo = isMobileApp() ? phoneVideo : !!track && track.source.kind === 'youtube' && !isSpotifyProvider;
  const contextLabel = usePlayer((s) => s.contextLabel);
  const playing = usePlayer((s) => s.status === 'playing');
  const liked = useLibrary((s) => !!track && !!s.likedIds[track.id]);
  const color = useDominantColor(track?.artwork);
  const [side, setSide] = useState<Side>('lyrics');
  const [showVideo, setShowVideo] = useState(false);
  const wide = useMediaQuery('(min-width: 1024px)');
  const touch = useMediaQuery('(pointer: coarse)');
  const pull = useDragControls();
  const [mobileTab, setMobileTab] = useState<'player' | Side>('player');

  const requestedTab = useUi((s) => s.fullscreenTab);
  useEffect(() => {
    if (!open || !requestedTab) return;
    setSide(requestedTab);
    setMobileTab(requestedTab);
    useUi.setState({ fullscreenTab: null });
  }, [open, requestedTab]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ y: '100%' }}
          animate={{ y: 0 }}
          exit={{ y: '100%' }}
          transition={{ type: 'spring', stiffness: 260, damping: 32 }}
          // Phones: the whole player follows a finger pulling it down.
          // The YouTube card sits outside the player and has to be told it moved.
          onUpdate={() => window.dispatchEvent(new Event('larpify:layout'))}
          drag={touch ? 'y' : false}
          dragControls={pull}
          dragListener={false}
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0, bottom: 1 }}
          onDragEnd={(_, info) => { if (pulledToClose(info.offset.y, info.velocity.y, info.offset.x)) setOpen(false); }}
          onPointerDown={(e) => {
            // Controls and the lyrics and queue lists keep their own gestures.
            if (touch && !(e.target as Element).closest('button, a, input, [data-no-pull]')) pull.start(e);
          }}
          style={touch ? { touchAction: 'none' } : undefined}
          className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[var(--bg)] pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]"
          role="dialog"
          aria-label={t('common.fullscreen')}
        >
          {/* Ambient background (pure CSS gradients — avoids GPU-heavy full-screen blur-3xl bitmap) */}
          <div className="pointer-events-none absolute inset-0 transition-colors duration-1000" style={{ background: `radial-gradient(120% 80% at 20% 10%, ${color}dd, transparent 60%), radial-gradient(90% 70% at 90% 90%, ${color}77, transparent 70%)` }} />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/10 via-black/30 to-black/75" />
          {!lite && <Visualizer mode="wave" className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 w-full opacity-40" />}

          <header className="relative z-10 flex items-center justify-between p-4 text-white">
            <button onClick={() => setOpen(false)} className="rounded-full p-2 hover:bg-white/10" aria-label={t('common.close')}><ChevronDown className="h-6 w-6" /></button>
            <div className="text-center text-xs uppercase tracking-[0.2em] text-white/70">{contextLabel ?? 'larpify.'}</div>
            {isYtVideo && wide ? (
              <button onClick={() => setShowVideo((v) => !v)} className="flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs hover:bg-white/20" aria-pressed={showVideo}>
                {showVideo ? <ImageIcon className="h-4 w-4" /> : <MonitorPlay className="h-4 w-4" />} {showVideo ? t('common.artwork') : t('player.video')}
              </button>
            ) : <div className="w-10" />}
          </header>

          {!wide && (
            <div className="relative z-10 flex justify-center gap-2 pb-2">
              {(['player', 'lyrics', 'queue'] as const).map((tab) => (
                <button key={tab} data-active={mobileTab === tab} onClick={() => setMobileTab(tab)} className="chip !bg-white/10 !text-white data-[active=true]:!bg-white data-[active=true]:!text-black">
                  {tab === 'player' ? '♪' : tab === 'lyrics' ? t('common.lyrics') : t('common.queue')}
                </button>
              ))}
            </div>
          )}

          <div className="relative z-10 grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] gap-8 px-6 pb-4 text-white lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:px-12">
            {(wide || mobileTab === 'player') && (
              <div className="flex min-h-0 min-w-0 flex-col items-center gap-6 overflow-y-auto [justify-content:safe_center] pointer-coarse:touch-none">
                <div className="relative w-full shrink-0 max-w-[clamp(180px,calc(100dvh-28.5rem),520px)] lg:max-w-[min(60vh,520px)]">
                  {isYtVideo && (showVideo || !wide) ? (
                    <VideoSlot priority={11} className="aspect-video w-full shadow-2xl" />
                  ) : (
                    // Swipe the cover: left for the next song, right for the one before.
                    <motion.div
                      key={track?.id}
                      drag="x"
                      dragSnapToOrigin
                      dragElastic={0.6}
                      dragConstraints={{ left: 0, right: 0 }}
                      onDragEnd={(_, info) => swipeCover(info.offset.x, info.velocity.x, info.offset.y)}
                      style={{ touchAction: 'none' }}
                      className="cursor-grab active:cursor-grabbing [&_img]:pointer-events-none"
                      initial={{ scale: 0.94, opacity: 0 }}
                      animate={{ scale: playing ? 1 : 0.94, opacity: 1 }}
                      transition={{ type: 'spring', stiffness: 120, damping: 18 }}
                    >
                      <Artwork src={track?.artwork} size={600} className="aspect-square w-full shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)]" rounded="rounded-2xl" eager />
                    </motion.div>
                  )}
                </div>
                <div className="w-full shrink-0 max-w-[520px] lg:max-w-[min(60vh,520px)]">
                  <div className="flex items-start justify-between gap-4">
                    {/* A link opens its page behind the player, so get out of the way. */}
                    <div className="min-w-0" onClickCapture={(e) => { if ((e.target as Element).closest('a')) setOpen(false); }}>
                      <motion.h1 key={track?.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="truncate font-display text-2xl font-bold sm:text-3xl">{track?.title ?? t('player.nothing')}</motion.h1>
                      {track && <ArtistLinks track={track} searchMissing className="block text-white/70" />}
                      {track?.album && (
                        <Link
                          to={track.album.id ? `/album/${track.album.id}` : `/search?q=${encodeURIComponent(`${track.artists[0]?.name ?? ''} ${track.album.name}`.trim())}`}
                          state={{ pasted: Date.now() }}
                          className="block truncate text-sm text-white/50 hover:underline"
                        >
                          {track.album.name}
                        </Link>
                      )}
                    </div>
                    {track && (
                      <button onClick={() => useUi.getState().openPlaylistPicker([track])} className={cn('rounded-full p-2 hover:bg-white/10', liked && 'text-[var(--accent)]')} aria-label={liked ? t('common.unlike') : t('common.like')}>
                        <Heart className="h-6 w-6" fill={liked ? 'currentColor' : 'none'} />
                      </button>
                    )}
                  </div>
                  <ProgressBar className="mt-4 !text-white/70 [&_.range]:[--fg:#fff]" />
                  <div className="mt-2"><TransportControls size="lg" /></div>
                  <div className="mt-4 flex items-center justify-between">
                    <VolumeControl className="[&_.range]:[--fg:#fff]" />
                  </div>
                </div>
              </div>
            )}

            {(wide || mobileTab !== 'player') && (
              <div data-no-pull className="glass flex min-h-0 flex-col overflow-hidden rounded-2xl border border-white/10 !bg-black/25 text-white [--fg-muted:rgba(255,255,255,.6)] [--fg-subtle:rgba(255,255,255,.4)] [--fg:#fff] [--surface-2:rgba(255,255,255,.08)] [--surface-hover:rgba(255,255,255,.12)] [--border:rgba(255,255,255,.1)]">
                {wide && (
                  <div className="flex gap-2 border-b border-white/10 p-3">
                    <button data-active={side === 'lyrics'} onClick={() => setSide('lyrics')} className="chip flex items-center gap-1.5"><MicVocal className="h-4 w-4" /> {t('common.lyrics')}</button>
                    <button data-active={side === 'queue'} onClick={() => setSide('queue')} className="chip flex items-center gap-1.5"><ListMusic className="h-4 w-4" /> {t('common.queue')}</button>
                  </div>
                )}
                <div className="min-h-0 flex-1">
                  {(wide ? side : mobileTab) === 'lyrics' ? (
                    <LyricsView track={track} large />
                  ) : (
                    <div className="scroll-area h-full"><QueueList /></div>
                  )}
                </div>
                {!wide && isYtVideo && (
                  <div className="border-t border-white/10 p-3">
                    <VideoSlot priority={10} className="h-[200px] w-full" />
                  </div>
                )}
                {wide && !showVideo && isYtVideo && (
                  <div className="flex items-center gap-3 border-t border-white/10 p-3">
                    <VideoSlot priority={10} className="h-[200px] w-[356px] shrink-0" />
                    <p className="text-xs text-white/50">{t('player.ytNotice')}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
