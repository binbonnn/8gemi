import * as K from './core';
import type { Bus, NetDoc, Seat } from '../../engine/net';
import { TYPES, type TrialResult, type TType } from './trial';

/* Protokol duel Refleks (host menjadi wasit). Port logika sumber dengan perbaikan:
   - pesan sendiri tidak dipantulkan: host memulai ronde setelah pesan "start" terkirim;
   - kartu terpakai dihitung sekali (sumber menambah dua kali di sisi tamu);
   - hasil lawan dibatasi ke rentang wajar sebelum wasit memutuskan;
   - putus koneksi dideteksi lewat detak; yang bertahan menang WO (sumber: lawan yang pergi bisa ikut menang);
   - kartu ditulis ke room hanya pada sisi sendiri (tidak menimpa kartu lawan). */

export type Mode = 'klasik' | 'campur' | 'taktis';
export type CardId = 'shield' | 'double' | 'cancel' | 'fog';
export const CARD_INFO: Record<CardId, { name: string; icon: string; desc: string }> = {
  shield: { name: 'Perisai', icon: '🛡', desc: 'False start tidak langsung kalah: +200 ms saja, tetap harus menekan.' },
  double: { name: 'Gandakan', icon: '✖2', desc: 'Menang ronde ini bernilai 2 poin. Kalah tetap memberi lawan 2 poin.' },
  cancel: { name: 'Pembatal', icon: '⛔', desc: 'Membatalkan kartu Gandakan lawan. Kartu lain hangus.' },
  fog: { name: 'Kabut', icon: '🌫', desc: 'Lawan melihat pengecoh sebelum stimulus asli.' }
};
export const CARD_IDS = Object.keys(CARD_INFO) as CardId[];
/** Jumlah soal duel dikodekan di seed (seed % 3), sehingga skema room Firestore tidak berubah. */
export const TOTALS = [8, 16, 24] as const;
export const encodeSeed = (n: number): number => { const idx = Math.max(0, TOTALS.indexOf(n as 8 | 16 | 24)); const s = Math.floor(Math.random() * 0x7ffffff0); return s - (s % 3) + idx; };
export const PEER_WARN_MS = 10000;
export const PEER_WO_MS = 20000;
export const CARD_PICK_MS = 5000;

export interface Plan { epoch: number; round: number; type: TType; delay: number; seed: string; fogFor: Seat | null; decider: boolean }
export interface PlayerRes { ms: number; falseStart: boolean; missed: boolean; penalty: number; precisionBonus: number }
export interface RoundPayload {
  epoch: number; round: number; awardA: number; awardB: number; replay: boolean; reason: string;
  effectiveA: number; effectiveB: number; effectiveHost: number; effectiveGuest: number;
  scores: { host: number; guest: number }; used: { host: string[]; guest: string[] }; usedA: boolean; usedB: boolean;
}

export interface MatchUi {
  lobby(): void;
  practice(done: () => void): void;
  cardPicker(used: string[], round: number, pick: (card: CardId | null) => void): void;
  cardWait(round: number, left: number): void;
  play(plan: Plan, o: { fog: boolean; shield: boolean; onDone: (r: TrialResult) => void }): void;
  cancelPlay(): void;
  waiting(round: number, effective: number): void;
  roundResult(p: RoundPayload): void;
  final(winner: Seat | 'draw', info: { wo: boolean }): void;
  foot(msg: string): void;
  notify(kind: 'warning' | 'error' | 'info', title: string, msg: string): void;
  leftLobby(): void;
  guard(on: boolean): void;
}
export interface MatchDeps {
  bus: Bus;
  ui: MatchUi;
  after(ms: number, fn: () => void): () => void;
  practiced: boolean;
  markPracticed(): void;
}

export const otherSeat = (s: Seat): Seat => (s === 'host' ? 'guest' : 'host');
export const pickType = (seed: string | number, round: number): TType => TYPES[K.mulberry32(String(seed) + '|' + round).int(4)]!;
const num = (v: unknown, d = 0): number => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const clamp = (v: unknown, lo: number, hi: number): number => Math.min(hi, Math.max(lo, num(v)));
const isCard = (v: unknown): v is CardId => typeof v === 'string' && v in CARD_INFO;

