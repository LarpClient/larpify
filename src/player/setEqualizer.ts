import { eqInYouTube } from '@/lib/youtubeEq';
import { useSettings } from '@/stores/settings';
import { useLoadedEngine } from './multiEngine';
import { usePlayer } from './store';

/** Switches the equalizer, and makes the song that is playing pass through it. */
export function setEqualizer(on: boolean): void {
  useSettings.getState().set({ eqEnabled: on });
  // The song playing now has to be loaded again to pass through the equalizer.
  const player = usePlayer.getState();
  const busy = player.status === 'playing' || player.status === 'loading' || player.status === 'buffering';
  // A YouTube song already in the player is filtered on the spot, without loading it again.
  const live = eqInYouTube() && useLoadedEngine.getState().kind === 'youtube';
  if (on && !live && player.current() && (busy || player.status === 'paused')) player.reloadCurrent(busy);
}
