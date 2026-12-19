import type { Bus, NetDoc, Seat } from '../../engine/net';
import * as C from './core';
import { Round, type Submit } from './play';

/* Mesin duel Susun Kata (Race Unik + Co-op Bersama). Murni: tanpa DOM, tanpa Firebase.
   Jaringan lewat Bus, jam lewat `after`/`now`. Dipakai view duel dan tes dua sisi. */

export type SMode = 'race' | 'coop';
export type Layar = 'lobby' | 'play' | 'wait' | 'beber' | 'final' | 'hasil' | 'gone';
export interface Lite { kata: string; skor: number; emas: boolean; keyword: boolean; waktu: number; pemilik: Seat }
export interface Label { pemilik: Seat; kata: string; status: C.WStatus; skorDasar: number; skorAkhir: number; keyword: boolean }
export interface Beber { epoch: number; ronde: number; final: boolean; skor: Record<Seat, number>; kataTotal: Record<Seat, number>; kunci: string; wo: boolean; label: Label[] }
export interface CoopRes { skor: Record<Seat, number>; skorTotal: number; kata: number; bintang: number; maks: number; kunci: string; terpanjang: string; terlewat: { kata: string; skor: number }[]; kataCoop: Record<Seat, Lite[]> }
export interface SFx {
  changed(): void;
  toast(kind: 'info' | 'warning', msg: string): void;
  sfx(n: 'click' | 'correct' | 'wrong' | 'hint' | 'win' | 'lose'): void;
  emas(indeks: number[]): void;
  reaction(emoji: string): void;
  raceEnd(win: boolean | null, aku: number, lawan: number, kata: number): void;
  coopEnd(res: CoopRes, kontribusi: number, kataSaya: number): void;
}
export interface SDeps { bus: Bus; fx: SFx; after(ms: number, fn: () => void): () => void; now(): number; dict: C.Dict; rand(): number }
export interface SInit { mode: SMode; seat: Seat; epoch: number; code: string; joker?: boolean; ukuran?: number }

export const RACE_MS = 90000, COOP_MS = 120000, RONDE_N = 3, LEAD_MS = 900, WO_MS = 6000, PROGRES_GAP = 1500, REAKSI_GAP = 350, HASIL_MS = 8000;
export const EMOJI = ['👏', '🔥', '💡', '😮', '😄', '🤔'];
const other = (s: Seat): Seat => (s === 'host' ? 'guest' : 'host');
const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

/** Bersihkan daftar kata masuk dari jaringan. */
export function cleanKata(x: unknown): { kata: string; skor: number; keyword: boolean }[] {
  if (!Array.isArray(x)) return [];
  const seen = new Set<string>(), out: { kata: string; skor: number; keyword: boolean }[] = [];
  for (const it of x.slice(0, 300)) {
    const k = String((it as { kata?: unknown })?.kata ?? '').toLowerCase();
    if (!/^[a-z]{3,8}$/.test(k) || seen.has(k)) continue;
    seen.add(k); out.push({ kata: k, skor: clamp(Math.floor(num((it as { skor?: unknown }).skor)), 0, 1000), keyword: !!(it as { keyword?: unknown }).keyword });
  }
  return out;
}

export class SusunMatch {
  readonly mode: SMode; readonly seat: Seat; readonly epoch: number; readonly code: string;
  joker: boolean;
  layar: Layar = 'lobby';
  ready: Record<Seat, boolean> = { host: false, guest: false };
  hasGuest = false; peerGone = false;
  ronde = 0; rak: C.Rack | null = null; round: Round | null = null; playing = false; mulai = 0; durasi = RACE_MS; sisaMs = RACE_MS;
  skor: Record<Seat, number> = { host: 0, guest: 0 }; kataTotal: Record<Seat, number> = { host: 0, guest: 0 };
  lawan = { skor: 0, kata: 0 };
  selesai: Partial<Record<Seat, { kata: { kata: string; skor: number; keyword: boolean }[]; skorDasar: number }>> = {};
  beber: Beber | null = null; beberSah = false; wo = false;
  // co-op
  partner: Lite[] = []; reaksi: { emoji: string; pemilik: Seat }[] = []; jeda = false; coopRes: CoopRes | null = null; pesan = '';
  private started = false; private ended = false; private dead = false; private tok = 0; private seq = 0;
  private cancel: (() => void) | null = null; private cancelWo: (() => void) | null = null; private cancelProg: (() => void) | null = null; private cancelHasil: (() => void) | null = null;
  private lastProg = 0; private lastReaksi = -1e9; private recent: string[] = []; private sisaJeda = 0;

