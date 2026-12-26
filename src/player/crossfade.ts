/** Smooth changes between songs: an overlap where two can play at once, a volume dip elsewhere. */

export interface FadeHost {
  /** False while paused, repeating one song, at the end of the queue and so on. */
  mayFade: () => boolean;
  position: () => number;
  duration: () => number;
  /** Whether the current engine can keep playing while the next song starts. */
  canOverlap: () => boolean;
  /** Gets the next song ready a while before it is needed. */
  prepare: () => void;
  /** Starts the next song over the end of this one. */
  overlap: (seconds: number) => void;
  /** Goes on to the next song, cutting the faded-out tail. */
  advance: () => void;
  /** Scales the chosen volume, 0 to 1. */
  setGain: (factor: number) => void;
}

/** Starting the next song takes a moment; the overlap begins that much earlier. */
const LEAD = 1;
/** Where the volume is all but gone and the end of a song is usually silence. */
const TAIL = 0.6;

export function createCrossfader(host: FadeHost) {
  let watch: number | null = null;
  let rise: number | null = null;
  let dipped = false;
  let prepared = false;

  const stopWatching = () => {
    if (watch !== null) window.clearInterval(watch);
    watch = null;
  };
  const stopRising = () => {
    if (rise !== null) window.clearInterval(rise);
    rise = null;
  };

  const step = (seconds: number) => {
    const left = host.duration() - host.position();
    const far = left > seconds + 14;
    if (!host.mayFade() || far) {
      stopWatching();
      if (dipped && far) {
        dipped = false;
        host.setGain(1);
      }
      return;
    }
    if (!prepared) {
      prepared = true;
      host.prepare();
    }
    if (host.canOverlap()) {
      if (left > seconds + LEAD) return;
      stopWatching();
      host.overlap(seconds);
      return;
    }
    if (left > seconds) return;
    dipped = true;
    stopRising();
    if (left <= TAIL) {
      stopWatching();
      host.setGain(0);
      host.advance();
      return;
    }
    // Equal-power curve: it holds the loudness longer and then falls away, unlike a straight line.
    host.setGain(Math.sin(((left - TAIL) / (seconds - TAIL)) * (Math.PI / 2)));
  };

  return {
    /** Called by the playback clock; takes over with a finer timer near the end. */
    tick(seconds: number): void {
      const duration = host.duration();
      if (seconds <= 0 || watch !== null || duration < seconds * 3 || !host.mayFade()) return;
      // The hidden window ticks only every 3 s, hence the generous margin.
      if (duration - host.position() > seconds + 14) return;
      prepared = false;
      watch = window.setInterval(() => step(seconds), 50);
    },
    /** The song is being changed by hand: let the next one rise instead of jumping in. */
    arm(): void {
      stopWatching();
      dipped = true;
    },
    /** A song started: bring the volume back up if the last one was faded out. */
    started(seconds: number): void {
      if (!dipped || seconds <= 0) return;
      dipped = false;
      stopWatching();
      stopRising();
      const began = performance.now();
      const length = Math.max(1, Math.min(seconds, 6)) * 1000;
      host.setGain(0);
      rise = window.setInterval(() => {
        const factor = Math.min(1, (performance.now() - began) / length);
        host.setGain(Math.sin((factor * Math.PI) / 2));
        if (factor >= 1) stopRising();
      }, 50);
    },
  };
}
