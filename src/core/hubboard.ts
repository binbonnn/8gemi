/**
 * Papan "Juara Duel" di lobi utama: pemain dengan kemenangan duel terbanyak di semua game.
 * Hanya membaca koleksi yang sudah ada (*_duel_wins dan memo_profiles); tidak ada skema baru.
 */
import type { BoardRow } from '../engine/rank';
import { fetchDuelWins, WIN_COLL } from './cloud';
import { fetchMemoDuelWins } from '../games/memo/cloud';
import { esc } from './util';
import { lbBind, lbHtml } from './leaderboard';
import { qoModal } from '../games/quiz/qo';

export const DUEL_GAMES: Record<string, string> = {
  multiply: 'Perkalian 1–10', knowledge: 'Pengetahuan Dasar', advmath: 'Perkalian Lanjutan', memo: 'Memo Mayhem', refleks: 'Reaksi', kata: 'Katakunci', susun: 'Susun Kata'
};

/** Logo tiap game (sama dengan kartu di lobi utama). */
export const GAME_GLYPH: Record<string, string> = {
  multiply: '×', knowledge: '?', advmath: '✦', memo: '🧠', refleks: '⚡', kata: '🚀', susun: '🔤', piksel: '🏎️'
};

export interface Champ extends BoardRow { per: Record<string, number> }

/** Gabungkan papan kemenangan per game menjadi satu daftar per pemain (kunci: uid, cadangan nama). */
export function mergeWins(byGame: Record<string, BoardRow[]>): Champ[] {
  const map = new Map<string, Champ>();
  for (const [g, rows] of Object.entries(byGame)) {
    for (const r of rows) {
      const n = Math.floor(Number(r.score) || 0);
      if (n <= 0) continue;
      const k = r.uid ? 'u:' + r.uid : 'n:' + String(r.name ?? '').trim().toLowerCase();
      const c = map.get(k) ?? { id: k, uid: r.uid, name: r.name, avatar: r.avatar, score: 0, per: {} };
      c.score = (c.score ?? 0) + n;
      c.per[g] = (c.per[g] ?? 0) + n;
      map.set(k, c);
    }
  }
  return [...map.values()].sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || String(a.name).localeCompare(String(b.name)));
}

let memo: { t: number; rows: Champ[] } | null = null, inflight: Promise<Champ[]> | null = null;
/** Dipakai ulang 60 dtk dan dibagi antar-render agar status Firebase tidak memicu pengambilan berulang. */
export function fetchChampions(): Promise<Champ[]> {
  if (memo && Date.now() - memo.t < 60000) return Promise.resolve(memo.rows);
  inflight ??= loadChampions().then((rows) => { memo = { t: Date.now(), rows }; return rows; }).finally(() => { inflight = null; });
  return inflight;
}
async function loadChampions(): Promise<Champ[]> {
  const games = Object.keys(WIN_COLL);
  const res = await Promise.all([...games.map((g) => fetchDuelWins(g, 50).then((r) => [g, r] as const)), fetchMemoDuelWins(50).then((r) => ['memo', r] as const)]);
  return mergeWins(Object.fromEntries(res)).slice(0, 10);
}

export function detailHtml(c: Champ): string {
  const rows = Object.entries(c.per).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return '';
  const top = rows[0]![1];
  /* Hanya logo game (nama lengkap ada di aria-label/title untuk pembaca layar dan tooltip). */
  return `<ul class="champ-logos">${rows.map(([g, n]) => { const nm = DUEL_GAMES[g] ?? g; return `<li class="champ-logo${n === top ? ' is-top' : ''}" title="${esc(nm)}" aria-label="${esc(nm)}: ${n} kali menang"><span class="champ-logo__medal" aria-hidden="true">${GAME_GLYPH[g] ?? '🎮'}</span><span class="champ-logo__n" aria-hidden="true">${n}<small>×</small></span></li>`; }).join('')}</ul>`;
}

export function openDetail(c: Champ): void {
  const html = detailHtml(c);
  if (!html) return;
  qoModal({ title: `${esc(c.avatar || '👤')} ${esc(c.name ?? 'Pemain')}`, body: `<div class="champ-detail"><p class="champ-total"><span class="champ-total__n">${c.score}</span><span class="champ-total__l">kemenangan duel</span></p>${html}</div>`, footer: '<button class="btn-playful btn-playful-success" type="button" data-dismiss>Tutup</button>' } as never);
}

/** Html panel + pemasangan perilaku. Panggil bind() setelah html masuk ke DOM. */
export function championsPanel(): { html: string; bind(host: HTMLElement, alive: () => boolean): void } {
  const opts = {
    title: 'Juara Duel',
    tabs: [{ key: 'champ', label: 'Juara Duel', fetch: fetchChampions }],
    value: (r: BoardRow) => `${r.score ?? 0} menang`,
    sub: (r: BoardRow) => { const n = Object.keys((r as Champ).per ?? {}).length; return n > 1 ? `${n} game` : ''; },
    detail: () => '<button class="hub-champ-detail" type="button" aria-label="Lihat detail kemenangan per game" title="Detail kemenangan">🏅</button>',
    onDetail: (r: BoardRow) => openDetail(r as Champ)
  };
  return { html: `<section class="panel hub-champs" aria-label="Juara Duel"><header class="hub-champs__head"><span class="hub-champs__orn" aria-hidden="true"></span><h2>Juara Duel</h2><span class="hub-champs__orn" aria-hidden="true"></span></header><p class="hub-champs__sub">Penakluk duel terbanyak dari semua game</p><div class="qo">${lbHtml(opts)}</div></section>`, bind: (host, alive) => lbBind(host, opts, alive) };
}
