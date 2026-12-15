/* Inti logika murni Tebak Kata Angkasa (port kata-core.js; tanpa DOM/jaringan).
   Perilaku sama dengan sumber: parity diuji di tests/kata-core.parity.test.ts. */

export type Mark = 'H' | 'K' | 'A';
export interface Words { jawaban: Record<number, string[]>; valid: Record<number, string[]> }
export interface Row { kata: string; status: Mark[] }
export type Modifier = 'Sinyal Lemah' | 'Gravitasi Nol' | 'Waktu Kritis' | 'Kata Kembar' | 'Sektor Tenang';
export interface Sector { sektor: number; panjang: number; kata: string | null; modifier: Modifier; maxTries: number; batasMs: number }
export interface Review { langkah: { kata: string; sebelum: number; sesudah: number; efisiensi: 'Tajam' | 'Cukup' | 'Boros' }[]; sisa: number; kandidat: string[] }

export const MODIFIERS: Modifier[] = ['Sinyal Lemah', 'Gravitasi Nol', 'Waktu Kritis', 'Kata Kembar', 'Sektor Tenang'];
export const PILOT_RANKS = [
  { xp: 7000, name: 'Laksamana Angkasa' }, { xp: 3500, name: 'Komandan' }, { xp: 1500, name: 'Kapten' }, { xp: 500, name: 'Letnan' }, { xp: 0, name: 'Kadet' }
];

const toNumber = (v: unknown, fb: number): number => {
  const n = Number(v);
  return v === null || v === undefined || v === '' || !Number.isFinite(n) ? fb : n;
};

export function hashSeed(value: unknown): number {
  const str = String(value ?? '');
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export interface Rng { (): number; int(n: number): number; range(lo: number, hi: number): number; pick<T>(a: T[]): T | null; shuffle<T>(a: T[]): T[] }
export function mulberry32(seed: unknown): Rng {
  let a = typeof seed === 'number' && Number.isFinite(seed) ? seed >>> 0 : hashSeed(seed);
  const next = (() => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }) as Rng;
  next.int = (n) => Math.floor(next() * Math.max(0, n));
  next.range = (lo, hi) => lo + next.int(hi - lo + 1);
  next.pick = (arr) => (arr.length ? arr[next.int(arr.length)]! : null);
  next.shuffle = (arr) => {
    const c = arr.slice();
    for (let i = c.length - 1; i > 0; i--) { const j = next.int(i + 1); const t = c[i]!; c[i] = c[j]!; c[j] = t; }
    return c;
  };
  return next;
}

const WIB = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' });
/** Kunci tanggal YYYYMMDD menurut WIB (Asia/Jakarta). */
export function wibDateKey(date: Date | number | string = new Date()): string {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  let y = '', m = '', dd = '';
  for (const p of WIB.formatToParts(d)) { if (p.type === 'year') y = p.value; else if (p.type === 'month') m = p.value; else if (p.type === 'day') dd = p.value; }
  return y && m && dd ? y.slice(-4) + ('0' + m).slice(-2) + ('0' + dd).slice(-2) : '';
}

export function dailySeed(dateKey: unknown): number {
  const raw = dateKey === null || dateKey === undefined ? '' : String(dateKey);
  const digits = raw.replace(/[^0-9]/g, '');
  return hashSeed(digits.length === 8 ? digits : raw);
}

const word = (v: unknown): string => String(v ?? '').toLowerCase().trim();
const duplicateCount = (s: string): number => { const seen = new Set<string>(); let d = 0; for (const ch of s) { if (seen.has(ch)) d++; else seen.add(ch); } return d; };

export function maxTries(length: number): number { return Number(length) === 4 ? 5 : Number(length) === 6 ? 7 : 6; }

/** H = Orbit Tepat, K = Orbit Lain, A = Kosong. Dua tahap untuk huruf ganda. */
export function gradeGuess(secret: string, guess: string): Mark[] {
  const s = word(secret), g = word(guess), n = s.length;
  if (!n || g.length !== n) return [];
  const out: Mark[] = Array(n).fill('A');
  const rem: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    if (g[i] === s[i]) out[i] = 'H';
    else rem[s[i]!] = (rem[s[i]!] || 0) + 1;
  }
  for (let i = 0; i < n; i++) {
    if (out[i] === 'H') continue;
    const ch = g[i]!;
    if ((rem[ch] ?? 0) > 0) { out[i] = 'K'; rem[ch]!--; }
  }
  return out;
}

