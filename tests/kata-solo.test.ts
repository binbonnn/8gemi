import { describe, expect, it } from 'vitest';
import * as K from '../src/games/kata/core';
import * as S from '../src/games/kata/solo';
import words from '../src/games/kata/words.json';

const W = words as K.Words;
const base = { won: true, tries: 3, maks: 6, panjang: 5, ms: 20000, today: '20260110', firstRowAllH: false, invalid: false, mode: 'latihan' as const, harianKey: '' };

describe('Kata solo: statistik & lencana', () => {
  it('menang: hist, XP, lencana jitu/kilat', () => {
    const r = S.applySolo(S.emptyStats(), { ...base, tries: 2, ms: 10000 });
    expect(r.stats.hist['5:2']).toBe(1);
    expect(r.stats.xp).toBe(40 + 10 * 4);
    expect(r.newBadges).toEqual(expect.arrayContaining(['jitu', 'kilat']));
    expect(r.score).toBe(100 + 20 * 4 - 10);
  });
  it('kalah: 8 XP, tanpa skor, tanpa lencana', () => {
    const r = S.applySolo(S.emptyStats(), { ...base, won: false, tries: 6 });
    expect(r.stats.xp).toBe(8); expect(r.score).toBe(0); expect(r.newBadges).toEqual([]);
  });
  it('Pemanah Rapi setelah 10 kemenangan bersih', () => {
    let s = S.emptyStats(); let got: S.BadgeId[] = [];
    for (let i = 0; i < 10; i++) { const r = S.applySolo(s, { ...base, ms: 60000, tries: 4 }); s = r.stats; got = got.concat(r.newBadges); }
    expect(got).toContain('rapi');
    const dirty = S.applySolo({ ...S.emptyStats(), cleanWins: 9 }, { ...base, invalid: true });
    expect(dirty.newBadges).not.toContain('rapi');
  });
  it('streak WIB: 7 hari beruntun memberi lencana; lompat hari memutus', () => {
    const keys = ['20260104', '20260105', '20260106', '20260107', '20260108', '20260109', '20260110'];
    expect(S.streak(keys, '20260110')).toBe(7);
    expect(S.streak(keys, '20260111')).toBe(7);
    expect(S.streak(keys, '20260112')).toBe(0);
    expect(S.streak(['20260104', '20260106'], '20260106')).toBe(1);
    let s = S.emptyStats(); let last: S.BadgeId[] = [];
    for (const k of keys) { const r = S.applySolo(s, { ...base, mode: 'harian', harianKey: k, today: k, ms: 90000, tries: 5 }); s = r.stats; last = r.newBadges; }
    expect(last).toContain('streak7');
  });
  it('harian kalah tidak menambah dailyDates', () => {
    const r = S.applySolo(S.emptyStats(), { ...base, won: false, mode: 'harian', harianKey: '20260110' });
    expect(r.stats.dailyDates).toEqual([]);
  });
  it('normalizeStats menolak nilai rusak', () => {
    const s = S.normalizeStats({ played: -3, xp: 'x', hist: { a: 2, b: -1 }, badges: [1, 'jitu'] });
    expect(s.played).toBe(0); expect(s.xp).toBe(0); expect(s.hist).toEqual({ a: 2 }); expect(s.badges).toEqual(['jitu']);
  });
});

