/** Draws the equalizer: liquid layers that move with the song, under the curve you drag. */
import { eqSpectrum } from './youtubeEq';

export const RANGE = 12;
const POINTS = 56;
const SIDE = 26;
const TOP = 30;
/** The lower part of the picture belongs to the waves alone. */
const BOTTOM = 56;

export const bandX = (i: number, bands: number, width: number) => SIDE + (i / (bands - 1)) * (width - 2 * SIDE);
export const gainY = (gain: number, height: number) => TOP + ((RANGE - gain) / (2 * RANGE)) * (height - TOP - BOTTOM);
export const yGain = (y: number, height: number) => RANGE - ((y - TOP) / (height - TOP - BOTTOM)) * 2 * RANGE;
export const bandAt = (x: number, bands: number, width: number) =>
  Math.max(0, Math.min(bands - 1, Math.round(((x - SIDE) / (width - 2 * SIDE)) * (bands - 1))));

interface Mote { x: number; y: number; speed: number; size: number; drift: number }

export interface Scene {
  /** Three copies of the spectrum, each slower than the one before: that lag makes it flow. */
  layers: number[][];
  curve: number[];
  motes: Mote[];
  bass: number;
  live: boolean;
  data: Uint8Array<ArrayBuffer>;
  /** Gradients are built once per size and theme, not once per frame. */
  paints: { key: string; fills: CanvasGradient[]; line: CanvasGradient; under: CanvasGradient } | null;
}

export const newScene = (): Scene => ({
  layers: [0, 1, 2].map(() => new Array(POINTS).fill(0)),
  curve: [],
  motes: Array.from({ length: 46 }, () => ({ x: Math.random(), y: Math.random(), speed: 0.0006 + Math.random() * 0.0016, size: 0.6 + Math.random() * 1.8, drift: Math.random() * 6 })),
  bass: 0,
  live: false,
  data: new Uint8Array(2048),
  paints: null,
});

/** Levels 0..1: from the sound when we can read it, otherwise a made-up rhythm. */
export function levels(scene: Scene, time: number, playing: boolean): number[] {
  const analyser = eqSpectrum();
  if (analyser) {
    analyser.getByteFrequencyData(scene.data);
    const hzPerBin = analyser.context.sampleRate / analyser.fftSize;
    const found = Array.from({ length: POINTS }, (_, i) => {
      // Spaced like hearing: as much room for 40-80 Hz as for 4-8 kHz.
      const from = Math.floor((30 * 500 ** (i / POINTS)) / hzPerBin);
      const to = Math.max(from + 1, Math.floor((30 * 500 ** ((i + 1) / POINTS)) / hzPerBin));
      let peak = 0;
      for (let b = from; b < to && b < scene.data.length; b++) peak = Math.max(peak, scene.data[b]!);
      return (peak / 255) ** 1.8;
    });
    scene.live = found.some((v) => v > 0.01);
    if (scene.live) return found;
  }
  scene.live = false;
  const t = time / 1000;
  const kick = playing ? Math.exp(-((t * 2) % 1) * 5) : 0;
  const size = playing ? 1 : 0.28;
  return Array.from({ length: POINTS }, (_, i) => {
    const x = i / POINTS;
    const wave = 0.5 + 0.5 * Math.sin(t * 2.1 + i * 0.42) * Math.sin(t * 1.2 - i * 0.17);
    return size * (0.08 + wave * (0.46 - x * 0.2) + kick * Math.max(0, 1 - x * 3.5) * 0.45);
  });
}

