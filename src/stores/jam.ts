import { create } from 'zustand';
import type { Track } from '@/core/types';
import { createJamTransport, type JamTransport, type JamTransportStatus, type JamWireEnvelope } from '@/services/jamTransport';
import { useClock, usePlayer } from '@/player/store';
import { useUi } from './ui';
import { useSettings } from './settings';
import { translate } from '@/i18n';
import { isSpotifySignedIn } from '@/services/spotifyAuth';
import { YtMusicProvider } from '@/providers/ytmusic/YtMusicProvider';
import { artistNames, uid } from '@/lib/utils';

export interface JamMember {
  id: string;
  name: string;
  role: 'host' | 'guest';
  lastSeen: number;
}

type JamPayload =
  | {
      type: 'state';
      hostId: string;
      hostName: string;
      track: Track | null;
      status: 'playing' | 'paused' | 'idle';
      positionSec: number;
      playbackRate: number;
      queuePreview: Track[];
      queueIndex: number;
      guestControl: boolean;
    }
  | { type: 'presence'; name: string; role: 'host' | 'guest' }
  | { type: 'join_request'; name: string }
  | { type: 'leave'; name: string }
  | { type: 'queue_add'; track: Track; playNext: boolean; by: string }
  | { type: 'control'; action: 'play' | 'pause' | 'next' | 'prev' | 'seek'; positionSec?: number; by: string };

const NICK_KEY = 'larpify.jam.nick';
const PEER_ID = uid();
const ytFallback = new YtMusicProvider();
const spotifyToYtCache = new Map<string, Track>();

function readInitialNick(): string {
  try {
    const saved = localStorage.getItem(NICK_KEY)?.trim();
    if (saved) return saved;
  } catch { /* ignore */ }
  return `Larper-${PEER_ID.slice(0, 4).toUpperCase()}`;
}

export function generateJamCode(): string {
  const digits = Math.floor(1000 + Math.random() * 9000);
  return `LARP-${digits}`;
}

export function normalizeJamCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!cleaned) return '';
  if (/^\d{4,6}$/.test(cleaned)) return `LARP-${cleaned}`;
  if (cleaned.startsWith('LARP') && !cleaned.startsWith('LARP-') && cleaned.length > 4) {
    return `LARP-${cleaned.slice(4)}`;
  }
  return cleaned;
}

/** Strips oversized fields and caps queue preview around current index so broadcast messages stay tiny. */
function compactTrack(t: Track): Track {
  return {
    id: t.id,
    provider: t.provider,
    externalId: t.externalId,
    title: t.title,
    artists: t.artists.slice(0, 4).map((a) => ({ id: a.id, name: a.name })),
    album: t.album ? { id: t.album.id, name: t.album.name } : undefined,
    durationSec: t.durationSec,
    artwork: t.artwork,
    explicit: t.explicit,
    format: t.format,
    source: t.source,
  };
}

function buildQueuePreview(queue: Track[], index: number): { preview: Track[]; relIndex: number } {
  if (!queue.length || index < 0) return { preview: [], relIndex: -1 };
  const start = Math.max(0, index - 2);
  const end = Math.min(queue.length, index + 25);
  return {
    preview: queue.slice(start, end).map(compactTrack),
    relIndex: index - start,
  };
}

let activeTransport: JamTransport | null = null;
let cleanupFns: Array<() => void> = [];
let applyingRemote = false;
let lastHostBroadcastPos = -1;
let lastHostBroadcastAt = 0;
let lastSyncedTrackId = '';

interface JamState {
  status: 'idle' | JamTransportStatus;
  role: 'host' | 'guest' | null;
  roomCode: string | null;
  peerId: string;
  nickname: string;
  transportMode: 'supabase' | 'relay' | null;
  members: JamMember[];
  guestControl: boolean;
  hostQueuePreview: Track[];
  hostQueueIndex: number;
  lastError: string | null;

  setNickname: (name: string) => void;
  setGuestControl: (allowed: boolean) => void;
  createRoom: (nickname?: string) => Promise<void>;
  joinRoom: (rawCode: string, nickname?: string) => Promise<void>;
  leaveRoom: () => void;
  sendAddToQueue: (track: Track, playNext?: boolean) => boolean;
  sendControl: (action: 'play' | 'pause' | 'next' | 'prev' | 'seek', positionSec?: number) => boolean;
}

