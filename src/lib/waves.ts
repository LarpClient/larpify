/** The equalizer as a sea: three waves that ride the curve you set and jump with the song. */
import { levels, newScene, type Scene } from './eqVisual';

export const RANGE = 12;
const BANDS = 10;
/** The colour of the waves when the cover has none of its own. */
export const DEFAULT_HUE = 280;

/** Where the curve sits in the picture, all as fractions of its height. */
export interface Shape {
  /** Height of 0 dB from the top. */
  mid: number;
  /** How far 12 dB moves a wave. */
  span: number;
  /** How high the song throws them. */
  reach: number;
}

/** The band under the pointer and the one being pulled. */
export interface Pointer { hover: number | null; held: number | null }

export const bandAt = (x: number, width: number) => Math.max(0, Math.min(BANDS - 1, Math.round((x / width) * (BANDS - 1))));
export const gainY = (gain: number, height: number, shape: Shape) => height * shape.mid - (gain / RANGE) * height * shape.span;
export const yGain = (y: number, height: number, shape: Shape) =>
  Math.max(-RANGE, Math.min(RANGE, ((height * shape.mid - y) / (height * shape.span)) * RANGE));

/** The gain anywhere between two bands; `p` runs from 0 (bass) to 1 (treble). */
export function gainAt(gains: readonly number[], p: number): number {
  const i = Math.max(0, Math.min(gains.length - 1, p * (gains.length - 1)));
  const k = Math.min(gains.length - 2, Math.floor(i));
  return gains[k]! + (gains[k + 1]! - gains[k]!) * (i - k);
}

/** A hue for the waves out of a cover's colour; null for greys, which have none. */
export function hueOf(hex: string): number | null {
  const found = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!found) return null;
  const [r, g, b] = [found[1]!, found[2]!, found[3]!].map((v) => parseInt(v, 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (max === 0 || d / max < 0.18) return null;
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return h * 60;
}

const env = (beat: number, hits: readonly number[], decay: number) => Math.max(...hits.map((h) => Math.exp(-((beat % 4 - h + 4) % 4) * decay)));
const bump = (p: number, centre: number, width: number) => Math.exp(-(((p - centre) / width) ** 2));

/**
 * A made-up song for when the sound cannot be read (Spotify without the equalizer, phones):
 * a kick in the bass, a snare in the middle, hats on top and a melody drifting over them.
 */
export function beatLevels(time: number, points: number): number[] {
  const t = time / 1000;
  const beat = (t * 96) / 60;
  const kick = env(beat, [0, 1.75, 2.5], 4.5);
  const snare = env(beat, [1, 3], 4);
  const hat = env(beat, [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5], 6);
  return Array.from({ length: points }, (_, i) => {
    const p = i / (points - 1);
    const swirl = 0.5 + 0.5 * Math.sin(p * 21 + t * 2.9) * Math.sin(p * 9 - t * 1.7);
    const fine = 0.5 + 0.5 * Math.sin(p * 57 - t * 6.1) * Math.sin(p * 31 + t * 4.3);
    const v = 0.08 + 0.3 * swirl + 0.14 * fine + 0.52 * kick * bump(p, 0.07, 0.17) + 0.42 * snare * bump(p, 0.46, 0.2) + 0.32 * hat * bump(p, 0.82, 0.18);
    return Math.min(1.1, v * (1 - 0.14 * p));
  });
}

interface Mote { x: number; y: number; speed: number; size: number; drift: number }

export interface Sea {
  /** Three copies of the spectrum, each slower than the one before: that lag makes it flow. */
  layers: number[][];
  gains: number[];
  hue: number;
  bass: number;
  motes: Mote[];
  /** Reads the sound, or makes up a rhythm when it cannot. */
  sound: Scene;
}

export const newSea = (hue = DEFAULT_HUE): Sea => ({
  layers: [[], [], []],
  gains: new Array(BANDS).fill(0),
  hue,
  bass: 0,
  motes: Array.from({ length: 40 }, () => ({ x: Math.random(), y: Math.random(), speed: 0.0006 + Math.random() * 0.0016, size: 0.6 + Math.random() * 1.8, drift: Math.random() * 6 })),
  sound: newScene(),
});

export interface SeaFrame {
  width: number;
  height: number;
  time: number;
  shape: Shape;
  gains: readonly number[];
  enabled: boolean;
  playing: boolean;
  hue: number;
  pointer: Pointer;
  still: boolean;
}

function smooth(path: Path2D, points: ReadonlyArray<readonly [number, number]>): void {
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[i + 2] ?? p2;
    path.bezierCurveTo(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]);
  }
}

