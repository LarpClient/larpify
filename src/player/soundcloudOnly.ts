/**
 * Whether "SoundCloud only" applies on this phone. Until the switch is touched
 * it is on for people who have neither YouTube Premium nor Spotify Premium.
 */
import { useSettings, type SettingsState } from '@/stores/settings';
import { isSpotifySignedIn } from '@/services/spotifyAuth';

/** Set once Spotify refuses to play because the account has no Premium. */
const NO_PREMIUM_KEY = 'larpify.spotifyNoPremium';

export const rememberNoSpotifyPremium = () => localStorage.setItem(NO_PREMIUM_KEY, '1');

export function soundCloudOnly(s: SettingsState = useSettings.getState()): boolean {
  if (s.soundcloudBackground !== null) return s.soundcloudBackground;
  // Spotify does not tell apps the plan, so playing from Spotify counts as having Premium.
  const spotifyPremium = s.provider === 'spotify' && isSpotifySignedIn() && !localStorage.getItem(NO_PREMIUM_KEY);
  return !s.youtubePremium && !spotifyPremium;
}
