import { create } from 'zustand';
import { createJamTransport, type JamTransport, type JamWireEnvelope } from '@/services/jamTransport';
import {
  buildEnrichedBlendPlaylist,
  extractEnrichedTasteProfile,
  type BlendResult,
  type TasteProfile,
} from '@/lib/blend';
import { useLibrary } from './library';
import { useSettings } from './settings';
import { useUi } from './ui';
import { translate } from '@/i18n';
import { uid } from '@/lib/utils';

type BlendWireMsg =
  | { type: 'blend_join'; profile: TasteProfile }
  | { type: 'blend_ready'; hostName: string }
  | { type: 'blend_building' }
  | { type: 'blend_done'; result: BlendResult };

const PEER_ID = uid();

export function generateBlendCode(): string {
  const digits = Math.floor(1000 + Math.random() * 9000);
  return `BLEND-${digits}`;
}

export function normalizeBlendCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!cleaned) return '';
  if (/^\d{4,6}$/.test(cleaned)) return `BLEND-${cleaned}`;
  if (cleaned.startsWith('BLEND') && !cleaned.startsWith('BLEND-') && cleaned.length > 5) {
    return `BLEND-${cleaned.slice(5)}`;
  }
  return cleaned;
}

let transport: JamTransport | null = null;
let retryTimer: number | null = null;
let myCachedProfile: TasteProfile | null = null;
let building = false;

function cleanupTransport() {
  if (retryTimer !== null) {
    window.clearInterval(retryTimer);
    retryTimer = null;
  }
  if (transport) {
    transport.disconnect();
    transport = null;
  }
  myCachedProfile = null;
  building = false;
}

function sendBlend(msg: BlendWireMsg) {
  if (!transport) return;
  transport.send({ senderId: PEER_ID, sentAt: Date.now(), payload: msg });
}

interface BlendRoomState {
  phase: 'idle' | 'connecting' | 'waiting' | 'building' | 'done' | 'error';
  role: 'host' | 'guest' | null;
  code: string | null;
  created: { playlistId: string; result: BlendResult } | null;

  createInvite: (nickname: string) => Promise<void>;
  joinInvite: (rawCode: string, nickname: string) => Promise<void>;
  cancelInvite: () => void;
  setCreated: (item: { playlistId: string; result: BlendResult } | null) => void;
}

export const useBlendRoom = create<BlendRoomState>()((set, get) => {
  const saveResultLocally = (result: BlendResult) => {
    const pl = useLibrary.getState().createPlaylist(result.title, result.tracks, {
      description: result.description,
      coverUrl: result.coverUrl,
    });
    set({ phase: 'done', created: { playlistId: pl.id, result } });
    const lang = useSettings.getState().language;
    useUi.getState().toast(translate(lang, 'blend.created', { title: result.title, n: result.tracks.length }), 'success');
  };

  const handleMessage = (env: JamWireEnvelope) => {
    const msg = env.payload as BlendWireMsg | undefined;
    if (!msg || typeof msg.type !== 'string') return;
    const state = get();

    if (msg.type === 'blend_join' && state.role === 'host' && myCachedProfile && !building) {
      building = true;
      set({ phase: 'building' });
      sendBlend({ type: 'blend_building' });
      const lang = useSettings.getState().language;
      void buildEnrichedBlendPlaylist([myCachedProfile, msg.profile], 50, lang)
        .then((result) => {
          sendBlend({ type: 'blend_done', result });
          saveResultLocally(result);
          window.setTimeout(() => cleanupTransport(), 1200);
        })
        .catch(() => {
          building = false;
          set({ phase: 'error' });
        });
      return;
    }

    if (msg.type === 'blend_ready' && state.role === 'guest' && myCachedProfile) {
      sendBlend({ type: 'blend_join', profile: myCachedProfile });
      return;
    }

    if (msg.type === 'blend_building' && state.role === 'guest') {
      if (retryTimer !== null) {
        window.clearInterval(retryTimer);
        retryTimer = null;
      }
      set({ phase: 'building' });
      return;
    }

    if (msg.type === 'blend_done' && state.role === 'guest' && msg.result) {
      saveResultLocally(msg.result);
      cleanupTransport();
    }
  };

  return {
    phase: 'idle',
    role: null,
    code: null,
    created: null,

    setCreated: (created) => set({ created, phase: created ? 'done' : 'idle' }),

    cancelInvite: () => {
      cleanupTransport();
      set({ phase: 'idle', role: null, code: null });
    },

    createInvite: async (nickname) => {
      cleanupTransport();
      const code = generateBlendCode();
      set({ phase: 'connecting', role: 'host', code, created: null });
      const t = createJamTransport();
      transport = t;
      try {
        const [profile] = await Promise.all([
          extractEnrichedTasteProfile(nickname, useLibrary.getState()),
          t.connect(code, PEER_ID, handleMessage, () => {}),
        ]);
        if (transport !== t) return;
        myCachedProfile = profile;
        set({ phase: 'waiting' });
        sendBlend({ type: 'blend_ready', hostName: profile.name });
        retryTimer = window.setInterval(() => {
          if (get().phase === 'waiting') sendBlend({ type: 'blend_ready', hostName: profile.name });
        }, 3000);
      } catch {
        cleanupTransport();
        set({ phase: 'error', role: null, code: null });
        const lang = useSettings.getState().language;
        useUi.getState().toast(translate(lang, 'jam.connectError'), 'error');
      }
    },

    joinInvite: async (rawCode, nickname) => {
      const code = normalizeBlendCode(rawCode);
      if (!code) return;
      cleanupTransport();
      set({ phase: 'connecting', role: 'guest', code, created: null });
      const t = createJamTransport();
      transport = t;
      try {
        const [profile] = await Promise.all([
          extractEnrichedTasteProfile(nickname, useLibrary.getState()),
          t.connect(code, PEER_ID, handleMessage, () => {}),
        ]);
        if (transport !== t) return;
        myCachedProfile = profile;
        set({ phase: 'waiting' });
        sendBlend({ type: 'blend_join', profile });
        retryTimer = window.setInterval(() => {
          if (get().phase === 'waiting' && myCachedProfile) {
            sendBlend({ type: 'blend_join', profile: myCachedProfile });
          }
        }, 2500);
      } catch {
        cleanupTransport();
        set({ phase: 'error', role: null, code: null });
        const lang = useSettings.getState().language;
        useUi.getState().toast(translate(lang, 'jam.connectError'), 'error');
      }
    },
  };
});
