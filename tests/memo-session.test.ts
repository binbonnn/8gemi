import { describe, expect, it } from 'vitest';
import * as Core from '../src/games/memo/core';
import { MemoRun, buildDuelRounds, makeCfg } from '../src/games/memo/session';
import { Phases } from '../src/games/memo/phases';
import { ACH, boardKey, evalAch, fallbackName, normName, remoteKey, sessionPayload } from '../src/games/memo/data';
import type { Session } from '../src/games/memo/types';

const player = { name: 'Uji', avatar: '🦊' };
/** Jawab ronde dengan jawaban benar (memakai solusi dari core). */
function solveInput(run: MemoRun): void {
  const r = run.round!;
  const rc = r.recall;
  if (rc.type === 'choice') run.input.choice = r.answer as number;
  else if (rc.type === 'cells') run.input.sel = (r.answer as number[]).slice();
  else if (rc.type === 'seq') run.input.seq = (r.answer as string[]).slice();
  else { run.input.taps = [1000]; let t = 1000; for (const iv of rc.intervals ?? []) { t += iv; run.input.taps.push(t); } }
}
function play(run: MemoRun, ok: boolean): 'failed' | 'completed' | null {
  run.begin();
  if (ok) solveInput(run);
  run.answer({ timedOut: !ok, elapsedMs: 1000 });
  return run.advance();
}

