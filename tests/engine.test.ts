import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/engine/rng';
import { MultiplyHistory, buildCategoryQuestions, type ChoiceQuestion } from '../src/engine/questions';
import { formatDuration, formatScore, rapidGain, streakBonus, wrongPenalty } from '../src/engine/scoring';
import { AdvancedSession, MultiplySession, RapidSession } from '../src/engine/sessions';
import { insertScore, rankFor, type BoardRow } from '../src/engine/rank';

const mkBank = (n: number): ChoiceQuestion[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `q${i}`, category: `K${i % 5}`, question: `?${i}`, options: ['a', 'b', 'c', 'd'], correctIndex: i % 4,
    explanations: ['e0', 'e1', 'e2', 'e3'], clues: ['c1', 'c2', 'c3']
  }));

describe('questions', () => {
  it('G1: pasangan unik dalam satu sesi, reset saat pool menipis', () => {
    const h = new MultiplyHistory();
    const a = h.build(30, mulberry32(1));
    expect(new Set(a.map((q) => `${q.a}x${q.b}`)).size).toBe(30);
    a.forEach((q) => expect(q.answer).toBe(q.a * q.b));
    const b = h.build(30, mulberry32(2));
    const overlap = b.filter((q) => a.some((x) => x.a === q.a && x.b === q.b));
    expect(overlap.length).toBe(0);
    h.build(30, mulberry32(3));
    expect(h.build(30, mulberry32(4)).length).toBe(30);
  });

  it('kategori dirotasi 1..N lalu ulang', () => {
    const out = buildCategoryQuestions(mkBank(100), 10, new Set(), mulberry32(7));
    expect(out.map((q) => q.category)).toEqual(['K0', 'K1', 'K2', 'K3', 'K4', 'K0', 'K1', 'K2', 'K3', 'K4']);
    expect(new Set(out.map((q) => q.id)).size).toBe(10);
  });

  it('riwayat dikosongkan saat bank hampir habis', () => {
    const hist = new Set<string>();
    const bank = mkBank(20);
    buildCategoryQuestions(bank, 10, hist, mulberry32(1));
    expect(hist.size).toBe(10);
    buildCategoryQuestions(bank, 10, hist, mulberry32(2));
    expect(hist.size).toBe(10);
  });
});

describe('scoring', () => {
  it('G2 poin', () => {
    expect([rapidGain(0, false), rapidGain(1, false), rapidGain(2, false), rapidGain(0, true)]).toEqual([10, 7, 3, 3]);
    expect([4, 5, 6, 10, 15, 20].map(streakBonus)).toEqual([0, 30, 0, 70, 100, 100]);
  });
  it('G3 penalti salah', () => {
    expect([1, 2, 3, 4].map(wrongPenalty)).toEqual([60, 180, 300, 300]);
  });
  it('format', () => {
    expect(formatScore(7.3)).toBe('7,3');
    expect(formatScore(-1)).toBe('−1,0');
    expect(formatDuration(3725)).toBe('1:02:05');
    expect(formatDuration(65)).toBe('01:05');
  });
});

describe('MultiplySession (G1)', () => {
  const qs = [{ a: 2, b: 3, answer: 6 }, { a: 4, b: 5, answer: 20 }];
  it('salah tidak menambah waktu, waktu dikunci pada soal terakhir benar', () => {
    let t = 0;
    const s = new MultiplySession(qs, () => t);
    s.typeDigit('7'); t = 1000;
    expect(s.submit()).toBe('wrong');
    expect(s.mistakes).toBe(1);
    expect(s.input).toBe('');
    s.typeDigit('6'); expect(s.submit()).toBe('correct');
    expect(s.advance()).toBe(false);
    s.typeDigit('2'); s.typeDigit('0'); t = 5000;
    expect(s.submit()).toBe('correct');
    t = 99999;
    expect(s.totalMs).toBe(5000);
    expect(s.advance()).toBe(true);
  });
  it('batas 6 digit, nol di depan diganti, kosong ditolak', () => {
    const s = new MultiplySession(qs, () => 0);
    expect(s.submit()).toBe('empty');
    '1234567'.split('').forEach((d) => s.typeDigit(d));
    expect(s.input).toBe('123456');
    const z = new MultiplySession(qs, () => 0);
    z.typeDigit('0'); z.typeDigit('5');
    expect(z.input).toBe('5');
  });
  it('peringatan 03:00', () => {
    let t = 0;
    const s = new MultiplySession(qs, () => t);
    t = 179999; expect(s.warning).toBe(false);
    t = 180000; expect(s.warning).toBe(true);
  });
});

