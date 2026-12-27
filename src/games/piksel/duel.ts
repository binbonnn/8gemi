/** Duel 1v1 Piksel Prix: sirkuit sama, mobil & setelan bawaan, balapan serentak. Progres lawan tampil di HUD. */
import { MsgRoom, normalizeCode, CODE_RE, type NetDoc, type Seat } from '../../engine/net';
import { recordDuelWin } from '../../core/duelwin';
import { toast } from '../../core/ui';
import { esc } from '../../core/util';
import { DuelModals, btn, resultBody, resultCard, roomCodeBlock, spinner } from '../../core/duelui';
import { qoConfetti } from '../quiz/qo';
import { TRACKS, trackIndex } from './apex/tracks';
import { LAP_TOTAL } from './rules';

export const COLL = 'piksel_duels';
interface Prog { lap: number; ms: number }
export interface Hasil { ms: number; tabrakan: number; selesai: boolean }
type Doc = NetDoc & { track: string; ronde: number; siap: Partial<Record<Seat, boolean>>; prog: Partial<Record<Seat, Prog>>; hasil: Partial<Record<Seat, Hasil>>; ulang: Partial<Record<Seat, boolean>>; startAt: number };

export interface PikselDuelHost {
  host: HTMLElement;
  addCleanup(f: () => void): void;
  /** Mulai balapan duel; hitung mundur selesai pada `startAt`. */
  race(trackId: string, startAt: number): void;
  stop(): void;
  home(): void;
}

const detik = (ms: number): string => (ms / 1000).toFixed(2) + ' s';
/** Pemenang: yang menuntaskan lap; bila keduanya tuntas, waktu terkecil. */
export function pemenang(a?: Hasil, b?: Hasil): Seat | 'draw' {
  if (a?.selesai && b?.selesai) return a.ms === b.ms ? 'draw' : a.ms < b.ms ? 'host' : 'guest';
  if (a?.selesai) return 'host';
  return b?.selesai ? 'guest' : 'draw';
}

export class PikselDuel {
  private room: MsgRoom | null = null;
  private dm: DuelModals;
  private ronde = -1;
  private seen: Doc | null = null;
  private lastSent = 0;
  private won = false;
  private iv: ReturnType<typeof setInterval> | null = null;

  constructor(private h: PikselDuelHost) {
    this.dm = new DuelModals(h.host);
    h.host.addEventListener('click', this.onClick);
    h.addCleanup(() => this.destroy());
  }

  get aktif(): boolean { return !!this.room; }

  destroy(): void {
    if (this.iv) clearInterval(this.iv); this.iv = null;
    this.dm.hide();
    this.h.host.removeEventListener('click', this.onClick);
    const r = this.room; this.room = null;
    if (r) void r.leave().finally(() => r.close());
  }
  private err = (e: unknown): void => { toast({ type: 'error', title: 'Duel online', msg: (e as Error)?.message || 'Gagal terhubung ke room.' }); };

  async create(track: string): Promise<boolean> {
    try {
      const room = new MsgRoom(COLL);
      await room.createRoom({ mode: 'balap', seed: 0, extra: { track, ronde: 0, siap: {}, prog: {}, hasil: {}, ulang: {}, startAt: 0 } });
      this.enter(room); return true;
    } catch (e) { this.err(e); return false; }
  }
  async join(raw: string): Promise<boolean> {
    const code = normalizeCode(raw);
    if (!CODE_RE.test(code)) { toast({ type: 'warning', title: 'Kode salah', msg: 'Kode room harus 5 karakter huruf/angka.' }); return false; }
    try { const room = new MsgRoom(COLL); await room.joinRoom(code); this.enter(room); return true; }
    catch (e) { this.err(e); return false; }
  }