  constructor(private d: SDeps, i: SInit) { this.mode = i.mode; this.seat = i.seat; this.epoch = i.epoch; this.code = i.code; this.joker = !!i.joker; this.ukuran = [6, 7, 8].includes(Number(i.ukuran)) ? Number(i.ukuran) : 7; }
  /** Ukuran rak (6/7/8). Hanya host yang menentukan; tamu memakai huruf yang diterima. */
  readonly ukuran: number;
  get opp(): Seat { return other(this.seat); }
  get isHost(): boolean { return this.seat === 'host'; }
  get deadline(): number { return this.mulai + this.durasi; }
  get saya(): { kata: string; skor: number }[] { return this.round ? this.round.dihitung : []; }
  /** Co-op: skor gabungan. */
  get total(): number { return (this.round?.skor ?? 0) + this.partner.reduce((a, x) => a + x.skor, 0); }
  dispose(): void { this.dead = true; this.tok++; this.cancel?.(); this.cancelWo?.(); this.cancelProg?.(); this.cancelHasil?.(); this.cancel = this.cancelWo = this.cancelProg = this.cancelHasil = null; }
  private ch(): void { if (!this.dead) this.d.fx.changed(); }
  private ok(m: { epoch?: unknown }): boolean { return !this.dead && m.epoch === this.epoch; }
  private later(ms: number, fn: () => void): () => void { return this.d.after(ms, () => { if (!this.dead) fn(); }); }

  /* ---------- lobi ---------- */
  sendReady(): void {
    if (this.ready[this.seat] || this.layar !== 'lobby') return;
    this.ready[this.seat] = true;
    void this.d.bus.patch({ [`${this.seat}.ready`]: true, phase: 'ready' }).catch(() => {});
    void this.d.bus.send('siap', { epoch: this.epoch, joker: this.joker }).catch(() => {});
    this.maybeStart(); this.ch();
  }
  /** Tuan rumah (Race): ubah opsi Joker. Mengubah opsi membatalkan siap kedua kursi. */
  setJoker(on: boolean): void {
    if (this.mode !== 'race' || !this.isHost || this.layar !== 'lobby' || this.joker === on) return;
    this.joker = on; this.ready = { host: false, guest: false };
    void this.d.bus.patch({ joker: on, 'host.ready': false, 'guest.ready': false, phase: 'lobby' }).catch(() => {});
    void this.d.bus.send('siap', { epoch: this.epoch, joker: on, siap: false }).catch(() => {});
    this.ch();
  }
  onDoc(doc: NetDoc | null): void {
    if (!doc || this.dead) return;
    this.hasGuest = !!doc.guest;
    if (this.layar !== 'lobby') return;
    if (doc.host?.ready) this.ready.host = true; else if (doc.host && doc.host.ready === false) this.ready.host = false;
    if (doc.guest?.ready) this.ready.guest = true; else if (doc.guest && doc.guest.ready === false) this.ready.guest = false;
    const j = (doc as { joker?: unknown }).joker;
    if (typeof j === 'boolean' && !this.isHost) this.joker = j;
    this.maybeStart(); this.ch();
  }
  private maybeStart(): void {
    if (this.layar !== 'lobby' || this.started || !this.isHost || !this.ready.host || !this.ready.guest) return;
    this.started = true;
    if (this.mode === 'race') { this.skor = { host: 0, guest: 0 }; this.kataTotal = { host: 0, guest: 0 }; this.kirimMulai(1); }
    else this.kirimMulai(1);
  }

