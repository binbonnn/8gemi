/* Semua lobi: kalimat penentu peringkat paling atas di aturan, tebal, warna utama (build Firebase-palsu, 4174). */
const { chromium } = require('playwright');
const SHOT = process.env.SHOT_DIR;
let gagal = 0; const ok = (n, c, x = '') => { if (!c) gagal++; console.log(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`); };
(async () => {
  const b = await chromium.launch();
  for (const [w, font] of [[320, 16], [375, 24], [1280, 16]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: 760 } });
    await ctx.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
    await p.goto('http://localhost:4174/'); await p.waitForSelector('.cards');
    const ids = await p.locator('a.card[data-go]').evaluateAll((a) => a.map((x) => x.dataset.go));
    for (const id of ids) {
      await p.goto('http://localhost:4174/'); await p.waitForSelector('.cards');
      if (font !== 16) await p.addStyleTag({ content: `html{font-size:${font}px}` });
      await p.click(`a.card[data-go="${id}"]`); await p.waitForSelector('.score-rules-goal', { timeout: 6000 }).catch(() => {});
      const r = await p.evaluate(() => {
        const g = document.querySelector('.score-rules-goal'); if (!g) return null;
        const probe = document.createElement('i'); probe.style.color = 'var(--primary)'; document.body.appendChild(probe); const c = getComputedStyle(probe).color; probe.remove();
        return { teks: g.textContent, atas: g.previousElementSibling?.tagName === 'SUMMARY', tebal: +getComputedStyle(g).fontWeight >= 700, warna: getComputedStyle(g).color === c, theme: document.documentElement.dataset.theme, over: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 };
      });
      ok(`${w}/${font} ${id}`, !!r && r.atas && r.tebal && r.warna && !r.over, r ? `${r.theme} ${r.teks}` : 'tidak ada');
      if (SHOT && w === 375) { await p.locator('.score-rules').first().screenshot({ path: `${SHOT}/goal-${id}.png` }); }
    }
    ok(`${w}/${font} 8 game, tanpa galat`, ids.length === 8 && !errs.length, ids.join(',') + errs.join('|'));
    await ctx.close();
  }
  console.log(gagal + ' FAIL'); await b.close(); process.exit(gagal ? 1 : 0);
})();
