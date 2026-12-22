/* Game 1: tanpa profil -> Buat Profil & Simpan Skor -> tersimpan atas nama profil. Port 4181. */
const { chromium } = require('playwright');
const URL = 'http://localhost:4181/';
const log = [], fails = [];
const ok = (n, c, x = '') => (c ? log : fails).push(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`);
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 375, height: 760 } });
  await ctx.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto(URL + '#/multiply'); await p.reload(); await p.waitForSelector('.qo-page');
  await p.click('[data-solo]'); await p.click('.count-option-button >> nth=0').catch(() => {}); await p.click('.buttonStart').catch(() => {});
  await p.waitForSelector('#question', { timeout: 15000 });
  for (let i = 0; i < 10; i++) { const t = await p.locator('#question').innerText(); const [a, c] = t.match(/(\d+) x (\d+)/).slice(1).map(Number); await p.keyboard.type(String(a * c)); await p.keyboard.press('Enter'); await p.waitForTimeout(80); }
  await p.waitForSelector('.end-game-stat');
  ok('G1 tamu: tombol Buat Profil & Simpan Skor', (await p.locator('.modal [data-profile]').count()) === 1 && (await p.locator('.modal [data-save]').count()) === 0);
  await p.click('.modal [data-profile]'); await p.waitForSelector('.modal input[name="name"]');
  await p.fill('.modal input[name="name"]', 'Tono'); await p.click('.modal [data-i="1"]');
  await p.waitForFunction(() => /tersimpan/i.test(document.querySelector('.modal [data-save]')?.textContent || ''), null, { timeout: 10000 });
  ok('G1 notifikasi skor tersimpan', /Skor tersimpan di papan global/.test(await p.locator('.qo-toast').innerText().catch(() => '')));
  ok('G1 tamu: skor tersimpan setelah buat profil', (await p.locator('#playerName').count()) === 0);
  await p.click('[data-dash]'); await p.waitForSelector('[data-solo]'); await p.waitForTimeout(500);
  ok('G1 papan menampilkan nama profil', /Tono/.test(await p.locator('.leaderboard-panel').innerText()));
  ok('tanpa pageerror', errs.length === 0, errs.join('|'));
  console.log(log.join('\n')); if (fails.length) { console.log(fails.join('\n')); process.exitCode = 1; }
  console.log(`\n${log.length} OK, ${fails.length} FAIL`); await b.close();
})();
