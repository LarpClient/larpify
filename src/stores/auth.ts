import { create } from 'zustand';
import type { User } from '@supabase/supabase-js';
import { getSupabase, supabaseConfigured } from '@/services/supabase';

interface AuthState {
  user: User | null;
  ready: boolean;
  configured: boolean;
  init: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<{ needsConfirmation: boolean }>;
  magicLink: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
}

export const useAuth = create<AuthState>()((set) => ({
  user: null,
  ready: !supabaseConfigured(),
  configured: supabaseConfigured(),
  init: async () => {
    const sb = await getSupabase();
    if (!sb) return set({ ready: true });
    const { data } = await sb.auth.getSession();
    set({ user: data.session?.user ?? null, ready: true });
    sb.auth.onAuthStateChange((_e, session) => set({ user: session?.user ?? null }));
  },
  signIn: async (email, password) => {
    const sb = await getSupabase();
    if (!sb) throw new Error('Supabase not configured');
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
  },
  signUp: async (email, password) => {
    const sb = await getSupabase();
    if (!sb) throw new Error('Supabase not configured');
    const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin } });
    if (error) throw error;
    return { needsConfirmation: !data.session };
  },
  magicLink: async (email) => {
    const sb = await getSupabase();
    if (!sb) throw new Error('Supabase not configured');
    const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: window.location.origin } });
    if (error) throw error;
  },
  signOut: async () => {
    const sb = await getSupabase();
    await sb?.auth.signOut();
    set({ user: null });
  },
}));
