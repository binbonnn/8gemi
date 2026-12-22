import { G1, G2, G3, rapidGain, streakBonus, tenthsToScore, wrongPenalty, type HintLevel } from './scoring';
import type { ChoiceQuestion, MultiplyQuestion } from './questions';

export type Clock = () => number;

/* ============================ G1 · Perkalian ============================ */
export type G1Submit = 'blocked' | 'empty' | 'wrong' | 'correct';

export class MultiplySession {
  index = 0;
  input = '';
  correct = 0;
  mistakes = 0;
  locked = false;
  private startedAt: number;
  private frozenMs: number | null = null;

  constructor(readonly questions: readonly MultiplyQuestion[], private now: Clock) {
    this.startedAt = now();
  }

  get current(): MultiplyQuestion | undefined { return this.questions[this.index]; }
  get isLast(): boolean { return this.index >= this.questions.length - 1; }
  get elapsedMs(): number { return this.frozenMs ?? Math.max(0, this.now() - this.startedAt); }
  get warning(): boolean { return this.elapsedMs >= G1.warningMs; }
  get done(): boolean { return this.index >= this.questions.length; }

  typeDigit(d: string): boolean {
    if (this.locked || this.done || this.input.length >= G1.maxDigits) return false;
    if (this.input === '0') this.input = '';
    this.input += d;
    return true;
  }

  backspace(): void {
    if (this.locked) return;
    this.input = this.input.slice(0, -1);
  }

  submit(): G1Submit {
    const q = this.current;
    if (this.locked || !q) return 'blocked';
    if (!this.input) return 'empty';
    if (Number(this.input) === q.answer) {
      this.correct++;
      this.locked = true;
      if (this.isLast) this.frozenMs = this.elapsedMs;
      return 'correct';
    }
    this.mistakes++;
    this.input = '';
    return 'wrong';
  }

  /** Dipanggil setelah jeda 480 ms. Return true bila sesi selesai. */
  advance(): boolean {
    this.index++;
    this.input = '';
    this.locked = false;
    return this.done;
  }

  get totalMs(): number { return this.frozenMs ?? this.elapsedMs; }
}

/* ============================ G3 · Lanjutan ============================ */
export type G3Choice = 'ignored' | 'correct' | 'wrong' | 'burned';

export class AdvancedSession {
  index = 0;
  correct = 0;
  burned = 0;
  mistakes = 0;
  hintsUsed = 0;
  penaltySec = 0;
  wrongAttempts = 0;
  burnedThisQuestion = false;
  locked = false;
  hintDeadlines: Partial<Record<HintLevel, number>> = {};
  burnDeadline = 0;
  wrongOptions = new Set<number>();
  private startedAt: number;
  private frozenMs: number | null = null;

  constructor(readonly questions: readonly ChoiceQuestion[], private now: Clock, private wall: Clock = Date.now) {
    this.startedAt = now();
  }

  get current(): ChoiceQuestion | undefined { return this.questions[this.index]; }
  get isLast(): boolean { return this.index >= this.questions.length - 1; }
  get actualMs(): number { return Math.max(0, this.now() - this.startedAt); }
  get totalMs(): number { return this.frozenMs ?? this.actualMs + this.penaltySec * 1000; }

  private freezeIfLast(): void {
    if (this.isLast && this.frozenMs == null) this.frozenMs = this.actualMs + this.penaltySec * 1000;
  }

  choose(i: number): G3Choice {
    const q = this.current;
    if (!q || this.locked || this.burnedThisQuestion || this.wrongOptions.has(i)) return 'ignored';
    if (i === q.correctIndex) {
      this.correct++;
      this.locked = true;
      this.freezeIfLast();
      return 'correct';
    }
    this.wrongOptions.add(i);
    this.wrongAttempts++;
    this.mistakes++;
    this.penaltySec += wrongPenalty(this.wrongAttempts);
    if (this.wrongAttempts >= 3) { this.burn(); return 'burned'; }
    return 'wrong';
  }

  /** Tingkat hint tertinggi yang sudah dibuka di soal ini (0 = belum ada). */
  get hintTop(): number { return Math.max(0, ...Object.keys(this.hintDeadlines).map(Number)); }

  /** Hint: penalti hanya saat pertama dibuka; buka ulang di jendela aktif gratis.
   *  Tingkat di bawah yang sudah dibuka ikut nonaktif. Sesudah hangus, hint yang sudah
   *  dibuka masih bisa dibaca ulang selama waktunya belum habis. */
  openHint(level: HintLevel): 'ignored' | 'expired' | 'new' | 'reopen' {
    if (!this.current || (this.locked && !this.burnedThisQuestion) || level < this.hintTop) return 'ignored';
    if (this.burnedThisQuestion && !this.hintDeadlines[level]) return 'ignored';
    const now = this.wall();
    const deadline = this.hintDeadlines[level] ?? 0;
    if (deadline && now >= deadline) return 'expired';
    let result: 'new' | 'reopen' = 'reopen';
    if (!deadline) {
      const cfg = G3.hints[level];
      this.hintDeadlines[level] = now + cfg.durationSec * 1000;
      this.hintsUsed++;
      this.penaltySec += cfg.penalty;
      result = 'new';
    }
    if (level === 3) this.burn();
    return result;
  }

