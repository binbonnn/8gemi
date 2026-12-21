/* Transisi papan peringkat: ganti tab tidak boleh mengosongkan papan / memunculkan teks loading (kedip). Port 4181. */
const { chromium } = require('playwright');
const URL = 'http://localhost:4181/';
const log = [], fails = [];
const ok = (n, c, x = '') => (c ? log : fails).push(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`);
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  for (const [rute, tabSel, nama] of [['multiply', '[data-count="20"]', 'G1'], ['kata', '[data-lb-tab]:not(.is-active)', 'G6'], ['refleks', '[data-lb-tab]:not(.is-active)', 'G5'], ['piksel', '[data-lb-tab]:not(.is-active)', 'G8']]) {
    await p.goto(URL + '#/' + rute); await p.reload(); await p.waitForSelector('.podium .podium-spot');
    await p.waitForTimeout(400);
    await p.evaluate(() => {
      const pod = document.querySelector('.podium'); window.__bad = { loading: 0, empty: 0, enter: 0 };
      new MutationObserver(() => {
        if (pod.querySelector('.leaderboard-loading')) window.__bad.loading++;
        if (!pod.querySelector('.podium-spot')) window.__bad.empty++;
        if (pod.classList.contains('lb-enter')) window.__bad.enter++;
      }).observe(pod, { childList: true, subtree: true, attributes: true });
    });
    await p.locator(tabSel).first().click(); await p.waitForTimeout(500);
    const r = await p.evaluate(() => window.__bad);
    ok(`${nama}: tanpa teks loading / papan kosong saat ganti tab`, r.loading === 0 && r.empty === 0, JSON.stringify(r));
    ok(`${nama}: fade-in dipicu`, r.enter > 0, JSON.stringify(r));
    ok(`${nama}: tidak ada sisa is-swapping`, (await p.locator('.is-swapping').count()) === 0);
  }
  ok('tanpa galat halaman', errs.length === 0, errs.join('|'));
  console.log(log.join('\n')); if (fails.length) { console.log(fails.join('\n')); process.exit(1); } console.log('SEMUA OK'); await b.close();
})();
