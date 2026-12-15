import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import * as port from '../src/games/memo/core';

const orig = createRequire(import.meta.url)('./fixtures/memo-core.original.cjs');
const clone = (v: unknown) => JSON.parse(JSON.stringify(v));

describe('memo-core: paritas port TS vs sumber asli', () => {
  it('konstanta identik', () => {
    for (const k of ['DIFFS', 'DIFF_INFO', 'MODES', 'MODE_INFO', 'MODIFIERS', 'SHAPES', 'COLORS', 'SEQ_SYMS', 'DIGITS', 'ACTIONS', 'MIRROR', 'ECHO_PADS', 'ECHO_TIMBRES', 'KIND_TITLES', 'SCORE_CFG', 'BOSS_PHASES', 'P']) {
      expect(clone((port as any)[k]), k).toEqual(clone(orig[k]));
    }
  });

  it('generateRound identik: semua mode x tingkat x jenis x 25 benih', () => {
    let n = 0;
    for (const mode of orig.MODES) for (const diff of orig.DIFFS) {
      const kinds = orig.kindsFor(mode, diff);
      for (const kind of [undefined, ...kinds]) for (let s = 0; s < 25; s++) {
        const opts = { mode, diff, seed: 'seed-' + s, index: s % 7, kind, mods: s % 3 === 0 ? 'auto' : s % 3 === 1 ? [] : undefined };
        const a = clone(orig.generateRound(opts)), b = clone(port.generateRound(opts));
        expect(b).toEqual(a); n++;
      }
    }
    expect(n).toBeGreaterThan(2000);
  });

  it('modifier eksplisit identik', () => {
    for (const mode of orig.MODES) for (const diff of ['hard', 'expert']) for (const kind of orig.kindsFor(mode, diff)) {
      const mods = orig.modifiersFor(mode, kind);
      for (let s = 0; s < 5; s++) {
        const opts = { mode, diff, seed: 'm' + s, index: s, kind, mods };
        expect(clone(port.generateRound(opts))).toEqual(clone(orig.generateRound(opts)));
      }
    }
  });

  it('validate & solve identik (jawaban benar + masukan salah)', () => {
    for (const mode of orig.MODES) for (const diff of orig.DIFFS) for (let s = 0; s < 15; s++) {
      const round = orig.generateRound({ mode, diff, seed: 'v' + s, index: s });
      const sol = orig.solve(round);
      expect(clone(port.solve(round))).toEqual(clone(sol));
      const wrong = Array.isArray(sol) ? sol.slice(0, -1).concat([999]) : (sol === 0 ? 1 : 0);
      for (const input of [sol, wrong, null]) {
        expect(clone(port.validate(round, input))).toEqual(clone(orig.validate(round, input)));
      }
    }
  });

  it('skor identik', () => {
    for (const diff of orig.DIFFS) for (const correct of [true, false]) for (const hints of [0, 1, 3]) for (const prevCombo of [0, 4, 30]) for (const elapsedMs of [0, 5000, 99999]) {
      const a = { diff, correct, hints, prevCombo, elapsedMs, recallMs: 15000, corrections: hints, miniWrong: hints === 3, practice: prevCombo === 4 };
      expect(port.scoreRound(a)).toEqual(orig.scoreRound(a));
    }
  });

  it('perencana sesi identik (standar, harian, boss, endless)', () => {
    const cfgs = [
      { type: 'standard', mode: 'echo', diff: 'normal', seed: 'abc', rounds: 8 },
      { type: 'daily', seed: '2026-12-02' },
      { type: 'boss' },
      { type: 'endless', seed: 'e1' }
    ];
    for (const cfg of cfgs) {
      expect(port.totalRounds(cfg)).toEqual(orig.totalRounds(cfg));
      const total = Math.min(14, orig.totalRounds(cfg));
      for (let i = 0; i < total; i++) expect(clone(port.planRound(cfg, i, ['x']))).toEqual(clone(orig.planRound(cfg, i, ['x'])));
    }
    expect(port.dateKey(new Date(2026, 11, 2))).toBe('2026-12-02');
  });
});
