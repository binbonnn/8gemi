const { chromium } = require('playwright');
const VPS = [[320,568],[375,667],[768,1024],[1024,768],[1280,800],[667,375],[844,390]];
const out = []; let bad = 0;
async function audit(p, label) {
  const r = await p.evaluate(() => {
    const over = document.documentElement.scrollWidth - innerWidth;
    const small = [...document.querySelectorAll('button,a[href],input,[role=button]')].filter(e => { const b = e.getBoundingClientRect(); const cs = getComputedStyle(e); return b.width > 0 && cs.visibility !== 'hidden' && !e.closest('[aria-hidden=true]') && !e.disabled && (b.height < 43.5 || b.width < 43.5); })
      .map(e => `${e.tagName}.${(e.className||'').toString().split(' ')[0]}[${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}]`);
    return { over, small };
  });
  const flag = r.over > 1 || r.small.length;
  if (flag) bad++;
  out.push(`${flag ? 'FAIL' : 'OK  '} ${label} overflowX=${r.over} kecil=${r.small.slice(0,4).join(',')}`);
}
(async () => {
  const b = await chromium.launch();
  for (const fontPct of [100, 150]) for (const [w, h] of VPS) {
    const ctx = await b.newContext({ viewport: { width: w, height: h } });
    await ctx.route(/firebase|gstatic|googleapis/, r => r.abort());
    const p = await ctx.newPage();
    await p.goto('http://localhost:4173/'); await p.waitForSelector('.cards');
    if (fontPct !== 100) await p.addStyleTag({ content: `html{font-size:${fontPct}%}` });
    const L = `${w}x${h} f${fontPct}`;
    await audit(p, `${L} hub`);
    await p.click('a[data-go="multiply"]'); await p.waitForSelector('[data-start]'); await audit(p, `${L} G1 dash`);
    await p.click('[data-start]'); await p.waitForSelector('.countdown'); await p.keyboard.press('Enter'); await p.waitForSelector('.keypad');
    await audit(p, `${L} G1 play`);
    if (fontPct === 100 && w === 375) await p.screenshot({ path: '/tmp/s_g1.png' });
    await p.click('[data-exit]'); await p.click('.modal [data-i="1"]'); await p.waitForSelector('.cards');
    await p.click('a[data-go="advmath"]'); await p.waitForSelector('[data-start]'); await p.click('[data-start]');
    await p.waitForSelector('.countdown'); await p.keyboard.press('Enter'); await p.waitForSelector('[data-opt]'); await audit(p, `${L} G3 play`);
    if (fontPct === 100 && w === 375) await p.screenshot({ path: '/tmp/s_g3.png' });
    await p.click('[data-exit]'); await p.click('.modal [data-i="1"]'); await p.waitForSelector('.cards');
    await p.click('a[data-go="knowledge"]'); await p.waitForSelector('[data-start]'); await p.click('[data-start]');
    await p.waitForSelector('.countdown'); await p.keyboard.press('Enter'); await p.waitForSelector('[data-opt]'); await audit(p, `${L} G2 play`);
    if (fontPct === 100 && w === 375) await p.screenshot({ path: '/tmp/s_g2.png' });
    if (fontPct === 100 && w === 375) { await p.click('[data-exit]'); await p.click('.modal [data-i="1"]'); await p.waitForSelector('.cards'); await p.screenshot({ path: '/tmp/s_hub.png' }); }
    await ctx.close();
  }
  await b.close(); console.log(out.join('\n')); console.log('bad=', bad);
})().catch(e => { console.log(out.join('\n')); console.log('CRASH', e.message.slice(0,300)); });
