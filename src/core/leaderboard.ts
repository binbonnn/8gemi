/**
 * Papan peringkat bersama (podium 3 besar + daftar 4–10 + tab per papan), meniru Game 1–3.
 * Sumber: papan global (Firestore lewat fetch) bila aktif, jika kosong/gagal jatuh ke papan lokal.
 * Tidak menyentuh skema Firestore: hanya membaca papan yang sudah ada.
 */
import type { BoardRow } from '../engine/rank';
import { esc } from './util';
import { enabled } from './cloud';
import { renderPodium, type PodiumFmt } from '../games/quiz/qo';

/** Keterangan di bawah papan: satu teks untuk semua game. Data hanya dari Firebase. */
export const boardNote = (): string => (enabled() ? '' : 'Papan skor tidak tersedia.');
/** Peringatan mode tamu: satu teks untuk semua game. */
export const GUEST_NOTE = 'Buat profil agar skormu tersimpan dan bisa ikut duel.';

export interface LbTab {
  key: string;
  label: string;
  /** Baris tab (opsional): tab dengan nilai group sama tampil dalam satu baris. */
  group?: string;
  /** Html ikon (opsional); label tetap dipakai sebagai aria-label. */
  icon?: string;
  /** Pengambil papan global untuk tab ini (opsional). */
  fetch?: () => Promise<BoardRow[]>;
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
  /** Tombol detail per baris (opsional): html tombol; klik memanggil onDetail(baris). */
  detail?: (r: BoardRow) => string;
  onDetail?: (r: BoardRow) => void;
  /** Mode kombinasi: tiap baris tab (group) dipilih satu-satu; papan = gabungan pilihan semua baris. group → key tab terpilih. */
  combo?: (sel: Record<string, string>) => Promise<BoardRow[]>;
  /** Pilihan awal per grup untuk papan combo; tanpa ini tab pertama tiap grup. */
  initial?: Record<string, string>;
  /** Label aksesibilitas per baris tab (group → label). */
  groupLabels?: Record<string, string>;
}

const tabBtn = (t: LbTab, on: boolean): string => `<button class="leaderboard-tab lb__tab${t.icon ? ' lb__tab--ico' : ''}${on ? ' is-active is-on' : ''}" type="button" role="tab" aria-selected="${on}" data-lb-tab="${esc(t.key)}"${t.icon ? ` aria-label="${esc(t.label)}" title="${esc(t.label)}"` : ''}>${t.icon ? `<span class="lb__ico" aria-hidden="true" title="${esc(t.label)}">${t.icon}</span><small>${esc(t.label)}</small>` : esc(t.label)}</button>`;
function tabRows(o: LbOpts): string {
  const groups: LbTab[][] = [];
  for (const t of o.tabs) { const g = groups.find((x) => x[0]!.group === t.group); if (g) g.push(t); else groups.push([t]); }
  return `<div data-lb-tabset>${groups.map((g) => `<div class="leaderboard-tabs" role="tablist" aria-label="${esc(o.groupLabels?.[g[0]!.group ?? ''] ?? 'Pilih papan')}">${g.map((t) => tabBtn(t, o.combo ? t.key === (o.initial?.[t.group ?? ''] ?? g[0]!.key) : t === o.tabs[0])).join('')}</div>`).join('')}</div>`;
}

export const lbHtml = (o: LbOpts): string => `<div class="leaderboard-panel" data-lb>
  ${o.duel ? `<div class="leaderboard-tabs" role="tablist" aria-label="Jenis papan"><button class="leaderboard-tab lb__modebtn is-active is-on" type="button" role="tab" aria-selected="true" data-lb-mode="solo">SOLO</button><button class="leaderboard-tab lb__modebtn" type="button" role="tab" aria-selected="false" data-lb-mode="duel">DUEL 1V1</button></div>` : ''}
  ${tabRows(o)}
  <div class="podium" data-lb-body aria-live="polite"></div><ul class="rank-list" data-lb-list></ul><p class="leaderboard-status" role="status" data-lb-src></p>
</div>`;

function show(rows: BoardRow[], o: LbOpts, key: string, pod: HTMLElement, list: HTMLElement): void {
  const f: PodiumFmt = { value: (r) => (key === '__duel' ? `${r.score ?? 0} kemenangan` : o.value(r, key)), meta: (r) => (o.sub && key !== '__duel' ? o.sub(r, key) : ''), extra: o.detail ? (r) => o.detail!(r).replace('<button', '<button data-lb-detail="' + rows.indexOf(r) + '"') : undefined };
  pod.innerHTML = renderPodium(rows, f);
  list.innerHTML = rows.length
    ? rows.slice(3, 7).map((r, i) => `<li class="rank-list-row"><span class="rank-list-position">${i + 4}</span><span class="rank-list-avatar">${esc(r.avatar || '👤')}</span><span class="rank-list-name">${esc(r.name ?? 'Pemain')}</span><span class="rank-list-dots" aria-hidden="true"></span><span class="rank-list-score">${esc(f.value(r))}<small>${esc(f.meta(r))}</small></span>${f.extra?.(r, i + 3) ?? ''}</li>`).join('')
    : '<li class="rank-list-empty">Belum ada yang nongol di sini.<br>Jadi yang pertama nyetor skor 🏁</li>';
}