  hintSecondsLeft(level: HintLevel): number | null {
    const d = this.hintDeadlines[level];
    if (!d) return null;
    return Math.max(0, Math.ceil((d - this.wall()) / 1000));
  }

  private burn(): void {
    if (this.burnedThisQuestion) return;
    this.burnedThisQuestion = true;
    this.burned++;
    this.locked = true;
    this.freezeIfLast();
    this.burnDeadline = Math.max(0, ...Object.values(this.hintDeadlines).filter((d): d is number => !!d && d > this.wall()));
  }

  /** Jeda sebelum otomatis lanjut setelah hangus (menunggu jendela hint aktif habis, minimal 650 ms). */
  get burnWaitMs(): number {
    return this.burnDeadline ? Math.max(0, this.burnDeadline - this.wall()) : 650;
  }

  advance(): boolean {
    this.index++;
    this.wrongAttempts = 0;
    this.burnedThisQuestion = false;
    this.locked = false;
    this.hintDeadlines = {};
    this.burnDeadline = 0;
    this.wrongOptions.clear();
    return this.index >= this.questions.length;
  }
}

/* ============================ G2 · 60 detik ============================ */
export type G2Result =
  | { kind: 'ignored' }
  | { kind: 'toggle'; index: number; open: boolean }
  | { kind: 'wrong' }
  | { kind: 'burned' }
  | { kind: 'correct'; gain: number; bonus: number };

export class RapidSession {
  index = 0;
  scoreTenths = 0;
  correct = 0;
  burned = 0;
  hints = 0;
  answered = 0;
  streak = 0;
  bestStreak = 0;
  wrongClicks = 0;
  wrongMarked: number[] = [];
  removed: number[] = [];
  expanded = new Set<number>();
  hintUsed = false;
  resolved = false;
  private startedAt: number;

  constructor(public questions: ChoiceQuestion[], private now: Clock, private more: () => ChoiceQuestion[]) {
    this.startedAt = now();
  }

  get current(): ChoiceQuestion | undefined { return this.questions[this.index]; }
  get score(): number { return tenthsToScore(this.scoreTenths); }
  get elapsedMs(): number { return Math.max(0, this.now() - this.startedAt); }
  get remainingSec(): number { return Math.max(0, G2.duration - this.elapsedMs / 1000); }
  get over(): boolean { return this.elapsedMs >= G2.duration * 1000; }

  /** Pengecoh yang masih bisa dipilih. */
  selectable(): number[] {
    const q = this.current;
    if (!q) return [];
    return q.options.map((_, i) => i).filter((i) =>
      i !== q.correctIndex && !this.wrongMarked.includes(i) && !this.removed.includes(i));
  }

  get canHint(): boolean { return !this.resolved && !this.hintUsed && this.wrongClicks < 2 && this.selectable().length > 0; }

  choose(i: number): G2Result {
    const q = this.current;
    if (!q || this.resolved || this.over) return { kind: 'ignored' };
    if (this.removed.includes(i)) return { kind: 'ignored' };
    if (this.wrongMarked.includes(i)) {
      const open = !this.expanded.has(i);
      if (open) this.expanded.add(i); else this.expanded.delete(i);
      return { kind: 'toggle', index: i, open };
    }
    if (i === q.correctIndex) {
      const gain = rapidGain(this.wrongClicks, this.hintUsed);
      const clean = this.wrongClicks === 0 && !this.hintUsed;
      this.streak = clean ? this.streak + 1 : 0;
      this.bestStreak = Math.max(this.bestStreak, this.streak);
      const bonus = streakBonus(this.streak);
      this.scoreTenths += gain + bonus;
      this.correct++;
      this.answered++;
      this.resolved = true;
      return { kind: 'correct', gain, bonus };
    }
    this.wrongClicks++;
    this.wrongMarked.push(i);
    this.streak = 0;
    if (this.selectable().length === 0) {
      this.scoreTenths += G2.burnTenths;
      this.burned++;
      this.answered++;
      this.resolved = true;
      return { kind: 'burned' };
    }
    return { kind: 'wrong' };
  }

  /** Sisakan satu pengecoh. Streak putus. Poin maksimum soal ini 0,3. */
  useHint(rng: () => number = Math.random): number[] | null {
    if (!this.canHint) return null;
    const viable = this.selectable();
    const keep = viable[Math.min(viable.length - 1, Math.floor(rng() * viable.length))]!;
    const dropped = viable.filter((i) => i !== keep);
    this.removed.push(...dropped);
    this.hintUsed = true;
    this.hints++;
    this.streak = 0;
    return dropped;
  }

  advance(): void {
    this.index++;
    this.wrongClicks = 0;
    this.wrongMarked = [];
    this.removed = [];
    this.expanded.clear();
    this.hintUsed = false;
    this.resolved = false;
    if (this.index >= this.questions.length) this.questions = this.questions.concat(this.more());
  }
}
