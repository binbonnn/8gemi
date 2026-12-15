import type { Dict } from './core';

/** Yang diberikan layar solo ke modul duel (hindari impor melingkar). */
export interface SusunHost {
  host: HTMLElement; ac: AbortController; dict: Dict;
  isDead(): boolean;
  paint(html: string): void;
  shell(inner: string): string;
  later(ms: number, fn: () => void): () => void;
  addCleanup(fn: () => void): () => void;
  guard(on: boolean): void;
  home(): void;
  sfx(name: 'click' | 'correct' | 'wrong' | 'hint' | 'win' | 'lose'): void;
  haptic(ms: number): void;
  /** Daftarkan penangan input ubin/papan ketik; kembalikan pelepas. */
  onInput(h: InputHandlers): () => void;
  /** Catatan kata ditolak (laporan). */
  report(kata: string, alasan: string, rak: string): void;
}
export interface InputHandlers { tile(i: number): void; letter(ch: string): void; back(): void; enter(): void; shuffle(): void; hint(): void; joker(ch: string): void }
