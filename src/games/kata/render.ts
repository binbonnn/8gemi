import { store } from '../../core/store';
import { esc } from '../../core/util';
import * as K from './core';
import { normalizeStats, type Stats } from './solo';
import { POIN, type Rincian } from './skor';

/* Pembangun HTML bersama (solo + duel). Murni: input → string. */

export const LABEL: Record<K.Mark, string> = { H: 'Orbit Tepat', K: 'Orbit Lain', A: 'Kosong' };
export const KEY_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
export const EMOJI = ['👍', '🎉', '🔥', '🚀', '👏', '😮'];

export interface KataPrefs { panjang: number; hard: boolean; colorBlind: boolean; keyboardFixed: boolean; diam: boolean; haptics: boolean; stats: Stats }
export function kataPrefs(): KataPrefs {
  const p = store.kata();
  const n = Number(p.panjang);
  return {
    // Setting dihapus dari lobi: nilai lama di profil diabaikan, keyboard selalu tetap.
    panjang: n === 4 || n === 6 ? n : 5, hard: false, colorBlind: false, keyboardFixed: true, diam: !!p.diam, haptics: false,
    stats: normalizeStats(p.stats)
  };
}
export const putKata = (patch: Record<string, unknown>): void => store.setKata(patch);
export const putStats = (s: Stats): void => store.setKata({ stats: s });

export const clock = (ms: number): string => { const s = Math.max(0, Math.ceil((Number(ms) || 0) / 1000)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); };

export interface GridOpts { rows: readonly K.Row[]; maks: number; panjang: number; input?: string; small?: boolean; shake?: boolean; hidePartial?: boolean; hideLetters?: boolean; label?: string }
export function gridHTML(o: GridOpts): string {
  const cur = o.rows.length;
  let html = `<div class="ka-board${o.small ? ' ka-board--small' : ''}" role="grid"${o.label ? ` aria-label="${esc(o.label)}"` : ''}>`;
  for (let r = 0; r < o.maks; r++) {
    const row = o.rows[r];
    const letters = row ? row.kata : r === cur && !o.hideLetters ? o.input ?? '' : '';
    html += `<div class="ka-row${o.shake && r === cur ? ' is-shake' : ''}" role="row">`;
    for (let c = 0; c < o.panjang; c++) {
      let st: K.Mark | '' = row ? row.status[c]! : '';
      if (o.hidePartial && st === 'K') st = '';
      const known = !!row;
      const shown = o.hideLetters ? '' : letters.charAt(c);
      html += `<span class="ka-tile${st ? ' is-' + st : ''}${known && !st ? ' is-A' : ''}" role="gridcell"${known ? ` style="animation-delay:${c * 85}ms"` : ''} aria-label="${st ? esc(LABEL[st]) : known ? 'Tidak diketahui' : 'Kosong'}">` +
        `<span class="ka-tile__letter">${esc(shown)}</span></span>`;
    }
    html += '</div>';
  }
  return html + '</div>';
}

export function keyboardHTML(rows: readonly K.Row[], keyOrder: string | null, hidePartial: boolean): string {
  const keys = K.mergeKeyStates(rows);
  let html = '<div class="ka-keyboard" role="group" aria-label="Keyboard virtual">';
  const offsets = [0, 10, 19];
  for (let i = 0; i < 3; i++) {
    html += '<div class="ka-keyrow">';
    if (i === 2) html += '<button class="ka-key ka-key--action" type="button" data-ka="submit">MASUK</button>';
    const letters = (keyOrder ? keyOrder.slice(offsets[i], offsets[i]! + KEY_ROWS[i]!.length) : KEY_ROWS[i]!).split('');
    for (const ch of letters) {
      let st: K.Mark | '' = keys[ch] ?? '';
      if (hidePartial && st === 'K') st = '';
      html += `<button class="ka-key${st ? ' is-' + st : ''}" type="button" data-ka="key" data-v="${esc(ch)}" aria-label="Huruf ${esc(ch.toUpperCase())}">${esc(ch.toUpperCase())}</button>`;
    }
    if (i === 2) html += '<button class="ka-key ka-key--action" type="button" data-ka="backspace" aria-label="Hapus">⌫</button>';
    html += '</div>';
  }
  return html + '</div>';
}

