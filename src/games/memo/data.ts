import * as Core from './core';
import type { Session } from './types';

/* Pencapaian, kunci papan, dan payload sesi — aturan identik dengan memo-data.js asli. */

export interface Counters { modes: Record<string, number>; maxSeqLen: number }
interface Ctx { s: Session; counters: Counters; duelWin: boolean }
export interface Achievement { id: string; icon: string; name: string; desc: string; test: (x: Ctx) => boolean }

export const ACH: Achievement[] = [
  { id: 'first', icon: '🌱', name: 'First Recall', desc: 'Selesaikan sesi pertamamu.', test: (x) => !!x.s.done },
  { id: 'sharp', icon: '👁️', name: 'Sharp Eyes', desc: 'Akurasi ≥ 90% pada sesi Snapshot (≥ 10 ronde).', test: (x) => x.s.mode === 'snapshot' && x.s.type === 'standard' && !!x.s.done && x.s.total >= 10 && x.s.accuracy >= 0.9 },
  { id: 'seqmaster', icon: '🔢', name: 'Sequence Master', desc: 'Jawab benar sebuah urutan sepanjang 7 elemen atau lebih.', test: (x) => (x.counters.maxSeqLen || 0) >= 7 },
  { id: 'nomistakes', icon: '💎', name: 'No Mistakes', desc: 'Selesaikan sesi (≥ 10 ronde) tanpa satu pun kesalahan.', test: (x) => x.s.type === 'standard' && !!x.s.done && x.s.total >= 10 && x.s.correct === x.s.total },
  { id: 'comeback', icon: '🔥', name: 'Comeback', desc: 'Selesaikan sesi setelah kehilangan 2 stability point.', test: (x) => x.s.type === 'standard' && !!x.s.done && (x.s.livesLost || 0) >= 2 },
  { id: 'combo10', icon: '⚡', name: 'Combo 10', desc: 'Capai combo 10 jawaban benar beruntun.', test: (x) => (x.s.bestCombo || 0) >= 10 },
  { id: 'expert', icon: '🧠', name: 'Expert Clear', desc: 'Selesaikan sesi standar tingkat Expert.', test: (x) => x.s.type === 'standard' && x.s.diff === 'expert' && !!x.s.done },
  { id: 'marathon', icon: '🏃', name: 'Marathon', desc: 'Selesaikan sesi 30 ronde.', test: (x) => x.s.type === 'standard' && !!x.s.done && (x.s.plannedRounds || 0) >= 30 },
  { id: 'allmodes', icon: '🗺️', name: 'Penjelajah', desc: 'Mainkan keenam mode inti sedikitnya sekali.', test: (x) => (Core.MODES as string[]).every((m) => (x.counters.modes[m] || 0) > 0) },
  { id: 'daily', icon: '📅', name: 'Rutin Harian', desc: 'Selesaikan sebuah Daily Challenge.', test: (x) => x.s.type === 'daily' && !!x.s.done },
  { id: 'mindcore', icon: '🛠️', name: 'Mindcore Breaker', desc: 'Taklukkan Boss Experiment.', test: (x) => x.s.type === 'boss' && !!x.s.done },
  { id: 'duelwin', icon: '⚔️', name: 'Pemenang Duel', desc: 'Menangkan satu duel online.', test: (x) => x.duelWin }
];

export function evalAch(s: Session, counters: Counters, have: Record<string, unknown> = {}, duelWin = false): Achievement[] {
  const ctx: Ctx = { s, counters: { modes: counters.modes ?? {}, maxSeqLen: counters.maxSeqLen ?? 0 }, duelWin };
  return ACH.filter((a) => !have[a.id] && a.test(ctx));
}

export const boardKey = (s: Pick<Session, 'type' | 'mode' | 'diff' | 'plannedRounds' | 'dateKey'>): string =>
  s.type === 'standard' ? ['std', s.mode, s.diff, s.plannedRounds].join('|')
    : s.type === 'daily' ? `daily|${s.dateKey}` : s.type;
export const remoteKey = (s: Parameters<typeof boardKey>[0]): string => boardKey(s).replace(/\|/g, '_');

/** Papan lokal di hub: 'memo' (semua) dan 'memo:daily'. */
export const localBoard = (s: Pick<Session, 'type'>): string => (s.type === 'daily' ? 'memo:daily' : 'memo');

/** Field yang dikirim ke sesi Firestore (hasOnly di rules). Tidak untuk sesi latihan. */
export function sessionPayload(s: Session, won: boolean): Record<string, unknown> | null {
  if (s.practice) return null;
  const hasBoard = s.type === 'standard' || s.type === 'daily' || s.type === 'endless' || s.type === 'boss';
  return {
    type: s.type, mode: s.mode || '', diff: s.diff || '', plannedRounds: s.plannedRounds || 0, total: s.total || 0,
    correct: s.correct || 0, score: Math.round(s.score) || 0, accP: Math.round((s.accuracy || 0) * 1000),
    totalMs: Math.round(s.totalMs) || 0, bestCombo: s.bestCombo || 0, livesLost: s.livesLost || 0,
    maxSeqLen: s.maxSeqLen || 0, done: !!s.done, failed: !!s.failed, won, dateKey: s.dateKey || '',
    bk: hasBoard ? remoteKey(s) : '', modesSeen: s.modesSeen.slice(0, 6)
  };
}

/* Nama profil Memo: 3–14, huruf/angka/spasi/_ . -, mulai huruf/angka. */
export function normName(raw: unknown): { ok: true; name: string; key: string } | { ok: false; message: string } {
  const name = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (name.length < 3) return { ok: false, message: 'Namanya minimal 3 karakter.' };
  if (name.length > 14) return { ok: false, message: 'Namanya maksimal 14 karakter.' };
  if (!/^[A-Za-z0-9][A-Za-z0-9 _.-]*$/.test(name)) return { ok: false, message: 'Pakai huruf, angka, spasi, _ . atau - (tanpa emoji), dan mulai dengan huruf/angka.' };
  return { ok: true, name, key: name.toLowerCase().replace(/ /g, '_') };
}
export function fallbackName(uid: string): string {
  let raw = 'P' + String(uid).replace(/[^A-Za-z0-9]/g, '').slice(0, 11);
  if (raw.length < 3) raw = (raw + 'Player').slice(0, 14);
  const n = normName(raw);
  return n.ok ? n.name : 'Pemain';
}
