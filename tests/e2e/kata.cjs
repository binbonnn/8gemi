/* E2E Tebak Kata Angkasa solo terhadap build Firebase-palsu (port 4174). TIDAK menyentuh Firebase asli. */
const { chromium } = require('playwright');
const K = require('./.kcore.cjs');
const W = require('../../src/games/kata/words.json');
const URL = 'http://localhost:4174/';
const log = [], fails = [];
const ok = (n, c, x = '') => (c ? log : fails).push(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`);
const keys = (p, pre) => p.evaluate((pre) => Object.keys(localStorage).filter((k) => k.startsWith('fakefs:' + pre)), pre);
const doc = (p, k) => p.evaluate((k) => JSON.parse(localStorage.getItem('fakefs:' + k) || 'null'), k);
const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 375, height: 760 } });
  await ctx.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.goto(URL); await p.waitForSelector('.cards');
  ok('hub: kartu Kata siap', (await p.locator('a.card[data-go="kata"]').count()) === 1 && (await p.locator('a.card[data-go="kata"].is-soon').count()) === 0);
  await p.click('[data-profile].chip'); await p.waitForSelector('.modal input'); await p.fill('.modal input', 'Rina');
  await p.click('.modal [data-i="1"]'); await p.waitForFunction(() => document.querySelector('.chip')?.textContent.includes('Rina'));
  await p.click('a[data-go="kata"]'); await p.waitForSelector('[data-ka="latihan"]');
  await p.click('[data-lobby="solo"]'); const nS = await p.locator('.lobby-sheet .ka-mode').count(); await p.keyboard.press('Escape');
  await p.click('[data-lobby="duel"]'); const nD = await p.locator('.lobby-sheet .ka-mode').count(); await p.keyboard.press('Escape');
  ok('beranda: 3 solo + 2 duel', nS === 3 && nD === 2, nS + '/' + nD);
  ok('beranda: tema kata', (await p.evaluate(() => document.documentElement.dataset.theme)) === 'kata');
  ok('beranda: tanpa overflow', !(await overflow(p)));

  // Latihan: kata tidak valid lalu 6 salah
  await p.click('[data-ka="latihan"]'); await p.waitForSelector('.ka-board');
  ok('latihan: 6 baris x 5 kolom', (await p.locator('.ka-row').count()) === 6 && (await p.locator('.ka-row').first().locator('.ka-tile').count()) === 5);
  await p.keyboard.type('zzzzz'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
  ok('kata tidak valid: tidak memakai percobaan', (await p.locator('.ka-tile.is-H, .ka-tile.is-K, .ka-tile.is-A').count()) === 0);
  ok('kata tidak valid: baris bergetar/ada toast', /tidak valid/i.test(await p.locator('body').innerText()));
  for (let i = 0; i < 5; i++) await p.keyboard.press('Backspace');
  await p.keyboard.type('abc'); await p.keyboard.press('Backspace'); await p.click('.ka-key[data-v="x"]');
  ok('ketik lewat keyboard virtual + fisik', (await p.locator('.ka-entry__word').innerText()).toLowerCase() === 'abx');
  ok('keyboard virtual: target >= 44px', await p.evaluate(() => [...document.querySelectorAll('.ka-key')].every((k) => k.getBoundingClientRect().height >= 43.5)));
  ok('latihan: tanpa overflow', !(await overflow(p)));
  for (let i = 0; i < 3; i++) await p.keyboard.press('Backspace');
  const salah = ['abadi', 'abaka', 'abang', 'abdul', 'abjad', 'abses'].filter((w) => W.valid['5'].includes(w));
  for (const w of salah) { await p.keyboard.type(w); await p.keyboard.press('Enter'); await p.waitForTimeout(150); }
  await p.waitForSelector('.ka-result', { timeout: 6000 });
  const lat = await p.locator('.ka-result').innerText();
  ok('latihan: layar hasil', /Orbit tercapai|Bahan bakar habis/.test(lat), lat.slice(0, 40));
  await p.waitForTimeout(700);
  const rk = await keys(p, 'kata_records/');
  ok('latihan: 1 dokumen kata_records', rk.length === 1, String(rk.length));
  if (rk.length) { const d = await doc(p, rk[0].slice(7)); ok('latihan: field & mode sah', d.mode === 'Latihan bebas' && d.panjang === 5 && d.score >= 0 && d.score <= 200 && typeof d.menang === 'boolean', JSON.stringify(d)); }
  await p.click('[data-ka="home"]'); await p.waitForSelector('[data-ka="harian"]');

  // Harian: menang
  const key = K.wibDateKey(new Date()), ans = K.pickDailyWord(key, W, 5);
  await p.click('[data-ka="harian"]'); await p.waitForSelector('.ka-board');
  await p.keyboard.type(ans); await p.keyboard.press('Enter');
  await p.waitForSelector('.ka-result', { timeout: 6000 });
  ok('harian: menang di percobaan 1', /Orbit tercapai/.test(await p.locator('.ka-result').innerText()));
  await p.waitForTimeout(700);
  const dk = await keys(p, 'kata_daily/');
  ok('harian: 1 dokumen kata_daily', dk.length === 1, String(dk.length));
  if (dk.length) { const d = await doc(p, dk[0].slice(7)); ok('harian: skor <= 200 & mode', d.mode === 'Misi harian' && d.score <= 200 && d.score > 100 && d.menang === true, JSON.stringify(d)); }
  await p.click('[data-ka="home"]'); await p.waitForSelector('[data-ka="harian"]');
  await p.click('[data-ka="harian"]'); await p.waitForTimeout(300);
  ok('harian: tidak bisa diulang', (await p.locator('.ka-board').count()) === 0 && /sudah dimainkan/i.test(await p.locator('body').innerText()));
  // Statistik
  await p.waitForSelector('.lb__tab');
  ok('papan: tab ada, lencana tidak ada', (await p.locator('.lb__tab').count()) === 3 && (await p.locator('.ka-badge').count()) === 0);
  await p.waitForSelector('.lb__pod, .empty'); ok('papan: skor tampil di podium', (await p.locator('.lb__pod--1 .lb__name').count()) === 1);
  ok('lobi: tanpa overflow', !(await overflow(p)));
  // Ekspedisi
  await p.click('[data-ka="ekspedisi"]'); await p.waitForSelector('.ka-board');
  ok('ekspedisi: sektor 1 dari 5 + integritas/energi', /Sektor 1 dari 5/.test(await p.locator('.ka-playhead').innerText()) && /Integritas 3\/3/.test(await p.locator('.ka-playhead').innerText()));
  ok('ekspedisi: 3 modul', (await p.locator('.ka-module').count()) === 3);
  ok('ekspedisi: tanpa overflow', !(await overflow(p)));
  // jenis modul: radar butuh 2 energi (energi awal 3)
  await p.click('.ka-module >> nth=0'); await p.waitForTimeout(300);
  ok('ekspedisi: modul terpakai, energi berkurang', /Energi 1\/8/.test(await p.locator('.ka-playhead').innerText()));
  // keluar saat bermain -> penjaga
  await p.click('[data-exit]'); await p.waitForSelector('.modal', { timeout: 3000 });
  ok('keluar saat bermain: dialog konfirmasi', /Hentikan/.test(await p.locator('.modal').innerText()));
  await p.click('.modal [data-v]:last-child').catch(() => {}); 
  ok('tanpa galat konsol', errs.length === 0, errs.join(' | ').slice(0, 300));
  console.log(log.join('\n')); if (fails.length) console.log(fails.join('\n'));
  console.log(`${log.length} OK, ${fails.length} FAIL`); await b.close(); process.exit(fails.length ? 1 : 0);
})();
