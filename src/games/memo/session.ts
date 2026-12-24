import * as Core from './core';
import type { Input, Player, Round, RoundResult, RunCfg, Session, SessionStatus, SessionType } from './types';

/* Mesin sesi Memo Mayhem: murni (tanpa DOM, tanpa timer). View mengatur fase & waktu,
   mesin ini memegang nyawa, kombo, skor, hint, dan ringkasan sesi. Aturan = game-memo.js asli. */

export const RECALL_SCALE = 0.6;
export type Style = 'practice' | 'standard' | 'daily' | 'endless' | 'boss' | 'duel';
export interface CfgOpts { mode?: string; diff?: string; rounds?: number; seed?: string; mods?: string[] }

export function makeCfg(style: Style, o: CfgOpts = {}): RunCfg {
  const type: SessionType = style === 'practice' || style === 'standard' ? 'standard' : style;
  const special = type === 'daily' || type === 'endless' || type === 'boss';
  return {
    type,
    practice: style === 'practice',
    mode: special ? null : (o.mode ?? Core.MODES[0]),
    diff: o.diff ?? 'normal',
    rounds: o.rounds ?? 10,
    seed: o.seed ?? `memo-${type}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    mods: style === 'practice' ? (o.mods ?? []).slice() : 'auto'
  };
}

export const freshInput = (): Input =>
  ({ sel: [], seq: [], taps: [], choice: null, corrections: 0, eliminated: [], hinted: [], hintCells: [] });

export type HintEffect =
  | { kind: 'choice'; removed: number[] }
  | { kind: 'cells'; cell: number }
  | { kind: 'seq-eliminate'; removed: string[] }
  | { kind: 'seq-fill'; upTo: number }
  | { kind: 'rhythm' };

export class MemoRun {
  readonly cfg: RunCfg;
  readonly totalRounds: number;
  lives: number;
  hintsLeft: number;
  score = 0; combo = 0; bestCombo = 0; correct = 0; wrong = 0;
  livesLost = 0; hintsUsed = 0; roundHints = 0; miniWrong = false;
  roundIndex = 0; stopped = false;
  results: RoundResult[] = [];
  recent: string[] = [];
  round: Round | null = null;
  input: Input = freshInput();
  last: RoundResult | null = null;
  /** Ronde yang sudah jadi (duel online memakai ronde dari dokumen room). */
  private preset: Round[] | null;

  constructor(cfg: RunCfg, preset: Round[] | null = null) {
    this.cfg = cfg;
    this.preset = preset;
    this.totalRounds = Core.totalRounds(cfg);
    const noLives = cfg.practice || cfg.type === 'duel';
    this.lives = noLives ? Infinity : 3;
    this.hintsLeft = cfg.practice ? Infinity : cfg.type === 'duel' ? 0 : 3;
  }

  get type(): SessionType { return this.cfg.type; }
  get practice(): boolean { return this.cfg.practice; }
  get finiteRounds(): boolean { return Number.isFinite(this.totalRounds); }
  get isLastRound(): boolean { return this.finiteRounds && this.roundIndex + 1 >= this.totalRounds; }
  get dead(): boolean { return this.lives !== Infinity && this.lives <= 0; }

  /** Siapkan ronde berikutnya (status ronde direset). */
  begin(): Round {
    let round: Round;
    const pre = this.preset?.[this.roundIndex];
    if (pre) round = JSON.parse(JSON.stringify(pre)) as Round;
    else {
      const plan = Core.planRound(this.cfg, this.roundIndex, this.recent);
      round = Core.generateRound({ ...plan, recent: this.recent }) as Round;
      round.phase = plan.phase;
      round.phaseTitle = plan.phaseTitle;
      // Waktu menjawab dipangkas; ronde preset (duel) sudah dipangkas saat dibuat.
      round.recallMs = Math.round(round.recallMs * RECALL_SCALE);
    }
    this.recent.push(round.kind);
    if (this.recent.length > 4) this.recent.shift();
    this.round = round;
    this.input = freshInput();
    this.roundHints = 0;
    this.miniWrong = false;
    this.last = null;
    return round;
  }

  /** Input mentah → bentuk yang diterima Core.validate. Ritme dinormalkan ke ketukan pertama. */
  collect(): unknown {
    const rc = this.round?.recall;
    if (!rc) return null;
    if (rc.type === 'choice') return this.input.choice;
    if (rc.type === 'cells') return this.input.sel.slice();
    if (rc.type === 'seq') return this.input.seq.slice();
    const base = this.input.taps[0] ?? 0;
    return this.input.taps.map((t) => t - base);
  }

  answer(o: { timedOut: boolean; elapsedMs: number; choice?: number | null }): RoundResult {
    const round = this.round!;
    if (round.recall.type === 'choice' && o.choice != null) this.input.choice = o.choice;
    const elapsed = o.timedOut ? round.recallMs : Math.min(o.elapsedMs, round.recallMs);
    const input = this.collect();
    const val = Core.validate(round, input) as { correct: boolean; accuracy: number };
    const parts = Core.scoreRound({
      diff: round.diff, prevCombo: this.combo, correct: val.correct, elapsedMs: elapsed, recallMs: round.recallMs,
      hints: this.roundHints, corrections: this.input.corrections, miniWrong: this.miniWrong, practice: this.practice
    }) as RoundResult['scoreParts'];
    this.score += parts.total;
    if (val.correct) {
      this.combo += 1;
      if (this.combo > this.bestCombo) this.bestCombo = this.combo;
      this.correct += 1;
    } else {
      this.combo = 0;
      this.wrong += 1;
      if (this.lives !== Infinity) { this.lives -= 1; this.livesLost += 1; }
    }
    const res: RoundResult = {
      i: this.roundIndex, mode: round.mode, kind: round.kind, diff: round.diff, mods: round.mods.slice(),
      correct: val.correct, accuracy: val.accuracy, ms: Math.round(elapsed), timeout: o.timedOut, score: parts.total,
      hints: this.roundHints, seqLen: round.recall.type === 'seq' ? round.recall.need ?? 0 : 0,
      comboAfter: this.combo, scoreParts: parts
    };
    this.results.push(res);
    this.last = res;
    return res;
  }

  /** Setelah umpan balik: 'failed' | 'completed' berarti sesi berakhir, null = lanjut (indeks sudah naik). */
  advance(): SessionStatus | null {
    if (this.dead) return 'failed';
    this.roundIndex += 1;
    if (this.finiteRounds && this.roundIndex >= this.totalRounds) return 'completed';
    return null;
  }

  /** Terapkan satu petunjuk ke input ronde ini. null = tidak ada yang bisa dibantu (hint tidak terpakai). */
  hint(rngSeed: string): HintEffect | null {
    if (!this.round || this.hintsLeft <= 0) return null;
    const rc = this.round.recall;
    const inp = this.input;
    let fx: HintEffect | null = null;
    if (rc.type === 'choice') {
      const wrongs = (rc.options ?? []).map((_, i) => i).filter((i) => i !== this.round!.answer && !inp.eliminated.includes(i));
      const n = Math.min(Math.max(0, wrongs.length - 1), Math.max(1, Math.floor((rc.options ?? []).length / 2)));
      if (n > 0) {
        const removed = (Core.makeRng(rngSeed).shuffle(wrongs) as number[]).slice(0, n);
        inp.eliminated.push(...removed);
        fx = { kind: 'choice', removed };
      }
    } else if (rc.type === 'cells') {
      const left = (this.round.answer as number[]).filter((c) => !inp.sel.includes(c) && !inp.hintCells.includes(c));
      if (left.length) { inp.hintCells.push(left[0]!); fx = { kind: 'cells', cell: left[0]! }; }
    } else if (rc.type === 'seq') {
      const answer = this.round.answer as string[];
      if (rc.need === 1) {
        const wrong = (rc.pool ?? []).map((p) => p.id).filter((id) => id !== answer[0] && !inp.eliminated.includes(id));
        const k = Math.floor(wrong.length / 2);
        if (k > 0) {
          const removed = (Core.makeRng(rngSeed).shuffle(wrong) as string[]).slice(0, k);
          inp.eliminated.push(...removed);
          fx = { kind: 'seq-eliminate', removed };
        }
      } else {
        let k = 0;
        while (k < inp.seq.length && inp.seq[k] === answer[k]) k += 1;
        if (k < (rc.need ?? 0)) {
          inp.seq = answer.slice(0, k + 1);
          inp.hinted = Array.from({ length: k + 1 }, (_, i) => i);
          fx = { kind: 'seq-fill', upTo: k + 1 };
        }
      }
    } else if (rc.type === 'rhythm') fx = { kind: 'rhythm' };
    if (!fx) return null;
    this.roundHints += 1;
    this.hintsUsed += 1;
    if (this.hintsLeft !== Infinity) this.hintsLeft -= 1;
    return fx;
  }

  /** Teks jawaban benar untuk umpan balik (tidak ditampilkan di duel). */
  solution(): string {
    const round = this.round;
    if (!round) return '';
    const rc = round.recall;
    if (rc.type === 'choice') { const o = rc.options?.[round.answer as number]; return o ? (o.label ?? o.text ?? o.n ?? '') : ''; }
    if (rc.type === 'cells') return (round.answer as number[]).map((c) => `baris ${Math.floor(c / (rc.cols ?? 1)) + 1}, kolom ${c % (rc.cols ?? 1) + 1}`).join(' · ');
    if (rc.type === 'seq') return (rc.pool ?? []).filter((p) => (round.answer as string[]).includes(p.id)).map((p) => p.g).join(' → ');
    return (rc.intervals ?? []).join(' ms · ') + ' ms';
  }

  summary(status: SessionStatus, player: Player): Session {
    const r = this.results;
    const answered = r.filter((x) => !x.timeout);
    const correct = r.filter((x) => x.correct).length;
    const type = this.type;
    const done = type === 'endless' ? true : status === 'completed';
    return {
      type, practice: this.practice, mode: this.cfg.mode, diff: this.cfg.diff,
      plannedRounds: this.finiteRounds ? this.totalRounds : 0,
      rounds: r.length, total: r.length, correct, score: this.score, bestCombo: this.bestCombo, hints: this.hintsUsed,
      accuracy: r.length ? correct / r.length : 0,
      avgMs: answered.length ? Math.round(answered.reduce((a, b) => a + b.ms, 0) / answered.length) : 0,
      totalMs: r.reduce((a, b) => a + b.ms, 0),
      failed: status === 'failed', done, stopped: this.stopped, livesLost: this.livesLost, seed: this.cfg.seed,
      dateKey: type === 'daily' ? Core.dateKey() : null,
      name: player.name, icon: player.avatar,
      maxSeqLen: r.reduce((m, x) => (x.correct && x.seqLen > m ? x.seqLen : m), 0),
      modesSeen: [...new Set(r.map((x) => x.mode))]
    };
  }
}

/** Ronde duel: dibuat sekali oleh tuan room, lalu dimainkan identik oleh kedua pemain. */
export function buildDuelRounds(cfg: RunCfg, count: number): Round[] {
  const run = new MemoRun(cfg);
  const out: Round[] = [];
  for (let i = 0; i < count; i++) {
    run.roundIndex = i;
    // Firestore menolak nilai undefined: bersihkan lewat JSON.
    out.push(JSON.parse(JSON.stringify(run.begin())) as Round);
  }
  return out;
}
