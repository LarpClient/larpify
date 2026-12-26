/**
 * The app's side of the YouTube equalizer. The filtering happens inside the player's own frame
 * (src-tauri/src/yt_eq.js); from here go the sliders, and back comes the sound for the picture.
 */
import { eqAnalyser, eqGainsFor, eqWanted } from './audioFx';
import { isTauri, isWindows } from './platform';
import { useSettings } from '@/stores/settings';

/** Only the Windows build adds the script to the player (see lib.rs). */
export const eqInYouTube = (): boolean => isTauri() && isWindows() && eqWanted();

const players = (): HTMLIFrameElement[] =>
  Array.from(document.querySelectorAll<HTMLIFrameElement>('iframe[src*="youtube.com/embed"], iframe[src*="youtube-nocookie.com/embed"]'));

const post = (frame: HTMLIFrameElement, message: unknown) => frame.contentWindow?.postMessage(message, new URL(frame.src).origin);

export function syncYouTubeEq(): void {
  if (!isTauri() || !isWindows()) return;
  const larpifyEq = { on: eqWanted(), gains: eqGainsFor(useSettings.getState().eqGains) };
  for (const frame of players()) post(frame, { larpifyEq });
}

const fromPlayer = {
  bins: new Uint8Array(2048) as Uint8Array,
  fftSize: 4096,
  context: { sampleRate: 48_000 },
  at: 0,
  /** Hands over the last picture received and asks for the next one. */
  getByteFrequencyData(out: Uint8Array): void {
    // A player without the equalizer does not answer: an old picture must not stay on screen.
    if (performance.now() - this.at > 500) this.bins.fill(0);
    out.set(this.bins.subarray(0, out.length));
    for (const frame of players()) post(frame, { larpifyEqPull: true });
  },
};

/** What is coming out of the equalizer, wherever the song is playing. */
export function eqSpectrum(): Pick<AnalyserNode, 'fftSize' | 'getByteFrequencyData'> & { context: { sampleRate: number } } | null {
  // The player is removed when another source takes over, so its presence says who is playing.
  return isTauri() && isWindows() && players().length ? fromPlayer : eqAnalyser();
}

if (typeof window !== 'undefined') {
  window.addEventListener('message', (event) => {
    const data = event.data as { larpifyEqHello?: boolean; larpifyEqSpectrum?: Uint8Array; sampleRate?: number } | null;
    if (!data || !players().some((frame) => frame.contentWindow === event.source)) return;
    if (data.larpifyEqHello) syncYouTubeEq();
    else if (data.larpifyEqSpectrum instanceof Uint8Array) {
      fromPlayer.bins = data.larpifyEqSpectrum;
      fromPlayer.at = performance.now();
      fromPlayer.context.sampleRate = data.sampleRate || 48_000;
    }
  });
  useSettings.subscribe((s, prev) => {
    if (s.eqGains !== prev.eqGains || s.eqEnabled !== prev.eqEnabled) syncYouTubeEq();
  });
}
