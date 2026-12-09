import type { HistoryEntry, Playlist, Track } from '@/core/types';
import type { FollowedArtist, LikedTrack } from '@/stores/library';
import { artistNames, normalizeText } from './utils';

export interface BlendArtistScore {
  name: string;
  norm: string;
  weight: number;
}

export interface BlendTrackEntry {
  track: Track;
  weight: number;
  recent: boolean;
}

export interface TasteProfile {
  v: 1;
  name: string;
  generatedAt: number;
  topArtists: BlendArtistScore[];
  tracks: BlendTrackEntry[];
}

export interface BlendResult {
  tracks: Track[];
  matchPercent: number;
  sharedArtists: string[];
  contributors: string[];
  title: string;
  description: string;
  coverUrl?: string;
}

const BLEND_PREFIX = 'LARPIFY-BLEND:';
const DAY_MS = 86_400_000;

function compactBlendTrack(t: Track): Track {
  return {
    id: t.id,
    provider: t.provider,
    externalId: t.externalId,
    title: t.title,
    artists: t.artists.slice(0, 3).map((a) => ({ id: a.id, name: a.name })),
    album: t.album ? { id: t.album.id, name: t.album.name } : undefined,
    durationSec: t.durationSec,
    artwork: t.artwork,
    explicit: t.explicit,
    format: t.format,
    source: t.source,
  };
}

/** Normalized deduplication key so the same song on Spotify & YouTube is recognized as a match. */
export function trackSignature(t: Track): string {
  const artist = normalizeText(t.artists[0]?.name ?? '');
  const title = normalizeText(t.title);
  return artist && title ? `${artist}::${title}` : t.id;
}

function primaryArtistNorm(t: Track): string {
  return normalizeText(t.artists[0]?.name ?? '');
}

/**
 * Extracts a compact taste profile from a user's recent listening history,
 * favorite artists, liked tracks, and playlists (excluding local disk files).
 */
export function extractTasteProfile(
  name: string,
  lib: {
    history: HistoryEntry[];
    liked: LikedTrack[];
    artists: FollowedArtist[];
    playlists: Playlist[];
  },
  nowMs = Date.now(),
): TasteProfile {
  const artistScores = new Map<string, { name: string; weight: number }>();
  const trackScores = new Map<string, { track: Track; weight: number; recent: boolean }>();

  const bumpArtist = (rawName: string, delta: number) => {
    const clean = rawName.trim();
    const norm = normalizeText(clean);
    if (!norm) return;
    const prev = artistScores.get(norm);
    if (prev) prev.weight += delta;
    else artistScores.set(norm, { name: clean, weight: delta });
  };

  const bumpTrack = (t: Track, delta: number, recent: boolean) => {
    if (!t || t.source.kind === 'local') return;
    const sig = trackSignature(t);
    const prev = trackScores.get(sig);
    if (prev) {
      prev.weight += delta;
      if (recent) prev.recent = true;
    } else {
      trackScores.set(sig, { track: compactBlendTrack(t), weight: delta, recent });
    }
  };

  // 1. Recent & frequent listening history (strongest signal!)
  const recentHistory = lib.history.slice(0, 600);
  for (let i = 0; i < recentHistory.length; i++) {
    const h = recentHistory[i];
    if (!h?.track || h.track.source.kind === 'local') continue;
    const playedMs = Date.parse(h.playedAt) || nowMs;
    const ageDays = Math.max(0, (nowMs - playedMs) / DAY_MS);
    // Exponential recency boost: last 7 days get ~3.5x–5x, last 30 days ~1.8x–3.5x, older ~1x
    const recencyFactor = 1 + 4 * Math.exp(-ageDays / 14);
    const durationFactor = Math.min(1.5, Math.max(0.4, (h.msPlayed || 60_000) / 120_000));
    const score = recencyFactor * durationFactor;
    const isRecent = ageDays <= 14 || i < 40;

    bumpTrack(h.track, score, isRecent);
    for (const a of h.track.artists.slice(0, 2)) {
      bumpArtist(a.name, score * 1.15);
    }
  }

  // 2. Followed artists
  for (const fa of lib.artists) {
    if (fa?.artist?.name) bumpArtist(fa.artist.name, 4.5);
  }

  // 3. Liked songs (recent likes boosted slightly)
  const likedSlice = lib.liked.slice(0, 250);
  for (let i = 0; i < likedSlice.length; i++) {
    const l = likedSlice[i];
    if (!l?.track || l.track.source.kind === 'local') continue;
    const boost = i < 40 ? 2.8 : 1.6;
    bumpTrack(l.track, boost, i < 20);
    for (const a of l.track.artists.slice(0, 2)) {
      bumpArtist(a.name, boost * 0.7);
    }
  }

  // 4. Fallback from user playlists if history + likes are sparse
  if (trackScores.size < 40) {
    for (const pl of lib.playlists.slice(0, 10)) {
      for (const t of pl.tracks.slice(0, 25)) {
        if (t.source.kind === 'local') continue;
        bumpTrack(t, 0.9, false);
        for (const a of t.artists.slice(0, 2)) {
          bumpArtist(a.name, 0.45);
        }
      }
    }
  }

  const topArtists: BlendArtistScore[] = [...artistScores.entries()]
    .map(([norm, v]) => ({ name: v.name, norm, weight: Math.round(v.weight * 100) / 100 }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 24);

  // Boost tracks whose primary artist is in the user's top artists
  const topArtistSet = new Map(topArtists.map((a) => [a.norm, a.weight]));
  const tracks: BlendTrackEntry[] = [...trackScores.values()]
    .map((entry) => {
      const aWeight = topArtistSet.get(primaryArtistNorm(entry.track)) ?? 0;
      const combined = entry.weight + Math.min(6, aWeight * 0.15);
      return {
        track: entry.track,
        weight: Math.round(combined * 100) / 100,
        recent: entry.recent,
      };
    })
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 45);

  return {
    v: 1,
    name: name.trim() || 'Larper',
    generatedAt: nowMs,
    topArtists,
    tracks,
  };
}

