import { memo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Play, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import type { MediaItem, Track } from '@/core/types';
import { Artwork } from './Artwork';
import { usePlayer } from '@/player/store';
import { currentProvider } from '@/services/provider';
import { artistNames, cn } from '@/lib/utils';
import { openMenuFromEvent } from './Menu';
import { trackMenuItems } from './trackActions';
import { useUi } from '@/stores/ui';
import { errorKey, translate } from '@/i18n';
import { useSettings } from '@/stores/settings';

export function mediaHref(m: MediaItem): string | null {
  switch (m.type) {
    case 'album': return `/album/${m.item.id}`;
    case 'artist': return m.item.provider === 'ytmusic' || m.item.provider === 'spotify' ? `/artist/${m.item.id}` : null;
    case 'playlist': return `/remote-playlist/${m.item.provider}/${m.item.id}`;
    default: return null;
  }
}

/** Resolves the tracks behind any media item so it can be played directly from a card. */
export async function resolveTracks(m: MediaItem): Promise<Track[]> {
  const p = currentProvider();
  switch (m.type) {
    case 'track': return [m.item];
    case 'album': return (await p.getAlbum?.(m.item.id))?.tracks ?? [];
    case 'playlist': return (await p.getPlaylist?.(m.item.id))?.tracks ?? [];
    case 'artist': return (await p.getArtist?.(m.item.id))?.topTracks ?? [];
  }
}

export const MediaCard = memo(function MediaCard({ media, className }: { media: MediaItem; className?: string }) {
  const navigate = useNavigate();
  const playTracks = usePlayer((s) => s.playTracks);
  const [busy, setBusy] = useState(false);
  const href = mediaHref(media);
  const isArtist = media.type === 'artist';
  const title = media.type === 'artist' ? media.item.name : media.item.title;
  const subtitle =
    media.type === 'track' ? artistNames(media.item.artists)
      : media.type === 'album' ? [media.item.kind ?? media.item.year, artistNames(media.item.artists)].filter(Boolean).join(' • ') || media.item.subtitle
        : media.item.subtitle;

  const play = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setBusy(true);
    try {
      const tracks = await resolveTracks(media);
      if (tracks.length) playTracks(tracks, 0, title);
    } catch (err) {
      useUi.getState().toast(translate(useSettings.getState().language, errorKey(err)), 'error');
    } finally {
      setBusy(false);
    }
  };

  const body = (
    <div
      className={cn('media-card group relative w-40 shrink-0 rounded-xl p-2.5 transition-[transform,background-color] duration-150 hover:-translate-y-0.5 hover:bg-[var(--surface-hover)] sm:w-44', className)}
      onContextMenu={media.type === 'track' ? (e) => openMenuFromEvent(e, trackMenuItems(media.item, navigate)) : undefined}
      onClick={media.type === 'track' ? play : undefined}
    >
      <div className="relative">
        <Artwork
          src={media.item.artwork}
          size={300}
          kind={isArtist ? 'artist' : media.type === 'playlist' ? 'playlist' : 'track'}
          className="cozy-art aspect-square w-full shadow-lg"
          rounded={isArtist ? 'rounded-full' : 'rounded-lg'}
        />
        <button
          aria-label="Play"
          onClick={play}
          className="btn-accent absolute bottom-2 right-2 flex h-11 w-11 translate-y-2 items-center justify-center opacity-0 shadow-xl transition-all group-hover:translate-y-0 group-hover:opacity-100 focus:translate-y-0 focus:opacity-100"
        >
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Play className="ml-0.5 h-5 w-5" fill="currentColor" />}
        </button>
      </div>
      <div className={cn('mt-2.5 min-w-0', isArtist && 'text-center')}>
        <div className="truncate font-semibold">{title}</div>
        {subtitle && <div className="line-clamp-2 text-sm text-[var(--fg-muted)]">{subtitle}</div>}
      </div>
    </div>
  );
  return href ? (
    <Link to={href} state={media.type === 'artist' ? { name: media.item.name } : undefined} className="block shrink-0">
      {body}
    </Link>
  ) : body;
});

export const Shelf = memo(function Shelf({ title, items, action }: { title: string; items: MediaItem[]; action?: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const scroll = (dir: number) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.8, behavior: 'smooth' });
  if (!items.length) return null;
  return (
    <section className="shelf animate-fade-in">
      <div className="mb-2 flex items-end justify-between gap-4 px-1">
        <h2 className="font-display text-xl font-bold tracking-tight sm:text-2xl">{title}</h2>
        <div className="flex items-center gap-1">
          {action}
          <button aria-label="Scroll left" onClick={() => scroll(-1)} className="btn-ghost hidden p-1.5 sm:block"><ChevronLeft className="h-5 w-5" /></button>
          <button aria-label="Scroll right" onClick={() => scroll(1)} className="btn-ghost hidden p-1.5 sm:block"><ChevronRight className="h-5 w-5" /></button>
        </div>
      </div>
      <div ref={ref} className="no-scrollbar -mx-1 flex snap-x gap-1 overflow-x-auto pb-2">
        {items.map((m, i) => (
          <div key={`${m.type}-${m.item.id}-${i}`} className="snap-start">
            <MediaCard media={m} />
          </div>
        ))}
      </div>
    </section>
  );
});
