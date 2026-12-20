/**
 * Layar akhir solo bersama (disalin dari modal selesai Game 1–3): judul, kotak statistik,
 * kotak insight peringkat, tombol Simpan (hanya pemain berprofil) / Main Lagi / Lobi.
 * Papan hanya dari Firebase; tanpa profil tidak ada tombol simpan.
 */
import { AVATARS, avatarPicker, qoConfetti, qoModal, qoToast, type QoModal } from '../games/quiz/qo';
import { insightHtml, insightScore, type Insight } from '../games/quiz/insight';
import { boardConfig, compareEntries, rankFor, type BoardRow } from '../engine/rank';
import { fetchBoard, enabled, type SaveResult } from './cloud';
import { store } from './store';
import { audio } from './audio';
import { esc } from './util';

export interface EndOpts {
  title?: string;
  /** Baris statistik: [ikon, label, nilai]; baris pertama jadi statistik utama. */
  stats: [string, string, string][];
  /** HTML tambahan di bawah insight (mis. tabel per soal). */
  extra?: string;
  /** Kunci papan global untuk insight peringkat. */
  boardKey: string;
  /** Kandidat baris papan (dipakai insight dan simpan). */
  cand: BoardRow;
  /** Pengambil papan khusus (mis. Memo menggabung beberapa papan). */
  rows?: () => Promise<BoardRow[]>;
  /** Format selisih nilai untuk insight papan waktu (ms). */
  unit?: 'ms' | 'poin';
  /** Penyimpan skor. Tanpa ini (atau tanpa profil) tombol Simpan tidak ada. */
  save?: (name: string, avatar: string) => Promise<SaveResult>;
  saveLabel?: string;
  again(): void;
  home(): void;
  homeLabel?: string;
  /** Tombol tambahan (mis. Bagikan): [label, handler]. */
  more?: [string, () => void][];
  alive?: () => boolean;
  /** false = kalah/gagal: tanpa insight peringkat dan tanpa tombol simpan. */
  won?: boolean;
  /** false = papan tidak ada (mode tanpa leaderboard): tanpa insight peringkat. */
  insight?: boolean;
}

function insightMs(key: string, cand: BoardRow, rows: BoardRow[]): Insight {
  const sorted = [...rows].sort((a, b) => compareEntries(key, a, b));
  const max = boardConfig(key).max;
  const rank = rankFor(key, cand, sorted);
  const qualifies = rank <= max;
  const me = Math.round(cand.timeMs ?? 0);
  const ms = (n: number) => `${Math.max(1, Math.round(n))} ms`;
  if (!sorted.length) return { rank: 1, qualifies: true, tone: 'top', headline: '🏆 Kamu yang pertama di papan ini', details: [{ icon: '💾', text: 'Simpan skormu, langsung nangkring di #1 leaderboard.' }] };
  const top = sorted[0]!;
  const gapTop = me - Math.round(top.timeMs ?? 0);
  if (rank === 1) return { rank, qualifies, tone: 'top', headline: '👑 Rekor baru, kamu #1 sekarang', details: [{ icon: '⚡', text: `${ms(-gapTop || 1)} lebih cepat dari rekor lama (${top.name ?? 'Pemain'}).` }] };
  const details: Insight['details'] = [{ icon: '🐢', text: `${ms(gapTop)} di belakang peringkat 1.` }];
  const above = sorted[Math.min(rank, sorted.length) - 2];
  if (above) details.push({ icon: '🚀', text: `${ms(me - Math.round(above.timeMs ?? 0))} lagi buat naik ke peringkat ${rank - 1}.` });
  if (rank <= 3) return { rank, qualifies, tone: 'top', headline: `${['', '👑', '🥈', '🥉'][rank]} Masuk top 3! Peringkat ${rank}`, details };
  if (qualifies) return { rank, qualifies, tone: 'ok', headline: `🎯 Kamu masuk leaderboard, peringkat ${rank}`, details };
  return { rank, qualifies, tone: 'miss', headline: '💪 Belum masuk leaderboard, coba lagi yuk', details };
}

