/**
 * Papan peringkat bersama (podium 3 besar + daftar 4–10 + tab per papan), meniru Game 1–3.
 * Sumber: papan global (Firestore lewat fetch) bila aktif, jika kosong/gagal jatuh ke papan lokal.
 * Tidak menyentuh skema Firestore: hanya membaca papan yang sudah ada.
 */
import type { BoardRow } from '../engine/rank';
import { esc } from './util';

export interface LbTab {
  key: string;
  label: string;
  /** Baris tab (opsional): tab dengan nilai group sama tampil dalam satu baris. */
  group?: string;
  /** Html ikon (opsional); label tetap dipakai sebagai aria-label. */
  icon?: string;
  /** Pengambil papan global untuk tab ini (opsional). */
  fetch?: () => Promise<BoardRow[]>;
  /** Papan lokal untuk tab ini (cadangan). */
  local?: () => BoardRow[];
}
export interface LbOpts {
  title: string;
  hint?: string;
  tabs: LbTab[];
  /** Papan kemenangan duel (1 kemenangan = 1 poin). Bila ada, muncul navigasi SOLO / DUEL 1V1 di kiri papan. */
  duel?: LbTab;
  /** Pakai ikon/label pendek pada tab tertentu (opsional): key → html ikon. */
  tabIcons?: Record<string, string>;
  /** Teks nilai utama baris (mis. "120 poin"). */
  value: (r: BoardRow, tabKey: string) => string;
  /** Keterangan kecil di bawah nama (opsional). */
  sub?: (r: BoardRow, tabKey: string) => string;
  /** Apakah sumber global aktif (tampilan label sumber). */
  globalOn?: boolean;
}

const tabBtn = (t: LbTab, on: boolean): string => `<button class="lb__tab${on ? ' is-on' : ''}${t.icon ? ' lb__tab--ico' : ''}" type="button" role="tab" aria-selected="${on}" data-lb-tab="${esc(t.key)}"${t.icon ? ` aria-label="${esc(t.label)}" title="${esc(t.label)}"` : ''}>${t.icon ? `<span aria-hidden="true">${t.icon}</span>` : esc(t.label)}</button>`;
function tabRows(o: LbOpts): string {
  const groups: LbTab[][] = [];
  for (const t of o.tabs) { const g = groups.find((x) => x[0]!.group === t.group); if (g) g.push(t); else groups.push([t]); }
  return `<div class="lb__tabset" data-lb-tabset>${groups.map((g) => `<div class="lb__tabs" role="tablist" aria-label="Pilih papan">${g.map((t) => tabBtn(t, t === o.tabs[0])).join('')}</div>`).join('')}</div>`;
}

export const lbHtml = (o: LbOpts): string => `<section class="panel lb" data-lb>
  <p class="kicker">Papan peringkat</p><h2>${esc(o.title)}</h2>
  ${o.hint ? `<p class="muted lb__hint">${esc(o.hint)}</p>` : ''}
  <div class="lb__layout${o.duel ? ' has-mode' : ''}">
  ${o.duel ? `<div class="lb__mode" role="tablist" aria-label="Jenis papan"><button class="lb__modebtn is-on" type="button" role="tab" aria-selected="true" data-lb-mode="solo">SOLO</button><button class="lb__modebtn" type="button" role="tab" aria-selected="false" data-lb-mode="duel">DUEL 1V1</button></div>` : ''}
  <div class="lb__main">
  ${tabRows(o)}
  <div class="lb__body" data-lb-body aria-live="polite"><p class="muted">Memuat papan…</p></div>
  <p class="tiny muted lb__src" data-lb-src></p>
  </div></div>
</section>`;

