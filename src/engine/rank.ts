export interface BoardRow {
  id?: string;
  name?: string;
  avatar?: string;
  uid?: string;
  date?: string;
  score?: number;
  timeMs?: number | null;
  mistakes?: number;
  hints?: number;
  burned?: number;
  correct?: number;
  count?: number;
  meta?: { label?: string };
  /** Refleks: rata-rata ms, simpangan baku ms, kunci mode. */
  avg?: number;
  consistency?: number;
  mode?: string;
  /** Kata: percobaan terpakai, panjang kata, menang. */
  percobaan?: number;
  panjang?: number;
  menang?: boolean;
  /** Susun: kata ditemukan dan bintang. */
  kata?: number;
  bintang?: number;
}

export type Comparator = 'speed' | 'rapid' | 'advanced';
/** Kapasitas semua papan peringkat. */
export const BOARD_MAX = 7;
export interface BoardConfig { sort: 'time' | 'score'; compare?: Comparator; max: number; label: string }

export const BOARDS: Record<string, BoardConfig> = {
  'multiply:10': { sort: 'time', compare: 'speed', max: BOARD_MAX, label: 'Perkalian 1–10 · 10 soal' },
  'multiply:20': { sort: 'time', compare: 'speed', max: BOARD_MAX, label: 'Perkalian 1–10 · 20 soal' },
  'multiply:30': { sort: 'time', compare: 'speed', max: BOARD_MAX, label: 'Perkalian 1–10 · 30 soal' },
  knowledge: { sort: 'score', compare: 'rapid', max: BOARD_MAX, label: 'Pengetahuan Dasar · 60 detik' },
  'advmath:10': { sort: 'time', compare: 'advanced', max: BOARD_MAX, label: 'Perkalian Lanjutan · 10 soal' },
  'advmath:20': { sort: 'time', compare: 'advanced', max: BOARD_MAX, label: 'Perkalian Lanjutan · 20 soal' },
  'advmath:30': { sort: 'time', compare: 'advanced', max: BOARD_MAX, label: 'Perkalian Lanjutan · 30 soal' },
  'refleks:n:8': { sort: 'time', max: BOARD_MAX, label: 'Reaksi · 8 soal' },
  'refleks:n:16': { sort: 'time', max: BOARD_MAX, label: 'Reaksi · 16 soal' },
  'refleks:n:24': { sort: 'time', max: BOARD_MAX, label: 'Reaksi · 24 soal' },
  'kata:t:4': { sort: 'score', max: BOARD_MAX, label: 'Katakunci · 4 huruf' },
  'kata:t:5': { sort: 'score', max: BOARD_MAX, label: 'Katakunci · 5 huruf' },
  'kata:t:6': { sort: 'score', max: BOARD_MAX, label: 'Katakunci · 6 huruf' },
  memo: { sort: 'score', max: BOARD_MAX, label: 'Memo Mayhem · semua sesi' },
  'memo:daily': { sort: 'score', max: BOARD_MAX, label: 'Memo Mayhem · tantangan harian' },
  'refleks:solo': { sort: 'score', max: BOARD_MAX, label: 'Duel Refleks · solo' },
  'refleks:daily': { sort: 'score', max: BOARD_MAX, label: 'Duel Refleks · harian' },
  'kata:solo': { sort: 'score', max: BOARD_MAX, label: 'Katakunci · Latihan Bebas' },
  'kata:daily': { sort: 'score', max: BOARD_MAX, label: 'Katakunci · Misi Harian' },
  'kata:ekspedisi': { sort: 'score', max: BOARD_MAX, label: 'Katakunci · Ekspedisi' },
  'susun:bebas': { sort: 'score', max: BOARD_MAX, label: 'Susun Kata · Latihan Bebas' },
  'susun:harian': { sort: 'score', max: BOARD_MAX, label: 'Susun Kata · Tantangan Harian' },
  'susun:level': { sort: 'score', max: BOARD_MAX, label: 'Susun Kata · 30 Level' },
  'susun:panjang': { sort: 'score', max: BOARD_MAX, label: 'Susun Kata · Kata Panjang' },
  'susun:race': { sort: 'score', max: BOARD_MAX, label: 'Susun Kata · Race Unik' },
  'susun:coop': { sort: 'score', max: BOARD_MAX, label: 'Susun Kata · Co-op Bersama' }
};

