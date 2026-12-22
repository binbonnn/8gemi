/* Simpan skor: berprofil = langsung (tanpa isi nama lagi); tanpa profil = tombol Buat Profil lalu tersimpan. Reaksi, build Firebase-palsu (port 4174). */
const { chromium } = require('playwright');
const { playTrial } = require('./refleks-helpers.cjs');
const URL = 'http://localhost:4174/';
const log = [], fails = [];
const ok = (n, c, x = '') => (c ? log : fails).push(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`);
const keys = (p, pre) => p.evaluate((pre) => Object.keys(localStorage).filter((k) => k.startsWith('fakefs:' + pre)), pre);
const doc = (p, k) => p.evaluate((k) => JSON.parse(localStorage.getItem('fakefs:' + k) || 'null'), k);
async function main8(p) {
  await p.click('[data-lobby="solo"]'); await p.click('[data-rf-n="8"]');
  for (let i = 1; i <= 8; i++) { await p.waitForSelector('[data-rf-foot]'); await playTrial(p, { wait: 250, timeout: 30000 }); await p.click('[data-rf-next]'); }
  await p.waitForSelector('.modal .end-game-stat', { timeout: 8000 });
}
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 375, height: 760 } });
  await ctx.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  let sawNameField = false;
  await p.exposeFunction('__nameField', () => { sawNameField = true; });
  await p.addInitScript(() => { new MutationObserver(() => { if (document.querySelector('#playerName')) window.__nameField(); }).observe(document, { childList: true, subtree: true }); });
  await p.goto(URL); await p.waitForSelector('.cards');
  await p.click('a[data-go="refleks"]'); await p.waitForSelector('[data-lobby-root]');

  /* A. tanpa profil */
  await main8(p);
  ok('tamu: tombol Buat Profil & Simpan Skor ada', (await p.locator('.modal [data-profile]').count()) === 1 && /Buat Profil/.test(await p.locator('.modal [data-profile]').innerText()));
  ok('tamu: tidak ada tombol Simpan biasa', (await p.locator('.modal [data-save]').count()) === 0);
  ok('tamu: ada keterangan buat profil', /Buat profil dulu/.test(await p.locator('.modal').innerText()));
  await p.click('.modal [data-profile]'); await p.waitForSelector('.modal input[name="name"]');
  await p.fill('.modal input[name="name"]', 'Rina'); await p.click('.modal [data-i="1"]');
  await p.waitForFunction(() => /tersimpan/i.test(document.querySelector('.modal [data-save]')?.textContent || ''), null, { timeout: 10000 });
  ok('tamu: setelah buat profil skor langsung tersimpan', true);
  const k1 = await keys(p, 'category_boards/');
  const d1 = k1.length ? await doc(p, k1[0].replace('fakefs:', '')) : null;
  ok('skor masuk papan dengan nama profil', k1.length === 1 && d1 && d1.name === 'Rina', JSON.stringify(d1));
  ok('catatan buat profil hilang', (await p.locator('.modal [data-profile-note]').count()) === 0);

  /* B. berprofil */
  await p.click('.modal [data-again]');
  for (let i = 1; i <= 8; i++) { await p.waitForSelector('[data-rf-foot]'); await playTrial(p, { wait: 250, timeout: 30000 }); await p.click('[data-rf-next]'); }
  await p.waitForSelector('.modal .end-game-stat', { timeout: 8000 });
  ok('berprofil: tombol Simpan Skor, tanpa Buat Profil', (await p.locator('.modal [data-save]').count()) === 1 && (await p.locator('.modal [data-profile]').count()) === 0);
  await p.click('.modal [data-save]');
  await p.waitForFunction(() => /tersimpan/i.test(document.querySelector('.modal [data-save]')?.textContent || ''), null, { timeout: 10000 });
  ok('berprofil: tersimpan langsung tanpa dialog nama', (await p.locator('#playerName').count()) === 0);
  const k2 = await keys(p, 'category_boards/');
  const names = [];
  for (const k of k2) names.push((await doc(p, k.replace('fakefs:', ''))).name);
  ok('berprofil: skor kedua atas nama profil', k2.length >= 1 && names.every((n) => n === 'Rina'), names.join());
  ok('kolom nama tidak pernah muncul', !sawNameField);
  ok('tanpa pageerror/console error', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(log.join('\n')); if (fails.length) { console.log(fails.join('\n')); process.exitCode = 1; }
  console.log(`\n${log.length} OK, ${fails.length} FAIL`); await b.close();
})();
