import type { Bus, NetDoc, Seat } from '../../engine/net';
import * as K from './core';

/* Mesin duel Tebak Kata (Balapan Sandi + Co-op Bergantian). Murni: tanpa DOM, tanpa Firebase.
   Jaringan lewat Bus, jam lewat `after`/`now`. Dipakai view duel dan tes dua sisi. */

export type KMode = 'sandi' | 'coop';
export type Layar = 'lobby' | 'play' | 'wait' | 'result' | 'gone';
export interface Usul { id: string; kata: string }
export interface SandiRes { ronde: number; final: boolean; skor: Record<Seat, number>; kata: string | null; hasil: Record<Seat, { skor: number; detik: number }> }
export interface CoopRes { total: number; gagal: boolean; bintang: number; kata: number }
export interface KFx {
  changed(): void;
  toast(kind: 'info' | 'warning', msg: string): void;
  reaction(emoji: string): void;
  sfx(n: 'click' | 'correct' | 'wrong' | 'hint' | 'win' | 'lose'): void;
  sandiEnd(win: boolean, skor: Record<Seat, number>): void;
  coopEnd(bintang: number, total: number, kata: number): void;
}
export interface KDeps {
  bus: Bus; fx: KFx; after(ms: number, fn: () => void): () => void; now(): number;
  pickWords(n: number, salt: string): string[];
  /** Nilai ronde yang dimenangkan; tanpa ini memakai rumus lama. */
  skorRonde?(rows: K.Row[], maks: number, ms: number): number;
}
export interface KInit { mode: KMode; seat: Seat; epoch: number; code: string; diam: boolean }

export const SANDI_MS = 240000, COOP_MS = 45000, COOP_MAX = 7, KATA_N = 3, USUL_MAX = 2, TYPE_GAP = 150;
const other = (s: Seat): Seat => (s === 'host' ? 'guest' : 'host');

export class KataMatch {
  readonly mode: KMode; readonly seat: Seat; readonly epoch: number; readonly code: string; diam: boolean;
  layar: Layar = 'lobby';
  ready: Record<Seat, boolean> = { host: false, guest: false };
  hasGuest = false;
  ronde = 0; kata = ''; panjang = 5; maks = 6; rows: K.Row[] = []; input = ''; playing = false;
  oppRows: K.Mark[][] = []; progress = 0; deadline = 0; mulai = 0;
  skor: Record<Seat, number> = { host: 0, guest: 0 };
  selesai: Partial<Record<Seat, { skor: number; detik: number }>> = {};
  kataList: string[] = [];
  sandiRes: SandiRes | null = null;
  // coop
  giliran: Seat | null = null; index = 0; totalTries = 0; usul: Usul[] = []; usulKirim = 0; typed = ''; coopRes: CoopRes | null = null;
  private started = false; private advanced = -1; private lastType = 0; private cancel: (() => void) | null = null; private ended = false; private seq = 0;
  private dead = false;

  constructor(private d: KDeps, i: KInit) { this.mode = i.mode; this.seat = i.seat; this.epoch = i.epoch; this.code = i.code; this.diam = i.diam; }
  get opp(): Seat { return other(this.seat); }
  get isMyTurn(): boolean { return this.mode === 'coop' ? this.giliran === this.seat : this.playing; }
  dispose(): void { this.dead = true; this.cancel?.(); this.cancel = null; }
  private ch(): void { if (!this.dead) this.d.fx.changed(); }
  private tick(ms: number, fn: () => void): void { this.cancel?.(); this.cancel = this.d.after(ms, fn); }
  private ok(m: { epoch?: unknown }): boolean { return !this.dead && m.epoch === this.epoch; }

