import { describe, expect, it } from 'vitest';
import * as K from '../src/games/kata/core';
import { hitungSkor, skorProyeksi, tinjau } from '../src/games/kata/skor';

const ANS = ['saat', 'beda', 'ragu', 'kaki', 'lama', 'maaf'];
const row = (g: string): K.Row => ({ kata: g, status: K.gradeGuess('saat', g) });

describe('skor Katakunci', () => {
  it('tebakan pertama benar = nilai maksimum', () => {
    expect(hitungSkor([row('saat')], ANS, 5, 0, true)).toMatchObject({ dasar: 200, sisa: 400, tajam: 200, cepat: 300, konsisten: 50, bersih: 50, total: 1200 });
  });
  it('gagal = 0; waktu dan salah ketik mengurangi', () => {
    expect(hitungSkor([row('beda')], ANS, 5, 1000, true).total).toBe(0);
    const r = hitungSkor([row('saat')], ANS, 5, 200000, false);
    expect(r.cepat).toBe(0); expect(r.bersih).toBe(0);
  });
  it('tebakan benar dihitung Tajam walau kandidat tinggal satu', () => {
    expect(tinjau([row('lama'), row('saat')], ['saat', 'lama']).langkah[1]!.efisiensi).toBe('Tajam');
  });
  it('proyeksi sama dengan skor akhir bila tebakan berikutnya benar, dan tak pernah lebih kecil', () => {
    const rows = [row('beda')];
    expect(skorProyeksi(rows, ANS, 5, 9000, true)).toBe(hitungSkor([...rows, row('saat')], ANS, 5, 9000, true).total);
    expect(skorProyeksi(rows, ANS, 5, 9000, true)).toBeGreaterThanOrEqual(hitungSkor([...rows, row('ragu'), row('saat')], ANS, 5, 9000, true).total);
  });
});
