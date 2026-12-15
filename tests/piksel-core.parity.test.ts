// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import * as C from '../src/games/piksel/core';
import * as T from '../src/games/piksel/tracks';
import { makeCfg, FISIKA, PERMUKAAN, MOBIL, TUNING, PALET, RENDER, RING_A1 } from '../src/games/piksel/config';

const req = createRequire(import.meta.url);
const oCfg = req('./fixtures/piksel-config.cjs');
const oCore = req('./fixtures/piksel-core.cjs');
const oTr = req('./fixtures/piksel-tracks.cjs');

describe('piksel config parity', () => {
  it('konstanta identik', () => {
    expect(FISIKA).toEqual(oCfg.FISIKA); expect(PERMUKAAN).toEqual(oCfg.PERMUKAAN); expect(MOBIL).toEqual(oCfg.MOBIL);
    expect(TUNING).toEqual(oCfg.TUNING); expect(PALET).toEqual(oCfg.PALET); expect(RENDER).toEqual(oCfg.RENDER); expect(RING_A1).toEqual(oCfg.RING_A1);
  });
});
describe('piksel core parity', () => {
  const cfg = makeCfg();
  const tunings = [{ mesin: 3, ban: 3, rem: 3, turbo: 3 }, { mesin: 6, ban: 2, rem: 2, turbo: 2 }, { mesin: 1, ban: 1, rem: 1, turbo: 1 }, { mesin: 9, ban: 0, rem: 'x', turbo: null }];
  it('steerRate/tuning/carStats/validate', () => {
    for (const v of [0, 5, 18, 60, 61, 90, 120, 200, -50, NaN]) expect(C.steerRate(v)).toBe(oCore.steerRate(v));
    for (const t of tunings) {
      expect(C.tuningMultipliers(t as never)).toEqual(oCore.tuningMultipliers(t));
      for (const id of ['seimbang', 'ngebut', 'gesit', 'klasik', 'nope']) expect(C.carStats(id, t as never)).toEqual(oCore.carStats(id, t));
      expect(C.validateTuning(t)).toBe(oCore.validateTuning(t));
    }
    expect(C.validateTuning({ mesin: 6, ban: 2, rem: 2, turbo: 2 })).toBe(true);
    expect(C.validateTuning({ mesin: 8, ban: 2, rem: 1, turbo: 1 }, undefined, 8)).toBe(oCore.validateTuning({ mesin: 8, ban: 2, rem: 1, turbo: 1 }, undefined, 8));
  });
  it('rng, ring surface, wall, refLap', () => {
    const a = C.mulberry32(77), b = oCore.mulberry32(77);
    for (let i = 0; i < 20; i++) expect(a()).toBe(b());
    for (const [x, y] of [[342, 108], [192, 108], [192, 280], [400, 300], [50, 50]]) expect(C.surfaceAt(x, y)).toEqual(oCore.surfaceAt(x, y));
    const r = RING_A1, tepi = r.radius + r.lebar / 2 + r.dindingLuar + 5;
    for (const vx of [60, -10, 0]) {
      const m = { x: r.cx + tepi, y: r.cy, vx, vy: 3, theta: 0, nitro: 0 } as never;
      expect(C.collideWall(m)).toEqual(oCore.collideWall(m, r));
    }
    expect(C.refLap(2880)).toBe(oCore.refLap(2880)); expect(C.ringPanjang()).toBe(oCore.ringPanjang(RING_A1));
  });
  it('stepCar identik pada 1200 langkah dengan input acak berbenih', () => {
    const rnd = C.mulberry32(12345);
    const surfaces = [{ jenis: 'aspal', batas: 1, k: 9 }, { jenis: 'rumput', batas: 0.55, k: 5 }];
    for (const id of ['seimbang', 'klasik', 'gesit']) {
      const st = C.carStats(id, tunings[1] as never), so = oCore.carStats(id, tunings[1]);
      let inp = {}; let a = C.freshCar(), b = oCore.freshCar(oCfg.ringA1);
      for (let i = 0; i < 1200; i++) {
        if (i % 20 === 0) inp = { gas: rnd() < 0.8, rem: rnd() < 0.2, kiri: rnd() < 0.3, kanan: rnd() < 0.3, drift: rnd() < 0.2, nitro: rnd() < 0.3, hujan: rnd() < 0.2 };
        const sf = surfaces[Math.floor(i / 100) % 2];
        a = C.stepCar(a, inp, cfg, sf, 1 / 60, st);
        b = oCore.stepCar(b, inp, oCfg, sf, 1 / 60, so);
      }
      expect(a).toEqual(b);
    }
  });
});
describe('piksel tracks parity', () => {
  it('10 sirkuit identik', () => {
    expect(T.DAFTAR).toEqual(oTr.DAFTAR); expect(T.LATIHAN).toEqual(oTr.LATIHAN);
    for (const d of T.DAFTAR) {
      const a = T.byId(d.id), b = oTr.byId(d.id);
      expect(a.panjang).toBe(b.panjang); expect(a.samples).toEqual(b.samples); expect(a.segmen).toEqual(b.segmen);
      expect(a.gerbangS).toEqual(b.gerbangS); expect(a.start).toEqual(b.start); expect(a.bounds).toEqual(b.bounds);
    }
    expect(T.byId('latihan').panjang).toBe(oTr.byId('latihan').panjang);
  });
  it('nearest/surface/wall/start identik', () => {
    const a = T.byId('kota'), b = oTr.byId('kota');
    for (const [x, y] of [[0, 0], [100, -300], [a.samples[40].x + 3, a.samples[40].y - 2], [900, 900]]) {
      const na = T.nearest(x, y, a), nb = oTr.nearest(x, y, b);
      expect(na).toEqual(nb); expect(T.nearest(x, y, a, 30).s).toBeCloseTo(oTr.nearest(x, y, b, 30).s, 9);
      expect(T.surfaceAt(x, y, a)).toEqual(oTr.surfaceAt(x, y, b));
      const car = { x, y, vx: 20, vy: -10, theta: 0, nitro: 0 } as never;
      expect(T.collideWall(car, a)).toEqual(oTr.collideWall(car, b));
    }
    expect(T.startCar(a)).toEqual(oTr.startCar(b));
  });
});
describe('port runTests asli', () => {
  it('semua kasus asli lulus pada fixture', () => {
    const log = console.log; console.log = () => {};
    try { expect(oCore.runTests().failed).toBe(0); expect(oTr.runTests().failed).toBe(0); } finally { console.log = log; }
  });
});