/** Jeda ronde non-T1 (sama dengan sumber), dengan selisih >=400 ms dari jeda sebelumnya. */
export function planDelay(type: TType, round: number, seed: string, lastDelay: number): number {
  if (type === 'T1') return (K.makeChallenge('T1', round, seed, { lastDelay }) as any).delayMs;
  const rng = K.mulberry32(seed + '-delay');
  let delay = rng.range(1500, 5000);
  if (lastDelay && Math.abs(delay - lastDelay) < 400) delay = lastDelay > 3250 ? 1500 : 5000;
  return delay;
}

export class Match {
  mode: Mode; seed: number; seat: Seat; code: string;
  round = 0; epoch = 0;
  scores = { host: 0, guest: 0 };
  ready = { host: false, guest: false };
  cards: { host: string | null; guest: string | null } = { host: null, guest: null };
  used: { host: string[]; guest: string[] } = { host: [], guest: [] };
  results: Partial<Record<Seat, PlayerRes>> = {};
  phase: 'lobby' | 'match' | 'cards' | 'play' | 'result' | 'finished' = 'lobby';
  lastDelay = 0; lastPlan: Plan | null = null;
  finished = false; practiceDone: boolean;
  woWarned = false;
  private cancels = new Set<() => void>();
  private picked = false;
  private disposed = false;
  total = 8; maxRound = 11;

  constructor(private d: MatchDeps, o: { mode: Mode; seed: number; seat: Seat; code: string }) {
    this.mode = o.mode; this.seed = o.seed; this.total = TOTALS[Math.abs(Math.floor(o.seed)) % 3]!; this.maxRound = this.total + 3; this.seat = o.seat; this.code = o.code;
    this.practiceDone = d.practiced;
  }

  get opp(): Seat { return otherSeat(this.seat); }
  get isHost(): boolean { return this.seat === 'host'; }
  dispose(): void { this.disposed = true; this.cancels.forEach((f) => f()); this.cancels.clear(); this.d.ui.cancelPlay(); this.d.ui.guard(false); }

  private later(ms: number, fn: () => void): void {
    const c = this.d.after(ms, () => { this.cancels.delete(c); if (!this.disposed) fn(); });
    this.cancels.add(c);
  }
  private fail = (e: unknown): void => { this.d.ui.notify('error', 'Duel online', (e as Error)?.message || 'Gagal terhubung ke room.'); };
  private send(type: string, data: Record<string, unknown>): Promise<void> { return this.d.bus.send(type, { epoch: this.epoch, seat: this.seat, ...data }); }
  private fromOpp(m: { seat?: unknown }): boolean { return m.seat === undefined || m.seat === this.opp; }

  /* ---------- lobi ---------- */
  sendReady(): void {
    if (this.phase !== 'lobby' || this.ready[this.seat]) return;
    this.ready[this.seat] = true;
    void this.send('ready', {}).catch((e) => { this.ready[this.seat] = false; this.fail(e); });
    this.afterReady();
  }
  onReady(m: { epoch?: number; seat?: Seat }): void {
    if (this.phase !== 'lobby' || num(m.epoch) !== this.epoch || !this.fromOpp(m)) return;
    this.ready[this.opp] = true;
    this.afterReady();
  }
  private afterReady(): void {
    if (this.ready.host && this.ready.guest) this.begin();
    else this.d.ui.lobby();
  }

  private begin(): void {
    this.phase = 'match'; this.round = 1; this.epoch += 1;
    this.scores = { host: 0, guest: 0 }; this.used = { host: [], guest: [] };
    this.cards = { host: null, guest: null }; this.results = {}; this.finished = false; this.lastDelay = 0; this.lastPlan = null;
    this.d.ui.guard(true);
    if (this.isHost) void this.d.bus.patch({ status: 'playing' }).catch(() => {});
    const go = () => { if (this.isHost) this.later(this.practiceDone ? 600 : 400, () => this.startRound()); };
    if (!this.practiceDone) {
      this.d.ui.practice(() => { this.d.markPracticed(); this.practiceDone = true; go(); });
    } else go();
  }

