import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ProviderId } from '@/core/types';
import type { ThemeId } from '@/theme/themes';
import type { LayoutId } from '@/theme/layouts';
import { DEFAULT_GUI_LAYOUT, type GuiLayoutConfig } from '@/theme/guiLayout';
import { DEFAULT_CUSTOM_COLORS, type CustomColorsConfig } from '@/theme/customColors';
import type { SavedLook } from '@/theme/savedLooks';
import { DEFAULT_GLOBAL_HOTKEYS, type GlobalHotkeys, type HotkeyBinding } from '@/lib/hotkey';

export type Theme = 'dark' | 'light' | 'system';
export type ShuffleMode = 'smart' | 'true';

export interface PlaylistFolder {
  id: string;
  name: string;
  playlistIds: string[];
  collapsed?: boolean;
}

export interface SettingsState {
  theme: Theme;
  colorTheme: ThemeId;
  layout: LayoutId;
  guiLayout: GuiLayoutConfig;
  customColors: CustomColorsConfig;
  savedLooks: SavedLook[];
  language: 'pl' | 'en';
  provider: ProviderId;
  youtubeApiKey: string;
  /** Windows: play through the signed-in YouTube account, so Premium members get no ads. */
  youtubePremium: boolean;
  spotifyClientId: string;
  region: string;
  autoplay: boolean;
  shuffleMode: ShuffleMode;
  visualizer: boolean;
  /** Tint the top of pages with the dominant colour of the current cover */
  artworkGradient: boolean;
  /** Show compact synced lyrics card inside the right-hand Now Playing panel */
  nowPlayingLyrics: boolean;
  reduceMotion: boolean;
  /** Fewer effects and frames, for weaker computers and phones. */
  liteMode: boolean;
  /** Android: play YouTube in its own player, with the picture, instead of the sound alone. */
  youtubePlayerOnPhone: boolean;
  closeToTray: boolean;
  skipSplash: boolean;
  dockVideoInSidebar: boolean;
  sidebarCollapsed: boolean;
  /** Panel widths dragged by hand; unset means the layout's default. */
  panelWidths: { sidebar?: number; rightPanel?: number };
  /** Phone layout modelled on the Spotify app: four-tab bar, filter chips, tiles. */
  spotifyMobileStyle: boolean;
  /**
   * Phones: play YouTube and Spotify songs from SoundCloud so they continue in the
   * background. `null` until chosen, see `soundCloudOnly()`.
   */
  soundcloudBackground: boolean | null;
  showRemainingTime: boolean;
  pinnedPlaylistIds: string[];
  playlistFolders: PlaylistFolder[];
  customBackdropUrl: string;
  customBackdropType: 'image' | 'video';
  customBackdropBlur: number;
  customBackdropDim: number;
  miniPlayerAlwaysOnTop: boolean;
  miniPlayerOpacity: number;
  volumeNormalization: boolean;
  /** The DJ announces songs with his recorded voice. */
  djVoice: boolean;
  /** Songs and artists that radio, shuffle and the DJ never play. */
  blockedTracks: Array<{ id: string; title: string; artist: string }>;
  blockedArtists: string[];
  /** Seconds one song overlaps the next; 0 is off. */
  crossfadeSec: number;
  eqEnabled: boolean;
  /** A full screen look on trial, instead of the usual one. */
  experimentalLook: 'off' | 'scena' | 'winyl' | 'fala' | 'tekst' | 'okladki' | 'linie';
  /** The whole interface: the usual one, or one of the designs on trial. */
  uiStyle: 'classic' | 'nowy' | 'fala' | 'winyl';
  /** Songs imported from Spotify are moved to YouTube straight away. */
  importToYouTube: boolean;
  /** Gain in dB for each equalizer band. */
  eqGains: number[];
  showSourceBadges: boolean;
  lyricsOffsets: Record<string, number>;
  discordRpc: boolean;
  discordClientId: string;
  globalShortcuts: boolean;
  /** User-customizable global hotkeys (toggle, next, prev, like). */
  globalHotkeys: GlobalHotkeys;
  /** Custom multi-tap media button (1x play/pause, 2x next, 3x prev). */
  mediaButtonKey: HotkeyBinding | null;
  /** Automatically rescan saved local music folders on desktop startup. */
  autoScanLocalFolders: boolean;
  listenBrainzToken: string;
  lastFmApiKey: string;
  lastFmApiSecret: string;
  lastFmSessionKey: string;
  updatedAt: string;
  set: (patch: Partial<Omit<SettingsState, 'set' | 'setLyricsOffset' | 'togglePinPlaylist'>>) => void;
  setLyricsOffset: (trackId: string, offsetSec: number) => void;
  togglePinPlaylist: (playlistId: string) => void;
}

