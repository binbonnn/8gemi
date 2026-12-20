/* E2E Susun Kata solo terhadap build Firebase-palsu (port 4174). TIDAK menyentuh Firebase asli. */
const { chromium } = require('playwright');
const C = require('./.score.cjs');
const W = require('../../src/games/susun/words.json');
const D = C.buildDict(W);
const URL = 'http://localhost:4174/';
const log = [], fails = [];
const ok = (n, c, x = '') => (c ? log : fails).push(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`);
const keys = (p, pre) => p.evaluate((pre) => Object.keys(localStorage).filter((k) => k.startsWith('fakefs:' + pre)), pre);
const doc = (p, k) => p.evaluate((k) => JSON.parse(localStorage.getItem('fakefs:' + k) || 'null'), k);
const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
const rack = (p) => p.$$eval('.su-tile', (t) => t.map((x) => x.firstChild.textContent.trim().toLowerCase()));
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 375, height: 760 } });
  await ctx.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.clock.install();
  await p.goto(URL); await p.waitForSelector('.cards');
  ok('hub: kartu Susun siap', (await p.locator('a.card[data-go="susun"]').count()) === 1 && (await p.locator('a.card[data-go="susun"].is-soon').count()) === 0);
  await p.click('[data-profile].chip'); await p.waitForSelector('.modal input'); await p.fill('.modal input', 'Rina');
  await p.click('.modal [data-yes], .modal [data-i="1"]'); await p.waitForFunction(() => document.querySelector('.chip')?.textContent.includes('Rina'));
  await p.click('a[data-go="susun"]'); await p.waitForSelector('[data-lobby-root]');
  ok('lobi: komponen wajib', (await p.locator('.lobby__title').count()) === 1 && (await p.locator('.lobby__desc').count()) === 1 && (await p.locator('[data-lobby="sound"]').count()) === 1 && (await p.locator('[data-lobby="help"]').count()) === 1 && (await p.locator('details.lobby__rules').count()) === 1 && (await p.locator('[data-lobby="solo"]').count()) === 1 && (await p.locator('[data-lobby="duel"]').count()) === 1 && (await p.locator('[data-lb]').count()) === 1 && (await p.locator('[data-lobby="settings"]').count()) === 1);
  ok('papan: 3 kategori + SOLO/DUEL', (await p.locator('.lb__tab').count()) === 3 && (await p.locator('[data-lb-mode]').count()) === 2);
  await p.click('[data-lobby="solo"]'); ok('solo: 6/7/8 huruf', (await p.locator('.lobby-sheet [data-su="mulai"]').count()) === 3); await p.keyboard.press('Escape');
  await p.click('[data-lobby="duel"]'); ok('duel: Buat/Gabung', (await p.locator('.lobby-sheet [data-lobby="create"]').count()) === 1 && (await p.locator('.lobby-sheet [data-lobby="join"]').count()) === 1);
  await p.click('[data-lobby="create"]'); ok('buat room: 6/7/8', (await p.locator('.lobby-sheet [data-su="buat"]').count()) === 3); await p.keyboard.press('Escape');
  await p.click('[data-lobby="settings"]'); ok('setting: 3 ON/OFF (buta warna, getaran, tinjau)', (await p.locator('.lobby-sheet .su-toggle').count()) === 3 && /Pemandu buta warna/.test(await p.locator('.lobby-sheet').innerText()) && /Tinjau kata/.test(await p.locator('.lobby-sheet').innerText()));
  await p.click('.lobby-sheet [data-v="colorBlind"]'); ok('setting: buta warna aktif', await p.evaluate(() => !!document.querySelector('.su-shell.is-colorblind')));
  await p.click('.lobby-sheet [data-v="colorBlind"]'); await p.keyboard.press('Escape');
  ok('beranda: tema susun', (await p.evaluate(() => document.documentElement.dataset.theme)) === 'susun');
  ok('beranda: tanpa overflow', !(await overflow(p)));
  // Keluar dari permainan -> lobi (bukan Hub)
  await p.click('[data-su="mulai"][data-v="6"]'); await p.waitForSelector('.su-board'); await p.waitForTimeout(3800);
  ok('solo 6: 6 ubin', (await rack(p)).length === 6);
  await p.click('[data-exit]'); await p.waitForSelector('.modal', { timeout: 3000 }); await p.click('.modal [data-yes], .modal [data-i="1"]'); await p.waitForSelector('[data-lobby-root]', { timeout: 4000 });
  ok('keluar saat bermain: kembali ke LOBI', (await p.locator('.cards').count()) === 0 && /susun/.test(await p.evaluate(() => location.hash)));
  // Bebas
  await p.click('[data-su="mulai"][data-v="7"]'); await p.waitForSelector('.su-board'); await p.waitForTimeout(3800);
  const r1 = await rack(p);
  ok('bebas: 7 ubin', r1.length === 7, r1.join(''));
  ok('bebas: ubin >= 44px', await p.evaluate(() => [...document.querySelectorAll('.su-tile')].every((t) => { const r = t.getBoundingClientRect(); return r.width >= 43.5 && r.height >= 43.5; })));
  ok('bebas: tanpa overflow', !(await overflow(p)));
  const valid = C.subwordsOf(D, r1).filter((w) => w.length >= 3).sort((a, b) => b.length - a.length);
  const tiga = valid.filter((w) => w.length >= 4).slice(0, 3);
  let bad = ''; for (const a of r1) for (const b2 of r1) for (const c3 of r1) { const w = a + b2 + c3; if (!bad && !D.kamus.has(w) && r1.filter((x) => x === a).length >= 1 && new Set([a, b2, c3]).size === 3) bad = w; }
  await p.keyboard.type(bad); await p.keyboard.press('Enter'); await p.waitForTimeout(100);
  ok('kata tidak valid: ditolak + tombol lapor', (await p.locator('[data-su="lapor"]').count()) === 1);
  for (let i = 0; i < 3; i++) await p.keyboard.press('Backspace');
  // ketuk ubin
  const w0 = tiga[0]; const used = new Set();
  for (const ch of w0) { const idx = r1.findIndex((c, i) => c === ch && !used.has(i)); used.add(idx); await p.click(`.su-tile[data-v="${idx}"]`); }
  ok('ketuk ubin: entri terisi', (await p.locator('.su-slot').allInnerTexts()).join('').toLowerCase() === w0);
  await p.keyboard.press('Enter'); await p.waitForTimeout(100);
  ok('kata valid: tampil di daftar', (await p.locator('.su-chip').allInnerTexts()).some((t) => t.toLowerCase().startsWith(w0)));
  for (const w of tiga.slice(1)) { await p.keyboard.type(w); await p.keyboard.press('Enter'); await p.waitForTimeout(80); }
  await p.keyboard.type(w0); await p.keyboard.press('Enter'); await p.waitForTimeout(80);
  ok('kata dobel: tidak menambah', (await p.locator('.su-chip').count()) === tiga.length, String(await p.locator('.su-chip').count()));
  ok('skor > 0', Number((await p.locator('.su-playhead .stat strong').first().innerText())) > 0);
  await p.click('[data-su="acak"]'); await p.waitForSelector('.su-board'); await p.waitForTimeout(3800);
  await p.click('[data-su="petunjuk"]', {timeout: 3000}); await p.waitForTimeout(100);
  ok('petunjuk: muncul', (await p.locator('.su-hint').count()) === 1);
  ok('bebas: tanpa overflow (main)', !(await overflow(p)));
  await p.clock.fastForward(95000); await p.waitForSelector('.modal .end-game-stat', { timeout: 8000 });
  ok('bebas: layar hasil', /Selesai/.test(await p.locator('.modal').innerText()));
  await p.clock.resume().catch(() => {}); await p.waitForTimeout(700);
  const rk = await keys(p, 'susun_records/');
  ok('bebas: 1 dokumen susun_records', rk.length === 1, String(rk.length));
  if (rk.length) { const d = await doc(p, rk[0].slice(7)); ok('bebas: field & mode sah', d.mode === 'Latihan Bebas' && d.kata === tiga.length && d.score > 0 && d.bintang >= 0 && d.bintang <= 3, JSON.stringify(d)); }
  ok('hasil: tanpa overflow', !(await overflow(p)));
  await p.click('.modal [data-dash]'); await p.waitForSelector('[data-lobby-root]');
  ok('tanpa galat konsol', errs.length === 0, errs.join(' | ').slice(0, 300));
  console.log(log.join('\n')); if (fails.length) console.log(fails.join('\n'));
  await b.close(); process.exit(fails.length ? 1 : 0);
})();
