import * as K from './core';

/* Mesin satu percobaan refleks, murni (tanpa DOM, tanpa jam sendiri).
   Waktu masuk lewat frame(ts) dan pointer({ts}); gambar keluar lewat hooks.draw.
   Aturan sama dengan runTrial() sumber: t0 = cap waktu frame saat stimulus digambar,
   reaksi = ts ketuk - t0 - offset kalibrasi, batas 3 dtk (T1/T2/T4) atau 1,2 dtk per stimulus (T3). */

export type TType = 'T1' | 'T2' | 'T3' | 'T4';
export const TYPES: TType[] = ['T1', 'T2', 'T3', 'T4'];
export const TYPE_NAMES: Record<TType, string> = { T1: 'Sinyal', T2: 'Bidik', T3: 'Pilih', T4: 'Kotak' };

export interface Stim { shape: 'lingkaran' | 'kotak'; color: 'hijau' | 'merah'; correct: boolean; decoy?: boolean }
export type Scene =
  | { k: 'wait'; label: string }
  | { k: 't1'; green: boolean; fake: boolean }
  | { k: 't2'; decoys: boolean }
  | { k: 't3'; idx: number; stim: Stim[]; instruction: string }
  | { k: 't4'; fake: boolean };

export interface TrialCfg {
  type: TType; round: number; seed: string;
  delay?: number; fog?: boolean; shield?: boolean; offset?: number; count?: number | null;
}
export interface TrialResult {
  type: TType; challenge: any;
  ms: number; falseStart: boolean; missed: boolean; penalty: number; precisionBonus: number;
  reactions: number[]; effective: number;
  debug: { t0: number | null; eventTs: number | null; delta: number | null };
}
export interface Hooks {
  draw(s: Scene): void;
  foot(msg: string): void;
  sfx(name: 'wrong'): void;
  haptic(ms: number): void;
  done(r: TrialResult): void;
}
export interface PointerIn {
  ts: number;
  /** T2: jarak ketukan ke pusat target dan jari-jarinya (px layar); null bila elemen tidak ada. */
  hit?: { dist: number; radius: number } | null;
  /** T4: indeks kotak yang diketuk. */
  box?: number;
}

type Phase = 'wait' | 'decoy' | 'stim-pre' | 'stim' | 'seq-pre' | 'seq';
const SEQ_LIMIT = 1200;
const STIM_LIMIT = 3000;

export class Trial {
  readonly challenge: any;
  private delay: number;
  private fog: boolean;
  private stimuli: Stim[];
  private res: TrialResult;
  private done = false;
  private phase: Phase = 'wait';
  private startTs: number | null = null;
  private t0: number | null = null;
  private seqT0: number | null = null;
  private idx = 0;
  private fakeUntil = 0;
  private decoyUntil = 0;
  private lastEventTs: number | null = null;
  private offset: number;

  constructor(private cfg: TrialCfg, private h: Hooks) {
    const type = cfg.type;
    this.challenge = K.makeChallenge(type, cfg.round || 1, cfg.seed || 'solo', {});
    this.delay = cfg.delay != null && Number.isFinite(cfg.delay) ? cfg.delay : type === 'T1' ? this.challenge.delayMs : 700;
    this.fog = !!cfg.fog;
    this.offset = Math.max(0, Number(cfg.offset) || 0);
    let st: Stim[] = (this.challenge.stimuli || []).slice(0, cfg.count || (this.challenge.stimuli || []).length);
    if (this.fog && type === 'T3') {
      st = st.concat([
        { shape: 'kotak', color: 'merah', correct: false, decoy: true },
        { shape: 'lingkaran', color: 'hijau', correct: false, decoy: true }
      ]);
    }
    this.stimuli = st;
    this.res = {
      type, challenge: this.challenge, ms: 0, falseStart: false, missed: false, penalty: 0, precisionBonus: 0,
      reactions: [], effective: 0, debug: { t0: null, eventTs: null, delta: null }
    };
    h.draw({ k: 'wait', label: type === 'T1' ? 'TUNGGU HIJAU' : 'BERSIAP' });
  }

  get finished(): boolean { return this.done; }
  cancel(): void { this.done = true; }

  private scene3(): Scene { return { k: 't3', idx: this.idx, stim: this.stimuli, instruction: this.challenge.instruction || 'Ketuk target yang diminta' }; }

  private enterStim(): void {
    const t = this.cfg.type;
    this.phase = 'stim-pre';
    if (t === 'T1') this.h.draw({ k: 't1', green: true, fake: false });
    else if (t === 'T2') this.h.draw({ k: 't2', decoys: false });
    else if (t === 'T4') this.h.draw({ k: 't4', fake: false });
    else { this.idx = 0; this.seqT0 = null; this.phase = 'seq-pre'; this.h.draw(this.scene3()); }
  }
  private enterSeq(i: number): void { this.idx = i; this.seqT0 = null; this.phase = 'seq-pre'; this.h.draw(this.scene3()); }

  private finish(o: Partial<TrialResult> = {}): void {
    if (this.done) return;
    this.done = true;
    Object.assign(this.res, o);
    if (this.res.reactions.length) this.res.ms = this.res.reactions.reduce((a, b) => a + b, 0) / this.res.reactions.length;
    this.res.effective = K.effectiveTime(this.res.ms, {
      falseStart: this.res.falseStart, shield: !!this.cfg.shield, noTap: !!this.res.missed,
      penalty: this.res.penalty, precisionBonus: this.res.precisionBonus
    });
    this.res.debug = {
      t0: this.t0 != null ? Math.round(this.t0) : null,
      eventTs: this.lastEventTs != null ? Math.round(this.lastEventTs) : null,
      delta: this.t0 != null && this.lastEventTs != null ? Math.round(this.lastEventTs - this.t0) : null
    };
    this.h.done(this.res);
  }

