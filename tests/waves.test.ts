import { describe, expect, it } from 'vitest';
import { bandAt, beatLevels, gainAt, gainY, hueOf, RANGE, yGain, type Shape } from '../src/lib/waves';

const shape: Shape = { mid: 0.5, span: 0.2, reach: 1 };

describe('wave equalizer', () => {
  it('reads back the gain it draws', () => {
    for (const gain of [-12, -5, 0, 7, 12]) expect(yGain(gainY(gain, 400, shape), 400, shape)).toBeCloseTo(gain);
  });

  it('keeps a pull past the edge within the equalizer', () => {
    expect(yGain(-500, 400, shape)).toBe(RANGE);
    expect(yGain(900, 400, shape)).toBe(-RANGE);
  });

  it('gives the ten bands the whole width', () => {
    expect(bandAt(0, 900)).toBe(0);
    expect(bandAt(300, 900)).toBe(3);
    expect(bandAt(900, 900)).toBe(9);
    expect(bandAt(-20, 900)).toBe(0);
  });

  it('runs smoothly from one band to the next', () => {
    const gains = [0, 9, 0, 0, 0, 0, 0, 0, 0, -6];
    expect(gainAt(gains, 0)).toBe(0);
    expect(gainAt(gains, 1 / 9)).toBeCloseTo(9);
    expect(gainAt(gains, 0.5 / 9)).toBeCloseTo(4.5);
    expect(gainAt(gains, 1)).toBeCloseTo(-6);
  });

  it('makes up a song that moves and stays in the picture', () => {
    const at = [0, 310, 650, 1900].map((time) => beatLevels(time, 56));
    for (const levels of at) {
      expect(levels).toHaveLength(56);
      for (const v of levels) expect(v >= 0 && v <= 1.1).toBe(true);
    }
    // The bass jumps with the kick and settles after it.
    expect(at[0]![3]).toBeGreaterThan(at[1]![3]!);
  });

  it('takes the colour of a cover, and none from a grey one', () => {
    expect(hueOf('#ff0000')).toBe(0);
    expect(hueOf('#00ff00')).toBe(120);
    expect(hueOf('#0000ff')).toBe(240);
    expect(hueOf('#777777')).toBeNull();
    expect(hueOf('not a colour')).toBeNull();
  });
});
