import * as K from './core';
import { TYPES, type TrialResult, type TType } from './trial';

/* Aturan skor mode solo (murni, diuji di tests/refleks-solo.test.ts). */

export const UJI_TRIALS = 5;
export const DAILY_TRIALS = 7;
export const MARATHON_MS = 60000;
export const CALIB_MAX = 80;

const clean = (t: TrialResult): boolean => !t.falseStart && !t.missed;

export function summarizeUji(trials: readonly TrialResult[]) {
  const samples = trials.filter(clean).map((t) => Number(t.ms) || 0);
  const avg = samples.length ? samples.reduce((a, b) => a + b, 0) / samples.length : 0;
  return {
    samples, avg, best: samples.length ? Math.min(...samples) : 0, median: K.median(samples), consistency: K.consistency(samples),
    score: Math.round(Math.max(0, 1000 - avg) * 10),
    /** Rules: uji butuh 3-5 sampel dan rata-rata >= 100 ms. */
    eligible: samples.length >= 3 && avg >= 100
  };
}

/** Kombo naik bila percobaan bersih dan efektif < 400 ms; selain itu kembali ke 1 (maks 5). */
export const nextCombo = (combo: number, r: Pick<TrialResult, 'falseStart' | 'missed' | 'effective'> & { penalty?: number }, requireNoPenalty: boolean): number => {
  const ok = !r.falseStart && !r.missed && (!requireNoPenalty || !r.penalty) && r.effective < 400;
  return ok ? Math.min(5, combo + 1) : 1;
};

export const marathonDelay = (round: number): number => Math.max(900, 1500 - Math.floor(round / 3) * 120);
export const marathonType = (round: number): TType => TYPES[(round - 1) % 4]!;

export const dailyType = (dailySeed: number, round: number): TType => TYPES[K.mulberry32(String(dailySeed) + '-' + round).int(4)]!;
export const dailyKey = (d: Date = new Date()): string => K.wibDateKey(d);

/** Kalibrasi ketuk-irama: median selisih (ketukan - kilatan) dalam +-300 ms, dibatasi 0..80 ms. */
export function calibrationOffset(asyncs: readonly number[]): number {
  const ok = asyncs.filter((x) => Number.isFinite(x) && Math.abs(x) <= 300);
  if (ok.length < 4) return 0;
  return Math.round(Math.min(CALIB_MAX, Math.max(0, K.median(ok))));
}
