import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import * as port from '../src/games/refleks/core';

const orig = createRequire(import.meta.url)('./fixtures/refleks-core.original.cjs');
const clone = (v: unknown) => JSON.parse(JSON.stringify(v));

describe('refleks-core: paritas port TS vs sumber asli', () => {
  it('makeChallenge identik: T1..T4 x ronde 1..12 x 40 benih (+lastDelay)', () => {
    let n = 0;
    for (const t of ['T1', 'T2', 'T3', 'T4']) for (let r = 1; r <= 12; r++) for (let s = 0; s < 40; s++) {
      const opts = { lastDelay: s % 2 ? 1500 + ((s * 97) % 3500) : undefined };
      expect(clone(port.makeChallenge(t, r, 'seed-' + s, opts))).toEqual(clone(orig.makeChallenge(t, r, 'seed-' + s, opts))); n++;
    }
    expect(n).toBe(1920);
  });

  it('mulberry32 urutan identik', () => {
    const a = port.mulberry32('abc'), b = orig.mulberry32('abc');
    for (let i = 0; i < 200; i++) expect(a()).toBe(b());
  });

  it('resolveRound identik pada kisi kombinasi pemain x kartu', () => {
    const cards = [null, 'shield', 'double', 'cancel', 'fog'];
    const pls: any[] = [];
    for (const ms of [0, 150, 210, 213, 400]) for (const fs of [false, true]) for (const missed of [false, true]) for (const dc of [false, true])
      pls.push({ ms, falseStart: fs, missed, disconnected: dc, penalty: ms % 3 ? 150 : 0, precisionBonus: ms % 2 ? 30 : 0 });
    pls.push({ ms: null }, undefined);
    let n = 0;
    for (const a of pls) for (const b of pls.slice(0, 12)) for (const ca of cards) for (const cb of cards) {
      expect(clone(port.resolveRound(a, b, ca, cb))).toEqual(clone(orig.resolveRound(a, b, ca, cb))); n++;
    }
    expect(n).toBeGreaterThan(5000);
  });

  it('fungsi bantu identik', () => {
    for (const v of [0, 100, 189.9, 190, 230, 280, 350, 351, NaN, 'x']) expect(port.rankTitle(v)).toBe(orig.rankTitle(v));
    for (const [ms, c] of [[0, 1], [300, 3], [1200, 9], [500, -2], [200, 5.4]]) expect(port.scoreTrial(ms, c)).toBe(orig.scoreTrial(ms, c));
    expect(port.consistency([200, 220, 260, 190])).toBe(orig.consistency([200, 220, 260, 190]));
    expect(port.median([5, 1, 9, 3])).toBe(orig.median([5, 1, 9, 3]));
    expect(port.handicap(300, 200)).toBe(orig.handicap(300, 200));
    for (const d of ['2026-11-29T17:30:00Z', '2026-12-31T16:59:59Z', '2026-12-31T17:00:00Z']) expect(port.wibDateKey(new Date(d))).toBe(orig.wibDateKey(new Date(d)));
    expect(port.dailySeed('20261130')).toBe(orig.dailySeed('20261130'));
    expect(port.effectiveTime(220, { falseStart: true, shield: true })).toBe(420);
  });

  it('uji mandiri sumber asli: semua LULUS (sanity fixture)', () => {
    const r = orig.runTests();
    expect(r.failed).toBe(0);
  });
});
