/** Duel 1v1 Piksel Prix: host memilih sirkuit, level bot, dan lap. Lawan mengisi 1 tempat bot; posisi mobil dikirim lewat room. */
import { MsgRoom, normalizeCode, CODE_RE, type NetDoc, type Seat } from '../../engine/net';
import { recordDuelWin } from '../../core/duelwin';
import { toast } from '../../core/ui';
import { DuelModals, btn, cancelLabel, duelBanner, resultBody, resultCard, spinner, waitingBody, waitingTitle } from '../../core/duelui';
import { qoConfetti } from '../quiz/qo';
import { TRACKS, trackIndex } from './apex/tracks';
import type { Diff, DuelLink, Jauh } from './apex/race';
import { DIFF, LAP_PILIHAN, LAP_TOTAL } from './rules';

export const COLL = 'piksel_duels';
interface Prog { lap: number; ms: number }
interface Pos { n: number; c: number[]; b?: number[] }
/** Jeda kirim posisi. Lebih sering = lebih halus, tapi kuota tulis Firestore lebih cepat habis. */
const JEDA_KIRIM = 500;
export interface Setelan { track: string; diff: Diff; laps: number }
export interface Hasil { ms: number; tabrakan: number; selesai: boolean }
type Doc = NetDoc & { track: string; diff?: Diff; laps?: number; pos?: Partial<Record<Seat, Pos>>; ronde: number; siap: Partial<Record<Seat, boolean>>; prog: Partial<Record<Seat, Prog>>; hasil: Partial<Record<Seat, Hasil>>; ulang: Partial<Record<Seat, boolean>>; startAt: number };

export interface PikselDuelHost {
  host: HTMLElement;
  addCleanup(f: () => void): void;
  /** Mulai balapan duel; hitung mundur selesai pada `startAt`. */
  race(s: Setelan, startAt: number, link: DuelLink): void;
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
  private sudahSiap = '';
  private urut = 0;
  private sibuk = false;
  private terima = { c: { n: 0, at: 0 }, b: { n: 0, at: 0 } };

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