  /* ---------- lobi ---------- */
  sendReady(): void {
    if (this.ready[this.seat]) return;
    this.ready[this.seat] = true;
    void this.d.bus.patch({ [`${this.seat}.ready`]: true, phase: 'ready' }).catch(() => {});
    this.maybeStart(); this.ch();
  }
  onDoc(doc: NetDoc | null): void {
    if (!doc || this.dead) return;
    this.hasGuest = !!doc.guest;
    if (doc.host?.ready) this.ready.host = true;
    if (doc.guest?.ready) this.ready.guest = true;
    if (typeof (doc as { diam?: unknown }).diam === 'boolean') this.diam = (doc as { diam?: boolean }).diam!;
    if (this.layar === 'lobby') { this.maybeStart(); this.ch(); }
  }
  private maybeStart(): void {
    if (this.layar !== 'lobby' || this.started || this.seat !== 'host' || !this.ready.host || !this.ready.guest) return;
    this.started = true;
    const words = this.d.pickWords(KATA_N, this.mode);
    if (!words.length) return;
    this.kataList = words;
    if (this.mode === 'sandi') {
      void this.d.bus.send('kata', { epoch: this.epoch, ronde: 1, kata: words[0], kataList: words }).catch(() => {});
      void this.d.bus.patch({ phase: 'play' }).catch(() => {});
      this.beginRound(1, words[0]!);
    } else {
      this.totalTries = 0; this.index = 0;
      void this.d.bus.patch({ phase: 'play', kataList: words }).catch(() => {});
      this.turn('host', 0);
    }
  }

