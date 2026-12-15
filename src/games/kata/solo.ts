import * as K from './core';

/* Aturan solo Tebak Kata Angkasa, murni (tanpa DOM): statistik, lencana, Ekspedisi, Modul. */

export const MOD_INFO: Record<K.Modifier, { icon: string; desc: string }> = {
  'Sinyal Lemah': { icon: '◌', desc: 'Orbit Lain disembunyikan · +1 percobaan · Mode Sulit mati' },
  'Gravitasi Nol': { icon: '↻', desc: 'Keyboard diacak setelah tebakan terkirim' },
  'Waktu Kritis': { icon: '⏱', desc: 'Batas 120 detik · sisa waktu jadi bonus skor' },
  'Kata Kembar': { icon: '×2', desc: 'Kata rahasia mengandung huruf ganda' },
  'Sektor Tenang': { icon: '✦', desc: 'Tanpa modifier, jeda antar sektor' }
};
export type ModKey = 'radar' | 'pemindai' | 'cadangan';
export const MODULES: Record<ModKey, { name: string; cost: number; icon: string; desc: string }> = {
  radar: { name: 'Radar', cost: 2, icon: '◎', desc: 'Tandai satu huruf yang pasti tidak ada' },
  pemindai: { name: 'Pemindai', cost: 3, icon: '⌖', desc: 'Buka satu huruf di posisi benar' },
  cadangan: { name: 'Cadangan Bahan Bakar', cost: 4, icon: '＋', desc: 'Tambah satu percobaan' }
};
export const BADGES = [
  { id: 'jitu', name: 'Tembakan Jitu', desc: 'Selesaikan kata dalam 2 percobaan atau kurang.' },
  { id: 'streak7', name: 'Streak 7 Hari', desc: 'Mainkan Misi Harian 7 hari berturut-turut.' },
  { id: 'tanpamodul', name: 'Tanpa Modul', desc: '3 sektor Ekspedisi berturut-turut tanpa Modul.' },
  { id: 'duet', name: 'Duet Kompak', desc: 'Selesaikan 5 kata Co-op bersama pasangan.' },
  { id: 'kilat', name: 'Si Kilat', desc: 'Selesaikan kata kurang dari 30 detik.' },
  { id: 'penjelajah', name: 'Penjelajah', desc: 'Selesaikan kelima sektor Ekspedisi.' },
  { id: 'sempurna', name: 'Orbit Sempurna', desc: 'Tebak semua huruf tepat pada percobaan pertama.' },
  { id: 'rapi', name: 'Pemanah Rapi', desc: '10 kemenangan tanpa tebakan tidak valid.' },
  { id: 'komandan', name: 'Komandan Sandi', desc: 'Menangi 3 pertandingan Balapan Sandi.' },
  { id: 'laksamana', name: 'Laksamana', desc: 'Kumpulkan 7.000 XP Pangkat Pilot.' }
] as const;
export type BadgeId = (typeof BADGES)[number]['id'];

export interface Stats {
  played: number; wins: number; totalTries: number; totalMs: number; xp: number;
  hist: Record<string, number>; dates: string[]; dailyDates: string[]; badges: string[]; bestExpedition: number;
  /** Pemanah Rapi: jumlah kemenangan tanpa satu pun tebakan tidak valid (sumber tidak pernah memberi lencana ini). */
  cleanWins: number; sandiWins: number; coopWords: number;
}
export const emptyStats = (): Stats => ({
  played: 0, wins: 0, totalTries: 0, totalMs: 0, xp: 0, hist: {}, dates: [], dailyDates: [], badges: [], bestExpedition: 0, cleanWins: 0, sandiWins: 0, coopWords: 0
});
const n0 = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
/** Normalisasi statistik dari dokumen cloud (nilai rusak → bawaan). */
export function normalizeStats(raw: unknown): Stats {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const hist: Record<string, number> = {};
  if (r.hist && typeof r.hist === 'object') for (const [k, v] of Object.entries(r.hist as object)) if (n0(v)) hist[k] = n0(v);
  return {
    played: n0(r.played), wins: n0(r.wins), totalTries: n0(r.totalTries), totalMs: n0(r.totalMs), xp: n0(r.xp), hist,
    dates: arr(r.dates), dailyDates: arr(r.dailyDates), badges: arr(r.badges), bestExpedition: n0(r.bestExpedition),
    cleanWins: n0(r.cleanWins), sandiWins: n0(r.sandiWins), coopWords: n0(r.coopWords)
  };
}