  private setelan(d: Doc): Setelan {
    return { track: d.track, diff: DIFF.some(([v]) => v === d.diff) ? d.diff! : 'pro', laps: LAP_PILIHAN.includes(d.laps!) ? d.laps! : LAP_TOTAL };
  }
  async create({ track, diff, laps }: Setelan): Promise<boolean> {
    try {
      const room = new MsgRoom(COLL);
      await room.createRoom({ mode: 'balap', seed: 0, extra: { track, diff, laps, pos: {}, ronde: 0, siap: {}, prog: {}, hasil: {}, ulang: {}, startAt: 0 } });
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
    room.on('doc', (d: Doc | null) => { if (d) { this.seen = d; this.catat(d); this.render(); } });
    room.on('gone', () => this.peerGone()); room.on('leave', () => this.peerGone()); room.on('error', this.err);
    this.iv = setInterval(() => { if ((this.room?.peerQuietMs() ?? 0) > 30000 && this.seen?.status === 'playing') this.peerGone(); }, 2000);
    this.seen = room.snapshot() as Doc;
    this.render();
  }

  private patch(u: Record<string, unknown>): void { void this.room?.patch(u).catch(this.err); }

  /** Kirim posisi mobil (dan bot bila host) secara berkala; dilewati bila kiriman sebelumnya belum selesai. */
  private kirim(isi: () => { c: number[]; b?: number[] }, lap: number, ms: number): void {
    const seat = this.room?.seat(), now = Date.now();
    if (!seat || this.sibuk || now - this.lastSent < JEDA_KIRIM) return;
    this.lastSent = now; this.sibuk = true;
    // Satu kiriman hilang tidak perlu diberitahukan; kiriman berikutnya menggantikannya.
    void this.room!.patch({ [`pos.${seat}`]: { n: ++this.urut, ...isi() }, [`prog.${seat}`]: { lap, ms: Math.round(ms) } })
      .catch((e) => console.warn('kirim posisi gagal', e)).finally(() => { this.sibuk = false; });
  }
  private link(d: Doc, seat: Seat, opp: Seat): DuelLink {
    const umur = (at: number): number => (at ? (performance.now() - at) / 1000 : Infinity);
    return {
      host: seat === 'host', lawan: d[opp]?.name ?? 'Lawan',
      kirim: (isi, lap, ms) => this.kirim(isi, lap, ms),
      baca: (): Jauh => {
        const p = this.seen?.pos?.[opp];
        return { c: p?.c, umurC: umur(this.terima.c.at), b: p?.b, umurB: umur(this.terima.b.at), hasil: this.seen?.hasil?.[opp] };
      },
      teks: () => this.lawanText()
    };
  }
  /** Catat kapan data baru lawan tiba (jam lokal, tidak bergantung jam HP lawan). */
  private catat(d: Doc): void {
    const seat = this.room?.seat(); if (!seat) return;
    const p = d.pos?.[seat === 'host' ? 'guest' : 'host']; if (!p) return;
    if (p.n !== this.terima.c.n) this.terima.c = { n: p.n, at: performance.now() };
    if (p.b && p.n !== this.terima.b.n) this.terima.b = { n: p.n, at: performance.now() };
  }
  private lawanText(): string {
    const d = this.seen, seat = this.room?.seat(); if (!d || !seat) return '';
    const o = seat === 'host' ? 'guest' : 'host', h = d.hasil?.[o], p = d.prog?.[o], { laps } = this.setelan(d);
    if (h) return h.selesai ? `finis ${detik(h.ms)}` : 'berhenti';
    return `lap ${Math.min(laps, p?.lap ?? 1)}/${laps}`;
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
    this.dm.show({ sig: 'gone', title: racing ? '⚔️ Hasil Duel' : '🚪 Lawan Keluar', finish: racing ? 'win' : undefined,
      body: racing ? `<div class="duel-winner-banner is-win">${duelBanner('win', true)}</div>` : '<p>Lawan keluar dari room.</p>', footer: btn('🏠 Lobi', 'data-pkd="keluar"', 'success') });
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
    if (d.hasil?.host && d.hasil?.guest) { this.hasil(d, seat, opp); return; }
    if (trackIndex(d.track) < 0) { this.h.stop(); this.dm.show({ sig: 'lama', title: '⚠️ Versi berbeda', body: '<p>Lawan memakai versi game lama. Muat ulang halaman di kedua HP lalu buat room baru.</p>', footer: btn('Kembali ke lobi', 'data-pkd="keluar"', 'success') }); return; }
    if (d.ronde !== this.ronde && d.startAt) {
      this.ronde = d.ronde; this.won = false; this.lastSent = 0; this.urut = 0; this.terima = { c: { n: 0, at: 0 }, b: { n: 0, at: 0 } };
      this.dm.hide(); this.h.race(this.setelan(d), d.startAt, this.link(d, seat, opp)); return;
    }
    if (d.startAt) {
      if (d.hasil?.[seat]) this.dm.show({ sig: 'tunggu', title: '🏁 Menunggu lawan', body: spinner(`${lawan?.name ?? 'Lawan'} masih balapan...`), footer: btn('Keluar', 'data-pkd="keluar"', 'danger') });
      return;
    }
    // Ruang tunggu: mulai otomatis begitu lawan masuk (tanpa tombol Siap).
    const siap = !!d.siap?.[seat];
    if (seat === 'host' && lawan && d.siap?.host && d.siap?.guest) { this.patch({ status: 'playing', startAt: Date.now() + 4000, pos: {}, prog: {}, hasil: {} }); return; }
    const host = seat === 'host';
    this.dm.show({
      sig: `lobi:${d.ronde}:${!!lawan}`, title: waitingTitle(host, d.code),
      body: waitingBody({ code: d.code, host, info: `${TRACKS[trackIndex(d.track)]!.name} · Bot ${DIFF.find(([v]) => v === this.setelan(d).diff)![1]} · ${this.setelan(d).laps} lap`, me: `${me.avatar} ${me.name}`, opp: lawan ? `${lawan.avatar} ${lawan.name}` : '' }),
      footer: btn(cancelLabel(host), 'data-pkd="keluar"', 'danger')
    });
    const kunci = `${d.code}:${d.ronde}`;
    if (lawan && !siap && this.sudahSiap !== kunci) { this.sudahSiap = kunci; this.patch({ [`siap.${seat}`]: true }); }
  }

  private hasil(d: Doc, seat: Seat, opp: Seat): void {
    const w = pemenang(d.hasil.host, d.hasil.guest), menang = w === seat;
    this.h.stop();
    if (seat === 'host' && d.status === 'playing') this.patch({ status: 'finished', winner: w });
    if (seat === 'host' && d.ulang?.host && d.ulang?.guest) { this.patch({ status: 'waiting', startAt: 0, ronde: d.ronde + 1, pos: {}, siap: {}, prog: {}, hasil: {}, ulang: {}, winner: null }); return; }
    const kartu = (s: Seat, label: string) => { const h = d.hasil[s]!; return resultCard(d[s]!.avatar, d[s]!.name, label, h.selesai ? `${detik(h.ms)} · ${h.tabrakan} tabrakan` : 'tidak finis', w === s); };
    this.dm.show({
      sig: `hasil:${d.ronde}:${!!d.ulang?.[seat]}:${!!d.ulang?.[opp]}`,
      title: '⚔️ Hasil Duel',
      body: resultBody(duelBanner(w === 'draw' ? 'draw' : menang ? 'win' : 'lose'), menang, kartu(seat, 'Kamu'), kartu(opp, 'Lawan'))
        + (d.ulang?.[opp] && !d.ulang?.[seat] ? '<p class="duel-waiting-text">Lawan mengajak main lagi!</p>' : ''),
      footer: `${btn(d.ulang?.[seat] ? 'Menunggu lawan...' : '🔁 Main Lagi', `data-pkd="ulang"${d.ulang?.[seat] ? ' disabled' : ''}`, 'secondary')}${btn('🏠 Lobi', 'data-pkd="keluar"')}`,
      finish: w === 'draw' ? 'draw' : menang ? 'win' : 'lose'
    });
    if (menang && !this.won) { qoConfetti(); this.saveWin(); }
  }

  private onClick = (e: Event): void => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-pkd]'); const seat = this.room?.seat();
    if (!b) return;
    if (b.dataset.pkd === 'keluar') { this.destroy(); this.h.home(); return; }
    if (!seat) return;
    if (b.dataset.pkd === 'ulang') this.patch({ [`ulang.${seat}`]: true });
  };
}
