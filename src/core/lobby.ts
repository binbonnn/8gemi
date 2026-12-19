/**
 * Lobi bersama semua game (meniru Game 1–3): judul + deskripsi, tombol Setting dan Suara,
 * papan peringkat, serta dua tombol Main Solo dan Duel. Pilihan mode, varian duel, dan setting
 * dibuka dalam lembar (sheet) yang tetap berada di dalam `host`, sehingga penangan klik game
 * yang sudah ada (event delegation pada host) tetap bekerja tanpa diubah.
 */
import { audio } from './audio';
import { store } from './store';
import { esc } from './util';
import { lbBind, lbHtml, type LbOpts } from './leaderboard';

export interface Sheet { title: string; html: string; hint?: string }
export interface LobbyOpts {
  title: string;
  desc: string;
  note?: string;
  lb: LbOpts;
  /** Dipanggil setiap kali lembar dibuka/dibuka ulang, agar isinya selalu segar. */
  solo: () => Sheet;
  duel?: () => Sheet;
  settings?: () => Sheet;
  /** Dipanggil setelah lembar dimasukkan ke DOM (mis. memuat data lazy). */
  onOpen?: (name: 'solo' | 'duel' | 'settings') => void;
  soloLabel?: string;
  duelLabel?: string;
}
type Name = 'solo' | 'duel' | 'settings';
interface Bound { opts: LobbyOpts; open: Name | null; route: string; keydown: (e: KeyboardEvent) => void }
const bound = new WeakMap<HTMLElement, Bound>();

const soundIcon = (): string => (store.settings().sound ? '🔊' : '🔇');
const soundLabel = (): string => (store.settings().sound ? 'Matikan suara' : 'Nyalakan suara');

export function lobbyHtml(o: LobbyOpts): string {
  return `<section class="panel lobby" data-lobby-root>
    <div class="lobby__head">
      <div class="lobby__text"><h2 class="lobby__title">${esc(o.title)}</h2><p class="lobby__desc">${esc(o.desc)}</p></div>
      <div class="lobby__tools">
        <button type="button" class="lobby__icon" data-lobby="sound" aria-label="${soundLabel()}">${soundIcon()}</button>
        ${o.settings ? '<button type="button" class="lobby__icon" data-lobby="settings" aria-label="Setting"><svg viewBox="0 0 24 24" width="1.25em" height="1.25em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></button>' : ''}
      </div>
    </div>
    ${o.note ? `<p class="note" role="note">${esc(o.note)}</p>` : ''}
  </section>
  ${lbHtml(o.lb)}
  <div class="lobby__cta">
    <button type="button" class="btn btn--primary btn--lg" data-lobby="solo">${esc(o.soloLabel ?? 'Main Solo')}</button>
    ${o.duel ? `<button type="button" class="btn btn--lg lobby__duel" data-lobby="duel">${esc(o.duelLabel ?? 'Duel 1v1')}</button>` : ''}
  </div>`;
}

function closeSheet(host: HTMLElement, b: Bound): void {
  host.querySelector('.lobby-sheet')?.remove();
  b.open = null;
}

function openSheet(host: HTMLElement, b: Bound, name: Name): void {
  const make = b.opts[name];
  if (!make) return;
  const s = make();
  host.querySelector('.lobby-sheet')?.remove();
  b.open = name;
  const el = document.createElement('div');
  el.className = 'lobby-sheet';
  el.innerHTML = `<div class="lobby-sheet__backdrop" data-lobby-close></div>
    <div class="lobby-sheet__panel" role="dialog" aria-modal="true" aria-label="${esc(s.title)}">
      <div class="lobby-sheet__bar"><h3>${esc(s.title)}</h3><button type="button" class="lobby__icon" data-lobby-close aria-label="Tutup">✕</button></div>
      ${s.hint ? `<p class="muted tiny">${esc(s.hint)}</p>` : ''}
      <div class="lobby-sheet__body">${s.html}</div></div>`;
  host.appendChild(el);
  b.opts.onOpen?.(name);
  (el.querySelector('.lobby-sheet__body button, .lobby-sheet__body input, [data-lobby-close]') as HTMLElement | null)?.focus({ preventScroll: true });
}

export function lobbyBind(host: HTMLElement, o: LobbyOpts, alive: () => boolean = () => host.isConnected): void {
  lbBind(host, o.lb, alive);
  let b = bound.get(host);
  const route = host.dataset.route ?? '';
  if (b) { b.opts = o; if (b.route !== route) { b.route = route; b.open = null; } return; }
  b = { opts: o, open: null, route, keydown: () => undefined };
  bound.set(host, b);
  const self = b;
  self.keydown = (e: KeyboardEvent): void => { if (e.key === 'Escape' && self.open) closeSheet(host, self); };
  document.addEventListener('keydown', self.keydown);
  host.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const act = t.closest<HTMLElement>('[data-lobby]');
    if (act && host.contains(act)) {
      const k = act.dataset.lobby;
      if (k === 'sound') {
        const v = !store.settings().sound; store.setSetting('sound', v); audio.setEnabled(v); if (v) audio.click();
        host.querySelectorAll<HTMLElement>('[data-lobby="sound"]').forEach((n) => { n.textContent = soundIcon(); n.setAttribute('aria-label', soundLabel()); });
        return;
      }
      if (k === 'solo' || k === 'duel' || k === 'settings') { audio.click(); openSheet(host, self, k); }
      return;
    }
    if (t.closest('[data-lobby-close]')) { closeSheet(host, self); return; }
    // Klik di dalam lembar: bila penangan game merender ulang lobi, buka kembali lembar yang sama.
    if (self.open && t.closest('.lobby-sheet')) {
      const name = self.open;
      setTimeout(() => {
        if (!host.isConnected || !self.open) return;
        if (host.querySelector('.lobby-sheet')) { if (!host.querySelector('[data-lobby-root]')) closeSheet(host, self); return; }
        if (host.querySelector('[data-lobby-root]')) openSheet(host, self, name); else self.open = null;
      }, 0);
    }
  });
}

/** Dipanggil saat game dibuang agar pendengar global dilepas. */
export function lobbyDispose(host: HTMLElement): void {
  const b = bound.get(host);
  if (b) document.removeEventListener('keydown', b.keydown);
  bound.delete(host);
}
export type { LbOpts };