  private enter(room: MsgRoom): void {
    this.room = room;
    room.on('doc', (d: Doc | null) => { if (d) { this.seen = d; this.render(); } });
    room.on('gone', () => this.peerGone()); room.on('leave', () => this.peerGone()); room.on('error', this.err);
    this.iv = setInterval(() => { if ((this.room?.peerQuietMs() ?? 0) > 30000 && this.seen?.status === 'playing') this.peerGone(); }, 2000);
    this.seen = room.snapshot() as Doc;
    this.render();
  }

  private patch(u: Record<string, unknown>): void { void this.room?.patch(u).catch(this.err); }

  /** Kirim progres sendiri (paling sering sekali per detik). */
  progress(lap: number, ms: number): void {
    const seat = this.room?.seat(), now = Date.now();
    if (!seat || now - this.lastSent < 1000) return;
    this.lastSent = now;
    this.patch({ [`prog.${seat}`]: { lap, ms: Math.round(ms) } });
  }
  lawanText(): string {
    const d = this.seen, seat = this.room?.seat(); if (!d || !seat) return '';
    const o = seat === 'host' ? 'guest' : 'host', h = d.hasil?.[o], p = d.prog?.[o];
    if (h) return h.selesai ? `finis ${detik(h.ms)}` : 'berhenti';
    return p ? `lap ${Math.min(LAP_TOTAL, p.lap)}/${LAP_TOTAL}` : `lap 1/${LAP_TOTAL}`;
  }
  finish(res: Hasil): void {
    const seat = this.room?.seat(); if (!seat) return;
    this.patch({ [`hasil.${seat}`]: res });
  }

  private peerGone(): void {
    const d = this.seen, seat = this.room?.seat();
    if (!d || !seat) return;
    const racing = d.status === 'playing' && !(d.hasil?.host && d.hasil?.guest);
    this.h.stop();
    const r = this.room; this.room = null; r?.close(); // room selesai dipakai; abaikan pembaruan berikutnya
    this.dm.show({ sig: 'gone', title: '🚪 Lawan keluar', body: racing ? '<p>Lawan meninggalkan balapan. Kamu menang.</p>' : '<p>Lawan sudah keluar dari room.</p>', footer: btn('Kembali ke lobi', 'data-pkd="keluar"', 'success'), finish: racing ? 'win' : undefined });
    if (racing) this.saveWin();
  }
  private saveWin(): void {
    if (this.won) return;
    this.won = true;
    void recordDuelWin('piksel');
  }

  private render(): void {
    const d = this.seen, seat = this.room?.seat(); if (!d || !seat) return;
    if (d.status === 'abandoned') { this.peerGone(); return; }
    const opp: Seat = seat === 'host' ? 'guest' : 'host', me = d[seat]!, lawan = d[opp];
    const nama = esc(TRACKS[trackIndex(d.track)]?.name ?? d.track);
    if (d.hasil?.host && d.hasil?.guest) { this.hasil(d, seat, opp); return; }
    if (trackIndex(d.track) < 0) { this.h.stop(); this.dm.show({ sig: 'lama', title: '⚠️ Versi berbeda', body: '<p>Lawan memakai versi game lama. Muat ulang halaman di kedua HP lalu buat room baru.</p>', footer: btn('Kembali ke lobi', 'data-pkd="keluar"', 'success') }); return; }
    if (d.ronde !== this.ronde && d.startAt) {
      this.ronde = d.ronde; this.won = false; this.lastSent = 0;
      this.dm.hide(); this.h.race(d.track, d.startAt); return;
    }
    if (d.startAt) {
      if (d.hasil?.[seat]) this.dm.show({ sig: 'tunggu', title: '🏁 Menunggu lawan', body: spinner(`${lawan?.name ?? 'Lawan'} masih balapan...`), footer: btn('Keluar', 'data-pkd="keluar"', 'danger') });
      return;
    }
    // Ruang tunggu
    const siap = !!d.siap?.[seat];
    if (seat === 'host' && lawan && d.siap?.host && d.siap?.guest) { this.patch({ status: 'playing', startAt: Date.now() + 4000, prog: {}, hasil: {} }); return; }
    this.dm.show({
      sig: `lobi:${d.ronde}:${!!lawan}:${!!d.siap?.host}:${!!d.siap?.guest}`,
      title: seat === 'host' ? '⚔️ Room Dibuat!' : `⚔️ Room ${esc(d.code)}`,
      body: `${seat === 'host' ? roomCodeBlock(d.code) : ''}<p>${nama} · ${LAP_TOTAL} lap</p>
        <div class="rf-versus"><div><span>Kamu</span><strong>${esc(me.avatar)} ${esc(me.name)}</strong><small>${siap ? 'Siap' : 'Belum siap'}</small></div><span class="rf-vs" aria-hidden="true">VS</span>
        <div><span>Lawan</span><strong>${lawan ? esc(lawan.avatar + ' ' + lawan.name) : '—'}</strong><small>${lawan ? (d.siap?.[opp] ? 'Siap' : 'Belum siap') : 'Belum bergabung'}</small></div></div>
        ${spinner(!lawan ? 'Menunggu lawan bergabung...' : siap ? 'Menunggu lawan siap...' : 'Tekan Siap untuk mulai.')}`,
      footer: `${btn(siap ? 'Siap ✓' : 'Siap', `data-pkd="siap"${lawan && !siap ? '' : ' disabled'}`, 'success')}${btn(seat === 'host' ? 'Batal' : 'Keluar', 'data-pkd="keluar"', 'danger')}`
    });
  }

