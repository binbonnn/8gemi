import { hashSeed, mulberry32, wibDateKey, type Rng } from '../kata/core';

/* Inti logika murni Susun Kata (port susun-core.js; tanpa DOM/jaringan).
   Parity diuji di tests/susun-core.parity.test.ts. */
export { hashSeed, mulberry32, wibDateKey };

export interface SWords { kata: Record<number, string[]>; kunci: string[] }
export interface Dict { kata: Record<number, string[]>; kunci: string[]; kamus: Set<string>; indeks: Map<string, string[]> }
export interface Rack { seed: number; kataKunci: string; huruf: string[]; kataValid: string[]; emas: number[]; skorMaks: number }
export interface LevelCfg { nomor: number; ukuran: number; joker: boolean; minPanjang: number; wajib: string | null; durasi: number; seed: number }
export type WStatus = 'unik' | 'bersama' | 'ditolak';

export const VALUES: Record<string, number> = {
  a: 1, n: 1, i: 1, e: 1, r: 1, t: 1, s: 1, k: 1, u: 1, d: 1, m: 1, l: 1, p: 2, b: 2, g: 2, h: 2, o: 2, y: 2, c: 3, j: 3, w: 3, f: 4, v: 4, z: 4, q: 5, x: 5
};
export const LENGTH_MULT: Record<number, number> = { 3: 1, 4: 1.5, 5: 2, 6: 3, 7: 4, 8: 5 };
export const MIN_KATA: Record<number, number> = { 6: 18, 7: 25, 8: 35 };
export const COMBO = [1, 1.2, 1.4, 1.6, 1.8, 2, 2];
const VOKAL = new Set(['a', 'i', 'u', 'e', 'o']);
const ABJAD = 'abcdefghijklmnopqrstuvwxyz'.split('');

const toNumber = (v: unknown, fb: number): number => { const n = Number(v); return v === null || v === undefined || v === '' || !Number.isFinite(n) ? fb : n; };
const sig = (w: string): string => w.split('').sort().join('');

/** Bangun kamus + indeks (sig → kata) dari data mentah. */
export function buildDict(w: SWords): Dict {
  const kamus = new Set<string>(), indeks = new Map<string, string[]>();
  for (const len of Object.keys(w.kata)) for (const k of w.kata[Number(len)]!) {
    if (kamus.has(k)) continue;
    kamus.add(k);
    const s = sig(k), l = indeks.get(s);
    if (l) l.push(k); else indeks.set(s, [k]);
  }
  return { ...w, kamus, indeks };
}

export const dailySeed = (dateKey: string, ukuran = 7): number => hashSeed('susun:' + (dateKey || wibDateKey(new Date())) + ':' + (ukuran || 7));
export const normWord = (v: unknown): string => String(v ?? '').toLowerCase().trim();
const toLetters = (v: unknown): string[] => (Array.isArray(v) ? v.slice() : String(v ?? '').split(''));
function counts(letters: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  toLetters(letters).forEach((ch) => { if (ch && ch !== '?') out[ch] = (out[ch] || 0) + 1; });
  return out;
}
export function fits(word: string, letters: unknown): boolean {
  const need = counts(word), have = counts(letters);
  return Object.keys(need).every((k) => (have[k] || 0) >= need[k]!);
}
export function nilaiHuruf(letters: unknown): number { let t = 0; toLetters(letters).forEach((ch) => { if (ch && ch !== '?') t += VALUES[ch] || 1; }); return t; }

