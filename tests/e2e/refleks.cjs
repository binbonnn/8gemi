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
  await p.click('.modal [data-i="1"]'); await p.waitForFunction(() => document.querySelector('.chip')?.textContent.includes('Rina'));
  await p.click('a[data-go="refleks"]'); await p.waitForSelector('[data-rf-mode]');
  await p.click('[data-lobby="solo"]'); const nSolo = await p.locator('.lobby-sheet [data-rf-mode]').count(); await p.keyboard.press('Escape');
  await p.click('[data-lobby="duel"]'); const nDuel = await p.locator('.lobby-sheet [data-rf-mode]').count(); await p.keyboard.press('Escape');
  ok('beranda: 3 solo + 1 duel', nSolo === 3 && nDuel === 1, nSolo + '/' + nDuel);
  ok('beranda: tema refleks', (await p.evaluate(() => document.documentElement.dataset.theme)) === 'refleks');
  ok('beranda: tanpa overflow', !(await overflow(p)));
  await p.waitForSelector('[data-daily-status]');
  ok('harian belum dimainkan', /Belum dimainkan/.test(await p.locator('[data-daily-status]').innerText()));

  // false start T1
  await p.click('[data-rf-mode="uji"]'); await p.click('[data-rf-type="T1"]');
  await p.waitForSelector('[data-rf-arena]'); await p.waitForTimeout(500);
  await p.locator('[data-rf-arena]').click();
  await p.waitForTimeout(150);
  ok('T1 ketuk dini: pesan false start', /Terlalu cepat/.test(await p.locator('[data-rf-foot]').innerText()));
  // selesaikan 5 percobaan
  for (let i = 1; i <= 5; i++) { ok(`uji T1 percobaan ${i} selesai`, await playTrial(p, { wait: 250, timeout: 25000 })); const h = await p.locator('.rf-result h2').innerText(); if (i === 1) ok('hasil percobaan menampilkan ms', /ms/.test(h), h); await p.click('[data-rf-next]'); }
  await p.waitForSelector('.rf-bars', { timeout: 5000 });
  const sum = await p.locator('.rf-result').innerText();
  ok('uji: ringkasan rata-rata/median', /Rata-rata/.test(sum) && /Median/.test(sum) && /Konsistensi/.test(sum));
  ok('uji: tanpa overflow', !(await overflow(p)));
  await p.waitForTimeout(400);
  const rec = await keys(p, 'refleks_records/');
  const note = await p.locator('[data-rf-save]').innerText();
  const falseStartRun = /Skor tidak masuk papan/.test(note);
  ok('uji: skor ke refleks_records (atau ditolak karena false start)', rec.length === 1 || falseStartRun, note + ' ' + rec.length);
  if (rec.length) { const d = await doc(p, rec[0].slice(7)); ok('payload refleks_records lolos aturan palsu', /^uji-T1$/.test(d.mode) && d.avg >= 100 && d.correct >= 3, JSON.stringify(d)); }
  await p.click('[data-rf-home]');

  // T2, T3, T4 satu percobaan masing-masing lewat Uji
  for (const t of ['T2', 'T3', 'T4']) {
    await p.click('[data-rf-mode="uji"]'); await p.click(`[data-rf-type="${t}"]`);
    ok(`${t}: percobaan 1 selesai`, await playTrial(p, { wait: 250, timeout: 25000 }));
    ok(`${t}: tanpa overflow di arena/hasil`, !(await overflow(p)));
    await p.evaluate(() => document.querySelector('[data-exit]')?.click()); await p.waitForSelector('.modal'); await p.click('.modal [data-i="1"]'); await p.waitForSelector('.cards');
    await p.click('a[data-go="refleks"]'); await p.waitForSelector('[data-rf-mode]');
  }

  // Harian
  await p.click('[data-rf-mode="harian"]');
  for (let i = 1; i <= 7; i++) { ok(`harian ${i} selesai`, await playTrial(p, { wait: 250, timeout: 30000 })); await p.click('[data-rf-next]'); }
  await p.waitForSelector('[data-rf-share]', { timeout: 5000 });
  await p.waitForTimeout(400);
  ok('harian: skor ke refleks_daily', (await keys(p, 'refleks_daily/')).length === 1);
  const dk = (await keys(p, 'refleks_daily/'))[0]; if (dk) { const d = await doc(p, dk.slice(7)); ok('payload harian lolos aturan palsu', /^harian-\d{8}$/.test(d.mode) && d.correct === 7, JSON.stringify(d)); }
  await p.click('[data-rf-home]');
  await p.waitForSelector('[data-daily-status]'); ok('harian: status "Sudah dimainkan"', /Sudah dimainkan/.test(await p.locator('[data-daily-status]').innerText()));

  // Toggle buta warna + persist
  await p.click('[data-rf-toggle="colorBlind"]');
  ok('buta warna: kelas aktif', (await p.locator('.rf--colorblind').count()) === 1);
  await p.waitForTimeout(800); // simpan ke user_data ditunda 400 ms
  await p.reload(); await p.waitForSelector('[data-rf-mode], .cards'); if (await p.locator('.cards').count()) await p.click('a[data-go="refleks"]'); await p.waitForSelector('[data-rf-mode]');
  await p.waitForSelector('.rf--colorblind', { timeout: 5000 }).catch(() => {});
  ok('buta warna tersimpan setelah reload', (await p.locator('.rf--colorblind').count()) === 1);
  await p.click('[data-rf-toggle="colorBlind"]');

  // Statistik
  await p.waitForSelector('.lb__tab');
  ok('papan tampil + tanpa overflow', (await p.locator('.lb__tab').count()) === 2 && !(await overflow(p)));

  // Kalibrasi
  await p.click('[data-rf-calibrate]'); await p.waitForSelector('[data-rf-cal-n]');
  const endCal = Date.now() + 20000;
  while (Date.now() < endCal && !/^Offset/.test(await p.locator('.rf-result h2').first().innerText({ timeout: 500 }).catch(() => ''))) {
    if (await p.locator('.rf-arena--go').count()) { await p.waitForTimeout(40); await p.locator('[data-rf-arena]').click({ timeout: 800 }).catch(() => {}); await p.waitForTimeout(300); } else await p.waitForTimeout(20);
  }
  ok('kalibrasi selesai', (await p.locator('.rf-result h2').innerText()).startsWith('Offset'), await p.locator('.rf-result h2').innerText());
  await p.click('[data-rf-home]');
  await p.waitForSelector('[data-rf-calibrate]');
  const off = ((await p.locator('[data-rf-calibrate]').innerText()).match(/offset (\d+) ms/) || [])[1] || '';
  ok('offset tampil di setting', off !== '' && parseInt(off) <= 80, off);

  // Maraton (60 detik nyata)
  await p.click('[data-rf-mode="maraton"]');
  const endM = Date.now() + 75000;
  while (Date.now() < endM && !(await p.locator('[data-rf-again]').count())) {
    if (await p.locator('[data-rf-target]').count()) { await p.waitForTimeout(220); await p.locator('[data-rf-target]').first().click({ timeout: 800 }).catch(() => {}); }
    else if (await p.locator('.rf-box.is-lit:not(.is-fake)').count()) { await p.waitForTimeout(220); await p.locator('.rf-box.is-lit').first().click({ timeout: 800 }).catch(() => {}); }
    else if (await p.locator('.rf-arena--go').count()) { await p.waitForTimeout(220); await p.locator('[data-rf-arena]').click({ timeout: 800 }).catch(() => {}); }
    else await p.waitForTimeout(30);
  }
  ok('maraton selesai dalam ~60 dtk', (await p.locator('[data-rf-again]').count()) === 1);
  await p.waitForTimeout(400);
  const mk = (await keys(p, 'refleks_records/')).filter(async () => true);
  const all = await Promise.all(mk.map((k) => doc(p, k.slice(7))));
  ok('maraton: skor ke refleks_records dengan mode maraton', all.some((d) => d.mode === 'maraton' && d.score > 0), JSON.stringify(all.map((d) => d.mode)));

  ok('tanpa pageerror/console error', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(log.join('\n')); if (fails.length) { console.log(fails.join('\n')); process.exitCode = 1; }
  console.log(`\n${log.length} OK, ${fails.length} FAIL`);
  await b.close();
})();