/** Pasang perilaku tab. `alive` mengembalikan false bila layar sudah dibuang. */
export function lbBind(host: HTMLElement, o: LbOpts, alive: () => boolean = () => true): void {
  const root = host.querySelector<HTMLElement>('[data-lb]');
  if (!root) return;
  const body = root.querySelector<HTMLElement>('[data-lb-body]')!;
  const list = root.querySelector<HTMLElement>('[data-lb-list]')!;
  const src = root.querySelector<HTMLElement>('[data-lb-src]')!;
  let token = 0, cur: BoardRow[] = [];
  const sel: Record<string, string> = {};
  if (o.combo) for (const t of o.tabs) if (t.group && !(t.group in sel)) sel[t.group] = o.initial?.[t.group] ?? t.key;
  const comboTab = (): LbTab => ({ key: 'combo:' + Object.values(sel).join('|'), label: '', fetch: () => o.combo!({ ...sel }) });
  const load = async (key: string): Promise<void> => {
    const my = ++token;
    const tab = key === '__duel' ? o.duel && { ...o.duel, key: '__duel' } : o.combo ? comboTab() : o.tabs.find((t) => t.key === key);
    if (!tab) return;
    const first = !body.firstElementChild;
    if (first) body.innerHTML = '<div class="leaderboard-loading">Loading leaderboard...</div>';
    /* Papan lama tetap tampil (tidak dikosongkan) agar tidak berkedip; diredupkan hanya bila fetch lambat. */
    const dimTimer = first ? 0 : window.setTimeout(() => { if (my === token) root.classList.add('is-swapping'); }, 140);
    let rows: BoardRow[] = [];
    try { rows = tab.fetch ? await tab.fetch() : []; } catch { rows = []; }
    window.clearTimeout(dimTimer);
    if (my !== token || !alive() || !root.isConnected) return;
    cur = rows;
    const keep = list.offsetHeight;
    if (keep) list.style.minHeight = keep + 'px';
    show(rows, o, key, body, list);
    src.textContent = boardNote();
    root.classList.remove('is-swapping');
    if (!first) {
      for (const el of [body, list]) { el.classList.remove('lb-enter'); void el.offsetWidth; el.classList.add('lb-enter'); }
      window.setTimeout(() => { if (my === token) list.style.minHeight = ''; }, 260);
    } else list.style.minHeight = '';
  };
  root.addEventListener('click', (e) => {
    const d = (e.target as HTMLElement).closest<HTMLElement>('[data-lb-detail]');
    if (d && root.contains(d)) { e.stopPropagation(); const r = cur[Number(d.dataset.lbDetail)]; if (r) o.onDetail?.(r); return; }
    const m = (e.target as HTMLElement).closest<HTMLElement>('[data-lb-mode]');
    if (m && root.contains(m)) {
      e.stopPropagation();
      const duel = m.dataset.lbMode === 'duel';
      root.querySelectorAll<HTMLElement>('[data-lb-mode]').forEach((x) => { const on = x === m; x.classList.toggle('is-on', on); x.classList.toggle('is-active', on); x.setAttribute('aria-selected', String(on)); });
      root.querySelector<HTMLElement>('[data-lb-tabset]')?.toggleAttribute('hidden', duel);
      if (duel) void load('__duel');
      else void load(o.combo ? 'combo' : root.querySelector<HTMLElement>('.lb__tab.is-active')?.dataset.lbTab ?? o.tabs[0]!.key);
      return;
    }
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-lb-tab]');
    if (!b || !root.contains(b)) return;
    e.stopPropagation();
    const scope: ParentNode = o.combo ? (b.closest('.leaderboard-tabs') ?? root) : root;
    if (o.combo) { const g = o.tabs.find((t) => t.key === b.dataset.lbTab)?.group; if (g) sel[g] = b.dataset.lbTab!; }
    scope.querySelectorAll<HTMLElement>('[data-lb-tab]').forEach((x) => { const on = x === b; x.classList.toggle('is-on', on); x.classList.toggle('is-active', on); x.setAttribute('aria-selected', String(on)); });
    void load(b.dataset.lbTab!);
  });
  void load(o.combo ? 'combo' : o.tabs[0]!.key);
}
