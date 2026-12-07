import type { SupabaseClient } from '@supabase/supabase-js';
import { env } from '@/lib/platform';

/** Supabase is optional — returns null when not configured (local-only mode). */
let clientPromise: Promise<SupabaseClient | null> | null = null;

export const supabaseConfigured = (): boolean => !!(env.supabaseUrl && env.supabaseAnonKey);

export function getSupabase(): Promise<SupabaseClient | null> {
  if (!supabaseConfigured()) return Promise.resolve(null);
  if (!clientPromise) {
    clientPromise = import('@supabase/supabase-js').then(({ createClient }) =>
      createClient(env.supabaseUrl!, env.supabaseAnonKey!, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'larpify.auth' },
      }),
    );
  }
  return clientPromise;
}
