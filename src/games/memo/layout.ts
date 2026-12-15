import { esc } from '../../core/util';

/** Skor Memo selalu bilangan bulat (formatScore bawaan menambah desimal untuk kuis). */
export const formatScore = (n: number): string => Math.round(n).toLocaleString('id-ID');

export const shell = (inner: string, sub = ''): string => `<div class="game-shell memo-shell" data-game="memo">
  <header class="game-bar">
    <button class="btn btn--ghost" type="button" data-exit aria-label="Kembali ke beranda">← Beranda</button>
    <h1><span aria-hidden="true">🧠</span> Memo Mayhem${sub ? ` <small class="muted">${esc(sub)}</small>` : ''}</h1>
  </header>${inner}</div>`;
