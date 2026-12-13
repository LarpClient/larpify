import { motion } from 'framer-motion';
import { Play, Pause, Shuffle } from 'lucide-react';
import type { Track } from '@/core/types';
import { Artwork } from './Artwork';
import { useDominantColor } from '@/lib/hooks';
import { usePlayer } from '@/player/store';
import { useSettings } from '@/stores/settings';
import { getTheme } from '@/theme/themes';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';

/** Header with a gradient derived from the artwork's dominant colour (or the active fluid backdrop). */
export function Hero({
  artwork, kind, eyebrow, title, subtitle, round, tracks, contextLabel, actions, cover, onTitleClick, titleHint,
}: {
  artwork?: string; kind?: 'track' | 'artist' | 'playlist'; eyebrow?: string; title: string; subtitle?: React.ReactNode;
  round?: boolean; tracks?: Track[]; contextLabel?: string; actions?: React.ReactNode; cover?: React.ReactNode;
  onTitleClick?: () => void; titleHint?: string;
}) {
  const colorTheme = useSettings((s) => s.colorTheme);
  const isFluid = Boolean(getTheme(colorTheme).artBackdrop || getTheme(colorTheme).dynamic);
  const currentArt = usePlayer((s) => (isFluid ? s.queue[s.index]?.artwork : undefined));
  const color = useDominantColor(isFluid ? (currentArt ?? artwork) : artwork);
  const bg = isFluid
    ? `linear-gradient(180deg, color-mix(in srgb, ${color} 42%, transparent) 0%, color-mix(in srgb, ${color} 16%, transparent) 45%, transparent 100%)`
    : `linear-gradient(180deg, ${color} 0%, ${color}88 45%, transparent 100%)`;
  return (
    <div className="relative">
      <div className="header-wash pointer-events-none absolute inset-x-0 -top-20 h-[420px] transition-colors duration-700" style={{ background: bg }} />
      <div className="relative flex flex-col items-center gap-6 px-4 pb-6 pt-8 sm:flex-row sm:items-end sm:px-6">
        {cover ?? (
          <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.4 }}>
            <Artwork src={artwork} kind={kind} size={600} eager className="h-48 w-48 shadow-[0_20px_60px_-10px_rgba(0,0,0,0.6)] sm:h-56 sm:w-56" rounded={round ? 'rounded-full' : 'rounded-xl'} />
          </motion.div>
        )}
        <div className="min-w-0 text-center text-white sm:text-left">
          {eyebrow && <div className="mb-1 text-xs font-semibold uppercase tracking-widest text-white/80">{eyebrow}</div>}
          {onTitleClick ? (
            <h1 className="font-display text-3xl font-bold leading-[1.05] tracking-tight drop-shadow sm:text-5xl lg:text-6xl">
              <button onClick={onTitleClick} title={titleHint} className="text-left decoration-white/40 underline-offset-8 hover:underline">{title}</button>
            </h1>
          ) : (
            <h1 className="font-display text-3xl font-bold leading-[1.05] tracking-tight drop-shadow sm:text-5xl lg:text-6xl">{title}</h1>
          )}
          {subtitle && <div className="mt-3 text-sm text-white/80">{subtitle}</div>}
        </div>
      </div>
      <div className="hero-actions relative flex flex-wrap items-center gap-3 px-4 pb-4 sm:px-6">
        {tracks && tracks.length > 0 && <PlayButtons tracks={tracks} contextLabel={contextLabel ?? title} />}
        {actions}
      </div>
    </div>
  );
}

export function PlayButtons({ tracks, contextLabel }: { tracks: Track[]; contextLabel: string }) {
  const t = useT();
  const playTracks = usePlayer((s) => s.playTracks);
  const togglePlay = usePlayer((s) => s.togglePlay);
  const isThis = usePlayer((s) => s.contextLabel === contextLabel && s.index >= 0);
  const playing = usePlayer((s) => s.status === 'playing');
  const shuffle = usePlayer((s) => s.shuffle);
  const toggleShuffle = usePlayer((s) => s.toggleShuffle);
  return (
    <>
      <button
        aria-label={isThis && playing ? t('common.pause') : t('common.play')}
        onClick={() => (isThis ? togglePlay() : playTracks(tracks, 0, contextLabel))}
        className="btn-accent flex h-14 w-14 items-center justify-center shadow-lg"
      >
        {isThis && playing ? <Pause className="h-6 w-6" fill="currentColor" /> : <Play className="ml-1 h-6 w-6" fill="currentColor" />}
      </button>
      <button
        aria-label={t('common.shuffle')}
        aria-pressed={shuffle}
        onClick={() => {
          if (!shuffle) toggleShuffle();
          playTracks(tracks, Math.floor(Math.random() * tracks.length), contextLabel);
        }}
        className={cn('btn-ghost p-2.5', shuffle && 'accent-text')}
      >
        <Shuffle className="h-6 w-6" />
      </button>
    </>
  );
}
