import type { Track } from '@/core/types';
import { shuffleArray } from './utils';

/** Pure queue logic — kept free of React/Zustand so it is easy to unit-test. */
export type RepeatMode = 'off' | 'all' | 'one';

export interface QueueState {
  queue: Track[];
  /** Order before shuffling, used to restore when shuffle is turned off. */
  originalQueue: Track[] | null;
  index: number;
  /** Number of manually queued (priority FIFO) tracks immediately following `index`. */
  priorityCount: number;
  shuffle: boolean;
  repeat: RepeatMode;
}

export const emptyQueue: QueueState = {
  queue: [],
  originalQueue: null,
  index: -1,
  priorityCount: 0,
  shuffle: false,
  repeat: 'off',
};

export type ShuffleFn = (tracks: Track[], current?: Track) => Track[];

export function setQueue(state: QueueState, tracks: Track[], startIndex = 0, rand?: () => number, shuffleFn?: ShuffleFn): QueueState {
  if (!tracks.length) return { ...state, queue: [], originalQueue: null, index: -1, priorityCount: 0 };
  const start = Math.min(Math.max(startIndex, 0), tracks.length - 1);
  if (!state.shuffle) return { ...state, queue: tracks.slice(), originalQueue: null, index: start, priorityCount: 0 };
  const current = tracks[start];
  const remaining = tracks.filter((_, i) => i !== start);
  const rest = shuffleFn ? shuffleFn(remaining, current) : shuffleArray(remaining, rand);
  return { ...state, queue: [current, ...rest], originalQueue: tracks.slice(), index: 0, priorityCount: 0 };
}

/** Index of the track to play after the current one finishes or "next" is pressed. */
export function nextIndex(state: QueueState, opts: { userInitiated: boolean }): number | null {
  const { queue, index, repeat } = state;
  if (!queue.length) return null;
  if (repeat === 'one' && !opts.userInitiated) return index;
  if (index + 1 < queue.length) return index + 1;
  if (repeat === 'all' || (repeat === 'one' && opts.userInitiated)) return 0;
  return null;
}

/** "Previous": restart if more than 3 s in, else go back (wrapping with repeat all). */
export function prevIndex(state: QueueState, positionSec: number): number | 'restart' {
  if (positionSec > 3 || state.index <= 0) {
    if (state.index <= 0 && state.repeat === 'all' && positionSec <= 3 && state.queue.length > 1) return state.queue.length - 1;
    return 'restart';
  }
  return state.index - 1;
}

/** Updates `index` and consumes `priorityCount` when jumping/advancing to `targetIndex`. */
export function selectIndex(state: QueueState, targetIndex: number): QueueState {
  const prev = state.index;
  let priorityCount = state.priorityCount ?? 0;
  if (targetIndex > prev && priorityCount > 0) {
    const consumed = targetIndex - prev;
    priorityCount = Math.max(0, priorityCount - consumed);
  } else if (targetIndex < prev) {
    // Jumping backwards leaves upcoming priority items intact only if staying before them,
    // otherwise clear priority boundary to avoid confusion.
    priorityCount = 0;
  }
  return { ...state, index: targetIndex, priorityCount };
}

export function toggleShuffle(state: QueueState, rand?: () => number, shuffleFn?: ShuffleFn): QueueState {
  if (!state.queue.length) return { ...state, shuffle: !state.shuffle };
  const current = state.queue[state.index];
  const pc = state.priorityCount ?? 0;
  const priority = state.queue.slice(state.index + 1, state.index + 1 + pc);
  if (!state.shuffle) {
    const contextRest = state.queue.filter((_, i) => i !== state.index && (i <= state.index || i > state.index + pc));
    const rest = shuffleFn ? shuffleFn(contextRest, current) : shuffleArray(contextRest, rand);
    return {
      ...state,
      shuffle: true,
      originalQueue: state.queue.slice(),
      queue: [current, ...priority, ...rest],
      index: 0,
      priorityCount: priority.length,
    };
  }
  const original = state.originalQueue ?? state.queue;
  // Keep tracks added while shuffled (they're missing from originalQueue).
  const known = new Set(original.map((t) => t.id));
  const merged = [...original, ...state.queue.filter((t) => !known.has(t.id))];
  const idx = Math.max(0, merged.findIndex((t) => t.id === current?.id));
  return { ...state, shuffle: false, originalQueue: null, queue: merged, index: idx, priorityCount: 0 };
}

