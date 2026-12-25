/**
 * Lobi bersama semua game (meniru Game 1–3): judul + deskripsi, tombol Setting dan Suara,
 * papan peringkat, serta dua tombol Main Solo dan Duel. Pilihan mode, varian duel, dan setting
 * dibuka dalam lembar (sheet) yang tetap berada di dalam `host`, sehingga penangan klik game
 * yang sudah ada (event delegation pada host) tetap bekerja tanpa diubah.
 */
import { gameLogo } from './gamelogo';
import { audio } from './audio';
import { store } from './store';
import { esc } from './util';
import { router } from './router';
import { enabled as cloudEnabled } from './cloud';
import { lbBind, lbHtml, type LbOpts } from './leaderboard';
import '../styles/qo.generated.css';
import '../styles/qo-extra.css';
import '../styles/qo-arcade.css';

type Name = 'solo' | 'duel' | 'settings' | 'help' | 'create' | 'join';
export interface Sheet { title: string; html: string; hint?: string; /** isi berupa daftar count-option-button */ list?: boolean; footer?: string; /** dialog lebar (dua panel) */ wide?: boolean }

/** Tombol pilihan gaya Game 3 (count-option-button). `attrs` = atribut data-* untuk penangan game. */
export const optBtn = (attrs: string, emoji: string, title: string, sub: string, cls = ''): string =>
  `<button type="button" class="count-option-button${cls ? ' ' + cls : ''}" ${attrs}>${emoji ? `<span class="count-option-emoji">${emoji}</span>` : ''}<span class="count-option-text"><strong>${esc(title)}</strong>${sub ? `<small>${esc(sub)}</small>` : ''}</span></button>`;
/** Kalimat penentu peringkat 1, selalu paling atas di panel aturan (tebal, warna utama game). */
export const ruleGoal = (text: string): string => `<p class="score-rules-goal">${text}</p>`;
/** Isi panel aturan gaya Game 3: sub-judul, daftar poin, catatan. */
export const ruleList = (sub: string, items: [string, string, ('loss' | 'hint' | 'win')?][], note = ''): string =>
  `<p class="score-rules-sub">${sub}</p><ul class="score-rules-grid">${items.map(([pts, txt, k]) =>
    `<li class="score-rule${k ? ' is-' + k : ''}"><span class="score-rule-points">${pts}</span><span class="score-rule-text">${txt}</span></li>`).join('')}</ul>${note ? `<p class="score-rules-note">${note}</p>` : ''}`;
export interface LobbyOpts {
  title: string;
  /** Id game untuk logo di samping judul. */
  gameId?: string;
  desc: string;
  note?: string;
  lb: LbOpts;
  /** Dipanggil setiap kali lembar dibuka/dibuka ulang, agar isinya selalu segar. */
  solo: () => Sheet;
  duel?: () => Sheet;
  settings?: () => Sheet;
  /** Panel aturan yang dapat dibuka/ditutup di lobi. */
  rules?: { title: string; html: string; goal: string };
  /** Isi lembar tombol ? (Cara Bermain). */
  help?: { title: string; html: string };
  /** Bila ada: Duel 1v1 → Buat Room / Gabung Room. `duelCreate` = panel mode untuk Buat Room. */
  duelCreate?: () => Sheet;
  duelJoin?: () => Sheet;
  /** Dipanggil setelah lembar dimasukkan ke DOM (mis. memuat data lazy). */
  onOpen?: (name: Name) => void;
  soloLabel?: string;
  duelLabel?: string;
}
interface Bound { opts: LobbyOpts; open: Name | null; route: string; keydown: (e: KeyboardEvent) => void }
const bound = new WeakMap<HTMLElement, Bound>();

const soundIcon = (): string => (store.settings().sound ? '🔊' : '🔇');
const soundLabel = (): string => (store.settings().sound ? 'Matikan suara' : 'Nyalakan suara');

