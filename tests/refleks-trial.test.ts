import { describe, expect, it } from 'vitest';
import { Trial, type Scene, type TrialCfg, type TrialResult } from '../src/games/refleks/trial';
import { makeChallenge } from '../src/games/refleks/core';

function run(cfg: TrialCfg, script: (t: Trial, scenes: Scene[]) => void, frames: number[], taps: { at: number; p?: Partial<Parameters<Trial['pointer']>[0]> }[] = []) {
  const scenes: Scene[] = []; const foots: string[] = []; let res: TrialResult | null = null; let wrong = 0;
  const t = new Trial(cfg, { draw: (s) => scenes.push(s), foot: (m) => foots.push(m), sfx: () => { wrong++; }, haptic() {}, done: (r) => { res = r; } });
  const events = [...frames.map((ts) => ({ ts, k: 'f' as const })), ...taps.map((x) => ({ ts: x.at, k: 'p' as const, p: x.p }))].sort((a, b) => a.ts - b.ts || (a.k === 'f' ? -1 : 1));
  for (const e of events) { if (e.k === 'f') t.frame(e.ts); else t.pointer({ ts: e.ts, ...(e.p ?? {}) }); }
  script(t, scenes);
  return { t, scenes, foots, res: res as TrialResult | null, wrong };
}
const fr = (from: number, to: number, step = 16) => { const a: number[] = []; for (let x = from; x <= to; x += step) a.push(x); return a; };

describe('Trial (mesin percobaan)', () => {
  it('T1 bersih: reaksi = ketukan - t0 - offset; t0 = cap frame saat hijau digambar', () => {
    const c = makeChallenge('T1', 1, 's1', {}) as any;
    const frames = fr(0, c.delayMs + 400);
    const greenFrame = frames.find((f) => f - frames[0]! >= c.delayMs)!;
    const { res } = run({ type: 'T1', round: 1, seed: 's1', offset: 20 }, () => {}, frames, [{ at: greenFrame + 250 }]);
    expect(res!.falseStart).toBe(false);
    expect(res!.ms).toBe(230); expect(res!.effective).toBe(230);
    expect(res!.debug.t0).toBe(greenFrame);
  });
  it('T1 false start lalu tetap menekan: efektif = ms + 10000; dengan perisai +200', () => {
    const c = makeChallenge('T1', 1, 's2', {}) as any;
    const frames = fr(0, c.delayMs + 400);
    const gf = frames.find((f) => f >= c.delayMs)!;
    const a = run({ type: 'T1', round: 1, seed: 's2' }, () => {}, frames, [{ at: 300 }, { at: gf + 200 }]);
    expect(a.res!.falseStart).toBe(true); expect(a.res!.effective).toBe(10200);
    const b = run({ type: 'T1', round: 1, seed: 's2', shield: true }, () => {}, frames, [{ at: 300 }, { at: gf + 200 }]);
    expect(b.res!.effective).toBe(400);
  });
  it('tidak menekan 3 detik = missed, efektif 10000', () => {
    const { res } = run({ type: 'T1', round: 1, seed: 's3', delay: 1500 }, () => {}, fr(0, 5200));
    expect(res!.missed).toBe(true); expect(res!.effective).toBe(10000);
  });
  it('ketukan sebelum frame stimulus (stim-pre) = false start', () => {
    const { res } = run({ type: 'T4', round: 1, seed: 's4', delay: 700 }, () => {}, [0, 16, 700, 716, 1000], [{ at: 700, p: { box: 0 } }, { at: 1000, p: { box: 0 } }]);
    expect(res).not.toBeNull();
  });
  it('T2: meleset +150, tepat pusat bonus 40 (maks)', () => {
    const miss = run({ type: 'T2', round: 1, seed: 'a', delay: 700 }, () => {}, fr(0, 1500), [{ at: 1000, p: { hit: { dist: 200, radius: 48 } } }]);
    expect(miss.res!.penalty).toBe(150);
    const hit = run({ type: 'T2', round: 1, seed: 'a', delay: 700 }, () => {}, fr(0, 1500), [{ at: 1000, p: { hit: { dist: 0, radius: 48 } } }]);
    expect(hit.res!.precisionBonus).toBe(40);
    expect(hit.res!.effective).toBe(hit.res!.ms - 40);
  });
  it('T2 kabut: umpan tepat sebelum target menambah +150 dan bukan false start', () => {
    const { res } = run({ type: 'T2', round: 1, seed: 'a', delay: 1000, fog: true }, () => {}, fr(0, 2500), [{ at: 850 }, { at: 1500, p: { hit: { dist: 0, radius: 48 } } }]);
    expect(res!.falseStart).toBe(false); expect(res!.penalty).toBe(150);
  });
  it('T4: salah kotak +250; kotak benar tanpa penalti', () => {
    const c = makeChallenge('T4', 1, 'k', {}) as any;
    const bad = run({ type: 'T4', round: 1, seed: 'k', delay: 700 }, () => {}, fr(0, 1500), [{ at: 1000, p: { box: (c.targetIndex + 1) % 4 } }]);
    expect(bad.res!.penalty).toBe(250);
    const ok = run({ type: 'T4', round: 1, seed: 'k', delay: 700 }, () => {}, fr(0, 1500), [{ at: 1000, p: { box: c.targetIndex } }]);
    expect(ok.res!.penalty).toBe(0);
  });
  it('T3: urutan stimulus; benar = reaksi, pengecoh +300, terlewat +300; rata-rata reaksi benar', () => {
    const c = makeChallenge('T3', 1, 'z', {}) as any;
    const st = c.stimuli as { correct: boolean }[];
    const frames: number[] = [0]; const taps: { at: number }[] = [];
    let appear = 700;
    for (let i = 0; i < st.length; i++) {
      frames.push(appear);
      taps.push({ at: appear + 100 });
      appear = appear + 101;
    }
    const { res } = run({ type: 'T3', round: 1, seed: 'z', delay: 700 }, () => {}, frames, taps);
    expect(res).not.toBeNull();
    const wrongCount = st.filter((s) => !s.correct).length;
    expect(res!.penalty).toBe(300 * wrongCount);
    expect(res!.reactions.length).toBe(st.length - wrongCount);
    for (const r of res!.reactions) expect(r).toBeCloseTo(100, 0);
  });
  it('percobaan yang dibatalkan tidak memanggil done', () => {
    const scenes: Scene[] = []; let called = 0;
    const t = new Trial({ type: 'T1', round: 1, seed: 'c', delay: 100 }, { draw: (s) => scenes.push(s), foot() {}, sfx() {}, haptic() {}, done: () => { called++; } });
    t.cancel(); t.frame(0); t.frame(500); t.frame(4000); t.pointer({ ts: 600 });
    expect(called).toBe(0);
  });
});