export function cycleRepeat(mode: RepeatMode): RepeatMode {
  return mode === 'off' ? 'all' : mode === 'all' ? 'one' : 'off';
}

/** Inserts tracks at the very front of the priority queue (plays immediately next). */
export function insertNext(state: QueueState, tracks: Track[]): QueueState {
  if (!tracks.length) return state;
  if (state.index < 0) return setQueue(state, tracks, 0);
  const q = state.queue.slice();
  q.splice(state.index + 1, 0, ...tracks);
  return {
    ...state,
    queue: q,
    priorityCount: (state.priorityCount ?? 0) + tracks.length,
    originalQueue: state.originalQueue ? [...state.originalQueue, ...tracks] : null,
  };
}

/**
 * Adds tracks to the end of the manual priority queue (FIFO), right before
 * the rest of the current playlist/album context.
 */
export function enqueue(state: QueueState, tracks: Track[]): QueueState {
  if (!tracks.length) return state;
  if (state.index < 0) return setQueue(state, tracks, 0);
  const pc = state.priorityCount ?? 0;
  const insertAt = Math.min(state.queue.length, state.index + 1 + pc);
  const q = state.queue.slice();
  q.splice(insertAt, 0, ...tracks);
  return {
    ...state,
    queue: q,
    priorityCount: pc + tracks.length,
    originalQueue: state.originalQueue ? [...state.originalQueue, ...tracks] : null,
  };
}

/** Appends tracks to the very end of the context queue (used by radio/autoplay). */
export function append(state: QueueState, tracks: Track[]): QueueState {
  if (!tracks.length) return state;
  if (state.index < 0) return setQueue(state, tracks, 0);
  return {
    ...state,
    queue: [...state.queue, ...tracks],
    originalQueue: state.originalQueue ? [...state.originalQueue, ...tracks] : null,
  };
}

/** Removes only the manually queued priority tracks, keeping context intact. */
export function clearPriority(state: QueueState): QueueState {
  const pc = state.priorityCount ?? 0;
  if (pc <= 0 || state.index < 0) return state;
  const q = state.queue.slice();
  const removed = q.splice(state.index + 1, pc);
  // Or turning shuffle off would bring the cleared songs back. Added copies sit at the end.
  let original = state.originalQueue;
  if (original) {
    original = original.slice();
    for (const track of removed) {
      const at = original.map((t) => t.id).lastIndexOf(track.id);
      if (at >= 0) original.splice(at, 1);
    }
  }
  return { ...state, queue: q, originalQueue: original, priorityCount: 0 };
}

export function removeAt(state: QueueState, at: number): QueueState {
  if (at < 0 || at >= state.queue.length || at === state.index) return state;
  const removed = state.queue[at];
  const q = state.queue.filter((_, i) => i !== at);
  const pc = state.priorityCount ?? 0;
  const inPriority = at > state.index && at <= state.index + pc;
  return {
    ...state,
    queue: q,
    index: at < state.index ? state.index - 1 : state.index,
    priorityCount: inPriority ? Math.max(0, pc - 1) : pc,
    originalQueue: state.originalQueue ? state.originalQueue.filter((t) => t.id !== removed.id) : null,
  };
}

export function move(state: QueueState, from: number, to: number): QueueState {
  if (from === to || from < 0 || to < 0 || from >= state.queue.length || to >= state.queue.length) return state;
  const q = state.queue.slice();
  const [item] = q.splice(from, 1);
  q.splice(to, 0, item);
  let index = state.index;
  if (from === state.index) index = to;
  else if (from < state.index && to >= state.index) index -= 1;
  else if (from > state.index && to <= state.index) index += 1;

  let pc = state.priorityCount ?? 0;
  const pEnd = state.index + pc;
  const fromInP = from > state.index && from <= pEnd;
  const toInP = to > state.index && to <= pEnd;
  if (fromInP && !toInP) pc = Math.max(0, pc - 1);
  else if (!fromInP && toInP && from > state.index) pc += 1;

  return { ...state, queue: q, index, priorityCount: pc };
}
