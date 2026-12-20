import { describe, expect, it } from 'vitest';
import { lbBind, lbHtml, type LbOpts } from '../src/core/leaderboard';

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ name: 'P' + (i + 1), avatar: 'A', score: 100 - i }));
const flush = () => new Promise((r) => setTimeout(r, 0));

function mount(o: LbOpts): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = lbHtml(o);
  document.body.appendChild(host);
  lbBind(host, o);
  return host;
}

describe('leaderboard', () => {
  const base = (over: Partial<LbOpts> = {}): LbOpts => ({
    title: 'T', value: (r) => `${r.score} poin`,
    tabs: [{ key: 'a', label: 'A', fetch: async () => rows(6) }, { key: 'b', label: 'B', fetch: async () => [] }], ...over
  });

  it('podium 3 besar + daftar 4..6 dari papan global', async () => {
    const h = mount(base());
    await flush();
    expect(h.querySelectorAll('.podium-spot').length).toBe(3);
    expect(h.querySelector('.podium-first .podium-name')!.textContent).toBe('P1');
    expect(h.querySelectorAll('.rank-list-row').length).toBe(3);
    expect(h.querySelector('.rank-list-row .rank-list-position')!.textContent).toBe('4');
  });
  it('tab kosong menampilkan status kosong', async () => {
    const h = mount(base());
    await flush();
    (h.querySelector('[data-lb-tab="b"]') as HTMLElement).click();
    await flush();
    expect(h.querySelector('.rank-list-empty')).not.toBeNull();
    expect(h.querySelector('[data-lb-tab="b"]')!.getAttribute('aria-selected')).toBe('true');
  });
  it('papan global gagal: kosong, tanpa cadangan lokal', async () => {
    const f = mount(base({ tabs: [{ key: 'a', label: 'A', fetch: async () => { throw new Error('x'); } }] }));
    await flush();
    expect(f.querySelector('.podium-first .podium-name')!.textContent).toBe('—');
  });
  it('nama berisi HTML di-escape', async () => {
    const h = mount(base({ tabs: [{ key: 'a', label: 'A', fetch: async () => [{ name: '<img src=x>', score: 1 }] }] }));
    await flush();
    expect(h.querySelector('.lb__body img')).toBeNull();
  });
});
