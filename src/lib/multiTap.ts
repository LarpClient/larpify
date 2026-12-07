export interface MultiTapOptions {
  /** Max time window between consecutive taps in milliseconds. Default: 300ms. */
  delayMs?: number;
  /** Fired on 1x tap (e.g. Play / Pause). */
  onSingle: () => void;
  /** Fired on 2x tap (e.g. Next / Skip). */
  onDouble: () => void;
  /** Fired on 3x tap (e.g. Previous track). */
  onTriple?: () => void;
}

export interface MultiTapHandler {
  tap: () => void;
  reset: () => void;
}

/**
 * Distinguishes single, double, and triple taps on a single media button
 * (like SteelSeries Apex multimedia key or headset inline button).
 */
export function createMultiTapHandler({
  delayMs = 300,
  onSingle,
  onDouble,
  onTriple,
}: MultiTapOptions): MultiTapHandler {
  let count = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clear = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const reset = () => {
    clear();
    count = 0;
  };

  const flush = () => {
    const n = count;
    reset();
    if (n === 1) onSingle();
    else if (n === 2) onDouble();
    else if (n >= 3) (onTriple ?? onDouble)();
  };

  const tap = () => {
    count += 1;
    clear();
    if (count >= 3 && onTriple) {
      reset();
      onTriple();
      return;
    }
    if (count >= 2 && !onTriple) {
      reset();
      onDouble();
      return;
    }
    timer = setTimeout(flush, delayMs);
  };

  return { tap, reset };
}