export function drawSea(ctx: CanvasRenderingContext2D, sea: Sea, f: SeaFrame): void {
  const { width, height, time, shape, pointer } = f;
  ctx.clearRect(0, 0, width, height);

  // A new cover turns the colour the short way round the wheel, not at once.
  const turn = ((f.hue - sea.hue + 540) % 360) - 180;
  sea.hue = (sea.hue + (f.still ? turn : turn * 0.04) + 360) % 360;

  // A new preset glides in; the band in your hand follows at once.
  sea.gains = sea.gains.map((gain, i) => {
    const target = f.enabled ? (f.gains[i] ?? 0) : 0;
    return f.still || pointer.held === i ? target : gain + (target - gain) * 0.18;
  });

  const moving = f.playing && !f.still;
  let heard = levels(sea.sound, time, moving);
  if (moving && !sea.sound.live) heard = beatLevels(time, heard.length);
  const bass = heard.slice(0, 7).reduce((a, b) => a + b, 0) / 7;
  sea.bass += (bass - sea.bass) * 0.3;

  // Bass, middle, treble.
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.lineWidth = 1;
  for (const third of [1 / 3, 2 / 3]) {
    ctx.beginPath();
    ctx.moveTo(width * third, gainY(RANGE, height, shape));
    ctx.lineTo(width * third, height);
    ctx.stroke();
  }

  for (let k = 2; k >= 0; k--) {
    const layer = sea.layers[k]!;
    if (layer.length !== heard.length) layer.splice(0, layer.length, ...heard);
    const rise = [0.42, 0.2, 0.1][k]!;
    const fall = [0.13, 0.065, 0.035][k]!;
    for (let i = 0; i < heard.length; i++) {
      // Blend with the neighbours so the surface stays round.
      const value = (heard[i - 1] ?? heard[i]!) * 0.25 + heard[i]! * 0.5 + (heard[i + 1] ?? heard[i]!) * 0.25;
      layer[i]! += (value - layer[i]!) * (value > layer[i]! ? rise : fall);
    }
    const amp = height * shape.reach * [0.42, 0.52, 0.62][k]!;
    const points = layer.map((v, i) => {
      const p = i / (layer.length - 1);
      const sway = f.still ? 0 : Math.sin((time / 1000) * (1.8 - k * 0.3) + i * 0.3 + k * 2) * (4 + k * 3);
      return [p * width, gainY(gainAt(sea.gains, p), height, shape) - (v - 0.42) * amp - k * 15 - sway] as const;
    });
    const crest = new Path2D();
    crest.moveTo(points[0]![0], points[0]![1]);
    smooth(crest, points);
    const area = new Path2D(crest);
    area.lineTo(width, height);
    area.lineTo(0, height);
    area.closePath();

    const hue = (sea.hue - k * 24 + 360) % 360;
    // Yellows and greens turn muddy when darkened, so they are lifted a little.
    const lift = 9 * Math.max(0, 1 - Math.abs(hue - 70) / 50);
    const fill = ctx.createLinearGradient(0, height * (shape.mid - 0.22), 0, height);
    fill.addColorStop(0, `hsla(${hue}, 80%, ${56 + lift}%, ${[0.78, 0.42, 0.3][k]})`);
    fill.addColorStop(0.55, `hsla(${hue}, 76%, ${40 + lift}%, ${[0.5, 0.22, 0.16][k]})`);
    fill.addColorStop(1, `hsla(${hue}, 72%, 22%, 0.1)`);
    ctx.fillStyle = fill;
    ctx.fill(area);
    ctx.strokeStyle = `hsla(${(hue + 20) % 360}, 100%, 80%, ${[0.95, 0.55, 0.35][k]})`;
    ctx.lineWidth = k ? 1.5 : 2.5;
    ctx.stroke(crest);
  }

  // Dust rising through the light, faster when the bass hits.
  ctx.fillStyle = '#fff';
  for (const m of sea.motes) {
    if (!f.still) m.y -= m.speed * (f.playing ? 1 + sea.bass * 7 : 0.4);
    if (m.y < 0) {
      m.y = 1;
      m.x = Math.random();
    }
    ctx.globalAlpha = Math.min(1, 0.08 + m.y * 0.22 + sea.bass * 0.2);
    ctx.beginPath();
    ctx.arc(m.x * width + Math.sin(time / 1400 + m.drift) * 10, m.y * height, m.size * (1 + sea.bass * 0.6), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // The setting itself, as a thread of light and only while the wave is being touched.
  const band = pointer.held ?? pointer.hover;
  if (band === null) return;
  const points = sea.gains.map((gain, i) => [(i / (BANDS - 1)) * width, gainY(gain, height, shape)] as const);
  const x = points[band]![0];
  const beam = ctx.createLinearGradient(x - 46, 0, x + 46, 0);
  beam.addColorStop(0, 'rgba(255,255,255,0)');
  beam.addColorStop(0.5, 'rgba(255,255,255,0.14)');
  beam.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = beam;
  const top = gainY(RANGE, height, shape) - 24;
  ctx.fillRect(x - 46, top, 92, height - top);
  const line = new Path2D();
  line.moveTo(points[0]![0], points[0]![1]);
  smooth(line, points);
  ctx.strokeStyle = '#fff';
  ctx.lineCap = 'round';
  for (const [size, alpha] of [[22, 0.1], [10, 0.22], [3, 1]] as const) {
    ctx.lineWidth = size;
    ctx.globalAlpha = alpha;
    ctx.stroke(line);
  }
  ctx.globalAlpha = 1;
}