  /* ---------- mulai ronde ---------- */
  private makeRack(seed: number): C.Rack | null {
    const rak = C.generateRack(this.d.dict, seed, this.ukuran, { recent: this.recent });
    if (!rak) return null;
    this.recent.push(rak.kataKunci); if (this.recent.length > 100) this.recent.shift();
    if (this.mode === 'race' && this.joker) {
      let idx = C.mulberry32((seed ^ 0x9e3779b9) >>> 0).int(rak.huruf.length);
      while (rak.emas.includes(idx)) idx = (idx + 1) % rak.huruf.length;
      rak.huruf[idx] = '?';
    }
    return rak;
  }
  /** Rak dari payload jaringan; kedua sisi menghitung kataValid/skorMaks dengan kamus yang sama. */
  private rackFrom(r: unknown, seed: number): C.Rack | null {
    const o = r as { huruf?: unknown; emas?: unknown; kataKunci?: unknown } | null;
    if (!o || !Array.isArray(o.huruf) || o.huruf.length < 6 || o.huruf.length > 8 || !Array.isArray(o.emas)) return null;
    const huruf = o.huruf.map((x) => String(x).toLowerCase());
    if (!huruf.every((c) => /^[a-z?]$/.test(c))) return null;
    const emas = o.emas.map((x) => Math.floor(num(x, -1))).filter((i) => i >= 0 && i < huruf.length);
    const kataKunci = String(o.kataKunci ?? '').toLowerCase();
    if (!/^[a-z]{0,8}$/.test(kataKunci)) return null;
    const kataValid = C.subwordsOf(this.d.dict, huruf);
    return { seed, kataKunci, huruf, kataValid, emas, skorMaks: C.rackScoreMaximum(this.d.dict, { huruf, kataKunci, kataValid }) };
  }
  private kirimMulai(ronde: number): void {
    if (!this.isHost) return;
    const seed = this.d.rand();
    const rak = this.makeRack(seed);
    if (!rak) { this.layar = 'gone'; this.pesan = 'Rak gagal dibuat.'; this.ch(); return; }
    const durasi = this.mode === 'race' ? RACE_MS : COOP_MS;
    const jadwal = C.goldSchedule(seed, this.ukuran, rak.emas);
    const payload = { epoch: this.epoch, mode: this.mode, ronde, seed, rak: { huruf: rak.huruf, emas: rak.emas, kataKunci: rak.kataKunci }, jadwal, durasiMs: durasi, joker: this.mode === 'race' && this.joker, mulaiMs: this.d.now() + LEAD_MS };
    void this.d.bus.send('mulai', payload).catch(() => {});
    const reset = this.mode === 'race'
      ? { progres: { host: { skor: 0, kata: 0 }, guest: { skor: 0, kata: 0 } }, selesai: {}, beber: {}, skor: this.skor }
      : { kata: { host: [], guest: [] }, progres: {}, hasil: {}, skor: { host: 0, guest: 0 } };
    void this.d.bus.patch({ phase: 'play', ronde, rak: payload.rak, kataKunci: rak.kataKunci, jadwal, durasiMs: durasi, mulaiMs: payload.mulaiMs, joker: payload.joker, ...reset }).catch(() => {});
    this.begin(payload);
  }
  onMulai(m: { epoch?: unknown; ronde?: unknown; seed?: unknown; rak?: unknown; jadwal?: unknown; durasiMs?: unknown; joker?: unknown }): void {
    if (!this.ok(m) || this.isHost) return;
    this.begin(m);
  }
  private begin(m: { ronde?: unknown; seed?: unknown; rak?: unknown; jadwal?: unknown; durasiMs?: unknown; joker?: unknown }): void {
    const seed = Math.floor(num(m.seed)), rak = this.rackFrom(m.rak, seed);
    if (!rak) { this.layar = 'gone'; this.pesan = 'Data rak dari tuan rumah tidak valid.'; this.ch(); return; }
    const durasi = clamp(Math.floor(num(m.durasiMs, this.mode === 'race' ? RACE_MS : COOP_MS)), 10000, 300000);
    const jadwal = Array.isArray(m.jadwal) ? (m.jadwal as { detik?: unknown; indeks?: unknown }[]).map((j) => ({ detik: num(j.detik), indeks: (Array.isArray(j.indeks) ? j.indeks : []).map((i) => Math.floor(num(i))).filter((i) => i >= 0 && i < rak.huruf.length) })) : undefined;
    this.cancelWo?.(); this.cancelWo = null; this.cancelHasil?.(); this.cancelHasil = null;
    this.ronde = Math.floor(num(m.ronde, 1)); this.rak = rak; this.joker = !!m.joker && this.mode === 'race';
    this.round = new Round({ dict: this.d.dict, rack: rak, durasiMs: durasi, seed, jadwal, pemilik: this.seat, bisaPetunjuk: false });
    this.durasi = durasi; this.mulai = this.d.now() + LEAD_MS; this.sisaMs = durasi;
    this.playing = true; this.layar = 'play'; this.selesai = {}; this.beber = null; this.wo = false; this.lawan = { skor: 0, kata: 0 };
    this.partner = []; this.jeda = false; this.coopRes = null; this.reaksi = []; this.lastProg = 0; this.pesan = '';
    this.arm(); this.ch();
  }
  private arm(): void {
    const tok = ++this.tok; this.cancel?.();
    const loop = (): void => {
      if (this.dead || tok !== this.tok || !this.playing || !this.round) return;
      this.sisaMs = clamp(this.deadline - this.d.now(), 0, this.durasi);
      const t = this.round.tick(Math.max(0, this.durasi - this.sisaMs));
      if (t >= 0) this.d.fx.emas(this.round.emas.slice());
      if (this.sisaMs <= 0) { if (this.mode === 'race') this.finishRace(); else this.finishCoop(); return; }
      this.ch(); this.cancel = this.later(200, loop);
    };
    this.cancel = this.later(200, loop);
  }