const t = (r: BoardRow) => (r.timeMs == null ? Infinity : r.timeMs);
const n = (v: number | undefined) => v || 0;
const d = (r: BoardRow) => new Date(r.date || 0).getTime();

/** tail = nilai saat semua kriteria sama: tanggal (urut papan) atau -1 (hitung peringkat). */
function make(kind: Comparator, tail: (a: BoardRow, b: BoardRow) => number) {
  return (a: BoardRow, b: BoardRow): number => {
    if (kind === 'rapid') {
      if (n(b.score) !== n(a.score)) return n(b.score) - n(a.score);
      if (n(a.hints) !== n(b.hints)) return n(a.hints) - n(b.hints);
      if (n(a.burned) !== n(b.burned)) return n(a.burned) - n(b.burned);
      return tail(a, b);
    }
    if (t(a) !== t(b)) return t(a) - t(b);
    if (kind === 'speed') {
      if (n(a.mistakes) !== n(b.mistakes)) return n(a.mistakes) - n(b.mistakes);
      return tail(a, b);
    }
    if (n(a.burned) !== n(b.burned)) return n(a.burned) - n(b.burned);
    if (n(a.hints) !== n(b.hints)) return n(a.hints) - n(b.hints);
    if (n(a.mistakes) !== n(b.mistakes)) return n(a.mistakes) - n(b.mistakes);
    return tail(a, b);
  };
}

const byDate = (a: BoardRow, b: BoardRow) => d(a) - d(b);
const tie = () => -1;
const KINDS: Comparator[] = ['speed', 'rapid', 'advanced'];
const ORDER = Object.fromEntries(KINDS.map((k) => [k, make(k, byDate)])) as Record<Comparator, (a: BoardRow, b: BoardRow) => number>;
const RANK = Object.fromEntries(KINDS.map((k) => [k, make(k, tie)])) as Record<Comparator, (a: BoardRow, b: BoardRow) => number>;

export function boardConfig(key: string): BoardConfig {
  return BOARDS[key] ?? (key.startsWith('piksel:') ? { sort: 'time', max: BOARD_MAX, label: 'Piksel Prix · ' + key.slice(7) } : { sort: 'score', max: BOARD_MAX, label: key });
}

export function compareEntries(key: string, a: BoardRow, b: BoardRow): number {
  const c = boardConfig(key);
  if (c.compare) return ORDER[c.compare](a, b);
  // Katakunci: skor akhir dulu, waktu hanya penentu bila skor sama.
  if (key.startsWith('kata:t:')) return n(b.score) - n(a.score) || t(a) - t(b);
  return c.sort === 'time' ? t(a) - t(b) : n(b.score) - n(a.score);
}

/** Peringkat kandidat: baris identik dihitung lebih dulu (perilaku "beatenBy" asli). */
export function rankFor(key: string, candidate: BoardRow, rows: readonly BoardRow[]): number {
  const c = boardConfig(key);
  const cmp = c.compare ? RANK[c.compare] : (a: BoardRow, b: BoardRow) => compareEntries(key, a, b);
  return rows.filter((r) => cmp(r, candidate) < 0).length + 1;
}

export function insertScore(key: string, rows: readonly BoardRow[], entry: BoardRow): { board: BoardRow[]; rank: number | null } {
  const list = [...rows, entry].sort((a, b) => compareEntries(key, a, b) || d(a) - d(b));
  const board = list.slice(0, boardConfig(key).max);
  const idx = board.findIndex((r) => r.id === entry.id);
  return { board, rank: idx < 0 ? null : idx + 1 };
}
