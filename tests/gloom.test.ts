import { describe, expect, it, beforeEach } from 'vitest';
import { gloomWatch } from '../src/core/gloom';
import { BOARD_MAX, type BoardRow } from '../src/engine/rank';

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, score: 100 + i, timeMs: 1000 + i }) as BoardRow);
const on = () => document.documentElement.classList.contains('is-gloom');
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('suasana suram', () => {
  beforeEach(() => document.documentElement.classList.remove('is-gloom'));
  it('tidak aktif bila papan belum penuh', async () => {
    const g = gloomWatch(async () => rows(BOARD_MAX - 1), (r) => r.timeMs!, true); await tick();
    g.check(999999); expect(on()).toBe(false);
  });
  it('game waktu: aktif bila lebih lambat dari peringkat terakhir', async () => {
    const g = gloomWatch(async () => rows(BOARD_MAX), (r) => r.timeMs!, true); await tick();
    g.check(1006); expect(on()).toBe(false);
    g.check(1007); expect(on()).toBe(true);
    g.stop(); expect(on()).toBe(false);
  });
  it('game poin: hanya di bagian akhir, hilang bila skor menyusul', async () => {
    const g = gloomWatch(async () => rows(BOARD_MAX), (r) => r.score!, false); await tick();
    g.check(0, false); expect(on()).toBe(false);
    g.check(99, true); expect(on()).toBe(true);
    g.check(100, true); expect(on()).toBe(false);
  });
});