  /* ---------- Balapan Sandi ---------- */
  onKata(m: { epoch?: unknown; ronde?: unknown; kata?: unknown; kataList?: unknown }): void {
    if (!this.ok(m) || this.mode !== 'sandi') return;
    if (Array.isArray(m.kataList)) this.kataList = m.kataList.map(String);
    this.beginRound(Number(m.ronde) || 1, String(m.kata || '').toLowerCase());
  }
  private beginRound(ronde: number, kata: string): void {
    this.ronde = ronde; this.kata = kata; this.panjang = kata.length || 5; this.maks = K.maxTries(this.panjang);
    this.rows = []; this.input = ''; this.oppRows = []; this.progress = 0; this.selesai = {}; this.layar = 'play'; this.playing = true; this.sandiRes = null;
    this.mulai = this.d.now(); this.deadline = this.mulai + SANDI_MS;
    this.armSandiTimer(ronde);
    this.ch();
  }
  private armSandiTimer(ronde: number): void {
    this.tick(500, () => {
      if (!this.playing || this.ronde !== ronde) return;
      if (this.d.now() >= this.deadline) { this.finishMine(false); return; }
      this.ch(); this.armSandiTimer(ronde);
    });
  }
  /** Tebakan (kata sudah divalidasi pemanggil). Kembalikan baris atau null. */
  guess(word: string): K.Row | null {
    word = word.toLowerCase();
    if (this.dead || this.layar !== 'play' || !this.playing || word.length !== this.panjang) return null;
    const status = K.gradeGuess(this.kata, word);
    const row: K.Row = { kata: word, status };
    this.rows.push(row); this.input = '';
    const won = status.every((s) => s === 'H');
    const prog = status.filter((s) => s === 'H').length;
    if (this.mode === 'sandi') {
      const exhausted = this.rows.length >= this.maks;
      this.progress = Math.max(this.progress, prog);
      void this.d.bus.send('tebakan', { epoch: this.epoch, ronde: this.ronde, status, progress: prog, selesai: won || exhausted }).catch(() => {});
      if (won || exhausted) { this.playing = false; this.tick(350, () => this.finishMine(won)); }
    } else {
      this.coopGuess(row, won);
    }
    this.ch();
    return row;
  }
  onTebakan(m: { epoch?: unknown; ronde?: unknown; status?: unknown; progress?: unknown; kata?: unknown; index?: unknown; beres?: unknown; gagal?: unknown }): void {
    if (!this.ok(m)) return;
    const arr = (Array.isArray(m.status) ? m.status : String(m.status ?? '').split('')) as K.Mark[];
    if (!arr.length) return;
    if (this.mode === 'sandi') {
      if (Number(m.ronde) !== this.ronde) return;
      this.oppRows.push(arr); this.progress = Math.max(this.progress, Number(m.progress) || 0);
    } else {
      const kata = String(m.kata || '').toLowerCase();
      this.totalTries++;
      if (!this.rows.some((r) => r.kata === kata && r.status.join('') === arr.join(''))) this.rows.push({ kata, status: arr });
      if (this.seat === 'host' && Number(m.index) === this.index) {
        if (m.beres) this.advance(!!m.gagal);
        else this.turn('host', this.index); // PERBAIKAN: sumber tidak mengembalikan giliran sampai 45 dtk habis
      }
    }
    this.ch();
  }
  private finishMine(won: boolean): void {
    if (this.dead || this.layar !== 'play' || this.selesai[this.seat]) return;
    this.playing = false;
    const detik = Math.min(SANDI_MS / 1000, (this.d.now() - this.mulai) / 1000);
    const sisa = Math.max(0, this.maks - this.rows.length);
    const skor = !won ? 0 : this.d.skorRonde ? this.d.skorRonde(this.rows, this.maks, detik * 1000) : K.scoreRound(sisa, detik);
    this.selesai[this.seat] = { skor, detik };
    this.layar = 'wait'; this.cancel?.(); this.cancel = null;
    void this.d.bus.send('selesai', { epoch: this.epoch, ronde: this.ronde, fromSeat: this.seat, skor, detik, menang: won }).catch(() => {});
    this.maybeResolve(); this.ch();
  }
  onSelesai(m: { epoch?: unknown; ronde?: unknown; fromSeat?: unknown; skor?: unknown; detik?: unknown; final?: unknown; totalTries?: unknown; gagal?: unknown }): void {
    if (!this.ok(m)) return;
    if (this.mode === 'coop') { if (m.final) this.showCoop(Number(m.totalTries) || 0, !!m.gagal); return; }
    if (Number(m.ronde) !== this.ronde) return;
    const s = m.fromSeat === 'host' || m.fromSeat === 'guest' ? m.fromSeat : this.opp;
    this.selesai[s] = { skor: Number(m.skor) || 0, detik: Number(m.detik) || 0 };
    this.maybeResolve();
  }
  private maybeResolve(): void {
    if (this.seat !== 'host' || this.mode !== 'sandi' || !this.selesai.host || !this.selesai.guest || this.sandiRes) return;
    const a = this.selesai.host, b = this.selesai.guest, final = this.ronde >= KATA_N;
    const skor = { host: this.skor.host + a.skor, guest: this.skor.guest + b.skor };
    const res: SandiRes = { ronde: this.ronde, final, skor, kata: final ? this.kata : null, hasil: { host: a, guest: b } };
    void this.d.bus.patch({ skor, phase: final ? 'finished' : 'lobby' }).catch(() => {});
    void this.d.bus.send('lanjut', { epoch: this.epoch, ...res, kataList: this.kataList }).catch(() => {});
    this.showSandi(res);
  }
  onLanjut(m: { epoch?: unknown } & Partial<SandiRes> & { kataList?: unknown }): void {
    if (!this.ok(m) || this.mode !== 'sandi' || this.sandiRes) return;
    if (Array.isArray(m.kataList)) this.kataList = m.kataList.map(String);
    this.showSandi({ ronde: Number(m.ronde) || this.ronde, final: !!m.final, skor: { host: Number(m.skor?.host) || 0, guest: Number(m.skor?.guest) || 0 }, kata: m.kata ? String(m.kata) : null,
      hasil: { host: { skor: Number(m.hasil?.host?.skor) || 0, detik: Number(m.hasil?.host?.detik) || 0 }, guest: { skor: Number(m.hasil?.guest?.skor) || 0, detik: Number(m.hasil?.guest?.detik) || 0 } } });
  }
  private showSandi(r: SandiRes): void {
    this.sandiRes = r; this.skor = r.skor; this.layar = 'result'; this.playing = false; this.cancel?.(); this.cancel = null;
    if (r.final && !this.ended) {
      this.ended = true;
      const win = r.skor[this.seat] > r.skor[this.opp];
      if (r.kata) this.kata = r.kata;
      this.d.fx.sandiEnd(win, r.skor);
     
    } else this.d.fx.sfx('correct');
    this.ch();
  }
  /** Tuan rumah memulai ronde berikutnya. */
  nextRound(): void {
    if (this.seat !== 'host' || this.mode !== 'sandi' || !this.sandiRes || this.sandiRes.final) return;
    const r = this.ronde + 1, kata = this.kataList[r - 1];
    if (!kata) return;
    void this.d.bus.send('kata', { epoch: this.epoch, ronde: r, kata, kataList: this.kataList }).catch(() => {});
    this.beginRound(r, kata);
  }