  private advanceSeq(reaction: number | null, wrong: boolean): void {
    if (wrong) this.res.penalty += 300;
    if (reaction != null) this.res.reactions.push(reaction);
    if (this.idx + 1 < this.stimuli.length) this.enterSeq(this.idx + 1);
    else this.finish({ missed: this.res.reactions.length === 0 });
  }

  pointer(p: PointerIn): void {
    if (this.done) return;
    const type = this.cfg.type, r = this.res;
    this.lastEventTs = p.ts;
    if (this.phase === 'wait' || this.phase === 'decoy') {
      if (type === 'T2' && this.phase === 'decoy') { r.penalty += 150; this.h.foot('Umpan terkena · +150 ms. Tunggu target asli.'); this.h.sfx('wrong'); return; }
      if (type === 'T4' && this.phase === 'decoy') { r.penalty += 250; this.h.foot('Kotak palsu terkena · +250 ms. Tunggu yang asli.'); this.h.sfx('wrong'); return; }
      r.falseStart = true;
      this.h.foot('Terlalu cepat! Tunggu stimulus asli.');
      this.h.sfx('wrong'); this.h.haptic(30);
      return;
    }
    if (this.phase === 'stim-pre' || this.phase === 'seq-pre') {
      if (this.seqT0 == null && this.t0 == null) {
        r.falseStart = type !== 'T3';
        if (type === 'T3') { r.penalty += 300; this.advanceSeq(null, false); }
        else this.h.foot('Terlalu cepat! Tunggu stimulus asli.');
      }
      return;
    }
    if (this.phase === 'stim') {
      const reaction = Math.max(0, Math.max(0, p.ts - (this.t0 as number)) - this.offset);
      if (type === 'T2') {
        const radius = (this.challenge.diameter || 96) / 2;
        if (!p.hit || p.hit.dist > p.hit.radius) { r.penalty += 150; this.h.foot('Meleset · +150 ms'); }
        else { r.precisionBonus = Math.round(40 * Math.max(0, 1 - p.hit.dist / (p.hit.radius || radius))); this.h.foot('Presisi · −' + r.precisionBonus + ' ms'); }
      } else if (type === 'T4') {
        if ((p.box ?? -1) !== this.challenge.targetIndex) { r.penalty += 250; this.h.foot('Salah pilih · +250 ms'); }
      }
      this.finish({ ms: reaction, missed: false });
      return;
    }
    if (this.phase === 'seq') {
      const stim = this.stimuli[this.idx] || ({} as Stim);
      const delta = Math.max(0, Math.max(0, p.ts - (this.seqT0 as number)) - this.offset);
      if (stim.correct) { r.reactions.push(delta); this.h.foot('Target · ' + Math.round(delta) + ' ms'); }
      else { r.penalty += 300; this.h.foot('Pengecoh · +300 ms'); this.h.sfx('wrong'); }
      if (this.idx + 1 < this.stimuli.length) this.enterSeq(this.idx + 1);
      else this.finish({ missed: r.reactions.length === 0 });
    }
  }

  frame(ts: number): void {
    if (this.done) return;
    const type = this.cfg.type;
    if (this.startTs === null) this.startTs = ts;
    const elapsed = ts - this.startTs;
    if (this.fog && type === 'T1' && this.phase === 'wait' && elapsed >= this.delay - 700 && !this.fakeUntil) {
      this.phase = 'decoy';
      this.h.draw({ k: 't1', green: false, fake: true });
      this.fakeUntil = this.delay - 450;
      this.h.foot('Waspada: hijau palsu!');
    }
    if (this.phase === 'decoy' && type === 'T1' && elapsed >= this.fakeUntil) {
      this.phase = 'wait';
      this.h.draw({ k: 't1', green: false, fake: false });
    }
    if (this.fog && (type === 'T2' || type === 'T4') && this.phase === 'wait' && elapsed >= this.delay - 200 && !this.decoyUntil) {
      this.phase = 'decoy';
      this.decoyUntil = this.delay;
      this.h.draw(type === 'T2' ? { k: 't2', decoys: true } : { k: 't4', fake: true });
      this.h.foot('Pengecoh muncul lebih dulu!');
    }
    if (this.phase === 'wait' && elapsed >= this.delay) this.enterStim();
    if (this.phase === 'decoy' && elapsed >= this.decoyUntil && type !== 'T1') this.enterStim();
    if (this.phase === 'stim-pre' && this.t0 === null) { this.t0 = ts; this.phase = 'stim'; }
    if (this.phase === 'seq-pre' && this.seqT0 === null) {
      this.seqT0 = ts;
      if (this.t0 === null) this.t0 = ts;
      this.phase = 'seq';
    }
    if (this.phase === 'stim' && ts - (this.t0 as number) > STIM_LIMIT) this.finish({ missed: true });
    if (this.phase === 'seq' && ts - (this.seqT0 as number) > SEQ_LIMIT) {
      const s = this.stimuli[this.idx] || ({} as Stim);
      if (s.correct) { this.res.penalty += 300; this.h.foot('Target terlewat · +300 ms'); }
      if (this.idx + 1 < this.stimuli.length) this.enterSeq(this.idx + 1);
      else this.finish({ missed: this.res.reactions.length === 0 });
    }
  }
}
