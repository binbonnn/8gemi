/* Tipe untuk lapisan di atas core.ts (core ditulis tanpa tipe; kebenarannya dijamin tes paritas). */

export type SessionType = 'standard' | 'daily' | 'endless' | 'boss' | 'duel';
export type SessionStatus = 'completed' | 'failed';
export type RecallType = 'choice' | 'cells' | 'seq' | 'rhythm';

export interface Item { id: string; g: string; n?: string; color?: string }

/** Satu soal Recall. Bentuk `scene` bergantung mode; view membacanya per mode. */
export interface Recall {
  type: RecallType;
  cols?: number; rows?: number; pick?: number; base?: string;
  options?: Array<{ label?: string; text?: string; n?: string }>;
  pool?: Item[]; need?: number; slots?: Array<Item | null>;
  beats?: number; intervals?: number[];
}

export interface Round {
  mode: string; kind: string; diff: string; mods: string[];
  title?: string; prompt: string; explain?: string;
  observeMs: number; recallMs: number; delayMs?: number; scanMs?: number;
  scene: Record<string, any>; recall: Recall; answer: any;
  interference?: { ms?: number; items?: any[] };
  mini?: { ms?: number; text: string; options: string[]; answer: number };
  distraction?: boolean; legend?: boolean;
  seed: string; index: number; phase?: number; phaseTitle?: string;
}

export interface RunCfg {
  type: SessionType;
  practice: boolean;
  mode: string | null;
  diff: string;
  rounds: number;
  seed: string;
  mods: string[] | 'auto';
}

export interface Input {
  sel: number[]; seq: string[]; taps: number[]; choice: number | null;
  corrections: number; eliminated: Array<number | string>; hinted: number[]; hintCells: number[];
}

export interface ScoreParts {
  base: number; diffMult: number; comboMult: number; speed: number;
  accuracy: number; perfect: number; penalty: number; total: number;
}

export interface RoundResult {
  i: number; mode: string; kind: string; diff: string; mods: string[];
  correct: boolean; accuracy: number; ms: number; timeout: boolean; score: number;
  hints: number; seqLen: number; comboAfter: number; scoreParts: ScoreParts;
}

export interface Session {
  type: SessionType; practice: boolean; mode: string | null; diff: string | null;
  plannedRounds: number; rounds: number; total: number; correct: number; score: number;
  bestCombo: number; hints: number; accuracy: number; avgMs: number; totalMs: number;
  failed: boolean; done: boolean; stopped: boolean; livesLost: number; seed: string;
  dateKey: string | null; name: string; icon: string; maxSeqLen: number; modesSeen: string[];
}

export interface Player { name: string; avatar: string }
