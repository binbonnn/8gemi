import { MemoRun, makeCfg, type Style } from '../../src/games/memo/session';
/* Dipakai uji e2e: menghitung ronde deterministik yang sama dengan yang dimainkan di browser. */
export function rounds(style: Style, seed: string | undefined, n: number, o: { mode?: string; diff?: string } = {}) {
  const run = new MemoRun(makeCfg(style, { seed, ...o }));
  const out: unknown[] = [];
  for (let i = 0; i < n; i++) { run.roundIndex = i; out.push(JSON.parse(JSON.stringify(run.begin()))); }
  return out;
}