describe('MemoRun — aturan sesi', () => {
  it('latihan: nyawa & hint tak terbatas; standar: 3 nyawa, 3 hint; duel: tanpa hint', () => {
    const p = new MemoRun(makeCfg('practice', { mode: 'snapshot' }));
    expect(p.lives).toBe(Infinity); expect(p.hintsLeft).toBe(Infinity);
    const d = new MemoRun(makeCfg('daily', { seed: 'memo-daily-2026-01-01' }));
    expect(d.lives).toBe(3); expect(d.hintsLeft).toBe(3);
    const du = new MemoRun(makeCfg('duel', { mode: 'snapshot' }));
    expect(du.lives).toBe(Infinity); expect(du.hintsLeft).toBe(0);
  });
  it('totalRounds: standar=rounds, daily=10, boss=10, endless=∞', () => {
    expect(new MemoRun(makeCfg('practice', { rounds: 20 })).totalRounds).toBe(20);
    expect(new MemoRun(makeCfg('daily')).totalRounds).toBe(10);
    expect(new MemoRun(makeCfg('boss')).totalRounds).toBe(10);
    expect(new MemoRun(makeCfg('endless')).finiteRounds).toBe(false);
  });
  it('semua benar → sesi selesai; kombo & skor naik; combo menambah bonus', () => {
    const run = new MemoRun(makeCfg('practice', { mode: 'sequence', diff: 'easy', rounds: 10, seed: 'abc' }));
    let end: ReturnType<typeof play> = null;
    for (let i = 0; i < 10; i++) end = play(run, true);
    expect(end).toBe('completed');
    expect(run.correct).toBe(10); expect(run.bestCombo).toBe(10); expect(run.score).toBeGreaterThan(1000);
    const s = run.summary('completed', player);
    expect(s.done).toBe(true); expect(s.accuracy).toBe(1); expect(s.total).toBe(10); expect(s.plannedRounds).toBe(10);
  });
  it('3 salah di sesi non-latihan → failed; salah memutus kombo', () => {
    const run = new MemoRun(makeCfg('daily', { seed: 'memo-daily-2026-01-01' }));
    expect(play(run, false)).toBeNull(); expect(run.lives).toBe(2); expect(run.combo).toBe(0);
    expect(play(run, false)).toBeNull();
    expect(play(run, false)).toBe('failed');
    const s = run.summary('failed', player);
    expect(s.failed).toBe(true); expect(s.done).toBe(false); expect(s.livesLost).toBe(3);
  });
  it('endless selalu done=true walau berhenti; latihan tidak kehilangan nyawa', () => {
    const run = new MemoRun(makeCfg('endless', { seed: 'e1' }));
    play(run, true); run.stopped = true;
    expect(run.summary('completed', player).done).toBe(true);
    const pr = new MemoRun(makeCfg('practice', { mode: 'snapshot' }));
    for (let i = 0; i < 5; i++) play(pr, false);
    expect(pr.lives).toBe(Infinity); expect(pr.livesLost).toBe(0);
  });
  it('boss memakai 5 fase × 2 ronde dalam urutan mode yang benar', () => {
    const run = new MemoRun(makeCfg('boss'));
    const modes: string[] = [];
    for (let i = 0; i < 10; i++) { const r = run.begin(); modes.push(r.mode); solveInput(run); run.answer({ timedOut: false, elapsedMs: 500 }); run.advance(); }
    expect(modes).toEqual(Core.BOSS_PHASES.flatMap((ph: { mode: string }) => [ph.mode, ph.mode]));
  });
  it('seed sama → ronde sama (deterministik)', () => {
    const a = new MemoRun(makeCfg('practice', { mode: 'glitch', seed: 'fixed' }));
    const b = new MemoRun(makeCfg('practice', { mode: 'glitch', seed: 'fixed' }));
    for (let i = 0; i < 4; i++) {
      expect(JSON.stringify(a.begin())).toBe(JSON.stringify(b.begin()));
      solveInput(a); solveInput(b); a.answer({ timedOut: false, elapsedMs: 100 }); b.answer({ timedOut: false, elapsedMs: 100 }); a.advance(); b.advance();
    }
  });
  it('ronde preset (duel online) dipakai apa adanya', () => {
    const src = new MemoRun(makeCfg('duel', { mode: 'sequence', seed: 'room-1', rounds: 10 }));
    const rounds = [src.begin()];
    const dst = new MemoRun(makeCfg('duel', { mode: 'sequence', seed: 'other', rounds: 10 }), rounds);
    expect(JSON.stringify(dst.begin())).toBe(JSON.stringify(rounds[0]));
  });
  it('hint: potong pilihan, tidak pernah membuang jawaban benar; mengurangi jatah & mengurangi skor', () => {
    let tested = 0;
    for (let s = 0; s < 40 && tested < 6; s++) {
      const run = new MemoRun(makeCfg('daily', { seed: 'h' + s }));
      for (let i = 0; i < 10 && tested < 6; i++) {
        const r = run.begin();
        if (r.recall.type !== 'choice') { solveInput(run); run.answer({ timedOut: false, elapsedMs: 10 }); run.advance(); continue; }
        const fx = run.hint('x');
        expect(fx?.kind).toBe('choice');
        if (fx?.kind === 'choice') expect(fx.removed).not.toContain(r.answer);
        expect(run.hintsLeft).toBe(2); expect(run.roundHints).toBe(1);
        run.input.choice = r.answer as number;
        const res = run.answer({ timedOut: false, elapsedMs: 10 });
        expect(res.correct).toBe(true); expect(res.scoreParts.penalty).toBeGreaterThan(0);
        tested++; break;
      }
    }
    expect(tested).toBeGreaterThan(0);
  });
  it('hint urutan (seq) mengisi prefiks yang benar', () => {
    for (let s = 0; s < 60; s++) {
      const run = new MemoRun(makeCfg('practice', { mode: 'sequence', diff: 'normal', seed: 'q' + s }));
      const r = run.begin();
      if (r.recall.type === 'seq' && (r.recall.need ?? 0) > 1) {
        const fx = run.hint('y');
        expect(fx).toEqual({ kind: 'seq-fill', upTo: 1 });
        expect(run.input.seq).toEqual((r.answer as string[]).slice(0, 1));
        return;
      }
    }
    throw new Error('tidak ada ronde seq ditemukan');
  });
  it('hint duel (jatah 0) → null', () => {
    const run = new MemoRun(makeCfg('duel', { mode: 'snapshot', seed: 'd' }));
    run.begin();
    expect(run.hint('z')).toBeNull();
  });
  it('solusi teks tersedia untuk setiap tipe recall', () => {
    const seen = new Set<string>();
    for (let s = 0; s < 80 && seen.size < 3; s++) {
      for (const m of Core.MODES as string[]) {
        const run = new MemoRun(makeCfg('practice', { mode: m, seed: 's' + s }));
        const r = run.begin();
        if (!seen.has(r.recall.type)) { seen.add(r.recall.type); expect(run.solution().length).toBeGreaterThan(0); }
      }
    }
    expect(seen.size).toBeGreaterThanOrEqual(3);
  });
});

