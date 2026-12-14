/**
 * Whether "SoundCloud only" applies on this phone. Background playback now works
 * directly for every music source (YouTube, Spotify, SoundCloud, Bandcamp, Local),
 * so SoundCloud routing is opt-in unless explicitly enabled in Settings.
 */
import { useSettings, type SettingsState } from '@/stores/settings';

/** Set once Spotify refuses to play because the account has no Premium. */
const NO_PREMIUM_KEY = 'larpify.spotifyNoPremium';

export const rememberNoSpotifyPremium = () => localStorage.setItem(NO_PREMIUM_KEY, '1');

export function soundCloudOnly(s: SettingsState = useSettings.getState()): boolean {
  return s.soundcloudBackground === true;
}