  /* ---------- input ---------- */
  /** Kirim kata yang sedang disusun (Round.kirim) lalu sebarkan ke pasangan. */
  submit(): Submit {
    const r = this.round;
    if (!r || !this.playing || this.layar !== 'play') return { t: 'kosong' };
    const s = r.kirim();
    if (s.t !== 'ok') { this.ch(); return s; }
    s.entry.waktu = this.d.now();
    if (this.mode === 'race') this.kirimProgres();
    else this.kirimTambah(s.entry);
    this.ch();
    return s;
  }
  shuffle(): void { if (this.round && this.playing) { this.round.acak(this.d.now() ^ (++this.seq * 2654435761)); this.ch(); } }

  /* ---------- Race: progres, selesai, beber ---------- */
  private kirimProgres(): void {
    const r = this.round!; const send = (): void => {
      this.lastProg = this.d.now(); this.cancelProg = null;
      void this.d.bus.send('progres', { epoch: this.epoch, ronde: this.ronde, skorDasar: r.skor, jumlahKata: r.dihitung.length }).catch(() => {});
    };
    if (this.d.now() - this.lastProg >= PROGRES_GAP) { send(); return; }
    if (!this.cancelProg) this.cancelProg = this.later(PROGRES_GAP - (this.d.now() - this.lastProg), send);
  }
  onProgres(m: { epoch?: unknown; ronde?: unknown; skorDasar?: unknown; jumlahKata?: unknown }): void {
    if (!this.ok(m) || this.mode !== 'race' || m.ronde !== this.ronde) return;
    this.lawan = { skor: clamp(Math.floor(num(m.skorDasar)), 0, 5000), kata: clamp(Math.floor(num(m.jumlahKata)), 0, 500) };
    this.ch();
  }
  private liteSaya(): { kata: string; skor: number; keyword: boolean }[] { return this.saya.map((x) => ({ kata: x.kata, skor: x.skor, keyword: (x as { keyword?: boolean }).keyword === true })); }
  private finishRace(): void {
    if (!this.playing || this.mode !== 'race' || !this.round) return;
    this.playing = false; this.tok++; this.cancel?.(); this.cancelProg?.(); this.cancelProg = null; this.sisaMs = 0;
    const kata = this.liteSaya(), payload = { epoch: this.epoch, ronde: this.ronde, kata, skorDasar: this.round.skor };
    this.selesai[this.seat] = { kata, skorDasar: payload.skorDasar };
    void this.d.bus.send('selesai', payload).catch(() => {});
    this.layar = 'wait'; this.ch();
    if (!this.isHost) return;
    if (this.selesai[this.opp]) { this.resolveRace(); return; }
    const ronde = this.ronde;
    this.cancelWo = this.later(WO_MS, () => {
      if (this.beber || this.ronde !== ronde || this.selesai[this.opp]) return;
      this.wo = true; this.selesai[this.opp] = { kata: [], skorDasar: 0 }; this.resolveRace();
    });
  }
  onSelesai(m: { epoch?: unknown; ronde?: unknown; kata?: unknown; skorDasar?: unknown }): void {
    if (!this.ok(m) || this.mode !== 'race' || m.ronde !== this.ronde) return;
    this.selesai[this.opp] = { kata: cleanKata(m.kata), skorDasar: clamp(Math.floor(num(m.skorDasar)), 0, 5000) };
    if (this.isHost && this.selesai[this.seat] && !this.beber) this.resolveRace(); else this.ch();
  }
  private rincian(daftar: { kata: string; skor: number; keyword: boolean }[], status: Record<string, C.WStatus>, pemilik: Seat): { total: number; label: Label[] } {
    const kunci = this.rak?.kataKunci ?? '';
    let total = 0; const label: Label[] = [];
    for (const it of daftar) {
      const st: C.WStatus = status[it.kata] ?? 'unik', kw = !!kunci && it.kata === kunci;
      const akhir = st === 'ditolak' ? 0 : C.finalizeWordScore({ skorDasar: it.skor, bonusKunci: kw ? 50 : 0 }, st === 'unik');
      total += akhir; label.push({ pemilik, kata: it.kata, status: st, skorDasar: it.skor, skorAkhir: akhir, keyword: kw });
    }
    return { total, label };
  }
  private resolveRace(): void {
    if (!this.isHost || this.beber || !this.rak) return;
    this.cancelWo?.(); this.cancelWo = null;
    const a = this.selesai.host ?? { kata: [], skorDasar: 0 }, b = this.selesai.guest ?? { kata: [], skorDasar: 0 };
    const v = C.verifyRaceWords(this.d.dict, a.kata.map((x) => x.kata), b.kata.map((x) => x.kata));
    for (const k of Object.keys(v.status)) if (v.status[k] !== 'ditolak' && !C.checkWord(this.d.dict, k, this.rak.huruf).ok) v.status[k] = 'ditolak';
    const ha = this.rincian(a.kata, v.status, 'host'), hb = this.rincian(b.kata, v.status, 'guest');
    this.skor = { host: this.skor.host + ha.total, guest: this.skor.guest + hb.total };
    this.kataTotal = { host: this.kataTotal.host + ha.label.filter((x) => x.status !== 'ditolak').length, guest: this.kataTotal.guest + hb.label.filter((x) => x.status !== 'ditolak').length };
    const p: Beber = { epoch: this.epoch, ronde: this.ronde, final: this.ronde >= RONDE_N, skor: { ...this.skor }, kataTotal: { ...this.kataTotal }, kunci: this.rak.kataKunci, wo: this.wo, label: ha.label.concat(hb.label) };
    this.beber = p; this.beberSah = true;
    void this.d.bus.patch({ skor: p.skor, beber: p, phase: 'beber' }).catch(() => {});
    void this.d.bus.send('beber', p as unknown as Record<string, unknown>).catch(() => {});
    this.layar = 'beber'; this.d.fx.sfx('win'); this.ch();
  }
  onBeber(m: Partial<Beber>): void {
    if (!this.ok(m) || this.mode !== 'race' || this.isHost || !Array.isArray(m.label) || this.layar === 'final') return;
    this.playing = false; this.tok++; this.cancel?.();
    const label: Label[] = m.label.filter((x) => x && (x.pemilik === 'host' || x.pemilik === 'guest') && /^[a-z]{3,8}$/.test(String(x.kata))).map((x) => ({ pemilik: x.pemilik, kata: String(x.kata), status: (['unik', 'bersama', 'ditolak'].includes(x.status) ? x.status : 'ditolak') as C.WStatus, skorDasar: num(x.skorDasar), skorAkhir: num(x.skorAkhir), keyword: !!x.keyword }));
    this.beber = { epoch: this.epoch, ronde: Math.floor(num(m.ronde, this.ronde)), final: !!m.final, skor: { host: num(m.skor?.host), guest: num(m.skor?.guest) }, kataTotal: { host: num(m.kataTotal?.host), guest: num(m.kataTotal?.guest) }, kunci: String(m.kunci ?? ''), wo: !!m.wo, label };
    this.skor = { ...this.beber.skor }; this.kataTotal = { ...this.beber.kataTotal };
    this.beberSah = this.verifikasi(this.beber);
    this.layar = 'beber'; this.d.fx.sfx('win'); this.ch();
  }
  /** Hitung ulang kata sendiri terhadap daftar lawan di pembeberan; true bila status dan skor cocok. */
  private verifikasi(p: Beber): boolean {
    const saya = this.liteSaya();
    if (!saya.length) return false;
    const lain = p.label.filter((x) => x.pemilik !== this.seat).map((x) => x.kata);
    const v = C.verifyRaceWords(this.d.dict, saya.map((x) => x.kata), lain);
    const r = this.rincian(saya, v.status, this.seat);
    return r.label.every((it) => p.label.some((x) => x.pemilik === this.seat && x.kata === it.kata && x.status === it.status && x.skorAkhir === it.skorAkhir));
  }
  nextRound(): void {
    if (!this.isHost || !this.beber || this.layar !== 'beber') return;
    if (this.beber.final) {
      void this.d.bus.send('lanjut', { epoch: this.epoch, ronde: this.ronde, final: true, skor: this.skor }).catch(() => {});
      this.showFinal(); return;
    }
    void this.d.bus.send('lanjut', { epoch: this.epoch, ronde: this.ronde, final: false }).catch(() => {});
    this.layar = 'wait'; this.kirimMulai(this.ronde + 1);
  }
  onLanjut(m: { epoch?: unknown; final?: unknown }): void {
    if (!this.ok(m) || this.mode !== 'race' || this.isHost) return;
    if (m.final) this.showFinal(); else { this.layar = 'wait'; this.ch(); }
  }
  private showFinal(): void {
    this.layar = 'final'; this.ch();
    if (this.ended) return;
    this.ended = true;
    const aku = this.skor[this.seat], lawan = this.skor[this.opp];
    this.d.fx.raceEnd(aku === lawan ? null : aku > lawan, aku, lawan, this.kataTotal[this.seat]);
  }