function sendMsg(payload: JamPayload) {
  if (!activeTransport) return;
  activeTransport.send({ senderId: PEER_ID, sentAt: Date.now(), payload });
}

function teardown() {
  cleanupFns.forEach((fn) => fn());
  cleanupFns = [];
  if (activeTransport) {
    activeTransport.disconnect();
    activeTransport = null;
  }
  applyingRemote = false;
  lastSyncedTrackId = '';
  lastHostBroadcastPos = -1;
  lastHostBroadcastAt = 0;
}

async function resolveTrackForGuest(track: Track): Promise<Track | null> {
  if (track.source.kind === 'local') return null;
  if (track.source.kind === 'spotify' && !isSpotifySignedIn()) {
    const cached = spotifyToYtCache.get(track.id);
    if (cached) return cached;
    try {
      const q = `${artistNames(track.artists)} ${track.title}`.trim();
      const res = await ytFallback.search(q);
      const match = res.tracks[0] ?? (await ytFallback.searchVideos(q))[0];
      if (match && match.source.kind === 'youtube') {
        const resolved: Track = {
          ...track,
          source: { ...match.source, pinSource: true },
        };
        spotifyToYtCache.set(track.id, resolved);
        const lang = useSettings.getState().language;
        useUi.getState().toast(translate(lang, 'jam.matchedYoutube', { title: track.title }));
        return resolved;
      }
    } catch { /* fall through */ }
    return null;
  }
  return track;
}

