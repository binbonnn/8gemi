import * as K from './core';

/* Skor Katakunci (solo dan Balapan Sandi), murni. Hanya kata yang tertebak mendapat skor.
   Ketajaman diambil rata-rata, jadi menambah tebakan tidak bisa dipakai untuk menimbun poin. */

export const POIN = { dasar: 200, perSisa: 100, tajam: { Tajam: 200, Cukup: 100, Boros: 0 }, cepatMaks: 300, perDetik: 2, konsisten: 50, bersih: 50 } as const;
export interface Rincian { dasar: number; sisa: number; tajam: number; cepat: number; konsisten: number; bersih: number; total: number }
const NOL: Rincian = { dasar: 0, sisa: 0, tajam: 0, cepat: 0, konsisten: 0, bersih: 0, total: 0 };
const tepat = (r: K.Row): boolean => r.status.every((s) => s === 'H');

/** Tinjauan Informasi; tebakan yang benar selalu "Tajam" walau kandidatnya sudah tinggal satu. */
export function tinjau(rows: readonly K.Row[], answers: readonly string[]): K.Review {
  const rv = K.reviewCandidates(rows, answers);
  return { ...rv, langkah: rv.langkah.map((l, i) => (rows[i] && tepat(rows[i]!) ? { ...l, efisiensi: 'Tajam' } : l)) };
}

const konsisten = (rows: readonly K.Row[]): boolean => rows.every((r, i) => K.hardModeValid(rows.slice(0, i), r.kata));

function susun(tries: number, maks: number, labels: K.Review['langkah'][number]['efisiensi'][], patuh: boolean, ms: number, tanpaSalah: boolean): Rincian {
  const p = {
    dasar: POIN.dasar, sisa: POIN.perSisa * Math.max(0, maks - tries),
    tajam: Math.round(labels.reduce((a, l) => a + POIN.tajam[l], 0) / Math.max(1, labels.length)),
    cepat: Math.max(0, POIN.cepatMaks - POIN.perDetik * Math.floor(Math.max(0, ms) / 1000)),
    konsisten: patuh ? POIN.konsisten : 0, bersih: tanpaSalah ? POIN.bersih : 0
  };
  return { ...p, total: p.dasar + p.sisa + p.tajam + p.cepat + p.konsisten + p.bersih };
}

export function hitungSkor(rows: readonly K.Row[], answers: readonly string[], maks: number, ms: number, tanpaSalah: boolean): Rincian {
  const last = rows[rows.length - 1];
  if (!last || !tepat(last)) return { ...NOL };
  return susun(rows.length, maks, tinjau(rows, answers).langkah.map((l) => l.efisiensi), konsisten(rows), ms, tanpaSalah);
}

/** Skor langsung: nilai yang didapat bila tebakan berikutnya benar. 0 bila percobaan habis. */
export function skorProyeksi(rows: readonly K.Row[], answers: readonly string[], maks: number, ms: number, tanpaSalah: boolean): number {
  const last = rows[rows.length - 1];
  if (last && tepat(last)) return hitungSkor(rows, answers, maks, ms, tanpaSalah).total;
  if (rows.length >= maks) return 0;
  return susun(rows.length + 1, maks, [...tinjau(rows, answers).langkah.map((l) => l.efisiensi), 'Tajam'], konsisten(rows), ms, tanpaSalah).total;
}
