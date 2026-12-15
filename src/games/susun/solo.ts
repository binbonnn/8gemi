import { wibDateKey } from './core';

/* Statistik & lencana Susun Kata (murni). Bentuk disimpan di user_data.susun.stats. */

export interface HarianRec { skor: number; kata: number; persen: number; bintang: number; terpanjang: string; tanggal: string; total: number; maks?: number; terlewat?: { kata: string; skor: number }[] }
export interface Stats {
  bebasPlayed: number; levelPlayed: number; panjangPlayed: number; racePlayed: number; coopPlayed: number;
  totalKata: number; xp: number; keywordCount: number; longest: string;
  bebasBest: number; harianBest: number; panjangBest: number;
  harian: Record<string, HarianRec>; level: Record<string, number>; levelCleared: number;
  dates: string[]; badges: string[]; raceWins: number;
}
export const emptyStats = (): Stats => ({
  bebasPlayed: 0, levelPlayed: 0, panjangPlayed: 0, racePlayed: 0, coopPlayed: 0, totalKata: 0, xp: 0, keywordCount: 0, longest: '',
  bebasBest: 0, harianBest: 0, panjangBest: 0, harian: {}, level: {}, levelCleared: 0, dates: [], badges: [], raceWins: 0
});
const n = (v: unknown, fb = 0): number => { const x = Number(v); return Number.isFinite(x) ? x : fb; };
export function normalizeStats(raw: unknown): Stats {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, e = emptyStats();
  const lvl: Record<string, number> = {};
  if (o.level && typeof o.level === 'object') for (const [k, v] of Object.entries(o.level as object)) lvl[k] = Math.max(0, Math.min(3, n(v)));
  return {
    ...e, bebasPlayed: n(o.bebasPlayed), levelPlayed: n(o.levelPlayed), panjangPlayed: n(o.panjangPlayed), racePlayed: n(o.racePlayed), coopPlayed: n(o.coopPlayed),
    totalKata: n(o.totalKata), xp: n(o.xp), keywordCount: n(o.keywordCount), longest: typeof o.longest === 'string' ? o.longest : '',
    bebasBest: n(o.bebasBest), harianBest: n(o.harianBest), panjangBest: n(o.panjangBest), raceWins: n(o.raceWins),
    harian: o.harian && typeof o.harian === 'object' ? { ...(o.harian as Record<string, HarianRec>) } : {}, level: lvl,
    levelCleared: n(o.levelCleared), dates: Array.isArray(o.dates) ? (o.dates as unknown[]).map(String).slice(-90) : [], badges: Array.isArray(o.badges) ? (o.badges as unknown[]).map(String) : []
  };
}

export const totalRonde = (s: Stats): number => s.bebasPlayed + Object.keys(s.harian).length + s.levelPlayed + s.panjangPlayed + s.racePlayed + s.coopPlayed;
const dayNo = (key: string): number => Date.UTC(+key.slice(0, 4), +key.slice(4, 6) - 1, +key.slice(6, 8)) / 86400000;
/** Streak harian berbasis kunci hari WIB (tanpa aritmetika zona waktu perangkat). */
export function harianStreak(s: Stats, today = wibDateKey(new Date())): number {
  const days = new Set(Object.keys(s.harian).map(dayNo));
  let d = dayNo(today);
  if (!days.has(d)) d -= 1;
  let k = 0;
  while (days.has(d)) { k++; d--; }
  return k;
}

export const BADGES = [
  { id: 'pertama', icon: '✦', nama: 'Langkah Pertama', cek: (s: Stats, _t: string) => totalRonde(s) >= 1 },
  { id: 'seratus', icon: '◈', nama: 'Pemburu Kata', cek: (s: Stats) => s.totalKata >= 100 },
  { id: 'panjang8', icon: '↗', nama: 'Delapan Huruf', cek: (s: Stats) => s.longest.length >= 8 },
  { id: 'kunci', icon: '⚿', nama: 'Pembuka Kunci', cek: (s: Stats) => s.keywordCount >= 10 },
  { id: 'harian7', icon: '◷', nama: 'Disiplin Harian', cek: (s: Stats, t: string) => harianStreak(s, t) >= 7 },
  { id: 'level30', icon: '♛', nama: 'Taklukan Kampanye', cek: (s: Stats) => s.levelCleared >= 30 },
  { id: 'skor1000', icon: '★', nama: 'Skor Seribu', cek: (s: Stats) => s.bebasBest >= 1000 || s.panjangBest >= 1000 || s.harianBest >= 1000 }
] as const;

export type SoloMode = 'bebas' | 'harian' | 'level' | 'panjang' | 'race' | 'coop';
export interface RoundIn {
  mode: SoloMode; skor: number; bintang: number; persen: number; maks: number; total: number; kata: { kata: string; keyword: boolean }[];
  level?: number; dateKey?: string; terlewat?: { kata: string; skor: number }[]; today?: string;
}
/** Terapkan hasil satu ronde: statistik baru + lencana baru (murni). */
export function applyRound(prev: Stats, r: RoundIn): { stats: Stats; newBadges: string[] } {
  const st: Stats = { ...prev, harian: { ...prev.harian }, level: { ...prev.level }, dates: prev.dates.slice(), badges: prev.badges.slice() };
  st.totalKata += r.kata.length; st.xp += Math.max(0, r.skor);
  st.keywordCount += r.kata.filter((k) => k.keyword).length;
  const top = r.kata.slice().sort((a, b) => b.kata.length - a.kata.length)[0];
  if (top && top.kata.length > st.longest.length) st.longest = top.kata;
  if (r.mode === 'harian') {
    const key = r.dateKey ?? wibDateKey(new Date());
    st.harian[key] = { skor: r.skor, kata: r.kata.length, persen: r.persen, bintang: r.bintang, terpanjang: top?.kata ?? '—', tanggal: key, total: r.total, maks: r.maks, terlewat: r.terlewat };
    st.harianBest = Math.max(st.harianBest, r.skor);
  } else if (r.mode === 'level') {
    const k = String(r.level ?? 1);
    st.level[k] = Math.max(st.level[k] ?? 0, r.bintang); st.levelPlayed += 1;
    st.levelCleared = Object.values(st.level).filter((v) => v > 0).length;
  } else if (r.mode === 'panjang') { st.panjangPlayed += 1; st.panjangBest = Math.max(st.panjangBest, r.skor); }
  else if (r.mode === 'race') st.racePlayed += 1;
  else if (r.mode === 'coop') st.coopPlayed += 1;
  else { st.bebasPlayed += 1; st.bebasBest = Math.max(st.bebasBest, r.skor); }
  const tgl = r.mode === 'harian' ? r.dateKey ?? wibDateKey(new Date()) : r.today ?? wibDateKey(new Date());
  if (!st.dates.includes(tgl)) st.dates.push(tgl);
  st.dates = st.dates.slice(-90);
  const baru: string[] = [];
  for (const b of BADGES) if (!st.badges.includes(b.id) && b.cek(st, tgl)) { st.badges.push(b.id); baru.push(b.id); }
  return { stats: st, newBadges: baru };
}
