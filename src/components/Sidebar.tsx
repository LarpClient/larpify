import { useMemo, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { Home, Search, Library, Heart, History, BarChart3, Import, HardDrive, Settings, Plus, LogIn, Pin, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { Logo, LogoMark } from '@/brand/Logo';
import { useT } from '@/i18n';
import { useLibrary } from '@/stores/library';
import { useAuth } from '@/stores/auth';
import { usePlayer } from '@/player/store';
import { useLoadedEngine } from '@/player/multiEngine';
import { useSettings } from '@/stores/settings';
import { Artwork } from './Artwork';
import { Equalizer } from './Equalizer';
import { VideoSlot } from './VideoHost';
import { TRACK_DRAG_MIME } from './TrackRow';
import { openPlaylistContextMenu } from './PlaylistMenu';
import { cn } from '@/lib/utils';
import { useMediaQuery } from '@/lib/hooks';
import { useUi } from '@/stores/ui';
import type { Track } from '@/core/types';

const linkCls = ({ isActive }: { isActive: boolean }) =>
  cn(
    'nav-link flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
    isActive ? 'bg-[var(--surface-hover)] text-[var(--fg)]' : 'text-[var(--fg-muted)] hover:text-[var(--fg)]',
  );

export function Sidebar() {
  const isDesktop = useMediaQuery('(min-width: 768px)');
  if (!isDesktop) return null;
  return <SidebarInner />;
}

function SidebarInner() {
  const t = useT();
  const playlists = useLibrary((s) => s.playlists);
  const addToPlaylist = useLibrary((s) => s.addToPlaylist);
  const likedCount = useLibrary((s) => s.liked.length);
  const user = useAuth((s) => s.user);
  const configured = useAuth((s) => s.configured);
  const contextLabel = usePlayer((s) => s.contextLabel);
  const playing = usePlayer((s) => s.status === 'playing');
  const hasTrack = usePlayer((s) => {
    const tr = s.queue[s.index];
    return !!tr && tr.source.kind === 'youtube';
  });

  const collapsed = useSettings((s) => s.sidebarCollapsed);
  const dockVideo = useSettings((s) => s.dockVideoInSidebar);
  const isSpotifyProvider = useSettings((s) => s.provider === 'spotify');
  const loadedEngine = useLoadedEngine((s) => s.kind);
  const pinnedIds = useSettings((s) => s.pinnedPlaylistIds);
  const togglePin = useSettings((s) => s.togglePinPlaylist);
  const setSettings = useSettings((s) => s.set);

  const [filter, setFilter] = useState('');
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  const sortedPlaylists = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = q ? playlists.filter((p) => p.name.toLowerCase().includes(q)) : playlists;
    const pinOrder = new Map<string, number>();
    for (let i = 0; i < pinnedIds.length; i++) pinOrder.set(pinnedIds[i], i);
    return [...list].sort((a, b) => {
      const pa = pinOrder.get(a.id);
      const pb = pinOrder.get(b.id);
      if (pa !== undefined && pb !== undefined) return pa - pb;
      if (pa !== undefined) return -1;
      if (pb !== undefined) return 1;
      return 0;
    });
  }, [playlists, filter, pinnedIds]);

  const handleDropLiked = (e: React.DragEvent) => {
    e.preventDefault();
    setDropTarget(null);
    const raw = e.dataTransfer.getData(TRACK_DRAG_MIME);
    if (!raw) return;
    try {
      const tracks = JSON.parse(raw) as Track[];
      if (Array.isArray(tracks) && tracks.length > 0) {
        const n = useLibrary.getState().setLikedMany(tracks, true);
        useUi.getState().toast(t('list.likedMany', { n }), 'success');
      }
    } catch { /* ignore malformed drop */ }
  };

  const handleDropTracks = (playlistId: string, playlistName: string, e: React.DragEvent) => {
    e.preventDefault();
    setDropTarget(null);
    const raw = e.dataTransfer.getData(TRACK_DRAG_MIME);
    if (!raw) return;
    try {
      const tracks = JSON.parse(raw) as Track[];
      if (Array.isArray(tracks) && tracks.length > 0) {
        addToPlaylist(playlistId, tracks);
        useUi.getState().toast(t('playlist.added', { name: playlistName }), 'success');
      }
    } catch { /* ignore malformed drop */ }
  };

  const main = [
    { to: '/', icon: Home, label: t('nav.home'), end: true },
    { to: '/search', icon: Search, label: t('nav.search') },
    { to: '/library', icon: Library, label: t('nav.library') },
  ];
  const more = [
    { to: '/local', icon: HardDrive, label: t('nav.local') },
    { to: '/history', icon: History, label: t('nav.history') },
    { to: '/stats', icon: BarChart3, label: t('nav.stats') },
    { to: '/import', icon: Import, label: t('nav.import') },
    { to: '/settings', icon: Settings, label: t('nav.settings') },
  ];

  return (
    <nav data-collapsed={collapsed ? 'true' : undefined} className={cn('sidebar hidden shrink-0 flex-col gap-2 transition-[width] duration-200 md:flex', collapsed ? 'w-[74px]' : 'w-[260px]')} aria-label="Main">
      <div className={cn('card sidebar-scope pb-3 pt-4', collapsed ? 'px-2' : 'px-3')}>
        <div className={cn('mb-3 flex items-center', collapsed ? 'flex-col gap-2' : 'justify-between px-2')}>
          <NavLink to="/" aria-label="Larpify">
            {collapsed ? <LogoMark size={28} /> : <Logo size={30} />}
          </NavLink>
          <button
            type="button"
            onClick={() => setSettings({ sidebarCollapsed: !collapsed })}
            aria-label={collapsed ? t('sidebar.expand') : t('sidebar.collapse')}
            title={collapsed ? t('sidebar.expand') : t('sidebar.collapse')}
            className="btn-ghost p-1.5"
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>
        {main.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end} title={collapsed ? l.label : undefined} className={({ isActive }) => cn(linkCls({ isActive }), collapsed && 'justify-center px-0')}>
            <l.icon className="h-5 w-5 shrink-0" /> {!collapsed && l.label}
          </NavLink>
        ))}
      </div>

      <div className={cn('card sidebar-scope flex min-h-0 flex-1 flex-col', collapsed ? 'p-2' : 'p-3')}>
        <div className={cn('mb-2 flex items-center', collapsed ? 'justify-center' : 'justify-between px-3')}>
          {!collapsed && <span className="text-xs font-semibold uppercase tracking-wider text-[var(--fg-subtle)]">{t('nav.playlists')}</span>}
          <button
            aria-label={t('nav.newPlaylist')}
            title={t('nav.newPlaylist')}
            onClick={() => useUi.getState().setNewPlaylistOpen(true)}
            className="btn-ghost p-1"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        {!collapsed && playlists.length > 3 && (
          <div className="relative mb-2 px-1">
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={t('sidebar.filter')}
              className="input !rounded-lg !py-1.5 !pl-2.5 !pr-7 text-xs"
            />
            {filter && (
              <button type="button" onClick={() => setFilter('')} className="btn-ghost absolute right-2 top-1/2 -translate-y-1/2 p-0.5">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        <div className="scroll-area -mx-1 flex-1 space-y-0.5 px-1">
          <div
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes(TRACK_DRAG_MIME)) {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
                if (dropTarget !== '__liked__') setDropTarget('__liked__');
              }
            }}
            onDragLeave={() => { if (dropTarget === '__liked__') setDropTarget(null); }}
            onDrop={handleDropLiked}
            className={cn('rounded-lg transition-shadow', dropTarget === '__liked__' && 'ring-2 ring-[var(--accent)] bg-[var(--surface-hover)]')}
          >
            <NavLink
              to="/liked"
              title={collapsed ? `${t('nav.liked')} (${likedCount})` : undefined}
              className={({ isActive }) => cn('flex items-center gap-3 rounded-lg p-1.5 transition-colors', collapsed && 'justify-center', isActive ? 'bg-[var(--surface-hover)]' : 'hover:bg-[var(--surface-hover)]')}
            >
              <div className="liked-cover flex h-10 w-10 shrink-0 items-center justify-center rounded-md"><Heart className="h-4 w-4 text-black/80" fill="currentColor" /></div>
              {!collapsed && (
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{t('nav.liked')}</div>
                  <div className="text-xs text-[var(--fg-muted)]">{t('common.songs', { n: likedCount })}</div>
                </div>
              )}
            </NavLink>
          </div>
          {sortedPlaylists.map((p) => {
            const pinned = pinnedIds.includes(p.id);
            const isDrop = dropTarget === p.id;
            return (
              <div
                key={p.id}
                onContextMenu={(e) => openPlaylistContextMenu(e, p, t)}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes(TRACK_DRAG_MIME)) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                    if (dropTarget !== p.id) setDropTarget(p.id);
                  }
                }}
                onDragLeave={() => { if (dropTarget === p.id) setDropTarget(null); }}
                onDrop={(e) => handleDropTracks(p.id, p.name, e)}
                className={cn('group relative rounded-lg transition-shadow', isDrop && 'ring-2 ring-[var(--accent)] bg-[var(--surface-hover)]')}
              >
                <NavLink
                  to={`/playlist/${p.id}`}
                  title={collapsed ? `${p.name} (${p.tracks.length})` : undefined}
                  className={({ isActive }) => cn('flex items-center gap-3 rounded-lg p-1.5 transition-colors', collapsed && 'justify-center', isActive ? 'bg-[var(--surface-hover)]' : 'hover:bg-[var(--surface-hover)]')}
                >
                  <Artwork src={p.coverUrl ?? p.tracks[0]?.artwork} kind="playlist" size={120} className="h-10 w-10 shrink-0" rounded="rounded-md" />
                  {!collapsed && (
                    <>
                      <div className="min-w-0 flex-1">
                        <div className={cn('flex items-center gap-1 truncate text-sm font-medium', contextLabel === p.name && 'accent-text')}>
                          {pinned && <Pin className="h-3 w-3 shrink-0 accent-text" />}
                          <span className="truncate">{p.name}</span>
                        </div>
                        <div className="text-xs text-[var(--fg-muted)]">{t('common.songs', { n: p.tracks.length })}</div>
                      </div>
                      {contextLabel === p.name && playing && <Equalizer className="mr-1 group-hover:hidden" />}
                    </>
                  )}
                </NavLink>
                {!collapsed && (
                  <button
                    type="button"
                    aria-label={pinned ? t('sidebar.unpin') : t('sidebar.pin')}
                    title={pinned ? t('sidebar.unpin') : t('sidebar.pin')}
                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); togglePin(p.id); }}
                    className={cn('btn-ghost absolute right-1.5 top-1/2 -translate-y-1/2 p-1 opacity-0 transition-opacity group-hover:opacity-100', pinned && 'accent-text')}
                  >
                    <Pin className="h-3.5 w-3.5" fill={pinned ? 'currentColor' : 'none'} />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-2 border-t border-[var(--border)] pt-2">
          {more.map((l) => (
            <NavLink key={l.to} to={l.to} title={collapsed ? l.label : undefined} className={({ isActive }) => cn(linkCls({ isActive }), collapsed && 'justify-center px-0')}>
              <l.icon className="h-4 w-4 shrink-0" /> {!collapsed && l.label}
            </NavLink>
          ))}
          {configured && !user && (
            <NavLink to="/auth" title={collapsed ? t('auth.signIn') : undefined} className={({ isActive }) => cn(linkCls({ isActive }), collapsed && 'justify-center px-0')}>
              <LogIn className="h-4 w-4 shrink-0" /> {!collapsed && t('auth.signIn')}
            </NavLink>
          )}
        </div>
      </div>

      {!collapsed && dockVideo && hasTrack && (!isSpotifyProvider || loadedEngine === 'youtube') && (
        <div className="card shrink-0 overflow-hidden p-2">
          <VideoSlot priority={3} className="h-[200px] w-full rounded-lg" />
        </div>
      )}
    </nav>
  );
}

export function MobileNav() {
  const isMobile = useMediaQuery('(max-width: 767px)');
  const t = useT();
  if (!isMobile) return null;
  const items = [
    { to: '/', icon: Home, label: t('nav.home'), end: true },
    { to: '/search', icon: Search, label: t('nav.search') },
    { to: '/library', icon: Library, label: t('nav.library') },
    { to: '/stats', icon: BarChart3, label: t('nav.stats') },
    { to: '/settings', icon: Settings, label: t('nav.settings') },
  ];
  return (
    <nav className="glass grid grid-cols-5 border-t border-[var(--border)] pb-[env(safe-area-inset-bottom)] md:hidden" aria-label="Main">
      {items.map((l) => (
        <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => cn('flex flex-col items-center gap-1 py-2 text-[10px]', isActive ? 'text-[var(--fg)]' : 'text-[var(--fg-subtle)]')}>
          <l.icon className="h-5 w-5" /> {l.label}
        </NavLink>
      ))}
    </nav>
  );
}
