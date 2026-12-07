import { useLocation } from 'react-router-dom';
import { usePlayer } from '@/player/store';
import { useSettings } from '@/stores/settings';
import { useDominantColor } from '@/lib/hooks';

/** Pages that already draw their own artwork-coloured header (Hero). */
const HAS_OWN_HEADER = /^\/(album|artist|playlist|remote-playlist)\/|^\/liked\b/;

/** Is the "gradient from the current cover" active on this page? */
export function useArtworkGlowActive(): boolean {
  const { pathname } = useLocation();
  const enabled = useSettings((s) => s.artworkGradient);
  const hasTrack = usePlayer((s) => !!s.queue[s.index]?.artwork);
  return enabled && hasTrack && !HAS_OWN_HEADER.test(pathname);
}

/**
 * Soft gradient at the top of the main view, tinted with the dominant colour of the
 * current track's artwork. Uses background-color + a mask so the colour change animates.
 */
export function ArtworkGlow() {
  const active = useArtworkGlowActive();
  const art = usePlayer((s) => s.queue[s.index]?.artwork);
  const color = useDominantColor(active ? art : undefined);
  return (
    <div
      aria-hidden
      className="artwork-glow pointer-events-none absolute inset-x-0 top-0 z-0 h-80"
      style={{ backgroundColor: color, opacity: active ? undefined : 0 }}
    />
  );
}
