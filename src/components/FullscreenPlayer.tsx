import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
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
import { VideoSlot } from './VideoHost';
import { Visualizer } from './Visualizer';
import { cn } from '@/lib/utils';

type Side = 'lyrics' | 'queue';

export function FullscreenPlayer() {
  const t = useT();
  const open = useUi((s) => s.fullscreen);
  const setOpen = useUi((s) => s.setFullscreen);
  const track = usePlayer((s) => s.queue[s.index]);
  const isSpotifyProvider = useSettings((s) => s.provider === 'spotify');
  const isYtVideo = !!track && track.source.kind === 'youtube' && !isSpotifyProvider;
  const contextLabel = usePlayer((s) => s.contextLabel);
  const playing = usePlayer((s) => s.status === 'playing');
  const liked = useLibrary((s) => !!track && !!s.likedIds[track.id]);
  const color = useDominantColor(track?.artwork);
  const [side, setSide] = useState<Side>('lyrics');
  const [showVideo, setShowVideo] = useState(false);
  const wide = useMediaQuery('(min-width: 1024px)');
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
          className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[var(--bg)] pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]"
          role="dialog"
          aria-label={t('common.fullscreen')}
        >
          {/* Ambient background (pure CSS gradients — avoids GPU-heavy full-screen blur-3xl bitmap) */}
          <div className="pointer-events-none absolute inset-0 transition-colors duration-1000" style={{ background: `radial-gradient(120% 80% at 20% 10%, ${color}dd, transparent 60%), radial-gradient(90% 70% at 90% 90%, ${color}77, transparent 70%)` }} />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/10 via-black/30 to-black/75" />
          <Visualizer mode="wave" className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 w-full opacity-40" />

          <header className="relative z-10 flex items-center justify-between p-4 text-white">
            <button onClick={() => setOpen(false)} className="rounded-full p-2 hover:bg-white/10" aria-label={t('common.close')}><ChevronDown className="h-6 w-6" /></button>
            <div className="text-center text-xs uppercase tracking-[0.2em] text-white/70">{contextLabel ?? 'larpify.'}</div>
            {isYtVideo ? (
              <button onClick={() => setShowVideo((v) => !v)} className="hidden lg:flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs hover:bg-white/20" aria-pressed={showVideo}>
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
              <div className="flex min-h-0 min-w-0 flex-col items-center gap-6 overflow-y-auto [justify-content:safe_center]">
                <div className="relative w-full shrink-0 max-w-[clamp(180px,calc(100dvh-27rem),520px)] lg:max-w-[min(60vh,520px)]">
                  {isYtVideo && (showVideo || !wide) ? (
                    <VideoSlot priority={11} className="aspect-video w-full shadow-2xl" />
                  ) : (
                    <motion.div key={track?.id} initial={{ scale: 0.94, opacity: 0 }} animate={{ scale: playing ? 1 : 0.94, opacity: 1 }} transition={{ type: 'spring', stiffness: 120, damping: 18 }}>
                      <Artwork src={track?.artwork} size={600} className="aspect-square w-full shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)]" rounded="rounded-2xl" eager />
                    </motion.div>
                  )}
                </div>
                <div className="w-full shrink-0 max-w-[520px] lg:max-w-[min(60vh,520px)]">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <motion.h1 key={track?.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="truncate font-display text-2xl font-bold sm:text-3xl">{track?.title ?? t('player.nothing')}</motion.h1>
                      {track && <ArtistLinks track={track} className="block text-white/70" />}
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
              <div className="glass flex min-h-0 flex-col overflow-hidden rounded-2xl border border-white/10 !bg-black/25 text-white [--fg-muted:rgba(255,255,255,.6)] [--fg-subtle:rgba(255,255,255,.4)] [--fg:#fff] [--surface-2:rgba(255,255,255,.08)] [--surface-hover:rgba(255,255,255,.12)] [--border:rgba(255,255,255,.1)]">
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