/** Lencana baru ditambahkan bila belum ada; kembalikan id yang baru diraih. */
export function grant(s: Stats, id: BadgeId, out: BadgeId[]): void {
  if (!s.badges.includes(id)) { s.badges = [...s.badges, id]; out.push(id); }
}

/** Streak harian murni berdasarkan kunci WIB (sumber memakai zona waktu perangkat → salah di luar WIB). */
export function streak(dailyDates: readonly string[], todayKey: string): number {
  const days = [...new Set(dailyDates.map(K.dayNumber).filter((d) => d > 0))].sort((a, b) => b - a);
  const today = K.dayNumber(todayKey);
  if (!days.length || !today || (days[0] !== today && days[0] !== today - 1)) return 0;
  let c = 0, cur = days[0]!;
  for (const d of days) { if (d === cur) { c++; cur--; } else break; }
  return c;
}

export interface SoloIn { won: boolean; tries: number; maks: number; panjang: number; ms: number; today: string; firstRowAllH: boolean; invalid: boolean; mode: 'harian' | 'latihan'; harianKey: string }
/** Terapkan hasil satu permainan solo: statistik + lencana. */
export function applySolo(prev: Stats, i: SoloIn): { stats: Stats; score: number; newBadges: BadgeId[] } {
  const s: Stats = { ...prev, hist: { ...prev.hist }, dates: [...prev.dates], dailyDates: [...prev.dailyDates], badges: [...prev.badges] };
  const out: BadgeId[] = [];
  const bucket = i.panjang + ':' + Math.min(i.tries, i.maks);
  s.hist[bucket] = (s.hist[bucket] || 0) + 1;
  s.played += 1; s.wins += i.won ? 1 : 0; s.totalTries += i.tries; s.totalMs += i.ms;
  s.xp += i.won ? 40 + 10 * (i.maks - i.tries) : 8;
  if (!s.dates.includes(i.today)) s.dates.push(i.today);
  if (i.won && !i.invalid) s.cleanWins += 1;
  if (i.won && i.tries <= 2) grant(s, 'jitu', out);
  if (i.won && i.ms < 30000) grant(s, 'kilat', out);
  if (i.won && i.tries === 1 && i.firstRowAllH) grant(s, 'sempurna', out);
  if (s.cleanWins >= 10) grant(s, 'rapi', out);
  if (i.mode === 'harian' && i.won && i.today === i.harianKey && !s.dailyDates.includes(i.harianKey)) {
    s.dailyDates.push(i.harianKey);
    if (streak(s.dailyDates, i.today) >= 7) grant(s, 'streak7', out);
  }
  if (K.rankPilot(s.xp) === 'Laksamana Angkasa') grant(s, 'laksamana', out);
  return { stats: s, score: K.soloScore(i.won, i.tries, i.maks, i.ms), newBadges: out };
}