  private hasil(d: Doc, seat: Seat, opp: Seat): void {
    const w = pemenang(d.hasil.host, d.hasil.guest), menang = w === seat;
    this.h.stop();
    if (seat === 'host' && d.status === 'playing') this.patch({ status: 'finished', winner: w });
    if (seat === 'host' && d.ulang?.host && d.ulang?.guest) { this.patch({ status: 'waiting', startAt: 0, ronde: d.ronde + 1, siap: {}, prog: {}, hasil: {}, ulang: {}, winner: null }); return; }
    const kartu = (s: Seat, label: string) => { const h = d.hasil[s]!; return resultCard(d[s]!.avatar, d[s]!.name, label, h.selesai ? `${detik(h.ms)} · ${h.tabrakan} tabrakan` : 'tidak finis', w === s); };
    this.dm.show({
      sig: `hasil:${d.ronde}:${!!d.ulang?.[seat]}:${!!d.ulang?.[opp]}`,
      title: '⚔️ Hasil Duel',
      body: resultBody(w === 'draw' ? '🤝 Seri' : menang ? '🏆 Kamu Menang!' : '😅 Lawan Menang', menang, kartu(seat, 'Kamu'), kartu(opp, 'Lawan'))
        + (d.ulang?.[opp] && !d.ulang?.[seat] ? '<p class="duel-waiting-text">Lawan mengajak main lagi!</p>' : ''),
      footer: `${btn(d.ulang?.[seat] ? 'Menunggu lawan...' : 'Main lagi', `data-pkd="ulang"${d.ulang?.[seat] ? ' disabled' : ''}`, 'success')}${btn('Kembali ke lobi', 'data-pkd="keluar"', 'secondary')}`,
      finish: w === 'draw' ? 'draw' : menang ? 'win' : 'lose'
    });
    if (menang && !this.won) { qoConfetti(); this.saveWin(); }
  }

  private onClick = (e: Event): void => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-pkd]'); const seat = this.room?.seat();
    if (!b) return;
    if (b.dataset.pkd === 'keluar') { this.destroy(); this.h.home(); return; }
    if (!seat) return;
    if (b.dataset.pkd === 'siap') this.patch({ [`siap.${seat}`]: true });
    if (b.dataset.pkd === 'ulang') this.patch({ [`ulang.${seat}`]: true });
  };
}
