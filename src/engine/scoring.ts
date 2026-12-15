/* Aturan skor & penalti. Semua angka mengikuti aturan asli (tidak diubah). */

/** G2: poin dalam persepuluh agar tidak ada galat desimal. */
export const G2 = {
  duration: 60,
  buffer: 80,
  burnTenths: -10,
  hintCapTenths: 3
} as const;

export function rapidGain(wrongClicks: number, hintUsed: boolean): number {
  let gained = wrongClicks === 0 ? 10 : wrongClicks === 1 ? 7 : 3;
  if (hintUsed) gained = Math.min(gained, G2.hintCapTenths);
  return gained;
}

export function streakBonus(streak: number): number {
  if (streak <= 0 || streak % 5 !== 0) return 0;
  return streak === 5 ? 30 : streak === 10 ? 70 : 100;
}

export const tenthsToScore = (t: number): number => Math.round(Number(t) || 0) / 10;

export function formatScore(value: number): string {
  const tenths = Math.round((Number(value) || 0) * 10);
  const text = (Math.abs(tenths) / 10).toFixed(1).replace('.', ',');
  return tenths < 0 ? '−' + text : text;
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** G1 */
export const G1 = { warningMs: 180000, maxDigits: 6, advanceMs: 480 } as const;

/** G3 */
export const G3 = {
  wrongPenalties: [60, 180, 300] as const,
  hints: {
    1: { penalty: 100, durationSec: 30 },
    2: { penalty: 200, durationSec: 30 },
    3: { penalty: 300, durationSec: 45 }
  } as const
};
export type HintLevel = 1 | 2 | 3;

export function wrongPenalty(attemptNo: number): number {
  return G3.wrongPenalties[Math.min(attemptNo - 1, G3.wrongPenalties.length - 1)]!;
}
