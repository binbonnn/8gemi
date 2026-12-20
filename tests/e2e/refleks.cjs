/* E2E Duel Refleks solo terhadap build Firebase-palsu (port 4174). TIDAK menyentuh Firebase asli. */
const { chromium } = require('playwright');
const { playTrial } = require('./refleks-helpers.cjs');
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
  ok('hub: kartu Refleks siap', (await p.locator('a.card[data-go="refleks"]').count()) === 1);
  // profil
  await p.click('[data-profile].chip'); await p.waitForSelector('.modal input'); await p.fill('.modal input', 'Rina');
  await p.click('.modal [data-yes], .modal [data-i="1"]'); await p.waitForFunction(() => document.querySelector('.chip')?.textContent.includes('Rina'));
  await p.click('a[data-go="refleks"]'); await p.waitForSelector('[data-lobby-root]');
  ok('lobi: judul Reaksi (tanpa kata Duel)', /^Reaksi$/.test(await p.locator('.lobby__title').innerText()) && !/Duel Refleks/.test(await p.locator('body').innerText()));
  ok('lobi: komponen wajib (tanpa Setting)', (await p.locator('.lobby__desc').count()) === 1 && (await p.locator('[data-lobby="sound"]').count()) === 1 && (await p.locator('[data-lobby="help"]').count()) === 1 && (await p.locator('details.lobby__rules').count()) === 1 && (await p.locator('[data-lobby="solo"]').count()) === 1 && (await p.locator('[data-lobby="duel"]').count()) === 1 && (await p.locator('[data-lb]').count()) === 1 && (await p.locator('[data-lobby="settings"]').count()) === 0);
  ok('lobi: tema refleks', (await p.evaluate(() => document.documentElement.dataset.theme)) === 'refleks');
  ok('papan: 8/16/24 + SOLO/DUEL', (await p.locator('.lb__tab').count()) === 3 && (await p.locator('[data-lb-mode]').count()) === 2);
  ok('lobi: tanpa overflow', !(await overflow(p)));
  await p.click('[data-lobby="solo"]'); ok('solo: 8/16/24 soal', (await p.locator('.lobby-sheet [data-rf-n]').count()) === 3); await p.keyboard.press('Escape');
  await p.click('[data-lobby="duel"]'); await p.click('[data-lobby="create"]'); ok('buat room: 8/16/24 soal', (await p.locator('.lobby-sheet [data-rf-buat]').count()) === 3); await p.keyboard.press('Escape');

  // Solo 8 soal: urutan Sinyal, Bidik, Pilih, Kotak, Sinyal, ...
  await p.click('[data-rf-n="8"]');
  const jenis = [];
  for (let i = 1; i <= 8; i++) {
    await p.waitForSelector('[data-rf-foot]');
    await p.waitForFunction(() => /REFLEKS/.test(document.querySelector('[data-rf-foot]')?.textContent || ''), null, { timeout: 8000 });
    jenis.push((await p.locator('[data-rf-foot]').innerText()).match(/REFLEKS (\w+)/)[1]);
    ok(`soal ${i} selesai`, await playTrial(p, { wait: 250, timeout: 30000 }));
    await p.click('[data-rf-next]');
  }
  ok('urutan jenis otomatis berulang', jenis.join(',') === 'SINYAL,BIDIK,PILIH,KOTAK,SINYAL,BIDIK,PILIH,KOTAK', jenis.join(','));
  await p.waitForSelector('.rf-table', { timeout: 5000 });
  const hasil = await p.locator('.modal').innerText();
  ok('hasil: total & rata-rata & tabel 8 baris', /Total/.test(hasil) && /Rata-rata/.test(hasil) && (await p.locator('.rf-table tbody tr').count()) === 8);
  const ms = await p.evaluate(() => [...document.querySelectorAll('.rf-table tbody tr td:nth-child(3)')].map((td) => parseFloat(td.textContent.replace(/[^0-9.,]/g, '').replace(',', '.'))));
  const stat = (re) => p.evaluate((r) => { const e = [...document.querySelectorAll('.modal .end-game-stat')].find((x) => new RegExp(r).test(x.textContent)); return e ? [...e.querySelectorAll('span')].pop().textContent : ''; }, re.source); const totalTxt = await stat(/Total/), avgTxt = await stat(/Rata-rata/);
  const num = (t) => parseFloat(t.replace(/\./g, '').replace(',', '.').replace(/[^0-9.]/g, ''));
  const sum = ms.reduce((a, b) => a + b, 0);
  ok('hasil: rata-rata = total / jumlah soal', Math.abs(num(avgTxt) - num(totalTxt) / 8) <= 1.5, `${totalTxt} / 8 ≈ ${avgTxt}; jumlah baris ${Math.round(sum)}`);
  ok('hasil: tanpa overflow', !(await overflow(p)));
  ok('tanpa penyimpanan data game di localStorage asli', await p.evaluate(() => Object.keys(localStorage).filter((k) => !k.startsWith('fakefs:')).length === 0));
  await p.click('.modal [data-dash]'); await p.waitForSelector('[data-lobby-root]');
  ok('papan global (Firebase saja) tampil tanpa error', (await p.locator('.leaderboard-status, .podium-spot, .rank-list').count()) >= 1);
  // Keluar saat bermain -> lobi
  await p.click('[data-lobby="solo"]'); await p.click('[data-rf-n="16"]'); await p.waitForSelector('[data-rf-arena]');
  await p.click('[data-exit]'); await p.waitForSelector('.modal', { timeout: 3000 }); await p.click('.modal [data-yes], .modal [data-i="1"]'); await p.waitForSelector('[data-lobby-root]', { timeout: 4000 });
  ok('keluar saat bermain: kembali ke LOBI (bukan Hub)', (await p.locator('.cards').count()) === 0 && /refleks/.test(await p.evaluate(() => location.hash)));
  await p.click('[data-lb-mode="duel"]'); await p.waitForTimeout(300);
  ok('papan DUEL: tab kategori tersembunyi', await p.evaluate(() => document.querySelector('[data-lb-tabset]').hidden));
  ok('tanpa pageerror/console error', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(log.join('\n')); if (fails.length) { console.log(fails.join('\n')); process.exitCode = 1; }
  console.log(`\n${log.length} OK, ${fails.length} FAIL`);
  await b.close();
})();