/**
 * Combines 2+ taste profiles into a balanced 50-track Blend playlist,
 * prioritizing shared tracks, shared artists, and recent listens,
 * interleaved fairly across contributors with a per-artist cap.
 */
export function buildBlendPlaylist(
  profiles: TasteProfile[],
  targetCount = 50,
  lang: 'pl' | 'en' = 'pl',
): BlendResult {
  const valid = profiles.filter((p) => p && (p.tracks.length > 0 || p.topArtists.length > 0));
  const contributors = valid.map((p) => p.name);
  if (valid.length === 0) {
    return {
      tracks: [],
      matchPercent: 0,
      sharedArtists: [],
      contributors: [],
      title: 'Blend',
      description: '',
    };
  }

  // Compute shared artists & taste match %
  const artistOwners = new Map<string, { name: string; count: number; totalWeight: number }>();
  for (const p of valid) {
    const seen = new Set<string>();
    for (const a of p.topArtists) {
      if (seen.has(a.norm)) continue;
      seen.add(a.norm);
      const cur = artistOwners.get(a.norm);
      if (cur) {
        cur.count++;
        cur.totalWeight += a.weight;
      } else {
        artistOwners.set(a.norm, { name: a.name, count: 1, totalWeight: a.weight });
      }
    }
  }

  const sharedArtistEntries = [...artistOwners.entries()]
    .filter(([, v]) => v.count >= 2)
    .sort((a, b) => b[1].count - a[1].count || b[1].totalWeight - a[1].totalWeight);
  const sharedArtistNorms = new Set(sharedArtistEntries.map(([norm]) => norm));
  const sharedArtists = sharedArtistEntries.map(([, v]) => v.name).slice(0, 6);

  // Track overlap across profiles
  const sigOwners = new Map<string, { track: Track; owners: Set<number>; totalWeight: number; recentCount: number }>();
  valid.forEach((p, idx) => {
    for (const entry of p.tracks) {
      const sig = trackSignature(entry.track);
      const cur = sigOwners.get(sig);
      if (cur) {
        cur.owners.add(idx);
        cur.totalWeight += entry.weight;
        if (entry.recent) cur.recentCount++;
      } else {
        sigOwners.set(sig, {
          track: entry.track,
          owners: new Set([idx]),
          totalWeight: entry.weight,
          recentCount: entry.recent ? 1 : 0,
        });
      }
    }
  });

  const sharedTracks = [...sigOwners.entries()]
    .filter(([, v]) => v.owners.size >= 2)
    .sort((a, b) => b[1].owners.size - a[1].owners.size || b[1].recentCount - a[1].recentCount || b[1].totalWeight - a[1].totalWeight);

  // Taste match % (weighted Jaccard over artists + tracks, scaled to a friendly 15..99 range when there's overlap)
  let matchPercent = 100;
  if (valid.length >= 2) {
    const minArtistPool = Math.max(1, Math.min(...valid.map((p) => Math.max(1, p.topArtists.length))));
    const artistOverlap = Math.min(1, sharedArtistEntries.length / Math.min(12, minArtistPool));
    const minTrackPool = Math.max(1, Math.min(...valid.map((p) => Math.max(1, p.tracks.length))));
    const trackOverlap = Math.min(1, sharedTracks.length / Math.min(15, minTrackPool));
    const raw = artistOverlap * 0.68 + trackOverlap * 0.32;
    matchPercent = Math.max(8, Math.min(99, Math.round(raw * 100)));
  }

  // Assemble balanced 50-track playlist
  const picked: Track[] = [];
  const usedSigs = new Set<string>();
  const artistCounts = new Map<string, number>();
  const MAX_PER_ARTIST = 3;

  const tryAdd = (t: Track, ignoreArtistCap = false): boolean => {
    if (picked.length >= targetCount) return false;
    const sig = trackSignature(t);
    if (usedSigs.has(sig)) return false;
    const aNorm = primaryArtistNorm(t);
    const aCount = aNorm ? (artistCounts.get(aNorm) ?? 0) : 0;
    if (!ignoreArtistCap && aNorm && aCount >= MAX_PER_ARTIST) return false;
    usedSigs.add(sig);
    if (aNorm) artistCounts.set(aNorm, aCount + 1);
    picked.push(t);
    return true;
  };

  // Tier 1: Up to 12 shared hits both users listen to
  let sharedAdded = 0;
  for (const [, v] of sharedTracks) {
    if (sharedAdded >= 12) break;
    if (tryAdd(v.track)) sharedAdded++;
  }

  // Prepare per-contributor ranked queues: shared-artist tracks & recent listens first!
  const queues = valid.map((p) =>
    p.tracks
      .slice()
      .sort((a, b) => {
        const aShared = sharedArtistNorms.has(primaryArtistNorm(a.track)) ? 1 : 0;
        const bShared = sharedArtistNorms.has(primaryArtistNorm(b.track)) ? 1 : 0;
        if (aShared !== bShared) return bShared - aShared;
        const aScore = a.weight * (a.recent ? 1.35 : 1);
        const bScore = b.weight * (b.recent ? 1.35 : 1);
        return bScore - aScore;
      })
      .map((e) => e.track),
  );

  // Tier 2: Round-robin interleave across contributors (respecting per-artist cap)
  const cursors = queues.map(() => 0);
  let progressed = true;
  while (picked.length < targetCount && progressed) {
    progressed = false;
    for (let i = 0; i < queues.length && picked.length < targetCount; i++) {
      const q = queues[i];
      while (cursors[i] < q.length) {
        const candidate = q[cursors[i]++];
        if (tryAdd(candidate, false)) {
          progressed = true;
          break;
        }
      }
    }
  }

  // Tier 3: If still under 50 tracks (small libraries), relax artist cap to fill up to 50
  if (picked.length < targetCount) {
    const cursors2 = queues.map(() => 0);
    let p2 = true;
    while (picked.length < targetCount && p2) {
      p2 = false;
      for (let i = 0; i < queues.length && picked.length < targetCount; i++) {
        const q = queues[i];
        while (cursors2[i] < q.length) {
          const candidate = q[cursors2[i]++];
          if (tryAdd(candidate, true)) {
            p2 = true;
            break;
          }
        }
      }
    }
  }

  const namesLabel = contributors.slice(0, 3).join(' + ') + (contributors.length > 3 ? ` +${contributors.length - 3}` : '');
  const title = `Blend · ${namesLabel}`;
  const artistsStr = sharedArtists.slice(0, 4).join(', ');
  const description =
    lang === 'pl'
      ? `${matchPercent}% dopasowania gustu${artistsStr ? ` · Wspólni artyści: ${artistsStr}` : ''} · ${picked.length} utworów`
      : `${matchPercent}% taste match${artistsStr ? ` · Shared artists: ${artistsStr}` : ''} · ${picked.length} tracks`;

  return {
    tracks: picked,
    matchPercent,
    sharedArtists,
    contributors,
    title,
    description,
    coverUrl: picked.find((t) => t.artwork)?.artwork,
  };
}

/** Encodes a TasteProfile into a shareable `LARPIFY-BLEND:...` string (Unicode-safe Base64). */
export function encodeBlendCode(profile: TasteProfile): string {
  const json = JSON.stringify(profile);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return BLEND_PREFIX + btoa(bin);
}

/** Decodes a `LARPIFY-BLEND:...` string back into a TasteProfile, or returns null if invalid. */
export function decodeBlendCode(raw: string): TasteProfile | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith(BLEND_PREFIX)) return null;
  try {
    const b64 = trimmed.slice(BLEND_PREFIX.length).replace(/\s+/g, '');
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as TasteProfile;
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.tracks) || !Array.isArray(parsed.topArtists)) {
      return null;
    }
    // Sanity cap to protect against malformed/oversized payloads
    return {
      v: 1,
      name: String(parsed.name || 'Larper').slice(0, 32),
      generatedAt: Number(parsed.generatedAt) || Date.now(),
      topArtists: parsed.topArtists.slice(0, 30),
      tracks: parsed.tracks.slice(0, 60).filter((e) => e?.track && e.track.source?.kind !== 'local'),
    };
  } catch {
    return null;
  }
}

export function formatArtistsSummary(track: Track): string {
  return artistNames(track.artists);
}
