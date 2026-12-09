import { create } from 'zustand';
import type { Track } from '@/core/types';
import { createJamTransport, type JamTransport, type JamTransportStatus, type JamWireEnvelope } from '@/services/jamTransport';
import { setJamPlayerInterceptor, useClock, usePlayer } from '@/player/store';
import { useUi } from './ui';
import { useSettings } from './settings';
import { useLibrary } from './library';
import { extractEnrichedTasteProfile, trackSignature, type TasteProfile } from '@/lib/blend';
import { translate } from '@/i18n';
import { isSpotifySignedIn } from '@/services/spotifyAuth';
import { YtMusicProvider } from '@/providers/ytmusic/YtMusicProvider';
import { artistNames, normalizeText, uid } from '@/lib/utils';

export interface JamMember {
  id: string;
  name: string;
  role: 'host' | 'guest';
  lastSeen: number;
}

export interface JamPermissions {
  /** Guests can add tracks to the shared queue ("Add to queue" / "Play next"). */
  canQueue: boolean;
  /** Guests can Play/Pause, Skip Next/Prev, and Seek (skip fragments on progress bar). */
  canPlayback: boolean;
  /** Guests can play any track immediately for everyone without adding to queue. */
  canPlayNow: boolean;
}

export const DEFAULT_JAM_PERMISSIONS: JamPermissions = {
  canQueue: true,
  canPlayback: true,
  canPlayNow: false,
};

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
      permissions: JamPermissions;
    }
  | { type: 'presence'; name: string; role: 'host' | 'guest' }
  | { type: 'join_request'; name: string }
  | { type: 'leave'; name: string }
  | { type: 'queue_add'; track: Track; playNext: boolean; by: string }
  | { type: 'play_now'; track: Track; by: string }
  | { type: 'control'; action: 'play' | 'pause' | 'next' | 'prev' | 'seek'; positionSec?: number; by: string }
  | { type: 'blend_request'; by: string }
  | { type: 'blend_profile'; profile: TasteProfile };

const NICK_KEY = 'larpify.jam.nick';
const PEER_ID = uid();
const ytFallback = new YtMusicProvider();
const remoteFallbackCache = new Map<string, Track>();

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

