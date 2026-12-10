import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Search, Music, ListMusic, Heart, Disc3, UserRound, Palette, Moon, Gauge, MicVocal, Maximize2, Keyboard, Settings, BarChart3, Import, HardDrive, PanelLeft, MonitorPlay, PictureInPicture2 } from 'lucide-react';
import { useUi } from '@/stores/ui';
import { useLibrary } from '@/stores/library';
import { usePlayer } from '@/player/store';
import { useSettings } from '@/stores/settings';
import { useProvider } from '@/services/provider';
import { useAsync, useDebounced } from '@/lib/hooks';
import { THEMES } from '@/theme/themes';
import { LAYOUTS } from '@/theme/layouts';
import { useT } from '@/i18n';
import { artistNames, cn } from '@/lib/utils';
import { isDesktop } from '@/lib/platform';
import { Artwork } from './Artwork';
import type { Track } from '@/core/types';

interface PaletteItem {
  id: string;
  group: 'library' | 'catalog' | 'commands';
  title: string;
  subtitle?: string;
  artwork?: string;
  icon?: typeof Search;
  track?: Track;
  run: () => void;
}

export function CommandPalette() {
  const t = useT();
  const navigate = useNavigate();
  const provider = useProvider();
  const open = useUi((s) => s.commandPaletteOpen);
  const setOpen = useUi((s) => s.setCommandPaletteOpen);

  const playlists = useLibrary((s) => s.playlists);
  const albums = useLibrary((s) => s.albums);
  const artists = useLibrary((s) => s.artists);
  const likedCount = useLibrary((s) => s.liked.length);
  const localTracks = useLibrary((s) => s.localTracks);

  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounced = useDebounced(query.trim(), 260);
  const isCommandOnly = query.trim().startsWith('>');
  const cleanQ = (isCommandOnly ? query.trim().slice(1) : query).trim().toLowerCase();

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIdx(0);
    const id = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(id);
  }, [open]);

  const catalog = useAsync(
    () => provider.search(debounced, 'tracks'),
    [debounced, provider],
    open && !isCommandOnly && debounced.length >= 2,
  );

  const close = () => setOpen(false);

  const items = useMemo<PaletteItem[]>(() => {
    const out: PaletteItem[] = [];
    const match = (s: string) => !cleanQ || s.toLowerCase().includes(cleanQ);

    // 1. Local library matches
    if (!isCommandOnly) {
      if (match(t('nav.liked'))) {
        out.push({
          id: 'lib-liked',
          group: 'library',
          title: t('nav.liked'),
          subtitle: t('common.songs', { n: likedCount }),
          icon: Heart,
          run: () => { navigate('/liked'); close(); },
        });
      }
      if (match(t('nav.local'))) {
        out.push({
          id: 'lib-local',
          group: 'library',
          title: t('nav.local'),
          subtitle: t('common.songs', { n: localTracks.length }),
          icon: HardDrive,
          run: () => { navigate('/local'); close(); },
        });
      }
      if (cleanQ.length >= 1) {
        let localHits = 0;
        for (const tr of localTracks) {
          if (localHits >= 5) break;
          if (match(`${tr.title} ${artistNames(tr.artists)} ${tr.album?.name ?? ''} ${tr.format ?? ''}`)) {
            localHits++;
            out.push({
              id: `loc-${tr.id}`,
              group: 'library',
              title: tr.title,
              subtitle: [artistNames(tr.artists), tr.format].filter(Boolean).join(' · '),
              icon: HardDrive,
              track: tr,
              run: () => {
                usePlayer.getState().playTracks([tr], 0, t('local.title'));
                close();
              },
            });
          }
        }
      }
      for (const p of playlists) {
        if (match(p.name)) {
          out.push({
            id: `pl-${p.id}`,
            group: 'library',
            title: p.name,
            subtitle: t('common.songs', { n: p.tracks.length }),
            artwork: p.coverUrl ?? p.tracks[0]?.artwork,
            icon: ListMusic,
            run: () => { navigate(`/playlist/${p.id}`); close(); },
          });
        }
      }
      if (cleanQ.length >= 1) {
        for (const a of albums) {
          if (match(`${a.album.title} ${artistNames(a.album.artists)}`)) {
            out.push({
              id: `alb-${a.album.id}`,
              group: 'library',
              title: a.album.title,
              subtitle: artistNames(a.album.artists),
              artwork: a.album.artwork,
              icon: Disc3,
              run: () => { navigate(`/album/${a.album.id}`); close(); },
            });
          }
        }
        for (const ar of artists) {
          if (match(ar.artist.name)) {
            out.push({
              id: `art-${ar.artist.id}`,
              group: 'library',
              title: ar.artist.name,
              icon: UserRound,
              run: () => { navigate(`/artist/${ar.artist.id}`); close(); },
            });
          }
        }
      }
    }

    // 2. Live catalog tracks
    if (!isCommandOnly && catalog.data?.tracks.length) {
      for (const tr of catalog.data.tracks.slice(0, 6)) {
        out.push({
          id: `cat-${tr.id}`,
          group: 'catalog',
          title: tr.title,
          subtitle: artistNames(tr.artists),
          artwork: tr.artwork,
          icon: Music,
          track: tr,
          run: () => {
            usePlayer.getState().playTracks([tr], 0, tr.title);
            close();
          },
        });
      }
    }

    // 3. Quick commands
    const cmds: Array<Omit<PaletteItem, 'group'>> = [
      { id: 'cmd-lyrics', title: t('shortcuts.lyrics'), icon: MicVocal, run: () => { useUi.getState().openPanel('lyrics'); close(); } },
      { id: 'cmd-queue', title: t('shortcuts.queue'), icon: ListMusic, run: () => { useUi.getState().openPanel('queue'); close(); } },
      { id: 'cmd-fs', title: t('shortcuts.fullscreen'), icon: Maximize2, run: () => { useUi.getState().setFullscreen(!useUi.getState().fullscreen); close(); } },
      { id: 'cmd-sidebar', title: t('sidebar.collapse'), icon: PanelLeft, run: () => { useSettings.getState().set({ sidebarCollapsed: !useSettings.getState().sidebarCollapsed }); close(); } },
      { id: 'cmd-dock', title: t('settings.dockVideo'), icon: MonitorPlay, run: () => { useSettings.getState().set({ dockVideoInSidebar: !useSettings.getState().dockVideoInSidebar }); close(); } },
      ...(isDesktop() ? [{ id: 'cmd-mini', title: t('player.miniMode'), icon: PictureInPicture2, run: () => { useUi.getState().setMiniMode(true); close(); } }] : []),
      { id: 'cmd-sleep-15', title: `${t('player.sleepTimer')}: ${t('player.sleepMinutes', { n: 15 })}`, icon: Moon, run: () => { usePlayer.getState().setSleepTimer(15); close(); } },
      { id: 'cmd-sleep-30', title: `${t('player.sleepTimer')}: ${t('player.sleepMinutes', { n: 30 })}`, icon: Moon, run: () => { usePlayer.getState().setSleepTimer(30); close(); } },
      { id: 'cmd-sleep-track', title: `${t('player.sleepTimer')}: ${t('player.sleepEndOfTrack')}`, icon: Moon, run: () => { usePlayer.getState().setSleepTimer('track'); close(); } },
      { id: 'cmd-sleep-off', title: `${t('player.sleepTimer')}: ${t('player.sleepOff')}`, icon: Moon, run: () => { usePlayer.getState().setSleepTimer('off'); close(); } },
      { id: 'cmd-speed-1', title: `${t('player.speed')}: 1×`, icon: Gauge, run: () => { usePlayer.getState().setPlaybackRate(1); close(); } },
      { id: 'cmd-speed-125', title: `${t('player.speed')}: 1.25×`, icon: Gauge, run: () => { usePlayer.getState().setPlaybackRate(1.25); close(); } },
      { id: 'cmd-speed-15', title: `${t('player.speed')}: 1.5×`, icon: Gauge, run: () => { usePlayer.getState().setPlaybackRate(1.5); close(); } },
      ...THEMES.map((th) => ({
        id: `cmd-theme-${th.id}`,
        title: `${t('settings.colorTheme')}: ${th.name}`,
        icon: Palette,
        run: () => { useSettings.getState().set({ colorTheme: th.id }); close(); },
      })),
      ...LAYOUTS.map((ly) => ({
        id: `cmd-layout-${ly.id}`,
        title: `${t('settings.layout')}: ${ly.name[useSettings.getState().language]}`,
        icon: PanelLeft,
        run: () => { useSettings.getState().set({ layout: ly.id }); close(); },
      })),
      { id: 'cmd-stats', title: t('nav.stats'), icon: BarChart3, run: () => { navigate('/stats'); close(); } },
      { id: 'cmd-import', title: t('nav.import'), icon: Import, run: () => { navigate('/import'); close(); } },
      { id: 'cmd-settings', title: t('nav.settings'), icon: Settings, run: () => { navigate('/settings'); close(); } },
      { id: 'cmd-keys', title: t('shortcuts.title'), icon: Keyboard, run: () => { close(); useUi.getState().setShortcutsOpen(true); } },
    ];

    for (const c of cmds) {
      if (match(c.title)) out.push({ ...c, group: 'commands' });
    }

    return out.slice(0, 18);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleanQ, isCommandOnly, playlists, albums, artists, likedCount, localTracks, catalog.data, t, navigate]);

  useEffect(() => {
    setActiveIdx(0);
  }, [items.length, query]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => (items.length ? (i + 1) % items.length : 0));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
      return;
    }
    if (e.key === 'Enter') {
      const item = items[activeIdx];
      if (!item) return;
      e.preventDefault();
      if (item.track && e.shiftKey) {
        usePlayer.getState().playNext([item.track]);
        useUi.getState().toast(t('queue.added'), 'success');
        close();
      } else if (item.track && e.altKey) {
        usePlayer.getState().addToQueue([item.track]);
        useUi.getState().toast(t('queue.added'), 'success');
        close();
      } else {
        item.run();
      }
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[85] flex items-start justify-center bg-black/60 px-4 pt-[12vh] backdrop-blur-sm"
          onClick={close}
          role="dialog"
          aria-modal="true"
          aria-label={t('shortcuts.commandPalette')}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -8 }}
            transition={{ duration: 0.14 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-elev)] shadow-[var(--shadow)]"
          >
            <div className="flex items-center gap-3 border-b border-[var(--border)] px-4 py-3">
              <Search className="h-5 w-5 shrink-0 text-[var(--fg-subtle)]" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder={t('cmd.placeholder')}
                className="w-full bg-transparent text-base outline-none placeholder:text-[var(--fg-subtle)]"
              />
              <kbd className="rounded border border-[var(--border)] bg-[var(--surface-2)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--fg-subtle)]">ESC</kbd>
            </div>

            <div className="scroll-area max-h-[55vh] p-2">
              {items.length === 0 ? (
                <div className="py-10 text-center text-sm text-[var(--fg-muted)]">{t('cmd.noResults')}</div>
              ) : (
                items.map((item, idx) => {
                  const prevGroup = idx > 0 ? items[idx - 1].group : null;
                  const showHeader = item.group !== prevGroup;
                  const Icon = item.icon ?? Search;
                  return (
                    <div key={item.id}>
                      {showHeader && (
                        <div className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-subtle)]">
                          {item.group === 'library' ? t('cmd.library') : item.group === 'catalog' ? t('cmd.catalog') : t('cmd.commands')}
                        </div>
                      )}
                      <button
                        type="button"
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={item.run}
                        className={cn(
                          'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors',
                          idx === activeIdx ? 'bg-[var(--surface-hover)] text-[var(--fg)]' : 'text-[var(--fg-muted)]',
                        )}
                      >
                        {item.artwork ? (
                          <Artwork src={item.artwork} size={120} className="h-8 w-8 shrink-0" rounded="rounded" />
                        ) : (
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-[var(--surface-2)]">
                            <Icon className="h-4 w-4" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium text-[var(--fg)]">{item.title}</div>
                          {item.subtitle && <div className="truncate text-xs text-[var(--fg-subtle)]">{item.subtitle}</div>}
                        </div>
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <div className="border-t border-[var(--border)] px-4 py-2 text-[11px] text-[var(--fg-subtle)]">
              {t('cmd.hint')}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
