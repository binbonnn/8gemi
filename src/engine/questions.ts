import { shuffle, type Rng } from './rng';

export interface MultiplyQuestion { a: number; b: number; answer: number }
export interface ChoiceQuestion {
  id: string;
  category: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanations?: string[];
  clues?: string[];
}

/** Riwayat pasangan G1. Direset bila sisa pool < jumlah soal (aturan asli: >= 100 - count). */
export class MultiplyHistory {
  private used = new Set<string>();

  build(count: number, rng: Rng = Math.random): MultiplyQuestion[] {
    if (this.used.size >= 100 - count) this.used.clear();
    const pool: MultiplyQuestion[] = [];
    for (let a = 1; a <= 10; a++) {
      for (let b = 1; b <= 10; b++) {
        if (!this.used.has(`${a}x${b}`)) pool.push({ a, b, answer: a * b });
      }
    }
    const picked = shuffle(pool, rng).slice(0, count);
    picked.forEach((q) => this.used.add(`${q.a}x${q.b}`));
    return picked;
  }
}

/** Rotasi kategori 1,2,3..N,1,2,.. dengan riwayat ID; riwayat dikosongkan saat pool menipis. */
export function buildCategoryQuestions(
  bank: readonly ChoiceQuestion[],
  count: number,
  history: Set<string>,
  rng: Rng = Math.random
): ChoiceQuestion[] {
  const grouped = new Map<string, ChoiceQuestion[]>();
  for (const q of bank) {
    const cat = q.category ?? 'Umum';
    if (!grouped.has(cat)) grouped.set(cat, []);
    grouped.get(cat)!.push(q);
  }
  const categories = [...grouped.keys()].sort((a, b) => {
    const na = Number(a), nb = Number(b);
    if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
    return a.localeCompare(b);
  });
  if (!categories.length) return [];
  if (history.size >= bank.length - count) history.clear();

  const out: ChoiceQuestion[] = [];
  const picked = new Set<string>();
  let pointer = 0;
  let guard = 0;
  const limit = count * 50 + 500;
  while (out.length < count && guard++ < limit) {
    const cat = categories[pointer++ % categories.length]!;
    const pool = grouped.get(cat)!.filter((q) => !history.has(q.id) && !picked.has(q.id));
    if (!pool.length) continue;
    const pick = pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))]!;
    out.push(pick);
    picked.add(pick.id);
    history.add(pick.id);
  }
  return out;
}