export function mergeKeyStates(rows: readonly Row[]): Record<string, Mark> {
  const rank = { A: 0, K: 1, H: 2 } as const;
  const keys: Record<string, Mark> = {};
  for (const r of rows ?? []) {
    const g = word(r?.kata), st = r?.status;
    for (let j = 0; j < g.length; j++) {
      const ch = g[j]!, cur = keys[ch];
      if (!cur || rank[st[j]!] > rank[cur]) keys[ch] = st[j]!;
    }
  }
  return keys;
}

/** Mode Sulit: H wajib di posisi sama; H/K wajib dipakai sebanyak kemunculan terbaik. */
export function hardModeValid(rows: readonly Row[], guess: string): boolean {
  const g = word(guess);
  const fixed: Record<number, string> = {};
  const needed: Record<string, number> = {};
  for (const r of rows ?? []) {
    const w = word(r?.kata), st = r?.status;
    if (!w || !st || st.length !== w.length) continue;
    const local: Record<string, number> = {};
    for (let j = 0; j < w.length; j++) {
      if (st[j] === 'H') { if (fixed[j] && fixed[j] !== w[j]) return false; fixed[j] = w[j]!; }
      if (st[j] === 'H' || st[j] === 'K') local[w[j]!] = (local[w[j]!] || 0) + 1;
    }
    for (const ch of Object.keys(local)) needed[ch] = Math.max(needed[ch] || 0, local[ch]!);
  }
  for (const j of Object.keys(fixed)) if (g.charAt(Number(j)) !== fixed[Number(j)]) return false;
  for (const ch of Object.keys(needed)) {
    let c = 0;
    for (let j = 0; j < g.length; j++) if (g[j] === ch) c++;
    if (c < needed[ch]!) return false;
  }
  return true;
}

export function isValidGuess(guess: string, length: number, words: Words | null | undefined): boolean {
  const g = word(guess);
  const list = words?.valid?.[length];
  return !!g && g.length === Number(length) && Array.isArray(list) && list.includes(g);
}

export function pickWord(o: { length?: number; seed?: unknown; salt?: string; words?: Words | null; avoid?: string[]; requireDuplicate?: boolean }): string | null {
  const length = Number(o.length) || 5;
  const list = o.words?.jawaban?.[length] ?? [];
  const avoid = (o.avoid ?? []).map(word);
  const rng = mulberry32(String(o.seed ?? '') + '|' + (o.salt || ''));
  let pool: string[] = [];
  for (const raw of list) {
    const it = word(raw);
    if (it.length !== length || avoid.includes(it)) continue;
    if (o.requireDuplicate && duplicateCount(it) === 0) continue;
    pool.push(it);
  }
  if (!pool.length && !o.requireDuplicate) pool = list.map(word).filter((it) => it.length === length && !avoid.includes(it));
  return pool.length ? pool[rng.int(pool.length)]! : null;
}

const gcd = (a: number, b: number): number => { while (b) { const t = b; b = a % b; a = t; } return a; };
export function dayNumber(dateKey: unknown): number {
  const key = String(dateKey || '');
  if (!/^\d{8}$/.test(key)) return 0;
  return Math.floor(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(4, 6)) - 1, Number(key.slice(6, 8))) / 86400000);
}
/** Kata harian deterministik lintas perangkat (langkah koprima terhadap panjang daftar). */
export function pickDailyWord(dateKey: string, words: Words | null | undefined, length: number): string | null {
  const list = words?.jawaban?.[length] ?? [];
  if (!list.length) return null;
  let step = 37;
  while (gcd(step, list.length) !== 1 && step < list.length) step++;
  return word(list[(((dayNumber(dateKey) * step) % list.length) + list.length) % list.length]);
}