export interface ScoreIn { kata?: string; huruf?: string[]; emas?: boolean; kombo?: number; keyword?: boolean; shortIndex?: number }
/** Skor satu kata: pembulatan sekali di akhir; bonus kata kunci +50 tidak dikalikan (L3.1.1). */
export function scoreWord(o: ScoreIn = {}): number {
  const letters = Array.isArray(o.huruf) ? o.huruf : String(o.kata || '').split('');
  const panjang = letters.length, pengali = LENGTH_MULT[panjang] || 1;
  const kombo = toNumber(o.kombo, 1), shortIndex = toNumber(o.shortIndex, 0);
  const shortFactor = panjang === 3 && shortIndex >= 8 ? 0.5 : 1;
  let skor = Math.floor(nilaiHuruf(letters) * pengali * (o.emas ? 2 : 1) * kombo * shortFactor);
  if (o.keyword) skor += 50;
  return skor;
}
export function finalizeWordScore(w: { skorDasar?: number; bonusKunci?: number } | null, unik: boolean): number {
  const dasar = Math.max(0, toNumber(w?.skorDasar, 0)), bonus = Math.max(0, toNumber(w?.bonusKunci, 0));
  return Math.floor(Math.max(0, dasar - bonus) * (unik ? 1.5 : 1)) + bonus;
}
export function comboMultiplier(streak: unknown): number { const i = Math.max(0, Math.floor(toNumber(streak, 0))); return COMBO[Math.min(i, COMBO.length - 1)]!; }
export const shortWordFactor = (index: unknown): number => (toNumber(index, 0) >= 8 ? 0.5 : 1);

const popcount = (m: number): number => { let n = 0; while (m) { n += m & 1; m >>= 1; } return n; };

/** Semua kata valid yang tersusun dari ubin; '?' (Joker) dicoba untuk tiap huruf. */
export function subwordsOf(d: Dict, letters: unknown, joker = true): string[] {
  const arr = toLetters(letters), jokerAt = arr.indexOf('?');
  if (jokerAt >= 0 && joker) {
    const union = new Set<string>(), hasil: string[] = [];
    for (const ch of ABJAD) { const g = arr.slice(); g[jokerAt] = ch; for (const w of subwordsOf(d, g, false)) if (!union.has(w)) { union.add(w); hasil.push(w); } }
    return hasil.sort();
  }
  const n = arr.length, seen = new Set<string>(), out: string[] = [];
  for (let mask = 1; mask < 1 << n; mask++) {
    if (popcount(mask) < 3) continue;
    const picked: string[] = [];
    for (let i = 0; i < n; i++) if (mask & (1 << i)) picked.push(arr[i]!);
    const list = d.indeks.get(picked.sort().join('')) || [];
    for (const w of list) if (!seen.has(w) && fits(w, arr)) { seen.add(w); out.push(w); }
  }
  return out.sort();
}

export interface Check { ok: boolean; reason: 'panjang' | 'kamus' | 'huruf' | 'joker' | null; joker: string[] }
export function checkWord(d: Dict, kata: unknown, letters: unknown, jokerHuruf?: string): Check {
  const word = normWord(kata), arr = toLetters(letters);
  if (word.length < 3 || word.length > arr.length || !/^[a-z]+$/.test(word)) return { ok: false, reason: 'panjang', joker: [] };
  if (!d.kamus.has(word)) return { ok: false, reason: 'kamus', joker: [] };
  const jokerAt = arr.indexOf('?');
  if (jokerAt < 0) { const f = fits(word, arr); return { ok: f, reason: f ? null : 'huruf', joker: [] }; }
  const pilihan: string[] = [];
  for (const ch of ABJAD) { const g = arr.slice(); g[jokerAt] = ch; if (fits(word, g)) pilihan.push(ch); }
  if (jokerHuruf) { const c = normWord(jokerHuruf).charAt(0), ok = pilihan.includes(c); return { ok, reason: ok ? null : 'joker', joker: pilihan }; }
  return { ok: pilihan.length > 0, reason: pilihan.length ? null : 'huruf', joker: pilihan };
}

export const jumlahVokal = (letters: unknown): number => toLetters(letters).filter((ch) => VOKAL.has(ch)).length;
export function kataValidEmas(letters: unknown, kataValid: string[]): { indeks: number; huruf: string; dipakai: number }[] {
  const o = Array.isArray(letters) ? letters.join('') : String(letters ?? ''), hasil = [];
  for (let i = 0; i < o.length; i++) {
    if (o.charAt(i) === '?') continue;
    let used = 0; kataValid.forEach((w) => { if (w.includes(o.charAt(i))) used++; });
    hasil.push({ indeks: i, huruf: o.charAt(i), dipakai: used });
  }
  return hasil;
}
/** Skor maksimum rak: tanpa Emas, kombo, Joker. */
export function rackScoreMaximum(d: Dict, rack: { huruf: string[]; kataKunci?: string; kataValid?: string[] }): number {
  const kunci = normWord(rack.kataKunci || ''), valid = rack.kataValid || subwordsOf(d, rack.huruf);
  let total = 0; valid.forEach((w) => { total += scoreWord({ kata: w, kombo: 1, keyword: w === kunci }); });
  return total;
}
export const vokalLolos = (ukuran: number, j: number): boolean => (ukuran === 8 ? j >= 3 && j <= 4 : j >= 2 && j <= 4);

