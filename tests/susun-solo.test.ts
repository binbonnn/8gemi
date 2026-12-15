// @vitest-environment node
import { describe, expect, it } from 'vitest';
import * as C from '../src/games/susun/core';
import { Round } from '../src/games/susun/play';
import * as S from '../src/games/susun/solo';
import raw from '../src/games/susun/words.json';

const D = C.buildDict(raw as unknown as C.SWords);
const mk = (seed = 5, extra: Partial<ConstructorParameters<typeof Round>[0]> = {}) => {
  const rack = C.generateRack(D, seed, 7)!;
  return { rack, r: new Round({ dict: D, rack, durasiMs: 90000, seed, bisaPetunjuk: true, ...extra }) };
};
const ketik = (r: Round, w: string) => { for (const ch of w) r.tambah(ch); return r.kirim(); };

describe('Round: input & skor', () => {
  it('kata valid: skor = scoreWord, kombo naik, duplikat tidak menambah', () => {
    const { rack, r } = mk();
    const [a, b] = rack.kataValid.filter((w) => w.length === 4 && !r.emas.some((i) => rack.huruf[i] && w.includes(rack.huruf[i]!)));
    const s1 = ketik(r, a!); expect(s1.t).toBe('ok');
    expect(r.skor).toBe(C.scoreWord({ kata: a!, kombo: 1 }));
    const s2 = ketik(r, a!); expect(s2.t).toBe('dobel'); expect(r.streak).toBe(1);
    if (b) { ketik(r, b); expect(r.streak).toBe(2); }
  });
  it('kata di luar kamus: ditolak, kombo putus, skor tetap', () => {
    const { rack, r } = mk();
    ketik(r, rack.kataValid.find((w) => w.length === 3)!);
    const s = r.skor, res = ketik(r, rack.huruf.slice(0, 4).join(''));
    if (res.t === 'tolak') { expect(r.streak).toBe(0); expect(r.skor).toBe(s); }
  });
  it('hapus & input kurang dari 3 huruf', () => {
    const { r } = mk(); r.tambah('a'); expect(r.kirim().t).toBe('kosong'); expect(r.hapus()).toBe(true); expect(r.input).toBe('');
  });
  it('ubin dipakai maksimal sekali', () => {
    const { rack, r } = mk(); const ch = rack.huruf[0]!;
    r.tambah(ch); const n = r.pilih.length; r.tambah(ch, 0); expect(r.pilih.length).toBe(rack.huruf.filter((x) => x === ch).length > 1 ? n + 1 : n);
  });
  it('Emas berpindah di detik 30 dan 60; acak memetakan Emas', () => {
    const { rack, r } = mk();
    expect(r.tick(29000)).toBe(-1); expect(r.tick(30000)).toBe(0); expect(r.emas).toEqual(r.jadwal[0]!.indeks); expect(r.tick(61000)).toBe(1);
    const lama = r.emas.map((i) => r.huruf[i]); r.acak(99);
    expect(r.emas.map((i) => r.huruf[i])).toEqual(lama); expect(r.huruf.slice().sort()).toEqual(rack.huruf.slice().sort());
  });
  it('Petunjuk: −15, maksimal 3, tidak di Harian/Race', () => {
    const { r } = mk(); expect(r.petunjuk()).toBeNull(); r.skor = 100;
    for (let i = 0; i < 3; i++) { const h = r.petunjuk(); expect(typeof h).toBe('object'); }
    expect(r.skor).toBe(55); expect(r.petunjuk()).toBeNull();
    const m = mk(5, { bisaPetunjuk: false }); m.r.skor = 100; expect(m.r.petunjuk()).toBeNull();
  });
  it('Kata Panjang: kata <5 huruf dicatat tapi tidak dihitung', () => {
    const { rack, r } = mk(8, { hanyaPanjang: true });
    const pendek = rack.kataValid.find((w) => w.length === 3)!, panjang = rack.kataValid.find((w) => w.length >= 5)!;
    const a = ketik(r, pendek); expect(a.t === 'ok' && a.entry.abaikan).toBe(true); expect(r.skor).toBe(0); expect(r.streak).toBe(0);
    ketik(r, panjang); expect(r.skor).toBeGreaterThan(0); expect(r.dihitung.length).toBe(1);
  });
  it('Level: minPanjang dan huruf wajib', () => {
    const { rack, r } = mk(8, { minPanjang: 4, wajib: 'z' });
    const tiga = rack.kataValid.find((w) => w.length === 3)!;
    expect(ketik(r, tiga)).toMatchObject({ t: 'tolak', alasan: 'pendek' });
    const empat = rack.kataValid.find((w) => w.length >= 4 && !w.includes('z'))!;
    expect(ketik(r, empat)).toMatchObject({ t: 'tolak', alasan: 'wajib' });
  });
  it('Joker: wajib pilih huruf pengganti, lalu kata bernilai tanpa nilai Joker', () => {
    const rack = C.generateRack(D, 5, 7)!, idx = [0, 1, 2, 3, 4, 5, 6].find((i) => !rack.emas.includes(i))!;
    const asli = rack.huruf[idx]!; rack.huruf[idx] = '?'; rack.kataValid = C.subwordsOf(D, rack.huruf);
    const r = new Round({ dict: D, rack, durasiMs: 90000, seed: 5, jokerIdx: idx });
    const w = rack.kataValid.find((x) => x.length === 4 && x.includes(asli))!;
    for (const ch of w) { const i = r.huruf.findIndex((h, k) => !r.pilih.includes(k) && h === ch); r.tambah(ch, i >= 0 ? i : undefined); }
    if (r.pilih.includes(idx) && !r.jokerHuruf) expect(r.kirim().t).toBe('joker');
    r.setJoker(asli);
    const s = r.kirim(); expect(s.t).toBe('ok');
  });
});