/* ---------------- Ekspedisi ---------------- */
export interface SectorEnd { nilai: number; bonus: number; won: boolean }
export class Expedition {
  sectors: K.Sector[];
  idx = 0; integritas = 3; energi = 3; skor = 0; rantai = 0; tanpaModul = 0;
  modul: Record<ModKey, number> = { radar: 0, pemindai: 0, cadangan: 0 };
  revealed: Record<string, 1> = {}; found: Record<number, 1> = {};
  selesai: boolean[] = [];
  /** Percobaan tambahan dari Cadangan Bahan Bakar pada sektor berjalan. */
  extraTries = 0;
  constructor(readonly seed: string, words: K.Words) { this.sectors = K.makeExpedition(seed, words); }
  get sector(): K.Sector { return this.sectors[this.idx]!; }
  get over(): boolean { return this.integritas <= 0; }
  get last(): boolean { return this.idx >= this.sectors.length - 1; }
  get successes(): number { return this.selesai.filter(Boolean).length; }
  get maxTries(): number { return this.sector.maxTries + (this.sector.modifier === 'Sinyal Lemah' ? 1 : 0) + this.extraTries; }
  get usedAny(): boolean { return Object.values(this.modul).some(Boolean); }
  /** Mulai sektor sekarang: reset Modul sektor; hitung berturut-turut tanpa Modul. */
  begin(): void {
    this.modul = { radar: 0, pemindai: 0, cadangan: 0 };
    this.revealed = {}; this.found = {}; this.extraTries = 0;
    this.tanpaModul += 1;
  }
  advance(): void { this.idx += 1; }
  /** Pakai Modul. Kembalikan pesan, atau null bila ditolak. */
  useModule(key: ModKey, kata: string, rows: readonly K.Row[]): { name: string; msg: string } | null {
    const m = MODULES[key];
    if (!m || this.modul[key] || this.energi < m.cost) return null;
    let msg = '';
    if (key === 'cadangan') { this.extraTries += 1; msg = 'Satu percobaan ditambahkan.'; }
    else if (key === 'radar') {
      const t = 'abcdefghijklmnopqrstuvwxyz'.split('').find((c) => !kata.includes(c) && !this.revealed[c]);
      if (!t) return null;
      this.revealed[t] = 1; msg = `Huruf “${t.toUpperCase()}” pasti tidak ada.`;
    } else {
      let pos = -1;
      for (let i = 0; i < kata.length; i++) {
        if (!rows.some((r) => r.kata[i] === kata[i] && r.status[i] === 'H') && !this.found[i]) { pos = i; break; }
      }
      if (pos < 0) return null;
      this.found[pos] = 1; msg = `Posisi ${pos + 1} adalah huruf “${kata[pos]!.toUpperCase()}”.`;
    }
    this.modul[key] = 1; this.energi -= m.cost; this.tanpaModul = 0;
    return { name: m.name, msg };
  }
  /** Akhiri sektor berjalan. sisa = percobaan tersisa, sisaMs = sisa waktu (Waktu Kritis). */
  finish(won: boolean, sisa: number, sisaMs: number): SectorEnd {
    let nilai = 0, bonus = 0;
    if (won) {
      nilai = K.scoreSector({ sisa, modul: Object.values(this.modul).filter(Boolean).length, waktuKritis: this.sector.modifier === 'Waktu Kritis', sisaMs });
      bonus = K.chainBonus(this.idx + 1, this.rantai + 1);
      nilai = Math.round(nilai * (1 + bonus));
      this.skor += nilai; this.rantai += 1;
      this.energi = Math.min(8, this.energi + Math.max(0, sisa));
    } else {
      this.integritas -= 1; this.rantai = 0; this.energi = Math.min(8, this.energi + 1);
    }
    this.selesai.push(won);
    return { nilai, bonus, won };
  }
  /** Lencana Tanpa Modul: 3 sektor berturut-turut tanpa Modul, termasuk yang baru dimenangkan. */
  get tanpaModulBadge(): boolean { return this.selesai[this.selesai.length - 1] === true && this.tanpaModul >= 3 && !this.usedAny; }
}

/** Akhir Ekspedisi: statistik + lencana. Skor server maks 2000. */
export function applyExpedition(prev: Stats, skor: number, successes: number): { stats: Stats; newBadges: BadgeId[] } {
  const s: Stats = { ...prev, badges: [...prev.badges] };
  const out: BadgeId[] = [];
  s.bestExpedition = Math.max(s.bestExpedition, skor);
  s.xp += Math.round(skor / 10);
  s.played += 1;
  if (successes === 5) grant(s, 'penjelajah', out);
  if (K.rankPilot(s.xp) === 'Laksamana Angkasa') grant(s, 'laksamana', out);
  return { stats: s, newBadges: out };
}
