/**
 * Equalizer and fade-outs for the engines that play through `<audio>` (SoundCloud,
 * Bandcamp, files). Spotify and the YouTube frame give no access to their sound.
 */
import { isAndroid, isIos } from '@/lib/platform';
import { useSettings } from '@/stores/settings';

export const EQ_BANDS = [60, 230, 910, 3600, 14000];
export const EQ_PRESETS = {
  flat: [0, 0, 0, 0, 0],
  bass: [6, 4, 0, 0, 0],
  vocal: [-2, -1, 3, 3, 0],
  treble: [0, 0, 0, 3, 5],
} as const;

/** Phones suspend Web Audio in the background, which would silence the music. */
export const eqSupported = (): boolean => !isIos() && !isAndroid() && typeof AudioContext !== 'undefined';
export const eqWanted = (): boolean => eqSupported() && useSettings.getState().eqEnabled;

let ctx: AudioContext | null = null;
let filters: BiquadFilterNode[] = [];
const routed = new WeakSet<HTMLAudioElement>();

export const isRouted = (el: HTMLAudioElement): boolean => routed.has(el);

function applyGains(): void {
  const { eqEnabled, eqGains } = useSettings.getState();
  filters.forEach((f, i) => { f.gain.value = eqEnabled ? (eqGains[i] ?? 0) : 0; });
}
useSettings.subscribe((s, prev) => {
  if (s.eqGains !== prev.eqGains || s.eqEnabled !== prev.eqEnabled) applyGains();
});

function chain(context: AudioContext): BiquadFilterNode[] {
  const nodes = EQ_BANDS.map((frequency, i) => {
    const node = context.createBiquadFilter();
    node.type = i === 0 ? 'lowshelf' : i === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking';
    node.frequency.value = frequency;
    node.Q.value = 1;
    return node;
  });
  nodes.forEach((node, i) => node.connect(nodes[i + 1] ?? context.destination));
  return nodes;
}

/** Web Audio plays silence for media from a server that does not allow cross-origin reading. */
async function readable(url: string): Promise<boolean> {
  if (url.startsWith('blob:') || url.startsWith('asset:') || url.includes('asset.localhost')) return true;
  const controller = new AbortController();
  try {
    const res = await fetch(url, { signal: controller.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    controller.abort();
  }
}

/** Call on a new element before giving it `url`. Leaves it alone when the sound cannot be processed. */
export async function routeThroughEq(el: HTMLAudioElement, url: string): Promise<void> {
  if (!eqWanted() || routed.has(el) || !(await readable(url))) return;
  try {
    if (!ctx) {
      ctx = new AudioContext();
      filters = chain(ctx);
      applyGains();
    }
    void ctx.resume();
    el.crossOrigin = 'anonymous';
    ctx.createMediaElementSource(el).connect(filters[0]!);
    routed.add(el);
  } catch {
    // Without the equalizer the song still plays.
  }
}

const fades = new Set<() => void>();

/** Lets an element that is still playing die away, then empties it. */
export function fadeAway(el: HTMLAudioElement, seconds: number, after?: () => void): void {
  const from = el.volume;
  const started = performance.now();
  const stop = () => {
    window.clearInterval(timer);
    fades.delete(stop);
    el.pause();
    el.removeAttribute('src');
    el.load();
    after?.();
  };
  const timer = window.setInterval(() => {
    const left = 1 - (performance.now() - started) / (seconds * 1000);
    if (left <= 0 || el.ended) stop();
    else el.volume = from * left;
  }, 100);
  fades.add(stop);
}

/** Silences whatever is still dying away: pause has to mean silence. */
export function stopFades(): void {
  for (const stop of [...fades]) stop();
}