describe('Statistik & lencana', () => {
  const base = { mode: 'bebas' as const, skor: 300, bintang: 2, persen: 30, maks: 800, total: 40, kata: [{ kata: 'abc', keyword: false }] };
  it('ronde pertama memberi lencana pertama dan mencatat rekor', () => {
    const r = S.applyRound(S.emptyStats(), base);
    expect(r.newBadges).toContain('pertama'); expect(r.stats.bebasBest).toBe(300); expect(r.stats.bebasPlayed).toBe(1);
  });
  it('seratus kata, kata kunci, delapan huruf', () => {
    let st = S.emptyStats();
    st = S.applyRound(st, { ...base, kata: Array.from({ length: 100 }, (_, i) => ({ kata: i === 0 ? 'berkatane' : 'kata', keyword: i < 10 })) }).stats;
    expect(['seratus', 'kunci', 'panjang8'].every((b) => st.badges.includes(b))).toBe(true);
  });
  it('level: bintang tertinggi dipertahankan; 30 level → lencana', () => {
    let st = S.emptyStats();
    for (let l = 1; l <= 30; l++) st = S.applyRound(st, { ...base, mode: 'level', level: l, bintang: 1 }).stats;
    st = S.applyRound(st, { ...base, mode: 'level', level: 1, bintang: 3 }).stats;
    expect(st.level['1']).toBe(3); st = S.applyRound(st, { ...base, mode: 'level', level: 1, bintang: 1 }).stats; expect(st.level['1']).toBe(3);
    expect(st.levelCleared).toBe(30); expect(st.badges).toContain('level30');
  });
  it('streak harian berbasis hari WIB, 7 hari → lencana', () => {
    let st = S.emptyStats();
    const keys = ['20261201', '20261202', '20261203', '20261204', '20261205', '20261206', '20261207'];
    for (const k of keys) st = S.applyRound(st, { ...base, mode: 'harian', dateKey: k, skor: 1000 }).stats;
    expect(S.harianStreak(st, '20261207')).toBe(7); expect(S.harianStreak(st, '20261208')).toBe(7); expect(S.harianStreak(st, '20261209')).toBe(0);
    expect(st.badges).toContain('harian7'); expect(st.badges).toContain('skor1000');
  });
  it('lintas bulan/tahun tetap berurutan', () => {
    let st = S.emptyStats();
    for (const k of ['20261230', '20261231', '20270101']) st = S.applyRound(st, { ...base, mode: 'harian', dateKey: k }).stats;
    expect(S.harianStreak(st, '20270101')).toBe(3);
  });
  it('normalizeStats tahan data rusak', () => {
    expect(S.normalizeStats({ level: { 1: 9, 2: 'x' }, badges: 5, xp: 'abc' }).level).toEqual({ '1': 3, '2': 0 });
    expect(S.normalizeStats(null)).toEqual(S.emptyStats());
  });
});
