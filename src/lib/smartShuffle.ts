import type { HistoryEntry, Track } from '@/core/types';
import { shuffleArray } from './utils';

export interface SmartShuffleOptions {
  /** Listening history (newest first) used to deprioritize recently played tracks. */
  history?: HistoryEntry[];
  /** Currently playing track so the very next track avoids the same artist when possible. */
  currentTrack?: Track;
  /** Injectable RNG for deterministic unit tests. */
  rand?: () => number;
}

function primaryArtistKey(track: Track): string {
  return (track.artists[0]?.name ?? track.album?.name ?? track.id).trim().toLowerCase();
}

/**
 * Balanced, history-aware playlist shuffle designed to beat Spotify's shuffle:
 * 1. Spreads tracks by the same artist evenly across the queue (no 3-in-a-row clumps).
 * 2. Uses local listening history to gently push recently played songs later and
 *    surface forgotten/unplayed tracks earlier.
 * 3. Avoids starting immediately with the same artist as `currentTrack` when possible.
 * 4. Guarantees every track appears exactly once (no repeats until full cycle).
 */
export function smartShuffleTracks(tracks: Track[], opts: SmartShuffleOptions = {}): Track[] {
  if (tracks.length <= 1) return tracks.slice();
  const rand = opts.rand ?? Math.random;

  // Build a recency penalty map in [0, 1] from recent listening history (0 = fresh, 1 = just played).
  const recencyPenalty = new Map<string, number>();
  const history = opts.history ?? [];
  const windowSize = Math.min(history.length, 200);
  const nowMs = Date.now();
  for (let i = 0; i < windowSize; i++) {
    const h = history[i];
    if (recencyPenalty.has(h.track.id)) continue;
    const rankScore = 1 - i / Math.max(1, windowSize); // 1.0 for most recent, ~0 at #200
    const ageHours = Math.max(0, (nowMs - Date.parse(h.playedAt)) / 3_600_000);
    const timeDecay = Number.isFinite(ageHours) ? Math.exp(-ageHours / 36) : 0.5;
    recencyPenalty.set(h.track.id, Math.max(0, Math.min(1, rankScore * 0.65 + timeDecay * 0.35)));
  }

  // Group tracks by primary artist.
  const groups = new Map<string, Track[]>();
  for (const tr of tracks) {
    const key = primaryArtistKey(tr);
    let bucket = groups.get(key);
    if (!bucket) {
      bucket = [];
      groups.set(key, bucket);
    }
    bucket.push(tr);
  }

  // Assign evenly spaced target positions in [0, 1] per artist, with freshness bias & jitter.
  const placed: Array<{ track: Track; pos: number; artist: string }> = [];
  for (const [artist, group] of groups) {
    // Within each artist group, shuffle first then nudge fresher songs earlier.
    const shuffledGroup = shuffleArray(group, rand).sort((a, b) => {
      const pa = (recencyPenalty.get(a.id) ?? 0) + (rand() - 0.5) * 0.35;
      const pb = (recencyPenalty.get(b.id) ?? 0) + (rand() - 0.5) * 0.35;
      return pa - pb;
    });

    const k = shuffledGroup.length;
    const offset = rand();
    for (let i = 0; i < k; i++) {
      const tr = shuffledGroup[i];
      const penalty = recencyPenalty.get(tr.id) ?? 0;
      const jitter = (rand() - 0.5) * 0.22;
      // Base evenly-spaced slot in [0, 1] + gentle push later for recently played tracks.
      const basePos = k === 1 ? rand() : (i + offset * 0.7 + 0.15 + jitter) / k;
      const pos = basePos + penalty * 0.38;
      placed.push({ track: tr, pos, artist });
    }
  }

  placed.sort((a, b) => a.pos - b.pos);

  // Light local polish: if two adjacent tracks share the same artist (or first matches currentTrack),
  // swap with the nearest neighbor that has a different artist.
  const currentArtist = opts.currentTrack ? primaryArtistKey(opts.currentTrack) : null;
  if (currentArtist && placed.length > 1 && placed[0].artist === currentArtist) {
    const swapIdx = placed.findIndex((p, idx) => idx > 0 && p.artist !== currentArtist);
    if (swapIdx > 0) [placed[0], placed[swapIdx]] = [placed[swapIdx], placed[0]];
  }

  for (let i = 1; i < placed.length; i++) {
    if (placed[i].artist === placed[i - 1].artist) {
      // Look ahead up to 12 slots for a track that doesn't collide with neighbors.
      const limit = Math.min(placed.length, i + 12);
      for (let j = i + 1; j < limit; j++) {
        if (placed[j].artist !== placed[i - 1].artist && placed[j].artist !== placed[i].artist) {
          [placed[i], placed[j]] = [placed[j], placed[i]];
          break;
        }
      }
    }
  }

  return placed.map((p) => p.track);
}
