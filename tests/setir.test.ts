import { describe, expect, it } from 'vitest';
import { rampSteer, yawRate } from '../src/games/piksel/apex/steer';

/** Waktu (detik) dari `dari` sampai `target` dengan langkah 1 ms. */
function lama(dari: number, target: number): number {
  let s = dari, t = 0;
  while (s !== target && t < 2) { s = rampSteer(s, target, 0.001); t += 0.001; }
  return t;
}

describe('setir ala SuperTuxKart', () => {
  it('belok penuh 0,225 detik, kembali lurus 0,1 detik', () => {
    expect(lama(0, 1)).toBeCloseTo(0.225, 2);
    expect(lama(0, -1)).toBeCloseTo(0.225, 2);
    expect(lama(1, 0)).toBeCloseTo(0.1, 2);
  });
  it('laju putar mengikuti radius kart medium', () => {
    const fwd = (mps: number) => (mps * 82) / 25;
    expect(yawRate(0)).toBe(0);
    expect(yawRate(fwd(10))).toBeCloseTo(10 / 8.625, 3);
    expect(yawRate(fwd(25))).toBeCloseTo(25 / 17.25, 3);
    expect(yawRate(fwd(45))).toBeCloseTo(45 / 34.5, 3);
  });
});