function rowsHtml(rows: BoardRow[], o: LbOpts, key: string): string {
  const valOf = (r: BoardRow, k: string): string => (k === '__duel' ? `${r.score ?? 0} kemenangan` : o.value(r, k));
  if (!rows.length) return '<p class="empty">Belum ada skor di papan ini. Mainkan satu sesi untuk jadi yang pertama.</p>';
  const top = rows.slice(0, 3), rest = rows.slice(3, 10);
  const slot = (r: BoardRow | undefined, rank: number): string => r
    ? `<div class="lb__pod lb__pod--${rank}"><span class="lb__medal" aria-hidden="true">${rank === 1 ? '🏆' : rank === 2 ? '🥈' : '🥉'}</span>
        <span class="lb__av" aria-hidden="true">${esc(r.avatar ?? '🦊')}</span><strong class="lb__name">${esc(r.name ?? 'Pemain')}</strong>
        <span class="lb__val">${esc(valOf(r, key))}</span>${o.sub && key !== '__duel' ? `<small class="lb__sub">${esc(o.sub(r, key))}</small>` : ''}
        <span class="lb__block" aria-label="Peringkat ${rank}">${rank}</span></div>`
    : `<div class="lb__pod lb__pod--${rank} is-empty"><span class="lb__name">—</span><span class="lb__block" aria-label="Peringkat ${rank}">${rank}</span></div>`;
  return `<div class="lb__podium">${slot(top[1], 2)}${slot(top[0], 1)}${slot(top[2], 3)}</div>
    ${rest.length ? `<ol class="lb__list" start="4">${rest.map((r, i) => `<li><span class="lb__rank">${i + 4}</span><span class="lb__who"><span aria-hidden="true">${esc(r.avatar ?? '🦊')}</span> ${esc(r.name ?? 'Pemain')}</span>
      <span class="lb__val">${esc(valOf(r, key))}</span>${o.sub && key !== '__duel' ? `<small class="lb__sub">${esc(o.sub(r, key))}</small>` : ''}</li>`).join('')}</ol>` : ''}`;
}

/** Pasang perilaku tab. `alive` mengembalikan false bila layar sudah dibuang. */
export function lbBind(host: HTMLElement, o: LbOpts, alive: () => boolean = () => true): void {
  const root = host.querySelector<HTMLElement>('[data-lb]');
  if (!root) return;
  const body = root.querySelector<HTMLElement>('[data-lb-body]')!;
  const src = root.querySelector<HTMLElement>('[data-lb-src]')!;
  let token = 0;
  const load = async (key: string): Promise<void> => {
    const my = ++token;
    const tab = key === '__duel' ? o.duel && { ...o.duel, key: '__duel' } : o.tabs.find((t) => t.key === key);
    if (!tab) return;
    body.innerHTML = '<p class="muted">Memuat papan…</p>';
    let rows: BoardRow[] = [], from = 'lokal';
    if (tab.fetch) {
      try { rows = await tab.fetch(); if (rows.length) from = 'global'; } catch { rows = []; }
    }
    if (!rows.length && tab.local) rows = tab.local();
    if (my !== token || !alive() || !root.isConnected) return;
    body.innerHTML = rowsHtml(rows, o, key);
    src.textContent = from === 'global' ? 'Sumber: papan global.' : tab.fetch ? 'Papan global kosong atau tidak aktif. Menampilkan papan di perangkat ini.' : 'Sumber: papan di perangkat ini.';
  };
  root.addEventListener('click', (e) => {
    const m = (e.target as HTMLElement).closest<HTMLElement>('[data-lb-mode]');
    if (m && root.contains(m)) {
      e.stopPropagation();
      const duel = m.dataset.lbMode === 'duel';
      root.querySelectorAll<HTMLElement>('[data-lb-mode]').forEach((x) => { const on = x === m; x.classList.toggle('is-on', on); x.setAttribute('aria-selected', String(on)); });
      root.querySelector<HTMLElement>('[data-lb-tabset]')?.toggleAttribute('hidden', duel);
      if (duel) void load('__duel');
      else void load(root.querySelector<HTMLElement>('.lb__tab.is-on')?.dataset.lbTab ?? o.tabs[0]!.key);
      return;
    }
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-lb-tab]');
    if (!b || !root.contains(b)) return;
    e.stopPropagation();
    root.querySelectorAll<HTMLElement>('[data-lb-tab]').forEach((x) => { const on = x === b; x.classList.toggle('is-on', on); x.setAttribute('aria-selected', String(on)); });
    void load(b.dataset.lbTab!);
  });
  void load(o.tabs[0]!.key);
}