export const useJam = create<JamState>()((set, get) => {
  const upsertMember = (id: string, name: string, role: 'host' | 'guest') => {
    const now = Date.now();
    set((s) => {
      const idx = s.members.findIndex((m) => m.id === id);
      if (idx >= 0) {
        const next = s.members.slice();
        next[idx] = { id, name: name || next[idx].name, role, lastSeen: now };
        return { members: next };
      }
      return { members: [...s.members, { id, name: name || 'Larper', role, lastSeen: now }] };
    });
  };

  const removeMember = (id: string) => {
    set((s) => ({ members: s.members.filter((m) => m.id !== id) }));
  };

  const broadcastHostState = () => {
    const jam = get();
    if (jam.role !== 'host' || jam.status !== 'connected') return;
    const p = usePlayer.getState();
    const clock = useClock.getState();
    const cur = p.queue[p.index] ?? null;
    const { preview, relIndex } = buildQueuePreview(p.queue, p.index);
    const pos = Math.max(0, clock.position || 0);
    lastHostBroadcastPos = pos;
    lastHostBroadcastAt = Date.now();
    sendMsg({
      type: 'state',
      hostId: PEER_ID,
      hostName: jam.nickname,
      track: cur ? compactTrack(cur) : null,
      status: p.status === 'playing' || p.status === 'buffering' ? 'playing' : cur ? 'paused' : 'idle',
      positionSec: pos,
      playbackRate: p.playbackRate || 1,
      queuePreview: preview,
      queueIndex: relIndex,
      guestControl: jam.guestControl,
    });
  };

  const handleGuestState = async (msg: Extract<JamPayload, { type: 'state' }>, sentAt: number) => {
    upsertMember(msg.hostId, msg.hostName, 'host');
    set({
      guestControl: msg.guestControl,
      hostQueuePreview: msg.queuePreview,
      hostQueueIndex: msg.queueIndex,
    });

    if (!msg.track) return;

    const lagSec = msg.status === 'playing' ? Math.max(0, Math.min(3.5, (Date.now() - sentAt) / 1000)) : 0;
    const targetPos = Math.max(0, msg.positionSec + lagSec * (msg.playbackRate || 1));
    const p = usePlayer.getState();
    const clock = useClock.getState();
    const cur = p.queue[p.index];

    applyingRemote = true;
    try {
      if (lastSyncedTrackId !== msg.track.id || !cur || cur.id !== msg.track.id) {
        lastSyncedTrackId = msg.track.id;
        const playable = await resolveTrackForGuest(msg.track);
        if (!playable) {
          const lang = useSettings.getState().language;
          useUi.getState().toast(translate(lang, 'jam.localUnsupported'), 'info');
          return;
        }
        // Build local mirrored queue with the resolved current track at `relIndex`.
        const mirrored = msg.queuePreview.length ? msg.queuePreview.slice() : [playable];
        const idx = msg.queueIndex >= 0 && msg.queueIndex < mirrored.length ? msg.queueIndex : 0;
        mirrored[idx] = playable;
        p.playTracks(mirrored, idx, `Jam · ${get().roomCode ?? ''}`);
        if (targetPos > 1.5) {
          window.setTimeout(() => {
            if (get().role === 'guest' && lastSyncedTrackId === msg.track?.id) {
              usePlayer.getState().seek(targetPos);
            }
          }, 900);
        }
        if (msg.status !== 'playing') {
          window.setTimeout(() => {
            if (get().role === 'guest' && usePlayer.getState().status === 'playing') {
              usePlayer.getState().togglePlay();
            }
          }, 600);
        }
      } else {
        // Same track: sync play/pause and drift > 2.2s
        const isLocallyPlaying = p.status === 'playing' || p.status === 'buffering';
        if (msg.status === 'playing' && !isLocallyPlaying) {
          p.togglePlay();
        } else if (msg.status !== 'playing' && isLocallyPlaying) {
          p.togglePlay();
        }
        if (Math.abs((clock.position || 0) - targetPos) > 2.2) {
          p.seek(targetPos);
        }
      }
    } finally {
      window.setTimeout(() => { applyingRemote = false; }, 250);
    }
  };

  const handleEnvelope = (env: JamWireEnvelope) => {
    const msg = env.payload as JamPayload | undefined;
    if (!msg || typeof msg.type !== 'string') return;
    const jam = get();
    const lang = useSettings.getState().language;

    if (msg.type === 'presence') {
      upsertMember(env.senderId, msg.name, msg.role);
      return;
    }
    if (msg.type === 'leave') {
      removeMember(env.senderId);
      useUi.getState().toast(translate(lang, 'jam.memberLeft', { name: msg.name }));
      return;
    }
    if (msg.type === 'join_request') {
      upsertMember(env.senderId, msg.name, 'guest');
      if (jam.role === 'host') {
        useUi.getState().toast(translate(lang, 'jam.memberJoined', { name: msg.name }), 'success');
        broadcastHostState();
      }
      return;
    }
    if (msg.type === 'state' && jam.role === 'guest') {
      void handleGuestState(msg, env.sentAt);
      return;
    }
    if (msg.type === 'queue_add' && jam.role === 'host') {
      if (!jam.guestControl) return;
      const p = usePlayer.getState();
      if (msg.playNext) p.playNext([msg.track]);
      else p.addToQueue([msg.track]);
      useUi.getState().toast(translate(lang, 'jam.guestAddedTrack', { name: msg.by, title: msg.track.title }), 'success');
      broadcastHostState();
      return;
    }
    if (msg.type === 'control' && jam.role === 'host') {
      if (!jam.guestControl) return;
      const p = usePlayer.getState();
      if (msg.action === 'play' && p.status !== 'playing') p.togglePlay();
      else if (msg.action === 'pause' && p.status === 'playing') p.togglePlay();
      else if (msg.action === 'next') p.next(true);
      else if (msg.action === 'prev') p.prev();
      else if (msg.action === 'seek' && typeof msg.positionSec === 'number') p.seek(msg.positionSec);
      broadcastHostState();
    }
  };

  const startSession = async (role: 'host' | 'guest', roomCode: string, nickname?: string) => {
    teardown();
    const nick = (nickname ?? get().nickname).trim() || readInitialNick();
    try { localStorage.setItem(NICK_KEY, nick); } catch { /* ignore */ }

    const transport = createJamTransport();
    activeTransport = transport;
    set({
      status: 'connecting',
      role,
      roomCode,
      nickname: nick,
      transportMode: transport.mode,
      members: [{ id: PEER_ID, name: nick, role, lastSeen: Date.now() }],
      hostQueuePreview: [],
      hostQueueIndex: -1,
      lastError: null,
    });

    try {
      await transport.connect(roomCode, PEER_ID, handleEnvelope, (st) => {
        set({ status: st });
        if (st === 'connected') {
          if (get().role === 'host') broadcastHostState();
          else sendMsg({ type: 'join_request', name: get().nickname });
        }
      });
    } catch (err) {
      teardown();
      set({
        status: 'error',
        role: null,
        roomCode: null,
        transportMode: null,
        members: [],
        lastError: err instanceof Error ? err.message : String(err),
      });
      const lang = useSettings.getState().language;
      useUi.getState().toast(translate(lang, 'jam.connectError'), 'error');
      return;
    }

    // Periodic heartbeat (presence + host state drift sync + stale member pruning)
    const hb = window.setInterval(() => {
      const cur = get();
      if (cur.status !== 'connected') return;
      upsertMember(PEER_ID, cur.nickname, cur.role ?? 'guest');
      sendMsg({ type: 'presence', name: cur.nickname, role: cur.role ?? 'guest' });
      if (cur.role === 'host') broadcastHostState();
      const cutoff = Date.now() - 20_000;
      set((s) => ({
        members: s.members.filter((m) => m.id === PEER_ID || m.lastSeen >= cutoff),
      }));
    }, 5000);
    cleanupFns.push(() => window.clearInterval(hb));

    if (role === 'host') {
      cleanupFns.push(
        usePlayer.subscribe((s, prev) => {
          if (
            s.index !== prev.index ||
            s.status !== prev.status ||
            s.queue !== prev.queue ||
            s.playbackRate !== prev.playbackRate
          ) {
            broadcastHostState();
          }
        }),
      );
      cleanupFns.push(
        useClock.subscribe((clock) => {
          const ps = usePlayer.getState();
          if (ps.status !== 'playing') return;
          const elapsed = (Date.now() - lastHostBroadcastAt) / 1000;
          const expected = lastHostBroadcastPos + elapsed * (ps.playbackRate || 1);
          if (lastHostBroadcastPos >= 0 && Math.abs(clock.position - expected) > 2.2) {
            broadcastHostState();
          }
        }),
      );
      broadcastHostState();
    } else {
      sendMsg({ type: 'join_request', name: nick });
    }
  };

  return {
    status: 'idle',
    role: null,
    roomCode: null,
    peerId: PEER_ID,
    nickname: readInitialNick(),
    transportMode: null,
    members: [],
    guestControl: true,
    hostQueuePreview: [],
    hostQueueIndex: -1,
    lastError: null,

    setNickname: (name) => {
      const clean = name.slice(0, 28);
      set({ nickname: clean });
      try { localStorage.setItem(NICK_KEY, clean); } catch { /* ignore */ }
      const cur = get();
      if (cur.status === 'connected' && cur.role) {
        upsertMember(PEER_ID, clean || 'Larper', cur.role);
        sendMsg({ type: 'presence', name: clean || 'Larper', role: cur.role });
      }
    },

    setGuestControl: (allowed) => {
      set({ guestControl: allowed });
      if (get().role === 'host') broadcastHostState();
    },

    createRoom: async (nickname) => {
      const code = generateJamCode();
      await startSession('host', code, nickname);
      if (get().status === 'connected') {
        const lang = useSettings.getState().language;
        useUi.getState().toast(translate(lang, 'jam.created', { code }), 'success');
      }
    },

    joinRoom: async (rawCode, nickname) => {
      const code = normalizeJamCode(rawCode);
      if (!code) return;
      await startSession('guest', code, nickname);
      if (get().status === 'connected') {
        const lang = useSettings.getState().language;
        useUi.getState().toast(translate(lang, 'jam.joined', { code }), 'success');
      }
    },

    leaveRoom: () => {
      const cur = get();
      if (cur.status === 'connected') {
        sendMsg({ type: 'leave', name: cur.nickname });
      }
      teardown();
      set({
        status: 'idle',
        role: null,
        roomCode: null,
        transportMode: null,
        members: [],
        hostQueuePreview: [],
        hostQueueIndex: -1,
        lastError: null,
      });
    },

    sendAddToQueue: (track, playNext = false) => {
      const cur = get();
      if (cur.status !== 'connected' || cur.role !== 'guest') return false;
      if (!cur.guestControl) {
        const lang = useSettings.getState().language;
        useUi.getState().toast(translate(lang, 'jam.guestControlDisabled'), 'info');
        return true;
      }
      if (track.source.kind === 'local') {
        const lang = useSettings.getState().language;
        useUi.getState().toast(translate(lang, 'jam.localUnsupported'), 'info');
        return true;
      }
      sendMsg({ type: 'queue_add', track: compactTrack(track), playNext, by: cur.nickname });
      const lang = useSettings.getState().language;
      useUi.getState().toast(translate(lang, 'jam.sentToJamQueue', { title: track.title }), 'success');
      return true;
    },

    sendControl: (action, positionSec) => {
      const cur = get();
      if (applyingRemote || cur.status !== 'connected' || cur.role !== 'guest' || !cur.guestControl) return false;
      sendMsg({ type: 'control', action, positionSec, by: cur.nickname });
      return true;
    },
  };
});
