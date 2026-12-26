/** The new Library: one wide card for liked songs, large covers for everything else. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, Download, HardDrive, Heart, History, Play, Plus, Search } from 'lucide-react';
import { useT } from '@/i18n';
import { normalizeText } from '@/lib/utils';
import { usePlayer } from '@/player/store';
import { useLibrary } from '@/stores/library';
import { useUi } from '@/stores/ui';
import { Artwork } from '../Artwork';
import { MediaCard } from '../MediaCard';
import { openPlaylistContextMenu } from '../PlaylistMenu';
import { PlaylistCover, Tile } from './tiles';

type Tab = 'playlists' | 'albums' | 'artists';

export default function NewLibrary() {
  const t = useT();
  const [tab, setTab] = useState<Tab>('playlists');
  const [query, setQuery] = useState('');
  const playlists = useLibrary((s) => s.playlists);
  const albums = useLibrary((s) => s.albums);
  const artists = useLibrary((s) => s.artists);
  const liked = useLibrary((s) => s.liked);

  const q = normalizeText(query);
  const fits = (name: string) => !q || normalizeText(name).includes(q);
  const likedArts = [...new Set(liked.map((l) => l.track.artwork).filter((a): a is string => !!a))].slice(0, 5);
  const counts: Record<Tab, number> = { playlists: playlists.length, albums: albums.length, artists: artists.length };

  return (
    <div className="nui-page px-4 pb-10 pt-4 sm:px-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-display font-black">{t('library.title')}</h1>
        <div className="flex flex-wrap items-center gap-2.5">
          <label className="nui-search">
            <Search className="h-4 w-4" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('nui.filter')} aria-label={t('nui.filter')} className="min-w-0 flex-1 bg-transparent outline-none" />
          </label>
          <button type="button" className="nui-pill nui-pill-light" onClick={() => useUi.getState().setNewPlaylistOpen(true)}>
            <Plus className="h-5 w-5" /> {t('playlist.new')}
          </button>
        </div>
      </div>

      <div className="nui-liked mt-5">
        <Link to="/liked" aria-label={t('nav.liked')} className="absolute inset-0" />
        <div className="liked-cover flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl sm:h-24 sm:w-24">
          <Heart className="h-9 w-9 text-black" fill="currentColor" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-2xl font-bold sm:text-3xl">{t('nav.liked')}</p>
          <p className="text-[var(--fg-muted)]">{t('common.songs', { n: liked.length })}</p>
        </div>
        <div className="nui-liked-arts -space-x-5" aria-hidden="true">
          {likedArts.map((a) => <Artwork key={a} src={a} size={160} className="h-20 w-20 ring-2 ring-[#0c0b10]" rounded="rounded-2xl" />)}
        </div>
        {liked.length > 0 && (
          <button type="button" className="nui-play nui-play-still" aria-label={`${t('common.play')}: ${t('nav.liked')}`} onClick={() => usePlayer.getState().playTracks(liked.map((l) => l.track), 0, t('nav.liked'))}>
            <Play className="ml-0.5 h-5 w-5" fill="currentColor" />
          </button>
        )}
      </div>

      <div className="mt-4 flex flex-wrap gap-2.5">
        {([['/local', HardDrive, 'nav.local'], ['/history', History, 'nav.history'], ['/stats', BarChart3, 'nav.stats'], ['/import', Download, 'nav.import']] as const).map(([to, Icon, key]) => (
          <Link key={to} to={to} className="nui-shortcut"><Icon className="h-5 w-5 text-[var(--accent)]" /> {t(key)}</Link>
        ))}
      </div>

      <div className="nui-tabs mt-7" role="tablist">
        {(['playlists', 'albums', 'artists'] as const).map((x) => (
          <button key={x} type="button" role="tab" aria-selected={tab === x} onClick={() => setTab(x)}>
            {t(`library.${x}` as const)} <span className="opacity-55">{counts[x]}</span>
          </button>
        ))}
      </div>

      <div className="nui-grid mt-4">
        {tab === 'playlists' && playlists.filter((p) => fits(p.name)).map((p) => (
          <Tile
            key={p.id}
            to={`/playlist/${p.id}`}
            title={p.name}
            sub={t('common.songs', { n: p.tracks.length })}
            cover={<PlaylistCover playlist={p} className="aspect-square w-full" />}
            onPlay={p.tracks.length ? () => usePlayer.getState().playTracks(p.tracks, 0, p.name) : undefined}
            onContextMenu={(e) => openPlaylistContextMenu(e, p, t)}
          />
        ))}
        {tab === 'albums' && albums.filter((a) => fits(a.album.title)).map((a) => <MediaCard key={a.album.id} media={{ type: 'album', item: a.album }} className="!w-full" />)}
        {tab === 'artists' && artists.filter((a) => fits(a.artist.name)).map((a) => <MediaCard key={a.artist.id} media={{ type: 'artist', item: a.artist }} className="!w-full" />)}
      </div>
      {counts[tab] === 0 && <p className="mt-6 text-[var(--fg-muted)]">{t('library.empty')}</p>}
    </div>
  );
}
