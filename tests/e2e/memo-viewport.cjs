/* Audit tata letak Memo: 7 ukuran layar × font 16px & 24px, semua mode, tahap brief/observe/recall.
   Cek: tidak ada scroll horizontal, target sentuh >= 44px (elemen aktif & terlihat). */
const { chromium } = require('playwright');
const VPS = [[320, 568], [375, 667], [768, 1024], [1024, 768], [1280, 800], [667, 375], [844, 390]];
const MODES = ['snapshot', 'sequence', 'glitch', 'copycat', 'echo', 'mindtrap'];
const out = []; let bad = 0; let shots = 0;
async function audit(p, label) {
  const r = await p.evaluate(() => {
    const over = document.documentElement.scrollWidth - innerWidth;
    const small = [...document.querySelectorAll('button,a[href],input,[role=button]')].filter((e) => { const b = e.getBoundingClientRect(); const cs = getComputedStyle(e); return b.width > 0 && cs.visibility !== 'hidden' && !e.closest('[aria-hidden=true]') && !e.disabled && (b.height < 43.5 || b.width < 43.5); })
      .map((e) => `${e.tagName}.${(e.className || '').toString().split(' ')[0]}[${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}]`);
    const clipped = [...document.querySelectorAll('.memo-stage *')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.right > innerWidth + 1; }).map((e) => e.tagName + '.' + String(e.className).split(' ')[0]).slice(0, 3);
    return { over, small, clipped };
  });
  const flag = r.over > 1 || r.small.length || r.clipped.length;
  if (flag) bad++;
  out.push(`${flag ? 'FAIL' : 'OK  '} ${label} overflowX=${r.over} kecil=${r.small.slice(0, 4).join(',')} terpotong=${r.clipped.join(',')}`);
}
async function run(b, w, h, fontPct) {
  const ctx = await b.newContext({ viewport: { width: w, height: h } });
  await ctx.route(/firebase|gstatic|googleapis/, (r) => r.abort());
  const p = await ctx.newPage();
  await p.goto('http://localhost:4173/'); await p.waitForSelector('.cards');
  if (fontPct !== 100) await p.addStyleTag({ content: `html{font-size:${fontPct}%}` });
  const L = `${w}x${h} f${fontPct}`;
  await audit(p, `${L} hub`);
  await p.click('a[data-go="memo"]'); await p.waitForSelector('[data-start="practice"]'); await audit(p, `${L} lobi`);
  if (w === 375 && fontPct === 100) await p.screenshot({ path: '/tmp/m_lobi.png', fullPage: true });
  for (const m of MODES) {
    await p.click(`[data-mode="${m}"]`);
    await p.click('[data-start="practice"]'); await p.waitForSelector('.memo-stage.is-brief'); await audit(p, `${L} ${m} brief`);
    await p.waitForSelector('.memo-stage.is-observe', { timeout: 8000 }); await p.waitForTimeout(700); await audit(p, `${L} ${m} observe`);
    if (w === 375 && fontPct === 100) await p.screenshot({ path: `/tmp/m_${m}_obs.png` });
    await p.waitForSelector('.memo-stage.is-recall, [data-mini]', { timeout: 30000 });
    if (await p.locator('.memo-stage.is-recall').count()) {
      await audit(p, `${L} ${m} recall`);
      if (w === 375 && fontPct === 100) await p.screenshot({ path: `/tmp/m_${m}_rec.png` });
    }
    await p.click('[data-exit]'); await p.waitForSelector('.modal'); await p.click('.modal [data-i="1"]'); await p.waitForSelector('.cards');
    await p.click('a[data-go="memo"]'); await p.waitForSelector('[data-start="practice"]');
  }
  await ctx.close();
}
(async () => {
  const b = await chromium.launch();
  const jobs = [];
  for (const f of [100, 150]) for (const [w, h] of VPS) jobs.push(run(b, w, h, f));
  const res = await Promise.allSettled(jobs);
  res.forEach((r, i) => { if (r.status === 'rejected') { bad++; out.push('CRASH job ' + i + ' ' + String(r.reason).slice(0, 200)); } });
  await b.close(); console.log(out.join('\n')); console.log('bad=', bad, 'dari', out.length);
  process.exit(bad ? 1 : 0);
})();