  /* ---------- kartu ---------- */
  startRound(): void {
    if (!this.isHost || this.phase !== 'match') return;
    const noCards = true;
    this.cards = { host: null, guest: null };
    if (noCards) { void this.sendStart(); return; }
    // Kosongkan kartu di doc DULU, baru umumkan fase kartu: cadangan baca-doc tidak boleh melihat kartu ronde lalu.
    void this.d.bus.patch({ cards: { host: null, guest: null } }).catch(() => {}).then(() => this.send('cards-phase', { round: this.round })).catch(this.fail);
    this.showPicker();
  }
  onCardsPhase(m: { epoch?: number; round?: number }): void {
    if (num(m.epoch) !== this.epoch || num(m.round) !== this.round || this.finished) return;
    this.cards = { host: null, guest: null };
    this.showPicker();
  }
  private showPicker(): void {
    this.phase = 'cards'; this.picked = false;
    const pick = (card: CardId | null): void => {
      if (this.picked || this.phase !== 'cards') return;
      if (card && this.used[this.seat].includes(card)) return;
      this.picked = true;
      const val = card || '';
      this.cards[this.seat] = val;
      void this.d.bus.patch({ [`cards.${this.seat}`]: val }).catch(() => {});
      void this.send('card', { round: this.round, card: val }).catch(this.fail);
      this.afterCards();
    };
    this.d.ui.cardPicker(this.used[this.seat], this.round, pick);
    this.later(CARD_PICK_MS, () => { if (!this.picked && this.phase === 'cards') pick(null); });
  }
  onCard(m: { epoch?: number; round?: number; card?: unknown; seat?: Seat }): void {
    if (num(m.epoch) !== this.epoch || num(m.round) !== this.round || !this.fromOpp(m) || this.cards[this.opp] != null) return;
    const c = isCard(m.card) && !this.used[this.opp].includes(m.card) ? m.card : '';
    this.cards[this.opp] = c;
    if (this.phase === 'cards') this.afterCards();
  }
  private afterCards(): void {
    if (this.cards.host != null && this.cards.guest != null) {
      this.phase = 'match';
      if (this.isHost) void this.sendStart();
      else this.d.ui.cardWait(this.round, CARD_IDS.length - this.used[this.seat].length);
    } else if (this.picked) this.d.ui.cardWait(this.round, CARD_IDS.length - this.used[this.seat].length);
  }

