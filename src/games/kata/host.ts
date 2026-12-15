import type * as K from './core';

/** Yang diberikan layar solo ke modul duel (hindari impor melingkar). */
export interface KataHost {
  host: HTMLElement; ac: AbortController; words: K.Words;
  isDead(): boolean;
  paint(html: string): void;
  shell(inner: string, sub?: string): string;
  later(ms: number, fn: () => void): () => void;
  addCleanup(fn: () => void): () => void;
  guard(on: boolean): void;
  home(): void;
  sfx(name: 'click' | 'correct' | 'wrong' | 'hint' | 'win' | 'lose'): void;
  /** Pasang penangan papan ketik fisik/virtual; kembalikan pelepas. */
  onType(h: { letter(ch: string): void; back(): void; enter(): void }): () => void;
}
