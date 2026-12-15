import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import * as K from '../src/games/kata/core';
import words from '../src/games/kata/words.json';

const O = createRequire(import.meta.url)('./fixtures/kata-core.original.cjs');
const W = words as K.Words;
const rnd = K.mulberry32('uji-parity');
const letters = 'abcdefghijklmnopqrstuvwxyz';
const rw = (n: number, alpha = letters): string => Array.from({ length: n }, () => alpha[rnd.int(alpha.length)]).join('');

describe('Kata core: parity dengan kata-core.js asli', () => {
  it('mulberry32 / hashSeed identik', () => {
    for (const seed of ['a', 'harian|x', 12345, 'ekspedisi']) {
      const a = K.mulberry32(seed), b = O.mulberry32(seed);
      for (let i = 0; i < 50; i++) expect(a()).toBe(b());
    }
    expect(K.hashSeed('20260101')).toBe(O.hashSeed('20260101'));
  });
  it('gradeGuess: 3000 pasangan acak (alfabet kecil → banyak huruf ganda) + panjang tak sama', () => {
    for (let i = 0; i < 3000; i++) {
      const n = 4 + (i % 3), a = rw(n, 'abc'), b = rw(i % 11 === 0 ? n + 1 : n, 'abc');
      expect(K.gradeGuess(a, b)).toEqual(O.gradeGuess(a, b));
    }
  });
  it('tabel wajib L1.3', () => {
    expect(K.gradeGuess('BALAP', 'PAPAN').join('')).toBe('KHAHA');
    expect(K.gradeGuess('KAKAK', 'AKSAK').join('')).toBe('KKAHH');
    expect(K.gradeGuess('RAKIT', 'ARARA').join('')).toBe('KKAAA');
  });
  it('mergeKeyStates + hardModeValid identik', () => {
    for (let i = 0; i < 400; i++) {
      const s = rw(5, 'abcd'), rows = Array.from({ length: 1 + (i % 4) }, () => { const g = rw(5, 'abcd'); return { kata: g, status: K.gradeGuess(s, g) }; });
      expect(K.mergeKeyStates(rows)).toEqual(O.mergeKeyStates(rows));
      const probe = rw(5, 'abcd');
      expect(K.hardModeValid(rows, probe)).toBe(O.hardModeValid(rows, probe));
    }
  });
  it('maxTries, scoreSector, chainBonus, rank*, scoreRound, efficiencyLabel', () => {
    for (const n of [4, 5, 6, 7]) expect(K.maxTries(n)).toBe(O.maxTries(n));
    for (let i = 0; i < 200; i++) {
      const o = { gagal: i % 7 === 0, sisa: i % 6, modul: i % 3, waktuKritis: i % 2 === 0, sisaMs: i * 713 };
      expect(K.scoreSector(o)).toBe(O.scoreSector(o));
      expect(K.chainBonus(i % 6, i % 5)).toBe(O.chainBonus(i % 6, i % 5));
      expect(K.rankPilot(i * 70)).toBe(O.rankPilot(i * 70));
      expect(K.rankStars(i % 30, 3)).toBe(O.rankStars(i % 30, 3));
      expect(K.scoreRound(i % 7, i * 3)).toBe(O.scoreRound(i % 7, i * 3));
      expect(K.efficiencyLabel(i, i % 40)).toBe(O.efficiencyLabel(i, i % 40));
    }
  });
  it('pickWord / pickDailyWord / makeExpedition identik atas daftar kata asli', () => {
    for (let i = 0; i < 60; i++) for (const n of [4, 5, 6]) {
      expect(K.pickWord({ length: n, seed: 'x' + i, salt: 'latihan', words: W })).toBe(O.pickWord({ length: n, seed: 'x' + i, salt: 'latihan', words: W }));
    }
    for (let d = 0; d < 400; d++) {
      const key = K.wibDateKey(new Date(Date.UTC(2026, 0, 1 + d, 12)));
      expect(key).toBe(O.wibDateKey(new Date(Date.UTC(2026, 0, 1 + d, 12))));
      for (const n of [4, 5, 6]) expect(K.pickDailyWord(key, W, n)).toBe(O.pickDailyWord(key, W, n));
    }
    for (let i = 0; i < 40; i++) expect(K.makeExpedition('seed-' + i, W)).toEqual(O.makeExpedition('seed-' + i, W));
  });
  it('reviewCandidates identik', () => {
    const secret = W.jawaban[5]![17]!;
    const guesses = ['rumah', 'tekan', 'jalan'].map((g) => ({ kata: g, status: K.gradeGuess(secret, g) }));
    expect(K.reviewCandidates(guesses, W.jawaban[5]!)).toEqual(O.reviewCandidates(guesses, W.jawaban[5]!));
  });
  it('kata harian 5 huruf tidak berulang selama 365 hari; daftar bersih', () => {
    const seen = new Set<string>();
    for (let d = 0; d < 365; d++) seen.add(K.pickDailyWord(K.wibDateKey(new Date(Date.UTC(2026, 0, 1 + d, 12))), W, 5)!);
    expect(seen.size).toBe(365);
    for (const n of [4, 5, 6]) {
      expect(new Set(W.valid[n]).size).toBe(W.valid[n]!.length);
      const v = new Set(W.valid[n]);
      expect(W.jawaban[n]!.every((w) => v.has(w) && w.length === n)).toBe(true);
    }
  });
  it('soloScore dijepit 200 (aturan server) — sumber bisa 220', () => {
    expect(K.soloScore(true, 1, 7, 3000)).toBe(200);
    expect(K.soloScore(true, 3, 6, 10000)).toBe(150);
    expect(K.soloScore(false, 6, 6, 10000)).toBe(0);
    expect(K.soloScore(true, 6, 6, 9999000)).toBe(0);
  });
});
