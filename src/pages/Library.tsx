import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useUi } from '@/stores/ui';
import { Plus, Library as LibraryIcon, Heart, Download } from 'lucide-react';
import { useT } from '@/i18n';
import { useLibrary } from '@/stores/library';
import { MediaCard } from '@/components/MediaCard';
import { Artwork } from '@/components/Artwork';
import { EmptyState } from '@/components/States';
import { openPlaylistContextMenu } from '@/components/PlaylistMenu';
import { MobileAvatar, useSpotifyMobile } from '@/components/MobileChrome';

type Tab = 'playlists' | 'albums' | 'artists';

export default function LibraryPage() {
  const t = useT();
  const spotify = useSpotifyMobile();
  const [tab, setTab] = useState<Tab>('playlists');
  const playlists = useLibrary((s) => s.playlists);
  const albums = useLibrary((s) => s.albums);
  const artists = useLibrary((s) => s.artists);
  const liked = useLibrary((s) => s.liked);
  const empty = !playlists.length && !albums.length && !artists.length && !liked.length;

  return (
    <div className="px-4 pb-10 pt-6 sm:px-6">
      <div className="mb-5 flex items-center justify-between">
        <div className="flex min-w-0 items-center gap-3">
          {spotify && <MobileAvatar />}
          <h1 className="font-display text-3xl font-bold">{t('library.title')}</h1>
        </div>
        <button onClick={() => useUi.getState().setNewPlaylistOpen(true)} className="btn-accent flex items-center gap-2 px-4 py-2 text-sm">
          <Plus className="h-4 w-4" /> {t('playlist.new')}
        </button>
      </div>
      {/* The sidebar is hidden on phones, so link its other pages from here. */}
      <div className="mb-4 flex flex-wrap gap-2 md:hidden">
        <Link to="/import" className="btn-accent flex w-full items-center justify-center gap-2 px-4 py-2.5 text-sm">
          <Download className="h-4 w-4" /> {t('library.importPlaylists')}
        </Link>
        {([['/local', 'nav.local'], ['/history', 'nav.history']] as const).map(([to, key]) => (
          <Link key={to} to={to} className="chip">{t(key)}</Link>
        ))}
      </div>
      <div className="mb-6 flex gap-2">
        {(['playlists', 'albums', 'artists'] as Tab[]).map((x) => (
          <button key={x} data-active={tab === x} onClick={() => setTab(x)} className="chip">{t(`library.${x}` as const)}</button>
        ))}
      </div>
      {empty && <EmptyState icon={LibraryIcon} text={t('library.empty')} />}
      <div className="grid grid-cols-2 gap-1 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
        {tab === 'playlists' && (
          <>
            <Link to="/liked" className="group rounded-xl p-2.5 hover:bg-[var(--surface-hover)]">
              <div className="flex aspect-square w-full items-center justify-center liked-cover rounded-lg">
                <Heart className="h-12 w-12 text-black" fill="currentColor" />
              </div>
              <div className="mt-2.5 font-semibold">{t('nav.liked')}</div>
              <div className="text-sm text-[var(--fg-muted)]">{t('common.songs', { n: liked.length })}</div>
            </Link>
            {playlists.map((p) => (
              <Link
                key={p.id}
                to={`/playlist/${p.id}`}
                onContextMenu={(e) => openPlaylistContextMenu(e, p, t)}
                className="rounded-xl p-2.5 hover:bg-[var(--surface-hover)]"
              >
                <Artwork src={p.coverUrl ?? p.tracks[0]?.artwork} kind="playlist" size={400} className="aspect-square w-full" />
                <div className="mt-2.5 truncate font-semibold">{p.name}</div>
                <div className="text-sm text-[var(--fg-muted)]">{t('common.songs', { n: p.tracks.length })}</div>
              </Link>
            ))}
          </>
        )}
        {tab === 'albums' && albums.map((a) => <MediaCard key={a.album.id} media={{ type: 'album', item: a.album }} className="!w-full" />)}
        {tab === 'artists' && artists.map((a) => <MediaCard key={a.artist.id} media={{ type: 'artist', item: a.artist }} className="!w-full" />)}
      </div>
    </div>
  );
}
