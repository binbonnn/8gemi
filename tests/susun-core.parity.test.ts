// @vitest-environment node
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import * as S from '../src/games/susun/core';
import raw from '../src/games/susun/words.json';

const req = createRequire(import.meta.url);
const O = req('./fixtures/susun-core.original.cjs');
const D = S.buildDict(raw as unknown as S.SWords);

describe('Susun core: paritas dengan susun-core.js asli', () => {
  it('kamus & indeks identik', () => {
    const W = req('./fixtures/susun-words.cjs');
    expect(D.kamus.size).toBe(Object.keys(W.kamus).length);
    expect(D.indeks.size).toBe(Object.keys(W.indeks).length);
    expect(D.kunci).toEqual(W.kunci);
  });
  it('rng, hash, seed harian', () => {
    for (const s of ['a', 12345, 'susun:20261210:7']) { const a = S.mulberry32(s), b = O.mulberry32(s); for (let i = 0; i < 20; i++) expect(a()).toBe(b()); }
    expect(S.hashSeed('x')).toBe(O.hashSeed('x'));
    expect(S.dailySeed('20261210', 7)).toBe(O.dailySeed('20261210', 7));
  });
  it('skor kata: 4000 kombinasi', () => {
    const r = O.mulberry32(9); const words = [...D.kamus];
    for (let i = 0; i < 4000; i++) {
      const o = { kata: words[r.int(words.length)], emas: r() < 0.5, kombo: [1, 1.2, 1.4, 2][r.int(4)], keyword: r() < 0.3, shortIndex: r.int(12) };
      expect(S.scoreWord(o)).toBe(O.scoreWord(o));
    }
    for (const [d, u] of [[33, true], [82, false]] as const) expect(S.finalizeWordScore({ skorDasar: d, bonusKunci: d > 50 ? 50 : 0 }, u)).toBe(O.finalizeWordScore({ skorDasar: d, bonusKunci: d > 50 ? 50 : 0 }, u));
    for (const i of [0, 1, 3, 99]) expect(S.comboMultiplier(i)).toBe(O.comboMultiplier(i));
  });
  it('sub-kata (termasuk Joker) & checkWord', () => {
    const r = O.mulberry32(3);
    for (let i = 0; i < 60; i++) {
      const kw = D.kunci[r.int(D.kunci.length)]!, huruf = r.shuffle(kw.split(''));
      expect(S.subwordsOf(D, huruf)).toEqual(O.subwordsOf(huruf));
    }
    const j = ['b', '?', 'k', 'a', 'r'];
    expect(S.subwordsOf(D, j)).toEqual(O.subwordsOf(j));
    for (const w of ['bakar', 'bukar', 'zzz', 'ab']) expect(S.checkWord(D, w, j, 'a')).toEqual(O.checkWord(w, j, { jokerHuruf: 'a' }));
  });
  it('generateRack: 60 rak 6/7/8 identik, tanpa pengulangan', () => {
    const rec: Record<number, string[]> = { 6: [], 7: [], 8: [] };
    for (let i = 1; i <= 60; i++) {
      const u = [6, 7, 8][i % 3]!, seed = O.hashSeed('uji-' + i);
      const a = S.generateRack(D, seed, u, { recent: rec[u] }), b = O.generateRack(seed, u, { recent: rec[u] });
      expect(a).toEqual(b);
      if (a) { rec[u]!.push(a.kataKunci); expect(S.goldSchedule(seed, u, a.emas)).toEqual(O.goldSchedule(seed, u, a.emas)); }
    }
  });
  it('level 1..30, bintang, petunjuk, kata terlewat, verifikasi race', () => {
    for (let n = 1; n <= 30; n++) expect(S.levelConfig(n)).toEqual(O.levelConfig(n));
    for (const [s, m] of [[0, 1000], [250, 1000], [400, 1000], [551, 1000]]) expect(S.rankStars(s, m)).toBe(O.rankStars(s, m));
    const rack = S.generateRack(D, 77, 7)!, orig = O.generateRack(77, 7);
    expect(S.pilihPetunjuk(rack, [], { seed: 7 })).toEqual(O.pilihPetunjuk(orig, [], { seed: 7 }));
    expect(S.kataTerlewat(rack, [rack.kataKunci], 5)).toEqual(O.kataTerlewat(orig, [rack.kataKunci], 5));
    expect(S.verifyRaceWords(D, ['kucing', 'secretword'], ['kucing', 'bintang'])).toEqual(O.verifyRaceWords(['kucing', 'secretword'], ['kucing', 'bintang']));
  });
  it('tabel skor L3.1', () => {
    expect([S.scoreWord({ kata: 'ada' }), S.scoreWord({ kata: 'kami' }), S.scoreWord({ kata: 'bakar' }), S.scoreWord({ kata: 'bakar', emas: true, kombo: 1.4 }), S.scoreWord({ kata: 'berkata', keyword: true }), S.scoreWord({ kata: 'berkata', emas: true, keyword: true })]).toEqual([3, 6, 12, 33, 82, 114]);
  });
});