/** Strips oversized fields and local filesystem paths so broadcast messages stay tiny & private. */
function compactTrack(t: Track): Track {
  const source =
    t.source.kind === 'local'
      ? { kind: 'local' as const, path: '' } // Never leak local disk paths over the network!
      : t.source;
  return {
    id: t.id,
    provider: t.provider,
    externalId: t.externalId,
    title: t.title,
    artists: t.artists.slice(0, 4).map((a) => ({ id: a.id, name: a.name })),
    album: t.album ? { id: t.album.id, name: t.album.name } : undefined,
    durationSec: t.durationSec,
    artwork: t.artwork && /^https?:\/\//i.test(t.artwork) ? t.artwork : undefined,
    explicit: t.explicit,
    format: t.format,
    source,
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

/** Cleans up local filenames (e.g. "01 - Artist - Track.flac") into a clean search query. */
export function buildLocalSearchQuery(track: Track): string {
  const cleanTitle = track.title
    .replace(/\.(mp3|flac|wav|ogg|opus|m4a|aac|aiff|wma)$/i, '')
    .replace(/^\d{1,3}\s*[-._)]\s*/, '')
    .trim();
  const artists = track.artists
    .map((a) => a.name.trim())
    .filter((n) => n && !/^unknown(\s+artist)?$/i.test(n) && !/^nieznany/i.test(n))
    .join(' ');
  return `${artists} ${cleanTitle}`.trim() || cleanTitle;
}

/**
 * Resolves a track received from another Jam member so it can be played locally:
 * - Local files: first checks if this device already has a matching local file; otherwise
 *   automatically matches and plays the same song on YouTube!
 * - Spotify tracks when not signed into Spotify: automatically matches on YouTube!
 */
async function resolveTrackForPeer(track: Track): Promise<Track | null> {
  if (track.source.kind === 'local') {
    // 1. Check if the receiver already has the same local file on disk
    const sig = trackSignature(track);
    const titleNorm = normalizeText(track.title);
    const localMatch = useLibrary.getState().localTracks.find((lt) => {
      if (trackSignature(lt) === sig) return true;
      return titleNorm.length >= 4 && normalizeText(lt.title) === titleNorm;
    });
    if (localMatch) return localMatch;

    // 2. Otherwise match automatically on YouTube
    const cacheKey = `local:${sig}`;
    const cached = remoteFallbackCache.get(cacheKey);
    if (cached) return cached;
    try {
      const q = buildLocalSearchQuery(track);
      const res = await ytFallback.search(q);
      const match = res.tracks[0] ?? (await ytFallback.searchVideos(q))[0];
      if (match && match.source.kind === 'youtube') {
        const resolved: Track = {
          ...track,
          artwork: track.artwork ?? match.artwork,
          durationSec: track.durationSec ?? match.durationSec,
          source: { ...match.source, pinSource: true },
        };
        remoteFallbackCache.set(cacheKey, resolved);
        const lang = useSettings.getState().language;
        useUi.getState().toast(translate(lang, 'jam.localMatchedYoutube', { title: track.title }));
        return resolved;
      }
    } catch { /* fall through */ }
    return null;
  }

  if (track.source.kind === 'spotify' && !isSpotifySignedIn()) {
    const cacheKey = `sp:${track.id}`;
    const cached = remoteFallbackCache.get(cacheKey);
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
        remoteFallbackCache.set(cacheKey, resolved);
        const lang = useSettings.getState().language;
        useUi.getState().toast(translate(lang, 'jam.matchedYoutube', { title: track.title }));
        return resolved;
      }
    } catch { /* fall through */ }
    return null;
  }
  return track;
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
  permissions: JamPermissions;
  hostQueuePreview: Track[];
  hostQueueIndex: number;
  blendProfiles: Record<string, TasteProfile>;
  lastError: string | null;

  setNickname: (name: string) => void;
  setPermission: <K extends keyof JamPermissions>(key: K, value: JamPermissions[K]) => void;
  createRoom: (nickname?: string) => Promise<void>;
  joinRoom: (rawCode: string, nickname?: string) => Promise<void>;
  leaveRoom: () => void;
  sendAddToQueue: (track: Track, playNext?: boolean) => boolean;
  sendPlayNow: (track: Track) => boolean;
  sendControl: (action: 'play' | 'pause' | 'next' | 'prev' | 'seek', positionSec?: number) => boolean;
  seekRelative: (deltaSec: number) => void;
  requestJamBlend: () => void;
}

function sendMsg(payload: JamPayload) {
  if (!activeTransport) return;
  activeTransport.send({ senderId: PEER_ID, sentAt: Date.now(), payload });
}

