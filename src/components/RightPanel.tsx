import { useCallback, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { X, ListMusic, MicVocal, Disc3, Radio } from 'lucide-react';
import { useUi, type RightPanel as Panel } from '@/stores/ui';
import { usePlayer } from '@/player/store';
import { useSettings } from '@/stores/settings';
import { useJam } from '@/stores/jam';
import { useT } from '@/i18n';
import { QueueList } from './QueueList';
import { ResizeHandle, usePanelWidth } from './ResizeHandle';
import { LyricsView } from './LyricsView';
import { JamPanel } from './JamPanel';
import { VideoSlot, useYouTubeShowing, useYouTubeStandIn } from './VideoHost';
import { Artwork } from './Artwork';
import { ArtistLinks, bandcampAlbumHref } from './TrackRow';
import { openMenuFromEvent } from './Menu';
import { trackMenuItems } from './trackActions';
import { cn } from '@/lib/utils';
import { PanelVinyl } from './PanelVinyl';
import { useDominantColor, useMediaQuery } from '@/lib/hooks';

export function RightPanel() {
  const isWide = useMediaQuery('(min-width: 1024px)');
  const panel = useUi((s) => s.rightPanel);
  // The new Start pages already show what is playing, large.
  const newUi = useSettings((s) => s.uiStyle === 'nowy' || s.uiStyle === 'fala');
  const home = useLocation().pathname === '/';
  if (!isWide || !panel || (newUi && home && panel === 'nowPlaying')) return null;
  return <RightPanelInner panel={panel} />;
}

function RightPanelInner({ panel }: { panel: Exclude<Panel, null> }) {
  const t = useT();
  const navigate = useNavigate();
  const setPanel = useUi((s) => s.setRightPanel);
  const fullscreen = useUi((s) => s.fullscreen);
  const track = usePlayer((s) => s.queue[s.index]);
  const dockVideo = useSettings((s) => s.dockVideoInSidebar);
  const sidebarCollapsed = useSettings((s) => s.sidebarCollapsed);
  const isSpotifyProvider = useSettings((s) => s.provider === 'spotify');
  // The library on the left can hold the video, except in "Nowy", which has only a narrow rail,
  // and on the Start of "Fala", which keeps the video for itself.
  const uiStyle = useSettings((s) => s.uiStyle);
  const home = useLocation().pathname === '/';
  const leftHoldsVideo = uiStyle === 'classic' || (uiStyle === 'fala' && !home);
  const youtube = useYouTubeShowing();
  const standIn = useYouTubeStandIn();
  const videoDockedLeft = leftHoldsVideo && dockVideo && !sidebarCollapsed && (standIn || !isSpotifyProvider);
  const showRightVideo = !!track && youtube && !videoDockedLeft;
  const artworkGradient = useSettings((s) => s.artworkGradient);
  const showSourceBadges = useSettings((s) => s.showSourceBadges !== false);
  const color = useDominantColor(panel === 'nowPlaying' && artworkGradient ? track?.artwork : undefined);
  const nowPlayingLyrics = useSettings((s) => s.nowPlayingLyrics);
  const setSettings = useSettings((s) => s.set);
  const [emptyLyricsTrackId, setEmptyLyricsTrackId] = useState<string | null>(null);
  const handleLyricsAvailability = useCallback(
    (hasLyrics: boolean) => {
      const id = track?.id ?? null;
      setEmptyLyricsTrackId(hasLyrics ? null : id);
    },
    [track?.id],
  );
  const hideEmptyLyricsCard = !!track && emptyLyricsTrackId === track.id;
  const width = usePanelWidth('rightPanel');
  const layoutId = useSettings((s) => s.layout);
  const jamLive = useJam((s) => s.status === 'connected' || s.status === 'reconnecting');
  const tabs: Array<{ id: Exclude<Panel, null>; label: string; icon: typeof ListMusic; liveDot?: boolean }> = [
    { id: 'nowPlaying', label: t('queue.nowPlaying'), icon: Disc3 },
    { id: 'queue', label: t('common.queue'), icon: ListMusic },
    { id: 'lyrics', label: t('common.lyrics'), icon: MicVocal },
    { id: 'jam', label: t('jam.title'), icon: Radio, liveDot: jamLive },
  ];
  return (
    <aside className="right-panel card relative hidden w-[380px] shrink-0 flex-col overflow-hidden lg:flex" style={width ? { width } : undefined} aria-label={t('queue.nowPlaying')}>
      <ResizeHandle panel="rightPanel" edge={layoutId === 'focus' ? 'right' : 'left'} />
      <div className="flex items-center gap-1 border-b border-[var(--border)] p-2">
        {tabs.map((tb) => (
          <button key={tb.id} onClick={() => setPanel(tb.id)} data-active={panel === tb.id} className="chip flex items-center gap-1.5 !px-2.5 !py-1.5 !text-xs">
            <tb.icon className="h-3.5 w-3.5" /> {tb.label}
            {tb.liveDot && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399]" />}
          </button>
        ))}
        <button onClick={() => setPanel(null)} className="btn-ghost ml-auto p-1.5" aria-label={t('common.close')}><X className="h-4 w-4" /></button>
      </div>
      <div className={cn('min-h-0 flex-1', panel !== 'lyrics' && 'scroll-area')}>
        {panel === 'queue' && !fullscreen && <QueueList />}
        {panel === 'lyrics' && !fullscreen && <LyricsView track={track} />}
        {panel === 'jam' && !fullscreen && <JamPanel />}
        {panel === 'nowPlaying' && (
          <div className="now-playing space-y-4 p-4" style={artworkGradient ? { background: `linear-gradient(180deg, ${color}55, transparent 320px)` } : undefined}>
            {track ? (
              <>
                <div
                  className="space-y-4"
                  onContextMenu={(e) => openMenuFromEvent(e, trackMenuItems(track, navigate))}
                >
                {/* While YouTube plays, its player takes the cover's place instead of floating over the page. */}
                {uiStyle === 'winyl' ? (
                  <div className="panel-vinyl-box"><PanelVinyl track={track} video={showRightVideo} /></div>
                ) : showRightVideo ? (
                  <VideoSlot priority={2} className="aspect-video w-full shadow-2xl" />
                ) : (
                  <Artwork src={track.artwork} size={360} className="aspect-square w-full shadow-2xl" rounded="rounded-xl" eager />
                )}
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-2xl font-bold leading-tight">{track.title}</h2>
                    {showSourceBadges && (() => {
                      const badge = track.format ?? (track.source.kind === 'spotify' || track.provider === 'spotify' ? 'Spotify' : undefined);
                      if (!badge) return null;
                      return (
                        <span
                          className={cn(
                            'rounded-md px-2 py-0.5 text-[11px] font-bold tracking-wide',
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
                  <ArtistLinks track={track} className="text-[var(--fg-muted)]" />
                  {track.album?.id ? (
                    <Link to={`/album/${track.album.id}`} className="mt-1 block truncate text-sm text-[var(--fg-subtle)] hover:underline">{track.album.name}</Link>
                  ) : track.album?.name && bandcampAlbumHref(track) ? (
                    <Link to={bandcampAlbumHref(track)!} state={{ pasted: Date.now() }} className="mt-1 block truncate text-sm text-[var(--fg-subtle)] hover:underline">{track.album.name}</Link>
                  ) : track.album?.name ? (
                    <div className="mt-1 truncate text-sm text-[var(--fg-subtle)]">{track.album.name}</div>
                  ) : null}
                </div>
                </div>
                {nowPlayingLyrics ? (
                  !hideEmptyLyricsCard && (
                    <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/60">
                      <div className="flex items-center justify-between border-b border-[var(--border)] px-3.5 py-2">
                        <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--fg-muted)]">
                          <MicVocal className="h-3.5 w-3.5" /> {t('common.lyrics')}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPanel('lyrics')}
                            className="rounded-md px-2 py-0.5 text-[11px] font-medium text-[var(--fg-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
                          >
                            {t('common.seeAll')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSettings({ nowPlayingLyrics: false })}
                            aria-label={t('common.close')}
                            title={t('common.close')}
                            className="btn-ghost p-1 text-[var(--fg-muted)] hover:text-[var(--fg)]"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="h-[260px]">
                        {!fullscreen && <LyricsView track={track} compact onAvailability={handleLyricsAvailability} />}
                      </div>
                    </div>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={() => setSettings({ nowPlayingLyrics: true })}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface-2)]/40 px-3.5 py-2.5 text-xs font-medium text-[var(--fg-muted)] transition-colors hover:border-[var(--accent)]/50 hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]"
                  >
                    <MicVocal className="h-3.5 w-3.5" /> {t('lyrics.showCard')}
                  </button>
                )}
              </>
            ) : (
              <p className="py-10 text-center text-sm text-[var(--fg-muted)]">{t('player.nothing')}</p>
            )}
          </div>
        )}
      </div>
      {panel !== 'nowPlaying' && showRightVideo && (
        <div className="border-t border-[var(--border)] p-3">
          <VideoSlot priority={2} className="h-[200px] w-full" />
        </div>
      )}
    </aside>
  );
}
