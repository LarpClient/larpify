/** Smooth changes between songs: an overlap where two can play at once, a volume dip elsewhere. */

export interface FadeHost {
  /** False while paused, repeating one song, at the end of the queue and so on. */
  mayFade: () => boolean;
  position: () => number;
  duration: () => number;
  /** Whether the current engine can keep playing while the next song starts. */
  canOverlap: () => boolean;
  /** Starts the next song over the end of this one. */
  overlap: (seconds: number) => void;
  /** Scales the chosen volume, 0 to 1. */
  setGain: (factor: number) => void;
}

export function createCrossfader(host: FadeHost) {
  let watch: number | null = null;
  let rise: number | null = null;
  let dipped = false;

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
    if (!host.mayFade() || left > seconds + 5) {
      stopWatching();
      if (dipped && left > seconds + 5) {
        dipped = false;
        host.setGain(1);
      }
      return;
    }
    if (left > seconds) return;
    if (host.canOverlap()) {
      stopWatching();
      host.overlap(seconds);
    } else {
      dipped = true;
      stopRising();
      host.setGain(Math.max(0, left / seconds));
    }
  };

  return {
    /** Called by the playback clock; takes over with a finer timer near the end. */
    tick(seconds: number): void {
      const duration = host.duration();
      if (seconds <= 0 || watch !== null || duration < seconds * 3 || !host.mayFade()) return;
      // The hidden window ticks only every 3 s, hence the generous margin.
      if (duration - host.position() > seconds + 4) return;
      watch = window.setInterval(() => step(seconds), 100);
    },
    /** A song started: bring the volume back up if the last one was faded out. */
    started(seconds: number): void {
      if (!dipped) return;
      dipped = false;
      stopWatching();
      const began = performance.now();
      const length = Math.max(0.5, Math.min(seconds, 4)) * 1000;
      host.setGain(0);
      rise = window.setInterval(() => {
        const factor = Math.min(1, (performance.now() - began) / length);
        host.setGain(factor);
        if (factor >= 1) stopRising();
      }, 100);
    },
  };
}