describe('duel: ronde bersama', () => {
  it('buildDuelRounds deterministik, bersih JSON, sesuai jumlah; dua pemain memainkan ronde sama', () => {
    const cfg = makeCfg('duel', { mode: 'sequence', diff: 'hard', rounds: 10, seed: 'room-x' });
    const a = buildDuelRounds(cfg, 10); const b = buildDuelRounds(cfg, 10);
    expect(a).toHaveLength(10); expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
    expect(a.every((r) => r.mode === 'sequence' && r.diff === 'hard')).toBe(true);
    const p1 = new MemoRun(makeCfg('duel', { mode: 'sequence', diff: 'hard', rounds: 10, seed: 'lain' }), a);
    expect(p1.totalRounds).toBe(10);
    const seen: string[] = [];
    for (let i = 0; i < 10; i++) { seen.push(JSON.stringify(p1.begin())); solveInput(p1); p1.answer({ timedOut: false, elapsedMs: 100 }); p1.advance(); }
    expect(seen).toEqual(a.map((r) => JSON.stringify(r)));
  });
  it('duel tanpa nyawa: salah terus tetap sampai ronde terakhir', () => {
    const cfg = makeCfg('duel', { mode: 'snapshot', rounds: 10, seed: 'r' });
    const run = new MemoRun(cfg, buildDuelRounds(cfg, 10));
    let end: ReturnType<typeof play> = null;
    for (let i = 0; i < 10; i++) end = play(run, false);
    expect(end).toBe('completed'); expect(run.wrong).toBe(10);
  });
});

describe('Phases', () => {
  it('menjalankan event pada waktunya lalu onEnd tepat sekali', () => {
    const log: string[] = [];
    const p = new Phases();
    p.start('x', 100, { events: [{ at: 40, fn: () => log.push('e40') }, { at: 90, fn: () => log.push('e90') }], onEnd: () => log.push('end') });
    for (let i = 0; i < 4; i++) p.tick(40);
    expect(log).toEqual(['e40', 'e90', 'end']);
    expect(p.phase).toBeNull();
  });
  it('skip melompat ke akhir; stop tidak memanggil onEnd; fase baru di onEnd tidak terhapus', () => {
    const log: string[] = [];
    const p = new Phases();
    p.start('a', 1000, { onEnd: () => { log.push('a'); p.start('b', 50, { onEnd: () => log.push('b') }); } });
    p.skip(); p.tick(1);
    expect(log).toEqual(['a']); expect(p.phase?.name).toBe('b');
    p.tick(60); expect(log).toEqual(['a', 'b']);
    p.start('c', 10, { onEnd: () => log.push('c') });
    expect(p.stop()).toBe(0); p.tick(100); expect(log).toEqual(['a', 'b']);
  });
});

const sess = (o: Partial<Session> = {}): Session => ({
  type: 'standard', practice: false, mode: 'snapshot', diff: 'normal', plannedRounds: 10, rounds: 10, total: 10, correct: 10,
  score: 1500, bestCombo: 10, hints: 0, accuracy: 1, avgMs: 3000, totalMs: 30000, failed: false, done: true, stopped: false,
  livesLost: 0, seed: 's', dateKey: null, name: 'U', icon: '🦊', maxSeqLen: 0, modesSeen: ['snapshot'], ...o
});

