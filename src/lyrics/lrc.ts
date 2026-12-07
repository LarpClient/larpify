/** LRC parser supporting standard line sync and "enhanced LRC" word timing. */
export interface LyricWord { time: number; text: string }
export interface LyricLine { time: number; text: string; words?: LyricWord[] }

const TS = /\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g;
const WORD_TS = /<(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)>/g;

const toSec = (m: string, s: string) => Number(m) * 60 + Number(s.replace(':', '.'));

export function parseLrc(input: string): LyricLine[] {
  let offset = 0;
  const lines: LyricLine[] = [];
  for (const raw of input.split(/\r?\n/)) {
    const off = /^\[offset:\s*([+-]?\d+)\s*\]/i.exec(raw);
    if (off) {
      offset = Number(off[1]) / 1000;
      continue;
    }
    const stamps: number[] = [];
    let m: RegExpExecArray | null;
    TS.lastIndex = 0;
    let lastEnd = 0;
    while ((m = TS.exec(raw)) && m.index === lastEnd) {
      stamps.push(toSec(m[1], m[2]));
      lastEnd = TS.lastIndex;
    }
    if (!stamps.length) continue;
    const body = raw.slice(lastEnd);
    const words = parseWords(body);
    const text = body.replace(WORD_TS, '').replace(/\s+/g, ' ').trim();
    for (const t of stamps) {
      lines.push({
        time: Math.max(0, t - offset),
        text,
        words: words?.map((w) => ({ ...w, time: Math.max(0, w.time - offset) })),
      });
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}

function parseWords(body: string): LyricWord[] | undefined {
  WORD_TS.lastIndex = 0;
  if (!WORD_TS.test(body)) return undefined;
  WORD_TS.lastIndex = 0;
  const words: LyricWord[] = [];
  const parts = body.split(WORD_TS);
  // split with 2 capture groups → [pre, m, s, text, m, s, text, ...]
  for (let i = 1; i + 2 < parts.length + 1; i += 3) {
    const text = (parts[i + 2] ?? '').replace(/\s+$/, ' ');
    if (text.trim()) words.push({ time: toSec(parts[i], parts[i + 1]), text });
  }
  return words.length ? words : undefined;
}

/** Binary search: index of the active line for `time` (−1 before the first). */
export function activeLineIndex(lines: LyricLine[], time: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= time) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}
