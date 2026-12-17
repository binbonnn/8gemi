/* Audit single-screen: layar bermain tiap game tidak boleh perlu scroll (vertikal/horizontal). Build sederhana Firebase-palsu, port 4181. */
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:4181/';
const SIZES = [[360, 640], [375, 667], [390, 844], [412, 915], [768, 1024], [1280, 800], [667, 375], [568, 320]];
const FONTS = (process.env.FONTS || '16').split(',').map(Number);
const log = [], fails = [];
(async () => {
  const b = await chromium.launch();
  for (const f of FONTS) for (const [w, h] of SIZES) {
    const ctx = await b.newContext({ viewport: { width: w, height: h } });
    await ctx.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
    await ctx.addInitScript((f) => { document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = f + 'px'; }); }, f);
    const p = await ctx.newPage(); await p.clock.install();
    const open = async (id) => { await p.goto(URL + '#/' + id); await p.reload(); await p.waitForTimeout(250); };
    const quiz = async (id) => { await open(id); await p.click('[data-solo]'); if (id !== 'knowledge') await p.click('[data-pick="10"]'); for (let i = 0; i < 14 && !(await p.locator('.keypad-btn:not([disabled]), .advmath-option-btn:not([disabled]), .knowledge-option-btn:not([disabled])').count()); i++) { await p.clock.runFor(700); await p.waitForTimeout(120); } };
    const measure = async (name) => {
      await p.clock.runFor(900);
      const m = await p.evaluate(() => {
        const d = document.documentElement; const vh = innerHeight, vw = innerWidth;
        const off = [...document.querySelectorAll('main button, main canvas, main input, main [data-score], main .ka-tile')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.bottom > vh + 1 || r.right > vw + 1 || r.left < -1); }).length;
        return { sy: d.scrollHeight - vh, sx: d.scrollWidth - vw, off };
      });
      const ok = m.sy <= 1 && m.sx <= 1 && m.off === 0;
      (ok ? log : fails).push(`${ok ? 'OK  ' : 'FAIL'} ${w}x${h} f${f} ${name} sy=${m.sy} sx=${m.sx} offscreen=${m.off}`);
    };
    try {
      await quiz('multiply'); await measure('G1 main');
      await quiz('knowledge'); await measure('G2 main');
      await quiz('advmath'); await measure('G3 main');
      await open('memo'); await p.click('[data-start="practice"]'); await measure('Memo solo');
      await open('refleks'); await p.click('[data-rf-mode="uji"]'); await p.locator('[data-rf-type]').first().click(); await measure('Refleks solo');
      await open('kata'); await p.click('[data-ka="latihan"]'); await measure('Kata solo');
      await open('susun'); await p.click('[data-v="bebas"]'); await p.clock.runFor(3500); await measure('Susun solo');
      await open('piksel'); await p.click('[data-pk="drive"]'); await p.click('[data-pk="rotate-dismiss"]').catch(() => {}); await measure('Piksel balap');
    } catch (e) { fails.push(`FAIL ${w}x${h} f${f} galat skrip: ${String(e).split('\n')[0]}`); }
    await ctx.close();
  }
  await b.close();
  console.log(log.length + ' OK'); if (fails.length) { console.log(fails.join('\n')); process.exit(1); } console.log('semua layar tunggal');
})();
