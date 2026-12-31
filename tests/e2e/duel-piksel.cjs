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
  await A.click('[data-lobby="duel"]'); await A.click('[data-lobby="create"]'); await A.locator('.lobby-sheet [data-pk="diff"][data-val="easy"]').click(); await A.locator('.lobby-sheet [data-pk="laps"][data-val="5"]').click(); await A.click('[data-pk="duel-buat"]');
  await A.waitForSelector('#duelRoomCodeDisplay'); ok('info room: level & lap', /Bot Santai · 5 lap/.test(await A.textContent('body'))); const code = (await A.innerText('#duelRoomCodeDisplay')).trim();
  ok('room dibuat', /^[A-Z0-9]{5}$/.test(code), code);
  await B.click('[data-lobby="duel"]'); await B.click('[data-lobby="join"]'); await B.fill('#pkKode', code.toLowerCase()); await B.click('[data-pk="duel-gabung"]');
  const race = async (label) => {
    for (const p of [A, B]) await p.waitForSelector('[data-apx-canvas]');
    ok(label + ': cuaca sama di kedua HP', (await A.innerText('#hudWeather')) === (await B.innerText('#hudWeather')));
    await A.waitForTimeout(6500);
    ok(label + ': progres lawan tampil', /lap \d\/5/.test(await A.innerText('[data-apx-lawan-val]')), await A.innerText('[data-apx-lawan-val]'));
    ok(label + ': lap mengikuti pilihan host', /\/5/.test(await B.innerText('#hudLap')));
    ok(label + ': posisi dari 6 mobil', /\/6/.test(await B.innerText('[data-apx-pos]')));
    const pos = await A.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith('fakefs:piksel_duels/')); return JSON.parse(localStorage.getItem(k)).pos; });
    ok(label + ': host kirim 4 bot + mobil, tamu kirim mobil', pos?.host?.b?.length === 40 && pos.host.c.length === 10 && pos.guest?.c.length === 10 && !pos.guest.b, JSON.stringify({ h: pos?.host?.b?.length, g: pos?.guest?.n }));
    await B.screenshot({ path: process.env.SHOT || '/tmp/duel-g8.png' });
    ok(label + ': tanpa tombol jeda', !(await A.locator('#pauseBtn').isVisible()));
    await A.click('.hud-quit'); await A.waitForFunction(() => document.body.textContent.includes('Menunggu lawan'));
    await B.click('.hud-quit');
    for (const p of [A, B]) await p.waitForSelector('.duel-winner-banner');
    ok(label + ': hasil tampil di keduanya', /Seri/.test(await A.innerText('.duel-winner-banner')), await A.innerText('.duel-winner-banner'));
  };
  await race('ronde 1');
  await A.click('.modal [data-pkd="ulang"]'); await B.click('.modal [data-pkd="ulang"]');
  await race('rematch');
  await B.click('.modal [data-pkd="keluar"]'); await A.waitForFunction(() => document.body.textContent.includes('Lawan keluar dari room'));
  ok('lawan keluar diberi tahu', true);
  await A.click('.modal [data-pkd="keluar"]'); await A.waitForSelector('[data-lobby-root]'); ok('kembali ke lobi', true);
  // lawan keluar saat balapan = menang
  await A.click('[data-lobby="duel"]'); await A.click('[data-lobby="create"]'); await A.click('[data-pk="duel-buat"]');
  await A.waitForSelector('#duelRoomCodeDisplay'); const c2 = (await A.innerText('#duelRoomCodeDisplay')).trim();
  await B.click('[data-lobby="duel"]'); await B.click('[data-lobby="join"]'); await B.fill('#pkKode', c2); await B.click('[data-pk="duel-gabung"]');
  await B.waitForSelector('[data-apx-canvas]'); await B.waitForTimeout(5000);
  await B.goBack(); await B.locator('.modal button', { hasText: 'Keluar' }).last().click();
  await A.waitForFunction(() => document.body.textContent.includes('kamu menang'));
  await A.waitForTimeout(600);
  ok('lawan kabur = menang, tercatat', await A.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('fakefs:piksel_duel_wins/'))));
  // gagal tulis harus terlihat di atas lembar
  ok('toast di atas modal', await A.evaluate(() => Number(getComputedStyle(document.querySelector('#toasts')).zIndex) > 1100));
  ok('tanpa galat konsol', !errs.length, errs.slice(0, 3).join(' | '));
  console.log(`${pass} OK, ${fail} FAIL`); await b.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
