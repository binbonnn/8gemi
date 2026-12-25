/* Katakunci: skor+waktu langsung, peringatan tidak menutupi keyboard, papan urut skor lalu waktu (build Firebase-palsu, 4174). */
const { chromium } = require('playwright');
const URL = 'http://localhost:4174/';
const SHOT = process.env.SHOT_DIR;
let gagal = 0; const ok = (n, c, x = '') => { if (!c) gagal++; console.log(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`); };
(async () => {
  const b = await chromium.launch();
  for (const [w, h, font] of [[320, 568, 16], [375, 667, 16], [375, 667, 24], [667, 375, 16], [768, 1024, 16], [1280, 800, 16]]) {
    const tag = `${w}x${h}/${font}`;
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await ctx.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
    await p.addInitScript(() => {
      const put = (id, name, score, timeMs) => localStorage.setItem('fakefs:category_boards/kata_t_4/entries/' + id, JSON.stringify({ name, avatar: '🦊', uid: id, v: timeMs, score, timeMs, detail: 0, ts: 1 }));
      put('a', 'CepatRendah', 90, 5000); put('b', 'TinggiLambat', 170, 40000); put('c', 'TinggiCepat', 170, 20000);
    });
    await p.goto(URL); await p.waitForSelector('.cards');
    if (font !== 16) await p.addStyleTag({ content: `html{font-size:${font}px}` });
    await p.click('a[data-go="kata"]'); await p.waitForSelector('[data-lobby-root]');
    await p.click('[data-lb-tab="kata:t:4"]').catch(() => {}); await p.waitForTimeout(600);
    const papan = await p.locator('[data-lb]').innerText();
    const i = (n) => papan.indexOf(n);
    if (w === 320) console.log(papan.replace(/\n/g, ' | '));
    ok(tag + ' papan berisi 3 nama + poin', i('TinggiCepat') >= 0 && i('TinggiLambat') >= 0 && i('CepatRendah') >= 0 && /170\s*poin/.test(papan));
    const juara1 = await p.locator('[data-lb-body]').innerText();
    ok(tag + ' juara 1 = skor tinggi tercepat', /👑\s*\S+\s*TinggiCepat/.test(juara1), juara1.replace(/\n/g, ' ').slice(0, 160));
    await p.click('[data-lobby="solo"]'); await p.click('[data-ka="mulai"][data-v="5"]'); await p.waitForSelector('.ka-board'); await p.waitForTimeout(3800);
    await p.keyboard.type('zzzzz'); await p.keyboard.press('Enter'); await p.waitForTimeout(600);
    const g = await p.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      return { warn: r('.ka-entry__hint.is-warn'), key: r('.ka-keyboard'), over: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, toast: document.querySelectorAll('.toast').length, live: document.querySelectorAll('.ka-live').length, vh: innerHeight };
    });
    ok(tag + ' peringatan di atas keyboard, tanpa toast', g.warn.bottom <= g.key.top + 1 && g.toast === 0);
    ok(tag + ' 2 kotak skor/waktu, tanpa scroll samping', g.live === 2 && !g.over);
    console.log('     bawah keyboard', Math.round(g.key.bottom), '/', g.vh, 'scrollY', await p.evaluate(() => scrollY + (document.querySelector('.ka-shell').scrollTop || 0)), 'bar', await p.evaluate(() => Math.round(document.querySelector('.game-bar').getBoundingClientRect().top)));
    if (SHOT) await p.screenshot({ path: `${SHOT}/kata-${w}x${h}-${font}.png` });
    await p.keyboard.press('Backspace');
    ok(tag + ' peringatan hilang saat mengetik', (await p.locator('.ka-entry__hint.is-warn').count()) === 0);
    ok(tag + ' tanpa galat', !errs.length, errs.join('|'));
    await ctx.close();
  }
  console.log(gagal + ' FAIL'); await b.close(); process.exit(gagal ? 1 : 0);
})();