export function makeExpedition(seed: unknown, words: Words | null | undefined): Sector[] {
  const rng = mulberry32(String(seed ?? '') + '|ekspedisi');
  const modifiers = rng.shuffle(MODIFIERS);
  const lengths = [4, 5, 5, 6, 5];
  const used: string[] = [];
  const out: Sector[] = [];
  for (let i = 0; i < 5; i++) {
    const modifier = modifiers[i]!, length = lengths[i]!;
    let item = pickWord({ length, seed, salt: 'sektor' + i, words, avoid: used, requireDuplicate: modifier === 'Kata Kembar' });
    if (!item) item = pickWord({ length, seed, salt: 'cadangan' + i, words, avoid: used });
    if (item) used.push(item);
    out.push({ sektor: i + 1, panjang: length, kata: item, modifier, maxTries: maxTries(length), batasMs: modifier === 'Waktu Kritis' ? 120000 : 0 });
  }
  return out;
}

export function scoreSector(o: { gagal?: boolean; sisa?: number; modul?: number; waktuKritis?: boolean; sisaMs?: number } = {}): number {
  if (o.gagal) return 0;
  const sisa = Math.max(0, toNumber(o.sisa, 0)), modul = Math.max(0, toNumber(o.modul, 0));
  let v = 100 + 25 * sisa - 10 * modul;
  if (o.waktuKritis) v += Math.floor(Math.max(0, toNumber(o.sisaMs, 0)) / 1000) / 2;
  return Math.max(0, Math.round(v));
}

export function chainBonus(sektor: unknown, rantai: unknown): number {
  const s = Math.floor(toNumber(sektor, 0)), r = Math.floor(toNumber(rantai, 0));
  if (r < 3 || s < 3) return 0;
  return s === 3 ? 0.1 : s === 4 ? 0.2 : s === 5 ? 0.3 : 0;
}

const normStatus = (v: unknown): string => (Array.isArray(v) ? v.join('') : String(v || '').toUpperCase().replace(/[^HKA]/g, ''));

export function efficiencyLabel(before: unknown, after: unknown): 'Tajam' | 'Cukup' | 'Boros' {
  const b = Math.max(0, toNumber(before, 0)), a = Math.max(0, toNumber(after, 0));
  if (!b) return 'Cukup';
  const red = (b - a) / b;
  return red >= 0.7 ? 'Tajam' : red < 0.3 ? 'Boros' : 'Cukup';
}

/** Tinjauan Informasi: kandidat tersisa sebelum/sesudah tiap tebakan (hanya terhadap daftar jawaban). */
export function reviewCandidates(guesses: readonly Row[], answers: readonly string[]): Review {
  let pool: string[] = [];
  for (const a of answers ?? []) { const c = word(a); if (c && !pool.includes(c)) pool.push(c); }
  const rows: Review['langkah'] = [];
  for (const gr of guesses ?? []) {
    const g = word(gr?.kata), st = normStatus(gr?.status);
    if (!g || st.length !== g.length) continue;
    const before = pool.length;
    pool = pool.filter((c) => gradeGuess(c, g).join('') === st);
    rows.push({ kata: g, sebelum: before, sesudah: pool.length, efisiensi: efficiencyLabel(before, pool.length) });
  }
  return { langkah: rows, sisa: pool.length, kandidat: pool.slice() };
}

export function rankStars(totalTries: unknown, wordCount: unknown): 1 | 2 | 3 {
  const per = Math.max(0, toNumber(totalTries, 0)) / Math.max(1, toNumber(wordCount, 3));
  return per <= 4 ? 3 : per <= 5.5 ? 2 : 1;
}
export function rankPilot(xp: unknown): string {
  const v = Math.max(0, toNumber(xp, 0));
  for (const r of PILOT_RANKS) if (v >= r.xp) return r.name;
  return 'Kadet';
}
export function scoreRound(sisa: unknown, detik: unknown): number {
  const s = Math.max(0, toNumber(sisa, 0)), speed = Math.max(0, 60 - Math.floor(toNumber(detik, 0)) / 4);
  return Math.round(100 + 20 * s + speed);
}

/** Skor solo/harian. Rules membatasi 0..200 (sumber bisa 220 pada 6 huruf, 1 percobaan → ditolak server): dijepit. */
export function soloScore(won: boolean, tries: number, maks: number, ms: number): number {
  return won ? Math.min(200, Math.max(0, 100 + 20 * (maks - tries) - Math.floor(ms / 1000))) : 0;
}