describe('Kata solo: Ekspedisi', () => {
  const mk = () => { const e = new S.Expedition('seed-1', W); e.begin(); return e; };
  it('lima sektor, modifier unik, integritas 3, energi 3', () => {
    const e = mk();
    expect(e.sectors).toHaveLength(5); expect(new Set(e.sectors.map((s) => s.modifier)).size).toBe(5);
    expect(e.integritas).toBe(3); expect(e.energi).toBe(3);
  });
  it('menang: skor, rantai, energi bertambah sisa (maks 8)', () => {
    const e = mk(); const r = e.finish(true, 4, 0);
    expect(r.nilai).toBe(200); expect(e.skor).toBe(200); expect(e.energi).toBe(7); expect(e.rantai).toBe(1);
    e.energi = 7; e.finish(true, 4, 0); expect(e.energi).toBe(8);
  });
  it('gagal: integritas -1, rantai putus, +1 energi; 3 gagal = over', () => {
    const e = mk(); e.rantai = 2;
    e.finish(false, 0, 0); expect(e.integritas).toBe(2); expect(e.rantai).toBe(0); expect(e.energi).toBe(4);
    e.finish(false, 0, 0); e.finish(false, 0, 0); expect(e.over).toBe(true);
  });
  it('bonus rantai sektor 3/4/5', () => {
    const e = mk(); e.rantai = 2; e.idx = 2;
    const r = e.finish(true, 0, 0); expect(r.bonus).toBe(0.1); expect(r.nilai).toBe(110);
  });
  it('Modul: biaya, sekali per sektor, efek, energi tidak cukup ditolak', () => {
    const e = mk(); e.energi = 8;
    const kata = 'rumah';
    expect(e.useModule('radar', kata, [])?.msg).toMatch(/pasti tidak ada/);
    expect(e.useModule('radar', kata, [])).toBeNull();
    expect(e.energi).toBe(6);
    expect(e.useModule('pemindai', kata, [])?.msg).toContain('Posisi 1');
    expect(e.energi).toBe(3);
    const before = e.maxTries;
    expect(e.useModule('cadangan', kata, [])).toBeNull(); // energi 3 < 4
    e.energi = 4; e.useModule('cadangan', kata, []); expect(e.maxTries).toBe(before + 1);
  });
  it('Pemindai melewati posisi yang sudah H', () => {
    const e = mk(); e.energi = 8;
    const rows = [{ kata: 'ruxxx', status: ['H', 'H', 'A', 'A', 'A'] as K.Mark[] }];
    expect(e.useModule('pemindai', 'rumah', rows)?.msg).toContain('Posisi 3');
  });
  it('Sinyal Lemah +1 percobaan; Waktu Kritis memberi bonus sisa waktu', () => {
    const e = mk();
    const i = e.sectors.findIndex((s) => s.modifier === 'Sinyal Lemah'); e.idx = i; e.begin();
    expect(e.maxTries).toBe(e.sector.maxTries + 1);
    const j = e.sectors.findIndex((s) => s.modifier === 'Waktu Kritis'); e.idx = j; e.begin();
    expect(e.finish(true, 2, 40000).nilai).toBe(100 + 50 + 20);
  });
  it('lencana Tanpa Modul hanya setelah 3 sektor beruntun tanpa Modul (sumber tidak pernah mencapainya)', () => {
    const e = mk(); e.finish(true, 1, 0); expect(e.tanpaModulBadge).toBe(false);
    e.advance(); e.begin(); e.finish(true, 1, 0); expect(e.tanpaModulBadge).toBe(false);
    e.advance(); e.begin(); e.finish(true, 1, 0); expect(e.tanpaModulBadge).toBe(true);
    e.advance(); e.begin(); e.useModule('radar', 'rumah', []); e.finish(true, 1, 0); expect(e.tanpaModulBadge).toBe(false);
  });
  it('skor Ekspedisi maksimum realistis ≤ 2000 (batas rules)', () => {
    const e = mk();
    for (let i = 0; i < 5; i++) { if (i) { e.advance(); e.begin(); } e.finish(true, e.maxTries - 1, e.sector.modifier === 'Waktu Kritis' ? 119000 : 0); }
    expect(e.skor).toBeLessThanOrEqual(2000);
  });
  it('applyExpedition: rekor, XP, penjelajah', () => {
    const r = S.applyExpedition(S.emptyStats(), 900, 5);
    expect(r.stats.bestExpedition).toBe(900); expect(r.stats.xp).toBe(90); expect(r.newBadges).toContain('penjelajah');
  });
});
