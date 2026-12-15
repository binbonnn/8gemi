const { chromium } = require('playwright');
const URL = 'http://localhost:4173/';
const log = []; const fails = [];
const ok = (n, c, x = '') => { (c ? log : fails).push(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`); };
let p; (async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 375, height: 700 }, deviceScaleFactor: 1 });
  await ctx.route(/firebase|gstatic|googleapis/, (r) => r.abort());
  p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto(URL); await p.waitForSelector('.cards');
  ok('hub render', (await p.locator('a.card').count()) === 8 && (await p.locator(".card.is-soon").count()) === 0);
  ok('no UI leak words', !/\b(ZIP|PRD|rebuild)\b/i.test(await p.locator('body').innerText()));
  // ===== G1
  await p.click('a[data-go="multiply"]'); await p.waitForSelector('[data-start]');
  await p.click('[data-count="10"]'); await p.click('[data-start]');
  await p.waitForSelector('.countdown'); await p.keyboard.press('Enter'); await p.waitForSelector('.keypad');
  let ans = 0;
  for (let i = 0; i < 10; i++) {
    const t = await p.locator('[data-q]').innerText(); const m = t.match(/(\d+) × (\d+)/);
    if (i === 0) { await p.click('[data-key="1"]'); await p.click('[data-key="enter"]'); await p.waitForTimeout(100); ok('G1 salah: tak ada penalti, kesalahan=1', (await p.locator('[data-mist]').innerText()) === '1'); }
    for (const d of String(m[1] * m[2])) await p.click(`[data-key="${d}"]`);
    await p.click('[data-key="enter"]'); await p.waitForTimeout(560);
  }
  await p.waitForSelector('[data-save]');
  ok('G1 result tampil', /eringkat/i.test(await p.locator('.result h2').innerText()));
  await p.click('[data-save]'); await p.waitForTimeout(300);
  ok('G1 simpan tamu: toast info (bukan diam)', (await p.locator('.toast').count()) > 0);
  // Keluar saat bermain -> dialog -> hub
  await p.click('[data-again]'); await p.waitForSelector('.countdown'); await p.keyboard.press('Enter'); await p.waitForSelector('.keypad');
  await p.click('[data-exit]'); await p.waitForSelector('.modal');
  ok('G1 Keluar membuka konfirmasi', /Keluar/.test(await p.locator('.modal').innerText()));
  await p.click('.modal [data-i="0"]'); await p.waitForTimeout(150);
  ok('G1 Lanjut bermain tetap di game', (await p.locator('.keypad').count()) === 1);
  await p.click('[data-exit]'); await p.waitForSelector('.modal'); await p.click('.modal [data-i="1"]'); await p.waitForSelector('.cards');
  ok('G1 Keluar -> hub', true);
  // ===== G3
  await p.click('a[data-go="advmath"]'); await p.waitForSelector('[data-start]'); await p.click('[data-count="10"]'); await p.click('[data-start]');
  await p.waitForSelector('.countdown'); await p.keyboard.press('Enter'); await p.waitForSelector('[data-opt]');
  await p.click('[data-hint="1"]'); await p.waitForSelector('[data-hint-modal]');
  ok('G3 hint modal', true); ok('G3 penalti 100', /100/.test(await p.locator('[data-pen]').innerText()));
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  await p.click('[data-hint="1"]'); await p.waitForSelector('[data-hint-modal]'); await p.keyboard.press('Escape');
  ok('G3 buka ulang tanpa penalti baru', /^100/.test(await p.locator('[data-pen]').innerText()));
  await p.click('[data-opt="0"]'); await p.click('[data-opt="1"]'); await p.click('[data-opt="2"]').catch(() => {});
  await p.waitForTimeout(300);
  const pen = await p.locator('[data-pen]').innerText(); ok('G3 penalti kumulatif', /^(1|2|3|4)\d\d|^\d{3}/.test(pen), pen);
  await p.click('[data-exit]'); await p.waitForSelector('.modal'); await p.click('.modal [data-i="1"]'); await p.waitForSelector('.cards');
  ok('G3 Keluar -> hub', true);
  // ===== G2
  await p.click('a[data-go="knowledge"]'); await p.waitForSelector('[data-start]'); await p.click('[data-start]');
  await p.waitForSelector('.countdown'); await p.keyboard.press('Enter'); await p.waitForSelector('[data-opt]');
  await p.click('[data-hint]'); await p.waitForTimeout(100);
  ok('G2 hint sisakan 1 pengecoh', (await p.locator('.opt.is-removed').count()) === 2);
  await p.keyboard.press('1'); await p.keyboard.press('2'); await p.keyboard.press('3'); await p.keyboard.press('4'); await p.waitForTimeout(800);
  ok('G2 skor berubah/format koma', /^[−\d]+,\d$/.test(await p.locator('[data-score]').innerText()), await p.locator('[data-score]').innerText());
  await p.click('[data-exit]'); await p.waitForSelector('.modal'); await p.click('.modal [data-i="1"]'); await p.waitForSelector('.cards');
  ok('G2 Keluar -> hub', true);
  // ===== Profil tamu
  await p.click('[data-profile].chip'); await p.waitForSelector('.modal input'); await p.fill('.modal input', 'a.b'); await p.click('.modal [data-i="1"]');
  ok('profil validasi nama', await p.locator('[data-err]:not([hidden])').count() === 1);
  await p.fill('.modal input', 'Bintang'); await p.click('.modal [data-i="1"]'); await p.waitForTimeout(300);
  ok('profil tamu tersimpan di memori', /Bintang/.test(await p.locator('.chip').innerText()));
  ok('tanpa error konsol', errs.length === 0, errs.join(' | '));
  await b.close();
  console.log(log.join('\n')); if (fails.length) { console.log(fails.join('\n')); process.exit(1); }
})().catch(async (e) => { console.log(log.join('\n')); console.log(fails.join('\n')); await p?.screenshot?.({path:'/tmp/crash.png'}).catch(()=>{}); console.log('CRASH', e.message.split('\n').slice(0, 4).join(' ')); process.exit(2); });
