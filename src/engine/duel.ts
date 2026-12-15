/* Aturan duel online: bentuk slot Firestore (harus lolos validDuelPlayer1/2/3) dan penentuan pemenang. */
export type DuelGame = 'multiply' | 'knowledge' | 'advmath' | 'memo';
export type Side = 'host' | 'guest';

export interface Player { uid: string; name: string; avatar: string }

export type Slot = Record<string, string | number | null>;

export function slotFor(game: DuelGame, p: Player, now = Date.now()): Slot {
  const base: Slot = { uid: p.uid, name: p.name, avatar: p.avatar, finishedAt: null, lastSeen: now };
  if (game === 'memo') return { ...base, progress: 0, score: 0, correct: 0, mistakes: 0, bestCombo: 0 };
  if (game === 'knowledge') return { ...base, score: 0, correct: 0, burned: 0, hints: 0, accuracy: 0 };
  return { ...base, progress: 0, mistakes: 0, correct: 0, burned: 0, hints: 0, penaltySec: 0, time: null };
}

export interface DuelResult {
  name: string; avatar: string;
  totalMs: number; actualMs: number; penaltySec: number;
  correct: number; burned: number; hints: number; mistakes: number;
  score: number; accuracy: number; finishedAt: number; progress: number; bestCombo: number;
}

const num = (v: unknown): number => Number(v) || 0;

export function resultFromSlot(slot: Slot | null | undefined): DuelResult {
  const s = slot ?? {};
  const actualMs = num(s.time) * 1000;
  const penaltySec = num(s.penaltySec);
  return {
    name: String(s.name ?? 'Pemain'), avatar: String(s.avatar ?? '🦊'),
    actualMs, penaltySec, totalMs: actualMs + penaltySec * 1000,
    correct: num(s.correct), burned: num(s.burned), hints: num(s.hints), mistakes: num(s.mistakes),
    score: num(s.score), accuracy: num(s.accuracy), finishedAt: num(s.finishedAt), progress: num(s.progress), bestCombo: num(s.bestCombo)
  };
}

const lower = (a: number, b: number): Side | undefined => (a === b ? undefined : a < b ? 'host' : 'guest');

/** null = seri. */
export function winnerSide(game: DuelGame, a: DuelResult, b: DuelResult): Side | null {
  if (game === 'memo') return a.score === b.score ? null : a.score > b.score ? 'host' : 'guest';
  if (game === 'knowledge') {
    const sa = Math.round(a.score * 10), sb = Math.round(b.score * 10);
    if (sa !== sb) return sa > sb ? 'host' : 'guest';
    return lower(a.hints, b.hints) ?? lower(a.burned, b.burned) ?? null;
  }
  if (game === 'multiply') {
    if (a.finishedAt && b.finishedAt && a.finishedAt !== b.finishedAt) return a.finishedAt < b.finishedAt ? 'host' : 'guest';
    return lower(a.totalMs, b.totalMs) ?? lower(a.mistakes, b.mistakes) ?? null;
  }
  return lower(a.totalMs, b.totalMs) ?? lower(a.burned, b.burned) ?? lower(a.hints, b.hints) ?? lower(a.mistakes, b.mistakes) ?? null;
}

/** Lawan dianggap terputus bila tidak ada tanda hidup selama ini. */
export const DISCONNECT_MS = 45_000;
export function opponentGone(slot: Slot | null | undefined, now: number): boolean {
  if (!slot || slot.finishedAt) return false;
  return now - num(slot.lastSeen) > DISCONNECT_MS;
}

export const validCode = (c: string): boolean => /^[A-Z0-9]{4,6}$/.test(c);
export const normalizeCode = (v: string): string => String(v || '').trim().toUpperCase().replace(/\s+/g, '');
