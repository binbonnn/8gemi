/* Viewport G1–G3 (gelap): tanpa scroll horizontal, tombol ≥ 44px, dashboard + layar main + modal, font 16/24px. Port 4181. */
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:4181/';
const SIZES = [[320, 640], [375, 667], [768, 1024], [1024, 768], [1280, 800], [667, 375]];
const log = [], fails = [];
(async () => {
  const b = await chromium.launch();
  for (const f of [16, 24]) for (const [w, h] of SIZES) {
    const ctx = await b.newContext({ viewport: { width: w, height: h } });
    await ctx.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
    await ctx.addInitScript((f) => { document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = f + 'px'; }); }, f);
    const p = await ctx.newPage(); await p.clock.install();
    const chk = async (n) => {
      await p.clock.runFor(700);
      const m = await p.evaluate(() => {
        const d = document.documentElement;
        const small = [...document.querySelectorAll('.qo button:not([disabled]), .qo input')].filter((e) => { const r = e.getBoundingClientRect(); const z = parseFloat(getComputedStyle(e).zoom) || 1; return r.width > 0 && r.height > 0 && (r.height / 1 < 43 || r.width < 43) && !e.closest('[hidden]') && getComputedStyle(e).visibility !== 'hidden' && !e.classList.contains('leaderboard-tab') && !e.classList.contains('avatar-option') ; }).map((e) => e.className || e.id).slice(0, 4);
        return { sx: d.scrollWidth - innerWidth, small };
      });
      const okk = m.sx <= 1 && m.small.length === 0;
      (okk ? log : fails).push(`${okk ? 'OK  ' : 'FAIL'} ${w}x${h} f${f} ${n} sx=${m.sx} kecil=${m.small.join(',')}`);
    };
    try {
      for (const id of ['multiply', 'knowledge', 'advmath']) {
        await p.goto(URL + '#/' + id); await p.reload(); await p.waitForSelector('[data-solo]'); await p.waitForTimeout(250); await chk(id + ' dashboard');
        await p.click('[data-help]'); await p.waitForSelector('.help-list'); await chk(id + ' bantuan'); await p.keyboard.press('Escape');
        await p.click('[data-solo]'); if (id !== 'knowledge') { await p.waitForSelector('[data-pick]'); await chk(id + ' pilih jumlah'); await p.click('[data-pick="10"]'); }
        await p.waitForTimeout(300); await p.clock.runFor(4500); await p.waitForTimeout(150); await chk(id + ' main');
      }
    } catch (e) { fails.push(`FAIL ${w}x${h} f${f} galat skrip: ${String(e).split('\n')[0]}`); }
    await ctx.close();
  }
  await b.close();
  console.log(log.length + ' OK'); if (fails.length) { console.log(fails.join('\n')); process.exit(1); } console.log('semua lulus');
})();
