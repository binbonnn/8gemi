/* Audit viewport Tebak Kata (fake Firebase 4174): overflow horizontal + target sentuh <44px.
   Tombol keyboard virtual: hanya tinggi yang diaudit (10 tombol per baris tidak mungkin 44px lebar di 320px). */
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
    await p.click('[data-profile].chip'); await p.waitForSelector('.modal input'); await p.fill('.modal input', 'Rina'); await p.click('.modal [data-i="1"]');
    await p.waitForFunction(() => document.querySelector('.chip')?.textContent.includes('Rina'));
    const audit = async (label) => {
      const r = await p.evaluate(() => {
        const de = document.documentElement, vw = de.clientWidth;
        const out = [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && cs.position !== 'fixed' && !e.closest('.orbs') && (r.right > vw + 1 || r.left < -1); }).slice(0, 3).map((e) => e.className || e.tagName);
        const small = [...document.querySelectorAll('button,.btn,a.btn,input,[role=button]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && getComputedStyle(e).visibility !== 'hidden' && (r.height < 43.5 || (!e.classList.contains('ka-key') && r.width < 43.5)); }).slice(0, 3).map((e) => e.className || e.tagName);
        return { sx: de.scrollWidth - vw, out, small };
      });
      const bad = r.sx > 1 || r.out.length || r.small.length;
      (bad ? fails : log).push(`${bad ? 'FAIL' : 'OK  '} ${w}x${h} f${f} ${label} sx=${r.sx} out=${r.out} kecil=${r.small}`);
    };
    const back = async () => { await p.evaluate(() => document.querySelector('[data-exit]')?.click()); if (await p.locator('.modal').count()) { await p.click('.modal [data-i="1"]'); } await p.waitForSelector('.cards'); await p.click('a[data-go="kata"]'); await p.waitForSelector('[data-lobby-root]'); };
    await p.click('a[data-go="kata"]'); await p.waitForSelector('[data-lobby-root]'); await audit('beranda');
    await p.click('[data-ka="latihan"]'); await p.waitForSelector('.ka-board');
    await p.keyboard.type('abadi'); await p.keyboard.press('Enter'); await p.waitForTimeout(300); await p.keyboard.type('abc'); await audit('latihan-main');
    await back();
    await p.click('[data-lobby="solo"]'); await audit('lembar solo'); await p.keyboard.press('Escape'); await p.click('[data-lobby="settings"]'); await audit('lembar setting'); await p.keyboard.press('Escape');
    await p.click('[data-ka="ekspedisi"]'); await p.waitForSelector('.ka-board'); await audit('ekspedisi-main');
    await back();
    await p.click('[data-ka="sandi"]'); await p.waitForSelector('[data-ka="buat-room"]'); await audit('duel-pilih');
    await p.click('[data-ka="buat-room"]'); await p.waitForSelector('.ka-code'); await audit('duel-lobi');
    if (errs.length) fails.push(`FAIL ${w}x${h} f${f} error ${errs[0]}`);
    await ctx.close();
  }
  await b.close();
  console.log(log.length + ' OK'); if (fails.length) { console.log(fails.join('\n')); process.exit(1); } console.log('bad= 0 dari ' + log.length);
})();