describe('AdvancedSession (G3)', () => {
  it('hint tinggi menutup hint rendah; hint 3 tetap bisa dibuka ulang sesudah hangus selama waktunya ada', () => {
    const w = { t: 1000 };
    const q = { question: 'q', options: ['a', 'b', 'c', 'd'], correctIndex: 0 } as never;
    const s = new AdvancedSession([q, q], () => 0, () => w.t);
    expect(s.openHint(2)).toBe('new');
    expect(s.openHint(1)).toBe('ignored');
    expect(s.openHint(3)).toBe('new');
    expect(s.burnedThisQuestion).toBe(true);
    const pen = s.penaltySec;
    w.t += 20_000;
    expect(s.openHint(3)).toBe('reopen');
    expect(s.penaltySec).toBe(pen);
    expect(s.burned).toBe(1);
    expect(s.openHint(2)).toBe('ignored');
    w.t += 26_000;
    expect(s.openHint(3)).toBe('expired');
  });
  const bank = mkBank(3); // jawaban benar: 0,1,2
  const make = () => {
    const c = { t: 0, w: 1_000_000 };
    const s = new AdvancedSession(bank, () => c.t, () => c.w);
    return { s, c };
  };
  it('penalti salah kumulatif 60/180/300 lalu hangus', () => {
    const { s } = make();
    expect(s.choose(1)).toBe('wrong');
    expect(s.choose(2)).toBe('wrong');
    expect(s.penaltySec).toBe(240);
    expect(s.choose(3)).toBe('burned');
    expect(s.penaltySec).toBe(540);
    expect(s.burned).toBe(1);
    expect(s.mistakes).toBe(3);
  });
  it('hint: penalti sekali, buka ulang gratis, kedaluwarsa', () => {
    const { s, c } = make();
    expect(s.openHint(1)).toBe('new');
    expect(s.penaltySec).toBe(100);
    c.w += 10_000;
    expect(s.openHint(1)).toBe('reopen');
    expect(s.penaltySec).toBe(100);
    c.w += 30_000;
    expect(s.openHint(1)).toBe('expired');
    expect(s.hintsUsed).toBe(1);
  });
  it('hint 3 menghanguskan soal', () => {
    const { s } = make();
    s.openHint(3);
    expect(s.penaltySec).toBe(300);
    expect(s.burnedThisQuestion).toBe(true);
    expect(s.burned).toBe(1);
    expect(s.burnWaitMs).toBe(45_000);
  });
  it('total = aktual + penalti, dikunci di soal terakhir', () => {
    const { s, c } = make();
    c.t = 1000; s.choose(0); s.advance();
    c.t = 2000; s.choose(0); // salah
    s.choose(1);
    s.advance();
    c.t = 3000; expect(s.choose(2)).toBe('correct');
    c.t = 9000;
    expect(s.totalMs).toBe(3000 + 60_000);
    expect(s.advance()).toBe(true);
  });
});