  /* ---------- ronde ---------- */
  async sendStart(): Promise<void> {
    if (!this.isHost || this.phase !== 'match') return;
    const type: TType = TYPES[(this.round - 1) % 4]!;
    const seed = `${this.seed}-${this.epoch}-${this.round}`;
    const delay = planDelay(type, this.round, seed, this.lastDelay);
    this.lastDelay = delay;
    const fogFor: Seat | null = this.cards.host === 'fog' ? 'guest' : this.cards.guest === 'fog' ? 'host' : null;
    const plan: Plan = { epoch: this.epoch, round: this.round, type, delay: Math.round(delay), seed, fogFor, decider: this.round > this.total };
    this.lastPlan = plan; this.results = {}; this.phase = 'play';
    try { await this.d.bus.send('start', { seat: this.seat, ...plan }); } catch (e) { this.fail(e); return; }
    if (this.disposed || this.finished || this.phase !== 'play' || this.lastPlan !== plan) return;
    this.runPlan(plan);
  }
  onStart(m: Partial<Plan>): void {
    if (this.finished || num(m.epoch) !== this.epoch || num(m.round) !== this.round) return;
    if (!m.type || !TYPES.includes(m.type) || typeof m.seed !== 'string') return;
    if (this.phase === 'play' && this.lastPlan && this.lastPlan.round === this.round && this.isHost) return;
    const plan: Plan = { epoch: this.epoch, round: this.round, type: m.type, delay: clamp(m.delay, 0, 10000), seed: m.seed, fogFor: m.fogFor === 'host' || m.fogFor === 'guest' ? m.fogFor : null, decider: !!m.decider };
    this.lastPlan = plan; this.results = {}; this.phase = 'play';
    this.runPlan(plan);
  }
  private runPlan(plan: Plan): void {
    this.d.ui.cancelPlay();
    this.d.ui.play(plan, {
      fog: plan.fogFor === this.seat,
      shield: this.cards[this.seat] === 'shield',
      onDone: (r) => this.myResult(plan, r)
    });
  }
  private myResult(plan: Plan, r: TrialResult): void {
    if (this.phase !== 'play' || this.lastPlan !== plan || this.results[this.seat]) return;
    const res: PlayerRes = { ms: clamp(r.ms, 0, 60000), falseStart: !!r.falseStart, missed: !!r.missed, penalty: clamp(r.penalty, 0, 5000), precisionBonus: clamp(r.precisionBonus, 0, 40) };
    this.results[this.seat] = res;
    void this.send('result', { round: plan.round, ...res, shield: this.cards[this.seat] === 'shield' }).catch(this.fail);
    this.d.ui.waiting(plan.round, r.effective);
    this.maybeResolve();
  }
  /** Tab disembunyikan / percobaan batal: dihitung tidak menekan. */
  forfeitTrial(): boolean {
    if (this.phase !== 'play' || this.results[this.seat] || !this.lastPlan) return false;
    this.d.ui.cancelPlay();
    this.myResult(this.lastPlan, { ms: 0, falseStart: false, missed: true, penalty: 0, precisionBonus: 0, effective: K.NO_TAP_MS } as TrialResult);
    return true;
  }
  onResult(m: Record<string, unknown>): void {
    if (this.phase !== 'play' || this.finished || num(m.epoch) !== this.epoch || num(m.round) !== this.round || !this.fromOpp(m as { seat?: Seat }) || this.results[this.opp]) return;
    this.results[this.opp] = { ms: clamp(m.ms, 0, 60000), falseStart: !!m.falseStart, missed: !!m.missed, penalty: clamp(m.penalty, 0, 5000), precisionBonus: clamp(m.precisionBonus, 0, 40) };
    this.maybeResolve();
  }
  private maybeResolve(): void {
    if (this.isHost && this.results.host && this.results.guest) this.resolveRound();
  }

