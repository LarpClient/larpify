/** Runtime detection helpers. */
export const isTauri = (): boolean =>
  typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);

export const isAndroid = (): boolean => isTauri() && /Android/i.test(navigator.userAgent);

/** Tauri on Windows/macOS/Linux: has windows, tray, global hotkeys. */
export const isDesktop = (): boolean => isTauri() && !isAndroid();

export const env = {
  supabaseUrl: import.meta.env.VITE_SUPABASE_URL as string | undefined,
  supabaseAnonKey: import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined,
  youtubeApiKey: import.meta.env.VITE_YOUTUBE_API_KEY as string | undefined,
  spotifyClientId: import.meta.env.VITE_SPOTIFY_CLIENT_ID as string | undefined,
  ytProxyUrl: (import.meta.env.VITE_YT_PROXY_URL as string | undefined) || '/api/yt',
};
