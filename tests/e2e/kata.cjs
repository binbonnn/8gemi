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
  await p.click('.modal [data-yes], .modal [data-i="1"]'); await p.waitForFunction(() => document.querySelector('.chip')?.textContent.includes('Rina'));
  await p.click('a[data-go="kata"]'); await p.waitForSelector('[data-lobby-root]');
  ok('lobi: judul Katakunci', /Katakunci/.test(await p.locator('.lobby__title').innerText()));
  ok('lobi: tema kata', (await p.evaluate(() => document.documentElement.dataset.theme)) === 'kata');
  ok('lobi: komponen wajib', (await p.locator('.lobby__desc').count()) === 1 && (await p.locator('[data-lobby="sound"]').count()) === 1 && (await p.locator('[data-lobby="help"]').count()) === 1 && (await p.locator('details.lobby__rules').count()) === 1 && (await p.locator('[data-lobby="solo"]').count()) === 1 && (await p.locator('[data-lobby="duel"]').count()) === 1 && (await p.locator('[data-lb]').count()) === 1);
  ok('lobi: Setting hanya di Kata/Susun (ada)', (await p.locator('[data-lobby="settings"]').count()) === 1);
  ok('lobi: papan SOLO/DUEL + 3 kategori', (await p.locator('[data-lb-mode]').count()) === 2 && (await p.locator('.lb__tab').count()) === 3);
  ok('lobi: tanpa overflow', !(await overflow(p)));
  await p.click('details.lobby__rules summary'); await p.click('details.lobby__rules summary'); ok('rules: terbuka', await p.evaluate(() => document.querySelector('details.lobby__rules').open));
  await p.click('details.lobby__rules summary'); ok('rules: tertutup', !(await p.evaluate(() => document.querySelector('details.lobby__rules').open)));
  await p.click('[data-lobby="help"]'); ok('help: lembar terbuka', (await p.locator('.lobby-sheet').count()) === 1 && /Cara bermain/.test(await p.locator('.lobby-sheet').innerText()));
  await p.keyboard.press('Escape');
  await p.click('[data-lobby="solo"]'); ok('solo: 4/5/6 huruf', (await p.locator('.lobby-sheet [data-ka="mulai"]').count()) === 3);
  await p.keyboard.press('Escape');
  await p.click('[data-lobby="duel"]'); ok('duel: Buat Room + Gabung Room', (await p.locator('.lobby-sheet [data-lobby="create"]').count()) === 1 && (await p.locator('.lobby-sheet [data-lobby="join"]').count()) === 1);
  await p.click('[data-lobby="create"]'); ok('buat room: 4/5/6 huruf', (await p.locator('.lobby-sheet [data-ka="buat"]').count()) === 3);
  await p.keyboard.press('Escape');
  await p.click('[data-lobby="settings"]'); ok('setting: 3 pengaturan ON/OFF', (await p.locator('.lobby-sheet .ka-setting').count()) === 3 && !(await p.locator('.lobby-sheet').innerText()).includes('Sulit'));
  await p.click('.lobby-sheet [data-ka="haptics"]'); ok('setting: getaran ON', /ON/.test(await p.locator('.lobby-sheet [data-ka="haptics"]').innerText()));
  await p.click('.lobby-sheet [data-ka="colorblind"]'); ok('setting: buta warna menyalakan kelas', await p.evaluate(() => !!document.querySelector('.ka-colorblind, .ka--colorblind')));
  await p.click('.lobby-sheet [data-ka="colorblind"]');
  await p.keyboard.press('Escape');

  // Solo 4 huruf
  await p.click('[data-ka="mulai"][data-v="4"]'); await p.waitForSelector('.ka-board'); await p.waitForTimeout(3800);
  ok('solo 4: baris x kolom', (await p.locator('.ka-row').first().locator('.ka-tile').count()) === 4, String(await p.locator('.ka-row').count()));
  await p.click('[data-exit]'); await p.waitForSelector('.modal', { timeout: 3000 });
  ok('keluar saat bermain: dialog konfirmasi', /Hentikan|keluar/i.test(await p.locator('.modal').innerText()));
  await p.click('.modal [data-yes], .modal [data-i="1"]'); await p.waitForSelector('[data-lobby-root]', { timeout: 4000 });
  ok('keluar saat bermain: kembali ke LOBI (bukan Hub)', (await p.locator('.cards').count()) === 0 && (await p.locator('[data-lobby-root]').count()) === 1 && /kata/.test(await p.evaluate(() => location.hash)));

  // Solo 5 huruf: kata tidak valid lalu 6 salah
  await p.click('[data-ka="mulai"][data-v="5"]'); await p.waitForSelector('.ka-board'); await p.waitForTimeout(3800);
  ok('solo 5: 6 baris x 5 kolom', (await p.locator('.ka-row').count()) === 6 && (await p.locator('.ka-row').first().locator('.ka-tile').count()) === 5);
  await p.keyboard.type('zzzzz'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
  ok('kata tidak valid: tidak memakai percobaan', (await p.locator('.ka-tile.is-H, .ka-tile.is-K, .ka-tile.is-A').count()) === 0);
  ok('kata tidak valid: ada toast', /tidak valid/i.test(await p.locator('body').innerText()));
  for (let i = 0; i < 5; i++) await p.keyboard.press('Backspace');
  await p.keyboard.type('abc'); await p.keyboard.press('Backspace'); await p.click('.ka-key[data-v="x"]');
  ok('ketik lewat keyboard virtual + fisik', (await p.locator('.ka-entry__word').innerText()).toLowerCase() === 'abx');
  ok('keyboard virtual: target >= 44px', await p.evaluate(() => [...document.querySelectorAll('.ka-key')].every((k) => k.getBoundingClientRect().height >= 43.5)));
  ok('solo: tanpa overflow', !(await overflow(p)));
  for (let i = 0; i < 3; i++) await p.keyboard.press('Backspace');
  const salah = ['abadi', 'abaka', 'abang', 'abdul', 'abjad', 'abses'].filter((w) => W.valid['5'].includes(w));
  for (const w of salah) { await p.keyboard.type(w); await p.keyboard.press('Enter'); await p.waitForTimeout(150); }
  await p.waitForSelector('.modal .end-game-stat', { timeout: 6000 });
  ok('solo: layar hasil', /Selesai|Bahan bakar habis/.test(await p.locator('.modal').innerText()));
  await p.waitForTimeout(700);
  const rk = await keys(p, 'kata_records/');
  ok('solo: 1 dokumen kata_records', rk.length === 1, String(rk.length));
  if (rk.length) { const d = await doc(p, rk[0].slice(7)); ok('solo: field & mode sah', d.mode === 'Latihan bebas' && d.panjang === 5 && d.score >= 0 && d.score <= 200 && typeof d.menang === 'boolean', JSON.stringify(d)); }
  ok('tanpa penyimpanan data game di localStorage asli aplikasi', await p.evaluate(() => Object.keys(localStorage).filter((k) => !k.startsWith('fakefs:')).length === 0), await p.evaluate(() => Object.keys(localStorage).filter((k) => !k.startsWith('fakefs:')).join(',')));
  await p.click('.modal [data-dash]'); await p.waitForSelector('[data-lobby-root]');
  ok('hasil → tombol kembali ke lobi', (await p.locator('.cards').count()) === 0);
  await p.click('[data-lb-mode="duel"]'); await p.waitForTimeout(300);
  ok('papan DUEL: tab kategori tersembunyi', await p.evaluate(() => document.querySelector('[data-lb-tabset]').hidden));
  ok('lobi: tanpa overflow akhir', !(await overflow(p)));
  ok('tanpa galat konsol', errs.length === 0, errs.join(' | ').slice(0, 300));
  console.log(log.join('\n')); if (fails.length) console.log(fails.join('\n'));
  console.log(`${log.length} OK, ${fails.length} FAIL`); await b.close(); process.exit(fails.length ? 1 : 0);
})();
