import { android } from '@/lib/android';
import { translate } from '@/i18n';
import { env, isAndroid, isIos, isTauri } from '@/lib/platform';
import { useSettings } from '@/stores/settings';

const STORAGE_KEY = 'larpify.spotify.sdk.auth';
const VERIFIER_KEY = 'larpify.spotify.sdk.verifier';
export const TAURI_SPOTIFY_REDIRECT = 'http://127.0.0.1:43821/callback';

const SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-modify-playback-state',
  'user-read-playback-state',
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-library-read',
].join(' ');

interface StoredAuth {
  accessToken: string;
  refreshToken?: string;
  exp: number;
  clientId: string;
}

function readAuth(): StoredAuth | null {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
  } catch {
    return null;
  }
}

function writeAuth(a: StoredAuth | null): void {
  try {
    if (a) localStorage.setItem(STORAGE_KEY, JSON.stringify(a));
    else localStorage.removeItem(STORAGE_KEY);
  } catch { /* ignore */ }
}

function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function getSpotifyClientId(): string {
  return (useSettings.getState().spotifyClientId || env.spotifyClientId || '').trim();
}

export function getSpotifyRedirectUri(webPath = '/settings'): string {
  return isTauri() ? TAURI_SPOTIFY_REDIRECT : `${window.location.origin}${webPath}`;
}

export function isSpotifySignedIn(): boolean {
  const a = readAuth();
  return !!(a && (a.exp > Date.now() + 30_000 || a.refreshToken));
}

export function signOutSpotifyPlayback(): void {
  writeAuth(null);
}

/* Spotify replaces the refresh token on every use, so two refreshes at once would
 * spend the same one twice and can sign the user out in the middle of a song. */
let refreshing: Promise<string | null> | null = null;

/** Returns a valid access token, automatically refreshing via PKCE refresh_token if expired. */
export async function getSpotifyAccessToken(minValidMs = 60_000): Promise<string | null> {
  const a = readAuth();
  if (!a) return null;
  if (a.exp > Date.now() + minValidMs) return a.accessToken;
  const stillValid = a.exp > Date.now() ? a.accessToken : null;
  if (!a.refreshToken) return stillValid;
  refreshing ??= refreshToken(a).finally(() => { refreshing = null; });
  return (await refreshing) ?? stillValid;
}

async function refreshToken(a: StoredAuth): Promise<string | null> {
  if (!a.refreshToken) return null;
  const clientId = a.clientId || getSpotifyClientId();
  if (!clientId) return null;
  try {
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        grant_type: 'refresh_token',
        refresh_token: a.refreshToken,
      }),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const updated: StoredAuth = {
      accessToken: json.access_token,
      refreshToken: json.refresh_token ?? a.refreshToken,
      exp: Date.now() + (json.expires_in ?? 3600) * 1000,
      clientId,
    };
    writeAuth(updated);
    return updated.accessToken;
  } catch {
    return null;
  }
}

async function exchangeCode(clientId: string, code: string, verifier: string, redirectUri: string): Promise<void> {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    }),
  });
  if (!res.ok) throw new Error(`Spotify token error ${res.status}`);
  const json = await res.json();
  writeAuth({
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    exp: Date.now() + (json.expires_in ?? 3600) * 1000,
    clientId,
  });
}

/**
 * Starts Spotify PKCE login with streaming scopes.
 * - On desktop (Tauri): opens system browser & listens on 127.0.0.1:43821/callback via Rust.
 * - On web: redirects to Spotify and completes on return to /settings?code=...
 */
export async function loginSpotifyPlayback(webPath = '/settings'): Promise<boolean> {
  const clientId = getSpotifyClientId();
  if (!clientId) throw new Error('Missing Spotify Client ID');
  // iOS suspends the app while the browser is open, so the loopback redirect never arrives.
  if (isIos()) throw new Error(translate(useSettings.getState().language, 'import.spotifyIos'));

  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const redirectUri = getSpotifyRedirectUri(webPath);

  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    scope: SCOPES,
  });
  const authUrl = `https://accounts.spotify.com/authorize?${params}`;

  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const listening = invoke<string>('spotify_oauth_listen', { authUrl });
    // Rust opens the browser on desktop; on Android the native shell does it.
    if (isAndroid()) await android.openUrl(authUrl);
    const code = await listening;
    await exchangeCode(clientId, code, verifier, redirectUri);
    return true;
  }

  sessionStorage.setItem(VERIFIER_KEY, verifier);
  window.location.assign(authUrl);
  return false;
}

/** Completes the web OAuth redirect when returning to /settings?code=... or /import?code=... */
export async function completeSpotifyPlaybackWebLogin(code: string, webPath = '/settings'): Promise<void> {
  const verifier = sessionStorage.getItem(VERIFIER_KEY);
  const clientId = getSpotifyClientId();
  if (!verifier || !clientId) throw new Error('Missing PKCE verifier or Client ID');
  sessionStorage.removeItem(VERIFIER_KEY);
  await exchangeCode(clientId, code, verifier, getSpotifyRedirectUri(webPath));
}
