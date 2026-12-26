/** The new interface's left side: a narrow strip of icons and playlist covers. */
import { NavLink } from 'react-router-dom';
import { BarChart3, Download, HardDrive, Heart, History, Home, Library, Plus, Search, Settings } from 'lucide-react';
import { LogoMark } from '@/brand/Logo';
import { useT } from '@/i18n';
import { useLibrary } from '@/stores/library';
import { useSettings } from '@/stores/settings';
import { useUi } from '@/stores/ui';
import { openPlaylistContextMenu } from '../PlaylistMenu';
import { PlaylistCover } from './tiles';

export function NewRail() {
  const t = useT();
  const playlists = useLibrary((s) => s.playlists);
  const pinned = useSettings((s) => s.pinnedPlaylistIds);
  // Pinned first, in the order they were pinned.
  const rank = (id: string) => (pinned.includes(id) ? pinned.indexOf(id) : pinned.length);
  const sorted = [...playlists].sort((a, b) => rank(a.id) - rank(b.id));

  return (
    <aside className="hidden w-[76px] shrink-0 flex-col items-center gap-1 pb-1 md:flex" aria-label="Larpify">
      <NavLink to="/" aria-label="Larpify" className="mb-1"><LogoMark size={46} /></NavLink>
      {([['/', Home, 'nav.home'], ['/search', Search, 'nav.search'], ['/library', Library, 'nav.library']] as const).map(([to, Icon, key]) => (
        <NavLink key={to} to={to} end={to === '/'} title={t(key)} aria-label={t(key)} className="nui-nav">
          <Icon className="h-[22px] w-[22px]" />
        </NavLink>
      ))}
      <div className="nui-sep" />
      <div className="no-scrollbar flex min-h-0 w-full flex-1 flex-col items-center gap-2.5 overflow-y-auto py-1">
        <NavLink to="/liked" title={t('nav.liked')} aria-label={t('nav.liked')} className="nui-mini liked-cover">
          <Heart className="h-[18px] w-[18px] text-black" fill="currentColor" />
        </NavLink>
        {sorted.map((p) => (
          <NavLink key={p.id} to={`/playlist/${p.id}`} title={p.name} aria-label={p.name} onContextMenu={(e) => openPlaylistContextMenu(e, p, t)} className="nui-mini">
            <PlaylistCover playlist={p} size={96} className="h-full w-full" />
          </NavLink>
        ))}
        <button type="button" className="nui-mini nui-add" title={t('playlist.new')} aria-label={t('playlist.new')} onClick={() => useUi.getState().setNewPlaylistOpen(true)}>
          <Plus className="h-[18px] w-[18px]" />
        </button>
      </div>
      <div className="nui-sep" />
      <div className="grid grid-cols-2 gap-0.5">
        {([['/local', HardDrive, 'nav.local'], ['/history', History, 'nav.history'], ['/stats', BarChart3, 'nav.stats'], ['/import', Download, 'nav.import'], ['/settings', Settings, 'nav.settings']] as const).map(([to, Icon, key]) => (
          <NavLink key={to} to={to} title={t(key)} aria-label={t(key)} className="nui-nav nui-nav-small last:col-span-2 last:justify-self-center">
            <Icon className="h-[18px] w-[18px]" />
          </NavLink>
        ))}
      </div>
    </aside>
  );
}