function teardown() {
  setJamPlayerInterceptor(null);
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
      permissions: jam.permissions,
    });
  };

  const handleGuestState = async (msg: Extract<JamPayload, { type: 'state' }>, sentAt: number) => {
    upsertMember(msg.hostId, msg.hostName, 'host');
    set({
      permissions: msg.permissions ?? DEFAULT_JAM_PERMISSIONS,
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
        const playable = await resolveTrackForPeer(msg.track);
        if (!playable) {
          const lang = useSettings.getState().language;
          useUi.getState().toast(translate(lang, 'jam.localNotFound', { title: msg.track.title }), 'info');
          return;
        }
        const mirrored = msg.queuePreview.length ? msg.queuePreview.slice() : [playable];
        const idx = msg.queueIndex >= 0 && msg.queueIndex < mirrored.length ? msg.queueIndex : 0;
        mirrored[idx] = playable;
        p.playTracks(mirrored, idx, `Jam · ${get().roomCode ?? ''}`);
        if (targetPos > 1.5) {
          window.setTimeout(() => {
            if (get().role === 'guest' && lastSyncedTrackId === msg.track?.id) {
              applyingRemote = true;
              try { usePlayer.getState().seek(targetPos); } finally { applyingRemote = false; }
            }
          }, 900);
        }
        if (msg.status !== 'playing') {
          window.setTimeout(() => {
            if (get().role === 'guest' && usePlayer.getState().status === 'playing') {
              applyingRemote = true;
              try { usePlayer.getState().togglePlay(); } finally { applyingRemote = false; }
            }
          }, 600);
        }
      } else {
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
      if (!jam.permissions.canQueue) return;
      void resolveTrackForPeer(msg.track).then((resolved) => {
        if (!resolved) {
          useUi.getState().toast(translate(lang, 'jam.localNotFound', { title: msg.track.title }), 'info');
          return;
        }
        const p = usePlayer.getState();
        if (msg.playNext) p.playNext([resolved]);
        else p.addToQueue([resolved]);
        useUi.getState().toast(translate(lang, 'jam.guestAddedTrack', { name: msg.by, title: resolved.title }), 'success');
        broadcastHostState();
      });
      return;
    }
    if (msg.type === 'play_now' && jam.role === 'host') {
      if (!jam.permissions.canPlayNow) return;
      void resolveTrackForPeer(msg.track).then((resolved) => {
        if (!resolved) {
          useUi.getState().toast(translate(lang, 'jam.localNotFound', { title: msg.track.title }), 'info');
          return;
        }
        const p = usePlayer.getState();
        if (p.index >= 0 && p.queue.length > 0) {
          p.playNext([resolved]);
          p.next(true);
        } else {
          p.playTracks([resolved], 0, `Jam · ${jam.roomCode ?? ''}`);
        }
        useUi.getState().toast(translate(lang, 'jam.guestPlayedNow', { name: msg.by, title: resolved.title }), 'success');
        broadcastHostState();
      });
      return;
    }
    if (msg.type === 'control' && jam.role === 'host') {
      if (!jam.permissions.canPlayback) return;
      const p = usePlayer.getState();
      if (msg.action === 'play' && p.status !== 'playing') p.togglePlay();
      else if (msg.action === 'pause' && p.status === 'playing') p.togglePlay();
      else if (msg.action === 'next') p.next(true);
      else if (msg.action === 'prev') p.prev();
      else if (msg.action === 'seek' && typeof msg.positionSec === 'number') p.seek(Math.max(0, msg.positionSec));
      broadcastHostState();
      return;
    }
    if (msg.type === 'blend_request') {
      void extractEnrichedTasteProfile(jam.nickname, useLibrary.getState()).then((profile) => {
        set((s) => ({ blendProfiles: { ...s.blendProfiles, [PEER_ID]: profile } }));
        sendMsg({ type: 'blend_profile', profile });
      });
      return;
    }
    if (msg.type === 'blend_profile' && msg.profile) {
      set((s) => ({ blendProfiles: { ...s.blendProfiles, [env.senderId]: msg.profile } }));
    }
  };

  const installGuestInterceptor = () => {
    setJamPlayerInterceptor({
      onPlayTracks: (tracks, startIndex) => {
        if (applyingRemote) return false;
        const cur = get();
        if (cur.status !== 'connected' || cur.role !== 'guest') return false;
        const track = tracks[startIndex] ?? tracks[0];
        if (!track) return true;
        if (!cur.permissions.canPlayNow) {
          const lang = useSettings.getState().language;
          useUi.getState().toast(translate(lang, 'jam.permPlayNowDenied'), 'info');
          return true;
        }
        cur.sendPlayNow(track);
        return true;
      },
      onTogglePlay: () => {
        if (applyingRemote) return false;
        const cur = get();
        if (cur.status !== 'connected' || cur.role !== 'guest') return false;
        if (!cur.permissions.canPlayback) {
          const lang = useSettings.getState().language;
          useUi.getState().toast(translate(lang, 'jam.permPlaybackDenied'), 'info');
          return true;
        }
        const ps = usePlayer.getState().status;
        cur.sendControl(ps === 'playing' || ps === 'buffering' ? 'pause' : 'play');
        return true;
      },
      onNext: () => {
        if (applyingRemote) return false;
        const cur = get();
        if (cur.status !== 'connected' || cur.role !== 'guest') return false;
        if (!cur.permissions.canPlayback) {
          const lang = useSettings.getState().language;
          useUi.getState().toast(translate(lang, 'jam.permPlaybackDenied'), 'info');
          return true;
        }
        cur.sendControl('next');
        return true;
      },
      onPrev: () => {
        if (applyingRemote) return false;
        const cur = get();
        if (cur.status !== 'connected' || cur.role !== 'guest') return false;
        if (!cur.permissions.canPlayback) {
          const lang = useSettings.getState().language;
          useUi.getState().toast(translate(lang, 'jam.permPlaybackDenied'), 'info');
          return true;
        }
        cur.sendControl('prev');
        return true;
      },
      onSeek: (sec) => {
        if (applyingRemote) return false;
        const cur = get();
        if (cur.status !== 'connected' || cur.role !== 'guest') return false;
        if (!cur.permissions.canPlayback) {
          const lang = useSettings.getState().language;
          useUi.getState().toast(translate(lang, 'jam.permPlaybackDenied'), 'info');
          return true;
        }
        cur.sendControl('seek', Math.max(0, sec));
        return true;
      },
    });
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
      blendProfiles: {},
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
          if (lastHostBroadcastPos >= 0 && Math.abs(clock.position - expected) > 1.8) {
            broadcastHostState();
          }
        }),
      );
      broadcastHostState();
    } else {
      installGuestInterceptor();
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
    permissions: { ...DEFAULT_JAM_PERMISSIONS },
    hostQueuePreview: [],
    hostQueueIndex: -1,
    blendProfiles: {},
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

    setPermission: (key, value) => {
      set((s) => ({ permissions: { ...s.permissions, [key]: value } }));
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
        blendProfiles: {},
        lastError: null,
      });
    },

    sendAddToQueue: (track, playNext = false) => {
      const cur = get();
      if (cur.status !== 'connected' || cur.role !== 'guest') return false;
      if (!cur.permissions.canQueue) {
        const lang = useSettings.getState().language;
        useUi.getState().toast(translate(lang, 'jam.permQueueDenied'), 'info');
        return true;
      }
      sendMsg({ type: 'queue_add', track: compactTrack(track), playNext, by: cur.nickname });
      const lang = useSettings.getState().language;
      useUi.getState().toast(translate(lang, 'jam.sentToJamQueue', { title: track.title }), 'success');
      return true;
    },

    sendPlayNow: (track) => {
      const cur = get();
      if (cur.status !== 'connected' || cur.role !== 'guest') return false;
      if (!cur.permissions.canPlayNow) {
        const lang = useSettings.getState().language;
        useUi.getState().toast(translate(lang, 'jam.permPlayNowDenied'), 'info');
        return true;
      }
      sendMsg({ type: 'play_now', track: compactTrack(track), by: cur.nickname });
      const lang = useSettings.getState().language;
      useUi.getState().toast(translate(lang, 'jam.sentPlayNow', { title: track.title }), 'success');
      return true;
    },

    sendControl: (action, positionSec) => {
      const cur = get();
      if (applyingRemote || cur.status !== 'connected' || cur.role !== 'guest' || !cur.permissions.canPlayback) return false;
      sendMsg({ type: 'control', action, positionSec, by: cur.nickname });
      return true;
    },

    seekRelative: (deltaSec) => {
      const cur = get();
      const clock = useClock.getState();
      const target = Math.max(0, Math.min(clock.duration || Infinity, (clock.position || 0) + deltaSec));
      if (cur.status === 'connected' && cur.role === 'guest') {
        if (!cur.permissions.canPlayback) {
          const lang = useSettings.getState().language;
          useUi.getState().toast(translate(lang, 'jam.permPlaybackDenied'), 'info');
          return;
        }
        cur.sendControl('seek', target);
      } else {
        usePlayer.getState().seek(target);
      }
    },

    requestJamBlend: () => {
      const cur = get();
      if (cur.status !== 'connected') return;
      sendMsg({ type: 'blend_request', by: cur.nickname });
      void extractEnrichedTasteProfile(cur.nickname, useLibrary.getState()).then((myProfile) => {
        set((s) => ({ blendProfiles: { ...s.blendProfiles, [PEER_ID]: myProfile } }));
        sendMsg({ type: 'blend_profile', profile: myProfile });
      });
    },
  };
});
