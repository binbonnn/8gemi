/* Audit viewport Piksel Prix (fake Firebase 4174): overflow horizontal + target sentuh <44px.
   */
const { chromium } = require('playwright');
const URL = 'http://localhost:4174/';
const SIZES = [[320, 568], [375, 667], [768, 1024], [1024, 768], [1280, 800], [667, 375], [568, 320]];
const log = [], fails = [];
(async () => {
  const b = await chromium.launch();
  for (const [w, h] of SIZES) for (const f of [16, 24]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h } });
    await ctx.route(/googleapis|gstatic|firebase/, (r) => r.abort());
    const p = await ctx.newPage(); const errs = []; await p.clock.install();
    p.on('pageerror', (e) => errs.push(String(e)));
    await p.addInitScript((f) => { document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = f + 'px'; }); }, f);
    await p.goto(URL); await p.waitForSelector('.cards');
    const audit = async (label) => {
      const r = await p.evaluate(() => {
        const de = document.documentElement, vw = de.clientWidth;
        const out = [...document.querySelectorAll('body *')].filter((e) => { if (e.closest('.confetti-piece,.countdown-number') || /confetti-piece|countdown-number/.test(e.className)) return false; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && cs.position !== 'fixed' && !e.closest('.orbs') && (r.right > vw + 1 || r.left < -1); }).slice(0, 3).map((e) => e.className || e.tagName);
        const small = [...document.querySelectorAll('button,.btn,a.btn,input,[role=button]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && getComputedStyle(e).visibility !== 'hidden' && (r.height < 43.5 || r.width < 43.5); }).slice(0, 3).map((e) => e.className || e.tagName);
        return { sx: de.scrollWidth - vw, out, small };
      });
      const bad = r.sx > 1 || r.out.length || r.small.length;
      (bad ? fails : log).push(`${bad ? 'FAIL' : 'OK  '} ${w}x${h} f${f} ${label} sx=${r.sx} out=${r.out} kecil=${r.small}`);
    };
    await p.click('a[data-go="piksel"]'); await p.waitForSelector('[data-lobby-root]'); await audit('home');
    await p.click('[data-pk="drive"]'); await p.waitForSelector('[data-pk-canvas]'); await p.waitForTimeout(300);
    const rot = await p.evaluate(() => getComputedStyle(document.querySelector('[data-pk-rotate]')).display !== 'none');
    const portrait = h > w && w <= 900;
    (rot === portrait ? log : fails).push(`${rot === portrait ? 'OK  ' : 'FAIL'} ${w}x${h} f${f} overlay landscape tampil=${rot} (portrait=${portrait})`);
    if (rot) { await audit('overlay-rotate'); await p.click('[data-pk="rotate-dismiss"]'); }
    await p.clock.runFor(1500); await audit('drive');
    const geo = await p.evaluate(() => { const st = document.querySelector('[data-pk-stage]').getBoundingClientRect(); const c = document.querySelector('[data-pk-canvas]').getBoundingClientRect(); return { sw: st.width, sh: st.height, cw: c.width, ch: c.height, ratio: st.width / st.height, vh: innerHeight, top: st.top, bottom: st.bottom, left: st.left, right: st.right, vw: innerWidth }; });
    const geoOk = Math.abs(geo.ratio - 16 / 9) < 0.02 && Math.abs(geo.cw - geo.sw) < 2.5 && Math.abs(geo.ch - geo.sh) < 2.5 && geo.left >= -1 && geo.right <= geo.vw + 1;
    (geoOk ? log : fails).push(`${geoOk ? 'OK  ' : 'FAIL'} ${w}x${h} f${f} stage 16:9 pas ${JSON.stringify(geo)}`);
    await p.keyboard.press('F2'); await p.waitForTimeout(100); await audit('debug-F2');
    const inner = await p.evaluate(() => { const r = document.querySelector('.pk-debug__inner').getBoundingClientRect(); return r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1 && r.left >= -1; });
    (inner ? log : fails).push(`${inner ? 'OK  ' : 'FAIL'} ${w}x${h} f${f} panel F2 di dalam layar`);
    await p.keyboard.press('Escape');
    await p.keyboard.press('KeyP'); await p.click('[data-pk="selesai"]'); await p.waitForSelector('.modal .end-game-stat'); await audit('hasil');
    await p.click('.modal [data-dash]'); await p.click('[data-pk="latihan"]'); await p.waitForSelector('[data-pk-canvas]'); await audit('latihan');
    if (errs.length) fails.push(`FAIL ${w}x${h} f${f} error ${errs[0]}`);
    await ctx.close();
  }
  await b.close();
  console.log(log.length + ' OK'); if (fails.length) { console.log(fails.join('\n')); process.exit(1); } console.log('bad= 0 dari ' + log.length);
})();
