import { create } from 'zustand';
import { uid } from '@/lib/utils';

export type RightPanel = 'queue' | 'lyrics' | 'nowPlaying' | 'jam' | null;

export interface Toast {
  id: string;
  message: string;
  tone?: 'info' | 'error' | 'success';
  action?: { label: string; onClick: () => void };
}

interface UiState {
  rightPanel: RightPanel;
  fullscreen: boolean;
  miniMode: boolean;
  trayHidden: boolean;
  discordStatus: { state: 'idle' | 'connected' | 'error'; message?: string };
  commandPaletteOpen: boolean;
  toasts: Toast[];
  playlistPickerFor: import('@/core/types').Track[] | null;
  localEditorFor: import('@/core/types').Track[] | null;
  newPlaylistOpen: boolean;
  deletePlaylistTarget: { id: string; name: string } | null;
  shortcutsOpen: boolean;
  mobileMenuOpen: boolean;
  createSheetOpen: boolean;
  setMobileMenuOpen: (v: boolean) => void;
  setCreateSheetOpen: (v: boolean) => void;
  guiEditorOpen: boolean;
  setNewPlaylistOpen: (v: boolean) => void;
  confirmDeletePlaylist: (target: { id: string; name: string } | null) => void;
  newPlaylistDraft: { tracks: import('@/core/types').Track[]; name?: string } | null;
  openNewPlaylist: (draft?: { tracks: import('@/core/types').Track[]; name?: string }) => void;
  setShortcutsOpen: (v: boolean) => void;
  setGuiEditorOpen: (v: boolean) => void;
  setCommandPaletteOpen: (v: boolean) => void;
  setMiniMode: (v: boolean) => void;
  setTrayHidden: (v: boolean) => void;
  setDiscordStatus: (s: { state: 'idle' | 'connected' | 'error'; message?: string }) => void;
  setRightPanel: (p: RightPanel) => void;
  toggleRightPanel: (p: Exclude<RightPanel, null>) => void;
  /** Toggles a side panel, or opens the full screen player on that tab when the window is too narrow. */
  openPanel: (p: 'lyrics' | 'queue') => void;
  fullscreenTab: 'lyrics' | 'queue' | null;
  setFullscreen: (v: boolean) => void;
  toast: (message: string, tone?: Toast['tone'], action?: Toast['action']) => void;
  dismiss: (id: string) => void;
  openPlaylistPicker: (tracks: import('@/core/types').Track[] | null) => void;
  openLocalEditor: (tracks: import('@/core/types').Track[] | null) => void;
}

export const useUi = create<UiState>()((set, get) => ({
  rightPanel: typeof window !== 'undefined' && window.innerWidth >= 1280 ? 'nowPlaying' : null,
  fullscreen: false,
  miniMode: false,
  trayHidden: false,
  discordStatus: { state: 'idle' },
  commandPaletteOpen: false,
  toasts: [],
  playlistPickerFor: null,
  localEditorFor: null,
  newPlaylistOpen: false,
  deletePlaylistTarget: null,
  shortcutsOpen: false,
  mobileMenuOpen: false,
  createSheetOpen: false,
  setMobileMenuOpen: (mobileMenuOpen) => set({ mobileMenuOpen }),
  setCreateSheetOpen: (createSheetOpen) => set({ createSheetOpen }),
  guiEditorOpen: false,
  setNewPlaylistOpen: (v) => set(v ? { newPlaylistOpen: true } : { newPlaylistOpen: false, newPlaylistDraft: null }),
  confirmDeletePlaylist: (deletePlaylistTarget) => set({ deletePlaylistTarget }),
  newPlaylistDraft: null,
  openNewPlaylist: (draft) => set({ newPlaylistOpen: true, newPlaylistDraft: draft ?? null }),
  setShortcutsOpen: (v) => set({ shortcutsOpen: v }),
  setGuiEditorOpen: (v) => set({ guiEditorOpen: v }),
  setCommandPaletteOpen: (v) => set({ commandPaletteOpen: v }),
  setMiniMode: (v) => set({ miniMode: v }),
  setTrayHidden: (v) => set({ trayHidden: v }),
  setDiscordStatus: (discordStatus) => set({ discordStatus }),
  setRightPanel: (p) => set({ rightPanel: p }),
  toggleRightPanel: (p) => set({ rightPanel: get().rightPanel === p ? null : p }),
  fullscreenTab: null,
  openPanel: (p) => {
    if (window.innerWidth >= 1024) get().toggleRightPanel(p);
    else if (get().fullscreen && get().fullscreenTab === p) set({ fullscreen: false });
    else set({ fullscreen: true, fullscreenTab: p });
  },
  setFullscreen: (v) => set({ fullscreen: v }),
  toast: (message, tone = 'info', action) => {
    if (get().toasts.some((t) => t.message === message)) return;
    const id = uid();
    set({ toasts: [...get().toasts.slice(-3), { id, message, tone, action }] });
    setTimeout(() => get().dismiss(id), action ? 5500 : 3800);
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
  openPlaylistPicker: (tracks) => set({ playlistPickerFor: tracks }),
  openLocalEditor: (tracks) => set({ localEditorFor: tracks }),
}));
