import { store } from '../../core/store';
import { esc } from '../../core/util';
import * as C from './core';
import type { Entry, Round } from './play';
import { normalizeStats, type Stats } from './solo';

/* Pembangun HTML bersama Susun Kata (solo + duel). Murni: input → string. */

export const LABEL_MODE: Record<string, string> = {
  bebas: 'Latihan Bebas', harian: 'Tantangan Harian', level: 'Kampanye', panjang: 'Kata Panjang', race: 'Race Unik', coop: 'Co-op Bersama'
};
export const EMOJI = ['👏', '🔥', '💡', '😮', '😄', '🤔'];
export interface SusunPrefs { ukuran: number; haptics: boolean; colorBlind: boolean; tinjau: boolean; stats: Stats }
export function susunPrefs(): SusunPrefs {
  const p = store.susun(), u = Number(p.ukuran);
  return { ukuran: u === 6 || u === 8 ? u : 7, haptics: !!p.haptics, colorBlind: !!p.colorBlind, tinjau: p.tinjau !== false, stats: normalizeStats(p.stats) };
}
export const putSusun = (patch: Record<string, unknown>): void => store.setSusun(patch);
export const putStats = (s: Stats): void => store.setSusun({ stats: s });
export const clock = (ms: number): string => { const s = Math.max(0, Math.ceil((Number(ms) || 0) / 1000)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); };

export function foundHTML(list: Entry[], kosong = 'Belum ada kata. Coba yang pendek dulu.'): string {
  if (!list.length) return `<p class="su-empty">${esc(kosong)}</p>`;
  const groups: Record<string, Entry[]> = {};
  list.forEach((it) => { const k = it.abaikan ? 'Tidak dihitung' : it.keyword ? 'Kata kunci' : it.emas ? 'Huruf Emas' : 'Kata ditemukan'; (groups[k] ||= []).push(it); });
  return Object.keys(groups).map((label) => `<div class="su-found__group"><span class="su-found__label">${esc(label)}</span>${groups[label]!.map((it) =>
    `<span class="su-chip ${it.keyword ? 'su-chip--keyword' : it.emas ? 'su-chip--repeat' : ''}">${esc(it.kata.toUpperCase())} <small>+${it.skor}</small></span>`).join('')}</div>`).join('');
}
export function hintHTML(r: Round): string {
  if (!r.bisaPetunjuk || !r.hint.list.length) return '';
  const sudah = new Set(r.kata.map((x) => x.kata));
  return `<div class="su-hints" aria-label="Petunjuk yang sudah dibuka">${r.hint.list.map((h, i) => `<span class="su-hint${sudah.has(h.kata) ? ' is-found' : ''}"><small>#${i + 1}</small> Huruf awal <strong>${esc(h.awal.toUpperCase())}</strong> · <strong>${h.panjang}</strong> huruf${sudah.has(h.kata) ? ' ✓' : ''}</span>`).join('')}</div>`;
}
export function entryHTML(r: Round): string {
  if (!r.input) return '<span class="su-entry__empty">Ketik huruf atau ketuk ubin</span>';
  return r.pilih.map((i) => { const j = r.huruf[i] === '?'; const ch = j ? r.jokerHuruf || '?' : r.huruf[i]!; return `<span class="su-slot${j ? ' su-slot--joker' : ''}">${esc(ch.toUpperCase())}</span>`; }).join('');
}
export function boardHTML(r: Round, flash = false, shake = false): string {
  return `<div class="su-board${shake ? ' is-shake' : ''}" data-su-board>${r.huruf.map((ch, i) => {
    const gold = r.emas.includes(i);
    return `<button type="button" class="su-tile${r.pilih.includes(i) ? ' is-selected' : ''}${gold ? ' su-tile--gold' + (flash ? ' is-moved' : '') : ''}${ch === '?' ? ' su-tile--joker' : ''}" data-su="tile" data-v="${i}" draggable="true" data-su-drag="${i}" aria-label="Ubin ${esc(ch.toUpperCase())}${gold ? ', emas' : ''}">${esc(ch.toUpperCase())}${gold ? '<span class="su-tile__icon" aria-hidden="true">★</span>' : ''}</button>`;
  }).join('')}</div>`;
}
export function jokerPickHTML(r: Round): string {
  if (r.jokerIdx < 0 || !r.pilih.includes(r.jokerIdx)) return '';
  return `<div class="su-jokerpick"><span>Huruf pengganti Joker:</span>${'abcdefghijklmnopqrstuvwxyz'.split('').map((ch) => `<button type="button" data-su="joker" data-v="${ch}" aria-pressed="${r.jokerHuruf === ch}">${ch.toUpperCase()}</button>`).join('')}</div>`;
}
export function controlsHTML(r: Round, jeda = false): string {
  return `<div class="su-controls"><button type="button" data-su="hapus"${r.input && !jeda ? '' : ' disabled'}>Hapus</button><button type="button" data-su="acak"${jeda ? ' disabled' : ''}>Acak</button>` +
    (r.bisaPetunjuk ? `<button type="button" class="su-hint-btn" data-su="petunjuk"${r.hint.sisa > 0 && r.skor >= 15 && !jeda ? '' : ' disabled'}>Petunjuk −15 · ${r.hint.sisa}</button>` : '') +
    `<button type="button" class="su-primary" data-su="kirim"${r.input.length >= 3 && !jeda ? '' : ' disabled'}>Kirim ↵</button></div>`;
}
export function barsHTML(r: Round, durasiMs: number, sisaMs: number, label: string): string {
  const prog = Math.max(0, Math.min(100, ((durasiMs - sisaMs) / durasiMs) * 100)), combo = Math.min(100, (r.streak / 5) * 100);
  const emas = r.emas.length ? r.emas.map((i) => i + 1).join(', ') : '—';
  return `<div class="su-bars"><div class="su-barlabel"><span>${esc(label)}</span><span>Emas: ubin ${emas}</span></div><div class="su-bar"><i style="width:${prog.toFixed(1)}%"></i></div>` +
    `<div class="su-barlabel"><span>Kombo ×${C.comboMultiplier(r.streak).toFixed(1)}</span><span>3 huruf: ${Math.min(r.short3, 8)}/8</span></div><div class="su-bar su-bar--combo"><i style="width:${combo.toFixed(1)}%"></i></div></div>`;
}
export function terlewatHTML(list: { kata: string; skor: number }[]): string {
  return list.length ? `<div class="su-found__group">${list.map((it) => `<span class="su-chip">${esc(it.kata.toUpperCase())} <small>+${it.skor}</small></span>`).join('')}</div>` : '<p class="su-empty">Semua kata sudah kamu temukan.</p>';
}
