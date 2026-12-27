/* Duel Piksel Prix: dua pemain (tab) — buat room, gabung, siap, balapan, menyerah, hasil, main lagi, keluar. */
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:4181/';
let fail = 0, pass = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log((c ? 'OK   ' : 'FAIL ') + n + ' ' + x); };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); const ctx = await b.newContext({ viewport: { width: 844, height: 390 } });
  await ctx.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
  const errs = []; const A = await ctx.newPage(), B = await ctx.newPage();
  for (const [p, n] of [[A, 'Ani'], [B, 'Budi']]) {
    p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    await p.goto(URL); await p.waitForSelector('.cards'); await p.click('[data-profile].chip'); await p.fill('.modal input', n); await p.click('.modal [data-i="1"]');
    await p.waitForFunction((x) => document.querySelector('.chip')?.textContent.includes(x), n); await p.click('a[data-go="piksel"]').catch(() => p.goto(URL + '#/piksel'));
    await p.waitForSelector('[data-lobby="duel"]');
  }
  await A.click('[data-lobby="duel"]'); await A.click('[data-lobby="create"]'); await A.locator('[data-pk="duel-buat"]').first().click();
  await A.waitForSelector('#duelRoomCodeDisplay'); const code = (await A.innerText('#duelRoomCodeDisplay')).trim();
  ok('room dibuat', /^[A-Z0-9]{5}$/.test(code), code);
  await B.click('[data-lobby="duel"]'); await B.click('[data-lobby="join"]'); await B.fill('#pkKode', code.toLowerCase()); await B.click('[data-pk="duel-gabung"]');
  await B.waitForSelector('[data-pkd="siap"]:not([disabled])'); await A.waitForSelector('[data-pkd="siap"]:not([disabled])');
  const race = async (label) => {
    await A.click('.modal [data-pkd="siap"]'); await B.click('.modal [data-pkd="siap"]');
    for (const p of [A, B]) await p.waitForSelector('[data-apx-canvas]');
    ok(label + ': cuaca sama di kedua HP', (await A.innerText('#hudWeather')) === (await B.innerText('#hudWeather')));
    await A.waitForTimeout(6500);
    ok(label + ': progres lawan tampil', /lap \d\/3/.test(await A.innerText('[data-apx-lawan-val]')), await A.innerText('[data-apx-lawan-val]'));
    ok(label + ': tanpa tombol jeda', !(await A.locator('#pauseBtn').isVisible()));
    await A.click('.hud-quit'); await A.waitForFunction(() => document.body.textContent.includes('Menunggu lawan'));
    await B.click('.hud-quit');
    for (const p of [A, B]) await p.waitForSelector('.duel-winner-banner');
    ok(label + ': hasil tampil di keduanya', /Seri/.test(await A.innerText('.duel-winner-banner')), await A.innerText('.duel-winner-banner'));
  };
  await race('ronde 1');
  await A.click('.modal [data-pkd="ulang"]'); await B.click('.modal [data-pkd="ulang"]');
  await A.waitForSelector('.modal [data-pkd="siap"]:not([disabled])'); await B.waitForSelector('.modal [data-pkd="siap"]:not([disabled])');
  await race('rematch');
  await B.click('.modal [data-pkd="keluar"]'); await A.waitForFunction(() => document.body.textContent.includes('Lawan sudah keluar'));
  ok('lawan keluar diberi tahu', true);
  await A.click('.modal [data-pkd="keluar"]'); await A.waitForSelector('[data-lobby-root]'); ok('kembali ke lobi', true);
  // lawan keluar saat balapan = menang
  await A.click('[data-lobby="duel"]'); await A.click('[data-lobby="create"]'); await A.locator('[data-pk="duel-buat"]').first().click();
  await A.waitForSelector('#duelRoomCodeDisplay'); const c2 = (await A.innerText('#duelRoomCodeDisplay')).trim();
  await B.click('[data-lobby="duel"]'); await B.click('[data-lobby="join"]'); await B.fill('#pkKode', c2); await B.click('[data-pk="duel-gabung"]');
  await B.waitForSelector('[data-pkd="siap"]:not([disabled])'); await A.waitForSelector('[data-pkd="siap"]:not([disabled])');
  await A.click('.modal [data-pkd="siap"]'); await B.click('.modal [data-pkd="siap"]'); await B.waitForSelector('[data-apx-canvas]'); await B.waitForTimeout(5000);
  await B.goBack(); await B.locator('.modal button', { hasText: 'Keluar' }).last().click();
  await A.waitForFunction(() => document.body.textContent.includes('Kamu menang'));
  await A.waitForTimeout(600);
  ok('lawan kabur = menang, tercatat', await A.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('fakefs:piksel_duel_wins/'))));
  // gagal tulis harus terlihat di atas lembar
  ok('toast di atas modal', await A.evaluate(() => Number(getComputedStyle(document.querySelector('#toasts')).zIndex) > 1100));
  ok('tanpa galat konsol', !errs.length, errs.slice(0, 3).join(' | '));
  console.log(`${pass} OK, ${fail} FAIL`); await b.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
