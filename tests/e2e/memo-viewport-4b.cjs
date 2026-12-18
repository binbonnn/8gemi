/* Audit viewport: lobi Memo dgn panel Profil terisi, modal daftar nama, lobi duel, modal gabung. Fake Firebase 4174. */
const { chromium } = require('playwright');
const URL = 'http://localhost:4174/';
const SIZES = [[320, 568], [375, 667], [768, 1024], [1024, 768], [1280, 800], [667, 375], [568, 320]];
const log = [], fails = [];
(async () => {
  const b = await chromium.launch();
  for (const [w, h] of SIZES) for (const f of [16, 24]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h } });
    await ctx.route(/googleapis|gstatic|firebase/, (r) => r.abort());
    const p = await ctx.newPage(); const errs = [];
    p.on('pageerror', (e) => errs.push(String(e)));
    await p.addInitScript((f) => { document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = f + 'px'; }); }, f);
    await p.goto(URL); await p.waitForSelector('.cards');
    await p.click('[data-profile].chip'); await p.waitForSelector('.modal input'); await p.fill('.modal input', 'Anto'); await p.click('.modal [data-i="1"]');
    await p.waitForFunction(() => document.querySelector('.chip')?.textContent.includes('Anto'));
    await p.click('a[data-go="memo"]'); await p.waitForSelector('[data-prof-register]');
    const shots = {};
    const audit = async (label) => {
      const r = await p.evaluate(() => {
        const de = document.documentElement; const vw = de.clientWidth;
        const out = [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && cs.position !== 'fixed' && !e.closest('.orbs') && (r.right > vw + 1 || r.left < -1) && !e.closest('.sr'); }).slice(0, 3).map((e) => e.tagName + '.' + e.className);
        const small = [...document.querySelectorAll('button,.btn,a.btn,input,[role=button]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && getComputedStyle(e).visibility !== 'hidden' && (r.height < 43.5 || r.width < 43.5) && !e.closest('.sr'); }).slice(0, 3).map((e) => (e.textContent || e.name || e.tagName).trim().slice(0, 20) + ':' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height));
        return { sx: de.scrollWidth - vw, out, small };
      });
      const bad = r.sx > 1 || r.out.length || r.small.length;
      (bad ? fails : log).push(`${bad ? 'FAIL' : 'OK  '} ${w}x${h} f${f} ${label} sx=${r.sx} out=${r.out} kecil=${r.small}`);
    };
    await audit('lobi-profil-kosong');
    await p.click('[data-prof-register]'); await p.waitForSelector('.modal input'); await audit('modal-daftar-nama');
    await p.fill('.modal input', 'Anto Memo'); await p.click('.modal [data-i="1"]'); await p.waitForSelector('[data-prof-name]');
    await audit('lobi-profil-terisi');
    await p.click('[data-duel-join]'); await p.waitForSelector('.modal input'); await audit('modal-gabung');
    await p.keyboard.press('Escape');
    await p.click('[data-duel-create]'); await p.waitForSelector('.code'); await audit('duel-menunggu');
    if (errs.length) fails.push(`FAIL ${w}x${h} f${f} error ${errs[0]}`);
    await ctx.close();
  }
  await b.close();
  console.log(log.length + ' OK'); if (fails.length) { console.log(fails.join('\n')); process.exit(1); } console.log('bad= 0 dari ' + log.length);
})();