const bobotCache = new WeakMap<Dict, Map<string, number>>();
function bobotKunci(d: Dict, kw: string): number {
  let m = bobotCache.get(d); if (!m) bobotCache.set(d, (m = new Map()));
  let v = m.get(kw);
  if (v == null) { const huruf = kw.split(''); v = Math.pow(Math.max(1, rackScoreMaximum(d, { huruf, kataKunci: kw, kataValid: subwordsOf(d, huruf) })), 0.7); m.set(kw, v); }
  return v;
}
function pickWeighted(d: Dict, list: string[], rng: Rng): string | null {
  if (!list.length) return null;
  let total = 0; const bobot = list.map((k) => { const b = bobotKunci(d, k); total += b; return b; });
  let x = rng() * total;
  for (let i = 0; i < list.length; i++) { x -= bobot[i]!; if (x <= 0) return list[i]!; }
  return list[list.length - 1]!;
}
/** Generator rak. `recent` = kata kunci 100 rak terakhir (dipegang pemanggil). */
export function generateRack(d: Dict, seed: unknown, ukuran: number, o: { recent?: string[]; attempts?: number } = {}): Rack | null {
  ukuran = toNumber(ukuran, 7);
  if (MIN_KATA[ukuran] == null) return null;
  const recent = o.recent || [];
  const daftar = d.kunci.filter((k) => k.length === ukuran && !recent.includes(k));
  if (!daftar.length) return null;
  const rng = mulberry32(seed), attempts = toNumber(o.attempts, 120), butuh = MIN_KATA[ukuran]!, jumlahEmas = ukuran === 8 ? 2 : 1;
  for (let a = 0; a < attempts; a++) {
    const kw = pickWeighted(d, daftar, rng); if (!kw) break;
    const asli = kw.split(''); let acak = asli.slice();
    for (let t = 0; t < 24 && acak.join('') === kw; t++) acak = rng.shuffle(asli);
    if (acak.join('') === kw) continue;
    if (!vokalLolos(ukuran, jumlahVokal(acak))) continue;
    const kataValid = subwordsOf(d, acak);
    if (kataValid.length < butuh || !kataValid.includes(kw)) continue;
    const emasInfo = kataValidEmas(acak, kataValid).filter((x) => x.dipakai >= 5);
    if (emasInfo.length < jumlahEmas) continue;
    const emas = rng.shuffle(emasInfo).slice(0, jumlahEmas).map((x) => x.indeks);
    return { seed: Number(seed), kataKunci: kw, huruf: acak, kataValid, emas, skorMaks: rackScoreMaximum(d, { huruf: acak, kataKunci: kw, kataValid }) };
  }
  return null;
}
/** Jadwal pergeseran Huruf Emas pada detik 30 dan 60 (L3.1.3). */
export function goldSchedule(seed: unknown, ukuran: unknown, emasAwal: number | number[]): { detik: number; indeks: number[] }[] {
  const rng = mulberry32(hashSeed('emas:' + seed)), n = toNumber(ukuran, 7);
  let prev = Array.isArray(emasAwal) ? emasAwal.slice() : [toNumber(emasAwal, 0)];
  const hasil: { detik: number; indeks: number[] }[] = [];
  for (const detik of [30, 60]) {
    let pool: number[] = []; for (let i = 0; i < n; i++) if (!prev.includes(i)) pool.push(i);
    pool = rng.shuffle(pool);
    const next = pool.slice(0, Math.min(prev.length, pool.length));
    hasil.push({ detik, indeks: next }); prev = next.slice();
  }
  return hasil;
}
export function starThresholds(maks: unknown): { satu: number; dua: number; tiga: number } {
  const m = Math.max(0, toNumber(maks, 0));
  return { satu: Math.floor(m * 0.25), dua: Math.floor(m * 0.4), tiga: Math.floor(m * 0.55) };
}
export function rankStars(skor: unknown, maks: unknown): 0 | 1 | 2 | 3 {
  const t = starThresholds(maks), s = toNumber(skor, 0);
  return s >= t.tiga ? 3 : s >= t.dua ? 2 : s >= t.satu ? 1 : 0;
}
export function levelConfig(nomor: unknown): LevelCfg {
  const n = Math.max(1, Math.min(30, Math.floor(toNumber(nomor, 1)))), rng = mulberry32(hashSeed('susun-level-' + n));
  return { nomor: n, ukuran: n <= 5 ? 6 : n <= 20 ? 7 : 8, joker: n >= 10, minPanjang: n >= 25 || n % 7 === 0 ? 4 : 3, wajib: n >= 12 ? ABJAD[rng.int(ABJAD.length)]! : null, durasi: n >= 20 ? 60 : 90, seed: hashSeed('susun-level-' + n + '-rack') };
}
export function unikList(daftar: unknown): string[] {
  const seen = new Set<string>(), out: string[] = [];
  (Array.isArray(daftar) ? daftar : []).forEach((it) => { const w = normWord(it); if (!w || seen.has(w)) return; seen.add(w); out.push(w); });
  return out;
}
/** Validasi ulang kata lawan saat pembeberan. */
export function verifyRaceWords(d: Dict, A: unknown, B: unknown): { a: { kata: string; status: WStatus }[]; b: { kata: string; status: WStatus }[]; status: Record<string, WStatus> } {
  const a = unikList(A), b = unikList(B), setB = new Set(b), status: Record<string, WStatus> = {};
  for (const w of a.concat(b)) status[w] = !d.kamus.has(w) ? 'ditolak' : a.includes(w) && setB.has(w) ? 'bersama' : 'unik';
  return { a: a.map((k) => ({ kata: k, status: status[k]! })), b: b.map((k) => ({ kata: k, status: status[k]! })), status };
}
export function pilihPetunjuk(rack: { kataValid: string[] }, ditemukan: unknown, o: { seed?: number; sudah?: string[] } = {}): { kata: string; awal: string; panjang: number } | null {
  const tidak = new Set<string>([...unikList(ditemukan), ...unikList(o.sudah)]);
  const valid = rack.kataValid || [];
  let kandidat = valid.filter((w) => !tidak.has(w) && w.length >= 4);
  if (!kandidat.length) kandidat = valid.filter((w) => !tidak.has(w) && w.length >= 3);
  if (!kandidat.length) return null;
  const tanda: Record<string, number> = {};
  valid.filter((w) => !tidak.has(w)).forEach((w) => { const k = w.charAt(0) + ':' + w.length; tanda[k] = (tanda[k] || 0) + 1; });
  const jelas = kandidat.filter((w) => tanda[w.charAt(0) + ':' + w.length] === 1);
  const pool = jelas.length ? jelas : kandidat;
  const rng = mulberry32((o.seed == null ? 1 : o.seed) ^ 0x5bd1e995);
  const teratas = pool.slice().sort((x, y) => y.length - x.length || scoreWord({ kata: y }) - scoreWord({ kata: x }) || x.localeCompare(y)).slice(0, Math.min(40, pool.length));
  const kata = rng.pick(teratas);
  return kata ? { kata, awal: kata.charAt(0), panjang: kata.length } : null;
}
export function kataTerlewat(rack: { kataValid: string[] }, ditemukan: unknown, batas = 5): { kata: string; skor: number }[] {
  const found = new Set((Array.isArray(ditemukan) ? ditemukan : []).map(normWord));
  const out = (rack.kataValid || []).filter((w) => !found.has(w)).map((w) => ({ kata: w, skor: scoreWord({ kata: w, kombo: 1 }) }));
  out.sort((x, y) => y.skor - x.skor || y.kata.length - x.kata.length || x.kata.localeCompare(y.kata));
  return out.slice(0, Math.max(0, toNumber(batas, 5)));
}