describe('RapidSession (G2)', () => {
  const make = (bank = mkBank(10)) => {
    const c = { t: 0 };
    const s = new RapidSession(bank.slice(), () => c.t, () => mkBank(5));
    return { s, c };
  };
  it('benar klik pertama 1,0 dan streak 5 beri +3,0', () => {
    const { s } = make(mkBank(10));
    for (let i = 0; i < 5; i++) { const r = s.choose(s.current!.correctIndex); if (i === 4) expect(r).toEqual({ kind: 'correct', gain: 10, bonus: 30 }); s.advance(); }
    expect(s.scoreTenths).toBe(50 + 30);
    expect(s.score).toBe(8);
  });
  it('klik salah ke-1 lalu benar = 0,7 dan streak putus', () => {
    const { s } = make();
    const wrong = (s.current!.correctIndex + 1) % 4;
    expect(s.choose(wrong)).toEqual({ kind: 'wrong' });
    expect(s.choose(s.current!.correctIndex)).toEqual({ kind: 'correct', gain: 7, bonus: 0 });
    expect(s.streak).toBe(0);
  });
  it('klik opsi salah kedua kali membuka penjelasan', () => {
    const { s } = make();
    const wrong = (s.current!.correctIndex + 1) % 4;
    s.choose(wrong);
    expect(s.choose(wrong)).toEqual({ kind: 'toggle', index: wrong, open: true });
    expect(s.choose(wrong)).toEqual({ kind: 'toggle', index: wrong, open: false });
  });
  it('hint menyisakan satu pengecoh, poin maksimum 0,3, tidak ada setelah dua salah', () => {
    const { s } = make();
    const dropped = s.useHint(() => 0)!;
    expect(dropped.length).toBe(2);
    expect(s.choose(s.current!.correctIndex)).toEqual({ kind: 'correct', gain: 3, bonus: 0 });
    s.advance();
    const w1 = (s.current!.correctIndex + 1) % 4;
    const w2 = (s.current!.correctIndex + 2) % 4;
    s.choose(w1); s.choose(w2);
    expect(s.canHint).toBe(false);
  });
  it('hangus saat tidak ada pengecoh tersisa: −1,0', () => {
    const { s } = make();
    const c = s.current!.correctIndex;
    const wr = [0, 1, 2, 3].filter((i) => i !== c);
    expect(s.choose(wr[0]!)).toEqual({ kind: 'wrong' });
    expect(s.choose(wr[1]!)).toEqual({ kind: 'wrong' });
    expect(s.choose(wr[2]!)).toEqual({ kind: 'burned' });
    expect(s.scoreTenths).toBe(-10);
    expect(s.burned).toBe(1);
  });
  it('selesai tepat 60 dtk', () => {
    const { s, c } = make();
    c.t = 59_999; expect(s.over).toBe(false);
    c.t = 60_000; expect(s.over).toBe(true);
    expect(s.choose(0)).toEqual({ kind: 'ignored' });
  });
});

describe('rank', () => {
  const row = (o: Partial<BoardRow>): BoardRow => ({ date: '2026-01-01', ...o });
  it('speed: waktu lalu kesalahan', () => {
    const rows = [row({ id: 'a', timeMs: 10000, mistakes: 2 }), row({ id: 'b', timeMs: 10000, mistakes: 0 })];
    expect(rankFor('multiply:10', row({ timeMs: 10000, mistakes: 1 }), rows)).toBe(2);
    expect(rankFor('multiply:10', row({ timeMs: 9000, mistakes: 9 }), rows)).toBe(1);
  });
  it('baris identik dihitung lebih dulu', () => {
    const rows = [row({ timeMs: 5000, mistakes: 1 })];
    expect(rankFor('multiply:10', row({ timeMs: 5000, mistakes: 1 }), rows)).toBe(2);
  });
  it('advanced: waktu, hangus, hint, salah', () => {
    const rows = [row({ id: 'a', timeMs: 1, burned: 1 }), row({ id: 'b', timeMs: 1, burned: 0, hints: 2 })];
    expect(rankFor('advmath:10', row({ timeMs: 1, burned: 0, hints: 3 }), rows)).toBe(2);
  });
  it('rapid: skor turun, hint, hangus', () => {
    const rows = [row({ score: 10, hints: 1 }), row({ score: 10, hints: 0 })];
    expect(rankFor('knowledge', row({ score: 10, hints: 0, burned: 1 }), rows)).toBe(2);
  });
  it('insertScore memangkas ke max papan', () => {
    let board: BoardRow[] = [];
    for (let i = 0; i < 9; i++) board = insertScore('multiply:10', board, row({ id: `r${i}`, timeMs: 1000 + i })).board;
    expect(board.length).toBe(7);
    expect(insertScore('multiply:10', board, row({ id: 'late', timeMs: 99999 })).rank).toBeNull();
    expect(insertScore('multiply:10', board, row({ id: 'fast', timeMs: 1 })).rank).toBe(1);
  });
});

