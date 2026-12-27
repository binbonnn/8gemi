// Audit layar laptop/monitor: tiap layar harus muat tanpa gulir, tanpa geser mendatar, tanpa elemen terpotong. Firebase palsu (port 4174).
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:4174/';
const OUT = process.env.OUT || '';
const SIZES = (process.env.SIZES || '1280x633,1366x657,1920x961,2560x1300').split(',').map((s) => s.split('x').map(Number));
let gagal = 0;
const ukur = () => {
  const d = document.documentElement, out = [];
  if (d.scrollHeight > innerHeight + 1) out.push('gulir-tegak ' + (d.scrollHeight - innerHeight));
  if (d.scrollWidth > innerWidth + 1) out.push('geser-datar ' + (d.scrollWidth - innerWidth));
  for (const e of document.querySelectorAll('.modal__panel, .modal-dialog, .modal-content, .modal-body, .game-shell, .hub, .view.active')) {
    if (!e.getClientRects().length) continue;
    if (e.scrollWidth > e.clientWidth + 2) out.push('terpotong-datar ' + e.className.split(' ')[0]);
    if (/modal/.test(e.className) && e.scrollHeight > e.clientHeight + 2 && getComputedStyle(e).overflowY !== 'visible') out.push('modal-bergulir ' + e.className.split(' ')[0]);
  }
  // Tombol yang tampil harus seluruhnya berada di dalam layar.
  const luar = [...document.querySelectorAll('button, a.card, input')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && getComputedStyle(e).visibility !== 'hidden' && (r.bottom > innerHeight + 1 || r.right > innerWidth + 1 || r.top < -1 || r.left < -1); });
  if (luar.length) out.push('tombol-di-luar ' + luar.length);
  return [...new Set(out)];
};
(async () => {
  const b = await chromium.launch();
  for (const [w, h] of SIZES) {
    const ctx = await b.newContext({ viewport: { width: w, height: h } });
    await ctx.route(/firebase|gstatic|googleapis/, (r) => r.abort());
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    const cek = async (n) => {
      await p.waitForTimeout(700);
      // Kasus terburuk: papan lobi berisi peringkat 4–7 (ditambahkan bila papan uji kosong).
      await p.evaluate(() => { const panel = document.querySelector('.qo[data-lobby-root] .leaderboard-panel, .view.active > .leaderboard-panel'); if (!panel || panel.querySelector('.rank-list-row')) return; const ul = panel.querySelector('.rank-list') || panel.appendChild(Object.assign(document.createElement('ol'), { className: 'rank-list' })); ul.innerHTML = ''; for (let i = 4; i <= 7; i++) ul.insertAdjacentHTML('beforeend', `<li class="rank-list-row"><span class="rank-list-position">${i}</span><span class="rank-list-avatar">🐸</span><span class="rank-list-name">pemain${i}</span><span class="rank-list-score">${i * 1000}</span></li>`); });
      const m = await p.evaluate(ukur); if (m.length) gagal++;
      console.log(`${m.length ? 'FAIL' : 'OK  '} ${w}x${h} ${n} ${m.join('; ')}`);
      if (OUT) await p.screenshot({ path: `${OUT}/${w}-${n}.png` });
    };
    const home = async (g) => { await p.goto(URL + 'kosong'); await p.goto(URL + (g ? '#/' + g : '')); await p.waitForSelector(g ? '[data-solo], [data-lobby-root]' : '.cards', { timeout: 8000 }); };
    const langkah = async (n, fn) => { try { await fn(); await cek(n); } catch (e) { gagal++; console.log(`FAIL ${w}x${h} ${n} GALAT ${e.message.split('\n')[0]}`); } };
    await p.goto(URL); await p.waitForSelector('.cards');
    // Papan terisi 7 pemain agar tinggi terburuk yang diukur.
    await p.evaluate(() => { const n = ['bintang', 'sakti', 'BABA', 'hsshs', 'opeh', 'rope', 'mpi']; n.forEach((name, i) => { localStorage.setItem('fakefs:kata_duel_wins/' + name, JSON.stringify({ name, avatar: '🐸', uid: 'u' + i, wins: 9 - i, updatedAt: 1 })); localStorage.setItem('fakefs:records_10/' + i, JSON.stringify({ name, avatar: '🐸', time: 12 + i, mistakes: 0 })); }); });
    await p.click('[data-profile].chip'); await p.fill('.modal input[name="name"]', 'Penguji'); await p.fill('.modal input[name="password"]', 'rahasia1'); await p.fill('.modal input[name="password2"]', 'rahasia1'); await p.click('.modal [data-i="1"]'); await p.waitForTimeout(1500);
    await home(''); await p.waitForTimeout(800); await cek('hub');
    await langkah('profil', async () => { await p.click('[data-profile].chip'); await p.waitForSelector('[data-switch]'); });
    for (const g of ['multiply', 'knowledge', 'advmath', 'memo', 'refleks', 'kata', 'susun', 'piksel']) await langkah('lobi-' + g, () => home(g));
    for (const [g, n] of [['multiply', '10'], ['knowledge', null], ['advmath', '10']]) {
      await langkah('pilih-' + g, async () => { await home(g); await p.click('[data-solo]'); await p.waitForTimeout(400); });
      await langkah('main-' + g, async () => { if (await p.locator('[data-pick]').count()) await p.click('[data-pick="10"]'); await p.waitForTimeout(5200); });
    }
    await langkah('pilih-memo', async () => { await home('memo'); await p.click('[data-lobby="solo"]'); });
    await langkah('main-memo', async () => { await p.click('[data-mode="snapshot"]'); await p.click('[data-diff="normal"]'); await p.click('[data-rounds="5"]'); await p.click('[data-start="standard"]'); await p.waitForSelector('.memo-stage'); await p.waitForTimeout(4500); });
    for (const g of ['refleks', 'kata', 'susun', 'piksel']) {
      await langkah('pilih-' + g, async () => { await home(g); await p.click('[data-lobby="solo"]'); await p.waitForTimeout(400); });
      await langkah('main-' + g, async () => {
        if (g === 'piksel') { await p.click('[data-pk="drive"]'); await p.waitForSelector('[data-apx-canvas]'); }
        for (let i = 0; g !== 'piksel' && i < 4; i++) {
          const btn = p.locator('.lobby-sheet button:visible:not([data-dismiss]):not(.btn-close), [data-rf="mulai"]:visible, [data-su="mulai"]:visible').first();
          if (!(await btn.count())) break;
          await btn.click(); await p.waitForTimeout(700);
        }
        await p.waitForTimeout(4500);
      });
    }
    if (errs.length) { gagal++; console.log('FAIL galat skrip', errs.join(' | ')); }
    await ctx.close();
  }
  await b.close();
  console.log(gagal ? `GAGAL ${gagal}` : 'LULUS'); process.exit(gagal ? 1 : 0);
})().catch((e) => { console.log('GALAT SKRIP', e.message); process.exit(1); });
