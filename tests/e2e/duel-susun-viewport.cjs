/* Audit viewport duel Susun (fake Firebase 4174): overflow horizontal + target sentuh <44px, dua tab. */
const { chromium } = require('playwright');
const C = require('./.score.cjs');
const W = require('../../src/games/susun/words.json');
const D = C.buildDict(W);
const URL = 'http://localhost:4174/';
const SIZES = [[320, 568], [375, 667], [768, 1024], [1024, 768], [1280, 800], [667, 375], [568, 320]];
const log = [], fails = [];
const rack = (p) => p.$$eval('.su-tile', (t) => t.map((x) => x.firstChild.textContent.trim().toLowerCase()));
const AUD = () => {
  const de = document.documentElement, vw = de.clientWidth;
  const out = [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && cs.position !== 'fixed' && !e.closest('.orbs') && (r.right > vw + 1 || r.left < -1); }).slice(0, 3).map((e) => e.className || e.tagName);
  const small = [...document.querySelectorAll('button,.btn,a.btn,input,[role=button]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && getComputedStyle(e).visibility !== 'hidden' && (r.height < 43.5 || r.width < 43.5); }).slice(0, 3).map((e) => e.className || e.tagName);
  return { sx: de.scrollWidth - vw, out, small };
};
(async () => {
  const b = await chromium.launch();
  for (const [w, h] of SIZES) for (const f of [16, 24]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h } });
    await ctx.route(/googleapis|gstatic|firebase/, (r) => r.abort());
    const A = await ctx.newPage(), B = await ctx.newPage(); const errs = [];
    for (const p of [A, B]) {
      p.on('pageerror', (e) => errs.push(String(e))); await p.clock.install();
      await p.addInitScript((f) => { document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = f + 'px'; }); }, f);
      await p.goto(URL); await p.waitForSelector('.cards');
    }
    for (const [p, n] of [[A, 'Anto'], [B, 'Budi']]) { await p.click('[data-profile].chip'); await p.waitForSelector('.modal input'); await p.fill('.modal input', n); await p.click('.modal [data-yes], .modal [data-i="1"]'); await p.waitForFunction((n) => document.querySelector('.chip')?.textContent.includes(n), n); }
    const audit = async (p, label) => { await p.waitForTimeout(500); const r = await p.evaluate(AUD); const bad = r.sx > 1 || r.out.length || r.small.length; (bad ? fails : log).push(`${bad ? 'FAIL' : 'OK  '} ${w}x${h} f${f} ${label} sx=${r.sx} out=${r.out} kecil=${r.small}`); };
    const go = async (mode) => { for (const p of [A, B]) { await p.click('a[data-go="susun"]'); await p.waitForSelector('[data-v="' + mode + '"]'); await p.click('[data-v="' + mode + '"]'); await p.waitForSelector('[data-su="net-buat"]'); } };
    const lobby = async (aud) => {
      await A.click('[data-su="net-buat"]'); await A.waitForSelector('.su-code'); const code = (await A.locator('.su-code').innerText()).trim();
      if (aud) await audit(A, 'lobi-tuan-rumah');
      await B.fill('#suKode', code); await B.click('[data-su="net-gabung"]');
      await A.waitForFunction(() => !!document.querySelector('[data-su="net-siap"]:not([disabled])'), null, { timeout: 8000 });
      await A.click('[data-su="net-siap"]'); await B.waitForSelector('[data-su="net-siap"]:not([disabled])'); await B.click('[data-su="net-siap"]');
      await A.waitForSelector('.su-board', { timeout: 10000 }); await B.waitForSelector('.su-board', { timeout: 10000 });
    };
    const ff = async (ms) => { await A.clock.fastForward(ms); await B.clock.fastForward(ms); };
    const home = async () => { for (const p of [A, B]) { await p.click('[data-su="home"]'); await p.waitForSelector('[data-v="bebas"]'); await p.click('[data-exit]'); await p.waitForSelector('.cards'); } };
    await go('race'); await audit(A, 'race-pilih'); await lobby(true);
    const r = await rack(A), v = C.subwordsOf(D, r).filter((x) => x.length >= 4);
    await A.waitForTimeout(1100);
    await A.keyboard.type(v[0]); await A.keyboard.press('Enter'); await A.keyboard.type('xyz'); await A.keyboard.press('Enter');
    await B.keyboard.type(v[0]); await B.keyboard.press('Enter');
    await audit(A, 'race-main'); await audit(B, 'race-main-tamu');
    await ff(95000);
    for (const p of [A, B]) await p.waitForFunction(() => /Pembeberan/.test(document.querySelector('.su-result .kicker')?.textContent || ''), null, { timeout: 15000 });
    await audit(A, 'race-beber'); await audit(B, 'race-beber-tamu');
    for (let k = 1; k <= 3; k++) {
      if (k > 1) { for (const p of [A, B]) await p.waitForFunction((k) => new RegExp('ronde ' + k + ' dari 3').test(document.body.innerText), k, { timeout: 10000 }); await ff(95000); for (const p of [A, B]) await p.waitForFunction((k) => new RegExp('ronde ' + k).test(document.querySelector('.su-result .kicker')?.textContent || ''), k, { timeout: 15000 }); }
      await A.click('[data-su="net-lanjut"]');
    }
    for (const p of [A, B]) await p.waitForFunction(() => /Race selesai/.test(document.querySelector('.su-result .kicker')?.textContent || ''), null, { timeout: 10000 });
    await audit(A, 'race-final');
    await home(); await go('coop'); await lobby(false);
    await A.waitForTimeout(1100);
    await A.keyboard.type(v[0] ?? 'aku'); await A.keyboard.press('Enter');
    await audit(A, 'coop-main'); await audit(B, 'coop-main-tamu');
    await ff(125000);
    for (const p of [A, B]) await p.waitForFunction(() => /Co-op selesai/.test(document.querySelector('.su-result .kicker')?.textContent || ''), null, { timeout: 15000 });
    await audit(A, 'coop-hasil');
    if (errs.length) fails.push(`FAIL ${w}x${h} f${f} error ${errs[0]}`);
    await ctx.close();
  }
  await b.close();
  console.log(log.length + ' OK'); if (fails.length) { console.log(fails.join('\n')); process.exit(1); } console.log('bad= 0 dari ' + log.length);
})().catch((e) => { console.log(log.length + ' OK sebelum crash'); console.log(fails.join('\n')); console.error('CRASH', e.message.slice(0, 500)); process.exit(2); });
