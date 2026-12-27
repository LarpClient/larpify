/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_STORE?: string;
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_YOUTUBE_API_KEY?: string;
  readonly VITE_SPOTIFY_CLIENT_ID?: string;
  readonly VITE_YT_PROXY_URL?: string;
}
