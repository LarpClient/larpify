import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Heart, ListMusic, MicVocal, Maximize2, Disc3, Play, Pause, Moon, Gauge, PictureInPicture2, Radio, AudioLines, RefreshCw } from 'lucide-react';
import { usePlayer, useClock } from '@/player/store';
import { LikeHeart } from './LikeHeart';
import { useLibrary } from '@/stores/library';
import { useUi } from '@/stores/ui';
import { useSettings } from '@/stores/settings';
import { useJam } from '@/stores/jam';
import { useT } from '@/i18n';
import { Artwork } from './Artwork';
import { ArtistLinks, bandcampAlbumHref } from './TrackRow';
import { openMenuFromEvent } from './Menu';
import { trackMenuItems } from './trackActions';
import { ProgressBar, TransportControls, VolumeControl } from './PlayerControls';
import { cn } from '@/lib/utils';
import { djOtherPicks, startDj, stopDj, useDj } from '@/dj/dj';
import { useDominantColor, useMediaQuery } from '@/lib/hooks';
import { isDesktop } from '@/lib/platform';

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const SLEEP_PRESETS: Array<'off' | 'track' | number> = ['off', 'track', 10, 15, 30, 45, 60];

export function PlayerBar() {
  const isDesktop = useMediaQuery('(min-width: 768px)');
  if (!isDesktop) return null;
  return <PlayerBarInner />;
}

