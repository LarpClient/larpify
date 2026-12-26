import { useMemo, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Radio, Home, Search, Library, Heart, History, BarChart3, Import, HardDrive, Settings, Plus, LogIn, Pin, PanelLeftClose, PanelLeftOpen, X, Folder, FolderPlus, ChevronDown, ChevronRight, Trash2 } from 'lucide-react';
import { Logo, LogoMark } from '@/brand/Logo';
import { useT } from '@/i18n';
import { useLibrary } from '@/stores/library';
import { useAuth } from '@/stores/auth';
import { usePlayer } from '@/player/store';
import { useLoadedEngine } from '@/player/multiEngine';
import { useSettings } from '@/stores/settings';
import { Artwork } from './Artwork';
import { Equalizer } from './Equalizer';
import { ResizeHandle, usePanelWidth } from './ResizeHandle';
import { VideoSlot, useYouTubeStandIn } from './VideoHost';
import { TRACK_DRAG_MIME } from './TrackRow';
import { openPlaylistContextMenu } from './PlaylistMenu';
import { cn, uid } from '@/lib/utils';
import { useMediaQuery } from '@/lib/hooks';
import { useUi } from '@/stores/ui';
import type { Track } from '@/core/types';

const PLAYLIST_DRAG_MIME = 'application/x-larpify-playlist-id';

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
  const width = usePanelWidth('sidebar');
  const layoutId = useSettings((s) => s.layout);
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
  const standIn = useYouTubeStandIn();
  // Start of the "Fala" interface has its own place for the video, which leaves the library its room.
  const uiStyle = useSettings((s) => s.uiStyle);
  const { pathname } = useLocation();
  const videoOnStart = uiStyle === 'fala' && pathname === '/';
  const pinnedIds = useSettings((s) => s.pinnedPlaylistIds);
  const playlistFolders = useSettings((s) => s.playlistFolders ?? []);
  const togglePin = useSettings((s) => s.togglePinPlaylist);
  const setSettings = useSettings((s) => s.set);

  const [filter, setFilter] = useState('');
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [reorderTarget, setReorderTarget] = useState<string | null>(null);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [folderName, setFolderName] = useState('');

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
    <nav data-collapsed={collapsed ? 'true' : undefined} className={cn('sidebar hidden shrink-0 flex-col gap-2 transition-[width] duration-200 md:flex', collapsed ? 'w-[74px]' : 'w-[260px]', 'relative')} style={!collapsed && width ? { width } : undefined} aria-label="Main">
      {!collapsed && <ResizeHandle panel="sidebar" edge={layoutId === 'focus' ? 'left' : 'right'} />}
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
          <div className="flex items-center gap-0.5">
            {!collapsed && (
              <button
                type="button"
                aria-label={t('sidebar.newFolder')}
                title={t('sidebar.newFolder')}
                onClick={() => setCreatingFolder((v) => !v)}
                className="btn-ghost p-1"
              >
                <FolderPlus className="h-4 w-4" />
              </button>
            )}
            <button
              aria-label={t('nav.newPlaylist')}
              title={t('nav.newPlaylist')}
              onClick={() => useUi.getState().setNewPlaylistOpen(true)}
              className="btn-ghost p-1"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>

        {!collapsed && creatingFolder && (
          <form
            className="mb-2 flex gap-1 px-1"
            onSubmit={(e) => {
              e.preventDefault();
              const name = folderName.trim();
              if (!name) return;
              setSettings({
                playlistFolders: [...playlistFolders, { id: uid(), name, playlistIds: [], collapsed: false }],
              });
              setFolderName('');
              setCreatingFolder(false);
            }}
          >
            <input
              autoFocus
              value={folderName}
              onChange={(e) => setFolderName(e.target.value)}
              placeholder={t('sidebar.folderPlaceholder')}
              className="input !rounded-lg !py-1 !px-2 text-xs"
            />
            <button type="submit" className="btn-accent shrink-0 px-2.5 py-1 text-xs">OK</button>
          </form>
        )}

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
          {(() => {
            const renderPlaylistRow = (p: (typeof sortedPlaylists)[number], nested = false) => {
              const pinned = pinnedIds.includes(p.id);
              const isDrop = dropTarget === p.id;
              const isReorderDrop = reorderTarget === p.id;
              const canDragPlaylist = !collapsed && !filter.trim();
              return (
                <div
                  key={p.id}
                  draggable={canDragPlaylist}
                  onDragStart={(e) => {
                    if (!canDragPlaylist) return;
                    e.dataTransfer.setData(PLAYLIST_DRAG_MIME, p.id);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragEnd={() => {
                    setReorderTarget(null);
                    setDropTarget(null);
                  }}
                  onContextMenu={(e) => openPlaylistContextMenu(e, p, t)}
                  onDragOver={(e) => {
                    if (e.dataTransfer.types.includes(PLAYLIST_DRAG_MIME)) {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (reorderTarget !== p.id) setReorderTarget(p.id);
                    } else if (e.dataTransfer.types.includes(TRACK_DRAG_MIME)) {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'copy';
                      if (dropTarget !== p.id) setDropTarget(p.id);
                    }
                  }}
                  onDragLeave={() => {
                    if (dropTarget === p.id) setDropTarget(null);
                    if (reorderTarget === p.id) setReorderTarget(null);
                  }}
                  onDrop={(e) => {
                    const fromId = e.dataTransfer.getData(PLAYLIST_DRAG_MIME);
                    if (fromId) {
                      e.preventDefault();
                      setReorderTarget(null);
                      useLibrary.getState().movePlaylist(fromId, p.id);
                      return;
                    }
                    handleDropTracks(p.id, p.name, e);
                  }}
                  className={cn(
                    'group relative rounded-lg transition-shadow',
                    nested && !collapsed && 'pl-3',
                    isDrop && 'ring-2 ring-[var(--accent)] bg-[var(--surface-hover)]',
                    isReorderDrop && 'border-t-2 border-[var(--accent)]',
                  )}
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
            };

            const assignedIds = new Set<string>();
            if (!collapsed && !filter.trim()) {
              for (const f of playlistFolders) for (const pid of f.playlistIds) assignedIds.add(pid);
            }
            const ungrouped = sortedPlaylists.filter((p) => !assignedIds.has(p.id));

            return (
              <>
                {!collapsed && !filter.trim() && playlistFolders.map((folder) => {
                  const items = sortedPlaylists.filter((p) => folder.playlistIds.includes(p.id));
                  const isCollapsed = !!folder.collapsed;
                  return (
                    <div key={folder.id} className="space-y-0.5">
                      <div className="group flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]">
                        <button
                          type="button"
                          onClick={() => {
                            setSettings({
                              playlistFolders: playlistFolders.map((f) => (f.id === folder.id ? { ...f, collapsed: !f.collapsed } : f)),
                            });
                          }}
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        >
                          {isCollapsed ? <ChevronRight className="h-3.5 w-3.5 shrink-0" /> : <ChevronDown className="h-3.5 w-3.5 shrink-0" />}
                          <Folder className="h-3.5 w-3.5 shrink-0 accent-text" />
                          <span className="truncate">{folder.name}</span>
                          <span className="text-[10px] text-[var(--fg-subtle)]">({items.length})</span>
                        </button>
                        <button
                          type="button"
                          aria-label={t('common.delete')}
                          title={t('common.delete')}
                          onClick={() => {
                            setSettings({ playlistFolders: playlistFolders.filter((f) => f.id !== folder.id) });
                          }}
                          className="btn-ghost p-0.5 opacity-0 transition-opacity hover:text-red-400 group-hover:opacity-100"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                      {!isCollapsed && items.map((p) => renderPlaylistRow(p, true))}
                    </div>
                  );
                })}
                {ungrouped.map((p) => renderPlaylistRow(p, false))}
              </>
            );
          })()}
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

      {!collapsed && dockVideo && !videoOnStart && (standIn || (hasTrack && (!isSpotifyProvider || loadedEngine === 'youtube'))) && (
        <div className="card shrink-0 overflow-hidden p-2">
          <VideoSlot priority={3} className="h-[200px] w-full rounded-lg" />
        </div>
      )}
    </nav>
  );
}

export function MobileNav() {
  const isMobile = useMediaQuery('(max-width: 767px)');
  const spotify = useSettings((s) => s.spotifyMobileStyle);
  const t = useT();
  if (!isMobile) return null;
  if (spotify) {
    // Same four tabs as the Spotify app; the rest lives in the avatar menu and the + sheet.
    const tabs = [
      { to: '/', icon: Home, label: t('nav.home'), end: true },
      { to: '/search', icon: Search, label: t('nav.search') },
      { to: '/library', icon: Library, label: t('nav.library') },
    ];
    return (
      <nav className="mobile-nav grid grid-cols-4 pb-[env(safe-area-inset-bottom)] md:hidden" aria-label="Main">
        {tabs.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => cn('flex flex-col items-center gap-1 pb-2 pt-2.5 text-[11px] font-medium', isActive ? 'text-[var(--fg)]' : 'text-[var(--fg-subtle)]')}>
            {({ isActive }) => (
              <>
                <l.icon className="h-6 w-6" strokeWidth={isActive ? 2.6 : 1.8} fill={isActive && l.to === '/' ? 'currentColor' : 'none'} />
                {l.label}
              </>
            )}
          </NavLink>
        ))}
        <button type="button" onClick={() => useUi.getState().setCreateSheetOpen(true)} className="flex flex-col items-center gap-1 pb-2 pt-2.5 text-[11px] font-medium text-[var(--fg-subtle)]">
          <Plus className="h-6 w-6" strokeWidth={1.8} />
          {t('mobile.create')}
        </button>
      </nav>
    );
  }
  const items = [
    { to: '/', icon: Home, label: t('nav.home'), end: true },
    { to: '/search', icon: Search, label: t('nav.search') },
    { to: '/library', icon: Library, label: t('nav.library') },
    { to: '/jam', icon: Radio, label: 'Jam' },
    { to: '/stats', icon: BarChart3, label: t('nav.stats') },
    { to: '/settings', icon: Settings, label: t('nav.settings') },
  ];
  return (
    <nav className="glass grid grid-cols-6 border-t border-[var(--border)] pb-[env(safe-area-inset-bottom)] md:hidden" aria-label="Main">
      {items.map((l) => (
        <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => cn('flex flex-col items-center gap-1 py-2 text-[10px]', isActive ? 'text-[var(--fg)]' : 'text-[var(--fg-subtle)]')}>
          <l.icon className="h-5 w-5" /> {l.label}
        </NavLink>
      ))}
    </nav>
  );
}