/** Daftar aturan polos (<ul><li>) → kotak aturan gaya Game 3. */
const ruleHtml = (h: string): string => h.includes('score-rule') ? h : h.replace(/<ul>/g, '<ul class="score-rules-grid">').replace(/<li>/g, '<li class="score-rule"><span class="score-rule-text">').replace(/<\/li>/g, '</span></li>');

export function lobbyHtml(o: LobbyOpts): string {
  const gear = '<button type="button" class="icon-button" data-lobby="settings" aria-label="Setting">⚙️</button>';
  return `<div class="qo qo-page" data-lobby-root><section class="view active">
    <div class="lobby-topbar">
      <button type="button" class="breadcrumb-back" data-exit>← Semua Game</button>
      <div class="dashboard-header-actions">
        <button type="button" class="icon-button" data-lobby="sound" aria-label="${soundLabel()}">${soundIcon()}</button>
        ${o.settings ? gear : ''}
        ${o.help ? '<button type="button" class="icon-button" data-lobby="help" aria-label="Cara bermain">❔</button>' : ''}
      </div>
    </div>
    <header class="dashboard-header">
      <div class="dashboard-heading">${o.gameId ? `<span class="glogo-hero">${gameLogo(o.gameId)}</span>` : ''}<h1 class="lobby__title">${esc(o.title)}</h1><p class="subtitle lobby__desc">${esc(o.desc)}</p></div>
      <div class="deco-moon" aria-hidden="true"></div><div class="deco-planet" aria-hidden="true"></div>
      <svg class="deco-constellation" viewBox="0 0 160 60" aria-hidden="true">
        <g stroke="rgba(255,255,255,0.35)" stroke-width="1" fill="none"><path d="M8 40 L35 15 L62 30 L95 8 L128 22 L150 12" /></g>
        <g fill="#ffe9a8"><circle cx="8" cy="40" r="2" /><circle cx="35" cy="15" r="1.6" /><circle cx="62" cy="30" r="2.2" /><circle cx="95" cy="8" r="1.6" /><circle cx="128" cy="22" r="2" /><circle cx="150" cy="12" r="1.6" /></g>
      </svg>
    </header>
    ${o.note ? `<p class="note" role="note">${esc(o.note)}</p>` : ''}
    ${o.rules ? `<details class="score-rules lobby__rules" open><summary class="score-rules-title">${o.rules.title} <span class="score-rules-hint" aria-hidden="true"></span></summary>${ruleGoal(o.rules.goal)}${ruleHtml(o.rules.html)}</details>` : ''}
    ${lbHtml(o.lb)}
    <div class="cta-row">
      <button type="button" class="btn-playful btn-playful-primary btn-start-game" data-lobby="solo">▶️ ${esc(o.soloLabel ?? 'Main Solo')}</button>
      ${o.duel || o.duelCreate ? `<button type="button" class="btn-playful btn-playful-secondary btn-start-game" data-lobby="duel">⚔️ ${esc(o.duelLabel ?? 'Duel 1v1')}</button>` : ''}
    </div>
  </section></div>`;
}

function closeSheet(host: HTMLElement, b: Bound): void {
  host.querySelector('.lobby-sheet')?.remove();
  if (!document.querySelector('.qo-layer .modal')) document.body.classList.remove('qo-modal-open');
  b.open = null;
}

function duelChoice(): Sheet {
  const ready = cloudEnabled() && store.isRegistered();
  const why = !cloudEnabled() ? 'Duel online sedang tidak tersedia.' : !store.isRegistered() ? 'Buat profil di Beranda dulu untuk bermain duel online.' : '';
  const dis = ready ? '' : ' disabled';
  return { title: '⚔️ Duel 1v1', hint: why || undefined, list: true,
    html: optBtn(`data-lobby="create"${dis}`, '🆕', 'Buat Room', 'Kirim kodenya ke temanmu') + optBtn(`data-lobby="join"${dis}`, '🔑', 'Gabung Room', 'Masukkan kode dari temanmu') };
}