export function progressHTML(done: number, maks: number): string {
  const pct = Math.round((done / Math.max(1, maks)) * 100);
  return `<div class="ka-progress" role="img" aria-label="Roket naik ${pct}%"><span class="ka-progress__rocket" aria-hidden="true">🚀</span><span class="ka-progress__track"><span class="ka-progress__fill" style="width:${pct}%"></span></span><span class="ka-progress__label">${done}/${maks} peluncuran</span></div>`;
}

const petunjuk = (input: string, panjang: number): string => (input.length === panjang ? 'Tekan MASUK untuk meluncur' : 'Ketik ' + panjang + ' huruf');
export function entryHTML(input: string, panjang: number, pesan = ''): string {
  return `<div class="ka-entry"><span class="ka-entry__word" aria-live="polite">${esc(input.toUpperCase())}</span><span class="ka-entry__hint${pesan ? ' is-warn' : ''}" role="status">${esc(pesan || petunjuk(input, panjang))}</span></div>`;
}
export function noticeText(host: HTMLElement, input: string, panjang: number, pesan: string): void {
  const h = host.querySelector('.ka-entry__hint');
  if (h) { h.textContent = pesan || petunjuk(input, panjang); h.classList.toggle('is-warn', !!pesan); }
}
export const clockUp = (ms: number): string => { const s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); };
export const liveHTML = (skor: number, ms: number | null): string =>
  `${ms === null ? '' : `<span class="ka-live"><small>Waktu</small><strong data-ka-time>${clockUp(ms)}</strong></span>`}<span class="ka-live"><small>Skor</small><strong data-ka-score>${skor}</strong></span>`;

export function rincianHTML(r: Rincian): string {
  const baris: [string, number][] = [['Kata tertebak', r.dasar], ['Sisa percobaan', r.sisa], ['Ketajaman tebakan', r.tajam], ['Kecepatan', r.cepat], ['Bonus Konsisten', r.konsisten], ['Bonus Bersih', r.bersih]];
  return `<dl class="ka-rincian">${baris.map(([n, v]) => `<div><dt>${n}</dt><dd>+${v}</dd></div>`).join('')}<div class="ka-rincian__total"><dt>Total skor</dt><dd>${r.total}</dd></div></dl>`;
}

export function reviewHTML(rv: K.Review | null): string {
  if (!rv || !rv.langkah.length) return '<h3>Tinjauan Informasi</h3><p class="tiny muted">Belum ada tebakan untuk ditinjau.</p>';
  return `<h3>Tinjauan Informasi</h3><p class="tiny muted">Jumlah kata kandidat yang masih mungkin sebelum dan sesudah tiap tebakan. Nilai: Tajam ${POIN.tajam.Tajam}, Cukup ${POIN.tajam.Cukup}, Boros ${POIN.tajam.Boros}; dirata-rata saat kata tertebak.</p><ol class="ka-tinjauan__list">${rv.langkah.map((r) =>
    `<li><strong>${esc(r.kata.toUpperCase())}</strong> · ${r.sebelum} → ${r.sesudah} kandidat <span class="ka-efisiensi ka-efisiensi--${r.efisiensi.toLowerCase()}">${r.efisiensi}</span></li>`).join('')}</ol>`;
}

export function shareGrid(rows: readonly K.Row[], title: string, maks: number): string {
  return `${title} ${rows.length}/${maks}\n` + rows.map((r) => r.status.map((s) => (s === 'H' ? '🟢' : s === 'K' ? '🟡' : '⬛')).join('')).join('\n');
}
