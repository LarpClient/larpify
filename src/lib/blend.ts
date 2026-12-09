import type { HistoryEntry, Playlist, Track } from '@/core/types';
import type { FollowedArtist, LikedTrack } from '@/stores/library';
import { getSpotifyAccessToken, isSpotifySignedIn } from '@/services/spotifyAuth';
import { YtMusicProvider } from '@/providers/ytmusic/YtMusicProvider';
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
  sharedAnthem: Track | null;
  contributors: string[];
  title: string;
  description: string;
  coverUrl?: string;
}

const BLEND_PREFIX = 'LARPIFY-BLEND:';
const DAY_MS = 86_400_000;
const ytSearch = new YtMusicProvider();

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
    blendTag: t.blendTag,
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
    .slice(0, 40);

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
    .slice(0, 120);

  return {
    v: 1,
    name: name.trim() || 'Larper',
    generatedAt: nowMs,
    topArtists,
    tracks,
  };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function mapRawSpotifyTrack(raw: any): Track | null {
  if (!raw?.id || !raw?.name) return null;
  const artists = Array.isArray(raw.artists)
    ? raw.artists.slice(0, 3).map((a: any) => ({ id: a.id ? `spotify:${a.id}` : undefined, name: String(a.name ?? '') }))
    : [];
  const art = raw.album?.images?.[0]?.url as string | undefined;
  return {
    id: `spotify:${raw.id}`,
    provider: 'spotify',
    externalId: String(raw.id),
    title: String(raw.name),
    artists,
    album: raw.album?.name ? { id: raw.album.id ? `spotify:${raw.album.id}` : undefined, name: String(raw.album.name) } : undefined,
    durationSec: typeof raw.duration_ms === 'number' ? Math.round(raw.duration_ms / 1000) : undefined,
    artwork: art,
    explicit: !!raw.explicit,
    source: { kind: 'spotify', uri: `spotify:track:${raw.id}` },
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * Enriches the local taste profile with live Spotify recently-played tracks,
 * 4-week top tracks, and 4-week top artists when signed into Spotify.
 */
export async function extractEnrichedTasteProfile(
  name: string,
  lib: {
    history: HistoryEntry[];
    liked: LikedTrack[];
    artists: FollowedArtist[];
    playlists: Playlist[];
  },
): Promise<TasteProfile> {
  const base = extractTasteProfile(name, lib);
  if (!isSpotifySignedIn()) return base;

  const token = await getSpotifyAccessToken().catch(() => null);
  if (!token) return base;

  const spGet = async (path: string) => {
    try {
      const r = await fetch(`https://api.spotify.com/v1${path}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!r.ok) return null;
      return await r.json();
    } catch {
      return null;
    }
  };

  const [recentRes, topShortRes, topMediumRes, topArtistsRes, savedRes] = await Promise.all([
    spGet('/me/player/recently-played?limit=50'),
    spGet('/me/top/tracks?time_range=short_term&limit=50'),
    spGet('/me/top/tracks?time_range=medium_term&limit=50'),
    spGet('/me/top/artists?time_range=short_term&limit=30'),
    spGet('/me/tracks?limit=50'),
  ]);

  const artistMap = new Map(base.topArtists.map((a) => [a.norm, { ...a }]));
  const trackMap = new Map(base.tracks.map((e) => [trackSignature(e.track), { ...e }]));

  const bumpArtist = (rawName: string, weight: number) => {
    const clean = rawName.trim();
    const norm = normalizeText(clean);
    if (!norm) return;
    const prev = artistMap.get(norm);
    if (prev) prev.weight = Math.round((prev.weight + weight) * 100) / 100;
    else artistMap.set(norm, { name: clean, norm, weight });
  };

  const bumpTrack = (t: Track, weight: number, recent: boolean) => {
    const sig = trackSignature(t);
    const prev = trackMap.get(sig);
    if (prev) {
      // Prefer a playable Spotify track with real URI over a history-only placeholder
      const prevUnplayable = prev.track.source.kind === 'spotify' && !prev.track.source.uri;
      if (prevUnplayable) prev.track = compactBlendTrack(t);
      prev.weight = Math.round((prev.weight + weight) * 100) / 100;
      if (recent) prev.recent = true;
    } else {
      trackMap.set(sig, { track: compactBlendTrack(t), weight, recent });
    }
  };

  if (Array.isArray(topArtistsRes?.items)) {
    topArtistsRes.items.forEach((a: { name?: string }, idx: number) => {
      if (a?.name) bumpArtist(a.name, Math.max(3, 12 - idx * 0.35));
    });
  }

  if (Array.isArray(recentRes?.items)) {
    recentRes.items.forEach((item: { track?: unknown }, idx: number) => {
      const t = mapRawSpotifyTrack(item?.track);
      if (!t) return;
      bumpTrack(t, Math.max(2.5, 7 - idx * 0.1), true);
      for (const a of t.artists.slice(0, 2)) bumpArtist(a.name, 2.2);
    });
  }

  if (Array.isArray(topShortRes?.items)) {
    topShortRes.items.forEach((raw: unknown, idx: number) => {
      const t = mapRawSpotifyTrack(raw);
      if (!t) return;
      bumpTrack(t, Math.max(3, 9.5 - idx * 0.15), idx < 18);
      for (const a of t.artists.slice(0, 2)) bumpArtist(a.name, 2.5);
    });
  }

  if (Array.isArray(topMediumRes?.items)) {
    topMediumRes.items.forEach((raw: unknown, idx: number) => {
      const t = mapRawSpotifyTrack(raw);
      if (!t) return;
      bumpTrack(t, Math.max(2, 6.5 - idx * 0.1), false);
      for (const a of t.artists.slice(0, 2)) bumpArtist(a.name, 1.5);
    });
  }

  if (Array.isArray(savedRes?.items)) {
    savedRes.items.forEach((item: { track?: unknown }, idx: number) => {
      const t = mapRawSpotifyTrack(item?.track);
      if (!t) return;
      bumpTrack(t, Math.max(1.8, 4.2 - idx * 0.05), idx < 10);
      for (const a of t.artists.slice(0, 2)) bumpArtist(a.name, 1.1);
    });
  }

  return {
    v: 1,
    name: base.name,
    generatedAt: Date.now(),
    topArtists: [...artistMap.values()].sort((a, b) => b.weight - a.weight).slice(0, 40),
    tracks: [...trackMap.values()].sort((a, b) => b.weight - a.weight).slice(0, 120),
  };
}

/**
 * Fetches ~10 fresh discovery tracks from shared artists (or each person's top artists)
 * that aren't already in anyone's recent/top pool.
 */
export async function fetchBlendDiscoveries(
  profiles: TasteProfile[],
  sharedArtists: string[],
  existingSigs: Set<string>,
  limit = 10,
): Promise<Track[]> {
  const seedArtists: string[] = [];
  for (const a of sharedArtists) {
    if (seedArtists.length < 4) seedArtists.push(a);
  }
  for (const p of profiles) {
    for (const a of p.topArtists.slice(0, 3)) {
      if (seedArtists.length >= 5) break;
      if (!seedArtists.some((x) => normalizeText(x) === a.norm)) seedArtists.push(a.name);
    }
  }
  if (seedArtists.length === 0) return [];

  const token = isSpotifySignedIn() ? await getSpotifyAccessToken().catch(() => null) : null;
  const found: Track[] = [];
  const seen = new Set(existingSigs);

  const searchOne = async (artistName: string): Promise<Track[]> => {
    if (token) {
      try {
        const r = await fetch(
          `https://api.spotify.com/v1/search?type=track&limit=8&q=${encodeURIComponent(`artist:"${artistName}"`)}`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        if (r.ok) {
          const data = await r.json();
          const items = Array.isArray(data?.tracks?.items) ? data.tracks.items : [];
          return items.map(mapRawSpotifyTrack).filter((x: Track | null): x is Track => !!x);
        }
      } catch { /* fall through to YouTube */ }
    }
    try {
      const res = await ytSearch.search(artistName);
      return res.tracks.slice(0, 8);
    } catch {
      return [];
    }
  };

  const batches = await Promise.all(seedArtists.slice(0, 4).map(searchOne));
  for (let round = 0; round < 4 && found.length < limit; round++) {
    for (const batch of batches) {
      if (found.length >= limit) break;
      for (const t of batch) {
        const sig = trackSignature(t);
        if (seen.has(sig)) continue;
        seen.add(sig);
        found.push(compactBlendTrack(t));
        break;
      }
    }
  }
  return found;
}

/**
 * Combines 2+ taste profiles (and optional fresh discoveries) into a balanced 50-track
 * Blend playlist with per-track contributor attribution (`blendTag`), shared anthem,
 * shared artists, and taste-match percentage.
 */
export function buildBlendPlaylist(
  profiles: TasteProfile[],
  targetCount = 50,
  lang: 'pl' | 'en' = 'pl',
  discoveries: Track[] = [],
): BlendResult {
  const valid = profiles.filter((p) => p && (p.tracks.length > 0 || p.topArtists.length > 0));
  const contributors = valid.map((p) => p.name);
  if (valid.length === 0) {
    return {
      tracks: [],
      matchPercent: 0,
      sharedArtists: [],
      sharedAnthem: null,
      contributors: [],
      title: 'Blend',
      description: '',
    };
  }

  const sharedLabel = lang === 'pl' ? 'Wspólny hit' : 'Shared hit';
  const discoveryLabel = lang === 'pl' ? 'Odkrycie' : 'Discovery';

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

  const isPlayableTrack = (t: Track) => !(t.source.kind === 'spotify' && !t.source.uri);

  // Track overlap across profiles
  const sigOwners = new Map<string, { track: Track; owners: Set<number>; totalWeight: number; recentCount: number }>();
  valid.forEach((p, idx) => {
    for (const entry of p.tracks) {
      const sig = trackSignature(entry.track);
      const cur = sigOwners.get(sig);
      if (cur) {
        if (!isPlayableTrack(cur.track) && isPlayableTrack(entry.track)) {
          cur.track = entry.track;
        }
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

  let matchPercent = 100;
  if (valid.length >= 2) {
    const minArtistPool = Math.max(1, Math.min(...valid.map((p) => Math.max(1, p.topArtists.length))));
    const artistOverlap = Math.min(1, sharedArtistEntries.length / Math.min(12, minArtistPool));
    const minTrackPool = Math.max(1, Math.min(...valid.map((p) => Math.max(1, p.tracks.length))));
    const trackOverlap = Math.min(1, sharedTracks.length / Math.min(15, minTrackPool));
    const raw = artistOverlap * 0.68 + trackOverlap * 0.32;
    matchPercent = Math.max(8, Math.min(99, Math.round(raw * 100)));
  }

  const picked: Track[] = [];
  const usedSigs = new Set<string>();
  const artistCounts = new Map<string, number>();
  const MAX_PER_ARTIST = 3;

  const tryAdd = (t: Track, tag: Track['blendTag'], ignoreArtistCap = false): boolean => {
    if (picked.length >= targetCount) return false;
    const sig = trackSignature(t);
    if (usedSigs.has(sig)) return false;
    const aNorm = primaryArtistNorm(t);
    const aCount = aNorm ? (artistCounts.get(aNorm) ?? 0) : 0;
    if (!ignoreArtistCap && aNorm && aCount >= MAX_PER_ARTIST) return false;
    usedSigs.add(sig);
    if (aNorm) artistCounts.set(aNorm, aCount + 1);
    picked.push({ ...compactBlendTrack(t), blendTag: tag });
    return true;
  };

  // Tier 1: Take as many shared hits as possible (up to 65% of the playlist, ignoring per-artist cap)
  const maxShared = Math.floor(targetCount * 0.65);
  let sharedAdded = 0;
  for (const [, v] of sharedTracks) {
    if (sharedAdded >= maxShared) break;
    if (!isPlayableTrack(v.track)) continue;
    if (tryAdd(v.track, { label: sharedLabel, kind: 'shared' }, true)) sharedAdded++;
  }

  // Prepare per-contributor ranked queues: shared-artist tracks & recent listens first!
  const queues = valid.map((p) => ({
    ownerName: p.name,
    items: p.tracks
      .filter((e) => isPlayableTrack(e.track))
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
  }));

  // Reserve up to 10 slots for fresh discoveries woven every ~4 tracks
  const maxDiscoveries = Math.min(10, Math.floor(targetCount * 0.2), discoveries.length);
  let discIdx = 0;
  let tracksSinceDisc = 0;

  // Tier 2: Round-robin interleave across contributors + weave fresh discoveries
  const cursors = queues.map(() => 0);
  let progressed = true;
  while (picked.length < targetCount && progressed) {
    progressed = false;
    for (let i = 0; i < queues.length && picked.length < targetCount; i++) {
      const q = queues[i];
      while (cursors[i] < q.items.length) {
        const candidate = q.items[cursors[i]++];
        if (tryAdd(candidate, { label: q.ownerName, kind: 'member' }, false)) {
          progressed = true;
          tracksSinceDisc++;
          if (tracksSinceDisc >= 4 && discIdx < maxDiscoveries && picked.length < targetCount) {
            while (discIdx < discoveries.length) {
              const d = discoveries[discIdx++];
              if (tryAdd(d, { label: discoveryLabel, kind: 'discovery' }, false)) {
                tracksSinceDisc = 0;
                break;
              }
            }
          }
          break;
        }
      }
    }
  }

  // Tier 3: Top up with remaining discoveries, then relax artist cap if still under 50
  while (picked.length < targetCount && discIdx < discoveries.length) {
    tryAdd(discoveries[discIdx++], { label: discoveryLabel, kind: 'discovery' }, true);
  }
  if (picked.length < targetCount) {
    const cursors2 = queues.map(() => 0);
    let p2 = true;
    while (picked.length < targetCount && p2) {
      p2 = false;
      for (let i = 0; i < queues.length && picked.length < targetCount; i++) {
        const q = queues[i];
        while (cursors2[i] < q.items.length) {
          const candidate = q.items[cursors2[i]++];
          if (tryAdd(candidate, { label: q.ownerName, kind: 'member' }, true)) {
            p2 = true;
            break;
          }
        }
      }
    }
  }

  const sharedAnthem = picked.find((t) => t.blendTag?.kind === 'shared') ?? picked[0] ?? null;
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
    sharedAnthem,
    contributors,
    title,
    description,
    coverUrl: sharedAnthem?.artwork ?? picked.find((t) => t.artwork)?.artwork,
  };
}

/** High-level helper: builds a 50-track Blend with automatic discovery tracks woven in. */
export async function buildEnrichedBlendPlaylist(
  profiles: TasteProfile[],
  targetCount = 50,
  lang: 'pl' | 'en' = 'pl',
): Promise<BlendResult> {
  const preliminary = buildBlendPlaylist(profiles, targetCount, lang);
  const existingSigs = new Set<string>();
  for (const p of profiles) {
    for (const e of p.tracks) existingSigs.add(trackSignature(e.track));
  }
  const discoveries = await fetchBlendDiscoveries(profiles, preliminary.sharedArtists, existingSigs, 10);
  return buildBlendPlaylist(profiles, targetCount, lang, discoveries);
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
    return {
      v: 1,
      name: String(parsed.name || 'Larper').slice(0, 32),
      generatedAt: Number(parsed.generatedAt) || Date.now(),
      topArtists: parsed.topArtists.slice(0, 50),
      tracks: parsed.tracks.slice(0, 150).filter((e) => e?.track && e.track.source?.kind !== 'local'),
    };
  } catch {
    return null;
  }
}

export function formatArtistsSummary(track: Track): string {
  return artistNames(track.artists);
}
