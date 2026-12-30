/**
 * Modal duel bersama (disalin dari duel Game 1–3): ruang tunggu "Room Dibuat!", "Hasil Duel",
 * rematch, lawan keluar. Modal ada di luar `host`, jadi tombolnya dirutekan ulang ke penangan klik host
 * lewat elemen sementara yang membawa atribut data-* yang sama (penangan game memakai closest('[data-…]')).
 */
import { qoConfirm, qoModal, qoToast, type QoModal } from '../games/quiz/qo';
import { esc, copyText } from './util';
import { audio } from './audio';

export interface DuelModalSpec {
  /** Tanda layar; modal hanya digambar ulang saat tanda berubah. */
  sig: string;
  title: string;
  body: string;
  footer?: string;
  cls?: string;
  /** Modal hasil akhir: bunyikan suara menang/kalah saat pertama muncul. */
  finish?: 'win' | 'lose' | 'draw';
}

export const spinner = (text: string): string => `<p class="duel-waiting-text"><span class="duel-spinner" aria-hidden="true"></span>${esc(text)}</p>`;
export const roomCodeBlock = (code: string): string => `<p>Kirim kode ini ke temanmu:</p><div class="duel-room-code" id="duelRoomCodeDisplay">${esc(code)}</div>
  <button type="button" class="btn-playful btn-playful-outline" data-copy="${esc(code)}">📋 Salin Kode</button>`;
export const resultCard = (avatar: string, name: string, label: string, stat: string, winner: boolean): string =>
  `<div class="duel-result-card ${winner ? 'is-winner' : ''}"><div class="duel-result-avatar">${esc(avatar)}</div><div class="duel-result-name">${esc(name)}</div><div class="duel-result-label">${esc(label)}</div><div class="duel-result-stat">${esc(stat)}</div></div>`;
export const resultBody = (banner: string, win: boolean, mine: string, theirs: string): string =>
  `<div class="duel-winner-banner ${win ? 'is-win' : 'is-lose'}">${esc(banner)}</div><div class="duel-result-grid">${mine}${theirs}</div>`;
export const btn = (label: string, attrs: string, kind: 'success' | 'secondary' | 'outline' | 'danger' = 'outline'): string => `<button type="button" class="btn-playful btn-playful-${kind}" ${attrs}>${label}</button>`;

/** Isi ruang tunggu, sama untuk semua game duel. `opp` kosong = lawan belum masuk. */
export const waitingBody = (o: { code: string; host: boolean; info: string; me: string; opp: string; peran?: 'Lawan' | 'Pasangan'; extra?: string }): string => {
  const peran = o.peran ?? 'Lawan';
  return `${o.host ? roomCodeBlock(o.code) : ''}<p class="duel-wait-info">${esc(o.info)}</p>
    <div class="duel-versus"><div><small>Kamu</small><strong>${esc(o.me)}</strong></div><span class="rf-vs" aria-hidden="true">VS</span><div><small>${peran}</small><strong>${o.opp ? esc(o.opp) : '—'}</strong></div></div>
    ${o.extra ?? ''}${spinner(o.opp ? 'Segera dimulai...' : `Menunggu ${peran.toLowerCase()} bergabung...`)}`;
};
export const waitingTitle = (host: boolean, code: string): string => (host ? '⚔️ Room Dibuat!' : `⚔️ Room ${esc(code)}`);
export const cancelLabel = (host: boolean): string => (host ? 'Batal' : 'Keluar');
export const duelBanner = (hasil: 'win' | 'lose' | 'draw', wo = false): string =>
  wo ? '🏆 Lawan keluar, kamu menang!' : hasil === 'draw' ? '🤝 Seri!' : hasil === 'win' ? '🏆 Kamu Menang!' : '😅 Kamu Kalah';
/** Lawan mengajak main lagi: selalu ditanya dulu. */
export const tanyaMainLagi = (nama: string): Promise<boolean> =>
  qoConfirm({ title: '🔁 Diajak main lagi!', body: `${esc(nama)} ngajak duel lagi. Gas?`, yes: 'Setuju', no: 'Nggak dulu', aman: true });

export class DuelModals {
  private m: QoModal | null = null;
  private sig = '';
  private sounded = false;
  constructor(private host: HTMLElement) {}

  show(s: DuelModalSpec): void {
    if (this.m?.el.isConnected && this.sig === s.sig) return;
    this.m?.close();
    this.sig = s.sig;
    if (s.finish && !this.sounded) audio.finish(s.finish);
    this.sounded = !!s.finish;
    const m = qoModal({ title: s.title, body: s.body, footer: s.footer, cls: `text-center ${s.cls ?? ''}`, static: true, closeButton: false, footerCls: 'flex-wrap justify-content-center gap-2' });
    this.m = m;
    m.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
      if (!b || !m.el.contains(b)) return;
      if (b.dataset.copy !== undefined) { void copyText(b.dataset.copy).then(() => qoToast('success', 'Kode disalin 📋'), () => qoToast('danger', `Catat kodenya: ${b.dataset.copy}`)); return; }
      if (b.disabled) return;
      const proxy = document.createElement('button');
      for (const a of Array.from(b.attributes)) if (a.name.startsWith('data-')) proxy.setAttribute(a.name, a.value);
      proxy.hidden = true;
      this.host.appendChild(proxy); proxy.click(); proxy.remove();
    });
  }

  hide(): void { this.m?.close(); this.m = null; this.sig = ''; this.sounded = false; }
  get el(): HTMLElement | null { return this.m?.el ?? null; }
}
