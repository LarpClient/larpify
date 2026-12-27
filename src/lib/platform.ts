/** Runtime detection helpers. */
export const isTauri = (): boolean =>
  typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);

export const isAndroid = (): boolean => isTauri() && /Android/i.test(navigator.userAgent);

// iPadOS reports itself as a Mac, with a touch screen.
export const isIos = (): boolean =>
  isTauri() && (/iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

/** Desktop Linux (WebKitGTK), which differs from Windows in a few places. */
export const isLinux = (): boolean => isTauri() && /Linux/i.test(navigator.userAgent) && !isAndroid();

export const isWindows = (): boolean => isTauri() && /Windows/i.test(navigator.userAgent);

/** Phone or tablet app: no tray, hotkeys or window controls. */
export const isMobileApp = (): boolean => isAndroid() || isIos();

/** Tauri on Windows/macOS/Linux: has windows, tray, global hotkeys. */
export const isDesktop = (): boolean => isTauri() && !isMobileApp();

export const env = {
  supabaseUrl: import.meta.env.VITE_SUPABASE_URL as string | undefined,
  supabaseAnonKey: import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined,
  youtubeApiKey: import.meta.env.VITE_YOUTUBE_API_KEY as string | undefined,
  spotifyClientId: import.meta.env.VITE_SPOTIFY_CLIENT_ID as string | undefined,
  ytProxyUrl: (import.meta.env.VITE_YT_PROXY_URL as string | undefined) || '/api/yt',
};

/** The Google Play variant: no Spotify and no self-update (see scripts/build-play.sh). */
export const isPlayStore = import.meta.env.VITE_STORE === 'play';