  private resolveRound(): void {
    const plan = this.lastPlan!;
    const r = K.resolveRound(this.results.host, this.results.guest, this.cards.host, this.cards.guest);
    this.scores.host += r.awardA; this.scores.guest += r.awardB;
    this.consume(r.usedA, r.usedB);
    const p: RoundPayload = {
      epoch: this.epoch, round: plan.round, awardA: r.awardA, awardB: r.awardB, replay: r.replay, reason: r.reason,
      effectiveA: r.effectiveA, effectiveB: r.effectiveB, effectiveHost: r.effectiveA, effectiveGuest: r.effectiveB,
      scores: { ...this.scores }, used: { host: this.used.host.slice(), guest: this.used.guest.slice() }, usedA: r.usedA, usedB: r.usedB
    };
    this.phase = 'result';
    this.d.ui.roundResult(p);
    void this.send('round-end', { ...p, seat: this.seat }).catch(this.fail);
    const epoch = this.epoch;
    this.later(r.replay ? 2200 : 2800, () => {
      if (this.epoch !== epoch || this.finished) return;
      if (r.replay) { this.phase = 'match'; void this.sendStart(); return; }
      if (this.round >= this.total && this.scores.host !== this.scores.guest) { this.finishMatch(); return; }
      if (this.round >= this.maxRound) { this.finishMatch(); return; }
      this.round += 1; this.phase = 'match'; this.startRound();
    });
  }
  private consume(usedA: boolean, usedB: boolean): void {
    for (const [seat, u] of [['host', usedA], ['guest', usedB]] as const) {
      const c = this.cards[seat];
      if (u && c) { this.used[seat].push(c); }
      if (u) this.cards[seat] = null;
    }
  }
  onRoundEnd(m: Record<string, any>): void {
    if (this.finished || num(m.epoch) !== this.epoch || num(m.round) !== this.round || this.isHost) return;
    this.scores = { host: clamp(m.scores?.host, 0, 99), guest: clamp(m.scores?.guest, 0, 99) };
    const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter(isCard).slice(0, CARD_IDS.length) : []);
    this.used = { host: list(m.used?.host), guest: list(m.used?.guest) };
    if (m.usedA) this.cards.host = null;
    if (m.usedB) this.cards.guest = null;
    this.phase = 'result';
    this.d.ui.cancelPlay();
    this.d.ui.roundResult({ ...(m as RoundPayload), scores: { ...this.scores }, used: this.used, replay: !!m.replay, reason: String(m.reason ?? '') });
    if (!m.replay && this.round < this.maxRound) this.round += 1;
  }

  /* ---------- akhir ---------- */
  private finishMatch(): void {
    if (this.finished) return;
    const winner: Seat | 'draw' = this.scores.host === this.scores.guest ? 'draw' : this.scores.host > this.scores.guest ? 'host' : 'guest';
    void this.d.bus.patch({ status: 'finished', winner, result: { scores: { ...this.scores } } }).catch(() => {});
    void this.send('finish', { winner }).catch(() => {});
    this.showFinal(winner, false);
  }
  onFinish(m: { epoch?: number; winner?: unknown }): void {
    if (this.finished || (m.epoch != null && num(m.epoch) !== this.epoch)) return;
    if (m.winner === 'host' || m.winner === 'guest' || m.winner === 'draw') this.showFinal(m.winner, false);
  }
  onDoc(doc: NetDoc | null): void {
    if (!doc || this.finished) return;
    if (doc.status === 'finished' && (doc.winner === 'host' || doc.winner === 'guest' || doc.winner === 'draw')) this.showFinal(doc.winner, false);
    /* Cadangan bila pesan 'card' lawan hilang: kartu lawan juga ditulis ke doc (cards.<kursi>). */
    else if (this.phase === 'cards' && this.picked && this.cards[this.opp] == null) {
      const v = doc.cards?.[this.opp];
      if (typeof v === 'string' && (v === '' || (isCard(v) && !this.used[this.opp].includes(v)))) this.onCard({ epoch: this.epoch, round: this.round, card: v, seat: this.opp });
    }
    else if (this.phase === 'lobby') this.d.ui.lobby();
  }
  private showFinal(winner: Seat | 'draw', wo: boolean): void {
    if (this.finished) return;
    this.finished = true; this.phase = 'finished';
    this.cancels.forEach((f) => f()); this.cancels.clear();
    this.d.ui.cancelPlay(); this.d.ui.guard(false);
    this.d.ui.final(winner, { wo });
  }

  /* ---------- lawan pergi ---------- */
  /** Dipanggil saat pesan 'leave' / room ditandai ditinggalkan / dihapus. */
  onPeerLeft(reason: 'leave' | 'abandoned' | 'deleted'): void {
    if (this.finished || this.disposed) return; // snapshot sisa dari room yang baru kita tinggalkan
    if (this.phase === 'lobby') { this.d.ui.notify('warning', 'Lawan keluar', reason === 'leave' ? 'Lawan meninggalkan room.' : 'Room ditutup.'); this.d.ui.leftLobby(); return; }
    this.declareWO();
  }
  /** Dipanggil tiap detik dengan lama lawan tidak berdetak. */
  tick(quietMs: number): void {
    if (this.finished || this.phase === 'lobby') return;
    if (quietMs >= PEER_WO_MS) { this.declareWO(); return; }
    if (quietMs >= PEER_WARN_MS && !this.woWarned) { this.woWarned = true; this.d.ui.foot('Lawan putus. Menunggu sebelum WO.'); }
    else if (quietMs < PEER_WARN_MS && this.woWarned) { this.woWarned = false; this.d.ui.foot('Lawan kembali. Pertandingan dilanjutkan.'); }
  }
  private declareWO(): void {
    if (this.finished) return;
    this.scores[this.seat] += 1;
    // showFinal dulu: patch memicu snapshot lokal seketika dan onDoc akan menampilkan hasil tanpa tanda WO.
    this.showFinal(this.seat, true);
    void this.d.bus.patch({ status: 'finished', winner: this.seat, result: { scores: { ...this.scores }, wo: true } }).catch(() => {});
  }
}