import { normalizeCode, opponentGone, resultFromSlot, slotFor, validCode, winnerSide } from '../src/engine/duel';

describe('duel', () => {
  const P = { uid: 'u1', name: 'A', avatar: '🦊' };
  const res = (o: Record<string, number>) => resultFromSlot({ name: 'x', ...o });
  it('slot sesuai kunci yang diizinkan Rules', () => {
    expect(Object.keys(slotFor('multiply', P)).sort()).toEqual(['avatar', 'burned', 'correct', 'finishedAt', 'hints', 'lastSeen', 'mistakes', 'name', 'penaltySec', 'progress', 'time', 'uid']);
    expect(Object.keys(slotFor('knowledge', P)).sort()).toEqual(['accuracy', 'avatar', 'burned', 'correct', 'finishedAt', 'hints', 'lastSeen', 'name', 'score', 'uid']);
    expect(Object.keys(slotFor('advmath', P))).toEqual(Object.keys(slotFor('multiply', P)));
  });
  it('G1: yang lebih dulu selesai menang walau lebih lambat', () => {
    expect(winnerSide('multiply', res({ finishedAt: 100, time: 50 }), res({ finishedAt: 200, time: 10 }))).toBe('host');
    expect(winnerSide('multiply', res({ finishedAt: 100, time: 50 }), res({ finishedAt: 100, time: 10 }))).toBe('guest');
    expect(winnerSide('multiply', res({ finishedAt: 100, time: 5, mistakes: 1 }), res({ finishedAt: 100, time: 5, mistakes: 0 }))).toBe('guest');
  });
  it('G3: waktu+penalti, lalu hangus, hint, salah; seri bila sama', () => {
    expect(winnerSide('advmath', res({ time: 10, penaltySec: 60 }), res({ time: 40, penaltySec: 0 }))).toBe('guest');
    expect(winnerSide('advmath', res({ time: 10, burned: 1 }), res({ time: 10, burned: 0 }))).toBe('guest');
    expect(winnerSide('advmath', res({ time: 10 }), res({ time: 10 }))).toBeNull();
  });
  it('G2: skor, hint, hangus', () => {
    expect(winnerSide('knowledge', res({ score: 7.3 }), res({ score: 7.2 }))).toBe('host');
    expect(winnerSide('knowledge', res({ score: 5, hints: 2 }), res({ score: 5, hints: 1 }))).toBe('guest');
    expect(winnerSide('knowledge', res({ score: 5 }), res({ score: 5 }))).toBeNull();
  });
  it('Memo: slot sesuai validDuelPlayer4; skor tertinggi menang; sama = seri', () => {
    expect(Object.keys(slotFor('memo', P)).sort()).toEqual(['avatar', 'bestCombo', 'correct', 'finishedAt', 'lastSeen', 'mistakes', 'name', 'progress', 'score', 'uid']);
    expect(winnerSide('memo', res({ score: 900 }), res({ score: 800 }))).toBe('host');
    expect(winnerSide('memo', res({ score: 700, finishedAt: 1 }), res({ score: 800, finishedAt: 9 }))).toBe('guest');
    expect(winnerSide('memo', res({ score: 800 }), res({ score: 800, correct: 9 }))).toBeNull();
    expect(resultFromSlot({ bestCombo: 6 }).bestCombo).toBe(6);
  });
  it('kode & lawan terputus', () => {
    expect(normalizeCode(' ab c12 ')).toBe('ABC12');
    expect(validCode('ABC12')).toBe(true); expect(validCode('AB')).toBe(false);
    expect(opponentGone({ lastSeen: 0, finishedAt: null }, 50_000)).toBe(true);
    expect(opponentGone({ lastSeen: 0, finishedAt: 5 }, 50_000)).toBe(false);
  });
});