  /* ---------- Co-op ---------- */
  private lite(e: { kata: string; skor: number; emas: boolean; keyword: boolean; waktu: number }, pemilik: Seat): Lite { return { kata: e.kata, skor: e.skor, emas: e.emas, keyword: e.keyword, waktu: e.waktu, pemilik }; }
  private kataCoop(): Record<Seat, Lite[]> {
    const mine = (this.round?.dihitung ?? []).map((e) => this.lite(e, this.seat));
    return this.isHost ? { host: mine, guest: this.partner.slice() } : { host: this.partner.slice(), guest: mine };
  }
  private patchCoop(): void {
    if (!this.isHost) return;
    const k = this.kataCoop();
    void this.d.bus.patch({ kata: k, skor: { host: k.host.reduce((a, x) => a + x.skor, 0), guest: k.guest.reduce((a, x) => a + x.skor, 0) } }).catch(() => {});
  }
  private kirimTambah(e: { kata: string; skor: number; emas: boolean; keyword: boolean; waktu: number }): void {
    void this.d.bus.send('coop_tambah', { epoch: this.epoch, kata: e.kata, skor: e.skor, emas: e.emas, keyword: e.keyword, waktu: e.waktu, pemilik: this.seat }).catch(() => {});
    this.patchCoop();
  }
  onCoopTambah(m: { epoch?: unknown; kata?: unknown; skor?: unknown; emas?: unknown; keyword?: unknown; waktu?: unknown }): void {
    const r = this.round;
    if (!this.ok(m) || this.mode !== 'coop' || !r || this.layar !== 'play') return;
    const kata = String(m.kata ?? '').toLowerCase();
    if (!/^[a-z]{3,8}$/.test(kata)) return;
    const e: Lite = { kata, skor: clamp(Math.floor(num(m.skor)), 0, 1000), emas: !!m.emas, keyword: !!m.keyword, waktu: num(m.waktu, this.d.now()), pemilik: this.opp };
    const mine = r.kata.findIndex((x) => x.kata === kata);
    if (mine >= 0) {
      // Dua pemain mengirim kata yang sama hampir bersamaan: yang lebih dulu menang; waktu sama → tuan rumah.
      const menang = e.waktu < r.kata[mine]!.waktu || (e.waktu === r.kata[mine]!.waktu && this.opp === 'host');
      if (!menang) return;
      const gone = r.kata.splice(mine, 1)[0]!; r.skor = Math.max(0, r.skor - gone.skor);
      this.pesan = `${kata.toUpperCase()} sudah lebih dulu dikirim pasangan. Skor disesuaikan.`;
    } else if (this.partner.some((x) => x.kata === kata)) return;
    else this.pesan = `Pasangan menemukan ${kata.toUpperCase()} +${e.skor}.`;
    this.partner.push(e); r.pasangan.add(kata);
    this.patchCoop(); this.d.fx.sfx('click'); this.ch();
  }
  react(emoji: string): void {
    if (this.mode !== 'coop' || !this.playing || this.jeda || !EMOJI.includes(emoji)) return;
    const t = this.d.now(); if (t - this.lastReaksi < REAKSI_GAP) return;
    this.lastReaksi = t;
    this.reaksi = this.reaksi.concat([{ emoji, pemilik: this.seat }]).slice(-6);
    void this.d.bus.send('reaksi', { epoch: this.epoch, emoji }).catch(() => {});
    this.d.fx.reaction(emoji); this.ch();
  }
  onReaksi(m: { epoch?: unknown; emoji?: unknown }): void {
    if (!this.ok(m) || this.mode !== 'coop' || !EMOJI.includes(String(m.emoji))) return;
    this.reaksi = this.reaksi.concat([{ emoji: String(m.emoji), pemilik: this.opp }]).slice(-6);
    this.d.fx.reaction(String(m.emoji)); this.ch();
  }
  private pause(sisa: number): void {
    if (this.jeda || !this.playing) return;
    this.jeda = true; this.playing = false; this.tok++; this.cancel?.(); this.sisaJeda = clamp(sisa, 0, this.durasi); this.sisaMs = this.sisaJeda;
    this.d.fx.toast('info', 'Ronde dijeda. Pasangan terputus; waktu berhenti sementara.'); this.ch();
  }
  onJeda(m: { epoch?: unknown; sisaMs?: unknown }): void { if (this.ok(m) && this.mode === 'coop') this.pause(num(m.sisaMs, this.sisaMs)); }
  /** Tuan rumah melanjutkan ronde yang dijeda (sisa waktu dipertahankan). */
  lanjutJeda(): void {
    if (!this.isHost || !this.jeda || this.mode !== 'coop') return;
    this.resume(this.sisaJeda);
    void this.d.bus.send('lanjut_jeda', { epoch: this.epoch, sisaMs: this.sisaJeda }).catch(() => {});
    void this.d.bus.patch({ progres: {}, mulaiMs: this.mulai }).catch(() => {});
  }
  onLanjutJeda(m: { epoch?: unknown; sisaMs?: unknown }): void { if (this.ok(m) && this.mode === 'coop' && this.jeda) this.resume(num(m.sisaMs, this.sisaJeda)); }
  private resume(sisa: number): void {
    this.sisaJeda = clamp(sisa, 0, this.durasi); this.jeda = false; this.playing = true;
    this.mulai = this.d.now() - (this.durasi - this.sisaJeda); this.arm(); this.ch();
  }
  private buildCoopRes(): CoopRes {
    const k = this.kataCoop(), semua = k.host.concat(k.guest), maks = this.rak?.skorMaks || 1;
    const top = semua.slice().sort((a, b) => b.kata.length - a.kata.length || b.skor - a.skor || a.kata.localeCompare(b.kata))[0];
    const skor = { host: k.host.reduce((a, x) => a + x.skor, 0), guest: k.guest.reduce((a, x) => a + x.skor, 0) }, total = skor.host + skor.guest;
    return { skor, skorTotal: total, kata: semua.length, bintang: C.rankStars(total, 2 * maks), maks, kunci: this.rak?.kataKunci ?? '', terpanjang: top?.kata ?? '—', terlewat: C.kataTerlewat(this.rak ?? { kataValid: [] }, semua.map((x) => x.kata), 5), kataCoop: k };
  }
  private finishCoop(): void {
    if (this.mode !== 'coop' || !this.playing || this.jeda) return;
    this.playing = false; this.tok++; this.cancel?.(); this.sisaMs = 0;
    if (this.isHost) {
      const res = this.buildCoopRes();
      void this.d.bus.send('coop_hasil', res as unknown as Record<string, unknown> & { epoch?: number }).catch(() => {});
      void this.d.bus.patch({ phase: 'finished', hasil: res, skor: res.skor }).catch(() => {});
      this.showHasil(res);
    } else {
      this.layar = 'wait'; this.ch();
      // Tuan rumah otoritatif; bila hasilnya tak datang, hitung sendiri dari daftar lokal.
      this.cancelHasil = this.later(HASIL_MS, () => { if (this.layar === 'wait' && !this.coopRes) this.showHasil(this.buildCoopRes()); });
    }
  }
  onCoopHasil(m: Partial<CoopRes> & { epoch?: unknown }): void {
    if (!this.ok(m) || this.mode !== 'coop' || this.isHost || this.coopRes) return;
    // Hasil tuan rumah dipakai apa adanya, tetapi diratakan dulu agar tampilan tidak bisa rusak.
    const fix = (a: unknown): Lite[] => (Array.isArray(a) ? a : []).filter((x) => /^[a-z]{3,8}$/.test(String(x?.kata))).map((x: Lite) => ({ kata: String(x.kata), skor: clamp(Math.floor(num(x.skor)), 0, 1000), emas: !!x.emas, keyword: !!x.keyword, waktu: num(x.waktu), pemilik: x.pemilik === 'guest' ? 'guest' : 'host' }));
    const k = { host: fix(m.kataCoop?.host), guest: fix(m.kataCoop?.guest) };
    const skor = { host: num(m.skor?.host), guest: num(m.skor?.guest) };
    this.playing = false; this.tok++; this.cancel?.();
    this.showHasil({ skor, skorTotal: num(m.skorTotal), kata: num(m.kata), bintang: clamp(Math.floor(num(m.bintang)), 0, 3), maks: num(m.maks), kunci: String(m.kunci ?? ''), terpanjang: String(m.terpanjang ?? '—'), terlewat: (Array.isArray(m.terlewat) ? m.terlewat : []).slice(0, 5).map((x) => ({ kata: String(x.kata), skor: num(x.skor) })), kataCoop: k });
  }
  private showHasil(res: CoopRes): void {
    this.cancelHasil?.(); this.cancelHasil = null;
    this.coopRes = res; this.layar = 'hasil'; this.jeda = false; this.d.fx.sfx('win'); this.ch();
    if (this.ended) return;
    this.ended = true;
    this.d.fx.coopEnd(res, res.skor[this.seat], res.kataCoop[this.seat].length);
  }

