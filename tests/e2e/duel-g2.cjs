/* Duel G2 (ronde 60 dtk) dengan Firebase palsu. Butuh ~80 dtk; jalankan di latar. */
const { chromium } = require('playwright');
const log = [], fails = []; const ok = (n, c, x = '') => (c ? log : fails).push(`${c ? 'OK  ' : 'FAIL'} ${n} ${x}`);
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 800 } });
  const A = await ctx.newPage(), B = await ctx.newPage(); const errs = [];
  for (const [n, p] of [['A', A], ['B', B]]) { p.on('pageerror', (e) => errs.push(n + e)); await p.goto('http://localhost:4174/'); await p.waitForSelector('.cards');
    await p.click('[data-profile].chip'); await p.fill('.modal input', n === 'A' ? 'Anto' : 'Budi'); await p.click('.modal [data-i="1"]'); await p.waitForFunction((x) => document.querySelector('.chip')?.textContent.includes(x), n === 'A' ? 'Anto' : 'Budi');
    await p.click('a[data-go="knowledge"]'); await p.waitForSelector('[data-duel-create]:not([disabled])'); }
  await A.click('[data-duel-create]'); await A.waitForSelector('.code'); const code = (await A.locator('.code').innerText()).trim();
  await B.click('[data-duel-join]'); await B.fill('.modal input', code); await B.click('.modal [data-i="1"]');
  await A.waitForSelector('[data-opt]', { timeout: 12000 }); await B.waitForSelector('[data-opt]', { timeout: 12000 });
  const qs = await A.evaluate((c) => JSON.parse(localStorage.getItem('fakefs:knowledge_duels/' + c)).questions, code);
  ok('80 soal identik di room', qs.length === 80);
  for (let i = 0; i < 4; i++) {
    const text = await A.locator('.q__text').innerText(); const q = qs.find((x) => x.question === text);
    await A.click(`[data-opt="${q.correctIndex}"]`); await A.waitForTimeout(600);
  }
  ok('skor A > 0 di layar', /[1-9]/.test(await A.locator('[data-score]').innerText()), await A.locator('[data-score]').innerText());
  await A.waitForSelector('.result h2', { timeout: 75000 }); await B.waitForSelector('.result h2', { timeout: 20000 });
  const ta = await A.locator('.result h2').innerText(), tb = await B.locator('.result h2').innerText();
  ok('G2: skor tertinggi menang', /Kamu menang/.test(ta) && /Anto menang/.test(tb), ta + ' | ' + tb);
  const d = await A.evaluate((c) => JSON.parse(localStorage.getItem('fakefs:knowledge_duels/' + c)), code);
  ok('slot G2 lolos kunci & skor tersimpan', d.host.score >= 4 && d.guest.score === 0 && d.winner === 'host', `host=${d.host.score} guest=${d.guest.score}`);
  ok('tanpa error halaman', errs.length === 0, errs.join('|'));
  await b.close(); console.log(log.join('\n')); if (fails.length) { console.log(fails.join('\n')); process.exit(1); }
})().catch((e) => { console.log(log.join('\n')); console.log(fails.join('\n')); console.log('CRASH', e.message.slice(0, 300)); process.exit(2); });