function saveDialog(cand: BoardRow, onSave: (name: string, avatar: string) => void): void {
  let avatar: string | null = cand.avatar ?? null;
  const m = qoModal({
    title: '🏆 Simpan Skormu',
    body: `<label for="playerName" class="save-record-label">Nama Pemain</label>
      <input type="text" id="playerName" class="form-control playful-input" placeholder="Nama Kamu" maxlength="20" value="${esc(cand.name ?? '')}">
      <label class="save-record-label">Pilih Avatar</label><div class="avatar-picker"></div>`,
    footer: '<button type="button" class="btn-playful btn-playful-success" data-ok>Simpan</button>'
  });
  avatarPicker(m.el.querySelector<HTMLElement>('.avatar-picker')!, avatar, (a) => { avatar = a; });
  const input = m.el.querySelector<HTMLInputElement>('#playerName')!;
  const go = () => {
    const name = input.value.trim().slice(0, 20);
    if (!name) { qoToast('danger', 'Isi namamu dulu ya 😉'); input.focus(); return; }
    m.close(); onSave(name, avatar ?? AVATARS[0]!);
  };
  m.el.querySelector('[data-ok]')!.addEventListener('click', go);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
}

export async function endScreen(o: EndOpts): Promise<QoModal | null> {
  let rows: BoardRow[] = [];
  try { rows = o.rows ? await o.rows() : enabled() ? await fetchBoard(o.boardKey) : []; } catch { rows = []; }
  if (o.alive && !o.alive()) return null;
  const guest = !store.isRegistered();
  const lost = o.won === false;
  const ins = o.unit === 'ms' ? insightMs(o.boardKey, o.cand, rows) : insightScore(o.boardKey, o.cand, rows);
  if (guest || !o.save) ins.details = ins.details.filter((d) => d.icon !== '💾');
  const good = !lost && (o.insight === false || ins.qualifies);
  audio[good ? 'win' : 'lose']();
  if (good) qoConfetti();
  const canSave = !guest && !!o.save && !lost;
  const label = o.saveLabel ?? '💾 Simpan Skor';
  const stats = o.stats.map(([ic, lb, v], i) => `<div class="end-game-stat${i === 0 ? ' end-game-stat-main' : ''}">${ic} ${esc(lb)}: <span>${esc(v)}</span></div>`).join('');
  let saved = false;
  const m = qoModal({
    title: o.title ?? '🏁 Selesai!', static: true, closeButton: false, bodyCls: 'text-center', footerCls: 'flex-wrap justify-content-center gap-2',
    body: `${stats}${lost || o.insight === false ? '' : insightHtml(ins)}${o.extra ?? ''}`,
    footer: `${canSave ? `<button type="button" class="btn-playful btn-playful-success" data-save>${label}</button>` : ''}
      ${(o.more ?? []).map(([l], i) => `<button type="button" class="btn-playful btn-playful-outline" data-more="${i}">${esc(l)}</button>`).join('')}
      <button type="button" class="btn-playful btn-playful-secondary" data-again>🔁 Main Lagi</button>
      <button type="button" class="btn-playful btn-playful-outline" data-dash>🏠 ${esc(o.homeLabel ?? 'Lobi')}</button>`
  });
  m.el.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-dash]')) { m.close(); o.home(); return; }
    if (t.closest('[data-again]')) { m.close(); o.again(); return; }
    const mo = t.closest<HTMLElement>('[data-more]');
    if (mo) { o.more![Number(mo.dataset.more)]![1](); return; }
    const sv = t.closest<HTMLButtonElement>('[data-save]');
    if (sv && !saved && !sv.disabled && o.save) saveDialog(o.cand, (name, avatar) => {
      sv.disabled = true; sv.textContent = 'Menyimpan...';
      void o.save!(name, avatar).then((res) => {
        if (res.ok) { saved = true; sv.textContent = '✅ Tersimpan'; qoToast('success', 'Skor tersimpan di papan global 🎉'); }
        else if (res.skipped) { saved = true; sv.textContent = 'Tidak tersimpan'; qoToast('danger', res.reason); }
        else { sv.disabled = false; sv.textContent = label; qoToast('danger', res.reason); }
      });
    });
  });
  return m;
}