function PlayerBarInner() {
  const t = useT();
  const navigate = useNavigate();
  const track = usePlayer((s) => s.queue[s.index]);
  const liked = useLibrary((s) => !!track && !!s.likedIds[track.id]);
  const djActive = useDj((s) => s.active);
  const playing = usePlayer((s) => s.status === 'playing');
  const playbackRate = usePlayer((s) => s.playbackRate);
  const setPlaybackRate = usePlayer((s) => s.setPlaybackRate);
  const sleepTimer = usePlayer((s) => s.sleepTimer);
  const setSleepTimer = usePlayer((s) => s.setSleepTimer);
  const rightPanel = useUi((s) => s.rightPanel);
  const toggleRightPanel = useUi((s) => s.toggleRightPanel);
  const openPanel = useUi((s) => s.openPanel);
  const jamLive = useJam((s) => s.status === 'connected' || s.status === 'reconnecting');
  const jamCount = useJam((s) => s.members.length);
  const setFullscreen = useUi((s) => s.setFullscreen);
  const setMiniMode = useUi((s) => s.setMiniMode);
  const isTopBar = useSettings((s) => (s.guiLayout?.customized ? s.guiLayout.playerPosition === 'top' : s.layout === 'topbar'));
  const showPlayerArt = useSettings((s) => !s.guiLayout?.customized || s.guiLayout.showPlayerArt !== false);
  const showPlayerLike = useSettings((s) => !s.guiLayout?.customized || s.guiLayout.showPlayerLike !== false);
  const showPlayerSpeed = useSettings((s) => !s.guiLayout?.customized || (s.guiLayout.showPlayerSpeed ?? s.guiLayout.showPlayerExtras ?? true) !== false);
  const showPlayerSleep = useSettings((s) => !s.guiLayout?.customized || (s.guiLayout.showPlayerSleep ?? s.guiLayout.showPlayerExtras ?? true) !== false);
  const showPlayerPanels = useSettings((s) => !s.guiLayout?.customized || s.guiLayout.showPlayerPanels !== false);
  const showPlayerVolume = useSettings((s) => !s.guiLayout?.customized || s.guiLayout.showPlayerVolume !== false);
  const showPlayerMini = useSettings((s) => !s.guiLayout?.customized || s.guiLayout.showPlayerMini !== false);
  const showPlayerFullscreen = useSettings((s) => !s.guiLayout?.customized || s.guiLayout.showPlayerFullscreen !== false);
  const showSourceBadges = useSettings((s) => s.showSourceBadges !== false);
  const [popover, setPopover] = useState<'speed' | 'sleep' | null>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [sleepNow, setSleepNow] = useState(() => Date.now());

  useEffect(() => {
    if (sleepTimer.mode !== 'time') return;
    setSleepNow(Date.now());
    const id = window.setInterval(() => setSleepNow(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [sleepTimer]);

  useEffect(() => {
    if (!popover) return;
    const onDown = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) setPopover(null);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [popover]);

  const sleepActive = sleepTimer.mode !== 'off';
  const sleepRemainingMin = sleepTimer.mode === 'time' ? Math.max(1, Math.ceil((sleepTimer.endsAt - sleepNow) / 60_000)) : null;

  return (
    <footer className="player-bar hidden h-[84px] shrink-0 grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)] items-center gap-4 px-3 md:grid" aria-label="Player">
      <div
        className="player-sec-track flex min-w-0 items-center gap-3"
        onContextMenu={(e) => { if (track) openMenuFromEvent(e, trackMenuItems(track, navigate)); }}
      >
        {track ? (
          <>
            {showPlayerArt && (
              <button key={track.id} onClick={() => setFullscreen(true)} aria-label={t('common.fullscreen')} className={cn('cozy-swap group relative shrink-0 rounded-md', playing && 'cozy-breathe')}>
                <Artwork src={track.artwork} size={120} className="player-art-box h-14 w-14 shadow-md" rounded="rounded-md" />
                <Maximize2 className="absolute inset-0 m-auto h-5 w-5 text-white opacity-0 drop-shadow transition-opacity group-hover:opacity-100" />
              </button>
            )}
            <div key={`info-${track.id}`} className="cozy-swap cozy-swap-late min-w-0">
              <div className="flex items-center gap-1.5 truncate text-sm font-semibold">
                <span className="truncate">
                  {track.album?.id ? (
                    <Link to={`/album/${track.album.id}`} className="hover:underline">{track.title}</Link>
                  ) : bandcampAlbumHref(track) ? (
                    <Link to={bandcampAlbumHref(track)!} state={{ pasted: Date.now() }} className="hover:underline">{track.title}</Link>
                  ) : track.title}
                </span>
                {showSourceBadges && (() => {
                  const badge = track.format ?? (track.source.kind === 'spotify' || track.provider === 'spotify' ? 'Spotify' : undefined);
                  if (!badge) return null;
                  return (
                    <span
                      className={cn(
                        'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wide',
                        badge.startsWith('FLAC') || badge.startsWith('WAV') || badge.startsWith('AIFF')
                          ? 'bg-[color-mix(in_srgb,var(--accent)_18%,transparent)] accent-text ring-1 ring-inset ring-[color-mix(in_srgb,var(--accent)_35%,transparent)]'
                          : badge === 'Spotify'
                            ? 'bg-[#1db954]/15 text-[#1ed760] ring-1 ring-inset ring-[#1db954]/35'
                            : badge === 'SoundCloud' || badge.startsWith('SC ·')
                              ? 'bg-[#ff7700]/15 text-[#ff8822] ring-1 ring-inset ring-[#ff7700]/35'
                              : badge === 'Bandcamp'
                                ? 'bg-[#1da0c3]/15 text-[#3cc2e6] ring-1 ring-inset ring-[#1da0c3]/35'
                                : badge === 'YouTube'
                                  ? 'bg-[#ff0033]/15 text-[#ff4d6d] ring-1 ring-inset ring-[#ff0033]/35'
                                  : 'bg-[var(--surface-hover)] text-[var(--fg-muted)]',
                      )}
                    >
                      {badge}
                    </span>
                  );
                })()}
              </div>
              <ArtistLinks track={track} className="block text-xs text-[var(--fg-muted)]" />
            </div>
            {showPlayerLike && (
              <button aria-label={liked ? t('common.unlike') : t('common.like')} onClick={() => useUi.getState().openPlaylistPicker([track])} className={cn('btn-ghost p-2', liked && 'accent-text')}>
                <LikeHeart liked={liked} className="h-4 w-4" />
              </button>
            )}
          </>
        ) : (
          <span className="text-sm text-[var(--fg-subtle)]">{t('player.nothing')}</span>
        )}
      </div>
      <div className="player-sec-controls flex flex-col items-center gap-1">
        <TransportControls />
        <ProgressBar className="max-w-2xl" />
      </div>
      <div ref={popRef} className="player-sec-tools relative flex items-center justify-end gap-0.5">
        {/* Spotify's player has no speed control. */}
        {showPlayerSpeed && track?.source.kind !== 'spotify' && (
          <button
            type="button"
            aria-label={t('player.speed')}
            title={t('player.speed')}
            onClick={() => setPopover((p) => (p === 'speed' ? null : 'speed'))}
            className={cn('btn-ghost hidden items-center gap-0.5 px-2 py-1.5 text-xs font-semibold tabular-nums xl:flex', playbackRate !== 1 && 'accent-text')}
          >
            {playbackRate === 1 ? <Gauge className="h-4 w-4" /> : `${playbackRate}×`}
          </button>
        )}
        {showPlayerSleep && (
          <button
            type="button"
            aria-label={t('player.sleepTimer')}
            title={t('player.sleepTimer')}
            onClick={() => setPopover((p) => (p === 'sleep' ? null : 'sleep'))}
            className={cn('btn-ghost relative hidden items-center gap-1 p-2 xl:flex', sleepActive && 'accent-text')}
          >
            <Moon className="h-4 w-4" />
            {sleepRemainingMin !== null && <span className="text-[10px] font-semibold tabular-nums">{sleepRemainingMin}m</span>}
            {sleepActive && <span className="absolute bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-[var(--accent)]" />}
          </button>
        )}

        {popover === 'speed' && (
          <div className={cn('glass absolute right-24 z-50 w-36 rounded-xl border border-[var(--border)] p-1.5 shadow-[var(--shadow)]', isTopBar ? 'top-12' : 'bottom-12')}>
            <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-subtle)]">{t('player.speed')}</div>
            {SPEEDS.map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => { setPlaybackRate(sp); setPopover(null); }}
                className={cn('flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs hover:bg-[var(--surface-hover)]', playbackRate === sp && 'accent-text font-semibold')}
              >
                <span>{sp}×</span>
                {sp === 1 && <span className="text-[10px] text-[var(--fg-subtle)]">100%</span>}
              </button>
            ))}
          </div>
        )}

        {popover === 'sleep' && (
          <div className={cn('glass absolute right-16 z-50 w-48 rounded-xl border border-[var(--border)] p-1.5 shadow-[var(--shadow)]', isTopBar ? 'top-12' : 'bottom-12')}>
            <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-subtle)]">{t('player.sleepTimer')}</div>
            {SLEEP_PRESETS.map((preset) => {
              const label = preset === 'off' ? t('player.sleepOff') : preset === 'track' ? t('player.sleepEndOfTrack') : t('player.sleepMinutes', { n: preset });
              const active = (preset === 'off' && sleepTimer.mode === 'off') || (preset === 'track' && sleepTimer.mode === 'track');
              return (
                <button
                  key={String(preset)}
                  type="button"
                  onClick={() => { setSleepTimer(preset); setPopover(null); }}
                  className={cn('flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-[var(--surface-hover)]', active && 'accent-text font-semibold')}
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}

        {showPlayerPanels && (
          <>
            <PanelButton active={rightPanel === 'nowPlaying'} onClick={() => toggleRightPanel('nowPlaying')} label={t('queue.nowPlaying')} icon={Disc3} wideOnly />
            <PanelButton active={rightPanel === 'lyrics'} onClick={() => openPanel('lyrics')} label={t('common.lyrics')} icon={MicVocal} />
            <PanelButton active={rightPanel === 'queue'} onClick={() => openPanel('queue')} label={t('common.queue')} icon={ListMusic} />
            <button
              type="button"
              aria-label={t('jam.title')}
              title={t('jam.title')}
              aria-pressed={rightPanel === 'jam'}
              onClick={() => toggleRightPanel('jam')}
              className={cn(
                'btn-ghost relative hidden items-center gap-1 p-2 lg:flex',
                (rightPanel === 'jam' || jamLive) && 'accent-text',
              )}
            >
              <Radio className="h-4 w-4" />
              {jamLive && (
                <>
                  <span className="text-[10px] font-bold tabular-nums">{jamCount}</span>
                  <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399]" />
                </>
              )}
              {rightPanel === 'jam' && !jamLive && (
                <span className="absolute bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-[var(--accent)]" />
              )}
            </button>
          </>
        )}
        <button
          type="button"
          aria-label={djActive ? t('dj.stop') : t('dj.start')}
          title={djActive ? t('dj.stop') : t('dj.start')}
          aria-pressed={djActive}
          onClick={djActive ? stopDj : startDj}
          className={cn(
            'ml-1 flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-bold transition-colors',
            djActive
              ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
              : 'border-[var(--border)] text-[var(--fg-muted)] hover:text-[var(--fg)]',
          )}
        >
          <AudioLines className={cn('h-4 w-4', djActive && playing && 'animate-pulse')} />
          <span className="hidden xl:inline">{djActive ? t('dj.on') : t('dj.off')}</span>
          <span className="xl:hidden">{djActive ? t('dj.onShort') : t('dj.offShort')}</span>
        </button>
        {djActive && (
          <button
            type="button"
            aria-label={t('dj.other')}
            title={t('dj.other')}
            onClick={djOtherPicks}
            className="btn-accent ml-1 flex h-9 w-9 shrink-0 items-center justify-center !rounded-full !p-0"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        )}
        {showPlayerVolume && <VolumeControl className="ml-1 hidden md:flex [&_.range]:w-16 lg:[&_.range]:w-24" />}
        {isDesktop() && showPlayerMini && (
          <button aria-label={t('player.miniMode')} title={t('player.miniMode')} onClick={() => setMiniMode(true)} className="btn-ghost p-2">
            <PictureInPicture2 className="h-4 w-4" />
          </button>
        )}
        {showPlayerFullscreen && (
          <button aria-label={t('common.fullscreen')} title={t('common.fullscreen')} onClick={() => setFullscreen(true)} className="btn-ghost p-2"><Maximize2 className="h-4 w-4" /></button>
        )}
      </div>
    </footer>
  );
}

