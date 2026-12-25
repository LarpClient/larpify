/** Choosing what the DJ plays. Pure functions, so they are easy to test. */
import type { HistoryEntry, Track } from '@/core/types';
import type { DjLineKind } from './lines';

const DAY = 86_400_000;
export const BLOCK_SIZE = 3;

export type BlockKind = 'ulubione' | 'dawno' | 'nowe' | 'miedzy';
export type Pools = Record<BlockKind, Track[]>;
export interface Block { kind: BlockKind; tracks: Track[] }

const ORDER: BlockKind[] = ['ulubione', 'dawno', 'nowe'];

export function startLine(hour: number): DjLineKind {
  if (hour >= 5 && hour < 11) return 'start_rano';
  if (hour >= 11 && hour < 18) return 'start_dzien';
  if (hour >= 18 && hour < 23) return 'start_wieczor';
  return 'start_noc';
}

/**
 * ulubione: played most in the last 30 days. dawno: liked or played, but not for 45 days.
 * miedzy: everything known, for when the other two run short.
 */
export function djPools(history: HistoryEntry[], liked: Track[], now = Date.now(), skip: (t: Track) => boolean = () => false): Pools {
  const known = new Map<string, { track: Track; last: number; recent: number }>();
  for (const h of history) {
    const at = Date.parse(h.playedAt);
    const k = known.get(h.track.id) ?? { track: h.track, last: 0, recent: 0 };
    k.last = Math.max(k.last, at);
    if (now - at <= 30 * DAY) k.recent++;
    known.set(h.track.id, k);
  }
  for (const track of liked) if (!known.has(track.id)) known.set(track.id, { track, last: 0, recent: 0 });
  const all = [...known.values()].filter((k) => !skip(k.track));
  return {
    ulubione: all.filter((k) => k.recent > 0).sort((a, b) => b.recent - a.recent).slice(0, 40).map((k) => k.track),
    dawno: all.filter((k) => now - k.last > 45 * DAY).map((k) => k.track),
    nowe: [],
    miedzy: all.map((k) => k.track),
  };
}

function sample(pool: Track[], used: Set<string>, random: () => number): Track[] {
  const free = pool.filter((t) => !used.has(t.id));
  const out: Track[] = [];
  while (free.length && out.length < BLOCK_SIZE) out.push(free.splice(Math.floor(random() * free.length), 1)[0]!);
  return out;
}

/**
 * The block after `turn` others: kinds take turns, a kind with nothing left is passed over.
 * Picked songs are added to `used`, which starts again once everything has played.
 */
export function nextBlock(pools: Pools, turn: number, used: Set<string>, random: () => number = Math.random): Block | null {
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i <= ORDER.length; i++) {
      const kind = i < ORDER.length ? ORDER[(turn + i) % ORDER.length]! : 'miedzy';
      const tracks = sample(pools[kind], used, random);
      // Two songs at least, or the announcement would be for a single leftover.
      if (tracks.length >= (kind === 'miedzy' ? 1 : 2)) {
        for (const t of tracks) used.add(t.id);
        return { kind, tracks };
      }
    }
    used.clear();
  }
  return null;
}
