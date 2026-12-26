/** Large covers without boxes around them, used by the new Start and Library. */
import { Link } from 'react-router-dom';
import { Play } from 'lucide-react';
import type { Playlist } from '@/core/types';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { Artwork } from '../Artwork';

/** A playlist's own cover, or a square of its first four covers. */
export function PlaylistCover({ playlist, size = 400, className }: { playlist: Playlist; size?: number; className?: string }) {
  const arts = [...new Set(playlist.tracks.map((t) => t.artwork).filter((a): a is string => !!a))].slice(0, 4);
  if (!playlist.coverUrl && arts.length === 4) {
    return (
      <div className={cn('grid grid-cols-2 overflow-hidden', className)}>
        {arts.map((a) => <Artwork key={a} src={a} size={Math.round(size / 2)} className="aspect-square w-full" rounded="rounded-none" />)}
      </div>
    );
  }
  return <Artwork src={playlist.coverUrl ?? arts[0]} kind="playlist" size={size} className={className} rounded="rounded-none" />;
}

export function Tile({ cover, title, sub, to, onPlay, onContextMenu }: {
  cover: React.ReactNode;
  title: string;
  sub?: string;
  /** Where the cover leads; without it the cover plays. */
  to?: string;
  onPlay?: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
}) {
  const t = useT();
  return (
    <div className="nui-tile group min-w-0" onContextMenu={onContextMenu}>
      <div className="relative">
        {to ? (
          <Link to={to} aria-label={title} className="nui-art block">{cover}</Link>
        ) : (
          <button type="button" aria-label={`${t('common.play')}: ${title}`} className="nui-art block w-full" onClick={onPlay}>{cover}</button>
        )}
        {onPlay && (
          <button type="button" className="nui-play" aria-label={`${t('common.play')}: ${title}`} onClick={onPlay} tabIndex={to ? 0 : -1}>
            <Play className="ml-0.5 h-5 w-5" fill="currentColor" />
          </button>
        )}
      </div>
      <p className="mt-2.5 truncate text-[15px] font-semibold">{title}</p>
      {sub && <p className="truncate text-[13px] text-[var(--fg-muted)]">{sub}</p>}
    </div>
  );
}