function PanelButton({ active, onClick, label, icon: Icon, wideOnly }: { active: boolean; onClick: () => void; label: string; icon: typeof Heart; wideOnly?: boolean }) {
  return (
    <button aria-label={label} title={label} aria-pressed={active} onClick={onClick} className={cn('btn-ghost relative hidden p-2', wideOnly ? 'lg:block' : 'md:block', active && 'accent-text')}>
      <Icon className="h-4 w-4" />
      {active && <span className="absolute bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-[var(--accent)]" />}
    </button>
  );
}

/** Compact player for phones/tablets, sits above the bottom navigation. */
export function MiniPlayer() {
  const isMobile = useMediaQuery('(max-width: 767px)');
  if (!isMobile) return null;
  return <MiniPlayerInner />;
}

function MiniPlayerInner() {
  const t = useT();
  const track = usePlayer((s) => s.queue[s.index]);
  const status = usePlayer((s) => s.status);
  const togglePlay = usePlayer((s) => s.togglePlay);
  const position = useClock((c) => c.position);
  const duration = useClock((c) => c.duration);
  const setFullscreen = useUi((s) => s.setFullscreen);
  const liked = useLibrary((s) => !!track && !!s.likedIds[track.id]);
  const color = useDominantColor(track?.artwork);
  if (!track) return null;
  const playing = status === 'playing' || status === 'buffering';
  return (
    <div className="px-2 md:hidden">
      <div
        className="mini-player-card relative flex items-center gap-3 overflow-hidden rounded-xl p-2 shadow-lg"
        style={{ background: `linear-gradient(90deg, ${color}, color-mix(in srgb, ${color} 60%, var(--surface)))` }}
        onClick={() => setFullscreen(true)}
      >
        <Artwork src={track.artwork} size={120} className="h-10 w-10" rounded="rounded-md" />
        <div className="min-w-0 flex-1 text-white">
          <div className="truncate text-sm font-semibold">{track.title}</div>
          <div className="truncate text-xs text-white/70">{track.artists.map((a) => a.name).join(', ')}</div>
        </div>
        <button aria-label={liked ? t('common.unlike') : t('common.like')} onClick={(e) => { e.stopPropagation(); useUi.getState().openPlaylistPicker([track]); }} className="p-2 text-white">
          <LikeHeart liked={liked} className="h-5 w-5" />
        </button>
        <button aria-label={playing ? t('common.pause') : t('common.play')} onClick={(e) => { e.stopPropagation(); togglePlay(); }} className="p-2 text-white">
          {playing ? <Pause className="h-6 w-6" fill="currentColor" /> : <Play className="h-6 w-6" fill="currentColor" />}
        </button>
        <div className="absolute inset-x-2 bottom-0 h-0.5 rounded bg-white/20">
          <div className="h-full rounded bg-white" style={{ width: `${duration ? (position / duration) * 100 : 0}%` }} />
        </div>
      </div>
    </div>
  );
}