  /* ---------- pasangan keluar ---------- */
  onPeerLeft(): void {
    if (this.dead || this.peerGone) return;
    this.peerGone = true;
    if (this.layar === 'lobby') { this.layar = 'gone'; this.pesan = 'Pasangan keluar dari room.'; this.ch(); return; }
    if (this.mode === 'coop') {
      if (this.layar === 'play') {
        const sisa = clamp(this.deadline - this.d.now(), 0, this.durasi);
        this.pause(sisa);
        if (this.isHost) {
          void this.d.bus.send('jeda', { epoch: this.epoch, sisaMs: sisa }).catch(() => {});
          void this.d.bus.patch({ progres: { jeda: { sisaMs: sisa } } }).catch(() => {});
        }
      } else if (this.layar === 'wait' && !this.isHost) this.ch();
      else this.ch();
      return;
    }
    if (this.layar === 'final') { this.ch(); return; }
    if (this.isHost) {
      this.wo = true;
      if (this.layar === 'play') this.finishRace();
      if (this.layar === 'wait' && !this.beber) { this.selesai[this.opp] ??= { kata: [], skorDasar: 0 }; this.resolveRace(); return; }
      this.ch();
    } else if (this.layar !== 'beber' || !this.beber?.final) { this.playing = false; this.tok++; this.cancel?.(); this.layar = 'gone'; this.pesan = 'Tuan rumah keluar dari room. Race dihentikan.'; this.ch(); }
    else this.ch();
  }
}
