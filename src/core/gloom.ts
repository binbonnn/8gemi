/* Suasana suram: nilai pemain sudah kalah dari peringkat terakhir papan yang sama. Hanya bila papan penuh. */
import { BOARD_MAX, type BoardRow } from '../engine/rank';

/** Game poin: baru dinilai pada sisa 25% permainan (di awal semua orang masih 0). */
export const LATE_FRACTION = 0.25;

export function setGloom(on: boolean): void { document.documentElement.classList.toggle('is-gloom', on); }

export interface Gloom { check(value: number, late?: boolean): void; stop(): void }

export function gloomWatch(rows: () => Promise<BoardRow[]>, pick: (r: BoardRow) => number, lowerIsBetter: boolean): Gloom {
  let limit: number | null = null, stopped = false;
  setGloom(false);
  void rows().then((list) => {
    if (stopped || list.length < BOARD_MAX) return;
    const v = list.map(pick).sort((a, b) => (lowerIsBetter ? a - b : b - a));
    limit = v[BOARD_MAX - 1]!;
  }).catch(() => {});
  return {
    check(value, late = true) {
      if (limit === null || stopped) return;
      setGloom(lowerIsBetter ? value > limit : late && value < limit);
    },
    stop() { stopped = true; setGloom(false); }
  };
}