const defaultLang = (): 'pl' | 'en' =>
  typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('pl') ? 'pl' : 'en';

export const useSettings = create<SettingsState>()(
  persist(
    (set, get) => ({
      theme: 'dark',
      colorTheme: 'lucid',
      layout: 'classic',
      guiLayout: DEFAULT_GUI_LAYOUT,
      customColors: DEFAULT_CUSTOM_COLORS,
      savedLooks: [],
      language: defaultLang(),
      provider: 'ytmusic',
      youtubeApiKey: '',
      youtubePremium: false,
      spotifyClientId: '',
      region: defaultLang() === 'pl' ? 'PL' : 'US',
      autoplay: true,
      shuffleMode: 'smart',
      visualizer: true,
      artworkGradient: true,
      nowPlayingLyrics: true,
      reduceMotion: false,
      liteMode: false,
      youtubePlayerOnPhone: false,
      closeToTray: true,
      skipSplash: false,
      dockVideoInSidebar: false,
      sidebarCollapsed: false,
      panelWidths: {},
      spotifyMobileStyle: true,
      soundcloudBackground: null,
      showRemainingTime: false,
      pinnedPlaylistIds: [],
      playlistFolders: [],
      customBackdropUrl: '',
      customBackdropType: 'image',
      customBackdropBlur: 12,
      customBackdropDim: 45,
      miniPlayerAlwaysOnTop: true,
      miniPlayerOpacity: 100,
      volumeNormalization: false,
      djVoice: true,
      blockedTracks: [],
      blockedArtists: [],
      crossfadeSec: 0,
      eqEnabled: false,
      experimentalLook: 'off',
      uiStyle: 'classic',
      importToYouTube: false,
      eqGains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      showSourceBadges: true,
      lyricsOffsets: {},
      discordRpc: true,
      discordClientId: '',
      globalShortcuts: true,
      globalHotkeys: DEFAULT_GLOBAL_HOTKEYS,
      mediaButtonKey: null,
      autoScanLocalFolders: true,
      listenBrainzToken: '',
      lastFmApiKey: '',
      lastFmApiSecret: '',
      lastFmSessionKey: '',
      updatedAt: new Date(0).toISOString(),
      set: (patch) => set({ ...patch, updatedAt: new Date().toISOString() }),
      setLyricsOffset: (trackId, offsetSec) => {
        const next = { ...get().lyricsOffsets };
        const rounded = Math.round(offsetSec * 10) / 10;
        if (Math.abs(rounded) < 0.05) delete next[trackId];
        else next[trackId] = Math.max(-30, Math.min(30, rounded));
        set({ lyricsOffsets: next, updatedAt: new Date().toISOString() });
      },
      togglePinPlaylist: (playlistId) => {
        const cur = get().pinnedPlaylistIds;
        const next = cur.includes(playlistId) ? cur.filter((id) => id !== playlistId) : [playlistId, ...cur];
        set({ pinnedPlaylistIds: next, updatedAt: new Date().toISOString() });
      },
    }),
    {
      name: 'larpify.settings',
      version: 4,
      migrate: (state, version) => {
        let old = state as SettingsState & { experimentalUi?: boolean };
        // Version 1 stored `false` for everyone, chosen or not.
        if (version < 2 && !old.soundcloudBackground) old = { ...old, soundcloudBackground: null };
        // Version 2 knew only one new interface, as an on/off switch.
        if (version < 3 && old.experimentalUi) old = { ...old, uiStyle: 'nowy' };
        // The video under the library was in the way: it belongs where the cover is, on the right.
        if (version < 4) old = { ...old, dockVideoInSidebar: false };
        return old;
      },
    },
  ),
);
