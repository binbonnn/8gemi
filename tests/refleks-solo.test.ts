import { describe, expect, it } from 'vitest';
import { calibrationOffset, dailyKey, dailyType, marathonDelay, marathonType, nextCombo, summarizeUji } from '../src/games/refleks/solo';

const t = (ms: number, o: object = {}) => ({ ms, falseStart: false, missed: false, penalty: 0, effective: ms, ...o }) as any;

describe('skor solo Refleks', () => {
  it('uji: rata-rata/median/konsistensi/skor dari percobaan bersih saja', () => {
    const s = summarizeUji([t(200), t(220), t(240), t(500, { falseStart: true }), t(0, { missed: true })]);
    expect(s.samples).toEqual([200, 220, 240]);
    expect(s.avg).toBe(220); expect(s.median).toBe(220); expect(s.best).toBe(200);
    expect(s.score).toBe(7800); expect(s.eligible).toBe(true);
  });
  it('uji: <3 sampel atau rata-rata <100 ms tidak layak papan global (Rules)', () => {
    expect(summarizeUji([t(200), t(220)]).eligible).toBe(false);
    expect(summarizeUji([t(60), t(70), t(80)]).eligible).toBe(false);
  });
  it('kombo: naik bila bersih & <400 ms, reset bila tidak; maks 5', () => {
    let c = 1;
    for (let i = 0; i < 9; i++) c = nextCombo(c, t(300), true);
    expect(c).toBe(5);
    expect(nextCombo(5, t(300, { penalty: 150 }), true)).toBe(1);
    expect(nextCombo(5, t(300, { penalty: 150 }), false)).toBe(5);
    expect(nextCombo(3, t(450), true)).toBe(1);
    expect(nextCombo(3, t(300, { falseStart: true }), false)).toBe(1);
  });
  it('maraton: tipe bergilir T1..T4 dari ronde 1; jeda menyusut sampai 900 ms', () => {
    expect([1, 2, 3, 4, 5].map(marathonType)).toEqual(['T1', 'T2', 'T3', 'T4', 'T1']);
    expect(marathonDelay(1)).toBe(1500); expect(marathonDelay(6)).toBe(1260); expect(marathonDelay(100)).toBe(900);
  });
  it('harian: kunci WIB; tipe deterministik per benih+ronde', () => {
    expect(dailyKey(new Date('2026-12-31T17:00:00Z'))).toBe('20270101');
    expect([1, 2, 3, 4, 5, 6, 7].map((r) => dailyType(123, r))).toEqual([1, 2, 3, 4, 5, 6, 7].map((r) => dailyType(123, r)));
  });
  it('kalibrasi: median selisih ketuk-irama, dibatasi 0..80; sampel liar dibuang; <4 sampel = 0', () => {
    expect(calibrationOffset([40, 50, 60, 45, 55, 52, 48, 51])).toBe(51);
    expect(calibrationOffset([200, 220, 250, 230, 240, 210])).toBe(80);
    expect(calibrationOffset([-40, -30, -50, -20])).toBe(0);
    expect(calibrationOffset([40, 50, 9999, -9999, NaN])).toBe(0);
    expect(calibrationOffset([40, 50])).toBe(0);
  });
});
