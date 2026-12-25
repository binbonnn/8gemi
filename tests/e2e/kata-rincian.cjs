/* Katakunci: menang → rincian skor tampil, totalnya = Skor, tersimpan di papan (build Firebase-palsu, 4174). */
const { chromium } = require('playwright');
const K = require('./.kcore.cjs');
const W = require('../../src/games/kata/words.json');
const SHOT = process.env.SHOT_DIR;
let gagal = 0; const ok = (n, c, x = '') => { if (!c) gagal++; console.log(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`); };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 375, height: 760 } });
  await ctx.route(/googleapis|gstatic|firebaseio/, (r) => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto('http://localhost:4174/'); await p.waitForSelector('.cards');
  await p.click('[data-profile].chip'); await p.fill('.modal input', 'Rina'); await p.click('.modal [data-yes], .modal [data-i="1"]');
  await p.click('a[data-go="kata"]'); await p.click('[data-lobby="solo"]'); await p.click('[data-ka="mulai"][data-v="4"]'); await p.waitForTimeout(3900);
  // Temukan jawaban: tebak, lalu saring daftar menurut warna petak.
  let pool = W.jawaban['4'].slice();
  for (let n = 0; n < 5; n++) {
    const g = pool[0]; const sebelum = Number(await p.locator('[data-ka-score]').innerText());
    await p.keyboard.type(g); await p.keyboard.press('Enter'); await p.waitForTimeout(900);
    if (await p.locator('.modal .end-game-stat').count()) break;
    const st = await p.locator('.ka-row').nth(n).locator('.ka-tile').evaluateAll((t) => t.map((x) => (x.classList.contains('is-H') ? 'H' : x.classList.contains('is-K') ? 'K' : 'A')).join(''));
    if (st === 'HHHH') { ok('skor langsung sebelum tebakan benar tercatat', sebelum > 0, String(sebelum)); break; }
    pool = pool.filter((c) => c !== g && K.gradeGuess(c, g).join('') === st);
  }
  await p.waitForSelector('.modal .ka-rincian', { timeout: 6000 });
  const nums = (await p.locator('.modal .ka-rincian dd').allInnerTexts()).map((t) => Number(t.replace('+', '')));
  const skor = Number((await p.locator('.modal .end-game-stat-main').innerText()).replace(/\D/g, ''));
  ok('rincian: jumlah = total = Skor', nums.slice(0, -1).reduce((a, v) => a + v, 0) === nums.at(-1) && nums.at(-1) === skor && skor > 200, nums.join(','));
  if (SHOT) await p.screenshot({ path: SHOT + '/rincian.png' });
  await p.click('.modal [data-save]'); await p.waitForTimeout(900);
  const e = await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('fakefs:category_boards/kata_t_4/')).map((k) => JSON.parse(localStorage.getItem(k))));
  ok('tersimpan di papan dengan skor yang sama', e.length === 1 && e[0].score === skor, JSON.stringify(e[0]));
  ok('tanpa galat', !errs.length, errs.join('|'));
  console.log(gagal + ' FAIL'); await b.close(); process.exit(gagal ? 1 : 0);
})();