describe('data: pencapaian, kunci papan, payload', () => {
  it('12 pencapaian dengan id unik', () => {
    expect(ACH).toHaveLength(12);
    expect(new Set(ACH.map((a) => a.id)).size).toBe(12);
  });
  it('sesi sempurna Snapshot membuka first, sharp, nomistakes, combo10', () => {
    const ids = evalAch(sess(), { modes: {}, maxSeqLen: 0 }).map((a) => a.id);
    expect(ids).toEqual(expect.arrayContaining(['first', 'sharp', 'nomistakes', 'combo10']));
    expect(ids).not.toContain('expert'); expect(ids).not.toContain('marathon');
  });
  it('pencapaian yang sudah dimiliki tidak muncul lagi; allmodes butuh enam mode', () => {
    expect(evalAch(sess(), { modes: {}, maxSeqLen: 0 }, { first: 1 }).map((a) => a.id)).not.toContain('first');
    const six = Object.fromEntries((Core.MODES as string[]).map((m) => [m, 1]));
    expect(evalAch(sess(), { modes: six, maxSeqLen: 0 }).map((a) => a.id)).toContain('allmodes');
    expect(evalAch(sess(), { modes: { snapshot: 1 }, maxSeqLen: 0 }).map((a) => a.id)).not.toContain('allmodes');
  });
  it('seqmaster dari counters; mindcore hanya boss selesai; duelwin dari argumen', () => {
    expect(evalAch(sess(), { modes: {}, maxSeqLen: 7 }).map((a) => a.id)).toContain('seqmaster');
    expect(evalAch(sess({ type: 'boss' }), { modes: {}, maxSeqLen: 0 }).map((a) => a.id)).toContain('mindcore');
    expect(evalAch(sess({ type: 'boss', done: false, failed: true }), { modes: {}, maxSeqLen: 0 }).map((a) => a.id)).not.toContain('mindcore');
    expect(evalAch(sess({ type: 'duel' }), { modes: {}, maxSeqLen: 0 }, {}, true).map((a) => a.id)).toContain('duelwin');
  });
  it('boardKey/remoteKey sama dengan aslinya', () => {
    expect(boardKey(sess())).toBe('std|snapshot|normal|10');
    expect(remoteKey(sess())).toBe('std_snapshot_normal_10');
    expect(remoteKey(sess({ type: 'daily', dateKey: '2026-12-03' }))).toBe('daily_2026-12-03');
    expect(remoteKey(sess({ type: 'endless' }))).toBe('endless');
    expect(remoteKey(sess({ type: 'boss' }))).toBe('boss');
  });
  it('payload: latihan → null; field sesuai hasOnly rules; angka bulat', () => {
    expect(sessionPayload(sess({ practice: true }), false)).toBeNull();
    const p = sessionPayload(sess({ score: 1234.6, accuracy: 0.95, totalMs: 2999.4 }), false)!;
    expect(Object.keys(p).sort()).toEqual(['accP', 'bestCombo', 'bk', 'correct', 'dateKey', 'diff', 'done', 'failed', 'livesLost', 'maxSeqLen', 'mode', 'modesSeen', 'plannedRounds', 'score', 'total', 'totalMs', 'type', 'won'].sort());
    expect(Number.isInteger(p.score)).toBe(true); expect(p.accP).toBe(950); expect(Number.isInteger(p.totalMs)).toBe(true);
    expect(sessionPayload(sess({ type: 'duel' }), true)!.bk).toBe('');
  });
  it('nama Memo: validasi & fallback', () => {
    expect(normName('Bintang').ok).toBe(true);
    expect(normName('ab').ok).toBe(false);
    expect(normName('😀😀😀').ok).toBe(false);
    expect(normName('A'.repeat(15)).ok).toBe(false);
    const f = normName(fallbackName('abc-DEF_123456789xyz'));
    expect(f.ok).toBe(true);
    expect(fallbackName('xy')).toMatch(/^P/);
  });
});