  /* ---------- Co-op Bergantian ---------- */
  private turn(seat: Seat, index: number): void {
    const kata = this.kataList[index];
    if (!kata) { this.finishCoop(false); return; }
    const deadlineMs = this.d.now() + COOP_MS;
    void this.d.bus.send('giliran', { epoch: this.epoch, giliran: seat, index, kata, deadlineMs }).catch(() => {});
    void this.d.bus.patch({ phase: 'play', giliran: seat, deadlineMs }).catch(() => {});
    this.applyTurn({ giliran: seat, index, kata, deadlineMs });
  }
  onGiliran(m: { epoch?: unknown; giliran?: unknown; index?: unknown; kata?: unknown; deadlineMs?: unknown }): void {
    if (!this.ok(m) || this.mode !== 'coop' || (m.giliran !== 'host' && m.giliran !== 'guest')) return;
    this.applyTurn({ giliran: m.giliran, index: Number(m.index) || 0, kata: String(m.kata || '').toLowerCase(), deadlineMs: Number(m.deadlineMs) || this.d.now() + COOP_MS });
  }
  private applyTurn(t: { giliran: Seat; index: number; kata: string; deadlineMs: number }): void {
    const same = this.index === t.index && this.kata === t.kata && this.layar === 'play';
    this.giliran = t.giliran; this.index = t.index; this.kata = t.kata; this.panjang = t.kata.length || 5; this.maks = COOP_MAX;
    this.layar = 'play'; this.usul = []; this.usulKirim = 0; this.typed = ''; this.deadline = t.deadlineMs; this.mulai = this.d.now();
    if (!same) { this.rows = []; this.input = ''; }
    this.playing = t.giliran === this.seat;
    const seq = ++this.seq;
    const loop = (): void => {
      if (this.dead || this.seq !== seq) return;
      if (this.d.now() >= this.deadline) {
        if (this.seat === 'host') this.turn(other(this.giliran!), this.index); // waktu habis: oper giliran
        return;
      }
      this.ch(); this.tick(500, loop);
    };
    this.tick(500, loop);
    this.ch();
  }
  private coopGuess(row: K.Row, won: boolean): void {
    if (this.giliran !== this.seat) return;
    this.totalTries++;
    const exhausted = this.rows.length >= this.maks, beres = won || exhausted;
    this.playing = false;
    void this.d.bus.send('tebakan', { epoch: this.epoch, index: this.index, kata: row.kata, status: row.status, progress: row.status.filter((s) => s === 'H').length, selesai: won, beres, gagal: exhausted && !won }).catch(() => {});
    if (this.seat === 'host') { if (beres) this.advance(exhausted && !won); else this.turn('guest', this.index); }
  }
  private advance(gagal: boolean): void {
    if (this.advanced === this.index) return;
    this.advanced = this.index;
    const next = this.index + 1;
    if (next >= KATA_N) this.finishCoop(gagal); else this.turn(other(this.giliran ?? 'host'), next);
  }
  private finishCoop(gagal: boolean): void {
    void this.d.bus.send('selesai', { epoch: this.epoch, final: true, totalTries: this.totalTries, gagal }).catch(() => {});
    void this.d.bus.patch({ phase: 'finished' }).catch(() => {});
    this.showCoop(this.totalTries, gagal);
  }
  private showCoop(total: number, gagal: boolean): void {
    if (this.ended) return;
    this.ended = true; this.playing = false; this.layar = 'result'; this.cancel?.(); this.cancel = null; this.seq++;
    const bintang = K.rankStars(total, KATA_N), kata = gagal ? KATA_N - 1 : KATA_N;
    this.coopRes = { total, gagal, bintang, kata };
    this.d.fx.coopEnd(bintang, total, kata);
   
    this.ch();
  }
  /** Pratinjau ketikan untuk pasangan: dibatasi 150 ms, dengan kirim susulan agar teks terakhir selalu sampai. */
  typing(text: string): void {
    this.input = text;
    if (this.mode !== 'coop' || this.giliran !== this.seat) return;
    const t = this.d.now();
    if (t - this.lastType >= TYPE_GAP) { this.sendTyped(); return; }
    if (this.typeTimer) return;
    this.typeTimer = this.d.after(TYPE_GAP - (t - this.lastType), () => { this.typeTimer = null; if (!this.dead && this.giliran === this.seat) this.sendTyped(); });
  }
  private typeTimer: (() => void) | null = null;
  private sendTyped(): void {
    this.lastType = this.d.now();
    void this.d.bus.send('ketik', { epoch: this.epoch, teks: this.input }).catch(() => {});
  }
  onKetik(m: { epoch?: unknown; teks?: unknown }): void { if (this.ok(m) && this.mode === 'coop') { this.typed = String(m.teks || '').slice(0, 6); this.ch(); } }
  suggest(word: string): boolean {
    if (this.mode !== 'coop' || this.diam || this.giliran === this.seat || this.giliran === null || this.usulKirim >= USUL_MAX || word.length !== this.panjang) return false;
    this.usulKirim++;
    void this.d.bus.send('usul', { epoch: this.epoch, giliran: this.giliran, kata: word.toLowerCase(), id: `u${this.epoch}-${this.index}-${this.usulKirim}-${this.seat}` }).catch(() => {});
    this.ch();
    return true;
  }
  onUsul(m: { epoch?: unknown; giliran?: unknown; kata?: unknown; id?: unknown }): void {
    if (!this.ok(m) || this.mode !== 'coop' || this.diam || m.giliran !== this.seat || this.giliran !== this.seat || this.usul.length >= USUL_MAX) return;
    this.usul.push({ id: String(m.id), kata: String(m.kata || '').toLowerCase().slice(0, 6) });
    this.ch();
  }
  accept(id: string): void {
    const u = this.usul.find((x) => x.id === id); if (!u || this.giliran !== this.seat) return;
    this.input = u.kata; this.usul = this.usul.filter((x) => x !== u);
    void this.d.bus.send('terima', { epoch: this.epoch, id, kata: u.kata }).catch(() => {});
    this.ch();
  }
  ignore(id: string): void {
    if (!this.usul.some((x) => x.id === id)) return;
    this.usul = this.usul.filter((x) => x.id !== id);
    void this.d.bus.send('abaikan', { epoch: this.epoch, id }).catch(() => {});
    this.ch();
  }
  react(emoji: string): void { void this.d.bus.send('reaksi', { epoch: this.epoch, emoji }).catch(() => {}); this.d.fx.reaction(emoji); }
  onReaksi(m: { epoch?: unknown; emoji?: unknown }): void { if (this.ok(m)) this.d.fx.reaction(String(m.emoji || '')); }

  /* ---------- putus ---------- */
  onPeerLeft(): void {
    if (this.dead || this.layar === 'result' || this.layar === 'gone') return;
    this.playing = false; this.layar = 'gone'; this.cancel?.(); this.cancel = null; this.seq++;
    this.ch();
  }
}
