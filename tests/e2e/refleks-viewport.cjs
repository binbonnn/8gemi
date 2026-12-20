/* Audit viewport Duel Refleks (fake Firebase 4174): overflow horizontal + target sentuh <44px. */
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
    await p.click('[data-profile].chip'); await p.waitForSelector('.modal input'); await p.fill('.modal input', 'Rina'); await p.click('.modal [data-yes], .modal [data-i="1"]');
    await p.waitForFunction(() => document.querySelector('.chip')?.textContent.includes('Rina'));
    const audit = async (label) => {
      const r = await p.evaluate(() => {
        const de = document.documentElement; const vw = de.clientWidth;
        const out = [...document.querySelectorAll('body *')].filter((e) => { if (e.closest('.confetti-piece,.countdown-number') || /confetti-piece|countdown-number/.test(e.className)) return false; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && cs.position !== 'fixed' && !e.closest('.orbs') && !e.closest('.rf-arena') && (r.right > vw + 1 || r.left < -1); }).slice(0, 3).map((e) => e.className || e.tagName);
        const small = [...document.querySelectorAll('button,.btn,a.btn,input,[role=button]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && getComputedStyle(e).visibility !== 'hidden' && (r.height < 43.5 || r.width < 43.5); }).slice(0, 3).map((e) => e.className || e.tagName);
        const arena = document.querySelector('.rf-arena'); const ar = arena && arena.getBoundingClientRect();
        const clipped = ar ? ar.right > vw + 1 || ar.left < -1 : false;
        return { sx: de.scrollWidth - vw, out, small, clipped };
      });
      const bad = r.sx > 1 || r.out.length || r.small.length || r.clipped;
      (bad ? fails : log).push(`${bad ? 'FAIL' : 'OK  '} ${w}x${h} f${f} ${label} sx=${r.sx} out=${r.out} kecil=${r.small} arenaLuar=${r.clipped}`);
    };
    await p.click('a[data-go="refleks"]'); await p.waitForSelector('[data-lobby-root]'); await audit('beranda');
    await p.click('[data-lobby="solo"]'); await audit('lembar solo'); await p.click('[data-rf-n="8"]'); await p.waitForSelector('[data-rf-arena]'); await audit('soal-tunggu');
    await p.waitForSelector('[data-rf-target], .rf-box.is-lit, .rf-arena--go, .rf-shape, .rf-signal-mark', { timeout: 8000 }).catch(() => {});
    await p.waitForTimeout(250); await audit('soal-stimulus');
    await p.locator('[data-rf-arena]').click().catch(() => {}); await p.waitForSelector('[data-rf-next]', { timeout: 5000 }).catch(() => {}); await audit('soal-hasil');
    await p.evaluate(() => document.querySelector('[data-exit]')?.click()); await p.waitForSelector('.modal'); await p.click('.modal [data-yes], .modal [data-i="1"]'); await p.waitForSelector('[data-lobby-root]');
    await p.click('[data-lobby="help"]'); await audit('lembar bantuan'); await p.keyboard.press('Escape');
    await p.click('details.lobby__rules summary'); await p.click('details.lobby__rules summary'); await audit('rules terbuka'); await p.click('details.lobby__rules summary');
    await p.click('[data-lobby="duel"]'); await audit('lembar duel'); await p.click('[data-lobby="create"]'); await audit('buat room'); await p.keyboard.press('Escape');
    await p.click('[data-lobby="duel"]'); await p.click('[data-lobby="join"]'); await audit('gabung room'); await p.keyboard.press('Escape');
    await p.click('[data-lb-mode="duel"]'); await audit('papan duel'); await p.click('[data-lb-mode="solo"]');
    await p.click('[data-lobby="duel"]'); await p.click('[data-lobby="create"]'); await p.click('[data-rf-buat="8"]'); await p.waitForSelector('#duelRoomCodeDisplay'); await audit('duel-lobi');
    if (errs.length) fails.push(`FAIL ${w}x${h} f${f} error ${errs[0]}`);
    await ctx.close();
  }
  await b.close();
  console.log(log.length + ' OK'); if (fails.length) { console.log(fails.join('\n')); process.exit(1); } console.log('bad= 0 dari ' + log.length);
})();
