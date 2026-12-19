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
  await p.click('.modal [data-i="1"]'); await p.waitForFunction(() => document.querySelector('.chip')?.textContent.includes('Rina'));
  await p.click('a[data-go="susun"]'); await p.waitForSelector('[data-v="bebas"]');
  ok('lobi: 6 mode di lembar Solo+Duel', (await p.locator('[data-lobby="solo"]').count()) === 1 && (await p.locator('[data-lobby="duel"]').count()) === 1 && (await p.locator('.lb__tab').count()) === 6);
  await p.click('[data-lobby="solo"]'); ok('lembar solo: 4 mode', (await p.locator('.lobby-sheet .su-mode').count()) === 4); await p.keyboard.press('Escape'); await p.click('[data-lobby="duel"]'); ok('lembar duel: 2 mode', (await p.locator('.lobby-sheet .su-mode').count()) === 2); await p.keyboard.press('Escape');
  ok('beranda: tema susun', (await p.evaluate(() => document.documentElement.dataset.theme)) === 'susun');
  ok('beranda: tanpa overflow', !(await overflow(p)));

  // Bebas
  await p.click('[data-su="ukuran"][data-v="7"]');
  await p.click('[data-v="bebas"]'); await p.waitForSelector('.su-board');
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
  await p.click('[data-su="acak"]'); await p.waitForSelector('.su-board');
  await p.click('[data-su="petunjuk"]', {timeout: 3000}); await p.waitForTimeout(100);
  ok('petunjuk: muncul', (await p.locator('.su-hint').count()) === 1);
  ok('bebas: tanpa overflow (main)', !(await overflow(p)));
  await p.clock.fastForward(95000); await p.waitForSelector('.su-result', { timeout: 8000 });
  ok('bebas: layar hasil', /Ronde selesai/.test(await p.locator('.su-result').innerText()));
  await p.clock.resume().catch(() => {}); await p.waitForTimeout(700);
  const rk = await keys(p, 'susun_records/');
  ok('bebas: 1 dokumen susun_records', rk.length === 1, String(rk.length));
  if (rk.length) { const d = await doc(p, rk[0].slice(7)); ok('bebas: field & mode sah', d.mode === 'Latihan Bebas' && d.kata === tiga.length && d.score > 0 && d.bintang >= 0 && d.bintang <= 3, JSON.stringify(d)); }
  ok('hasil: tanpa overflow', !(await overflow(p)));
  await p.click('[data-su="home"]'); await p.waitForSelector('[data-v="harian"]');

  // Harian: sekali sehari
  await p.click('[data-v="harian"]'); await p.waitForSelector('.su-board');
  const key = C.wibDateKey(new Date()), rkH = await rack(p);
  const sh = C.generateRack(D, C.dailySeed(key, 7), 7, { recent: [] });
  ok('harian: rak = seed harian', sh && rkH.slice().sort().join('') === sh.huruf.slice().sort().join(''), rkH.join(''));
  ok('harian: tanpa tombol petunjuk', (await p.locator('[data-su="petunjuk"]').count()) === 0);
  const vh = sh ? C.subwordsOf(D, sh.huruf).filter((w) => w.length >= 4)[0] : 'abc';
  await p.keyboard.type(vh); await p.keyboard.press('Enter'); await p.waitForTimeout(100);
  // keluar tengah ronde → penjaga, lalu paksa keluar
  await p.click('[data-exit]'); await p.waitForSelector('.modal', { timeout: 3000 });
  ok('keluar saat main: dialog konfirmasi', /Keluar/.test(await p.locator('.modal').innerText()));
  await p.click('.modal [data-i="1"]').catch(() => {}); await p.waitForSelector('.cards', { timeout: 4000 }).catch(() => {});
  await p.click('a[data-go="susun"]'); await p.waitForSelector('[data-v="harian"]');
  await p.click('[data-v="harian"]'); await p.waitForTimeout(300);
  ok('harian: tidak bisa diulang setelah keluar', (await p.locator('.su-board').count()) === 0 && /sudah dimainkan/i.test(await p.locator('body').innerText()));
  await p.waitForTimeout(600);

  // Level
  await p.click('[data-v="level"]').catch(async () => { await p.click('[data-su="home"]'); await p.click('[data-v="level"]'); });
  await p.waitForSelector('.su-levels');
  ok('level: 30 sel, hanya level 1 terbuka', (await p.locator('.su-level').count()) === 30 && (await p.locator('.su-level:not([disabled])').count()) === 1);
  ok('level: tanpa overflow', !(await overflow(p)));
  await p.click('.su-level[data-v="1"]'); await p.waitForSelector('.su-board');
  const cfg = C.levelConfig(1); const r2 = await rack(p);
  ok('level 1: ukuran rak sesuai', r2.length === cfg.ukuran, `${r2.length}/${cfg.ukuran}`);
  const vl = C.subwordsOf(D, r2).filter((w) => w.length >= cfg.minPanjang).sort((a, b) => b.length - a.length).slice(0, 10);
  for (const w of vl) { await p.keyboard.type(w); await p.keyboard.press('Enter'); await p.waitForTimeout(60); }
  await p.clock.fastForward(cfg.durasi * 1000 + 5000); await p.waitForSelector('.su-result', { timeout: 8000 });
  await p.waitForTimeout(700);
  const lk = await keys(p, 'susun_records/');
  ok('level: dokumen kedua + label Kampanye', lk.length === 2, String(lk.length));
  const dl = (await Promise.all(lk.map((k) => doc(p, k.slice(7))))).find((d) => /Kampanye/.test(d.mode));
  ok('level: mode sah', !!dl && dl.mode === 'Kampanye · Level 1', JSON.stringify(dl));
  await p.click('[data-su="home"]'); await p.waitForSelector('.lb__tab');
  ok('papan: 6 tab, tanpa lencana', (await p.locator('.lb__tab').count()) === 6 && (await p.locator('.su-badge').count()) === 0);
  ok('statistik: tanpa overflow', !(await overflow(p)));
  ok('tanpa galat konsol', errs.length === 0, errs.join(' | ').slice(0, 300));
  console.log(log.join('\n')); if (fails.length) console.log(fails.join('\n'));
  await b.close(); process.exit(fails.length ? 1 : 0);
})();