/** The theme accent and two neighbours of it, as `h s% l%` for hsl(). */
export function palette(css: string): [number, number, number] {
  const parts = css.match(/[\d.]+/g)?.map(Number) ?? [137, 189, 248];
  // color(srgb r g b) gives fractions, rgb() gives 0-255.
  const scale = css.startsWith('color(') ? 1 : 255;
  const [r = 0, g = 0, b = 0] = parts.map((v) => v / scale);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h = d === 0 ? 210 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const hue = d === 0 ? 210 : h * 60;
  return [hue, (hue + 48) % 360, (hue + 312) % 360];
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

export interface Frame {
  width: number;
  height: number;
  time: number;
  gains: number[];
  enabled: boolean;
  playing: boolean;
  held: number | null;
  hover: number | null;
  accent: string;
  /** Text colour of the theme, so the picture works on light ones too. */
  ink: string;
  still: boolean;
}

function paintsFor(ctx: CanvasRenderingContext2D, scene: Scene, f: Frame, hues: number[]) {
  const key = `${f.width}x${f.height}:${f.accent}:${f.ink}`;
  if (scene.paints?.key === key) return scene.paints;
  const { width, height } = f;
  const fills = [0, 1, 2].map((k) => {
    const fill = ctx.createLinearGradient(0, height * 0.25, width * 0.25, height);
    fill.addColorStop(0, `hsla(${hues[k]}, 92%, 64%, ${[0.62, 0.4, 0.28][k]})`);
    fill.addColorStop(1, `hsla(${(hues[k]! + 30) % 360}, 85%, 50%, 0)`);
    return fill;
  });
  const line = ctx.createLinearGradient(0, 0, width, 0);
  line.addColorStop(0, `hsl(${hues[2]}, 95%, 68%)`);
  line.addColorStop(0.5, f.ink);
  line.addColorStop(1, `hsl(${hues[1]}, 95%, 68%)`);
  const under = ctx.createLinearGradient(0, TOP, 0, height);
  under.addColorStop(0, `hsla(${hues[0]}, 95%, 65%, 0.3)`);
  under.addColorStop(1, `hsla(${hues[0]}, 95%, 65%, 0)`);
  return (scene.paints = { key, fills, line, under });
}

export function drawScene(ctx: CanvasRenderingContext2D, scene: Scene, f: Frame): void {
  const { width, height, time } = f;
  const hues = palette(f.accent);
  const paints = paintsFor(ctx, scene, f, hues);
  ctx.clearRect(0, 0, width, height);

  const next = levels(scene, time, f.playing && !f.still);
  const bass = next.slice(0, 7).reduce((a, b) => a + b, 0) / 7;
  scene.bass += (bass - scene.bass) * 0.3;

  // Liquid layers, back to front.
  ctx.globalCompositeOperation = 'lighter';
  [2, 1, 0].forEach((k) => {
    const layer = scene.layers[k]!;
    const rise = [0.5, 0.2, 0.08][k]!;
    const fall = [0.14, 0.07, 0.035][k]!;
    for (let i = 0; i < POINTS; i++) {
      // Blend with the neighbours so the surface stays round.
      const value = (next[i - 1] ?? next[i]!) * 0.25 + next[i]! * 0.5 + (next[i + 1] ?? next[i]!) * 0.25;
      layer[i]! += (value - layer[i]!) * (value > layer[i]! ? rise : fall);
    }
    const reach = height * [0.7, 0.84, 0.96][k]!;
    const points = layer.map((v, i) => {
      const sway = f.still ? 0 : Math.sin(time / (900 + k * 400) + i * 0.3 + k * 2) * 4 * (k + 1);
      return [(i / (POINTS - 1)) * width, height - 6 - v * reach - sway - k * 3] as const;
    });
    const path = new Path2D();
    path.moveTo(0, height);
    path.lineTo(points[0]![0], points[0]![1]);
    smooth(path, points);
    path.lineTo(width, height);
    path.closePath();
    ctx.fillStyle = paints.fills[k]!;
    ctx.fill(path);
    const crest = new Path2D();
    crest.moveTo(points[0]![0], points[0]![1]);
    smooth(crest, points);
    ctx.strokeStyle = `hsla(${hues[k]}, 100%, 78%, ${[0.7, 0.3, 0.18][k]})`;
    ctx.lineWidth = k === 0 ? 1.5 : 1;
    ctx.stroke(crest);
  });

  // Dust rising through the light, faster when the bass hits.
  for (const m of scene.motes) {
    if (!f.still) m.y -= m.speed * (f.playing ? 1 + scene.bass * 7 : 0.4);
    if (m.y < 0) {
      m.y = 1;
      m.x = Math.random();
    }
    const x = m.x * width + Math.sin(time / 1400 + m.drift) * 10;
    ctx.fillStyle = f.ink;
    ctx.globalAlpha = Math.min(1, 0.08 + m.y * 0.22 + scene.bass * 0.2);
    ctx.beginPath();
    ctx.arc(x, m.y * height, m.size * (1 + scene.bass * 0.6), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';

  // The curve glides to a new preset instead of jumping.
  const target = f.enabled ? f.gains : f.gains.map(() => 0);
  if (scene.curve.length !== target.length) scene.curve = target.slice();
  scene.curve = scene.curve.map((g, i) => (f.still || f.held === i ? target[i]! : g + (target[i]! - g) * 0.18));
  const points = scene.curve.map((g, i) => [bandX(i, target.length, width), gainY(g, height)] as const);

  // A thread from every handle down into the waves.
  ctx.strokeStyle = f.ink;
  ctx.lineWidth = 1;
  points.forEach(([x, y], i) => {
    ctx.globalAlpha = f.enabled && (i === f.held || i === f.hover) ? 0.4 : 0.09;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, height - BOTTOM + 20);
    ctx.stroke();
  });
  ctx.globalAlpha = 1;

  const line = new Path2D();
  line.moveTo(0, points[0]![1]);
  line.lineTo(points[0]![0], points[0]![1]);
  smooth(line, points);
  line.lineTo(width, points[points.length - 1]![1]);
  if (f.enabled) {
    const area = new Path2D(line);
    area.lineTo(width, height);
    area.lineTo(0, height);
    area.closePath();
    ctx.fillStyle = paints.under;
    ctx.fill(area);
  }
  ctx.lineCap = 'round';
  ctx.strokeStyle = f.enabled ? paints.line : f.ink;
  // The glow is the same line drawn wide and faint: far cheaper than a blurred shadow.
  for (const [size, alpha] of f.enabled ? [[18 + scene.bass * 14, 0.07], [10, 0.16], [3.5, 1]] as const : [[2.5, 0.35]] as const) {
    ctx.lineWidth = size;
    ctx.globalAlpha = alpha;
    ctx.stroke(line);
  }
  ctx.globalAlpha = 1;

  points.forEach(([x, y], i) => {
    const near = f.enabled && (i === f.held || i === f.hover);
    const r = i === f.held ? 12 : near ? 11 : 8;
    if (near) {
      // A ripple around the handle in use.
      const wave = (time / 900) % 1;
      ctx.strokeStyle = f.ink;
      ctx.globalAlpha = 0.55 * (1 - wave);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, r + wave * 18, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.arc(x, y + 3, r + 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = f.enabled ? '#fff' : '#8b9096';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = f.enabled ? `hsl(${hues[0]}, 90%, 58%)` : '#5c6066';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.42, 0, Math.PI * 2);
    ctx.fill();
  });
}