function openSheet(host: HTMLElement, b: Bound, name: Name): void {
  let s: Sheet | undefined;
  if (name === 'help') s = b.opts.help ? { title: '📚 ' + b.opts.help.title, html: b.opts.help.html, footer: '<button type="button" class="btn-playful btn-playful-primary" data-lobby-close>Oke, paham</button>' } : undefined;
  else if (name === 'create') s = b.opts.duelCreate?.();
  else if (name === 'join') {
    s = b.opts.duelJoin?.();
    /* Bentuk formulir sama dengan Gabung Room Game 1–3 */
    if (s) s = { ...s, html: s.html.replace(/<label class="su-formlabel" for="(\w+)">Kode room<input /, '<label class="save-record-label" for="$1">Kode Room</label><input class="form-control playful-input duel-code-input" ').replace('<div class="rf-join"><label for="rfCodeL">Kode room</label><input ', '<div><label class="save-record-label" for="rfCodeL">Kode Room</label><input class="form-control playful-input duel-code-input" ').replace('</label><div class="', '<div class="').replace(/class="btn btn--primary"/g, 'class="btn-playful btn-playful-success"') };
  }
  else if (name === 'duel' && b.opts.duelCreate) s = duelChoice();
  else s = b.opts[name]?.();
  if (!s) return;
  host.querySelector('.lobby-sheet')?.remove();
  b.open = name;
  const el = document.createElement('div');
  el.className = 'qo qo-layer lobby-sheet';
  el.innerHTML = `<div class="modal-backdrop show" data-lobby-close></div>
    <div class="modal fade show" tabindex="-1" role="dialog" aria-modal="true" aria-label="${esc(s.title)}">
      <div class="modal-dialog modal-dialog-centered${s.wide ? ' modal-lg' : ''}"><div class="modal-content playful-modal lobby-sheet__panel">
        <div class="modal-header lobby-sheet__bar"><h1 class="modal-title fs-5">${s.title}</h1><button type="button" class="btn-close" data-lobby-close aria-label="Tutup"></button></div>
        <div class="modal-body${s.list ? ' count-option-list' : ''}">${s.hint ? `<p class="duel-waiting-text" role="note">${esc(s.hint)}</p>` : ''}${s.html}</div>
        ${s.footer ? `<div class="modal-footer">${s.footer}</div>` : ''}
      </div></div></div>`;
  document.body.classList.add('qo-modal-open');
  el.querySelector('.modal')!.addEventListener('click', (ev) => { if (ev.target === ev.currentTarget) closeSheet(host, b); });
  host.appendChild(el);
  // Aksi sheet yang meninggalkan lobi secara asinkron (mis. membuat room) → tutup lembar begitu lobi hilang.
  const mo = new MutationObserver(() => {
    if (!el.isConnected) { mo.disconnect(); return; }
    if (!host.querySelector('[data-lobby-root]')) { mo.disconnect(); closeSheet(host, b); }
  });
  mo.observe(host, { childList: true, subtree: true });
  b.opts.onOpen?.(name);
  (el.querySelector('.modal-body button, .modal-body input, [data-lobby-close]') as HTMLElement | null)?.focus({ preventScroll: true });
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
      if (k === 'solo' || k === 'duel' || k === 'settings' || k === 'help' || k === 'create' || k === 'join') { audio.click(); openSheet(host, self, k); }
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

/** Tombol ← di dalam game: dari lobi → Hub; dari dalam permainan/duel → kembali ke lobi game (setelah konfirmasi bila ada sesi aktif). */
export async function exitGame(host: HTMLElement, toLobby: () => void): Promise<void> {
  if (host.querySelector('[data-lobby-root]')) { await router.go('hub'); return; }
  if (!(await router.confirmGuard())) return;
  toLobby();
}
